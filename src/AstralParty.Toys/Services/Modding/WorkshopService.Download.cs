using System.Net;
using System.Net.Http;
using System.Security.Cryptography;

namespace AstralParty.Toys.Services.Modding;

public sealed partial class WorkshopService
{
    /// <summary>同步检查封面是否已命中本地缓存，不触发任何网络请求。</summary>
    public string? TryGetCachedCoverUrl(string modId, string? coverUrl)
    {
        if (string.IsNullOrWhiteSpace(coverUrl)) return null;
        try
        {
            var fileName = Sanitize(modId) + "-" + ExtractCoverToken(coverUrl) + ".webp";
            var path = Path.Combine(CoverRoot, fileName);
            return File.Exists(path) && new FileInfo(path).Length > 0
                ? CoverOrigin + fileName
                : null;
        }
        catch
        {
            return null;
        }
    }

    /// <summary>
    /// 确保封面已缓存在本地，返回页面可用的虚拟地址。失败返回 null（页面显示占位符）。
    /// 文件名里带版本标识，换封面后不会读到旧图。
    /// </summary>
    public async Task<string?> CacheCoverAsync(
        string baseUrl,
        string modId,
        string? coverUrl,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(coverUrl)) return null;

        try
        {
            Directory.CreateDirectory(CoverRoot);
            var token = ExtractCoverToken(coverUrl);
            var fileName = Sanitize(modId) + "-" + token + ".webp";
            var path = Path.Combine(CoverRoot, fileName);
            if (File.Exists(path) && new FileInfo(path).Length > 0)
            {
                _logger.LogTrace("命中封面缓存：{ModId} -> {File}", modId, fileName);
                return CoverOrigin + fileName;
            }

            var absolute = ResolveUrl(baseUrl, coverUrl);

            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(20));
            using var response = await ApiHttp.GetAsync(absolute, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            if (!response.IsSuccessStatusCode)
            {
                _logger.LogDebug("缓存封面失败：mod={ModId}, status={StatusCode}", modId, (int)response.StatusCode);
                return null;
            }

            if (response.Content.Headers.ContentLength is > MaxCoverBytes) return null;
            var bytes = await response.Content.ReadAsByteArrayAsync(timeout.Token);
            if (bytes.Length == 0 || bytes.Length > MaxCoverBytes) return null;
            // 只缓存真正的 WebP：反向代理的错误页也可能带 200。
            if (!IsWebp(bytes))
            {
                _logger.LogDebug("缓存封面跳过：mod={ModId} 返回非 WebP 内容", modId);
                return null;
            }

            var partPath = path + "." + Guid.NewGuid().ToString("N")[..8] + ".part";
            File.WriteAllBytes(partPath, bytes);
            File.Move(partPath, path, overwrite: true);
            _logger.LogTrace("已写入封面缓存：{ModId} ({Bytes} B)", modId, bytes.Length);
            return CoverOrigin + fileName;
        }
        catch (Exception ex)
        {
            // 封面只是装饰：下载失败就让页面显示占位符，不打断列表。
            _logger.LogDebug("缓存封面异常（已忽略）：mod={ModId}, err={Message}", modId, ex.Message);
            return null;
        }
    }

    // ============================== 下载 ==============================

    /// <summary>下载模组包到临时文件，边下边算 SHA-256；调用方负责删除文件。</summary>
    public Task<(string Sha256, long SizeBytes)> DownloadPackageAsync(
        string url,
        string targetPath,
        IProgress<WorkshopDownloadProgress>? progress,
        CancellationToken cancellationToken)
        => DownloadPackageAsync(
            url,
            targetPath,
            progress,
            cancellationToken,
            MaxPackageBytes,
            WorkshopDownloadEngine.DefaultThreads,
            expectedSha256: null,
            resumeCacheDirectory: null);

    /// <summary>
    /// 支持指定包体积上限、并发线程数与期望 SHA-256 的下载入口（支持 HTTP Range 多线程、断点续传与 GitHub 加速改写）。
    /// </summary>
    public async Task<(string Sha256, long SizeBytes)> DownloadPackageAsync(
        string url,
        string targetPath,
        IProgress<WorkshopDownloadProgress>? progress,
        CancellationToken cancellationToken,
        long maxPackageBytes,
        int maxThreads = WorkshopDownloadEngine.DefaultThreads,
        string? expectedSha256 = null,
        string? resumeCacheDirectory = null,
        string? mirrorType = null,
        string? customMirrorUrl = null)
    {
        Func<string, string>? urlRewriter = string.IsNullOrWhiteSpace(mirrorType)
            ? null
            : candidate => GitHubMirrorHelper.ApplyMirror(candidate, mirrorType, customMirrorUrl);

        _logger.LogInformation("开始下载市场包：url={Url}, threads={Threads}, maxBytes={MaxBytes}, mirror={Mirror}",
            url, maxThreads, maxPackageBytes, string.IsNullOrWhiteSpace(mirrorType) ? "(none)" : mirrorType);
        try
        {
            var result = await WorkshopDownloadEngine.DownloadAsync(
                DownloadHttp,
                url,
                targetPath,
                string.IsNullOrWhiteSpace(resumeCacheDirectory) ? Path.Combine(CoverRoot, "downloads") : resumeCacheDirectory,
                progress,
                cancellationToken,
                maxPackageBytes,
                maxThreads,
                expectedSha256,
                _logger,
                urlRewriter);
            _logger.LogInformation("市场包下载完成：size={Bytes} B, sha256={Sha}", result.SizeBytes, result.Sha256);
            return result;
        }
        catch (OperationCanceledException)
        {
            _logger.LogInformation("市场包下载已取消：{Url}", url);
            throw;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "市场包下载失败：{Url}", url);
            throw;
        }
    }

    // ============================== 辅助 ==============================

    /// <summary>把目录里的相对下载/封面地址拼成绝对地址；已经是绝对地址就原样返回。</summary>
    public static string ResolveUrl(string baseUrl, string url)
    {
        if (string.IsNullOrWhiteSpace(url)) return "";
        return url.StartsWith("http", StringComparison.OrdinalIgnoreCase)
            ? url
            : NormalizeBaseUrl(baseUrl) + "/" + url.TrimStart('/');
    }

    /// <summary>SemVer 风格比较（最多三段数字）；无法解析的段按 0 处理。</summary>
    public static int CompareVersions(string? left, string? right)
    {
        static int[] Parts(string? value)
        {
            var parts = new int[3];
            var segments = (value ?? "").Split('.');
            for (var index = 0; index < 3 && index < segments.Length; index++)
                int.TryParse(segments[index].Trim(), out parts[index]);
            return parts;
        }

        var a = Parts(left);
        var b = Parts(right);
        for (var index = 0; index < 3; index++)
        {
            if (a[index] != b[index]) return a[index] > b[index] ? 1 : -1;
        }

        return 0;
    }

    private static void EnsureSuccess(HttpResponseMessage response, string action)
    {
        if (response.IsSuccessStatusCode) return;
        throw response.StatusCode switch
        {
            HttpStatusCode.NotFound => new WorkshopException($"{action}失败：市场里没有这个模组。"),
            HttpStatusCode.ServiceUnavailable => new WorkshopException(
                $"{action}失败：市场暂时关闭了接口，请稍后再试。"),
            _ => new WorkshopException($"{action}失败：HTTP {(int)response.StatusCode}")
        };
    }

    private static bool IsWebp(byte[] bytes)
        => bytes.Length >= 12
           && bytes[0] == (byte)'R' && bytes[1] == (byte)'I' && bytes[2] == (byte)'F' && bytes[3] == (byte)'F'
           && bytes[8] == (byte)'W' && bytes[9] == (byte)'E' && bytes[10] == (byte)'B' && bytes[11] == (byte)'P';

    /// <summary>从 <c>/api/mods/{id}/cover?v={sha前8位}</c> 里取出缓存标识。</summary>
    private static string ExtractCoverToken(string coverUrl)
    {
        var queryIndex = coverUrl.IndexOf('?');
        if (queryIndex >= 0)
        {
            foreach (var pair in coverUrl[(queryIndex + 1)..].Split('&'))
            {
                var equals = pair.IndexOf('=');
                if (equals <= 0) continue;
                if (!pair[..equals].Equals("v", StringComparison.OrdinalIgnoreCase)) continue;
                var token = Sanitize(pair[(equals + 1)..]);
                if (token.Length > 0) return token;
            }
        }

        var hash = SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(coverUrl));
        return Convert.ToHexString(hash)[..12].ToLowerInvariant();
    }

    private static string Sanitize(string value)
    {
        var chars = value.Trim().Select(ch => char.IsLetterOrDigit(ch) || ch is '-' or '_' ? ch : '_').ToArray();
        var text = new string(chars);
        return text.Length == 0 ? "cover" : text.Length > 48 ? text[..48] : text;
    }

    private static HttpClient CreateApiClient(HttpMessageHandler? handler = null)
    {
        HttpClient client;
        if (handler is null)
        {
            var sockets = new SocketsHttpHandler
            {
                AutomaticDecompression = DecompressionMethods.All,
                PooledConnectionLifetime = TimeSpan.FromMinutes(2)
            };
            client = new HttpClient(sockets) { Timeout = Timeout.InfiniteTimeSpan };
        }
        else
        {
            client = new HttpClient(handler, disposeHandler: false) { Timeout = Timeout.InfiniteTimeSpan };
        }

        ApplyUserAgent(client);
        client.DefaultRequestHeaders.Accept.ParseAdd("application/json");
        return client;
    }

    private static HttpClient CreateDownloadClient(HttpMessageHandler? handler = null)
    {
        HttpClient client;
        if (handler is null)
        {
            var sockets = new SocketsHttpHandler
            {
                // 重定向由 WorkshopDownloadEngine 手动跟踪，以便在 302 跳转到 GitHub / 第三方加速地址时改写为当前设置。
                AllowAutoRedirect = false,
                MaxAutomaticRedirections = 8,
                MaxConnectionsPerServer = 32,
                AutomaticDecompression = DecompressionMethods.None,
                UseCookies = false,
                ConnectTimeout = TimeSpan.FromSeconds(20),
                PooledConnectionLifetime = TimeSpan.FromMinutes(2)
            };
            client = new HttpClient(sockets) { Timeout = Timeout.InfiniteTimeSpan };
        }
        else
        {
            client = new HttpClient(handler, disposeHandler: false) { Timeout = Timeout.InfiniteTimeSpan };
        }

        ApplyUserAgent(client);
        return client;
    }

    /// <summary><c>User-Agent</c> 里带空格，不能用 ParseAdd（会被当成产品/版本对拒绝）。</summary>
    private static void ApplyUserAgent(HttpClient client)
        => client.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", UserAgent);
}
