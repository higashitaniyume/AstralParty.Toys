using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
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
