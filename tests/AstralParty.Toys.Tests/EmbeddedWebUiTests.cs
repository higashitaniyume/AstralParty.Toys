using System.Text.RegularExpressions;
using AstralParty.Toys.Services.Common;
using AstralParty.Toys.Tests.Support;
using Xunit;

namespace AstralParty.Toys.Tests;

/// <summary>
/// 前端页面（<c>src/AstralParty.Toys/WebUI</c>，由 <c>frontend/</c> Vite 构建产出）整包内嵌进 exe。
/// 这里守住两件事：产出目录里的每个文件都真的进了程序集；构建后的入口 HTML / CSS 引用均可解析到内嵌资源，且应用图标完好。
/// </summary>
public sealed class EmbeddedWebUiTests
{
    private static readonly Regex AttributeReference = new(
        """(?:src|href)\s*=\s*["']([^"']+)["']""", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex CssUrlReference = new(
        """url\(\s*["']?([^"')]+)["']?\s*\)""", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    [Fact]
    public void EveryWebUiFile_IsEmbedded()
    {
        var files = Directory.GetFiles(TestPaths.WebUiSourceDirectory, "*", SearchOption.AllDirectories);
        Assert.NotEmpty(files);
        Assert.Equal(files.Length, EmbeddedWebStore.Count);

        foreach (var file in files)
        {
            var relativePath = Path.GetRelativePath(TestPaths.WebUiSourceDirectory, file).Replace('\\', '/');
            Assert.True(EmbeddedWebStore.Paths.Contains(relativePath), $"没有内嵌：{relativePath}");
            using var stream = EmbeddedWebStore.Open(relativePath);
            Assert.NotNull(stream);
            Assert.True(stream!.Length > 0, $"内嵌内容是空的：{relativePath}");
        }
    }

    [Fact]
    public void Index_IsEmbeddedAndBootsReactApp()
    {
        Assert.True(EmbeddedWebStore.HasIndex);
        using var stream = EmbeddedWebStore.Open("index.html");
        Assert.NotNull(stream);
        using var reader = new StreamReader(stream!);
        var html = reader.ReadToEnd();

        Assert.Contains("<html", html, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("<title", html, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("id=\"root\"", html, StringComparison.Ordinal);
        Assert.Contains("type=\"module\"", html, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("stylesheet", html, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void RequiredBrandAndWindowIconAssets_AreEmbedded()
    {
        foreach (var asset in new[]
                 {
                     "images/UT_AccountHeadShot_70902.ico",
                     "images/UT_AccountHeadShot_70902.webp",
                     "images/astralparty-game-icon.webp",
                     "images/credits/aperfish.webp",
                 })
        {
            Assert.True(EmbeddedWebStore.Paths.Contains(asset), $"缺少必要静态资源：{asset}");
            using var stream = EmbeddedWebStore.Open(asset);
            Assert.NotNull(stream);
            Assert.True(stream!.Length > 0, $"静态资源为空：{asset}");
        }
    }

    [Theory]
    [InlineData("index.html", "text/html")]
    [InlineData("assets/index.css", "text/css")]
    [InlineData("assets/index.js", "application/javascript")]
    [InlineData("manifest.json", "application/json")]
    [InlineData("images/astralparty-game-icon.webp", "image/webp")]
    [InlineData("images/UT_AccountHeadShot_70902.ico", "image/x-icon")]
    public void ContentTypes_MatchExtension(string relativePath, string expected)
    {
        Assert.StartsWith(expected, EmbeddedWebStore.ContentType(relativePath), StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("assets/index-abc123.js", "public, max-age=31536000, immutable")]
    [InlineData("/assets/charts-def456.css", "public, max-age=31536000, immutable")]
    [InlineData("index.html", "no-cache")]
    [InlineData("", "no-cache")]
    [InlineData("i18n/zh-Hans.json", "no-cache")]
    [InlineData("images/astralparty-game-icon.webp", "public, max-age=0, must-revalidate")]
    public void PageCacheControl_MatchesAssetImmutability(string relativePath, string expected)
    {
        Assert.Equal(expected, HybridWindow.ResolvePageCacheControl(relativePath));
        Assert.StartsWith("\"", EmbeddedWebStore.ETag, StringComparison.Ordinal);
        Assert.EndsWith("\"", EmbeddedWebStore.ETag, StringComparison.Ordinal);
    }

    [Fact]
    public void ExternalizedI18nCatalogs_AreEmbeddedAndOverrideable()
    {
        foreach (var lang in new[] { "zh-Hans", "zh-Hant", "en", "ja" })
        {
            var rel = $"i18n/{lang}.json";
            Assert.True(EmbeddedWebStore.Paths.Contains(rel), $"缺少内置语言包：{rel}");
            using var stream = EmbeddedWebStore.Open(rel);
            Assert.NotNull(stream);
            using var doc = System.Text.Json.JsonDocument.Parse(stream!);
            Assert.True(doc.RootElement.TryGetProperty("dicts", out var dicts));
            Assert.Equal(System.Text.Json.JsonValueKind.Object, dicts.ValueKind);
        }

        var tempRoot = Path.Combine(Path.GetTempPath(), "ToysI18nOverrideTest-" + Guid.NewGuid().ToString("N"));
        try
        {
            var dataRoot = Path.Combine(tempRoot, "data");
            var appRoot = Path.Combine(tempRoot, "app");
            Directory.CreateDirectory(Path.Combine(dataRoot, "i18n"));
            Directory.CreateDirectory(Path.Combine(appRoot, "i18n"));

            var appEn = Path.Combine(appRoot, "i18n", "en.json");
            File.WriteAllText(appEn, "{}");
            Assert.Equal(appEn, HybridWindow.TryResolveExternalI18nPath("i18n/en.json", dataRoot, appRoot));

            var dataEn = Path.Combine(dataRoot, "i18n", "en.json");
            File.WriteAllText(dataEn, "{}");
            Assert.Equal(dataEn, HybridWindow.TryResolveExternalI18nPath("i18n/en.json", dataRoot, appRoot));

            Assert.Null(HybridWindow.TryResolveExternalI18nPath("i18n/ja.json", dataRoot, appRoot));
            Assert.Null(HybridWindow.TryResolveExternalI18nPath("i18n/../appsettings.json", dataRoot, appRoot));
            Assert.Null(HybridWindow.TryResolveExternalI18nPath("i18n/unknown.json", dataRoot, appRoot));
        }
        finally
        {
            try { Directory.Delete(tempRoot, recursive: true); } catch { }
        }
    }

    [Fact]
    public void UnknownPath_IsNotFound()
    {
        Assert.Null(EmbeddedWebStore.Open("does-not-exist.css"));
        Assert.Null(EmbeddedWebStore.Open("../appsettings.json"));
    }

    [Fact]
    public void BuiltHtmlAndCssReferences_AllResolveToEmbeddedFiles()
    {
        var references = new List<(string From, string Target)>();

        foreach (var relativePath in EmbeddedWebStore.Paths)
        {
            var ext = Path.GetExtension(relativePath).ToLowerInvariant();
            if (ext is not (".html" or ".css")) continue;

            using var stream = EmbeddedWebStore.Open(relativePath);
            Assert.NotNull(stream);
            using var reader = new StreamReader(stream!);
            var content = reader.ReadToEnd();

            var pattern = ext == ".html" ? AttributeReference : CssUrlReference;
            references.AddRange(pattern.Matches(content)
                .Select(match => match.Groups[1].Value)
                .Where(IsLocalReference)
                .Select(target => (relativePath, target)));
        }

        Assert.NotEmpty(references);
        foreach (var (from, target) in references)
        {
            var resolved = Resolve(from, target);
            Assert.True(EmbeddedWebStore.Open(resolved) is not null, $"{from} 引用了取不到的 {target}（解析为 {resolved}）");
        }
    }

    private static bool IsLocalReference(string reference) =>
        !reference.StartsWith("http", StringComparison.OrdinalIgnoreCase) &&
        !reference.StartsWith("data:", StringComparison.OrdinalIgnoreCase) &&
        !reference.StartsWith("mailto:", StringComparison.OrdinalIgnoreCase) &&
        !reference.StartsWith('#');

    private static string Resolve(string from, string target)
    {
        var path = target.Split('?')[0].Split('#')[0];
        var directory = Path.GetDirectoryName(from)?.Replace('\\', '/') ?? "";
        var combined = directory.Length == 0 ? path : $"{directory}/{path}";
        var segments = new List<string>();
        foreach (var segment in combined.Split('/'))
        {
            if (segment is "" or ".") continue;
            if (segment == "..")
            {
                if (segments.Count > 0) segments.RemoveAt(segments.Count - 1);
                continue;
            }

            segments.Add(segment);
        }

        return string.Join('/', segments);
    }
}
