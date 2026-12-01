using System.Text.Json;
using System.Text.RegularExpressions;
using AstralParty.Toys.Services;
using AstralParty.Toys.Tests.Support;
using Xunit;

namespace AstralParty.Toys.Tests;

/// <summary>
/// 市场页面的接线与文案：页面确实挂进了导航/路由、宿主消息都有人接、
/// 用到的翻译键在四种语言里都有。真正的交互仍在 WebView2 里验证，这里只守住容易漏的接线。
/// </summary>
public sealed class WorkshopWebUiTests
{
    private const string WorkshopTranslations = "workshop.";
    private const string WorkshopSettingsTranslations = "settings.workshop";

    private static readonly Regex IndexKey = new(
        """data-i18n(?:-placeholder|-title)?\s*=\s*["']([^"']+)["']""", RegexOptions.Compiled);

    private static readonly Regex JsKey = new(
        """['"](workshop\.[A-Za-z0-9_]+)['"]""", RegexOptions.Compiled);

    [Fact]
    public void WorkshopPage_IsWiredIntoNavigationAndRouter()
    {
        var html = Read("index.html");

        Assert.Contains("data-page=\"workshop\"", html);
        Assert.Contains("id=\"workshopView\"", html);
        Assert.Contains("id=\"workshopGrid\"", html);
        Assert.Contains("css/workshop.css", html);
        Assert.Contains("js/workshop/module.js", html);
        // 详情是独立页面，不再是弹窗。
        Assert.Contains("id=\"workshopDetailView\"", html);
        Assert.Contains("id=\"workshopDetailContent\"", html);
        Assert.Contains("id=\"workshopDetailBackBtn\"", html);
        Assert.Contains("js/markdown.js", html);
        Assert.Contains("css/markdown.css", html);
        Assert.Contains("vendor/marked.umd.js", html);
        Assert.Contains("vendor/purify.min.js", html);
        Assert.Contains("vendor/highlight.min.js", html);
        // 设置页要能改市场地址
        Assert.Contains("id=\"workshopUrlInput\"", html);
        // 右下角安装进度浮窗
        Assert.Contains("id=\"workshopInstallToast\"", html);
        Assert.Contains("id=\"workshopInstallBar\"", html);
        Assert.Contains("id=\"workshopInstallCancel\"", html);

        var core = Read("js/core/router.js") + Read("js/core/dispatcher.js");
        Assert.Contains("pageName === 'workshop'", core);
        Assert.Contains("WorkshopModule?.onShow", core);
        Assert.Contains("pageName === 'workshopDetail'", core);
        Assert.Contains("WorkshopModule?.onShowDetail", core);

        // 宿主回推的每条消息都要有分支，否则页面永远停在加载中
        foreach (var message in new[]
                 {
                     "workshopList", "workshopDetail", "workshopProgress",
                     "workshopResult", "workshopInstallConfirm",
                     "workshopConsentRequired", "workshopConsent",
                     "workshopResourceList", "workshopResourceDetail",
                     "workshopOpenResource", "workshopResourceProgress",
                     "workshopResourceResult"
                 })
        {
            Assert.Contains($"case '{message}':", core);
        }
    }

    [Fact]
    public void WorkshopPager_KeepsItsStaticNodesAndCanBeRebuilt()
    {
        // 翻页条是静态 DOM：上一页 / 页码 / 下一页。清空它会让人永远停在第 1 页
        // （市场第 25 个模组在 page=2，正好一页 24 条之后）。
        var html = Read("index.html");
        Assert.Contains("id=\"workshopPager\"", html);
        Assert.Contains("id=\"workshopPrevBtn\"", html);
        Assert.Contains("id=\"workshopPageNumbers\"", html);
        Assert.Contains("id=\"workshopPageInfo\"", html);
        Assert.Contains("id=\"workshopPageSelect\"", html);
        Assert.Contains("id=\"workshopNextBtn\"", html);

        var js = Read("js/workshop/module.js");
        Assert.DoesNotContain("pager.innerHTML = ''", js);
        Assert.DoesNotContain("pager.innerHTML=''", js);
        // 自愈模板 + 容器委托：节点真被清掉时 renderPager 能重建，点击与选页还生效。
        Assert.Contains("PAGER_MARKUP", js);
        Assert.Contains("workshopPager')?.addEventListener('click'", js);
        Assert.Contains("workshopPager')?.addEventListener('change'", js);
        Assert.Contains("workshopPageNumbers", js);
        Assert.Contains("workshopPageSelect", js);
    }

    [Fact]
    public void WorkshopModule_UsesTheSameOutgoingMessageNamesAsTheHost()
    {
        var js = Read("js/workshop/module.js");

        foreach (var message in new[]
                 {
                     "workshopList", "workshopDetail", "workshopInstall",
                     "workshopCancelDownload", "workshopInstallConfirmAnswer",
                     "workshopConsent"
                 })
        {
            Assert.Contains($"type: '{message}'", js);
        }
    }

    [Fact]
    public void EveryWorkshopTranslationKey_ExistsInAllFourLanguages()
    {
        var keys = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var match in JsKey.Matches(Read("js/workshop/module.js") + "\n" + Read("js/workshop/resources.js")).Cast<Match>())
            keys.Add(match.Groups[1].Value);
        foreach (var match in IndexKey.Matches(Read("index.html")).Cast<Match>())
        {
            var key = match.Groups[1].Value;
            if (key.StartsWith(WorkshopTranslations, StringComparison.Ordinal)
                || key.StartsWith(WorkshopSettingsTranslations, StringComparison.Ordinal))
                keys.Add(key);
        }

        keys.Add("nav.workshop");

        Assert.Contains("workshop.install_version", keys);
        Assert.Contains("workshop.downgrade_message", keys);
        Assert.Contains("workshop.perm_files", keys);
        Assert.Contains("settings.workshop_url", keys);

        var translations = Read("js/i18n/dict-zh-Hans.js") + Read("js/i18n/dict-en.js") + Read("js/i18n/dict-ja.js") + Read("js/i18n/dict-zh-Hant.js");
        foreach (var key in keys)
        {
            var occurrences = Regex.Matches(translations, Regex.Escape($"'{key}'")).Count;
            Assert.True(occurrences >= 4, $"翻译键 {key} 只在 {occurrences} 种语言里出现（需要 4 种）");
        }
    }

    [Fact]
    public void EveryIndexTranslationKey_ExistsInAllFourLanguages()
    {
        var keys = IndexKey.Matches(Read("index.html"))
            .Cast<Match>()
            .Select(match => match.Groups[1].Value)
            .ToHashSet(StringComparer.Ordinal);
        Assert.NotEmpty(keys);

        var translations = Read("js/i18n/dict-zh-Hans.js") + Read("js/i18n/dict-en.js") + Read("js/i18n/dict-ja.js") + Read("js/i18n/dict-zh-Hant.js");
        foreach (var key in keys)
        {
            var occurrences = Regex.Matches(translations, Regex.Escape($"'{key}'")).Count;
            Assert.True(occurrences >= 4, $"页面用到的 {key} 只在 {occurrences} 种语言里出现（需要 4 种）");
        }
    }

    [Fact]
    public void WorkshopScriptsAndStyles_AreEmbedded()
    {
        Assert.Contains("js/workshop/module.js", EmbeddedWebStore.Paths);
        Assert.Contains("js/workshop/resources.js", EmbeddedWebStore.Paths);
        Assert.Contains("css/workshop.css", EmbeddedWebStore.Paths);
        // README 渲染依赖的内嵌第三方资源，缺一个页面就只剩纯文本。
        Assert.Contains("js/markdown.js", EmbeddedWebStore.Paths);
        Assert.Contains("css/markdown.css", EmbeddedWebStore.Paths);
        Assert.Contains("vendor/marked.umd.js", EmbeddedWebStore.Paths);
        Assert.Contains("vendor/purify.min.js", EmbeddedWebStore.Paths);
        Assert.Contains("vendor/highlight.min.js", EmbeddedWebStore.Paths);
        Assert.Contains("vendor/github-markdown-dark.css", EmbeddedWebStore.Paths);
    }

    [Fact]
    public void WorkshopDetailPage_UsesTabsAndRendersMarkdown()
    {
        var js = Read("js/workshop/module.js");

        // 四个 tab 与各自的容器都在页面脚本里生成。
        foreach (var tab in new[] { "details", "versions", "readme", "license" })
            Assert.Contains($"['{tab}',", js);

        Assert.Contains("window.Markdown?.render", js);
        Assert.Contains("state.detailTab", js);
        Assert.Contains("workshopDetailContent", js);
    }

    [Fact]
    public void StickerPicker_IsWiredLikeTheWebPicker()
    {
        var html = Read("index.html");
        Assert.Contains("css/stickers.css", html);
        Assert.Contains("js/stickers/module.js", html);

        var core = Read("js/core/router.js") + Read("js/core/dispatcher.js");
        Assert.Contains("case 'workshopStickers':", core);
        Assert.Contains("case 'workshopStickerCatalog':", core);
        Assert.Contains("case 'workshopStickerCatalogProgress':", core);
        Assert.Contains("case 'workshopStickerToggle':", core);

        var dispatcher = File.ReadAllText(Path.Combine(TestPaths.AppSourceDirectory, "HybridWindow.Dispatcher.cs"));
        Assert.Contains("case \"workshopStickers\":", dispatcher);
        Assert.Contains("case \"workshopStickerCatalog\":", dispatcher);
        Assert.Contains("case \"workshopStickerToggle\":", dispatcher);

        var js = Read("js/stickers/module.js");
        Assert.Contains("forge.sticker.recent.v1", js);
        Assert.Contains("forge.sticker.favorites.v1", js);
        Assert.Contains("forge.voter", js);
        Assert.Contains("type: 'workshopStickers'", js);
        Assert.Contains("type: 'workshopStickerCatalog'", js);
        Assert.Contains("type: 'workshopStickerToggle'", js);
        Assert.Contains("window.StickerModule", js);
        Assert.Contains("applyCatalog", js);
        Assert.Contains("applyCatalogProgress", js);
        Assert.Contains("data-sticker-progress", js);
        Assert.Contains("workshop.sticker_downloading", js);
        // 贴纸不再内嵌：页面不直接 fetch 程序集里的目录/图片。
        Assert.DoesNotContain("sticker-catalog.json", js);
        Assert.DoesNotContain("fetch('stickers/", js);
        Assert.DoesNotContain("fetch(\"stickers/", js);

        var workshop = Read("js/workshop/module.js");
        Assert.Contains("window.StickerModule", workshop);
        Assert.Contains("renderStickers", workshop);
        Assert.Contains("renderStickerCatalog", workshop);
        Assert.Contains("renderStickerCatalogProgress", workshop);
        Assert.Contains("renderStickerToggle", workshop);
        Assert.Contains("handleClick", workshop);

        Assert.Contains("js/stickers/module.js", EmbeddedWebStore.Paths);
        Assert.Contains("css/stickers.css", EmbeddedWebStore.Paths);
        // 贴纸从市场下载后本地缓存，不再内嵌在程序集里。
        Assert.False(EmbeddedWebStore.Paths.Any(p => p.StartsWith("stickers/", StringComparison.Ordinal)),
            "stickers/ 仍在程序集里：应改为市场下载缓存。");
    }

    [Fact]
    public void StickerCatalog_ComesFromMarketCacheNotFromEmbedding()
    {
        Assert.False(EmbeddedWebStore.Paths.Any(p => p.StartsWith("stickers/", StringComparison.Ordinal)),
            "stickers/ 仍在程序集里：应改为市场下载缓存。");

        var servicePath = File.Exists(Path.Combine(TestPaths.AppSourceDirectory, "Services", "Modding", "WorkshopService.cs"))
            ? Path.Combine(TestPaths.AppSourceDirectory, "Services", "Modding", "WorkshopService.cs")
            : Path.Combine(TestPaths.AppSourceDirectory, "Services", "WorkshopService.cs");
        var service = File.ReadAllText(servicePath);
        Assert.Contains("GetStickerCatalogAsync", service);
        Assert.Contains("CacheStickerImageAsync", service);
        Assert.Contains("RewriteStickerCountsAsync", service);
        Assert.Contains("WorkshopStickerDownloadProgress", service);
        Assert.Contains("/api/stickers", service);

        var handler = File.ReadAllText(Path.Combine(
            TestPaths.AppSourceDirectory, "HybridWindow.Workshop.cs"));
        Assert.Contains("HandleWorkshopStickerCatalogAsync", handler);
        Assert.Contains("workshopStickerCatalogProgress", handler);
        Assert.Contains("RewriteStickerCountsAsync", handler);
    }

    [Fact]
    public void EveryStickerTranslationKey_ExistsInAllFourLanguages()
    {
        var stickerKey = new Regex(
            """['"](workshop\.sticker_[A-Za-z0-9_]+)['"]""", RegexOptions.Compiled);
        var keys = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var match in stickerKey.Matches(Read("js/stickers/module.js")).Cast<Match>())
            keys.Add(match.Groups[1].Value);
        Assert.NotEmpty(keys);
        Assert.Contains("workshop.sticker_add", keys);
        Assert.Contains("workshop.sticker_picker_label", keys);
        Assert.Contains("workshop.sticker_recent", keys);

        var translations = Read("js/i18n/dict-zh-Hans.js") + Read("js/i18n/dict-en.js") + Read("js/i18n/dict-ja.js") + Read("js/i18n/dict-zh-Hant.js");
        foreach (var key in keys)
        {
            var occurrences = Regex.Matches(translations, Regex.Escape($"'{key}'")).Count;
            Assert.True(occurrences >= 4, $"翻译键 {key} 只在 {occurrences} 种语言里出现（需要 4 种）");
        }
    }

    private static string Read(string relativePath)
    {
        using var stream = EmbeddedWebStore.Open(relativePath);
        Assert.NotNull(stream);
        using var reader = new StreamReader(stream!);
        return reader.ReadToEnd();
    }
}
