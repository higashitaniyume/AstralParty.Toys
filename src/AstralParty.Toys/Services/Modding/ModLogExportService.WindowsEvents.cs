#nullable enable
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Pipes;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using System.Xml.Linq;
using AstralParty.Toys.Models;
using Microsoft.Win32;

namespace AstralParty.Toys.Services.Modding;

public static partial class ModLogExportService
{
    // ============================== 系统/硬件扩展采集（无需管理员权限） ==============================

    internal sealed record MemorySnapshot(
        long TotalPhysicalBytes,
        long AvailablePhysicalBytes,
        uint MemoryLoadPercent,
        long TotalPageFileBytes,
        long AvailablePageFileBytes,
        long TotalVirtualBytes,
        long AvailableVirtualBytes);

    internal sealed record GpuAdapterInfo(
        string Name,
        string? DriverVersion,
        string? DriverDate,
        string? Provider,
        long? VramBytes);

    internal sealed record DisplaySnapshot(
        int PrimaryWidth,
        int PrimaryHeight,
        int VirtualWidth,
        int VirtualHeight,
        int MonitorCount,
        int SystemDpi);

    internal sealed record DriveSpaceSnapshot(
        string Label,
        string DriveName,
        string Format,
        long AvailableFreeBytes,
        long TotalBytes);

    internal sealed record ModBinaryFingerprint(
        string ModId,
        string FileName,
        string Location,
        bool Enabled,
        string? SidecarVersion,
        string? SidecarAuthor,
        long SizeBytes,
        string? LastWriteUtc,
        string? Sha256,
        string? PeTimestampUtc,
        string? AssemblyName,
        string? AssemblyVersion,
        Dictionary<string, string>? KeyAssemblyReferences);

    internal sealed record WindowsEventEntry(
        int EventId,
        string Provider,
        string TimeCreatedUtc,
        string? Level,
        long RecordId,
        string? ApplicationName,
        string? ApplicationVersion,
        string? FaultingModule,
        string? FaultingModuleVersion,
        string? ExceptionCode,
        string? FaultOffset,
        string? ProcessId,
        string? ApplicationPath,
        string? ReportId,
        string? BucketId,
        string? RawSummary);

    internal sealed record WerReportSummary(
        string FolderName,
        string SourceRoot,
        string? LastWriteUtc,
        string? EventType,
        string? AppName,
        string? FaultModule,
        string? ExceptionCode,
        string? ReportIdentifier,
        string? BundledEntryName);

    internal sealed record CrashDumpInventoryEntry(
        string FileName,
        long SizeBytes,
        string LastWriteUtc);

    internal sealed record UnityCrashFolderEntry(
        string FolderName,
        string ProductName,
        string LastWriteUtc,
        string[] Files,
        string? BundledErrorLogEntry);

    internal sealed record WindowsCrashEventsSnapshot(
        bool Included,
        int LookbackDays,
        List<WindowsEventEntry> ApplicationEvents,
        string? ApplicationEventsError,
        List<WerReportSummary> WerReports,
        List<CrashDumpInventoryEntry> LocalCrashDumps,
        List<UnityCrashFolderEntry> UnityTempCrashes,
        List<(string EntryName, string SourcePath)> FilesToBundle);

    internal sealed record ProcessModuleInfo(
        string Name,
        string Path,
        string? FileVersion,
        string? CompanyName,
        string? ProductName,
        long SizeBytes);

    internal sealed record LiveShellSnapshot(
        bool Available,
        string PipeName,
        string? StatusOutput,
        string? ModsOutput,
        string? Error);

    internal sealed record RunningGameProcessSnapshot(
        int Pid,
        string ProcessName,
        string? ExePath,
        string? StartTimeUtc,
        long WorkingSetBytes,
        long PrivateMemoryBytes,
        int ThreadCount,
        string? MainWindowTitle,
        int TotalModuleCount,
        List<ProcessModuleInfo> ThirdPartyModules,
        string? ModulesError,
        LiveShellSnapshot? LiveShell);

    internal sealed record FlightRecorderDecodeResult(
        string SourceFileName,
        string OutputEntryName,
        int FormatVersion,
        uint Pid,
        string? DumpedAtUtc,
        int RecordCount,
        string JsonlContent);

    private static readonly string[] GameProcessNames =
    [
        "AstralParty_CN",
        "AstralParty_INT",
        "AstralParty",
        "吉星派对"
    ];

    private static readonly string[] GameExeNames =
    [
        "AstralParty_CN.exe",
        "AstralParty_INT.exe",
        "AstralParty.exe",
        "吉星派对.exe"
    ];

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
    private struct MEMORYSTATUSEX
    {
        public uint dwLength;
        public uint dwMemoryLoad;
        public ulong ullTotalPhys;
        public ulong ullAvailPhys;
        public ulong ullTotalPageFile;
        public ulong ullAvailPageFile;
        public ulong ullTotalVirtual;
        public ulong ullAvailVirtual;
        public ulong ullAvailExtendedVirtual;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GlobalMemoryStatusEx(ref MEMORYSTATUSEX lpBuffer);

    [DllImport("user32.dll")]
    private static extern int GetSystemMetrics(int nIndex);

    [DllImport("user32.dll")]
    private static extern uint GetDpiForSystem();

    // Win32 Windows Event Log API (wevtapi.dll) — zero elevation needed for Application log
    private const uint EvtQueryChannelPath = 0x1;
    private const uint EvtQueryReverseDirection = 0x200;
    private const uint EvtRenderEventXml = 1;

    [DllImport("wevtapi.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr EvtQuery(IntPtr session, string path, string query, uint flags);

    [DllImport("wevtapi.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EvtNext(IntPtr resultSet, int eventArraySize, [Out] IntPtr[] events, int timeout, uint flags, out int returned);

    [DllImport("wevtapi.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EvtRender(IntPtr context, IntPtr fragment, uint flags, int bufferSize, [Out] char[]? buffer, out int bufferUsed, out int propertyCount);

    [DllImport("wevtapi.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EvtClose(IntPtr handle);

    internal static MemorySnapshot? CollectMemorySnapshot()
    {
        try
        {
            var status = new MEMORYSTATUSEX { dwLength = (uint)Marshal.SizeOf<MEMORYSTATUSEX>() };
            if (!GlobalMemoryStatusEx(ref status)) return null;
            return new MemorySnapshot(
                TotalPhysicalBytes: (long)status.ullTotalPhys,
                AvailablePhysicalBytes: (long)status.ullAvailPhys,
                MemoryLoadPercent: status.dwMemoryLoad,
                TotalPageFileBytes: (long)status.ullTotalPageFile,
                AvailablePageFileBytes: (long)status.ullAvailPageFile,
                TotalVirtualBytes: (long)status.ullTotalVirtual,
                AvailableVirtualBytes: (long)status.ullAvailVirtual);
        }
        catch
        {
            return null;
        }
    }

    internal static List<GpuAdapterInfo> CollectGpuAdapters()
    {
        var list = new List<GpuAdapterInfo>();
        try
        {
            const string classPath = @"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}";
            using var root = Registry.LocalMachine.OpenSubKey(classPath);
            if (root is null) return list;

            foreach (var subName in root.GetSubKeyNames().OrderBy(n => n, StringComparer.OrdinalIgnoreCase))
            {
                if (subName.Length != 4 || !subName.All(char.IsDigit)) continue;
                try
                {
                    using var sub = root.OpenSubKey(subName);
                    if (sub is null) continue;
                    var desc = (sub.GetValue("DriverDesc") as string ?? "").Trim();
                    if (desc.Length == 0) continue;

                    var drvVer = (sub.GetValue("DriverVersion") as string)?.Trim();
                    var drvDate = (sub.GetValue("DriverDate") as string)?.Trim();
                    var provider = (sub.GetValue("ProviderName") as string)?.Trim();

                    long? vram = null;
                    var qwMem = sub.GetValue("HardwareInformation.qwMemorySize");
                    if (qwMem is long lVal && lVal > 0) vram = lVal;
                    else if (qwMem is ulong ulVal && ulVal > 0) vram = (long)ulVal;
                    else
                    {
                        var memObj = sub.GetValue("HardwareInformation.MemorySize");
                        if (memObj is int iVal && iVal != 0) vram = unchecked((uint)iVal);
                        else if (memObj is byte[] bytes && bytes.Length >= 4)
                            vram = BitConverter.ToUInt32(bytes, 0);
                    }

                    list.Add(new GpuAdapterInfo(desc, drvVer, drvDate, provider, vram));
                }
                catch { }
            }
        }
        catch { }
        return list;
    }

    internal static DisplaySnapshot? CollectDisplaySnapshot()
    {
        try
        {
            const int SM_CXSCREEN = 0;
            const int SM_CYSCREEN = 1;
            const int SM_CXVIRTUALSCREEN = 78;
            const int SM_CYVIRTUALSCREEN = 79;
            const int SM_CMONITORS = 80;

            int dpi = 96;
            try { dpi = (int)GetDpiForSystem(); } catch { }

            return new DisplaySnapshot(
                PrimaryWidth: GetSystemMetrics(SM_CXSCREEN),
                PrimaryHeight: GetSystemMetrics(SM_CYSCREEN),
                VirtualWidth: GetSystemMetrics(SM_CXVIRTUALSCREEN),
                VirtualHeight: GetSystemMetrics(SM_CYVIRTUALSCREEN),
                MonitorCount: GetSystemMetrics(SM_CMONITORS),
                SystemDpi: dpi);
        }
        catch
        {
            return null;
        }
    }

    internal static DriveSpaceSnapshot? CollectDriveSnapshot(string label, string? path)
    {
        if (string.IsNullOrWhiteSpace(path)) return null;
        try
        {
            var root = Path.GetPathRoot(Path.GetFullPath(path));
            if (string.IsNullOrWhiteSpace(root)) return null;
            var di = new DriveInfo(root);
            if (!di.IsReady) return null;
            return new DriveSpaceSnapshot(label, di.Name, di.DriveFormat, di.AvailableFreeSpace, di.TotalSize);
        }
        catch
        {
            return null;
        }
    }

    internal static bool IsCurrentProcessElevated()
    {
        try
        {
            using var id = WindowsIdentity.GetCurrent();
            return new WindowsPrincipal(id).IsInRole(WindowsBuiltInRole.Administrator);
        }
        catch
        {
            return false;
        }
    }

    // ============================== 模组 DLL 深度指纹（PE / Metadata） ==============================

    internal static List<ModBinaryFingerprint> CollectModBinaryFingerprints(string gameDirectory, ModStatus? loaderStatus)
    {
        var result = new List<ModBinaryFingerprint>();
        var modsDir = ModConfigLocator.ModsDirectory(gameDirectory);
        var disabledDir = ModConfigLocator.DisabledModsDirectory(gameDirectory);

        var metaByFile = (loaderStatus?.Mods ?? [])
            .GroupBy(m => m.FileName, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

        void ScanFolderRoot(string rootDir, string location, bool enabled)
        {
            if (!Directory.Exists(rootDir)) return;

            // Subdirectory mods: mods/<ModId>/*.dll
            foreach (var subDir in SafeEnumerateTopDirectories(rootDir))
            {
                var modId = Path.GetFileName(subDir);
                if (string.IsNullOrWhiteSpace(modId)) continue;
                var dlls = SafeEnumerateTopFiles(subDir)
                    .Where(f => f.EndsWith(".dll", StringComparison.OrdinalIgnoreCase))
                    .OrderBy(f => f, StringComparer.OrdinalIgnoreCase)
                    .ToList();

                // Prefer <ModId>.dll, otherwise inspect all top-level DLLs in the mod directory
                foreach (var dll in dlls)
                {
                    var fileName = Path.GetFileName(dll);
                    metaByFile.TryGetValue(fileName, out var statusInfo);
                    var (sidecarVer, sidecarAuthor) = TryReadSidecarMeta(subDir, modId, statusInfo?.Version, statusInfo?.Author);
                    result.Add(InspectModDll(dll, modId, location, enabled, sidecarVer, sidecarAuthor));
                }
            }

            // Legacy flat DLLs directly under mods/
            foreach (var dll in SafeEnumerateTopFiles(rootDir)
                .Where(f => f.EndsWith(".dll", StringComparison.OrdinalIgnoreCase))
                .OrderBy(f => f, StringComparer.OrdinalIgnoreCase))
            {
                var fileName = Path.GetFileName(dll);
                var modId = Path.GetFileNameWithoutExtension(fileName);
                metaByFile.TryGetValue(fileName, out var statusInfo);
                result.Add(InspectModDll(dll, modId, location + " (flat)", enabled, statusInfo?.Version, statusInfo?.Author));
            }
        }

        ScanFolderRoot(modsDir, "mods", enabled: true);
        ScanFolderRoot(disabledDir, "disabled_mods", enabled: false);
        return result;
    }

    private static (string? Version, string? Author) TryReadSidecarMeta(string modDir, string modId, string? fallbackVersion, string? fallbackAuthor)
    {
        string? ver = fallbackVersion;
        string? author = fallbackAuthor;
        var sidecarPath = Path.Combine(modDir, modId + ".json");
        if (!File.Exists(sidecarPath)) return (ver, author);
        try
        {
            using var fs = new FileStream(sidecarPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var doc = JsonDocument.Parse(fs);
            var root = doc.RootElement;
            if (string.IsNullOrWhiteSpace(ver) && (root.TryGetProperty("version", out var vEl) || root.TryGetProperty("Version", out vEl)))
                ver = vEl.GetString();
            if (string.IsNullOrWhiteSpace(author) && (root.TryGetProperty("author", out var aEl) || root.TryGetProperty("Author", out aEl)))
                author = aEl.GetString();
        }
        catch { }
        return (ver, author);
    }

    internal static ModBinaryFingerprint InspectModDll(
        string dllPath,
        string modId,
        string location,
        bool enabled,
        string? sidecarVersion,
        string? sidecarAuthor)
    {
        var fileName = Path.GetFileName(dllPath);
        long sizeBytes = 0;
        string? lastWriteUtc = null;
        string? sha256 = null;
        string? peTimestampUtc = null;
        string? asmName = null;
        string? asmVersion = null;
        Dictionary<string, string>? keyRefs = null;

        try
        {
            var fi = new FileInfo(dllPath);
            sizeBytes = fi.Length;
            lastWriteUtc = fi.LastWriteTimeUtc.ToString("O", CultureInfo.InvariantCulture);

            using var fs = new FileStream(dllPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            sha256 = Convert.ToHexString(SHA256.HashData(fs)).ToLowerInvariant();

            fs.Position = 0;
            using var peReader = new PEReader(fs, PEStreamOptions.LeaveOpen);
            int ts = peReader.PEHeaders.CoffHeader.TimeDateStamp;
            if (ts > 0)
                peTimestampUtc = DateTimeOffset.FromUnixTimeSeconds(unchecked((uint)ts)).UtcDateTime.ToString("O", CultureInfo.InvariantCulture);

            if (peReader.HasMetadata)
            {
                var mr = peReader.GetMetadataReader();
                if (mr.IsAssembly)
                {
                    var def = mr.GetAssemblyDefinition();
                    asmName = mr.GetString(def.Name);
                    asmVersion = def.Version.ToString();
                }

                var refs = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                foreach (var handle in mr.AssemblyReferences)
                {
                    var r = mr.GetAssemblyReference(handle);
                    var refName = mr.GetString(r.Name);
                    if (refName.Equals("AstralParty.Runtime", StringComparison.OrdinalIgnoreCase)
                        || refName.Equals("CesiumLoader.SDK", StringComparison.OrdinalIgnoreCase)
                        || refName.Equals("0Harmony", StringComparison.OrdinalIgnoreCase)
                        || refName.Equals("Harmony", StringComparison.OrdinalIgnoreCase)
                        || refName.StartsWith("UnityEngine", StringComparison.OrdinalIgnoreCase))
                    {
                        refs[refName] = r.Version.ToString();
                    }
                }
                if (refs.Count > 0) keyRefs = refs;
            }
        }
        catch { }

        return new ModBinaryFingerprint(
            ModId: modId,
            FileName: fileName,
            Location: location,
            Enabled: enabled,
            SidecarVersion: sidecarVersion,
            SidecarAuthor: sidecarAuthor,
            SizeBytes: sizeBytes,
            LastWriteUtc: lastWriteUtc,
            Sha256: sha256,
            PeTimestampUtc: peTimestampUtc,
            AssemblyName: asmName,
            AssemblyVersion: asmVersion,
            KeyAssemblyReferences: keyRefs);
    }

    // ============================== Windows 事件日志 / WER / CrashDumps / Unity 崩溃 ==============================

    internal static WindowsCrashEventsSnapshot CollectWindowsCrashEvents(
        string? detectedExe,
        DateTime now,
        int lookbackDays = 7,
        string? werRootOverride = null,
        string? localCrashDumpsOverride = null,
        string? tempFeimoOverride = null,
        bool queryLiveEventLog = true)
    {
        var matchExes = new HashSet<string>(GameExeNames, StringComparer.OrdinalIgnoreCase);
        if (!string.IsNullOrWhiteSpace(detectedExe))
            matchExes.Add(Path.GetFileName(detectedExe.Trim()));

        var appEvents = new List<WindowsEventEntry>();
        string? appEventsErr = null;
        if (queryLiveEventLog)
            QueryWindowsApplicationCrashEvents(matchExes, lookbackDays, appEvents, out appEventsErr);

        var filesToBundle = new List<(string EntryName, string SourcePath)>();
        var werReports = CollectWerReports(matchExes, now, werRootOverride, filesToBundle);
        var localDumps = CollectLocalCrashDumpsInventory(matchExes, localCrashDumpsOverride);
        var unityTempCrashes = CollectUnityTempCrashes(tempFeimoOverride, filesToBundle);

        return new WindowsCrashEventsSnapshot(
            Included: true,
            LookbackDays: lookbackDays,
            ApplicationEvents: appEvents,
            ApplicationEventsError: appEventsErr,
            WerReports: werReports,
            LocalCrashDumps: localDumps,
            UnityTempCrashes: unityTempCrashes,
            FilesToBundle: filesToBundle);
    }

    private static void QueryWindowsApplicationCrashEvents(
        HashSet<string> matchExes,
        int lookbackDays,
        List<WindowsEventEntry> results,
        out string? error)
    {
        error = null;
        long ms = (long)Math.Clamp(lookbackDays, 1, 30) * 24L * 3600L * 1000L;
        string xpath = $"*[System[(EventID=1000 or EventID=1001 or EventID=1002) and TimeCreated[timediff(@SystemTime) <= {ms}]]]";

        IntPtr query = IntPtr.Zero;
        try
        {
            query = EvtQuery(IntPtr.Zero, "Application", xpath, EvtQueryChannelPath | EvtQueryReverseDirection);
            if (query == IntPtr.Zero)
            {
                int err = Marshal.GetLastWin32Error();
                error = $"EvtQuery failed (Win32 error {err})";
                return;
            }

            var batch = new IntPtr[32];
            int scanned = 0;
            const int maxScan = 300;
            const int maxMatched = 40;

            while (scanned < maxScan && results.Count < maxMatched)
            {
                if (!EvtNext(query, batch.Length, batch, 2000, 0, out int returned) || returned <= 0)
                    break;

                for (int i = 0; i < returned; i++)
                {
                    IntPtr ev = batch[i];
                    try
                    {
                        scanned++;
                        var xml = RenderEventXml(ev);
                        if (string.IsNullOrEmpty(xml)) continue;
                        if (!MatchesAnyGameExe(xml, matchExes)) continue;

                        var parsed = ParseWindowsEventXml(xml);
                        if (parsed != null)
                        {
                            results.Add(parsed);
                            if (results.Count >= maxMatched) break;
                        }
                    }
                    finally
                    {
                        if (ev != IntPtr.Zero) EvtClose(ev);
                    }
                }
            }
        }
        catch (Exception ex)
        {
            error = ex.Message;
        }
        finally
        {
            if (query != IntPtr.Zero) EvtClose(query);
        }
    }

    private static string? RenderEventXml(IntPtr eventHandle)
    {
        if (EvtRender(IntPtr.Zero, eventHandle, EvtRenderEventXml, 0, null, out int neededBytes, out _))
            return null;
        const int ERROR_INSUFFICIENT_BUFFER = 122;
        if (Marshal.GetLastWin32Error() != ERROR_INSUFFICIENT_BUFFER || neededBytes <= 0 || neededBytes > 512 * 1024)
            return null;

        var buf = new char[(neededBytes / 2) + 2];
        if (!EvtRender(IntPtr.Zero, eventHandle, EvtRenderEventXml, neededBytes, buf, out _, out _))
            return null;

        int nullIdx = Array.IndexOf(buf, '\0');
        return nullIdx >= 0 ? new string(buf, 0, nullIdx) : new string(buf);
    }

    private static bool MatchesAnyGameExe(string text, HashSet<string> matchExes)
    {
        foreach (var exe in matchExes)
        {
            if (text.Contains(exe, StringComparison.OrdinalIgnoreCase))
                return true;
        }
        return text.Contains("AstralParty", StringComparison.OrdinalIgnoreCase)
            || text.Contains("吉星派对", StringComparison.Ordinal);
    }

    internal static WindowsEventEntry? ParseWindowsEventXml(string xml)
    {
        try
        {
            var doc = XDocument.Parse(xml);
            var root = doc.Root;
            if (root is null) return null;
            XNamespace ns = root.Name.Namespace;
            var sys = root.Element(ns + "System");
            if (sys is null) return null;

            int eventId = int.TryParse(sys.Element(ns + "EventID")?.Value, out var eid) ? eid : 0;
            string provider = sys.Element(ns + "Provider")?.Attribute("Name")?.Value ?? "";
            string timeUtc = sys.Element(ns + "TimeCreated")?.Attribute("SystemTime")?.Value ?? "";
            string? level = sys.Element(ns + "Level")?.Value;
            long recordId = long.TryParse(sys.Element(ns + "EventRecordID")?.Value, out var rid) ? rid : 0;

            var eventData = root.Element(ns + "EventData");
            var dataNodes = eventData?.Elements(ns + "Data").ToList() ?? [];

            string? GetByNameOrIndex(string name, int idx)
            {
                var byName = dataNodes.FirstOrDefault(d => string.Equals(d.Attribute("Name")?.Value, name, StringComparison.OrdinalIgnoreCase))?.Value;
                if (!string.IsNullOrWhiteSpace(byName)) return byName.Trim();
                if (idx >= 0 && idx < dataNodes.Count)
                {
                    var val = dataNodes[idx].Value.Trim();
                    return val.Length > 0 ? val : null;
                }
                return null;
            }

            if (eventId == 1000)
            {
                return new WindowsEventEntry(
                    EventId: eventId,
                    Provider: provider,
                    TimeCreatedUtc: timeUtc,
                    Level: level,
                    RecordId: recordId,
                    ApplicationName: GetByNameOrIndex("AppName", 0),
                    ApplicationVersion: GetByNameOrIndex("AppVersion", 1),
                    FaultingModule: GetByNameOrIndex("ModuleName", 3),
                    FaultingModuleVersion: GetByNameOrIndex("ModuleVersion", 4),
                    ExceptionCode: NormalizeHexCode(GetByNameOrIndex("ExceptionCode", 6)),
                    FaultOffset: NormalizeHexCode(GetByNameOrIndex("Offset", 7)),
                    ProcessId: GetByNameOrIndex("ProcessId", 8),
                    ApplicationPath: GetByNameOrIndex("AppPath", 10),
                    ReportId: GetByNameOrIndex("ReportId", 12),
                    BucketId: null,
                    RawSummary: null);
            }

            if (eventId == 1001)
            {
                return new WindowsEventEntry(
                    EventId: eventId,
                    Provider: provider,
                    TimeCreatedUtc: timeUtc,
                    Level: level,
                    RecordId: recordId,
                    ApplicationName: GetByNameOrIndex("P1", 5),
                    ApplicationVersion: GetByNameOrIndex("P2", 6),
                    FaultingModule: GetByNameOrIndex("P4", 8),
                    FaultingModuleVersion: GetByNameOrIndex("P5", 9),
                    ExceptionCode: NormalizeHexCode(GetByNameOrIndex("P7", 11)),
                    FaultOffset: NormalizeHexCode(GetByNameOrIndex("P8", 12)),
                    ProcessId: null,
                    ApplicationPath: null,
                    ReportId: GetByNameOrIndex("ReportGuid", 18),
                    BucketId: GetByNameOrIndex("BucketId", 0),
                    RawSummary: string.Join(" | ", dataNodes.Select(d => d.Value.Trim()).Where(v => v.Length > 0).Take(14)));
            }

            // Event 1002 (Application Hang) or other
            return new WindowsEventEntry(
                EventId: eventId,
                Provider: provider,
                TimeCreatedUtc: timeUtc,
                Level: level,
                RecordId: recordId,
                ApplicationName: GetByNameOrIndex("AppName", 0),
                ApplicationVersion: GetByNameOrIndex("AppVersion", 1),
                FaultingModule: null,
                FaultingModuleVersion: null,
                ExceptionCode: null,
                FaultOffset: null,
                ProcessId: GetByNameOrIndex("ProcessId", 2),
                ApplicationPath: GetByNameOrIndex("AppPath", 5),
                ReportId: GetByNameOrIndex("ReportId", 6),
                BucketId: null,
                RawSummary: string.Join(" | ", dataNodes.Select(d => d.Value.Trim()).Where(v => v.Length > 0).Take(10)));
        }
        catch
        {
            return null;
        }
    }

    private static string? NormalizeHexCode(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var s = raw.Trim();
        return s.StartsWith("0x", StringComparison.OrdinalIgnoreCase) ? s : "0x" + s;
    }

    internal static List<WerReportSummary> CollectWerReports(
        HashSet<string> matchExes,
        DateTime now,
        string? werRootOverride,
        List<(string EntryName, string SourcePath)> filesToBundle)
    {
        var list = new List<WerReportSummary>();
        var roots = new List<(string Label, string Dir)>();
        if (!string.IsNullOrWhiteSpace(werRootOverride))
        {
            roots.Add(("Override", werRootOverride!));
        }
        else
        {
            var localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (!string.IsNullOrWhiteSpace(localApp))
                roots.Add(("LocalAppData", Path.Combine(localApp, "Microsoft", "Windows", "WER", "ReportArchive")));
            var progData = Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
            if (!string.IsNullOrWhiteSpace(progData))
                roots.Add(("ProgramData", Path.Combine(progData, "Microsoft", "Windows", "WER", "ReportArchive")));
        }

        var cutoffUtc = now.ToUniversalTime().AddDays(-14);
        var candidates = new List<(string Label, string Dir, DateTime LastWriteUtc)>();
        foreach (var (label, dir) in roots)
        {
            if (!Directory.Exists(dir)) continue;
            foreach (var sub in SafeEnumerateTopDirectories(dir))
            {
                var name = Path.GetFileName(sub);
                if (string.IsNullOrWhiteSpace(name)) continue;
                if (!MatchesAnyGameExe(name, matchExes)) continue;
                var lw = SafeGetDirLastWriteUtc(sub);
                if (lw < cutoffUtc) continue;
                candidates.Add((label, sub, lw));
            }
        }

        foreach (var c in candidates.OrderByDescending(x => x.LastWriteUtc).Take(12))
        {
            var reportPath = Path.Combine(c.Dir, "Report.wer");
            if (!File.Exists(reportPath)) continue;
            var folderName = Path.GetFileName(c.Dir);
            var parsed = ParseReportWerFile(reportPath, folderName, c.Label, c.LastWriteUtc, out bool shouldBundle);
            if (shouldBundle && SafeGetFileLength(reportPath) <= 256 * 1024)
            {
                var entryName = $"windows-events/wer/{SanitizeZipSegment(folderName)}-Report.wer";
                parsed = parsed with { BundledEntryName = entryName };
                filesToBundle.Add((entryName, reportPath));
            }
            list.Add(parsed);
        }
        return list;
    }

    internal static WerReportSummary ParseReportWerFile(
        string reportPath,
        string folderName,
        string sourceRoot,
        DateTime lastWriteUtc,
        out bool readable)
    {
        readable = false;
        string? eventType = null, appName = null, faultMod = null, excCode = null, reportId = null;
        try
        {
            // Report.wer is usually UTF-16 LE with BOM or UTF-8
            string content = File.ReadAllText(reportPath);
            readable = true;
            var kv = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var rawLine in content.Split(['\r', '\n'], StringSplitOptions.RemoveEmptyEntries))
            {
                int eq = rawLine.IndexOf('=');
                if (eq <= 0) continue;
                var k = rawLine[..eq].Trim();
                var v = rawLine[(eq + 1)..].Trim();
                if (!kv.ContainsKey(k)) kv[k] = v;
            }

            kv.TryGetValue("EventType", out eventType);
            kv.TryGetValue("AppName", out appName);
            kv.TryGetValue("ReportIdentifier", out reportId);

            // Map Sig[i].Name -> Sig[i].Value
            for (int i = 0; i < 12; i++)
            {
                if (!kv.TryGetValue($"Sig[{i}].Name", out var sigName)) continue;
                kv.TryGetValue($"Sig[{i}].Value", out var sigVal);
                if (string.IsNullOrWhiteSpace(sigVal)) continue;

                if (sigName.Contains("Fault Module Name", StringComparison.OrdinalIgnoreCase)
                    || sigName.Contains("错误模块名称", StringComparison.Ordinal))
                    faultMod ??= sigVal;
                else if (sigName.Contains("Exception Code", StringComparison.OrdinalIgnoreCase)
                    || sigName.Contains("异常代码", StringComparison.Ordinal))
                    excCode ??= NormalizeHexCode(sigVal);
                else if (sigName.Contains("Application Name", StringComparison.OrdinalIgnoreCase)
                    || sigName.Contains("应用程序名称", StringComparison.Ordinal))
                    appName ??= sigVal;
            }
        }
        catch { }

        return new WerReportSummary(
            FolderName: folderName,
            SourceRoot: sourceRoot,
            LastWriteUtc: lastWriteUtc.ToString("O", CultureInfo.InvariantCulture),
            EventType: eventType,
            AppName: appName,
            FaultModule: faultMod,
            ExceptionCode: excCode,
            ReportIdentifier: reportId,
            BundledEntryName: null);
    }

    private static List<CrashDumpInventoryEntry> CollectLocalCrashDumpsInventory(
        HashSet<string> matchExes,
        string? localCrashDumpsOverride)
    {
        var list = new List<CrashDumpInventoryEntry>();
        var dir = !string.IsNullOrWhiteSpace(localCrashDumpsOverride)
            ? localCrashDumpsOverride!
            : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CrashDumps");
        if (!Directory.Exists(dir)) return list;

        foreach (var file in SafeEnumerateTopFiles(dir).OrderByDescending(SafeGetLastWriteUtc))
        {
            var name = Path.GetFileName(file);
            if (!MatchesAnyGameExe(name, matchExes)) continue;
            list.Add(new CrashDumpInventoryEntry(
                FileName: name,
                SizeBytes: SafeGetFileLength(file),
                LastWriteUtc: SafeGetLastWriteUtc(file).ToString("O", CultureInfo.InvariantCulture)));
            if (list.Count >= 20) break;
        }
        return list;
    }

    private static List<UnityCrashFolderEntry> CollectUnityTempCrashes(
        string? tempFeimoOverride,
        List<(string EntryName, string SourcePath)> filesToBundle)
    {
        var list = new List<UnityCrashFolderEntry>();
        var feimoTemp = !string.IsNullOrWhiteSpace(tempFeimoOverride)
            ? tempFeimoOverride!
            : Path.Combine(Path.GetTempPath(), "feimo");
        if (!Directory.Exists(feimoTemp)) return list;

        int bundledLogs = 0;
        foreach (var prodDir in SafeEnumerateTopDirectories(feimoTemp))
        {
            var prodName = Path.GetFileName(prodDir);
            var crashesDir = Path.Combine(prodDir, "Crashes");
            if (!Directory.Exists(crashesDir)) continue;

            foreach (var crashSub in SafeEnumerateTopDirectories(crashesDir)
                .OrderByDescending(SafeGetDirLastWriteUtc)
                .Take(10))
            {
                var folderName = Path.GetFileName(crashSub);
                var files = SafeEnumerateTopFiles(crashSub)
                    .Select(f => $"{Path.GetFileName(f)} ({FormatBytes(SafeGetFileLength(f))})")
                    .ToArray();

                string? bundledEntry = null;
                var errorLog = Path.Combine(crashSub, "error.log");
                if (bundledLogs < 5 && File.Exists(errorLog) && SafeGetFileLength(errorLog) <= 512 * 1024)
                {
                    bundledEntry = $"windows-events/unity-crashes/{SanitizeZipSegment(prodName)}-{SanitizeZipSegment(folderName)}-error.log";
                    filesToBundle.Add((bundledEntry, errorLog));
                    bundledLogs++;
                }

                list.Add(new UnityCrashFolderEntry(
                    FolderName: folderName,
                    ProductName: prodName,
                    LastWriteUtc: SafeGetDirLastWriteUtc(crashSub).ToString("O", CultureInfo.InvariantCulture),
                    Files: files,
                    BundledErrorLogEntry: bundledEntry));
            }
        }
        return list;
    }

    private static DateTime SafeGetDirLastWriteUtc(string dir)
    {
        try { return Directory.GetLastWriteTimeUtc(dir); }
        catch { return DateTime.MinValue; }
    }

    // ============================== 运行中游戏进程、第三方注入模块与 Debug Shell ==============================

    internal static List<RunningGameProcessSnapshot> CollectRunningGameProcesses(string gameDirectory)
    {
        var list = new List<RunningGameProcessSnapshot>();
        var seenPids = new HashSet<int>();
        string normGameDir = "";
        try { if (!string.IsNullOrWhiteSpace(gameDirectory)) normGameDir = Path.GetFullPath(gameDirectory).TrimEnd('\\') + "\\"; } catch { }
        string winDir = Environment.GetFolderPath(Environment.SpecialFolder.Windows).TrimEnd('\\') + "\\";

        foreach (var procName in GameProcessNames)
        {
            Process[] procs;
            try { procs = Process.GetProcessesByName(procName); }
            catch { continue; }

            foreach (var p in procs)
            {
                using (p)
                {
                    if (!seenPids.Add(p.Id)) continue;
                    string? exePath = null;
                    string? startUtc = null;
                    long ws = 0, priv = 0;
                    int threads = 0;
                    string? title = null;
                    int totalModules = 0;
                    var thirdParty = new List<ProcessModuleInfo>();
                    string? modErr = null;

                    try { exePath = p.MainModule?.FileName; } catch { }
                    try { startUtc = p.StartTime.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture); } catch { }
                    try { ws = p.WorkingSet64; priv = p.PrivateMemorySize64; threads = p.Threads.Count; title = p.MainWindowTitle; } catch { }

                    try
                    {
                        foreach (ProcessModule m in p.Modules)
                        {
                            totalModules++;
                            var mPath = m.FileName ?? "";
                            if (mPath.Length == 0) continue;

                            // Skip standard Windows system modules and files inside the game directory itself
                            if (mPath.StartsWith(winDir + "System32\\", StringComparison.OrdinalIgnoreCase)
                                || mPath.StartsWith(winDir + "SysWOW64\\", StringComparison.OrdinalIgnoreCase)
                                || mPath.StartsWith(winDir + "WinSxS\\", StringComparison.OrdinalIgnoreCase))
                                continue;
                            if (normGameDir.Length > 0 && mPath.StartsWith(normGameDir, StringComparison.OrdinalIgnoreCase))
                                continue;

                            string? fVer = null, comp = null, prod = null;
                            try
                            {
                                var vi = m.FileVersionInfo;
                                fVer = vi.FileVersion?.Trim();
                                comp = vi.CompanyName?.Trim();
                                prod = vi.ProductName?.Trim();
                            }
                            catch { }

                            thirdParty.Add(new ProcessModuleInfo(
                                Name: m.ModuleName ?? Path.GetFileName(mPath),
                                Path: mPath,
                                FileVersion: string.IsNullOrWhiteSpace(fVer) ? null : fVer,
                                CompanyName: string.IsNullOrWhiteSpace(comp) ? null : comp,
                                ProductName: string.IsNullOrWhiteSpace(prod) ? null : prod,
                                SizeBytes: m.ModuleMemorySize));
                        }
                    }
                    catch (Exception ex)
                    {
                        modErr = ex.Message;
                    }

                    var liveShell = TryQueryLiveDebugShell(p.Id);
                    list.Add(new RunningGameProcessSnapshot(
                        Pid: p.Id,
                        ProcessName: p.ProcessName,
                        ExePath: exePath,
                        StartTimeUtc: startUtc,
                        WorkingSetBytes: ws,
                        PrivateMemoryBytes: priv,
                        ThreadCount: threads,
                        MainWindowTitle: string.IsNullOrWhiteSpace(title) ? null : title,
                        TotalModuleCount: totalModules,
                        ThirdPartyModules: thirdParty.OrderBy(m => m.Name, StringComparer.OrdinalIgnoreCase).Take(120).ToList(),
                        ModulesError: modErr,
                        LiveShell: liveShell));
                }
            }
        }
        return list;
    }

    private static LiveShellSnapshot TryQueryLiveDebugShell(int pid)
    {
        var pipeName = $"cesium-shell-{pid}";
        try
        {
            using var pipe = new NamedPipeClientStream(".", pipeName, PipeDirection.InOut, PipeOptions.None);
            pipe.Connect(200);
            pipe.ReadTimeout = 400;

            string? statusOut = SendDebugShellCommand(pipe, "status");
            string? modsOut = SendDebugShellCommand(pipe, "mods");
            return new LiveShellSnapshot(true, pipeName, statusOut, modsOut, null);
        }
        catch (TimeoutException)
        {
            return new LiveShellSnapshot(false, pipeName, null, null, null);
        }
        catch (FileNotFoundException)
        {
            return new LiveShellSnapshot(false, pipeName, null, null, null);
        }
        catch (Exception ex)
        {
            return new LiveShellSnapshot(false, pipeName, null, null, ex.Message);
        }
    }

    private static string? SendDebugShellCommand(NamedPipeClientStream pipe, string command)
    {
        try
        {
            var req = Encoding.UTF8.GetBytes(command + "\n");
            pipe.Write(req, 0, req.Length);
            pipe.Flush();

            var sb = new StringBuilder();
            var buf = new byte[4096];
            var sw = Stopwatch.StartNew();
            while (sw.ElapsedMilliseconds < 400)
            {
                if (!pipe.IsConnected) break;
                var readTask = pipe.ReadAsync(buf, 0, buf.Length);
                if (!readTask.Wait(150)) break;
                int n = readTask.Result;
                if (n <= 0) break;
                sb.Append(Encoding.UTF8.GetString(buf, 0, n));
                if (sb.Length > 32 * 1024) break;
            }
            var text = sb.ToString().Trim();
            return text.Length > 0 ? text : null;
        }
        catch
        {
            return null;
        }
    }

    // ============================== 原生 Flight Recorder 二进制解码 ==============================

    internal static FlightRecorderDecodeResult? TryDecodeFlightRecorderFile(string filePath)
    {
        try
        {
            using var fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var br = new BinaryReader(fs, Encoding.UTF8, leaveOpen: false);
            if (fs.Length < 32) return null;

            var magic = br.ReadBytes(4);
            if (magic.Length != 4 || magic[0] != (byte)'C' || magic[1] != (byte)'S' || magic[2] != (byte)'F' || magic[3] != (byte)'L')
                return null;

            uint version = br.ReadUInt32();
            uint recordSize = br.ReadUInt32();
            uint recordCount = br.ReadUInt32();
            uint pid = br.ReadUInt32();
            _ = br.ReadUInt32(); // reserved
            ulong dumpedUnixMs = br.ReadUInt64();

            if (version != 1 || recordSize != 128) return null;

            var sb = new StringBuilder();
            int decoded = 0;
            for (uint i = 0; i < recordCount; i++)
            {
                if (fs.Position + 128 > fs.Length) break;
                ulong seq = br.ReadUInt64();
                ulong tsUnixMs = br.ReadUInt64();
                uint tid = br.ReadUInt32();
                ushort cat = br.ReadUInt16();
                ushort lvl = br.ReadUInt16();
                ulong arg0 = br.ReadUInt64();
                ulong arg1 = br.ReadUInt64();
                var tagBytes = br.ReadBytes(24);
                var msgBytes = br.ReadBytes(64);

                string tag = ReadNullTerminatedUtf8(tagBytes);
                string msg = ReadNullTerminatedUtf8(msgBytes);
                string utc = tsUnixMs > 0
                    ? DateTimeOffset.FromUnixTimeMilliseconds((long)tsUnixMs).UtcDateTime.ToString("O", CultureInfo.InvariantCulture)
                    : "";

                var obj = new
                {
                    seq,
                    utc,
                    tid,
                    category = FlightCategoryName(cat),
                    level = FlightLevelName(lvl),
                    tag,
                    msg,
                    arg0 = arg0 != 0 ? $"0x{arg0:X}" : null,
                    arg1 = arg1 != 0 ? $"0x{arg1:X}" : null
                };
                sb.AppendLine(JsonSerializer.Serialize(obj, FlightJsonlOptions));
                decoded++;
            }

            var srcName = Path.GetFileName(filePath);
            var outEntry = "flight-recorder/" + Path.GetFileNameWithoutExtension(srcName) + ".jsonl";
            var dumpedUtc = dumpedUnixMs > 0
                ? DateTimeOffset.FromUnixTimeMilliseconds((long)dumpedUnixMs).UtcDateTime.ToString("O", CultureInfo.InvariantCulture)
                : null;

            return new FlightRecorderDecodeResult(srcName, outEntry, (int)version, pid, dumpedUtc, decoded, sb.ToString());
        }
        catch
        {
            return null;
        }
    }

    private static readonly JsonSerializerOptions FlightJsonlOptions = new()
    {
        WriteIndented = false,
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull
    };

    private static string ReadNullTerminatedUtf8(byte[] bytes)
    {
        int len = Array.IndexOf(bytes, (byte)0);
        if (len < 0) len = bytes.Length;
        return len == 0 ? "" : Encoding.UTF8.GetString(bytes, 0, len);
    }

    private static string FlightCategoryName(ushort cat) => cat switch
    {
        1 => "Lifecycle",
        2 => "Boot",
        3 => "Mod",
        4 => "Watchdog",
        5 => "Crash",
        6 => "Hook",
        7 => "Asset",
        8 => "Shell",
        _ => $"Unknown({cat})"
    };

    private static string FlightLevelName(ushort lvl) => lvl switch
    {
        0 => "Info",
        1 => "Warn",
        2 => "Error",
        3 => "Fatal",
        _ => $"Unknown({lvl})"
    };
}
