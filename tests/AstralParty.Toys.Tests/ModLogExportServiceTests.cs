using System.IO;
using System.IO.Compression;
using AstralParty.Toys.Models;
using AstralParty.Toys.Services.Modding;

namespace AstralParty.Toys.Tests;

public class ModLogExportServiceTests : IDisposable
{
    private readonly string _root;

    public ModLogExportServiceTests()
    {
        _root = Path.Combine(Path.GetTempPath(), "ap-log-export-tests-" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(_root);
    }

    public void Dispose()
    {
        try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
    }

    private string CreateGameDir(string folderName, string? appInfoCompany = null, string? appInfoProduct = null)
    {
        var dir = Path.Combine(_root, folderName);
        Directory.CreateDirectory(Path.Combine(dir, ModManager.LoaderFolderName, ModManager.LogsFolderName));
        if (!string.IsNullOrEmpty(appInfoCompany) && !string.IsNullOrEmpty(appInfoProduct))
        {
            var dataDir = Path.Combine(dir, "AstralParty_Data");
            Directory.CreateDirectory(dataDir);
            File.WriteAllLines(Path.Combine(dataDir, "app.info"), [appInfoCompany, appInfoProduct]);
        }
        return dir;
    }

    private static string WriteLog(string dir, string fileName, string content, DateTime writeTime)
    {
        Directory.CreateDirectory(dir);
        var path = Path.Combine(dir, fileName);
        File.WriteAllText(path, content);
        File.SetLastWriteTime(path, writeTime);
        return path;
    }

    [Fact]
    public void InspectAndExport_TodayRecentAndAllScopes_FilterSessionsCrashDumpsAndWriteRichEnvironmentInfo()
    {
        var now = new DateTime(2026, 12, 6, 18, 30, 0, DateTimeKind.Local);
        var gameDir = CreateGameDir("game_cn", "feimo", "AstralParty_CN");
        var logsDir = Path.Combine(gameDir, ModManager.LoaderFolderName, ModManager.LogsFolderName);
        var crashDir = Path.Combine(gameDir, ModManager.LoaderFolderName, "crash");
        var localLow = Path.Combine(_root, "LocalLow");
        var unityDir = Path.Combine(localLow, "feimo", "AstralParty_CN");

        // 3 次会话：今天 2 次、昨天 1 次
        WriteLog(logsDir, "cesium-loader-20261206-171916-1001.log", "loader today 2", now.AddHours(-1));
        WriteLog(logsDir, "activity-mod-20261206-171916-1001.log", "mod today 2", now.AddHours(-1));
        WriteLog(logsDir, "cesium-loader-20261206-100000-1000.log", "loader today 1", now.AddHours(-8));
        WriteLog(logsDir, "activity-mod-20261206-100000-1000.log", "mod today 1", now.AddHours(-8));
        WriteLog(logsDir, "cesium-loader-20261205-220000-999.log", "loader yesterday", now.AddDays(-1));
        WriteLog(logsDir, "activity-mod-20261205-220000-999.log", "mod yesterday", now.AddDays(-1));
        WriteLog(logsDir, "aot-assemblies.txt", "aot list", now.AddHours(-1));

        // 崩溃目录：今天 1 组（.txt + .dmp）+ 昨天 1 组 hang dump
        WriteLog(crashDir, "20261206-171916-1001.txt", "stack trace today", now.AddHours(-1));
        WriteLog(crashDir, "20261206-171916-1001.dmp", "binary minidump today", now.AddHours(-1));
        WriteLog(crashDir, "hang-20261205-220000-999.txt", "hang stack yesterday", now.AddDays(-1));
        WriteLog(crashDir, "hang-20261205-220000-999.dmp", "hang binary yesterday", now.AddDays(-1));

        WriteLog(unityDir, "Player.log", "unity player log", now.AddHours(-1));
        WriteLog(unityDir, "Player-prev.log", "unity player prev log", now.AddHours(-8));

        var preview = ModLogExportService.Inspect(
            gameDir,
            localLowOverride: localLow,
            desktopDirectory: _root,
            nowOverride: now);

        Assert.Equal(3, preview.TotalSessions);
        Assert.Equal(2, preview.TodaySessions);
        Assert.Equal(5, preview.TodayLoaderFiles); // 4 个今天的会话日志 + aot-assemblies.txt
        Assert.Equal(3, preview.RecentFileCounts[1]); // 1 次启动 2 个日志 + aot-assemblies.txt
        Assert.Equal(7, preview.RecentFileCounts[3]); // 3 次启动 6 个日志 + aot-assemblies.txt
        Assert.Equal(2, preview.TotalCrashDumpCount);
        Assert.Equal(1, preview.TodayCrashDumpCount);
        Assert.Equal(1, preview.RecentCrashDumpCounts[1]);
        Assert.Equal(2, preview.RecentCrashDumpCounts[3]);
        Assert.True(preview.TotalCrashDumpBytes > 0);
        Assert.True(preview.HasPlayerLog);
        Assert.True(preview.HasPlayerPrevLog);
        Assert.Equal("AstralParty_CN", preview.UnityProductName);

        // 导出「今天」（默认含 .dmp）
        var todayZip = Path.Combine(_root, "today.zip");
        var status = new ModStatus
        {
            InstalledVersion = "4.1.19",
            InstalledSdkVersion = "1.5.0",
            Mods = [new ModEntryInfo { Name = "ContentPatcherMod", FileName = "ContentPatcherMod.dll", Version = "1.0.1", Enabled = true }]
        };
        var loaderCfg = new LoaderConfig { Enabled = true, CrashDumpEnabled = true, LogLevel = "Info", SpeedhackBaseSpeed = 1.5 };
        var todayRes = ModLogExportService.ExportToZip(
            gameDir,
            todayZip,
            new ModLogExportOptions(ModLogExportScope.Today, 3, IncludePlayerLog: true, IncludeCrashDumps: true, IncludeToysLogs: false),
            loaderStatus: status,
            loaderConfig: loaderCfg,
            localLowOverride: localLow,
            nowOverride: now);

        Assert.Equal(5, todayRes.LoaderLogFiles);
        Assert.Equal(1, todayRes.CrashTextFiles);
        Assert.Equal(1, todayRes.CrashDumpFiles);
        Assert.Equal(2, todayRes.UnityLogFiles);
        using (var z = ZipFile.OpenRead(todayZip))
        {
            var names = z.Entries.Select(e => e.FullName).ToHashSet(StringComparer.OrdinalIgnoreCase);
            Assert.Contains("loader-logs/cesium-loader-20261206-171916-1001.log", names);
            Assert.Contains("loader-logs/activity-mod-20261206-100000-1000.log", names);
            Assert.DoesNotContain("loader-logs/cesium-loader-20261205-220000-999.log", names);
            Assert.Contains("crash-reports/20261206-171916-1001.txt", names);
            Assert.Contains("crash-reports/20261206-171916-1001.dmp", names);
            Assert.DoesNotContain("crash-reports/hang-20261205-220000-999.dmp", names);
            Assert.Contains("unity-logs/AstralParty_CN/Player.log", names);
            Assert.Contains("unity-logs/AstralParty_CN/Player-prev.log", names);
            Assert.Contains("export-info.txt", names);

            using var reader = new StreamReader(z.GetEntry("export-info.txt")!.Open());
            var infoText = reader.ReadToEnd();
            Assert.Contains("[Toys Application]", infoText);
            Assert.Contains("[System & Hardware]", infoText);
            Assert.Contains("DotNetRuntime:", infoText);
            Assert.Contains("CPU:", infoText);
            Assert.Contains("[Game Client]", infoText);
            Assert.Contains("AppInfo: feimo / AstralParty_CN", infoText);
            Assert.Contains("[CesiumLoader]", infoText);
            Assert.Contains("speedhackBaseSpeed=1.5", infoText);
            Assert.Contains("[Installed Mods", infoText);
            Assert.Contains("ContentPatcherMod", infoText);
            Assert.Contains("[Crash Directory Inventory", infoText);
        }

        // 导出「近 1 次启动」并关闭 .dmp 与 Player.log
        var recentZip = Path.Combine(_root, "recent1.zip");
        var recentRes = ModLogExportService.ExportToZip(
            gameDir,
            recentZip,
            new ModLogExportOptions(ModLogExportScope.Recent, 1, IncludePlayerLog: false, IncludeCrashDumps: false),
            localLowOverride: localLow,
            nowOverride: now);
        Assert.Equal(3, recentRes.LoaderLogFiles);
        Assert.Equal(1, recentRes.CrashTextFiles);
        Assert.Equal(0, recentRes.CrashDumpFiles);
        Assert.Equal(0, recentRes.UnityLogFiles);

        // 导出「所有日志」（含全部 2 个 .dmp）
        var allZip = Path.Combine(_root, "all.zip");
        var allRes = ModLogExportService.ExportToZip(
            gameDir,
            allZip,
            new ModLogExportOptions(ModLogExportScope.All, 3, IncludePlayerLog: true, IncludeCrashDumps: true),
            localLowOverride: localLow,
            nowOverride: now);
        Assert.Equal(7, allRes.LoaderLogFiles);
        Assert.Equal(2, allRes.CrashTextFiles);
        Assert.Equal(2, allRes.CrashDumpFiles);
        Assert.Equal(2, allRes.UnityLogFiles);

        // 日志选「今天」，但 dump 单独选「最近 3 个」：应带出昨天与今天共 2 个 .dmp 及配套 .txt
        var latest3Zip = Path.Combine(_root, "today_logs_latest3_dumps.zip");
        var latest3Res = ModLogExportService.ExportToZip(
            gameDir,
            latest3Zip,
            new ModLogExportOptions(
                ModLogExportScope.Today,
                3,
                IncludePlayerLog: false,
                IncludeCrashDumps: true,
                IncludeToysLogs: false,
                CrashDumpScope: CrashDumpExportScope.Latest3),
            localLowOverride: localLow,
            nowOverride: now);
        Assert.Equal(5, latest3Res.LoaderLogFiles);
        Assert.Equal(2, latest3Res.CrashDumpFiles);
        Assert.Equal(2, latest3Res.CrashTextFiles);
    }

    [Fact]
    public void ResolveUnityLogs_FindsChannelServerChineseFolderNameAndReadsLockedFiles()
    {
        var now = new DateTime(2026, 12, 6, 18, 40, 0, DateTimeKind.Local);
        // 渠道服：不写 app.info，模拟路径里含 TapTap 且 LocalLow 下目录名为「吉星派对」
        var gameDir = CreateGameDir("TapTap_吉星派对");
        var logsDir = Path.Combine(gameDir, ModManager.LoaderFolderName, ModManager.LogsFolderName);
        var localLow = Path.Combine(_root, "LocalLowChannel");
        var channelUnityDir = Path.Combine(localLow, "feimo", "吉星派对");

        var loaderLog = WriteLog(logsDir, "cesium-loader-20261206-183500-2222.log", "running loader log", now);
        var playerLog = WriteLog(channelUnityDir, "Player.log", "running unity log", now);

        var preview = ModLogExportService.Inspect(gameDir, localLowOverride: localLow, desktopDirectory: _root, nowOverride: now);
        Assert.Equal("吉星派对", preview.UnityProductName);
        Assert.True(preview.HasPlayerLog);

        // 模拟游戏运行中持有写入句柄（FileShare.ReadWrite），确认打包导出不抛 IOException
        var outZip = Path.Combine(_root, "locked.zip");
        using (var lockedLoader = new FileStream(loaderLog, FileMode.Open, FileAccess.Write, FileShare.ReadWrite))
        using (var lockedPlayer = new FileStream(playerLog, FileMode.Open, FileAccess.Write, FileShare.ReadWrite))
        {
            _ = lockedLoader;
            _ = lockedPlayer;
            var res = ModLogExportService.ExportToZip(
                gameDir,
                outZip,
                new ModLogExportOptions(ModLogExportScope.Today, 3, IncludePlayerLog: true),
                localLowOverride: localLow,
                nowOverride: now);

            Assert.Equal(1, res.LoaderLogFiles);
            Assert.Equal(1, res.UnityLogFiles);
        }

        using var z = ZipFile.OpenRead(outZip);
        Assert.Contains(z.Entries, e => e.FullName == "unity-logs/吉星派对/Player.log");
    }

    [Fact]
    public void ResolveUnityLogs_PrefersActiveAccountProfileWhenPresent()
    {
        var now = new DateTime(2026, 12, 6, 18, 45, 0, DateTimeKind.Local);
        var gameDir = CreateGameDir("game_profile", "feimo", "AstralParty_CN");
        var localLow = Path.Combine(_root, "LocalLowProfile");
        var defaultDir = Path.Combine(localLow, "feimo", "AstralParty_CN");
        var profileDir = Path.Combine(localLow, "feimo", "AstralParty_CN_profiles", "alt_acc");

        WriteLog(defaultDir, "Player.log", "default log", now.AddDays(-2));
        WriteLog(profileDir, "Player.log", "profile log", now);

        var preview = ModLogExportService.Inspect(
            gameDir,
            activeAccountProfile: "alt_acc",
            localLowOverride: localLow,
            desktopDirectory: _root,
            nowOverride: now);

        Assert.Equal(profileDir, preview.UnityLogDirectory);
        Assert.True(preview.HasPlayerLog);
    }
}
