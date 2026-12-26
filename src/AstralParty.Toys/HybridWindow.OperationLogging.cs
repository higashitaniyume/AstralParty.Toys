using System.Text;
using System.Text.Json;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private static readonly HashSet<string> SensitiveLogKeys = new(StringComparer.OrdinalIgnoreCase)
    {
        "password", "newPassword", "currentPassword", "oldPassword",
        "token", "accessToken", "refreshToken", "sessionToken", "secret",
        "code", "totpCode", "recoveryCode", "twoFactorCode",
        "cookie", "credential", "credentials", "dataUrl", "base64", "json", "raw", "fields"
    };

    private static readonly string[] SummaryPropertyOrder =
    [
        "id", "name", "newName", "fileName", "skinName", "schemeId", "packageId",
        "version", "targetVersion", "enabled", "mode", "target", "resourceType",
        "action", "slot", "heroId", "skinItemId", "uid", "region", "edition",
        "label", "path", "directory", "drive", "query", "tag", "sort", "page",
        "format", "count", "threads", "allow", "accept", "force", "overwrite",
        "overwriteDll", "allowDowngrade", "restore", "paused", "light", "language",
        "level", "url"
    ];

    private void LogDispatchedOperation(string? type, JsonElement root)
    {
        if (string.IsNullOrWhiteSpace(type))
        {
            _logger.LogTrace("收到空类型前端消息");
            return;
        }
        if (type == "clientError") return;

        var logger = ResolveOperationLogger(type);
        var level = ClassifyOperationLevel(type);
        if (!logger.IsEnabled(level)) return;

        var summary = BuildOperationSummary(root);
        if (summary.Length == 0)
            logger.Log(level, "操作 [{Operation}]", type);
        else
            logger.Log(level, "操作 [{Operation}] {Args}", type, summary);
    }

    private ILogger ResolveOperationLogger(string type)
    {
        if (type.StartsWith("hub", StringComparison.Ordinal)) return _hubLogger;
        if (type.StartsWith("myAccount", StringComparison.Ordinal) || type.StartsWith("accountProfile", StringComparison.Ordinal))
            return _accountLogger;
        if (type.StartsWith("device", StringComparison.Ordinal) || type == "targetSetActive")
            return _mobileLogger;
        if (type.StartsWith("workshop", StringComparison.Ordinal)) return _workshopLogger;
        if (type.StartsWith("skins", StringComparison.Ordinal)
            || type.StartsWith("character", StringComparison.Ordinal)
            || type.StartsWith("audioSkins", StringComparison.Ordinal)
            || type.StartsWith("resourceMods", StringComparison.Ordinal)
            || type.StartsWith("homeBg", StringComparison.Ordinal)
            || type.StartsWith("skinChance", StringComparison.Ordinal)
            || type.StartsWith("background", StringComparison.Ordinal)
            || type.StartsWith("cutin", StringComparison.Ordinal)
            || type is "systemFonts" or "setFontModFamily")
            return _skinsLogger;
        if (type.StartsWith("mod", StringComparison.Ordinal)
            || type.StartsWith("speedhack", StringComparison.Ordinal)
            || type.StartsWith("speedMode", StringComparison.Ordinal)
            || type is "setSteamBypass" or "setLaunchMode" or "launchGame")
            return _modLogger;
        if (type.StartsWith("gameProfile", StringComparison.Ordinal)
            || type.StartsWith("gameScan", StringComparison.Ordinal)
            || type.StartsWith("gameData", StringComparison.Ordinal))
            return _gameLogger;
        if (type.StartsWith("replay", StringComparison.Ordinal)
            || type.StartsWith("library", StringComparison.Ordinal)
            || type is "openReplay" or "openRecentReplay" or "refreshReplays" or "getFrame" or "export" or "exportRelics" or "exportShops")
            return _replayLogger;
        if (type.Contains("Update", StringComparison.OrdinalIgnoreCase)
            || type.Contains("Changelog", StringComparison.OrdinalIgnoreCase)
            || type.StartsWith("appUninstall", StringComparison.Ordinal)
            || type is "getAppVersion" or "copyVersionInfo")
            return _appUpdateLogger;

        return _logger;
    }

    private static LogLevel ClassifyOperationLevel(string type)
    {
        if (type is "windowDrag" or "windowResize" or "windowStateGet" or "hubPollSettlement"
            or "getFrame" or "toysLogsRequest" or "getAppUpdateState" or "bootProgress"
            or "cutinUsmPipeFrame")
            return LogLevel.Trace;

        if (type.EndsWith("Get", StringComparison.Ordinal)
            || type.EndsWith("List", StringComparison.Ordinal)
            || type.EndsWith("Status", StringComparison.Ordinal)
            || type.EndsWith("Detail", StringComparison.Ordinal)
            || type.EndsWith("Info", StringComparison.Ordinal)
            || type.StartsWith("get", StringComparison.Ordinal)
            || type is "ready" or "changelogGet" or "loaderChangelogGet" or "systemFonts"
                or "libraryGetSettings" or "workshopModVersions" or "workshopStickers"
                or "workshopResourceStickers" or "workshopAuthor"
                or "workshopStickerCatalog" or "workshopResourceList" or "workshopResourceDetail"
                or "workshopList" or "workshopDetail" or "modRollbackList" or "modReadConfigFields"
                or "modReadLoaderConfig" or "modSyncSpeedhack" or "speedModeRead" or "modHistoryList"
                or "audioSkinsGetProfiles" or "audioSkinsGetItems" or "skinsGetCards"
                or "skinsGetProfiles" or "skinsDefaultPackInfo" or "devicesRefresh"
                or "deviceCheckEnv" or "deviceScanPackages" or "deviceMods" or "deviceModConfig"
                or "deviceSkins" or "deviceFilePreview" or "myAccountEnter" or "myAccountDiscover"
                or "myAccountRefresh" or "myAccountRecentRefresh" or "myAccountMatchDetail"
                or "hubInit" or "hubLoadSecurity" or "hubRefreshMe" or "hubRefreshLiveAccount"
                or "hubViewProfile" or "hubViewProfileByUid" or "hubInspectProfile" or "hubListRooms"
                or "openLogsFolder" or "openDataRoot" or "libraryOpenFolder"
                or "modOpenModsFolder" or "modOpenModFolder" or "modOpenSdkFolder" or "modOpenLogsFolder"
                or "modOpenConfig" or "modOpenConfigRaw" or "speedhackOpenGameDir"
                or "speedhackEditConfig" or "gameProfileOpen" or "accountProfileOpen"
                or "characterSchemesOpen" or "characterSkinsOpen" or "audioSkinsOpenFolder"
                or "homeBgOpenFolder" or "skinChanceOpenFolder" or "skinsOpenFolder"
                or "resourceModsOpenFolder" or "gameDataMigrationOpenSource"
                or "gameDataMigrationOpenTarget" or "gameDataOpenGameBundles")
            return LogLevel.Debug;

        return LogLevel.Information;
    }

    private static string BuildOperationSummary(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object) return "";
        var sb = new StringBuilder();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        void AppendProp(string name, JsonElement val)
        {
            if (SensitiveLogKeys.Contains(name)) return;
            var formatted = FormatSummaryValue(val);
            if (formatted is null) return;
            if (sb.Length > 0) sb.Append(", ");
            sb.Append(name).Append('=').Append(formatted);
        }

        foreach (var key in SummaryPropertyOrder)
        {
            if (root.TryGetProperty(key, out var val))
            {
                seen.Add(key);
                AppendProp(key, val);
            }
        }

        if (root.TryGetProperty("fileNames", out var fns) && fns.ValueKind == JsonValueKind.Array)
            AppendProp("fileNamesCount", fns);
        if (root.TryGetProperty("ids", out var ids) && ids.ValueKind == JsonValueKind.Array)
            AppendProp("idsCount", ids);
        if (root.TryGetProperty("gameIds", out var gids) && gids.ValueKind == JsonValueKind.Array)
            AppendProp("gameIdsCount", gids);
        if (root.TryGetProperty("itemIds", out var itemIds) && itemIds.ValueKind == JsonValueKind.Array)
            AppendProp("itemIdsCount", itemIds);

        return sb.ToString();
    }

    private static string? FormatSummaryValue(JsonElement val) => val.ValueKind switch
    {
        JsonValueKind.String => TruncateSummary(val.GetString() ?? ""),
        JsonValueKind.Number => val.GetRawText(),
        JsonValueKind.True => "true",
        JsonValueKind.False => "false",
        JsonValueKind.Array => $"[{val.GetArrayLength()} items]",
        _ => null
    };

    private static string TruncateSummary(string value)
    {
        if (value.Length <= 120) return value;
        return value[..117] + "...";
    }

    private void ObserveTask(Task task, ILogger logger, string operation, bool notifyUser = false)
    {
        if (task.IsCompletedSuccessfully) return;
        _ = task.ContinueWith(t =>
        {
            var aggregate = t.Exception?.Flatten();
            if (aggregate is null) return;
            if (aggregate.InnerExceptions.All(ex => ex is OperationCanceledException))
            {
                logger.LogDebug("异步操作已取消 [{Operation}]", operation);
                return;
            }

            var primary = aggregate.InnerExceptions.Count == 1
                ? aggregate.InnerExceptions[0]
                : aggregate;
            logger.LogError(primary, "后台操作异常 [{Operation}]：{Message}", operation, primary.Message);
            if (notifyUser)
                Post(new { type = "error", message = $"{operation}失败：{primary.Message}" });
        }, CancellationToken.None, TaskContinuationOptions.OnlyOnFaulted | TaskContinuationOptions.ExecuteSynchronously, TaskScheduler.Default);
    }

    private void HandleClientError(JsonElement root)
    {
        var kind = ReadOptionalString(root, "kind", 64) ?? "error";
        var message = ReadOptionalString(root, "message", 500) ?? "未知前端错误";
        var source = ReadOptionalString(root, "source", 260) ?? "";
        var page = ReadOptionalString(root, "page", 64) ?? "";
        var stack = ReadOptionalString(root, "stack", 2000) ?? "";
        var line = root.TryGetProperty("line", out var lineEl) && lineEl.TryGetInt32(out var l) ? l : 0;
        var column = root.TryGetProperty("column", out var colEl) && colEl.TryGetInt32(out var c) ? c : 0;

        if (kind == "resourceError")
        {
            _logger.LogWarning(
                "前端资源加载失败 [{Page}] source={Source} message={Message}",
                page, source, message);
            return;
        }

        if (string.IsNullOrWhiteSpace(stack))
        {
            _logger.LogError(
                "前端脚本异常 [{Kind}] page={Page} source={Source}:{Line}:{Column} message={Message}",
                kind, page, source, line, column, message);
        }
        else
        {
            _logger.LogError(
                "前端脚本异常 [{Kind}] page={Page} source={Source}:{Line}:{Column} message={Message}\n{Stack}",
                kind, page, source, line, column, message, stack);
        }
    }

    private static string? ReadOptionalString(JsonElement root, string propertyName, int maxLength)
    {
        if (!root.TryGetProperty(propertyName, out var el) || el.ValueKind != JsonValueKind.String)
            return null;
        var value = el.GetString();
        if (string.IsNullOrEmpty(value)) return null;
        return value.Length <= maxLength ? value : value[..maxLength] + "...";
    }
}
