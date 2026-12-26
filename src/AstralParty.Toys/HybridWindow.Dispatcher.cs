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
            if (await HandleReplayMessageAsync(type, root)) return;
            if (HandleProfileMessage(type, root)) return;
            if (await HandleModMessageAsync(type, root)) return;
            if (HandleModProfileMessage(type, root)) return;
            if (await HandleForgeMessageAsync(type, root)) return;
            if (await HandleWorkshopMessageAsync(type, root)) return;
            if (HandleCharacterMessage(type, root)) return;
            if (await HandleCardSkinMessageAsync(type, root, e)) return;
            if (await HandleResourceModMessageAsync(type, root)) return;
            switch (type)
            {
                case "clientError":
                    HandleClientError(root);
                    break;
                case "bootProgress":
                {
                    var pct = root.TryGetProperty("percent", out var pctEl) && pctEl.TryGetInt32(out var v)
                        ? Math.Clamp(v, 0, 100)
                        : 0;
                    var detail = root.TryGetProperty("detail", out var detEl) ? detEl.GetString() : null;
                    StartupProgress.IsIndeterminate = false;
                    StartupProgress.Minimum = 0;
                    StartupProgress.Maximum = 100;
                    StartupProgress.Value = pct;
                    if (!string.IsNullOrWhiteSpace(detail))
                        StartupDetail.Text = detail;
                    break;
                }
                case "ready":
                    _webReady = true;
                    StartupProgress.IsIndeterminate = false;
                    StartupProgress.Minimum = 0;
                    StartupProgress.Maximum = 100;
                    StartupProgress.Value = Math.Max(StartupProgress.Value, 94);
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
                        StartupProgress.Value = 100;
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
                        await _replaySession.ReloadLanguageAsync(normLang);
                        Post(new { type = "librarySettings", payload = BuildLibrarySettingsPayload() });
                    }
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
                case "toysLogsRequest":
                    HandleToysLogsRequest();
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
