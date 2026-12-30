#nullable enable
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using AstralParty.Toys.Models;
using AstralParty.Toys.Services.App;
using AstralParty.Toys.Services.Game;
using Microsoft.Win32;

namespace AstralParty.Toys.Services.Modding;

public enum ModLogExportScope
{
    Today,
    Recent,
    All
}

public enum CrashDumpExportScope
{
    FollowLogs,
    Latest3,
    All
}

public sealed record ModLogExportPreview(
    string GameDirectory,
    string LoaderLogsDirectory,
    int TotalSessions,
    int TotalLoaderFiles,
    int TodaySessions,
    int TodayLoaderFiles,
    Dictionary<int, int> RecentFileCounts,
    int TotalCrashDumpCount,
    long TotalCrashDumpBytes,
    int Latest3CrashDumpCount,
    long Latest3CrashDumpBytes,
    int TodayCrashDumpCount,
    long TodayCrashDumpBytes,
    Dictionary<int, int> RecentCrashDumpCounts,
    Dictionary<int, long> RecentCrashDumpBytes,
    string? UnityLogDirectory,
    string? UnityProductName,
    bool HasPlayerLog,
    bool HasPlayerPrevLog,
    string[] UnityLogFiles,
    string DesktopDirectory,
    string DefaultFileName,
    int ToysLogFileCount);

public sealed record ModLogExportOptions(
    ModLogExportScope Scope = ModLogExportScope.Today,
    int RecentCount = 3,
    bool IncludePlayerLog = true,
    bool IncludeCrashDumps = true,
    bool IncludeToysLogs = false,
    CrashDumpExportScope CrashDumpScope = CrashDumpExportScope.FollowLogs,
    bool IncludeSystemHardware = true,
    bool IncludeGameAndHotUpdate = true,
    bool IncludeModDetailsAndConfigs = true,
    bool IncludeWindowsCrashEvents = true,
    bool IncludeProcessModules = true);

public sealed record ModLogExportResult(
    string ZipPath,
    int LoaderLogFiles,
    int CrashTextFiles,
    int CrashDumpFiles,
    int UnityLogFiles,
    int ToysLogFiles,
    int TotalFiles,
    long ZipBytes,
    string? UnityLogDirectory,
    string[] Notes,
    int ConfigFiles = 0,
    int WindowsEventFiles = 0,
    int FlightRecorderFiles = 0,
    int CrashJsonFiles = 0);

/// <summary>
/// 模组与游戏日志打包导出服务：
/// 1) 扫描 <c>AstralParty_ModLoader\logs\</c>，按「今天 / 近 N 次启动 / 所有日志」筛选会话日志（自动成对包含
///    <c>cesium-loader-*</c>、<c>activity-mod-*</c>、<c>proxy-*</c> 与同会话崩溃文本）；
/// 2) 扫描 <c>AstralParty_ModLoader\crash\</c>，支持打包匹配范围的崩溃转储（<c>.dmp</c>）与堆栈文本（<c>.txt</c>）；
/// 3) 自动定位当前游戏的 Unity <c>LocalLow\&lt;Company&gt;\&lt;Product&gt;\Player.log</c>（优先读 <c>*_Data\app.info</c>，
///    并兼容 Steam 国服 <c>AstralParty_CN</c>、渠道服 <c>吉星派对</c>、国际服 <c>AstralParty_INT</c> 与多开 profile）；
/// 4) 使用共享读模式安全拷贝（游戏运行中也不报文件占用），打包成 ZIP 并附带详细环境诊断清单。
/// </summary>
public static partial class ModLogExportService
{
    private static readonly Regex SessionLogRegex = new(
        @"^[A-Za-z0-9_.-]+?-(\d{8})-(\d{6})-(\d+)(?:-[A-Za-z0-9_]+)?\.(?:log|txt)$",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    /// <summary>匹配 crash 目录下 <c>20261204-122812-26440.dmp</c>、<c>hang-20261201-223630-36464.dmp</c>、<c>manual-20261114-162449-32052-2.txt</c>。</summary>
    private static readonly Regex CrashSessionRegex = new(
        @"(\d{8})-(\d{6})-(\d+)",
        RegexOptions.Compiled);

    private static readonly string[] KnownLocalLowProducts =
    [
        "AstralParty_CN",
        "吉星派对",
        "AstralParty_INT",
        "AstralParty"
    ];

    private static readonly int[] PreviewRecentCounts = [1, 3, 5, 10];

    public static ModLogExportScope ParseScope(string? raw) => (raw ?? "").Trim().ToLowerInvariant() switch
    {
        "recent" => ModLogExportScope.Recent,
        "all" => ModLogExportScope.All,
        _ => ModLogExportScope.Today
    };

    public static CrashDumpExportScope ParseCrashDumpScope(string? raw) => (raw ?? "").Trim().ToLowerInvariant() switch
    {
        "latest3" => CrashDumpExportScope.Latest3,
        "all" => CrashDumpExportScope.All,
        _ => CrashDumpExportScope.FollowLogs
    };

    public static ModLogExportPreview Inspect(
        string gameDirectory,
        string? activeAccountProfile = null,
        string? localLowOverride = null,
        string? toysLogsDirectory = null,
        string? desktopDirectory = null,
        DateTime? nowOverride = null)
    {
        var now = nowOverride ?? DateTime.Now;
        var logsDir = Path.Combine(gameDirectory, ModManager.LoaderFolderName, ModManager.LogsFolderName);
        var crashDir = Path.Combine(gameDirectory, ModManager.LoaderFolderName, "crash");
        var scan = ScanLoaderLogs(logsDir);

        var todayFiles = SelectLoaderFiles(scan, ModLogExportScope.Today, 3, now);
        var todaySessions = CountSessionsInSelection(scan, ModLogExportScope.Today, now);

        var recentCounts = new Dictionary<int, int>();
        var recentDumpCounts = new Dictionary<int, int>();
        var recentDumpBytes = new Dictionary<int, long>();
        foreach (var count in PreviewRecentCounts)
        {
            recentCounts[count] = SelectLoaderFiles(scan, ModLogExportScope.Recent, count, now).Count;
            var recentSessionIds = GetSelectedSessionIds(scan, ModLogExportScope.Recent, count, now);
            var recentDumps = SelectCrashFiles(crashDir, ".dmp", ModLogExportScope.Recent, recentSessionIds, now);
            recentDumpCounts[count] = recentDumps.Count;
            recentDumpBytes[count] = SumFileBytes(recentDumps);
        }

        var todaySessionIds = GetSelectedSessionIds(scan, ModLogExportScope.Today, 3, now);
        var todayDumps = SelectCrashFiles(crashDir, ".dmp", ModLogExportScope.Today, todaySessionIds, now);
        var allDumps = SelectCrashFiles(crashDir, ".dmp", ModLogExportScope.All, [], now);
        var latest3Dumps = allDumps.Take(3).ToList();

        var unity = ResolveUnityLogs(gameDirectory, activeAccountProfile, localLowOverride);
        var desktop = string.IsNullOrWhiteSpace(desktopDirectory)
            ? ResolveDefaultExportDirectory()
            : desktopDirectory!;
        var toysCount = CountToysLogs(toysLogsDirectory ?? ToysLog.Directory);

        return new ModLogExportPreview(
            GameDirectory: gameDirectory,
            LoaderLogsDirectory: logsDir,
            TotalSessions: scan.Sessions.Count,
            TotalLoaderFiles: scan.AllFiles.Count,
            TodaySessions: todaySessions,
            TodayLoaderFiles: todayFiles.Count,
            RecentFileCounts: recentCounts,
            TotalCrashDumpCount: allDumps.Count,
            TotalCrashDumpBytes: SumFileBytes(allDumps),
            Latest3CrashDumpCount: latest3Dumps.Count,
            Latest3CrashDumpBytes: SumFileBytes(latest3Dumps),
            TodayCrashDumpCount: todayDumps.Count,
            TodayCrashDumpBytes: SumFileBytes(todayDumps),
            RecentCrashDumpCounts: recentDumpCounts,
            RecentCrashDumpBytes: recentDumpBytes,
            UnityLogDirectory: unity.Directory,
            UnityProductName: unity.ProductName,
            HasPlayerLog: unity.Files.Any(f => string.Equals(Path.GetFileName(f), "Player.log", StringComparison.OrdinalIgnoreCase)),
            HasPlayerPrevLog: unity.Files.Any(f => string.Equals(Path.GetFileName(f), "Player-prev.log", StringComparison.OrdinalIgnoreCase)),
            UnityLogFiles: unity.Files.Select(Path.GetFileName).Where(n => !string.IsNullOrEmpty(n)).Select(n => n!).ToArray(),
            DesktopDirectory: desktop,
            DefaultFileName: BuildDefaultFileName(now),
            ToysLogFileCount: toysCount);
    }

    public static ModLogExportResult ExportToZip(
        string gameDirectory,
        string outputZipPath,
        ModLogExportOptions options,
        ModStatus? loaderStatus = null,
        LoaderConfig? loaderConfig = null,
        string? activeAccountProfile = null,
        string? localLowOverride = null,
        string? toysLogsDirectory = null,
        DateTime? nowOverride = null,
        string? werRootOverride = null,
        string? localCrashDumpsOverride = null,
        string? tempFeimoOverride = null,
        bool queryLiveEventLog = true)
    {
        var now = nowOverride ?? DateTime.Now;
        var recentCount = Math.Clamp(options.RecentCount, 1, 50);
        var logsDir = Path.Combine(gameDirectory, ModManager.LoaderFolderName, ModManager.LogsFolderName);
        var crashDir = Path.Combine(gameDirectory, ModManager.LoaderFolderName, "crash");
        var scan = ScanLoaderLogs(logsDir);

        var selectedLoaderFiles = SelectLoaderFiles(scan, options.Scope, recentCount, now);
        var selectedSessionIds = GetSelectedSessionIds(scan, options.Scope, recentCount, now);
        var selectedCrashDumpFiles = options.IncludeCrashDumps
            ? SelectCrashDumpFiles(crashDir, options.Scope, options.CrashDumpScope, selectedSessionIds, now)
            : new List<string>();
        var effectiveDumpScope = options.IncludeCrashDumps ? options.CrashDumpScope : CrashDumpExportScope.FollowLogs;
        var selectedCrashTextFiles = SelectCrashTextFilesWithDumpPairs(
            crashDir, options.Scope, effectiveDumpScope,
            selectedSessionIds, selectedCrashDumpFiles, now);
        var selectedCrashJsonFiles = SelectCrashCompanionFiles(
            crashDir, ".crash.json", options.Scope, effectiveDumpScope,
            selectedSessionIds, selectedCrashDumpFiles, now);
        var selectedFlightFiles = SelectCrashCompanionFiles(
            crashDir, ".bin", options.Scope, effectiveDumpScope,
            selectedSessionIds, selectedCrashDumpFiles, now)
            .Where(f => Path.GetFileName(f).StartsWith("flight-", StringComparison.OrdinalIgnoreCase))
            .ToList();

        var effectiveProfile = !string.IsNullOrWhiteSpace(activeAccountProfile)
            ? activeAccountProfile
            : loaderConfig?.Profile;
        var unity = options.IncludePlayerLog
            ? ResolveUnityLogs(gameDirectory, effectiveProfile, localLowOverride)
            : (Directory: (string?)null, ProductName: (string?)null, Files: new List<string>());
        var selectedToysLogs = options.IncludeToysLogs
            ? SelectToysLogs(toysLogsDirectory ?? ToysLog.Directory, options.Scope, recentCount, now)
            : new List<string>();

        var notes = new List<string>();
        var selectedConfigEntries = options.IncludeModDetailsAndConfigs
            ? CollectConfigEntries(gameDirectory, notes)
            : new List<ConfigExportEntry>();
        var modFingerprints = options.IncludeModDetailsAndConfigs
            ? CollectModBinaryFingerprints(gameDirectory, loaderStatus)
            : null;

        var detectedExe = Directory.Exists(gameDirectory) ? GameLibraryService.DetectExe(gameDirectory) : null;
        var windowsCrashEvents = options.IncludeWindowsCrashEvents
            ? CollectWindowsCrashEvents(detectedExe, now, lookbackDays: 7, werRootOverride, localCrashDumpsOverride, tempFeimoOverride, queryLiveEventLog)
            : null;
        var runningProcesses = options.IncludeProcessModules
            ? CollectRunningGameProcesses(gameDirectory)
            : null;

        if (selectedLoaderFiles.Count == 0)
            notes.Add(options.Scope == ModLogExportScope.Today
                ? "今天没有找到加载器日志（可改选「近几次启动」或「所有日志」）。"
                : "未在加载器日志目录中找到日志文件。");
        if (options.IncludePlayerLog && unity.Files.Count == 0)
            notes.Add(unity.Directory is { Length: > 0 }
                ? $"未在 {unity.Directory} 找到 Player.log。"
                : "未定位到游戏的 LocalLow 目录或 Player.log。");

        var totalCandidates = selectedLoaderFiles.Count
            + selectedCrashTextFiles.Count
            + selectedCrashJsonFiles.Count
            + selectedCrashDumpFiles.Count
            + selectedFlightFiles.Count
            + unity.Files.Count
            + selectedToysLogs.Count
            + (windowsCrashEvents?.ApplicationEvents.Count ?? 0)
            + (windowsCrashEvents?.FilesToBundle.Count ?? 0);
        if (totalCandidates == 0)
            throw new InvalidOperationException("所选范围内没有可导出的日志文件。请切换日志范围（如「近几次启动」或「所有日志」）后重试。");

        var outDir = Path.GetDirectoryName(outputZipPath);
        if (!string.IsNullOrWhiteSpace(outDir))
            Directory.CreateDirectory(outDir);

        var tempPath = outputZipPath + ".tmp";
        if (File.Exists(tempPath)) File.Delete(tempPath);

        int writtenLoader = 0, writtenCrashTxt = 0, writtenCrashJson = 0, writtenCrashDmp = 0;
        int writtenFlight = 0, writtenUnity = 0, writtenToys = 0, writtenConfigs = 0, writtenWinEvents = 0;
        var includedEntries = new List<(string EntryName, long Bytes)>();
        var includedConfigEntries = new List<(string EntryName, long Bytes)>();
        var decodedFlights = new List<FlightRecorderDecodeResult>();

        try
        {
            using (var zipStream = new FileStream(tempPath, FileMode.Create, FileAccess.Write, FileShare.None))
            using (var archive = new ZipArchive(zipStream, ZipArchiveMode.Create, leaveOpen: false))
            {
                foreach (var file in selectedLoaderFiles)
                {
                    var entryName = "loader-logs/" + Path.GetFileName(file);
                    if (TryAddFileShared(archive, file, entryName, notes, out var size))
                    {
                        writtenLoader++;
                        includedEntries.Add((entryName, size));
                    }
                }

                foreach (var file in selectedCrashTextFiles)
                {
                    var entryName = "crash-reports/" + Path.GetFileName(file);
                    if (TryAddFileShared(archive, file, entryName, notes, out var size))
                    {
                        writtenCrashTxt++;
                        includedEntries.Add((entryName, size));
                    }
                }

                foreach (var file in selectedCrashJsonFiles)
                {
                    var entryName = "crash-reports/" + Path.GetFileName(file);
                    if (TryAddFileShared(archive, file, entryName, notes, out var size))
                    {
                        writtenCrashJson++;
                        includedEntries.Add((entryName, size));
                    }
                }

                foreach (var file in selectedCrashDumpFiles)
                {
                    var entryName = "crash-reports/" + Path.GetFileName(file);
                    if (TryAddFileShared(archive, file, entryName, notes, out var size))
                    {
                        writtenCrashDmp++;
                        includedEntries.Add((entryName, size));
                    }
                }

                foreach (var file in selectedFlightFiles)
                {
                    var decoded = TryDecodeFlightRecorderFile(file);
                    if (decoded != null)
                    {
                        var bytes = WriteTextEntry(archive, decoded.OutputEntryName, decoded.JsonlContent);
                        decodedFlights.Add(decoded);
                        writtenFlight++;
                        includedEntries.Add((decoded.OutputEntryName, bytes));
                    }
                }

                foreach (var file in unity.Files)
                {
                    var folder = SanitizeZipSegment(unity.ProductName ?? Path.GetFileName(Path.GetDirectoryName(file) ?? "Unity"));
                    var entryName = $"unity-logs/{folder}/{Path.GetFileName(file)}";
                    if (TryAddFileShared(archive, file, entryName, notes, out var size))
                    {
                        writtenUnity++;
                        includedEntries.Add((entryName, size));
                    }
                }

                foreach (var file in selectedToysLogs)
                {
                    var entryName = "toys-logs/" + Path.GetFileName(file);
                    if (TryAddFileShared(archive, file, entryName, notes, out var size))
                    {
                        writtenToys++;
                        includedEntries.Add((entryName, size));
                    }
                }

                foreach (var cfg in selectedConfigEntries)
                {
                    if (TryAddRedactedConfigFile(archive, cfg.SourcePath, cfg.EntryName, notes, out var size))
                    {
                        writtenConfigs++;
                        includedEntries.Add((cfg.EntryName, size));
                        includedConfigEntries.Add((cfg.EntryName, size));
                    }
                }

                if (windowsCrashEvents != null)
                {
                    if (windowsCrashEvents.ApplicationEvents.Count > 0)
                    {
                        var evJson = System.Text.Json.JsonSerializer.Serialize(
                            windowsCrashEvents.ApplicationEvents, StructuredJsonOptions);
                        var evBytes = WriteTextEntry(archive, "windows-events/application-events.json", evJson);
                        writtenWinEvents++;
                        includedEntries.Add(("windows-events/application-events.json", evBytes));
                    }
                    foreach (var (entryName, sourcePath) in windowsCrashEvents.FilesToBundle)
                    {
                        if (TryAddFileShared(archive, sourcePath, entryName, notes, out var size))
                        {
                            writtenWinEvents++;
                            includedEntries.Add((entryName, size));
                        }
                    }
                }

                // 1) 结构化诊断主文件 diagnostics.json
                var diagnosticsJson = BuildDiagnosticsJson(
                    now, options, recentCount, gameDirectory, crashDir, loaderStatus, loaderConfig,
                    effectiveProfile, unity, localLowOverride, modFingerprints, windowsCrashEvents,
                    runningProcesses, decodedFlights, includedEntries, includedConfigEntries, notes);
                var diagBytes = WriteTextEntry(archive, "diagnostics.json", diagnosticsJson);
                includedEntries.Add(("diagnostics.json", diagBytes));

                // 2) 根目录 AGENTS.md（含仓库/市场下载指引与排障指南，便于 AI 自主分析）
                var agentsMd = BuildDiagnosticAgentsGuide(
                    now, options, loaderStatus,
                    writtenLoader, writtenCrashTxt, writtenCrashJson, writtenCrashDmp,
                    writtenFlight, writtenUnity, writtenConfigs, writtenWinEvents, writtenToys);
                var agentsBytes = WriteTextEntry(archive, "AGENTS.md", agentsMd);
                includedEntries.Add(("AGENTS.md", agentsBytes));

                // 3) 人类可读的纯文本摘要清单 export-info.txt
                var manifestText = BuildExportManifest(
                    now, options, recentCount, gameDirectory, crashDir, loaderStatus, loaderConfig,
                    effectiveProfile, unity, localLowOverride, windowsCrashEvents, runningProcesses,
                    includedEntries, includedConfigEntries, notes);
                WriteTextEntry(archive, "export-info.txt", manifestText);
            }

            File.Move(tempPath, outputZipPath, overwrite: true);
        }
        catch
        {
            try { if (File.Exists(tempPath)) File.Delete(tempPath); } catch { }
            throw;
        }

        long zipBytes = new FileInfo(outputZipPath).Length;
        int totalFiles = writtenLoader + writtenCrashTxt + writtenCrashJson + writtenCrashDmp
            + writtenFlight + writtenUnity + writtenToys + writtenConfigs + writtenWinEvents;
        return new ModLogExportResult(
            ZipPath: outputZipPath,
            LoaderLogFiles: writtenLoader,
            CrashTextFiles: writtenCrashTxt,
            CrashDumpFiles: writtenCrashDmp,
            UnityLogFiles: writtenUnity,
            ToysLogFiles: writtenToys,
            TotalFiles: totalFiles,
            ZipBytes: zipBytes,
            UnityLogDirectory: unity.Directory,
            Notes: notes.ToArray(),
            ConfigFiles: writtenConfigs,
            WindowsEventFiles: writtenWinEvents,
            FlightRecorderFiles: writtenFlight,
            CrashJsonFiles: writtenCrashJson);
    }

    public static string BuildDefaultFileName(DateTime? nowOverride = null)
    {
        var now = nowOverride ?? DateTime.Now;
        return $"AstralParty-Logs-{now:yyyyMMdd-HHmmss}.zip";
    }

    public static string ResolveDefaultExportDirectory()
    {
        var desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        if (!string.IsNullOrWhiteSpace(desktop) && Directory.Exists(desktop))
            return desktop;
        var docs = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
        if (!string.IsNullOrWhiteSpace(docs) && Directory.Exists(docs))
            return docs;
        return Environment.CurrentDirectory;
    }

    public static string ResolveUniqueZipPath(string directory, DateTime? nowOverride = null)
    {
        var baseName = Path.GetFileNameWithoutExtension(BuildDefaultFileName(nowOverride));
        var candidate = Path.Combine(directory, baseName + ".zip");
        if (!File.Exists(candidate)) return candidate;
        for (int i = 2; i <= 99; i++)
        {
            var next = Path.Combine(directory, $"{baseName}-{i}.zip");
            if (!File.Exists(next)) return next;
        }
        return Path.Combine(directory, $"{baseName}-{Guid.NewGuid():N}.zip");
    }

    // ============================== 会话日志扫描 ==============================

    private sealed record LoaderLogSession(string SessionId, DateTime StartTime, List<string> Files);

    private sealed record LoaderLogScan(
        List<LoaderLogSession> Sessions,
        List<string> StandaloneFiles,
        List<string> AllFiles);

    private static LoaderLogScan ScanLoaderLogs(string logsDirectory)
    {
        var sessionsMap = new Dictionary<string, LoaderLogSession>(StringComparer.OrdinalIgnoreCase);
        var standalone = new List<string>();
        var all = new List<string>();

        if (!Directory.Exists(logsDirectory))
            return new LoaderLogScan([], standalone, all);

        IEnumerable<string> files;
        try { files = Directory.EnumerateFiles(logsDirectory, "*", SearchOption.TopDirectoryOnly); }
        catch { return new LoaderLogScan([], standalone, all); }

        foreach (var path in files.OrderBy(p => p, StringComparer.OrdinalIgnoreCase))
        {
            all.Add(path);
            var name = Path.GetFileName(path);
            var match = SessionLogRegex.Match(name);
            if (match.Success
                && DateTime.TryParseExact(
                    match.Groups[1].Value + match.Groups[2].Value,
                    "yyyyMMddHHmmss",
                    CultureInfo.InvariantCulture,
                    DateTimeStyles.AssumeLocal,
                    out var startTime))
            {
                var sessionId = $"{match.Groups[1].Value}-{match.Groups[2].Value}-{match.Groups[3].Value}";
                if (!sessionsMap.TryGetValue(sessionId, out var session))
                {
                    session = new LoaderLogSession(sessionId, startTime, []);
                    sessionsMap[sessionId] = session;
                }
                session.Files.Add(path);
            }
            else
            {
                standalone.Add(path);
            }
        }

        var sessions = sessionsMap.Values
            .OrderByDescending(s => s.StartTime)
            .ThenByDescending(s => s.SessionId, StringComparer.OrdinalIgnoreCase)
            .ToList();

        return new LoaderLogScan(sessions, standalone, all);
    }

    private static int CountSessionsInSelection(LoaderLogScan scan, ModLogExportScope scope, DateTime now)
    {
        if (scope == ModLogExportScope.All) return scan.Sessions.Count;
        var today = now.Date;
        return scan.Sessions.Count(s =>
            s.StartTime.Date == today || s.Files.Any(f => SafeGetLastWriteDate(f) == today));
    }

    private static HashSet<string> GetSelectedSessionIds(
        LoaderLogScan scan, ModLogExportScope scope, int recentCount, DateTime now)
    {
        var ids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (scope == ModLogExportScope.All)
        {
            foreach (var s in scan.Sessions) ids.Add(s.SessionId);
            return ids;
        }
        if (scope == ModLogExportScope.Recent)
        {
            foreach (var s in scan.Sessions.Take(recentCount)) ids.Add(s.SessionId);
            return ids;
        }
        var today = now.Date;
        foreach (var s in scan.Sessions)
        {
            if (s.StartTime.Date == today || s.Files.Any(f => SafeGetLastWriteDate(f) == today))
                ids.Add(s.SessionId);
        }
        return ids;
    }

    private static List<string> SelectLoaderFiles(
        LoaderLogScan scan, ModLogExportScope scope, int recentCount, DateTime now)
    {
        if (scan.AllFiles.Count == 0) return [];

        if (scope == ModLogExportScope.All)
            return scan.AllFiles.OrderByDescending(SafeGetLastWriteUtc).ToList();

        var selected = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (scope == ModLogExportScope.Today)
        {
            var today = now.Date;
            foreach (var s in scan.Sessions)
            {
                if (s.StartTime.Date == today || s.Files.Any(f => SafeGetLastWriteDate(f) == today))
                {
                    foreach (var f in s.Files) selected.Add(f);
                }
            }
            foreach (var f in scan.StandaloneFiles)
            {
                if (SafeGetLastWriteDate(f) == today)
                    selected.Add(f);
            }
            if (selected.Count > 0)
            {
                foreach (var f in scan.StandaloneFiles)
                {
                    if (string.Equals(Path.GetFileName(f), "aot-assemblies.txt", StringComparison.OrdinalIgnoreCase))
                        selected.Add(f);
                }
            }
        }
        else // Recent
        {
            if (scan.Sessions.Count > 0)
            {
                foreach (var s in scan.Sessions.Take(recentCount))
                {
                    foreach (var f in s.Files) selected.Add(f);
                }
                foreach (var f in scan.StandaloneFiles)
                {
                    if (string.Equals(Path.GetFileName(f), "aot-assemblies.txt", StringComparison.OrdinalIgnoreCase))
                        selected.Add(f);
                }
            }
            else
            {
                foreach (var f in scan.StandaloneFiles.OrderByDescending(SafeGetLastWriteUtc).Take(recentCount * 2))
                    selected.Add(f);
            }
        }

        return selected.OrderByDescending(SafeGetLastWriteUtc).ToList();
    }

    private static List<string> SelectCrashDumpFiles(
        string crashDir,
        ModLogExportScope logScope,
        CrashDumpExportScope dumpScope,
        HashSet<string> selectedSessionIds,
        DateTime now)
    {
        return dumpScope switch
        {
            CrashDumpExportScope.Latest3 => SelectCrashFiles(crashDir, ".dmp", ModLogExportScope.All, [], now).Take(3).ToList(),
            CrashDumpExportScope.All => SelectCrashFiles(crashDir, ".dmp", ModLogExportScope.All, [], now),
            _ => SelectCrashFiles(crashDir, ".dmp", logScope, selectedSessionIds, now)
        };
    }

    private static List<string> SelectCrashTextFilesWithDumpPairs(
        string crashDir,
        ModLogExportScope logScope,
        CrashDumpExportScope dumpScope,
        HashSet<string> selectedSessionIds,
        List<string> selectedDumps,
        DateTime now)
    {
        if (dumpScope == CrashDumpExportScope.All)
            return SelectCrashFiles(crashDir, ".txt", ModLogExportScope.All, [], now);

        var set = new HashSet<string>(
            SelectCrashFiles(crashDir, ".txt", logScope, selectedSessionIds, now),
            StringComparer.OrdinalIgnoreCase);

        foreach (var dmp in selectedDumps)
        {
            var companionTxt = Path.ChangeExtension(dmp, ".txt");
            if (File.Exists(companionTxt)) set.Add(companionTxt);
        }

        return set.OrderByDescending(SafeGetLastWriteUtc).ToList();
    }

    private static List<string> SelectCrashCompanionFiles(
        string crashDir,
        string suffix,
        ModLogExportScope logScope,
        CrashDumpExportScope dumpScope,
        HashSet<string> selectedSessionIds,
        List<string> selectedDumps,
        DateTime now)
    {
        if (dumpScope == CrashDumpExportScope.All)
            return SelectCrashFiles(crashDir, suffix, ModLogExportScope.All, [], now);

        var set = new HashSet<string>(
            SelectCrashFiles(crashDir, suffix, logScope, selectedSessionIds, now),
            StringComparer.OrdinalIgnoreCase);

        foreach (var dmp in selectedDumps)
        {
            var baseWithoutExt = Path.Combine(Path.GetDirectoryName(dmp) ?? crashDir, Path.GetFileNameWithoutExtension(dmp));
            var companion = baseWithoutExt + suffix;
            if (File.Exists(companion)) set.Add(companion);
        }

        return set.OrderByDescending(SafeGetLastWriteUtc).ToList();
    }

    private static long WriteTextEntry(ZipArchive archive, string entryName, string content)
    {
        var bytes = new UTF8Encoding(false).GetBytes(content);
        var entry = archive.CreateEntry(entryName, CompressionLevel.Optimal);
        using var dst = entry.Open();
        dst.Write(bytes, 0, bytes.Length);
        return bytes.Length;
    }

    private static List<string> SelectCrashFiles(
        string crashDir, string extension, ModLogExportScope scope, HashSet<string> selectedSessionIds, DateTime now)
    {
        var result = new List<string>();
        if (!Directory.Exists(crashDir)) return result;

        IEnumerable<string> files;
        try { files = Directory.EnumerateFiles(crashDir, "*" + extension, SearchOption.TopDirectoryOnly); }
        catch { return result; }

        var today = now.Date;
        foreach (var path in files.OrderByDescending(SafeGetLastWriteUtc))
        {
            if (scope == ModLogExportScope.All)
            {
                result.Add(path);
                continue;
            }
            var name = Path.GetFileName(path);
            var match = CrashSessionRegex.Match(name);
            if (match.Success)
            {
                var crashSessionId = $"{match.Groups[1].Value}-{match.Groups[2].Value}-{match.Groups[3].Value}";
                if (selectedSessionIds.Contains(crashSessionId))
                {
                    result.Add(path);
                    continue;
                }
                if (scope == ModLogExportScope.Today
                    && DateTime.TryParseExact(
                        match.Groups[1].Value,
                        "yyyyMMdd",
                        CultureInfo.InvariantCulture,
                        DateTimeStyles.AssumeLocal,
                        out var crashDate)
                    && crashDate.Date == today)
                {
                    result.Add(path);
                    continue;
                }
            }
            if (scope == ModLogExportScope.Today && SafeGetLastWriteDate(path) == today)
                result.Add(path);
        }
        return result;
    }

    // ============================== LocalLow Player.log 定位 ==============================

    internal static (string? Directory, string? ProductName, List<string> Files) ResolveUnityLogs(
        string gameDirectory,
        string? activeAccountProfile,
        string? localLowOverride)
    {
        var localLowRoot = !string.IsNullOrWhiteSpace(localLowOverride)
            ? localLowOverride
            : AccountProfileService.LocalLowRoot() ?? Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                "AppData", "LocalLow");

        var candidateDirs = new List<(string Dir, string ProductName, int Priority)>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        void AddCandidate(string dir, string productName, int priority)
        {
            if (string.IsNullOrWhiteSpace(dir)) return;
            if (seen.Add(dir))
                candidateDirs.Add((dir, productName, priority));
        }

        string? appInfoDir = null;
        string? appInfoProduct = null;
        if (!string.IsNullOrWhiteSpace(gameDirectory)
            && AccountProfileService.TryReadAppInfo(gameDirectory, out var company, out var product))
        {
            appInfoProduct = product;
            appInfoDir = Path.Combine(localLowRoot, company, product);
            if (!string.IsNullOrWhiteSpace(activeAccountProfile))
            {
                var profileDir = Path.Combine(localLowRoot, company, product + "_profiles", activeAccountProfile.Trim());
                AddCandidate(profileDir, $"{product}_profile_{activeAccountProfile.Trim()}", 0);
            }
            AddCandidate(appInfoDir, product, 1);
        }

        var feimoRoot = Path.Combine(localLowRoot, "feimo");
        var hintProduct = InferPreferredProductFromGameDir(gameDirectory);
        if (!string.IsNullOrEmpty(hintProduct))
            AddCandidate(Path.Combine(feimoRoot, hintProduct), hintProduct, 2);

        foreach (var known in KnownLocalLowProducts)
            AddCandidate(Path.Combine(feimoRoot, known), known, 3);

        if (Directory.Exists(feimoRoot))
        {
            try
            {
                foreach (var sub in Directory.EnumerateDirectories(feimoRoot, "*", SearchOption.TopDirectoryOnly)
                    .OrderBy(p => p, StringComparer.OrdinalIgnoreCase))
                {
                    var name = Path.GetFileName(sub);
                    if (string.IsNullOrWhiteSpace(name) || name.EndsWith("_profiles", StringComparison.OrdinalIgnoreCase))
                        continue;
                    AddCandidate(sub, name, 4);
                }
            }
            catch { }
        }

        var hits = candidateDirs
            .Select(c => (c.Dir, c.ProductName, c.Priority, Files: FindPlayerLogFiles(c.Dir)))
            .Where(x => x.Files.Count > 0)
            .OrderBy(x => x.Priority)
            .ThenByDescending(x => x.Files.Max(SafeGetLastWriteUtc))
            .ToList();

        if (hits.Count > 0)
        {
            var best = hits[0];
            return (best.Dir, best.ProductName, best.Files);
        }

        var existingDir = candidateDirs.FirstOrDefault(c => Directory.Exists(c.Dir));
        if (!string.IsNullOrEmpty(existingDir.Dir))
            return (existingDir.Dir, existingDir.ProductName, []);

        return (appInfoDir, appInfoProduct, []);
    }

    private static string? InferPreferredProductFromGameDir(string gameDirectory)
    {
        if (string.IsNullOrWhiteSpace(gameDirectory)) return null;
        var lower = gameDirectory.ToLowerInvariant();
        if (lower.Contains("taptap") || gameDirectory.Contains("吉星派对", StringComparison.Ordinal))
            return "吉星派对";
        if (lower.Contains("int") || lower.Contains("global"))
            return "AstralParty_INT";
        if (lower.Contains("cn"))
            return "AstralParty_CN";
        return null;
    }

    private static List<string> FindPlayerLogFiles(string directory)
    {
        var files = new List<string>();
        if (!Directory.Exists(directory)) return files;
        foreach (var name in new[] { "Player.log", "Player-prev.log" })
        {
            var path = Path.Combine(directory, name);
            if (File.Exists(path)) files.Add(path);
        }
        return files;
    }

    // ============================== Toys 日志 ==============================

    private static int CountToysLogs(string? directory)
    {
        if (string.IsNullOrWhiteSpace(directory) || !Directory.Exists(directory)) return 0;
        try { return Directory.EnumerateFiles(directory, "toys-*.log", SearchOption.TopDirectoryOnly).Count(); }
        catch { return 0; }
    }

    private static List<string> SelectToysLogs(
        string? directory, ModLogExportScope scope, int recentCount, DateTime now)
    {
        if (string.IsNullOrWhiteSpace(directory) || !Directory.Exists(directory)) return [];
        try
        {
            var all = Directory.EnumerateFiles(directory, "toys-*.log", SearchOption.TopDirectoryOnly)
                .OrderByDescending(SafeGetLastWriteUtc)
                .ToList();
            return scope switch
            {
                ModLogExportScope.All => all,
                ModLogExportScope.Recent => all.Take(recentCount).ToList(),
                _ => all.Where(f => SafeGetLastWriteDate(f) == now.Date).ToList()
            };
        }
        catch
        {
            return [];
        }
    }

    // ============================== ZIP 写入与诊断清单 ==============================

    private static bool TryAddFileShared(
        ZipArchive archive, string sourcePath, string entryName, List<string> notes, out long copiedBytes)
    {
        copiedBytes = 0;
        try
        {
            var entry = archive.CreateEntry(entryName, CompressionLevel.Optimal);
            try { entry.LastWriteTime = new DateTimeOffset(File.GetLastWriteTime(sourcePath)); } catch { }
            using var src = new FileStream(sourcePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var dst = entry.Open();
            src.CopyTo(dst);
            copiedBytes = src.Length;
            return true;
        }
        catch (Exception ex)
        {
            notes.Add($"跳过无法读取的文件 {Path.GetFileName(sourcePath)}：{ex.Message}");
            return false;
        }
    }

    private static string BuildExportManifest(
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
        WindowsCrashEventsSnapshot? windowsCrashEvents,
        List<RunningGameProcessSnapshot>? runningProcesses,
        List<(string EntryName, long Bytes)> includedEntries,
        List<(string EntryName, long Bytes)> includedConfigEntries,
        List<string> notes)
    {
        var appInfo = AppInfo.Get(loaderStatus);
        var sb = new StringBuilder();

        sb.AppendLine("============================================================");
        sb.AppendLine("AstralParty.Toys Diagnostic Log Export");
        sb.AppendLine("============================================================");
        sb.AppendLine($"ExportedAtLocal: {now:yyyy-MM-dd HH:mm:ss zzz}");
        sb.AppendLine($"ExportedAtUtc: {now.ToUniversalTime():yyyy-MM-dd HH:mm:ss} UTC");
        sb.AppendLine($"TimeZone: {TimeZoneInfo.Local.Id} ({TimeZoneInfo.Local.DisplayName})");
        sb.AppendLine($"Scope: {options.Scope}" + (options.Scope == ModLogExportScope.Recent ? $" ({recentCount} launches)" : ""));
        sb.AppendLine($"Options: PlayerLog={options.IncludePlayerLog}, CrashDumps={options.IncludeCrashDumps} ({options.CrashDumpScope}), ToysLogs={options.IncludeToysLogs}, SystemHardware={options.IncludeSystemHardware}, GameAndHotUpdate={options.IncludeGameAndHotUpdate}, ModDetailsAndConfigs={options.IncludeModDetailsAndConfigs}, WindowsCrashEvents={options.IncludeWindowsCrashEvents}, ProcessModules={options.IncludeProcessModules}");
        sb.AppendLine("StructuredData: diagnostics.json | AI Guide: AGENTS.md");

        sb.AppendLine();
        sb.AppendLine("[Toys Application]");
        sb.AppendLine($"Version: {appInfo.Version} (FileVersion: {appInfo.FileVersion})");
        sb.AppendLine($"Commit: {(appInfo.CommitFull.Length > 0 ? appInfo.CommitFull : "(local build)")}");
        sb.AppendLine($"BuildConfig: {appInfo.Configuration}{(appInfo.IsLocalBuild ? " (Local)" : "")}");
        sb.AppendLine($"AssemblyTime: {appInfo.AssemblyTime}");
        sb.AppendLine($"AppDirectory: {appInfo.AppDirectory}");
        sb.AppendLine($"DataRoot: {ToysPaths.Root}");
        sb.AppendLine($"EmbeddedLoader: {OrUnknown(appInfo.EmbeddedLoaderVersion)} / EmbeddedSDK: {OrUnknown(appInfo.EmbeddedSdkVersion)}");

        var detectedExe = Directory.Exists(gameDirectory) ? GameLibraryService.DetectExe(gameDirectory) : null;

        if (options.IncludeSystemHardware)
        {
            sb.AppendLine();
            sb.AppendLine("[System & Hardware]");
            sb.AppendLine($"OSDescription: {RuntimeInformation.OSDescription}");
            var winDetail = TryReadWindowsVersion();
            if (!string.IsNullOrEmpty(winDetail))
                sb.AppendLine($"WindowsRelease: {winDetail}");
            sb.AppendLine($"OSArchitecture: {RuntimeInformation.OSArchitecture} | ProcessArchitecture: {RuntimeInformation.ProcessArchitecture}");
            sb.AppendLine($"DotNetRuntime: {RuntimeInformation.FrameworkDescription}");
            var cpuName = TryReadCpuName();
            sb.AppendLine($"CPU: {(string.IsNullOrEmpty(cpuName) ? "(unknown)" : cpuName)} ({Environment.ProcessorCount} logical cores)");
            var memSnap = CollectMemorySnapshot();
            if (memSnap != null)
            {
                sb.AppendLine($"PhysicalMemory: {FormatBytes(memSnap.AvailablePhysicalBytes)} avail / {FormatBytes(memSnap.TotalPhysicalBytes)} total ({memSnap.MemoryLoadPercent}% load)");
                sb.AppendLine($"PageFileCommit: {FormatBytes(memSnap.AvailablePageFileBytes)} avail / {FormatBytes(memSnap.TotalPageFileBytes)} total");
            }
            var gpus = CollectGpuAdapters();
            foreach (var gpu in gpus)
            {
                var vram = gpu.VramBytes.HasValue ? $", VRAM={FormatBytes(gpu.VramBytes.Value)}" : "";
                sb.AppendLine($"GPU: {gpu.Name} (driver={OrUnknown(gpu.DriverVersion)}, date={OrUnknown(gpu.DriverDate)}{vram})");
            }
            var disp = CollectDisplaySnapshot();
            if (disp != null)
                sb.AppendLine($"Display: {disp.PrimaryWidth}x{disp.PrimaryHeight} (virtual {disp.VirtualWidth}x{disp.VirtualHeight}, monitors={disp.MonitorCount}, dpi={disp.SystemDpi})");
            sb.AppendLine($"Locale: {CultureInfo.CurrentCulture.Name} / UI: {CultureInfo.CurrentUICulture.Name}");
            var gameDrive = DescribeDriveSpace(gameDirectory);
            if (!string.IsNullOrEmpty(gameDrive))
                sb.AppendLine($"GameDriveSpace: {gameDrive}");
            var sysDrive = DescribeDriveSpace(Environment.GetFolderPath(Environment.SpecialFolder.Windows));
            if (!string.IsNullOrEmpty(sysDrive) && !string.Equals(sysDrive, gameDrive, StringComparison.OrdinalIgnoreCase))
                sb.AppendLine($"SystemDriveSpace: {sysDrive}");

            AppendNetworkProxySection(sb);
            AppendCompatibilityFlagsSection(sb, gameDirectory, detectedExe);
        }

        if (options.IncludeGameAndHotUpdate)
        {
            sb.AppendLine();
            sb.AppendLine("[Game Client]");
            sb.AppendLine($"GameDirectory: {gameDirectory}");
            var edition = GameLibraryService.DetectEdition(gameDirectory, detectedExe);
            sb.AppendLine($"Edition: {edition} ({GameLibraryService.EditionLabel(edition)})");
            sb.AppendLine($"GameExe: {OrUnknown(detectedExe)}");
            if (!string.IsNullOrEmpty(detectedExe))
            {
                var exePath = Path.Combine(gameDirectory, detectedExe);
                var exeVer = TryReadFileVersion(exePath);
                if (!string.IsNullOrEmpty(exeVer))
                    sb.AppendLine($"GameExeVersion: {exeVer}");
            }
            var unityVer = TryReadFileVersion(Path.Combine(gameDirectory, "UnityPlayer.dll"));
            if (!string.IsNullOrEmpty(unityVer))
                sb.AppendLine($"UnityPlayerVersion: {unityVer}");
            sb.AppendLine($"GameAssembly.dll: {DescribeBinaryFile(Path.Combine(gameDirectory, "GameAssembly.dll"))}");
            if (AccountProfileService.TryReadAppInfo(gameDirectory, out var company, out var product))
                sb.AppendLine($"AppInfo: {company} / {product}");
            else
                sb.AppendLine("AppInfo: (not found)");
            sb.AppendLine($"ActiveAccountProfile: {(string.IsNullOrWhiteSpace(activeAccountProfile) ? "(default)" : activeAccountProfile)}");
            sb.AppendLine($"UnityLogDirectory: {unity.Directory ?? "(not found)"}");
            sb.AppendLine($"UnityLogFiles: {(unity.Files.Count > 0 ? string.Join(", ", unity.Files.Select(f => $"{Path.GetFileName(f)} ({FormatBytes(SafeGetFileLength(f))})")) : "(none)")}");
            AppendGameClientExtras(sb, gameDirectory, unity.Directory, localLowOverride);

            AppendAddressablesSection(sb, gameDirectory, unity.Directory);
            AppendEnvironmentSecuritySection(sb, gameDirectory, unity.Directory);
        }

        sb.AppendLine();
        sb.AppendLine("[CesiumLoader]");
        if (loaderStatus != null)
        {
            sb.AppendLine($"State: {OrUnknown(loaderStatus.InstallState)} | Issues: {(loaderStatus.Issues.Count > 0 ? string.Join(", ", loaderStatus.Issues) : "(none)")}");
            sb.AppendLine($"Installed: {loaderStatus.Installed} | Present: {loaderStatus.LoaderPresent} | Disabled: {loaderStatus.LoaderDisabled} | Managed: {loaderStatus.LoaderManaged} ({OrUnknown(loaderStatus.LoaderOrigin)})");
            sb.AppendLine($"CorePresent: {loaderStatus.CorePresent} | CoreMissing: {loaderStatus.CoreMissing} | GameRunning: {loaderStatus.GameRunning}");
            sb.AppendLine($"InstalledVersion: {OrUnknown(loaderStatus.InstalledVersion)} (source={OrUnknown(loaderStatus.VersionSource)}) | StaleManifest: {OrUnknown(loaderStatus.ManifestStaleVersion)} | InstalledSDK: {OrUnknown(loaderStatus.InstalledSdkVersion)}");
            if (!string.IsNullOrWhiteSpace(loaderStatus.ForeignDllDescription))
                sb.AppendLine($"ForeignDll: {loaderStatus.ForeignDllDescription}");
        }
        sb.AppendLine($"version.dll: {DescribeBinaryFile(Path.Combine(gameDirectory, ModManager.LoaderDllName))}");
        sb.AppendLine($"CesiumLoader.dll: {DescribeBinaryFile(Path.Combine(gameDirectory, ModManager.CoreDllName))}");
        AppendLoaderMetadataFiles(sb, gameDirectory);
        if (loaderConfig != null)
        {
            sb.AppendLine("LoaderConfig:");
            sb.AppendLine($"  enabled={loaderConfig.Enabled}, logLevel={OrUnknown(loaderConfig.LogLevel)}, console={loaderConfig.ConsoleEnabled}, topmost={loaderConfig.ConsoleTopmost}, debugShell={loaderConfig.DebugShell}, forwardActivityLog={loaderConfig.ForwardActivityLog}");
            sb.AppendLine($"  useManagedBootstrap={loaderConfig.UseManagedBootstrap}, timeouts(ga/domain/hybridclr)={loaderConfig.GameAssemblyTimeoutSec}s/{loaderConfig.DomainTimeoutSec}s/{loaderConfig.HybridclrTimeoutSec}s");
            sb.AppendLine($"  profile={(string.IsNullOrWhiteSpace(loaderConfig.Profile) ? "(none)" : loaderConfig.Profile)}, profileWindowTitle={loaderConfig.ProfileWindowTitle}");
            sb.AppendLine($"  speedhackBaseSpeed={loaderConfig.SpeedhackBaseSpeed:0.##}, speedControl={loaderConfig.SpeedControlEnabled}, windowControl={loaderConfig.WindowControlEnabled}, audioControl={loaderConfig.AudioControlEnabled}");
            sb.AppendLine($"  crashDump={loaderConfig.CrashDumpEnabled}, fullMemoryDump={loaderConfig.CrashDumpFullMemory}, watchdog={loaderConfig.NativeWatchdogEnabled} ({loaderConfig.NativeWatchdogTimeoutSec}s), waitDebugger={loaderConfig.DebugWaitForDebugger}");
            sb.AppendLine($"  steamBypass={loaderConfig.SteamBypassEnabled} (restart={loaderConfig.SteamBypassRestartCheck}, matchmaking={loaderConfig.SteamBypassMatchmaking}, lobbyQuery={loaderConfig.SteamBypassLobbyQuery}, lobbyMethods={loaderConfig.SteamBypassLobbyMethods}, taskCtor={OrUnknown(loaderConfig.SteamBypassTaskCtorMode)})");
            sb.AppendLine($"  tapTapBypass={loaderConfig.TapTapBypassEnabled} (restart={loaderConfig.TapTapBypassRestartCheck}, login={loaderConfig.TapTapBypassLogin})");
            sb.AppendLine($"  updateCheck={loaderConfig.UpdateCheckEnabled} (mirror={OrUnknown(loaderConfig.UpdateCheckMirror)}, timeout={loaderConfig.UpdateCheckTimeoutSec}s)");
        }

        if (options.IncludeModDetailsAndConfigs)
        {
            AppendSdkSection(sb, gameDirectory, loaderStatus);

            if (loaderStatus?.Mods is { Count: > 0 })
            {
                var enabledCount = loaderStatus.Mods.Count(m => m.Enabled);
                sb.AppendLine();
                sb.AppendLine($"[Installed Mods ({loaderStatus.Mods.Count} total, {enabledCount} enabled, {loaderStatus.Mods.Count - enabledCount} disabled)]");
                foreach (var m in loaderStatus.Mods.OrderByDescending(x => x.Enabled).ThenBy(x => x.Name, StringComparer.OrdinalIgnoreCase))
                {
                    var state = m.Enabled ? "ON " : "OFF";
                    var author = string.IsNullOrWhiteSpace(m.Author) ? "" : $" by {m.Author}";
                    var folderTag = m.DisabledFolder ? " [disabled_mods]" : "";
                    var sizeTag = m.SizeBytes > 0 ? $" · {FormatBytes(m.SizeBytes)}" : "";
                    sb.AppendLine($"  [{state}] {m.Name} ({m.FileName}) v{OrUnknown(m.Version)}{author}{folderTag}{sizeTag}");
                }
            }

            AppendModDirectoryIntegritySection(sb, gameDirectory, loaderStatus);
            AppendBundledConfigsSection(sb, includedConfigEntries);
        }

        if (options.IncludeGameAndHotUpdate)
            AppendContentPatcherAndSkinsSection(sb, gameDirectory);

        if (options.IncludeWindowsCrashEvents && windowsCrashEvents != null)
        {
            sb.AppendLine();
            sb.AppendLine($"[Windows Crash Events & WER (last {windowsCrashEvents.LookbackDays}d)]");
            if (!string.IsNullOrEmpty(windowsCrashEvents.ApplicationEventsError))
                sb.AppendLine($"  EventLogNote: {windowsCrashEvents.ApplicationEventsError}");
            sb.AppendLine($"  ApplicationEvents (1000/1001/1002): {windowsCrashEvents.ApplicationEvents.Count}");
            foreach (var ev in windowsCrashEvents.ApplicationEvents.Take(10))
                sb.AppendLine($"    - [{ev.TimeCreatedUtc}] EventID={ev.EventId} app={OrUnknown(ev.ApplicationName)} mod={OrUnknown(ev.FaultingModule)} code={OrUnknown(ev.ExceptionCode)} offset={OrUnknown(ev.FaultOffset)}");
            sb.AppendLine($"  WER Reports: {windowsCrashEvents.WerReports.Count} | LocalCrashDumps: {windowsCrashEvents.LocalCrashDumps.Count} | UnityTempCrashes: {windowsCrashEvents.UnityTempCrashes.Count}");
        }

        if (options.IncludeProcessModules && runningProcesses != null)
        {
            sb.AppendLine();
            sb.AppendLine($"[Running Game Processes ({runningProcesses.Count})]");
            if (runningProcesses.Count == 0)
            {
                sb.AppendLine("  (game not running during export)");
            }
            else
            {
                foreach (var p in runningProcesses)
                {
                    sb.AppendLine($"  - PID {p.Pid} ({p.ProcessName}) · WS={FormatBytes(p.WorkingSetBytes)} · threads={p.ThreadCount} · totalModules={p.TotalModuleCount} · thirdPartyModules={p.ThirdPartyModules.Count}");
                }
            }
        }

        var allCrashFiles = Directory.Exists(crashDir)
            ? SafeEnumerateTopFiles(crashDir).OrderByDescending(SafeGetLastWriteUtc).ToList()
            : [];
        sb.AppendLine();
        sb.AppendLine($"[Crash Directory Inventory ({allCrashFiles.Count} files in {crashDir})]");
        if (allCrashFiles.Count == 0)
        {
            sb.AppendLine("  (empty)");
        }
        else
        {
            foreach (var f in allCrashFiles.Take(40))
            {
                var len = SafeGetFileLength(f);
                var emptyTag = len == 0 && f.EndsWith(".dmp", StringComparison.OrdinalIgnoreCase) ? " [EMPTY]" : "";
                sb.AppendLine($"  - {Path.GetFileName(f)} ({FormatBytes(len)}, {SafeGetLastWriteLocalString(f)}){emptyTag}");
            }
            if (allCrashFiles.Count > 40)
                sb.AppendLine($"  ... and {allCrashFiles.Count - 40} more files");
            AppendLatestCrashTextDigest(sb, allCrashFiles);
        }

        sb.AppendLine();
        sb.AppendLine($"[Included Files ({includedEntries.Count})]");
        foreach (var (entryName, bytes) in includedEntries)
            sb.AppendLine($"  - {entryName} ({FormatBytes(bytes)})");

        if (notes.Count > 0)
        {
            sb.AppendLine();
            sb.AppendLine("[Notes]");
            foreach (var n in notes) sb.AppendLine($"  * {n}");
        }
        return sb.ToString();
    }

    private static string OrUnknown(string? value) => string.IsNullOrWhiteSpace(value) ? "(unknown)" : value.Trim();

    private static string TryReadWindowsVersion()
    {
        try
        {
            using var key = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion");
            if (key is null) return "";
            var product = key.GetValue("ProductName") as string ?? "";
            var display = key.GetValue("DisplayVersion") as string ?? key.GetValue("ReleaseId") as string ?? "";
            var build = key.GetValue("CurrentBuild") as string ?? "";
            var ubr = key.GetValue("UBR");
            if (int.TryParse(build, out var buildNum) && buildNum >= 22000 && product.Contains("Windows 10", StringComparison.OrdinalIgnoreCase))
                product = product.Replace("Windows 10", "Windows 11", StringComparison.OrdinalIgnoreCase);
            var buildStr = ubr != null ? $"{build}.{ubr}" : build;
            return string.Join(" ", new[] { product, display, buildStr.Length > 0 ? $"(Build {buildStr})" : "" }.Where(s => !string.IsNullOrWhiteSpace(s)));
        }
        catch
        {
            return "";
        }
    }

    private static string TryReadCpuName()
    {
        try
        {
            using var key = Registry.LocalMachine.OpenSubKey(@"HARDWARE\DESCRIPTION\System\CentralProcessor\0");
            return (key?.GetValue("ProcessorNameString") as string ?? "").Trim();
        }
        catch
        {
            return "";
        }
    }

    private static string DescribeDriveSpace(string? path)
    {
        if (string.IsNullOrWhiteSpace(path)) return "";
        try
        {
            var root = Path.GetPathRoot(Path.GetFullPath(path));
            if (string.IsNullOrWhiteSpace(root)) return "";
            var drive = new DriveInfo(root);
            if (!drive.IsReady) return "";
            return $"{drive.Name} {FormatBytes(drive.AvailableFreeSpace)} free / {FormatBytes(drive.TotalSize)} total ({drive.DriveFormat})";
        }
        catch
        {
            return "";
        }
    }

    private static string TryReadFileVersion(string path)
    {
        try
        {
            if (!File.Exists(path)) return "";
            var info = FileVersionInfo.GetVersionInfo(path);
            return !string.IsNullOrWhiteSpace(info.ProductVersion)
                ? info.ProductVersion.Trim()
                : (info.FileVersion ?? "").Trim();
        }
        catch
        {
            return "";
        }
    }

    private static string DescribeBinaryFile(string path)
    {
        try
        {
            if (!File.Exists(path)) return "(missing)";
            var fi = new FileInfo(path);
            string shaShort = "";
            try
            {
                using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                var hash = SHA256.HashData(fs);
                shaShort = Convert.ToHexString(hash)[..16].ToLowerInvariant();
            }
            catch { }
            return $"present ({FormatBytes(fi.Length)}, {fi.LastWriteTime:yyyy-MM-dd HH:mm:ss}{(shaShort.Length > 0 ? $", sha256={shaShort}..." : "")})";
        }
        catch
        {
            return "(unreadable)";
        }
    }

    private static IEnumerable<string> SafeEnumerateTopFiles(string dir)
    {
        try { return Directory.EnumerateFiles(dir, "*", SearchOption.TopDirectoryOnly); }
        catch { return []; }
    }

    private static long SumFileBytes(IEnumerable<string> paths)
    {
        long total = 0;
        foreach (var p in paths) total += SafeGetFileLength(p);
        return total;
    }

    private static long SafeGetFileLength(string path)
    {
        try { return new FileInfo(path).Length; }
        catch { return 0; }
    }

    private static string SafeGetLastWriteLocalString(string path)
    {
        try { return File.GetLastWriteTime(path).ToString("yyyy-MM-dd HH:mm:ss"); }
        catch { return "?"; }
    }

    private static string FormatBytes(long bytes)
    {
        if (bytes < 1024) return $"{bytes} B";
        if (bytes < 1024 * 1024) return $"{bytes / 1024.0:0.#} KB";
        if (bytes < 1024L * 1024 * 1024) return $"{bytes / (1024.0 * 1024):0.##} MB";
        return $"{bytes / (1024.0 * 1024 * 1024):0.##} GB";
    }

    private static DateTime SafeGetLastWriteDate(string path)
    {
        try { return File.GetLastWriteTime(path).Date; }
        catch { return DateTime.MinValue; }
    }

    private static DateTime SafeGetLastWriteUtc(string path)
    {
        try { return File.GetLastWriteTimeUtc(path); }
        catch { return DateTime.MinValue; }
    }

    private static string SanitizeZipSegment(string name)
    {
        var clean = string.Concat(name.Select(c => Path.GetInvalidFileNameChars().Contains(c) ? '_' : c)).Trim();
        return clean.Length > 0 ? clean : "Unity";
    }
}
