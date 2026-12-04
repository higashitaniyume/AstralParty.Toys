using System.IO.Compression;
using AssetsTools.NET;
using AssetsTools.NET.Extra;
using AstralParty.Toys.AssetEngine.Bundles;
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

    [Fact]
    public void CopyAssetFieldsForUpgrade_ResizesArraysAndRemapsPPtrs()
    {
        static AssetTypeTemplateField Leaf(string name, string type, AssetValueType vt) =>
            new() { Name = name, Type = type, ValueType = vt, Children = [] };

        static AssetTypeTemplateField Node(string name, string type, params AssetTypeTemplateField[] children) =>
            new() { Name = name, Type = type, ValueType = AssetValueType.None, Children = [.. children] };

        static AssetTypeTemplateField Vec(string name, AssetTypeTemplateField elem) =>
            Node(name, "vector", new AssetTypeTemplateField
            {
                Name = "Array",
                Type = "Array",
                ValueType = AssetValueType.Array,
                IsArray = true,
                Children = [Leaf("size", "int", AssetValueType.Int32), elem]
            });

        static AssetTypeTemplateField BuildClipTemplate(bool unity2022)
        {
            var streamed = unity2022
                ? Node("m_StreamedClip", "StreamedClip",
                    Vec("data", Leaf("data", "unsigned int", AssetValueType.UInt32)),
                    Leaf("curveCount", "UInt16", AssetValueType.UInt16),
                    Leaf("discreteCurveCount", "UInt16", AssetValueType.UInt16))
                : Node("m_StreamedClip", "StreamedClip",
                    Vec("data", Leaf("data", "unsigned int", AssetValueType.UInt32)),
                    Leaf("curveCount", "unsigned int", AssetValueType.UInt32));

            var gbElem = Node("data", "GenericBinding", Leaf("isPPtrCurve", "UInt8", AssetValueType.UInt8));
            var pptrElem = Node("data", "PPtr<Object>",
                Leaf("m_FileID", "int", AssetValueType.Int32),
                Leaf("m_PathID", "SInt64", AssetValueType.Int64));

            return Node("Base", "AnimationClip",
                Node("m_MuscleClip", "ClipMuscleConstant",
                    Node("m_Clip", "OffsetPtr",
                        Node("data", "Clip", streamed))),
                Node("m_ClipBindingConstant", "AnimationClipBindingConstant",
                    Vec("genericBindings", gbElem),
                    Vec("pptrCurveMapping", pptrElem)));
        }

        var src = ValueBuilder.DefaultValueFieldFromTemplate(BuildClipTemplate(unity2022: false));
        var dst = ValueBuilder.DefaultValueFieldFromTemplate(BuildClipTemplate(unity2022: true));

        var srcStreamArr = src["m_MuscleClip"]["m_Clip"]["data"]["m_StreamedClip"]["data"]["Array"];
        foreach (uint val in new uint[] { 4286578687u, 1u, 99u, 2139095040u })
        {
            var item = ValueBuilder.DefaultValueFieldFromArrayTemplate(srcStreamArr);
            item.AsUInt = val;
            srcStreamArr.Children.Add(item);
        }
        src["m_MuscleClip"]["m_Clip"]["data"]["m_StreamedClip"]["curveCount"].AsUInt = 1u;

        var srcGbArr = src["m_ClipBindingConstant"]["genericBindings"]["Array"];
        var gbItem = ValueBuilder.DefaultValueFieldFromArrayTemplate(srcGbArr);
        gbItem["isPPtrCurve"].AsByte = 1;
        srcGbArr.Children.Add(gbItem);

        var srcPptrArr = src["m_ClipBindingConstant"]["pptrCurveMapping"]["Array"];
        foreach (var (fid, pid) in new[] { (0, 1001L), (0, 1002L), (1, 1001L) })
        {
            var p = ValueBuilder.DefaultValueFieldFromArrayTemplate(srcPptrArr);
            p["m_FileID"].AsInt = fid;
            p["m_PathID"].AsLong = pid;
            srcPptrArr.Children.Add(p);
        }

        var dstPptrArr = dst["m_ClipBindingConstant"]["pptrCurveMapping"]["Array"];
        for (int i = 0; i < 5; i++)
        {
            var oldP = ValueBuilder.DefaultValueFieldFromArrayTemplate(dstPptrArr);
            oldP["m_PathID"].AsLong = 9999L + i;
            dstPptrArr.Children.Add(oldP);
        }

        var remap = new Dictionary<long, long> { [1001L] = 5001L, [1002L] = 1002L };
        BundleMerger.CopyAssetFieldsForUpgrade((int)AssetClassID.AnimationClip, src, dst, preserveMonoBehaviourHeader: false);
        BundleMerger.RemapPPtrs(dst, remap);

        var dstStream = dst["m_MuscleClip"]["m_Clip"]["data"]["m_StreamedClip"];
        Assert.Equal(4, dstStream["data"]["Array"].Children.Count);
        Assert.Equal(new uint[] { 4286578687u, 1u, 99u, 2139095040u }, dstStream["data"]["Array"].Children.Select(c => c.AsUInt).ToArray());
        Assert.Equal((ushort)0, dstStream["curveCount"].AsUShort);
        Assert.Equal((ushort)1, dstStream["discreteCurveCount"].AsUShort);

        Assert.Equal(3, dstPptrArr.Children.Count);
        Assert.Equal(5001L, dstPptrArr.Children[0]["m_PathID"].AsLong);
        Assert.Equal(1002L, dstPptrArr.Children[1]["m_PathID"].AsLong);
        Assert.Equal(1001L, dstPptrArr.Children[2]["m_PathID"].AsLong);
    }

    [Fact]
    public void ManagedReferencesRegistry_DetectsByteDiffCopiesPayloadAndPreservesHeader()
    {
        static AssetTypeTemplateField Leaf(string name, string type, AssetValueType vt) =>
            new() { Name = name, Type = type, ValueType = vt, Children = [] };

        static AssetTypeTemplateField BuildMonoBehaviourTemplate() =>
            new()
            {
                Name = "Base",
                Type = "MonoBehaviour",
                ValueType = AssetValueType.None,
                Children =
                [
                    new AssetTypeTemplateField
                    {
                        Name = "m_GameObject",
                        Type = "PPtr<GameObject>",
                        ValueType = AssetValueType.None,
                        Children = [Leaf("m_FileID", "int", AssetValueType.Int32), Leaf("m_PathID", "SInt64", AssetValueType.Int64)]
                    },
                    new AssetTypeTemplateField
                    {
                        Name = "m_Script",
                        Type = "PPtr<MonoScript>",
                        ValueType = AssetValueType.None,
                        Children = [Leaf("m_FileID", "int", AssetValueType.Int32), Leaf("m_PathID", "SInt64", AssetValueType.Int64)]
                    },
                    Leaf("m_Name", "string", AssetValueType.String),
                    Leaf("references", "ManagedReferencesRegistry", AssetValueType.ManagedReferencesRegistry)
                ]
            };

        static AssetTypeValueField MakePayload(byte[] bytes)
        {
            var tpl = new AssetTypeTemplateField
            {
                Name = "data",
                Type = "CriSerializedBytesAssetImpl",
                ValueType = AssetValueType.None,
                Children =
                [
                    new AssetTypeTemplateField
                    {
                        Name = "data",
                        Type = "vector",
                        ValueType = AssetValueType.None,
                        Children =
                        [
                            new AssetTypeTemplateField { Name = "Array", Type = "Array", ValueType = AssetValueType.ByteArray, Children = [] }
                        ]
                    }
                ]
            };
            var f = ValueBuilder.DefaultValueFieldFromTemplate(tpl);
            f["data"]["Array"].AsByteArray = bytes;
            return f;
        }

        var mbTpl = BuildMonoBehaviourTemplate();
        var src = ValueBuilder.DefaultValueFieldFromTemplate(mbTpl);
        var dst = ValueBuilder.DefaultValueFieldFromTemplate(mbTpl);

        src["m_Name"].AsString = "VSkill_Hero115";
        src["m_Script"]["m_FileID"].AsInt = 2;
        src["m_Script"]["m_PathID"].AsLong = 111L;
        src["references"].AsManagedReferencesRegistry = new ManagedReferencesRegistry
        {
            version = 2,
            references =
            [
                new AssetTypeReferencedObject
                {
                    rid = 1,
                    type = new AssetTypeReference("CriSerializedBytesAssetImpl", "CriWare.Assets", "CriMw.CriWare.Assets.Runtime"),
                    data = MakePayload([0x43, 0x52, 0x49, 0x44, 1, 2, 3, 4])
                }
            ]
        };

        dst["m_Name"].AsString = "VSkill_Hero115";
        dst["m_Script"]["m_FileID"].AsInt = 5;
        dst["m_Script"]["m_PathID"].AsLong = 222L;
        dst["references"].AsManagedReferencesRegistry = new ManagedReferencesRegistry
        {
            version = 2,
            references =
            [
                new AssetTypeReferencedObject
                {
                    rid = 1,
                    type = new AssetTypeReference("CriSerializedBytesAssetImpl", "CriWare.Assets", "CriMw.CriWare.Assets.Runtime"),
                    data = MakePayload([0x00, 0x00, 0x00, 0x00])
                }
            ]
        };

        Assert.False(BundleMerger.AreFieldsEqual(src, dst));

        BundleMerger.CopyAssetFieldsForUpgrade((int)AssetClassID.MonoBehaviour, src, dst, preserveMonoBehaviourHeader: true);

        Assert.True(BundleMerger.AreFieldsEqual(src["references"], dst["references"]));
        Assert.Equal(new byte[] { 0x43, 0x52, 0x49, 0x44, 1, 2, 3, 4 }, dst["references"].AsManagedReferencesRegistry.references[0].data["data"]["Array"].AsByteArray);
        Assert.Equal(5, dst["m_Script"]["m_FileID"].AsInt);
        Assert.Equal(222L, dst["m_Script"]["m_PathID"].AsLong);
    }

    [Fact]
    public void UnityVersionMismatch_EmitsWarningAndPrioritizesItInApplyMessages()
    {
        Assert.False(AstralParty.Toys.AssetEngine.Engine.AssetEngine.IsUnityVersionMismatch("2022.3.62f3", "2022.3.62f3"));
        Assert.False(AstralParty.Toys.AssetEngine.Engine.AssetEngine.IsUnityVersionMismatch("", "2022.3.62f3"));
        Assert.True(AstralParty.Toys.AssetEngine.Engine.AssetEngine.IsUnityVersionMismatch("2021.3.45f2", "2022.3.62f3"));

        var session = new EngineSession(Path.GetTempPath());
        var stats = new Dictionary<string, (HashSet<string> ModVersions, HashSet<string> GameVersions, int Count)>(StringComparer.OrdinalIgnoreCase);
        AstralParty.Toys.AssetEngine.Engine.AssetEngine.RecordUnityVersionMismatch(stats, "rm-1", "2021.3.45f2", "2022.3.62f3");
        AstralParty.Toys.AssetEngine.Engine.AssetEngine.RecordUnityVersionMismatch(stats, "rm-1", "2021.3.45f2", "2022.3.62f3");

        for (int i = 0; i < 60; i++)
            session.AddDiagnostic(DiagnosticSeverity.Warning, $"缺少 TypeTree #{i}", code: "MERGE_MISSING_TYPETREE");

        AstralParty.Toys.AssetEngine.Engine.AssetEngine.EmitUnityVersionMismatchWarnings(
            stats,
            new Dictionary<string, string> { ["rm-1"] = "太刀旧包" },
            session,
            isPlanOnly: false);

        var formatted = ResourceModManager.FormatApplyMessages(session.SnapshotDiagnostics());
        Assert.Equal(50, formatted.Length);
        Assert.StartsWith("[W] 模组「太刀旧包」中有 2 个 Bundle 的 Unity 版本（2021.3.45f2）与当前游戏（2022.3.62f3）不一致", formatted[0]);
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
