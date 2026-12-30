using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using AstralParty.Toys.Services.App;
using AstralParty.Toys.Services.Modding;
using AstralParty.Toys.Services.Speedhack;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class LoaderDetectionTests
{
    private sealed class Harness : IDisposable
    {
        public TestSandbox Sandbox { get; } = new("toys-loader-detection");
        public string Game { get; }
        public string Profile { get; }
        public ModManager Manager { get; }

        public Harness()
        {
            Game = Sandbox.EnsureDirectory("game");
            File.WriteAllText(Path.Combine(Game, "AstralParty_CN.exe"), "fake exe");
            File.WriteAllText(Path.Combine(Game, "UnityPlayer.dll"), "fake unity");
            Directory.CreateDirectory(Path.Combine(Game, "AstralParty_CN_Data"));
            Profile = Sandbox.EnsureDirectory("profile");
            Manager = new ModManager(Sandbox.Root, Profile);
            Manager.SaveStoredGameDirectory(Game);
        }

        public string ProxyPath => Path.Combine(Game, ModManager.LoaderDllName);
        public string CorePath => Path.Combine(Game, ModManager.CoreDllName);
        public string LoaderRoot => Path.Combine(Game, ModManager.LoaderFolderName);
        public string ManifestPath => Path.Combine(LoaderRoot, ModManager.InstalledManifestFileName);
        public string ConfigPath => Path.Combine(LoaderRoot, ModManager.ConfigFileName);
        public string SdkPath => Path.Combine(LoaderRoot, ModManager.SdkFolderName, ModManager.SdkDllName);
        public string ModsDir => Path.Combine(LoaderRoot, ModManager.ModsFolderName);

        public void Dispose() => Sandbox.Dispose();
    }

    private static string Sha256(byte[] bytes)
        => Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();

    private static byte[] BuildPackage(
        string version,
        bool withCore = true,
        bool includeCoreHash = true,
        string buildSuffix = "")
    {
        var proxyBytes = Encoding.UTF8.GetBytes((withCore ? "CesiumLoaderAbiVersion proxy " : "legacy ") + version + buildSuffix);
        var files = new Dictionary<string, byte[]>
        {
            ["version.dll"] = proxyBytes,
            ["AstralParty_ModLoader/doorstop_config.json"] = Encoding.UTF8.GetBytes($"{{\"sdkVersion\":\"{version}\"}}"),
            ["AstralParty_ModLoader/sdk/CesiumLoader.SDK.dll"] = Encoding.UTF8.GetBytes("sdk " + version),
            ["AstralParty_ModLoader/mods/ActivityLogMod/ActivityLogMod.dll"] = Encoding.UTF8.GetBytes("mod " + version),
            ["AstralParty_ModLoader/mods/ActivityLogMod/ActivityLogMod.json"] = Encoding.UTF8.GetBytes("{\"id\":\"ActivityLogMod\",\"version\":\"1.0.0\"}")
        };
        if (withCore)
            files["CesiumLoader.dll"] = Encoding.UTF8.GetBytes("core " + version + buildSuffix);

        var hashes = files.ToDictionary(p => p.Key, p => Sha256(p.Value));
        if (withCore && !includeCoreHash)
            hashes.Remove("CesiumLoader.dll");
        files["cesium-loader.json"] = JsonSerializer.SerializeToUtf8Bytes(new { version, files = hashes });

        using var ms = new MemoryStream();
        using (var zip = new ZipArchive(ms, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var pair in files)
            {
                using var stream = zip.CreateEntry(pair.Key).Open();
                stream.Write(pair.Value);
            }
        }
        return ms.ToArray();
    }

    private static byte[] ExtractEntry(byte[] zipBytes, string entryName)
    {
        using var ms = new MemoryStream(zipBytes);
        using var zip = new ZipArchive(ms, ZipArchiveMode.Read);
        using var outMs = new MemoryStream();
        zip.GetEntry(entryName)!.Open().CopyTo(outMs);
        return outMs.ToArray();
    }

    [Fact]
    public void CompleteInstall_IsReadyWithManifestSource()
    {
        using var h = new Harness();
        h.Manager.InstallPackage(h.Game, BuildPackage("9.1.0"), overwriteDll: false);

        var status = h.Manager.GetStatus();
        Assert.Equal("ready", status.InstallState);
        Assert.True(status.Installed);
        Assert.True(status.LoaderManaged);
        Assert.Equal("9.1.0", status.InstalledVersion);
        Assert.Equal("manifest", status.VersionSource);
        Assert.Empty(status.Issues);
    }

    [Fact]
    public void EmbeddedProxyOnly_WithoutManifestOrFolders_IsIncompleteNotInstalled()
    {
        using var h = new Harness();
        var embedded = ModManager.EmbeddedPackageBytes!;
        File.WriteAllBytes(h.ProxyPath, ExtractEntry(embedded, ModManager.LoaderDllName));
        File.WriteAllBytes(h.CorePath, ExtractEntry(embedded, ModManager.CoreDllName));

        var status = h.Manager.GetStatus();
        Assert.False(status.Installed);
        Assert.Equal("incomplete", status.InstallState);
        Assert.True(status.LoaderManaged);
        Assert.Equal("bundle", status.VersionSource);
        Assert.Equal(ModManager.BundleLoaderVersion, status.InstalledVersion);
        Assert.Contains("manifest_missing", status.Issues);
        Assert.Contains("config_missing", status.Issues);
        Assert.Contains("sdk_missing", status.Issues);
        Assert.Contains("mods_dir_missing", status.Issues);
    }

    [Fact]
    public void CorruptOrEmptyManifest_ReportsManifestInvalid()
    {
        using var h = new Harness();
        h.Manager.InstallPackage(h.Game, BuildPackage("9.1.0"), overwriteDll: false);

        File.WriteAllText(h.ManifestPath, "{broken");
        var corruptStatus = h.Manager.GetStatus();
        Assert.False(corruptStatus.Installed);
        Assert.Equal("incomplete", corruptStatus.InstallState);
        Assert.Contains("manifest_invalid", corruptStatus.Issues);
        Assert.Equal("history", corruptStatus.VersionSource);
        Assert.Equal("9.1.0", corruptStatus.InstalledVersion);

        File.WriteAllBytes(h.ManifestPath, []);
        var emptyStatus = h.Manager.GetStatus();
        Assert.False(emptyStatus.Installed);
        Assert.Equal("incomplete", emptyStatus.InstallState);
        Assert.Contains("manifest_invalid", emptyStatus.Issues);
    }

    [Fact]
    public void MissingManifestAndHistory_ForUnknownBuild_LeavesVersionEmpty()
    {
        using var h = new Harness();
        h.Manager.InstallPackage(h.Game, BuildPackage("8.2.0", buildSuffix: "-custom"), overwriteDll: false);
        Directory.Delete(Path.Combine(h.Profile, "install-history"), recursive: true);
        File.Delete(h.ManifestPath);

        var status = h.Manager.GetStatus();
        Assert.False(status.Installed);
        Assert.False(status.LoaderManaged);
        Assert.Equal("mismatch", status.InstallState);
        Assert.Equal("", status.InstalledVersion);
        Assert.Equal("", status.VersionSource);
        Assert.Contains("manifest_missing", status.Issues);
    }

    [Fact]
    public void CorruptRetainedHistory_DoesNotBreakGetStatus()
    {
        using var h = new Harness();
        h.Manager.InstallPackage(h.Game, BuildPackage("9.1.0"), overwriteDll: false);
        var currentJson = Directory.GetFiles(Path.Combine(h.Profile, "install-history"), "current.json", SearchOption.AllDirectories)
            .Single();
        File.WriteAllText(currentJson, "{not valid json");

        var status = h.Manager.GetStatus();
        Assert.Equal("ready", status.InstallState);
        Assert.True(status.Installed);
        Assert.Equal("9.1.0", status.InstalledVersion);
        Assert.Contains("state_history_corrupt", status.Issues);
        Assert.NotEmpty(status.Mods);
    }

    [Fact]
    public void ForeignAndSpeedhackDll_WarnClearlyAndBlockUnconfirmedOverwrite()
    {
        using var h = new Harness();
        File.WriteAllBytes(h.ProxyPath, [0x4D, 0x5A, 0x90, 0x00, 0x03]);
        var unknown = h.Manager.GetStatus();
        Assert.False(unknown.Installed);
        Assert.False(unknown.LoaderManaged);
        Assert.Equal("foreign", unknown.InstallState);
        Assert.Equal("", unknown.InstalledVersion);
        Assert.Contains("来源不明", unknown.ForeignDllDescription);
        Assert.Contains("其他 version.dll", unknown.Message);
        Assert.Throws<InvalidOperationException>(() => h.Manager.InstallPackage(h.Game, BuildPackage("9.1.0"), overwriteDll: false));
        Assert.Throws<InvalidOperationException>(() => h.Manager.Uninstall(h.Game, force: false));

        var appInfo = AppInfo.Get(unknown);
        Assert.Contains("其他 version.dll", appInfo.DetailText);

        // 独立变速器 version.dll
        var speedhack = new SpeedhackManager(TestPaths.AppDirectory, h.Profile);
        speedhack.Install(h.Game, overwriteDll: true);
        var shStatus = h.Manager.GetStatus();
        Assert.False(shStatus.Installed);
        Assert.Equal("foreign", shStatus.InstallState);
        Assert.Contains("speedhack-rs", shStatus.ForeignDllDescription);
        Assert.Contains("speedhack-rs", shStatus.Message);
    }

    [Fact]
    public void SpoofedMarkerWithoutMatchingHash_StillWarnsAsMismatchAndBlocksOverwrite()
    {
        using var h = new Harness();
        File.WriteAllBytes(h.ProxyPath, Encoding.ASCII.GetBytes("MZ fake CesiumLoaderAbiVersion"));

        var status = h.Manager.GetStatus();
        Assert.False(status.Installed);
        Assert.False(status.LoaderManaged);
        Assert.Equal("mismatch", status.InstallState);
        Assert.Equal("", status.InstalledVersion);
        Assert.Throws<InvalidOperationException>(() => h.Manager.InstallPackage(h.Game, BuildPackage("9.1.0"), overwriteDll: false));
    }

    [Fact]
    public void StaleManifestWithReplacedDlls_DoesNotReportOldManifestVersion()
    {
        using var h = new Harness();
        h.Manager.InstallPackage(h.Game, BuildPackage("4.6.6"), overwriteDll: false);
        // 模拟脚本或手动覆盖两个 DLL（如本机 8vJXnINT 现场）
        File.WriteAllBytes(h.ProxyPath, Encoding.UTF8.GetBytes("CesiumLoaderAbiVersion proxy manual-build"));
        File.WriteAllBytes(h.CorePath, Encoding.UTF8.GetBytes("core manual-build"));

        var status = h.Manager.GetStatus();
        Assert.False(status.Installed);
        Assert.False(status.LoaderManaged);
        Assert.Equal("mismatch", status.InstallState);
        Assert.Equal("", status.InstalledVersion);
        Assert.Equal("4.6.6", status.ManifestStaleVersion);
        Assert.Contains("v4.6.6", status.Message);
        Assert.Contains("manifest_hash_mismatch", status.Issues);
        Assert.Contains("core_mismatch", status.Issues);
    }

    [Fact]
    public void UnrelatedModLoaderSubfolders_AreNotDetectedAsInstalledOrDllMissing()
    {
        using var h = new Harness();
        foreach (var sub in new[] { "prism", "hub-bridge", "skins", "character-skins", "audio-schemes", "content-packs", "logs", "crash", "configs.bak" })
            Directory.CreateDirectory(Path.Combine(h.LoaderRoot, sub));
        File.WriteAllText(Path.Combine(h.LoaderRoot, "hub-bridge", "endpoint.json"), "{}");

        Assert.False(ModManager.HasLoaderCoreDirectory(h.Game));
        Assert.False(SpeedhackManager.HasModLoaderInstalled(h.Game));

        var status = h.Manager.GetStatus();
        Assert.Equal("not_installed", status.InstallState);
        Assert.False(status.Installed);
        Assert.False(status.LoaderMissing);
        Assert.False(status.LoaderRootExists);
    }

    [Fact]
    public void SplitProxyWithMissingCoreHashInManifest_ReportsCoreUnverifiedIncomplete()
    {
        using var h = new Harness();
        h.Manager.InstallPackage(h.Game, BuildPackage("9.1.0", withCore: true, includeCoreHash: false), overwriteDll: false);
        // 移除本地历史记录并替换核心文件，使核心既不在清单里也不匹配内置/历史
        Directory.Delete(Path.Combine(h.Profile, "install-history"), recursive: true);
        File.WriteAllBytes(h.CorePath, Encoding.UTF8.GetBytes("core untrusted"));

        var status = h.Manager.GetStatus();
        Assert.False(status.Installed);
        Assert.Equal("incomplete", status.InstallState);
        Assert.Contains("core_unverified", status.Issues);
    }

    [Fact]
    public void MissingConfigOrInvalidConfigOrMissingSdk_MarksIncomplete()
    {
        using var h = new Harness();
        h.Manager.InstallPackage(h.Game, BuildPackage("9.1.0"), overwriteDll: false);

        File.WriteAllText(h.ConfigPath, "{bad");
        var badCfg = h.Manager.GetStatus();
        Assert.False(badCfg.Installed);
        Assert.Equal("incomplete", badCfg.InstallState);
        Assert.Contains("config_invalid", badCfg.Issues);

        File.Delete(h.ConfigPath);
        File.Delete(h.SdkPath);
        var missing = h.Manager.GetStatus();
        Assert.False(missing.Installed);
        Assert.Equal("incomplete", missing.InstallState);
        Assert.Contains("config_missing", missing.Issues);
        Assert.Contains("sdk_missing", missing.Issues);
    }

    [Fact]
    public void DetectExe_SkipsUnityCrashHandlerAndPrefersMatchingDataFolder()
    {
        using var sb = new TestSandbox("toys-detect-exe");
        var dir = sb.EnsureDirectory("unity-game");
        File.WriteAllText(Path.Combine(dir, "UnityPlayer.dll"), "fake");
        File.WriteAllText(Path.Combine(dir, "UnityCrashHandler64.exe"), "crash");
        File.WriteAllText(Path.Combine(dir, "AAA_Helper.exe"), "helper");
        File.WriteAllText(Path.Combine(dir, "RealGame.exe"), "game");
        Directory.CreateDirectory(Path.Combine(dir, "RealGame_Data"));

        Assert.Equal("RealGame.exe", AstralParty.Toys.Services.Game.GameLibraryService.DetectExe(dir));
    }

    [Fact]
    public void IsKnownAstralGame_UsesAppInfoAndChannelExeFallback()
    {
        using var sb = new TestSandbox("toys-known-game");

        // 1) app.info 为 feimo / 吉星派对，即使改过 exe 名也识别为吉星派对
        var renamed = sb.EnsureDirectory("renamed");
        File.WriteAllText(Path.Combine(renamed, "UnityPlayer.dll"), "fake");
        File.WriteAllText(Path.Combine(renamed, "ChannelLauncher.exe"), "fake");
        var renamedData = Directory.CreateDirectory(Path.Combine(renamed, "ChannelLauncher_Data")).FullName;
        File.WriteAllText(Path.Combine(renamedData, "app.info"), "feimo\n吉星派对\n");
        Assert.True(AstralParty.Toys.Services.Game.GameLibraryService.IsKnownAstralGame(renamed, "ChannelLauncher.exe", out var c1, out var p1));
        Assert.Equal("feimo", c1);
        Assert.Equal("吉星派对", p1);

        // 2) 其他 Unity 游戏（app.info 与 exe 均非吉星派对）
        var other = sb.EnsureDirectory("other-unity");
        File.WriteAllText(Path.Combine(other, "UnityPlayer.dll"), "fake");
        File.WriteAllText(Path.Combine(other, "OtherGame.exe"), "fake");
        var otherData = Directory.CreateDirectory(Path.Combine(other, "OtherGame_Data")).FullName;
        File.WriteAllText(Path.Combine(otherData, "app.info"), "OtherStudio\nOtherGame\n");
        Assert.False(AstralParty.Toys.Services.Game.GameLibraryService.IsKnownAstralGame(other, "OtherGame.exe", out var c2, out var p2));
        Assert.Equal("OtherStudio", c2);
        Assert.Equal("OtherGame", p2);

        // 3) 渠道服 吉星派对.exe 具备 Unity 结构、无 app.info 时也识别为吉星派对
        var channel = sb.EnsureDirectory("channel");
        File.WriteAllText(Path.Combine(channel, "吉星派对.exe"), "fake");
        File.WriteAllText(Path.Combine(channel, "UnityPlayer.dll"), "fake");
        Directory.CreateDirectory(Path.Combine(channel, "吉星派对_Data"));
        Assert.True(AstralParty.Toys.Services.Game.GameLibraryService.IsKnownAstralGame(channel));

        // 4) 官方/B 站启动器根目录（仅含 AstralParty.exe，无 UnityPlayer.dll / *_Data）不能识别为吉星派对游戏目录
        var launcher = sb.EnsureDirectory("launcher");
        File.WriteAllText(Path.Combine(launcher, "AstralParty.exe"), "fake launcher");
        Assert.False(AstralParty.Toys.Services.Game.GameLibraryService.IsKnownAstralGame(launcher));
    }

    [Fact]
    public void GetStatus_ExposesAppInfoAndIsKnownAstralGame()
    {
        using var h = new Harness();
        var data = Directory.CreateDirectory(Path.Combine(h.Game, "AstralParty_CN_Data")).FullName;
        File.WriteAllText(Path.Combine(data, "app.info"), "feimo\nAstralParty_CN\n");

        var status = h.Manager.GetStatus();
        Assert.True(status.UnityStructureValid);
        Assert.True(status.IsKnownAstralGame);
        Assert.Equal("AstralParty_CN.exe", status.GameExeName);
        Assert.Equal("feimo", status.AppCompany);
        Assert.Equal("AstralParty_CN", status.AppProduct);
    }

    [Fact]
    public void InstallPackage_RejectsLauncherDirectoryWithoutUnityStructure()
    {
        using var sb = new TestSandbox("toys-reject-launcher-install");
        var launcher = sb.EnsureDirectory("AstralParty");
        File.WriteAllText(Path.Combine(launcher, "AstralParty.exe"), "fake launcher");
        var nestedGame = Directory.CreateDirectory(Path.Combine(launcher, "AstralParty Game")).FullName;
        File.WriteAllText(Path.Combine(nestedGame, "吉星派对.exe"), "fake game");
        File.WriteAllText(Path.Combine(nestedGame, "UnityPlayer.dll"), "fake unity");
        var data = Directory.CreateDirectory(Path.Combine(nestedGame, "吉星派对_Data")).FullName;
        File.WriteAllText(Path.Combine(data, "app.info"), "feimo\n吉星派对\n");

        var profile = sb.EnsureDirectory("profile");
        var manager = new ModManager(sb.Root, profile);
        manager.SaveStoredGameDirectory(launcher);

        var status = manager.GetStatus();
        Assert.False(status.UnityStructureValid);
        Assert.False(status.IsKnownAstralGame);

        var ex = Assert.Throws<InvalidOperationException>(
            () => manager.InstallPackage(launcher, BuildPackage("9.1.0"), overwriteDll: false));
        Assert.Contains("UnityPlayer.dll", ex.Message);
        Assert.Contains(nestedGame, ex.Message);
    }
}
