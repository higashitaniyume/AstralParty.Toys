using System.Text.Json;
using AstralParty.Toys.Services;
using AstralParty.Toys.Services.Modding;
using AstralParty.Toys.Tests.Support;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Xunit;

namespace AstralParty.Toys.Tests;

[CollectionDefinition("ToysLoggingSerial", DisableParallelization = true)]
public sealed class ToysLoggingSerialCollection;

[Collection("ToysLoggingSerial")]
public sealed class ToysLoggingTests : IDisposable
{
    public void Dispose()
    {
        ToysLog.Shutdown();
    }

    [Fact]
    public void Configure_CreatesSingleSessionLogFile_AndReusesOnApply()
    {
        using var sandbox = new TestSandbox("ap-log-session");
        var logsDir = sandbox.EnsureDirectory("logs");

        ToysLog.ResetSession(logsDir, ["info", "warn", "error", "critical"]);
        var firstFile = ToysLog.CurrentLogFilePath;
        Assert.NotNull(firstFile);
        Assert.Matches(@"toys-\d{8}-\d{6}.*\.log$", Path.GetFileName(firstFile!));

        ToysLog.Info("app", "startup line");

        // 切换级别与保留天数应热生效到同一个日志文件，不再新建第二个文件
        ToysLog.Apply(new LoggingConfigSection
        {
            EnabledLevels = ["debug", "info", "warn", "error", "critical"],
            RetentionDays = 14
        }, logsDir);

        Assert.Equal(firstFile, ToysLog.CurrentLogFilePath);
        ToysLog.Debug("modloader", "after hot apply");
        ToysLog.Shutdown();

        var files = Directory.GetFiles(logsDir, "toys-*.log");
        Assert.Single(files);
        var content = File.ReadAllText(files[0]);
        Assert.Contains("startup line", content);
        Assert.Contains("after hot apply", content);
    }

    [Fact]
    public void EnabledLevels_FiltersExactCheckedLevelsOnly()
    {
        using var sandbox = new TestSandbox("ap-log-levels");
        var logsDir = sandbox.EnsureDirectory("logs");

        // 只勾选 warn 和 critical，跳过 info 与 error
        ToysLog.ResetSession(logsDir, ["warn", "critical"]);
        var logger = ToysLog.LoggerFactory.CreateLogger<ModManager>();

        logger.LogTrace("msg-trace");
        logger.LogDebug("msg-debug");
        logger.LogInformation("msg-info");
        logger.LogWarning("msg-warn");
        logger.LogError("msg-error");
        logger.LogCritical("msg-critical");

        var currentFile = ToysLog.CurrentLogFilePath!;
        ToysLog.Shutdown();

        var content = File.ReadAllText(currentFile);
        Assert.DoesNotContain("msg-trace", content);
        Assert.DoesNotContain("msg-debug", content);
        Assert.DoesNotContain("msg-info", content);
        Assert.Contains("msg-warn", content);
        Assert.DoesNotContain("msg-error", content);
        Assert.Contains("msg-critical", content);
    }

    [Fact]
    public void CategoryLevels_OverridesGlobalCheckboxFilter()
    {
        using var sandbox = new TestSandbox("ap-log-category");
        var logsDir = sandbox.EnsureDirectory("logs");

        ToysLog.ResetSession(
            logsDir,
            enabledLevels: ["error", "critical"],
            categoryLevels: new Dictionary<string, string> { ["Workshop"] = "debug" });

        var services = new ServiceCollection();
        ToysLog.AddToysLogging(services);
        using var provider = services.BuildServiceProvider();
        ToysLog.AttachServiceProvider(provider);

        var workshopLogger = provider.GetRequiredService<ILogger<WorkshopService>>();
        var modLogger = provider.GetRequiredService<ILogger<ModManager>>();

        workshopLogger.LogTrace("ws-trace");
        workshopLogger.LogDebug("ws-debug");
        workshopLogger.LogInformation("ws-info");

        modLogger.LogDebug("mod-debug");
        modLogger.LogInformation("mod-info");
        modLogger.LogError("mod-error");

        var currentFile = ToysLog.CurrentLogFilePath!;
        ToysLog.Shutdown();

        var content = File.ReadAllText(currentFile);
        Assert.DoesNotContain("ws-trace", content);
        Assert.Contains("ws-debug", content);
        Assert.Contains("ws-info", content);
        Assert.DoesNotContain("mod-debug", content);
        Assert.DoesNotContain("mod-info", content);
        Assert.Contains("mod-error", content);
    }

    [Fact]
    public void LegacyConfig_WithoutEnabledLevels_DerivesFromLevelThreshold()
    {
        var json = """
        {
          "logging": {
            "level": "warn",
            "retentionDays": 10
          }
        }
        """;

        var config = JsonSerializer.Deserialize<ToysConfig>(json, ToysConfigStore.JsonOptions)!;
        config.Normalize();

        Assert.Equal("warn", config.Logging.Level);
        Assert.Equal(["warn", "error", "critical"], config.Logging.EnabledLevels);
        Assert.Equal(10, config.Logging.RetentionDays);
    }

    [Fact]
    public void Cleanup_DeletesExpiredFiles_PreservesCurrentSessionFile()
    {
        using var sandbox = new TestSandbox("ap-log-cleanup");
        var logsDir = sandbox.EnsureDirectory("logs");

        var expired = Path.Combine(logsDir, "toys-20200101-000000.log");
        File.WriteAllText(expired, "old");
        File.SetLastWriteTime(expired, DateTime.Now.AddDays(-30));

        ToysLog.ResetSession(logsDir, ["info"], retentionDays: 7);
        var current = ToysLog.CurrentLogFilePath!;
        ToysLog.Info("app", "keep current");
        ToysLog.Shutdown();

        Assert.False(File.Exists(expired));
        Assert.True(File.Exists(current));
    }

    [Fact]
    public void CrashCriticalLog_FlushesImmediatelyToDisk_BeforeShutdown()
    {
        using var sandbox = new TestSandbox("ap-log-immediate-flush");
        var logsDir = sandbox.EnsureDirectory("logs");

        ToysLog.ResetSession(logsDir, ["info", "warn", "error", "critical"]);
        var current = ToysLog.CurrentLogFilePath!;

        var boom = new InvalidOperationException("simulated crash");
        ToysLog.Critical("crash", "未处理的界面异常", boom);

        // 不调用 Shutdown() 也应立刻可读到崩溃日志（防止意外终止丢失最后一条堆栈）
        using var stream = new FileStream(current, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        using var reader = new StreamReader(stream);
        var content = reader.ReadToEnd();

        Assert.Contains("未处理的界面异常", content);
        Assert.Contains("simulated crash", content);
    }

    [Theory]
    [InlineData("AstralParty.Toys.Services.App.AppUpdateService", "AppUpdate")]
    [InlineData("AstralParty.Toys.Services.Modding.ModManager", "Modding")]
    [InlineData("AstralParty.Toys.Services.Modding.WorkshopService", "Workshop")]
    [InlineData("AstralParty.Toys.Services.Skins.SkinManager", "Skins")]
    [InlineData("AstralParty.Toys.Services.ResourceMods.ResourceModManager", "Skins")]
    [InlineData("AstralParty.Toys.Services.Replay.ReplayLibraryService", "Replay")]
    [InlineData("AstralParty.Toys.Services.Game.GameLibraryService", "Game")]
    [InlineData("AstralParty.Toys.HybridWindow.Account", "Account")]
    [InlineData("AstralParty.Toys.HybridWindow.Hub", "Hub")]
    [InlineData("AstralParty.Toys.Mobile.Services.MobileDeviceService", "Mobile")]
    [InlineData("AstralParty.Toys.HybridWindow", "System")]
    public void ResolveModuleDomain_MapsEveryFeatureArea(string category, string expectedDomain)
    {
        Assert.Equal(expectedDomain, ToysLog.ResolveModuleDomain(category));
    }
}
