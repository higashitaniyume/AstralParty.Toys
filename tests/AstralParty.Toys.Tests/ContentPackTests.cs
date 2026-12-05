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
        Assert.Equal("overview", inspect.TargetTab);
        Assert.True(inspect.CanImport);

        mgr.DeletePack(gameDir, "Test.Pack");
        Assert.Empty(mgr.ListPacks(gameDir));

        var reimported = mgr.ImportZip(gameDir, zipPath);
        Assert.Equal("Test.Pack", reimported.Id);
        Assert.Equal(1, reimported.TextureRules);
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
}
