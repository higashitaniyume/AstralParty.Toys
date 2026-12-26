using System.Collections.Concurrent;
using System.Globalization;
using System.Net;
using System.Net.Http;
using System.Text.Json;
using AstralParty.Toys.Models;

namespace AstralParty.Toys.Services.Modding;

public sealed partial class WorkshopService
{
    private const string DefaultCatalogLanguage = "zh-Hans";
    private static readonly TimeSpan DefaultSnapshotMaxAge = TimeSpan.FromSeconds(60);
    private static readonly TimeSpan UnsupportedSnapshotCooldown = TimeSpan.FromMinutes(5);

    private sealed record CachedCatalogSnapshot(
        WorkshopCatalogSnapshot Snapshot,
        string? ETag,
        DateTimeOffset ExpiresAt);

    private sealed class CatalogCacheSlot
    {
        public SemaphoreSlim Gate { get; } = new(1, 1);
        public CachedCatalogSnapshot? Entry { get; set; }
        public DateTimeOffset UnsupportedUntil { get; set; }
    }

    private readonly ConcurrentDictionary<string, CatalogCacheSlot> _catalogCache =
        new(StringComparer.OrdinalIgnoreCase);

    /// <summary>测试替换点：控制目录快照缓存过期计时。</summary>
    internal TimeProvider Clock { get; set; } = TimeProvider.System;

    /// <summary>
    /// 规范化市场安装状态筛选值（空串或 "all" 返回 null，表示不按安装状态筛选）。
    /// </summary>
    public static string? NormalizeStatusFilter(string? status)
    {
        var normalized = (status ?? "").Trim().ToLowerInvariant();
        return normalized switch
        {
            "installed" or "updatable" or "not_installed" or "builtin" => normalized,
            _ => null
        };
    }

    /// <summary>
    /// 按与前端一致的口径判断单个市场条目是否满足状态筛选。
    /// </summary>
    public static bool MatchesStatusFilter(
        string? statusFilter,
        bool builtIn,
        string? installedVersion,
        string? latestVersion)
    {
        var normalized = NormalizeStatusFilter(statusFilter);
        if (normalized is null) return true;

        var hasInstalled = !string.IsNullOrWhiteSpace(installedVersion);
        var isInstalled = hasInstalled && !builtIn;
        return normalized switch
        {
            "builtin" => builtIn,
            "installed" => isInstalled,
            "not_installed" => !hasInstalled && !builtIn,
            "updatable" => isInstalled
                && !string.IsNullOrWhiteSpace(latestVersion)
                && CompareVersions(installedVersion, latestVersion) < 0,
            _ => true
        };
    }

    /// <summary>
    /// 优先拉取并缓存全量目录快照（<c>/api/mod-catalog</c>），在本地完成筛选、排序与分页。
    /// 当目标市场尚未支持快照接口或接口被关闭时，自动回退到 <see cref="GetListAsync"/>（<c>/api/mods</c>）。
    /// </summary>
    public async Task<WorkshopListResponse> GetCatalogListAsync(
        string baseUrl,
        string language,
        string? query,
        string? tag,
        string sort,
        int page,
        int pageSize,
        bool forceRefresh = false,
        CancellationToken cancellationToken = default,
        Func<string, string, bool>? itemFilter = null)
    {
        var snapshot = await TryGetCatalogSnapshotAsync(baseUrl, forceRefresh, cancellationToken);
        if (snapshot is not null)
            return QueryCatalogSnapshot(snapshot, language, query, tag, sort, page, pageSize, itemFilter);

        if (itemFilter is null)
            return await GetListAsync(baseUrl, language, query, tag, sort, page, pageSize, cancellationToken);

        return await GetFilteredPagedModListAsync(
            baseUrl, language, query, tag, sort, page, pageSize, itemFilter, cancellationToken);
    }

    private async Task<WorkshopListResponse> GetFilteredPagedModListAsync(
        string baseUrl,
        string language,
        string? query,
        string? tag,
        string sort,
        int page,
        int pageSize,
        Func<string, string, bool> itemFilter,
        CancellationToken cancellationToken)
    {
        const int scanPageSize = 60;
        const int maxScanPages = 30;
        var safePageSize = Math.Clamp(pageSize, 1, 100);

        var first = await GetListAsync(baseUrl, language, query, tag, sort, 1, scanPageSize, cancellationToken);
        var effectivePageSize = first.PageSize > 0 ? first.PageSize : scanPageSize;
        var totalPages = first.Items.Count == 0
            ? 1
            : Math.Min(maxScanPages, Math.Max(1, (int)Math.Ceiling(first.Total / (double)effectivePageSize)));

        var allItems = new List<WorkshopModSummary>(first.Items);
        var seenIds = new HashSet<string>(
            first.Items.Where(i => !string.IsNullOrWhiteSpace(i.Id)).Select(i => i.Id),
            StringComparer.OrdinalIgnoreCase);

        if (totalPages > 1)
        {
            var extraPages = new WorkshopListResponse[totalPages - 1];
            using var gate = new SemaphoreSlim(4, 4);
            var tasks = Enumerable.Range(2, totalPages - 1).Select(async pageNumber =>
            {
                await gate.WaitAsync(cancellationToken);
                try
                {
                    extraPages[pageNumber - 2] = await GetListAsync(
                        baseUrl, language, query, tag, sort, pageNumber, scanPageSize, cancellationToken);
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

        var matched = allItems.Where(item => itemFilter(item.Id, item.LatestVersion)).ToList();
        var maxPage = Math.Max(1, (matched.Count + safePageSize - 1) / safePageSize);
        var safePage = Math.Clamp(page, 1, maxPage);

        return new WorkshopListResponse
        {
            ApiVersion = first.ApiVersion,
            GeneratedAt = first.GeneratedAt,
            Total = matched.Count,
            Page = safePage,
            PageSize = safePageSize,
            Tags = first.Tags,
            Items = matched.Skip((safePage - 1) * safePageSize).Take(safePageSize).ToList()
        };
    }

    /// <summary>
    /// 拉取或复用内存中的全量目录快照；若服务端不支持（404/503/旧协议）则返回 null 由调用方回退。
    /// 网络超时或连接异常直接抛出 <see cref="WorkshopException"/>。
    /// </summary>
    internal async Task<WorkshopCatalogSnapshot?> TryGetCatalogSnapshotAsync(
        string baseUrl,
        bool forceRefresh = false,
        CancellationToken cancellationToken = default)
    {
        var normalizedBase = NormalizeBaseUrl(baseUrl);
        var slot = _catalogCache.GetOrAdd(normalizedBase, _ => new CatalogCacheSlot());

        await slot.Gate.WaitAsync(cancellationToken);
        try
        {
            var now = Clock.GetUtcNow();
            if (!forceRefresh)
            {
                if (slot.Entry is { } fresh && now < fresh.ExpiresAt)
                    return fresh.Snapshot;

                if (slot.Entry is null && now < slot.UnsupportedUntil)
                    return null;
            }

            var url = $"{normalizedBase}/api/mod-catalog";
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(20));

            using var request = new HttpRequestMessage(HttpMethod.Get, url);
            if (slot.Entry?.ETag is { Length: > 0 } etag)
                request.Headers.TryAddWithoutValidation("If-None-Match", etag);

            using var response = await ApiHttp.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token);

            if (response.StatusCode == HttpStatusCode.NotModified && slot.Entry is { } cached)
            {
                var nextExpiry = Clock.GetUtcNow() + ResolveMaxAge(response);
                slot.Entry = cached with { ExpiresAt = nextExpiry };
                return cached.Snapshot;
            }

            if (!response.IsSuccessStatusCode)
            {
                // 旧版服务器或被关闭的端点：不打断列表，交由调用方回退到分页接口。
                _logger.LogDebug("目录快照端点不可用，回退分页接口：HTTP {StatusCode}", (int)response.StatusCode);
                slot.Entry = null;
                slot.UnsupportedUntil = Clock.GetUtcNow() + UnsupportedSnapshotCooldown;
                return null;
            }

            await using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
            WorkshopCatalogSnapshot? snapshot;
            try
            {
                snapshot = await JsonSerializer.DeserializeAsync<WorkshopCatalogSnapshot>(stream, Json, timeout.Token);
            }
            catch (JsonException ex)
            {
                _logger.LogWarning(ex, "目录快照 JSON 解析失败，回退分页接口");
                slot.Entry = null;
                slot.UnsupportedUntil = Clock.GetUtcNow() + UnsupportedSnapshotCooldown;
                return null;
            }

            // ApiVersion < 2 说明对端返回的不是目录快照格式（例如通配 mock 或旧路由）。
            if (snapshot is null || snapshot.ApiVersion < 2 || snapshot.Items is null)
            {
                _logger.LogDebug("目录快照格式不兼容（ApiVersion={Version}），回退分页接口", snapshot?.ApiVersion);
                slot.Entry = null;
                slot.UnsupportedUntil = Clock.GetUtcNow() + UnsupportedSnapshotCooldown;
                return null;
            }

            var responseEtag = response.Headers.ETag?.ToString();
            var expiresAt = Clock.GetUtcNow() + ResolveMaxAge(response);
            slot.Entry = new CachedCatalogSnapshot(snapshot, responseEtag, expiresAt);
            slot.UnsupportedUntil = DateTimeOffset.MinValue;
            _logger.LogDebug("已缓存市场目录快照：items={Count}, etag={ETag}", snapshot.Items.Count, responseEtag ?? "(无)");
            return snapshot;
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            _logger.LogWarning("拉取市场目录快照超时：{Url}", normalizedBase);
            throw new WorkshopException("连接市场超时，请检查市场地址或网络。");
        }
        catch (HttpRequestException ex)
        {
            _logger.LogWarning(ex, "拉取市场目录快照网络错误：{Url}", normalizedBase);
            throw new WorkshopException($"无法连接市场：{ex.Message}");
        }
        finally
        {
            slot.Gate.Release();
        }
    }

    /// <summary>
    /// 按服务端 <c>GET /api/mods</c> 完全一致的规则在本地对快照执行筛选、排序、语言化与分页。
    /// </summary>
    public static WorkshopListResponse QueryCatalogSnapshot(
        WorkshopCatalogSnapshot snapshot,
        string? language,
        string? query,
        string? tag,
        string? sort,
        int page,
        int pageSize,
        Func<string, string, bool>? itemFilter = null)
    {
        var lang = NormalizeCatalogLanguage(language);
        var safePageSize = Math.Clamp(pageSize, 1, 100);

        IEnumerable<(WorkshopSnapshotItem Item, WorkshopSnapshotLocale Locale)> rows =
            snapshot.Items.Select(item => (item, ResolveLocale(item, lang)));

        if (!string.IsNullOrWhiteSpace(query))
        {
            var needle = query.Trim();
            rows = rows.Where(row =>
                row.Item.Id.Contains(needle, StringComparison.OrdinalIgnoreCase)
                || row.Item.Author.Contains(needle, StringComparison.OrdinalIgnoreCase)
                || (row.Item.Owner?.DisplayName?.Contains(needle, StringComparison.OrdinalIgnoreCase) ?? false)
                || (row.Item.Owner?.Handle?.Contains(needle, StringComparison.OrdinalIgnoreCase) ?? false)
                || row.Locale.Name.Contains(needle, StringComparison.OrdinalIgnoreCase)
                || row.Locale.Summary.Contains(needle, StringComparison.OrdinalIgnoreCase)
                || row.Locale.Description.Contains(needle, StringComparison.OrdinalIgnoreCase));
        }

        if (!string.IsNullOrWhiteSpace(tag))
        {
            var wanted = tag.Trim();
            rows = rows.Where(row =>
                row.Item.Tags.Any(t => t.Equals(wanted, StringComparison.OrdinalIgnoreCase)));
        }

        if (itemFilter is not null)
        {
            rows = rows.Where(row => itemFilter(row.Item.Id, row.Item.LatestVersion));
        }

        // LINQ OrderBy / OrderByDescending 均为稳定排序，并列项保持快照原始目录顺序。
        rows = (sort ?? "updated").Trim().ToLowerInvariant() switch
        {
            "name" => rows.OrderBy(row => row.Locale.Name, StringComparer.OrdinalIgnoreCase),
            "downloads" => rows.OrderByDescending(row => row.Item.Downloads),
            _ => rows
                .OrderByDescending(row => row.Item.Featured)
                .ThenByDescending(row => ParseTimestamp(row.Item.UpdatedAt))
        };

        var all = rows.ToList();
        var maxPage = Math.Max(1, (all.Count + safePageSize - 1) / safePageSize);
        var safePage = Math.Clamp(page, 1, maxPage);
        var items = all
            .Skip((safePage - 1) * safePageSize)
            .Take(safePageSize)
            .Select(row => new WorkshopModSummary
            {
                Id = row.Item.Id,
                Name = row.Locale.Name,
                Summary = row.Locale.Summary,
                Author = row.Item.Author,
                Tags = row.Item.Tags,
                CoverUrl = row.Item.CoverUrl,
                LatestVersion = row.Item.LatestVersion,
                SdkVersion = row.Item.SdkVersion,
                Platforms = row.Item.Platforms,
                SizeBytes = row.Item.SizeBytes,
                Sha256 = row.Item.Sha256,
                DownloadUrl = row.Item.DownloadUrl,
                UpdatedAt = row.Item.UpdatedAt,
                Downloads = row.Item.Downloads,
                Downloads7Days = row.Item.Downloads7Days,
                Downloads30Days = row.Item.Downloads30Days,
                Featured = row.Item.Featured,
                Owner = row.Item.Owner
            })
            .ToList();

        return new WorkshopListResponse
        {
            ApiVersion = 1,
            GeneratedAt = snapshot.GeneratedAt,
            Total = all.Count,
            Page = safePage,
            PageSize = safePageSize,
            Tags = snapshot.Tags,
            Items = items
        };
    }

    internal static Dictionary<string, string> ExtractWindowsModVersions(WorkshopCatalogSnapshot snapshot)
    {
        var versions = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var item in snapshot.Items)
        {
            if (!string.IsNullOrWhiteSpace(item.Id) && !string.IsNullOrWhiteSpace(item.LatestVersion) &&
                ModPlatforms.Supports(item.Platforms, ModPlatforms.Windows))
                versions.TryAdd(item.Id, item.LatestVersion);
        }

        return versions;
    }

    internal static string NormalizeCatalogLanguage(string? language)
    {
        if (string.IsNullOrWhiteSpace(language)) return DefaultCatalogLanguage;
        return language.Trim().ToLowerInvariant() switch
        {
            "zh" or "zh-cn" or "zh-hans" or "chs" => "zh-Hans",
            "zh-tw" or "zh-hk" or "zh-mo" or "zh-hant" or "cht" => "zh-Hant",
            "en" or "en-us" or "en-gb" => "en",
            "ja" or "ja-jp" or "jp" => "ja",
            _ => DefaultCatalogLanguage
        };
    }

    private static WorkshopSnapshotLocale ResolveLocale(WorkshopSnapshotItem item, string language)
    {
        if (item.Locales.TryGetValue(language, out var localized))
            return localized;
        if (item.Locales.TryGetValue(DefaultCatalogLanguage, out var fallback))
            return fallback;
        return new WorkshopSnapshotLocale
        {
            Name = item.Name,
            Summary = item.Summary,
            Description = ""
        };
    }

    private static DateTimeOffset ParseTimestamp(string? value)
        => DateTimeOffset.TryParse(
            value,
            CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal,
            out var parsed)
            ? parsed
            : DateTimeOffset.MinValue;

    private static TimeSpan ResolveMaxAge(HttpResponseMessage response)
    {
        if (response.Headers.CacheControl?.MaxAge is { } maxAge && maxAge > TimeSpan.Zero)
            return maxAge <= TimeSpan.FromMinutes(10) ? maxAge : TimeSpan.FromMinutes(10);
        return DefaultSnapshotMaxAge;
    }
}
