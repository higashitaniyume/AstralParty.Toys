using System.Text.Json;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using AstralParty.Toys.Services.Modding;
using AstralParty.Toys.Services.Skins;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class SkinChanceServiceTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "toys-skinchance-" + Guid.NewGuid().ToString("N"));
    private readonly string _game;
    private readonly ModManager _mods;
    private readonly ModRollbackJournal _journal;
    private readonly SkinChanceService _service;

    public SkinChanceServiceTests()
    {
        _game = Path.Combine(_root, "game");
        Directory.CreateDirectory(Path.Combine(_game, ModManager.LoaderFolderName, ModManager.ModsFolderName));
        File.WriteAllBytes(Path.Combine(_game, "version.dll"), [0]);
        var app = Path.Combine(_root, "app");
        Directory.CreateDirectory(app);
        _mods = new ModManager(app);
        _journal = new ModRollbackJournal(_mods);

        var modDir = Path.Combine(_game, ModManager.LoaderFolderName, ModManager.ModsFolderName, SkinChanceService.ModId);
        Directory.CreateDirectory(modDir);
        File.WriteAllBytes(Path.Combine(modDir, SkinChanceService.ModFileName), [0x4D, 0x5A]);
        File.WriteAllText(Path.Combine(modDir, SkinChanceService.ModId + ".json"),
            """{"id":"SkinChanceMod","name":"战损立绘","version":"1.3.5","enabled":true,"sdkVersion":"3.8.1"}""");

        _service = new SkinChanceService(_mods, _journal,
            Path.GetDirectoryName(TestPaths.ProtocolAssembly)!, TestPaths.GameDataDirectory);
    }

    public void Dispose()
    {
        try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
    }

    private string ModDir => Path.Combine(_game, ModManager.LoaderFolderName, ModManager.ModsFolderName, SkinChanceService.ModId);
    private string SkinsDir => Path.Combine(ModDir, SkinChanceService.SkinsFolderName);

    private string SkinDir(string folder) => Path.Combine(SkinsDir, folder);
    private string ConfigPath(string folder) => Path.Combine(SkinDir(folder), "config.json");

    private void WriteSkin(string folder, string json)
    {
        Directory.CreateDirectory(SkinDir(folder));
        File.WriteAllText(ConfigPath(folder), json);
    }

    private static byte[] Png(int width, int height)
    {
        var stride = width * 4;
        var pixels = new byte[stride * height];
        for (var i = 0; i < pixels.Length; i++) pixels[i] = (byte)(i * 17);
        var source = BitmapSource.Create(width, height, 96, 96, PixelFormats.Bgra32, null, pixels, stride);
        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(source));
        using var stream = new MemoryStream();
        encoder.Save(stream);
        return stream.ToArray();
    }

    [Fact]
    public void Catalog_ListsSkinsWithHeroAndSkinNames()
    {
        var state = _service.GetState(_game);

        Assert.True(state.ModInstalled);
        Assert.True(state.Compatible);
        Assert.True(state.Skins.Count >= 130, $"只解出 {state.Skins.Count} 张皮肤");
        var skin = Assert.Single(state.Skins, item => item.ItemId == 100101001);
        Assert.Equal(101, skin.HeroId);
        Assert.Equal("帕露南", skin.HeroName);
        Assert.Equal("初始皮肤-帕露南", skin.Name);
        Assert.Equal(3, skin.TotalStages);
        Assert.Equal(0, skin.Configured);
        Assert.False(skin.FolderExists);
    }

    [Fact]
    public void ExistingConfig_MergesStagesAndReadsPreview()
    {
        const string folder = "100101001_初始皮肤-帕露南";
        Directory.CreateDirectory(SkinDir(folder));
        File.WriteAllBytes(Path.Combine(SkinDir(folder), "1.png"), Png(64, 128));
        WriteSkin(folder, """
        {
          "itemId": 100101001,
          "name": "初始皮肤-帕露南",
          "custom": { "keep": true },
          "stages": [
            { "hpPercent": 100, "image": "0" },
            { "hpPercent": 60, "image": "1.png", "scale": 1.1, "offsetX": 4, "offsetY": -2 },
            { "hpPercent": 25, "image": "2.png" }
          ]
        }
        """);

        var state = _service.GetState(_game);
        var skin = Assert.Single(state.Skins, item => item.ItemId == 100101001);
        Assert.True(skin.FolderExists);
        Assert.True(skin.ConfigExists);
        Assert.Equal(1, skin.Configured);

        var detail = _service.GetSkin(_game, folder);
        var damaged = detail.Stages.Single(stage => stage.HpPercent == 60);
        Assert.True(damaged.HasImage);
        Assert.Equal(64, damaged.Width);
        Assert.Equal(128, damaged.Height);
        Assert.StartsWith("data:image/jpeg;base64,", damaged.Preview);
        Assert.False(detail.Stages.Single(stage => stage.HpPercent == 25).HasImage);
    }

    [Fact]
    public void UpdateStage_PreservesUnknownFieldsAndJournalRestoresOriginal()
    {
        const string folder = "100101001_初始皮肤-帕露南";
        WriteSkin(folder, """
        {
          "itemId": 100101001,
          "stages": [
            { "hpPercent": 100, "image": "0" },
            { "hpPercent": 60, "image": "1.png", "scale": 1.2 }
          ],
          "custom": { "keep": 7 }
        }
        """);
        var original = File.ReadAllText(ConfigPath(folder));

        _service.UpdateStage(_game, folder, 1, hpPercent: 50, scale: 1.5, offsetX: 12, offsetY: -8);

        using var document = JsonDocument.Parse(File.ReadAllText(ConfigPath(folder)));
        Assert.Equal(7, document.RootElement.GetProperty("custom").GetProperty("keep").GetInt32());
        var stage = document.RootElement.GetProperty("stages")[1];
        Assert.Equal(50, stage.GetProperty("hpPercent").GetInt32());
        Assert.Equal(1.5, stage.GetProperty("scale").GetDouble());

        var entry = _journal.ListEntries().First(item => item.Kind == "skinChanceConfig");
        var rollback = _journal.Rollback(entry.Id, force: false);
        Assert.True(rollback.Ok, string.Join(" / ", rollback.Failed));
        Assert.Equal(original, File.ReadAllText(ConfigPath(folder)));
    }

    [Fact]
    public void SetStageImage_WritesPngAndRollbackDeletesIt()
    {
        const string folder = "100101001_初始皮肤-帕露南";
        WriteSkin(folder, """
        {
          "itemId": 100101001,
          "stages": [
            { "hpPercent": 100, "image": "0" },
            { "hpPercent": 60, "image": "0" },
            { "hpPercent": 25, "image": "0" }
          ]
        }
        """);
        var source = Path.Combine(_root, "source.png");
        File.WriteAllBytes(source, Png(80, 160));
        var original = File.ReadAllText(ConfigPath(folder));

        var detail = _service.SetStageImage(_game, folder, 1, source);

        var stage = detail.Stages.Single(item => item.Index == 1);
        Assert.False(stage.IsOriginal);
        Assert.True(stage.HasImage);
        Assert.EndsWith(".png", stage.Image);
        Assert.True(File.Exists(Path.Combine(SkinDir(folder), stage.Image)));
        Assert.Equal(80, stage.Width);
        Assert.Equal(160, stage.Height);

        var entry = _journal.ListEntries().First(item => item.Kind == "skinChanceImage");
        var rollback = _journal.Rollback(entry.Id, force: false);
        Assert.True(rollback.Ok, string.Join(" / ", rollback.Failed));
        Assert.Equal(original, File.ReadAllText(ConfigPath(folder)));
        Assert.False(File.Exists(Path.Combine(SkinDir(folder), stage.Image)));
    }

    [Fact]
    public void SetRootOptions_PreservesUnknownKeys()
    {
        var rootPath = Path.Combine(ModDir, "config.json");
        File.WriteAllText(rootPath, """{"enabled":true,"hideFightVideo":true,"future":42}""");

        var options = _service.SetRootOptions(_game, enabled: false, hideFightVideo: false, reloadSeconds: 5, editKey: "F11");

        Assert.False(options.Enabled);
        Assert.False(options.HideFightVideo);
        Assert.Equal(5, options.ReloadSeconds);
        Assert.Equal("F11", options.EditKey);
        using var document = JsonDocument.Parse(File.ReadAllText(rootPath));
        Assert.Equal(42, document.RootElement.GetProperty("future").GetInt32());
    }

    [Fact]
    public void ResetStage_SetsImageToOriginal()
    {
        const string folder = "100101001_初始皮肤-帕露南";
        Directory.CreateDirectory(SkinDir(folder));
        File.WriteAllBytes(Path.Combine(SkinDir(folder), "1.png"), Png(16, 16));
        WriteSkin(folder, """
        {
          "itemId": 100101001,
          "stages": [
            { "hpPercent": 100, "image": "0" },
            { "hpPercent": 60, "image": "1.png", "scale": 1.4, "offsetX": 10, "offsetY": 5 }
          ]
        }
        """);

        var detail = _service.ResetStage(_game, folder, 1);

        var stage = detail.Stages.Single(item => item.Index == 1);
        Assert.True(stage.IsOriginal);
        Assert.Equal(0, stage.Width);
        using var document = JsonDocument.Parse(File.ReadAllText(ConfigPath(folder)));
        var node = document.RootElement.GetProperty("stages")[1];
        Assert.Equal("0", node.GetProperty("image").GetString());
        Assert.Equal(1.0, node.GetProperty("scale").GetDouble());
    }

    [Fact]
    public void UnknownFolder_IsListedAndCanBeRead()
    {
        const string folder = "999999999_临时皮肤";
        WriteSkin(folder, """{"itemId":999999999,"name":"临时皮肤","stages":[{"hpPercent":100,"image":"0"}]}""");

        var state = _service.GetState(_game);
        var skin = Assert.Single(state.Skins, item => item.Folder == folder);
        Assert.False(skin.IsKnown);
        Assert.Equal(999999999, skin.ItemId);
        Assert.Equal("临时皮肤", skin.Name);

        var detail = _service.GetSkin(_game, folder);
        Assert.Single(detail.Stages);
    }

    [Fact]
    public void FolderTraversal_IsRejected()
    {
        Assert.Throws<InvalidOperationException>(() => _service.GetSkin(_game, ".."));
        Assert.Throws<InvalidOperationException>(() => _service.GetSkin(_game, "a/b"));
    }
}
