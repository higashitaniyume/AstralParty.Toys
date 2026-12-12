using System.Security.Cryptography;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class ReplayLibraryIndexTests
{
    private const string One = "1800000000000001";
    private const string Two = "1800000000000002";

    private static ReplayLibraryService Create(TestSandbox sandbox, Func<bool>? probe = null) =>
        new(TestPaths.AppDirectory, sandbox.EnsureDirectory("game"), sandbox.EnsureDirectory("profile"))
        {
            GameRunningProbe = probe ?? (() => false)
        };

    private static byte[] Fixture(string id, long finish) =>
        ReplayFixture.Create(new ReplayFixtureOptions { ReplayId = id, FinishTime = finish });

    [Fact]
    public void Refresh_WhenNoMaintenanceNeeded_UsesOneScanAndNoStaleResult()
    {
        using var sandbox = new TestSandbox("ap-library-refresh");
        int probes = 0;
        using var service = Create(sandbox, () => { probes++; return false; });
        service.SaveSettings(new ReplayLibrarySettings { AutoMaintain = true, KeepInGame = 1 });
        sandbox.WriteFile($"game/{One}/{One}", Fixture(One, 1_760_003_600));
        var first = service.Refresh(true, out var noOp);
        Assert.Null(noOp);
        Assert.Equal(1, probes);
        Assert.Equal(One, Assert.Single(first.Entries).ReplayId);
        sandbox.WriteFile($"game/{Two}/{Two}", Fixture(Two, 1_760_004_600));
        var second = service.Refresh(false, out var disabled);
        Assert.Null(disabled);
        Assert.Equal(2, second.GameCount);
        Assert.Equal(2, probes);
        var final = service.Refresh(true, out var message);
        Assert.Contains("归档 1 局", message);
        Assert.Equal(1, final.GameCount);
        Assert.Equal(1, final.LibraryCount);
        Assert.Equal(One, Assert.Single(final.Entries, e => e.InLibrary).ReplayId);
        Assert.Equal(Two, Assert.Single(final.Entries, e => e.InGame).ReplayId);
        Assert.Equal(1, service.Restore([One]).Applied);
        Assert.Equal(2, service.Snapshot().GameCount);
    }

    [Fact]
    public void Snapshot_CachesUnchangedMetaAndEvictsRemovedFilesBeforeReuse()
    {
        using var sandbox = new TestSandbox("ap-library-evict");
        using var service = Create(sandbox);
        var bytes = Fixture(One, 1_760_003_600);
        var path = sandbox.WriteFile($"game/{One}/{One}", bytes);
        var modified = File.GetLastWriteTimeUtc(path);
        var before = Assert.Single(service.Snapshot().Entries).Meta!;
        Assert.Same(before, Assert.Single(service.Snapshot().Entries).Meta);
        File.Delete(path);
        Assert.Empty(service.Snapshot().Entries);
        var next = Fixture(One, 1_760_003_601);
        Assert.Equal(bytes.Length, next.Length);
        File.WriteAllBytes(path, next);
        File.SetLastWriteTimeUtc(path, modified);
        var after = Assert.Single(service.Snapshot().Entries).Meta!;
        Assert.NotSame(before, after);
        Assert.Equal(Convert.ToHexString(SHA256.HashData(next)), after.Sha256);
    }

    [Fact]
    public void Snapshot_UsesLibraryMetadataButGameSizeWhenBothCopiesExist()
    {
        using var sandbox = new TestSandbox("ap-library-shared");
        using var service = Create(sandbox);
        var game = Fixture(One, 1_760_003_600);
        sandbox.WriteFile($"game/{One}/{One}", game);
        var path = sandbox.WriteFile($"profile/replays/{One}/{One}", new byte[] { 7, 8, 9 });
        var first = service.Snapshot();
        var entry = Assert.Single(first.Entries);
        Assert.True(entry.InGame && entry.InLibrary);
        Assert.False(entry.Meta!.Healthy);
        Assert.Equal(3L, entry.Meta.SizeBytes);
        Assert.Equal(game.LongLength, entry.SizeBytes);
        Assert.Equal(game.LongLength, first.LibraryBytes);
        File.WriteAllBytes(path, Fixture(One, 1_760_004_500));
        var changed = Assert.Single(service.Snapshot().Entries);
        Assert.True(changed.Meta!.Healthy);
        Assert.Equal(1_760_004_500L, changed.Meta.FinishTime);
        File.Delete(path);
        var remaining = Assert.Single(service.Snapshot().Entries);
        Assert.True(remaining.InGame && !remaining.InLibrary);
        Assert.Equal(1_760_003_600L, remaining.Meta!.FinishTime);
    }

    [Fact]
    public void DirectoryIndex_RechecksFilesAndRebuildsOnRootSwitchAndExpiry()
    {
        using var sandbox = new TestSandbox("ap-library-index");
        var clock = new ManualClock();
        using var index = new ReplayDirectoryIndex(clock);
        for (int i = 0; i < 70; i++)
        {
            sandbox.WriteFile($"a/{i}/{i}", "a");
            sandbox.WriteFile($"b/{i}/{i}", "bb");
        }
        var a = sandbox.Combine("a");
        var b = sandbox.Combine("b");
        Assert.Equal(70, index.Enumerate(a).Count());
        var file = sandbox.Combine("a", "4", "4");
        File.Delete(file);
        Assert.Equal(69, index.Enumerate(a).Count());
        File.WriteAllText(file, "123456");
        Assert.Equal(6L, Assert.Single(index.Enumerate(a), f => f.Name == "4").Length);
        var files = index.Enumerate(b).ToArray();
        Assert.Equal(70, files.Length);
        Assert.All(files, f => Assert.Equal(2L, f.Length));
        clock.Advance(TimeSpan.FromSeconds(11));
        var rebuilt = index.Enumerate(b).First(f => f.Name == files[0].Name);
        Assert.NotSame(files[0], rebuilt);
        Assert.Empty(index.Enumerate(sandbox.Combine("missing")));
    }

    [Fact]
    public async Task Snapshot_ConcurrentCallersSeeCompleteDataAndLaterRefreshCanRecover()
    {
        using var sandbox = new TestSandbox("ap-library-shared-scan");
        int attempts = 0;
        using var service = Create(sandbox, () => Interlocked.Increment(ref attempts) == 1
            ? throw new IOException("simulated failure") : false);
        sandbox.WriteFile($"game/{One}/{One}", Fixture(One, 1_760_003_600));
        Assert.Throws<IOException>(() => service.Snapshot());
        var start = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var callers = Enumerable.Range(0, 12).Select(async _ =>
        {
            await start.Task;
            return service.Snapshot();
        }).ToArray();
        start.SetResult();
        var results = await Task.WhenAll(callers);
        Assert.All(results, snapshot =>
        {
            Assert.Empty(snapshot.Warnings);
            Assert.True(Assert.Single(snapshot.Entries).Meta!.Healthy);
        });
        sandbox.WriteFile($"game/{Two}/{Two}", Fixture(Two, 1_760_004_600));
        Assert.Equal(new[] { Two, One }, service.Snapshot().Entries.Select(e => e.ReplayId));
    }

    private sealed class ManualClock : TimeProvider
    {
        private long _ticks;
        public override long TimestampFrequency => TimeSpan.TicksPerSecond;
        public override long GetTimestamp() => _ticks;
        public void Advance(TimeSpan span) => _ticks += span.Ticks;
    }
}
