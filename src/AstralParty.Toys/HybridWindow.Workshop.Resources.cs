using System.IO;
using System.Text.Json;
using AstralParty.Toys.Mobile.Models;
using AstralParty.Toys.Services.Common;
using AstralParty.Toys.Services.Mobile;
using AstralParty.Toys.Services.Modding;

namespace AstralParty.Toys;

/// <summary>
/// 市场 → 资源市场：拉取 Forge 资源类型/列表/详情、缓存封面与预览画廊、
/// 走多线程断点续传下载并通过 <see cref="WorkshopResourceInstaller"/> 落盘。
/// </summary>
public partial class HybridWindow
{
    private (string BaseUrl, DateTimeOffset Expires, List<WorkshopResourceTypeItem> Items)? _workshopResourceTypesCache;
    private WorkshopResourceInstaller? _workshopResourceInstaller;

    private WorkshopResourceInstaller ResourceInstaller => _workshopResourceInstaller ??= new WorkshopResourceInstaller(
        _skinManager,
        _characterSkins,
        CharacterSchemeManager,
        _audioSkins,
        _resourceModManager,
        HomeBackground,
        _contentPacks);

    private async Task<List<WorkshopResourceTypeItem>> GetCachedResourceTypesAsync(string baseUrl)
    {
        if (_workshopResourceTypesCache is { } cached &&
            string.Equals(cached.BaseUrl, baseUrl, StringComparison.OrdinalIgnoreCase) &&
            cached.Expires > DateTimeOffset.UtcNow)
        {
            return cached.Items;
        }

        var items = await _workshopService.GetResourceTypesAsync(baseUrl);
        _workshopResourceTypesCache = (baseUrl, DateTimeOffset.UtcNow.AddMinutes(5), items);
        return items;
    }

    private string? TryResolveLocalGameDirectory()
    {
        try
        {
            var dir = _modManager.ResolveGameDirectory();
            return !string.IsNullOrWhiteSpace(dir) && Directory.Exists(dir) ? dir : null;
        }
        catch
        {
            return null;
        }
    }

    private async Task<Dictionary<string, InstalledWorkshopResource>> BuildInstalledResourceMapForTargetAsync()
    {
        if (ActiveOnlineMobileTarget() is { } device)
        {
            var mobileMap = new Dictionary<string, InstalledWorkshopResource>(StringComparer.OrdinalIgnoreCase);
            try
            {
                var records = await Task.Run(() => MobileContentPacks.LoadWorkshopResourcesAsync(device));
                foreach (var rec in records.Values)
                {
                    if (string.IsNullOrWhiteSpace(rec.Id)) continue;
                    mobileMap[rec.Id] = new InstalledWorkshopResource
                    {
                        Id = rec.Id,
                        Type = rec.Type,
                        Version = rec.Version,
                        TargetId = rec.TargetId,
                        Name = rec.Name,
                        Sha256 = rec.Sha256
                    };
                }
            }
            catch (Exception ex)
            {
                _mobileLog?.Warn($"{device.Label} 上的资源市场清单读取失败：{ex.Message}");
            }

            // 兼容旧版落到 skins/ 目录的卡面方案（不覆盖新清单里已有记录）
            try
            {
                var state = await Task.Run(() => MobileSkins.GetStateAsync(device));
                foreach (var profile in state.Profiles)
                {
                    if (string.IsNullOrWhiteSpace(profile.Name) || profile.IsDefault) continue;
                    mobileMap.TryAdd(profile.Name, new InstalledWorkshopResource
                    {
                        Id = profile.Name,
                        Type = "card_skin",
                        Version = "",
                        TargetId = profile.Name,
                        Name = profile.DisplayName
                    });
                }
            }
            catch (Exception ex)
            {
                _mobileLog?.Warn($"{device.Label} 上的旧版卡面方案读取失败：{ex.Message}");
            }
            return mobileMap;
        }

        var gameDir = TryResolveLocalGameDirectory();
        return await Task.Run(() => ResourceInstaller.LoadInstalled(gameDir));
    }

    private async Task HandleWorkshopResourceListAsync(JsonElement root)
    {
        if (!RequireWorkshopConsent()) return;

        var type = root.TryGetProperty("resourceType", out var typeEl) ? typeEl.GetString() : null;
        var query = root.TryGetProperty("query", out var queryEl) ? queryEl.GetString() : null;
        var tag = root.TryGetProperty("tag", out var tagEl) ? tagEl.GetString() : null;
        var rating = root.TryGetProperty("rating", out var ratingEl) ? ratingEl.GetString() : null;
        var sort = root.TryGetProperty("sort", out var sortEl) ? sortEl.GetString() : null;
        var status = WorkshopService.NormalizeStatusFilter(
            root.TryGetProperty("status", out var statusEl) ? statusEl.GetString() : null);
        var page = root.TryGetProperty("page", out var pageEl) && pageEl.TryGetInt32(out var parsedPage)
            ? parsedPage
            : 1;
        var refresh = root.TryGetProperty("refresh", out var refreshEl)
            && refreshEl.ValueKind == JsonValueKind.True;
        int? requestId = root.TryGetProperty("requestId", out var reqEl) && reqEl.TryGetInt32(out var parsedReqId)
            ? parsedReqId
            : null;

        var baseUrl = WorkshopBaseUrl;
        try
        {
            var typesTask = GetCachedResourceTypesAsync(baseUrl);
            var installedTask = BuildInstalledResourceMapForTargetAsync();

            WorkshopResourceListResponse list;
            Dictionary<string, InstalledWorkshopResource> installed;
            if (status is not null)
            {
                installed = await installedTask;
                var listTask = _workshopService.GetFilteredResourceListAsync(
                    baseUrl,
                    _libraryService.Settings.Language,
                    type,
                    query,
                    tag,
                    rating,
                    string.IsNullOrWhiteSpace(sort) ? "updated" : sort!,
                    page,
                    24,
                    forceRefresh: refresh,
                    itemFilter: item => WorkshopService.MatchesStatusFilter(
                        status,
                        builtIn: false,
                        installed.TryGetValue(item.Id, out var inst) ? inst.Version : null,
                        item.LatestVersion));
                await Task.WhenAll(listTask, typesTask);
                list = listTask.Result;
            }
            else
            {
                var listTask = _workshopService.GetResourceListAsync(
                    baseUrl,
                    _libraryService.Settings.Language,
                    type,
                    query,
                    tag,
                    rating,
                    string.IsNullOrWhiteSpace(sort) ? "updated" : sort!,
                    page,
                    24);
                await Task.WhenAll(listTask, typesTask, installedTask);
                list = listTask.Result;
                installed = installedTask.Result;
            }

            var resourceTypes = typesTask.Result.Count > 0 ? typesTask.Result : list.Types;

            var items = list.Items.Select(item =>
            {
                installed.TryGetValue(item.Id, out var inst);
                return new
                {
                    id = item.Id,
                    type = item.Type,
                    typeName = item.TypeName,
                    name = item.Name,
                    summary = item.Summary,
                    author = item.Author,
                    owner = SerializeWorkshopOwner(item.Owner, _workshopService.TryGetCachedAvatarUrl(baseUrl, item.Owner?.AvatarUrl)),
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
                    isMobileSupported = MobileContentPackCoordinator.IsWorkshopResourceTypeSupported(item.Type)
                };
            }).ToList();

            Post(new
            {
                type = "workshopResourceList",
                payload = new
                {
                    baseUrl,
                    requestId,
                    status = status ?? "all",
                    target = DescribeWorkshopTarget(),
                    downloadThreads = _libraryService.Settings.WorkshopDownloadThreads,
                    total = list.Total,
                    page = list.Page,
                    pageSize = list.PageSize,
                    tags = list.Tags,
                    resourceTypes = resourceTypes.Select(t => new
                    {
                        type = t.Type,
                        displayName = t.DisplayName,
                        description = t.Description,
                        enabled = t.Enabled
                    }),
                    items
                }
            });

            QueueWorkshopMediaCaching(
                baseUrl,
                resourceCovers: list.Items.Select(item => (item.Id, item.CoverUrl)),
                owners: list.Items.Select(item => item.Owner));
        }
        catch (Exception ex)
        {
            Post(new { type = "workshopResourceList", payload = new { baseUrl, requestId, error = DescribeWorkshopError(ex) } });
        }
    }

    private async Task HandleWorkshopResourceDetailAsync(string id)
    {
        if (!RequireWorkshopConsent()) return;

        var baseUrl = WorkshopBaseUrl;
        try
        {
            var detail = await _workshopService.GetResourceDetailAsync(
                baseUrl, id, _libraryService.Settings.Language);

            var cachedCover = _workshopService.TryGetCachedResourceCoverUrl(detail.Id, detail.CoverUrl);
            var cachedAvatar = _workshopService.TryGetCachedAvatarUrl(baseUrl, detail.Owner?.AvatarUrl);
            var previewSlice = detail.Previews.Take(12).ToList();

            var installedResources = await BuildInstalledResourceMapForTargetAsync();
            var installedMods = await Task.Run(BuildInstalledModMap);
            installedResources.TryGetValue(detail.Id, out var installedRes);

            var previews = previewSlice.Select(p => new
            {
                sha256 = p.Sha256,
                url = _workshopService.TryGetCachedResourcePreviewUrl(detail.Id, p.Sha256, p.Url) ?? "",
                width = p.Width,
                height = p.Height,
                caption = p.Caption,
                sourcePath = p.SourcePath
            }).ToList();

            Post(new
            {
                type = "workshopResourceDetail",
                payload = new
                {
                    baseUrl,
                    target = DescribeWorkshopTarget(),
                    downloadThreads = _libraryService.Settings.WorkshopDownloadThreads,
                    resource = new
                    {
                        id = detail.Id,
                        type = detail.Type,
                        typeName = detail.TypeName,
                        name = detail.Name,
                        summary = detail.Summary,
                        description = detail.Description,
                        author = detail.Author,
                        owner = SerializeWorkshopOwner(detail.Owner, cachedAvatar),
                        tags = detail.Tags,
                        contentRating = detail.ContentRating,
                        attributes = detail.Attributes,
                        repositoryUrl = detail.RepositoryUrl,
                        license = detail.License,
                        licenseText = detail.LicenseText,
                        readme = detail.Readme,
                        credits = detail.Credits,
                        coverUrl = cachedCover ?? "",
                        previews,
                        featured = detail.Featured,
                        createdAt = detail.CreatedAt,
                        updatedAt = detail.UpdatedAt,
                        latestVersion = detail.LatestVersion,
                        downloads = detail.Downloads,
                        installedVersion = installedRes?.Version ?? "",
                        installedTargetId = installedRes?.TargetId ?? "",
                        isMobileSupported = MobileContentPackCoordinator.IsWorkshopResourceTypeSupported(detail.Type),
                        versions = detail.Versions.Select(v => new
                        {
                            version = v.Version,
                            sourceUrl = v.SourceUrl,
                            hosted = v.Hosted,
                            sha256 = v.Sha256,
                            sizeBytes = v.SizeBytes,
                            unpackedBytes = v.UnpackedBytes,
                            fileCount = v.FileCount,
                            gameVersion = v.GameVersion,
                            platforms = v.Platforms,
                            modDependencies = v.ModDependencies.Select(dep => new
                            {
                                id = dep.Id,
                                minVersion = dep.MinVersion,
                                installed = installedMods.ContainsKey(dep.Id),
                                installedVersion = installedMods.TryGetValue(dep.Id, out var modInfo) ? modInfo.Version : ""
                            }),
                            resourceDependencies = v.ResourceDependencies,
                            changelog = v.Changelog,
                            publishedAt = v.PublishedAt,
                            downloads = v.Downloads
                        })
                    }
                }
            });

            QueueWorkshopMediaCaching(
                baseUrl,
                resourceCovers: [(detail.Id, detail.CoverUrl)],
                owners: [detail.Owner],
                resourcePreviews: previewSlice.Select(p => (detail.Id, p.Sha256, (string?)p.Url)));
        }
        catch (Exception ex)
        {
            Post(new { type = "workshopResourceDetail", payload = new { id, baseUrl, error = DescribeWorkshopError(ex) } });
        }
    }

    private async Task HandleWorkshopResourceInstallAsync(string id, string? version)
    {
        if (!RequireWorkshopConsent()) return;

        if (_workshopBusy)
        {
            Post(new { type = "toast", message = "正在安装其他项目，请稍候。" });
            return;
        }

        if (string.IsNullOrWhiteSpace(id))
        {
            Post(new { type = "workshopResourceResult", payload = new { success = false, id, message = "缺少资源 ID。" } });
            return;
        }

        if (ActiveMobileTarget() is { } device)
        {
            if (!device.Online)
            {
                Post(new
                {
                    type = "workshopResourceResult",
                    payload = new { success = false, id, message = $"{device.Label} 已离线，重新连上后再试。" }
                });
                return;
            }
            if (DeviceBusyGate())
            {
                Post(new
                {
                    type = "workshopResourceResult",
                    payload = new { success = false, id, message = "设备上还有操作正在进行，请稍候。" }
                });
                return;
            }

            _workshopBusy = true;
            _deviceBusy = true;
            _workshopDownloadCts = new CancellationTokenSource();
            await InstallMarketResourceToDeviceAsync(device, id, version, _workshopDownloadCts.Token);
            return;
        }

        string gameDirectory;
        try
        {
            gameDirectory = RequireModGameDirectory();
        }
        catch (Exception ex)
        {
            Post(new { type = "workshopResourceResult", payload = new { success = false, id, message = ex.Message } });
            return;
        }

        var temporary = Path.Combine(Path.GetTempPath(), $"astralparty-res-{Guid.NewGuid():N}.zip");
        var baseUrl = WorkshopBaseUrl;
        _workshopBusy = true;
        _workshopDownloadCts = new CancellationTokenSource();
        var token = _workshopDownloadCts.Token;
        _workshopLogger.LogInformation("开始从市场安装资源：id={ResourceId}, version={Version}, gameDir={GameDir}",
            id, version ?? "(latest)", gameDirectory);

        try
        {
            Post(new { type = "workshopResourceProgress", payload = new { id, phase = "prepare", percent = (int?)null } });

            var detail = await _workshopService.GetResourceDetailAsync(
                baseUrl, id, _libraryService.Settings.Language, token);

            var targetVersion = string.IsNullOrWhiteSpace(version) ? detail.LatestVersion : version!.Trim();
            var selected = detail.Versions.FirstOrDefault(v =>
                               v.Version.Equals(targetVersion, StringComparison.OrdinalIgnoreCase))
                           ?? throw new WorkshopException($"市场里已经没有 v{targetVersion} 这个版本。");

            var requiredBytes = selected.UnpackedBytes > 0 ? selected.UnpackedBytes : selected.SizeBytes;
            if (requiredBytes > 0) ImportLimits.EnsureFreeSpace(gameDirectory, requiredBytes);

            var url = WorkshopService.ResolveUrl(baseUrl, selected.DownloadUrl);
            var progress = new InlineProgress<WorkshopDownloadProgress>(value => Post(new
            {
                type = "workshopResourceProgress",
                payload = new
                {
                    id,
                    phase = "download",
                    receivedBytes = value.ReceivedBytes,
                    totalBytes = value.TotalBytes,
                    percent = value.Percent,
                    bytesPerSecond = value.BytesPerSecond,
                    activeThreads = value.ActiveThreads,
                    resumable = value.Resumable,
                    resumed = value.Resumed
                }
            }));

            var (sha256, _) = await _workshopService.DownloadPackageAsync(
                url,
                temporary,
                progress,
                token,
                WorkshopService.MaxResourcePackageBytes,
                _libraryService.Settings.WorkshopDownloadThreads,
                selected.Sha256,
                mirrorType: _libraryService.Settings.GitHubMirrorType,
                customMirrorUrl: _libraryService.Settings.CustomGitHubMirrorUrl);

            Post(new { type = "workshopResourceProgress", payload = new { id, phase = "verify", percent = (int?)null } });

            if (!string.IsNullOrWhiteSpace(selected.Sha256) &&
                !sha256.Equals(selected.Sha256, StringComparison.OrdinalIgnoreCase))
            {
                throw new WorkshopException("下载到的文件与市场登记的 SHA-256 不一致，已拒绝安装。");
            }

            Post(new { type = "workshopResourceProgress", payload = new { id, phase = "install", percent = (int?)null } });

            var convertSw = System.Diagnostics.Stopwatch.StartNew();
            long lastConvertPostMs = -1000;
            var installResult = await Task.Run(() => ResourceInstaller.Install(
                gameDirectory,
                detail,
                selected,
                temporary,
                token,
                (current, total, stage) =>
                {
                    long now = convertSw.ElapsedMilliseconds;
                    bool important = current == 0 || current >= total || total <= 40 || (now - lastConvertPostMs) >= 60;
                    if (!important) return;
                    lastConvertPostMs = now;
                    int pct = total > 0 ? Math.Clamp((int)Math.Round(current * 100.0 / total), 0, 100) : 0;
                    Post(new
                    {
                        type = "workshopResourceProgress",
                        payload = new
                        {
                            id,
                            phase = "install",
                            percent = (int?)pct,
                            message = total > 1 ? $"{stage} ({current}/{total})" : stage
                        }
                    });
                }), token);
            RefreshAfterResourceInstall(gameDirectory, installResult.Type);

            _workshopLogger.LogInformation("市场资源安装完成：id={Id}, type={Type}, version={Version}, target={Target}",
                detail.Id, installResult.Type, installResult.Version, installResult.TargetId);
            Post(new
            {
                type = "workshopResourceResult",
                payload = new
                {
                    success = true,
                    id = detail.Id,
                    type = installResult.Type,
                    version = installResult.Version,
                    targetId = installResult.TargetId,
                    name = installResult.Name,
                    jumpPage = installResult.JumpPage,
                    requiresRestart = installResult.RequiresRestart,
                    message = installResult.Message
                }
            });
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested)
        {
            _workshopLogger.LogInformation("市场资源下载已取消：id={Id}", id);
            Post(new { type = "workshopResourceResult", payload = new { success = false, id, cancelled = true, message = "已暂停/取消下载（若支持断点续传，下次点击安装会从断点继续）。" } });
        }
        catch (Exception ex)
        {
            _workshopLogger.LogError(ex, "市场资源安装失败：id={Id}", id);
            Post(new { type = "workshopResourceResult", payload = new { success = false, id, message = DescribeWorkshopError(ex) } });
        }
        finally
        {
            TryDeleteFile(temporary);
            _workshopBusy = false;
            _workshopDownloadCts?.Dispose();
            _workshopDownloadCts = null;
        }
    }

    private async Task InstallMarketResourceToDeviceAsync(
        MobileTarget target,
        string id,
        string? version,
        CancellationToken token)
    {
        var tempZip = Path.Combine(Path.GetTempPath(), $"astralparty-res-mob-{Guid.NewGuid():N}.zip");
        var baseUrl = WorkshopBaseUrl;

        try
        {
            Post(new { type = "workshopResourceProgress", payload = new { id, phase = "prepare", percent = (int?)null } });

            var detail = await _workshopService.GetResourceDetailAsync(baseUrl, id, _libraryService.Settings.Language, token);
            if (!MobileContentPackCoordinator.IsWorkshopResourceTypeSupported(detail.Type))
            {
                throw new WorkshopException(
                    $"移动设备目标暂不支持安装「{detail.TypeName}」（支持内容包、卡面/角色/音效皮肤及主页背景）；请把顶部目标切换回本机或在安卓端安装。");
            }

            var targetVersion = string.IsNullOrWhiteSpace(version) ? detail.LatestVersion : version!.Trim();
            var selected = detail.Versions.FirstOrDefault(v =>
                               v.Version.Equals(targetVersion, StringComparison.OrdinalIgnoreCase))
                           ?? throw new WorkshopException($"市场里已经没有 v{targetVersion} 这个版本。");

            var url = WorkshopService.ResolveUrl(baseUrl, selected.DownloadUrl);
            var progress = new InlineProgress<WorkshopDownloadProgress>(value => Post(new
            {
                type = "workshopResourceProgress",
                payload = new
                {
                    id,
                    phase = "download",
                    receivedBytes = value.ReceivedBytes,
                    totalBytes = value.TotalBytes,
                    percent = value.Percent,
                    bytesPerSecond = value.BytesPerSecond,
                    activeThreads = value.ActiveThreads,
                    resumable = value.Resumable,
                    resumed = value.Resumed
                }
            }));

            var (sha256, _) = await _workshopService.DownloadPackageAsync(
                url,
                tempZip,
                progress,
                token,
                WorkshopService.MaxResourcePackageBytes,
                _libraryService.Settings.WorkshopDownloadThreads,
                selected.Sha256,
                mirrorType: _libraryService.Settings.GitHubMirrorType,
                customMirrorUrl: _libraryService.Settings.CustomGitHubMirrorUrl);

            Post(new { type = "workshopResourceProgress", payload = new { id, phase = "verify", percent = (int?)null } });

            if (!string.IsNullOrWhiteSpace(selected.Sha256) &&
                !sha256.Equals(selected.Sha256, StringComparison.OrdinalIgnoreCase))
            {
                throw new WorkshopException("下载到的文件与市场登记的 SHA-256 不一致，已拒绝安装。");
            }

            Post(new { type = "workshopResourceProgress", payload = new { id, phase = "install", percent = (int?)null } });

            var deploy = await Task.Run(() => MobileCpCoordinator.InstallWorkshopResourceToDeviceAsync(
                target,
                detail,
                selected,
                tempZip,
                progress: (msg, pct) => Post(new
                {
                    type = "workshopResourceProgress",
                    payload = new { id, phase = "device", percent = pct, message = msg }
                }),
                token), token);

            var displayName = string.IsNullOrWhiteSpace(detail.Name) ? id : detail.Name;
            Post(new
            {
                type = "workshopResourceResult",
                payload = new
                {
                    success = deploy.Ok,
                    id = detail.Id,
                    type = detail.Type,
                    version = selected.Version,
                    targetId = string.IsNullOrWhiteSpace(deploy.FolderName) ? detail.Id : deploy.FolderName,
                    name = displayName,
                    jumpPage = "devices",
                    device = target.Label,
                    requiresRestart = true,
                    message = deploy.Ok
                        ? deploy.Message
                        : $"装到 {target.Label} 失败：{deploy.Message}"
                }
            });
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested)
        {
            Post(new { type = "workshopResourceResult", payload = new { success = false, id, cancelled = true, message = "已取消下载（支持断点续传时下次可续传）。" } });
        }
        catch (Exception ex)
        {
            Post(new { type = "workshopResourceResult", payload = new { success = false, id, message = DescribeWorkshopError(ex) } });
        }
        finally
        {
            TryDeleteFile(tempZip);
            _workshopBusy = false;
            _workshopDownloadCts?.Dispose();
            _workshopDownloadCts = null;
            if (ActiveMobileTarget() is { } current)
                _ = PushDeviceContentPacksAsync(current);
            else
                FinishDeviceBusyOp();
        }
    }

    private void RefreshAfterResourceInstall(string gameDirectory, string type)
    {
        try
        {
            switch (type.Trim().ToLowerInvariant())
            {
                case "content_pack":
                    PushCpOverview(gameDirectory);
                    break;
                case "card_skin":
                    PushCpOverview(gameDirectory);
                    PushSkinProfiles();
                    break;
                case "character_skin":
                    PushCpOverview(gameDirectory);
                    PushCharacterSkins();
                    break;
                case "audio_skin":
                    PushCpOverview(gameDirectory);
                    PushAudioSkinProfiles(gameDirectory);
                    break;
                case "rml_bundle":
                    Post(new { type = "resourceModsStatus", payload = _resourceModManager.GetStatus(gameDirectory) });
                    break;
                case "home_background":
                    PushHomeBgStatus(gameDirectory);
                    break;
            }
        }
        catch
        {
            // 页面尚未打开时部分 Push 可能跳过，不影响安装成功结果
        }
    }

    private async Task HandleWorkshopResourceStickersAsync(JsonElement root)
    {
        if (!RequireWorkshopConsent()) return;

        var resourceIds = new List<string>();
        if (root.TryGetProperty("resourceIds", out var idsElement) && idsElement.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in idsElement.EnumerateArray())
            {
                var id = item.GetString()?.Trim();
                if (!string.IsNullOrEmpty(id)) resourceIds.Add(id!);
            }
        }
        else if (root.TryGetProperty("resourceId", out var singleElement) && singleElement.GetString() is { Length: > 0 } single)
        {
            resourceIds.Add(single);
        }

        var voterId = root.TryGetProperty("voterId", out var voterElement) ? voterElement.GetString() ?? "" : "";
        var baseUrl = WorkshopBaseUrl;

        try
        {
            var payload = await _workshopService.GetResourceStickersAsync(baseUrl, resourceIds, voterId, bearerToken: TryGetActiveForgeToken());
            foreach (var item in payload.Items)
            {
                await _workshopService.RewriteStickerCountsAsync(baseUrl, item.Stickers);
            }

            Post(new
            {
                type = "workshopResourceStickers",
                payload = new
                {
                    baseUrl,
                    generatedAt = payload.GeneratedAt,
                    items = payload.Items.Select(item => new
                    {
                        resourceId = item.ResourceId,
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
                type = "workshopResourceStickers",
                payload = new { baseUrl, error = DescribeWorkshopError(ex), items = Array.Empty<object>() }
            });
        }
    }

    private async Task HandleWorkshopResourceStickerToggleAsync(JsonElement root)
    {
        if (!RequireWorkshopConsent()) return;

        var resourceId = root.TryGetProperty("resourceId", out var resElement) ? resElement.GetString() ?? "" : "";
        var stickerId = root.TryGetProperty("stickerId", out var stickerElement) ? stickerElement.GetString() ?? "" : "";
        var voterId = root.TryGetProperty("voterId", out var voterElement) ? voterElement.GetString() ?? "" : "";
        var baseUrl = WorkshopBaseUrl;

        try
        {
            var state = await _workshopService.ToggleResourceStickerAsync(baseUrl, resourceId, stickerId, voterId, bearerToken: TryGetActiveForgeToken());
            await _workshopService.RewriteStickerCountsAsync(baseUrl, state.Stickers);
            Post(new
            {
                type = "workshopResourceStickerToggle",
                payload = new
                {
                    baseUrl,
                    resourceId = state.ResourceId,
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
                type = "workshopResourceStickerToggle",
                payload = new { baseUrl, resourceId, error = DescribeWorkshopError(ex) }
            });
        }
    }
}
