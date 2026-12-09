using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Windows;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;
using AstralParty.Toys.Models;
using AstralParty.Toys.Services.App;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private async void WebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!e.Source.StartsWith("https://app.aspatoys.hiynet.localhost/", StringComparison.OrdinalIgnoreCase)) return;
        try
        {
            using var document = JsonDocument.Parse(e.WebMessageAsJson);
            // Clone：下面有异步处理器会在 await 之后才读这些字段，using 一结束原文档就废了；
            // 直接传 RootElement 会在「点卸载」这类操作里抛 ObjectDisposedException（System.Text.Json）。
            var root = document.RootElement.Clone();
            var type = root.TryGetProperty("type", out var typeElement) ? typeElement.GetString() : null;
            LogDispatchedOperation(type, root);
            if (await HandleHubMessageAsync(type, root)) return;
            if (await HandleMyAccountMessageAsync(type, root)) return;
            if (type is "launchGame" or "accountProfileLaunch") StopMyAccount("game_running");
            if (type is "gameProfileSetActive" or "gameProfileRemove" or "accountProfileActivate" or "targetSetActive") StopMyAccount("game_changed");
            if (HandleUiThemeMessage(type, root)) return;   // 新界面：深浅色
            if (HandleBackgroundMessage(type, root)) return;   // 新界面：自定义 → 背景
            if (await HandleCutinMessageAsync(type, root)) return;        // 新界面：自定义 → 技能切入生成
            if (HandleFontMessage(type, root)) return;         // 新界面：自定义 → 字体
            if (await HandleContentPatcherMessageAsync(type, root)) return; // 新界面：自定义 → Content Patcher
            if (await HandleMediaToolsMessageAsync(type, root)) return;     // 新界面：设置 → FFmpeg / 媒体工具
            if (await HandleUsmMediaMessageAsync(type, root)) return;       // 新界面：视频/GIF 裁剪转 USM
            if (HandleWindowChromeMessage(type, root)) return;   // 新界面自绘标题栏：拖动 / 最小化 / 最大化 / 关闭
            if (HandleDeviceMessage(type, root)) return;         // 新界面：移动设备（只读检测）
            if (HandleGameDataMigrationMessage(type, root)) return; // 新界面：设置 → C 盘迁移
            if (GameFileOperationBusy
                && type is "modInstall" or "modUninstall" or "modDisableLoader" or "modRestoreLoader"
                    or "modRollbackApply" or "modDownloadUpdate" or "modImportPackage" or "modImport" or "modPickImport" or "modDelete" or "modToggle"
                    or "modToggleBatch" or "modDeleteBatch"
                    or "modProfileApply" or "modProfileImportPackage" or "modProfileExportPackage" or "modHistoryRollback"
                    or "accountProfileActivate" or "accountProfileLaunch" or "accountProfileRename"
                    or "accountProfileDelete" or "accountProfileSetWindowTitle"
                    or "speedhackInstall" or "speedhackUninstall" or "workshopInstall" or "appUninstall"
                    or "skinChancePickImage" or "skinChanceSetStage" or "skinChanceResetStage"
                    or "skinChanceSaveRaw" or "skinChanceSetRoot" or "skinChanceToggle")
            {
                if (type is "modDisableLoader" or "modRestoreLoader") Post(new { type = "modRecoveryDone" });
                throw new InvalidOperationException("游戏文件操作正在进行（安装 / 更新 / 导入），请等待完成后再修改。");
            }
            if (_cardAnimationConversion != null && type is "skinsDelete" or "skinsImportZip" or "skinsDownloadDefault" or "skinsImportLegacyZip" or "skinsCropSave" or "skinsExportZip" or "skinsExportConfirmed")
                throw new InvalidOperationException("请先等待或取消当前动态卡面转换，再修改或导出皮肤方案。");
            switch (type)
            {
                case "clientError":
                    HandleClientError(root);
                    break;
                case "ready":
                    _webReady = true;
                    // 版本来自程序集，先发送，不能排在游戏目录扫描之后。
                    PostAppVersion();
                    StartupDetail.Text = "读取游戏档案，首次使用时检测 Steam 游戏目录";
                    try
                    {
                        // 目录提供者必须延迟调用：已有档案时不扫描 Steam。
                        // 扫描和迁移放到后台；初始化完成前保留加载层，避免操作与迁移同时写状态。
                        await Task.Run(() => _gameLibrary.SeedFromLegacyIfEmpty(() => new[]
                            {
                                _modManager.GetStoredGameDirectory(),
                                _speedhackManager.GetStoredGameDirectory()
                            }.Concat(SpeedhackManager.EnumerateGameDirectories())));
                        SyncActiveGameToManagers();
                        await Task.Run(PrepareGameSpeedForLaunch);
                        ObserveTask(PostAppVersionAsync(), _appUpdateLogger, "刷新版本信息");   // 带上当前游戏目录里已装的加载器版本，异步补齐「关于」详情
                        Post(new { type = "homeData", payload = _homeDataService.GetHomeData() });
                        ObserveTask(PostSteamBypassSyncAsync(), _modLogger, "同步启动方式");
                        ObserveTask(PushGameProfilesAsync(), _gameLogger, "刷新游戏档案");
                        ObserveTask(PushModProfilesAsync(), _modLogger, "刷新模组方案");   // 概览页的「模组方案」下拉要能直接用
                        EnsureHubInitialized();
                        if (GetActiveTargetKind() is not null) PostTargetChanged();
                    }
                    finally
                    {
                        StartupOverlay.Visibility = Visibility.Collapsed;
                    }
                    await SendReplayLibraryAsync(runMaintain: true);
                    Post(new { type = "librarySettings", payload = BuildLibrarySettingsPayload() });
                    ScheduleStartupUpdateCheck();
                    ScheduleStartupLoaderUpdateCheck();
                    var startupArgs = Environment.GetCommandLineArgs().Skip(1).ToList();
                    if (_pendingForwardedArgs.Count > 0)
                    {
                        startupArgs.AddRange(_pendingForwardedArgs);
                        _pendingForwardedArgs.Clear();
                    }
                    await ProcessCommandLineArgumentsAsync(startupArgs);
                    break;
                case "getHomeData":
                    Post(new { type = "homeData", payload = _homeDataService.GetHomeData() });
                    ObserveTask(PostSteamBypassSyncAsync(), _modLogger, "同步启动方式");
                    break;
                case "getAppVersion":
                    ObserveTask(PostAppVersionAsync(), _appUpdateLogger, "刷新版本信息");
                    break;
                case "copyVersionInfo":
                    ObserveTask(CopyVersionInfoAsync(), _appUpdateLogger, "复制版本信息", notifyUser: true);
                    break;
                case "changelogGet":
                    ObserveTask(PostChangelogAsync(), _appUpdateLogger, "读取更新日志");
                    break;
                case "loaderChangelogGet":
                    ObserveTask(PostLoaderChangelogAsync(root.TryGetProperty("fresh", out var freshEl) && freshEl.ValueKind == JsonValueKind.True), _appUpdateLogger, "读取加载器更新日志");
                    break;
                case "openChangelogModal":
                    var requestedTab = root.TryGetProperty("tab", out var tabEl) ? tabEl.GetString() ?? "app" : "app";
                    ObserveTask(PushChangelogModalAsync("manual", requestedTab, isAutoPopup: false, preferRemote: false), _appUpdateLogger, "打开更新日志弹窗");
                    break;
                case "markChangelogSeen":
                    HandleMarkChangelogSeen();
                    break;
                case "setAutoChangelogPopup":
                    var popupEnabled = root.TryGetProperty("enabled", out var popupEnabledEl) && popupEnabledEl.ValueKind == JsonValueKind.True;
                    HandleSetAutoChangelogPopup(popupEnabled);
                    break;
                case "getAppUpdateState":
                    PostUpdateState(_currentUpdateStatus);
                    break;
                case "checkAppUpdate":
                    ObserveTask(CheckAppUpdateAsync(userInitiated: true), _appUpdateLogger, "检查客户端更新", notifyUser: true);
                    break;
                case "startAppUpdateDownload":
                    ObserveTask(StartAppUpdateDownloadAsync(), _appUpdateLogger, "下载客户端更新", notifyUser: true);
                    break;
                case "cancelAppUpdateDownload":
                    CancelAppUpdateDownload();
                    break;
                case "applyAppUpdate":
                    ObserveTask(ApplyAppUpdateAsync(silent: true), _appUpdateLogger, "应用客户端更新", notifyUser: true);
                    break;
                case "setAppUpdateSwitchToInstaller":
                    SetAppUpdateSwitchToInstaller(root.TryGetProperty("enabled", out var switchElement) && switchElement.ValueKind == JsonValueKind.True);
                    break;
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
                    await RunLibraryOperationAsync(() => ArchiveOldest(archiveCount));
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
                case "openDataRoot":
                    try
                    {
                        Directory.CreateDirectory(ToysPaths.Root);
                        SpeedhackManager.OpenInExplorer(ToysPaths.Root);
                    }
                    catch (Exception ex)
                    {
                        Post(new { type = "toast", message = $"打开数据文件夹失败：{ex.Message}" });
                    }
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
                case "openLogsFolder":
                    ToysLog.OpenFolder();
                    break;
                case "setLoggingLevel":
                    HandleLoggingLevelChange(root);
                    break;
                case "setLoggingSettings":
                    HandleLoggingSettingsSave(root);
                    break;
                case "setLanguage":
                    if (root.TryGetProperty("language", out var langProp))
                    {
                        var targetLang = langProp.GetString();
                        var normLang = AppLanguage.Normalize(targetLang);
                        var curSettings = _libraryService.Settings;
                        _libraryService.SaveSettings(new ReplayLibrarySettings
                        {
                            AutoMaintain = curSettings.AutoMaintain,
                            KeepInGame = curSettings.KeepInGame,
                            Language = normLang,
                            WorkshopUrl = curSettings.WorkshopUrl,
                            AutoCheckUpdates = curSettings.AutoCheckUpdates,
                            AutoDownloadUpdates = curSettings.AutoDownloadUpdates,
                            AutoInstallUpdates = curSettings.AutoInstallUpdates,
                            AutoChangelogPopup = curSettings.AutoChangelogPopup,
                            GitHubMirrorType = curSettings.GitHubMirrorType,
                            CustomGitHubMirrorUrl = curSettings.CustomGitHubMirrorUrl
                        });
                        _analyzer?.Reload(normLang);
                        Post(new { type = "librarySettings", payload = BuildLibrarySettingsPayload() });
                    }
                    break;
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
                case "openBrowser":
                    if (root.TryGetProperty("url", out var urlElement) &&
                        urlElement.GetString() is { Length: > 0 } targetUrl)
                    {
                        TryOpenExternal(targetUrl);
                    }
                    break;
                case "launchGame":
                    // 首页「启动游戏」下面那组单选框决定走哪条路（默认：从 Steam 启动）
                    var launchMode = "steam";
                    if (root.TryGetProperty("mode", out var modeElement) && modeElement.GetString() is { } m && !string.IsNullOrWhiteSpace(m))
                    {
                        launchMode = m;
                    }
                    else if (root.TryGetProperty("bypassSteam", out var bypassSteamElement) && bypassSteamElement.GetBoolean())
                    {
                        launchMode = "bypassSteam";
                    }
                    HandleLaunchGame(launchMode);
                    break;
                case "setLaunchMode":
                    if (root.TryGetProperty("mode", out var setModeElement) && setModeElement.GetString() is { } setMode)
                    {
                        HandleSetLaunchMode(setMode);
                    }
                    break;
                case "setSteamBypass":
                    // 首页「绕过 Steam 启动」单选框 —— 与「加载器设置」里的同名开关是同一个配置
                    if (root.TryGetProperty("enabled", out var steamBypassElement))
                    {
                        HandleSetSteamBypass(steamBypassElement.GetBoolean());
                    }
                    break;
                case "speedhackStatus":
                    ObserveTask(PushSpeedhackStatusAsync(), _modLogger, "刷新变速状态");
                    break;
                case "speedhackDetect":
                    HandleSpeedhackDetect();
                    break;
                case "speedhackBrowse":
                    HandleSpeedhackBrowse();
                    break;
                case "speedhackInstall":
                    var overwriteDll = root.TryGetProperty("overwriteDll", out var overwriteElement) &&
                                       overwriteElement.GetBoolean();
                    HandleSpeedhackInstall(overwriteDll);
                    break;
                case "speedhackUninstall":
                    var force = root.TryGetProperty("force", out var forceElement) && forceElement.GetBoolean();
                    HandleSpeedhackUninstall(force);
                    break;
                case "speedhackSaveConfig":
                    if (root.TryGetProperty("config", out var configElement))
                    {
                        var afterSave = root.TryGetProperty("afterSave", out var afterSaveElement)
                            ? afterSaveElement.GetString() : null;
                        var saveOverwrite = root.TryGetProperty("overwriteDll", out var saveOverwriteElement) &&
                                            saveOverwriteElement.GetBoolean();
                        HandleSpeedhackSaveConfig(configElement.GetRawText(), afterSave, saveOverwrite);
                    }
                    break;
                case "speedhackResetConfig":
                    HandleSpeedhackResetConfig();
                    break;
                case "speedhackPushConfig":
                    HandleSpeedhackPushConfig();
                    break;
                case "speedhackEditConfig":
                    HandleSpeedhackEditConfig();
                    break;
                case "speedhackOpenGameDir":
                    HandleSpeedhackOpenGameDir();
                    break;
                case "modStatus":
                    ObserveTask(PushModStatusAsync(), _modLogger, "刷新模组状态");
                    break;
                case "workshopModVersions":
                    ObserveTask(PushWorkshopModVersionsAsync(), _workshopLogger, "刷新工坊版本");
                    break;
                case "modRollbackList":
                    HandleModRollbackList();
                    break;
                case "modRollbackApply":
                    if (root.TryGetProperty("version", out var rollbackVersionElement)
                        && rollbackVersionElement.GetString() is { Length: > 0 } rollbackVersion)
                    {
                        HandleModRollbackApply(rollbackVersion);
                    }
                    break;
                case "toysLogsRequest":
                    HandleToysLogsRequest();
                    break;
                case "modInstall":
                    var modOverwrite = root.TryGetProperty("overwriteDll", out var modOverwriteElement) &&
                                       modOverwriteElement.GetBoolean();
                    var modAllowDowngrade = root.TryGetProperty("allowDowngrade", out var modDowngradeElement) &&
                                            modDowngradeElement.GetBoolean();
                    HandleModInstall(modOverwrite, modAllowDowngrade);
                    break;
                case "modDisableLoader":
                    await HandleLoaderRecoveryAsync(false);
                    break;
                case "modRestoreLoader":
                    var restoreMirrorType = root.TryGetProperty("mirrorType", out var rmt) ? rmt.GetString() : null;
                    var restoreCustomUrl = root.TryGetProperty("customMirrorUrl", out var rcu) ? rcu.GetString() : null;
                    await HandleLoaderRecoveryAsync(true, restoreMirrorType, restoreCustomUrl);
                    break;
                case "modUninstall":
                    var modForce = root.TryGetProperty("force", out var modForceElement) && modForceElement.GetBoolean();
                    HandleModUninstall(modForce);
                    break;
                case "modDetect":
                    HandleModDetect();
                    break;
                case "modBrowse":
                    HandleModBrowse();
                    break;
                case "modOpenModsFolder":
                    HandleModOpenFolder(ModManager.ModsFolderName);
                    break;
                case "modOpenSdkFolder":
                    HandleModOpenFolder(ModManager.SdkFolderName);
                    break;
                case "modOpenLogsFolder":
                    HandleModOpenFolder(ModManager.LogsFolderName);
                    break;
                case "modLogExportPreview":
                    ObserveTask(HandleModLogExportPreviewAsync(), _modLogger, "读取可导出日志信息");
                    break;
                case "modLogExport":
                    ObserveTask(HandleModLogExportAsync(root), _modLogger, "导出模组与游戏日志", notifyUser: true);
                    break;
                case "modImport":
                    if (root.TryGetProperty("path", out var modPathElement) &&
                        modPathElement.GetString() is { Length: > 0 } modPath)
                    {
                        HandleModImport(modPath);
                    }
                    break;
                case "modPickPackageFile":
                    HandleModPickPackageFile();
                    break;
                case "modImportPackage":
                    var importOverwrite = root.TryGetProperty("overwriteDll", out var importOverwriteElement) && importOverwriteElement.GetBoolean();
                    var importDowngrade = root.TryGetProperty("allowDowngrade", out var importDowngradeElement) && importDowngradeElement.GetBoolean();
                    var importPath = root.TryGetProperty("path", out var importPathElement) ? importPathElement.GetString() ?? "" : "";
                    ObserveTask(HandleModImportPackageAsync(importPath, importOverwrite, importDowngrade), _modLogger, "导入加载器发布包", notifyUser: true);
                    break;
                case "modPickImport":
                    HandleModPickImport();
                    break;
                case "modImportConfirmAnswer":
                    // 降级确认弹窗的回答：只有用户点「仍然导入」才按 allowDowngrade 真正落盘
                    HandleModImportConfirmAnswer(
                        root.TryGetProperty("allow", out var modImportAllowElement)
                        && modImportAllowElement.ValueKind == JsonValueKind.True);
                    break;
                case "modDelete":
                    if (root.TryGetProperty("fileName", out var modDeleteElement) &&
                        modDeleteElement.GetString() is { Length: > 0 } modFileName)
                    {
                        HandleModDelete(modFileName);
                    }
                    break;
                case "modToggle":
                    if (root.TryGetProperty("fileName", out var modToggleElement) &&
                        modToggleElement.GetString() is { Length: > 0 } modToggleName &&
                        root.TryGetProperty("enabled", out var modToggleEnabled))
                    {
                        HandleModToggle(modToggleName, modToggleEnabled.GetBoolean());
                    }
                    break;
                case "modToggleBatch":
                    if (root.TryGetProperty("fileNames", out var modToggleBatchElement) &&
                        modToggleBatchElement.ValueKind == JsonValueKind.Array &&
                        root.TryGetProperty("enabled", out var modToggleBatchEnabled))
                    {
                        HandleModToggleBatch(
                            modToggleBatchElement.Deserialize<List<string>>(WebReadOptions) ?? new List<string>(),
                            modToggleBatchEnabled.GetBoolean());
                    }
                    break;
                case "modDeleteBatch":
                    if (root.TryGetProperty("fileNames", out var modDeleteBatchElement) &&
                        modDeleteBatchElement.ValueKind == JsonValueKind.Array)
                    {
                        HandleModDeleteBatch(
                            modDeleteBatchElement.Deserialize<List<string>>(WebReadOptions) ?? new List<string>());
                    }
                    break;
                case "modOpenConfig":
                    if (root.TryGetProperty("fileName", out var modConfigElement) &&
                        modConfigElement.GetString() is { Length: > 0 } modConfigName)
                    {
                        HandleModOpenConfig(modConfigName);
                    }
                    break;
                case "modOpenConfigRaw":
                    if (root.TryGetProperty("fileName", out var modConfigRawElement) &&
                        modConfigRawElement.GetString() is { Length: > 0 } modConfigRawName)
                    {
                        HandleModOpenConfigRaw(modConfigRawName);
                    }
                    break;
                case "modReadConfigFields":
                    if (root.TryGetProperty("fileName", out var modCfgFieldsElement) &&
                        modCfgFieldsElement.GetString() is { Length: > 0 } modCfgFieldsName)
                    {
                        Post(new { type = "modConfigFields", payload = new { fileName = modCfgFieldsName, fields = _modManager.ReadModConfigFields(RequireModGameDirectory(), modCfgFieldsName, _libraryService.Settings.Language) } });
                    }
                    break;
                case "modSaveConfigFields":
                    if (root.TryGetProperty("fileName", out var modCfgSaveElement) &&
                        modCfgSaveElement.GetString() is { Length: > 0 } modCfgSaveName &&
                        root.TryGetProperty("fields", out var modCfgSaveFields) &&
                        modCfgSaveFields.ValueKind == System.Text.Json.JsonValueKind.Array)
                    {
                        try
                        {
                            var fields = modCfgSaveFields.Deserialize<List<ModConfigField>>(WebReadOptions) ?? new();
                            _modManager.SaveModConfigFields(RequireModGameDirectory(), modCfgSaveName, fields);
                            _modLogger.LogInformation("保存模组配置：fileName={FileName}, fields={Count}", modCfgSaveName, fields.Count);
                            Post(new { type = "toast", message = $"已保存配置：{modCfgSaveName}" });
                        }
                        catch (Exception ex)
                        {
                            _modLogger.LogError(ex, "保存模组配置失败：fileName={FileName}", modCfgSaveName);
                            Post(new { type = "toast", message = $"保存配置失败：{ex.Message}" });
                        }
                    }
                    break;
                case "modReadLoaderConfig":
                    Post(new
                    {
                        type = "modLoaderConfig",
                        payload = new
                        {
                            config = _modManager.ReadLoaderConfig(RequireModGameDirectory()),
                            bootOverlay = _modManager.ReadBootOverlayConfig(RequireModGameDirectory()),
                            bootOverlayPath = _modManager.BootOverlayConfigPath(RequireModGameDirectory())
                        }
                    });
                    break;
                case "modSyncSpeedhack":
                    PushGameSpeedSync(_modManager.GetStatus());
                    break;
                case "speedModeRead":
                case "speedModeSave":
                    await HandleSpeedModeMessageAsync(root, save: type == "speedModeSave");
                    break;
                case "modSaveSpeedhack":
                    HandleGameSpeedSave(root);
                    break;
                case "modSaveLoaderConfig":
                    if (root.TryGetProperty("config", out var modLoaderCfgElement))
                    {
                        try
                        {
                            var loaderDirectory = RequireModGameDirectory();
                            var config = modLoaderCfgElement.Deserialize<LoaderConfig>(WebReadOptions) ?? new LoaderConfig();
                            // 加载界面配置与门开关是两份文件（boot-overlay.json / doorstop_config.json），
                            // 同一个「保存」按钮一起提交，但各写各的：界面参数不该混进原生层的白名单字典。
                            BootOverlayConfig? bootOverlay = null;
                            if (root.TryGetProperty("bootOverlay", out var bootOverlayElement) &&
                                bootOverlayElement.ValueKind == System.Text.Json.JsonValueKind.Object)
                            {
                                bootOverlay = bootOverlayElement.Deserialize<BootOverlayConfig>(WebReadOptions);
                            }

                            using var loaderOp = CreateRollbackJournal().Begin(
                                "loaderConfigSave", "保存加载器设置", loaderDirectory,
                                includeMods: false, includeLoader: true, includeProfiles: false,
                                preserveAccountFields: true);
                            _modManager.SaveLoaderConfig(loaderDirectory, config);
                            if (bootOverlay != null) _modManager.SaveBootOverlayConfig(loaderDirectory, bootOverlay);
                            loaderOp.Commit();
                            _modLogger.LogInformation("保存加载器设置完成：gameDir={GameDir}, bootOverlay={HasOverlay}",
                                loaderDirectory, bootOverlay != null);
                            Post(new { type = "toast", message = "已保存加载器设置（加载界面外观立即生效，其余重启游戏生效）" });
                            // 加载器设置里的「Steam 绕过」与首页的「绕过 Steam 启动」是同一个配置：改完回推给首页
                            Post(new { type = "steamBypassSync", payload = new { enabled = ModManager.IsSteamBypassActive(config) } });
                        }
                        catch (Exception ex)
                        {
                            _modLogger.LogError(ex, "保存加载器设置失败：{Message}", ex.Message);
                            Post(new { type = "toast", message = $"保存加载器设置失败：{ex.Message}" });
                        }
                    }
                    break;
                case "modProfilesGet":
                    ObserveTask(PushModProfilesAsync(), _modLogger, "刷新模组方案");
                    break;
                case "modProfileCapture":
                    HandleModProfileCapture(root);
                    break;
                case "modProfileUpdate":
                    HandleModProfileUpdate(root);
                    break;
                case "modProfileRename":
                    HandleModProfileRename(root);
                    break;
                case "modProfileDelete":
                    HandleModProfileDelete(root);
                    break;
                case "modProfileSetNote":
                    HandleModProfileSetNote(root);
                    break;
                case "modProfileClearActive":
                    HandleModProfileClearActive();
                    break;
                case "modProfilePlan":
                    HandleModProfilePlan(root);
                    break;
                case "modProfileApply":
                    HandleModProfileApply(root);
                    break;
                case "modProfileExportPackage":
                    HandleModProfileExportPackage(root);
                    break;
                case "modProfilePickPackage":
                    HandleModProfilePickPackage();
                    break;
                case "modProfileImportPackage":
                    HandleModProfileImportPackage(root);
                    break;
                case "modHistoryList":
                    HandleModHistoryList();
                    break;
                case "modHistoryRollback":
                    HandleModHistoryRollback(root);
                    break;
                case "workshopList":
                    await HandleWorkshopListAsync(root);
                    break;
                case "workshopConsent":
                    HandleWorkshopConsent(root.TryGetProperty("accept", out var workshopConsentAccept)
                                          && workshopConsentAccept.GetBoolean());
                    break;
                case "workshopDetail":
                    if (root.TryGetProperty("id", out var workshopDetailId) &&
                        workshopDetailId.GetString() is { Length: > 0 } workshopDetailValue)
                        await HandleWorkshopDetailAsync(workshopDetailValue);
                    break;
                case "workshopInstall":
                    if (root.TryGetProperty("id", out var workshopInstallId) &&
                        workshopInstallId.GetString() is { Length: > 0 } workshopInstallValue)
                    {
                        var workshopVersion = root.TryGetProperty("version", out var workshopVersionElement)
                            ? workshopVersionElement.GetString()
                            : null;
                        ObserveTask(HandleWorkshopInstallAsync(workshopInstallValue, workshopVersion), _workshopLogger, "安装工坊模组", notifyUser: true);
                    }
                    break;
                case "workshopCancelDownload":
                    CancelWorkshopDownload();
                    break;
                case "workshopStickers":
                    await HandleWorkshopStickersAsync(root);
                    break;
                case "workshopStickerCatalog":
                    await HandleWorkshopStickerCatalogAsync();
                    break;
                case "workshopStickerToggle":
                    await HandleWorkshopStickerToggleAsync(root);
                    break;
                case "workshopResourceStickers":
                    await HandleWorkshopResourceStickersAsync(root);
                    break;
                case "workshopResourceStickerToggle":
                    await HandleWorkshopResourceStickerToggleAsync(root);
                    break;
                case "workshopAuthor":
                    if (root.TryGetProperty("slug", out var workshopAuthorSlug) &&
                        workshopAuthorSlug.GetString() is { Length: > 0 } authorSlugValue)
                        await HandleWorkshopAuthorAsync(authorSlugValue);
                    break;
                case "workshopPostComment":
                    await HandleWorkshopPostCommentAsync(root);
                    break;
                case "workshopInstallConfirmAnswer":
                    HandleWorkshopInstallConfirmAnswer(
                        root.TryGetProperty("accept", out var workshopAccept) && workshopAccept.GetBoolean());
                    break;
                case "workshopResourceList":
                    await HandleWorkshopResourceListAsync(root);
                    break;
                case "workshopResourceDetail":
                    if (root.TryGetProperty("id", out var resDetailId) &&
                        resDetailId.GetString() is { Length: > 0 } resDetailValue)
                        await HandleWorkshopResourceDetailAsync(resDetailValue);
                    break;
                case "workshopResourceInstall":
                    if (root.TryGetProperty("id", out var resInstallId) &&
                        resInstallId.GetString() is { Length: > 0 } resInstallValue)
                    {
                        var resVersion = root.TryGetProperty("version", out var resVersionEl)
                            ? resVersionEl.GetString()
                            : null;
                        ObserveTask(HandleWorkshopResourceInstallAsync(resInstallValue, resVersion), _workshopLogger, "安装工坊资源", notifyUser: true);
                    }
                    break;
                case "workshopSetDownloadThreads":
                    if (root.TryGetProperty("threads", out var threadsEl) && threadsEl.TryGetInt32(out var threadsVal))
                    {
                        var cur = _libraryService.Settings;
                        _libraryService.SaveSettings(new Services.Replay.ReplayLibrarySettings
                        {
                            LibraryRoot = cur.LibraryRoot,
                            AutoMaintain = cur.AutoMaintain,
                            KeepInGame = cur.KeepInGame,
                            Language = cur.Language,
                            WorkshopUrl = cur.WorkshopUrl,
                            WorkshopConsentVersion = cur.WorkshopConsentVersion,
                            WorkshopConsentAt = cur.WorkshopConsentAt,
                            WorkshopDownloadThreads = Math.Clamp(threadsVal, 1, 16),
                            AutoCheckUpdates = cur.AutoCheckUpdates,
                            AutoDownloadUpdates = cur.AutoDownloadUpdates,
                            AutoInstallUpdates = cur.AutoInstallUpdates,
                            AutoChangelogPopup = cur.AutoChangelogPopup,
                            GitHubMirrorType = cur.GitHubMirrorType,
                            CustomGitHubMirrorUrl = cur.CustomGitHubMirrorUrl
                        });
                        Post(new { type = "librarySettings", payload = BuildLibrarySettingsPayload() });
                    }
                    break;
                case "modCheckUpdate":
                    var checkMirrorType = root.TryGetProperty("mirrorType", out var cmt) ? cmt.GetString() : null;
                    var checkCustomUrl = root.TryGetProperty("customMirrorUrl", out var ccu) ? ccu.GetString() : null;
                    ObserveTask(HandleModCheckUpdateAsync(checkMirrorType, checkCustomUrl), _modLogger, "检查加载器更新", notifyUser: true);
                    break;
                case "modDownloadUpdate":
                    var updateOverwrite = root.TryGetProperty("overwriteDll", out var updateOverwriteElement) &&
                                          updateOverwriteElement.GetBoolean();
                    var updateAllowDowngrade = root.TryGetProperty("allowDowngrade", out var updateDowngradeElement) &&
                                               updateDowngradeElement.GetBoolean();
                    var dlMirrorType = root.TryGetProperty("mirrorType", out var dmt) ? dmt.GetString() : null;
                    var dlCustomUrl = root.TryGetProperty("customMirrorUrl", out var dcu) ? dcu.GetString() : null;
                    ObserveTask(HandleModDownloadUpdateAsync(updateOverwrite, updateAllowDowngrade, dlMirrorType, dlCustomUrl), _modLogger, "更新加载器", notifyUser: true);
                    break;
                case "characterSchemesCreate":
                case "characterSchemesSave":
                case "characterSchemesUpdateMetadata":
                case "characterSchemesActive":
                case "characterSchemesDelete":
                case "characterSchemesRemoveRule":
                case "characterSchemesOpen":
                case "characterSchemesImportPackage":
                case "characterSchemesImport":
                case "characterSchemesExport":
                    HandleCharacterSchemes(root);
                    break;
                case "characterCropSave":
                    SaveCharacterCrop(root);
                    break;
                case "characterCropCancel":
                {
                    string? cancelToken = root.TryGetProperty("token", out var cancelEl) ? cancelEl.GetString() : null;
                    if (_characterCrop?.Token == cancelToken) _characterCrop = null;
                    if (_pendingCpCharacterCrop?.Token == cancelToken) _pendingCpCharacterCrop = null;
                    break;
                }
                case "characterExportsGet":
                case "characterExportCancel":
                case "characterExportDismiss":
                case "characterSkinsGif":
                case "characterSkinsGet":
                case "characterSkinsCreate":
                case "characterSkinsActive":
                case "characterSkinsDelete":
                case "characterSkinsSave":
                case "characterSkinsOpen":
                case "characterSkinsImport":
                case "characterSkinsImportLegacy":
                case "characterSkinsExport":
                case "characterSkinsImage":
                case "characterSkinsFrames":
                case "characterSkinsFrame":
                case "characterSkinsClearAction":
                case "characterSkinsInstall":
                    HandleCharacterSkins(root);
                    break;
                case "audioSkinsGetProfiles":
                case "audioSkinsSetActive":
                case "audioSkinsCreate":
                case "audioSkinsDuplicate":
                case "audioSkinsDelete":
                case "audioSkinsUpdateMeta":
                case "audioSkinsOpenFolder":
                case "audioSkinsGetItems":
                case "audioSkinsPickAndReplace":
                case "audioSkinsRevertAudio":
                case "audioSkinsSetMute":
                case "audioSkinsSetVolume":
                case "audioSkinsExportZip":
                case "audioSkinsImportZip":
                case "audioSkinsImportOriginalZip":
                case "audioSkinsExtractGameAudio":
                case "audioSkinsExportOriginalZip":
                case "audioSkinsExportSingleOriginal":
                case "audioSkinsBatchPick":
                case "audioSkinsBatchApply":
                case "audioSkinsBatchCancel":
                    HandleAudioSkinMessage(type, root);
                    break;
                // 自定义 → 主页背景（第三方模组 HomeBackgroundMod）
                case "homeBgGetStatus":
                case "homeBgPickMedia":
                case "homeBgConfirmImageReplace":
                case "homeBgPickImage":
                case "homeBgPickVideo":
                case "homeBgSetHideTheme":
                case "homeBgRestore":
                case "homeBgOpenFolder":
                case "homeBgExport":
                    HandleHomeBackgroundMessage(type, root);
                    break;
                // 自定义 → 战损立绘（第三方模组 SkinChanceMod，从市场安装）
                case "skinChanceGet":
                case "skinChanceDetail":
                case "skinChancePickImage":
                case "skinChanceSetStage":
                case "skinChanceResetStage":
                case "skinChanceSaveRaw":
                case "skinChanceSetRoot":
                case "skinChanceToggle":
                case "skinChanceOpenFolder":
                case "skinChanceCheckUpdate":
                    HandleSkinChanceMessage(type, root);
                    break;
                case "skinsGetProfiles":
                    PushSkinProfiles();
                    break;
                case "skinsSetActive":
                    if (root.TryGetProperty("name", out var sActiveElem) && sActiveElem.GetString() is { Length: > 0 } targetSkin)
                    {
                        try
                        {
                            var gDir = RequireModGameDirectory();
                            _skinManager.SetActiveSkin(gDir, targetSkin);
                            _skinsLogger.LogInformation("切换卡面皮肤方案：{Skin}", targetSkin);
                            Post(new { type = "toast", message = $"已选择卡面方案：{(targetSkin == SkinManager.GameDefault ? "游戏默认" : targetSkin)}，完全退出并重启游戏后生效。" });
                            PushSkinProfiles();
                        }
                        catch (Exception ex)
                        {
                            _skinsLogger.LogError(ex, "切换卡面皮肤方案失败：{Skin}", targetSkin);
                            Post(new { type = "toast", message = $"切换方案失败：{ex.Message}" });
                        }
                    }
                    break;
                case "skinsDownloadDefault":
                    await DownloadDefaultSkinsAsync(root.TryGetProperty("overwrite", out var skinOverwrite) && skinOverwrite.GetBoolean());
                    break;
                case "skinsDefaultPackInfo":
                    await PushDefaultSkinPackPlanAsync();
                    break;
                case "skinsCancelDefaultPack":
                    // 取消随时可用（包括动态卡面转换进行中）：下载写的是临时文件，取消不会动游戏目录。
                    _skinDownloadCancel?.Cancel();
                    break;
                case "skinsExportZip":
                    HandleExportSkin(root, false);
                    break;
                case "skinsExportConfirmed":
                    HandleExportSkin(root, true);
                    break;
                case "skinsImportLegacyZip":
                    HandleLegacyCardSkinImport();
                    break;
                case "skinsImportZip":
                    HandleSkinImportZip();
                    break;
                case "resourceModsStatus":
                    await PushResourceModStatusAsync();
                    break;
                case "resourceModsImport":
                    HandleResourceModImport();
                    break;
                case "resourceModsApply":
                    HandleResourceModApply();
                    break;
                case "resourceModsRestore":
                    HandleResourceModRestore();
                    break;
                case "resourceModsToggle":
                    HandleResourceModToggle(root);
                    break;
                case "resourceModsDelete":
                    HandleResourceModDelete(root);
                    break;
                case "resourceModsOpenFolder":
                    HandleResourceModOpenFolder();
                    break;
                case "resourceModsPause":
                    HandleResourceModPause(root);
                    break;
                case "resourceModsCancel":
                    HandleResourceModCancel();
                    break;
                case "resourceModsGetMeta":
                    HandleResourceModGetMeta(root);
                    break;
                case "resourceModsSaveMeta":
                    HandleResourceModSaveMeta(root);
                    break;
                case "resourceModsExport":
                    HandleResourceModExport(root);
                    break;
                case "skinsOverviewInspect":
                    HandleSkinsOverviewInspect(root, e.AdditionalObjects);
                    break;
                case "skinsOverviewImport":
                    HandleSkinsOverviewImport(root);
                    break;
                case "skinsExportDefaults":
                    HandleSkinsExportDefaults(root);
                    break;
                case "skinsDuplicate":
                    HandleSkinDuplicate(root);
                    break;
                case "skinsUpdateMeta":
                    if (root.TryGetProperty("name", out var sMetaElem) && sMetaElem.GetString() is { Length: > 0 } metaSkin)
                    {
                        try
                        {
                            _skinManager.UpdateProfileMetadata(
                                RequireModGameDirectory(),
                                metaSkin,
                                root.TryGetProperty("displayName", out var sMetaDisplay) ? sMetaDisplay.GetString() ?? "" : "",
                                root.TryGetProperty("author", out var sMetaAuthor) ? sMetaAuthor.GetString() ?? "" : "",
                                root.TryGetProperty("description", out var sMetaDesc) ? sMetaDesc.GetString() ?? "" : "");
                            _skinsLogger.LogInformation("更新卡面皮肤方案信息：{Skin}", metaSkin);
                            Post(new { type = "toast", message = "方案信息已保存。" });
                            PushSkinProfiles();
                        }
                        catch (Exception ex)
                        {
                            _skinsLogger.LogError(ex, "保存卡面皮肤方案信息失败：{Skin}", metaSkin);
                            Post(new { type = "toast", message = $"保存方案信息失败：{ex.Message}" });
                        }
                    }
                    break;
                case "skinsDelete":
                    if (root.TryGetProperty("name", out var sDelElem) && sDelElem.GetString() is { Length: > 0 } delSkin)
                    {
                        try
                        {
                            var gDir = RequireModGameDirectory();
                            _skinManager.DeleteProfile(gDir, delSkin);
                            _skinsLogger.LogInformation("删除卡面皮肤方案：{Skin}", delSkin);
                            Post(new { type = "toast", message = $"已删除方案: {delSkin}" });
                            PushSkinProfiles();
                        }
                        catch (Exception ex)
                        {
                            _skinsLogger.LogError(ex, "删除卡面皮肤方案失败：{Skin}", delSkin);
                            Post(new { type = "toast", message = $"删除方案失败：{ex.Message}" });
                        }
                    }
                    break;
                case "skinsOpenFolder":
                    try
                    {
                        var sOpenName = root.TryGetProperty("name", out var sOpenElem) ? sOpenElem.GetString() : null;
                        var gDir = RequireModGameDirectory();
                        _skinManager.OpenFolder(gDir, sOpenName);
                    }
                    catch (Exception ex)
                    {
                        Post(new { type = "toast", message = $"打开目录失败：{ex.Message}" });
                    }
                    break;
                case "skinsGetCards":
                    if (root.TryGetProperty("name", out var sQueryElem) && sQueryElem.GetString() is { Length: > 0 } querySkin)
                    {
                        try
                        {
                            var gDir = RequireModGameDirectory();
                            var cards = _skinManager.GetCards(gDir, querySkin);
                            Post(new { type = "skinsCards", payload = new { skinName = querySkin, cards } });
                        }
                        catch (Exception ex)
                        {
                            Post(new { type = "toast", message = $"获取卡面失败：{ex.Message}" });
                        }
                    }
                    break;
                case "skinsCropSave":
                    HandleSaveSkinCrop(root);
                    break;
                case "skinsCropCancel":
                    if (_pendingSkinCrop is { } pending && root.TryGetProperty("token", out var cropToken) && cropToken.GetString() == pending.Token) _pendingSkinCrop = null;
                    break;
                case "skinsPickCardAnimation":
                    HandlePickCardAnimation(root);
                    break;
                case "skinsAnimationCropSave":
                    HandleSaveCardAnimationCrop(root);
                    break;
                case "skinsAnimationCropCancel":
                    if (_pendingCardAnimation is { } animationPending && root.TryGetProperty("token", out var animationToken) && animationToken.GetString() == animationPending.Token) _pendingCardAnimation = null;
                    break;
                case "skinsAnimationCancel":
                    _cardAnimationConversion?.Cancel();
                    break;
                case "skinsRemoveCardAnimation":
                    HandleRemoveCardAnimation(root);
                    break;
                case "skinsPickAndReplaceCard":
                    HandlePickAndReplaceCard(root);
                    break;
                case "skinsRevertCard":
                    HandleRevertCard(root);
                    break;
                case "closeWindow":
                    Close();
                    break;
                case "appUninstallInfo":
                    HandleAppUninstallInfo();
                    break;
                case "appUninstall":
                    await HandleAppUninstallAsync(root.Clone());
                    break;
            }
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "处理前端消息异常：{Message}", ex.Message);
            Post(new { type = "error", message = ex.Message });
        }
    }

    /// <summary>
    /// 收到重复启动进程转发来的唤醒请求时：将已有主窗口拉到前台，并处理附带的回放文件或 <c>aspatoys://</c> 协议参数。
    /// </summary>
    public void HandleSecondInstanceActivation(string[] args)
    {
        BringToForeground();

        if (_currentUpdateStatus == AppUpdateStatus.Installing)
        {
            var isDelta = !_updateFellBackToFull && (_updatePlan?.IsDelta ?? false);
            Post(new
            {
                type = "toast",
                message = isDelta
                    ? "应用即将重启自动增量更新，请不要重复打开。"
                    : "应用即将重启自动更新，请不要重复打开。"
            });
            return;
        }

        if (args.Length == 0) return;
        if (_webReady)
        {
            ObserveTask(ProcessCommandLineArgumentsAsync(args), _logger, "处理重复启动参数");
        }
        else
        {
            _pendingForwardedArgs.AddRange(args);
        }
    }

    /// <summary>恢复并激活已有主窗口到前台。</summary>
    public void BringToForeground()
    {
        try
        {
            if (!IsVisible) Show();
            if (WindowState == WindowState.Minimized)
                WindowState = WindowState.Normal;
            Activate();
            var wasTopmost = Topmost;
            Topmost = true;
            Topmost = wasTopmost;
            Focus();
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "激活已有窗口失败：{Message}", ex.Message);
        }
    }

    private async Task ProcessCommandLineArgumentsAsync(IReadOnlyList<string> args)
    {
        if (args.Count == 0) return;
        var replayPath = args.FirstOrDefault(a => !string.IsNullOrWhiteSpace(a) && !AspatoysProtocol.IsProtocolUrl(a) && File.Exists(a));
        if (!string.IsNullOrWhiteSpace(replayPath))
            await LoadReplayAsync(replayPath);
        HandleProtocolArguments(args);
    }

    /// <summary>
    /// 处理网页点 <c>aspatoys://install-mod?id=…</c> 唤起时传进来的命令行参数。
    /// 只打开工坊详情页，由用户在详情页点安装才真正安装；链接格式不对时提示一句，不静默吞掉。
    /// </summary>
    private void HandleProtocolArguments(IReadOnlyList<string> args)
    {
        foreach (var arg in args)
        {
            if (!AspatoysProtocol.IsProtocolUrl(arg)) continue;
            if (AspatoysProtocol.TryParseInstallMod(arg, out var modId, out var version))
            {
                _workshopLogger.LogInformation("协议唤起安装模组：id={ModId}, version={Version}", modId, version ?? "");
                Post(new { type = "workshopOpenMod", payload = new { id = modId, version = version ?? "" } });
            }
            else if (AspatoysProtocol.TryParseInstallResource(arg, out var resourceId, out var resourceVersion))
            {
                _workshopLogger.LogInformation("协议唤起安装资源：id={ResourceId}, version={Version}", resourceId, resourceVersion ?? "");
                Post(new { type = "workshopOpenResource", payload = new { id = resourceId, version = resourceVersion ?? "" } });
            }
            else
            {
                _logger.LogWarning("无效的 aspatoys 协议链接：{Arg}", arg);
                Post(new { type = "toast", message = "这个 aspatoys 链接格式不对，打不开详情页。" });
            }
        }
    }

    private void TryOpenExternal(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return;
        try
        {
            if (Uri.TryCreate(url, UriKind.Absolute, out var uri) &&
                (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps))
            {
                // 对外跳转统一带上工具箱内部域名（?from=app.aspatoys.hiynet.localhost）标识来源；
                // steam://、taptap:// 这类游戏启动协议不走这里，不受影响。
                var target = AspatoysProtocol.WithInternalOrigin(uri.AbsoluteUri) ?? uri.AbsoluteUri;
                _logger.LogInformation("打开外部浏览器：{Url}", uri.AbsoluteUri);
                Process.Start(new ProcessStartInfo(target) { UseShellExecute = true });
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "打开系统浏览器失败：{Url}", url);
            // 以前这里静默吞掉：点了「用浏览器打开」毫无反应，用户不知道是没点上还是打不开
            Post(new { type = "toast", message = $"打不开系统浏览器：{ex.Message}" });
        }
    }

}
