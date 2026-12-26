using System.Windows;
using System.Windows.Threading;
using Microsoft.Extensions.DependencyInjection;
using AstralParty.Toys.Services;
using AstralParty.Toys.Services.Common;

namespace AstralParty.Toys;

public partial class App : Application
{
    private ServiceProvider? _services;
    private SingleInstanceGuard? _singleInstance;
    private bool _isPrimaryInstance;

    public App()
    {
        DispatcherUnhandledException += OnDispatcherUnhandledException;
        AppDomain.CurrentDomain.UnhandledException += OnAppDomainUnhandledException;
        TaskScheduler.UnobservedTaskException += OnUnobservedTaskException;
    }

    protected override void OnStartup(StartupEventArgs e)
    {
        _singleInstance = SingleInstanceGuard.TryAcquire();
        if (!_singleInstance.IsPrimary)
        {
            _singleInstance.TryNotifyPrimary(e.Args);
            _singleInstance.Dispose();
            _singleInstance = null;
            Shutdown(0);
            return;
        }

        _isPrimaryInstance = true;
        InitializeDataLayoutAndServices();
        base.OnStartup(e);

        var window = _services!.GetRequiredService<HybridWindow>();
        MainWindow = window;
        _singleInstance.StartListening(args =>
        {
            Dispatcher.BeginInvoke(() => window.HandleSecondInstanceActivation(args));
        });
        window.Show();
    }

    protected override void OnExit(ExitEventArgs e)
    {
        if (_isPrimaryInstance)
        {
            ToysLog.Info("app", $"退出 AstralParty.Toys（退出码 {e.ApplicationExitCode}）");
            try { _services?.Dispose(); } catch { }
            _services = null;
            ToysLog.Shutdown();
        }
        try { _singleInstance?.Dispose(); } catch { }
        _singleInstance = null;
        base.OnExit(e);
    }

    private void InitializeDataLayoutAndServices()
    {
        try
        {
            var root = ToysPaths.Root;

            // 先用默认级别打开本次启动的唯一日志文件：接下来的 DI 启动、环境记录与迁移都能写进去。
            ToysLog.Configure(ToysPaths.LogsDirectory, ToysLogLevel.Info);

            var services = new ServiceCollection();
            ConfigureServices(services);
            _services = services.BuildServiceProvider();
            ToysLog.AttachServiceProvider(_services);

            var logger = _services.GetRequiredService<ILogger<App>>();
            logger.LogInformation("启动 AstralParty.Toys {Version}；数据文件夹：{Root}；日志文件：{LogFile}",
                AppInfo.Get().Version, root, ToysLog.CurrentLogFilePath ?? "(无)");
            // 环境信息逐条写：一条一行，出问题时不用再去问用户「系统版本 / .NET / 是不是管理员 / WebView2 版本」
            foreach (var line in ToysEnvironment.Lines())
                ToysLog.Info("env", line);

            var store = ToysConfigStore.ForRoot(root);
            var report = ToysMigration.Run(root, store);
            ToysPaths.EnsureDirectories();

            if (report.Problems.Count > 0)
                logger.LogWarning("部分旧数据没能迁移：{Problems}", string.Join("；", report.Problems));

            var config = store.Load();
            ToysLog.Apply(config.Logging, ToysPaths.LogsDirectory);
            logger.LogDebug("已应用日志配置：已启用级别=[{Levels}]，保留 {Days} 天，单卷上限 {MaxMb:0.#} MB",
                string.Join(", ", ToysLog.EnabledLevels),
                ToysLog.RetentionDays,
                ToysLog.MaxFileBytes / 1024d / 1024d);
        }
        catch (Exception ex)
        {
            // 初始化失败也不能挡住界面：各服务会自己回退默认值
            ToysLog.Critical("app", "启动初始化失败", ex);
            if (_services is null)
            {
                var fallback = new ServiceCollection();
                ConfigureServices(fallback);
                _services = fallback.BuildServiceProvider();
                ToysLog.AttachServiceProvider(_services);
            }
        }
    }

    private static void ConfigureServices(IServiceCollection services)
    {
        var appDirectory = AppContext.BaseDirectory;
        ToysLog.AddToysLogging(services);

        services.AddSingleton(sp => new HomeDataService(appDirectory));
        services.AddSingleton(sp => new SpeedhackManager(appDirectory, logger: sp.GetRequiredService<ILogger<SpeedhackManager>>()));
        services.AddSingleton(sp => new ModManager(appDirectory, logger: sp.GetRequiredService<ILogger<ModManager>>()));
        services.AddSingleton(sp => new SkinManager(appDirectory, logger: sp.GetRequiredService<ILogger<SkinManager>>()));
        services.AddSingleton(sp => new ReplayLibraryService(appDirectory, logger: sp.GetRequiredService<ILogger<ReplayLibraryService>>()));
        services.AddSingleton(sp => new GameLibraryService(logger: sp.GetRequiredService<ILogger<GameLibraryService>>()));
        services.AddSingleton<AppUpdateService>();
        services.AddSingleton<WorkshopService>();
        services.AddSingleton<ForgeApiService>();
        services.AddSingleton<ResourceModManager>();
        services.AddSingleton<CharacterSkinManager>();
        services.AddSingleton<AudioSkinSchemeManager>();
        services.AddSingleton<CharacterExportQueue>();
        services.AddSingleton(sp => new Services.Skins.ContentPatcher.ContentPackManager(
            appDirectory,
            sp.GetRequiredService<SkinManager>(),
            sp.GetRequiredService<CharacterSkinManager>(),
            sp.GetRequiredService<AudioSkinSchemeManager>(),
            sp.GetRequiredService<ILogger<Services.Skins.ContentPatcher.ContentPackManager>>()));
        services.AddSingleton<HybridWindow>();
    }

    private static void OnDispatcherUnhandledException(object sender, DispatcherUnhandledExceptionEventArgs e)
    {
        try
        {
            ToysLog.Critical("crash", "未处理的界面异常", e.Exception);
        }
        catch
        {
            // 崩溃日志写入失败时不能掩盖原始异常退出流程
        }
        // 交给 WPF 默认处理：弹窗退出，避免用户以为只是卡了一下
    }

    private static void OnAppDomainUnhandledException(object sender, UnhandledExceptionEventArgs args)
    {
        try
        {
            var ex = args.ExceptionObject as Exception;
            var raw = ex is null ? args.ExceptionObject?.ToString() : null;
            var message = string.IsNullOrWhiteSpace(raw)
                ? $"未处理的全局异常（IsTerminating={args.IsTerminating}）"
                : $"未处理的全局异常（IsTerminating={args.IsTerminating}）：{raw}";
            ToysLog.Critical("crash", message, ex);
            if (args.IsTerminating)
                ToysLog.Shutdown();
        }
        catch
        {
        }
    }

    private static void OnUnobservedTaskException(object? sender, UnobservedTaskExceptionEventArgs args)
    {
        try
        {
            ToysLog.Error("crash", "未观察的任务异常", args.Exception.Flatten());
            args.SetObserved();
        }
        catch
        {
        }
    }
}
