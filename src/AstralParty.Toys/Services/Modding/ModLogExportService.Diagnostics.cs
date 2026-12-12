#nullable enable
using System.IO;
using System.IO.Compression;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using AstralParty.Toys.Models;
using AstralParty.Toys.Services.Common;
using AstralParty.Toys.Services.Game;
using AstralParty.Toys.Services.Skins.ContentPatcher;
using Microsoft.Win32;

namespace AstralParty.Toys.Services.Modding;

public static partial class ModLogExportService
{
    private const long MaxConfigFileBytes = 2 * 1024 * 1024;

    /// <summary>
    /// 脱敏敏感凭据类 JSON 字符串字段值；刻意不匹配裸 "key"（避免误伤 toggleKey/speedUpKey 等快捷键字段）。
    /// </summary>
    private static readonly Regex SensitiveJsonStringFieldRegex = new(
        @"(""(?:[^""\\]*(?:token|secret|password|passwd|cookie|watch_?code|authorization|bearer|jwt|session_?id|api_?key|admin_?key|auth_?key|access_?key|private_?key)[^""\\]*|sid)""\s*:\s*"")((?:\\.|[^""\\])+)("")",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly Regex UrlCredentialsRegex = new(
        @"(://)([^/@\s:]+:[^/@\s]+)(@)",
        RegexOptions.Compiled);

    private static readonly string[] SuspiciousRootDlls =
    [
        "winhttp.dll",
        "dinput8.dll",
        "dxgi.dll",
        "opengl32.dll",
        "dsound.dll",
        "bink2w64.dll",
        "version.dll.disabled",
        "doorstop_config.ini"
    ];

    private static readonly string[] SuspiciousRootFolders =
    [
        "BepInEx",
        "MelonLoader",
        "reshade-shaders"
    ];

    private sealed record ConfigExportEntry(string SourcePath, string EntryName);

    // ============================== 配置文件收集与脱敏 ==============================

    private static List<ConfigExportEntry> CollectConfigEntries(string gameDirectory, List<string> notes)
    {
        var list = new List<ConfigExportEntry>();
        if (string.IsNullOrWhiteSpace(gameDirectory)) return list;

        var loaderDir = ModConfigLocator.LoaderDirectory(gameDirectory);
        if (!Directory.Exists(loaderDir)) return list;

        void TryQueue(string sourcePath, string entryName)
        {
            if (!File.Exists(sourcePath)) return;
            var len = SafeGetFileLength(sourcePath);
            if (len > MaxConfigFileBytes)
            {
                notes.Add($"跳过过大配置文件 {entryName}（{FormatBytes(len)}）");
                return;
            }
            list.Add(new ConfigExportEntry(sourcePath, entryName));
        }

        // 加载器级配置与清单
        TryQueue(Path.Combine(loaderDir, ModManager.ConfigFileName), "configs/doorstop_config.json");
        TryQueue(Path.Combine(loaderDir, ModManager.BootOverlayFileName), "configs/boot-overlay.json");
        TryQueue(Path.Combine(loaderDir, "cesium-loader.json"), "configs/cesium-loader.json");
        TryQueue(Path.Combine(loaderDir, "update", "state.json"), "configs/update-state.json");

        // 启用模组与停用模组的 config.json（只收集 config.json，绝不收集 account.json 等敏感数据）
        CollectModFolderConfigs(ModConfigLocator.ModsDirectory(gameDirectory), "configs/mods", TryQueue);
        CollectModFolderConfigs(ModConfigLocator.DisabledModsDirectory(gameDirectory), "configs/disabled_mods", TryQueue);

        return list;
    }

    private static void CollectModFolderConfigs(
        string parentDir,
        string zipPrefix,
        Action<string, string> queue)
    {
        if (!Directory.Exists(parentDir)) return;

        IEnumerable<string> modDirs;
        try
        {
            modDirs = Directory.EnumerateDirectories(parentDir, "*", SearchOption.TopDirectoryOnly)
                .OrderBy(p => p, StringComparer.OrdinalIgnoreCase);
        }
        catch
        {
            return;
        }

        foreach (var dir in modDirs)
        {
            var modId = SanitizeZipSegment(Path.GetFileName(dir));
            var cfgPath = Path.Combine(dir, "config.json");
            if (File.Exists(cfgPath))
                queue(cfgPath, $"{zipPrefix}/{modId}/config.json");
        }
    }

    internal static string RedactSensitiveJsonText(string raw)
    {
        if (string.IsNullOrEmpty(raw)) return raw;
        return SensitiveJsonStringFieldRegex.Replace(raw, "$1***REDACTED***$3");
    }

    internal static string RedactUrlCredentials(string raw)
    {
        if (string.IsNullOrEmpty(raw)) return raw;
        return UrlCredentialsRegex.Replace(raw, "$1***$3");
    }

    private static bool TryAddRedactedConfigFile(
        ZipArchive archive,
        string sourcePath,
        string entryName,
        List<string> notes,
        out long writtenBytes)
    {
        writtenBytes = 0;
        try
        {
            string rawText;
            using (var src = new FileStream(sourcePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            using (var reader = new StreamReader(src, Encoding.UTF8, detectEncodingFromByteOrderMarks: true))
            {
                rawText = reader.ReadToEnd();
            }

            var sanitized = RedactSensitiveJsonText(rawText);
            var bytes = new UTF8Encoding(false).GetBytes(sanitized);

            var entry = archive.CreateEntry(entryName, CompressionLevel.Optimal);
            try { entry.LastWriteTime = new DateTimeOffset(File.GetLastWriteTime(sourcePath)); } catch { }
            using (var dst = entry.Open())
            {
                dst.Write(bytes, 0, bytes.Length);
            }

            writtenBytes = bytes.Length;
            return true;
        }
        catch (Exception ex)
        {
            notes.Add($"跳过无法读取的配置文件 {entryName}：{ex.Message}");
            return false;
        }
    }

    // ============================== 扩展诊断段（export-info.txt） ==============================

    private static void AppendGameClientExtras(
        StringBuilder sb,
        string gameDirectory,
        string? unityDirectory,
        string? localLowOverride)
    {
        if (!string.IsNullOrWhiteSpace(unityDirectory) && Directory.Exists(unityDirectory))
        {
            var linkDesc = DescribeDirectoryLink(unityDirectory);
            if (!string.IsNullOrEmpty(linkDesc))
                sb.AppendLine($"UnityLogDirectoryLink: {linkDesc}");
        }

        var localLowRoot = !string.IsNullOrWhiteSpace(localLowOverride)
            ? localLowOverride
            : AccountProfileService.LocalLowRoot() ?? Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                "AppData", "LocalLow");
        var feimoRoot = Path.Combine(localLowRoot, "feimo");
        if (!Directory.Exists(feimoRoot)) return;

        var siblings = new List<string>();
        try
        {
            foreach (var sub in Directory.EnumerateDirectories(feimoRoot, "*", SearchOption.TopDirectoryOnly)
                .OrderBy(p => p, StringComparer.OrdinalIgnoreCase)
                .Take(20))
            {
                var name = Path.GetFileName(sub);
                var playerLog = Path.Combine(sub, "Player.log");
                if (File.Exists(playerLog))
                {
                    siblings.Add($"{name} (Player.log {FormatBytes(SafeGetFileLength(playerLog))}, {SafeGetLastWriteLocalString(playerLog)})");
                }
                else
                {
                    siblings.Add($"{name} (no Player.log)");
                }
            }
        }
        catch { }

        if (siblings.Count > 0)
            sb.AppendLine($"LocalLowSiblings (feimo): {string.Join("; ", siblings)}");
    }

    private static void AppendAddressablesSection(StringBuilder sb, string gameDirectory, string? unityDirectory)
    {
        sb.AppendLine();
        sb.AppendLine("[Addressables & HotUpdate]");

        // 1. LocalLow\...\com.unity.addressables 下 catalog_*.hash 内容与 catalog_*.json 指纹
        var localAaDir = !string.IsNullOrWhiteSpace(unityDirectory)
            ? Path.Combine(unityDirectory, "com.unity.addressables")
            : null;
        if (!string.IsNullOrEmpty(localAaDir) && Directory.Exists(localAaDir))
        {
            sb.AppendLine($"LocalCatalogDir: {localAaDir}");
            var catalogFiles = SafeEnumerateTopFiles(localAaDir)
                .Where(f => Path.GetFileName(f).StartsWith("catalog", StringComparison.OrdinalIgnoreCase))
                .OrderBy(f => f, StringComparer.OrdinalIgnoreCase)
                .Take(20)
                .ToList();
            if (catalogFiles.Count == 0)
            {
                sb.AppendLine("  LocalCatalogFiles: (none)");
            }
            else
            {
                foreach (var f in catalogFiles)
                {
                    var name = Path.GetFileName(f);
                    if (name.EndsWith(".hash", StringComparison.OrdinalIgnoreCase))
                    {
                        var content = SafeReadTrimmedText(f, 128);
                        sb.AppendLine($"  - {name}: {FormatBytes(SafeGetFileLength(f))}, {SafeGetLastWriteLocalString(f)}, value=\"{content}\"");
                    }
                    else
                    {
                        sb.AppendLine($"  - {name}: {DescribeBinaryFile(f)}");
                    }
                }
            }

            var localBundles = Path.Combine(localAaDir, "AssetBundles");
            if (Directory.Exists(localBundles))
                sb.AppendLine($"  LocalAssetBundlesCache: {CountTopSubdirectories(localBundles)} bundle dir(s)");
        }
        else
        {
            sb.AppendLine("LocalCatalogDir: (not found)");
        }

        // 2. 游戏目录 *_Data 下的内置 StreamingAssets\aa 与 AssetBundles 缓存
        var dataDir = FindGameDataDirectory(gameDirectory);
        if (!string.IsNullOrEmpty(dataDir))
        {
            sb.AppendLine($"GameDataDir: {dataDir}");
            var streamingAa = Path.Combine(dataDir, "StreamingAssets", "aa");
            if (Directory.Exists(streamingAa))
            {
                var settingsPath = Path.Combine(streamingAa, "settings.json");
                var catalogBundlePath = Path.Combine(streamingAa, "catalog.bundle");
                if (File.Exists(settingsPath))
                {
                    var summary = SummarizeAddressablesSettings(settingsPath);
                    sb.AppendLine($"  StreamingAssets/aa/settings.json: {FormatBytes(SafeGetFileLength(settingsPath))}, {SafeGetLastWriteLocalString(settingsPath)}{summary}");
                }
                else
                {
                    sb.AppendLine("  StreamingAssets/aa/settings.json: (missing)");
                }
                sb.AppendLine($"  StreamingAssets/aa/catalog.bundle: {DescribeFileMetaOnly(catalogBundlePath)}");
            }
            else
            {
                sb.AppendLine("  StreamingAssets/aa: (missing)");
            }

            var dataBundles = Path.Combine(dataDir, "com.unity.addressables", "AssetBundles");
            if (Directory.Exists(dataBundles))
                sb.AppendLine($"  GameDataAssetBundlesCache: {CountTopSubdirectories(dataBundles)} bundle dir(s)");
            else
                sb.AppendLine("  GameDataAssetBundlesCache: (not found)");
        }
        else
        {
            sb.AppendLine("GameDataDir: (not found)");
        }
    }

    private static void AppendNetworkProxySection(StringBuilder sb)
    {
        sb.AppendLine();
        sb.AppendLine("[Network & Proxy]");

        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings");
            if (key != null)
            {
                var enabledObj = key.GetValue("ProxyEnable");
                var proxyEnabled = enabledObj is int iv && iv != 0;
                var proxyServer = RedactUrlCredentials((key.GetValue("ProxyServer") as string ?? "").Trim());
                var autoConfig = RedactUrlCredentials((key.GetValue("AutoConfigURL") as string ?? "").Trim());
                sb.AppendLine($"WinInetProxy: enabled={proxyEnabled}" +
                    (proxyServer.Length > 0 ? $", server={proxyServer}" : "") +
                    (autoConfig.Length > 0 ? $", pac={autoConfig}" : ""));
            }
            else
            {
                sb.AppendLine("WinInetProxy: (unavailable)");
            }
        }
        catch
        {
            sb.AppendLine("WinInetProxy: (unreadable)");
        }

        var envNames = new[] { "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY" };
        var envParts = new List<string>();
        foreach (var env in envNames)
        {
            var val = Environment.GetEnvironmentVariable(env);
            if (!string.IsNullOrWhiteSpace(val))
                envParts.Add($"{env}={RedactUrlCredentials(val.Trim())}");
        }
        sb.AppendLine($"EnvProxy: {(envParts.Count > 0 ? string.Join("; ", envParts) : "(none)")}");
    }

    private static void AppendEnvironmentSecuritySection(StringBuilder sb, string gameDirectory, string? unityDirectory)
    {
        sb.AppendLine();
        sb.AppendLine("[Environment & Integrity]");

        var isElevated = false;
        try
        {
            using var id = WindowsIdentity.GetCurrent();
            isElevated = new WindowsPrincipal(id).IsInRole(WindowsBuiltInRole.Administrator);
        }
        catch { }
        sb.AppendLine($"ToysElevated: {isElevated}");

        // 检查核心加载器 DLL 是否残留浏览器下载拦截标记（Zone.Identifier ADS）
        var adsNotes = new List<string>();
        foreach (var dllName in new[] { ModManager.LoaderDllName, ModManager.CoreDllName })
        {
            var p = Path.Combine(gameDirectory, dllName);
            if (File.Exists(p) && HasZoneIdentifier(p))
                adsNotes.Add(dllName);
        }
        sb.AppendLine($"ZoneIdentifierBlocked: {(adsNotes.Count > 0 ? string.Join(", ", adsNotes) : "none")}");

        // 检查游戏根目录潜在冲突 DLL / 其它加载器目录
        var conflicts = new List<string>();
        if (Directory.Exists(gameDirectory))
        {
            foreach (var f in SuspiciousRootDlls)
            {
                var p = Path.Combine(gameDirectory, f);
                if (File.Exists(p))
                    conflicts.Add($"{f} ({FormatBytes(SafeGetFileLength(p))})");
            }
            foreach (var d in SuspiciousRootFolders)
            {
                if (Directory.Exists(Path.Combine(gameDirectory, d)))
                    conflicts.Add($"{d}\\");
            }
        }
        sb.AppendLine($"OtherRootHookFiles: {(conflicts.Count > 0 ? string.Join(", ", conflicts) : "none")}");

        if (!string.IsNullOrWhiteSpace(unityDirectory))
        {
            try
            {
                var readOnly = Directory.Exists(unityDirectory) &&
                    (new DirectoryInfo(unityDirectory).Attributes & FileAttributes.ReadOnly) != 0;
                sb.AppendLine($"LocalLowDirReadOnlyFlag: {readOnly}");
            }
            catch { }
        }
    }

    private static void AppendLoaderMetadataFiles(StringBuilder sb, string gameDirectory)
    {
        var loaderDir = ModConfigLocator.LoaderDirectory(gameDirectory);
        if (!Directory.Exists(loaderDir)) return;

        var metaFiles = new[]
        {
            ("doorstop_config.json", Path.Combine(loaderDir, ModManager.ConfigFileName)),
            ("cesium-loader.json", Path.Combine(loaderDir, "cesium-loader.json")),
            ("boot-overlay.json", Path.Combine(loaderDir, ModManager.BootOverlayFileName)),
            ("update/state.json", Path.Combine(loaderDir, "update", "state.json"))
        };
        var parts = metaFiles.Select(m => $"{m.Item1}={DescribeFileMetaOnly(m.Item2)}");
        sb.AppendLine($"LoaderFiles: {string.Join(" | ", parts)}");
    }

    private static void AppendSdkSection(StringBuilder sb, string gameDirectory, ModStatus? loaderStatus)
    {
        var sdkDir = Path.Combine(ModConfigLocator.LoaderDirectory(gameDirectory), ModManager.SdkFolderName);
        var diskDlls = Directory.Exists(sdkDir)
            ? SafeEnumerateTopFiles(sdkDir)
                .Where(f => f.EndsWith(".dll", StringComparison.OrdinalIgnoreCase))
                .OrderBy(f => f, StringComparer.OrdinalIgnoreCase)
                .ToList()
            : [];

        var versionByFile = (loaderStatus?.Sdk ?? [])
            .GroupBy(s => s.FileName, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.First().Version, StringComparer.OrdinalIgnoreCase);

        if (diskDlls.Count > 0)
        {
            sb.AppendLine();
            sb.AppendLine($"[SDK Assemblies ({diskDlls.Count})]");
            foreach (var dll in diskDlls)
            {
                var name = Path.GetFileName(dll);
                var ver = versionByFile.TryGetValue(name, out var v) && !string.IsNullOrWhiteSpace(v)
                    ? v
                    : TryReadFileVersion(dll);
                sb.AppendLine($"  - {name} v{OrUnknown(ver)} · {DescribeBinaryFile(dll)}");
            }
        }
        else if (loaderStatus?.Sdk is { Count: > 0 })
        {
            sb.AppendLine();
            sb.AppendLine($"[SDK Assemblies ({loaderStatus.Sdk.Count})]");
            foreach (var sdk in loaderStatus.Sdk)
                sb.AppendLine($"  - {sdk.FileName} v{OrUnknown(sdk.Version)}");
        }
    }

    private static void AppendModDirectoryIntegritySection(StringBuilder sb, string gameDirectory, ModStatus? loaderStatus)
    {
        var modsDir = ModConfigLocator.ModsDirectory(gameDirectory);
        var disabledDir = ModConfigLocator.DisabledModsDirectory(gameDirectory);
        if (!Directory.Exists(modsDir) && !Directory.Exists(disabledDir)) return;

        var enabledFolders = SafeEnumerateTopDirectories(modsDir);
        var disabledFolders = SafeEnumerateTopDirectories(disabledDir);
        var enabledNames = enabledFolders.Select(Path.GetFileName).Where(n => !string.IsNullOrEmpty(n)).Select(n => n!).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var disabledNames = disabledFolders.Select(Path.GetFileName).Where(n => !string.IsNullOrEmpty(n)).Select(n => n!).ToHashSet(StringComparer.OrdinalIgnoreCase);

        var duplicates = enabledNames.Intersect(disabledNames, StringComparer.OrdinalIgnoreCase)
            .OrderBy(x => x, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var missingDll = new List<string>();
        foreach (var dir in enabledFolders)
        {
            if (!SafeEnumerateTopFiles(dir).Any(f => f.EndsWith(".dll", StringComparison.OrdinalIgnoreCase)))
                missingDll.Add($"mods/{Path.GetFileName(dir)}");
        }
        foreach (var dir in disabledFolders)
        {
            if (!SafeEnumerateTopFiles(dir).Any(f => f.EndsWith(".dll", StringComparison.OrdinalIgnoreCase)))
                missingDll.Add($"disabled_mods/{Path.GetFileName(dir)}");
        }

        var flatDlls = SafeEnumerateTopFiles(modsDir)
            .Where(f => f.EndsWith(".dll", StringComparison.OrdinalIgnoreCase))
            .Select(Path.GetFileName)
            .Where(n => !string.IsNullOrEmpty(n))
            .ToList();

        sb.AppendLine();
        sb.AppendLine("[Mod Directory Integrity]");
        sb.AppendLine($"  mods/ subdirs: {enabledFolders.Count}" +
            (flatDlls.Count > 0 ? $" (+ {flatDlls.Count} flat DLLs: {string.Join(", ", flatDlls)})" : "") +
            $" | disabled_mods/ subdirs: {disabledFolders.Count}");
        sb.AppendLine($"  DuplicateInBothDirs: {(duplicates.Count > 0 ? string.Join(", ", duplicates) : "none")}");
        sb.AppendLine($"  DirsWithoutDll: {(missingDll.Count > 0 ? string.Join(", ", missingDll) : "none")}");

        if (loaderStatus?.Mods != null)
        {
            var statusEnabled = loaderStatus.Mods.Count(m => m.Enabled);
            var statusDisabled = loaderStatus.Mods.Count(m => !m.Enabled);
            if (statusEnabled != enabledFolders.Count + flatDlls.Count || statusDisabled != disabledFolders.Count)
            {
                sb.AppendLine($"  Note: ModStatus counts (ON={statusEnabled}, OFF={statusDisabled}) differ from raw directory counts (mods={enabledFolders.Count + flatDlls.Count}, disabled_mods={disabledFolders.Count})");
            }
        }
    }

    private static void AppendContentPatcherAndSkinsSection(StringBuilder sb, string gameDirectory)
    {
        var loaderDir = ModConfigLocator.LoaderDirectory(gameDirectory);
        if (!Directory.Exists(loaderDir)) return;

        var packsDir = ContentPackManager.PacksRoot(gameDirectory);
        var legacyDirs = new[] { "skins", "characters", "audio" }
            .Select(name => (Name: name, Path: Path.Combine(loaderDir, name)))
            .Where(x => Directory.Exists(x.Path))
            .ToList();

        var packFolders = SafeEnumerateTopDirectories(packsDir);
        if (packFolders.Count == 0 && legacyDirs.Count == 0) return;

        sb.AppendLine();
        sb.AppendLine("[ContentPatcher & Skins]");
        sb.AppendLine($"  ContentPacks ({packFolders.Count}):");
        if (packFolders.Count == 0)
        {
            sb.AppendLine("    (none)");
        }
        else
        {
            foreach (var dir in packFolders.Take(40))
                sb.AppendLine($"    - {DescribeContentPack(dir)}");
            if (packFolders.Count > 40)
                sb.AppendLine($"    ... and {packFolders.Count - 40} more packs");
        }

        foreach (var leg in legacyDirs)
        {
            var schemes = SafeEnumerateTopDirectories(leg.Path)
                .Select(Path.GetFileName)
                .Where(n => !string.IsNullOrEmpty(n))
                .Take(30)
                .ToList();
            sb.AppendLine($"  Legacy {leg.Name}/ ({schemes.Count} dirs): {(schemes.Count > 0 ? string.Join(", ", schemes) : "(empty)")}");
        }
    }

    private static void AppendBundledConfigsSection(StringBuilder sb, List<(string EntryName, long Bytes)> includedConfigEntries)
    {
        sb.AppendLine();
        sb.AppendLine($"[Bundled Config Files ({includedConfigEntries.Count})]");
        if (includedConfigEntries.Count == 0)
        {
            sb.AppendLine("  (none)");
            return;
        }
        foreach (var (entryName, bytes) in includedConfigEntries)
            sb.AppendLine($"  - {entryName} ({FormatBytes(bytes)})");
    }

    private static void AppendLatestCrashTextDigest(StringBuilder sb, List<string> allCrashFiles)
    {
        var latestTxt = allCrashFiles.FirstOrDefault(f => f.EndsWith(".txt", StringComparison.OrdinalIgnoreCase));
        if (string.IsNullOrEmpty(latestTxt)) return;

        try
        {
            var lines = new List<string>();
            using var fs = new FileStream(latestTxt, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var reader = new StreamReader(fs, Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
            for (int i = 0; i < 12; i++)
            {
                var line = reader.ReadLine();
                if (line is null) break;
                var trimmed = line.Trim();
                if (trimmed.StartsWith("time", StringComparison.OrdinalIgnoreCase)
                    || trimmed.StartsWith("exception", StringComparison.OrdinalIgnoreCase)
                    || trimmed.StartsWith("address", StringComparison.OrdinalIgnoreCase)
                    || trimmed.StartsWith("detail", StringComparison.OrdinalIgnoreCase))
                {
                    lines.Add(trimmed);
                }
            }
            if (lines.Count > 0)
                sb.AppendLine($"  LatestCrashDigest ({Path.GetFileName(latestTxt)}): {string.Join(" | ", lines)}");
        }
        catch { }
    }

    // ============================== 辅助工具 ==============================

    private static string? FindGameDataDirectory(string gameDirectory)
    {
        if (string.IsNullOrWhiteSpace(gameDirectory) || !Directory.Exists(gameDirectory)) return null;
        try
        {
            return Directory.EnumerateDirectories(gameDirectory, "*_Data", SearchOption.TopDirectoryOnly)
                .OrderBy(p => p, StringComparer.OrdinalIgnoreCase)
                .FirstOrDefault();
        }
        catch
        {
            return null;
        }
    }

    private static string DescribeFileMetaOnly(string path)
    {
        try
        {
            if (!File.Exists(path)) return "(missing)";
            var fi = new FileInfo(path);
            return $"present ({FormatBytes(fi.Length)}, {fi.LastWriteTime:yyyy-MM-dd HH:mm:ss})";
        }
        catch
        {
            return "(unreadable)";
        }
    }

    private static string SafeReadTrimmedText(string path, int maxChars)
    {
        try
        {
            using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var reader = new StreamReader(fs, Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
            var buf = new char[maxChars];
            int n = reader.Read(buf, 0, maxChars);
            return new string(buf, 0, n).Replace("\r", "").Replace("\n", " ").Trim();
        }
        catch
        {
            return "(unreadable)";
        }
    }

    private static string SummarizeAddressablesSettings(string settingsPath)
    {
        try
        {
            using var fs = new FileStream(settingsPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var doc = JsonDocument.Parse(fs);
            var root = doc.RootElement;
            var parts = new List<string>();
            if (root.TryGetProperty("m_SettingsHash", out var h) && h.ValueKind == JsonValueKind.String)
                parts.Add($"hash={h.GetString()}");
            if (root.TryGetProperty("m_DisableCatalogUpdateOnStart", out var d) && d.ValueKind is JsonValueKind.True or JsonValueKind.False)
                parts.Add($"disableUpdateOnStart={d.GetBoolean()}");
            if (root.TryGetProperty("m_AddressablesVersion", out var v) && v.ValueKind == JsonValueKind.String)
                parts.Add($"aaVer={v.GetString()}");
            return parts.Count > 0 ? $" ({string.Join(", ", parts)})" : "";
        }
        catch
        {
            return "";
        }
    }

    private static string DescribeContentPack(string packDir)
    {
        var folder = Path.GetFileName(packDir);
        string? name = null, version = null, author = null;
        int? changesCount = null;

        var manifestPath = Path.Combine(packDir, "manifest.json");
        if (File.Exists(manifestPath))
        {
            try
            {
                using var fs = new FileStream(manifestPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                using var doc = JsonDocument.Parse(fs);
                var root = doc.RootElement;
                if (root.TryGetProperty("Name", out var nEl) || root.TryGetProperty("name", out nEl))
                    name = nEl.GetString();
                if (root.TryGetProperty("Version", out var vEl) || root.TryGetProperty("version", out vEl))
                    version = vEl.GetString();
                if (root.TryGetProperty("Author", out var aEl) || root.TryGetProperty("author", out aEl))
                    author = aEl.GetString();
            }
            catch { }
        }

        var contentPath = Path.Combine(packDir, "content.json");
        if (File.Exists(contentPath))
        {
            try
            {
                using var fs = new FileStream(contentPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                using var doc = JsonDocument.Parse(fs);
                var root = doc.RootElement;
                if ((root.TryGetProperty("Changes", out var cEl) || root.TryGetProperty("changes", out cEl))
                    && cEl.ValueKind == JsonValueKind.Array)
                {
                    changesCount = cEl.GetArrayLength();
                }
            }
            catch { }
        }

        var sb = new StringBuilder(folder);
        if (!string.IsNullOrWhiteSpace(name) && !string.Equals(name, folder, StringComparison.OrdinalIgnoreCase))
            sb.Append($" \"{name}\"");
        if (!string.IsNullOrWhiteSpace(version))
            sb.Append($" v{version}");
        if (!string.IsNullOrWhiteSpace(author))
            sb.Append($" by {author}");
        if (changesCount.HasValue)
            sb.Append($" ({changesCount.Value} changes)");
        return sb.ToString();
    }

    private static string DescribeDirectoryLink(string directory)
    {
        try
        {
            var di = new DirectoryInfo(directory);
            if ((di.Attributes & FileAttributes.ReparsePoint) != 0)
                return $"ReparsePoint -> {di.LinkTarget ?? "(unknown target)"}";
            var parent = di.Parent;
            if (parent != null && (parent.Attributes & FileAttributes.ReparsePoint) != 0)
                return $"Parent({parent.Name}) ReparsePoint -> {parent.LinkTarget ?? "(unknown target)"}";
        }
        catch { }
        return "";
    }

    private static bool HasZoneIdentifier(string filePath)
    {
        try
        {
            return File.Exists(filePath + ":Zone.Identifier");
        }
        catch
        {
            return false;
        }
    }

    private static int CountTopSubdirectories(string dir)
    {
        try
        {
            return Directory.EnumerateDirectories(dir, "*", SearchOption.TopDirectoryOnly).Count();
        }
        catch
        {
            return 0;
        }
    }

    private static List<string> SafeEnumerateTopDirectories(string dir)
    {
        if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir)) return [];
        try
        {
            return Directory.EnumerateDirectories(dir, "*", SearchOption.TopDirectoryOnly)
                .OrderBy(p => p, StringComparer.OrdinalIgnoreCase)
                .ToList();
        }
        catch
        {
            return [];
        }
    }

    // ============================== Windows 兼容性属性（AppCompatFlags\Layers） ==============================

    private const string AppCompatLayersSubKey = @"Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers";

    internal sealed record CompatLayerRecord(string NormalizedPath, string? UserFlags, string? MachineFlags);

    private static void AppendCompatibilityFlagsSection(StringBuilder sb, string gameDirectory, string? detectedExe)
    {
        var layers = ReadAppCompatLayers();
        var targets = DiscoverCompatibilityTargets(gameDirectory, detectedExe);
        AppendCompatibilityFlagsSectionCore(sb, targets, layers);
    }

    internal static void AppendCompatibilityFlagsSectionCore(
        StringBuilder sb,
        IReadOnlyList<(string Label, string ExePath)> targets,
        IReadOnlyDictionary<string, CompatLayerRecord> layers)
    {
        sb.AppendLine();
        sb.AppendLine("[Compatibility Flags (AppCompatFlags\\Layers)]");

        var seenPaths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var (label, rawPath) in targets)
        {
            var norm = NormalizeCompatPath(rawPath);
            if (string.IsNullOrEmpty(norm) || !seenPaths.Add(norm)) continue;

            if (layers.TryGetValue(norm, out var rec))
            {
                sb.AppendLine($"  {label}: {rec.NormalizedPath}");
                FormatCompatLayerLines(sb, rec);
            }
            else
            {
                sb.AppendLine($"  {label}: {norm} -> (default / none)");
            }
        }

        // 兜底：若用户给其它路径下的 Steam / TapTap / WeGame / Bilibili / 游戏 exe 设过兼容性，一并捞出
        var extraMatches = layers.Values
            .Where(r => !seenPaths.Contains(r.NormalizedPath) && IsRelevantLauncherOrGameLayerPath(r.NormalizedPath))
            .OrderBy(r => r.NormalizedPath, StringComparer.OrdinalIgnoreCase)
            .Take(20)
            .ToList();

        if (extraMatches.Count > 0)
        {
            sb.AppendLine("  MatchedLayerEntries (other paths):");
            foreach (var rec in extraMatches)
            {
                sb.AppendLine($"    - {rec.NormalizedPath}");
                FormatCompatLayerLines(sb, rec, "      ");
            }
        }
    }

    private static void FormatCompatLayerLines(StringBuilder sb, CompatLayerRecord rec, string indent = "    ")
    {
        if (!string.IsNullOrWhiteSpace(rec.UserFlags))
            sb.AppendLine($"{indent}HKCU (CurrentUser): raw=\"{rec.UserFlags}\" | parsed=[{DescribeCompatibilityFlags(rec.UserFlags)}]");
        if (!string.IsNullOrWhiteSpace(rec.MachineFlags))
            sb.AppendLine($"{indent}HKLM (AllUsers): raw=\"{rec.MachineFlags}\" | parsed=[{DescribeCompatibilityFlags(rec.MachineFlags)}]");
    }

    internal static string DescribeCompatibilityFlags(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return "none";

        var tokens = raw.Split([' ', '\t'], StringSplitOptions.RemoveEmptyEntries);
        var items = new List<string>();

        for (int i = 0; i < tokens.Length; i++)
        {
            var tok = tokens[i].Trim();
            if (tok.Length == 0 || tok == "~") continue;
            var upper = tok.ToUpperInvariant();

            // 组合标志：GDIDPISCALING DPIUNAWARE = 高 DPI 替代「系统(增强)」
            if (upper == "GDIDPISCALING" && i + 1 < tokens.Length
                && tokens[i + 1].Equals("DPIUNAWARE", StringComparison.OrdinalIgnoreCase))
            {
                items.Add("HighDpiOverride=System(Enhanced)");
                i++;
                continue;
            }

            var mapped = upper switch
            {
                "WIN95" => "CompatMode=Windows 95",
                "WIN98" => "CompatMode=Windows 98/ME",
                "WIN4SP5" => "CompatMode=Windows NT 4.0 SP5",
                "WINXPSP2" => "CompatMode=Windows XP SP2",
                "WINXPSP3" => "CompatMode=Windows XP SP3",
                "VISTARTM" => "CompatMode=Windows Vista",
                "VISTASP1" => "CompatMode=Windows Vista SP1",
                "VISTASP2" => "CompatMode=Windows Vista SP2",
                "WIN7RTM" => "CompatMode=Windows 7",
                "WIN8RTM" => "CompatMode=Windows 8",
                "256COLOR" => "ReducedColor=8-bit(256)",
                "16BITCOLOR" => "ReducedColor=16-bit(65536)",
                "640X480" => "Resolution640x480=On",
                "DISABLEDXMAXIMIZEDWINDOWEDMODE" => "DisableFullscreenOptimizations=On",
                "RUNASADMIN" => "RunAsAdministrator=On",
                "REGISTERAPPRESTART" => "RegisterForRestart=On",
                "HIGHDPIAWARE" => "HighDpiOverride=Application",
                "DPIUNAWARE" => "HighDpiOverride=System",
                "GDIDPISCALING" => "HighDpiOverride=GdiScaling",
                "PERPROCESSSYSTEMDPIFORCEON" => "ProgramDpi=UseOnOpen",
                "PERPROCESSSYSTEMDPIFORCEOFF" => "ProgramDpi=UseOnSignIn",
                "ELEVATECREATEPROCESS" => "ElevateCreateProcess=On",
                _ => $"Other={tok}"
            };
            items.Add(mapped);
        }

        return items.Count > 0 ? string.Join(", ", items) : "none";
    }

    internal static string NormalizeCompatPath(string? rawPath)
    {
        if (string.IsNullOrWhiteSpace(rawPath)) return "";
        var trimmed = rawPath.Trim().Trim('"');
        if (trimmed.Length == 0) return "";
        var replaced = trimmed.Replace('/', '\\');
        try
        {
            return Path.GetFullPath(replaced);
        }
        catch
        {
            return replaced;
        }
    }

    private static bool IsRelevantLauncherOrGameLayerPath(string normalizedPath)
    {
        var file = Path.GetFileName(normalizedPath).ToLowerInvariant();
        if (file is "steam.exe" or "wegame.exe" or "tgp_daemon.exe"
            or "taptap.exe" or "taptappc.exe" or "taptap_pc.exe"
            or "bilibili.exe" or "biligame.exe" or "bilibiligamecenter.exe" or "biligamecenter.exe"
            or "吉星派对.exe" or "astralparty_cn.exe" or "astralparty_int.exe" or "astralparty.exe")
            return true;

        var lower = normalizedPath.ToLowerInvariant();
        return (lower.Contains("\\taptap\\") && file.Contains("taptap"))
            || (lower.Contains("\\wegame\\") && file.Contains("wegame"))
            || ((lower.Contains("\\bilibili") || lower.Contains("\\biligame")) && (file.Contains("bili") || file.Contains("game")));
    }

    private static Dictionary<string, CompatLayerRecord> ReadAppCompatLayers()
    {
        var userMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var machineMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        ReadLayerHive(RegistryHive.CurrentUser, RegistryView.Default, userMap);
        ReadLayerHive(RegistryHive.LocalMachine, RegistryView.Registry64, machineMap);
        ReadLayerHive(RegistryHive.LocalMachine, RegistryView.Registry32, machineMap);

        var allKeys = new HashSet<string>(userMap.Keys, StringComparer.OrdinalIgnoreCase);
        allKeys.UnionWith(machineMap.Keys);

        var result = new Dictionary<string, CompatLayerRecord>(StringComparer.OrdinalIgnoreCase);
        foreach (var key in allKeys)
        {
            userMap.TryGetValue(key, out var uVal);
            machineMap.TryGetValue(key, out var mVal);
            result[key] = new CompatLayerRecord(key, uVal, mVal);
        }
        return result;
    }

    private static void ReadLayerHive(RegistryHive hive, RegistryView view, Dictionary<string, string> target)
    {
        try
        {
            using var baseKey = RegistryKey.OpenBaseKey(hive, view);
            using var key = baseKey.OpenSubKey(AppCompatLayersSubKey);
            if (key is null) return;
            foreach (var name in key.GetValueNames())
            {
                if (string.IsNullOrWhiteSpace(name)) continue;
                var val = key.GetValue(name) as string;
                if (string.IsNullOrWhiteSpace(val)) continue;
                var norm = NormalizeCompatPath(name);
                if (norm.Length > 0 && !target.ContainsKey(norm))
                    target[norm] = val.Trim();
            }
        }
        catch { }
    }

    private static List<(string Label, string ExePath)> DiscoverCompatibilityTargets(string gameDirectory, string? detectedExe)
    {
        var list = new List<(string Label, string ExePath)>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        void AddIfValid(string label, string? path, bool requireExists = true)
        {
            var norm = NormalizeCompatPath(path);
            if (string.IsNullOrEmpty(norm)) return;
            if (requireExists && !File.Exists(norm)) return;
            if (seen.Add(norm))
                list.Add((label, norm));
        }

        // 1. 游戏本体 exe（即使目录不完整也列出以便对照）
        if (!string.IsNullOrWhiteSpace(gameDirectory) && !string.IsNullOrWhiteSpace(detectedExe))
            AddIfValid("Game", Path.Combine(gameDirectory, detectedExe), requireExists: false);

        // 2. Toys 自身 exe
        try
        {
            var selfExe = Environment.ProcessPath;
            if (!string.IsNullOrWhiteSpace(selfExe) && selfExe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                AddIfValid("Toys", selfExe, requireExists: false);
        }
        catch { }

        // 3. Steam
        foreach (var p in FindSteamExeCandidates())
            AddIfValid("Steam", p, requireExists: true);

        // 4. TapTap / WeGame / Bilibili（搜不到就跳过）
        foreach (var p in FindProtocolExeCandidates("taptap"))
            AddIfValid("TapTap", p, requireExists: true);

        foreach (var p in FindWeGameExeCandidates())
            AddIfValid("WeGame", p, requireExists: true);

        foreach (var p in FindProtocolExeCandidates("bilibili", "biligame", "bgame"))
            AddIfValid("Bilibili", p, requireExists: true);

        // 单次遍历 Uninstall 键补齐 TapTap / WeGame / Bilibili
        foreach (var (label, exePath) in FindLauncherExesFromUninstall())
            AddIfValid(label, exePath, requireExists: true);

        return list;
    }

    private static IEnumerable<string> FindSteamExeCandidates()
    {
        var list = new List<string>();
        try
        {
            using var k = Registry.CurrentUser.OpenSubKey(@"Software\Valve\Steam");
            var exe = k?.GetValue("SteamExe") as string;
            if (!string.IsNullOrWhiteSpace(exe)) list.Add(exe);
            var dir = k?.GetValue("SteamPath") as string;
            if (!string.IsNullOrWhiteSpace(dir)) list.Add(Path.Combine(dir, "steam.exe"));
        }
        catch { }

        foreach (var view in new[] { RegistryView.Registry32, RegistryView.Registry64 })
        {
            try
            {
                using var baseKey = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, view);
                using var k = baseKey.OpenSubKey(@"SOFTWARE\Valve\Steam");
                var dir = k?.GetValue("InstallPath") as string;
                if (!string.IsNullOrWhiteSpace(dir)) list.Add(Path.Combine(dir, "steam.exe"));
            }
            catch { }
        }
        return list;
    }

    private static IEnumerable<string> FindWeGameExeCandidates()
    {
        var list = new List<string>();
        list.AddRange(FindProtocolExeCandidates("wegame", "tgp"));

        foreach (var (hive, view) in new[]
        {
            (RegistryHive.CurrentUser, RegistryView.Default),
            (RegistryHive.LocalMachine, RegistryView.Registry32),
            (RegistryHive.LocalMachine, RegistryView.Registry64)
        })
        {
            try
            {
                using var baseKey = RegistryKey.OpenBaseKey(hive, view);
                using var k = baseKey.OpenSubKey(@"Software\Tencent\WeGame");
                if (k is null) continue;
                foreach (var valName in new[] { "InstallPath", "Path", "wegame_path", "LauncherPath" })
                {
                    var raw = k.GetValue(valName) as string;
                    if (string.IsNullOrWhiteSpace(raw)) continue;
                    if (raw.Trim().Trim('"').EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                        list.Add(raw);
                    else
                        list.Add(Path.Combine(raw.Trim().Trim('"'), "wegame.exe"));
                }
            }
            catch { }
        }
        return list;
    }

    private static IEnumerable<string> FindProtocolExeCandidates(params string[] protocols)
    {
        var list = new List<string>();
        foreach (var proto in protocols)
        {
            try
            {
                using var k = Registry.ClassesRoot.OpenSubKey($@"{proto}\shell\open\command");
                var cmd = k?.GetValue(null) as string;
                var exe = ExtractExeFromCommandLine(cmd);
                if (!string.IsNullOrEmpty(exe)) list.Add(exe);
            }
            catch { }
        }
        return list;
    }

    private static List<(string Label, string ExePath)> FindLauncherExesFromUninstall()
    {
        var list = new List<(string Label, string ExePath)>();
        const string uninstallPath = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall";

        foreach (var (hive, view) in new[]
        {
            (RegistryHive.CurrentUser, RegistryView.Default),
            (RegistryHive.LocalMachine, RegistryView.Registry32),
            (RegistryHive.LocalMachine, RegistryView.Registry64)
        })
        {
            try
            {
                using var baseKey = RegistryKey.OpenBaseKey(hive, view);
                using var root = baseKey.OpenSubKey(uninstallPath);
                if (root is null) continue;
                foreach (var subName in root.GetSubKeyNames())
                {
                    try
                    {
                        using var sub = root.OpenSubKey(subName);
                        if (sub is null) continue;
                        var display = (sub.GetValue("DisplayName") as string ?? "").Trim();
                        if (display.Length == 0) continue;

                        string? label = null;
                        string[] preferredExes = [];
                        if (display.Contains("TapTap", StringComparison.OrdinalIgnoreCase))
                        {
                            label = "TapTap";
                            preferredExes = ["TapTap.exe", "TapTapPC.exe", "taptap_pc.exe"];
                        }
                        else if (display.Contains("WeGame", StringComparison.OrdinalIgnoreCase))
                        {
                            label = "WeGame";
                            preferredExes = ["wegame.exe"];
                        }
                        else if (display.Contains("bilibili", StringComparison.OrdinalIgnoreCase)
                            || display.Contains("哔哩哔哩", StringComparison.OrdinalIgnoreCase)
                            || display.Contains("biligame", StringComparison.OrdinalIgnoreCase))
                        {
                            label = "Bilibili";
                            preferredExes = ["bilibili.exe", "BiliGame.exe", "BilibiliGameCenter.exe", "BiliGameCenter.exe"];
                        }

                        if (label is null) continue;

                        var iconExe = ExtractExeFromCommandLine(sub.GetValue("DisplayIcon") as string);
                        if (!string.IsNullOrEmpty(iconExe) && !iconExe.Contains("unins", StringComparison.OrdinalIgnoreCase))
                            list.Add((label, iconExe));

                        var loc = (sub.GetValue("InstallLocation") as string ?? "").Trim().Trim('"');
                        if (loc.Length > 0 && Directory.Exists(loc))
                        {
                            foreach (var exeName in preferredExes)
                            {
                                var candidate = Path.Combine(loc, exeName);
                                if (File.Exists(candidate))
                                    list.Add((label, candidate));
                            }
                        }
                    }
                    catch { }
                }
            }
            catch { }
        }

        return list;
    }

    internal static string? ExtractExeFromCommandLine(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var s = raw.Trim();
        // 处理 DisplayIcon 末尾的 ",0" 或 ",-1"
        int comma = s.LastIndexOf(',');
        if (comma > 0 && s[..comma].Trim().Trim('"').EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
            s = s[..comma].Trim();

        if (s.StartsWith('"'))
        {
            int endQuote = s.IndexOf('"', 1);
            if (endQuote > 1)
            {
                var quoted = s[1..endQuote].Trim();
                return quoted.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? quoted : null;
            }
        }

        int exeIdx = s.IndexOf(".exe", StringComparison.OrdinalIgnoreCase);
        if (exeIdx > 0)
            return s[..(exeIdx + 4)].Trim().Trim('"');

        return null;
    }
}
