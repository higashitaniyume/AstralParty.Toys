using System.IO;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace AstralParty.Toys.Services.Modding;

public sealed partial class WorkshopService
{
    /// <summary>作者头像单张上限（防御异常响应）。</summary>
    public const int MaxAvatarBytes = 4 * 1024 * 1024;

    /// <summary>头像图片缓存根：虚拟域名 <c>workshop.aspatoys.hiynet.localhost</c> 下的 <c>avatars/</c> 子目录。</summary>
    private string AvatarRoot => Path.Combine(CoverRoot, "avatars");

    // ============================== 作者主页 ==============================

    /// <summary>拉取作者公开主页（含个人资料、统计数据与已发布的模组/资源列表）。</summary>
    public async Task<WorkshopAuthorProfile> GetAuthorProfileAsync(
        string baseUrl,
        string slug,
        string language,
        CancellationToken cancellationToken = default)
    {
        var trimmed = (slug ?? "").Trim();
        if (trimmed.Length == 0)
            throw new WorkshopException("缺少作者标识。");

        var lang = NormalizeCatalogLanguage(language);
        var url = $"{NormalizeBaseUrl(baseUrl)}/api/authors/{Uri.EscapeDataString(trimmed)}?lang={Uri.EscapeDataString(lang)}";
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(20));
        _logger.LogDebug("请求作者公开主页：slug={Slug}, url={Url}", trimmed, url);

        try
        {
            using var response = await ApiHttp.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            if (response.StatusCode == HttpStatusCode.NotFound)
                throw new WorkshopException("找不到该作者主页。");
            EnsureSuccess(response, "读取作者主页");
            await using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
            return await JsonSerializer.DeserializeAsync<WorkshopAuthorProfile>(stream, Json, timeout.Token)
                   ?? throw new WorkshopException("作者主页返回了空数据。");
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            _logger.LogWarning("读取作者主页超时：slug={Slug}", trimmed);
            throw new WorkshopException("连接市场超时，请检查市场地址或网络。");
        }
        catch (HttpRequestException ex)
        {
            _logger.LogWarning(ex, "读取作者主页网络错误：slug={Slug}", trimmed);
            throw new WorkshopException($"无法连接市场：{ex.Message}");
        }
    }

    // ============================== 站内留言 ==============================

    /// <summary>向模组或资源包作者提交一条站内私信留言（仅作者与管理员可见）。</summary>
    public async Task<WorkshopCommentResult> PostCommentAsync(
        string baseUrl,
        string kind,
        string targetId,
        string? authorName,
        string content,
        string voterId,
        CancellationToken cancellationToken = default,
        string? bearerToken = null)
    {
        var id = (targetId ?? "").Trim();
        if (id.Length == 0)
            throw new WorkshopException("缺少留言目标标识。");

        var trimmedContent = (content ?? "").Trim();
        if (trimmedContent.Length == 0)
            throw new WorkshopException("请填写留言内容。");
        if (trimmedContent.Length > 2000)
            throw new WorkshopException("留言内容不能超过 2000 字。");

        var trimmedAuthor = (authorName ?? "").Trim();
        if (trimmedAuthor.Length > 40)
            trimmedAuthor = trimmedAuthor[..40];

        var isResource = string.Equals(kind, "resource", StringComparison.OrdinalIgnoreCase);
        var segment = isResource ? "resources" : "mods";
        var url = $"{NormalizeBaseUrl(baseUrl)}/api/{segment}/{Uri.EscapeDataString(id)}/comments";

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(20));

        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, url);
            if (!string.IsNullOrWhiteSpace(voterId))
                request.Headers.TryAddWithoutValidation(VoterHeader, voterId.Trim());
            if (!string.IsNullOrWhiteSpace(bearerToken))
                request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", bearerToken.Trim());
            request.Content = new StringContent(
                JsonSerializer.Serialize(new { authorName = trimmedAuthor, content = trimmedContent }),
                Encoding.UTF8,
                "application/json");

            using var response = await ApiHttp.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            if (!response.IsSuccessStatusCode)
            {
                var detail = await TryReadProblemDetailAsync(response, timeout.Token);
                throw response.StatusCode switch
                {
                    HttpStatusCode.NotFound => new WorkshopException(detail ?? "找不到目标条目，可能已下架。"),
                    HttpStatusCode.TooManyRequests => new WorkshopException(detail ?? "留言过于频繁，请稍后再试。"),
                    HttpStatusCode.BadRequest => new WorkshopException(detail ?? "留言内容不符合要求，请检查后重试。"),
                    HttpStatusCode.ServiceUnavailable => new WorkshopException(detail ?? "市场暂时关闭了留言接口，请稍后再试。"),
                    _ => new WorkshopException(detail ?? $"提交留言失败：HTTP {(int)response.StatusCode}")
                };
            }

            await using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
            var result = await JsonSerializer.DeserializeAsync<WorkshopCommentResult>(stream, Json, timeout.Token);
            return result ?? new WorkshopCommentResult { Success = true };
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            throw new WorkshopException("连接市场超时，请检查市场地址或网络。");
        }
        catch (HttpRequestException ex)
        {
            throw new WorkshopException($"无法连接市场：{ex.Message}");
        }
    }

    // ============================== 资源贴纸回应 ==============================

    /// <summary>批量读取资源包上的贴纸回应计数。</summary>
    public async Task<ResourceStickersPayload> GetResourceStickersAsync(
        string baseUrl,
        IReadOnlyList<string> resourceIds,
        string voterId,
        CancellationToken cancellationToken = default,
        string? bearerToken = null)
    {
        var ids = (resourceIds ?? []).Where(id => !string.IsNullOrWhiteSpace(id))
            .Select(id => id.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).Take(100).ToList();
        if (ids.Count == 0)
            return new ResourceStickersPayload { Items = [] };

        var url = $"{NormalizeBaseUrl(baseUrl)}/api/resource-stickers?resourceIds={Uri.EscapeDataString(string.Join(",", ids))}";
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(20));
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, url);
            if (!string.IsNullOrWhiteSpace(voterId))
                request.Headers.TryAddWithoutValidation(VoterHeader, voterId.Trim());
            if (!string.IsNullOrWhiteSpace(bearerToken))
                request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", bearerToken.Trim());
            using var response = await ApiHttp.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            EnsureSuccess(response, "读取资源贴纸回应");
            await using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
            return await JsonSerializer.DeserializeAsync<ResourceStickersPayload>(stream, Json, timeout.Token)
                   ?? throw new WorkshopException("资源贴纸回应返回了空数据。");
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            throw new WorkshopException("连接市场超时，请检查市场地址或网络。");
        }
        catch (HttpRequestException ex)
        {
            throw new WorkshopException($"无法连接市场：{ex.Message}");
        }
    }

    /// <summary>切换资源包的一张贴纸回应，返回该资源包的最新计数。</summary>
    public async Task<ResourceStickerState> ToggleResourceStickerAsync(
        string baseUrl,
        string resourceId,
        string stickerId,
        string voterId,
        CancellationToken cancellationToken = default,
        string? bearerToken = null)
    {
        if (string.IsNullOrWhiteSpace(resourceId)) throw new WorkshopException("请选择一个资源包。");
        if (string.IsNullOrWhiteSpace(stickerId)) throw new WorkshopException("请选择一张贴纸。");

        var url = $"{NormalizeBaseUrl(baseUrl)}/api/resource-stickers/{Uri.EscapeDataString(resourceId.Trim())}/reactions";
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(20));
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, url);
            if (!string.IsNullOrWhiteSpace(voterId))
                request.Headers.TryAddWithoutValidation(VoterHeader, voterId.Trim());
            if (!string.IsNullOrWhiteSpace(bearerToken))
                request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", bearerToken.Trim());
            request.Content = new StringContent(
                JsonSerializer.Serialize(new { stickerId }),
                Encoding.UTF8,
                "application/json");
            using var response = await ApiHttp.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            EnsureSuccess(response, "资源贴纸回应");
            await using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
            return await JsonSerializer.DeserializeAsync<ResourceStickerState>(stream, Json, timeout.Token)
                   ?? throw new WorkshopException("资源贴纸回应返回了空数据。");
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            throw new WorkshopException("连接市场超时，请检查市场地址或网络。");
        }
        catch (HttpRequestException ex)
        {
            throw new WorkshopException($"无法连接市场：{ex.Message}");
        }
    }

    // ============================== 头像本地缓存 ==============================

    /// <summary>批量去重缓存多个作者的头像，返回原始地址 → 虚拟域名地址映射。</summary>
    public async Task<Dictionary<string, string>> CacheOwnerAvatarsAsync(
        string baseUrl,
        IEnumerable<WorkshopAuthorRef?> owners,
        CancellationToken cancellationToken = default)
    {
        var distinctUrls = (owners ?? [])
            .Select(o => o?.AvatarUrl?.Trim())
            .Where(url => !string.IsNullOrEmpty(url))
            .Distinct(StringComparer.Ordinal)
            .ToList();

        var result = new Dictionary<string, string>(StringComparer.Ordinal);
        if (distinctUrls.Count == 0) return result;

        using var gate = new SemaphoreSlim(6, 6);
        var tasks = distinctUrls.Select(async url =>
        {
            await gate.WaitAsync(cancellationToken);
            try
            {
                var cached = await CacheAvatarAsync(baseUrl, url, cancellationToken);
                if (!string.IsNullOrEmpty(cached))
                {
                    lock (result) result[url!] = cached;
                }
            }
            finally
            {
                gate.Release();
            }
        });
        await Task.WhenAll(tasks);
        return result;
    }

    /// <summary>同步检查作者头像是否已命中本地缓存，不触发任何网络请求。</summary>
    public string? TryGetCachedAvatarUrl(string baseUrl, string? avatarUrl)
    {
        if (string.IsNullOrWhiteSpace(avatarUrl)) return null;
        try
        {
            var absolute = ResolveUrl(baseUrl, avatarUrl.Trim());
            if (string.IsNullOrEmpty(absolute)) return null;
            var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(absolute)))[..16].ToLowerInvariant();
            foreach (var ext in AvatarExtensions)
            {
                var existing = Path.Combine(AvatarRoot, hash + ext);
                if (File.Exists(existing) && new FileInfo(existing).Length > 0)
                    return CoverOrigin + "avatars/" + hash + ext;
            }
            return null;
        }
        catch
        {
            return null;
        }
    }

    /// <summary>
    /// 缓存作者头像到本地 <c>avatars/</c> 目录，按魔数识别 WebP / PNG / JPEG / GIF 扩展名。
    /// 失败返回 null（页面退回首字母圆形头像）。
    /// </summary>
    public async Task<string?> CacheAvatarAsync(
        string baseUrl,
        string? avatarUrl,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(avatarUrl)) return null;

        try
        {
            var absolute = ResolveUrl(baseUrl, avatarUrl.Trim());
            if (string.IsNullOrEmpty(absolute)) return null;

            Directory.CreateDirectory(AvatarRoot);
            var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(absolute)))[..16].ToLowerInvariant();

            foreach (var ext in AvatarExtensions)
            {
                var existing = Path.Combine(AvatarRoot, hash + ext);
                if (File.Exists(existing) && new FileInfo(existing).Length > 0)
                    return CoverOrigin + "avatars/" + hash + ext;
            }

            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(15));
            using var response = await ApiHttp.GetAsync(absolute, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            if (!response.IsSuccessStatusCode) return null;
            if (response.Content.Headers.ContentLength is > MaxAvatarBytes) return null;

            var bytes = await response.Content.ReadAsByteArrayAsync(timeout.Token);
            if (bytes.Length == 0 || bytes.Length > MaxAvatarBytes) return null;

            var detectedExt = DetectImageExtension(bytes);
            if (detectedExt is null) return null;

            var targetPath = Path.Combine(AvatarRoot, hash + detectedExt);
            var partPath = targetPath + "." + Guid.NewGuid().ToString("N")[..8] + ".part";
            File.WriteAllBytes(partPath, bytes);
            File.Move(partPath, targetPath, overwrite: true);
            return CoverOrigin + "avatars/" + hash + detectedExt;
        }
        catch (Exception ex)
        {
            _logger.LogDebug("缓存作者头像异常（已忽略）：err={Message}", ex.Message);
            return null;
        }
    }

    private static readonly string[] AvatarExtensions = [".webp", ".png", ".jpg", ".gif"];

    private static string? DetectImageExtension(byte[] bytes)
    {
        if (IsWebp(bytes)) return ".webp";
        if (bytes.Length >= 8
            && bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47
            && bytes[4] == 0x0D && bytes[5] == 0x0A && bytes[6] == 0x1A && bytes[7] == 0x0A)
            return ".png";
        if (bytes.Length >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF)
            return ".jpg";
        if (bytes.Length >= 6
            && bytes[0] == (byte)'G' && bytes[1] == (byte)'I' && bytes[2] == (byte)'F' && bytes[3] == (byte)'8')
            return ".gif";
        return null;
    }

    private static async Task<string?> TryReadProblemDetailAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        try
        {
            var body = await response.Content.ReadAsStringAsync(cancellationToken);
            if (string.IsNullOrWhiteSpace(body)) return null;
            using var doc = JsonDocument.Parse(body);
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return null;
            if (doc.RootElement.TryGetProperty("detail", out var detailEl) && detailEl.ValueKind == JsonValueKind.String)
            {
                var detail = detailEl.GetString()?.Trim();
                if (!string.IsNullOrEmpty(detail)) return detail;
            }
            if (doc.RootElement.TryGetProperty("title", out var titleEl) && titleEl.ValueKind == JsonValueKind.String)
            {
                var title = titleEl.GetString()?.Trim();
                if (!string.IsNullOrEmpty(title)) return title;
            }
        }
        catch
        {
            // 非 JSON 错误体直接退回状态码默认文案。
        }
        return null;
    }
}
