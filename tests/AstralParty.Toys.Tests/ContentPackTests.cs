using System.IO;
using System.IO.Compression;
using System.Text.Json;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using AstralParty.Toys.Services.Skins;
using AstralParty.Toys.Services.Skins.ContentPatcher;

namespace AstralParty.Toys.Tests;

public class ContentPackTests : IDisposable
{
    private readonly string _root;

    public ContentPackTests()
    {
        _root = Path.Combine(Path.GetTempPath(), "ap-cp-tests-" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(_root);
    }

    public void Dispose()
    {
        try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
    }

    private ContentPackManager CreateManager()
    {
        var skinMgr = new SkinManager();
        var charMgr = new CharacterSkinManager();
        var audioMgr = new AudioSkinSchemeManager();
        return new ContentPackManager(_root, skinMgr, charMgr, audioMgr);
    }

    private static void CreateSolidPng(string path, int w, int h, int opaqueLeft, int opaqueTop, int opaqueW, int opaqueH)
    {
        var pixels = new byte[w * h * 4];
        for (int y = opaqueTop; y < opaqueTop + opaqueH; y++)
        {
            for (int x = opaqueLeft; x < opaqueLeft + opaqueW; x++)
            {
                int off = (y * w + x) * 4;
                pixels[off + 0] = 255;
                pixels[off + 1] = 120;
                pixels[off + 2] = 200;
                pixels[off + 3] = 255;
            }
        }
        var wb = BitmapSource.Create(w, h, 96, 96, PixelFormats.Bgra32, null, pixels, w * 4);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var enc = new PngBitmapEncoder();
        enc.Frames.Add(BitmapFrame.Create(wb));
        using var fs = File.Create(path);
        enc.Save(fs);
    }

    [Fact]
    public void CreateExportAndImportZip_RoundTripsPreservingRulesAndSettings()
    {
        string gameDir = Path.Combine(_root, "game");
        Directory.CreateDirectory(Path.Combine(gameDir, "AstralParty_ModLoader", "mods", "ContentPatcherMod"));
        File.WriteAllText(
            Path.Combine(gameDir, "AstralParty_ModLoader", "mods", "ContentPatcherMod", "config.json"),
            """
            {
              "Enabled": true,
              "FixCharacterFlicker": true,
              "DisabledPacks": [],
              "_comments": { "Enabled": { "zh-Hans": "保留注释" } }
            }
            """);

        var mgr = CreateManager();
        var created = mgr.CreatePack(gameDir, "Test.Pack", "测试内容包", "AuthorA", "1.2.0", "Desc");
        Assert.Equal("Test.Pack", created.Id);

        string srcImg = Path.Combine(_root, "card.png");
        CreateSolidPng(srcImg, 64, 64, 0, 0, 64, 64);
        mgr.SetCardImageFile(gameDir, "Test.Pack", "UT_HandCard_10001", srcImg);

        mgr.SetPackEnabled(gameDir, "Test.Pack", false);
        var settings = mgr.GetModSettings(gameDir);
        Assert.Contains("Test.Pack", settings.DisabledPacks);
        string rawCfg = File.ReadAllText(Path.Combine(gameDir, "AstralParty_ModLoader", "mods", "ContentPatcherMod", "config.json"));
        Assert.Contains("保留注释", rawCfg);

        string zipPath = Path.Combine(_root, "Test.Pack.zip");
        mgr.ExportZip(gameDir, "Test.Pack", zipPath, new ResourcePackageMetadata { Name = "市场显示", Author = "AuthorA" });

        var inspect = SkinArchiveInspector.Inspect(zipPath);
        Assert.Equal("content_pack", inspect.DetectedType);
        Assert.Equal("contentPatcher", inspect.TargetTab);
        Assert.True(inspect.CanImport);

        mgr.DeletePack(gameDir, "Test.Pack");
        Assert.Empty(mgr.ListPacks(gameDir));

        var reimported = mgr.ImportZip(gameDir, zipPath);
        Assert.Equal("Test.Pack", reimported.Id);
        Assert.Equal(1, reimported.TextureRules);
    }

    [Fact]
    public void SavePackDocuments_PreservesAdvancedVideoVariantsBattlePhaseTriggersAndUnknownFields()
    {
        string gameDir = Path.Combine(_root, "game-roundtrip");
        var mgr = CreateManager();
        mgr.CreatePack(gameDir, "Adv.Pack", "高级包", "Author", "1.0.0", "Desc");

        string packDir = mgr.ResolvePackDirectoryById(gameDir, "Adv.Pack");
        string contentPath = Path.Combine(packDir, "content.json");
        File.WriteAllText(contentPath, """
        {
          "Format": "1.0",
          "CustomTopField": "keep-me",
          "Changes": [
            {
              "Action": "Load",
              "Target": "Video:VFight_114_02",
              "FromFile": "videos/normal.usm",
              "FullScreen": true,
              "Variants": [
                { "Video": "videos/light.usm", "Voice": "audio/light.wav", "MaxDice": 2, "Weight": 1, "FutureVariantKey": 42 },
                { "Video": "videos/heavy.usm", "Voice": "audio/heavy.wav", "MinDice": 4, "DiceSource": "Attacker", "Volume": 0.9 }
              ],
              "FutureRuleKey": true
            },
            {
              "Action": "Load",
              "Target": "CharacterAnim:114/Fight-draw",
              "AtlasFile": "anims/draw.png",
              "AtlasData": "anims/draw.atlas.json",
              "TriggerPhase": "AttackerRolled",
              "BattleRole": "Attacker",
              "Loop": false,
              "HoldAfter": true,
              "MinDice": 4,
              "MaxDice": 6
            }
          ]
        }
        """);

        var (dir, manifest, doc) = mgr.LoadPack(gameDir, "Adv.Pack");
        mgr.SavePackDocuments(dir, manifest, doc);

        string saved = File.ReadAllText(contentPath);
        Assert.Contains("\"FullScreen\": true", saved);
        Assert.Contains("\"MaxDice\": 2", saved);
        Assert.Contains("\"MinDice\": 4", saved);
        Assert.Contains("\"DiceSource\": \"Attacker\"", saved);
        Assert.Contains("\"TriggerPhase\": \"AttackerRolled\"", saved);
        Assert.Contains("\"BattleRole\": \"Attacker\"", saved);
        Assert.Contains("\"HoldAfter\": true", saved);
        Assert.Contains("\"CustomTopField\": \"keep-me\"", saved);
        Assert.Contains("\"FutureRuleKey\": true", saved);
        Assert.Contains("\"FutureVariantKey\": 42", saved);
    }

    [Fact]
    public void SpriteAtlasPacker_TrimsTransparentBordersAndRecalculatesPivot()
    {
        // 100x100 frame where opaque sprite is x:[20,60) y:[10,90) -> trimmed size 40x80
        // Original pivot (0.5, 0.1) in 100x100 = (50px from left, 10px from bottom)
        // Trimmed left=20 -> X_px = 50-20 = 30 -> 30/40 = 0.75
        // Trimmed lower=90 -> bottom gap=10 -> Y_px = 10-10 = 0 -> 0/80 = 0.0
        string f1 = Path.Combine(_root, "f1.png");
        string f2 = Path.Combine(_root, "f2.png");
        CreateSolidPng(f1, 100, 100, 20, 10, 40, 80);
        CreateSolidPng(f2, 100, 100, 20, 10, 40, 80);

        string outPng = Path.Combine(_root, "atlas.png");
        string outJson = Path.Combine(_root, "atlas.atlas.json");

        var res = SpriteAtlasPacker.PackFromFiles(
            [new SpriteFrameInput(f1, 0.5, 0.1), new SpriteFrameInput(f2, 0.5, 0.1)],
            outPng,
            outJson);

        Assert.Equal(2, res.FrameCount);
        Assert.True(File.Exists(outPng));
        Assert.True(File.Exists(outJson));

        using var doc = JsonDocument.Parse(File.ReadAllText(outJson));
        var frames = doc.RootElement.GetProperty("frames");
        Assert.Equal(2, frames.GetArrayLength());
        var first = frames[0];
        Assert.Equal(40, first.GetProperty("frame").GetProperty("w").GetInt32());
        Assert.Equal(80, first.GetProperty("frame").GetProperty("h").GetInt32());
        Assert.InRange(first.GetProperty("pivot").GetProperty("x").GetDouble(), 0.749, 0.751);
        Assert.InRange(first.GetProperty("pivot").GetProperty("y").GetDouble(), -0.001, 0.001);
    }

    [Fact]
    public void MigrateLegacy_CardSkin_ReportsMonotonicProgress()
    {
        string gameDir = Path.Combine(_root, "game-mig");
        string skinDir = Path.Combine(gameDir, "AstralParty_ModLoader", "skins", "SampleCards");
        Directory.CreateDirectory(skinDir);
        CreateSolidPng(Path.Combine(skinDir, "UT_HandCard_10001.png"), 32, 32, 0, 0, 32, 32);
        CreateSolidPng(Path.Combine(skinDir, "UT_HandCard_10002.png"), 32, 32, 0, 0, 32, 32);

        var mgr = CreateManager();
        var reports = new List<(int Current, int Total, string Stage)>();
        var summary = mgr.MigrateLegacy(gameDir, "card_skin", "SampleCards", onProgress: (c, t, s) => reports.Add((c, t, s)));

        Assert.Equal(2, summary.TextureRules);
        Assert.True(reports.Count >= 4);
        Assert.Equal(0, reports[0].Current);
        Assert.Equal(2, reports[0].Total);
        Assert.Equal(2, reports[^1].Current);
        Assert.Equal(2, reports[^1].Total);
        for (int i = 1; i < reports.Count; i++)
            Assert.True(reports[i].Current >= reports[i - 1].Current);
    }

    [Fact]
    public void SavePackageMetadata_PersistsLicenseAndResourceJson_AndRoundTripsExport()
    {
        string gameDir = Path.Combine(_root, "game-lic");
        var mgr = CreateManager();
        mgr.CreatePack(gameDir, "Lic.Pack", "带许可证内容包", "AuthorB", "1.0.0", "测试说明");

        var saved = mgr.SavePackageMetadata(gameDir, "Lic.Pack", new ResourcePackageMetadata
        {
            Id = "Lic.Pack",
            Type = "content_pack",
            Version = "1.2.0",
            Name = "带许可证内容包",
            Author = "AuthorB",
            Summary = "含完整许可证",
            License = "CC-BY-NC-4.0",
            LicenseText = "SPDX-License-Identifier: CC-BY-NC-4.0\nNon-commercial use only."
        });

        Assert.Equal("CC-BY-NC-4.0", saved.License);
        Assert.Contains("Non-commercial", saved.LicenseText);

        var summary = mgr.ListPacks(gameDir).Single(p => p.Id == "Lic.Pack");
        Assert.Equal("CC-BY-NC-4.0", summary.License);
        Assert.True(summary.HasLicenseText);
        Assert.True(summary.HasResourceJson);

        string zipPath = Path.Combine(_root, "Lic.Pack.zip");
        mgr.ExportZip(gameDir, "Lic.Pack", zipPath);
        var inspect = SkinArchiveInspector.Inspect(zipPath);
        Assert.Equal("content_pack", inspect.DetectedType);
        Assert.Equal("CC-BY-NC-4.0", inspect.License);
        Assert.Contains("Non-commercial", inspect.LicenseText);
        Assert.True(inspect.HasResourceJson);
    }

    [Fact]
    public void EnsureContentPatcherModTransition_DisablesLegacyMods_AndEnablesContentPatcher()
    {
        string appDir = Path.Combine(_root, "app-cp-trans");
        string gameDir = Path.Combine(_root, "game-cp-trans");
        string modsDir = Path.Combine(gameDir, "AstralParty_ModLoader", "mods");
        string disabledDir = Path.Combine(gameDir, "AstralParty_ModLoader", "disabled_mods");
        Directory.CreateDirectory(appDir);

        static void WriteMod(string rootDir, string modId, bool enabled)
        {
            string dir = Path.Combine(rootDir, modId);
            Directory.CreateDirectory(dir);
            File.WriteAllBytes(Path.Combine(dir, modId + ".dll"), [0x4D, 0x5A, 0x00]);
            File.WriteAllText(
                Path.Combine(dir, modId + ".json"),
                $$"""{"id":"{{modId}}","name":"{{modId}}","version":"1.0.0","enabled":{{(enabled ? "true" : "false")}}}""");
        }

        // 旧版三个替换 Mod 处于启用状态，ContentPatcherMod 处于停用状态
        WriteMod(modsDir, "CardSkinMod", true);
        WriteMod(modsDir, "CharacterSkinMod", true);
        WriteMod(modsDir, "AudioSkinMod", true);
        WriteMod(modsDir, "CombatOddsMod", true);
        WriteMod(disabledDir, "ContentPatcherMod", false);

        var modManager = new Services.Modding.ModManager(appDir, appDir);
        var result = modManager.EnsureContentPatcherModTransition(gameDir);

        Assert.True(result.LegacyModsFound);
        Assert.Equal(3, result.DisabledLegacyMods.Count);
        Assert.True(result.ContentPatcherInstalled);
        Assert.True(result.EnabledContentPatcher);
        Assert.Empty(result.FailedMods);
        Assert.Contains("ContentPatcherMod", result.NoticeMessage);

        // 旧替换 Mod 已移入 disabled_mods，其他无关 Mod 不受影响，ContentPatcherMod 已移入 mods
        Assert.True(Directory.Exists(Path.Combine(disabledDir, "CardSkinMod")));
        Assert.True(Directory.Exists(Path.Combine(disabledDir, "CharacterSkinMod")));
        Assert.True(Directory.Exists(Path.Combine(disabledDir, "AudioSkinMod")));
        Assert.True(Directory.Exists(Path.Combine(modsDir, "CombatOddsMod")));
        Assert.True(Directory.Exists(Path.Combine(modsDir, "ContentPatcherMod")));
        Assert.False(Directory.Exists(Path.Combine(modsDir, "CardSkinMod")));

        // 再次检查时已无启用的旧替换 Mod，不再触发任何变更
        var second = modManager.EnsureContentPatcherModTransition(gameDir);
        Assert.False(second.LegacyModsFound);
        Assert.Empty(second.DisabledLegacyMods);
    }

    [Fact]
    public void ExportCharacterAnimationFrames_UnpacksPackedAtlasBackToPngFrames()
    {
        var gameDir = Path.Combine(_root, "game_export_frames");
        Directory.CreateDirectory(gameDir);

        var frameA = Path.Combine(_root, "f0.png");
        var frameB = Path.Combine(_root, "f1.png");
        CreateSolidPng(frameA, 48, 64, 4, 8, 36, 48);
        CreateSolidPng(frameB, 48, 64, 8, 4, 32, 52);

        var mgr = CreateManager();
        mgr.CreatePack(gameDir, "Test.FramesPack", "Frames Pack", "Tester");
        mgr.PackCharacterAnimationFromFrames(gameDir, "Test.FramesPack", 101, 0, "Idle", [frameA, frameB], 24f, true, 0.5f, 0.1f, 100f, 1f);

        var outDir = Path.Combine(_root, "unpacked_idle");
        int count = mgr.ExportCharacterAnimationFrames(gameDir, "Test.FramesPack", 101, 0, "Idle", outDir);
        Assert.Equal(2, count);
        var pngs = Directory.GetFiles(outDir, "*.png").OrderBy(x => x, StringComparer.OrdinalIgnoreCase).ToArray();
        Assert.Equal(2, pngs.Length);
        Assert.All(pngs, p => Assert.True(new FileInfo(p).Length > 64));
    }

    [Fact]
    public void CharacterAnimationPerFrameEditing_SupportsReplaceInsertMoveDeleteAndSingleExport()
    {
        var gameDir = Path.Combine(_root, "game_per_frame");
        Directory.CreateDirectory(gameDir);

        var frameA = Path.Combine(_root, "pf0.png");
        var frameB = Path.Combine(_root, "pf1.png");
        var frameC = Path.Combine(_root, "pf2.png");
        var replacement = Path.Combine(_root, "pf_replace.png");
        CreateSolidPng(frameA, 60, 60, 10, 10, 20, 40);
        CreateSolidPng(frameB, 60, 60, 14, 12, 24, 38);
        CreateSolidPng(frameC, 60, 60, 8, 8, 28, 44);
        CreateSolidPng(replacement, 80, 80, 16, 16, 48, 48);

        var mgr = CreateManager();
        mgr.CreatePack(gameDir, "Test.PerFrame", "Per Frame Pack", "Tester");
        mgr.PackCharacterAnimationFromFrames(gameDir, "Test.PerFrame", 101, 0, "Idle", [frameA, frameB], 30f, true, 0.5f, 0.1f, 100f, 1f);

        // 替换第 2 帧（索引 1）并保留第 1 帧原始尺寸与锚点
        var repRes = mgr.ReplaceCharacterAnimationFrame(gameDir, "Test.PerFrame", 101, 0, "Idle", 1, replacement);
        Assert.Equal(2, repRes.FrameCount);

        var atlasJsonPath = Path.Combine(
            ContentPackManager.PacksRoot(gameDir),
            "Test.PerFrame",
            "assets",
            "atlases",
            "101_Idle.atlas.json");
        using (var doc = JsonDocument.Parse(File.ReadAllText(atlasJsonPath)))
        {
            var frames = doc.RootElement.GetProperty("frames");
            Assert.Equal(2, frames.GetArrayLength());
            Assert.Equal(20, frames[0].GetProperty("frame").GetProperty("w").GetInt32());
            Assert.Equal(48, frames[1].GetProperty("frame").GetProperty("w").GetInt32());
        }

        // 在第 2 帧后插入第 3 帧
        var insRes = mgr.InsertCharacterAnimationFrames(gameDir, "Test.PerFrame", 101, 0, "Idle", 2, [frameC]);
        Assert.Equal(3, insRes.FrameCount);

        // 把索引 2（宽 28）移到索引 0
        var moveRes = mgr.MoveCharacterAnimationFrame(gameDir, "Test.PerFrame", 101, 0, "Idle", 2, 0);
        Assert.Equal(3, moveRes.FrameCount);
        using (var doc = JsonDocument.Parse(File.ReadAllText(atlasJsonPath)))
        {
            var frames = doc.RootElement.GetProperty("frames");
            Assert.Equal(28, frames[0].GetProperty("frame").GetProperty("w").GetInt32());
            Assert.Equal(20, frames[1].GetProperty("frame").GetProperty("w").GetInt32());
        }

        // 导出单帧并校验可读 PNG
        var exportedSingle = Path.Combine(_root, "single_frame_0.png");
        mgr.ExportCharacterAnimationSingleFrame(gameDir, "Test.PerFrame", 101, 0, "Idle", 0, exportedSingle);
        Assert.True(File.Exists(exportedSingle));
        Assert.True(new FileInfo(exportedSingle).Length > 64);

        // 删除 2 帧，剩 1 帧后再删应拒绝
        Assert.Equal(2, mgr.DeleteCharacterAnimationFrame(gameDir, "Test.PerFrame", 101, 0, "Idle", 1).FrameCount);
        Assert.Equal(1, mgr.DeleteCharacterAnimationFrame(gameDir, "Test.PerFrame", 101, 0, "Idle", 0).FrameCount);
        Assert.Throws<InvalidOperationException>(() =>
            mgr.DeleteCharacterAnimationFrame(gameDir, "Test.PerFrame", 101, 0, "Idle", 0));
    }

    [Fact]
    public void NormalizeRelativePath_RejectsLeadingTraversalAndPreservesLeadingDots()
    {
        Assert.Equal("assets/card.png", ContentPackManager.NormalizeRelativePath("./assets/card.png"));
        Assert.Equal(".meta/icon.png", ContentPackManager.NormalizeRelativePath(".meta/icon.png"));
        Assert.Throws<ArgumentException>(() => ContentPackManager.NormalizeRelativePath("../../secret.txt"));
        Assert.Throws<ArgumentException>(() => ContentPackManager.NormalizeRelativePath("  /abs/path.png"));
        Assert.Throws<ArgumentException>(() => ContentPackManager.NormalizeRelativePath("  \\abs\\path.png"));
    }

    [Fact]
    public void MakeSafePackId_CollapsesConsecutiveDotsToPassValidation()
    {
        var id = ContentPackManager.MakeSafePackId("Cards.my..skin...v1");
        Assert.Equal("Cards.my.skin.v1", id);
        ContentPackManager.ValidatePackId(id);

        var dotOnly = ContentPackManager.MakeSafePackId("...");
        ContentPackManager.ValidatePackId(dotOnly);

        var nonAscii = ContentPackManager.MakeSafePackId("Cards.中文皮肤..v1");
        Assert.Equal("Cards.____.v1", nonAscii);
        ContentPackManager.ValidatePackId(nonAscii);
    }

    [Fact]
    public void SpriteAtlasPacker_SplitsIntoMultiPage4PxAlignedSheetsAndRoundTripsExport()
    {
        var inputs = new List<SpriteFrameInput>();
        for (int i = 0; i < 6; i++)
        {
            string f = Path.Combine(_root, $"mp_{i}.png");
            // 6 张 80x80 不透明帧，在 maxWidth=120, maxHeight=180 下每页最多放 2 张 -> 需拆成 3 页
            CreateSolidPng(f, 80, 80, 0, 0, 80, 80);
            inputs.Add(new SpriteFrameInput(f, 0.5, 0.1));
        }

        string outPng = Path.Combine(_root, "multi.png");
        string outJson = Path.Combine(_root, "multi.atlas.json");
        var res = SpriteAtlasPacker.PackFromFiles(inputs, outPng, outJson, maxWidth: 120, maxHeight: 180);

        Assert.Equal(6, res.FrameCount);
        Assert.Equal(3, res.PageCount);
        Assert.False(res.ExceedsMobileLimit);
        Assert.Equal(0, res.Width % 4);
        Assert.Equal(0, res.Height % 4);
        Assert.True(res.Width <= 120);
        Assert.True(res.Height <= 180);

        string p1 = SpriteAtlasPacker.BuildPagePngPath(outPng, 1);
        string p2 = SpriteAtlasPacker.BuildPagePngPath(outPng, 2);
        Assert.True(File.Exists(outPng));
        Assert.True(File.Exists(p1));
        Assert.True(File.Exists(p2));

        using (var doc = JsonDocument.Parse(File.ReadAllText(outJson)))
        {
            var pages = doc.RootElement.GetProperty("meta").GetProperty("pages");
            Assert.Equal(3, pages.GetArrayLength());
            var frames = doc.RootElement.GetProperty("frames");
            Assert.Equal(6, frames.GetArrayLength());
            Assert.Contains(frames.EnumerateArray(), f => f.GetProperty("page").GetInt32() == 2);
        }

        // 重新打成更小的 1 页时，旧分页文件应自动清理
        var smallRes = SpriteAtlasPacker.PackFromFiles(inputs.Take(2).ToList(), outPng, outJson, maxWidth: 256, maxHeight: 256);
        Assert.Equal(1, smallRes.PageCount);
        Assert.Equal(0, smallRes.Width % 4);
        Assert.Equal(0, smallRes.Height % 4);
        Assert.False(File.Exists(p1));
        Assert.False(File.Exists(p2));

        // 校验多页图集在 ContentPackManager 拆帧导出链路中可无损读回全部帧
        string gameDir = Path.Combine(_root, "game_multipage_export");
        var mgr = CreateManager();
        mgr.CreatePack(gameDir, "Test.MultiPage", "MultiPage Pack", "Tester");
        string packDir = Path.Combine(ContentPackManager.PacksRoot(gameDir), "Test.MultiPage");
        string relPng = "assets/atlases/101_Fight-attack.png";
        string relJson = "assets/atlases/101_Fight-attack.atlas.json";
        SpriteAtlasPacker.PackFromFiles(
            inputs,
            Path.Combine(packDir, relPng.Replace('/', Path.DirectorySeparatorChar)),
            Path.Combine(packDir, relJson.Replace('/', Path.DirectorySeparatorChar)),
            maxWidth: 120,
            maxHeight: 180);

        string contentJsonPath = Path.Combine(packDir, "content.json");
        File.WriteAllText(contentJsonPath, """
        {
          "Format": "1.0",
          "Changes": [
            {
              "Action": "Load",
              "Target": "CharacterAnim:101/Fight-attack",
              "AtlasFile": "assets/atlases/101_Fight-attack.png",
              "AtlasData": "assets/atlases/101_Fight-attack.atlas.json",
              "Fps": 30,
              "Loop": false
            }
          ]
        }
        """);

        string unpackedDir = Path.Combine(_root, "unpacked_multipage");
        int exported = mgr.ExportCharacterAnimationFrames(gameDir, "Test.MultiPage", 101, 0, "Fight-attack", unpackedDir);
        Assert.Equal(6, exported);
        Assert.Equal(6, Directory.GetFiles(unpackedDir, "*.png").Length);
    }
}
