using System.Collections.Concurrent;
using System.Text;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Serilog;
using Serilog.Core;
using Serilog.Events;
using Serilog.Extensions.Logging;
using ILogger = Microsoft.Extensions.Logging.ILogger;

namespace AstralParty.Toys.Services;

public enum ToysLogLevel
{
    Trace = -1,
    Debug = 0,
    Info = 1,
    Warn = 2,
    Error = 3,
    Critical = 4
}

/// <summary>
/// 工具箱统一日志运行时：底层采用 <see cref="Microsoft.Extensions.Logging"/> + <see cref="Serilog"/>，
/// 每次启动生成一份独立的会话日志文件（<c>&lt;数据根&gt;\logs\toys-yyyyMMdd-HHmmss.log</c>），
/// 不再按天切分；支持多选级别的动态过滤、按功能模块独立覆盖，以及 WebView2 实时日志推送。
/// </summary>
public static class ToysLog
{
    public const int DefaultRetentionDays = 7;
    public const long DefaultMaxFileBytes = 10L * 1024 * 1024;

    /// <summary>所有可供勾选的日志级别（按由细到重顺序）。</summary>
    public static readonly IReadOnlyList<string> AllLevels =
    [
        "trace", "debug", "info", "warn", "error", "critical"
    ];

    /// <summary>设置界面中可按模块单独覆盖日志级别的功能域。</summary>
    public static readonly IReadOnlyList<(string Key, string Label)> ConfigurableModules =
    [
        ("AppUpdate", "软件更新与版本"),
        ("Modding", "加载器与模组"),
        ("Workshop", "工坊市场"),
        ("Skins", "皮肤与资源包"),
        ("Replay", "回放库与分析"),
        ("Game", "游戏目录与数据"),
        ("Account", "我的账号与档案"),
        ("Hub", "组队大厅"),
        ("Mobile", "移动设备"),
        ("System", "系统与调度")
    ];

    /// <summary>内存里留着的最近若干条日志，界面打开日志面板时先补一次历史。</summary>
    public readonly record struct Entry(DateTime Time, ToysLogLevel Level, string Area, string Message);

    private const int RecentCapacity = 500;

    private static readonly object Gate = new();
    private static readonly UTF8Encoding Utf8 = new(false);
    private static readonly Queue<Entry> Recent = new();
    private static readonly ConcurrentDictionary<string, ILogger> AreaLoggers = new(StringComparer.OrdinalIgnoreCase);

    private static readonly DynamicSerilogProvider SerilogProvider = new();

    private static volatile FilterState _filter = FilterState.FromLevels(LevelsAtOrAbove("info"), null);
    private static ToysLogLevel _level = ToysLogLevel.Info;
    private static int _retentionDays = DefaultRetentionDays;
    private static long _maxFileBytes = DefaultMaxFileBytes;
    private static string? _directory;
    private static string? _currentLogFilePath;

    private static Logger? _serilogLogger;
    private static ILoggerFactory? _loggerFactory;
    private static bool _factoryOwned;

    public static ToysLogLevel Level
    {
        get { lock (Gate) return _level; }
        set
        {
            var normalized = ToCanonicalName(value);
            Apply(new LoggingConfigSection
            {
                Level = normalized,
                EnabledLevels = LevelsAtOrAbove(normalized),
                CategoryLevels = CategoryLevels.ToDictionary(k => k.Key, v => v.Value, StringComparer.OrdinalIgnoreCase),
                RetentionDays = RetentionDays,
                MaxFileBytes = MaxFileBytes
            });
        }
    }

    public static IReadOnlyList<string> EnabledLevels => _filter.EnabledNames;

    public static IReadOnlyDictionary<string, string> CategoryLevels => _filter.CategoryNames;

    public static int RetentionDays
    {
        get { lock (Gate) return _retentionDays; }
    }

    public static long MaxFileBytes
    {
        get { lock (Gate) return _maxFileBytes; }
    }

    /// <summary>当前日志目录；还没配置时为 null。</summary>
    public static string? Directory
    {
        get { lock (Gate) return _directory; }
    }

    /// <summary>本次启动写入的日志文件路径；无目录配置时为 null。</summary>
    public static string? CurrentLogFilePath
    {
        get { lock (Gate) return _currentLogFilePath; }
    }

    /// <summary>当前全局 <see cref="ILoggerFactory"/>。</summary>
    public static ILoggerFactory LoggerFactory
    {
        get
        {
            lock (Gate)
            {
                return _loggerFactory ?? NullLoggerFactory.Instance;
            }
        }
    }

    /// <summary>创建分类 <see cref="ILogger{T}"/>（供暂未走 DI 构造的兼容路径使用）。</summary>
    public static ILogger<T> CreateLogger<T>() => LoggerFactory.CreateLogger<T>();

    /// <summary>启动时调用一次：确定目录、级别与保留策略，建立本次启动的唯一日志文件并清理过期日志。</summary>
    public static void Configure(string? directory, ToysLogLevel level, int retentionDays = DefaultRetentionDays,
        long maxFileBytes = DefaultMaxFileBytes)
    {
        var canonical = ToCanonicalName(level);
        Configure(directory, LevelsAtOrAbove(canonical), null, retentionDays, maxFileBytes);
    }

    /// <summary>完整配置入口：支持多选级别列表与按模块分类覆盖。</summary>
    public static void Configure(
        string? directory,
        IEnumerable<string>? enabledLevels,
        IDictionary<string, string>? categoryLevels = null,
        int retentionDays = DefaultRetentionDays,
        long maxFileBytes = DefaultMaxFileBytes,
        bool forceNewSessionFile = false)
    {
        var normalizedEnabled = NormalizeEnabledLevels(enabledLevels, "info");
        var normalizedCategories = NormalizeCategoryLevels(categoryLevels);
        var clampedRetention = Math.Clamp(retentionDays, 1, 365);
        var clampedMaxBytes = Math.Clamp(maxFileBytes, 256 * 1024, 256L * 1024 * 1024);
        var normalizedDir = string.IsNullOrWhiteSpace(directory) ? null : Path.GetFullPath(directory);

        _filter = FilterState.FromLevels(normalizedEnabled, normalizedCategories);

        Logger? oldSerilog = null;
        ILoggerFactory? oldFactory = null;
        var needRecreateSink = false;
        string? sessionFile = null;

        lock (Gate)
        {
            _level = normalizedEnabled.Count > 0 ? ParseLevel(normalizedEnabled[0]) : ToysLogLevel.Critical;
            _retentionDays = clampedRetention;

            needRecreateSink = forceNewSessionFile
                               || _serilogLogger is null
                               || !string.Equals(_directory, normalizedDir, StringComparison.OrdinalIgnoreCase)
                               || _maxFileBytes != clampedMaxBytes;

            _directory = normalizedDir;
            _maxFileBytes = clampedMaxBytes;

            if (needRecreateSink)
            {
                oldSerilog = _serilogLogger;
                oldFactory = _factoryOwned ? _loggerFactory : null;
                _serilogLogger = null;
                _loggerFactory = null;
                _factoryOwned = false;
                AreaLoggers.Clear();

                if (normalizedDir is not null)
                {
                    try
                    {
                        System.IO.Directory.CreateDirectory(normalizedDir);
                        sessionFile = ResolveSessionLogFile(normalizedDir);
                    }
                    catch
                    {
                        sessionFile = null;
                    }
                }

                _currentLogFilePath = sessionFile;
                _serilogLogger = BuildSerilogLogger(sessionFile, clampedMaxBytes);
                SerilogProvider.Swap(_serilogLogger);
                if (_loggerFactory is null || _factoryOwned)
                {
                    _loggerFactory = BuildStandaloneLoggerFactory();
                    _factoryOwned = true;
                }
            }
        }

        // 先释放旧管道以刷空缓冲，再做保留期清理（保护当前会话文件）
        DisposeSilently(oldFactory);
        DisposeSilently(oldSerilog);

        if (needRecreateSink && normalizedDir is not null)
            Cleanup(normalizedDir, clampedRetention, sessionFile);
    }

    /// <summary>向 <see cref="IServiceCollection"/> 注册统一的 MEL + Serilog 日志体系。</summary>
    public static IServiceCollection AddToysLogging(IServiceCollection services)
    {
        services.AddLogging(builder =>
        {
            builder.ClearProviders();
            builder.SetMinimumLevel(LogLevel.Trace);
            builder.AddFilter(ShouldLog);

            lock (Gate)
            {
                if (_serilogLogger is null)
                {
                    _serilogLogger = BuildSerilogLogger(_currentLogFilePath, _maxFileBytes);
                    SerilogProvider.Swap(_serilogLogger);
                }
            }

            builder.AddProvider(SerilogProvider);
        });
        return services;
    }

    /// <summary>将 DI 容器构建好的 <see cref="ILoggerFactory"/> 绑定到静态门面（应用启动时调用）。</summary>
    public static void AttachServiceProvider(IServiceProvider serviceProvider)
    {
        var factory = serviceProvider.GetRequiredService<ILoggerFactory>();
        ILoggerFactory? oldOwnedFactory = null;
        lock (Gate)
        {
            if (_factoryOwned && !ReferenceEquals(_loggerFactory, factory))
                oldOwnedFactory = _loggerFactory;
            _loggerFactory = factory;
            _factoryOwned = false;
            AreaLoggers.Clear();
        }
        DisposeSilently(oldOwnedFactory);
    }

    /// <summary>按配置节重新应用设置（设置页修改日志级别、模块覆盖或保留策略时热生效，不重建当前会话日志文件）。</summary>
    public static void Apply(LoggingConfigSection settings, string? directory = null)
    {
        settings.Normalize();
        Configure(
            directory ?? Directory,
            settings.EnabledLevels,
            settings.CategoryLevels,
            settings.RetentionDays,
            settings.MaxFileBytes,
            forceNewSessionFile: false);
    }

    /// <summary>应用退出或测试结束时刷盘并关闭日志。</summary>
    public static void Shutdown()
    {
        Logger? oldSerilog;
        ILoggerFactory? oldFactory;
        lock (Gate)
        {
            oldSerilog = _serilogLogger;
            oldFactory = _factoryOwned ? _loggerFactory : null;
            _serilogLogger = null;
            _loggerFactory = null;
            _factoryOwned = false;
            _currentLogFilePath = null;
            AreaLoggers.Clear();
        }
        SerilogProvider.Swap(null);
        DisposeSilently(oldFactory);
        DisposeSilently(oldSerilog);
    }

    /// <summary>强制重新开启一个新的会话日志文件（主要用于测试隔离）。</summary>
    internal static void ResetSession(string? directory, IEnumerable<string>? enabledLevels = null,
        IDictionary<string, string>? categoryLevels = null, int retentionDays = DefaultRetentionDays,
        long maxFileBytes = DefaultMaxFileBytes)
    {
        Configure(directory, enabledLevels ?? LevelsAtOrAbove("info"), categoryLevels, retentionDays, maxFileBytes,
            forceNewSessionFile: true);
    }

    /// <summary>MEL 全局过滤器入口：每次日志判定时实时读取最新 <see cref="_filter"/>。</summary>
    public static bool ShouldLog(string? category, LogLevel level) => _filter.IsEnabled(category, level);

    public static string NormalizeLevel(string? value) => (value ?? "").Trim().ToLowerInvariant() switch
    {
        "trace" or "verbose" => "trace",
        "debug" => "debug",
        "warn" or "warning" => "warn",
        "error" => "error",
        "critical" or "fatal" => "critical",
        "none" or "off" => "none",
        _ => "info"
    };

    public static List<string> LevelsAtOrAbove(string? level)
    {
        var normalized = NormalizeLevel(level);
        if (normalized == "none") return [];
        var minRank = LevelRank(normalized);
        var list = new List<string>(AllLevels.Count);
        foreach (var item in AllLevels)
        {
            if (LevelRank(item) >= minRank)
                list.Add(item);
        }
        return list;
    }

    public static List<string> NormalizeEnabledLevels(IEnumerable<string>? levels, string? fallbackLevel)
    {
        if (levels is null)
            return LevelsAtOrAbove(fallbackLevel);

        var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var raw in levels)
        {
            var normalized = NormalizeLevel(raw);
            if (normalized != "none")
                set.Add(normalized);
        }

        var result = new List<string>(AllLevels.Count);
        foreach (var canonical in AllLevels)
        {
            if (set.Contains(canonical))
                result.Add(canonical);
        }
        return result;
    }

    public static Dictionary<string, string> NormalizeCategoryLevels(IDictionary<string, string>? categories)
    {
        var result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (categories is null) return result;
        foreach (var (key, value) in categories)
        {
            var trimmedKey = (key ?? "").Trim();
            var rawVal = (value ?? "").Trim().ToLowerInvariant();
            if (trimmedKey.Length == 0 || rawVal is "" or "inherit" or "default") continue;
            result[trimmedKey] = NormalizeLevel(rawVal);
        }
        return result;
    }

    public static ToysLogLevel ParseLevel(string? value) => NormalizeLevel(value) switch
    {
        "trace" => ToysLogLevel.Trace,
        "debug" => ToysLogLevel.Debug,
        "warn" => ToysLogLevel.Warn,
        "error" => ToysLogLevel.Error,
        "critical" => ToysLogLevel.Critical,
        _ => ToysLogLevel.Info
    };

    public static string ToCanonicalName(ToysLogLevel level) => level switch
    {
        ToysLogLevel.Trace => "trace",
        ToysLogLevel.Debug => "debug",
        ToysLogLevel.Warn => "warn",
        ToysLogLevel.Error => "error",
        ToysLogLevel.Critical => "critical",
        _ => "info"
    };

    public static LogLevel ToMelLevel(ToysLogLevel level) => level switch
    {
        ToysLogLevel.Trace => LogLevel.Trace,
        ToysLogLevel.Debug => LogLevel.Debug,
        ToysLogLevel.Warn => LogLevel.Warning,
        ToysLogLevel.Error => LogLevel.Error,
        ToysLogLevel.Critical => LogLevel.Critical,
        _ => LogLevel.Information
    };

    public static void Trace(string area, string message) => Write(ToysLogLevel.Trace, area, message);

    public static void Debug(string area, string message) => Write(ToysLogLevel.Debug, area, message);

    public static void Info(string area, string message) => Write(ToysLogLevel.Info, area, message);

    public static void Warn(string area, string message) => Write(ToysLogLevel.Warn, area, message);

    public static void Error(string area, string message, Exception? exception = null) =>
        Write(ToysLogLevel.Error, area, message, exception);

    public static void Critical(string area, string message, Exception? exception = null) =>
        Write(ToysLogLevel.Critical, area, message, exception);

    public static void Write(ToysLogLevel level, string area, string message, Exception? exception = null)
    {
        var areaName = string.IsNullOrWhiteSpace(area) ? "app" : area.Trim();
        var melLevel = ToMelLevel(level);
        var category = $"Toys.{areaName}";

        if (!ShouldLog(category, melLevel)) return;

        var factory = LoggerFactory;
        if (factory is not NullLoggerFactory)
        {
            var logger = AreaLoggers.GetOrAdd(category, key => factory.CreateLogger(key));
            logger.Log(melLevel, 0, exception, "{Message}", message);
            return;
        }

        // 在 LoggerFactory 尚未建立时的极早期内存兜底
        RecordUiEntry(DateTime.Now, level, areaName, FormatUiMessage(message, exception));
    }

    /// <summary>每写一条日志就触发一次（界面上的实时日志用）。参数：时间、级别、来源、正文。</summary>
    public static event Action<DateTime, ToysLogLevel, string, string>? Written;

    /// <summary>内存里最近的日志（最新的在末尾）。</summary>
    public static IReadOnlyList<Entry> RecentEntries(int max = 200)
    {
        lock (Gate)
        {
            var take = Math.Min(Math.Max(max, 0), Recent.Count);
            if (take == 0) return Array.Empty<Entry>();
            var result = new Entry[take];
            var skip = Recent.Count - take;
            var index = 0;
            foreach (var entry in Recent)
            {
                if (skip-- > 0) continue;
                result[index++] = entry;
            }
            return result;
        }
    }

    /// <summary>在资源管理器里打开日志目录。</summary>
    public static void OpenFolder()
    {
        var directory = Directory;
        if (string.IsNullOrWhiteSpace(directory)) return;
        try
        {
            System.IO.Directory.CreateDirectory(directory);
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
            {
                FileName = directory,
                UseShellExecute = true
            });
        }
        catch
        {
            // 打不开就算了
        }
    }

    internal static string ResolveModuleDomain(string? category)
    {
        if (string.IsNullOrWhiteSpace(category)) return "System";

        // 1. 静态门面 Toys.<area>
        if (category.StartsWith("Toys.", StringComparison.OrdinalIgnoreCase))
        {
            var area = category.Substring("Toys.".Length).ToLowerInvariant();
            return area switch
            {
                "appupdate" or "update" or "changelog" or "uninstall" => "AppUpdate",
                "modloader" or "mods" or "speedhack" or "history" or "loader" => "Modding",
                "workshop" => "Workshop",
                "skins" or "resourcemod" or "resourcemods" or "fonts" or "background" or "theme" => "Skins",
                "replay" or "replays" => "Replay",
                "game" or "storage" => "Game",
                "account" or "myaccount" => "Account",
                "hub" => "Hub",
                "mobile" or "devices" => "Mobile",
                _ => "System"
            };
        }

        // 2. Microsoft.Extensions.Logging 类型全名 / 子命名空间（先判更具体的前缀/类型）
        if (category.Contains("Workshop", StringComparison.OrdinalIgnoreCase)) return "Workshop";
        if (category.Contains(".Services.Skins.", StringComparison.OrdinalIgnoreCase)
            || category.Contains(".Services.ResourceMods.", StringComparison.OrdinalIgnoreCase)
            || category.Contains("ResourceModLoader", StringComparison.OrdinalIgnoreCase)
            || category.Contains("ResourceMod", StringComparison.OrdinalIgnoreCase)
            || category.Contains("Skin", StringComparison.OrdinalIgnoreCase)
            || category.Contains("Audio", StringComparison.OrdinalIgnoreCase)
            || category.Contains("CardAnimation", StringComparison.OrdinalIgnoreCase)
            || category.Contains("HomeBackground", StringComparison.OrdinalIgnoreCase)
            || category.Contains("Font", StringComparison.OrdinalIgnoreCase))
            return "Skins";
        if (category.Contains(".Services.App.", StringComparison.OrdinalIgnoreCase)
            || category.Contains("HybridWindow.App", StringComparison.OrdinalIgnoreCase)
            || category.Contains("AppUpdate", StringComparison.OrdinalIgnoreCase)
            || category.Contains("Changelog", StringComparison.OrdinalIgnoreCase))
            return "AppUpdate";
        if (category.Contains(".Services.Modding.", StringComparison.OrdinalIgnoreCase)
            || category.Contains(".Services.Speedhack.", StringComparison.OrdinalIgnoreCase)
            || category.Contains("ModManager", StringComparison.OrdinalIgnoreCase)
            || category.Contains("ModProfile", StringComparison.OrdinalIgnoreCase)
            || category.Contains("LoaderRecovery", StringComparison.OrdinalIgnoreCase)
            || category.Contains("Speedhack", StringComparison.OrdinalIgnoreCase)
            || category.Contains("SpeedMode", StringComparison.OrdinalIgnoreCase))
            return "Modding";
        if (category.Contains(".Services.Replay.", StringComparison.OrdinalIgnoreCase)
            || category.Contains("Replay", StringComparison.OrdinalIgnoreCase))
            return "Replay";
        if (category.Contains(".Services.Account.", StringComparison.OrdinalIgnoreCase)
            || category.Contains("Account", StringComparison.OrdinalIgnoreCase))
            return "Account";
        if (category.Contains(".Services.Game.", StringComparison.OrdinalIgnoreCase)
            || category.Contains("GameLibrary", StringComparison.OrdinalIgnoreCase)
            || category.Contains("GameData", StringComparison.OrdinalIgnoreCase)
            || category.Contains("GameInstance", StringComparison.OrdinalIgnoreCase))
            return "Game";
        if (category.Contains(".Services.Hub.", StringComparison.OrdinalIgnoreCase)
            || category.Contains("Hub", StringComparison.OrdinalIgnoreCase))
            return "Hub";
        if (category.Contains("AstralParty.Toys.Mobile", StringComparison.OrdinalIgnoreCase)
            || category.Contains(".Services.Mobile.", StringComparison.OrdinalIgnoreCase)
            || category.Contains("Netimobiledevice", StringComparison.OrdinalIgnoreCase)
            || category.Contains("Device", StringComparison.OrdinalIgnoreCase))
            return "Mobile";

        return "System";
    }

    internal static string FormatShortArea(string? sourceContext)
    {
        if (string.IsNullOrWhiteSpace(sourceContext)) return "app";
        if (sourceContext.StartsWith("Toys.", StringComparison.OrdinalIgnoreCase))
            return sourceContext.Substring("Toys.".Length);
        var lastDot = sourceContext.LastIndexOf('.');
        return lastDot >= 0 && lastDot < sourceContext.Length - 1
            ? sourceContext[(lastDot + 1)..]
            : sourceContext;
    }

    private static Logger BuildSerilogLogger(string? sessionFile, long maxBytes)
    {
        var config = new LoggerConfiguration()
            .MinimumLevel.Verbose()
            .Enrich.With<AreaEnricher>()
            .WriteTo.Sink(new ToysUiLogSink());

        if (!string.IsNullOrWhiteSpace(sessionFile))
        {
            config.WriteTo.File(
                path: sessionFile,
                outputTemplate: "{Timestamp:yyyy-MM-dd HH:mm:ss.fff} {Level:u5} [{Area}] {Message:lj}{NewLine}{Exception}",
                rollingInterval: RollingInterval.Infinite,
                fileSizeLimitBytes: maxBytes,
                rollOnFileSizeLimit: true,
                retainedFileCountLimit: null,
                buffered: false,
                encoding: Utf8);
        }

        return config.CreateLogger();
    }

    private static ILoggerFactory BuildStandaloneLoggerFactory()
    {
        return Microsoft.Extensions.Logging.LoggerFactory.Create(builder =>
        {
            builder.ClearProviders();
            builder.SetMinimumLevel(LogLevel.Trace);
            builder.AddFilter(ShouldLog);
            builder.AddProvider(SerilogProvider);
        });
    }

    private sealed class DynamicSerilogProvider : ILoggerProvider
    {
        private readonly object _swapGate = new();
        private SerilogLoggerProvider? _inner;
        private int _generation;

        public void Swap(Logger? logger)
        {
            SerilogLoggerProvider? old;
            lock (_swapGate)
            {
                old = _inner;
                _inner = logger is null ? null : new SerilogLoggerProvider(logger, dispose: false);
                _generation++;
            }
            DisposeSilently(old);
        }

        public (SerilogLoggerProvider? Provider, int Generation) Current()
        {
            lock (_swapGate) return (_inner, _generation);
        }

        public ILogger CreateLogger(string categoryName) => new DynamicCategoryLogger(this, categoryName);

        public void Dispose() => Swap(null);

        private sealed class DynamicCategoryLogger(DynamicSerilogProvider owner, string category) : ILogger
        {
            private int _cachedGen = -1;
            private ILogger? _cachedLogger;

            private ILogger Resolve()
            {
                var (provider, gen) = owner.Current();
                if (gen == _cachedGen && _cachedLogger is not null)
                    return _cachedLogger;

                var created = provider?.CreateLogger(category) ?? NullLogger.Instance;
                _cachedLogger = created;
                _cachedGen = gen;
                return created;
            }

            public IDisposable? BeginScope<TState>(TState state) where TState : notnull =>
                Resolve().BeginScope(state);

            public bool IsEnabled(LogLevel logLevel) => Resolve().IsEnabled(logLevel);

            public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception,
                Func<TState, Exception?, string> formatter) =>
                Resolve().Log(logLevel, eventId, state, exception, formatter);
        }
    }

    private static string ResolveSessionLogFile(string directory)
    {
        var stamp = DateTime.Now.ToString("yyyyMMdd-HHmmss");
        var primary = Path.Combine(directory, $"toys-{stamp}.log");
        if (!File.Exists(primary)) return primary;

        var withPid = Path.Combine(directory, $"toys-{stamp}-{Environment.ProcessId}.log");
        if (!File.Exists(withPid)) return withPid;

        for (var i = 1; i <= 99; i++)
        {
            var candidate = Path.Combine(directory, $"toys-{stamp}-{Environment.ProcessId}-{i}.log");
            if (!File.Exists(candidate)) return candidate;
        }
        return Path.Combine(directory, $"toys-{stamp}-{Guid.NewGuid():N}.log");
    }

    private static void Cleanup(string directory, int retentionDays, string? currentSessionFile)
    {
        var cutoff = DateTime.Now.Date.AddDays(-Math.Max(1, retentionDays));
        var currentStem = currentSessionFile is null ? null : Path.GetFileNameWithoutExtension(currentSessionFile);
        foreach (var file in System.IO.Directory.EnumerateFiles(directory, "toys-*.log"))
        {
            try
            {
                if (currentStem is not null)
                {
                    var name = Path.GetFileNameWithoutExtension(file);
                    if (name.Equals(currentStem, StringComparison.OrdinalIgnoreCase)
                        || name.StartsWith(currentStem + "_", StringComparison.OrdinalIgnoreCase))
                    {
                        continue;
                    }
                }
                if (File.GetLastWriteTime(file) < cutoff)
                    File.Delete(file);
            }
            catch
            {
                // 占用中的文件留到下次
            }
        }
    }

    private static void RecordUiEntry(DateTime time, ToysLogLevel level, string area, string message)
    {
        lock (Gate)
        {
            Recent.Enqueue(new Entry(time, level, area, message));
            while (Recent.Count > RecentCapacity) Recent.Dequeue();
        }

        try { Written?.Invoke(time, level, area, message); }
        catch { }
    }

    private static string FormatUiMessage(string message, Exception? exception)
    {
        if (exception is null) return message;
        return string.IsNullOrWhiteSpace(message)
            ? $"{exception.GetType().Name}: {exception.Message}"
            : $"{message} ({exception.GetType().Name}: {exception.Message})";
    }

    private static int LevelRank(string level) => level switch
    {
        "trace" => 0,
        "debug" => 1,
        "info" => 2,
        "warn" => 3,
        "error" => 4,
        "critical" => 5,
        _ => 99
    };

    private static void DisposeSilently(IDisposable? disposable)
    {
        if (disposable is null) return;
        try { disposable.Dispose(); }
        catch { }
    }

    private sealed class AreaEnricher : ILogEventEnricher
    {
        public void Enrich(LogEvent logEvent, ILogEventPropertyFactory propertyFactory)
        {
            var sourceContext = logEvent.Properties.TryGetValue("SourceContext", out var sc)
                                && sc is ScalarValue { Value: string s }
                ? s
                : null;
            logEvent.AddPropertyIfAbsent(propertyFactory.CreateProperty("Area", FormatShortArea(sourceContext)));
        }
    }

    private sealed class ToysUiLogSink : ILogEventSink
    {
        public void Emit(LogEvent logEvent)
        {
            var level = logEvent.Level switch
            {
                LogEventLevel.Verbose => ToysLogLevel.Trace,
                LogEventLevel.Debug => ToysLogLevel.Debug,
                LogEventLevel.Warning => ToysLogLevel.Warn,
                LogEventLevel.Error => ToysLogLevel.Error,
                LogEventLevel.Fatal => ToysLogLevel.Critical,
                _ => ToysLogLevel.Info
            };

            var area = logEvent.Properties.TryGetValue("Area", out var prop)
                       && prop is ScalarValue { Value: string s }
                ? s
                : "app";

            var rendered = logEvent.RenderMessage();
            var message = FormatUiMessage(rendered, logEvent.Exception);
            RecordUiEntry(logEvent.Timestamp.LocalDateTime, level, area, message);
        }
    }

    private sealed class FilterState
    {
        private readonly bool[] _enabled;
        private readonly IReadOnlyDictionary<string, LogLevel> _categories;

        public IReadOnlyList<string> EnabledNames { get; }
        public IReadOnlyDictionary<string, string> CategoryNames { get; }

        private FilterState(bool[] enabled, IReadOnlyList<string> enabledNames,
            IReadOnlyDictionary<string, LogLevel> categories, IReadOnlyDictionary<string, string> categoryNames)
        {
            _enabled = enabled;
            EnabledNames = enabledNames;
            _categories = categories;
            CategoryNames = categoryNames;
        }

        public static FilterState FromLevels(IReadOnlyList<string> enabledNames, IDictionary<string, string>? categoryNames)
        {
            var enabled = new bool[7];
            foreach (var name in enabledNames)
            {
                var mel = ToMelLevel(ParseLevel(name));
                enabled[(int)mel] = true;
            }

            var catMel = new Dictionary<string, LogLevel>(StringComparer.OrdinalIgnoreCase);
            var catRaw = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (categoryNames is not null)
            {
                foreach (var (key, value) in categoryNames)
                {
                    var norm = NormalizeLevel(value);
                    catRaw[key] = norm;
                    catMel[key] = norm == "none" ? LogLevel.None : ToMelLevel(ParseLevel(norm));
                }
            }

            return new FilterState(enabled, enabledNames.ToArray(), catMel, catRaw);
        }

        public bool IsEnabled(string? category, LogLevel level)
        {
            if (level == LogLevel.None) return false;

            if (_categories.Count > 0 && !string.IsNullOrWhiteSpace(category))
            {
                if (_categories.TryGetValue(category, out var exactLevel))
                    return exactLevel != LogLevel.None && level >= exactLevel;

                var domain = ResolveModuleDomain(category);
                if (_categories.TryGetValue(domain, out var domainLevel))
                    return domainLevel != LogLevel.None && level >= domainLevel;

                // 最长前缀匹配（允许用户配置具体类/命名空间）
                string? bestPrefix = null;
                LogLevel bestLevel = LogLevel.None;
                foreach (var (prefix, minLevel) in _categories)
                {
                    if (category.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)
                        && (bestPrefix is null || prefix.Length > bestPrefix.Length))
                    {
                        bestPrefix = prefix;
                        bestLevel = minLevel;
                    }
                }
                if (bestPrefix is not null)
                    return bestLevel != LogLevel.None && level >= bestLevel;
            }

            var idx = (int)level;
            return idx >= 0 && idx < _enabled.Length && _enabled[idx];
        }
    }
}
