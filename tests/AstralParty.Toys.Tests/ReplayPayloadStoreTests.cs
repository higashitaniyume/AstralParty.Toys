using System.Security.Cryptography;
using System.Text.Json;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class ReplayPayloadStoreTests
{
    private static readonly Lazy<ReplayAnalyzer> Analyzer = new(TestPaths.CreateAnalyzer);
    private const int LargeSize = 4 * 1024 * 1024 + 17;

    [Fact]
    public void Detail_LeaseSurvivesReportDisposalAndOriginalRemoval()
    {
        using var sandbox = new TestSandbox("ap-read-spill");
        var path = WriteLargeReplay(sandbox);
        using var report = Analyzer.Value.Analyze(path);
        var last = report.Frames[^1];
        using var lease = report.AcquireFrameLease();
        Assert.NotNull(lease);
        using (var file = File.OpenRead(path))
            Assert.Equal(Convert.ToHexString(SHA256.HashData(file)), report.Sha256);
        File.Delete(path);
        report.Dispose();
        Assert.Equal(LargeSize, last.PayloadLength);
        var detail = Analyzer.Value.FormatFrame(last);
        Assert.Contains("FB EF BE", detail);
        Assert.Contains($"{LargeSize - 4096:N0}", detail);
        var tail = new byte[2];
        last.CopyPayload(last.PayloadLength - 2, tail);
        Assert.Equal(new byte[] { 0xEA, 0xCC }, tail);
        lease.Dispose();
        // 预览未物化整帧。最后一个使用者结束后，快照句柄已关闭。
        Assert.Throws<ObjectDisposedException>(() => last.CopyPayload(0, tail));
    }

    [Fact]
    public async Task ParallelExports_KeepIdenticalPayloadsWhenSwitchingReports()
    {
        using var sandbox = new TestSandbox("ap-export-spill");
        var source = WriteLargeReplay(sandbox);
        using var report = Analyzer.Value.Analyze(source);
        File.Move(source, sandbox.Combine("archived"));
        var a = sandbox.Combine("first.json");
        var b = sandbox.Combine("second.json");
        var first = ReplayJsonExporter.WriteReportAsync(a, report);
        var second = ReplayJsonExporter.WriteReportAsync(b, report);
        report.Dispose();
        var sizes = await Task.WhenAll(first, second);
        Assert.Equal(sizes[0], sizes[1]);
        using var af = File.OpenRead(a);
        using var bf = File.OpenRead(b);
        Assert.Equal(SHA256.HashData(af), SHA256.HashData(bf));
        af.Position = 0;
        using var parsed = JsonDocument.Parse(af);
        var frames = parsed.RootElement.GetProperty("frames");
        var bytes = frames[frames.GetArrayLength() - 1].GetProperty("payloadBase64").GetBytesFromBase64();
        Assert.Equal(LargeSize, bytes.Length);
        Assert.Equal(0xFB, bytes[0]);
        Assert.Equal(0xCC, bytes[^1]);
        Assert.Throws<ObjectDisposedException>(() => report.Frames[^1].CopyPayload(0, bytes.AsSpan(0, 1)));
    }

    [Fact]
    public void MixedFrames_StoreOnlyLargePayloadsAndKeepOriginalOffsets()
    {
        using var sandbox = new TestSandbox("ap-store-layout");
        var path = sandbox.Combine("mixed");
        var scratch = sandbox.EnsureDirectory("snapshot");
        const int large = 1024 * 1024;
        using (var output = File.Create(path))
        {
            var bytes = new byte[large];
            for (byte i = 0; i < 4; i++)
            {
                bytes[0] = (byte)(11 + i);
                bytes[^1] = (byte)(17 + i);
                output.Write(ReplayFixture.FrameStream([(30000, [i]), (30001, bytes), (30002, [])]));
            }
        }

        var protocol = new GameProtocolContext(Path.Combine(TestPaths.AppDirectory, "Protocol"));
        using (var store = new ReplayPayloadStore(scratch))
        {
            var result = ReplayFrameReader.Read(path, protocol, store);
            Assert.Equal(large * 4, store.Position);
            File.Delete(path);
            var sample = new byte[1];
            for (int i = 3; i >= 0; i--)
            {
                Assert.Equal((byte)i, result.Frames[i * 3].Payload[0]);
                var frame = result.Frames[i * 3 + 1];
                Assert.Equal((large + 19) * i + 7, frame.Offset);
                frame.CopyPayload(large - 1, sample);
                Assert.Equal((byte)(17 + i), sample[0]);
                frame.CopyPayload(0, sample);
                Assert.Equal((byte)(11 + i), sample[0]);
                Assert.Empty(result.Frames[i * 3 + 2].Payload);
            }
        }
        Assert.Empty(Directory.GetFiles(scratch));
    }

    [Fact]
    public void TinyWrites_ReadAcrossSnapshotBufferBoundaries()
    {
        using var sandbox = new TestSandbox("ap-store-buffer");
        var expected = new byte[130 * 1024 + 5];
        new Random(1212).NextBytes(expected);
        using (var store = new ReplayPayloadStore(sandbox.Root))
        {
            for (int i = 0; i < expected.Length; i += 31)
                store.Write(expected.AsSpan(i, Math.Min(31, expected.Length - i)));
            store.Complete();
            var actual = new byte[expected.Length];
            store.Read(0, actual);
            Assert.Equal(expected, actual);
        }
        Assert.Empty(Directory.GetFiles(sandbox.Root));
    }

    [Fact]
    public void SnapshotWriteFailure_UsesMemoryAndPreservesDigest()
    {
        using var sandbox = new TestSandbox("ap-spill-fallback");
        var source = WriteLargeReplay(sandbox);
        using var store = new ReplayPayloadStore(sandbox.WriteFile("not-a-directory", "unchanged"));
        var protocol = new GameProtocolContext(Path.Combine(TestPaths.AppDirectory, "Protocol"));
        var result = ReplayFrameReader.Read(source, protocol, store);
        Assert.False(store.HasData);
        using var file = File.OpenRead(source);
        Assert.Equal(Convert.ToHexString(SHA256.HashData(file)), result.Sha256);
        Assert.Equal(LargeSize, result.Frames[^1].PayloadLength);
        Assert.Equal(0xCC, result.Frames[^1].Payload[^1]);
    }

    [Fact]
    public void SmallReplay_DoesNotCreateSnapshotAndKeepsPublicArraySemantics()
    {
        using var sandbox = new TestSandbox("ap-small-store");
        using var report = Analyzer.Value.Analyze(sandbox.WriteFile("small", ReplayFixture.Create()));
        Assert.Null(report.AcquireFrameLease());
        var first = report.Frames[0];
        Assert.Same(first.Payload, first.Payload);
        Assert.Equal(first.Payload.Length, first.PayloadLength);
    }

    [Theory]
    [InlineData(4096)]
    [InlineData(4097)]
    [InlineData(196608)]
    [InlineData(196609)]
    [InlineData(196610)]
    [InlineData(393219)]
    public async Task Base64_TransfersEscapingAndPaddingAcrossChunks(int size)
    {
        using var sandbox = new TestSandbox("ap-base64-chunks");
        using var report = new ReplayReport();
        // FB EF BE 编码为连续的 '+'，完全转义后大于单个输出缓冲区。
        var bytes = new byte[size];
        for (int i = 0; i < bytes.Length; i++)
            bytes[i] = (i % 3) switch { 0 => (byte)0xFB, 1 => (byte)0xEF, _ => (byte)0xBE };
        report.Frames.Add(new ProtocolFrame { Payload = bytes });
        report.Frames.Add(new ProtocolFrame { Payload = [0xFB] });
        var path = sandbox.Combine("payload.json");
        long sizeWritten = await ReplayJsonExporter.WriteReportAsync(path, report);
        var text = await File.ReadAllTextAsync(path);
        Assert.Equal(text.Length, sizeWritten);
        using var doc = JsonDocument.Parse(text);
        var frames = doc.RootElement.GetProperty("frames");
        Assert.Equal(JsonSerializer.Serialize(Convert.ToBase64String(bytes)),
            frames[0].GetProperty("payloadBase64").GetRawText());
        Assert.Equal(JsonSerializer.Serialize("+w=="), frames[1].GetProperty("payloadBase64").GetRawText());
    }

    private static string WriteLargeReplay(TestSandbox sandbox)
    {
        var path = sandbox.WriteFile("large", ReplayFixture.Create());
        using var output = new FileStream(path, FileMode.Append);
        var large = new byte[LargeSize];
        large[0] = 0xFB;
        large[1] = 0xEF;
        large[2] = 0xBE;
        large[^2] = 0xEA;
        large[^1] = 0xCC;
        output.Write(ReplayFixture.FrameStream([(30000, large)]));
        return path;
    }
}
