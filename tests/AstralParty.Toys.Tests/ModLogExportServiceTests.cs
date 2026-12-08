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

    private static void WriteLog(string dir, string name, DateTime writeTime)
    {
        string path = Path.Combine(dir, name);
        File.WriteAllText(path, "sample log");
        File.SetLastWriteTime(path, writeTime);
    }
}
