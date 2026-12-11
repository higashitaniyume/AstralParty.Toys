using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization.Metadata;
using System.Text.Unicode;
using AstralParty.Toys.Mobile.Channels;
using AstralParty.Toys.Mobile.Logging;
using AstralParty.Toys.Mobile.Models;
using AstralParty.Toys.Mobile.Payload;

namespace AstralParty.Toys.Mobile.Services;

/// <summary>
/// 设备端 Content Patcher 内容包、旧版皮肤兼容迁移、资源市场记录及主页背景服务。
/// 目录布局与 Windows 本机及 Android Toys 完全一致：
/// <code>
/// 内容包目录     &lt;loaderRoot&gt;/content-packs/&lt;folder&gt;/{manifest.json,content.json,assets/...}
/// 模组配置       &lt;loaderRoot&gt;/mods/ContentPatcherMod/config.json
/// 资源市场清单   &lt;loaderRoot&gt;/data/workshop-resources.json
/// 旧版迁移源     &lt;loaderRoot&gt;/{skins,audio-skins,character-skins}/...
/// </code>
/// </summary>
public sealed class MobileContentPackService
{
    public const long MaxDeployTotalBytes = 1024L * 1024 * 1024;
    public const long MaxSingleFileBytes = 256L * 1024 * 1024;
    public const int MaxDeployFiles = 8192;
    private const int MaxPullDepth = 16;

    private static readonly JsonSerializerOptions JsonWriteOptions = new()
    {
        WriteIndented = true,
        Encoder = JavaScriptEncoder.Create(UnicodeRanges.All),
        TypeInfoResolver = new DefaultJsonTypeInfoResolver(),
    };

    private static readonly JsonSerializerOptions JsonReadOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
    };

    private static readonly HashSet<string> CardMediaExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".png", ".jpg", ".jpeg", ".bmp", ".tga", ".webp", ".usm",
    };

    private static readonly HashSet<string> VideoExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".mp4", ".webm",
    };

    private static readonly HashSet<string> KnownConfigKeys = new(StringComparer.OrdinalIgnoreCase)
    {
        "Enabled",
        "FixCharacterFlicker",
        "EnableUsmCardVideos",
        "DebugLogging",
        "DisabledPacks",
        "PackOptions",
        "_comments",
    };

    private readonly IDeviceChannel _channel;
    private readonly MobileOperationLog? _log;

    public MobileContentPackService(IDeviceChannel channel, MobileOperationLog? log = null)
    {
        _channel = channel;
        _log = log;
    }

    private MobileOperationResult FailWith(string message)
    {
        _log?.Error(message);
        return MobileOperationResult.Fail(message);
    }

    private MobileContentPackDeployResult FailDeploy(string message)
    {
        _log?.Error(message);
        return new MobileContentPackDeployResult { Ok = false, Message = message };
    }

    private void Step(string message, int percent, Action<string, int>? progress)
    {
        _log?.Info(message);
        progress?.Invoke(message, percent);
    }

    // ============================== 状态读取 ==============================

    /// <summary>读取设备上 Content Patcher 状态、内容包清单、冲突旧模组以及旧版皮肤迁移候选。</summary>
    public async Task<MobileContentPackState> GetStateAsync(
        MobileTarget target, CancellationToken cancellationToken = default)
    {
        var state = new MobileContentPackState { TargetId = target.Id };
        var opened = await MobileDeviceAccess.TryOpenRootAsync(_channel, target, _log, cancellationToken);
        if (opened is null)
        {
            state.Issues.Add("找不到游戏容器（先在设备页做一次检测，或确认这台设备上的游戏包名）");
            return state;
        }

        var (fileSystem, root, _) = opened.Value;
        await using (fileSystem)
        {
            var loaderRoot = root + MobilePaths.LoaderRelative;
            var packsRoot = $"{loaderRoot}/{MobilePaths.ContentPacksRelative}";
            state.PacksRoot = packsRoot;

            var settings = await ReadSettingsCoreAsync(fileSystem, loaderRoot, state.Issues, cancellationToken);
            state.Settings = settings;

            if (!settings.ModInstalled)
            {
                state.Issues.Add(
                    "设备上未检测到 ContentPatcherMod：可以先导入内容包，但请在设备页更新或投放新版加载器（4.1.15+）后才能生效。");
            }
            else if (!settings.ModEnabledInLoader)
            {
                state.Issues.Add("ContentPatcherMod 当前在 disabled_mods/ 中处于停用状态，启用后内容包才会生效。");
            }

            if (settings.ActiveLegacyMods.Count > 0)
            {
                state.Issues.Add(
                    $"检测到旧版皮肤模组仍在启用：{string.Join("、", settings.ActiveLegacyMods)}。建议停用它们以避免与 ContentPatcher 冲突。");
            }

            var disabledSet = new HashSet<string>(settings.DisabledPacks, StringComparer.OrdinalIgnoreCase);

            if (await fileSystem.ExistsAsync(packsRoot, cancellationToken))
            {
                var entries = await SafeListDetailedAsync(fileSystem, packsRoot, cancellationToken);
                foreach (var entry in entries
                             .Where(e => e.IsDirectory && !e.Name.StartsWith('.'))
                             .OrderBy(e => e.Name, StringComparer.OrdinalIgnoreCase))
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    var summary = await ReadPackSummaryAsync(
                        fileSystem, $"{packsRoot}/{entry.Name}", entry.Name, disabledSet, settings.PackOptions,
                        cancellationToken);
                    if (summary is not null)
                        state.Packs.Add(summary);
                }
            }

            state.LegacyCandidates = await DiscoverLegacyCandidatesCoreAsync(fileSystem, loaderRoot, cancellationToken);
            _log?.Info($"设备 ContentPatcher 状态：{state.Packs.Count} 个内容包，{state.LegacyCandidates.Count} 个旧皮肤候选");
            return state;
        }
    }

    // ============================== 配置读写 ==============================

    public async Task<MobileOperationResult> SaveSettingsAsync(
        MobileTarget target,
        bool? enabled = null,
        bool? fixCharacterFlicker = null,
        bool? enableUsmCardVideos = null,
        bool? debugLogging = null,
        CancellationToken cancellationToken = default)
    {
        var opened = await MobileDeviceAccess.TryOpenRootAsync(_channel, target, _log, cancellationToken);
        if (opened is null)
            return FailWith("找不到游戏容器（先在设备页做一次检测，或确认这台设备上的游戏包名）");

        var (fileSystem, root, _) = opened.Value;
        await using (fileSystem)
        {
            var loaderRoot = root + MobilePaths.LoaderRelative;
            var issues = new List<string>();
            var current = await ReadSettingsCoreAsync(fileSystem, loaderRoot, issues, cancellationToken);

            if (enabled.HasValue) current.Enabled = enabled.Value;
            if (fixCharacterFlicker.HasValue) current.FixCharacterFlicker = fixCharacterFlicker.Value;
            if (enableUsmCardVideos.HasValue) current.EnableUsmCardVideos = enableUsmCardVideos.Value;
            if (debugLogging.HasValue) current.DebugLogging = debugLogging.Value;

            var saveResult = await WriteSettingsCoreAsync(fileSystem, loaderRoot, current, cancellationToken);
            if (!saveResult.Ok)
                return saveResult;

            return new MobileOperationResult
            {
                Ok = true,
                Message = "已保存设备端 ContentPatcher 设置（重启游戏或热重载后生效）",
                Detail = saveResult.Detail,
            };
        }
    }

    public async Task<MobileOperationResult> SetPackEnabledAsync(
        MobileTarget target,
        string packId,
        bool enabled,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(packId))
            return FailWith("内容包 ID 为空");

        var opened = await MobileDeviceAccess.TryOpenRootAsync(_channel, target, _log, cancellationToken);
        if (opened is null)
            return FailWith("找不到游戏容器（先在设备页做一次检测，或确认这台设备上的游戏包名）");

        var (fileSystem, root, _) = opened.Value;
        await using (fileSystem)
        {
            var loaderRoot = root + MobilePaths.LoaderRelative;
            var current = await ReadSettingsCoreAsync(fileSystem, loaderRoot, [], cancellationToken);
            current.DisabledPacks.RemoveAll(id => string.Equals(id, packId, StringComparison.OrdinalIgnoreCase));
            if (!enabled)
                current.DisabledPacks.Add(packId.Trim());

            var saveResult = await WriteSettingsCoreAsync(fileSystem, loaderRoot, current, cancellationToken);
            if (!saveResult.Ok)
                return saveResult;

            var transitionNote = "";
            if (enabled)
            {
                var transition = await TransitionLegacyModsCoreAsync(
                    fileSystem, loaderRoot, enableContentPatcher: true, cancellationToken);
                transitionNote = FormatTransitionSuffix(transition);
            }

            return new MobileOperationResult
            {
                Ok = true,
                Message = (enabled ? $"已启用内容包 {packId}" : $"已停用内容包 {packId}") + transitionNote,
                Detail = saveResult.Detail,
            };
        }
    }

    public async Task<MobileOperationResult> SetPackOptionAsync(
        MobileTarget target,
        string packId,
        string optionKey,
        string value,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(packId) || string.IsNullOrWhiteSpace(optionKey))
            return FailWith("内容包 ID 或选项键为空");

        var opened = await MobileDeviceAccess.TryOpenRootAsync(_channel, target, _log, cancellationToken);
        if (opened is null)
            return FailWith("找不到游戏容器（先在设备页做一次检测，或确认这台设备上的游戏包名）");

        var (fileSystem, root, _) = opened.Value;
        await using (fileSystem)
        {
            var loaderRoot = root + MobilePaths.LoaderRelative;
            var current = await ReadSettingsCoreAsync(fileSystem, loaderRoot, [], cancellationToken);

            var existingKey = current.PackOptions.Keys
                .FirstOrDefault(k => string.Equals(k, packId, StringComparison.OrdinalIgnoreCase)) ?? packId.Trim();
            if (!current.PackOptions.TryGetValue(existingKey, out var inner))
            {
                inner = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                current.PackOptions[existingKey] = inner;
            }
            inner[optionKey.Trim()] = value ?? "";

            var saveResult = await WriteSettingsCoreAsync(fileSystem, loaderRoot, current, cancellationToken);
            if (!saveResult.Ok)
                return saveResult;

            return new MobileOperationResult
            {
                Ok = true,
                Message = $"已更新内容包 {packId} 的选项 {optionKey}",
                Detail = saveResult.Detail,
            };
        }
    }

    public async Task<MobileOperationResult> DeletePackAsync(
        MobileTarget target,
        string folderOrPackId,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(folderOrPackId))
            return FailWith("内容包标识为空");
        if (folderOrPackId.Contains('/') || folderOrPackId.Contains('\\') || folderOrPackId.Contains(".."))
            return FailWith($"非法的内容包名称：{folderOrPackId}");

        var opened = await MobileDeviceAccess.TryOpenRootAsync(_channel, target, _log, cancellationToken);
        if (opened is null)
            return FailWith("找不到游戏容器（先在设备页做一次检测，或确认这台设备上的游戏包名）");

        var (fileSystem, root, _) = opened.Value;
        await using (fileSystem)
        {
            var loaderRoot = root + MobilePaths.LoaderRelative;
            var packsRoot = $"{loaderRoot}/{MobilePaths.ContentPacksRelative}";
            var resolved = await ResolvePackFolderAsync(fileSystem, packsRoot, folderOrPackId, cancellationToken);
            if (resolved is null)
                return FailWith($"设备上找不到内容包 {folderOrPackId}");

            var (folderName, packId) = resolved.Value;
            var packDir = $"{packsRoot}/{folderName}";

            var writeProbeDir = await fileSystem.ExistsAsync(packsRoot, cancellationToken) ? packsRoot : loaderRoot;
            if (await MobileDeviceAccess.DescribeLoaderWritabilityAsync(fileSystem, writeProbeDir, cancellationToken)
                is { } blocked)
                return FailWith(blocked);

            await fileSystem.DeleteAsync(packDir, cancellationToken);
            if (await fileSystem.ExistsAsync(packDir, cancellationToken))
                return FailWith($"删除后目录仍在：{packDir}");

            // 同步清理 config.json 中的禁用记录与选项（静默容错，不因缺少 config 阻塞删除）
            try
            {
                var current = await ReadSettingsCoreAsync(fileSystem, loaderRoot, [], cancellationToken);
                var removedDisabled = current.DisabledPacks.RemoveAll(id =>
                    string.Equals(id, packId, StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(id, folderName, StringComparison.OrdinalIgnoreCase));
                var removedOpts = 0;
                foreach (var key in current.PackOptions.Keys.ToList())
                {
                    if (string.Equals(key, packId, StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(key, folderName, StringComparison.OrdinalIgnoreCase))
                    {
                        current.PackOptions.Remove(key);
                        removedOpts++;
                    }
                }
                if (removedDisabled > 0 || removedOpts > 0)
                    await WriteSettingsCoreAsync(fileSystem, loaderRoot, current, cancellationToken);
            }
            catch (Exception ex)
            {
                _log?.Warn($"删除内容包后清理配置失败：{ex.Message}");
            }

            _log?.Info($"已删除设备内容包：{packId} ({packDir})");
            return new MobileOperationResult
            {
                Ok = true,
                Message = $"已删除内容包 {packId}",
                Detail = packDir,
            };
        }
    }

    // ============================== 部署内容包到设备 ==============================

    /// <summary>
    /// 将本机准备好的标准 Content Patcher 目录（包含 manifest.json 和 content.json）原子部署到设备
    /// <c>&lt;loaderRoot&gt;/content-packs/&lt;folderName&gt;</c>，并自动停用冲突旧皮肤模组、启用 ContentPatcherMod。
    /// </summary>
    public async Task<MobileContentPackDeployResult> DeployLocalPackDirectoryAsync(
        MobileTarget target,
        string localPackDir,
        string? preferredFolderName = null,
        bool overwrite = true,
        Action<string, int>? progress = null,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(localPackDir) || !Directory.Exists(localPackDir))
            return FailDeploy($"找不到本机内容包目录：{localPackDir}");

        var manifestPath = Path.Combine(localPackDir, "manifest.json");
        var contentPath = Path.Combine(localPackDir, "content.json");
        if (!File.Exists(manifestPath) || !File.Exists(contentPath))
            return FailDeploy("待部署目录不是有效的 Content Patcher 内容包（缺少 manifest.json 或 content.json）");

        string packId;
        string packName;
        int totalRules;
        try
        {
            using var mDoc = JsonDocument.Parse(MobileModConfig.StripComments(File.ReadAllText(manifestPath, Encoding.UTF8)));
            packId = GetString(mDoc.RootElement, "Id", "id");
            packName = GetString(mDoc.RootElement, "Name", "name");
            using var cDoc = JsonDocument.Parse(MobileModConfig.StripComments(File.ReadAllText(contentPath, Encoding.UTF8)));
            totalRules = CountChanges(cDoc.RootElement);
        }
        catch (Exception ex)
        {
            return FailDeploy($"内容包清单解析失败：{ex.Message}");
        }

        var folderBase = SanitizeFolderName(
            !string.IsNullOrWhiteSpace(preferredFolderName)
                ? preferredFolderName!
                : !string.IsNullOrWhiteSpace(packId)
                    ? packId
                    : Path.GetFileName(localPackDir));
        if (string.IsNullOrEmpty(folderBase))
            folderBase = "Pack_" + Guid.NewGuid().ToString("N")[..8];
        if (string.IsNullOrWhiteSpace(packId))
            packId = folderBase;
        if (string.IsNullOrWhiteSpace(packName))
            packName = packId;

        var localFiles = CollectLocalPackFiles(localPackDir);
        if (localFiles.Count == 0)
            return FailDeploy("内容包目录为空");
        if (localFiles.Count > MaxDeployFiles)
            return FailDeploy($"内容包文件数超过上限（{localFiles.Count} > {MaxDeployFiles}）");

        long totalBytes = 0;
        foreach (var file in localFiles)
        {
            if (file.Length > MaxSingleFileBytes)
                return FailDeploy($"单个文件超过上限：{file.RelativePath}（{file.Length / 1024 / 1024} MB）");
            totalBytes += file.Length;
            if (totalBytes > MaxDeployTotalBytes)
                return FailDeploy($"内容包总大小超过上限（{MaxDeployTotalBytes / 1024 / 1024} MB）");
        }

        Step($"准备推送内容包 {packName}（{localFiles.Count} 个文件）…", 5, progress);

        var opened = await MobileDeviceAccess.TryOpenRootAsync(_channel, target, _log, cancellationToken);
        if (opened is null)
            return FailDeploy("找不到游戏容器（先在设备页做一次检测，或确认这台设备上的游戏包名）");

        var (fileSystem, root, _) = opened.Value;
        await using (fileSystem)
        {
            var loaderRoot = root + MobilePaths.LoaderRelative;
            var packsRoot = $"{loaderRoot}/{MobilePaths.ContentPacksRelative}";

            var writeProbeDir = await fileSystem.ExistsAsync(packsRoot, cancellationToken) ? packsRoot : loaderRoot;
            if (await MobileDeviceAccess.DescribeLoaderWritabilityAsync(fileSystem, writeProbeDir, cancellationToken)
                is { } blocked)
                return FailDeploy(blocked);

            await fileSystem.MakeDirectoriesAsync(packsRoot, cancellationToken);

            var folder = folderBase;
            if (!overwrite && await fileSystem.ExistsAsync($"{packsRoot}/{folder}", cancellationToken))
            {
                var n = 2;
                while (await fileSystem.ExistsAsync($"{packsRoot}/{folder}_{n}", cancellationToken))
                    n++;
                folder = $"{folder}_{n}";
            }

            var targetDir = $"{packsRoot}/{folder}";
            var suffix = Guid.NewGuid().ToString("N")[..8];
            var stageDir = $"{packsRoot}/.stage-{suffix}";
            var backupDir = $"{packsRoot}/.backup-{suffix}";
            var movedOld = false;
            var committed = false;

            try
            {
                await fileSystem.MakeDirectoriesAsync(stageDir, cancellationToken);
                var createdDirs = new HashSet<string>(StringComparer.Ordinal) { stageDir };

                for (var i = 0; i < localFiles.Count; i++)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    var entry = localFiles[i];
                    var remote = $"{stageDir}/{entry.RelativePath}";
                    var parent = remote[..remote.LastIndexOf('/')];
                    if (createdDirs.Add(parent))
                        await fileSystem.MakeDirectoriesAsync(parent, cancellationToken);

                    var bytes = await File.ReadAllBytesAsync(entry.FullPath, cancellationToken);
                    await fileSystem.WriteAllBytesAsync(remote, bytes, cancellationToken);

                    var stat = await fileSystem.StatAsync(remote, cancellationToken);
                    if (stat is null || stat.Size != bytes.Length)
                        throw new IOException(
                            $"写入校验失败：{entry.RelativePath}（设备 {stat?.Size.ToString() ?? "缺失"} / 预期 {bytes.Length} 字节）");

                    progress?.Invoke($"推送 {i + 1}/{localFiles.Count}：{entry.RelativePath}",
                        8 + (int)(80.0 * (i + 1) / localFiles.Count));
                }

                Step("提交内容包到设备…", 90, progress);
                if (await fileSystem.ExistsAsync(targetDir, cancellationToken))
                {
                    await fileSystem.RenameAsync(targetDir, backupDir, cancellationToken);
                    movedOld = true;
                }

                await fileSystem.RenameAsync(stageDir, targetDir, cancellationToken);
                committed = true;
            }
            catch (Exception ex)
            {
                if (movedOld && !committed)
                {
                    try { await fileSystem.RenameAsync(backupDir, targetDir, CancellationToken.None); }
                    catch (Exception rollbackEx) { _log?.Warn($"回滚旧内容包失败：{rollbackEx.Message}"); }
                }
                return FailDeploy($"推送内容包到设备失败：{ex.Message}");
            }
            finally
            {
                try
                {
                    if (!committed && await fileSystem.ExistsAsync(stageDir, CancellationToken.None))
                        await fileSystem.DeleteAsync(stageDir, CancellationToken.None);
                }
                catch { }
                if (committed && movedOld)
                {
                    try { await fileSystem.DeleteAsync(backupDir, CancellationToken.None); }
                    catch (Exception cleanEx) { _log?.Warn($"清理旧备份目录失败：{cleanEx.Message}"); }
                }
            }

            // 如果之前被禁用过，确保重新启用
            try
            {
                var cfg = await ReadSettingsCoreAsync(fileSystem, loaderRoot, [], cancellationToken);
                if (cfg.DisabledPacks.RemoveAll(id =>
                        string.Equals(id, packId, StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(id, folder, StringComparison.OrdinalIgnoreCase)) > 0)
                {
                    await WriteSettingsCoreAsync(fileSystem, loaderRoot, cfg, cancellationToken);
                }
            }
            catch (Exception ex)
            {
                _log?.Warn($"部署后更新 DisabledPacks 失败：{ex.Message}");
            }

            Step("检查旧皮肤模组并启用 ContentPatcher…", 95, progress);
            var transition = await TransitionLegacyModsCoreAsync(
                fileSystem, loaderRoot, enableContentPatcher: true, cancellationToken);

            var msg = $"已安装内容包「{packName}」（{totalRules} 条规则，{localFiles.Count} 个文件）"
                      + FormatTransitionSuffix(transition);
            Step("部署完成", 100, progress);

            return new MobileContentPackDeployResult
            {
                Ok = true,
                Message = msg,
                Detail = targetDir,
                FolderName = folder,
                PackId = packId,
                PackName = packName,
                TotalRules = totalRules,
                FilesWritten = localFiles.Count,
                Transition = transition,
            };
        }
    }

    // ============================== 设备旧目录拉回本机（用于旧皮肤迁移） ==============================

    /// <summary>
    /// 浅层递归将设备加载器下指定相对目录（如 <c>skins/MySkin</c>）拉取到本机临时目录，
    /// 供桌面端 <c>ContentPackManager</c> 做无损转换后再推送回 <c>content-packs/</c>。
    /// </summary>
    public async Task<int> PullRemoteLoaderSubdirAsync(
        MobileTarget target,
        string loaderRelativeSubdir,
        string localDestDir,
        Action<string, int>? progress = null,
        CancellationToken cancellationToken = default)
    {
        var cleanRel = NormalizeRelativePath(loaderRelativeSubdir);
        var opened = await MobileDeviceAccess.TryOpenRootAsync(_channel, target, _log, cancellationToken);
        if (opened is null)
            throw new IOException("找不到游戏容器（先在设备页做一次检测，或确认这台设备上的游戏包名）");

        var (fileSystem, root, _) = opened.Value;
        await using (fileSystem)
        {
            var remoteRoot = $"{root}{MobilePaths.LoaderRelative}/{cleanRel}";
            if (!await fileSystem.ExistsAsync(remoteRoot, cancellationToken))
                throw new DirectoryNotFoundException($"设备上不存在目录：{remoteRoot}");

            Directory.CreateDirectory(localDestDir);
            var files = new List<(string RemotePath, string RelativePath)>();
            await CollectRemoteFilesRecursiveAsync(fileSystem, remoteRoot, "", 0, files, cancellationToken);

            for (var i = 0; i < files.Count; i++)
            {
                cancellationToken.ThrowIfCancellationRequested();
                var (remotePath, relPath) = files[i];
                var localPath = ResolveSafeLocalPath(localDestDir, relPath);
                Directory.CreateDirectory(Path.GetDirectoryName(localPath)!);
                var bytes = await fileSystem.ReadAllBytesAsync(remotePath, cancellationToken);
                await File.WriteAllBytesAsync(localPath, bytes, cancellationToken);
                progress?.Invoke($"拉取设备旧皮肤文件 {i + 1}/{files.Count}",
                    files.Count > 0 ? 5 + (int)(45.0 * (i + 1) / files.Count) : 50);
            }

            return files.Count;
        }
    }

    // ============================== 旧皮肤模组自动过渡 ==============================

    public async Task<(MobileOperationResult Result, MobileLegacyTransitionResult Transition)> TransitionLegacyModsAsync(
        MobileTarget target,
        bool enableContentPatcher = true,
        CancellationToken cancellationToken = default)
    {
        var opened = await MobileDeviceAccess.TryOpenRootAsync(_channel, target, _log, cancellationToken);
        if (opened is null)
            return (FailWith("找不到游戏容器（先在设备页做一次检测，或确认这台设备上的游戏包名）"), new MobileLegacyTransitionResult());

        var (fileSystem, root, _) = opened.Value;
        await using (fileSystem)
        {
            var loaderRoot = root + MobilePaths.LoaderRelative;
            var transition = await TransitionLegacyModsCoreAsync(
                fileSystem, loaderRoot, enableContentPatcher, cancellationToken);

            if (!transition.ContentPatcherInstalled)
                return (FailWith("设备上未安装 ContentPatcherMod，暂未停用旧皮肤模组。请先更新加载器。"), transition);

            var parts = new List<string>();
            if (transition.DisabledLegacyMods.Count > 0)
                parts.Add($"已停用旧模组：{string.Join("、", transition.DisabledLegacyMods)}");
            if (transition.EnabledContentPatcher)
                parts.Add("已启用 ContentPatcherMod");
            if (transition.SkippedConflicts.Count > 0)
                parts.Add($"以下模组同时存在于 mods/ 与 disabled_mods/ 已跳过：{string.Join("、", transition.SkippedConflicts)}");
            if (parts.Count == 0)
                parts.Add("无需切换：ContentPatcherMod 已启用且无冲突旧皮肤模组");

            return (new MobileOperationResult
            {
                Ok = true,
                Message = string.Join("；", parts),
                Detail = loaderRoot,
            }, transition);
        }
    }

    // ============================== 设备资源市场已装清单 ==============================

    public async Task<Dictionary<string, MobileWorkshopResourceRecord>> LoadWorkshopResourcesAsync(
        MobileTarget target, CancellationToken cancellationToken = default)
    {
        var result = new Dictionary<string, MobileWorkshopResourceRecord>(StringComparer.OrdinalIgnoreCase);
        var opened = await MobileDeviceAccess.TryOpenRootAsync(_channel, target, _log, cancellationToken);
        if (opened is null)
            return result;

        var (fileSystem, root, _) = opened.Value;
        await using (fileSystem)
        {
            var loaderRoot = root + MobilePaths.LoaderRelative;
            var raw = await LoadWorkshopResourcesRawAsync(fileSystem, loaderRoot, cancellationToken);
            foreach (var rec in raw.Values)
            {
                if (string.IsNullOrWhiteSpace(rec.Id)) continue;
                if (!await IsWorkshopResourcePresentAsync(fileSystem, loaderRoot, rec, cancellationToken))
                    continue;
                result[rec.Id] = rec;
            }
            return result;
        }
    }

    public async Task SaveWorkshopResourceAsync(
        MobileTarget target,
        MobileWorkshopResourceRecord record,
        CancellationToken cancellationToken = default)
    {
        var opened = await MobileDeviceAccess.TryOpenRootAsync(_channel, target, _log, cancellationToken);
        if (opened is null)
            return;

        var (fileSystem, root, _) = opened.Value;
        await using (fileSystem)
        {
            var loaderRoot = root + MobilePaths.LoaderRelative;
            var map = await LoadWorkshopResourcesRawAsync(fileSystem, loaderRoot, cancellationToken);
            map[record.Id] = record;

            var dataDir = $"{loaderRoot}/{MobilePaths.DataRelative}";
            var regPath = $"{loaderRoot}/{MobilePaths.WorkshopResourcesRelative}";
            if (!await fileSystem.ExistsAsync(regPath, cancellationToken))
            {
                if (await MobileDeviceAccess.DescribeLoaderWritabilityAsync(fileSystem, loaderRoot, cancellationToken)
                    is not null)
                {
                    _log?.Warn($"跳过写入 {regPath}：设备加载器目录不可新建文件");
                    return;
                }
                await fileSystem.MakeDirectoriesAsync(dataDir, cancellationToken);
            }

            var json = JsonSerializer.Serialize(map, JsonWriteOptions);
            await fileSystem.WriteAllBytesAsync(regPath, Encoding.UTF8.GetBytes(json), cancellationToken);
        }
    }

    // ============================== 设备主页背景安装 ==============================

    /// <summary>安装主页背景图片或视频到设备上的 HomeBackgroundMod。</summary>
    public async Task<MobileOperationResult> InstallHomeBackgroundAsync(
        MobileTarget target,
        string localMediaPath,
        Action<string, int>? progress = null,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(localMediaPath) || !File.Exists(localMediaPath))
            return FailWith("找不到要安装的主页背景素材文件");

        var ext = Path.GetExtension(localMediaPath).ToLowerInvariant();
        var isVideo = VideoExtensions.Contains(ext);
        var remoteName = (isVideo ? "bg_video" : "bg_image") + ext;

        var opened = await MobileDeviceAccess.TryOpenRootAsync(_channel, target, _log, cancellationToken);
        if (opened is null)
            return FailWith("找不到游戏容器（先在设备页做一次检测，或确认这台设备上的游戏包名）");

        var (fileSystem, root, _) = opened.Value;
        await using (fileSystem)
        {
            var loaderRoot = root + MobilePaths.LoaderRelative;
            var activeDir = $"{loaderRoot}/{MobilePaths.ModsRelative}/{MobilePaths.HomeBackgroundModId}";
            var disabledDir = $"{loaderRoot}/{MobilePaths.DisabledModsRelative}/{MobilePaths.HomeBackgroundModId}";

            var inActive = await fileSystem.ExistsAsync(activeDir, cancellationToken);
            var inDisabled = await fileSystem.ExistsAsync(disabledDir, cancellationToken);
            if (!inActive && !inDisabled)
                return FailWith("设备上还没有安装主页背景模组（HomeBackgroundMod），请先在模组市场安装或更新加载器。");

            if (!inActive && inDisabled)
            {
                if (await MobileDeviceAccess.DescribeLoaderWritabilityAsync(fileSystem, loaderRoot, cancellationToken)
                    is { } blocked)
                    return FailWith(blocked);
                await fileSystem.MakeDirectoriesAsync($"{loaderRoot}/{MobilePaths.ModsRelative}", cancellationToken);
                await fileSystem.RenameAsync(disabledDir, activeDir, cancellationToken);
            }

            Step($"推送主页背景素材 {remoteName}…", 40, progress);
            var remoteMedia = $"{activeDir}/{remoteName}";
            if (!await fileSystem.ExistsAsync(remoteMedia, cancellationToken) &&
                await MobileDeviceAccess.DescribeLoaderWritabilityAsync(fileSystem, loaderRoot, cancellationToken)
                    is { } blockedMedia)
                return FailWith(blockedMedia);

            var mediaBytes = await File.ReadAllBytesAsync(localMediaPath, cancellationToken);
            await fileSystem.WriteAllBytesAsync(remoteMedia, mediaBytes, cancellationToken);

            var stat = await fileSystem.StatAsync(remoteMedia, cancellationToken);
            if (stat is null || stat.Size != mediaBytes.Length)
                return FailWith($"主页背景文件回读校验失败：{remoteName}");

            Step("更新 HomeBackgroundMod 配置…", 80, progress);
            var cfgPath = $"{activeDir}/config.json";
            JsonObject cfgObj;
            JsonNode? preservedComments = null;
            if (await fileSystem.ExistsAsync(cfgPath, cancellationToken))
            {
                var raw = await fileSystem.ReadAllTextAsync(cfgPath, cancellationToken);
                cfgObj = ParseJsonObjectOrEmpty(raw);
                preservedComments = cfgObj["_comments"]?.DeepClone();
                cfgObj.Remove("_comments");
            }
            else
            {
                if (await MobileDeviceAccess.DescribeLoaderWritabilityAsync(fileSystem, loaderRoot, cancellationToken)
                    is { } blockedCfg)
                    return FailWith(blockedCfg);
                cfgObj = new JsonObject();
            }

            cfgObj["enable"] = true;
            cfgObj["hideThemeVideo"] = true;
            cfgObj["image"] = isVideo ? "" : remoteName;
            cfgObj["video"] = isVideo ? remoteName : "";
            if (preservedComments is not null)
                cfgObj["_comments"] = preservedComments;

            var cfgBytes = Encoding.UTF8.GetBytes(cfgObj.ToJsonString(JsonWriteOptions) + "\n");
            await fileSystem.WriteAllBytesAsync(cfgPath, cfgBytes, cancellationToken);

            Step("主页背景已应用", 100, progress);
            return new MobileOperationResult
            {
                Ok = true,
                Message = $"主页背景已写入设备（{remoteName}）",
                Detail = remoteName,
            };
        }
    }

    // ============================== 内部核心逻辑 ==============================

    private async Task<MobileContentPackSettings> ReadSettingsCoreAsync(
        IDeviceFileSystem fileSystem,
        string loaderRoot,
        List<string> issues,
        CancellationToken cancellationToken)
    {
        var settings = new MobileContentPackSettings();
        var activeDir = $"{loaderRoot}/{MobilePaths.ModsRelative}/{MobilePaths.ContentPatcherModId}";
        var disabledDir = $"{loaderRoot}/{MobilePaths.DisabledModsRelative}/{MobilePaths.ContentPatcherModId}";
        var inMods = await fileSystem.ExistsAsync($"{activeDir}/{MobilePaths.ContentPatcherModId}.dll", cancellationToken)
                     || await fileSystem.ExistsAsync(activeDir, cancellationToken);
        var inDisabled = await fileSystem.ExistsAsync($"{disabledDir}/{MobilePaths.ContentPatcherModId}.dll", cancellationToken)
                         || await fileSystem.ExistsAsync(disabledDir, cancellationToken);
        settings.ModInstalled = inMods || inDisabled;
        settings.ModEnabledInLoader = inMods;

        foreach (var legacyId in MobilePaths.LegacySkinModIds)
        {
            var legacyDir = $"{loaderRoot}/{MobilePaths.ModsRelative}/{legacyId}";
            if (await fileSystem.ExistsAsync($"{legacyDir}/{legacyId}.dll", cancellationToken)
                || await fileSystem.ExistsAsync($"{loaderRoot}/{MobilePaths.ModsRelative}/{legacyId}.dll", cancellationToken))
            {
                settings.ActiveLegacyMods.Add(legacyId);
            }
        }

        var modRoot = inMods ? activeDir : (inDisabled ? disabledDir : null);
        if (modRoot is null)
            return settings;

        var configPath = $"{modRoot}/config.json";
        if (!await fileSystem.ExistsAsync(configPath, cancellationToken))
            return settings;

        try
        {
            var text = await fileSystem.ReadAllTextAsync(configPath, cancellationToken);
            using var doc = JsonDocument.Parse(MobileModConfig.StripComments(text));
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object)
                return settings;

            settings.Enabled = GetBool(root, "Enabled", true);
            settings.FixCharacterFlicker = GetBool(root, "FixCharacterFlicker", true);
            settings.EnableUsmCardVideos = GetBool(root, "EnableUsmCardVideos", true);
            settings.DebugLogging = GetBool(root, "DebugLogging", false);

            if (TryGetPropertyIgnoreCase(root, "DisabledPacks", out var disabledEl) &&
                disabledEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in disabledEl.EnumerateArray())
                {
                    if (item.ValueKind == JsonValueKind.String)
                    {
                        var val = item.GetString()?.Trim();
                        if (!string.IsNullOrEmpty(val))
                            settings.DisabledPacks.Add(val);
                    }
                }
            }

            if (TryGetPropertyIgnoreCase(root, "PackOptions", out var optsEl) &&
                optsEl.ValueKind == JsonValueKind.Object)
            {
                foreach (var packProp in optsEl.EnumerateObject())
                {
                    if (packProp.Value.ValueKind != JsonValueKind.Object) continue;
                    var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                    foreach (var kv in packProp.Value.EnumerateObject())
                    {
                        dict[kv.Name] = kv.Value.ValueKind == JsonValueKind.String
                            ? kv.Value.GetString() ?? ""
                            : kv.Value.ToString();
                    }
                    if (dict.Count > 0)
                        settings.PackOptions[packProp.Name] = dict;
                }
            }
        }
        catch (Exception ex)
        {
            issues.Add($"ContentPatcherMod 的 config.json 解析失败：{ex.Message}");
        }

        return settings;
    }

    private async Task<MobileOperationResult> WriteSettingsCoreAsync(
        IDeviceFileSystem fileSystem,
        string loaderRoot,
        MobileContentPackSettings settings,
        CancellationToken cancellationToken)
    {
        var activeDir = $"{loaderRoot}/{MobilePaths.ModsRelative}/{MobilePaths.ContentPatcherModId}";
        var disabledDir = $"{loaderRoot}/{MobilePaths.DisabledModsRelative}/{MobilePaths.ContentPatcherModId}";
        var modRoot = await fileSystem.ExistsAsync(activeDir, cancellationToken)
            ? activeDir
            : await fileSystem.ExistsAsync(disabledDir, cancellationToken)
                ? disabledDir
                : activeDir;

        var configPath = $"{modRoot}/config.json";
        JsonObject rootObj;
        JsonNode? preservedComments = null;

        if (await fileSystem.ExistsAsync(configPath, cancellationToken))
        {
            var raw = await fileSystem.ReadAllTextAsync(configPath, cancellationToken);
            rootObj = ParseJsonObjectOrEmpty(raw);
            preservedComments = rootObj["_comments"]?.DeepClone();
            rootObj.Remove("_comments");
        }
        else
        {
            if (await MobileDeviceAccess.DescribeLoaderWritabilityAsync(fileSystem, loaderRoot, cancellationToken)
                is { } blocked)
                return MobileOperationResult.Fail(blocked);
            await fileSystem.MakeDirectoriesAsync(modRoot, cancellationToken);
            rootObj = new JsonObject();
        }

        // 保留其它未知字段，规范写入已知键
        foreach (var existingKey in rootObj.Select(kv => kv.Key).ToList())
        {
            if (KnownConfigKeys.Contains(existingKey))
                rootObj.Remove(existingKey);
        }

        rootObj["Enabled"] = settings.Enabled;
        rootObj["FixCharacterFlicker"] = settings.FixCharacterFlicker;
        rootObj["EnableUsmCardVideos"] = settings.EnableUsmCardVideos;
        rootObj["DebugLogging"] = settings.DebugLogging;

        var disabledArr = new JsonArray();
        foreach (var id in settings.DisabledPacks
                     .Select(x => x.Trim())
                     .Where(x => !string.IsNullOrEmpty(x))
                     .Distinct(StringComparer.OrdinalIgnoreCase))
        {
            disabledArr.Add(JsonValue.Create(id));
        }
        rootObj["DisabledPacks"] = disabledArr;

        var optsObj = new JsonObject();
        foreach (var (packId, inner) in settings.PackOptions)
        {
            var innerObj = new JsonObject();
            foreach (var (k, v) in inner)
                innerObj[k] = JsonValue.Create(v);
            optsObj[packId] = innerObj;
        }
        rootObj["PackOptions"] = optsObj;

        if (preservedComments is not null)
            rootObj["_comments"] = preservedComments;

        var bytes = Encoding.UTF8.GetBytes(rootObj.ToJsonString(JsonWriteOptions) + "\n");
        await fileSystem.WriteAllBytesAsync(configPath, bytes, cancellationToken);

        var readback = await fileSystem.ReadAllBytesAsync(configPath, cancellationToken);
        if (!readback.AsSpan().SequenceEqual(bytes))
            return MobileOperationResult.Fail("回读校验失败：设备上的 ContentPatcher config.json 与写入内容不一致");

        return new MobileOperationResult
        {
            Ok = true,
            Message = "已保存配置",
            Detail = configPath,
        };
    }

    private async Task<MobileContentPackSummary?> ReadPackSummaryAsync(
        IDeviceFileSystem fileSystem,
        string packDir,
        string folderName,
        HashSet<string> disabledSet,
        Dictionary<string, Dictionary<string, string>> allPackOptions,
        CancellationToken cancellationToken)
    {
        var manifestPath = $"{packDir}/manifest.json";
        var contentPath = $"{packDir}/content.json";
        var hasManifest = await fileSystem.ExistsAsync(manifestPath, cancellationToken);
        var hasContent = await fileSystem.ExistsAsync(contentPath, cancellationToken);
        if (!hasManifest && !hasContent)
            return null;

        var summary = new MobileContentPackSummary
        {
            FolderName = folderName,
            Id = folderName,
            Name = folderName,
            Enabled = !disabledSet.Contains(folderName),
        };

        if (!hasManifest || !hasContent)
        {
            summary.ParseError = !hasManifest ? "缺少 manifest.json" : "缺少 content.json";
            return summary;
        }

        try
        {
            var mText = await fileSystem.ReadAllTextAsync(manifestPath, cancellationToken);
            var cText = await fileSystem.ReadAllTextAsync(contentPath, cancellationToken);

            using var mDoc = JsonDocument.Parse(MobileModConfig.StripComments(mText));
            var mRoot = mDoc.RootElement;
            var id = GetString(mRoot, "Id", "id");
            if (string.IsNullOrWhiteSpace(id)) id = folderName;

            summary.Id = id;
            summary.Name = GetString(mRoot, "Name", "name");
            if (string.IsNullOrWhiteSpace(summary.Name)) summary.Name = id;
            summary.Author = GetString(mRoot, "Author", "author");
            summary.Version = GetString(mRoot, "Version", "version");
            if (string.IsNullOrWhiteSpace(summary.Version)) summary.Version = "1.0.0";
            summary.Description = GetString(mRoot, "Description", "description");
            summary.License = GetString(mRoot, "License", "license");
            summary.Enabled = !disabledSet.Contains(id) && !disabledSet.Contains(folderName);

            if (TryGetPropertyIgnoreCase(mRoot, "ConfigSchema", out var schemaEl) &&
                schemaEl.ValueKind == JsonValueKind.Object)
            {
                foreach (var prop in schemaEl.EnumerateObject())
                {
                    if (prop.Value.ValueKind != JsonValueKind.Object) continue;
                    summary.ConfigSchema[prop.Name] = new MobileContentConfigSchemaEntry
                    {
                        AllowValues = GetString(prop.Value, "AllowValues", "allowValues"),
                        Default = GetString(prop.Value, "Default", "default"),
                        AllowMultiple = GetBool(prop.Value, "AllowMultiple", false),
                        Description = GetString(prop.Value, "Description", "description"),
                    };
                }
            }

            if (allPackOptions.TryGetValue(id, out var selectedOpts) ||
                allPackOptions.TryGetValue(folderName, out selectedOpts))
            {
                foreach (var (k, v) in selectedOpts)
                    summary.SelectedOptions[k] = v;
            }

            using var cDoc = JsonDocument.Parse(MobileModConfig.StripComments(cText));
            CountRuleCategories(cDoc.RootElement, summary);
        }
        catch (Exception ex)
        {
            summary.ParseError = $"解析失败：{ex.Message}";
        }

        return summary;
    }

    private async Task<List<MobileLegacySkinCandidate>> DiscoverLegacyCandidatesCoreAsync(
        IDeviceFileSystem fileSystem,
        string loaderRoot,
        CancellationToken cancellationToken)
    {
        var list = new List<MobileLegacySkinCandidate>();

        // 1. 旧版卡面 skins/*（排除 default）
        var skinsRoot = $"{loaderRoot}/{MobilePaths.SkinsRelative}";
        if (await fileSystem.ExistsAsync(skinsRoot, cancellationToken))
        {
            foreach (var dir in (await SafeListDetailedAsync(fileSystem, skinsRoot, cancellationToken))
                     .Where(e => e.IsDirectory && !e.Name.StartsWith('.') &&
                                 !e.Name.Equals("default", StringComparison.OrdinalIgnoreCase))
                     .OrderBy(e => e.Name, StringComparer.OrdinalIgnoreCase))
            {
                var profileDir = $"{skinsRoot}/{dir.Name}";
                var files = await SafeListAsync(fileSystem, profileDir, cancellationToken);
                var imgCount = files.Count(f =>
                {
                    var ext = Path.GetExtension(f);
                    return CardMediaExtensions.Contains(ext) && !ext.Equals(".usm", StringComparison.OrdinalIgnoreCase);
                });
                var usmCount = files.Count(f => f.EndsWith(".usm", StringComparison.OrdinalIgnoreCase));
                if (imgCount == 0 && usmCount == 0)
                    continue;

                var displayName = dir.Name;
                var skinJson = $"{profileDir}/skin.json";
                if (await fileSystem.ExistsAsync(skinJson, cancellationToken))
                {
                    try
                    {
                        using var doc = JsonDocument.Parse(await fileSystem.ReadAllBytesAsync(skinJson, cancellationToken));
                        var n = GetString(doc.RootElement, "Name", "name");
                        if (!string.IsNullOrWhiteSpace(n)) displayName = n;
                    }
                    catch { }
                }

                list.Add(new MobileLegacySkinCandidate
                {
                    Kind = "card_skin",
                    Id = dir.Name,
                    Name = displayName,
                    Detail = $"{imgCount} 张卡面图片" + (usmCount > 0 ? $"，{usmCount} 个 .usm" : ""),
                });
            }
        }

        // 2. 旧版音效 audio-skins/*
        var audioRoot = $"{loaderRoot}/{MobilePaths.AudioSkinsRelative}";
        if (await fileSystem.ExistsAsync(audioRoot, cancellationToken))
        {
            foreach (var dir in (await SafeListDetailedAsync(fileSystem, audioRoot, cancellationToken))
                     .Where(e => e.IsDirectory && !e.Name.StartsWith('.'))
                     .OrderBy(e => e.Name, StringComparer.OrdinalIgnoreCase))
            {
                var schemeDir = $"{audioRoot}/{dir.Name}";
                var manifestPath = await fileSystem.ExistsAsync($"{schemeDir}/audio-scheme.json", cancellationToken)
                    ? $"{schemeDir}/audio-scheme.json"
                    : await fileSystem.ExistsAsync($"{schemeDir}/scheme.json", cancellationToken)
                        ? $"{schemeDir}/scheme.json"
                        : null;
                if (manifestPath is null) continue;

                try
                {
                    using var doc = JsonDocument.Parse(
                        MobileModConfig.StripComments(await fileSystem.ReadAllTextAsync(manifestPath, cancellationToken)));
                    var rulesCount = TryGetPropertyIgnoreCase(doc.RootElement, "Rules", out var rEl) &&
                                     rEl.ValueKind == JsonValueKind.Array
                        ? rEl.GetArrayLength()
                        : 0;
                    if (rulesCount == 0) continue;
                    var name = GetString(doc.RootElement, "Name", "name");
                    list.Add(new MobileLegacySkinCandidate
                    {
                        Kind = "audio_skin",
                        Id = dir.Name,
                        Name = string.IsNullOrWhiteSpace(name) ? dir.Name : name,
                        Detail = $"{rulesCount} 条音效/BGM 规则",
                    });
                }
                catch { }
            }
        }

        // 3. 旧版角色皮肤 character-skins/*
        var charRoot = $"{loaderRoot}/{MobilePaths.CharacterSkinsRelative}";
        if (await fileSystem.ExistsAsync(charRoot, cancellationToken))
        {
            foreach (var dir in (await SafeListDetailedAsync(fileSystem, charRoot, cancellationToken))
                     .Where(e => e.IsDirectory && !e.Name.StartsWith('.'))
                     .OrderBy(e => e.Name, StringComparer.OrdinalIgnoreCase))
            {
                var mfPath = $"{charRoot}/{dir.Name}/character-skin.json";
                if (!await fileSystem.ExistsAsync(mfPath, cancellationToken)) continue;

                try
                {
                    using var doc = JsonDocument.Parse(
                        MobileModConfig.StripComments(await fileSystem.ReadAllTextAsync(mfPath, cancellationToken)));
                    var root = doc.RootElement;
                    var name = GetString(root, "Name", "name");
                    var heroId = TryGetPropertyIgnoreCase(root, "HeroId", out var hEl) && hEl.TryGetInt32(out var h) ? h : 0;
                    var imgCount = TryGetPropertyIgnoreCase(root, "Images", out var iEl) && iEl.ValueKind == JsonValueKind.Object
                        ? iEl.EnumerateObject().Count()
                        : 0;
                    var animCount = TryGetPropertyIgnoreCase(root, "Animations", out var aEl) && aEl.ValueKind == JsonValueKind.Object
                        ? aEl.EnumerateObject().Count()
                        : 0;
                    list.Add(new MobileLegacySkinCandidate
                    {
                        Kind = "character_package",
                        Id = dir.Name,
                        Name = string.IsNullOrWhiteSpace(name) ? dir.Name : name,
                        Detail = $"Hero {heroId} · {imgCount} 张贴图 · {animCount} 套动作",
                    });
                }
                catch { }
            }
        }

        return list;
    }

    private async Task<MobileLegacyTransitionResult> TransitionLegacyModsCoreAsync(
        IDeviceFileSystem fileSystem,
        string loaderRoot,
        bool enableContentPatcher,
        CancellationToken cancellationToken)
    {
        var result = new MobileLegacyTransitionResult();
        var activeCp = $"{loaderRoot}/{MobilePaths.ModsRelative}/{MobilePaths.ContentPatcherModId}";
        var disabledCp = $"{loaderRoot}/{MobilePaths.DisabledModsRelative}/{MobilePaths.ContentPatcherModId}";
        var cpInMods = await fileSystem.ExistsAsync(activeCp, cancellationToken);
        var cpInDisabled = await fileSystem.ExistsAsync(disabledCp, cancellationToken);

        result.ContentPatcherInstalled = cpInMods || cpInDisabled;
        if (!result.ContentPatcherInstalled)
            return result;

        var canWriteDirs = await MobileDeviceAccess.DescribeLoaderWritabilityAsync(fileSystem, loaderRoot, cancellationToken) is null;

        if (canWriteDirs)
        {
            foreach (var legacyId in MobilePaths.LegacySkinModIds)
            {
                var activeDir = $"{loaderRoot}/{MobilePaths.ModsRelative}/{legacyId}";
                var disabledDir = $"{loaderRoot}/{MobilePaths.DisabledModsRelative}/{legacyId}";
                if (!await fileSystem.ExistsAsync(activeDir, cancellationToken))
                    continue;

                if (await fileSystem.ExistsAsync(disabledDir, cancellationToken))
                {
                    result.SkippedConflicts.Add(legacyId);
                    _log?.Warn($"检测到 {legacyId} 同时存在于 mods/ 与 disabled_mods/，跳过自动停用");
                    continue;
                }

                await fileSystem.MakeDirectoriesAsync($"{loaderRoot}/{MobilePaths.DisabledModsRelative}", cancellationToken);
                await fileSystem.RenameAsync(activeDir, disabledDir, cancellationToken);
                result.DisabledLegacyMods.Add(legacyId);
                _log?.Info($"已停用设备上的旧皮肤模组 {legacyId}（移至 disabled_mods/）");
            }
        }

        if (enableContentPatcher)
        {
            if (!cpInMods && cpInDisabled && canWriteDirs)
            {
                await fileSystem.MakeDirectoriesAsync($"{loaderRoot}/{MobilePaths.ModsRelative}", cancellationToken);
                await fileSystem.RenameAsync(disabledCp, activeCp, cancellationToken);
                cpInMods = true;
                result.EnabledContentPatcher = true;
                _log?.Info("已启用设备上的 ContentPatcherMod");
            }

            if (cpInMods)
            {
                var cfg = await ReadSettingsCoreAsync(fileSystem, loaderRoot, [], cancellationToken);
                if (!cfg.Enabled)
                {
                    cfg.Enabled = true;
                    var saved = await WriteSettingsCoreAsync(fileSystem, loaderRoot, cfg, cancellationToken);
                    if (saved.Ok)
                        result.EnabledContentPatcher = true;
                }
            }
        }

        return result;
    }

    private async Task<Dictionary<string, MobileWorkshopResourceRecord>> LoadWorkshopResourcesRawAsync(
        IDeviceFileSystem fileSystem,
        string loaderRoot,
        CancellationToken cancellationToken)
    {
        var map = new Dictionary<string, MobileWorkshopResourceRecord>(StringComparer.OrdinalIgnoreCase);
        var path = $"{loaderRoot}/{MobilePaths.WorkshopResourcesRelative}";
        if (!await fileSystem.ExistsAsync(path, cancellationToken))
            return map;

        try
        {
            var raw = await fileSystem.ReadAllTextAsync(path, cancellationToken);
            var parsed = JsonSerializer.Deserialize<Dictionary<string, MobileWorkshopResourceRecord>>(raw, JsonReadOptions);
            if (parsed is null) return map;
            foreach (var (key, rec) in parsed)
            {
                if (rec is null) continue;
                if (string.IsNullOrWhiteSpace(rec.Id)) rec.Id = key;
                map[rec.Id] = rec;
            }
        }
        catch (Exception ex)
        {
            _log?.Warn($"读取设备资源市场清单失败：{ex.Message}");
        }

        return map;
    }

    private static async Task<bool> IsWorkshopResourcePresentAsync(
        IDeviceFileSystem fileSystem,
        string loaderRoot,
        MobileWorkshopResourceRecord rec,
        CancellationToken cancellationToken)
    {
        switch (rec.Type.Trim().ToLowerInvariant())
        {
            case "content_pack":
            case "card_skin":
            case "character_skin":
            case "audio_skin":
                if (string.IsNullOrWhiteSpace(rec.TargetId)) return false;
                if (await fileSystem.ExistsAsync(
                        $"{loaderRoot}/{MobilePaths.ContentPacksRelative}/{rec.TargetId}/manifest.json",
                        cancellationToken))
                    return true;
                // 兼容历史上落到旧 skins/ 目录的卡面资源
                if (rec.Type.Equals("card_skin", StringComparison.OrdinalIgnoreCase))
                    return await fileSystem.ExistsAsync(
                        $"{loaderRoot}/{MobilePaths.SkinsRelative}/{rec.TargetId}", cancellationToken);
                return false;

            case "home_background":
                if (string.IsNullOrWhiteSpace(rec.TargetId)) return true;
                return await fileSystem.ExistsAsync(
                           $"{loaderRoot}/{MobilePaths.ModsRelative}/{MobilePaths.HomeBackgroundModId}/{rec.TargetId}",
                           cancellationToken)
                       || await fileSystem.ExistsAsync(
                           $"{loaderRoot}/{MobilePaths.DisabledModsRelative}/{MobilePaths.HomeBackgroundModId}/{rec.TargetId}",
                           cancellationToken);

            default:
                return true;
        }
    }

    private async Task<(string FolderName, string PackId)?> ResolvePackFolderAsync(
        IDeviceFileSystem fileSystem,
        string packsRoot,
        string folderOrPackId,
        CancellationToken cancellationToken)
    {
        if (!await fileSystem.ExistsAsync(packsRoot, cancellationToken))
            return null;

        var direct = $"{packsRoot}/{folderOrPackId}";
        if (await fileSystem.ExistsAsync(direct, cancellationToken))
        {
            var id = await TryReadPackIdAsync(fileSystem, direct, folderOrPackId, cancellationToken);
            return (folderOrPackId, id);
        }

        foreach (var entry in await SafeListDetailedAsync(fileSystem, packsRoot, cancellationToken))
        {
            if (!entry.IsDirectory || entry.Name.StartsWith('.')) continue;
            var dir = $"{packsRoot}/{entry.Name}";
            var id = await TryReadPackIdAsync(fileSystem, dir, entry.Name, cancellationToken);
            if (string.Equals(id, folderOrPackId, StringComparison.OrdinalIgnoreCase))
                return (entry.Name, id);
        }

        return null;
    }

    private static async Task<string> TryReadPackIdAsync(
        IDeviceFileSystem fileSystem,
        string packDir,
        string fallback,
        CancellationToken cancellationToken)
    {
        var manifestPath = $"{packDir}/manifest.json";
        if (!await fileSystem.ExistsAsync(manifestPath, cancellationToken))
            return fallback;
        try
        {
            var text = await fileSystem.ReadAllTextAsync(manifestPath, cancellationToken);
            using var doc = JsonDocument.Parse(MobileModConfig.StripComments(text));
            var id = GetString(doc.RootElement, "Id", "id");
            return string.IsNullOrWhiteSpace(id) ? fallback : id;
        }
        catch
        {
            return fallback;
        }
    }

    private async Task CollectRemoteFilesRecursiveAsync(
        IDeviceFileSystem fileSystem,
        string remoteDir,
        string relPrefix,
        int depth,
        List<(string RemotePath, string RelativePath)> output,
        CancellationToken cancellationToken)
    {
        if (depth > MaxPullDepth)
            throw new IOException($"设备目录嵌套超过 {MaxPullDepth} 层：{remoteDir}");
        if (output.Count > MaxDeployFiles)
            throw new IOException($"设备目录文件数超过上限（{MaxDeployFiles}）");

        var entries = await SafeListDetailedAsync(fileSystem, remoteDir, cancellationToken);
        foreach (var entry in entries)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (entry.Name is "." or ".." || entry.Name.StartsWith('.'))
                continue;
            var remoteChild = $"{remoteDir}/{entry.Name}";
            var relChild = string.IsNullOrEmpty(relPrefix) ? entry.Name : $"{relPrefix}/{entry.Name}";
            if (entry.IsDirectory)
            {
                await CollectRemoteFilesRecursiveAsync(fileSystem, remoteChild, relChild, depth + 1, output, cancellationToken);
            }
            else
            {
                output.Add((remoteChild, relChild));
            }
        }
    }

    // ============================== 工具方法 ==============================

    private sealed record LocalPackFile(string FullPath, string RelativePath, long Length);

    private static List<LocalPackFile> CollectLocalPackFiles(string rootDir)
    {
        var result = new List<LocalPackFile>();
        var fullRoot = Path.GetFullPath(rootDir);
        foreach (var file in Directory.EnumerateFiles(fullRoot, "*", SearchOption.AllDirectories)
                     .OrderBy(p => p, StringComparer.OrdinalIgnoreCase))
        {
            var rel = Path.GetRelativePath(fullRoot, file).Replace('\\', '/');
            var segments = rel.Split('/');
            if (segments.Any(s => string.IsNullOrEmpty(s) || s.StartsWith('.')))
                continue;
            result.Add(new LocalPackFile(file, rel, new FileInfo(file).Length));
        }
        return result;
    }

    private static void CountRuleCategories(JsonElement contentRoot, MobileContentPackSummary summary)
    {
        if (!TryGetPropertyIgnoreCase(contentRoot, "Changes", out var changes) ||
            changes.ValueKind != JsonValueKind.Array)
            return;

        foreach (var item in changes.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Object) continue;
            summary.TotalRules++;
            var target = GetString(item, "Target", "target");
            if (target.StartsWith("CharacterAnim:", StringComparison.OrdinalIgnoreCase))
                summary.CharacterAnimRules++;
            else if (target.StartsWith("Audio:", StringComparison.OrdinalIgnoreCase))
                summary.AudioRules++;
            else if (target.StartsWith("Video:", StringComparison.OrdinalIgnoreCase) ||
                     target.StartsWith("CardVideo:", StringComparison.OrdinalIgnoreCase))
                summary.VideoRules++;
            else if (target.StartsWith("Texture:", StringComparison.OrdinalIgnoreCase))
                summary.TextureRules++;
            else
                summary.OtherRules++;
        }
    }

    private static int CountChanges(JsonElement contentRoot) =>
        TryGetPropertyIgnoreCase(contentRoot, "Changes", out var changes) && changes.ValueKind == JsonValueKind.Array
            ? changes.GetArrayLength()
            : 0;

    private static string FormatTransitionSuffix(MobileLegacyTransitionResult transition)
    {
        var notes = new List<string>();
        if (transition.DisabledLegacyMods.Count > 0)
            notes.Add($"已自动停用旧模组 {string.Join("、", transition.DisabledLegacyMods)}");
        if (transition.EnabledContentPatcher)
            notes.Add("已启用 ContentPatcherMod");
        return notes.Count > 0 ? $"（{string.Join("，", notes)}）" : "";
    }

    private static string SanitizeFolderName(string raw)
    {
        var sb = new StringBuilder(raw.Length);
        foreach (var ch in raw.Trim())
        {
            if (char.IsLetterOrDigit(ch) || ch is '.' or '_' or '-')
                sb.Append(ch);
            else
                sb.Append('_');
        }
        var cleaned = sb.ToString().Trim('.');
        if (cleaned is "." or "..") return "";
        return cleaned.Length > 100 ? cleaned[..100] : cleaned;
    }

    private static string NormalizeRelativePath(string relative)
    {
        if (string.IsNullOrWhiteSpace(relative))
            throw new ArgumentException($"非法相对路径：{relative}");
        var trimmed = relative.Trim();
        if (trimmed.Contains(':') || trimmed.StartsWith('/') || trimmed.StartsWith('\\'))
            throw new ArgumentException($"非法相对路径：{relative}");
        var parts = trimmed.Replace('\\', '/').Split('/', StringSplitOptions.RemoveEmptyEntries);
        foreach (var part in parts)
        {
            if (part is "." or "..")
                throw new ArgumentException($"不允许相对越界路径：{relative}");
        }
        if (parts.Length == 0)
            throw new ArgumentException("相对路径不能为空");
        return string.Join('/', parts);
    }

    private static string ResolveSafeLocalPath(string rootDir, string relativePath)
    {
        var norm = NormalizeRelativePath(relativePath);
        var fullRoot = Path.GetFullPath(rootDir).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)
                       + Path.DirectorySeparatorChar;
        var full = Path.GetFullPath(Path.Combine(rootDir, norm.Replace('/', Path.DirectorySeparatorChar)));
        if (!full.StartsWith(fullRoot, StringComparison.OrdinalIgnoreCase))
            throw new UnauthorizedAccessException($"路径越界：{relativePath}");
        return full;
    }

    private static JsonObject ParseJsonObjectOrEmpty(string text)
    {
        try
        {
            return JsonNode.Parse(MobileModConfig.StripComments(text)) as JsonObject ?? new JsonObject();
        }
        catch (JsonException)
        {
            return new JsonObject();
        }
    }

    private static bool TryGetPropertyIgnoreCase(JsonElement obj, string name, out JsonElement value)
    {
        if (obj.ValueKind == JsonValueKind.Object)
        {
            if (obj.TryGetProperty(name, out value))
                return true;
            foreach (var prop in obj.EnumerateObject())
            {
                if (prop.Name.Equals(name, StringComparison.OrdinalIgnoreCase))
                {
                    value = prop.Value;
                    return true;
                }
            }
        }
        value = default;
        return false;
    }

    private static string GetString(JsonElement obj, params string[] names)
    {
        foreach (var name in names)
        {
            if (TryGetPropertyIgnoreCase(obj, name, out var el) && el.ValueKind == JsonValueKind.String)
                return el.GetString() ?? "";
        }
        return "";
    }

    private static bool GetBool(JsonElement obj, string name, bool fallback)
    {
        if (TryGetPropertyIgnoreCase(obj, name, out var el))
        {
            if (el.ValueKind == JsonValueKind.True) return true;
            if (el.ValueKind == JsonValueKind.False) return false;
        }
        return fallback;
    }

    private static async Task<IReadOnlyList<string>> SafeListAsync(
        IDeviceFileSystem fileSystem, string path, CancellationToken cancellationToken)
    {
        try { return await fileSystem.ListAsync(path, cancellationToken); }
        catch { return []; }
    }

    private static async Task<IReadOnlyList<DeviceDirectoryEntry>> SafeListDetailedAsync(
        IDeviceFileSystem fileSystem, string path, CancellationToken cancellationToken)
    {
        try { return await fileSystem.ListDetailedAsync(path, includeHidden: false, cancellationToken); }
        catch { return []; }
    }
}
