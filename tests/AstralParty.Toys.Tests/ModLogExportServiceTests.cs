using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.Json;
using AstralParty.Toys.Services.Modding;
using Xunit;

namespace AstralParty.Toys.Tests;

public sealed class ModLogExportServiceTests
{
    [Fact]
    public void Export_RecentAndToday_CapturesStallDetectorAndMultiInstanceProfileLogs()
    {
        string root = Path.Combine(Path.GetTempPath(), "toys-log-export-" + Guid.NewGuid().ToString("N"));
        string gameDir = Path.Combine(root, "game");
        string logsDir = Path.Combine(gameDir, ModManager.LoaderFolderName, ModManager.LogsFolderName);
        string outDir = Path.Combine(root, "out");
        Directory.CreateDirectory(logsDir);
        Directory.CreateDirectory(outDir);

        try
        {
            var now = new DateTime(2026, 12, 7, 14, 30, 0);

            // 旧会话（前一天）
            WriteLog(logsDir, "cesium-loader-20261206-100000-1001.log", now.AddDays(-1));
            WriteLog(logsDir, "activity-mod-20261206-100000-1001.log", now.AddDays(-1));
            WriteLog(logsDir, "stall-detector-20261206-100000-1001.log", now.AddDays(-1));

            // 当天主窗口 1P
            WriteLog(logsDir, "cesium-loader-20261207-135426-107260.log", now.AddMinutes(-10));
            WriteLog(logsDir, "activity-mod-20261207-135426-107260.log", now.AddMinutes(-10));
            WriteLog(logsDir, "stall-detector-20261207-135426-107260.log", now.AddMinutes(-10));

            // 当天多开子窗口 P2（带 -P2 后缀）
            WriteLog(logsDir, "cesium-loader-20261207-135508-27788-P2.log", now.AddMinutes(-5));
            WriteLog(logsDir, "activity-mod-20261207-135508-27788-P2.log", now.AddMinutes(-5));
            WriteLog(logsDir, "stall-detector-20261207-135508-27788-P2.log", now.AddMinutes(-5));

            // 验证 Preview 的 Recent(1) / Recent(3) / Today 会话归组
            var preview = ModLogExportService.Inspect(
                gameDirectory: gameDir,
                localLowOverride: Path.Combine(root, "locallow"),
                toysLogsDirectory: Path.Combine(root, "toyslogs"),
                desktopDirectory: outDir,
                nowOverride: now);

            Assert.Equal(3, preview.TotalSessions);
            Assert.Equal(2, preview.TodaySessions);
            Assert.Equal(3, preview.RecentFileCounts[1]); // 最新会话 = P2（3 个文件）
            Assert.Equal(9, preview.RecentFileCounts[3]); // 3 个会话合计 9 个文件

            // 验证 Recent(2) 导出包同时包含 1P 和 P2 的 stall-detector 日志，且不含昨天旧日志
            string zipPath = Path.Combine(outDir, "recent2.zip");
            var exported = ModLogExportService.ExportToZip(
                gameDirectory: gameDir,
                outputZipPath: zipPath,
                options: new ModLogExportOptions(
                    Scope: ModLogExportScope.Recent,
                    RecentCount: 2,
                    IncludePlayerLog: false,
                    IncludeCrashDumps: false,
                    IncludeToysLogs: false,
                    CrashDumpScope: CrashDumpExportScope.FollowLogs),
                localLowOverride: Path.Combine(root, "locallow"),
                toysLogsDirectory: Path.Combine(root, "toyslogs"),
                nowOverride: now);

            Assert.True(File.Exists(exported.ZipPath));
            using var archive = ZipFile.OpenRead(exported.ZipPath);
            var entries = archive.Entries.Select(e => e.FullName).ToHashSet(StringComparer.OrdinalIgnoreCase);

            Assert.Contains("loader-logs/stall-detector-20261207-135426-107260.log", entries);
            Assert.Contains("loader-logs/stall-detector-20261207-135508-27788-P2.log", entries);
            Assert.Contains("loader-logs/cesium-loader-20261207-135508-27788-P2.log", entries);
            Assert.DoesNotContain("loader-logs/stall-detector-20261206-100000-1001.log", entries);
        }
        finally
        {
            if (Directory.Exists(root)) Directory.Delete(root, true);
        }
    }

    [Fact]
    public void Export_CollectsEnabledAndDisabledModConfigs_RedactsSecrets_AndWritesExtendedDiagnostics()
    {
        string root = Path.Combine(Path.GetTempPath(), "toys-log-export-diag-" + Guid.NewGuid().ToString("N"));
        string gameDir = Path.Combine(root, "game");
        string loaderDir = Path.Combine(gameDir, ModManager.LoaderFolderName);
        string logsDir = Path.Combine(loaderDir, ModManager.LogsFolderName);
        string crashDir = Path.Combine(loaderDir, "crash");
        string sdkDir = Path.Combine(loaderDir, ModManager.SdkFolderName);
        string localLowDir = Path.Combine(root, "locallow");
        string unityDir = Path.Combine(localLowDir, "feimo", "AstralParty_CN");
        string outDir = Path.Combine(root, "out");

        Directory.CreateDirectory(logsDir);
        Directory.CreateDirectory(crashDir);
        Directory.CreateDirectory(sdkDir);
        Directory.CreateDirectory(Path.Combine(unityDir, "com.unity.addressables", "AssetBundles", "bundle-a"));
        Directory.CreateDirectory(Path.Combine(gameDir, "AstralParty_CN_Data", "StreamingAssets", "aa"));
        Directory.CreateDirectory(Path.Combine(gameDir, "AstralParty_CN_Data", "com.unity.addressables", "AssetBundles", "bundle-1"));
        Directory.CreateDirectory(outDir);

        try
        {
            var now = new DateTime(2026, 12, 12, 14, 30, 0);

            // 游戏基础文件与 app.info + 可疑冲突 DLL
            File.WriteAllText(Path.Combine(gameDir, "GameAssembly.dll"), "fake-ga");
            File.WriteAllText(Path.Combine(gameDir, "winhttp.dll"), "third-party-hook");
            File.WriteAllText(Path.Combine(gameDir, "AstralParty_CN_Data", "app.info"), "feimo\nAstralParty_CN\n");
            File.WriteAllText(
                Path.Combine(gameDir, "AstralParty_CN_Data", "StreamingAssets", "aa", "settings.json"),
                """{"m_SettingsHash":"abc123","m_DisableCatalogUpdateOnStart":true,"m_AddressablesVersion":"1.22.3"}""");
            File.WriteAllText(
                Path.Combine(gameDir, "AstralParty_CN_Data", "StreamingAssets", "aa", "catalog.bundle"),
                "bundle-bytes");

            // LocalLow Player.log + Addressables catalog
            File.WriteAllText(Path.Combine(unityDir, "Player.log"), "sample unity log");
            File.WriteAllText(Path.Combine(unityDir, "com.unity.addressables", "catalog_3.3.0.hash"), "da93323b5a2cf417691dc1d739424c6a");
            File.WriteAllText(Path.Combine(unityDir, "com.unity.addressables", "catalog_3.3.0.json"), "{}");

            // 加载器日志、SDK、崩溃报告与配置文件
            WriteLog(logsDir, "cesium-loader-20261212-142000-4200.log", now.AddMinutes(-5));
            File.WriteAllText(Path.Combine(sdkDir, "CesiumLoader.SDK.dll"), "fake-sdk");
            File.WriteAllText(Path.Combine(crashDir, "20261212-142000-4200.txt"),
                "===== CesiumLoader crash report =====\ntime      : 2026-12-12 14:20:02\nexception : 0xC0000005\naddress   : 00007FF900001234\ndetail    : read to 0x135\n");
            File.WriteAllBytes(Path.Combine(crashDir, "20261212-142000-4200.dmp"), []);

            File.WriteAllText(Path.Combine(loaderDir, "doorstop_config.json"), """{"enabled":true,"hybridclrTimeoutSec":60}""");
            File.WriteAllText(Path.Combine(loaderDir, "boot-overlay.json"), """{"enabled":false}""");
            File.WriteAllText(Path.Combine(loaderDir, "cesium-loader.json"), """{"version":"4.3.0"}""");
            Directory.CreateDirectory(Path.Combine(loaderDir, "update"));
            File.WriteAllText(Path.Combine(loaderDir, "update", "state.json"), """{"latest":"4.3.0"}""");

            // 启用模组（含敏感字段 + 快捷键字段 + 绝不能打包的 account.json）
            string enabledModDir = Path.Combine(loaderDir, "mods", "SpeedHackMod");
            Directory.CreateDirectory(enabledModDir);
            File.WriteAllText(Path.Combine(enabledModDir, "SpeedHackMod.dll"), "dll");
            File.WriteAllText(Path.Combine(enabledModDir, "config.json"),
                """
                {
                  "enabled": true,
                  "toggleKey": "Delete",
                  "speedUpKey": "Equals",
                  "apiKey": "super-secret-api-key",
                  "watchCode": "ROOM-SECRET-999",
                  "sid": "jwt-token-value",
                  "emptyToken": ""
                }
                """);
            File.WriteAllText(Path.Combine(enabledModDir, "account.json"), """{"password":"must-never-be-exported"}""");

            // 停用模组 + 与启用目录冲突的同名目录 + 缺 DLL 目录
            string disabledModDir = Path.Combine(loaderDir, "disabled_mods", "TurnClockMod");
            Directory.CreateDirectory(disabledModDir);
            File.WriteAllText(Path.Combine(disabledModDir, "TurnClockMod.dll"), "dll");
            File.WriteAllText(Path.Combine(disabledModDir, "config.json"),
                """{"enabled":false,"adminKey":"secret-admin","key":"F8"}""");

            Directory.CreateDirectory(Path.Combine(loaderDir, "disabled_mods", "SpeedHackMod"));
            Directory.CreateDirectory(Path.Combine(loaderDir, "mods", "BrokenEmptyMod"));

            // ContentPatcher 内容包与旧皮肤目录
            string cpDir = Path.Combine(loaderDir, "content-packs", "my-pack");
            Directory.CreateDirectory(cpDir);
            File.WriteAllText(Path.Combine(cpDir, "manifest.json"), """{"Name":"My Pack","Version":"1.2.0","Author":"Tester"}""");
            File.WriteAllText(Path.Combine(cpDir, "content.json"), """{"Changes":[{"Action":"Load"},{"Action":"Load"}]}""");
            Directory.CreateDirectory(Path.Combine(loaderDir, "skins", "legacy_cards"));

            string zipPath = Path.Combine(outDir, "diag.zip");
            var exported = ModLogExportService.ExportToZip(
                gameDirectory: gameDir,
                outputZipPath: zipPath,
                options: new ModLogExportOptions(
                    Scope: ModLogExportScope.Today,
                    RecentCount: 3,
                    IncludePlayerLog: true,
                    IncludeCrashDumps: false,
                    IncludeToysLogs: false),
                localLowOverride: localLowDir,
                toysLogsDirectory: Path.Combine(root, "toyslogs"),
                nowOverride: now);

            Assert.Equal(6, exported.ConfigFiles);
            using var archive = ZipFile.OpenRead(exported.ZipPath);
            var entries = archive.Entries.Select(e => e.FullName).ToHashSet(StringComparer.OrdinalIgnoreCase);

            // 验证加载器配置与启用/停用模组 config.json 均已打包，且未打包 account.json
            Assert.Contains("configs/doorstop_config.json", entries);
            Assert.Contains("configs/boot-overlay.json", entries);
            Assert.Contains("configs/cesium-loader.json", entries);
            Assert.Contains("configs/update-state.json", entries);
            Assert.Contains("configs/mods/SpeedHackMod/config.json", entries);
            Assert.Contains("configs/disabled_mods/TurnClockMod/config.json", entries);
            Assert.DoesNotContain(entries, e => e.Contains("account.json", StringComparison.OrdinalIgnoreCase));

            // 验证敏感字段脱敏且未误伤快捷键字段
            string enabledCfg = ReadEntryText(archive, "configs/mods/SpeedHackMod/config.json");
            Assert.Contains("\"toggleKey\": \"Delete\"", enabledCfg);
            Assert.Contains("\"speedUpKey\": \"Equals\"", enabledCfg);
            Assert.Contains("\"apiKey\": \"***REDACTED***\"", enabledCfg);
            Assert.Contains("\"watchCode\": \"***REDACTED***\"", enabledCfg);
            Assert.Contains("\"sid\": \"***REDACTED***\"", enabledCfg);
            Assert.Contains("\"emptyToken\": \"\"", enabledCfg);
            Assert.DoesNotContain("super-secret-api-key", enabledCfg);
            Assert.DoesNotContain("ROOM-SECRET-999", enabledCfg);

            string disabledCfg = ReadEntryText(archive, "configs/disabled_mods/TurnClockMod/config.json");
            Assert.Contains("\"key\":\"F8\"", disabledCfg);
            Assert.Contains("\"adminKey\":\"***REDACTED***\"", disabledCfg);
            Assert.DoesNotContain("secret-admin", disabledCfg);

            // 验证 export-info.txt 包含全部新增诊断章节
            string manifest = ReadEntryText(archive, "export-info.txt");
            Assert.Contains("GameAssembly.dll: present", manifest);
            Assert.Contains("[Addressables & HotUpdate]", manifest);
            Assert.Contains("da93323b5a2cf417691dc1d739424c6a", manifest);
            Assert.Contains("disableUpdateOnStart=True", manifest);
            Assert.Contains("[Network & Proxy]", manifest);
            Assert.Contains("[Environment & Integrity]", manifest);
            Assert.Contains("OtherRootHookFiles: winhttp.dll", manifest);
            Assert.Contains("[Compatibility Flags (AppCompatFlags\\Layers)]", manifest);
            Assert.Contains("CesiumLoader.SDK.dll", manifest);
            Assert.Contains("sha256=", manifest);
            Assert.Contains("[Mod Directory Integrity]", manifest);
            Assert.Contains("DuplicateInBothDirs: SpeedHackMod", manifest);
            Assert.Contains("DirsWithoutDll: mods/BrokenEmptyMod, disabled_mods/SpeedHackMod", manifest);
            Assert.Contains("[ContentPatcher & Skins]", manifest);
            Assert.Contains("my-pack \"My Pack\" v1.2.0 by Tester (2 changes)", manifest);
            Assert.Contains("Legacy skins/ (1 dirs): legacy_cards", manifest);
            Assert.Contains("[Bundled Config Files (6)]", manifest);
            Assert.Contains("[EMPTY]", manifest);
            Assert.Contains("LatestCrashDigest (20261212-142000-4200.txt):", manifest);
        }
        finally
        {
            if (Directory.Exists(root)) Directory.Delete(root, true);
        }
    }

    [Fact]
    public void CompatibilityFlags_ParsesAllTabOptions_AndMatchesLaunchersAndGame()
    {
        // 验证整个「兼容性」页 + 「更改高 DPI 设置」子弹窗的全部标志解析
        string parsedAll = ModLogExportService.DescribeCompatibilityFlags(
            "~ WIN7RTM 16BITCOLOR 640X480 DISABLEDXMAXIMIZEDWINDOWEDMODE RUNASADMIN REGISTERAPPRESTART PERPROCESSSYSTEMDPIFORCEON GDIDPISCALING DPIUNAWARE CUSTOMFLAG");
        Assert.Contains("CompatMode=Windows 7", parsedAll);
        Assert.Contains("ReducedColor=16-bit(65536)", parsedAll);
        Assert.Contains("Resolution640x480=On", parsedAll);
        Assert.Contains("DisableFullscreenOptimizations=On", parsedAll);
        Assert.Contains("RunAsAdministrator=On", parsedAll);
        Assert.Contains("RegisterForRestart=On", parsedAll);
        Assert.Contains("ProgramDpi=UseOnOpen", parsedAll);
        Assert.Contains("HighDpiOverride=System(Enhanced)", parsedAll);
        Assert.Contains("Other=CUSTOMFLAG", parsedAll);

        Assert.Equal("HighDpiOverride=Application, ProgramDpi=UseOnSignIn",
            ModLogExportService.DescribeCompatibilityFlags("HIGHDPIAWARE PERPROCESSSYSTEMDPIFORCEOFF"));
        Assert.Equal("CompatMode=Windows 8, ReducedColor=8-bit(256), HighDpiOverride=System",
            ModLogExportService.DescribeCompatibilityFlags("~ WIN8RTM 256COLOR DPIUNAWARE"));

        // 验证命令行/DisplayIcon 路径提取
        Assert.Equal(@"C:\Program Files (x86)\TapTap\TapTap.exe",
            ModLogExportService.ExtractExeFromCommandLine("\"C:\\Program Files (x86)\\TapTap\\TapTap.exe\" \"%1\""));
        Assert.Equal(@"D:\WeGame\wegame.exe",
            ModLogExportService.ExtractExeFromCommandLine(@"D:\WeGame\wegame.exe,0"));
        Assert.Equal(@"D:\Bilibili\BiliGameCenter.exe",
            ModLogExportService.ExtractExeFromCommandLine(@"D:\Bilibili\BiliGameCenter.exe --url %1"));

        // 验证目标列表（斜杠归一）与 HKCU/HKLM 输出，以及兜底扫描 Bilibili / WeGame / TapTap
        string gamePath = ModLogExportService.NormalizeCompatPath(@"D:\Games\AstralParty\吉星派对.exe");
        string steamPath = ModLogExportService.NormalizeCompatPath(@"C:\Program Files (x86)\Steam\steam.exe");
        string wegamePath = ModLogExportService.NormalizeCompatPath(@"D:\WeGame\wegame.exe");
        string biliExtraPath = ModLogExportService.NormalizeCompatPath(@"E:\Bilibili\BiliGameCenter.exe");

        var layers = new System.Collections.Generic.Dictionary<string, ModLogExportService.CompatLayerRecord>(StringComparer.OrdinalIgnoreCase)
        {
            [gamePath] = new(gamePath, "~ DISABLEDXMAXIMIZEDWINDOWEDMODE HIGHDPIAWARE", "~ RUNASADMIN"),
            [steamPath] = new(steamPath, "~ RUNASADMIN", null),
            [biliExtraPath] = new(biliExtraPath, "~ WIN8RTM", null),
            [@"C:\Windows\notepad.exe"] = new(@"C:\Windows\notepad.exe", "~ RUNASADMIN", null),
        };

        var targets = new (string Label, string ExePath)[]
        {
            ("Game", @"D:/Games/AstralParty/吉星派对.exe"),
            ("Steam", @"c:/program files (x86)/steam/steam.exe"),
            ("WeGame", wegamePath),
        };

        var sb = new System.Text.StringBuilder();
        ModLogExportService.AppendCompatibilityFlagsSectionCore(sb, targets, layers);
        string text = sb.ToString();

        Assert.Contains($"Game: {gamePath}", text);
        Assert.Contains("HKCU (CurrentUser): raw=\"~ DISABLEDXMAXIMIZEDWINDOWEDMODE HIGHDPIAWARE\" | parsed=[DisableFullscreenOptimizations=On, HighDpiOverride=Application]", text);
        Assert.Contains("HKLM (AllUsers): raw=\"~ RUNASADMIN\" | parsed=[RunAsAdministrator=On]", text);
        Assert.Contains($"Steam: {steamPath}", text);
        Assert.Contains("HKCU (CurrentUser): raw=\"~ RUNASADMIN\" | parsed=[RunAsAdministrator=On]", text);
        Assert.Contains($"WeGame: {wegamePath} -> (default / none)", text);
        Assert.Contains("MatchedLayerEntries (other paths):", text);
        Assert.Contains(biliExtraPath, text);
        Assert.DoesNotContain("notepad.exe", text);
    }

    [Fact]
    public void Export_GeneratesStructuredDiagnosticsJson_AgentsMd_FlightRecorderJsonl_AndWerReports()
    {
        string root = Path.Combine(Path.GetTempPath(), "toys-log-export-struct-" + Guid.NewGuid().ToString("N"));
        string gameDir = Path.Combine(root, "game");
        string loaderDir = Path.Combine(gameDir, ModManager.LoaderFolderName);
        string logsDir = Path.Combine(loaderDir, ModManager.LogsFolderName);
        string crashDir = Path.Combine(loaderDir, "crash");
        string werRoot = Path.Combine(root, "wer");
        string outDir = Path.Combine(root, "out");
        Directory.CreateDirectory(logsDir);
        Directory.CreateDirectory(crashDir);
        Directory.CreateDirectory(outDir);

        try
        {
            var now = new DateTime(2026, 12, 14, 20, 30, 0);
            WriteLog(logsDir, "cesium-loader-20261214-202500-9001.log", now.AddMinutes(-2));

            // Structured .crash.json + binary flight recorder CSFL v1 file
            File.WriteAllText(Path.Combine(crashDir, "20261214-202500-9001.crash.json"),
                """{"schemaVersion":1,"kind":"crash","exceptionCode":"0xC00000FD","exceptionName":"EXCEPTION_STACK_OVERFLOW","dumpStatus":"ok"}""");
            WriteSampleFlightBin(Path.Combine(crashDir, "flight-20261214-202500-9001.bin"), pid: 9001);

            // Real managed DLL copied as a mod to verify PE / AssemblyReference inspection
            string sampleModDir = Path.Combine(loaderDir, "mods", "SampleRealMod");
            Directory.CreateDirectory(sampleModDir);
            string realDll = typeof(ModLogExportService).Assembly.Location;
            if (File.Exists(realDll))
                File.Copy(realDll, Path.Combine(sampleModDir, "SampleRealMod.dll"));

            // Synthetic WER ReportArchive entry matching AstralParty_CN.exe
            string werCrashDir = Path.Combine(werRoot, "AppCrash_AstralParty_CN.exe_abc123");
            Directory.CreateDirectory(werCrashDir);
            File.WriteAllText(Path.Combine(werCrashDir, "Report.wer"),
                "Version=1\r\nEventType=APPCRASH\r\nAppName=AstralParty_CN.exe\r\nReportIdentifier=11111111-2222-3333-4444-555555555555\r\nSig[0].Name=Application Name\r\nSig[0].Value=AstralParty_CN.exe\r\nSig[3].Name=Fault Module Name\r\nSig[3].Value=GameAssembly.dll\r\nSig[6].Name=Exception Code\r\nSig[6].Value=c00000fd\r\n");

            string zipPath = Path.Combine(outDir, "structured.zip");
            var exported = ModLogExportService.ExportToZip(
                gameDirectory: gameDir,
                outputZipPath: zipPath,
                options: new ModLogExportOptions(
                    Scope: ModLogExportScope.Today,
                    RecentCount: 3,
                    IncludePlayerLog: false,
                    IncludeCrashDumps: false,
                    IncludeToysLogs: false,
                    IncludeSystemHardware: true,
                    IncludeGameAndHotUpdate: true,
                    IncludeModDetailsAndConfigs: true,
                    IncludeWindowsCrashEvents: true,
                    IncludeProcessModules: false),
                localLowOverride: Path.Combine(root, "locallow"),
                toysLogsDirectory: Path.Combine(root, "toyslogs"),
                nowOverride: now,
                werRootOverride: werRoot,
                localCrashDumpsOverride: Path.Combine(root, "crashdumps"),
                tempFeimoOverride: Path.Combine(root, "tempfeimo"),
                queryLiveEventLog: false);

            Assert.Equal(1, exported.CrashJsonFiles);
            Assert.Equal(1, exported.FlightRecorderFiles);
            Assert.Equal(1, exported.WindowsEventFiles);

            using var archive = ZipFile.OpenRead(exported.ZipPath);
            var entries = archive.Entries.Select(e => e.FullName).ToHashSet(StringComparer.OrdinalIgnoreCase);

            Assert.Contains("diagnostics.json", entries);
            Assert.Contains("AGENTS.md", entries);
            Assert.Contains("export-info.txt", entries);
            Assert.Contains("crash-reports/20261214-202500-9001.crash.json", entries);
            Assert.Contains("flight-recorder/flight-20261214-202500-9001.jsonl", entries);
            Assert.Contains("windows-events/wer/AppCrash_AstralParty_CN.exe_abc123-Report.wer", entries);

            // Validate diagnostics.json structure
            using var diagDoc = JsonDocument.Parse(ReadEntryText(archive, "diagnostics.json"));
            var diagRoot = diagDoc.RootElement;
            Assert.Equal(ModLogExportService.DiagnosticsSchemaVersion, diagRoot.GetProperty("schemaVersion").GetInt32());
            Assert.True(diagRoot.GetProperty("systemHardware").GetProperty("included").GetBoolean());
            Assert.True(diagRoot.GetProperty("gameClient").GetProperty("included").GetBoolean());
            Assert.True(diagRoot.GetProperty("mods").GetProperty("included").GetBoolean());
            Assert.True(diagRoot.GetProperty("windowsCrashEvents").GetProperty("included").GetBoolean());
            Assert.False(diagRoot.GetProperty("runningProcesses").GetProperty("included").GetBoolean());

            var werArr = diagRoot.GetProperty("windowsCrashEvents").GetProperty("werReports");
            Assert.Equal(1, werArr.GetArrayLength());
            Assert.Equal("GameAssembly.dll", werArr[0].GetProperty("faultModule").GetString());
            Assert.Equal("0xc00000fd", werArr[0].GetProperty("exceptionCode").GetString());

            // Validate flight-recorder JSONL decoding
            string jsonl = ReadEntryText(archive, "flight-recorder/flight-20261214-202500-9001.jsonl");
            Assert.Contains("\"tag\":\"veh_fatal\"", jsonl);
            Assert.Contains("\"category\":\"Crash\"", jsonl);
            Assert.Contains("\"level\":\"Fatal\"", jsonl);
            Assert.Contains("\"arg0\":\"0xC00000FD\"", jsonl);

            // Validate root AGENTS.md is in Chinese and contains repository URLs and Forge API endpoints
            string agents = ReadEntryText(archive, "AGENTS.md");
            Assert.Contains("吉星派对（Astral Party）诊断日志包分析指南", agents);
            Assert.Contains("https://github.com/higashitaniyume/CesiumLoader", agents);
            Assert.Contains("https://github.com/higashitaniyume/AstralParty.Toys", agents);
            Assert.Contains("https://forge.hiynet.com/api/mod-catalog", agents);
            Assert.Contains("https://forge.hiynet.com/api/mods/<modId>/download?version=<version>", agents);
            Assert.Contains("diagnostics.json", agents);
        }
        finally
        {
            if (Directory.Exists(root)) Directory.Delete(root, true);
        }
    }

    [Fact]
    public void Export_RespectsUncheckedDiagnosticCategories_OmitsHardwareConfigsAndEvents()
    {
        string root = Path.Combine(Path.GetTempPath(), "toys-log-export-optout-" + Guid.NewGuid().ToString("N"));
        string gameDir = Path.Combine(root, "game");
        string loaderDir = Path.Combine(gameDir, ModManager.LoaderFolderName);
        string logsDir = Path.Combine(loaderDir, ModManager.LogsFolderName);
        string outDir = Path.Combine(root, "out");
        Directory.CreateDirectory(logsDir);
        Directory.CreateDirectory(outDir);

        try
        {
            var now = new DateTime(2026, 12, 14, 20, 40, 0);
            WriteLog(logsDir, "cesium-loader-20261214-203500-9002.log", now.AddMinutes(-1));
            File.WriteAllText(Path.Combine(loaderDir, "doorstop_config.json"), """{"enabled":true}""");

            string zipPath = Path.Combine(outDir, "minimal.zip");
            var exported = ModLogExportService.ExportToZip(
                gameDirectory: gameDir,
                outputZipPath: zipPath,
                options: new ModLogExportOptions(
                    Scope: ModLogExportScope.Today,
                    RecentCount: 3,
                    IncludePlayerLog: false,
                    IncludeCrashDumps: false,
                    IncludeToysLogs: false,
                    IncludeSystemHardware: false,
                    IncludeGameAndHotUpdate: false,
                    IncludeModDetailsAndConfigs: false,
                    IncludeWindowsCrashEvents: false,
                    IncludeProcessModules: false),
                localLowOverride: Path.Combine(root, "locallow"),
                toysLogsDirectory: Path.Combine(root, "toyslogs"),
                nowOverride: now,
                queryLiveEventLog: false);

            Assert.Equal(0, exported.ConfigFiles);
            Assert.Equal(0, exported.WindowsEventFiles);

            using var archive = ZipFile.OpenRead(exported.ZipPath);
            var entries = archive.Entries.Select(e => e.FullName).ToHashSet(StringComparer.OrdinalIgnoreCase);

            Assert.DoesNotContain(entries, e => e.StartsWith("configs/", StringComparison.OrdinalIgnoreCase));
            Assert.DoesNotContain(entries, e => e.StartsWith("windows-events/", StringComparison.OrdinalIgnoreCase));

            using var diagDoc = JsonDocument.Parse(ReadEntryText(archive, "diagnostics.json"));
            var r = diagDoc.RootElement;
            Assert.False(r.GetProperty("systemHardware").GetProperty("included").GetBoolean());
            Assert.False(r.GetProperty("gameClient").GetProperty("included").GetBoolean());
            Assert.False(r.GetProperty("mods").GetProperty("included").GetBoolean());
            Assert.False(r.GetProperty("windowsCrashEvents").GetProperty("included").GetBoolean());
            Assert.False(r.GetProperty("runningProcesses").GetProperty("included").GetBoolean());

            string manifest = ReadEntryText(archive, "export-info.txt");
            Assert.DoesNotContain("[System & Hardware]", manifest);
            Assert.DoesNotContain("[Game Client]", manifest);
            Assert.DoesNotContain("[Mod Directory Integrity]", manifest);
            Assert.DoesNotContain("[Windows Crash Events", manifest);
        }
        finally
        {
            if (Directory.Exists(root)) Directory.Delete(root, true);
        }
    }

    [Fact]
    public void ParseWindowsEventXml_ExtractsEvent1000Fields()
    {
        const string xml = """
            <Event xmlns="http://schemas.microsoft.com/win/2004/08/events/event">
              <System>
                <Provider Name="Application Error" />
                <EventID>1000</EventID>
                <Level>2</Level>
                <TimeCreated SystemTime="2026-12-14T11:45:00.1234567Z" />
                <EventRecordID>4242</EventRecordID>
              </System>
              <EventData>
                <Data Name="AppName">AstralParty_CN.exe</Data>
                <Data Name="AppVersion">2022.3.62.1234</Data>
                <Data Name="AppTimeStamp">67001122</Data>
                <Data Name="ModuleName">GameAssembly.dll</Data>
                <Data Name="ModuleVersion">0.0.0.0</Data>
                <Data Name="ModuleTimeStamp">67001123</Data>
                <Data Name="ExceptionCode">c00000fd</Data>
                <Data Name="Offset">0000000000123456</Data>
                <Data Name="ProcessId">0x1a2b</Data>
              </EventData>
            </Event>
            """;

        var parsed = ModLogExportService.ParseWindowsEventXml(xml);
        Assert.NotNull(parsed);
        Assert.Equal(1000, parsed!.EventId);
        Assert.Equal("AstralParty_CN.exe", parsed.ApplicationName);
        Assert.Equal("GameAssembly.dll", parsed.FaultingModule);
        Assert.Equal("0xc00000fd", parsed.ExceptionCode);
        Assert.Equal("0x0000000000123456", parsed.FaultOffset);
    }

    private static void WriteSampleFlightBin(string path, uint pid)
    {
        using var fs = File.Create(path);
        using var bw = new BinaryWriter(fs, Encoding.UTF8);
        // 32-byte header
        bw.Write(Encoding.ASCII.GetBytes("CSFL"));
        bw.Write(1u);            // version
        bw.Write(128u);          // record_size
        bw.Write(1u);            // record_count
        bw.Write(pid);           // pid
        bw.Write(0u);            // reserved
        bw.Write(1765715100000UL); // dumped_unix_ms

        // 128-byte record
        bw.Write(1UL);           // seq
        bw.Write(1765715099000UL); // timestamp_unix_ms
        bw.Write(1001u);         // tid
        bw.Write((ushort)5);     // Crash
        bw.Write((ushort)3);     // Fatal
        bw.Write(0xC00000FDUL);  // arg0
        bw.Write(0x7FF0001234UL); // arg1
        var tag = new byte[24];
        Encoding.UTF8.GetBytes("veh_fatal").CopyTo(tag, 0);
        bw.Write(tag);
        var msg = new byte[64];
        Encoding.UTF8.GetBytes("EXCEPTION_STACK_OVERFLOW").CopyTo(msg, 0);
        bw.Write(msg);
    }

    private static string ReadEntryText(ZipArchive archive, string entryName)
    {
        var entry = archive.GetEntry(entryName);
        Assert.NotNull(entry);
        using var reader = new StreamReader(entry!.Open());
        return reader.ReadToEnd();
    }

    private static void WriteLog(string dir, string name, DateTime writeTime)
    {
        string path = Path.Combine(dir, name);
        File.WriteAllText(path, "sample log");
        File.SetLastWriteTime(path, writeTime);
    }
}
