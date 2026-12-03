using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Text.Json;
using AstralParty.Toys.Models;
using AstralParty.Toys.Services.Common;
using AstralParty.Toys.Services.Speedhack;

namespace AstralParty.Toys.Services.Modding;

/// <summary>
/// <c>.mp</c>（ZIP 格式）模组方案包的导出与导入服务。
///
/// 导出内容：
/// <list type="bullet">
///   <item>方案元数据（<c>mp-manifest.json</c> + <c>profile.json</c>）；</item>
///   <item>所有模组本体、sidecar、资源与 <c>config.json</c>（<c>mods/&lt;ModId&gt;/...</c>）；</item>
///   <item>加载器配置（<c>doorstop_config.json</c> 纳入方案的字段 + 可选 <c>loader/boot-overlay.json</c>）。</item>
/// </list>
/// 导入兼容 <c>.mp</c> 与 <c>.zip</c>；不设固定 MB 上限，只检查目标磁盘剩余空间与路径/ZIP 字节一致性；
/// 目标电脑未装加载器时支持按用户选择「先安装内置加载器再导入」。
/// </summary>
public sealed class ModProfilePackageService
{
    public const string PackageExtension = ".mp";
    public const string PackageFormat = "astralparty-toys-mod-profile";
    public const string ManifestEntryName = "mp-manifest.json";
    public const string ProfileEntryName = "profile.json";
    public const string BootOverlayEntryName = "loader/boot-overlay.json";
    private const string ModsEntryPrefix = "mods/";
    private const long MaxMetadataEntryBytes = 32L * 1024 * 1024;
    private static readonly UTF8Encoding Utf8NoBom = new(false);

    private static readonly HashSet<string> TransientFileNames = new(StringComparer.OrdinalIgnoreCase)
    {
        ".DS_Store", "Thumbs.db", "desktop.ini"
    };

    private static readonly HashSet<string> TransientExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".log", ".tmp"
    };

    private readonly ModManager _modManager;
    private readonly ModProfileService _profileService;
    private readonly ModRollbackJournal _journal;

    public ModProfilePackageService(ModManager modManager, string? gameDirectory = null)
    {
        _modManager = modManager;
        var resolved = string.IsNullOrWhiteSpace(gameDirectory)
            ? (_modManager.GetStoredGameDirectory() ?? "")
            : gameDirectory.Trim();
        GameDirectory = resolved;
        _profileService = new ModProfileService(modManager, resolved);
        _journal = new ModRollbackJournal(modManager);
    }

    public string GameDirectory { get; }

    /// <summary>测试注入：把旧文件送进回收站的动作（默认走 <see cref="RecycleBinHelper.TryRecycleFile"/>）。</summary>
    internal Func<string, (bool Recycled, string Error)>? RecycleFileHook { get; set; }

    // ============================== 导出 ==============================

    public ModProfilePackageExportResult Export(string destinationPath, ModProfilePackageExportOptions? options = null)
    {
        options ??= new ModProfilePackageExportOptions();
        if (string.IsNullOrWhiteSpace(GameDirectory) || !Directory.Exists(GameDirectory))
            throw new InvalidOperationException("还没有选择有效的游戏目录，无法导出方案包。");
        if (string.IsNullOrWhiteSpace(destinationPath))
            throw new ArgumentException("请指定导出文件路径。");

        ModProfile profile;
        var savedName = (options.ProfileName ?? "").Trim();
        if (savedName.Length > 0)
        {
            profile = _profileService.GetProfileCopy(savedName)
                      ?? throw new InvalidOperationException($"找不到方案「{savedName}」。");
        }
        else
        {
            var defaultName = string.IsNullOrWhiteSpace(options.ExportName)
                ? Path.GetFileNameWithoutExtension(destinationPath)
                : options.ExportName;
            profile = _profileService.BuildCurrentSnapshot(defaultName, options.Note);
        }

        // 确保所有模组配置与加载器配置都被完整带出
        var installedByName = _modManager.GetInstalledMods(GameDirectory)
            .Where(m => !string.IsNullOrWhiteSpace(m.Name))
            .ToDictionary(m => m.Name, m => m, StringComparer.OrdinalIgnoreCase);

        foreach (var mod in profile.Mods)
        {
            if (mod.Config is null && installedByName.TryGetValue(mod.Name, out var installed))
            {
                var (text, hasBom) = ReadConfigText(installed.FileName);
                mod.Config = text;
                mod.ConfigHasBom = hasBom;
            }
        }
        if (profile.Mods.Any(m => m.Config is not null))
            profile.IncludesConfigs = true;

        var loaderConfigPath = _modManager.LoaderConfigPath(GameDirectory);
        if (!profile.IncludesLoader && File.Exists(loaderConfigPath))
        {
            profile.Loader = ModProfileLoaderSettings.From(_modManager.ReadLoaderConfig(GameDirectory));
            profile.IncludesLoader = true;
        }

        var bootOverlayPath = _modManager.BootOverlayConfigPath(GameDirectory);
        var hasBootOverlay = File.Exists(bootOverlayPath);

        var builtInSet = new HashSet<string>(ModManager.BuiltInModIds, StringComparer.OrdinalIgnoreCase);
        var modPlans = new List<ExportModPayload>();
        var result = new ModProfilePackageExportResult
        {
            DestinationPath = Path.GetFullPath(destinationPath),
            ProfileName = profile.Name,
            ModCount = profile.Mods.Count,
            EnabledCount = profile.Mods.Count(m => m.Enabled),
            IncludesLoader = profile.IncludesLoader,
            IncludesBootOverlay = hasBootOverlay
        };

        long estimatedBytes = 256 * 1024;
        if (hasBootOverlay) estimatedBytes += new FileInfo(bootOverlayPath).Length;

        foreach (var mod in profile.Mods.OrderBy(m => m.Name, StringComparer.OrdinalIgnoreCase))
        {
            var isBuiltIn = builtInSet.Contains(mod.Name);
            installedByName.TryGetValue(mod.Name, out var installed);
            var includeBinary = installed is not null && (options.IncludeBuiltInBinaries || !isBuiltIn);

            var payload = new ExportModPayload
            {
                ProfileMod = mod,
                Installed = installed,
                IsBuiltIn = isBuiltIn,
                IncludeBinary = includeBinary
            };

            if (installed is null)
            {
                result.MissingBinaries.Add(mod.Name);
                result.Warnings.Add($"模组「{mod.Name}」当前未安装在游戏目录中，包内仅保存它的启用状态与配置。");
            }
            else if (includeBinary)
            {
                CollectModFiles(installed, mod, payload);
                estimatedBytes += payload.Files.Sum(f => f.Length);
                if (payload.ConfigBytes is not null) estimatedBytes += payload.ConfigBytes.LongLength;
                result.ExportedBinaryCount++;
            }

            if (mod.Config is not null) result.ConfigCount++;
            modPlans.Add(payload);
        }

        var fullDest = Path.GetFullPath(destinationPath);
        Directory.CreateDirectory(Path.GetDirectoryName(fullDest)!);
        ImportLimits.EnsureFreeSpace(fullDest, estimatedBytes);

        var manifest = new ModProfilePackageManifest
        {
            SchemaVersion = 1,
            Format = PackageFormat,
            ExportedAtUtc = DateTime.UtcNow.ToString("o"),
            ToysVersion = typeof(ModProfilePackageService).Assembly.GetName().Version?.ToString() ?? "",
            LoaderVersion = ModManager.ReadInstalledVersion(GameDirectory),
            SdkVersion = ModManager.TryReadInstalledSdkVersion(GameDirectory, out var sdk) ? sdk : "",
            ProfileName = profile.Name,
            Note = profile.Note,
            IncludesConfigs = profile.IncludesConfigs,
            IncludesLoader = profile.IncludesLoader,
            IncludesBootOverlay = hasBootOverlay
        };

        foreach (var payload in modPlans)
        {
            var entry = new ModProfilePackageModEntry
            {
                ModId = payload.ProfileMod.Name,
                Id = !string.IsNullOrWhiteSpace(payload.Installed?.Id) ? payload.Installed!.Id : payload.ProfileMod.Id,
                DisplayName = payload.Installed?.DisplayName is { Length: > 0 } dn ? dn : payload.ProfileMod.Name,
                Version = !string.IsNullOrWhiteSpace(payload.Installed?.Version) ? payload.Installed!.Version : payload.ProfileMod.Version,
                SdkVersion = payload.Installed?.SdkVersion ?? "",
                Platforms = payload.Installed?.Platforms.ToList() ?? new List<string>(),
                Enabled = payload.ProfileMod.Enabled,
                HasConfig = payload.ProfileMod.Config is not null || payload.ConfigBytes is not null,
                IsBuiltIn = payload.IsBuiltIn,
                MissingBinary = !payload.IncludeBinary,
                FileCount = payload.Files.Count + (payload.ConfigBytes is not null && payload.IncludeBinary ? 1 : 0),
                TotalBytes = payload.Files.Sum(f => f.Length) + (payload.ConfigBytes?.LongLength ?? 0)
            };
            foreach (var file in payload.Files)
            {
                entry.Files.Add(new ModProfilePackageFileEntry { RelativePath = file.RelativePath, Size = file.Length });
            }
            if (payload.ConfigBytes is not null && payload.IncludeBinary)
            {
                entry.Files.Add(new ModProfilePackageFileEntry
                {
                    RelativePath = ModManager.ModConfigFileName,
                    Size = payload.ConfigBytes.LongLength
                });
            }
            manifest.Mods.Add(entry);
        }

        var tempPath = fullDest + "." + Guid.NewGuid().ToString("N") + ".partial";
        try
        {
            using (var archive = ZipFile.Open(tempPath, ZipArchiveMode.Create))
            {
                WriteJsonEntry(archive, ManifestEntryName, manifest);
                WriteJsonEntry(archive, ProfileEntryName, profile);

                if (hasBootOverlay)
                {
                    archive.CreateEntryFromFile(bootOverlayPath, BootOverlayEntryName, CompressionLevel.Optimal);
                }

                foreach (var payload in modPlans)
                {
                    if (!payload.IncludeBinary) continue;
                    var modPrefix = ModsEntryPrefix + payload.ProfileMod.Name + "/";
                    foreach (var file in payload.Files)
                    {
                        var entryName = modPrefix + file.RelativePath;
                        if (file.OverrideBytes is not null)
                        {
                            WriteBytesEntry(archive, entryName, file.OverrideBytes);
                        }
                        else
                        {
                            archive.CreateEntryFromFile(file.FullPath, entryName, CompressionLevel.Optimal);
                        }
                    }
                    if (payload.ConfigBytes is not null)
                    {
                        WriteBytesEntry(archive, modPrefix + ModManager.ModConfigFileName, payload.ConfigBytes);
                    }
                }
            }
            File.Move(tempPath, fullDest, overwrite: true);
        }
        finally
        {
            if (File.Exists(tempPath))
            {
                try { File.Delete(tempPath); } catch { }
            }
        }

        result.PackageBytes = new FileInfo(fullDest).Length;
        ToysLog.Info("mods",
            $"已导出模组方案包 {Path.GetFileName(fullDest)}（{result.ModCount} 个模组，{ImportLimits.FormatSize(result.PackageBytes)}）");
        return result;
    }

    // ============================== 预检 ==============================

    public ModProfilePackageInspection Inspect(string sourcePath)
    {
        using var prepared = PreparePackage(sourcePath);
        var inspection = new ModProfilePackageInspection
        {
            SourcePath = sourcePath,
            SourceName = Path.GetFileName(sourcePath),
            ProfileName = prepared.Profile.Name,
            Note = prepared.Profile.Note,
            ExportedAtUtc = prepared.Manifest.ExportedAtUtc,
            SourceLoaderVersion = prepared.Manifest.LoaderVersion,
            SourceSdkVersion = prepared.Manifest.SdkVersion,
            IncludesLoader = prepared.Profile.IncludesLoader,
            IncludesBootOverlay = prepared.BootOverlayEntry is not null,
            TotalDeclaredBytes = prepared.TotalDeclaredBytes
        };

        if (string.IsNullOrWhiteSpace(GameDirectory) || !Directory.Exists(GameDirectory))
        {
            inspection.Blocked = true;
            inspection.BlockReason = "还没有选择有效的游戏目录，请先到「设置 → 游戏目录」设置。";
            return inspection;
        }

        if (SpeedhackManager.IsGameRunning())
        {
            inspection.Blocked = true;
            inspection.BlockReason = "游戏正在运行：请先完全退出游戏再导入模组方案包。";
            return inspection;
        }

        try
        {
            ImportLimits.EnsureFreeSpace(GameDirectory, prepared.TotalDeclaredBytes + 4L * 1024 * 1024);
        }
        catch (Exception ex)
        {
            inspection.Blocked = true;
            inspection.BlockReason = ex.Message;
            return inspection;
        }

        var hasLoaderDir = ModManager.HasLoaderDirectory(GameDirectory);
        var versionDllPath = Path.Combine(GameDirectory, ModManager.LoaderDllName);
        var hasVersionDll = File.Exists(versionDllPath);
        var hasExe = SpeedhackManager.ContainsGameExe(GameDirectory) is not null;

        string targetSdkVersion;
        if (!hasLoaderDir)
        {
            inspection.NeedsLoaderInstall = true;
            inspection.EmbeddedLoaderVersion = ModManager.BundleLoaderVersion;
            inspection.CanInstallEmbeddedLoader = ModManager.HasEmbeddedPackage && hasExe;
            inspection.HasUnmanagedVersionDll = hasVersionDll
                && string.IsNullOrEmpty(_modManager.ClassifyLoaderOrigin(GameDirectory, versionDllPath));
            targetSdkVersion = ModManager.BundleSdkVersion;

            if (!hasExe)
            {
                inspection.Blocked = true;
                inspection.BlockReason = "当前游戏目录里没有找到游戏主程序（.exe），无法自动安装加载器。";
            }
            else if (!ModManager.HasEmbeddedPackage)
            {
                inspection.Blocked = true;
                inspection.BlockReason = "当前游戏目录未安装加载器，且程序集缺少内置加载器发布包。";
            }
            else
            {
                inspection.Warnings.Add(
                    $"当前游戏目录未安装加载器，可以在导入时一键先安装内置 CesiumLoader v{ModManager.BundleLoaderVersion}。");
            }
        }
        else
        {
            targetSdkVersion = ModManager.TryReadInstalledSdkVersion(GameDirectory, out var sdk) ? sdk : "";
            if (!hasVersionDll)
            {
                inspection.LoaderDisabledWarning = true;
                inspection.Warnings.Add("当前加载器处于停用或缺少 version.dll 状态，导入后需恢复加载器才会生效。");
            }
        }

        inspection.TargetSdkVersion = targetSdkVersion;

        var installedByName = _modManager.GetInstalledMods(GameDirectory)
            .Where(m => !string.IsNullOrWhiteSpace(m.Name))
            .ToDictionary(m => m.Name, m => m, StringComparer.OrdinalIgnoreCase);

        var packageModNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var item in prepared.Mods)
        {
            packageModNames.Add(item.ModId);
            installedByName.TryGetValue(item.ModId, out var installed);
            var installedEnabled = installed is not null && !installed.DisabledFolder && installed.Enabled;
            var installedVersion = installed?.Version ?? "";

            var isDowngrade = false;
            var isUpgrade = false;
            string action;
            if (item.MissingBinary)
            {
                action = "metadataOnly";
            }
            else if (installed is null)
            {
                action = "install";
            }
            else if (installedVersion.Length > 0 && item.Version.Length > 0)
            {
                var cmp = ModManager.CompareSemVer(item.Version, installedVersion);
                if (cmp < 0)
                {
                    isDowngrade = true;
                    action = "downgrade";
                }
                else if (cmp > 0)
                {
                    isUpgrade = true;
                    action = "upgrade";
                }
                else
                {
                    action = "same";
                }
            }
            else
            {
                action = "same";
            }

            var sdkIncompatible = !item.MissingBinary
                                  && ModManager.IsSdkIncompatible(item.SdkVersion, targetSdkVersion);

            var localConfigExists = installed is not null
                                    && _modManager.ModConfigPath(GameDirectory, installed.FileName) is not null;
            var hasConfig = item.ConfigText is not null || item.ConfigEntry is not null;

            if (isDowngrade) inspection.HasDowngrade = true;
            if (sdkIncompatible) inspection.HasSdkIncompatible = true;

            inspection.Mods.Add(new ModProfilePackageInspectMod
            {
                ModId = item.ModId,
                DisplayName = item.DisplayName,
                PackageVersion = item.Version,
                InstalledVersion = installedVersion,
                SdkVersion = item.SdkVersion,
                TargetEnabled = item.Enabled,
                Installed = installed is not null,
                InstalledEnabled = installedEnabled,
                Action = action,
                IsUpgrade = isUpgrade,
                IsDowngrade = isDowngrade,
                SdkIncompatible = sdkIncompatible,
                HasConfig = hasConfig,
                ConfigWillOverwrite = hasConfig && localConfigExists,
                IsBuiltIn = item.IsBuiltIn,
                MissingBinary = item.MissingBinary,
                TotalBytes = item.TotalDeclaredBytes
            });
        }

        foreach (var extra in installedByName.Values.OrderBy(m => m.Name, StringComparer.OrdinalIgnoreCase))
        {
            if (!packageModNames.Contains(extra.Name))
                inspection.ExtraLocalMods.Add(extra.DisplayName.Length > 0 ? $"{extra.DisplayName} ({extra.Name})" : extra.Name);
        }

        var (conflict, suggested) = _profileService.CheckImportedProfileName(prepared.Profile.Name);
        inspection.HasProfileNameConflict = conflict;
        inspection.SuggestedProfileName = suggested;

        if (inspection.HasSdkIncompatible)
        {
            var incompatible = inspection.Mods.Where(m => m.SdkIncompatible)
                .Select(m => $"{m.DisplayName}(要求 SDK {m.SdkVersion})");
            inspection.Warnings.Add(
                $"以下模组要求的 SDK 高于目标加载器（当前 {targetSdkVersion}）：{string.Join("、", incompatible)}。");
        }

        return inspection;
    }

    // ============================== 导入 ==============================

    public ModProfilePackageImportResult Import(
        ModProfilePackageImportOptions options,
        ModManager.LoaderProgressCallback? progress = null)
    {
        if (options is null) throw new ArgumentNullException(nameof(options));
        if (string.IsNullOrWhiteSpace(GameDirectory) || !Directory.Exists(GameDirectory))
            throw new InvalidOperationException("还没有选择有效的游戏目录，无法导入方案包。");
        if (SpeedhackManager.IsGameRunning())
            throw new InvalidOperationException("游戏正在运行：请先完全退出游戏再导入模组方案包。");

        using var prepared = PreparePackage(options.SourcePath);
        ImportLimits.EnsureFreeSpace(GameDirectory, prepared.TotalDeclaredBytes + 4L * 1024 * 1024);

        var result = new ModProfilePackageImportResult();

        if (!ModManager.HasLoaderDirectory(GameDirectory))
        {
            if (!options.InstallEmbeddedLoader)
                throw new InvalidOperationException("当前游戏目录尚未安装加载器，请勾选并选择「安装内置加载器并导入」。");

            progress?.Invoke("install", 5, "正在安装内置加载器…");
            var loaderResult = _modManager.Install(
                GameDirectory,
                overwriteDll: options.OverwriteUnmanagedDll,
                allowDowngrade: false,
                progress: progress);
            result.InstalledLoader = true;
            result.InstalledLoaderVersion = loaderResult.Version;
            result.Applied.Add($"安装内置加载器 v{loaderResult.Version}");
        }

        if (!ModManager.HasLoaderDirectory(GameDirectory))
            throw new InvalidOperationException("加载器安装后仍未检测到 AstralParty_ModLoader 目录，已中止导入。");

        var installedByName = _modManager.GetInstalledMods(GameDirectory)
            .Where(m => !string.IsNullOrWhiteSpace(m.Name))
            .ToDictionary(m => m.Name, m => m, StringComparer.OrdinalIgnoreCase);

        if (!options.AllowDowngrade)
        {
            var downgrades = new List<string>();
            foreach (var item in prepared.Mods)
            {
                if (item.MissingBinary) continue;
                if (!installedByName.TryGetValue(item.ModId, out var installed)) continue;
                if (installed.Version.Length > 0 && item.Version.Length > 0
                    && ModManager.CompareSemVer(item.Version, installed.Version) < 0)
                {
                    downgrades.Add($"{item.DisplayName} 已装 v{installed.Version} → 包内 v{item.Version}");
                }
            }
            if (downgrades.Count > 0)
                throw new InvalidOperationException(
                    "方案包内有模组版本比本机已装的更旧：" + string.Join("、", downgrades) + "。请确认允许降级后再导入。");
        }

        if (ModManager.TryReadInstalledSdkVersion(GameDirectory, out var installedSdk))
        {
            var blocked = prepared.Mods
                .Where(m => !m.MissingBinary && ModManager.IsSdkIncompatible(m.SdkVersion, installedSdk))
                .Select(m => $"{m.DisplayName} 要求 SDK {m.SdkVersion}")
                .ToList();
            if (blocked.Count > 0)
                throw new InvalidOperationException(
                    $"当前加载器 SDK 版本（{installedSdk}）低于方案包要求：{string.Join("、", blocked)}。请先更新加载器。");
        }

        var saveMode = (options.ProfileConflictMode ?? "rename").Trim().ToLowerInvariant();
        using var op = BeginRollbackSafely(
            prepared.Profile.Name,
            includeLoader: options.ApplyLoaderConfig && prepared.Profile.IncludesLoader,
            includeBootOverlay: options.ApplyBootOverlay && prepared.BootOverlayEntry is not null);

        try
        {
            var modsDir = ModManager.ModsRoot(GameDirectory);
            var disabledDir = ModManager.DisabledModsRoot(GameDirectory);
            Directory.CreateDirectory(modsDir);
            Directory.CreateDirectory(disabledDir);

            var installedCount = 0;
            var configCount = 0;
            var totalMods = Math.Max(1, prepared.Mods.Count);
            var index = 0;

            foreach (var item in prepared.Mods)
            {
                index++;
                progress?.Invoke("import", 30 + (int)(60.0 * index / totalMods), $"正在导入模组 {item.DisplayName}…");
                installedByName.TryGetValue(item.ModId, out var existing);

                if (item.MissingBinary)
                {
                    if (existing is not null)
                    {
                        var existingEnabled = !existing.DisabledFolder && existing.Enabled;
                        if (existingEnabled != item.Enabled)
                            _modManager.ToggleMod(GameDirectory, existing.FileName, item.Enabled);
                        if (options.OverwriteConfigs && item.ConfigText is not null)
                        {
                            _modManager.WriteModConfigText(GameDirectory, existing.FileName, item.ConfigText, item.ConfigHasBom);
                            configCount++;
                        }
                        installedCount++;
                    }
                    else
                    {
                        result.Skipped.Add($"模组 {item.DisplayName}（包内不含本体且本机未安装，已跳过）");
                    }
                    continue;
                }

                InstallSingleModFromPackage(item, existing, options.OverwriteConfigs, result);
                installedCount++;
                if (item.ConfigText is not null || item.ConfigEntry is not null)
                {
                    if (options.OverwriteConfigs || existing is null || _modManager.ModConfigPath(GameDirectory, item.ModId + ".dll") is null)
                        configCount++;
                }
            }

            if (installedCount > 0)
                result.Applied.Add($"导入并同步 {installedCount} 个模组");
            if (configCount > 0 && options.OverwriteConfigs)
                result.Applied.Add($"写入 {configCount} 份模组配置");

            if (options.DisableExtraMods)
            {
                var pkgIds = new HashSet<string>(prepared.Mods.Select(m => m.ModId), StringComparer.OrdinalIgnoreCase);
                var toDisable = _modManager.GetInstalledMods(GameDirectory)
                    .Where(m => !pkgIds.Contains(m.Name) && (!m.DisabledFolder || m.Enabled))
                    .Select(m => m.FileName)
                    .ToList();
                if (toDisable.Count > 0)
                {
                    var (ok, failed) = _modManager.ToggleMods(GameDirectory, toDisable, enabled: false);
                    if (ok > 0) result.Applied.Add($"停用方案外 {ok} 个模组");
                    foreach (var f in failed) result.Failed.Add($"停用方案外模组失败：{f}");
                }
            }

            if (options.ApplyLoaderConfig && prepared.Profile.IncludesLoader)
            {
                var loaderPath = _modManager.LoaderConfigPath(GameDirectory);
                if (File.Exists(loaderPath))
                {
                    var loaderCfg = _modManager.ReadLoaderConfig(GameDirectory);
                    prepared.Profile.Loader.ApplyTo(loaderCfg);
                    _modManager.SaveLoaderConfig(GameDirectory, loaderCfg);
                    result.Applied.Add("加载器设置（doorstop_config.json）");
                }
                else
                {
                    result.Skipped.Add("加载器配置文件不存在（跳过 doorstop_config.json）");
                }
            }

            if (options.ApplyBootOverlay && prepared.BootOverlayEntry is not null)
            {
                var overlayPath = _modManager.BootOverlayConfigPath(GameDirectory);
                Directory.CreateDirectory(Path.GetDirectoryName(overlayPath)!);
                ExtractEntryAtomically(prepared.BootOverlayEntry, overlayPath);
                result.Applied.Add("加载界面配置（boot-overlay.json）");
            }

            if (saveMode != "skip")
            {
                var savedName = _profileService.UpsertImportedProfile(
                    prepared.Profile,
                    saveMode,
                    setActive: true,
                    externalOp: op);
                result.SavedProfileName = savedName;
                if (!string.IsNullOrEmpty(savedName))
                    result.Applied.Add($"保存为本地方案「{savedName}」");
            }

            result.Ok = result.Failed.Count == 0;
            result.Message = result.Ok
                ? $"已导入模组方案「{(result.SavedProfileName.Length > 0 ? result.SavedProfileName : prepared.Profile.Name)}」，重启游戏后生效。"
                : "模组方案导入部分完成，请查看失败项；可在「历史与回滚」中撤销。";

            progress?.Invoke("done", 100, "模组方案导入完成");
            ToysLog.Info("mods",
                $"导入模组方案包 {Path.GetFileName(options.SourcePath)} 完成：{installedCount} 个模组，ok={result.Ok}");
            return result;
        }
        finally
        {
            op?.Commit();
        }
    }

    // ============================== 内部：导出辅助 ==============================

    private (string? Text, bool HasBom) ReadConfigText(string fileName)
    {
        var path = _modManager.ModConfigPath(GameDirectory, fileName);
        if (path is null || !File.Exists(path)) return (null, false);
        try
        {
            var bytes = File.ReadAllBytes(path);
            var bom = bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF;
            return (Utf8NoBom.GetString(bytes, bom ? 3 : 0, bytes.Length - (bom ? 3 : 0)), bom);
        }
        catch
        {
            return (null, false);
        }
    }

    private void CollectModFiles(ModEntryInfo installed, ModProfileMod profileMod, ExportModPayload payload)
    {
        var modsDir = ModManager.ModsRoot(GameDirectory);
        var (dllPath, dirName, root) = ModManager.ResolveModPath(modsDir, installed.FileName);
        if (dllPath is null || !File.Exists(dllPath)) return;

        var sidecarName = profileMod.Name + ".json";
        if (!string.IsNullOrEmpty(dirName))
        {
            var modFolder = Path.Combine(root, dirName);
            foreach (var file in Directory.EnumerateFiles(modFolder, "*", SearchOption.AllDirectories)
                         .OrderBy(f => f, StringComparer.OrdinalIgnoreCase))
            {
                if ((File.GetAttributes(file) & FileAttributes.ReparsePoint) != 0) continue;
                var rel = Path.GetRelativePath(modFolder, file).Replace('\\', '/');
                if (ShouldExcludeModFile(profileMod.Name, rel)) continue;
                if (rel.Equals(ModManager.ModConfigFileName, StringComparison.OrdinalIgnoreCase))
                {
                    if (profileMod.Config is null)
                    {
                        var raw = File.ReadAllBytes(file);
                        var bom = raw.Length >= 3 && raw[0] == 0xEF && raw[1] == 0xBB && raw[2] == 0xBF;
                        profileMod.Config = Utf8NoBom.GetString(raw, bom ? 3 : 0, raw.Length - (bom ? 3 : 0));
                        profileMod.ConfigHasBom = bom;
                    }
                    continue;
                }

                byte[]? overrideBytes = null;
                if (rel.Equals(sidecarName, StringComparison.OrdinalIgnoreCase))
                {
                    var text = File.ReadAllText(file);
                    overrideBytes = Encoding.UTF8.GetBytes(ModManager.SetJsonBool(text, "enabled", profileMod.Enabled));
                }

                payload.Files.Add(new ExportFileEntry
                {
                    FullPath = file,
                    RelativePath = rel,
                    Length = overrideBytes?.LongLength ?? new FileInfo(file).Length,
                    OverrideBytes = overrideBytes
                });
            }
        }
        else
        {
            // 旧版平铺布局：归一化成 <ModId>/<ModId>.dll + <ModId>.json
            payload.Files.Add(new ExportFileEntry
            {
                FullPath = dllPath,
                RelativePath = installed.FileName,
                Length = new FileInfo(dllPath).Length
            });
            var sidecarPath = Path.ChangeExtension(dllPath, ".json");
            if (File.Exists(sidecarPath))
            {
                var text = File.ReadAllText(sidecarPath);
                var bytes = Encoding.UTF8.GetBytes(ModManager.SetJsonBool(text, "enabled", profileMod.Enabled));
                payload.Files.Add(new ExportFileEntry
                {
                    FullPath = sidecarPath,
                    RelativePath = sidecarName,
                    Length = bytes.LongLength,
                    OverrideBytes = bytes
                });
            }
        }

        if (profileMod.Config is not null)
        {
            var body = Utf8NoBom.GetBytes(profileMod.Config);
            if (profileMod.ConfigHasBom)
            {
                var withBom = new byte[3 + body.Length];
                withBom[0] = 0xEF;
                withBom[1] = 0xBB;
                withBom[2] = 0xBF;
                Buffer.BlockCopy(body, 0, withBom, 3, body.Length);
                payload.ConfigBytes = withBom;
            }
            else
            {
                payload.ConfigBytes = body;
            }
        }
    }

    private static bool ShouldExcludeModFile(string modId, string relativePath)
    {
        var segments = relativePath.Split('/');
        if (ModManager.IsModPackageJunk(segments)) return true;
        var fileName = segments[^1];
        if (TransientFileNames.Contains(fileName)) return true;
        if (TransientExtensions.Contains(Path.GetExtension(fileName))) return true;
        if (modId.Equals("CharacterSkinMod", StringComparison.OrdinalIgnoreCase)
            && relativePath.Equals("status.json", StringComparison.OrdinalIgnoreCase))
            return true;
        return false;
    }

    private static void WriteJsonEntry<T>(ZipArchive archive, string entryName, T value)
    {
        var bytes = JsonSerializer.SerializeToUtf8Bytes(value, ModProfileJson.Options);
        WriteBytesEntry(archive, entryName, bytes);
    }

    private static void WriteBytesEntry(ZipArchive archive, string entryName, byte[] bytes)
    {
        var entry = archive.CreateEntry(entryName, CompressionLevel.Optimal);
        using var stream = entry.Open();
        stream.Write(bytes, 0, bytes.Length);
    }

    // ============================== 内部：导入辅助 ==============================

    private void InstallSingleModFromPackage(
        PreparedPackMod item,
        ModEntryInfo? existing,
        bool overwriteConfigs,
        ModProfilePackageImportResult result)
    {
        var modsDir = ModManager.ModsRoot(GameDirectory);
        var disabledDir = ModManager.DisabledModsRoot(GameDirectory);
        var targetRoot = item.Enabled ? modsDir : disabledDir;
        var oppositeRoot = item.Enabled ? disabledDir : modsDir;
        var folderName = ModManager.ResolveModFolderName(modsDir, item.ModId, disabledDir);

        // 若旧版是平铺 DLL 或在相反目录中，先迁移或清理避免重复副本
        if (existing is not null)
        {
            var (existingDll, existingDirName, _) = ModManager.ResolveModPath(modsDir, existing.FileName);
            if (existingDll is not null && string.IsNullOrEmpty(existingDirName))
            {
                // 平铺旧布局：送入回收站后安装为新目录布局
                var recycle = RecycleFileHook ?? RecycleBinHelper.TryRecycleFile;
                recycle(existingDll);
                var oldSidecar = Path.ChangeExtension(existingDll, ".json");
                if (File.Exists(oldSidecar)) recycle(oldSidecar);
            }
            else if (existing.DisabledFolder == item.Enabled)
            {
                _modManager.SetModDirectoryEnabled(GameDirectory, existing.FileName, item.Enabled);
            }
        }

        // 双目录清理：防止同时残留在 oppositeRoot 下
        var strayOppositeFolder = Path.Combine(oppositeRoot, folderName);
        if (Directory.Exists(strayOppositeFolder))
        {
            var strayDll = Path.Combine(strayOppositeFolder, item.ModId + ".dll");
            if (File.Exists(strayDll))
            {
                // 如果目标目录还没有 config.json 且不覆盖配置，先把配置带过来
                var targetFolderEarly = Path.Combine(targetRoot, folderName);
                var strayConfig = Path.Combine(strayOppositeFolder, ModManager.ModConfigFileName);
                var targetConfig = Path.Combine(targetFolderEarly, ModManager.ModConfigFileName);
                if (!overwriteConfigs && File.Exists(strayConfig) && !File.Exists(targetConfig))
                {
                    Directory.CreateDirectory(targetFolderEarly);
                    File.Move(strayConfig, targetConfig);
                }
            }
        }

        var targetFolder = Path.Combine(targetRoot, folderName);
        Directory.CreateDirectory(targetFolder);
        var configExistedBefore = File.Exists(Path.Combine(targetFolder, ModManager.ModConfigFileName));
        var sidecarName = item.ModId + ".json";
        var writtenRelatives = new List<string>();

        foreach (var file in item.Files)
        {
            var rel = file.RelativePath;
            var target = Path.Combine(targetFolder, rel.Replace('/', Path.DirectorySeparatorChar));
            if (!ModManager.IsInside(targetFolder, target))
                throw new InvalidDataException($"模组包包含不安全路径：{rel}");

            writtenRelatives.Add(rel);

            if (rel.Equals(ModManager.ModConfigFileName, StringComparison.OrdinalIgnoreCase))
            {
                if ((!overwriteConfigs && configExistedBefore) || item.ConfigText is not null)
                    continue;
            }

            if (rel.Equals(sidecarName, StringComparison.OrdinalIgnoreCase))
            {
                var raw = ReadSmallEntryText(file.Entry);
                var patched = ModManager.SetJsonBool(raw, "enabled", item.Enabled);
                Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                WriteBytesAtomically(target, Encoding.UTF8.GetBytes(patched));
                continue;
            }

            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            ExtractEntryAtomically(file.Entry, target);
        }

        if (item.ConfigText is not null && (overwriteConfigs || !configExistedBefore))
        {
            _modManager.WriteModConfigText(GameDirectory, item.ModId + ".dll", item.ConfigText, item.ConfigHasBom);
            if (!writtenRelatives.Contains(ModManager.ModConfigFileName, StringComparer.OrdinalIgnoreCase))
                writtenRelatives.Add(ModManager.ModConfigFileName);
        }

        // 若包内没有 sidecar，确保 enabled 状态同步（无 sidecar 也补齐）
        var targetSidecar = Path.Combine(targetFolder, sidecarName);
        if (!File.Exists(targetSidecar))
        {
            var minimal = $"{{\"id\":{JsonSerializer.Serialize(item.ModId)},\"name\":{JsonSerializer.Serialize(item.DisplayName)},\"version\":{JsonSerializer.Serialize(item.Version)},\"enabled\":{(item.Enabled ? "true" : "false")}}}";
            WriteBytesAtomically(targetSidecar, Encoding.UTF8.GetBytes(minimal));
        }

        CleanupStaleFiles(targetFolder, item.ModId, writtenRelatives, result);
        _modManager.SaveModPackageManifest(GameDirectory, item.ModId, writtenRelatives);
    }

    private void CleanupStaleFiles(
        string modFolder,
        string modId,
        IReadOnlyCollection<string> installedFiles,
        ModProfilePackageImportResult result)
    {
        var manifest = _modManager.ReadModPackageManifest(GameDirectory, modId);
        var installedSet = new HashSet<string>(installedFiles, StringComparer.OrdinalIgnoreCase);
        var recycle = RecycleFileHook ?? RecycleBinHelper.TryRecycleFile;

        IEnumerable<string> existingFiles;
        try
        {
            existingFiles = Directory.EnumerateFiles(modFolder, "*", SearchOption.AllDirectories)
                .Select(f => Path.GetRelativePath(modFolder, f).Replace('\\', '/'))
                .ToList();
        }
        catch
        {
            return;
        }

        foreach (var relative in existingFiles)
        {
            if (relative.Equals(ModManager.ModConfigFileName, StringComparison.OrdinalIgnoreCase)) continue;
            if (installedSet.Contains(relative)) continue;
            var owned = manifest is null
                ? ModManager.ModPackageArtifactExtensions.Contains(Path.GetExtension(relative))
                : manifest.Contains(relative);
            if (!owned) continue;

            var target = Path.Combine(modFolder, relative.Replace('/', Path.DirectorySeparatorChar));
            if (!ModManager.IsInside(modFolder, target) || !File.Exists(target)) continue;
            var reported = $"{modId}/{relative}";
            var (recycled, _) = recycle(target);
            if (recycled) result.RemovedFiles.Add(reported);
            else result.KeptFiles.Add(reported);
        }

        ModManager.RemoveEmptyDirectories(modFolder);
    }

    private ModRollbackJournal.RollbackOperation? BeginRollbackSafely(string profileName, bool includeLoader, bool includeBootOverlay)
    {
        try
        {
            var op = _journal.Begin(
                "modProfilePackageImport",
                $"导入方案包「{profileName}」",
                GameDirectory,
                includeMods: true,
                includeLoader: includeLoader,
                includeProfiles: false,
                preserveAccountFields: true);
            if (includeBootOverlay)
            {
                var overlayPath = _modManager.BootOverlayConfigPath(GameDirectory);
                if (!File.Exists(overlayPath) || new FileInfo(overlayPath).Length <= ModRollbackJournal.MaxFileSnapshotBytes)
                {
                    op.TrackFile(overlayPath);
                }
            }
            return op;
        }
        catch (Exception ex)
        {
            ToysLog.Warn("mods", $"创建完整回滚快照时跳过过大模组配置（{ex.Message}），降级为仅记录加载器与方案变更。");
            try
            {
                return _journal.Begin(
                    "modProfilePackageImport",
                    $"导入方案包「{profileName}」",
                    GameDirectory,
                    includeMods: false,
                    includeLoader: includeLoader,
                    includeProfiles: false,
                    preserveAccountFields: true);
            }
            catch
            {
                return null;
            }
        }
    }

    private static void ExtractEntryAtomically(ZipArchiveEntry entry, string targetPath)
    {
        var temp = targetPath + "." + Guid.NewGuid().ToString("N") + ".mp-tmp";
        try
        {
            long written = 0;
            using (var input = entry.Open())
            using (var output = new FileStream(temp, FileMode.Create, FileAccess.Write, FileShare.None, 81920))
            {
                var buffer = new byte[81920];
                int read;
                while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
                {
                    written += read;
                    if (written > entry.Length)
                        throw new InvalidDataException($"压缩包条目 {entry.FullName} 实际大小超出声明，已停止导入。");
                    output.Write(buffer, 0, read);
                }
            }
            if (written != entry.Length)
                throw new InvalidDataException($"压缩包条目 {entry.FullName} 读取不完整，已停止导入。");
            if (File.Exists(targetPath)) File.SetAttributes(targetPath, FileAttributes.Normal);
            File.Move(temp, targetPath, overwrite: true);
        }
        finally
        {
            if (File.Exists(temp))
            {
                try { File.Delete(temp); } catch { }
            }
        }
    }

    private static void WriteBytesAtomically(string targetPath, byte[] bytes)
    {
        var temp = targetPath + "." + Guid.NewGuid().ToString("N") + ".mp-tmp";
        try
        {
            File.WriteAllBytes(temp, bytes);
            if (File.Exists(targetPath)) File.SetAttributes(targetPath, FileAttributes.Normal);
            File.Move(temp, targetPath, overwrite: true);
        }
        finally
        {
            if (File.Exists(temp))
            {
                try { File.Delete(temp); } catch { }
            }
        }
    }

    private static string ReadSmallEntryText(ZipArchiveEntry entry)
    {
        if (entry.Length > MaxMetadataEntryBytes)
            throw new InvalidDataException($"元数据条目 {entry.FullName} 过大，无法读取。");
        using var stream = entry.Open();
        using var mem = new MemoryStream();
        stream.CopyTo(mem);
        var bytes = mem.ToArray();
        var bom = bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF;
        return Utf8NoBom.GetString(bytes, bom ? 3 : 0, bytes.Length - (bom ? 3 : 0));
    }

    private static PreparedPackage PreparePackage(string sourcePath)
    {
        if (string.IsNullOrWhiteSpace(sourcePath) || !File.Exists(sourcePath))
            throw new FileNotFoundException("找不到要导入的模组方案包。", sourcePath);
        var ext = Path.GetExtension(sourcePath);
        if (!ext.Equals(PackageExtension, StringComparison.OrdinalIgnoreCase)
            && !ext.Equals(".zip", StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("模组方案包必须是 .mp 或 .zip 文件。");

        var archive = ZipFile.OpenRead(sourcePath);
        try
        {
            var invalidChars = Path.GetInvalidFileNameChars();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var entries = new Dictionary<string, ZipArchiveEntry>(StringComparer.OrdinalIgnoreCase);
            long totalDeclared = 0;

            foreach (var entry in archive.Entries)
            {
                if (string.IsNullOrEmpty(entry.Name)) continue;
                var normalized = entry.FullName.Replace('\\', '/');
                if (normalized.Length == 0) continue;
                if (normalized.StartsWith('/') || normalized.Contains(':')
                    || normalized.Split('/').Any(seg => seg is ".." or "."))
                    throw new InvalidDataException($"方案包包含不安全的路径：{entry.FullName}");

                var segments = normalized.Split('/');
                foreach (var seg in segments)
                {
                    if (seg.Length == 0 || seg.IndexOfAny(invalidChars) >= 0 || seg.EndsWith(' ') || seg.EndsWith('.'))
                        throw new InvalidDataException($"方案包包含非法文件名：{entry.FullName}");
                }
                if (ModManager.IsModPackageJunk(segments)) continue;
                if (!seen.Add(normalized))
                    throw new InvalidDataException($"方案包包含重复文件：{entry.FullName}");

                totalDeclared += entry.Length;
                entries[normalized] = entry;
            }

            if (!entries.TryGetValue(ManifestEntryName, out var manifestEntry)
                || !entries.TryGetValue(ProfileEntryName, out var profileEntry))
            {
                // 识别常见误选包，给明确引导
                if (entries.ContainsKey(ModManager.LoaderDllName) || entries.ContainsKey("cesium-loader.json"))
                    throw new InvalidOperationException("这是 CesiumLoader 加载器发布包，请使用「导入发布包」安装。");
                if (entries.Keys.Any(k => k.EndsWith(".dll", StringComparison.OrdinalIgnoreCase) && !k.StartsWith(ModsEntryPrefix, StringComparison.OrdinalIgnoreCase)))
                    throw new InvalidOperationException("这是普通模组压缩包（不是 .mp 模组方案包），请使用「导入模组」安装。");
                throw new InvalidDataException("文件不是有效的模组方案包（缺少 mp-manifest.json 或 profile.json）。");
            }

            var manifest = JsonSerializer.Deserialize<ModProfilePackageManifest>(
                ReadSmallEntryText(manifestEntry), ModProfileJson.Options)
                ?? throw new InvalidDataException("方案包清单（mp-manifest.json）无法解析。");
            if (!string.IsNullOrWhiteSpace(manifest.Format)
                && !manifest.Format.Equals(PackageFormat, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException($"不支持的方案包格式：{manifest.Format}");

            var profile = JsonSerializer.Deserialize<ModProfile>(
                ReadSmallEntryText(profileEntry), ModProfileJson.Options)
                ?? throw new InvalidDataException("方案定义（profile.json）无法解析。");

            profile.Mods ??= new List<ModProfileMod>();
            profile.Loader ??= new ModProfileLoaderSettings();

            entries.TryGetValue(BootOverlayEntryName, out var bootOverlayEntry);

            // 按 mods/<ModId>/<rel> 归类包内所有模组文件
            var filesByMod = new Dictionary<string, List<(string RelativePath, ZipArchiveEntry Entry)>>(StringComparer.OrdinalIgnoreCase);
            foreach (var (path, entry) in entries)
            {
                if (!path.StartsWith(ModsEntryPrefix, StringComparison.OrdinalIgnoreCase)) continue;
                var sub = path[ModsEntryPrefix.Length..];
                var slash = sub.IndexOf('/');
                if (slash <= 0 || slash == sub.Length - 1) continue;
                var modId = sub[..slash];
                var rel = sub[(slash + 1)..];
                if (!filesByMod.TryGetValue(modId, out var list))
                    filesByMod[modId] = list = new List<(string, ZipArchiveEntry)>();
                list.Add((rel, entry));
            }

            var builtInSet = new HashSet<string>(ModManager.BuiltInModIds, StringComparer.OrdinalIgnoreCase);
            var manifestByMod = (manifest.Mods ?? new List<ModProfilePackageModEntry>())
                .Where(m => !string.IsNullOrWhiteSpace(m.ModId))
                .GroupBy(m => m.ModId, StringComparer.OrdinalIgnoreCase)
                .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

            var preparedMods = new List<PreparedPackMod>();
            var processedIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            foreach (var profMod in profile.Mods)
            {
                if (string.IsNullOrWhiteSpace(profMod.Name)) continue;
                var modId = profMod.Name.Trim();
                if (!processedIds.Add(modId)) continue;

                manifestByMod.TryGetValue(modId, out var manMod);
                filesByMod.TryGetValue(modId, out var modFiles);
                modFiles ??= new List<(string, ZipArchiveEntry)>();
                var hasDll = modFiles.Any(f => f.RelativePath.Equals(modId + ".dll", StringComparison.OrdinalIgnoreCase));
                var sidecarEntry = modFiles.FirstOrDefault(f => f.RelativePath.Equals(modId + ".json", StringComparison.OrdinalIgnoreCase)).Entry;
                var configEntry = modFiles.FirstOrDefault(f => f.RelativePath.Equals(ModManager.ModConfigFileName, StringComparison.OrdinalIgnoreCase)).Entry;

                var sidecarJson = sidecarEntry is not null ? ReadSmallEntryText(sidecarEntry) : "";
                var displayName = ModManager.ReadJsonString(sidecarJson, "name");
                if (string.IsNullOrWhiteSpace(displayName)) displayName = manMod?.DisplayName ?? "";
                if (string.IsNullOrWhiteSpace(displayName)) displayName = modId;

                var version = ModManager.ReadJsonString(sidecarJson, "version");
                if (string.IsNullOrWhiteSpace(version)) version = manMod?.Version ?? profMod.Version;

                var sdkVer = ModManager.ReadJsonString(sidecarJson, "sdkVersion");
                if (string.IsNullOrWhiteSpace(sdkVer)) sdkVer = manMod?.SdkVersion ?? "";

                preparedMods.Add(new PreparedPackMod
                {
                    ModId = modId,
                    DisplayName = displayName,
                    Version = version,
                    SdkVersion = sdkVer,
                    Enabled = profMod.Enabled,
                    ConfigText = profMod.Config,
                    ConfigHasBom = profMod.ConfigHasBom,
                    ConfigEntry = configEntry,
                    IsBuiltIn = manMod?.IsBuiltIn ?? builtInSet.Contains(modId),
                    MissingBinary = !hasDll,
                    Files = modFiles,
                    TotalDeclaredBytes = modFiles.Sum(f => f.Entry.Length)
                });
            }

            // 兜底：若包内 mods/ 下存在 profile.Mods 漏列的模组文件夹，也一并纳入
            foreach (var (modId, modFiles) in filesByMod.OrderBy(kv => kv.Key, StringComparer.OrdinalIgnoreCase))
            {
                if (processedIds.Contains(modId)) continue;
                if (!modFiles.Any(f => f.RelativePath.Equals(modId + ".dll", StringComparison.OrdinalIgnoreCase))) continue;

                manifestByMod.TryGetValue(modId, out var manMod);
                var sidecarEntry = modFiles.FirstOrDefault(f => f.RelativePath.Equals(modId + ".json", StringComparison.OrdinalIgnoreCase)).Entry;
                var configEntry = modFiles.FirstOrDefault(f => f.RelativePath.Equals(ModManager.ModConfigFileName, StringComparison.OrdinalIgnoreCase)).Entry;
                var sidecarJson = sidecarEntry is not null ? ReadSmallEntryText(sidecarEntry) : "";
                var enabled = ModManager.ReadSidecarEnabledText(sidecarJson) ?? manMod?.Enabled ?? true;
                var configText = configEntry is not null ? ReadSmallEntryText(configEntry) : null;

                var extraMod = new ModProfileMod
                {
                    Name = modId,
                    Id = ModManager.ReadJsonString(sidecarJson, "id"),
                    Version = ModManager.ReadJsonString(sidecarJson, "version"),
                    Enabled = enabled,
                    Config = configText
                };
                profile.Mods.Add(extraMod);

                preparedMods.Add(new PreparedPackMod
                {
                    ModId = modId,
                    DisplayName = ModManager.ReadJsonString(sidecarJson, "name") is { Length: > 0 } dn ? dn : modId,
                    Version = extraMod.Version,
                    SdkVersion = ModManager.ReadJsonString(sidecarJson, "sdkVersion"),
                    Enabled = enabled,
                    ConfigText = configText,
                    ConfigEntry = configEntry,
                    IsBuiltIn = manMod?.IsBuiltIn ?? builtInSet.Contains(modId),
                    MissingBinary = false,
                    Files = modFiles,
                    TotalDeclaredBytes = modFiles.Sum(f => f.Entry.Length)
                });
            }

            return new PreparedPackage(archive, manifest, profile, bootOverlayEntry, preparedMods, totalDeclared);
        }
        catch
        {
            archive.Dispose();
            throw;
        }
    }

    private sealed class ExportModPayload
    {
        public required ModProfileMod ProfileMod { get; init; }
        public ModEntryInfo? Installed { get; init; }
        public bool IsBuiltIn { get; init; }
        public bool IncludeBinary { get; init; }
        public List<ExportFileEntry> Files { get; } = new();
        public byte[]? ConfigBytes { get; set; }
    }

    private sealed class ExportFileEntry
    {
        public required string FullPath { get; init; }
        public required string RelativePath { get; init; }
        public long Length { get; init; }
        public byte[]? OverrideBytes { get; init; }
    }

    private sealed class PreparedPackMod
    {
        public required string ModId { get; init; }
        public required string DisplayName { get; init; }
        public required string Version { get; init; }
        public required string SdkVersion { get; init; }
        public bool Enabled { get; init; }
        public string? ConfigText { get; init; }
        public bool ConfigHasBom { get; init; }
        public ZipArchiveEntry? ConfigEntry { get; init; }
        public bool IsBuiltIn { get; init; }
        public bool MissingBinary { get; init; }
        public required List<(string RelativePath, ZipArchiveEntry Entry)> Files { get; init; }
        public long TotalDeclaredBytes { get; init; }
    }

    private sealed class PreparedPackage : IDisposable
    {
        private ZipArchive? _archive;

        public PreparedPackage(
            ZipArchive archive,
            ModProfilePackageManifest manifest,
            ModProfile profile,
            ZipArchiveEntry? bootOverlayEntry,
            List<PreparedPackMod> mods,
            long totalDeclaredBytes)
        {
            _archive = archive;
            Manifest = manifest;
            Profile = profile;
            BootOverlayEntry = bootOverlayEntry;
            Mods = mods;
            TotalDeclaredBytes = totalDeclaredBytes;
        }

        public ModProfilePackageManifest Manifest { get; }
        public ModProfile Profile { get; }
        public ZipArchiveEntry? BootOverlayEntry { get; }
        public List<PreparedPackMod> Mods { get; }
        public long TotalDeclaredBytes { get; }

        public void Dispose()
        {
            _archive?.Dispose();
            _archive = null;
        }
    }
}
