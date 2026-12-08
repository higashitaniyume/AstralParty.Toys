using System.Diagnostics;
using System.IO;
using System.Windows;
using AstralParty.Toys.Services;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private CancellationTokenSource? _updateDownloadCts;
    private AppVersionManifest? _latestUpdateManifest;
    private AppAssetPackageInfo? _targetUpdatePackage;
    private string? _downloadedUpdateInstallerPath;
    private AppUpdateStatus _currentUpdateStatus = AppUpdateStatus.Idle;
    private AppUpdatePlan? _updatePlan;
    /// <summary>便携版 / 目录增量：新版本解压或合成出来的文件夹。</summary>
    private string? _updateStagingDirectory;
    /// <summary>目录增量：新版本已废弃、需要在覆盖后删除的旧文件相对路径。</summary>
    private IReadOnlyList<string> _updateDeleteRelativePaths = Array.Empty<string>();
    /// <summary>实际就绪的更新模式（若增量降级为全量，这里会变为 FullFallbackMode）。</summary>
    private AppUpdateMode? _resolvedDownloadMode;
    /// <summary>当前已就绪的更新是否为安装版原地增量替换（成功后同步 HKCU DisplayVersion）。</summary>
    private bool _updateActiveIsInstallerInPlace;
    /// <summary>下载过程中增量失败后是否已自动降级为完整安装包。</summary>
    private bool _updateFellBackToFull;
    /// <summary>当前下载/准备子阶段：downloading / patching / fallback-full / 空。</summary>
    private string _updatePhase = "";
    /// <summary>单文件版 / 便携版的用户选了「改用安装版」。</summary>
    private bool _updateSwitchToInstaller;
    /// <summary>上次检查的结果里有没有比当前新的版本（切换更新方式后要回到同一个状态）。</summary>
    private bool _latestHasUpdate;
    /// <summary>这份程序已经被安装版取代了（用户选了「改用安装版」并装好了），不再提示更新。</summary>
    private bool _supersededByInstaller;
    /// <summary>换了更新方式，之前下好的包作废了，需要重新下载。</summary>
    private bool _needsRedownload;

    /// <summary>
    /// 构建当前应用程序更新状态载荷。
    /// </summary>
    private AppUpdateState BuildUpdateStatePayload(
        AppUpdateStatus status,
        string? error = null,
        int? percent = null,
        long receivedBytes = 0,
        long totalBytes = 0,
        string? phase = null)
    {
        _currentUpdateStatus = status;
        if (phase != null) _updatePhase = phase;
        else if (status != AppUpdateStatus.Downloading) _updatePhase = "";

        var env = _appUpdateService.GetEnvironment();
        var effectiveMode = _resolvedDownloadMode ?? _updatePlan?.Mode ?? AppUpdateMode.Manual;
        var isDelta = !_updateFellBackToFull && (_updatePlan?.IsDelta ?? false);
        var fullSize = _updatePlan?.FullPackageSize ?? (_targetUpdatePackage?.Size ?? 0);
        var deltaSize = isDelta ? (_updatePlan?.DeltaPackage?.Size ?? 0) : 0;

        return new AppUpdateState
        {
            Status = status.ToString().ToLowerInvariant(),
            CurrentVersion = AppInfo.Get().Version,
            LatestVersion = _latestUpdateManifest?.Version ?? "",
            ReleaseNotes = _latestUpdateManifest?.ReleaseNotes ?? "",
            ReleaseDate = _latestUpdateManifest?.ReleaseDate ?? "",
            RuntimeKind = env.RuntimeKind switch
            {
                AppRuntimeKind.SelfContained => "self-contained",
                _ => "framework-dependent"
            },
            IsInstaller = env.IsInstaller,
            PackageForm = env.PackageForm switch
            {
                AppPackageForm.Installer => "installer",
                AppPackageForm.SingleFile => "single-file",
                AppPackageForm.Portable => "portable",
                _ => "development"
            },
            UpdateMode = effectiveMode switch
            {
                AppUpdateMode.Installer => "installer",
                AppUpdateMode.ReplaceExe => "replace-exe",
                AppUpdateMode.ReplaceFolder => "replace-folder",
                _ => "manual"
            },
            IsDelta = isDelta,
            Phase = _updatePhase,
            FullSizeBytes = fullSize,
            DeltaSizeBytes = deltaSize,
            FellBackToFull = _updateFellBackToFull,
            ManualReason = _updatePlan?.ManualReason ?? "",
            SwitchToInstaller = _updateSwitchToInstaller,
            Superseded = _supersededByInstaller,
            NeedsRedownload = _needsRedownload,
            TargetLocation = env.PackageForm == AppPackageForm.SingleFile ? env.ExePath : Path.GetDirectoryName(env.ExePath) ?? "",
            ReleaseUrl = AppUpdateService.ReleasePageUrl(_latestUpdateManifest),
            TargetFileName = _targetUpdatePackage?.FileName ?? "",
            DownloadedFilePath = _downloadedUpdateInstallerPath,
            Percent = percent,
            ReceivedBytes = receivedBytes,
            TotalBytes = totalBytes > 0 ? totalBytes : (_targetUpdatePackage?.Size ?? 0),
            Error = error
        };
    }

    private void PostUpdateState(
        AppUpdateStatus status,
        string? error = null,
        int? percent = null,
        long receivedBytes = 0,
        long totalBytes = 0,
        string? phase = null)
    {
        try
        {
            Post(new
            {
                type = "appUpdateState",
                payload = BuildUpdateStatePayload(status, error, percent, receivedBytes, totalBytes, phase)
            });
        }
        catch (Exception ex)
        {
            _appUpdateLogger.LogDebug(ex, "推送更新状态失败：{Message}", ex.Message);
        }
    }

    /// <summary>
    /// 检查更新。
    /// </summary>
    private async Task CheckAppUpdateAsync(bool userInitiated)
    {
        if (_currentUpdateStatus is AppUpdateStatus.Checking or AppUpdateStatus.Downloading)
        {
            if (userInitiated) Post(new { type = "toast", message = "正在执行更新操作中，请稍候…" });
            return;
        }

        // 已经改装成安装版的这份旧程序不再提示更新：再更新也是装到「本机应用」目录，和用户手里这份无关
        if (_supersededByInstaller)
        {
            if (userInitiated)
            {
                Post(new { type = "toast", message = "这份程序已经被安装版取代了，请从开始菜单或桌面快捷方式打开新版本。" });
            }
            return;
        }

        PostUpdateState(AppUpdateStatus.Checking);
        _appUpdateLogger.LogInformation("发起客户端更新检查（manual={Manual}）", userInitiated);

        var settings = _libraryService.Settings;
        var mirrorType = settings.GitHubMirrorType;
        var customUrl = settings.CustomGitHubMirrorUrl;

        try
        {
            var result = await _appUpdateService.CheckUpdateAsync(
                currentVersion: AppInfo.Get().Version,
                mirrorType: mirrorType,
                customMirrorUrl: customUrl).ConfigureAwait(true);

            if (result.Error != null)
            {
                _appUpdateLogger.LogWarning("客户端更新检查失败：{Error}", result.Error);
                PostUpdateState(AppUpdateStatus.Error, error: result.Error);
                if (userInitiated)
                {
                    Post(new { type = "toast", message = $"检查更新失败：{result.Error}" });
                }
                return;
            }

            _latestUpdateManifest = result.Manifest;
            _latestHasUpdate = result.HasUpdate && result.Manifest != null;
            RefreshUpdatePlan();

            if (result.HasUpdate && result.Manifest != null)
            {
                // 不能自动装（Manual）也要报告有新版本：界面会让用户选「改用安装版」或自己下载
                PostUpdateState(AppUpdateStatus.UpdateAvailable);
                if (userInitiated)
                {
                    var deltaHint = _updatePlan?.IsDelta == true && _updatePlan.DeltaPackage != null
                        ? $"（增量更新 {_updatePlan.DeltaPackage.Size / 1048576.0:F1} MB）"
                        : "";
                    Post(new { type = "toast", message = $"发现新版本 v{result.Manifest?.Version}{deltaHint}" });
                }

                ObserveTask(AnnounceUpdateAvailableChangelogAsync(
                    trigger: "app-update-available",
                    defaultTab: "app",
                    userInitiated: userInitiated,
                    appPrevVersion: AppInfo.Get().Version,
                    appTargetVersion: result.Manifest?.Version), _appUpdateLogger, "弹出客户端更新日志");

                // 若开启了自动下载，后台静默拉取安装包（不会替用户「改用安装版」）
                if (settings.AutoDownloadUpdates && _targetUpdatePackage != null)
                {
                    ObserveTask(StartAppUpdateDownloadAsync(), _appUpdateLogger, "自动下载客户端更新");
                }
            }
            else
            {
                PostUpdateState(AppUpdateStatus.UpToDate);
                if (userInitiated)
                {
                    Post(new { type = "toast", message = "当前已是最新版本。" });
                }
            }
        }
        catch (Exception ex)
        {
            PostUpdateState(AppUpdateStatus.Error, error: ex.Message);
            if (userInitiated)
            {
                Post(new { type = "toast", message = $"检查更新出错：{ex.Message}" });
            }
        }
    }

    /// <summary>按当前形态和用户的选择重新决定更新方式；换了方式，之前下好的包就不能用了。</summary>
    private void RefreshUpdatePlan()
    {
        var previous = _targetUpdatePackage;
        _updatePlan = _latestUpdateManifest == null
            ? null
            : AppUpdateService.PlanUpdate(
                _latestUpdateManifest,
                _appUpdateService.GetEnvironment(),
                _updateSwitchToInstaller,
                currentVersion: AppInfo.Get().Version);
        _targetUpdatePackage = _updatePlan?.Package;
        if (!ReferenceEquals(previous, _targetUpdatePackage))
        {
            // 换方式后之前下的包不能用了：告诉用户要重新下载
            if (_downloadedUpdateInstallerPath != null)
            {
                _needsRedownload = true;
                Post(new { type = "toast", message = "更新方式换了，之前下载的包不能用了，请重新下载。" });
            }
            ResetDownloadedUpdateArtifacts();
        }
    }

    private void ResetDownloadedUpdateArtifacts()
    {
        _downloadedUpdateInstallerPath = null;
        _updateStagingDirectory = null;
        _updateDeleteRelativePaths = Array.Empty<string>();
        _resolvedDownloadMode = null;
        _updateActiveIsInstallerInPlace = false;
        _updateFellBackToFull = false;
        _updatePhase = "";
    }

    /// <summary>
    /// 单文件版 / 便携版：用户选择改用安装版（或改回原地替换）。
    /// </summary>
    private void SetAppUpdateSwitchToInstaller(bool on)
    {
        if (_currentUpdateStatus is AppUpdateStatus.Checking or AppUpdateStatus.Downloading or AppUpdateStatus.Installing) return;
        if (_appUpdateService.GetEnvironment().PackageForm == AppPackageForm.Installer) return;
        _updateSwitchToInstaller = on;
        RefreshUpdatePlan();
        PostUpdateState(_latestUpdateManifest == null ? AppUpdateStatus.Idle
            : !_latestHasUpdate ? AppUpdateStatus.UpToDate
            : _downloadedUpdateInstallerPath != null ? AppUpdateStatus.ReadyToInstall
            : AppUpdateStatus.UpdateAvailable);
    }

    /// <summary>
    /// 开始下载目标更新包（命中增量时先走增量下载与本地合成校验，若失败则自动无缝降级为完整包）。
    /// </summary>
    private async Task StartAppUpdateDownloadAsync()
    {
        if (_updatePlan == null || _updatePlan.Package == null)
        {
            var reason = _updatePlan?.ManualReason;
            Post(new { type = "toast", message = string.IsNullOrEmpty(reason) ? "没有可下载的更新安装包。" : $"不能自动更新：{reason}" });
            return;
        }

        if (_currentUpdateStatus == AppUpdateStatus.Downloading) return;

        _updateDownloadCts?.Cancel();
        _updateDownloadCts = new CancellationTokenSource();
        var ct = _updateDownloadCts.Token;

        var settings = _libraryService.Settings;
        var mirrorType = settings.GitHubMirrorType;
        var customUrl = settings.CustomGitHubMirrorUrl;

        ResetDownloadedUpdateArtifacts();
        _targetUpdatePackage = _updatePlan.Package;
        PostUpdateState(AppUpdateStatus.Downloading, percent: 0, totalBytes: _updatePlan.Package.Size, phase: "downloading");

        IProgress<(long received, long total, int? percent)> MakeProgress(string phase)
        {
            var lastReport = DateTime.MinValue;
            return new Progress<(long received, long total, int? percent)>(p =>
            {
                var now = DateTime.UtcNow;
                if ((now - lastReport).TotalMilliseconds >= 250 || p.percent == 100)
                {
                    lastReport = now;
                    PostUpdateState(AppUpdateStatus.Downloading, percent: p.percent, receivedBytes: p.received, totalBytes: p.total, phase: phase);
                }
            });
        }

        try
        {
            var env = _appUpdateService.GetEnvironment();
            var targetVersion = _latestUpdateManifest?.Version;

            if (_updatePlan.IsDelta)
            {
                string? downloadedDeltaPath = null;
                try
                {
                    downloadedDeltaPath = await _appUpdateService.DownloadPackageAsync(
                        _updatePlan.Package,
                        mirrorType,
                        customUrl,
                        MakeProgress("downloading"),
                        ct).ConfigureAwait(true);

                    PostUpdateState(AppUpdateStatus.Downloading, percent: 100, receivedBytes: _updatePlan.Package.Size, totalBytes: _updatePlan.Package.Size, phase: "patching");

                    if (_updatePlan.Mode == AppUpdateMode.ReplaceFolder)
                    {
                        var appDir = Path.GetDirectoryName(env.ExePath)
                            ?? throw new InvalidOperationException("找不到当前程序所在目录。");
                        var applyResult = await Task.Run(
                            () => AppUpdateService.PrepareDirectoryDelta(downloadedDeltaPath, appDir, targetVersion, cancellationToken: ct),
                            ct).ConfigureAwait(true);

                        _updateStagingDirectory = applyResult.StagingDirectory;
                        _updateDeleteRelativePaths = applyResult.DeleteRelativePaths;
                        _downloadedUpdateInstallerPath = downloadedDeltaPath;
                        _resolvedDownloadMode = AppUpdateMode.ReplaceFolder;
                        _updateActiveIsInstallerInPlace = _updatePlan.IsInstallerInPlace;
                        _appUpdateLogger.LogInformation(
                            "客户端目录增量合成就绪：version={Version}, patched={Patched}, replaced={Replaced}, deleted={Deleted}, installerInPlace={InstallerInPlace}",
                            targetVersion, applyResult.PatchedFiles, applyResult.ReplacedFiles, applyResult.DeleteRelativePaths.Count, _updateActiveIsInstallerInPlace);
                    }
                    else if (_updatePlan.Mode == AppUpdateMode.ReplaceExe)
                    {
                        var patchedExePath = await Task.Run(
                            () => AppUpdateService.PrepareSingleFileDelta(downloadedDeltaPath, env.ExePath, targetVersion, cancellationToken: ct),
                            ct).ConfigureAwait(true);

                        TryDeleteFileQuietly(downloadedDeltaPath);
                        _downloadedUpdateInstallerPath = patchedExePath;
                        _resolvedDownloadMode = AppUpdateMode.ReplaceExe;
                        _updateActiveIsInstallerInPlace = false;
                        _appUpdateLogger.LogInformation("客户端单文件增量合成就绪：version={Version}, path={Path}", targetVersion, patchedExePath);
                    }
                    else
                    {
                        throw new InvalidOperationException($"不支持的增量更新模式：{_updatePlan.Mode}");
                    }
                }
                catch (OperationCanceledException)
                {
                    TryDeleteFileQuietly(downloadedDeltaPath);
                    throw;
                }
                catch (Exception deltaEx) when (_updatePlan.FullFallbackPackage != null)
                {
                    // 增量补丁下载失败、本地文件哈希不匹配或还原校验失败：清理增量产物并无缝回退到完整包
                    TryDeleteFileQuietly(downloadedDeltaPath);
                    _appUpdateLogger.LogWarning(deltaEx, "增量更新未能完成，自动切换为完整安装包：{Message}", deltaEx.Message);

                    _updateFellBackToFull = true;
                    _targetUpdatePackage = _updatePlan.FullFallbackPackage;
                    _resolvedDownloadMode = _updatePlan.FullFallbackMode;
                    _updateActiveIsInstallerInPlace = false;
                    _updateDeleteRelativePaths = Array.Empty<string>();
                    _updateStagingDirectory = null;

                    Post(new { type = "toast", message = "增量补丁未匹配当前文件，已自动切换为完整安装包下载。" });
                    PostUpdateState(AppUpdateStatus.Downloading, percent: 0, totalBytes: _updatePlan.FullFallbackPackage.Size, phase: "fallback-full");

                    await DownloadAndStageFullPackageAsync(
                        _updatePlan.FullFallbackPackage,
                        _updatePlan.FullFallbackMode,
                        mirrorType,
                        customUrl,
                        MakeProgress("fallback-full"),
                        ct).ConfigureAwait(true);
                }
            }
            else
            {
                await DownloadAndStageFullPackageAsync(
                    _updatePlan.Package,
                    _updatePlan.Mode,
                    mirrorType,
                    customUrl,
                    MakeProgress("downloading"),
                    ct).ConfigureAwait(true);
            }

            _needsRedownload = false;
            PostUpdateState(AppUpdateStatus.ReadyToInstall, percent: 100);
            var isDeltaReady = !_updateFellBackToFull && (_updatePlan?.IsDelta ?? false);

            // 若开启了自动安装：拉起安装器或原地替换并退出当前 Toys
            if (settings.AutoInstallUpdates)
            {
                _appUpdateLogger.LogInformation("已启用自动安装，准备应用更新");
                await ApplyAppUpdateAsync(silent: true).ConfigureAwait(true);
            }
            else
            {
                Post(new
                {
                    type = "toast",
                    message = isDeltaReady
                        ? $"新版本 v{_latestUpdateManifest?.Version} 增量更新已下载就绪。"
                        : $"新版本 v{_latestUpdateManifest?.Version} 已下载就绪。"
                });
            }
        }
        catch (OperationCanceledException)
        {
            _appUpdateLogger.LogInformation("已取消客户端更新包下载");
            ResetDownloadedUpdateArtifacts();
            _targetUpdatePackage = _updatePlan?.Package;
            PostUpdateState(AppUpdateStatus.UpdateAvailable);
            Post(new { type = "toast", message = "已取消下载更新。" });
        }
        catch (Exception ex)
        {
            _appUpdateLogger.LogError(ex, "下载客户端更新包失败：{Message}", ex.Message);
            PostUpdateState(AppUpdateStatus.Error, error: ex.Message);
            Post(new { type = "toast", message = $"更新包下载失败：{ex.Message}" });
        }
    }

    private async Task DownloadAndStageFullPackageAsync(
        AppAssetPackageInfo package,
        AppUpdateMode mode,
        string? mirrorType,
        string? customUrl,
        IProgress<(long received, long total, int? percent)> progress,
        CancellationToken ct)
    {
        var downloadedFile = await _appUpdateService.DownloadPackageAsync(
            package,
            mirrorType,
            customUrl,
            progress,
            ct).ConfigureAwait(true);

        if (mode == AppUpdateMode.ReplaceFolder)
        {
            // 便携版整包：先解压、确认是完整的便携版，再算「已就绪」
            _updateStagingDirectory = await Task.Run(() => AppUpdateService.ExtractPortablePackage(downloadedFile), ct).ConfigureAwait(true);
            _updateDeleteRelativePaths = Array.Empty<string>();
        }

        _downloadedUpdateInstallerPath = downloadedFile;
        _resolvedDownloadMode = mode;
        _updateActiveIsInstallerInPlace = false;
        _appUpdateLogger.LogInformation("客户端完整更新包下载就绪：version={Version}, mode={Mode}, path={Path}",
            _latestUpdateManifest?.Version, mode, downloadedFile);
    }

    private static void TryDeleteFileQuietly(string? path)
    {
        try
        {
            if (!string.IsNullOrWhiteSpace(path) && File.Exists(path)) File.Delete(path);
        }
        catch
        {
            // 忽略临时文件清理失败
        }
    }

    /// <summary>
    /// 取消正在进行的更新下载。
    /// </summary>
    private void CancelAppUpdateDownload()
    {
        _updateDownloadCts?.Cancel();
    }

    /// <summary>
    /// 应用已下载的安装包或增量更新，退出当前进程完成升级。
    /// </summary>
    private async Task ApplyAppUpdateAsync(bool silent = true)
    {
        if (_currentUpdateStatus == AppUpdateStatus.Installing) return;
        if (string.IsNullOrWhiteSpace(_downloadedUpdateInstallerPath) || !File.Exists(_downloadedUpdateInstallerPath))
        {
            Post(new { type = "toast", message = "未找到已就绪的安装包，请重新下载。" });
            return;
        }

        var mode = _resolvedDownloadMode ?? _updatePlan?.Mode ?? AppUpdateMode.Installer;
        var isDelta = !_updateFellBackToFull && (_updatePlan?.IsDelta ?? false);
        _appUpdateLogger.LogInformation("开始应用客户端更新：mode={Mode}, version={Version}, isDelta={IsDelta}, file={File}",
            mode, _latestUpdateManifest?.Version, isDelta, _downloadedUpdateInstallerPath);
        try
        {
            switch (mode)
            {
                case AppUpdateMode.ReplaceExe:
                case AppUpdateMode.ReplaceFolder:
                    await LaunchSelfReplaceWithNoticeAsync(mode, isDelta).ConfigureAwait(true);
                    break;
                default:
                    AppUpdateService.LaunchInstaller(_downloadedUpdateInstallerPath, silent, addDesktopShortcut: _updateSwitchToInstaller);
                    if (_updateSwitchToInstaller)
                    {
                        // 装好之后，用户手里这份就旧了：记个标记，下次启动这份时告诉他新版本在哪
                        AppInstallerSwitch.WriteMarker(_appUpdateService.GetEnvironment().ExePath);
                    }
                    break;
            }
            Application.Current.Dispatcher.Invoke(() => Application.Current.Shutdown());
        }
        catch (Exception ex)
        {
            _appUpdateLogger.LogError(ex, "应用客户端更新失败（mode={Mode}）：{Message}", mode, ex.Message);
            if (_currentUpdateStatus == AppUpdateStatus.Installing) PostUpdateState(AppUpdateStatus.ReadyToInstall);
            Post(new { type = "toast", message = mode == AppUpdateMode.Installer ? $"启动安装器失败：{ex.Message}" : $"没能开始替换，程序没有改动：{ex.Message}" });
        }
    }

    /// <summary>单文件版换 exe、便携版/安装版增量覆盖文件夹：先向界面发出重启提示并稍作停顿，再启动退出后替换脚本。抛异常时什么都还没改。</summary>
    private async Task LaunchSelfReplaceWithNoticeAsync(AppUpdateMode mode, bool isDelta)
    {
        var env = _appUpdateService.GetEnvironment();
        var exe = env.ExePath;
        if (string.IsNullOrWhiteSpace(exe) || !File.Exists(exe)) throw new InvalidOperationException("找不到正在运行的程序文件。");
        var plan = new AppReplacePlan
        {
            ProcessId = Environment.ProcessId,
            Mode = mode,
            CurrentExe = exe,
            NewExe = mode == AppUpdateMode.ReplaceExe ? _downloadedUpdateInstallerPath! : "",
            StagingDirectory = mode == AppUpdateMode.ReplaceFolder ? _updateStagingDirectory ?? throw new InvalidOperationException("新版本还没准备好，请重新下载。") : "",
            AppDirectory = mode == AppUpdateMode.ReplaceFolder ? Path.GetDirectoryName(exe)! : "",
            BackupDirectory = mode == AppUpdateMode.ReplaceFolder ? Path.Combine(AppSelfUpdater.UpdateTempDirectory, $"backup-{Guid.NewGuid():N}") : "",
            DeleteRelativePaths = mode == AppUpdateMode.ReplaceFolder ? _updateDeleteRelativePaths : Array.Empty<string>(),
            UpdateInstallerRegistry = mode == AppUpdateMode.ReplaceFolder && _updateActiveIsInstallerInPlace,
            DownloadedFile = mode == AppUpdateMode.ReplaceFolder ? _downloadedUpdateInstallerPath! : "",
            ResultFile = AppSelfUpdater.DefaultResultFile,
            NewVersion = _latestUpdateManifest?.Version ?? ""
        };
        if (mode == AppUpdateMode.ReplaceFolder)
            AppSelfUpdater.BackupOverwrittenFiles(plan.StagingDirectory, plan.AppDirectory, plan.BackupDirectory, plan.DeleteRelativePaths);

        PostUpdateState(AppUpdateStatus.Installing);
        Post(new
        {
            type = "toast",
            message = isDelta
                ? "应用即将重启自动增量更新，请不要重复打开。"
                : "应用即将重启自动更新，请不要重复打开。"
        });
        // 留出短暂可视窗口，确保用户看清「即将重启自动增量更新，请不要重复打开」的提示后再关闭并由后台脚本替换
        await Task.Delay(2200).ConfigureAwait(true);
        AppSelfUpdater.Launch(plan);
    }

    /// <summary>上一次原地更新的结果（脚本在重新打开程序前写下），启动后告诉用户一次。</summary>
    private SelfUpdateOutcome? ReportLastSelfUpdate()
    {
        var result = AppSelfUpdater.TakeLastResult();
        if (result == null) return null;
        var outcome = result;
        var v = string.IsNullOrEmpty(outcome.Version) ? "新版本" : $"v{outcome.Version}";
        if (outcome.Ok)
        {
            _appUpdateLogger.LogInformation("上次原地更新成功：{Version}", outcome.Version);
            Post(new { type = "toast", message = $"已更新到 {v}。" });
        }
        else if (outcome.Busy)
        {
            _appUpdateLogger.LogWarning("上次原地更新未开始（进程未退出）：{Version}", outcome.Version);
            // 程序一直没退出，替换根本没开始，文件没动过
            Post(new { type = "toast", message = $"更新到 {v} 没有开始：程序没有正常关闭，文件没有改动。请关掉程序再试一次。" });
        }
        else
        {
            _appUpdateLogger.LogError("上次原地更新失败并已还原：{Version}（status={Status}）", outcome.Version, outcome.Status);
            Post(new { type = "toast", message = $"更新到 {v} 没有完成，已还原成原来的版本。可以稍后再试，或者到发布页手动下载。" });
        }
        return outcome;
    }

    /// <summary>
    /// 用户选了「改用安装版」之后的收尾：新版装到了「本机应用」目录，
    /// 用户手里这份旧的还在，启动它时告诉他新版本在哪，并不再反复提示更新。
    /// </summary>
    private void ReportInstallerSwitch()
    {
        var marked = AppInstallerSwitch.ReadMarker();
        if (marked == null) return;
        var currentExe = _appUpdateService.GetEnvironment().ExePath;
        // 标记是给「那份旧程序」看的：别的程序启动时不消费它
        if (!string.Equals(marked, currentExe, StringComparison.OrdinalIgnoreCase)) return;
        AppInstallerSwitch.ClearMarker();

        var installed = AppInstallerSwitch.InstalledExecutablePath();
        if (installed == null) return;   // 安装器没装成功，标记作废
        if (string.Equals(installed, currentExe, StringComparison.OrdinalIgnoreCase)) return;

        _supersededByInstaller = true;
        var folder = Path.GetDirectoryName(installed) ?? installed;
        Post(new { type = "toast", message = $"已经改装成安装版，新版本在 {folder}，以后从开始菜单或桌面快捷方式打开就行，这份旧程序可以删掉了。" });
    }

    /// <summary>
    /// 应用启动就绪后检查首次安装/更新完毕弹窗，并延迟触发自动检查。
    /// </summary>
    private void ScheduleStartupUpdateCheck()
    {
        var selfUpdateOutcome = ReportLastSelfUpdate();
        ReportInstallerSwitch();
        if (_supersededByInstaller) return;
        ObserveTask(CheckStartupUpdatedChangelogAsync(selfUpdateOutcome), _appUpdateLogger, "检查启动后更新日志");
        if (!_libraryService.Settings.AutoCheckUpdates) return;

        _ = Task.Run(async () =>
        {
            try
            {
                await Task.Delay(2500).ConfigureAwait(false);
                await Dispatcher.InvokeAsync(() => CheckAppUpdateAsync(userInitiated: false));
            }
            catch (Exception ex)
            {
                _appUpdateLogger.LogDebug(ex, "启动自动检查客户端更新异常：{Message}", ex.Message);
            }
        });
    }

    /// <summary>
    /// 启动后自动检查**加载器**（CesiumLoader）的更新 —— 与「模组」页的「检查更新」按钮同一条通道：
    /// 先读 Release 的静态 version.json（免 GitHub API 配额），失败才退到 API / 发布包。
    ///
    /// 只「查」不「装」：查到新版本时由 <c>AnnounceLoaderUpdateIfNewer</c> 提示一次，
    /// 版本三栏与「可更新」结论由界面自己算；真正更新仍要用户点「从 GitHub 更新」。
    /// 失败静默（自动检查不该在启动时报错打扰用户），只写 Debug 输出。
    /// 与 Toys 自身更新共用「启动时检查更新」开关（AutoCheckUpdates）。
    /// </summary>
    private void ScheduleStartupLoaderUpdateCheck()
    {
        if (!_libraryService.Settings.AutoCheckUpdates) return;
        if (_supersededByInstaller) return;

        _ = Task.Run(async () =>
        {
            try
            {
                // 没装加载器就没有"更新"可谈；状态检查放后台线程，别拖慢启动消息的处理。
                if (!_modManager.GetStatus().Installed) return;

                // 比 Toys 自身检查（2.5s）再晚一点：两块网络请求别挤在同一瞬间。
                await Task.Delay(4000).ConfigureAwait(false);
                await Dispatcher.InvokeAsync(() => ObserveTask(HandleModCheckUpdateAsync(userInitiated: false), _modLogger, "自动检查加载器更新"));
            }
            catch (Exception ex)
            {
                _modLogger.LogDebug(ex, "启动自动检查加载器更新异常：{Message}", ex.Message);
            }
        });
    }
}
