using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class OfflineTransferTests
{
    [Theory]
    [InlineData(1)]
    [InlineData(4)]
    [InlineData(8)]
    [InlineData(16)]
    public async Task ParallelRanges_ReconstructBytesAndHashWithoutNetwork(int threads)
    {
        using var sandbox = new TestSandbox("ap-transfer-ranges");
        // 512 KiB 首包后至少还剩 16 片，且最后一片不是整缓冲区。
        var payload = new byte[8 * 1024 * 1024 + 257];
        new Random(20261212).NextBytes(payload);
        string expected = Convert.ToHexString(SHA256.HashData(payload)).ToLowerInvariant();
        string target = sandbox.Combine("download.zip");
        string cache = sandbox.EnsureDirectory("resume");
        var handler = new RangeHandler(payload, threads);
        using var http = new HttpClient(handler);
        var result = await WorkshopDownloadEngine.DownloadAsync(http, "https://offline.invalid/package.zip",
            target, cache, null, CancellationToken.None, payload.LongLength, threads, expected);

        Assert.Equal(payload.LongLength, result.SizeBytes);
        Assert.Equal(expected, result.Sha256);
        var actual = await File.ReadAllBytesAsync(target);
        Assert.True(payload.AsSpan().SequenceEqual(actual));
        Assert.Empty(Directory.EnumerateFiles(cache));
        Assert.Equal(threads, handler.Peak);
        int offset = 0;
        foreach (var (start, end) in handler.Ranges.OrderBy(range => range.Start))
        {
            Assert.Equal(offset, start);
            offset = end + 1;
        }
        Assert.Equal(payload.Length, offset);
    }

    private sealed class RangeHandler(byte[] payload, int threads) : HttpMessageHandler
    {
        private readonly TaskCompletionSource _firstWave = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private int _active;
        public int Peak { get; private set; }
        public List<(int Start, int End)> Ranges { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var range = Assert.Single(request.Headers.Range!.Ranges);
            int from = checked((int)range.From!.Value);
            int to = checked((int)range.To!.Value);
            Assert.InRange(to, from, payload.Length - 1);
            lock (Ranges)
            {
                Ranges.Add((from, to));
                Peak = Math.Max(Peak, ++_active);
                if (from != 0 && _active == threads) _firstWave.TrySetResult();
            }
            try
            {
                // 探针独立返回；首批工作线程在此汇合，避免用睡眠长度来推断并发度。
                if (from != 0) await _firstWave.Task.WaitAsync(ct);
                var response = new HttpResponseMessage(HttpStatusCode.PartialContent)
                {
                    Content = new ByteArrayContent(payload, from, to - from + 1)
                };
                response.Content.Headers.ContentRange = new ContentRangeHeaderValue(from, to, payload.Length);
                return response;
            }
            finally
            {
                lock (Ranges) _active--;
            }
        }
    }
}
