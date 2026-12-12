using System.Text.Json;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    // 与其它模块采用相同的分发约定。未知消息留给原有分发器，异常仍由入口统一处理。
    private async Task<bool> HandleReplayMessageAsync(string? type, JsonElement root)
    {
        switch (type)
        {
            case "openReplay":
                await PickAndLoadReplayAsync();
                break;
            case "openRecentReplay":
                if (root.TryGetProperty("token", out var tokenElement) &&
                    tokenElement.GetString() is { Length: > 0 } token &&
                    _replayLibrary.TryGetValue(token, out var replayPath) && File.Exists(replayPath))
                {
                    _replayLogger.LogInformation("打开最近回放：{Path}", replayPath);
                    await LoadReplayAsync(replayPath);
                }
                else
                {
                    _replayLogger.LogWarning("打开最近回放失败：文件不存在或已失效");
                    Post(new { type = "toast", message = "这个回放找不到了（可能已被移动或删除），点「刷新列表」重新扫描。" });
                }
                break;
            case "refreshReplays":
                await SendReplayLibraryAsync(runMaintain: true);
                break;
            case "libraryArchive":
                await RunLibraryOperationAsync(() => _libraryService.Archive(ReadIds(root)));
                break;
            case "libraryArchiveOldest":
                var archiveCount = root.TryGetProperty("count", out var countElement) && countElement.TryGetInt32(out var parsedCount)
                    ? Math.Clamp(parsedCount, 1, ReplayLibraryService.GameSlotCapacity)
                    : 3;
                await RunLibraryOperationAsync(() => _libraryService.ArchiveOldest(archiveCount));
                break;
            case "libraryRestore":
                var allowUnparseable = root.TryGetProperty("allowUnparseable", out var allowElement) && allowElement.GetBoolean();
                await RunLibraryOperationAsync(() => _libraryService.Restore(ReadIds(root), allowUnparseable));
                break;
            case "libraryUpgrade":
                await RunLibraryOperationAsync(() => _libraryService.Upgrade(ReadIds(root)));
                break;
            case "libraryDelete":
                var deleteTarget = (root.TryGetProperty("target", out var targetElement) ? targetElement.GetString() : null) switch
                {
                    "game" => ReplayDeleteTarget.Game,
                    "both" => ReplayDeleteTarget.Both,
                    _ => ReplayDeleteTarget.Library
                };
                await RunLibraryOperationAsync(() => _libraryService.Delete(ReadIds(root), deleteTarget));
                break;
            case "libraryMaintain":
                await RunLibraryOperationAsync(() => _libraryService.Maintain());
                break;
            case "libraryImport":
                await HandleLibraryImportAsync();
                break;
            case "replayDownload":
                await HandleReplayDownloadAsync(root);
                break;
            case "replayDownloadCancel":
                _replayDownloadCts?.Cancel();
                break;
            case "libraryOpenFolder":
                HandleLibraryOpenFolder();
                break;
            case "libraryBrowseRoot":
                HandleLibraryBrowseRoot();
                break;
            case "libraryGetSettings":
                Post(new { type = "librarySettings", payload = BuildLibrarySettingsPayload() });
                break;
            case "librarySaveSettings":
                HandleLibrarySaveSettings(root);
                break;
            case "getFrame":
                if (root.TryGetProperty("index", out var indexElement)) await SendFrameDetailAsync(indexElement.GetInt32());
                break;
            case "export":
                await ExportAsync();
                break;
            case "exportRelics":
                var relicFormat = root.TryGetProperty("format", out var formatElement) ? formatElement.GetString() : "csv";
                await ExportRelicsAsync(relicFormat);
                break;
            case "exportShops":
                await ExportShopsAsync("csv");
                break;
            default:
                return false;
        }
        return true;
    }

    private static List<string> ReadIds(JsonElement root)
    {
        var ids = new List<string>();
        if (root.TryGetProperty("ids", out var element) && element.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in element.EnumerateArray())
            {
                if (item.ValueKind == JsonValueKind.String && item.GetString() is { Length: > 0 } id) ids.Add(id);
            }
        }
        return ids;
    }
}
