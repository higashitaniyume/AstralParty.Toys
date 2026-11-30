using AstralParty.Toys.Services.Common;
using Xunit;

namespace AstralParty.Toys.Tests;

/// <summary>
/// 界面语言入口：v2 设置页必须能切换语言，并且不能再在启动 / 保存时把语言强制改回简体中文
/// （那段锁定会导致用户切到英文后一切换页面又变回中文）。
/// </summary>
public sealed class UiLanguageTests
{
    private static string Web(string path)
    {
        using var stream = EmbeddedWebStore.Open(path);
        Assert.NotNull(stream);
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }

    [Fact]
    public void SettingsUiTab_OffersLanguageSelect()
    {
        var script = Web("js/v2/settings.js");
        Assert.Contains("id=\"v2gLanguage\"", script);
        Assert.Contains("'zh-Hans'", script);
        Assert.Contains("'zh-Hant'", script);
        Assert.Contains("'en'", script);
        Assert.Contains("'ja'", script);
        Assert.Contains("'auto'", script);
    }

    [Fact]
    public void LanguageLock_IsGone()
    {
        var script = Web("js/v2/settings.js");
        // 旧实现会在启动与保存设置时强制切回 zh-Hans
        Assert.DoesNotContain("enforceLanguage()", script);
        Assert.DoesNotContain("本项目只保留简体中文", script);
    }

    [Fact]
    public void LanguageChange_PersistsAndNotifiesHost()
    {
        var script = Web("js/v2/settings.js");
        Assert.Contains("localStorage.setItem('appLanguage'", script);
        Assert.Contains("type: 'setLanguage'", script);
        Assert.Contains("appLanguageChanged", Web("js/i18n/engine.js"));
    }

    [Fact]
    public void LoaderSettings_IncludesBootOverlaySection()
    {
        var script = Web("js/mods/config.js");
        // 加载界面设置并入「加载器设置」弹窗，与门开关同一个保存按钮
        Assert.Contains("加载界面（全屏加载遮罩 · boot-overlay.json）", script);
        Assert.Contains("collectBootOverlayConfig", script);
        Assert.Contains("bootOverlay", script);
        // 关键项必须存在
        Assert.Contains("backgroundOpacity", script);
        Assert.Contains("waitForClick", script);
        Assert.Contains("mascotMode", script);
    }

    [Fact]
    public void BootOverlayLabels_AreTranslatedInAllLanguages()
    {
        var catalogs = Web("js/i18n/source-en.js") + Web("js/i18n/source-ja.js") + Web("js/i18n/source-zh-Hant.js");
        foreach (var key in new[]
                 {
                     "显示加载界面（关闭后不覆盖画面，模组照常加载；排障也可用环境变量 CESIUM_BOOT_OVERLAY=0）",
                     "背景不透明度 0 ~ 1（只影响背景色块，不影响文字与时间轴；0 = 完全透出游戏画面）",
                     "加载完成后等待点击「进入游戏」（关闭 = 自动进入游戏）",
                     "显示进度条上的角色走路动画"
                 })
        {
            // 3 个语种目录里各出现一次 = 3 次
            Assert.True(Count(catalogs, key) >= 3, $"加载界面文案没有翻译全：{key}");
        }
    }

    private static int Count(string haystack, string needle)
    {
        var count = 0;
        var index = 0;
        while ((index = haystack.IndexOf(needle, index, StringComparison.Ordinal)) >= 0)
        {
            count++;
            index += needle.Length;
        }
        return count;
    }
}
