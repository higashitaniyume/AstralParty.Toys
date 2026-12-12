using System.Buffers.Binary;
using System.Security.Cryptography;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class ReplayReaderTests
{
    private static readonly Lazy<ReplayAnalyzer> Analyzer = new(TestPaths.CreateAnalyzer);

    [Fact]
    public void Analyze_CrossesBufferBoundariesAndKeepsPayloadsAfterArchive()
    {
        using var box = new TestSandbox("replay-stream");
        var bytes = new byte[131_073];
        new Random(712).NextBytes(bytes);
        var initial = ReplayFixture.Create();
        var extra = ReplayFixture.FrameStream([(30000, bytes), (30001, []), (30000, [0xFE])]);
        var path = box.WriteFile("sample", [.. initial, .. extra]);
        var report = Analyzer.Value.Analyze(path);
        File.Move(path, box.Combine("moved"));
        Assert.Equal(Convert.ToHexString(SHA256.HashData([.. initial, .. extra])), report.Sha256);
        Assert.Equal(initial.Length, report.Frames[^3].Offset);
        Assert.Equal(bytes, report.Frames[^3].Payload);
        Assert.Equal("CMD 30000", report.Frames[^3].MessageName);
        Assert.Equal("（空载荷）", Analyzer.Value.FormatFrame(report.Frames[^2]));
        Assert.Equal(initial.Length + bytes.Length + 12, report.Frames[^1].Offset);
        Assert.EndsWith("FE", Analyzer.Value.FormatFrame(report.Frames[^1]));
    }

    [Fact]
    public void Analyze_UnreadableSnapshotsDoNotShiftFollowingRounds()
    {
        using var box = new TestSandbox("replay-gaps");
        var bytes = ReplayFixture.Create(new ReplayFixtureOptions { RoundCount = 6 });
        var reference = Analyzer.Value.Analyze(box.WriteFile("reference", bytes));
        var split = reference.Frames.First(x => x.CmdId == 1113).Offset;
        var invalid = ReplayFixture.FrameStream([(1113, [0xff]), (1113, [])]);
        var actual = Analyzer.Value.Analyze(box.WriteFile("gaps", [.. bytes[..split], .. invalid, .. bytes[split..], .. invalid]));
        Assert.Equal(reference.FrameCount + 4, actual.FrameCount);
        Assert.Equal(reference.RoundCount, actual.RoundCount);
        Assert.Equal(reference.TurnCount, actual.TurnCount);
        Assert.Equal(reference.Timeline.Snapshots.Select(x => x.Round), actual.Timeline.Snapshots.Select(x => x.Round));
        Assert.Equal(reference.Performance.SelectMany(p => p.Points).Select(p => p.Damage),
            actual.Performance.SelectMany(p => p.Points).Select(p => p.Damage));
    }

    [Theory]
    [InlineData(0, 0, "无效命令号")]
    [InlineData(1003, -1, "无效载荷长度")]
    [InlineData(1003, 67108865, "无效载荷长度")]
    [InlineData(1003, 67108864, "帧载荷被截断")]
    public void Analyze_RejectsInvalidHeaderBeforeAllocatingPayload(short command, int length, string expected)
    {
        using var box = new TestSandbox("replay-length");
        var header = new byte[6];
        BinaryPrimitives.WriteInt16BigEndian(header, command);
        BinaryPrimitives.WriteInt32BigEndian(header.AsSpan(2), length);
        var path = box.WriteFile("sample", header);
        var error = Assert.Throws<InvalidDataException>(() => Analyzer.Value.Analyze(path));
        Assert.StartsWith(expected, error.Message);
        File.Delete(path);
    }

    [Fact]
    public void Analyze_RejectsTrailingPartialHeaderAtExactOffset()
    {
        using var box = new TestSandbox("replay-header");
        var path = box.WriteFile("short", [0, 1, 0, 0, 0, 0, 1, 2, 3]);
        var error = Assert.Throws<InvalidDataException>(() => Analyzer.Value.Analyze(path));
        Assert.Equal("帧头被截断：offset=0x6，剩余 3 字节。", error.Message);
    }
}
