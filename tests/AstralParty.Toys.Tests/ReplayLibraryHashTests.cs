using System.Security.Cryptography;
using System.Text.Json;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class ReplayLibraryHashTests
{
    private const string Id = "1800000000009612";

    private static ReplayLibraryService CreateService(TestSandbox sandbox) => new(
        TestPaths.AppDirectory, sandbox.EnsureDirectory("game"), sandbox.EnsureDirectory("profile"));

    [Fact]
    public void Archive_OnlyRemovesByteIdenticalCopy_WithoutReplaySizedAllocations()
    {
        using var sandbox = new TestSandbox("ap-archive-hash");
        var service = CreateService(sandbox);
        var bytes = new byte[4 * 1024 * 1024 + 17];
        bytes[^1] = 1;
        var source = sandbox.WriteFile($"game/{Id}/{Id}", bytes);
        bytes[^1] = 2;
        var target = sandbox.WriteFile($"profile/replays/{Id}/{Id}", bytes);

        // 只有最后一个字节不同，不能只比大小、时间或首个缓冲区。
        var conflict = service.Archive([Id]);
        Assert.Equal(1, conflict.Skipped);
        Assert.True(File.Exists(source));
        Assert.Equal(bytes, File.ReadAllBytes(target));

        File.WriteAllBytes(source, bytes);
        var before = GC.GetAllocatedBytesForCurrentThread();
        var duplicate = service.Archive([Id]);
        var allocated = GC.GetAllocatedBytesForCurrentThread() - before;
        Assert.Equal(1, duplicate.Applied);
        Assert.False(File.Exists(source));
        Assert.Equal(bytes, File.ReadAllBytes(target));
        Assert.True(allocated < bytes.Length, $"重复回放校验分配了 {allocated:N0} 字节");
    }

    [Fact]
    public void Archive_UnreadableLibraryCopy_DoesNotRemoveSource()
    {
        using var sandbox = new TestSandbox("ap-archive-locked");
        var service = CreateService(sandbox);
        var source = sandbox.WriteFile($"game/{Id}/{Id}", "same bytes");
        var target = sandbox.WriteFile($"profile/replays/{Id}/{Id}", "same bytes");

        using var locked = File.Open(target, FileMode.Open, FileAccess.Read, FileShare.None);
        var result = service.Archive([Id]);
        Assert.Equal(1, result.Skipped);
        Assert.Equal(0, result.Applied);
        Assert.Equal("same bytes", File.ReadAllText(source));
    }

    [Fact]
    public void Import_DeduplicatesAndStoresTheVerifiedHash()
    {
        using var sandbox = new TestSandbox("ap-import-hash");
        var service = CreateService(sandbox);
        var bytes = ReplayFixture.Create(new ReplayFixtureOptions { ReplayId = Id });
        var source = sandbox.WriteFile("outside/replay.dat", bytes);
        Assert.Equal(1, service.Import(source).Applied);
        Assert.Equal(1, service.Import(source).Skipped);

        var file = service.LibraryFile(Id);
        Assert.False(File.Exists(file + ".part"));
        Assert.Equal(bytes, File.ReadAllBytes(file));
        using var sidecar = JsonDocument.Parse(File.ReadAllBytes(Path.Combine(service.IndexDirectory, Id + ".json")));
        Assert.Equal(Convert.ToHexString(SHA256.HashData(bytes)), sidecar.RootElement.GetProperty("sha256").GetString());
    }

    [Fact]
    public void Restore_VerifiesCurrentBytesEvenWhenSizeAndTimestampMatchCachedMetadata()
    {
        using var sandbox = new TestSandbox("ap-restore-hash");
        var service = CreateService(sandbox);
        var options = new ReplayFixtureOptions { ReplayId = Id };
        var first = ReplayFixture.Create(options);
        var second = ReplayFixture.Create(options with { FinishTime = options.FinishTime + 1 });
        Assert.Equal(first.Length, second.Length);
        Assert.NotEqual(first, second);
        var source = sandbox.WriteFile($"game/{Id}/{Id}", first);
        Assert.Equal(1, service.Archive([Id]).Applied);

        var target = service.LibraryFile(Id);
        var modified = File.GetLastWriteTimeUtc(target);
        File.WriteAllBytes(target, second);
        File.SetLastWriteTimeUtc(target, modified);
        Assert.Equal(1, service.Restore([Id]).Applied);
        Assert.Equal(second, File.ReadAllBytes(source));
        Assert.False(File.Exists(source + ".part"));
    }
}
