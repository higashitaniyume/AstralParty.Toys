using System.IO.Compression;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using AstralParty.Toys.Services;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class LoaderRecoveryTests
{
    private sealed class Harness : IDisposable
    {
        public TestSandbox Sandbox { get; } = new("toys-loader-recovery");
        public string Game { get; }
        public string Profile { get; }
        public ModManager Manager { get; }
        public Harness()
        {
            Game = Sandbox.EnsureDirectory("game");
            File.WriteAllText(Path.Combine(Game, "AstralParty_CN.exe"), "fake game");
            File.WriteAllText(Path.Combine(Game, "UnityPlayer.dll"), "fake unity");
            Directory.CreateDirectory(Path.Combine(Game, "AstralParty_CN_Data"));
            Profile = Sandbox.EnsureDirectory("profile");
            Manager = new ModManager(Sandbox.Root, Profile);
            Manager.SaveStoredGameDirectory(Game);
        }
        public string Dll => Path.Combine(Game, "version.dll");
        public string Files => Path.Combine(Profile, "install-history", "files");
        public void Install(string version = "9.1.0", bool withCore = false)
            => Manager.InstallPackage(Game, Package(version, withCore: withCore), false);
        public void Dispose() => Sandbox.Dispose();
    }
    private sealed class Handler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        public int Calls { get; private set; }
        public string? Url { get; private set; }
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        { Calls++; Url = request.RequestUri!.AbsoluteUri; return Task.FromResult(respond(request)); }
    }
    private static string Hash(byte[] bytes) => Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
    /// <summary>模拟发布包。<paramref name="withCore"/> = 拆分后的布局：version.dll 是薄代理，
    /// 同目录还有加载器核心 CesiumLoader.dll（旧包没有这个条目）。</summary>
    private static byte[] Package(string version, bool badHash = false, string? extraPath = null, string build = "", bool withCore = false)
    {
        // 拆分后的代理里带着契约导出名 —— 状态判定就是靠这个字符串静态认出"这个 version.dll 需要核心"。
        var proxyText = (withCore ? "CesiumLoaderAbiVersion proxy " : "loader ") + version + build;
        var files = new Dictionary<string, byte[]>
        {
            ["version.dll"] = Encoding.UTF8.GetBytes(proxyText),
            ["version.pdb"] = [9, 1, 5],
            ["AstralParty_ModLoader/doorstop_config.json"] = Encoding.UTF8.GetBytes("{\"sdkVersion\":\"9.0.0\"}"),
            ["AstralParty_ModLoader/sdk/CesiumLoader.SDK.dll"] = [1, 2, 3],
            ["AstralParty_ModLoader/mods/ActivityLogMod/ActivityLogMod.dll"] = Encoding.UTF8.GetBytes("mod " + version),
            ["AstralParty_ModLoader/mods/ActivityLogMod/ActivityLogMod.json"] = Encoding.UTF8.GetBytes("{}")
        };
        if (withCore) files["CesiumLoader.dll"] = Encoding.UTF8.GetBytes("core " + version + build);
        var hashes = files.ToDictionary(p => p.Key, p => Hash(p.Value));
        if (badHash) hashes["version.dll"] = new string('0', 64);
        files["cesium-loader.json"] = JsonSerializer.SerializeToUtf8Bytes(new { version, files = hashes });
        if (extraPath is not null) files[extraPath] = [1];
        using var output = new MemoryStream();
        using (var archive = new ZipArchive(output, ZipArchiveMode.Create, true))
            foreach (var pair in files)
            { using var stream = archive.CreateEntry(pair.Key).Open(); stream.Write(pair.Value); }
        return output.ToArray();
    }
    private static Dictionary<string, string> Snapshot(string directory) => Directory.GetFiles(directory, "*", SearchOption.AllDirectories)
        .ToDictionary(p => Path.GetRelativePath(directory, p), p => Hash(File.ReadAllBytes(p)));

    [Fact]
    public async Task DisableAndRestore_OnlyChangesVersionDll_AndWorksOffline()
    {
        using var h = new Harness(); h.Install();
        File.WriteAllText(Path.Combine(h.Game, "AstralParty_ModLoader", "logs", "session.log"), "preserve log");
        var before = Snapshot(h.Game);
        var original = File.ReadAllBytes(h.Dll);
        h.Manager.DisableLoader(h.Game);
        Assert.False(File.Exists(h.Dll));
        var remaining = Snapshot(h.Game); before.Remove("version.dll");
        Assert.Equal(before.OrderBy(p => p.Key), remaining.OrderBy(p => p.Key));
        Assert.True(h.Manager.GetStatus().LoaderDisabled);
        Assert.Equal("9.1.0", h.Manager.GetStatus().InstalledVersion);
        Assert.True(h.Manager.GetStatus().CanRestoreLoader);
        using var handler = new Handler(_ => throw new Exception("must not fetch"));
        using var http = new HttpClient(handler);
        await h.Manager.RestoreLoaderAsync(h.Game, http);
        Assert.Equal(original, File.ReadAllBytes(h.Dll));
        Assert.Equal(0, handler.Calls);
        Assert.True(h.Manager.GetStatus().LoaderManaged);
        Assert.False(h.Manager.GetStatus().LoaderDisabled);
    }

    [Fact]
    public async Task MissingAllLocalContents_DownloadsPinnedVersionAndCachesIt()
    {
        using var h = new Harness(); h.Install();
        h.Manager.DisableLoader(h.Game);
        foreach (var file in Directory.GetFiles(h.Files)) File.Delete(file);
        using var handler = new Handler(_ => new(HttpStatusCode.OK) { Content = new ByteArrayContent(Package("9.1.0")) });
        using var http = new HttpClient(handler);
        await h.Manager.RestoreLoaderAsync(h.Game, http);
        Assert.Equal(ModManager.VersionPackageUrl("9.1.0"), handler.Url);
        Assert.DoesNotContain("latest", handler.Url!);
        Assert.Equal(Encoding.UTF8.GetBytes("loader 9.1.0"), File.ReadAllBytes(h.Dll));
        Assert.True(h.Manager.GetStatus().LoaderManaged);
        h.Manager.DisableLoader(h.Game);
        await h.Manager.RestoreLoaderAsync(h.Game, http);
        Assert.Equal(1, handler.Calls);
    }

    [Fact]
    public async Task MissingDllBlob_UsesRetainedPackageWithoutNetwork()
    {
        using var h = new Harness(); h.Install(); h.Manager.DisableLoader(h.Game);
        File.Delete(Path.Combine(h.Files, Hash(Encoding.UTF8.GetBytes("loader 9.1.0"))));
        using var handler = new Handler(_ => throw new Exception("must use cached zip"));
        using var http = new HttpClient(handler);
        await h.Manager.RestoreLoaderAsync(h.Game, http);
        Assert.Equal(0, handler.Calls);
    }

    [Fact]
    public async Task LegacyManualDllDeletion_DownloadsAndPreservesOtherFiles()
    {
        using var h = new Harness(); h.Install();
        // No history at all, as with an installation from an older Toys.
        Directory.Delete(Path.Combine(h.Profile, "install-history"), true);
        File.Delete(h.Dll);
        var before = Snapshot(h.Game);
        Assert.True(h.Manager.GetStatus().CanRestoreLoader);
        using var http = new HttpClient(new Handler(_ => new(HttpStatusCode.OK) { Content = new ByteArrayContent(Package("9.1.0")) }));
        await h.Manager.RestoreLoaderAsync(h.Game, http);
        var after = Snapshot(h.Game); after.Remove("version.dll");
        Assert.Equal(before.OrderBy(p => p.Key), after.OrderBy(p => p.Key));
    }

    [Theory]
    [InlineData("9.2.0", false)]
    [InlineData("9.1.0", true)]
    public async Task OnlineWrongVersionOrHash_DoesNotRestore(string version, bool badHash)
    {
        using var h = new Harness(); h.Install(); h.Manager.DisableLoader(h.Game);
        foreach (var file in Directory.GetFiles(h.Files)) File.Delete(file);
        using var http = new HttpClient(new Handler(_ => new(HttpStatusCode.OK) { Content = new ByteArrayContent(Package(version, badHash)) }));
        await Assert.ThrowsAsync<InvalidDataException>(() => h.Manager.RestoreLoaderAsync(h.Game, http));
        Assert.False(File.Exists(h.Dll));
        Assert.True(h.Manager.GetStatus().LoaderDisabled);
    }

    [Fact]
    public async Task ReleaseNotFound_DoesNotInstallLatest()
    {
        using var h = new Harness(); h.Install(); h.Manager.DisableLoader(h.Game);
        foreach (var file in Directory.GetFiles(h.Files)) File.Delete(file);
        using var handler = new Handler(_ => new(HttpStatusCode.NotFound));
        using var http = new HttpClient(handler);
        await Assert.ThrowsAsync<HttpRequestException>(() => h.Manager.RestoreLoaderAsync(h.Game, http));
        Assert.Equal(1, handler.Calls);
        Assert.False(File.Exists(h.Dll));
    }

    [Fact]
    public async Task UpdatingWhileDisabled_StaysDisabled_ThenRestoresNewVersion()
    {
        using var h = new Harness(); h.Install(); h.Manager.DisableLoader(h.Game);
        h.Manager.InstallPackage(h.Game, Package("9.2.0"), false);
        Assert.False(File.Exists(h.Dll));
        Assert.Equal("9.2.0", h.Manager.GetStatus().InstalledVersion);
        using var http = new HttpClient(new Handler(_ => throw new Exception("use retained new DLL")));
        await h.Manager.RestoreLoaderAsync(h.Game, http);
        Assert.Equal(Encoding.UTF8.GetBytes("loader 9.2.0"), File.ReadAllBytes(h.Dll));
    }

    [Fact]
    public void History_RetainsPreviousModContentsAndOperationResults()
    {
        using var h = new Harness(); h.Install();
        var source = h.Sandbox.WriteFile("Custom.dll", new byte[] { 1, 4 });
        h.Manager.ImportMod(h.Game, source);
        File.WriteAllBytes(source, [5, 8]);
        h.Manager.ImportMod(h.Game, source);
        Assert.Equal(new byte[] { 1, 4 }, File.ReadAllBytes(Path.Combine(h.Files, Hash([1, 4]))));
        Assert.Equal(new byte[] { 5, 8 }, File.ReadAllBytes(Path.Combine(h.Files, Hash([5, 8]))));
        var operations = Directory.GetFiles(Path.Combine(h.Profile, "install-history", "games"), "*.json", SearchOption.AllDirectories)
            .Where(p => Path.GetFileName(p) != "current.json").Select(File.ReadAllText).ToArray();
        Assert.Equal(3, operations.Length);
        Assert.All(operations, text => Assert.Contains("\"done\"", text));
    }

    [Fact]
    public void BackupFailure_PreventsDeletion()
    {
        using var h = new Harness(); h.Install();
        var blob = Path.Combine(h.Files, Hash(File.ReadAllBytes(h.Dll)));
        File.Delete(blob); Directory.CreateDirectory(blob);
        var failure = Record.Exception(() => h.Manager.DisableLoader(h.Game));
        Assert.True(failure is IOException or UnauthorizedAccessException);
        Assert.True(File.Exists(h.Dll));
    }

    [Fact]
    public async Task MultipleGames_RestoreTheirOwnVersions()
    {
        using var h = new Harness(); h.Install(); h.Manager.DisableLoader(h.Game);
        var other = h.Sandbox.EnsureDirectory("other");
        File.WriteAllText(Path.Combine(other, "AstralParty_CN.exe"), "fake");
        File.WriteAllText(Path.Combine(other, "UnityPlayer.dll"), "fake unity");
        Directory.CreateDirectory(Path.Combine(other, "AstralParty_CN_Data"));
        h.Manager.InstallPackage(other, Package("9.3.0"), false); h.Manager.DisableLoader(other);
        using var http = new HttpClient(new Handler(_ => throw new Exception("offline")));
        await h.Manager.RestoreLoaderAsync(h.Game, http);
        await h.Manager.RestoreLoaderAsync(other, http);
        Assert.Equal(Encoding.UTF8.GetBytes("loader 9.1.0"), File.ReadAllBytes(h.Dll));
        Assert.Equal(Encoding.UTF8.GetBytes("loader 9.3.0"), File.ReadAllBytes(Path.Combine(other, "version.dll")));
    }

    [Fact]
    public void PruneHistory_RemovesOldOperationsAndUnreferencedBlobs()
    {
        using var h = new Harness(); h.Install();
        var history = Path.Combine(h.Profile, "install-history");
        var gameDir = Assert.Single(Directory.GetDirectories(Path.Combine(history, "games")));
        var operations = Directory.CreateDirectory(Path.Combine(gameDir, "operations")).FullName;

        // 一条很久以前的操作记录 + 一个没人引用的备份
        var oldOperation = Path.Combine(operations,
            DateTime.UtcNow.AddDays(-90).ToString("yyyyMMddTHHmmssfffffff") + "-" + Guid.NewGuid().ToString("N") + ".json");
        File.WriteAllText(oldOperation, "{\"action\":\"install\",\"state\":\"done\"}");
        File.SetLastWriteTimeUtc(oldOperation, DateTime.UtcNow.AddDays(-90));
        var orphan = Path.Combine(h.Files, new string('b', 64));
        Directory.CreateDirectory(h.Files);
        File.WriteAllBytes(orphan, new byte[] { 1, 2, 3 });
        File.SetLastWriteTimeUtc(orphan, DateTime.UtcNow.AddDays(-30));
        var referencedBlobs = Directory.GetFiles(h.Files).Length - 1;

        var result = h.Manager.PruneHistory(TimeSpan.FromDays(30), keepOperationsPerGame: 1, blobGrace: TimeSpan.FromDays(7));

        Assert.False(File.Exists(oldOperation));
        Assert.False(File.Exists(orphan));
        Assert.True(File.Exists(Path.Combine(gameDir, "current.json")), "当前安装快照必须保留");
        Assert.Equal(referencedBlobs, Directory.GetFiles(h.Files).Length);   // 当前安装引用的备份一个都不能少
        Assert.Equal(1, result.RemovedOperations);
        Assert.Equal(1, result.RemovedBlobs);
        Assert.True(result.FreedBytes > 0);
    }

    [Fact]
    public void PruneHistory_KeepsNewestOperationsEvenWhenTheyAreOld()
    {
        using var h = new Harness(); h.Install();
        var history = Path.Combine(h.Profile, "install-history");
        var gameDir = Assert.Single(Directory.GetDirectories(Path.Combine(history, "games")));
        var operations = Directory.CreateDirectory(Path.Combine(gameDir, "operations")).FullName;

        var names = new List<string>();
        foreach (var days in new[] { 90, 60, 30 })
        {
            var name = Path.Combine(operations,
                DateTime.UtcNow.AddDays(-days).ToString("yyyyMMddTHHmmssfffffff") + "-" + Guid.NewGuid().ToString("N") + ".json");
            File.WriteAllText(name, "{\"action\":\"install\",\"state\":\"done\"}");
            File.SetLastWriteTimeUtc(name, DateTime.UtcNow.AddDays(-days));
            names.Add(name);
        }

        // h.Install() 自己也留下一条「最新」的操作记录，所以这里保留 3 条 = 安装记录 + 最近两天的两条
        var result = h.Manager.PruneHistory(TimeSpan.Zero, keepOperationsPerGame: 3, blobGrace: TimeSpan.FromDays(7));

        Assert.False(File.Exists(names[0]), "最旧的一条应被删掉");
        Assert.True(File.Exists(names[1]));
        Assert.True(File.Exists(names[2]));
        Assert.Equal(1, result.RemovedOperations);
    }

    [Fact]
    public void RetainedVersions_ListPackageBackedVersions_AndRollbackRestoresThem()
    {
        using var h = new Harness(); h.Install("9.1.0");
        h.Manager.InstallPackage(h.Game, Package("9.2.0"), false);

        var versions = h.Manager.GetRetainedVersions(h.Game);
        Assert.Contains(versions, v => v.Version == "9.1.0" && v.PackageAvailable);
        Assert.Contains(versions, v => v.Version == "9.2.0" && v.Current);

        var message = h.Manager.RollbackLoader(h.Game, "9.1.0");
        Assert.Contains("9.1.0", message);
        Assert.Equal(Encoding.UTF8.GetBytes("loader 9.1.0"), File.ReadAllBytes(h.Dll));
        Assert.Equal("9.1.0", h.Manager.GetStatus().InstalledVersion);

        // 回滚本身也是一次安装：刚回滚掉的 9.2.0 仍留在历史里，可以再滚回去
        var after = h.Manager.GetRetainedVersions(h.Game);
        Assert.Contains(after, v => v.Version == "9.2.0" && v.PackageAvailable && !v.Current);
        Assert.Contains(after, v => v.Version == "9.1.0" && v.Current);
    }

    [Fact]
    public void RollbackLoader_RejectsCurrentUnknownAndPackageLessVersions()
    {
        using var h = new Harness(); h.Install("9.1.0");
        h.Manager.InstallPackage(h.Game, Package("9.2.0"), false);

        Assert.Throws<InvalidOperationException>(() => h.Manager.RollbackLoader(h.Game, "9.2.0"));
        Assert.Throws<InvalidOperationException>(() => h.Manager.RollbackLoader(h.Game, "0.0.1"));

        // 删掉 9.1.0 的发布包备份后：只剩记录，不再列为可回滚
        var entry = h.Manager.GetRetainedVersions(h.Game).First(v => v.Version == "9.1.0");
        File.Delete(Path.Combine(h.Files, entry.PackageHash));
        Assert.False(h.Manager.GetRetainedVersions(h.Game).First(v => v.Version == "9.1.0").PackageAvailable);
        Assert.Throws<InvalidOperationException>(() => h.Manager.RollbackLoader(h.Game, "9.1.0"));
        Assert.Equal(Encoding.UTF8.GetBytes("loader 9.2.0"), File.ReadAllBytes(h.Dll));
    }

    [Fact]
    public void RetainedVersions_IgnorePackagesWhoseManifestVersionDiffers()
    {
        using var h = new Harness(); h.Install("9.1.0");
        h.Manager.InstallPackage(h.Game, Package("9.2.0"), false);

        // 模拟「版本号被外部改过、但发布包哈希还是上一版」：把一条操作记录里的 9.2.0 改成 9.3.0
        var historyGames = Path.Combine(h.Profile, "install-history", "games");
        var operation = Directory.GetFiles(historyGames, "*.json", SearchOption.AllDirectories)
            .Single(path => Path.GetFileName(path) != "current.json"
                            && File.ReadAllText(path).Contains("\"Version\": \"9.2.0\""));
        File.WriteAllText(operation,
            File.ReadAllText(operation).Replace("\"Version\": \"9.2.0\"", "\"Version\": \"9.3.0\""));

        var versions = h.Manager.GetRetainedVersions(h.Game);
        var mismatched = versions.Single(v => v.Version == "9.3.0");
        Assert.False(mismatched.Current);
        Assert.False(mismatched.PackageAvailable, "发布包属于 9.2.0，不能拿来装 9.3.0");
        Assert.Contains(versions, v => v.Version == "9.2.0" && v.Current && v.PackageAvailable);

        // 不会走到 InvalidDataException（调试器里看到的「未处理异常」），而是明确的「没有完整发布包」
        var failure = Assert.Throws<InvalidOperationException>(() => h.Manager.RollbackLoader(h.Game, "9.3.0"));
        Assert.Contains("没有完整发布包", failure.Message);
    }

    [Fact]
    public async Task ExistingForeignDll_IsNeverOverwrittenByRecovery()
    {
        using var h = new Harness(); h.Install(); h.Manager.DisableLoader(h.Game);
        File.WriteAllText(h.Dll, "foreign");
        await Assert.ThrowsAsync<InvalidOperationException>(() => h.Manager.RestoreLoaderAsync(h.Game));
        Assert.Equal("foreign", File.ReadAllText(h.Dll));
    }

    [Fact]
    public void UnsafePackage_IsRejectedBeforeMutatingGame()
    {
        using var h = new Harness();
        Assert.Throws<InvalidDataException>(() => h.Manager.InstallPackage(h.Game, Package("9.1.0", extraPath: "../escape"), false));
        Assert.False(File.Exists(h.Dll));
    }

    [Fact]
    public async Task SameVersionDifferentReleaseBuild_UsesReleaseHashAndRemainsManaged()
    {
        using var h = new Harness(); h.Install(); h.Manager.DisableLoader(h.Game);
        foreach (var file in Directory.GetFiles(h.Files)) File.Delete(file);
        var manifestPath = Path.Combine(h.Game, ModManager.LoaderFolderName, ModManager.InstalledManifestFileName);
        var originalManifest = File.ReadAllBytes(manifestPath);
        using var handler = new Handler(_ => new(HttpStatusCode.OK) { Content = new ByteArrayContent(Package("9.1.0", build: " release-build")) });
        using var http = new HttpClient(handler);
        await h.Manager.RestoreLoaderAsync(h.Game, http);
        Assert.Equal(originalManifest, File.ReadAllBytes(manifestPath));
        Assert.True(h.Manager.GetStatus().LoaderManaged);
        h.Manager.DisableLoader(h.Game);
        await h.Manager.RestoreLoaderAsync(h.Game, http);
        Assert.Equal(1, handler.Calls);
        Assert.Equal(Encoding.UTF8.GetBytes("loader 9.1.0 release-build"), File.ReadAllBytes(h.Dll));
    }

    [Fact]
    public void MissingManifest_DoesNotBypassDowngradeProtection()
    {
        using var h = new Harness(); h.Install("9.2.0"); h.Manager.DisableLoader(h.Game);
        File.Delete(Path.Combine(h.Game, ModManager.LoaderFolderName, ModManager.InstalledManifestFileName));
        Assert.Throws<InvalidOperationException>(() => h.Manager.InstallPackage(h.Game, Package("9.1.0"), false));
        Assert.False(File.Exists(h.Dll));
    }

    [Fact]
    public void EmbeddedManifestWriteFailure_IsReportedAsFailedInstallation()
    {
        using var h = new Harness(); h.Install();
        var manifest = Path.Combine(h.Game, ModManager.LoaderFolderName, ModManager.InstalledManifestFileName);
        File.Delete(manifest); Directory.CreateDirectory(manifest);
        Assert.Throws<IOException>(() => h.Manager.Install(h.Game, false, allowDowngrade: true));
        var failed = Directory.GetFiles(Path.Combine(h.Profile, "install-history", "games"), "*.json", SearchOption.AllDirectories)
            .Select(File.ReadAllText).Where(s => s.Contains("\"failed\""));
        Assert.Single(failed);
    }

    [Fact]
    public void PartialInstallFailure_RecordsFailedOperationAndKeepsInputFiles()
    {
        using var h = new Harness(); h.Install();
        var sdkDll = Path.Combine(h.Game, ModManager.LoaderFolderName, "sdk", ModManager.SdkDllName);
        File.Delete(sdkDll); Directory.CreateDirectory(sdkDll);
        Assert.Throws<IOException>(() => h.Manager.InstallPackage(h.Game, Package("9.2.0"), false));
        Assert.True(File.Exists(Path.Combine(h.Files, Hash(Encoding.UTF8.GetBytes("loader 9.2.0")))));
        var failed = Directory.GetFiles(Path.Combine(h.Profile, "install-history", "games"), "*.json", SearchOption.AllDirectories)
            .Select(File.ReadAllText).Where(s => s.Contains("\"failed\""));
        Assert.Single(failed);
    }

    [Theory]
    [InlineData("")]
    [InlineData("latest")]
    [InlineData("../../file")]
    public void UnknownOrInvalidVersion_CannotGenerateDownloadUrl(string version) => Assert.Throws<InvalidOperationException>(() => ModManager.VersionPackageUrl(version));

    // ============================== 加速镜像源下载测试 ==============================

    [Fact]
    public async Task RestoreLoaderAsync_WithGhProxyMirror_AppliesMirrorPrefix()
    {
        using var h = new Harness(); h.Install();
        h.Manager.DisableLoader(h.Game);
        foreach (var file in Directory.GetFiles(h.Files)) File.Delete(file);
        using var handler = new Handler(_ => new(HttpStatusCode.OK) { Content = new ByteArrayContent(Package("9.1.0")) });
        using var http = new HttpClient(handler);
        await h.Manager.RestoreLoaderAsync(h.Game, "gh-proxy", null, http);
        Assert.Equal("https://gh-proxy.com/" + ModManager.VersionPackageUrl("9.1.0"), handler.Url);
        Assert.Equal(Encoding.UTF8.GetBytes("loader 9.1.0"), File.ReadAllBytes(h.Dll));
    }

    [Fact]
    public async Task RestoreLoaderAsync_WithGhFastMirror_AppliesMirrorPrefix()
    {
        using var h = new Harness(); h.Install();
        h.Manager.DisableLoader(h.Game);
        foreach (var file in Directory.GetFiles(h.Files)) File.Delete(file);
        using var handler = new Handler(_ => new(HttpStatusCode.OK) { Content = new ByteArrayContent(Package("9.1.0")) });
        using var http = new HttpClient(handler);
        await h.Manager.RestoreLoaderAsync(h.Game, "ghfast", null, http);
        Assert.Equal("https://ghfast.top/" + ModManager.VersionPackageUrl("9.1.0"), handler.Url);
    }

    [Fact]
    public async Task RestoreLoaderAsync_WithCustomMirror_AppliesCustomPrefix()
    {
        using var h = new Harness(); h.Install();
        h.Manager.DisableLoader(h.Game);
        foreach (var file in Directory.GetFiles(h.Files)) File.Delete(file);
        using var handler = new Handler(_ => new(HttpStatusCode.OK) { Content = new ByteArrayContent(Package("9.1.0")) });
        using var http = new HttpClient(handler);
        await h.Manager.RestoreLoaderAsync(h.Game, "custom", "https://mirror.example.com", http);
        Assert.Equal("https://mirror.example.com/" + ModManager.VersionPackageUrl("9.1.0"), handler.Url);
    }

    [Fact]
    public async Task RestoreLoaderAsync_WithDirect_LeavesUrlUnchanged()
    {
        using var h = new Harness(); h.Install();
        h.Manager.DisableLoader(h.Game);
        foreach (var file in Directory.GetFiles(h.Files)) File.Delete(file);
        using var handler = new Handler(_ => new(HttpStatusCode.OK) { Content = new ByteArrayContent(Package("9.1.0")) });
        using var http = new HttpClient(handler);
        await h.Manager.RestoreLoaderAsync(h.Game, "direct", null, http);
        Assert.Equal(ModManager.VersionPackageUrl("9.1.0"), handler.Url);
    }

    [Theory]
    [InlineData("cnb", null, "https://cnb.cool/aspatoys/CesiumLoader/-/releases/latest/download/cesium-loader.zip")]
    [InlineData("gh-proxy", null, "https://gh-proxy.com/https://github.com/higashitaniyume/CesiumLoader/releases/latest/download/cesium-loader.zip")]
    [InlineData("ghfast", null, "https://ghfast.top/https://github.com/higashitaniyume/CesiumLoader/releases/latest/download/cesium-loader.zip")]
    [InlineData("custom", "https://mirror.example.com", "https://mirror.example.com/https://github.com/higashitaniyume/CesiumLoader/releases/latest/download/cesium-loader.zip")]
    [InlineData("direct", null, "https://github.com/higashitaniyume/CesiumLoader/releases/latest/download/cesium-loader.zip")]
    [InlineData(null, null, "https://github.com/higashitaniyume/CesiumLoader/releases/latest/download/cesium-loader.zip")]
    public async Task DownloadLatestPackageAsync_AppliesMirrorsCorrectly(string? mirrorType, string? customUrl, string expectedUrl)
    {
        using var h = new Harness();
        using var handler = new Handler(_ => new(HttpStatusCode.OK) { Content = new ByteArrayContent(Package("9.2.0")) });
        using var http = new HttpClient(handler);
        var bytes = await h.Manager.DownloadLatestPackageAsync(mirrorType, customUrl, http);
        Assert.Equal(expectedUrl, handler.Url);
        var manifest = ModManager.ParsePackageManifest(bytes);
        Assert.Equal("9.2.0", manifest?.Version);
    }

    // ────────── 拆分后的「代理 + 核心」布局 ──────────

    [Fact]
    public void MissingCore_IsReportedOnlyForTheSplitProxy()
    {
        using var split = new Harness();
        split.Install(withCore: true);
        var status = split.Manager.GetStatus();
        Assert.True(status.LoaderRequiresCore);
        Assert.True(status.CorePresent);
        Assert.False(status.CoreMissing);

        File.Delete(Path.Combine(split.Game, ModManager.CoreDllName));
        status = split.Manager.GetStatus();
        Assert.True(status.CoreMissing, "代理在、核心缺时必须报出来");
        Assert.True(status.CanRestoreLoader, "核心缺失也要能一键恢复");
        Assert.Contains("CesiumLoader.dll", status.Message);

        // 旧版单 DLL 安装没有核心文件也是完整的 —— 不能误报
        using var legacy = new Harness();
        legacy.Install();
        var legacyStatus = legacy.Manager.GetStatus();
        Assert.False(legacyStatus.LoaderRequiresCore);
        Assert.False(legacyStatus.CoreMissing);
    }

    [Fact]
    public async Task MissingCore_IsRestoredOfflineWithTheProxyLeftInPlace()
    {
        using var h = new Harness();
        h.Install(withCore: true);
        var core = Path.Combine(h.Game, ModManager.CoreDllName);
        var coreBytes = File.ReadAllBytes(core);
        var proxyBefore = File.ReadAllBytes(h.Dll);
        File.Delete(core);
        // 连核心的备份 blob 也删掉，逼它从缓存下来的发布包里取
        File.Delete(Path.Combine(h.Files, Hash(coreBytes)));

        using var handler = new Handler(_ => throw new Exception("must not fetch"));
        using var http = new HttpClient(handler);
        var message = await h.Manager.RestoreLoaderAsync(h.Game, http);

        Assert.Equal(0, handler.Calls);
        Assert.Equal(coreBytes, File.ReadAllBytes(core));
        Assert.Equal(proxyBefore, File.ReadAllBytes(h.Dll));   // 代理原样没动
        Assert.Contains("CesiumLoader.dll", message);
        Assert.False(h.Manager.GetStatus().CoreMissing);
    }

    [Fact]
    public async Task DamagedCore_IsReplacedFromLocalBlob()
    {
        using var h = new Harness();
        h.Install(withCore: true);
        var core = Path.Combine(h.Game, ModManager.CoreDllName);
        var coreBytes = File.ReadAllBytes(core);
        File.WriteAllBytes(core, [0, 0, 0]);   // 模拟被杀软截断 / 被替换
        Assert.True(h.Manager.GetStatus().CoreMissing);

        using var handler = new Handler(_ => throw new Exception("must not fetch"));
        using var http = new HttpClient(handler);
        await h.Manager.RestoreLoaderAsync(h.Game, http);

        Assert.Equal(0, handler.Calls);
        Assert.Equal(coreBytes, File.ReadAllBytes(core));
        Assert.False(h.Manager.GetStatus().CoreMissing);
    }

    [Fact]
    public void Uninstall_RemovesTheCoreDllToo()
    {
        using var h = new Harness();
        h.Install(withCore: true);
        var core = Path.Combine(h.Game, ModManager.CoreDllName);
        Assert.True(File.Exists(core));

        h.Manager.Uninstall(h.Game, force: false);

        Assert.False(File.Exists(core), "卸载要连核心一起清掉，不能留个 ~1 MB 的死文件");
        Assert.False(File.Exists(h.Dll));
    }

    [Fact]
    public async Task InstallDisableRestoreAndImport_IgnoreUnrelatedOver2GiBThirdPartyModFiles()
    {
        using var h = new Harness();
        h.Install("9.1.0");

        var thirdPartyDir = Directory.CreateDirectory(Path.Combine(h.Game, ModManager.LoaderFolderName, ModManager.ModsFolderName, "ThirdPartyBigMod")).FullName;
        var hugeFile = Path.Combine(thirdPartyDir, "huge-data.bin");
        using (var fs = new FileStream(hugeFile, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            fs.SetLength(2L * 1024 * 1024 * 1024 + 4096);

        var blobsBefore = Directory.GetFiles(h.Files).ToHashSet(StringComparer.OrdinalIgnoreCase);

        // 升级加载器、停用、恢复以及导入其它模组，均不应扫描/读取/复制第三方 > 2 GiB 文件
        h.Manager.InstallPackage(h.Game, Package("9.2.0"), false);
        h.Manager.DisableLoader(h.Game);
        await h.Manager.RestoreLoaderAsync(h.Game);

        var customDll = h.Sandbox.WriteFile("CustomMod.dll", [7, 8, 9]);
        h.Manager.ImportMod(h.Game, customDll);

        Assert.True(File.Exists(hugeFile));
        Assert.Equal(2L * 1024 * 1024 * 1024 + 4096, new FileInfo(hugeFile).Length);

        // 没有任何大文件被写进 install-history/files
        foreach (var blob in Directory.GetFiles(h.Files))
        {
            if (!blobsBefore.Contains(blob))
                Assert.True(new FileInfo(blob).Length < 1024 * 1024, $"不应缓存无关大文件到 {blob}");
        }
    }

    [Fact]
    public void Uninstall_SkipsOversizedThirdPartyModFile_AndRetainsSmallModFile()
    {
        using var h = new Harness();
        h.Install("9.1.0");

        var bigDir = Directory.CreateDirectory(Path.Combine(h.Game, ModManager.LoaderFolderName, ModManager.ModsFolderName, "ThirdPartyBigMod")).FullName;
        var hugeFile = Path.Combine(bigDir, "recording.bin");
        using (var fs = new FileStream(hugeFile, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            fs.SetLength(2L * 1024 * 1024 * 1024 + 4096);

        var smallDir = Directory.CreateDirectory(Path.Combine(h.Game, ModManager.LoaderFolderName, ModManager.ModsFolderName, "ThirdPartySmallMod")).FullName;
        var smallBytes = Encoding.UTF8.GetBytes("keep small third-party mod in history");
        File.WriteAllBytes(Path.Combine(smallDir, "ThirdPartySmallMod.dll"), smallBytes);

        var result = h.Manager.Uninstall(h.Game, force: false);
        Assert.True(result.RemovedDll);
        Assert.True(result.RemovedConfig);
        Assert.True(File.Exists(Path.Combine(h.Files, Hash(smallBytes))));
        Assert.All(Directory.GetFiles(h.Files), blob => Assert.True(new FileInfo(blob).Length < 1024 * 1024));
    }

    [Fact]
    public void CacheFile_StreamsMultiChunkAndHashesOver2GiBFile()
    {
        using var h = new Harness();
        var data = new byte[256 * 1024 + 123];
        new Random(42).NextBytes(data);
        var multiChunkFile = h.Sandbox.WriteFile("multi-chunk.bin", data);

        var hash = h.Manager.CacheFile(multiChunkFile);
        var blobPath = Path.Combine(h.Files, hash);
        Assert.Equal(Hash(data), hash);
        Assert.Equal(data, File.ReadAllBytes(blobPath));

        // 命中缓存时直接复用，不重写目标 blob
        var originalTimestamp = new DateTime(2025, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        File.SetLastWriteTimeUtc(blobPath, originalTimestamp);
        var secondHash = h.Manager.CacheFile(multiChunkFile);
        Assert.Equal(hash, secondHash);
        Assert.Equal(originalTimestamp, File.GetLastWriteTimeUtc(blobPath));

        // 流式哈希可正常处理超过 2 GiB 的文件（不再受 File.ReadAllBytes 的 2 GiB 上限限制）
        var hugeFile = Path.Combine(h.Sandbox.Root, "over-2gb-stream.bin");
        using (var fs = new FileStream(hugeFile, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            fs.SetLength(2L * 1024 * 1024 * 1024 + 4096);
        var over2GbHash = ModManager.HashFile(hugeFile);
        Assert.Equal(64, over2GbHash.Length);
    }

    [Fact]
    public void BackupFailure_IncludesRelativePathAndFileSizeInException()
    {
        using var h = new Harness();
        h.Install("9.1.0");

        // 让内置 mod 的当前文件对应 blob 变成目录，触发升级前备份失败
        var modRelative = "AstralParty_ModLoader/mods/ActivityLogMod/ActivityLogMod.dll";
        var modPath = Path.Combine(h.Game, modRelative.Replace('/', Path.DirectorySeparatorChar));
        var modBytes = File.ReadAllBytes(modPath);
        var blob = Path.Combine(h.Files, Hash(modBytes));
        File.Delete(blob);
        Directory.CreateDirectory(blob);

        var ex = Assert.Throws<IOException>(() => h.Manager.InstallPackage(h.Game, Package("9.2.0"), false));
        Assert.Contains(modRelative, ex.Message);
        Assert.Contains("B", ex.Message);
    }

    /// <summary>按真实发布包顺序构造 ZIP：mods/*、sdk/*、cesium-loader.json 排在 CesiumLoader.dll 与 version.dll 之前。</summary>
    private static byte[] ReleaseOrderedPackage(string version, string sdkVersion)
    {
        var entries = new List<(string Path, byte[] Bytes)>
        {
            ("AstralParty_ModLoader/doorstop_config.json", Encoding.UTF8.GetBytes($"{{\"sdkVersion\":\"{sdkVersion}\"}}")),
            ("AstralParty_ModLoader/mods/ActivityLogMod/ActivityLogMod.dll", Encoding.UTF8.GetBytes("mod " + version)),
            ("AstralParty_ModLoader/mods/ActivityLogMod/ActivityLogMod.json", Encoding.UTF8.GetBytes($"{{\"id\":\"ActivityLogMod\",\"version\":\"{version}\",\"sdkVersion\":\"{sdkVersion}\"}}")),
            ("AstralParty_ModLoader/sdk/CesiumLoader.SDK.dll", Encoding.UTF8.GetBytes("sdk " + version)),
            ("CesiumLoader.dll", Encoding.UTF8.GetBytes("core " + version)),
            ("version.dll", Encoding.UTF8.GetBytes("CesiumLoaderAbiVersion proxy " + version))
        };
        var hashes = entries.ToDictionary(e => e.Path, e => Hash(e.Bytes));
        var manifestBytes = JsonSerializer.SerializeToUtf8Bytes(new { version, files = hashes });
        // 真实发布包里 cesium-loader.json 排在 CesiumLoader.dll / version.dll 之前
        entries.Insert(4, ("cesium-loader.json", manifestBytes));

        using var output = new MemoryStream();
        using (var archive = new ZipArchive(output, ZipArchiveMode.Create, true))
        {
            foreach (var (path, bytes) in entries)
            {
                using var stream = archive.CreateEntry(path).Open();
                stream.Write(bytes);
            }
        }
        return output.ToArray();
    }

    [Fact]
    public void InstallPackage_WhenCoreDllLocked_LeavesModsSdkConfigAndManifestIntact()
    {
        using var h = new Harness();
        h.Manager.InstallPackage(h.Game, ReleaseOrderedPackage("9.1.0", "9.1.0"), overwriteDll: false);
        var snapshotBefore = Snapshot(h.Game);

        // 模拟游戏运行中映射占用 CesiumLoader.dll（允许读，拒绝写）
        var corePath = Path.Combine(h.Game, ModManager.CoreDllName);
        using (var lockStream = new FileStream(corePath, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            Assert.Throws<IOException>(() =>
                h.Manager.InstallPackage(h.Game, ReleaseOrderedPackage("9.2.0", "9.2.0"), overwriteDll: false));
        }

        // 游戏目录里任何文件都不能被半途改写（杜绝 mod/SDK/清单变新版而 DLL 与 doorstop_config 卡旧版）
        Assert.Equal(snapshotBefore, Snapshot(h.Game));
        var status = h.Manager.GetStatus();
        Assert.True(status.LoaderManaged);
        Assert.False(status.CoreMissing);
        Assert.Equal("9.1.0", status.InstalledVersion);
        Assert.Equal("9.1.0", status.InstalledSdkVersion);
    }

    [Fact]
    public void InstallPackage_WhenProxyDllLocked_LeavesCoreModsSdkConfigAndManifestIntact()
    {
        using var h = new Harness();
        h.Manager.InstallPackage(h.Game, ReleaseOrderedPackage("9.1.0", "9.1.0"), overwriteDll: false);
        var snapshotBefore = Snapshot(h.Game);

        using (var lockStream = new FileStream(h.Dll, FileMode.Open, FileAccess.Read, FileShare.Read))
        {
            Assert.Throws<IOException>(() =>
                h.Manager.InstallPackage(h.Game, ReleaseOrderedPackage("9.2.0", "9.2.0"), overwriteDll: false));
        }

        Assert.Equal(snapshotBefore, Snapshot(h.Game));
        var status = h.Manager.GetStatus();
        Assert.True(status.LoaderManaged);
        Assert.False(status.CoreMissing);
        Assert.Equal("9.1.0", status.InstalledVersion);
        Assert.Equal("9.1.0", status.InstalledSdkVersion);
    }

    [Fact]
    public void TornInstallMismatch_UnmanagedProxyWithMismatchedCore_DoesNotReportCanRestoreLoader()
    {
        using var h = new Harness();
        h.Manager.InstallPackage(h.Game, ReleaseOrderedPackage("9.1.0", "9.1.0"), overwriteDll: false);

        // 构造历史半途撕裂现场：清单已变成 9.2.0，而盘上 version.dll / CesiumLoader.dll 仍是 9.1.0
        using (var pkgStream = new MemoryStream(ReleaseOrderedPackage("9.2.0", "9.2.0")))
        using (var archive = new ZipArchive(pkgStream, ZipArchiveMode.Read))
        {
            using var ms = new MemoryStream();
            archive.GetEntry("cesium-loader.json")!.Open().CopyTo(ms);
            File.WriteAllBytes(Path.Combine(h.Game, ModManager.LoaderFolderName, ModManager.InstalledManifestFileName), ms.ToArray());
        }

        var status = h.Manager.GetStatus();
        Assert.False(status.Installed);
        Assert.Equal("mismatch", status.InstallState);
        Assert.Equal("", status.InstalledVersion);
        Assert.Equal("9.2.0", status.ManifestStaleVersion);
        Assert.False(status.LoaderManaged);
        Assert.True(status.CorePresent);
        Assert.True(status.CoreMissing);
        Assert.False(status.CanRestoreLoader, "version.dll 未受管时 RestoreLoaderAsync 必拒，不可误标为可一键恢复");
        Assert.Contains("不一致", status.Message);
    }

    [Fact]
    public void InstallPackage_WhenNonNativeDocHasSharedReader_StillSucceeds()
    {
        using var h = new Harness();
        h.Manager.InstallPackage(h.Game, ReleaseOrderedPackage("9.1.0", "9.1.0"), overwriteDll: false);

        // 模拟杀毒/资源管理器以允许写入的共享方式读取文档，不应误拦更新
        var configPath = Path.Combine(h.Game, ModManager.LoaderFolderName, ModManager.ConfigFileName);
        using (var sharedReader = new FileStream(configPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
        {
            var result = h.Manager.InstallPackage(h.Game, ReleaseOrderedPackage("9.2.0", "9.2.0"), overwriteDll: false);
            Assert.Equal("9.2.0", result.Version);
        }

        var status = h.Manager.GetStatus();
        Assert.Equal("9.2.0", status.InstalledVersion);
        Assert.Equal("9.2.0", status.InstalledSdkVersion);
    }
}
