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
            e.Response = CreatePageResponse(uri);
        else if (uri.Host.Equals("assets.aspatoys.hiynet.localhost", StringComparison.OrdinalIgnoreCase))
            e.Response = CreateAssetResponse(uri);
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

    /// <summary>提供页面本体（Document、CSS、JS、图片、fetch 的 JSON）——全部来自程序集资源。</summary>
    private CoreWebView2WebResourceResponse CreatePageResponse(Uri uri)
    {
        var relativePath = uri.AbsolutePath.TrimStart('/');
        var stream = EmbeddedWebStore.Open(relativePath);
        return stream is null
            ? WebView.CoreWebView2.Environment.CreateWebResourceResponse(
                null, 404, "Not Found", "Content-Type: text/plain")
            : WebView.CoreWebView2.Environment.CreateWebResourceResponse(
                new WebResourceStream(stream), 200, "OK",
                $"Content-Type: {EmbeddedWebStore.ContentType(relativePath)}\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *");
    }

    /// <summary>提供内嵌素材（PackedAssets）。</summary>
    private CoreWebView2WebResourceResponse CreateAssetResponse(Uri uri)
    {
        var stream = EmbeddedAssetStore.OpenWebPath(uri.AbsolutePath);
        var contentType = Path.GetExtension(uri.AbsolutePath).Equals(".png", StringComparison.OrdinalIgnoreCase)
            ? "image/png"
            : "image/webp";
        return stream is null
            ? WebView.CoreWebView2.Environment.CreateWebResourceResponse(
                Stream.Null, 404, "Not Found", "Content-Type: text/plain")
            : WebView.CoreWebView2.Environment.CreateWebResourceResponse(
                new WebResourceStream(stream), 200, "OK",
                $"Content-Type: {contentType}\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *");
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
