using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Windows;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;
using AstralParty.Toys.Services;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private void EmbeddedRequested(object? sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        var uri = new Uri(e.Request.Uri);
        if (_webRootIsEmbedded && uri.Host.Equals("app.aspatoys.hiynet.localhost", StringComparison.OrdinalIgnoreCase))
            e.Response = CreatePageResponse(e.Request, uri);
        else if (uri.Host.Equals("assets.aspatoys.hiynet.localhost", StringComparison.OrdinalIgnoreCase))
            e.Response = CreateAssetResponse(e.Request, uri);
        else if (uri.Host.Equals("characters.aspatoys.hiynet.localhost", StringComparison.OrdinalIgnoreCase))
            e.Response = CreateCharacterSkinResponse(uri);
        else if (uri.Host.Equals("skins.aspatoys.hiynet.localhost", StringComparison.OrdinalIgnoreCase))
            e.Response = CreateSkinResponse(uri);
        else if (uri.Host.Equals("audio.aspatoys.hiynet.localhost", StringComparison.OrdinalIgnoreCase))
            e.Response = CreateAudioResponse(uri);
        else if (uri.Host.Equals("contentpacks.aspatoys.hiynet.localhost", StringComparison.OrdinalIgnoreCase))
            e.Response = CreateContentPackResponse(uri);
        else if (uri.Host.Equals("media-preview.aspatoys.hiynet.localhost", StringComparison.OrdinalIgnoreCase))
            e.Response = CreateMediaPreviewResponse(e.Request, uri);
    }

    private CoreWebView2WebResourceResponse CreateMediaPreviewResponse(CoreWebView2WebResourceRequest request, Uri uri)
    {
        try
        {
            var token = Uri.UnescapeDataString(uri.AbsolutePath.Trim('/'));
            var filePath = TryResolvePendingMediaPreviewPath(token);
            if (string.IsNullOrWhiteSpace(filePath) || !File.Exists(filePath))
                return WebView.CoreWebView2.Environment.CreateWebResourceResponse(Stream.Null, 404, "Not Found", "Content-Type: text/plain");

            var ext = Path.GetExtension(filePath).ToLowerInvariant();
            var contentType = ext switch
            {
                ".mp4" or ".m4v" => "video/mp4",
                ".webm" => "video/webm",
                ".gif" => "image/gif",
                ".webp" => "image/webp",
                ".png" or ".apng" => "image/png",
                ".jpg" or ".jpeg" => "image/jpeg",
                _ => "application/octet-stream"
            };

            var fileInfo = new FileInfo(filePath);
            long totalLength = fileInfo.Length;

            string? rangeHeader = null;
            try
            {
                if (request.Headers.Contains("Range"))
                    rangeHeader = request.Headers.GetHeader("Range");
            }
            catch { }

            if (TryParseByteRange(rangeHeader, totalLength, out var start, out var end, out var unsatisfiable))
            {
                long sliceLen = end - start + 1;
                var fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
                fs.Seek(start, SeekOrigin.Begin);
                var bounded = new BoundedReadStream(fs, sliceLen);
                return WebView.CoreWebView2.Environment.CreateWebResourceResponse(
                    new WebResourceStream(bounded),
                    206,
                    "Partial Content",
                    $"Content-Type: {contentType}\r\nAccept-Ranges: bytes\r\nContent-Range: bytes {start}-{end}/{totalLength}\r\nContent-Length: {sliceLen}\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *");
            }
            if (unsatisfiable)
            {
                return WebView.CoreWebView2.Environment.CreateWebResourceResponse(
                    Stream.Null,
                    416,
                    "Range Not Satisfiable",
                    $"Content-Type: text/plain\r\nContent-Range: bytes */{totalLength}\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *");
            }

            var fullStream = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
            return WebView.CoreWebView2.Environment.CreateWebResourceResponse(
                new WebResourceStream(fullStream),
                200,
                "OK",
                $"Content-Type: {contentType}\r\nAccept-Ranges: bytes\r\nContent-Length: {totalLength}\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *");
        }
        catch
        {
            return WebView.CoreWebView2.Environment.CreateWebResourceResponse(Stream.Null, 500, "Internal Error", "Content-Type: text/plain");
        }
    }

    internal static bool TryParseByteRange(
        string? rangeHeader,
        long totalLength,
        out long start,
        out long end,
        out bool unsatisfiable)
    {
        start = 0;
        end = 0;
        unsatisfiable = false;

        if (string.IsNullOrWhiteSpace(rangeHeader)
            || !rangeHeader.StartsWith("bytes=", StringComparison.OrdinalIgnoreCase))
            return false;

        var spec = rangeHeader["bytes=".Length..].Split(',')[0].Trim();
        var dash = spec.IndexOf('-');
        if (dash < 0) return false;

        var startStr = spec[..dash].Trim();
        var endStr = spec[(dash + 1)..].Trim();
        if (startStr.Length == 0 && endStr.Length == 0)
            return false;

        if (startStr.Length > 0)
        {
            if (!long.TryParse(startStr, NumberStyles.None, CultureInfo.InvariantCulture, out var s))
                return false;

            long? parsedEnd = null;
            if (endStr.Length > 0)
            {
                if (!long.TryParse(endStr, NumberStyles.None, CultureInfo.InvariantCulture, out var e))
                    return false;
                parsedEnd = e;
            }

            if (totalLength <= 0 || s >= totalLength || (parsedEnd.HasValue && parsedEnd.Value < s))
            {
                unsatisfiable = true;
                return false;
            }

            start = s;
            end = parsedEnd.HasValue ? Math.Min(parsedEnd.Value, totalLength - 1) : totalLength - 1;
            return true;
        }

        if (!long.TryParse(endStr, NumberStyles.None, CultureInfo.InvariantCulture, out var suffix))
            return false;
        if (totalLength <= 0 || suffix <= 0)
        {
            unsatisfiable = true;
            return false;
        }

        start = Math.Max(0, totalLength - suffix);
        end = totalLength - 1;
        return true;
    }

    private sealed class BoundedReadStream(Stream inner, long length) : Stream
    {
        private readonly long _length = length;
        private long _remaining = length;
        public override bool CanRead => true;
        public override bool CanSeek => false;
        public override bool CanWrite => false;
        public override long Length => _length;
        public override long Position { get => _length - _remaining; set => throw new NotSupportedException(); }
        public override void Flush() { }
        public override int Read(byte[] buffer, int offset, int count)
        {
            if (_remaining <= 0) return 0;
            int toRead = (int)Math.Min(count, _remaining);
            int read = inner.Read(buffer, offset, toRead);
            _remaining -= read;
            return read;
        }
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
        protected override void Dispose(bool disposing)
        {
            if (disposing) inner.Dispose();
            base.Dispose(disposing);
        }
    }

    private CoreWebView2WebResourceResponse CreateContentPackResponse(Uri uri)
    {
        try
        {
            var gameDirectory = _modManager.GetStatus().GameDirectory;
            if (string.IsNullOrWhiteSpace(gameDirectory) || !Directory.Exists(gameDirectory))
                return WebView.CoreWebView2.Environment.CreateWebResourceResponse(Stream.Null, 404, "Not Found", "Content-Type: text/plain");

            var parts = uri.AbsolutePath.TrimStart('/').Split(['/'], 2);
            if (parts.Length != 2)
                return WebView.CoreWebView2.Environment.CreateWebResourceResponse(Stream.Null, 404, "Not Found", "Content-Type: text/plain");

            var packId = Uri.UnescapeDataString(parts[0]);
            var relPath = Uri.UnescapeDataString(parts[1]);
            var packDir = _contentPacks.ResolvePackDirectoryById(gameDirectory, packId);
            var filePath = _contentPacks.ResolveSafePackFilePath(packDir, relPath);
            if (!File.Exists(filePath))
                return WebView.CoreWebView2.Environment.CreateWebResourceResponse(Stream.Null, 404, "Not Found", "Content-Type: text/plain");

            var contentType = Path.GetExtension(filePath).ToLowerInvariant() switch
            {
                ".jpg" or ".jpeg" => "image/jpeg",
                ".webp" => "image/webp",
                ".bmp" => "image/bmp",
                ".json" => "application/json; charset=utf-8",
                ".wav" => "audio/wav",
                ".ogg" => "audio/ogg",
                ".mp3" => "audio/mpeg",
                _ => "image/png"
            };

            var stream = File.OpenRead(filePath);
            return WebView.CoreWebView2.Environment.CreateWebResourceResponse(
                new WebResourceStream(stream), 200, "OK",
                $"Content-Type: {contentType}\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *");
        }
        catch
        {
            return WebView.CoreWebView2.Environment.CreateWebResourceResponse(Stream.Null, 404, "Not Found", "Content-Type: text/plain");
        }
    }

    private CoreWebView2WebResourceResponse CreateSkinResponse(Uri uri)
    {
        try
        {
            var gameDirectory = _modManager.GetStatus().GameDirectory;
            if (string.IsNullOrWhiteSpace(gameDirectory) || !Directory.Exists(gameDirectory))
                return WebView.CoreWebView2.Environment.CreateWebResourceResponse(Stream.Null, 404, "Not Found", "Content-Type: text/plain");

            var parts = uri.AbsolutePath.TrimStart('/').Split(['/'], 2);
            if (parts.Length != 2)
                return WebView.CoreWebView2.Environment.CreateWebResourceResponse(Stream.Null, 404, "Not Found", "Content-Type: text/plain");

            var skinName = Uri.UnescapeDataString(parts[0]);
            var fileName = Uri.UnescapeDataString(parts[1]);
            CardAnimationConverter.ValidateBinding(skinName);
            var skinsDir = _skinManager.GetSkinsDirectory(gameDirectory);
            var profilePath = Path.GetFullPath(Path.Combine(skinsDir, skinName)) + Path.DirectorySeparatorChar;
            var filePath = Path.GetFullPath(Path.Combine(profilePath, fileName));
            if (!filePath.StartsWith(profilePath, StringComparison.OrdinalIgnoreCase))
                return WebView.CoreWebView2.Environment.CreateWebResourceResponse(Stream.Null, 404, "Not Found", "Content-Type: text/plain");

            if (!File.Exists(filePath))
            {
                var fallbackPath = Path.Combine(skinsDir, "default", fileName);
                if (!File.Exists(fallbackPath))
                    return WebView.CoreWebView2.Environment.CreateWebResourceResponse(Stream.Null, 404, "Not Found", "Content-Type: text/plain");
                filePath = fallbackPath;
            }

            var contentType = Path.GetExtension(filePath).ToLowerInvariant() switch
            {
                ".jpg" or ".jpeg" => "image/jpeg",
                ".bmp" => "image/bmp",
                _ => "image/png"
            };

            var stream = File.OpenRead(filePath);
            return WebView.CoreWebView2.Environment.CreateWebResourceResponse(
                new WebResourceStream(stream), 200, "OK",
                $"Content-Type: {contentType}\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *");
        }
        catch
        {
            return WebView.CoreWebView2.Environment.CreateWebResourceResponse(Stream.Null, 500, "Internal Error", "Content-Type: text/plain");
        }
    }

    /// <summary>
    /// 按资源路径决定 HTTP 缓存策略：
    /// - Vite 内容哈希打包产物（assets/*）：长效 immutable，激活 WebView2 V8 字节码缓存；
    /// - 入口 HTML 与可外部覆写的 i18n JSON：no-cache，确保每次拿到最新壳层与热覆盖翻译；
    /// - 其余内嵌静态资源（图片、特效包等）：配合程序集 MVID ETag 做 304 校验。
    /// </summary>
    internal static string ResolvePageCacheControl(string relativePath)
    {
        var normalized = relativePath.Replace('\\', '/').TrimStart('/');
        if (normalized.StartsWith("assets/", StringComparison.OrdinalIgnoreCase))
            return "public, max-age=31536000, immutable";
        if (normalized.Length == 0
            || normalized.Equals("index.html", StringComparison.OrdinalIgnoreCase)
            || normalized.StartsWith("i18n/", StringComparison.OrdinalIgnoreCase))
            return "no-cache";
        return "public, max-age=0, must-revalidate";
    }

    private static bool RequestMatchesETag(CoreWebView2WebResourceRequest request, string etag)
    {
        try
        {
            if (!request.Headers.Contains("If-None-Match")) return false;
            var header = request.Headers.GetHeader("If-None-Match");
            if (string.IsNullOrWhiteSpace(header)) return false;
            foreach (var part in header.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
            {
                if (part == "*" || string.Equals(part, etag, StringComparison.Ordinal))
                    return true;
            }
        }
        catch { }
        return false;
    }

    private static readonly HashSet<string> AllowedI18nFiles = new(StringComparer.OrdinalIgnoreCase)
    {
        "zh-Hans.json",
        "zh-Hant.json",
        "en.json",
        "ja.json"
    };

    /// <summary>
    /// 优先从数据目录（<c>DataRoot\i18n\&lt;lang&gt;.json</c>）和程序目录（<c>AppDir\i18n\&lt;lang&gt;.json</c>）
    /// 解析外置多语言覆盖文件；仅允许白名单内的语言文件名，杜绝路径穿越。
    /// </summary>
    internal static string? TryResolveExternalI18nPath(string relativePath, string dataRoot, string appDirectory)
    {
        var normalized = relativePath.Replace('\\', '/').TrimStart('/');
        if (!normalized.StartsWith("i18n/", StringComparison.OrdinalIgnoreCase))
            return null;

        var fileName = normalized["i18n/".Length..];
        if (fileName.Contains('/') || fileName.Contains('\\') || !AllowedI18nFiles.Contains(fileName))
            return null;

        if (!string.IsNullOrWhiteSpace(dataRoot))
        {
            var dataCandidate = Path.Combine(dataRoot, ToysPaths.I18nFolderName, fileName);
            if (File.Exists(dataCandidate))
                return dataCandidate;
        }

        if (!string.IsNullOrWhiteSpace(appDirectory))
        {
            var appCandidate = Path.Combine(appDirectory, ToysPaths.I18nFolderName, fileName);
            if (File.Exists(appCandidate))
                return appCandidate;
        }

        return null;
    }

    /// <summary>提供页面本体（Document、CSS、JS、图片、fetch 的 JSON）——支持外置 i18n 热覆盖，其余来自程序集资源。</summary>
    private CoreWebView2WebResourceResponse CreatePageResponse(CoreWebView2WebResourceRequest request, Uri uri)
    {
        var relativePath = uri.AbsolutePath.TrimStart('/');
        var externalI18nPath = TryResolveExternalI18nPath(relativePath, ToysPaths.Root, _appDirectory);
        if (externalI18nPath is not null)
        {
            try
            {
                var overrideStream = File.OpenRead(externalI18nPath);
                _logger.LogDebug("使用外置多语言覆盖文件：{Path}", externalI18nPath);
                return WebView.CoreWebView2.Environment.CreateWebResourceResponse(
                    new WebResourceStream(overrideStream), 200, "OK",
                    "Content-Type: application/json; charset=utf-8\r\nCache-Control: no-cache\r\nAccess-Control-Allow-Origin: *");
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "读取外置多语言覆盖文件失败，回退内置语言包：{Path}", externalI18nPath);
            }
        }

        var cacheControl = ResolvePageCacheControl(relativePath);
        var useEtag = !cacheControl.Equals("no-cache", StringComparison.Ordinal);
        var etag = EmbeddedWebStore.ETag;

        if (useEtag && RequestMatchesETag(request, etag))
        {
            return WebView.CoreWebView2.Environment.CreateWebResourceResponse(
                Stream.Null, 304, "Not Modified",
                $"Cache-Control: {cacheControl}\r\nETag: {etag}\r\nAccess-Control-Allow-Origin: *");
        }

        var stream = EmbeddedWebStore.Open(relativePath);
        if (stream is null)
        {
            return WebView.CoreWebView2.Environment.CreateWebResourceResponse(
                null, 404, "Not Found", "Content-Type: text/plain");
        }

        var headers = useEtag
            ? $"Content-Type: {EmbeddedWebStore.ContentType(relativePath)}\r\nCache-Control: {cacheControl}\r\nETag: {etag}\r\nAccess-Control-Allow-Origin: *"
            : $"Content-Type: {EmbeddedWebStore.ContentType(relativePath)}\r\nCache-Control: {cacheControl}\r\nAccess-Control-Allow-Origin: *";
        return WebView.CoreWebView2.Environment.CreateWebResourceResponse(
            new WebResourceStream(stream), 200, "OK", headers);
    }

    /// <summary>提供内嵌素材（PackedAssets），借助程序集 ETag 支持 304 复用已解码图片缓存。</summary>
    private CoreWebView2WebResourceResponse CreateAssetResponse(CoreWebView2WebResourceRequest request, Uri uri)
    {
        var etag = EmbeddedWebStore.ETag;
        if (RequestMatchesETag(request, etag))
        {
            return WebView.CoreWebView2.Environment.CreateWebResourceResponse(
                Stream.Null, 304, "Not Modified",
                $"Cache-Control: public, max-age=0, must-revalidate\r\nETag: {etag}\r\nAccess-Control-Allow-Origin: *");
        }

        var stream = EmbeddedAssetStore.OpenWebPath(uri.AbsolutePath);
        var contentType = Path.GetExtension(uri.AbsolutePath).Equals(".png", StringComparison.OrdinalIgnoreCase)
            ? "image/png"
            : "image/webp";
        return stream is null
            ? WebView.CoreWebView2.Environment.CreateWebResourceResponse(
                Stream.Null, 404, "Not Found", "Content-Type: text/plain")
            : WebView.CoreWebView2.Environment.CreateWebResourceResponse(
                new WebResourceStream(stream), 200, "OK",
                $"Content-Type: {contentType}\r\nCache-Control: public, max-age=0, must-revalidate\r\nETag: {etag}\r\nAccess-Control-Allow-Origin: *");
    }


    private string AssetUrl(string path)
    {
        if (EmbeddedAssetStore.TryGetRelativePath(path, out var embeddedPath))
            return "https://assets.aspatoys.hiynet.localhost/" + EncodePath(embeddedPath);

        if (string.IsNullOrWhiteSpace(path) || !File.Exists(path)) return "";
        var relative = Path.GetRelativePath(_assetDirectory, path).Replace('\\', '/');
        if (!relative.StartsWith("../", StringComparison.Ordinal))
            return "https://assets.aspatoys.hiynet.localhost/" + EncodePath(relative);

        for (var index = 0; index < _materialDirectories.Count; index++)
        {
            relative = Path.GetRelativePath(_materialDirectories[index], path).Replace('\\', '/');
            if (!relative.StartsWith("../", StringComparison.Ordinal))
                return $"https://materials{index}.aspatoys.hiynet.localhost/" + EncodePath(relative);
        }
        return "";
    }

    private static string EncodePath(string relative) => string.Join('/', relative.Split('/').Select(Uri.EscapeDataString));

}
