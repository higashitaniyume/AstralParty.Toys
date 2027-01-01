using System.IO;
using System.Text.Json;
using AstralParty.Toys.Models;

namespace AstralParty.Toys;

/// <summary>
/// 市场：把 Forge 公共目录搬进工具箱，并把作者的发布包按「下载 → 校验 →
/// 预检 → 导入」的同一套模组安装链路落盘。
/// </summary>
public partial class HybridWindow
{
    /// <summary>下载中的取消源；同一时刻只允许一个市场安装。</summary>
    private CancellationTokenSource? _workshopDownloadCts;

    /// <summary>限制后台图片缓存的并发数，防止快速翻页或外链头像慢速响应打满连接池。</summary>
    private readonly SemaphoreSlim _workshopMediaGate = new(6, 6);

    private bool _workshopBusy;

    /// <summary>等待用户回答「包内版本比已装的旧，仍要安装吗」的待装包。</summary>
    private PendingWorkshopInstall? _pendingWorkshopInstall;

    private sealed record PendingWorkshopInstall(
        string Id, string Version, string TempPath, string GameDirectory);

    private sealed record WorkshopBatchInstallItem(
        string Id, string? Version, string? Name);

    private string WorkshopBaseUrl => WorkshopService.NormalizeBaseUrl(_libraryService.Settings.WorkshopUrl);

    private bool WorkshopConsentGranted => WorkshopConsent.IsGranted(_libraryService.Settings);

    private (string Source, string Language, DateTimeOffset Expires, Task<Dictionary<string, string>> Request, bool Failed)? _workshopModVersions;

    /// <summary>没有同意时一律拒绝：任何市场请求（含封面缓存）都不会发出去。</summary>
    private bool RequireWorkshopConsent()
    {
        if (WorkshopConsentGranted) return true;

        Post(new
        {
            type = "workshopConsentRequired",
            payload = new { version = WorkshopConsent.CurrentVersion }
        });
        return false;
    }

    /// <summary>「同意」持久化；「本次不用」什么都不写，下次进入会再问。</summary>
    private void HandleWorkshopConsent(bool accept)
    {
        if (!accept)
        {
            _workshopLogger.LogInformation("用户本次拒绝了市场免责条款");
            return;
        }

        var settings = _libraryService.Settings;
        settings.WorkshopConsentVersion = WorkshopConsent.CurrentVersion;
        settings.WorkshopConsentAt = DateTimeOffset.UtcNow;
        _libraryService.SaveSettings(settings);
        _workshopLogger.LogInformation("用户同意市场免责条款：version={Version}", settings.WorkshopConsentVersion);

        Post(new
        {
            type = "workshopConsent",
            payload = new
            {
                granted = true,
                version = settings.WorkshopConsentVersion,
                at = settings.WorkshopConsentAt
            }
        });
        ObserveTask(PushWorkshopModVersionsAsync(), _workshopLogger, "刷新工坊版本");
    }

    // ============================== 目录与详情 ==============================

    private async Task PushWorkshopModVersionsAsync(bool forceRefresh = false, bool interactive = false)
    {
        // 模组页的被动检查只复用已有同意；主动点「检查 Mod 更新」时若尚未同意，弹出市场免责同意框。
        var source = WorkshopBaseUrl;
        if (!WorkshopConsentGranted)
        {
            Post(new
            {
                type = "workshopModVersions",
                payload = new { source, consentGranted = false, manual = interactive, versions = new Dictionary<string, string>() }
            });
            if (interactive)
                RequireWorkshopConsent();
            return;
        }
        var language = _libraryService.Settings.Language;
        if (forceRefresh || _workshopModVersions is not { } catalog || catalog.Source != source || catalog.Language != language ||
            (catalog.Request.IsCompleted && catalog.Expires <= DateTimeOffset.UtcNow))
        {
            catalog = (source, language, DateTimeOffset.UtcNow.AddMinutes(2),
                _workshopService.GetWindowsModVersionsAsync(source, language, forceRefresh), false);
            _workshopModVersions = catalog;
        }

        try
        {
            var versions = await catalog.Request;
            if (WorkshopConsentGranted && source == WorkshopBaseUrl && _workshopModVersions?.Request == catalog.Request)
                Post(new
                {
                    type = "workshopModVersions",
                    payload = new { source, consentGranted = true, manual = interactive, versions }
                });
        }
        catch (Exception ex) when (ex is WorkshopException or JsonException or OperationCanceledException or IOException)
        {
            if (_workshopModVersions is { } current && current.Request == catalog.Request && !current.Failed)
                _workshopModVersions = current with { Expires = DateTimeOffset.UtcNow.AddSeconds(15), Failed = true };
            if (interactive)
            {
                Post(new
                {
                    type = "workshopModVersions",
                    payload = new
                    {
                        source,
                        consentGranted = true,
                        manual = true,
                        error = DescribeWorkshopError(ex)
                    }
                });
            }
        }
    }

    private async Task HandleWorkshopListAsync(JsonElement root)
    {
        if (!RequireWorkshopConsent()) return;

        var query = root.TryGetProperty("query", out var queryElement) ? queryElement.GetString() : null;
        var tag = root.TryGetProperty("tag", out var tagElement) ? tagElement.GetString() : null;
        var sort = root.TryGetProperty("sort", out var sortElement) ? sortElement.GetString() : null;
        var status = WorkshopService.NormalizeStatusFilter(
            root.TryGetProperty("status", out var statusElement) ? statusElement.GetString() : null);
        var page = root.TryGetProperty("page", out var pageElement) && pageElement.TryGetInt32(out var parsedPage)
            ? parsedPage
            : 1;
        var refresh = root.TryGetProperty("refresh", out var refreshElement)
            && refreshElement.ValueKind == JsonValueKind.True;
        int? requestId = root.TryGetProperty("requestId", out var reqEl) && reqEl.TryGetInt32(out var parsedReqId)
            ? parsedReqId
            : null;

        var baseUrl = WorkshopBaseUrl;
        try
        {
            var builtIn = new HashSet<string>(ModManager.BuiltInModIds, StringComparer.OrdinalIgnoreCase);
            var installedTask = BuildInstalledModMapForTargetAsync();

            WorkshopListResponse list;
            Dictionary<string, ModEntryInfo> installed;
            if (status is not null)
            {
                installed = await installedTask;
                list = await _workshopService.GetCatalogListAsync(
                    baseUrl,
                    _libraryService.Settings.Language,
                    query,
                    tag,
                    string.IsNullOrWhiteSpace(sort) ? "updated" : sort!,
                    page,
                    24,
                    forceRefresh: refresh,
                    itemFilter: (id, latestVersion) => WorkshopService.MatchesStatusFilter(
                        status,
                        builtIn.Contains(id),
                        installed.TryGetValue(id, out var entry) ? entry.Version : null,
                        latestVersion));
            }
            else
            {
                var listTask = _workshopService.GetCatalogListAsync(
                    baseUrl,
                    _libraryService.Settings.Language,
                    query,
                    tag,
                    string.IsNullOrWhiteSpace(sort) ? "updated" : sort!,
                    page,
                    24,
                    forceRefresh: refresh);
                await Task.WhenAll(listTask, installedTask);
                list = listTask.Result;
                installed = installedTask.Result;
            }

            var items = list.Items.Select(item => new
            {
                id = item.Id,
                name = item.Name,
                summary = item.Summary,
                author = item.Author,
                owner = SerializeWorkshopOwner(item.Owner, _workshopService.TryGetCachedAvatarUrl(baseUrl, item.Owner?.AvatarUrl)),
                tags = item.Tags,
                coverUrl = _workshopService.TryGetCachedCoverUrl(item.Id, item.CoverUrl) ?? "",
                latestVersion = item.LatestVersion,
                sdkVersion = item.SdkVersion,
                sizeBytes = item.SizeBytes,
                sha256 = item.Sha256,
                updatedAt = item.UpdatedAt,
                downloads = item.Downloads,
                downloads7Days = item.Downloads7Days,
                downloads30Days = item.Downloads30Days,
                featured = item.Featured,
                platforms = item.Platforms,
                builtIn = builtIn.Contains(item.Id),
                installedVersion = installed.TryGetValue(item.Id, out var entry) ? entry.Version : "",
                enabled = !installed.TryGetValue(item.Id, out var installedEntry) || installedEntry.Enabled
            }).ToList();

            Post(new
            {
                type = "workshopList",
                payload = new
                {
                    baseUrl,
                    requestId,
                    status = status ?? "all",
                    target = DescribeWorkshopTarget(),
                    total = list.Total,
                    page = list.Page,
                    pageSize = list.PageSize,
                    tags = list.Tags,
                    items
                }
            });

            QueueWorkshopMediaCaching(
                baseUrl,
                modCovers: list.Items.Select(item => (item.Id, item.CoverUrl)),
                owners: list.Items.Select(item => item.Owner));
        }
        catch (Exception ex)
        {
            Post(new { type = "workshopList", payload = new { baseUrl, requestId, error = DescribeWorkshopError(ex) } });
        }
    }

    private async Task HandleWorkshopDetailAsync(string id)
    {
        if (!RequireWorkshopConsent()) return;

        var baseUrl = WorkshopBaseUrl;
        try
        {
            var detail = await _workshopService.GetDetailAsync(
                baseUrl, id, _libraryService.Settings.Language);
            var cover = _workshopService.TryGetCachedCoverUrl(detail.Id, detail.CoverUrl);
            var cachedAvatar = _workshopService.TryGetCachedAvatarUrl(baseUrl, detail.Owner?.AvatarUrl);
            var installed = await BuildInstalledModMapForTargetAsync();
            var builtIn = ModManager.BuiltInModIds.Contains(detail.Id, StringComparer.OrdinalIgnoreCase);
            installed.TryGetValue(detail.Id, out var entry);

            Post(new
            {
                type = "workshopDetail",
                payload = new
                {
                    baseUrl,
                    target = DescribeWorkshopTarget(),
                    mod = new
                    {
                        id = detail.Id,
                        name = detail.Name,
                        summary = detail.Summary,
                        description = detail.Description,
                        author = detail.Author,
                        owner = SerializeWorkshopOwner(detail.Owner, cachedAvatar),
                        tags = detail.Tags,
                        repositoryUrl = detail.RepositoryUrl,
                        license = detail.License,
                        licenseText = detail.LicenseText,
                        readme = detail.Readme,
                        coverUrl = cover ?? "",
                        featured = detail.Featured,
                        createdAt = detail.CreatedAt,
                        updatedAt = detail.UpdatedAt,
                        latestVersion = detail.LatestVersion,
                        downloads = detail.Downloads,
                        builtIn,
                        installedVersion = entry?.Version ?? "",
                        enabled = entry?.Enabled ?? true,
                        versions = detail.Versions.Select(version => new
                        {
                            version = version.Version,
                            sourceUrl = version.SourceUrl,
                            hosted = version.Hosted,
                            sha256 = version.Sha256,
                            sizeBytes = version.SizeBytes,
                            sdkVersion = version.SdkVersion,
                            permissions = version.Permissions,
                            dependencies = version.Dependencies,
                            changelog = version.Changelog,
                            publishedAt = version.PublishedAt,
                            downloads = version.Downloads,
                            platforms = version.Platforms
                        })
                    }
                }
            });

            QueueWorkshopMediaCaching(
                baseUrl,
                modCovers: [(detail.Id, detail.CoverUrl)],
                owners: [detail.Owner]);
        }
        catch (Exception ex)
        {
            Post(new { type = "workshopDetail", payload = new { id, baseUrl, error = DescribeWorkshopError(ex) } });
        }
    }

    private static object? SerializeWorkshopOwner(
        WorkshopAuthorRef? owner,
        IReadOnlyDictionary<string, string>? avatarMap)
    {
        if (owner is null) return null;
        var cachedAvatar = "";
        if (!string.IsNullOrWhiteSpace(owner.AvatarUrl) && avatarMap is not null)
            avatarMap.TryGetValue(owner.AvatarUrl.Trim(), out cachedAvatar);
        return SerializeWorkshopOwner(owner, cachedAvatar);
    }

    private static object? SerializeWorkshopOwner(WorkshopAuthorRef? owner, string? cachedAvatarUrl)
    {
        if (owner is null) return null;
        return new
        {
            publicUid = owner.PublicUid,
            displayName = owner.DisplayName,
            handle = owner.Handle ?? "",
            avatarUrl = cachedAvatarUrl ?? ""
        };
    }

    private async Task HandleWorkshopAuthorAsync(string slug)
    {
        if (!RequireWorkshopConsent()) return;

        var baseUrl = WorkshopBaseUrl;
        try
        {
            var profile = await _workshopService.GetAuthorProfileAsync(
                baseUrl, slug, _libraryService.Settings.Language);

            var installedModsTask = BuildInstalledModMapForTargetAsync();
            var installedResTask = BuildInstalledResourceMapForTargetAsync();
            await Task.WhenAll(installedModsTask, installedResTask);

            var authorAvatar = _workshopService.TryGetCachedAvatarUrl(baseUrl, profile.AvatarUrl) ?? "";
            var installedMods = installedModsTask.Result;
            var installedRes = installedResTask.Result;
            var builtIn = new HashSet<string>(ModManager.BuiltInModIds, StringComparer.OrdinalIgnoreCase);

            var ownerRef = new WorkshopAuthorRef
            {
                PublicUid = profile.PublicUid,
                DisplayName = profile.DisplayName,
                Handle = profile.Handle,
                AvatarUrl = profile.AvatarUrl
            };

            var mods = profile.Mods.Select(item => new
            {
                id = item.Id,
                name = item.Name,
                summary = item.Summary,
                author = item.Author,
                owner = SerializeWorkshopOwner(item.Owner ?? ownerRef, authorAvatar),
                tags = item.Tags,
                coverUrl = _workshopService.TryGetCachedCoverUrl(item.Id, item.CoverUrl) ?? "",
                latestVersion = item.LatestVersion,
                sdkVersion = item.SdkVersion,
                sizeBytes = item.SizeBytes,
                sha256 = item.Sha256,
                updatedAt = item.UpdatedAt,
                downloads = item.Downloads,
                downloads7Days = item.Downloads7Days,
                downloads30Days = item.Downloads30Days,
                featured = item.Featured,
                platforms = item.Platforms,
                builtIn = builtIn.Contains(item.Id),
                installedVersion = installedMods.TryGetValue(item.Id, out var entry) ? entry.Version : "",
                enabled = !installedMods.TryGetValue(item.Id, out var installedEntry) || installedEntry.Enabled
            }).ToList();

            var resources = profile.Resources.Select(item =>
            {
                installedRes.TryGetValue(item.Id, out var inst);
                return new
                {
                    id = item.Id,
                    type = item.Type,
                    typeName = item.TypeName,
                    name = item.Name,
                    summary = item.Summary,
                    author = item.Author,
                    owner = SerializeWorkshopOwner(item.Owner ?? ownerRef, authorAvatar),
                    tags = item.Tags,
                    contentRating = item.ContentRating,
                    attributes = item.Attributes,
                    coverUrl = _workshopService.TryGetCachedResourceCoverUrl(item.Id, item.CoverUrl) ?? "",
                    previewCount = item.PreviewCount,
                    latestVersion = item.LatestVersion,
                    gameVersion = item.GameVersion,
                    platforms = item.Platforms,
                    sizeBytes = item.SizeBytes,
                    fileCount = item.FileCount,
                    hosted = item.Hosted,
                    sha256 = item.Sha256,
                    updatedAt = item.UpdatedAt,
                    downloads = item.Downloads,
                    downloads7Days = item.Downloads7Days,
                    downloads30Days = item.Downloads30Days,
                    featured = item.Featured,
                    installedVersion = inst?.Version ?? "",
                    installedTargetId = inst?.TargetId ?? "",
                    isMobileSupported = string.Equals(item.Type, "card_skin", StringComparison.OrdinalIgnoreCase)
                };
            }).ToList();

            Post(new
            {
                type = "workshopAuthor",
                payload = new
                {
                    baseUrl,
                    slug,
                    target = DescribeWorkshopTarget(),
                    downloadThreads = _libraryService.Settings.WorkshopDownloadThreads,
                    author = new
                    {
                        publicUid = profile.PublicUid,
                        displayName = profile.DisplayName,
                        handle = profile.Handle ?? "",
                        bio = profile.Bio ?? "",
                        avatarUrl = authorAvatar,
                        joinedAt = profile.JoinedAt,
                        stats = new
                        {
                            modCount = profile.Stats.ModCount,
                            resourceCount = profile.Stats.ResourceCount,
                            totalDownloads = profile.Stats.TotalDownloads
                        },
                        mods,
                        resources
                    }
                }
            });

            QueueWorkshopMediaCaching(
                baseUrl,
                modCovers: profile.Mods.Select(item => (item.Id, item.CoverUrl)),
                resourceCovers: profile.Resources.Select(item => (item.Id, item.CoverUrl)),
                owners: [ownerRef]);
        }
        catch (Exception ex)
        {
            Post(new { type = "workshopAuthor", payload = new { baseUrl, slug, error = DescribeWorkshopError(ex) } });
        }
    }

    /// <summary>
    /// 在后台异步缓存缺失的封面、预览图与作者头像，每张落盘后立即增量推送给前端，不阻塞首屏列表与详情加载。
    /// </summary>
    private void QueueWorkshopMediaCaching(
        string baseUrl,
        IEnumerable<(string Id, string? CoverUrl)>? modCovers = null,
        IEnumerable<(string Id, string? CoverUrl)>? resourceCovers = null,
        IEnumerable<WorkshopAuthorRef?>? owners = null,
        IEnumerable<(string ResourceId, string Sha256, string? Url)>? resourcePreviews = null)
    {
        var pendingModCovers = (modCovers ?? [])
            .Where(x => !string.IsNullOrWhiteSpace(x.Id) && !string.IsNullOrWhiteSpace(x.CoverUrl)
                        && _workshopService.TryGetCachedCoverUrl(x.Id, x.CoverUrl) is null)
            .GroupBy(x => x.Id, StringComparer.OrdinalIgnoreCase)
            .Select(g => g.First())
            .ToList();

        var pendingResourceCovers = (resourceCovers ?? [])
            .Where(x => !string.IsNullOrWhiteSpace(x.Id) && !string.IsNullOrWhiteSpace(x.CoverUrl)
                        && _workshopService.TryGetCachedResourceCoverUrl(x.Id, x.CoverUrl) is null)
            .GroupBy(x => x.Id, StringComparer.OrdinalIgnoreCase)
            .Select(g => g.First())
            .ToList();

        var pendingAvatars = (owners ?? [])
            .Where(o => o is not null && o.PublicUid > 0 && !string.IsNullOrWhiteSpace(o.AvatarUrl)
                        && _workshopService.TryGetCachedAvatarUrl(baseUrl, o.AvatarUrl) is null)
            .GroupBy(o => o!.PublicUid)
            .Select(g => (PublicUid: g.Key, AvatarUrl: g.First()!.AvatarUrl!.Trim()))
            .ToList();

        var pendingPreviews = (resourcePreviews ?? [])
            .Where(x => !string.IsNullOrWhiteSpace(x.ResourceId) && !string.IsNullOrWhiteSpace(x.Sha256)
                        && !string.IsNullOrWhiteSpace(x.Url)
                        && _workshopService.TryGetCachedResourcePreviewUrl(x.ResourceId, x.Sha256, x.Url) is null)
            .GroupBy(x => $"{x.ResourceId}:{x.Sha256}", StringComparer.OrdinalIgnoreCase)
            .Select(g => g.First())
            .ToList();

        if (pendingModCovers.Count == 0 && pendingResourceCovers.Count == 0
            && pendingAvatars.Count == 0 && pendingPreviews.Count == 0)
            return;

        ObserveTask(Task.Run(async () =>
        {
            var tasks = new List<Task>(
                pendingModCovers.Count + pendingResourceCovers.Count + pendingAvatars.Count + pendingPreviews.Count);

            foreach (var item in pendingModCovers)
            {
                tasks.Add(RunGatedAsync(async () =>
                {
                    var local = await _workshopService.CacheCoverAsync(baseUrl, item.Id, item.CoverUrl);
                    if (!string.IsNullOrEmpty(local))
                    {
                        Post(new
                        {
                            type = "workshopMediaCached",
                            payload = new
                            {
                                modCovers = new Dictionary<string, string> { [item.Id] = local }
                            }
                        });
                    }
                }));
            }

            foreach (var item in pendingResourceCovers)
            {
                tasks.Add(RunGatedAsync(async () =>
                {
                    var local = await _workshopService.CacheResourceCoverAsync(baseUrl, item.Id, item.CoverUrl);
                    if (!string.IsNullOrEmpty(local))
                    {
                        Post(new
                        {
                            type = "workshopMediaCached",
                            payload = new
                            {
                                resourceCovers = new Dictionary<string, string> { [item.Id] = local }
                            }
                        });
                    }
                }));
            }

            foreach (var preview in pendingPreviews)
            {
                tasks.Add(RunGatedAsync(async () =>
                {
                    var local = await _workshopService.CacheResourcePreviewAsync(
                        baseUrl, preview.ResourceId, preview.Sha256, preview.Url);
                    if (!string.IsNullOrEmpty(local))
                    {
                        Post(new
                        {
                            type = "workshopMediaCached",
                            payload = new
                            {
                                resourcePreviews = new Dictionary<string, Dictionary<string, string>>
                                {
                                    [preview.ResourceId] = new Dictionary<string, string> { [preview.Sha256] = local }
                                }
                            }
                        });
                    }
                }));
            }

            foreach (var avatar in pendingAvatars)
            {
                tasks.Add(RunGatedAsync(async () =>
                {
                    var local = await _workshopService.CacheAvatarAsync(baseUrl, avatar.AvatarUrl);
                    if (!string.IsNullOrEmpty(local))
                    {
                        Post(new
                        {
                            type = "workshopMediaCached",
                            payload = new
                            {
                                avatars = new Dictionary<string, string> { [avatar.PublicUid.ToString()] = local }
                            }
                        });
                    }
                }));
            }

            await Task.WhenAll(tasks);
        }), _workshopLogger, "缓存市场图片", notifyUser: false);

        async Task RunGatedAsync(Func<Task> work)
        {
            await _workshopMediaGate.WaitAsync();
            try
            {
                await work();
            }
            finally
            {
                _workshopMediaGate.Release();
            }
        }
    }

    private async Task HandleWorkshopPostCommentAsync(JsonElement root)
    {
        if (!RequireWorkshopConsent()) return;

        var requestId = root.TryGetProperty("requestId", out var reqEl) ? reqEl.GetString() ?? "" : "";
        var kind = root.TryGetProperty("kind", out var kindEl) ? kindEl.GetString() ?? "mod" : "mod";
        var id = root.TryGetProperty("id", out var idEl) ? idEl.GetString() ?? "" : "";
        var authorName = root.TryGetProperty("authorName", out var authorEl) ? authorEl.GetString() ?? "" : "";
        var content = root.TryGetProperty("content", out var contentEl) ? contentEl.GetString() ?? "" : "";
        var voterId = root.TryGetProperty("voterId", out var voterEl) ? voterEl.GetString() ?? "" : "";
        var baseUrl = WorkshopBaseUrl;

        try
        {
            var result = await _workshopService.PostCommentAsync(baseUrl, kind, id, authorName, content, voterId, bearerToken: TryGetActiveForgeToken());
            Post(new
            {
                type = "workshopPostCommentResult",
                payload = new
                {
                    requestId,
                    kind,
                    id,
                    ok = true,
                    createdAt = result.CreatedAt
                }
            });
        }
        catch (Exception ex)
        {
            Post(new
            {
                type = "workshopPostCommentResult",
                payload = new
                {
                    requestId,
                    kind,
                    id,
                    ok = false,
                    error = DescribeWorkshopError(ex)
                }
            });
        }
    }

    private Dictionary<string, ModEntryInfo> BuildInstalledModMap()
    {
        var map = new Dictionary<string, ModEntryInfo>(StringComparer.OrdinalIgnoreCase);
        try
        {
            foreach (var entry in _modManager.GetStatus().Mods)
            {
                if (entry.WorkshopId.Length > 0)
                {
                    map.TryAdd(entry.WorkshopId, entry);
                    continue;
                }
                if (entry.Id.Length > 0) map.TryAdd(entry.Id, entry);
                if (entry.Name.Length > 0) map.TryAdd(entry.Name, entry);
            }
        }
        catch
        {
            // 没选游戏目录时读不到已装模组：页面按「未安装」显示即可。
        }

        return map;
    }

    /// <summary>市场页要显示「装到哪里」：本机游戏目录，还是某台设备。</summary>
    private object DescribeWorkshopTarget()
    {
        if (ActiveMobileTarget() is { } device)
            return new
            {
                kind = "mobile",
                label = device.Label,
                detail = $"{device.Kind} · {device.Serial}" +
                         (string.IsNullOrEmpty(device.AppId) ? "" : " · " + device.AppId),
                online = device.Online,
            };

        string directory = "";
        try
        {
            directory = _gameLibrary.GetActive()?.Directory ?? "";
        }
        catch
        {
            // 没有当前档案时只报本机
        }

        return new { kind = "local", label = "本机", detail = directory, online = true };
    }

    /// <summary>市场页的「已装版本」要跟着当前目标走：目标是设备时来自设备目录，否则来自本机游戏目录。</summary>
    private async Task<Dictionary<string, ModEntryInfo>> BuildInstalledModMapForTargetAsync()
    {
        if (ActiveOnlineMobileTarget() is not { } device)
            return await Task.Run(BuildInstalledModMap);

        var map = new Dictionary<string, ModEntryInfo>(StringComparer.OrdinalIgnoreCase);
        try
        {
            foreach (var mod in await Task.Run(() => MobileInstall.ListModsAsync(device)))
            {
                var entry = new ModEntryInfo
                {
                    Id = mod.Id,
                    Name = mod.Name,
                    DisplayName = mod.Name,
                    Version = mod.Version,
                    SdkVersion = mod.SdkVersion,
                    Description = mod.Description,
                    Enabled = mod.Enabled,
                };
                if (mod.Id.Length > 0) map.TryAdd(mod.Id, entry);
                if (mod.Name.Length > 0) map.TryAdd(mod.Name, entry);
            }
        }
        catch (Exception ex)
        {
            _mobileLog?.Warn($"{device.Label} 上的模组列表读不出来：{ex.Message}");
        }

        return map;
    }

    // ============================== 安装 ==============================

    private async Task HandleWorkshopInstallAsync(string id, string? version)
    {
        if (!RequireWorkshopConsent()) return;

        if (_workshopBusy)
        {
            Post(new { type = "toast", message = "正在安装模组，请稍候。" });
            return;
        }

        if (string.IsNullOrWhiteSpace(id))
        {
            Post(new { type = "workshopResult", payload = new { success = false, id, message = "缺少模组 ID。" } });
            return;
        }

        if (ModManager.BuiltInModIds.Contains(id, StringComparer.OrdinalIgnoreCase))
        {
            Post(new { type = "workshopResult", payload = new { success = false, id, message = "这是随工具箱内置的模组，不能从市场安装。" } });
            return;
        }

        // M6：当前目标是设备时，市场直接装到设备上。下载 / 校验 / 预检与本机同一套，只有最后一步的落点不同。
        if (ActiveMobileTarget() is { } device)
        {
            if (!device.Online)
            {
                Post(new
                {
                    type = "workshopResult",
                    payload = new { success = false, id, message = $"{device.Label} 已离线，重新连上后再安装。" }
                });
                return;
            }
            if (DeviceBusyGate())
            {
                Post(new
                {
                    type = "workshopResult",
                    payload = new { success = false, id, message = "设备上还有操作正在进行，请稍候。" }
                });
                return;
            }

            _workshopBusy = true;
            _deviceBusy = true;
            await InstallMarketModToDeviceAsync(device, id, version);
            return;
        }

        string gameDirectory;
        try
        {
            gameDirectory = RequireModGameDirectory();
        }
        catch (Exception ex)
        {
            Post(new { type = "workshopResult", payload = new { success = false, id, message = ex.Message } });
            return;
        }

        var temporary = Path.Combine(Path.GetTempPath(), $"astralparty-workshop-{Guid.NewGuid():N}.zip");
        var baseUrl = WorkshopBaseUrl;
        _workshopBusy = true;
        _workshopDownloadCts = new CancellationTokenSource();
        var token = _workshopDownloadCts.Token;
        _workshopLogger.LogInformation("开始从市场安装模组：id={ModId}, version={Version}, gameDir={GameDir}",
            id, version ?? "(latest)", gameDirectory);

        try
        {
            Post(new { type = "workshopProgress", payload = new { id, phase = "prepare", percent = (int?)null } });

            var detail = await _workshopService.GetDetailAsync(
                baseUrl, id, _libraryService.Settings.Language, token);

            var targetVersion = string.IsNullOrWhiteSpace(version)
                ? detail.LatestVersion
                : version!.Trim();
            var selected = detail.Versions.FirstOrDefault(item =>
                               item.Version.Equals(targetVersion, StringComparison.OrdinalIgnoreCase))
                           ?? throw new WorkshopException($"市场里已经没有 v{targetVersion} 这个版本。");

            var url = WorkshopService.ResolveUrl(baseUrl, selected.DownloadUrl);

            var progress = new InlineProgress<WorkshopDownloadProgress>(value =>
            {
                var percent = value.Percent;
                Post(new
                {
                    type = "workshopProgress",
                    payload = new
                    {
                        id,
                        phase = "download",
                        receivedBytes = value.ReceivedBytes,
                        totalBytes = value.TotalBytes,
                        percent,
                        bytesPerSecond = value.BytesPerSecond,
                        activeThreads = value.ActiveThreads,
                        resumable = value.Resumable,
                        resumed = value.Resumed
                    }
                });
            });

            var (sha256, sizeBytes) = await _workshopService.DownloadPackageAsync(
                url,
                temporary,
                progress,
                token,
                WorkshopService.MaxPackageBytes,
                _libraryService.Settings.WorkshopDownloadThreads,
                selected.Sha256,
                mirrorType: _libraryService.Settings.GitHubMirrorType,
                customMirrorUrl: _libraryService.Settings.CustomGitHubMirrorUrl);

            if (!sha256.Equals(selected.Sha256, StringComparison.OrdinalIgnoreCase))
                throw new WorkshopException(
                    "下载到的文件与市场登记的 SHA-256 不一致，已拒绝安装。可能是作者替换了同版本文件，请联系登记人重新校验。");

            Post(new { type = "workshopProgress", payload = new { id, phase = "verify", percent = (int?)null } });

            var inspection = await Task.Run(() => _modManager.InspectModPackage(gameDirectory, temporary, id));
            if (inspection.Mods.Count != 1)
                throw new WorkshopException("压缩包里应当只有一个模组，已停止安装。");

            var package = inspection.Mods[0];
            if (!id.Equals(detail.Id, StringComparison.OrdinalIgnoreCase))
                throw new WorkshopException("市场返回的模组标识与请求不一致，已停止安装。");
            if (!package.PackageVersion.Equals(selected.Version, StringComparison.OrdinalIgnoreCase))
                throw new WorkshopException(
                    $"包内版本（v{package.PackageVersion}）与登记的 v{selected.Version} 不一致，已停止安装。");

            // 加载器会按 doorstop_config.json 的 sdkVersion 拒绝要求更高的 mod；
            // 市场侧提前拦住，避免“装好了但游戏里被跳过”。
            if (ModManager.TryReadInstalledSdkVersion(gameDirectory, out var installedSdk) &&
                ModManager.IsSdkIncompatible(package.SdkVersion, installedSdk))
            {
                throw new WorkshopException(
                    ModManager.DescribeSdkMismatch(package.Name, package.SdkVersion, installedSdk));
            }

            if (inspection.HasDowngrade)
            {
                _pendingWorkshopInstall = new PendingWorkshopInstall(id, selected.Version, temporary, gameDirectory);
                Post(new
                {
                    type = "workshopInstallConfirm",
                    payload = new
                    {
                        id,
                        version = selected.Version,
                        packages = inspection.Mods.Where(mod => mod.IsDowngrade).Select(mod => new
                        {
                            name = mod.Name,
                            from = mod.InstalledVersion,
                            to = mod.PackageVersion
                        })
                    }
                });
                return;
            }

            await ImportWorkshopPackageAsync(gameDirectory, id, selected.Version, temporary, allowDowngrade: false);
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested)
        {
            _workshopLogger.LogInformation("市场模组下载已取消：id={ModId}", id);
            TryDeleteFile(temporary);
            Post(new { type = "workshopResult", payload = new { success = false, id, cancelled = true, message = "已取消下载。" } });
        }
        catch (Exception ex)
        {
            _workshopLogger.LogError(ex, "市场模组下载或预检失败：id={ModId}", id);
            TryDeleteFile(temporary);
            Post(new { type = "workshopResult", payload = new { success = false, id, message = DescribeWorkshopError(ex) } });
        }
        finally
        {
            if (_pendingWorkshopInstall is null)
            {
                _workshopBusy = false;
                _workshopDownloadCts?.Dispose();
                _workshopDownloadCts = null;
            }
        }
    }

    /// <summary>降级确认弹窗的回答。</summary>
    private void HandleWorkshopInstallConfirmAnswer(bool accept)
    {
        var pending = _pendingWorkshopInstall;
        _pendingWorkshopInstall = null;
        if (pending is null) return;

        if (!accept)
        {
            TryDeleteFile(pending.TempPath);
            _workshopBusy = false;
            _workshopDownloadCts?.Dispose();
            _workshopDownloadCts = null;
            Post(new { type = "workshopResult", payload = new { success = false, id = pending.Id, cancelled = true, message = "已取消安装。" } });
            return;
        }

        ObserveTask(
            ImportWorkshopPackageAsync(pending.GameDirectory, pending.Id, pending.Version, pending.TempPath, allowDowngrade: true),
            _workshopLogger,
            "导入工坊模组",
            notifyUser: true);
    }

    private async Task ImportWorkshopPackageAsync(
        string gameDirectory,
        string id,
        string version,
        string packagePath,
        bool allowDowngrade)
    {
        try
        {
            Post(new { type = "workshopProgress", payload = new { id, phase = "install", percent = (int?)null } });

            var result = await Task.Run(() => _modManager.ImportModPackage(gameDirectory, packagePath, allowDowngrade, id));
            var change = result.Changes.FirstOrDefault();
            var name = change is null
                ? id
                : change.Name.Length > 0 ? change.Name : id;
            var notes = new List<string>();
            if (result.PreservedConfigs.Count > 0)
                notes.Add($"保留了 {string.Join("、", result.PreservedConfigs)} 的已有配置");
            if (result.PreservedDisabled.Count > 0)
                notes.Add($"{string.Join("、", result.PreservedDisabled)} 仍为禁用状态");

            var message = $"{name} v{version} 已安装" +
                          (SpeedhackManager.IsGameRunning() ? "；重启游戏后生效" : "，重启游戏后生效");
            if (notes.Count > 0) message += "。" + string.Join("；", notes);

            _workshopLogger.LogInformation("市场模组安装成功：id={ModId}, name={Name}, version={Version}", id, name, version);
            Post(new
            {
                type = "workshopResult",
                payload = new
                {
                    success = true,
                    id,
                    version,
                    name,
                    preservedConfigs = result.PreservedConfigs,
                    preservedDisabled = result.PreservedDisabled,
                    message
                }
            });
        }
        catch (Exception ex)
        {
            _workshopLogger.LogError(ex, "市场模组安装失败：id={ModId}, version={Version}", id, version);
            Post(new
            {
                type = "workshopResult",
                payload = new { success = false, id, version, message = $"安装失败：{ex.Message}" }
            });
        }
        finally
        {
            TryDeleteFile(packagePath);
            _workshopBusy = false;
            _workshopDownloadCts?.Dispose();
            _workshopDownloadCts = null;
            _ = PushModStatusAsync();
        }
    }

    private async Task HandleWorkshopInstallBatchAsync(IReadOnlyList<WorkshopBatchInstallItem> rawItems)
    {
        if (!RequireWorkshopConsent())
        {
            Post(new { type = "modBatchUpdateResult", payload = new { ok = false, cancelled = true, total = 0, succeeded = Array.Empty<object>(), failed = Array.Empty<object>(), message = "请先同意市场免责条款。" } });
            return;
        }

        if (_workshopBusy)
        {
            Post(new { type = "toast", message = "正在安装或更新模组，请稍候。" });
            Post(new { type = "modBatchUpdateResult", payload = new { ok = false, cancelled = false, total = 0, succeeded = Array.Empty<object>(), failed = Array.Empty<object>(), error = "已有模组安装任务正在运行。" } });
            return;
        }

        if (ActiveMobileTarget() is not null)
        {
            const string msg = "一键批量更新仅支持本机游戏目录；移动设备请在市场页逐个更新。";
            Post(new { type = "toast", message = msg });
            Post(new { type = "modBatchUpdateResult", payload = new { ok = false, cancelled = false, total = 0, succeeded = Array.Empty<object>(), failed = Array.Empty<object>(), error = msg } });
            return;
        }

        var items = rawItems
            .Where(x => !string.IsNullOrWhiteSpace(x.Id) && !ModManager.BuiltInModIds.Contains(x.Id, StringComparer.OrdinalIgnoreCase))
            .GroupBy(x => x.Id, StringComparer.OrdinalIgnoreCase)
            .Select(g => g.First())
            .ToList();

        if (items.Count == 0)
        {
            Post(new { type = "toast", message = "没有需要更新的第三方模组。" });
            Post(new { type = "modBatchUpdateResult", payload = new { ok = true, cancelled = false, total = 0, succeeded = Array.Empty<object>(), failed = Array.Empty<object>(), message = "没有需要更新的模组。" } });
            return;
        }

        string gameDirectory;
        try
        {
            gameDirectory = RequireModGameDirectory();
        }
        catch (Exception ex)
        {
            Post(new { type = "toast", message = ex.Message });
            Post(new { type = "modBatchUpdateResult", payload = new { ok = false, cancelled = false, total = items.Count, succeeded = Array.Empty<object>(), failed = Array.Empty<object>(), error = ex.Message } });
            return;
        }

        var baseUrl = WorkshopBaseUrl;
        _workshopBusy = true;
        _workshopDownloadCts = new CancellationTokenSource();
        var token = _workshopDownloadCts.Token;

        var succeeded = new List<object>();
        var failed = new List<object>();
        var cancelled = false;

        _workshopLogger.LogInformation("开始一键批量更新 {Count} 个模组：gameDir={GameDir}", items.Count, gameDirectory);

        try
        {
            for (int i = 0; i < items.Count; i++)
            {
                if (token.IsCancellationRequested)
                {
                    cancelled = true;
                    break;
                }

                var item = items[i];
                var displayName = string.IsNullOrWhiteSpace(item.Name) ? item.Id : item.Name!;
                var temporary = Path.Combine(Path.GetTempPath(), $"astralparty-workshop-batch-{Guid.NewGuid():N}.zip");

                void EmitProgress(string phase, int? percent, string? ver = null)
                {
                    Post(new
                    {
                        type = "modBatchUpdateProgress",
                        payload = new
                        {
                            active = true,
                            currentIndex = i + 1,
                            total = items.Count,
                            currentId = item.Id,
                            currentName = displayName,
                            currentVersion = ver ?? item.Version ?? "",
                            phase,
                            percent,
                            succeededCount = succeeded.Count,
                            failedCount = failed.Count
                        }
                    });
                }

                try
                {
                    EmitProgress("prepare", null);

                    var detail = await _workshopService.GetDetailAsync(
                        baseUrl, item.Id, _libraryService.Settings.Language, token);

                    var targetVersion = string.IsNullOrWhiteSpace(item.Version)
                        ? detail.LatestVersion
                        : item.Version!.Trim();
                    var selected = detail.Versions.FirstOrDefault(v =>
                                       v.Version.Equals(targetVersion, StringComparison.OrdinalIgnoreCase))
                                   ?? throw new WorkshopException($"市场里已经没有 v{targetVersion} 这个版本。");

                    var url = WorkshopService.ResolveUrl(baseUrl, selected.DownloadUrl);
                    var progress = new InlineProgress<WorkshopDownloadProgress>(value =>
                        EmitProgress("download", value.Percent, selected.Version));

                    var (sha256, _) = await _workshopService.DownloadPackageAsync(
                        url,
                        temporary,
                        progress,
                        token,
                        WorkshopService.MaxPackageBytes,
                        _libraryService.Settings.WorkshopDownloadThreads,
                        selected.Sha256,
                        mirrorType: _libraryService.Settings.GitHubMirrorType,
                        customMirrorUrl: _libraryService.Settings.CustomGitHubMirrorUrl);

                    if (!sha256.Equals(selected.Sha256, StringComparison.OrdinalIgnoreCase))
                        throw new WorkshopException("下载到的文件与市场登记的 SHA-256 不一致，已跳过。");

                    EmitProgress("verify", null, selected.Version);

                    var inspection = await Task.Run(() => _modManager.InspectModPackage(gameDirectory, temporary, item.Id), token);
                    if (inspection.Mods.Count != 1)
                        throw new WorkshopException("压缩包里应当只有一个模组，已跳过。");

                    var package = inspection.Mods[0];
                    if (!item.Id.Equals(detail.Id, StringComparison.OrdinalIgnoreCase))
                        throw new WorkshopException("市场返回的模组标识与请求不一致，已跳过。");
                    if (!package.PackageVersion.Equals(selected.Version, StringComparison.OrdinalIgnoreCase))
                        throw new WorkshopException($"包内版本（v{package.PackageVersion}）与登记版本（v{selected.Version}）不一致，已跳过。");

                    if (ModManager.TryReadInstalledSdkVersion(gameDirectory, out var installedSdk) &&
                        ModManager.IsSdkIncompatible(package.SdkVersion, installedSdk))
                    {
                        throw new WorkshopException(
                            ModManager.DescribeSdkMismatch(package.Name, package.SdkVersion, installedSdk));
                    }

                    if (inspection.HasDowngrade)
                        throw new WorkshopException($"包内版本 v{selected.Version} 低于已安装版本，批量更新已跳过降级。");

                    EmitProgress("install", null, selected.Version);

                    var result = await Task.Run(() => _modManager.ImportModPackage(gameDirectory, temporary, allowDowngrade: false, workshopId: item.Id), token);
                    var change = result.Changes.FirstOrDefault();
                    var finalName = change is { Name.Length: > 0 } ? change.Name : displayName;

                    succeeded.Add(new { id = item.Id, name = finalName, version = selected.Version });
                    _workshopLogger.LogInformation("批量更新模组成功：{ModId} v{Version}", item.Id, selected.Version);
                    _ = PushModStatusAsync();
                }
                catch (OperationCanceledException) when (token.IsCancellationRequested)
                {
                    cancelled = true;
                    break;
                }
                catch (Exception ex)
                {
                    var errText = DescribeWorkshopError(ex);
                    _workshopLogger.LogWarning(ex, "批量更新模组失败：{ModId} -> {Error}", item.Id, errText);
                    failed.Add(new { id = item.Id, name = displayName, error = errText });
                }
                finally
                {
                    TryDeleteFile(temporary);
                }
            }
        }
        finally
        {
            _workshopBusy = false;
            _workshopDownloadCts?.Dispose();
            _workshopDownloadCts = null;

            Post(new
            {
                type = "modBatchUpdateProgress",
                payload = new
                {
                    active = false,
                    currentIndex = items.Count,
                    total = items.Count,
                    succeededCount = succeeded.Count,
                    failedCount = failed.Count
                }
            });

            string summary;
            if (cancelled)
            {
                summary = succeeded.Count > 0
                    ? $"已取消剩余更新（已完成 {succeeded.Count} 个模组更新，重启游戏后生效）"
                    : "已取消模组批量更新";
            }
            else if (failed.Count == 0)
            {
                summary = $"已一键更新 {succeeded.Count} 个模组，重启游戏后生效";
            }
            else if (succeeded.Count == 0)
            {
                summary = $"批量更新失败（{failed.Count} 个模组未能更新）";
            }
            else
            {
                summary = $"已更新 {succeeded.Count} 个模组，{failed.Count} 个失败（重启游戏后生效）";
            }

            Post(new
            {
                type = "modBatchUpdateResult",
                payload = new
                {
                    ok = failed.Count == 0 && !cancelled,
                    cancelled,
                    total = items.Count,
                    succeeded,
                    failed,
                    message = summary
                }
            });
            Post(new { type = "toast", message = summary });
            _ = PushModStatusAsync();
        }
    }

    private void CancelWorkshopDownload()
    {
        try
        {
            _workshopDownloadCts?.Cancel();
        }
        catch (ObjectDisposedException)
        {
            // 已经结束了，忽略。
        }
    }

    // ============================== 贴纸回应 ==============================

    private async Task HandleWorkshopStickerCatalogAsync()
    {
        if (!RequireWorkshopConsent()) return;

        var baseUrl = WorkshopBaseUrl;
        var lastPercent = -1;
        var progress = new InlineProgress<WorkshopStickerDownloadProgress>(value =>
        {
            // 498 张逐张回推会太吵：百分比没变就不打扰页面。
            if (value.Total > 0 && value.Percent == lastPercent) return;
            lastPercent = value.Percent;
            Post(new
            {
                type = "workshopStickerCatalogProgress",
                payload = new
                {
                    downloaded = value.Downloaded,
                    total = value.Total,
                    percent = value.Percent
                }
            });
        });
        try
        {
            var catalog = await _workshopService.GetStickerCatalogAsync(baseUrl, progress);
            Post(new
            {
                type = "workshopStickerCatalog",
                payload = new
                {
                    baseUrl,
                    generatedAt = catalog.GeneratedAt,
                    total = catalog.Total,
                    groups = catalog.Groups.Select(group => new
                    {
                        groupId = group.GroupId,
                        groupName = group.GroupName,
                        count = group.Count
                    }).ToList(),
                    items = catalog.Items.Select(item => new
                    {
                        stickerId = item.StickerId,
                        imageUrl = item.ImageUrl,
                        groupId = item.GroupId,
                        groupName = item.GroupName,
                        kind = item.Kind,
                        sortIndex = item.SortIndex
                    }).ToList()
                }
            });
        }
        catch (Exception ex)
        {
            Post(new
            {
                type = "workshopStickerCatalog",
                payload = new { baseUrl, error = DescribeWorkshopError(ex), groups = Array.Empty<object>(), items = Array.Empty<object>(), total = 0 }
            });
        }
    }

    private async Task HandleWorkshopStickersAsync(JsonElement root)
    {
        if (!RequireWorkshopConsent()) return;

        var modIds = new List<string>();
        if (root.TryGetProperty("modIds", out var idsElement) && idsElement.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in idsElement.EnumerateArray())
            {
                var id = item.GetString()?.Trim();
                if (!string.IsNullOrEmpty(id)) modIds.Add(id!);
            }
        }
        else if (root.TryGetProperty("modId", out var singleElement) && singleElement.GetString() is { Length: > 0 } single)
        {
            modIds.Add(single);
        }

        var voterId = root.TryGetProperty("voterId", out var voterElement) ? voterElement.GetString() ?? "" : "";
        var baseUrl = WorkshopBaseUrl;

        try
        {
            var payload = await _workshopService.GetModStickersAsync(baseUrl, modIds, voterId, bearerToken: TryGetActiveForgeToken());
            foreach (var item in payload.Items)
            {
                await _workshopService.RewriteStickerCountsAsync(baseUrl, item.Stickers);
            }

            Post(new
            {
                type = "workshopStickers",
                payload = new
                {
                    baseUrl,
                    generatedAt = payload.GeneratedAt,
                    items = payload.Items.Select(item => new
                    {
                        modId = item.ModId,
                        reactionTotal = item.ReactionTotal,
                        stickers = item.Stickers.Select(sticker => new
                        {
                            stickerId = sticker.StickerId,
                            imageUrl = sticker.ImageUrl,
                            count = sticker.Count,
                            reactedByMe = sticker.ReactedByMe
                        }).ToList()
                    }).ToList()
                }
            });
        }
        catch (Exception ex)
        {
            Post(new
            {
                type = "workshopStickers",
                payload = new { baseUrl, error = DescribeWorkshopError(ex), items = Array.Empty<object>() }
            });
        }
    }

    private async Task HandleWorkshopStickerToggleAsync(JsonElement root)
    {
        if (!RequireWorkshopConsent()) return;

        var modId = root.TryGetProperty("modId", out var modElement) ? modElement.GetString() ?? "" : "";
        var stickerId = root.TryGetProperty("stickerId", out var stickerElement) ? stickerElement.GetString() ?? "" : "";
        var voterId = root.TryGetProperty("voterId", out var voterElement) ? voterElement.GetString() ?? "" : "";
        var baseUrl = WorkshopBaseUrl;

        try
        {
            var state = await _workshopService.ToggleModStickerAsync(baseUrl, modId, stickerId, voterId, bearerToken: TryGetActiveForgeToken());
            await _workshopService.RewriteStickerCountsAsync(baseUrl, state.Stickers);
            Post(new
            {
                type = "workshopStickerToggle",
                payload = new
                {
                    baseUrl,
                    modId = state.ModId,
                    reactionTotal = state.ReactionTotal,
                    stickers = state.Stickers.Select(sticker => new
                    {
                        stickerId = sticker.StickerId,
                        imageUrl = sticker.ImageUrl,
                        count = sticker.Count,
                        reactedByMe = sticker.ReactedByMe
                    }).ToList()
                }
            });
        }
        catch (Exception ex)
        {
            Post(new
            {
                type = "workshopStickerToggle",
                payload = new { baseUrl, modId, error = DescribeWorkshopError(ex) }
            });
        }
    }

    private static string DescribeWorkshopError(Exception ex)
        => ex is WorkshopException or InvalidOperationException or IOException
            ? ex.Message
            : $"市场请求失败：{ex.Message}";

    private static void TryDeleteFile(string path)
    {
        try
        {
            if (File.Exists(path)) File.Delete(path);
        }
        catch (IOException)
        {
            // 临时文件删不掉不影响安装结果，系统会自己清理。
        }
        catch (UnauthorizedAccessException)
        {
        }
    }
}
