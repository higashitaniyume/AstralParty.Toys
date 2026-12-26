using System.Collections.Concurrent;
using System.Net.Http;
using System.Text.Json;

namespace AstralParty.Toys.Services.Modding;

public sealed partial class WorkshopService
{
    private sealed record CachedResourceScan(
        List<WorkshopResourceSummary> Items,
        List<string> Tags,
        List<WorkshopResourceTypeItem> Types,
        int ApiVersion,
        string GeneratedAt,
        DateTimeOffset ExpiresAt);

    private sealed class ResourceScanSlot
    {
        public SemaphoreSlim Gate { get; } = new(1, 1);
        public CachedResourceScan? Entry { get; set; }
    }

    private readonly ConcurrentDictionary<string, ResourceScanSlot> _resourceScanCache =
        new(StringComparer.OrdinalIgnoreCase);
    /// <summary>获取 Forge 启用的资源类型列表。</summary>
    public async Task<List<WorkshopResourceTypeItem>> GetResourceTypesAsync(
        string baseUrl,
        CancellationToken cancellationToken = default)
    {
        var url = $"{NormalizeBaseUrl(baseUrl)}/api/resource-types";
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(20));
        try
        {
            using var response = await ApiHttp.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            EnsureSuccess(response, "读取资源类型");
            using var doc = await JsonDocument.ParseAsync(
                await response.Content.ReadAsStreamAsync(timeout.Token), cancellationToken: timeout.Token);

            if (doc.RootElement.ValueKind == JsonValueKind.Array)
            {
                return JsonSerializer.Deserialize<List<WorkshopResourceTypeItem>>(doc.RootElement.GetRawText(), Json)
                       ?? [];
            }

            if (doc.RootElement.ValueKind == JsonValueKind.Object &&
                doc.RootElement.TryGetProperty("items", out var itemsElement) &&
                itemsElement.ValueKind == JsonValueKind.Array)
            {
                return JsonSerializer.Deserialize<List<WorkshopResourceTypeItem>>(itemsElement.GetRawText(), Json)
                       ?? [];
            }

            return [];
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

    /// <summary>查询公共资源模组列表。</summary>
    public async Task<WorkshopResourceListResponse> GetResourceListAsync(
        string baseUrl,
        string language,
        string? type,
        string? query,
        string? tag,
        string? rating,
        string sort = "updated",
        int page = 1,
        int pageSize = 24,
        CancellationToken cancellationToken = default)
    {
        var url = $"{NormalizeBaseUrl(baseUrl)}/api/resources?lang={Uri.EscapeDataString(language)}"
                  + $"&sort={Uri.EscapeDataString(string.IsNullOrWhiteSpace(sort) ? "updated" : sort.Trim())}"
                  + $"&page={Math.Max(1, page)}&pageSize={Math.Clamp(pageSize, 1, 60)}";
        if (!string.IsNullOrWhiteSpace(type)) url += "&type=" + Uri.EscapeDataString(type.Trim());
        if (!string.IsNullOrWhiteSpace(query)) url += "&query=" + Uri.EscapeDataString(query.Trim());
        if (!string.IsNullOrWhiteSpace(tag)) url += "&tag=" + Uri.EscapeDataString(tag.Trim());
        if (!string.IsNullOrWhiteSpace(rating)) url += "&rating=" + Uri.EscapeDataString(rating.Trim());

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(20));
        _logger.LogDebug("请求资源市场列表：url={Url}", url);
        try
        {
            using var response = await ApiHttp.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            EnsureSuccess(response, "读取资源市场目录");
            await using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
            var list = await JsonSerializer.DeserializeAsync<WorkshopResourceListResponse>(stream, Json, timeout.Token)
                       ?? throw new WorkshopException("资源市场目录返回了空数据。");
            _logger.LogDebug("资源市场列表返回：page={Page}, items={Count}, total={Total}", page, list.Items.Count, list.Total);
            return list;
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            _logger.LogWarning("读取资源市场目录超时：{Url}", url);
            throw new WorkshopException("连接市场超时，请检查市场地址或网络。");
        }
        catch (HttpRequestException ex)
        {
            _logger.LogWarning(ex, "读取资源市场目录网络错误：{Url}", url);
            throw new WorkshopException($"无法连接市场：{ex.Message}");
        }
    }

    /// <summary>
    /// 支持跨页本地状态筛选的资源市场目录查询。
    /// 未指定 <paramref name="itemFilter"/> 时直接走单页接口；指定后会扫描全部匹配分页（带短期内存缓存），
    /// 按筛选后的全量集合计算总数与分页，避免「已安装」仅筛当前页的问题。
    /// </summary>
    public async Task<WorkshopResourceListResponse> GetFilteredResourceListAsync(
        string baseUrl,
        string language,
        string? type,
        string? query,
        string? tag,
        string? rating,
        string sort = "updated",
        int page = 1,
        int pageSize = 24,
        bool forceRefresh = false,
        Func<WorkshopResourceSummary, bool>? itemFilter = null,
        CancellationToken cancellationToken = default)
    {
        if (itemFilter is null)
        {
            return await GetResourceListAsync(
                baseUrl, language, type, query, tag, rating, sort, page, pageSize, cancellationToken);
        }

        var safePageSize = Math.Clamp(pageSize, 1, 60);
        var scanned = await GetOrScanAllResourcesAsync(
            baseUrl, language, type, query, tag, rating, sort, forceRefresh, cancellationToken);

        var matched = scanned.Items.Where(itemFilter).ToList();
        var maxPage = Math.Max(1, (matched.Count + safePageSize - 1) / safePageSize);
        var safePage = Math.Clamp(page, 1, maxPage);

        return new WorkshopResourceListResponse
        {
            ApiVersion = scanned.ApiVersion,
            GeneratedAt = scanned.GeneratedAt,
            Total = matched.Count,
            Page = safePage,
            PageSize = safePageSize,
            Tags = scanned.Tags,
            Types = scanned.Types,
            Items = matched.Skip((safePage - 1) * safePageSize).Take(safePageSize).ToList()
        };
    }

    private async Task<CachedResourceScan> GetOrScanAllResourcesAsync(
        string baseUrl,
        string language,
        string? type,
        string? query,
        string? tag,
        string? rating,
        string sort,
        bool forceRefresh,
        CancellationToken cancellationToken)
    {
        const int scanPageSize = 60;
        const int maxScanPages = 30;

        var normalizedBase = NormalizeBaseUrl(baseUrl);
        var normalizedSort = string.IsNullOrWhiteSpace(sort) ? "updated" : sort.Trim();
        var cacheKey = string.Join('\u001f',
            normalizedBase,
            (language ?? "").Trim(),
            (type ?? "").Trim(),
            (query ?? "").Trim(),
            (tag ?? "").Trim(),
            (rating ?? "").Trim(),
            normalizedSort);

        var slot = _resourceScanCache.GetOrAdd(cacheKey, _ => new ResourceScanSlot());
        await slot.Gate.WaitAsync(cancellationToken);
        try
        {
            var now = Clock.GetUtcNow();
            if (!forceRefresh && slot.Entry is { } fresh && now < fresh.ExpiresAt)
                return fresh;

            var first = await GetResourceListAsync(
                normalizedBase, language ?? "", type, query, tag, rating, normalizedSort, 1, scanPageSize, cancellationToken);
            var effectivePageSize = first.PageSize > 0 ? first.PageSize : scanPageSize;
            var totalPages = first.Items.Count == 0
                ? 1
                : Math.Min(maxScanPages, Math.Max(1, (int)Math.Ceiling(first.Total / (double)effectivePageSize)));

            var allItems = new List<WorkshopResourceSummary>(first.Items);
            var seenIds = new HashSet<string>(
                first.Items.Where(i => !string.IsNullOrWhiteSpace(i.Id)).Select(i => i.Id),
                StringComparer.OrdinalIgnoreCase);

            if (totalPages > 1)
            {
                var extraPages = new WorkshopResourceListResponse[totalPages - 1];
                using var gate = new SemaphoreSlim(4, 4);
                var tasks = Enumerable.Range(2, totalPages - 1).Select(async pageNumber =>
                {
                    await gate.WaitAsync(cancellationToken);
                    try
                    {
                        extraPages[pageNumber - 2] = await GetResourceListAsync(
                            normalizedBase, language ?? "", type, query, tag, rating, normalizedSort, pageNumber, scanPageSize, cancellationToken);
                    }
                    finally
                    {
                        gate.Release();
                    }
                });
                await Task.WhenAll(tasks);

                foreach (var batch in extraPages)
                {
                    foreach (var item in batch.Items)
                    {
                        if (string.IsNullOrWhiteSpace(item.Id) || seenIds.Add(item.Id))
                            allItems.Add(item);
                    }
                }
            }

            var scanned = new CachedResourceScan(
                allItems,
                first.Tags,
                first.Types,
                first.ApiVersion,
                first.GeneratedAt,
                Clock.GetUtcNow() + DefaultSnapshotMaxAge);
            slot.Entry = scanned;
            return scanned;
        }
        finally
        {
            slot.Gate.Release();
        }
    }

    /// <summary>获取单个资源模组详情（含版本、依赖、画廊与说明书）。</summary>
    public async Task<WorkshopResourceDetail> GetResourceDetailAsync(
        string baseUrl,
        string id,
        string language,
        CancellationToken cancellationToken = default)
    {
        var url = $"{NormalizeBaseUrl(baseUrl)}/api/resources/{Uri.EscapeDataString(id)}?lang={Uri.EscapeDataString(language)}";
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(20));
        try
        {
            using var response = await ApiHttp.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            if (response.StatusCode == System.Net.HttpStatusCode.NotFound)
                throw new WorkshopException("读取资源详情失败：市场里没有这个资源模组。");
            EnsureSuccess(response, "读取资源详情");
            await using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
            return await JsonSerializer.DeserializeAsync<WorkshopResourceDetail>(stream, Json, timeout.Token)
                   ?? throw new WorkshopException("资源详情返回了空数据。");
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

    /// <summary>同步检查资源封面是否已命中本地缓存，不触发网络请求。</summary>
    public string? TryGetCachedResourceCoverUrl(string resourceId, string? coverUrl)
        => TryGetCachedCoverUrl($"resource-{resourceId}", coverUrl);

    /// <summary>缓存资源封面图到本地虚拟域名。</summary>
    public Task<string?> CacheResourceCoverAsync(
        string baseUrl,
        string resourceId,
        string? coverUrl,
        CancellationToken cancellationToken = default)
        => CacheCoverAsync(baseUrl, $"resource-{resourceId}", coverUrl, cancellationToken);

    /// <summary>同步检查资源预览图是否已命中本地缓存，不触发网络请求。</summary>
    public string? TryGetCachedResourcePreviewUrl(string resourceId, string sha256, string? previewUrl)
        => TryGetCachedCoverUrl(BuildResourcePreviewKey(resourceId, sha256), previewUrl);

    /// <summary>缓存资源预览画廊图片到本地虚拟域名。</summary>
    public Task<string?> CacheResourcePreviewAsync(
        string baseUrl,
        string resourceId,
        string sha256,
        string? previewUrl,
        CancellationToken cancellationToken = default)
        => CacheCoverAsync(baseUrl, BuildResourcePreviewKey(resourceId, sha256), previewUrl, cancellationToken);

    private static string BuildResourcePreviewKey(string resourceId, string sha256)
    {
        var shortSha = string.IsNullOrWhiteSpace(sha256)
            ? "0"
            : sha256.Trim().Length > 12 ? sha256.Trim()[..12] : sha256.Trim();
        return $"resource-{resourceId}-p-{shortSha}";
    }
}
