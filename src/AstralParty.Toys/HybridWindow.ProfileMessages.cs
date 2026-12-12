using System.Text.Json;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private bool HandleProfileMessage(string? type, JsonElement root)
    {
        switch (type)
        {
            case "gameProfilesGet":
                ObserveTask(PushGameProfilesAsync(), _gameLogger, "刷新游戏档案");
                break;
            case "gameProfileBrowse":
                HandleGameProfileBrowse();
                break;
            case "gameProfileAddPath":
                if (root.TryGetProperty("directory", out var addDirElement) &&
                    addDirElement.GetString() is { Length: > 0 } addDir)
                    HandleGameProfileAddPath(addDir,
                        root.TryGetProperty("activate", out var actEl) && actEl.GetBoolean());
                break;
            case "gameProfileSetActive":
                if (root.TryGetProperty("id", out var setActiveIdEl) &&
                    setActiveIdEl.GetString() is { Length: > 0 } setActiveId)
                    HandleGameProfileSetActive(setActiveId);
                break;
            case "gameProfileUpdate":
                if (root.TryGetProperty("id", out var updIdEl) &&
                    updIdEl.GetString() is { Length: > 0 } updId)
                {
                    var newLabel = root.TryGetProperty("label", out var lblEl) ? lblEl.GetString() : null;
                    var newEdition = root.TryGetProperty("edition", out var edEl) ? edEl.GetString() : null;
                    _gameLibrary.UpdateProfile(updId, newLabel, newEdition);
                    _gameLogger.LogInformation("更新游戏档案：id={Id}, label={Label}, edition={Edition}", updId, newLabel, newEdition);
                    ObserveTask(PushGameProfilesAsync(), _gameLogger, "刷新游戏档案");
                }
                break;
            case "gameProfileRemove":
                if (root.TryGetProperty("id", out var rmIdEl) &&
                    rmIdEl.GetString() is { Length: > 0 } rmId)
                {
                    _gameLibrary.Remove(rmId);
                    _gameLogger.LogInformation("移除游戏档案：id={Id}", rmId);
                    SyncActiveGameToManagers();
                    ObserveTask(PushGameProfilesAsync(), _gameLogger, "刷新游戏档案");
                    ObserveTask(PushModStatusAsync(), _modLogger, "刷新模组状态");
                    ObserveTask(PushSpeedhackStatusAsync(), _modLogger, "刷新变速状态");
                    ObserveTask(SendReplayLibraryAsync(runMaintain: false), _replayLogger, "刷新回放列表");
                }
                break;
            case "gameProfileOpen":
                if (root.TryGetProperty("id", out var openIdEl) &&
                    openIdEl.GetString() is { Length: > 0 } openId)
                    HandleGameProfileOpen(openId);
                break;
            // ---- 游戏多开（账号 profile）：目录 + 加载器 profile 字段 ----
            case "accountProfilesGet":
                ObserveTask(PushAccountProfilesAsync(), _accountLogger, "刷新多开档案");
                break;
            case "accountProfileCreate":
                HandleAccountProfileCreate(
                    root.TryGetProperty("name", out var newAccountEl) ? newAccountEl.GetString() ?? "" : "");
                break;
            case "accountProfileRename":
                if (root.TryGetProperty("name", out var renameAccountEl) &&
                    root.TryGetProperty("newName", out var renameAccountNewEl))
                {
                    HandleAccountProfileRename(renameAccountEl.GetString() ?? "",
                        renameAccountNewEl.GetString() ?? "");
                }
                break;
            case "accountProfileDelete":
                if (root.TryGetProperty("name", out var deleteAccountEl))
                    HandleAccountProfileDelete(deleteAccountEl.GetString() ?? "");
                break;
            case "accountProfileActivate":
                HandleAccountProfileActivate(
                    root.TryGetProperty("name", out var activateAccountEl) ? activateAccountEl.GetString() : null);
                break;
            case "accountProfileOpen":
                HandleAccountProfileOpen(
                    root.TryGetProperty("name", out var openAccountEl) ? openAccountEl.GetString() : null);
                break;
            case "accountProfileLaunch":
                var profileLaunchMode = "steam";
                if (root.TryGetProperty("mode", out var launchModeEl) && launchModeEl.GetString() is { } plm && !string.IsNullOrWhiteSpace(plm))
                {
                    profileLaunchMode = plm;
                }
                else if (root.TryGetProperty("bypassSteam", out var launchAccountBypassEl) &&
                         launchAccountBypassEl.ValueKind == JsonValueKind.True)
                {
                    profileLaunchMode = "bypassSteam";
                }
                HandleAccountProfileLaunch(
                    root.TryGetProperty("name", out var launchAccountEl) ? launchAccountEl.GetString() : null,
                    profileLaunchMode);
                break;
            case "accountProfileSetNote":
                if (root.TryGetProperty("name", out var noteAccountEl))
                    HandleAccountProfileSetNote(noteAccountEl.GetString() ?? "",
                        root.TryGetProperty("note", out var noteEl) ? noteEl.GetString() : null);
                break;
            case "accountProfileSetWindowTitle":
                HandleAccountProfileSetWindowTitle(
                    root.TryGetProperty("enabled", out var windowTitleEl) &&
                    windowTitleEl.ValueKind == JsonValueKind.True);
                break;
            case "gameScanQuick":
                HandleGameScanQuick();
                break;
            case "gameScanDeep":
                HandleGameScanDeep(root.TryGetProperty("drive", out var driveEl) ? driveEl.GetString() : null);
                break;
            case "gameScanCancel":
                _deepScanCts?.Cancel();
                break;
            default:
                return false;
        }
        return true;
    }
}
