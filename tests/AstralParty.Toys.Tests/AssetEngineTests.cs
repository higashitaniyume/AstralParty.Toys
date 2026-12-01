using System.IO.Compression;
using AstralParty.Toys.AssetEngine.Engine;
using AstralParty.Toys.AssetEngine.Layout;
using AstralParty.Toys.AssetEngine.Planners;
using AstralParty.Toys.Services.Modding;
using AstralParty.Toys.Services.ResourceMods;

namespace AstralParty.Toys.Tests;

public sealed class AssetEngineTests
{
    [Fact]
    public void LayoutResolvesUnity2022GameDataAddressablesCacheAndPrismRoot()
    {
        var game = CreateFakeGame(out var company, out var product, createDataCache: true);
        try
        {
            var layout = AstralGameLayout.TryResolve(game);
            Assert.NotNull(layout);
            Assert.Equal("3.3.0", layout!.CatalogVersion);
            Assert.Contains(
                Path.Combine(layout.DataDirectory, "com.unity.addressables", "AssetBundles"),
                layout.BundleCacheDirectories);
            Assert.Equal(
                Path.Combine(game, "AstralParty_ModLoader", "prism"),
                layout.Prism.Root);
        }
        finally
        {
            Cleanup(game, company, product);
        }
    }

    [Fact]
    public void LegacyResourceModsFolderMigratesAutomaticallyToPrism()
    {
        var game = CreateFakeGame(out var company, out var product, createDataCache: false);
        try
        {
            var legacy = Path.Combine(game, ResourceModManager.LegacyStoreFolderName);
            var pkg = Path.Combine(legacy, "packages", "rm-legacy");
            Directory.CreateDirectory(pkg);
            File.WriteAllBytes(Path.Combine(pkg, "test.bundle"), [1, 2, 3]);
            Directory.CreateDirectory(Path.Combine(legacy, "backup", "3.3.0"));
            File.WriteAllText(Path.Combine(legacy, "backup", "3.3.0", "catalog_3.3.0.json"), "{}");
            File.WriteAllText(
                Path.Combine(legacy, "installed.json"),
                "{\"schema\":1,\"mods\":[{\"id\":\"rm-legacy\",\"name\":\"legacy\",\"enabled\":true,\"fileCount\":1}],\"applied\":{\"catalogVersion\":\"3.3.0\",\"signature\":\"old\"}}");

            var manager = new ResourceModManager();
            var status = manager.GetStatus(game);

            Assert.Equal(Path.Combine(game, "AstralParty_ModLoader", "prism"), status.StoreDirectory);
            Assert.True(status.StoreExists);
            Assert.False(Directory.Exists(legacy));
            Assert.True(File.Exists(Path.Combine(status.StoreDirectory, "packages", "rm-legacy", "test.bundle")));
            Assert.True(File.Exists(Path.Combine(status.StoreDirectory, "backup", "3.3.0", "catalog_3.3.0.json")));
            Assert.True(status.NeedsApply);
        }
        finally
        {
            Cleanup(game, company, product);
        }
    }

    [Fact]
    public void PrismFolderAloneDoesNotTriggerLoaderDetectionAndSurvivesUninstall()
    {
        var game = CreateFakeGame(out var company, out var product, createDataCache: false);
        try
        {
            var prismBackup = Path.Combine(game, "AstralParty_ModLoader", "prism", "backup", "3.3.0");
            Directory.CreateDirectory(prismBackup);
            var backupFile = Path.Combine(prismBackup, "catalog_3.3.0.json");
            File.WriteAllText(backupFile, "{\"keep\":true}");

            Assert.False(ModManager.HasLoaderDirectory(game));

            var loaderMods = Path.Combine(game, "AstralParty_ModLoader", "mods");
            Directory.CreateDirectory(loaderMods);
            File.WriteAllText(Path.Combine(loaderMods, "dummy.txt"), "x");
            Assert.True(ModManager.HasLoaderDirectory(game));

            var result = new ModManager(game, Path.Combine(game, "_profile")).Uninstall(game, force: true);
            Assert.True(result.RemovedConfig);
            Assert.False(Directory.Exists(loaderMods));
            Assert.True(File.Exists(backupFile));
            Assert.False(ModManager.HasLoaderDirectory(game));
        }
        finally
        {
            Cleanup(game, company, product);
        }
    }

    [Fact]
    public void ImportSkipsBakFilesAndSupportsPrismPackManifest()
    {
        var game = CreateFakeGame(out var company, out var product, createDataCache: false);
        var zip = Path.Combine(Path.GetTempPath(), "prism-pack-" + Guid.NewGuid().ToString("N") + ".zip");
        try
        {
            using (var archive = ZipFile.Open(zip, ZipArchiveMode.Create))
            {
                using (var s = archive.CreateEntry("prism-pack.json").Open())
                using (var w = new StreamWriter(s))
                {
                    w.Write("""
                        {
                          "schemaVersion": 1,
                          "id": "demo-pack",
                          "name": "Demo Pack",
                          "priority": 50,
                          "operations": [
                            { "kind": "mergeBundle", "file": "mod/skin.bundle" },
                            { "kind": "mergeBundle", "file": "mod/skin.bundle.bak" }
                          ]
                        }
                        """);
                }
                using (var s = archive.CreateEntry("mod/skin.bundle").Open()) s.Write([1, 2, 3, 4]);
                using (var s = archive.CreateEntry("mod/skin.bundle.bak").Open()) s.Write([9, 9, 9, 9]);
            }

            var manager = new ResourceModManager();
            var imported = manager.Import(game, zip);

            Assert.Equal(2, imported.Package.FileCount);
            Assert.Contains("mod/skin.bundle.bak", imported.Package.SkippedEntries);
            Assert.True(imported.Package.HasModJson);

            var pkgDir = Path.Combine(game, "AstralParty_ModLoader", "prism", "packages", imported.Package.Id);
            Assert.False(File.Exists(Path.Combine(pkgDir, "mod", "skin.bundle.bak")));

            var planner = new AstralPackPlanner();
            Assert.True(planner.CanPlan(pkgDir));
            var session = new EngineSession(Path.Combine(game, "AstralParty_ModLoader", "prism", ".work"));
            var ops = planner.Plan(imported.Package.Id, pkgDir, session);

            var op = Assert.Single(ops);
            Assert.Equal(ModOperationKind.MergeBundle, op.Kind);
            Assert.Equal(50, op.Priority);
            Assert.EndsWith("skin.bundle", op.SourceFile, StringComparison.OrdinalIgnoreCase);
        }
        finally
        {
            if (File.Exists(zip)) File.Delete(zip);
            Cleanup(game, company, product);
        }
    }

    [Fact]
    public void PauseGateHonorsCancellationWhilePaused()
    {
        var gate = new PauseGate();
        gate.SetPaused(true);
        Assert.True(gate.IsPaused);

        using var cts = new CancellationTokenSource(50);
        Assert.ThrowsAny<OperationCanceledException>(() => gate.WaitIfPaused(cts.Token));

        gate.Reset();
        Assert.False(gate.IsPaused);
        gate.WaitIfPaused(CancellationToken.None);
    }

    [Fact]
    public void EnsureBackupsRefreshesWhenCleanCatalogUpdatesBuildHash()
    {
        var game = CreateFakeGame(out var company, out var product, createDataCache: true);
        try
        {
            var localLowAa = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                "AppData", "LocalLow", company, product, "com.unity.addressables");
            Directory.CreateDirectory(localLowAa);
            var liveJson = Path.Combine(localLowAa, "catalog_3.3.0.json");
            File.WriteAllText(liveJson, "{\"m_BuildResultHash\":\"hash-old\",\"m_InternalIds\":[\"{App.WebServerConfig.Path}/a.bundle\"]}");

            var layout = AstralGameLayout.TryResolve(game);
            Assert.NotNull(layout);
            var (bakJson, _) = CatalogBackupStore.EnsureBackups(layout!);
            Assert.Equal("hash-old", CatalogBackupStore.TryReadBuildResultHash(bakJson));

            // 模拟游戏在线热更，m_BuildResultHash 变化且文件未包含 Prism 修改路径
            File.WriteAllText(liveJson, "{\"m_BuildResultHash\":\"hash-160\",\"m_InternalIds\":[\"{App.WebServerConfig.Path}/b.bundle\"]}");
            CatalogBackupStore.EnsureBackups(layout!);
            Assert.Equal("hash-160", CatalogBackupStore.TryReadBuildResultHash(bakJson));

            // 模拟 Mod 应用改写了 catalog 后，即使哈希或路径变化也不会误覆盖官方备份
            File.WriteAllText(liveJson, "{\"m_BuildResultHash\":\"hash-modded\",\"m_InternalIds\":[\"AstralParty_ModLoader\\\\prism\\\\generated\\\\3.3.0\\\\merged\\\\b.bundle\"]}");
            CatalogBackupStore.EnsureBackups(layout!);
            Assert.Equal("hash-160", CatalogBackupStore.TryReadBuildResultHash(bakJson));
        }
        finally
        {
            Cleanup(game, company, product);
        }
    }

    private static string CreateFakeGame(out string company, out string product, bool createDataCache)
    {
        company = "toys-prism-tests";
        product = "AssetEngineTest-" + Guid.NewGuid().ToString("N");
        var root = Path.Combine(Path.GetTempPath(), "toys-prism-game-" + Guid.NewGuid().ToString("N"));
        var data = Path.Combine(root, "AstralParty_CN_Data");
        Directory.CreateDirectory(Path.Combine(data, "StreamingAssets", "aa"));
        if (createDataCache)
            Directory.CreateDirectory(Path.Combine(data, "com.unity.addressables", "AssetBundles"));
        File.WriteAllText(Path.Combine(data, "app.info"), company + "\n" + product);
        File.WriteAllText(
            Path.Combine(data, "StreamingAssets", "aa", "settings.json"),
            "{\"m_CatalogLocations\":[{\"m_InternalId\":\"{App.WebServerConfig.Path}/catalog_3.3.0.hash\"}]}");
        return root;
    }

    private static void Cleanup(string game, string company, string product)
    {
        try { if (Directory.Exists(game)) Directory.Delete(game, true); } catch { }
        try
        {
            var localLow = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                "AppData", "LocalLow", company, product);
            if (Directory.Exists(localLow)) Directory.Delete(localLow, true);
        }
        catch { }
    }
}
