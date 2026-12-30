using System.IO.Compression;
using System.Text;
using AstralParty.Toys.Services.Modding;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

/// <summary>.mp（ZIP 格式）模组方案包：导出 / 预检 / 跨目录导入 / 未装加载器一键安装 / 无大小限制 / 回滚。</summary>
public sealed class ModProfilePackageTests
{
    private const string BomConfigA = "{\r\n  // A 的注释\r\n  \"x\": 42\r\n}\r\n";

    [Fact]
    public void ExportCurrent_And_ImportIntoCleanDirectory_RestoresModsConfigsAssetsLoaderAndBootOverlay()
    {
        using var harness = new ModProfileHarness("ap-mp-roundtrip");
        harness.AddMod("ModA", enabled: true);
        File.WriteAllText(
            harness.ModConfigPath("ModA", enabled: true),
            BomConfigA,
            new UTF8Encoding(encoderShouldEmitUTF8Identifier: true));
        var assetDir = Path.Combine(harness.ModsRoot, "ModA", "assets");
        Directory.CreateDirectory(assetDir);
        File.WriteAllBytes(Path.Combine(assetDir, "banner.png"), new byte[] { 0x89, 0x50, 0x4E, 0x47 });
        File.WriteAllText(Path.Combine(harness.ModsRoot, "ModA", "debug.log"), "runtime log");

        harness.AddMod("ModB", enabled: false, config: "{\"enabled\":false,\"mode\":\"strict\"}");

        // 改写加载器配置（含更新检查字段）与 boot-overlay.json
        var loaderCfg = harness.Manager.ReadLoaderConfig(harness.GameDirectory);
        loaderCfg.SpeedhackBaseSpeed = 2.5;
        loaderCfg.UpdateCheckEnabled = false;
        loaderCfg.UpdateCheckMirror = "off";
        loaderCfg.UpdateCheckTimeoutSec = 15;
        harness.Manager.SaveLoaderConfig(harness.GameDirectory, loaderCfg);

        var overlayPath = harness.Manager.BootOverlayConfigPath(harness.GameDirectory);
        var overlayText = "{\n  // 启动界面注释\n  \"enabled\": false,\n  \"enterText\": \"出发\"\n}\n";
        File.WriteAllText(overlayPath, overlayText, new UTF8Encoding(false));

        var mpPath = Path.Combine(harness.Sandbox.Root, "share", "coop-set.mp");
        var exporter = new ModProfilePackageService(harness.Manager, harness.GameDirectory);
        var exported = exporter.Export(mpPath, new ModProfilePackageExportOptions
        {
            ExportName = "联机套组",
            Note = "带倍速和面板",
            IncludeBuiltInBinaries = true
        });

        Assert.True(File.Exists(mpPath));
        Assert.Equal("联机套组", exported.ProfileName);
        Assert.Equal(2, exported.ModCount);
        Assert.Equal(1, exported.EnabledCount);
        Assert.Equal(2, exported.ExportedBinaryCount);
        Assert.Equal(2, exported.ConfigCount);
        Assert.True(exported.IncludesLoader);
        Assert.True(exported.IncludesBootOverlay);

        using (var zip = ZipFile.OpenRead(mpPath))
        {
            Assert.NotNull(zip.GetEntry(ModProfilePackageService.ManifestEntryName));
            Assert.NotNull(zip.GetEntry(ModProfilePackageService.ProfileEntryName));
            Assert.NotNull(zip.GetEntry(ModProfilePackageService.BootOverlayEntryName));
            Assert.NotNull(zip.GetEntry("mods/ModA/ModA.dll"));
            Assert.NotNull(zip.GetEntry("mods/ModA/assets/banner.png"));
            Assert.NotNull(zip.GetEntry("mods/ModA/config.json"));
            Assert.NotNull(zip.GetEntry("mods/ModB/ModB.dll"));
            Assert.Null(zip.GetEntry("mods/ModA/debug.log"));
        }

        // 在第二台电脑（全新的数据根 + 游戏目录）导入 .mp 以及改名为 .zip 后导入
        using var targetSandbox = new TestSandbox("ap-mp-target");
        var targetGame = targetSandbox.EnsureDirectory("targetGame");
        var targetLoader = targetSandbox.EnsureDirectory("targetGame", ModManager.LoaderFolderName);
        targetSandbox.EnsureDirectory("targetGame", ModManager.LoaderFolderName, ModManager.ModsFolderName);
        targetSandbox.EnsureDirectory("targetGame", ModManager.LoaderFolderName, ModManager.DisabledModsFolderName);
        File.WriteAllText(Path.Combine(targetLoader, ModManager.ConfigFileName), """
{
  "enabled": true,
  "speedhackBaseSpeed": 1.0,
  "profile": "TargetAccount",
  "profileWindowTitle": false,
  "sdkVersion": "9.9.9"
}
""");
        var targetData = targetSandbox.EnsureDirectory("targetData");
        var targetManager = new ModManager(TestPaths.AppDirectory, targetData);
        targetManager.SaveStoredGameDirectory(targetGame);
        var targetService = new ModProfilePackageService(targetManager, targetGame);

        var zipCopy = Path.Combine(targetSandbox.Root, "coop-set.zip");
        File.Copy(mpPath, zipCopy);

        var inspection = targetService.Inspect(zipCopy);
        Assert.False(inspection.Blocked);
        Assert.False(inspection.NeedsLoaderInstall);
        Assert.Equal("联机套组", inspection.ProfileName);
        Assert.True(inspection.IncludesLoader);
        Assert.True(inspection.IncludesBootOverlay);
        Assert.Equal(2, inspection.Mods.Count);

        var importRes = targetService.Import(new ModProfilePackageImportOptions
        {
            SourcePath = zipCopy,
            OverwriteConfigs = true,
            ApplyLoaderConfig = true,
            ApplyBootOverlay = true
        });

        Assert.True(importRes.Ok, importRes.Message + " | " + string.Join(";", importRes.Failed));
        Assert.Equal("联机套组", importRes.SavedProfileName);
        Assert.True(File.Exists(Path.Combine(targetLoader, "mods", "ModA", "ModA.dll")));
        Assert.True(File.Exists(Path.Combine(targetLoader, "mods", "ModA", "assets", "banner.png")));
        Assert.True(File.Exists(Path.Combine(targetLoader, "disabled_mods", "ModB", "ModB.dll")));

        var importedBomBytes = File.ReadAllBytes(Path.Combine(targetLoader, "mods", "ModA", "config.json"));
        Assert.True(importedBomBytes.Length >= 3 && importedBomBytes[0] == 0xEF && importedBomBytes[1] == 0xBB && importedBomBytes[2] == 0xBF);
        Assert.Equal(BomConfigA, Encoding.UTF8.GetString(importedBomBytes, 3, importedBomBytes.Length - 3));
        Assert.Equal("{\"enabled\":false,\"mode\":\"strict\"}", File.ReadAllText(Path.Combine(targetLoader, "disabled_mods", "ModB", "config.json")));

        Assert.Equal(overlayText, File.ReadAllText(targetManager.BootOverlayConfigPath(targetGame)));

        var importedLoader = targetManager.ReadLoaderConfig(targetGame);
        Assert.Equal(2.5, importedLoader.SpeedhackBaseSpeed);
        Assert.False(importedLoader.UpdateCheckEnabled);
        Assert.Equal("off", importedLoader.UpdateCheckMirror);
        Assert.Equal(15, importedLoader.UpdateCheckTimeoutSec);
        Assert.Equal("TargetAccount", importedLoader.Profile);
        Assert.False(importedLoader.ProfileWindowTitle);
        Assert.Equal("9.9.9", importedLoader.SdkVersion);

        var savedProfiles = new ModProfileService(targetManager, targetGame).Load();
        Assert.Equal("联机套组", savedProfiles.Active);
        Assert.Single(savedProfiles.Profiles);
    }

    [Fact]
    public void Inspect_And_Import_InstallsEmbeddedLoader_WhenLoaderMissing()
    {
        if (!ModManager.HasEmbeddedPackage)
            return;

        using var source = new ModProfileHarness("ap-mp-src-for-bare");
        source.AddMod("CustomPackMod", enabled: true, config: "{\"custom\":true}");
        var mpPath = Path.Combine(source.Sandbox.Root, "pack.mp");
        new ModProfilePackageService(source.Manager, source.GameDirectory)
            .Export(mpPath, new ModProfilePackageExportOptions { ExportName = "整套导入" });

        using var bareSandbox = new TestSandbox("ap-mp-bare-target");
        var bareGame = bareSandbox.EnsureDirectory("bareGame");
        File.WriteAllBytes(Path.Combine(bareGame, "AstralParty_CN.exe"), new byte[] { 0x4D, 0x5A });
        File.WriteAllText(Path.Combine(bareGame, "UnityPlayer.dll"), "fake unity");
        Directory.CreateDirectory(Path.Combine(bareGame, "AstralParty_CN_Data"));
        var bareData = bareSandbox.EnsureDirectory("bareData");
        var bareManager = new ModManager(TestPaths.AppDirectory, bareData);
        bareManager.SaveStoredGameDirectory(bareGame);
        var bareService = new ModProfilePackageService(bareManager, bareGame);

        var inspection = bareService.Inspect(mpPath);
        Assert.False(inspection.Blocked);
        Assert.True(inspection.NeedsLoaderInstall);
        Assert.True(inspection.CanInstallEmbeddedLoader);

        var result = bareService.Import(new ModProfilePackageImportOptions
        {
            SourcePath = mpPath,
            InstallEmbeddedLoader = true,
            OverwriteConfigs = true,
            ApplyLoaderConfig = true
        });

        Assert.True(result.Ok, result.Message + " | " + string.Join(";", result.Failed));
        Assert.True(result.InstalledLoader);
        Assert.True(File.Exists(Path.Combine(bareGame, ModManager.LoaderDllName)));
        Assert.True(File.Exists(Path.Combine(bareGame, ModManager.LoaderFolderName, "mods", "CustomPackMod", "CustomPackMod.dll")));
        Assert.Equal("{\"custom\":true}", File.ReadAllText(
            Path.Combine(bareGame, ModManager.LoaderFolderName, "mods", "CustomPackMod", "config.json")));
    }

    [Fact]
    public void ExportSaved_PopulatesConfigsAndLoaderEvenIfProfileExcludedThem()
    {
        using var harness = new ModProfileHarness("ap-mp-saved-export");
        harness.AddMod("ModA", enabled: true, config: "{\"val\":7}");
        harness.Service.Capture("极简方案", "", includeConfigs: false, includeLoader: false);

        var mpPath = Path.Combine(harness.Sandbox.Root, "saved.mp");
        var res = new ModProfilePackageService(harness.Manager, harness.GameDirectory)
            .Export(mpPath, new ModProfilePackageExportOptions { ProfileName = "极简方案" });

        Assert.Equal("极简方案", res.ProfileName);
        Assert.Equal(1, res.ConfigCount);
        Assert.True(res.IncludesLoader);

        using var zip = ZipFile.OpenRead(mpPath);
        Assert.NotNull(zip.GetEntry("mods/ModA/config.json"));
    }

    [Fact]
    public void Import_EnforcesDowngradeAndSdkGates_And_SupportsConflictAndDisableExtra()
    {
        using var src = new ModProfileHarness("ap-mp-gates-src");
        src.AddMod("ModA", enabled: true, config: "{\"v\":1}",
            sidecar: "{\"id\":\"ModA\",\"name\":\"ModA\",\"version\":\"1.0.0\",\"sdkVersion\":\"2.0.0\",\"enabled\":true}");
        var mpOld = Path.Combine(src.Sandbox.Root, "old.mp");
        new ModProfilePackageService(src.Manager, src.GameDirectory)
            .Export(mpOld, new ModProfilePackageExportOptions { ExportName = "Shared" });

        using var dst = new ModProfileHarness("ap-mp-gates-dst");
        dst.AddMod("ModA", enabled: true, config: "{\"v\":2}",
            sidecar: "{\"id\":\"ModA\",\"name\":\"ModA\",\"version\":\"2.0.0\",\"enabled\":true}");
        dst.AddMod("ExtraMod", enabled: true, config: "{\"keep\":1}");
        dst.Service.Capture("Shared", "", includeConfigs: true, includeLoader: true);

        var dstPkg = new ModProfilePackageService(dst.Manager, dst.GameDirectory);
        var ins = dstPkg.Inspect(mpOld);
        Assert.True(ins.HasDowngrade);
        Assert.True(ins.HasProfileNameConflict);
        Assert.Equal("Shared 2", ins.SuggestedProfileName);
        Assert.Single(ins.ExtraLocalMods);

        Assert.Throws<InvalidOperationException>(() => dstPkg.Import(new ModProfilePackageImportOptions
        {
            SourcePath = mpOld,
            AllowDowngrade = false
        }));

        var okRes = dstPkg.Import(new ModProfilePackageImportOptions
        {
            SourcePath = mpOld,
            AllowDowngrade = true,
            OverwriteConfigs = false,
            DisableExtraMods = true,
            ProfileConflictMode = "rename"
        });

        Assert.True(okRes.Ok);
        Assert.Equal("Shared 2", okRes.SavedProfileName);
        // OverwriteConfigs = false 时保留本地配置
        Assert.Equal("{\"v\":2}", File.ReadAllText(dst.ModConfigPath("ModA", enabled: true)));
        // DisableExtraMods = true 时方案外模组搬入 disabled_mods
        Assert.True(File.Exists(Path.Combine(dst.DisabledRoot, "ExtraMod", "ExtraMod.dll")));
    }

    [Fact]
    public void Import_SupportsRollbackJournal()
    {
        using var src = new ModProfileHarness("ap-mp-rb-src");
        src.AddMod("ModA", enabled: false, config: "{\"x\":\"from-pack\"}");
        var overlaySrc = src.Manager.BootOverlayConfigPath(src.GameDirectory);
        File.WriteAllText(overlaySrc, "{\"enabled\":false}");
        var mpPath = Path.Combine(src.Sandbox.Root, "rb.mp");
        new ModProfilePackageService(src.Manager, src.GameDirectory)
            .Export(mpPath, new ModProfilePackageExportOptions { ExportName = "ImportedPack" });

        using var dst = new ModProfileHarness("ap-mp-rb-dst");
        dst.AddMod("ModA", enabled: true, config: "{\"x\":\"before\"}");
        var overlayDst = dst.Manager.BootOverlayConfigPath(dst.GameDirectory);
        File.WriteAllText(overlayDst, "{\"enabled\":true}");

        var beforeSnapshot = dst.Snapshot();
        var dstService = new ModProfilePackageService(dst.Manager, dst.GameDirectory);
        var res = dstService.Import(new ModProfilePackageImportOptions
        {
            SourcePath = mpPath,
            OverwriteConfigs = true,
            ApplyLoaderConfig = true,
            ApplyBootOverlay = true,
            ProfileConflictMode = "rename"
        });
        Assert.True(res.Ok);
        Assert.True(File.Exists(Path.Combine(dst.DisabledRoot, "ModA", "ModA.dll")));
        Assert.Equal("{\"x\":\"from-pack\"}", File.ReadAllText(dst.ModConfigPath("ModA", enabled: false)));

        var entry = Assert.Single(dst.Service.Journal.ListEntries());
        var rb = dst.Service.Journal.Rollback(entry.Id, force: false);
        Assert.True(rb.Ok, rb.Message + " | " + string.Join(";", rb.Failed));
        Assert.True(File.Exists(Path.Combine(dst.ModsRoot, "ModA", "ModA.dll")));
        Assert.Equal("{\"x\":\"before\"}", File.ReadAllText(dst.ModConfigPath("ModA", enabled: true)));
        Assert.Equal("{\"enabled\":true}", File.ReadAllText(overlayDst));
        Assert.Empty(dst.Service.Load().Profiles);
    }

    [Fact]
    public void Import_RejectsWrongArchiveKinds_And_UnsafePaths()
    {
        using var harness = new ModProfileHarness("ap-mp-invalid");
        var service = new ModProfilePackageService(harness.Manager, harness.GameDirectory);

        var singleModZip = Path.Combine(harness.Sandbox.Root, "single-mod.zip");
        using (var zip = ZipFile.Open(singleModZip, ZipArchiveMode.Create))
        {
            var e = zip.CreateEntry("SomeMod.dll");
            using var s = e.Open();
            s.Write(new byte[] { 0x4D, 0x5A });
        }
        var modEx = Assert.Throws<InvalidOperationException>(() => service.Inspect(singleModZip));
        Assert.Contains("导入模组", modEx.Message);

        var traversalMp = Path.Combine(harness.Sandbox.Root, "bad.mp");
        using (var zip = ZipFile.Open(traversalMp, ZipArchiveMode.Create))
        {
            var e = zip.CreateEntry("../evil.dll");
            using var s = e.Open();
            s.Write(new byte[] { 1 });
        }
        Assert.Throws<InvalidDataException>(() => service.Inspect(traversalMp));
    }

    [Fact]
    public void ExportAndImport_HasNo64MbSizeCap()
    {
        using var src = new ModProfileHarness("ap-mp-large-src");
        src.AddMod("BigMod", enabled: true, config: "{\"ok\":true}");
        // 写入 70 MiB 可压缩全零资源文件，验证不受 64 MB 包体积上限限制
        var bigAsset = Path.Combine(src.ModsRoot, "BigMod", "big.bin");
        using (var fs = File.Create(bigAsset))
        {
            fs.SetLength(70L * 1024 * 1024);
        }

        var mpPath = Path.Combine(src.Sandbox.Root, "large.mp");
        new ModProfilePackageService(src.Manager, src.GameDirectory)
            .Export(mpPath, new ModProfilePackageExportOptions { ExportName = "LargePack" });

        using var dst = new ModProfileHarness("ap-mp-large-dst");
        var dstService = new ModProfilePackageService(dst.Manager, dst.GameDirectory);
        var ins = dstService.Inspect(mpPath);
        Assert.False(ins.Blocked);
        Assert.True(ins.TotalDeclaredBytes > 70L * 1024 * 1024);

        var res = dstService.Import(new ModProfilePackageImportOptions { SourcePath = mpPath });
        Assert.True(res.Ok);
        Assert.Equal(70L * 1024 * 1024, new FileInfo(Path.Combine(dst.ModsRoot, "BigMod", "big.bin")).Length);
    }
}
