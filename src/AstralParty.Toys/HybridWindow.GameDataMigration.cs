using System.Text.Json;
using Microsoft.Web.WebView2.Core;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private volatile bool _gameDataMigrationBusy;
    private CancellationTokenSource? _gameDataMigrationCts;

    private bool HandleGameDataMigrationMessage(string? type, JsonElement root)
    {
        switch (type)
        {
            case "gameDataMigrationStatus":
                _ = PushGameDataMigrationStatusAsync();
                return true;
            case "gameDataMigrationBrowse":
                _ = HandleGameDataMigrationBrowseAsync();
                return true;
            case "gameDataMigrationPreview":
            {
                var target = root.TryGetProperty("targetFolder", out var el) ? el.GetString() ?? "" : "";
                _ = HandleGameDataMigrationPreviewAsync(target);
                return true;
            }
            case "gameDataMigrationStart":
            {
                var target = root.TryGetProperty("targetFolder", out var el) ? el.GetString() ?? "" : "";
                _ = HandleGameDataMigrationStartAsync(target);
                return true;
            }
            case "gameDataMigrationRestore":
                _ = HandleGameDataMigrationRestoreAsync();
                return true;
            case "gameDataMigrationCancel":
                _gameDataMigrationCts?.Cancel();
                return true;
            case "gameDataMigrationOpenSource":
                OpenGameDataFolder(target: false);
                return true;
            case "gameDataMigrationOpenTarget":
                OpenGameDataFolder(target: true);
                return true;
            case "gameDataCleanupStatus":
                _ = PushGameDataCleanupStatusAsync();
                return true;
            case "toysStorageStatus":
                _ = PushToysStorageStatusAsync();
                return true;
            case "toysStorageOpenPath":
            {
                var path = root.TryGetProperty("path", out var pEl) ? pEl.GetString() ?? "" : "";
                OpenToysStoragePath(path);
                return true;
            }
            case "gameDataCleanupRun":
            {
                var itemIds = ReadStringArray(root, "itemIds");
                var toRecycleBin = root.TryGetProperty("toRecycleBin", out var recEl) &&
                                   recEl.ValueKind == JsonValueKind.True;
                _ = HandleStorageCleanupRunAsync(itemIds, Array.Empty<string>(), toRecycleBin);
                return true;
            }
            case "storageCleanupRun":
            {
                var gameIds = ReadStringArray(root, "gameItemIds");
                var toysIds = ReadStringArray(root, "toysItemIds");
                var toRecycleBin = root.TryGetProperty("toRecycleBin", out var recEl) &&
                                   recEl.ValueKind == JsonValueKind.True;
                _ = HandleStorageCleanupRunAsync(gameIds, toysIds, toRecycleBin);
                return true;
            }
            case "gameDataOpenGameBundles":
                OpenGameBundlesFolder();
                return true;
            default:
                return false;
        }
    }

    private static List<string> ReadStringArray(JsonElement root, string propertyName)
    {
        var list = new List<string>();
        if (root.TryGetProperty(propertyName, out var arr) && arr.ValueKind == JsonValueKind.Array)
        {
            foreach (var el in arr.EnumerateArray())
            {
                var id = el.GetString();
                if (!string.IsNullOrWhiteSpace(id)) list.Add(id);
            }
        }
        return list;
    }

    private string? ResolveMigrationGameDirectory()
    {
        try
        {
            var active = _gameLibrary.GetActiveDirectory();
            if (!string.IsNullOrWhiteSpace(active)) return active;
        }
        catch { }
        try
        {
            return _modManager.GetStoredGameDirectory();
        }
        catch
        {
            return null;
        }
    }

    private async Task PushGameDataMigrationStatusAsync()
    {
        try
        {
            var gameDirectory = ResolveMigrationGameDirectory();
            var status = await Task.Run(() => GameDataMigrationService.Inspect(gameDirectory));
            Post(new { type = "gameDataMigrationStatus", payload = status });
        }
        catch (Exception ex)
        {
            Post(new
            {
                type = "gameDataMigrationStatus",
                payload = new GameDataStorageStatus(
                    Available: false,
                    Error: $"读取游戏数据占用失败：{ex.Message}",
                    Company: "",
                    Product: null,
                    SourcePath: "",
                    SourceExists: false,
                    IsMigrated: false,
                    TargetPath: null,
                    TargetExists: false,
                    TotalBytes: 0,
                    FileCount: 0,
                    GameRunning: false,
                    LocalLowDrive: null,
                    LocalLowFreeBytes: 0,
                    Drives: Array.Empty<GameDataDriveOption>())
            });
        }
    }

    private async Task HandleGameDataMigrationBrowseAsync()
    {
        var gameDirectory = ResolveMigrationGameDirectory();
        var status = await Task.Run(() => GameDataMigrationService.Inspect(gameDirectory));
        if (!status.Available)
        {
            Post(new
            {
                type = "gameDataMigrationPicked",
                payload = new GameDataTargetPreview(false, status.Error ?? "无法识别游戏数据目录。", "", "", null, null, 0, 0)
            });
            return;
        }

        var initial = status.Drives.FirstOrDefault()?.Root;
        string? picked;
        try
        {
            picked = PickFolderWithFallback("选择游戏数据存放文件夹（建议选择非 C 盘 NTFS 分区）", initial);
        }
        catch (Exception ex)
        {
            Post(new
            {
                type = "gameDataMigrationPicked",
                payload = new GameDataTargetPreview(false, $"打开文件夹选择框失败：{ex.Message}", "", "", null, null, 0, 0)
            });
            return;
        }

        if (string.IsNullOrWhiteSpace(picked)) return;
        await HandleGameDataMigrationPreviewAsync(picked);
    }

    private async Task HandleGameDataMigrationPreviewAsync(string targetFolder)
    {
        var gameDirectory = ResolveMigrationGameDirectory();
        var preview = await Task.Run(() => GameDataMigrationService.ValidateTarget(gameDirectory, targetFolder));
        Post(new { type = "gameDataMigrationPicked", payload = preview });
    }

    private async Task HandleGameDataMigrationStartAsync(string targetFolder)
    {
        if (GameFileOperationBusy)
        {
            Post(new
            {
                type = "gameDataMigrationDone",
                payload = new GameDataMigrationResult(false, "另一个游戏文件或迁移操作正在进行中，请等待完成后再试。")
            });
            return;
        }

        var gameDirectory = ResolveMigrationGameDirectory();
        _gameDataMigrationBusy = true;
        using var cts = new CancellationTokenSource();
        _gameDataMigrationCts = cts;
        var lastReportTicks = 0L;
        string? lastStage = null;

        try
        {
            var progress = new InlineProgress<GameDataMigrationProgress>(p =>
            {
                var now = Environment.TickCount64;
                if (p.Stage == lastStage && p.Percent < 100 && now - lastReportTicks < 120) return;
                lastStage = p.Stage;
                lastReportTicks = now;
                Post(new { type = "gameDataMigrationProgress", payload = p });
            });

            var result = await GameDataMigrationService.MigrateAsync(
                gameDirectory,
                targetFolder,
                progress: progress,
                cancellationToken: cts.Token);

            if (result.Ok) ToysLog.Info("storage", result.Message);
            else ToysLog.Warn("storage", result.Message);
            if (!string.IsNullOrWhiteSpace(result.Warning)) ToysLog.Warn("storage", result.Warning);

            Post(new { type = "gameDataMigrationDone", payload = result });
            _ = PushAccountProfilesAsync();
        }
        catch (Exception ex)
        {
            ToysLog.Error("storage", "游戏数据迁移异常", ex);
            Post(new
            {
                type = "gameDataMigrationDone",
                payload = new GameDataMigrationResult(false, $"迁移过程发生异常：{ex.Message}")
            });
        }
        finally
        {
            _gameDataMigrationCts = null;
            _gameDataMigrationBusy = false;
        }
    }

    private async Task HandleGameDataMigrationRestoreAsync()
    {
        if (GameFileOperationBusy)
        {
            Post(new
            {
                type = "gameDataMigrationDone",
                payload = new GameDataMigrationResult(false, "另一个游戏文件或迁移操作正在进行中，请等待完成后再试。")
            });
            return;
        }

        var gameDirectory = ResolveMigrationGameDirectory();
        _gameDataMigrationBusy = true;
        using var cts = new CancellationTokenSource();
        _gameDataMigrationCts = cts;
        var lastReportTicks = 0L;
        string? lastStage = null;

        try
        {
            var progress = new InlineProgress<GameDataMigrationProgress>(p =>
            {
                var now = Environment.TickCount64;
                if (p.Stage == lastStage && p.Percent < 100 && now - lastReportTicks < 120) return;
                lastStage = p.Stage;
                lastReportTicks = now;
                Post(new { type = "gameDataMigrationProgress", payload = p });
            });

            var result = await GameDataMigrationService.RestoreToLocalAsync(
                gameDirectory,
                progress: progress,
                cancellationToken: cts.Token);

            if (result.Ok) ToysLog.Info("storage", result.Message);
            else ToysLog.Warn("storage", result.Message);
            if (!string.IsNullOrWhiteSpace(result.Warning)) ToysLog.Warn("storage", result.Warning);

            Post(new { type = "gameDataMigrationDone", payload = result });
            _ = PushAccountProfilesAsync();
        }
        catch (Exception ex)
        {
            ToysLog.Error("storage", "游戏数据迁回异常", ex);
            Post(new
            {
                type = "gameDataMigrationDone",
                payload = new GameDataMigrationResult(false, $"迁回过程发生异常：{ex.Message}")
            });
        }
        finally
        {
            _gameDataMigrationCts = null;
            _gameDataMigrationBusy = false;
        }
    }

    private void OpenGameDataFolder(bool target)
    {
        try
        {
            var status = GameDataMigrationService.Inspect(ResolveMigrationGameDirectory());
            var path = target ? status.TargetPath : status.SourcePath;
            if (string.IsNullOrWhiteSpace(path) || !Directory.Exists(path))
            {
                Post(new { type = "toast", message = "对应目录当前不存在。" });
                return;
            }
            SpeedhackManager.OpenInExplorer(path);
        }
        catch (Exception ex)
        {
            Post(new { type = "toast", message = $"打开目录失败：{ex.Message}" });
        }
    }

    private async Task PushGameDataCleanupStatusAsync()
    {
        try
        {
            var gameDirectory = ResolveMigrationGameDirectory();
            var status = await Task.Run(() => GameDataCleanupService.Inspect(gameDirectory));
            Post(new { type = "gameDataCleanupStatus", payload = status });
        }
        catch (Exception ex)
        {
            Post(new
            {
                type = "gameDataCleanupStatus",
                payload = new GameDataCleanupStatus(
                    Available: false,
                    Error: $"扫描废弃缓存失败：{ex.Message}",
                    Company: "",
                    Product: null,
                    GameDirectory: null,
                    GameDataDirectory: null,
                    ActiveCatalogVersion: null,
                    CacheRedirectedToGameDir: false,
                    GameAddressablesBundlesPath: null,
                    GameAddressablesBundlesBytes: 0,
                    GameRunning: false,
                    TotalReclaimableBytes: 0,
                    Items: Array.Empty<GameDataCleanupItem>())
            });
        }
    }

    private async Task PushToysStorageStatusAsync()
    {
        try
        {
            var gameDirectory = ResolveMigrationGameDirectory();
            var status = await Task.Run(() => ToysStorageService.Inspect(gameDirectory));
            Post(new { type = "toysStorageStatus", payload = status });
        }
        catch (Exception ex)
        {
            Post(new
            {
                type = "toysStorageStatus",
                payload = new ToysStorageStatus(
                    Available: false,
                    Error: $"扫描工具存储目录失败：{ex.Message}",
                    DataRoot: ToysPaths.Root,
                    LocalRoot: ToysPaths.LocalDataRoot,
                    TotalBytes: 0,
                    ReclaimableBytes: 0,
                    GameRunning: false,
                    Items: Array.Empty<ToysStorageItem>())
            });
        }
    }

    private void OpenToysStoragePath(string rawPath)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(rawPath))
            {
                Post(new { type = "toast", message = "目录路径为空。" });
                return;
            }
            var full = Path.GetFullPath(rawPath.Trim());
            var gameDir = ResolveMigrationGameDirectory();
            var toysStatus = ToysStorageService.Inspect(gameDir);
            var allowedRoots = new List<string>
            {
                ToysPaths.Root,
                ToysPaths.LocalDataRoot,
                ToysPaths.LegacyDocumentsRoot,
                ToysPaths.LegacyRoamingRoot,
                Path.Combine(Path.GetTempPath(), ".net", "AstralParty.Toys")
            };
            allowedRoots.AddRange(toysStatus.Items.Select(i => i.Path));
            if (!string.IsNullOrWhiteSpace(toysStatus.ModLoader?.LoaderRoot))
                allowedRoots.Add(toysStatus.ModLoader.LoaderRoot);
            if (!string.IsNullOrWhiteSpace(toysStatus.ModLoader?.GameDirectory))
                allowedRoots.Add(toysStatus.ModLoader.GameDirectory);
            if (toysStatus.ModLoader?.Items is { Count: > 0 } modLoaderItems)
                allowedRoots.AddRange(modLoaderItems.Select(i => i.Path));

            var allowed = allowedRoots.Any(r =>
            {
                if (string.IsNullOrWhiteSpace(r)) return false;
                var norm = Path.TrimEndingDirectorySeparator(Path.GetFullPath(r));
                return string.Equals(full, norm, StringComparison.OrdinalIgnoreCase) ||
                       full.StartsWith(norm + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase);
            });

            if (!allowed)
            {
                Post(new { type = "toast", message = "仅允许打开工具管理的数据目录。" });
                return;
            }

            if (File.Exists(full))
            {
                full = Path.GetDirectoryName(full) ?? full;
            }

            if (!Directory.Exists(full))
            {
                Post(new { type = "toast", message = "该目录当前尚未创建或已被清理。" });
                return;
            }

            SpeedhackManager.OpenInExplorer(full);
        }
        catch (Exception ex)
        {
            Post(new { type = "toast", message = $"打开目录失败：{ex.Message}" });
        }
    }

    private async Task HandleStorageCleanupRunAsync(
        IReadOnlyCollection<string> gameItemIds,
        IReadOnlyCollection<string> toysItemIds,
        bool toRecycleBin)
    {
        if (gameItemIds.Count == 0 && toysItemIds.Count == 0)
        {
            Post(new
            {
                type = "gameDataCleanupDone",
                payload = new
                {
                    ok = false,
                    cancelled = false,
                    message = "没有选择要清理的项目。",
                    freedBytes = 0L,
                    deletedFiles = 0
                }
            });
            return;
        }

        if (GameFileOperationBusy)
        {
            Post(new
            {
                type = "gameDataCleanupDone",
                payload = new
                {
                    ok = false,
                    cancelled = false,
                    message = "另一个游戏文件或存储操作正在进行中，请等待完成后再试。",
                    freedBytes = 0L,
                    deletedFiles = 0
                }
            });
            return;
        }

        var gameDirectory = ResolveMigrationGameDirectory();
        _gameDataMigrationBusy = true;
        using var cts = new CancellationTokenSource();
        _gameDataMigrationCts = cts;
        var lastReportTicks = 0L;

        try
        {
            var gamePre = gameItemIds.Count > 0
                ? await Task.Run(() => GameDataCleanupService.Inspect(gameDirectory))
                : null;
            var toysPre = toysItemIds.Count > 0
                ? await Task.Run(() => ToysStorageService.Inspect(gameDirectory))
                : null;

            var gameSet = new HashSet<string>(gameItemIds, StringComparer.OrdinalIgnoreCase);
            var toysSet = new HashSet<string>(toysItemIds, StringComparer.OrdinalIgnoreCase);
            var gamePlannedBytes = gamePre?.Items.Where(i => gameSet.Contains(i.Id) && i.SafeToClean).Sum(i => Math.Max(0, i.Bytes)) ?? 0;
            var gamePlannedFiles = gamePre?.Items.Where(i => gameSet.Contains(i.Id) && i.SafeToClean).Sum(i => Math.Max(0, i.FileCount)) ?? 0;
            var toysPlannedBytes = toysPre?.Items
                .Concat(toysPre.ModLoader?.Items ?? Array.Empty<ToysStorageItem>())
                .Where(i => toysSet.Contains(i.Id) && i.SafeToClean && i.Exists)
                .Sum(i => Math.Max(0, i.Bytes)) ?? 0;
            var toysPlannedFiles = toysPre?.Items
                .Concat(toysPre.ModLoader?.Items ?? Array.Empty<ToysStorageItem>())
                .Where(i => toysSet.Contains(i.Id) && i.SafeToClean && i.Exists)
                .Sum(i => Math.Max(0, i.FileCount)) ?? 0;

            var grandTotalBytes = gamePlannedBytes + toysPlannedBytes;
            var grandTotalFiles = gamePlannedFiles + toysPlannedFiles;

            void PostCombinedProgress(long baseBytes, int baseFiles, GameDataMigrationProgress p, bool isFinal = false)
            {
                var now = Environment.TickCount64;
                if (!isFinal && p.Percent < 100 && now - lastReportTicks < 100) return;
                lastReportTicks = now;

                var copiedBytes = baseBytes + p.CopiedBytes;
                var copiedFiles = baseFiles + p.CopiedFiles;
                var totalB = Math.Max(grandTotalBytes, copiedBytes);
                var totalF = Math.Max(grandTotalFiles, copiedFiles);
                var pct = isFinal
                    ? 100
                    : totalB > 0
                        ? (int)Math.Clamp(copiedBytes * 100 / totalB, 0, 99)
                        : totalF > 0
                            ? (int)Math.Clamp(copiedFiles * 100L / totalF, 0, 99)
                            : p.Percent;

                Post(new
                {
                    type = "gameDataMigrationProgress",
                    payload = new GameDataMigrationProgress(
                        Stage: "deleting",
                        Message: p.Message,
                        CopiedBytes: copiedBytes,
                        TotalBytes: totalB,
                        CopiedFiles: copiedFiles,
                        TotalFiles: totalF,
                        Percent: pct)
                });
            }

            long totalFreedBytes = 0;
            var totalDeletedFiles = 0;
            var warnings = new List<string>();
            var anyOk = false;
            var anyCancelled = false;
            GameDataCleanupStatus? finalGameStatus = null;
            ToysStorageStatus? finalToysStatus = null;
            var statusMessages = new List<string>();

            if (gameItemIds.Count > 0)
            {
                var gameProgress = new InlineProgress<GameDataMigrationProgress>(p => PostCombinedProgress(0, 0, p));
                var gameRes = await GameDataCleanupService.CleanAsync(
                    gameDirectory,
                    gameItemIds,
                    toRecycleBin: toRecycleBin,
                    cancellationToken: cts.Token,
                    progress: gameProgress);
                totalFreedBytes += gameRes.FreedBytes;
                totalDeletedFiles += gameRes.DeletedFiles;
                finalGameStatus = gameRes.Status;
                anyOk |= gameRes.Ok;
                anyCancelled |= gameRes.Cancelled;
                if (!string.IsNullOrWhiteSpace(gameRes.Warning)) warnings.Add(gameRes.Warning);
                if (!string.IsNullOrWhiteSpace(gameRes.Message)) statusMessages.Add(gameRes.Message);
            }

            if (toysItemIds.Count > 0 && !cts.IsCancellationRequested && !anyCancelled)
            {
                Func<Task> clearWebView = async () =>
                {
                    await (await Dispatcher.InvokeAsync(async () =>
                    {
                        try
                        {
                            if (_webReady && WebView.CoreWebView2?.Profile is { } profile)
                            {
                                await profile.ClearBrowsingDataAsync(
                                    CoreWebView2BrowsingDataKinds.DiskCache |
                                    CoreWebView2BrowsingDataKinds.CacheStorage);
                            }
                        }
                        catch { }
                    }));
                };

                var toysProgress = new InlineProgress<GameDataMigrationProgress>(p =>
                    PostCombinedProgress(gamePlannedBytes, gamePlannedFiles, p));
                var toysRes = await ToysStorageService.CleanAsync(
                    toysItemIds,
                    toRecycleBin: toRecycleBin,
                    clearWebViewCacheAsync: clearWebView,
                    progress: toysProgress,
                    cancellationToken: cts.Token,
                    gameDirectory: gameDirectory);
                totalFreedBytes += toysRes.FreedBytes;
                totalDeletedFiles += toysRes.DeletedFiles;
                finalToysStatus = toysRes.Status;
                anyOk |= toysRes.Ok;
                anyCancelled |= toysRes.Cancelled;
                if (!string.IsNullOrWhiteSpace(toysRes.Warning)) warnings.Add(toysRes.Warning);
                if (!string.IsNullOrWhiteSpace(toysRes.Message)) statusMessages.Add(toysRes.Message);
            }

            if (anyCancelled)
            {
                var cancelSummary = totalDeletedFiles > 0 || totalFreedBytes > 0
                    ? $"已取消清理，取消前共处理 {totalDeletedFiles} 个文件（释放 {GameDataMigrationService.FormatBytes(totalFreedBytes)}）。"
                    : "已取消清理，未删除任何文件。";
                ToysLog.Info("storage", cancelSummary);
                Post(new
                {
                    type = "gameDataCleanupDone",
                    payload = new
                    {
                        ok = false,
                        cancelled = true,
                        message = cancelSummary,
                        freedBytes = totalFreedBytes,
                        deletedFiles = totalDeletedFiles,
                        warning = warnings.Count > 0 ? string.Join("；", warnings.Take(3)) : null,
                        status = finalGameStatus,
                        toysStatus = finalToysStatus
                    }
                });
            }
            else
            {
                PostCombinedProgress(
                    grandTotalBytes,
                    grandTotalFiles,
                    new GameDataMigrationProgress("deleting", "清理完成", 0, 0, 0, 0, 100),
                    isFinal: true);

                var finalMessage = statusMessages.Count == 1
                    ? statusMessages[0]
                    : totalDeletedFiles > 0 || totalFreedBytes > 0
                        ? $"清理完成，共处理 {totalDeletedFiles} 个文件（释放 {GameDataMigrationService.FormatBytes(totalFreedBytes)}）。"
                        : "已尝试清理所选项目。";

                var warningText = warnings.Count > 0 ? string.Join("；", warnings.Take(3)) : null;
                if (anyOk) ToysLog.Info("storage", finalMessage);
                else ToysLog.Warn("storage", finalMessage);
                if (!string.IsNullOrWhiteSpace(warningText)) ToysLog.Warn("storage", warningText);

                Post(new
                {
                    type = "gameDataCleanupDone",
                    payload = new
                    {
                        ok = anyOk,
                        cancelled = false,
                        message = finalMessage,
                        freedBytes = totalFreedBytes,
                        deletedFiles = totalDeletedFiles,
                        warning = warningText,
                        status = finalGameStatus,
                        toysStatus = finalToysStatus
                    }
                });
            }

            _ = PushToysStorageStatusAsync();
            _ = PushGameDataMigrationStatusAsync();
            _ = PushAccountProfilesAsync();
        }
        catch (OperationCanceledException)
        {
            ToysLog.Info("storage", "已取消存储清理。");
            Post(new
            {
                type = "gameDataCleanupDone",
                payload = new
                {
                    ok = false,
                    cancelled = true,
                    message = "已取消清理。",
                    freedBytes = 0L,
                    deletedFiles = 0
                }
            });
            _ = PushToysStorageStatusAsync();
            _ = PushGameDataCleanupStatusAsync();
        }
        catch (Exception ex)
        {
            ToysLog.Error("storage", "清理存储数据异常", ex);
            Post(new
            {
                type = "gameDataCleanupDone",
                payload = new
                {
                    ok = false,
                    cancelled = false,
                    message = $"清理过程发生异常：{ex.Message}",
                    freedBytes = 0L,
                    deletedFiles = 0
                }
            });
        }
        finally
        {
            _gameDataMigrationCts = null;
            _gameDataMigrationBusy = false;
        }
    }

    private void OpenGameBundlesFolder()
    {
        try
        {
            var status = GameDataCleanupService.Inspect(ResolveMigrationGameDirectory());
            var path = status.GameAddressablesBundlesPath;
            if (string.IsNullOrWhiteSpace(path) || !Directory.Exists(path))
            {
                Post(new { type = "toast", message = "游戏目录内的缓存文件夹当前不存在。" });
                return;
            }
            SpeedhackManager.OpenInExplorer(path);
        }
        catch (Exception ex)
        {
            Post(new { type = "toast", message = $"打开目录失败：{ex.Message}" });
        }
    }
}
