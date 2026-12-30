using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Windows;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;
using AstralParty.Toys.Mobile.Models;
using AstralParty.Toys.Services;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    // ============================== 游戏档案（多位置管理） ==============================

    /// <summary>把「当前游戏」目录同步给各管理器，让模组 / 变速器 / 回放库看到的是同一个游戏。</summary>
    private void SyncActiveGameToManagers()
    {
        // 同步已保存的选择无需探测目录；离线网络路径的存在检查会等待系统超时。
        var dir = _gameLibrary.GetActive()?.Directory;
        _libraryService.SetGameInstallDirectory(dir);
        if (string.IsNullOrWhiteSpace(dir)) return;
        _modManager.SaveStoredGameDirectory(dir);
        _speedhackManager.SaveStoredGameDirectory(dir);
        _ = PushResourceModStatusAsync();
        SyncHubBridgeEndpoints();
    }

    private int _gameProfilesRequest;

    private async Task PushGameProfilesAsync()
    {
        var request = ++_gameProfilesRequest;
        try
        {
            // GetProfiles 会校验每个游戏位置，包含非当前的网络目录；全部移出界面线程。
            var payload = await Task.Run(() =>
            {
                var profiles = _gameLibrary.GetProfiles();
                return new
                {
                    profiles,
                    activeId = profiles.FirstOrDefault(p => p.Active)?.Id,
                    drives = GameLibraryService.FixedDriveRoots(),
                    // M4：标题栏的统一「当前目标」列表（本机档案 + 移动设备）
                    targets = BuildUnifiedTargets(profiles),
                    activeTargetId = ActiveTargetId(profiles),
                };
            });
            if (request == _gameProfilesRequest)
                Post(new { type = "gameProfiles", payload });
        }
        catch (Exception ex)
        {
            _gameLogger.LogError(ex, "读取游戏位置失败：{Message}", ex.Message);
            if (request == _gameProfilesRequest)
                Post(new { type = "error", message = $"读取游戏位置失败：{ex.Message}" });
        }
    }

    /// <summary>
    /// M4：把「本机游戏档案」和「已发现的移动设备」拉平成同一个列表，供标题栏的目标切换器使用。
    /// 本机条目的 id 前缀 <c>local:</c>，设备条目 id 就是设备目标 id（<c>ios:&lt;udid&gt;</c> / <c>android:&lt;serial&gt;</c>）。
    /// 设备离线时**保留条目**（<c>online=false</c>），界面据此提示重连，
    /// 而不是把条目藏掉让用户以为选中的是本机目录。
    /// </summary>
    private object[] BuildUnifiedTargets(IReadOnlyList<GameProfileView> profiles)
    {
        var activeMobile = GetActiveTargetKind();
        var targets = new List<object>();
        foreach (var profile in profiles)
        {
            targets.Add(new
            {
                id = "local:" + profile.Id,
                kind = "local",
                label = profile.Label,
                subtitle = profile.Directory,
                editionLabel = profile.EditionLabel,
                active = activeMobile is null && profile.Active,
                online = profile.DirectoryExists,
                valid = profile.Valid,
            });
        }

        try
        {
            foreach (var device in MobileDevices.GetTargets())
            {
                targets.Add(new
                {
                    id = device.Id,
                    kind = "mobile",
                    label = device.Label,
                    subtitle = $"{device.Kind} · {device.Serial}" +
                               (string.IsNullOrEmpty(device.AppId) ? "" : " · " + device.AppId),
                    editionLabel = device.Kind == "ios"
                        ? "iOS"
                        : device.Kind == AstralParty.Toys.Mobile.Channels.LocalDirectoryChannel.ChannelKind
                            ? "Android 离线"
                            : "Android",
                    active = activeMobile is not null &&
                             string.Equals(activeMobile.TargetId, device.Id, StringComparison.OrdinalIgnoreCase),
                    online = device.Online,
                    valid = true,
                });
            }
        }
        catch
        {
            // 移动设备存储读取失败时仍保留本机档案目标
        }

        return targets.ToArray();
    }

    /// <summary>当前目标是不是设备；是设备就返回它，否则 <c>null</c>。</summary>
    private ActiveTargetState? GetActiveTargetKind()
    {
        try
        {
            var active = MobileDevices.GetActive();
            if (!string.Equals(active.Kind, "mobile", StringComparison.OrdinalIgnoreCase) ||
                string.IsNullOrWhiteSpace(active.TargetId))
                return null;

            return MobileDevices.GetTargets().Any(t =>
                string.Equals(t.Id, active.TargetId, StringComparison.OrdinalIgnoreCase))
                ? active
                : null;
        }
        catch
        {
            return null;
        }
    }

    private string ActiveTargetId(IReadOnlyList<GameProfileView> profiles)
    {
        var activeMobile = GetActiveTargetKind();
        if (activeMobile is not null)
            return activeMobile.TargetId;
        var local = profiles.FirstOrDefault(p => p.Active);
        return local is null ? "" : "local:" + local.Id;
    }

    /// <summary>给文件夹对话框准备安全的起始目录。
    /// WPF 的 OpenFolderDialog 对盘根、尾斜杠或 Shell 解析不了的路径会直接抛
    /// COM E_INVALIDARG（“Value does not fall within the expected range.”），用户表现为一点按钮、对话框还没弹出来就报错。
    /// 这里先规范化、拦掉盘根（F:\ 这类根路径交给系统默认位置），其余才作为起始目录。</summary>
    private static string? SafeFolderInitialDirectory(string? candidate)
    {
        if (string.IsNullOrWhiteSpace(candidate)) return null;
        try
        {
            var full = Path.GetFullPath(candidate.Trim());
            if (!Directory.Exists(full)) return null;
            var root = Path.GetPathRoot(full);
            // 盘根（如 F:\）不传给对话框，避免 COM E_INVALIDARG
            if (!string.IsNullOrEmpty(root) && string.Equals(full.TrimEnd('\\', '/'), root.TrimEnd('\\', '/'), StringComparison.OrdinalIgnoreCase))
                return null;
            // 非盘根去掉尾斜杠，框架内部更稳定
            if (full.Length > 3 && full.EndsWith("\\", StringComparison.Ordinal))
                full = full.TrimEnd('\\', '/');
            return full;
        }
        catch
        {
            return null;
        }
    }

    /// <summary>弹文件夹选择框，带一次“去掉起始目录重试”的兜底，避免 InitialDirectory 被 Shell 拒掉时整个功能无响应。
    /// 同时确保进程当前目录有效（它指向已删/无效目录时 COM 对话框也会报 E_INVALIDARG）。</summary>
    private string? PickFolderWithFallback(string title, string? initialCandidate)
    {
        // COM 文件夹对话框必须在 UI 线程弹
        if (!Dispatcher.CheckAccess())
        {
            string? result = null;
            Dispatcher.Invoke(() => result = PickFolderWithFallback(title, initialCandidate));
            return result;
        }
        try
        {
            var cwd = Environment.CurrentDirectory;
            if (string.IsNullOrEmpty(cwd) || !Directory.Exists(cwd))
            {
                try { Environment.CurrentDirectory = AppContext.BaseDirectory; } catch { }
            }
        }
        catch { }
        var safeInitial = SafeFolderInitialDirectory(initialCandidate);
        try
        {
            var dialog = new OpenFolderDialog { Title = title };
            if (!string.IsNullOrEmpty(safeInitial))
            {
                try { dialog.InitialDirectory = safeInitial; } catch { /* 保持无起始目录 */ }
            }
            try
            {
                var shown = IsVisible ? dialog.ShowDialog(this) : dialog.ShowDialog();
                if (shown != true) return null;
                return dialog.FolderName is { Length: > 0 } folder ? folder : null;
            }
            catch (Exception ex) when (ex is System.Runtime.InteropServices.COMException or ArgumentOutOfRangeException)
            {
                // 起始目录被 Shell 拒了，落到兜底重试
            }
        }
        catch { /* 落到兜底 */ }
        var fallback = new OpenFolderDialog { Title = title };
        try
        {
            var shown2 = IsVisible ? fallback.ShowDialog(this) : fallback.ShowDialog();
            if (shown2 != true) return null;
            return fallback.FolderName is { Length: > 0 } folder2 ? folder2 : null;
        }
        catch (Exception ex)
        {
            throw new InvalidOperationException(
                $"打开文件夹选择框失败：{ex.GetType().Name}（HRESULT 0x{ex.HResult:X8}）：{ex.Message}；起始目录：{initialCandidate ?? "(无)"}",
                ex);
        }
    }

    private static bool TryResolveSelectedGameDirectory(
        string folder,
        out string resolvedDirectory,
        out string? errorMessage,
        out bool redirectedFromLauncher)
    {
        resolvedDirectory = "";
        errorMessage = null;
        redirectedFromLauncher = false;

        if (string.IsNullOrWhiteSpace(folder) || !Directory.Exists(folder))
        {
            errorMessage = "这个目录已经不存在了。";
            return false;
        }

        var normalized = SpeedhackManager.NormalizeDirectoryPath(folder);
        var exe = GameLibraryService.DetectExe(normalized);
        if (exe is not null && GameLibraryService.ValidateUnityStructure(normalized))
        {
            resolvedDirectory = normalized;
            return true;
        }

        var nested = GameLibraryService.ResolveGameSubdirectory(normalized);
        if (nested is not null)
        {
            resolvedDirectory = nested;
            redirectedFromLauncher = true;
            return true;
        }

        errorMessage = exe is not null
            ? "这个目录缺少 Unity 游戏结构（UnityPlayer.dll 或 *_Data 文件夹），可能是启动器目录而非游戏目录。请选择真正的游戏目录（通常在 AstralParty Game 子目录里）。"
            : "这个目录里没有检测到游戏主程序。请确认所选目录包含游戏 exe、UnityPlayer.dll 和 *_Data 文件夹。";
        return false;
    }

    private void HandleGameProfileBrowse()
    {
        string? current = null;
        try
        {
            current = _gameLibrary.GetActiveDirectory();
            var folder = PickFolderWithFallback(
                "选择吉星派对游戏目录（游戏 exe、UnityPlayer.dll 所在文件夹）",
                current);
            if (folder is not { Length: > 0 }) return;

            if (!TryResolveSelectedGameDirectory(folder, out var resolved, out var errorMessage, out var redirected))
            {
                Post(new { type = "toast", message = errorMessage! });
                return;
            }
            var view = _gameLibrary.AddDirectory(resolved, activate: true);
            try { MobileDevices.SetActiveLocal(view.Id); } catch { }
            SyncActiveGameToManagers();
            Post(new
            {
                type = "toast",
                message = redirected
                    ? $"检测到启动器目录，已自动定位并切换到游戏目录：{resolved}"
                    : $"已添加并切换到：{view.Label}"
            });
            _ = PushGameProfilesAsync();
            _ = PushModStatusAsync();
            _ = PushSpeedhackStatusAsync();
            ObserveTask(SendReplayLibraryAsync(runMaintain: false), _replayLogger, "刷新回放列表");
            PostTargetChanged();
        }
        catch (Exception ex)
        {
            Post(new { type = "toast", message = $"打开文件夹选择框失败：{ex.Message}（起始目录：{current ?? "（无）"}）" });
        }
    }

    private void HandleGameProfileAddPath(string directory, bool activate)
    {
        if (!TryResolveSelectedGameDirectory(directory, out var resolved, out var errorMessage, out var redirected))
        {
            Post(new { type = "toast", message = errorMessage! });
            return;
        }
        var view = _gameLibrary.AddDirectory(resolved, activate);
        if (activate)
        {
            try { MobileDevices.SetActiveLocal(view.Id); } catch { }
            SyncActiveGameToManagers();
        }
        Post(new
        {
            type = "toast",
            message = redirected
                ? (activate
                    ? $"检测到启动器目录，已自动定位并切换到游戏目录：{resolved}"
                    : $"检测到启动器目录，已自动添加游戏目录：{resolved}")
                : (activate ? $"已添加并切换到：{view.Label}" : $"已添加：{view.Label}")
        });
        _ = PushGameProfilesAsync();
        if (activate)
        {
            _ = PushModStatusAsync();
            _ = PushSpeedhackStatusAsync();
            ObserveTask(SendReplayLibraryAsync(runMaintain: false), _replayLogger, "刷新回放列表");
            PostTargetChanged();
        }
    }

    private void HandleGameProfileSetActive(string id)
    {
        try { MobileDevices.SetActiveLocal(id); } catch { }
        _gameLibrary.SetActive(id);
        SyncActiveGameToManagers();
        _ = PushGameProfilesAsync();
        _ = PushModStatusAsync();
        _ = PushSpeedhackStatusAsync();
        ObserveTask(SendReplayLibraryAsync(runMaintain: false), _replayLogger, "刷新回放列表");
        PostTargetChanged();
    }

    private void HandleGameProfileOpen(string id)
    {
        var directory = SpeedhackManager.NormalizeDirectoryPath(_gameLibrary.GetDirectory(id));
        if (directory.Length == 0 || !Directory.Exists(directory))
        {
            Post(new { type = "toast", message = "这个目录已经不在了。" });
            return;
        }
        try { Process.Start(new ProcessStartInfo(directory) { UseShellExecute = true }); }
        catch (Exception ex) { Post(new { type = "toast", message = $"打不开目录：{ex.Message}" }); }
    }

    private void HandleGameScanQuick()
    {
        Post(new { type = "gameScanProgress", payload = new { mode = "quick", running = true, message = "正在扫描 Steam 库、注册表与常见安装位置…" } });
        _ = Task.Run(() =>
        {
            try
            {
                var candidates = _gameLibrary.QuickScan();
                Post(new { type = "gameScanResult", payload = new { mode = "quick", candidates } });
            }
            catch (Exception ex)
            {
                Post(new { type = "gameScanProgress", payload = new { mode = "quick", running = false, message = $"扫描出错：{ex.Message}" } });
            }
        });
    }

    private void HandleGameScanDeep(string? drive)
    {
        if (string.IsNullOrWhiteSpace(drive) || !Directory.Exists(drive))
        {
            Post(new { type = "toast", message = "请选择一个要深度扫描的盘符。" });
            return;
        }
        _deepScanCts?.Cancel();
        var cts = new CancellationTokenSource();
        _deepScanCts = cts;
        var driveRoot = drive;
        _ = Task.Run(() =>
        {
            try
            {
                Post(new { type = "gameScanProgress", payload = new { mode = "deep", running = true, message = $"正在深度扫描 {driveRoot} …" } });
                var candidates = _gameLibrary.DeepScan(driveRoot, cts.Token, (count, current) =>
                    Post(new { type = "gameScanProgress", payload = new { mode = "deep", running = true, message = $"已扫描 {count} 个目录…", current } }));
                Post(new { type = "gameScanResult", payload = new { mode = "deep", candidates } });
            }
            catch (OperationCanceledException)
            {
                Post(new { type = "gameScanProgress", payload = new { mode = "deep", running = false, message = "已取消深度扫描。" } });
            }
            catch (Exception ex)
            {
                Post(new { type = "gameScanProgress", payload = new { mode = "deep", running = false, message = $"深度扫描出错：{ex.Message}" } });
            }
            finally
            {
                if (_deepScanCts == cts) _deepScanCts = null;
                cts.Dispose();
            }
        });
    }


    // ============================== 启动游戏 ==============================


    /// <summary>Steam AppID 2622000（Astral Party / 吉星派对）。</summary>
    private const string SteamLaunchUrl = "steam://rungameid/2622000";

    /// <summary>TapTap 启动协议（Astral Party / 吉星派对，AppID 524022）。</summary>
    private const string TapTapLaunchUrl = "taptap://taptap.com/app?app_id=524022&auto_launch=true&ch_src=desktop---&game_type=pc&platform=pc";

    /// <summary>
    /// 启动游戏。首页「启动游戏」下面那两个单选框（二选一）决定走哪条路：
    ///   · 从 Steam 启动（默认）—— 交给 steam:// 协议，能带上 Steam 的 DRM / 云存档 / 更新检查。
    ///     Steam 没装或 steam:// 协议没注册时，退回直接启动探测到的游戏主程序。
    ///   · 绕过 Steam 启动 —— 直接拉起游戏主程序，完全不经过 Steam。游戏本体在"非 Steam 客户端"下会在
    ///     启动早期自己退出（[SteamManager] 非Steam客户端启动），所以这条路依赖加载器的 Steam 绕过；
    ///     那个开关与首页这个单选框是同一个配置，勾选时就已经写进 doorstop_config.json 了。
    /// </summary>
    private void HandleLaunchGame(string mode, string? accountProfile = null, bool separateInstance = false)
    {
        _modLogger.LogInformation("启动游戏：mode={Mode}, profile={Profile}, separateInstance={Separate}",
            mode, string.IsNullOrWhiteSpace(accountProfile) ? "(默认)" : accountProfile, separateInstance);
        PrepareGameSpeedForLaunch();
        if (mode == "taptap")
        {
            if (!separateInstance)
            {
                try
                {
                    Process.Start(new ProcessStartInfo(TapTapLaunchUrl) { UseShellExecute = true });
                    Post(new { type = "toast", message = "已交给 TapTap 启动 Astral Party，稍等一下。" });
                    return;
                }
                catch (Exception tapTapError)
                {
                    LaunchGameDirectly($"TapTap 不可用（{tapTapError.Message}），已直接启动游戏主程序。",
                        accountProfile, separateInstance, mode);
                    return;
                }
            }

            Post(new { type = "toast", message = "同一安装多开无法通过 TapTap 客户端启动，已改为直接启动。" });
            LaunchGameDirectly("已直接启动游戏主程序。", accountProfile, separateInstance, mode);
            return;
        }

        if (mode == "bypassTapTap")
        {
            LaunchGameDirectly("已绕过 TapTap，直接启动游戏主程序。", accountProfile, separateInstance, mode);
            return;
        }

        var bypassSteam = mode == "bypassSteam";
        if (!bypassSteam && !separateInstance)
        {
            try
            {
                Process.Start(new ProcessStartInfo(SteamLaunchUrl) { UseShellExecute = true });
                Post(new { type = "toast", message = "已交给 Steam 启动 Astral Party，稍等一下。" });
                return;
            }
            catch (Exception steamError)
            {
                LaunchGameDirectly($"Steam 不可用（{steamError.Message}），已直接启动游戏主程序。",
                    accountProfile, separateInstance, mode);
                return;
            }
        }

        if (separateInstance && !bypassSteam)
            Post(new { type = "toast", message = "同一安装多开需要绕过 Steam，已改为直接启动。" });

        LaunchGameDirectly("已绕过 Steam，直接启动游戏主程序。", accountProfile, separateInstance, mode);
    }

    private void HandleLaunchGame(bool bypassSteam, string? accountProfile = null, bool separateInstance = false)
        => HandleLaunchGame(bypassSteam ? "bypassSteam" : "steam", accountProfile, separateInstance);

    /// <summary>首页「启动方式」单选框：把选择同步进加载器配置（保留注释）。
    /// steam: 绕过全关；bypassSteam: 开 Steam 绕过、关 TapTap 绕过；
    /// taptap: 绕过全关；bypassTapTap: 关 Steam 绕过、开 TapTap 绕过。</summary>
    private void HandleSetLaunchMode(string mode)
    {
        try
        {
            var directory = RequireModGameDirectory();
            var steamBypass = mode == "bypassSteam";
            var tapTapBypass = mode == "bypassTapTap";

            _modManager.SetSteamBypassProfile(directory, steamBypass);
            _modManager.SetTapTapBypassProfile(directory, tapTapBypass);
            _modLogger.LogInformation("同步启动方式到加载器：mode={Mode}, steamBypass={Steam}, tapTapBypass={TapTap}",
                mode, steamBypass, tapTapBypass);

            var message = mode switch
            {
                "bypassSteam" => "已切换到绕过 Steam：加载器的 Steam 绕过已打开（重启游戏生效）",
                "bypassTapTap" => "已切换到绕过 TapTap：加载器的 TapTap 绕过已打开（重启游戏生效）",
                "taptap" => "已切换到从 TapTap 启动：加载器的绕过已整套关闭（重启游戏生效）",
                _ => "已切换到从 Steam 启动：加载器的绕过已整套关闭，Steam 大厅联机恢复正常（重启游戏生效）"
            };

            Post(new { type = "toast", message });
        }
        catch (Exception ex)
        {
            _modLogger.LogWarning(ex, "同步启动方式到加载器配置失败：{Message}", ex.Message);
            Post(new { type = "toast", message = $"已记住这个选择，但同步加载器配置失败：{ex.Message}" });
        }
    }

    /// <summary>首页「启动方式」单选框：把选择同步进加载器配置（保留注释）。
    /// 「绕过 Steam 启动」= 整套绕过打开；「从 Steam 启动」= 整套关掉（完全回到原版行为，Steam 真大厅可用）。
    /// 失败只提示、不改单选框状态 —— 单选框本身是前端偏好，配置同步是尽力而为。</summary>
    private void HandleSetSteamBypass(bool bypass)
        => HandleSetLaunchMode(bypass ? "bypassSteam" : "steam");

    /// <summary>把加载器配置里当前的 Steam / TapTap 绕过状态推给首页，让「启动方式」单选框一进界面就跟配置一致。
    ///
    /// 判定用 <see cref="ModManager.IsSteamBypassActive"/> 与 <see cref="ModManager.IsTapTapBypassActive"/>。
    /// 没装加载器（没有 doorstop_config.json）时不推：那时没有"配置"可跟随，首页保留自己的默认。
    /// 推送失败也不影响任何功能，首页会退回它自己记住的选择。</summary>
    private int _steamBypassSyncRequest;

    private async Task PostSteamBypassSyncAsync()
    {
        var request = ++_steamBypassSyncRequest;
        try
        {
            var (mode, steamBypass) = await Task.Run<(string?, bool?)>(() =>
            {
                var gameDirectory = _modManager.GetStoredGameDirectory();
                if (string.IsNullOrEmpty(gameDirectory)) return (null, null);
                if (!File.Exists(_modManager.LoaderConfigPath(gameDirectory))) return (null, null);
                var cfg = _modManager.ReadLoaderConfig(gameDirectory);
                var isTapActive = ModManager.IsTapTapBypassActive(cfg);
                var isSteamActive = ModManager.IsSteamBypassActive(cfg);
                string? detectedMode = isTapActive ? "bypassTapTap" : (isSteamActive ? "bypassSteam" : null);
                return (detectedMode, isSteamActive);
            });
            if (request == _steamBypassSyncRequest)
            {
                if (steamBypass.HasValue)
                    Post(new { type = "steamBypassSync", payload = new { enabled = steamBypass.Value } });
                if (mode != null)
                    Post(new { type = "launchModeSync", payload = new { mode } });
            }
        }
        catch
        {
            // 网络位置离线或读不到配置时，保留首页已经记住的选择。
        }
    }

    /// <summary>把本程序的版本信息推给界面（顶部栏版本胶囊 / 底部状态栏 / 版本详情弹窗都用它）。

    /// <summary>直接拉起游戏主程序（不经过 Steam），成功后把 successMessage（必要时再加一句提醒）发给前端。</summary>
    private void LaunchGameDirectly(string successMessage, string? accountProfile = null, bool separateInstance = false, string? launchMode = null)
    {
        var gameDirectory = _speedhackManager.ResolveGameDirectory();
        var gameExe = string.IsNullOrEmpty(gameDirectory) ? null : SpeedhackManager.ContainsGameExe(gameDirectory);
        if (gameExe is null)
        {
            Post(new
            {
                type = "toast",
                message = "没能启动游戏：没有找到游戏主程序。请先在「变速器」页选择游戏目录，或确认游戏已安装。"
            });
            return;
        }

        var launchExe = gameExe;
        var workingDirectory = gameDirectory!;
        var shellReady = false;

        if (separateInstance && !string.IsNullOrWhiteSpace(accountProfile))
        {
            // 同档位已有进程在跑：置前并直接返回，不新开进程（且不清洗 shell 的写入路径）。
            if (GameInstanceService.TryFocusRunningInstance(gameDirectory!, accountProfile))
            {
                Post(new { type = "toast", message = $"profile「{accountProfile}」已在运行，已把窗口切到前台。" });
                return;
            }

            try
            {
                var shellExe = GameInstanceService.EnsureInstance(gameDirectory!, accountProfile);
                launchExe = shellExe;
                workingDirectory = Path.GetDirectoryName(shellExe)!;
                shellReady = true;
            }
            catch (Exception ex)
            {
                Post(new { type = "toast", message = "创建多开实例失败，已改为普通启动：" + ex.Message });
            }
        }
        // 默认档不再走外壳分支。若有人从代码里强行传 separateInstance+空 profile，不新建外壳，避免造出裸写全局目录的 default 实例。

        var perProcessEnv = shellReady && !string.IsNullOrWhiteSpace(accountProfile);
        try
        {
            var startInfo = new ProcessStartInfo(launchExe)
            {
                WorkingDirectory = workingDirectory
            };

            // 只有外壳 + 指定 profile 时才用环境变量：UseShellExecute=false 才能传子进程环境。
            // 默认档案的外壳不需要环境变量，保持原有 ShellExecute 行为。
            if (perProcessEnv)
            {
                startInfo.UseShellExecute = false;
                foreach (var kv in GameInstanceService.BuildInstanceEnvironment(accountProfile!, launchMode))
                {
                    startInfo.Environment[kv.Key] = kv.Value;
                }
            }
            else
            {
                startInfo.UseShellExecute = true;
            }

            Process.Start(startInfo);
            Post(new
            {
                type = "toast",
                message = successMessage +
                          (perProcessEnv
                              ? $"（已启动实例：{accountProfile}）"
                              : "") +
                          SteamBypassCaveat(gameDirectory!, launchMode, perProcessEnv)
            });
        }
        catch (Exception ex)
        {
            Post(new { type = "toast", message = $"启动游戏失败：{ex.Message}" });
        }
    }

    /// <summary>直接启动（绕过 Steam）时的提醒：没装加载器、或加载器的 Steam 绕过没生效、且 Steam 又没在运行的话，
    /// 游戏会在启动早期打印"[ERROR] [SteamManager] 非Steam客户端启动, 退出游戏"然后自己退出。
    /// 只提醒不拦截 —— Steam 在后台跑着时直接启动一般也能进游戏。
    ///
    /// 这里只看 <c>steamBypassEnabled</c>（阶段1 = 那道自杀门）：只有它决定"启动早期会不会自己退出"，
    /// 与匹配 / 房间列表那几个键无关（那几个影响的是联机大厅，不是能不能进游戏）。</summary>
    private string SteamBypassCaveat(string gameDirectory, string? launchMode = null, bool perProcessBypass = false)
    {
        try
        {
            var status = _modManager.GetStatus();
            if (perProcessBypass && launchMode == "bypassSteam")
            {
                if (!status.Installed)
                {
                    if (status.InstallState is "foreign" or "mismatch" or "incomplete" or "core_missing")
                    {
                        return status.InstallState switch
                        {
                            "foreign" => "（提示：检测到游戏目录里的 version.dll 不是本工具安装的 CesiumLoader，绕过 Steam 可能不会生效 —— 请先在「模组」页处理）",
                            "mismatch" => "（提示：加载器文件与版本清单不一致，绕过 Steam 可能不会生效 —— 请先在「模组」页覆盖更新修复）",
                            "core_missing" => "（提示：加载器核心 CesiumLoader.dll 缺失或损坏，绕过 Steam 不会生效 —— 请先在「模组」页恢复加载器）",
                            _ => "（提示：加载器未安装完整，绕过 Steam 可能不会生效 —— 请先在「模组」页修复安装）"
                        };
                    }
                    return Process.GetProcessesByName("steam").Length > 0
                        ? ""
                        : "（提示：Steam 没在运行，而且还没安装加载器 —— 缺了它的 Steam 绕过，游戏会在启动早期自己退出。"
                          + "可在「模组」页一键安装加载器，或改选「从 Steam 启动」）";
                }

                if (ModManager.SupportsPerProcessBypass(status.InstalledVersion)) return "";

                if (!string.IsNullOrEmpty(status.InstalledVersion) &&
                    !_modManager.ReadLoaderConfig(gameDirectory).SteamBypassEnabled)
                {
                    return $"（提示：当前加载器 v{status.InstalledVersion} 尚不支持按多开实例单独绕过 Steam，请先在「模组」页更新加载器，否则此多开实例仍会沿用主号设置）";
                }
            }

            if (Process.GetProcessesByName("steam").Length > 0) return "";   // Steam 在跑：直接启动一般也能进游戏
            if (!status.Installed)
            {
                return status.InstallState switch
                {
                    "foreign" => "（提示：Steam 没在运行，且游戏目录里的 version.dll 不是本工具安装的 CesiumLoader —— 请先在「模组」页确认并处理，或改选「从 Steam 启动」）",
                    "mismatch" => "（提示：Steam 没在运行，且加载器文件与版本清单不一致，绕过 Steam 可能失效 —— 请先在「模组」页覆盖更新修复）",
                    "core_missing" => "（提示：Steam 没在运行，且加载器核心 CesiumLoader.dll 缺失或损坏，绕过 Steam 不会生效 —— 请先在「模组」页恢复加载器）",
                    "incomplete" => "（提示：Steam 没在运行，且加载器未安装完整，绕过 Steam 可能失效 —— 请先在「模组」页修复安装）",
                    _ => "（提示：Steam 没在运行，而且还没安装加载器 —— 缺了它的 Steam 绕过，游戏会在启动早期自己退出。"
                         + "可在「模组」页一键安装加载器，或改选「从 Steam 启动」）"
                };
            }

            if (_modManager.ReadLoaderConfig(gameDirectory).SteamBypassEnabled) return "";
            return "（提示：Steam 没在运行，加载器的「Steam 绕过」是关的，游戏可能会在启动早期自己退出 ——"
                 + "可在「模组 → 加载器设置」里打开它）";
        }
        catch
        {
            return "";
        }
    }

}
