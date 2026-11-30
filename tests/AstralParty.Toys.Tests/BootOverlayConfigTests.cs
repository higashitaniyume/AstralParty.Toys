using AstralParty.Toys.Models;
using AstralParty.Toys.Services;
using AstralParty.Toys.Services.Common;
using AstralParty.Toys.Tests.Support;
using Xunit;

namespace AstralParty.Toys.Tests;

/// <summary>
/// 加载界面配置（boot-overlay.json）的读写：
/// 加载器首次启动会生成带 // 注释的模板，Toys 保存时必须就地替换字面量，
/// 不能把注释、空行与未知键抹掉，也不能被注释里的同名文字骗到。
/// </summary>
public sealed class BootOverlayConfigTests
{
    private const string AnnotatedTemplate = """
        {
          // 总开关：关闭后不显示全屏加载界面
          "enabled": true,
          // 背景不透明度 0~1；注释里也提到 "backgroundOpacity": 0.9 这种写法
          "backgroundOpacity": 0.75,
          "backgroundColor": "#FBB8D9",
          "mascotMode": "random",
          "unknownKeyFromFutureVersion": { "keep": true, "nested": [1, 2, 3] }
        }
        """;

    private sealed class Harness : IDisposable
    {
        public TestSandbox Sandbox { get; } = new("toys-boot-overlay");
        public string Game { get; }
        public ModManager Manager { get; }

        public Harness()
        {
            Game = Sandbox.EnsureDirectory("game");
            Manager = new ModManager(Sandbox.Root, Sandbox.EnsureDirectory("profile"));
            Manager.SaveStoredGameDirectory(Game);
        }

        public string ConfigPath => Manager.BootOverlayConfigPath(Game);

        public void WriteTemplate(string text)
        {
            Directory.CreateDirectory(ModConfigLocator.LoaderDirectory(Game));
            File.WriteAllText(ConfigPath, text);
        }

        public void Dispose() => Sandbox.Dispose();
    }

    [Fact]
    public void Read_DefaultsWhenFileMissing()
    {
        using var harness = new Harness();
        var config = harness.Manager.ReadBootOverlayConfig(harness.Game);

        Assert.True(config.Enabled);
        // 与加载器默认值保持一致：自动进入 + 背景 95%
        Assert.False(config.WaitForClick);
        Assert.Equal(0.95, config.BackgroundOpacity, 3);
        Assert.Equal(9, config.TimelineRows);
        Assert.Equal("random", config.MascotMode);
        // 文件缺失时不该凭空落盘：首次启动由加载器自己生成带注释的模板
        Assert.False(File.Exists(harness.ConfigPath));
    }

    [Fact]
    public void Save_PreservesCommentsAndUnknownKeys()
    {
        using var harness = new Harness();
        harness.WriteTemplate(AnnotatedTemplate);

        harness.Manager.SaveBootOverlayConfig(harness.Game, new BootOverlayConfig
        {
            Enabled = false,
            BackgroundOpacity = 0.3,
            BackgroundColor = "#102030",
            MascotMode = "fixed",
            MascotKey = "Hero107_04_Walk_PC"
        });

        var text = File.ReadAllText(harness.ConfigPath);
        Assert.Contains("// 总开关：关闭后不显示全屏加载界面", text);
        Assert.Contains("unknownKeyFromFutureVersion", text);
        Assert.Contains("\"enabled\": false", text);
        Assert.Contains("\"backgroundOpacity\": 0.3", text);
        Assert.Contains("\"backgroundColor\": \"#102030\"", text);
        Assert.Contains("\"mascotMode\": \"fixed\"", text);
        Assert.Contains("\"mascotKey\": \"Hero107_04_Walk_PC\"", text);

        var reread = harness.Manager.ReadBootOverlayConfig(harness.Game);
        Assert.False(reread.Enabled);
        Assert.Equal(0.3, reread.BackgroundOpacity, 3);
        Assert.Equal("#102030", reread.BackgroundColor);
        Assert.Equal("fixed", reread.MascotMode);
        Assert.Equal("Hero107_04_Walk_PC", reread.MascotKey);
    }

    [Fact]
    public void Save_IsNotFooledByCommentedOutValue()
    {
        using var harness = new Harness();
        harness.WriteTemplate(AnnotatedTemplate);

        harness.Manager.SaveBootOverlayConfig(harness.Game, new BootOverlayConfig { BackgroundOpacity = 0.5 });

        var text = File.ReadAllText(harness.ConfigPath);
        Assert.Contains("// 背景不透明度 0~1；注释里也提到 \"backgroundOpacity\": 0.9 这种写法", text);
        Assert.Contains("\"backgroundOpacity\": 0.5", text);
        Assert.Equal(0.5, harness.Manager.ReadBootOverlayConfig(harness.Game).BackgroundOpacity, 3);
    }

    [Fact]
    public void Save_ClampsOutOfRangeValues()
    {
        using var harness = new Harness();

        harness.Manager.SaveBootOverlayConfig(harness.Game, new BootOverlayConfig
        {
            BackgroundOpacity = 5,
            TimelineRows = 99,
            MascotHeightPx = 1,
            MascotSpeed = 99
        });

        var reread = harness.Manager.ReadBootOverlayConfig(harness.Game);
        Assert.Equal(1.0, reread.BackgroundOpacity, 3);
        Assert.Equal(14, reread.TimelineRows);
        Assert.Equal(64, reread.MascotHeightPx, 3);
        Assert.Equal(2.0, reread.MascotSpeed, 3);
    }

    [Fact]
    public void Save_CreatesFileWhenLoaderHasNotRunYet()
    {
        using var harness = new Harness();
        harness.Manager.SaveBootOverlayConfig(harness.Game, new BootOverlayConfig { EnterText = "开始" });

        Assert.True(File.Exists(harness.ConfigPath));
        Assert.Equal("开始", harness.Manager.ReadBootOverlayConfig(harness.Game).EnterText);
    }

    [Fact]
    public void Save_KeepsOtherLoaderFilesUntouched()
    {
        using var harness = new Harness();
        var doorstop = Path.Combine(ModConfigLocator.LoaderDirectory(harness.Game), "doorstop_config.json");
        Directory.CreateDirectory(ModConfigLocator.LoaderDirectory(harness.Game));
        File.WriteAllText(doorstop, "{ \"enabled\": true }");

        harness.Manager.SaveBootOverlayConfig(harness.Game, new BootOverlayConfig { BackgroundOpacity = 0.2 });

        Assert.Equal("{ \"enabled\": true }", File.ReadAllText(doorstop));
    }
}
