using System.Text.RegularExpressions;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

/// <summary>「自定义 → 战损立绘」页面接线：入口、消息、图标与四语言文案。</summary>
public sealed class SkinChanceWebUiTests
{
    private static string Read(string relativePath)
        => File.ReadAllText(Path.Combine(TestPaths.WebUiSourceDirectory, relativePath.Replace('/', Path.DirectorySeparatorChar)));

    [Fact]
    public void Index_LoadsSkinChancePageAfterSkins()
    {
        var index = Read("index.html");
        Assert.Contains("js/v2/skins.js", index);
        Assert.Contains("js/v2/skinchance.js", index);
        Assert.True(index.IndexOf("js/v2/skinchance.js", StringComparison.Ordinal) >
                    index.IndexOf("js/v2/skins.js", StringComparison.Ordinal), "页面要排在 skins.js 之后，才能拿到 V2Skins 的外框");
    }

    [Fact]
    public void SkinsHub_HasSkinChanceTabAndRenderBranch()
    {
        var skins = Read("js/v2/skins.js");
        Assert.Contains("['skinchance', '战损立绘'", skins);
        Assert.Contains("window.V2SkinChance", skins);
        Assert.Contains("t === 'skinchance'", skins);
    }

    [Fact]
    public void Page_WiresHostMessagesAndMarketInstall()
    {
        var page = Read("js/v2/skinchance.js");
        foreach (var type in new[]
                 {
                     "skinChanceGet", "skinChanceDetail", "skinChancePickImage", "skinChanceSetStage",
                     "skinChanceResetStage", "skinChanceSaveRaw", "skinChanceSetRoot", "skinChanceToggle",
                     "skinChanceOpenFolder", "skinChanceCheckUpdate"
                 })
            Assert.Contains(type, page);

        Assert.Contains("workshopInstall", page);
        Assert.Contains("SkinChanceMod", page);
        Assert.Contains("data-v2sc", page);
    }

    [Fact]
    public void Page_OnlyUsesIconsThatExist()
    {
        var page = Read("js/v2/skinchance.js");
        var icons = Read("js/icons.js");
        var shell = Read("js/v2/shell.js");
        var names = Regex.Matches(page, @"I\(\)\.([A-Za-z0-9_]+)")
            .Select(match => match.Groups[1].Value)
            .Distinct(StringComparer.Ordinal);
        foreach (var name in names)
        {
            var exists = Regex.IsMatch(icons, $@"^\s{{4}}{Regex.Escape(name)}:\s*'", RegexOptions.Multiline)
                         || Regex.IsMatch(shell, $@"^\s{{4}}{Regex.Escape(name)}:\s*'", RegexOptions.Multiline);
            Assert.True(exists, $"页面用了不存在的图标：{name}");
        }
    }

    [Fact]
    public void Devices_MarkSkinChanceUnsupported()
    {
        Assert.Contains("data-v2s-tab=\"skinchance\"", Read("js/v2/devices.js"));
        foreach (var lang in new[] { "zh-Hans", "zh-Hant", "en", "ja" })
            Assert.Contains("devices.unsupportedSkinChance", Read($"js/i18n/dict-{lang}.js"));
    }

    [Fact]
    public void NewStrings_AreTranslatedInEveryCatalog()
    {
        var strings = new[] { "战损立绘", "从市场安装", "检查更新", "已配置皮肤", "血量上限", "恢复原图", "高级：编辑 JSON" };
        foreach (var file in new[] { "js/i18n/source-en.js", "js/i18n/source-ja.js", "js/i18n/source-zh-Hant.js" })
        {
            var catalog = Read(file);
            foreach (var source in strings)
                Assert.True(catalog.Contains($"\"{source}\":", StringComparison.Ordinal), $"{file} 缺少 {source}");
        }
    }
}
