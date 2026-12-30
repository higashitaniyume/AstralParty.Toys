#nullable enable
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using AstralParty.Toys.Models;
using AstralParty.Toys.Services.App;
using AstralParty.Toys.Services.Game;
using AstralParty.Toys.Services.Skins.ContentPatcher;
using Microsoft.Win32;

namespace AstralParty.Toys.Services.Modding;

public static partial class ModLogExportService
{
    public const int DiagnosticsSchemaVersion = 1;

    private static readonly JsonSerializerOptions StructuredJsonOptions = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    /// <summary>生成根目录结构化诊断文件 <c>diagnostics.json</c>，严格遵循每一项导出开关。</summary>
    internal static string BuildDiagnosticsJson(
        DateTime now,
        ModLogExportOptions options,
        int recentCount,
        string gameDirectory,
        string crashDir,
        ModStatus? loaderStatus,
        LoaderConfig? loaderConfig,
        string? activeAccountProfile,
        (string? Directory, string? ProductName, List<string> Files) unity,
        string? localLowOverride,
        List<ModBinaryFingerprint>? modFingerprints,
        WindowsCrashEventsSnapshot? windowsCrashEvents,
        List<RunningGameProcessSnapshot>? runningProcesses,
        List<FlightRecorderDecodeResult> flightRecorders,
        List<(string EntryName, long Bytes)> includedEntries,
        List<(string EntryName, long Bytes)> includedConfigEntries,
        List<string> notes)
    {
        var appInfo = AppInfo.Get(loaderStatus);
        var detectedExe = Directory.Exists(gameDirectory) ? GameLibraryService.DetectExe(gameDirectory) : null;
        var edition = GameLibraryService.DetectEdition(gameDirectory, detectedExe);

        var root = new Dictionary<string, object?>
        {
            ["schemaVersion"] = DiagnosticsSchemaVersion,
            ["exportedAtLocal"] = now.ToString("yyyy-MM-ddTHH:mm:sszzz", CultureInfo.InvariantCulture),
            ["exportedAtUtc"] = now.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture),
            ["timeZone"] = new
            {
                id = TimeZoneInfo.Local.Id,
                displayName = TimeZoneInfo.Local.DisplayName
            },
            ["exportOptions"] = new
            {
                scope = options.Scope.ToString(),
                recentCount = options.Scope == ModLogExportScope.Recent ? recentCount : (int?)null,
                includePlayerLog = options.IncludePlayerLog,
                includeCrashDumps = options.IncludeCrashDumps,
                crashDumpScope = options.CrashDumpScope.ToString(),
                includeToysLogs = options.IncludeToysLogs,
                includeSystemHardware = options.IncludeSystemHardware,
                includeGameAndHotUpdate = options.IncludeGameAndHotUpdate,
                includeModDetailsAndConfigs = options.IncludeModDetailsAndConfigs,
                includeWindowsCrashEvents = options.IncludeWindowsCrashEvents,
                includeProcessModules = options.IncludeProcessModules
            },
            ["toysApplication"] = new
            {
                version = appInfo.Version,
                fileVersion = appInfo.FileVersion,
                commit = appInfo.CommitFull.Length > 0 ? appInfo.CommitFull : null,
                configuration = appInfo.Configuration,
                isLocalBuild = appInfo.IsLocalBuild,
                assemblyTime = appInfo.AssemblyTime,
                embeddedLoaderVersion = appInfo.EmbeddedLoaderVersion,
                embeddedSdkVersion = appInfo.EmbeddedSdkVersion
            },
            ["systemHardware"] = options.IncludeSystemHardware
                ? BuildSystemHardwareSection(gameDirectory, detectedExe)
                : new { included = false },
            ["gameClient"] = options.IncludeGameAndHotUpdate
                ? BuildGameClientSection(gameDirectory, detectedExe, edition, activeAccountProfile, unity, localLowOverride)
                : new { included = false },
            ["cesiumLoader"] = BuildCesiumLoaderSection(gameDirectory, loaderStatus, loaderConfig, options.IncludeModDetailsAndConfigs),
            ["mods"] = options.IncludeModDetailsAndConfigs
                ? BuildModsSection(gameDirectory, loaderStatus, modFingerprints ?? [], includedConfigEntries)
                : new { included = false },
            ["crashArtifacts"] = BuildCrashArtifactsSection(crashDir, flightRecorders),
            ["windowsCrashEvents"] = options.IncludeWindowsCrashEvents && windowsCrashEvents != null
                ? new
                {
                    included = true,
                    lookbackDays = windowsCrashEvents.LookbackDays,
                    applicationEventsError = windowsCrashEvents.ApplicationEventsError,
                    applicationEvents = windowsCrashEvents.ApplicationEvents,
                    werReports = windowsCrashEvents.WerReports,
                    localCrashDumps = windowsCrashEvents.LocalCrashDumps,
                    unityTempCrashes = windowsCrashEvents.UnityTempCrashes
                }
                : new { included = false },
            ["runningProcesses"] = options.IncludeProcessModules
                ? new
                {
                    included = true,
                    count = runningProcesses?.Count ?? 0,
                    processes = runningProcesses ?? []
                }
                : new { included = false },
            ["includedFiles"] = includedEntries.Select(e => new { entry = e.EntryName, bytes = e.Bytes }).ToList(),
            ["notes"] = notes
        };

        return JsonSerializer.Serialize(root, StructuredJsonOptions);
    }

    private static object BuildSystemHardwareSection(string gameDirectory, string? detectedExe)
    {
        var drives = new List<DriveSpaceSnapshot>();
        var gameDrive = CollectDriveSnapshot("Game", gameDirectory);
        if (gameDrive != null) drives.Add(gameDrive);
        var sysDrive = CollectDriveSnapshot("System", Environment.GetFolderPath(Environment.SpecialFolder.Windows));
        if (sysDrive != null && (gameDrive == null || !string.Equals(sysDrive.DriveName, gameDrive.DriveName, StringComparison.OrdinalIgnoreCase)))
            drives.Add(sysDrive);

        // Network proxy (redacted)
        bool? winInetEnabled = null;
        string? winInetServer = null;
        string? winInetPac = null;
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings");
            if (key != null)
            {
                winInetEnabled = key.GetValue("ProxyEnable") is int iv && iv != 0;
                var srv = RedactUrlCredentials((key.GetValue("ProxyServer") as string ?? "").Trim());
                var pac = RedactUrlCredentials((key.GetValue("AutoConfigURL") as string ?? "").Trim());
                winInetServer = srv.Length > 0 ? srv : null;
                winInetPac = pac.Length > 0 ? pac : null;
            }
        }
        catch { }

        var envProxies = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var name in new[] { "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY" })
        {
            var val = Environment.GetEnvironmentVariable(name);
            if (!string.IsNullOrWhiteSpace(val))
                envProxies[name] = RedactUrlCredentials(val.Trim());
        }

        // AppCompatFlags\Layers
        var compatList = new List<object>();
        try
        {
            var layers = ReadAppCompatLayers();
            var targets = DiscoverCompatibilityTargets(gameDirectory, detectedExe);
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var (label, rawPath) in targets)
            {
                var norm = NormalizeCompatPath(rawPath);
                if (string.IsNullOrEmpty(norm) || !seen.Add(norm)) continue;
                layers.TryGetValue(norm, out var rec);
                compatList.Add(new
                {
                    label,
                    path = norm,
                    userFlagsRaw = rec?.UserFlags,
                    userFlagsParsed = rec?.UserFlags != null ? DescribeCompatibilityFlags(rec.UserFlags) : null,
                    machineFlagsRaw = rec?.MachineFlags,
                    machineFlagsParsed = rec?.MachineFlags != null ? DescribeCompatibilityFlags(rec.MachineFlags) : null
                });
            }
            foreach (var rec in layers.Values
                .Where(r => !seen.Contains(r.NormalizedPath) && IsRelevantLauncherOrGameLayerPath(r.NormalizedPath))
                .OrderBy(r => r.NormalizedPath, StringComparer.OrdinalIgnoreCase)
                .Take(20))
            {
                compatList.Add(new
                {
                    label = "OtherLauncherOrGame",
                    path = rec.NormalizedPath,
                    userFlagsRaw = rec.UserFlags,
                    userFlagsParsed = rec.UserFlags != null ? DescribeCompatibilityFlags(rec.UserFlags) : null,
                    machineFlagsRaw = rec.MachineFlags,
                    machineFlagsParsed = rec.MachineFlags != null ? DescribeCompatibilityFlags(rec.MachineFlags) : null
                });
            }
        }
        catch { }

        return new
        {
            included = true,
            osDescription = RuntimeInformation.OSDescription,
            windowsRelease = TryReadWindowsVersion(),
            osArchitecture = RuntimeInformation.OSArchitecture.ToString(),
            processArchitecture = RuntimeInformation.ProcessArchitecture.ToString(),
            dotNetRuntime = RuntimeInformation.FrameworkDescription,
            uptimeSeconds = Environment.TickCount64 / 1000L,
            toysElevated = IsCurrentProcessElevated(),
            locale = CultureInfo.CurrentCulture.Name,
            uiLocale = CultureInfo.CurrentUICulture.Name,
            cpu = new
            {
                name = TryReadCpuName(),
                logicalCores = Environment.ProcessorCount
            },
            memory = CollectMemorySnapshot(),
            gpus = CollectGpuAdapters(),
            display = CollectDisplaySnapshot(),
            drives,
            networkProxy = new
            {
                winInetEnabled,
                winInetServer,
                winInetPac,
                environment = envProxies.Count > 0 ? envProxies : null
            },
            compatibilityFlags = compatList
        };
    }

    private static object BuildGameClientSection(
        string gameDirectory,
        string? detectedExe,
        string edition,
        string? activeAccountProfile,
        (string? Directory, string? ProductName, List<string> Files) unity,
        string? localLowOverride)
    {
        string? exeVersion = !string.IsNullOrEmpty(detectedExe)
            ? TryReadFileVersion(Path.Combine(gameDirectory, detectedExe))
            : null;
        string? unityPlayerVer = TryReadFileVersion(Path.Combine(gameDirectory, "UnityPlayer.dll"));
        string? appCompany = null, appProduct = null;
        if (!string.IsNullOrWhiteSpace(gameDirectory) && AccountProfileService.TryReadAppInfo(gameDirectory, out var c, out var p))
        {
            appCompany = c;
            appProduct = p;
        }

        // Addressables catalogs
        var localCatalogs = new List<object>();
        int? localBundlesCount = null;
        var localAaDir = !string.IsNullOrEmpty(unity.Directory)
            ? Path.Combine(unity.Directory, "com.unity.addressables")
            : null;
        if (!string.IsNullOrEmpty(localAaDir) && Directory.Exists(localAaDir))
        {
            foreach (var f in SafeEnumerateTopFiles(localAaDir)
                .Where(x => Path.GetFileName(x).StartsWith("catalog", StringComparison.OrdinalIgnoreCase))
                .OrderBy(x => x, StringComparer.OrdinalIgnoreCase)
                .Take(20))
            {
                var name = Path.GetFileName(f);
                localCatalogs.Add(new
                {
                    fileName = name,
                    sizeBytes = SafeGetFileLength(f),
                    lastWriteUtc = SafeGetLastWriteUtc(f).ToString("O", CultureInfo.InvariantCulture),
                    hashContent = name.EndsWith(".hash", StringComparison.OrdinalIgnoreCase) ? SafeReadTrimmedText(f, 128) : null,
                    sha256 = name.EndsWith(".hash", StringComparison.OrdinalIgnoreCase) ? null : ComputeShortSha256(f)
                });
            }
            var lb = Path.Combine(localAaDir, "AssetBundles");
            if (Directory.Exists(lb)) localBundlesCount = CountTopSubdirectories(lb);
        }

        var dataDir = FindGameDataDirectory(gameDirectory);
        int? gameDataBundlesCount = null;
        string? streamingSettingsSummary = null;
        if (!string.IsNullOrEmpty(dataDir))
        {
            var settingsPath = Path.Combine(dataDir, "StreamingAssets", "aa", "settings.json");
            if (File.Exists(settingsPath))
                streamingSettingsSummary = SummarizeAddressablesSettings(settingsPath).Trim();
            var db = Path.Combine(dataDir, "com.unity.addressables", "AssetBundles");
            if (Directory.Exists(db)) gameDataBundlesCount = CountTopSubdirectories(db);
        }

        // Integrity & suspicious root hooks
        var zoneBlocked = new List<string>();
        foreach (var dllName in new[] { ModManager.LoaderDllName, ModManager.CoreDllName })
        {
            var path = Path.Combine(gameDirectory, dllName);
            if (File.Exists(path) && HasZoneIdentifier(path))
                zoneBlocked.Add(dllName);
        }

        var otherRootHooks = new List<string>();
        if (Directory.Exists(gameDirectory))
        {
            foreach (var f in SuspiciousRootDlls)
            {
                var fp = Path.Combine(gameDirectory, f);
                if (File.Exists(fp))
                    otherRootHooks.Add($"{f} ({FormatBytes(SafeGetFileLength(fp))})");
            }
            foreach (var d in SuspiciousRootFolders)
            {
                if (Directory.Exists(Path.Combine(gameDirectory, d)))
                    otherRootHooks.Add($"{d}\\");
            }
        }

        // ContentPatcher & legacy skins
        var packs = SafeEnumerateTopDirectories(ContentPackManager.PacksRoot(gameDirectory))
            .Take(50)
            .Select(DescribeContentPack)
            .ToList();

        var loaderDir = ModConfigLocator.LoaderDirectory(gameDirectory);
        var legacySkins = new Dictionary<string, List<string>>();
        if (Directory.Exists(loaderDir))
        {
            foreach (var name in new[] { "skins", "characters", "audio" })
            {
                var lp = Path.Combine(loaderDir, name);
                if (!Directory.Exists(lp)) continue;
                legacySkins[name] = SafeEnumerateTopDirectories(lp)
                    .Select(Path.GetFileName)
                    .Where(n => !string.IsNullOrEmpty(n))
                    .Select(n => n!)
                    .Take(30)
                    .ToList();
            }
        }

        return new
        {
            included = true,
            gameDirectory,
            edition = edition.ToString(),
            editionLabel = GameLibraryService.EditionLabel(edition),
            gameExe = detectedExe,
            gameExeVersion = string.IsNullOrEmpty(exeVersion) ? null : exeVersion,
            unityPlayerVersion = string.IsNullOrEmpty(unityPlayerVer) ? null : unityPlayerVer,
            gameAssembly = BuildFileFingerprint(Path.Combine(gameDirectory, "GameAssembly.dll")),
            appInfo = appCompany != null || appProduct != null ? new { company = appCompany, product = appProduct } : null,
            activeAccountProfile = string.IsNullOrWhiteSpace(activeAccountProfile) ? null : activeAccountProfile,
            unityLogDirectory = unity.Directory,
            unityLogFiles = unity.Files.Select(f => new { fileName = Path.GetFileName(f), sizeBytes = SafeGetFileLength(f) }).ToList(),
            localLowLink = !string.IsNullOrEmpty(unity.Directory) ? NullIfEmpty(DescribeDirectoryLink(unity.Directory)) : null,
            addressables = new
            {
                localCatalogDir = localAaDir,
                localCatalogs,
                localBundlesCount,
                gameDataDir = dataDir,
                streamingSettingsSummary = NullIfEmpty(streamingSettingsSummary),
                gameDataBundlesCount
            },
            integrity = new
            {
                zoneIdentifierBlocked = zoneBlocked,
                otherRootHookFiles = otherRootHooks
            },
            contentPatcher = new
            {
                packs,
                legacyDirs = legacySkins.Count > 0 ? legacySkins : null
            }
        };
    }

    private static object BuildCesiumLoaderSection(
        string gameDirectory,
        ModStatus? loaderStatus,
        LoaderConfig? loaderConfig,
        bool includeSdkDetails)
    {
        var sdkDir = Path.Combine(ModConfigLocator.LoaderDirectory(gameDirectory), ModManager.SdkFolderName);
        var sdkAssemblies = new List<object>();
        if (includeSdkDetails && Directory.Exists(sdkDir))
        {
            foreach (var dll in SafeEnumerateTopFiles(sdkDir)
                .Where(f => f.EndsWith(".dll", StringComparison.OrdinalIgnoreCase))
                .OrderBy(f => f, StringComparer.OrdinalIgnoreCase))
            {
                var fp = InspectModDll(dll, Path.GetFileNameWithoutExtension(dll), "sdk", true, TryReadFileVersion(dll), null);
                sdkAssemblies.Add(new
                {
                    fileName = fp.FileName,
                    version = fp.SidecarVersion ?? fp.AssemblyVersion,
                    assemblyVersion = fp.AssemblyVersion,
                    sizeBytes = fp.SizeBytes,
                    sha256 = fp.Sha256,
                    peTimestampUtc = fp.PeTimestampUtc
                });
            }
        }

        return new
        {
            installState = loaderStatus?.InstallState,
            issues = loaderStatus?.Issues,
            installed = loaderStatus?.Installed,
            present = loaderStatus?.LoaderPresent,
            disabled = loaderStatus?.LoaderDisabled,
            managed = loaderStatus?.LoaderManaged,
            origin = loaderStatus?.LoaderOrigin,
            corePresent = loaderStatus?.CorePresent,
            coreMissing = loaderStatus?.CoreMissing,
            gameRunning = loaderStatus?.GameRunning,
            installedVersion = loaderStatus?.InstalledVersion,
            versionSource = loaderStatus?.VersionSource,
            manifestStaleVersion = loaderStatus?.ManifestStaleVersion,
            foreignDllDescription = loaderStatus?.ForeignDllDescription,
            installedSdkVersion = loaderStatus?.InstalledSdkVersion,
            versionDll = BuildFileFingerprint(Path.Combine(gameDirectory, ModManager.LoaderDllName)),
            coreDll = BuildFileFingerprint(Path.Combine(gameDirectory, ModManager.CoreDllName)),
            config = loaderConfig == null ? null : new
            {
                enabled = loaderConfig.Enabled,
                logLevel = loaderConfig.LogLevel,
                consoleEnabled = loaderConfig.ConsoleEnabled,
                debugShell = loaderConfig.DebugShell,
                forwardActivityLog = loaderConfig.ForwardActivityLog,
                profile = string.IsNullOrWhiteSpace(loaderConfig.Profile) ? null : loaderConfig.Profile,
                speedhackBaseSpeed = loaderConfig.SpeedhackBaseSpeed,
                crashDumpEnabled = loaderConfig.CrashDumpEnabled,
                crashDumpFullMemory = loaderConfig.CrashDumpFullMemory,
                nativeWatchdogEnabled = loaderConfig.NativeWatchdogEnabled,
                nativeWatchdogTimeoutSec = loaderConfig.NativeWatchdogTimeoutSec,
                steamBypassEnabled = loaderConfig.SteamBypassEnabled,
                tapTapBypassEnabled = loaderConfig.TapTapBypassEnabled,
                updateCheckEnabled = loaderConfig.UpdateCheckEnabled,
                updateCheckMirror = loaderConfig.UpdateCheckMirror
            },
            sdkAssemblies = includeSdkDetails ? sdkAssemblies : null
        };
    }

    private static object BuildModsSection(
        string gameDirectory,
        ModStatus? loaderStatus,
        List<ModBinaryFingerprint> fingerprints,
        List<(string EntryName, long Bytes)> includedConfigEntries)
    {
        var modsDir = ModConfigLocator.ModsDirectory(gameDirectory);
        var disabledDir = ModConfigLocator.DisabledModsDirectory(gameDirectory);
        var enabledFolders = SafeEnumerateTopDirectories(modsDir);
        var disabledFolders = SafeEnumerateTopDirectories(disabledDir);
        var enabledNames = enabledFolders.Select(Path.GetFileName).Where(n => !string.IsNullOrEmpty(n)).Select(n => n!).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var disabledNames = disabledFolders.Select(Path.GetFileName).Where(n => !string.IsNullOrEmpty(n)).Select(n => n!).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var duplicates = enabledNames.Intersect(disabledNames, StringComparer.OrdinalIgnoreCase).OrderBy(x => x, StringComparer.OrdinalIgnoreCase).ToList();

        var missingDll = new List<string>();
        foreach (var d in enabledFolders)
            if (!SafeEnumerateTopFiles(d).Any(f => f.EndsWith(".dll", StringComparison.OrdinalIgnoreCase)))
                missingDll.Add($"mods/{Path.GetFileName(d)}");
        foreach (var d in disabledFolders)
            if (!SafeEnumerateTopFiles(d).Any(f => f.EndsWith(".dll", StringComparison.OrdinalIgnoreCase)))
                missingDll.Add($"disabled_mods/{Path.GetFileName(d)}");

        return new
        {
            included = true,
            enabledCount = fingerprints.Count(m => m.Enabled),
            disabledCount = fingerprints.Count(m => !m.Enabled),
            duplicateInBothDirs = duplicates,
            dirsWithoutDll = missingDll,
            installedMods = fingerprints,
            bundledConfigs = includedConfigEntries.Select(c => new { entry = c.EntryName, bytes = c.Bytes }).ToList()
        };
    }

    private static object BuildCrashArtifactsSection(string crashDir, List<FlightRecorderDecodeResult> flightRecorders)
    {
        var allCrashFiles = Directory.Exists(crashDir)
            ? SafeEnumerateTopFiles(crashDir).OrderByDescending(SafeGetLastWriteUtc).ToList()
            : [];

        var inventory = allCrashFiles.Take(60).Select(f => new
        {
            fileName = Path.GetFileName(f),
            sizeBytes = SafeGetFileLength(f),
            lastWriteUtc = SafeGetLastWriteUtc(f).ToString("O", CultureInfo.InvariantCulture),
            isEmptyDmp = f.EndsWith(".dmp", StringComparison.OrdinalIgnoreCase) && SafeGetFileLength(f) == 0
        }).ToList();

        var parsedCrashJsons = new List<JsonElement>();
        foreach (var f in allCrashFiles.Where(p => p.EndsWith(".crash.json", StringComparison.OrdinalIgnoreCase)).Take(10))
        {
            try
            {
                using var fs = new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                using var doc = JsonDocument.Parse(fs);
                parsedCrashJsons.Add(doc.RootElement.Clone());
            }
            catch { }
        }

        return new
        {
            crashDirectory = crashDir,
            totalFilesInCrashDir = allCrashFiles.Count,
            zeroByteDmpCount = allCrashFiles.Count(f => f.EndsWith(".dmp", StringComparison.OrdinalIgnoreCase) && SafeGetFileLength(f) == 0),
            inventory,
            structuredCrashReports = parsedCrashJsons.Count > 0 ? parsedCrashJsons : null,
            flightRecorders = flightRecorders.Select(fr => new
            {
                sourceFile = fr.SourceFileName,
                decodedJsonl = fr.OutputEntryName,
                formatVersion = fr.FormatVersion,
                pid = fr.Pid,
                dumpedAtUtc = fr.DumpedAtUtc,
                recordCount = fr.RecordCount
            }).ToList()
        };
    }

    private static object? BuildFileFingerprint(string path)
    {
        try
        {
            if (!File.Exists(path)) return new { present = false };
            var fi = new FileInfo(path);
            return new
            {
                present = true,
                sizeBytes = fi.Length,
                lastWriteUtc = fi.LastWriteTimeUtc.ToString("O", CultureInfo.InvariantCulture),
                fileVersion = NullIfEmpty(TryReadFileVersion(path)),
                sha256 = ComputeFullSha256(path)
            };
        }
        catch
        {
            return new { present = false, error = "unreadable" };
        }
    }

    private static string? ComputeFullSha256(string path)
    {
        try
        {
            using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            return Convert.ToHexString(SHA256.HashData(fs)).ToLowerInvariant();
        }
        catch { return null; }
    }

    private static string? ComputeShortSha256(string path)
    {
        var full = ComputeFullSha256(path);
        return full is { Length: >= 16 } ? full[..16] : full;
    }

    private static string? NullIfEmpty(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();

    // ============================== 根目录 AGENTS.md 生成 ==============================

    /// <summary>生成随诊断 ZIP 一同打包的根目录 <c>AGENTS.md</c>，供外部 AI 代理直接定位文件、下载对应模组与符号并排查根因。</summary>
    internal static string BuildDiagnosticAgentsGuide(
        DateTime now,
        ModLogExportOptions options,
        ModStatus? loaderStatus,
        int loaderLogCount,
        int crashTextCount,
        int crashJsonCount,
        int crashDumpCount,
        int flightCount,
        int unityLogCount,
        int configCount,
        int windowsEventCount,
        int toysLogCount)
    {
        var sb = new StringBuilder();
        sb.AppendLine("# 吉星派对（Astral Party）诊断日志包分析指南（AGENTS.md）");
        sb.AppendLine();
        sb.AppendLine("本压缩包由 **AstralParty.Toys** 导出，用于排查游戏崩溃、卡死/无响应、黑屏、加载器异常或模组冲突。");
        sb.AppendLine($"导出时间：`{now:yyyy-MM-dd HH:mm:ss zzz}`（UTC：`{now.ToUniversalTime():yyyy-MM-ddTHH:mm:ssZ}`）。");
        sb.AppendLine();

        sb.AppendLine("## 1. 推荐阅读顺序");
        sb.AppendLine();
        sb.AppendLine("1. **`diagnostics.json`** — 结构化诊断主文件（`schemaVersion: 1`），包含系统与硬件/显卡驱动、游戏版本与 Addressables 热更指纹、CesiumLoader 版本与配置、模组二进制指纹（SHA-256、PE 编译时间、引用的 `AstralParty.Runtime` / `CesiumLoader.SDK` 版本）、Windows 崩溃事件、运行中进程第三方模块及归档文件清单。");
        sb.AppendLine("2. **`crash-reports/*.crash.json` 与 `crash-reports/*.txt`** — 结构化崩溃/卡死摘要，包含异常码、`RIP`/`RSP`、出错线程 ID、无锁回溯调用栈（`模块名+0xRVA`）及 `.dmp` 落盘状态。");
        sb.AppendLine("3. **`flight-recorder/*.jsonl`** — 原生环形飞行记录（`CSFL` v1 解码结果），记录崩溃或卡死转储前最近的加载器/看门狗/异常事件时间线。");
        sb.AppendLine("4. **`windows-events/`** — 免管理员采集的 Windows `Application` 事件日志（事件 ID `1000` 应用程序错误、`1001` WER、`1002` 应用程序挂起）、Windows 错误报告 `Report.wer` 及 Unity `%TEMP%\\feimo\\*\\Crashes\\error.log`。");
        sb.AppendLine("5. **`loader-logs/`** — 同会话成对日志：`cesium-loader-*.log`（原生引导/钩子/看门狗）、`activity-mod-*.log`（托管模组运行日志）、`stall-detector-*.log`（Unity 主线程帧停滞与 GC 遥测）及 `mod-errors-*.log`。");
        sb.AppendLine("6. **`unity-logs/`** — Unity `Player.log` / `Player-prev.log`（IL2CPP/HybridCLR 异常、着色器/显卡错误、场景切换记录）。");
        sb.AppendLine("7. **`configs/`** — 自动脱敏后的 `doorstop_config.json`、`boot-overlay.json`、`cesium-loader.json` 以及所有启用与停用模组的 `config.json`。");
        sb.AppendLine("8. **`export-info.txt`** — 面向人类阅读的纯文本摘要清单。");
        sb.AppendLine();

        sb.AppendLine("## 2. 本次导出包含的类别");
        sb.AppendLine();
        sb.AppendLine("| 类别 | 是否包含 | 数量 / 说明 |");
        sb.AppendLine("|---|---|---|");
        sb.AppendLine($"| 结构化诊断（`diagnostics.json`） | 是 | 始终包含（严格遵循下方各类别勾选状态） |");
        sb.AppendLine($"| 加载器日志（`loader-logs/`） | 是 | {loaderLogCount} 个文件，范围=`{options.Scope}` |");
        sb.AppendLine($"| 崩溃报告（`crash-reports/*.txt`、`*.crash.json`） | 是 | {crashTextCount} 份 `.txt`，{crashJsonCount} 份 `.crash.json` |");
        sb.AppendLine($"| 崩溃内存转储（`crash-reports/*.dmp`） | {(options.IncludeCrashDumps ? "是" : "否")} | {crashDumpCount} 个 `.dmp` 文件，范围=`{options.CrashDumpScope}` |");
        sb.AppendLine($"| 原生飞行记录（`flight-recorder/*.jsonl`） | 是 | {flightCount} 份已解码会话 |");
        sb.AppendLine($"| 系统与硬件环境（`diagnostics.json → systemHardware`） | {(options.IncludeSystemHardware ? "是" : "否")} | OS、CPU、显卡型号/驱动/显存、内存/提交量、磁盘、代理与兼容层 |");
        sb.AppendLine($"| 游戏客户端与热更状态（`diagnostics.json → gameClient`） | {(options.IncludeGameAndHotUpdate ? "是" : "否")} | 游戏渠道、`GameAssembly.dll`、Addressables 热更指纹、根目录注入检测与 ContentPatcher |");
        sb.AppendLine($"| 模组二进制指纹与脱敏配置（`configs/`、`diagnostics.json → mods`） | {(options.IncludeModDetailsAndConfigs ? "是" : "否")} | {configCount} 份脱敏配置文件 + DLL 哈希/PE/引用版本指纹 |");
        sb.AppendLine($"| Windows 崩溃事件与 WER（`windows-events/`、`diagnostics.json → windowsCrashEvents`） | {(options.IncludeWindowsCrashEvents ? "是" : "否")} | {windowsEventCount} 个事件/WER/Unity 崩溃文件 + 近 7 天事件日志 1000/1001/1002 |");
        sb.AppendLine($"| 运行中进程与第三方注入模块（`diagnostics.json → runningProcesses`） | {(options.IncludeProcessModules ? "是" : "否")} | 游戏进程内非系统 DLL 清单与可选实时 Debug Shell 快照 |");
        sb.AppendLine($"| Unity `Player.log`（`unity-logs/`） | {(options.IncludePlayerLog ? "是" : "否")} | {unityLogCount} 个文件 |");
        sb.AppendLine($"| Toys 工具箱日志（`toys-logs/`） | {(options.IncludeToysLogs ? "是" : "否")} | {toysLogCount} 个文件 |");
        sb.AppendLine();

        sb.AppendLine("## 3. 上游代码仓库与 Forge 模组市场地址");
        sb.AppendLine();
        sb.AppendLine("分析根因时，可从以下官方地址查阅加载器/工具箱源码、下载对应版本的 Debug `.pdb` 符号包，或按精确版本号下载第三方工坊模组并反编译（如 `ilspycmd` / ILSpy）：");
        sb.AppendLine();
        sb.AppendLine("- **CesiumLoader（加载器原生核心、SDK 与内置模组）**：");
        sb.AppendLine("  - 仓库地址：`https://github.com/higashitaniyume/CesiumLoader`");
        sb.AppendLine("  - Releases 与 Debug 符号包：`https://github.com/higashitaniyume/CesiumLoader/releases`（按 `modloader-<版本号>` 标签对应下载，其中的 `cesium-loader-debug.zip` 包含 `CesiumLoader.dll`、`version.dll`、SDK 与内置模组的 `.pdb`）");
        if (!string.IsNullOrWhiteSpace(loaderStatus?.InstalledVersion))
            sb.AppendLine($"  - 本诊断包记录的已装版本：`v{loaderStatus.InstalledVersion}`（SDK：`{loaderStatus.InstalledSdkVersion ?? "unknown"}`）");
        sb.AppendLine("- **AstralParty.Toys（桌面工具箱与诊断导出器）**：");
        sb.AppendLine("  - 仓库地址：`https://github.com/higashitaniyume/AstralParty.Toys`");
        sb.AppendLine("  - Releases：`https://github.com/higashitaniyume/AstralParty.Toys/releases`");
        sb.AppendLine("- **Forge 模组市场（工坊模组目录与精确版本下载 API）**：");
        sb.AppendLine("  - 市场首页：`https://forge.hiynet.com`");
        sb.AppendLine("  - 全量模组目录 JSON：`GET https://forge.hiynet.com/api/mod-catalog`");
        sb.AppendLine("  - 单个模组详情与版本历史：`GET https://forge.hiynet.com/api/mods/<modId>?lang=zh-Hans`");
        sb.AppendLine("  - 下载指定版本模组包：`GET https://forge.hiynet.com/api/mods/<modId>/download?version=<version>`");
        sb.AppendLine();

        sb.AppendLine("## 4. 排障要点与已知无害日志噪声");
        sb.AppendLine();
        sb.AppendLine("- **游戏运行时架构**：吉星派对基于 **Unity IL2CPP + HybridCLR**（`GameAssembly.dll` + 热更 `AstralParty.Runtime.dll`）。模组运行在 HybridCLR 解释器中，若模组针对旧版热更编译且引用了已删除/变更的字段或方法，可能触发 `MissingMethodException`/`MissingFieldException` 或原生崩溃。");
        sb.AppendLine("- **核对模组 ABI 兼容性**：对比 `diagnostics.json → mods.installedMods[].keyAssemblyReferences`（`AstralParty.Runtime` / `CesiumLoader.SDK`）与 `peTimestampUtc` 以及当前 Addressables catalog 更新时间，可快速筛查过时模组。");
        sb.AppendLine("- **崩溃与卡死分析路径**：");
        sb.AppendLine("  - 优先查看 `crash-reports/*.crash.json` 中的 `exceptionCode`、`frames[]` 与 `dumpStatus`。");
        sb.AppendLine("  - 对非空 `.dmp` 可离线执行：`cdb.exe -z <file.dmp> -y <pdb_dir>;srv*https://msdl.microsoft.com/download/symbols -c \"!analyze -v; .ecxr; kb 30; ~*k 10; q\"`。");
        sb.AppendLine("  - 若旧版加载器产出 `0 B` `.dmp` 或缺失 `.dmp`（常见于 `0xC00000FD` 栈溢出或持锁崩溃），请结合 `windows-events/` 中的事件 ID `1000`（出错模块、异常码、偏移）与 `Report.wer`（`Sig[*]` 字段），并与 `loader-logs/activity-mod-*.log`、`unity-logs/Player.log` 末尾日志交叉比对。");
        sb.AppendLine("- **常见无害日志噪声（不要单独当作根因）**：");
        sb.AppendLine("  - `Player.log` 中游戏以 `Debug.LogError` 打印的 `对局开始` 或 `资源版本NNN` 属于游戏正常日志。");
        sb.AppendLine("  - `[ModShortcut] Win32 输入后端不可用` 属于自动回退 Unity 输入的非致命提示。");
        sb.AppendLine("  - `[config] nativeWatchdogEnabled=false ignored` 表示原生看门狗默认常驻开启。");
        sb.AppendLine("  - 退出对局场景时出现的 `[InMatch] RPC 5154 / 5348 pending timeout` 属于正常的待决请求取消。");
        sb.AppendLine("  - 旧版加载器在主线程位于 `UnityPlayer!WaitForTargetFPS` -> `NtWaitForSingleObject` 时产出的 hang dump 属于帧率上限采样误报。");
        sb.AppendLine();
        sb.AppendLine("## 5. 隐私与脱敏说明");
        sb.AppendLine();
        sb.AppendLine("导出过程已自动脱敏或排除所有敏感凭据字段（`token`、`sid`、`password`、`watchCode`、`apiKey`、代理认证信息及 `account.json`）。");
        return sb.ToString();
    }
}
