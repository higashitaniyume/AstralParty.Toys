using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Windows;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;
using AstralParty.Toys.Services;

namespace AstralParty.Toys;

public partial class HybridWindow : Window
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    private readonly string _appDirectory = AppContext.BaseDirectory;

    /// <summary>
    /// 是否允许"开发回退"（exe 同目录放了 WebUI\ 时优先走磁盘页面）：只有 Debug 构建允许。
    /// Release 永远用内嵌资源——否则用户把新版 exe 覆盖到旧安装目录时，会静默地继续用那份旧页面。
    /// 改前端想免重编译，请用 Debug 构建（VS 默认/F5）。
    /// </summary>
    private static readonly bool AllowDiskWebRoot =
#if DEBUG
        true;
#else
        false;
#endif

    private readonly string _assetDirectory;
    private readonly IReadOnlyList<string> _materialDirectories;
    private readonly ILoggerFactory _loggerFactory;
    private readonly ILogger _logger;
    private readonly ILogger _appUpdateLogger;
    private readonly ILogger _modLogger;
    private readonly ILogger _workshopLogger;
    private readonly ILogger _skinsLogger;
    private readonly ILogger _replayLogger;
    private readonly ILogger _gameLogger;
    private readonly ILogger _accountLogger;
    private readonly ILogger _hubLogger;
    private readonly ILogger _mobileLogger;
    private readonly HomeDataService _homeDataService;
    private readonly SpeedhackManager _speedhackManager;
    private readonly ModManager _modManager;
    private readonly SkinManager _skinManager;
    private readonly ReplayLibraryService _libraryService;
    private readonly GameLibraryService _gameLibrary;
    private readonly AppUpdateService _appUpdateService;
    private readonly WorkshopService _workshopService;
    private readonly ForgeApiService _forgeApi;
    private readonly ResourceModManager _resourceModManager;
    private readonly CharacterSkinManager _characterSkins;
    private readonly AudioSkinSchemeManager _audioSkins;
    private readonly CharacterExportQueue _characterExports;
    private readonly Services.Skins.ContentPatcher.ContentPackManager _contentPacks;
    private readonly ReplayAnalysisSession _replaySession;
    private ReplayReport? _report;
    private readonly CancellationTokenSource _replayLifetime = new();
    private CoreWebView2Environment? _webEnvironment;
    private bool _webReady;
    private bool _webRootIsEmbedded;
    private readonly List<string> _pendingForwardedArgs = new();
    /// <summary>主界面启动失败的原始原因；打开引导页时显示给用户。</summary>
    private string? _startupFailure;
    /// <summary>WebView2 运行时环境变量设了却不可用时的说明，启动失败时一并带上。</summary>
    private string? _startupWarning;
    private readonly Dictionary<string, string> _replayLibrary = new(StringComparer.Ordinal);
    private CancellationTokenSource? _deepScanCts;
    /// <summary>回放下载的取消源：同一时刻只允许一个下载，见 <see cref="HandleReplayDownloadAsync"/>。</summary>
    private CancellationTokenSource? _replayDownloadCts;

    public HybridWindow(
        ILoggerFactory loggerFactory,
        HomeDataService homeDataService,
        SpeedhackManager speedhackManager,
        ModManager modManager,
        SkinManager skinManager,
        ReplayLibraryService libraryService,
        GameLibraryService gameLibrary,
        AppUpdateService appUpdateService,
        WorkshopService workshopService,
        ForgeApiService forgeApi,
        ResourceModManager resourceModManager,
        CharacterSkinManager characterSkins,
        AudioSkinSchemeManager audioSkins,
        CharacterExportQueue characterExports,
        Services.Skins.ContentPatcher.ContentPackManager contentPacks)
    {
        InitializeComponent();
        _loggerFactory = loggerFactory;
        _logger = loggerFactory.CreateLogger("AstralParty.Toys.HybridWindow");
        _appUpdateLogger = loggerFactory.CreateLogger("AstralParty.Toys.HybridWindow.AppUpdate");
        _modLogger = loggerFactory.CreateLogger("AstralParty.Toys.HybridWindow.Modding");
        _workshopLogger = loggerFactory.CreateLogger("AstralParty.Toys.HybridWindow.Workshop");
        _skinsLogger = loggerFactory.CreateLogger("AstralParty.Toys.HybridWindow.Skins");
        _replayLogger = loggerFactory.CreateLogger("AstralParty.Toys.HybridWindow.Replay");
        _gameLogger = loggerFactory.CreateLogger("AstralParty.Toys.HybridWindow.Game");
        _accountLogger = loggerFactory.CreateLogger("AstralParty.Toys.HybridWindow.Account");
        _hubLogger = loggerFactory.CreateLogger("AstralParty.Toys.HybridWindow.Hub");
        _mobileLogger = loggerFactory.CreateLogger("AstralParty.Toys.HybridWindow.Mobile");

        _assetDirectory = Path.Combine(_appDirectory, "Assets");
        _materialDirectories = MaterialSource.DiscoverAll(_appDirectory);
        _homeDataService = homeDataService;
        _speedhackManager = speedhackManager;
        _modManager = modManager;
        _skinManager = skinManager;
        _libraryService = libraryService;
        _replaySession = new ReplayAnalysisSession(language =>
            new ReplayAnalyzer(_appDirectory, _assetDirectory, _materialDirectories, language: language));
        _gameLibrary = gameLibrary;
        _appUpdateService = appUpdateService;
        _workshopService = workshopService;
        _forgeApi = forgeApi;
        _resourceModManager = resourceModManager;
        _characterSkins = characterSkins;
        _audioSkins = audioSkins;
        _characterExports = characterExports;
        _contentPacks = contentPacks;
        // 界面上的「运行日志」：每次写日志都转发一条给网页（Post 会自己切到 UI 线程）
        Services.ToysLog.Written += OnToysLogWritten;
        EventHandler onProcessExit = (_, _) => CleanupHubRoomOnExit();
        AppDomain.CurrentDomain.ProcessExit += onProcessExit;
        Closing += (_, _) => CleanupHubRoomOnExit();
        Closed += (_, _) =>
        {
            AppDomain.CurrentDomain.ProcessExit -= onProcessExit;
            Services.ToysLog.Written -= OnToysLogWritten;
            _replayLifetime.Cancel();
            _report?.Dispose();
            _report = null;
            _libraryService.Dispose();
            DisposeCpBundleImportSession();
            DisposeCutinResources();
            DisposeHub();
            DisposeForge();
        };
    }

    private async void Window_Loaded(object sender, RoutedEventArgs e)
    {
        try
        {
            ApplyStartupTheme();
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "应用启动主题失败：{Message}", ex.Message);
        }
        await InitializeWebViewAsync();
    }

    private async Task InitializeWebViewAsync()
    {
        try
        {
            var webRoot = Path.Combine(_appDirectory, EmbeddedWebStore.DirectoryName);
            // 开发回退：Debug 构建下 exe 同目录手动放一份 WebUI\ 就优先走磁盘（改完刷新即可见），
            // 否则用内嵌资源。Release 永远用内嵌资源，见 AllowDiskWebRoot 的说明。
            var useDiskWebRoot = AllowDiskWebRoot && File.Exists(Path.Combine(webRoot, "index.html"));
            if (!useDiskWebRoot && !EmbeddedWebStore.HasIndex)
                throw new FileNotFoundException(
                    "找不到 WebUI/index.html（内嵌资源里也没有）。", Path.Combine(webRoot, "index.html"));

            StartupDetail.Text = "初始化本地界面";
            // WebView2 的用户数据目录必须留在本地：里面有锁文件和缓存，不能跟着数据文件夹走。
            var userDataDirectory = ToysPaths.WebView2Directory;
            Directory.CreateDirectory(userDataDirectory);

            // 默认用系统安装的 Evergreen 运行时；设了 WEBVIEW2_BROWSER_EXECUTABLE_FOLDER
            // 就用该目录里的固定版本（便携版）运行时。见 WebView2Runtime。
            var runtime = WebView2Runtime.ResolveFromEnvironment();
            if (runtime.Warning is not null)
            {
                _startupWarning = runtime.Warning;
                // WebView2 加载器自己也会读这个变量，而且优先于 CreateAsync 的参数：
                // 不清掉的话「回退到系统运行时」不会生效，加载器仍会去那个无效目录找。
                Environment.SetEnvironmentVariable(WebView2Runtime.BrowserExecutableFolderVariable, null);
                ToysLog.Warn("web", $"{runtime.Warning}（已回退到系统安装的 WebView2 运行时）");
            }
            else if (runtime.UsesFixedVersion)
            {
                ToysLog.Info("web", $"使用指定目录的 WebView2 运行时：{runtime.BrowserExecutableFolder}");
            }

            _webEnvironment = await CoreWebView2Environment.CreateAsync(
                browserExecutableFolder: runtime.BrowserExecutableFolder,
                userDataFolder: userDataDirectory);
            ToysLog.Info("web", $"WebView2 运行时版本：{_webEnvironment.BrowserVersionString}");
            await WebView.EnsureCoreWebView2Async(_webEnvironment);
            if (useDiskWebRoot)
            {
                // 注意：被 SetVirtualHostNameToFolderMapping 映射过的域名不会触发 WebResourceRequested，
                // 所以磁盘映射与内嵌拦截这两条路是互斥的，按上面判定二选一。
                WebView.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    "app.aspatoys.hiynet.localhost", webRoot, CoreWebView2HostResourceAccessKind.DenyCors);
            }
            else
            {
                _webRootIsEmbedded = true;
                WebView.CoreWebView2.AddWebResourceRequestedFilter(
                    "https://app.aspatoys.hiynet.localhost/*", CoreWebView2WebResourceContext.All);
            }

            // 内嵌素材（PackedAssets）始终走拦截。
            // 关键：WebResourceRequested 是**单一事件**，AddWebResourceRequestedFilter 只决定"哪些请求会触发"；
            // 请求一旦触发，所有订阅者都会被调用，且共用同一个 Response 槽。所以页面和素材只能由同一个
            // 处理器按 host 分派——分成两个处理器的话，后一个会把前一个的响应覆盖成 404（实测：主文档被覆盖成 404，
            // 导航直接失败并落到 Chromium 错误页）。
            WebView.CoreWebView2.AddWebResourceRequestedFilter(
                "https://assets.aspatoys.hiynet.localhost/*", CoreWebView2WebResourceContext.Image);
            WebView.CoreWebView2.AddWebResourceRequestedFilter(
                "https://skins.aspatoys.hiynet.localhost/*", CoreWebView2WebResourceContext.Image);
            WebView.CoreWebView2.AddWebResourceRequestedFilter(
                "https://characters.aspatoys.hiynet.localhost/*", CoreWebView2WebResourceContext.Image);
            WebView.CoreWebView2.AddWebResourceRequestedFilter(
                "https://audio.aspatoys.hiynet.localhost/*", CoreWebView2WebResourceContext.All);
            WebView.CoreWebView2.AddWebResourceRequestedFilter(
                "https://contentpacks.aspatoys.hiynet.localhost/*", CoreWebView2WebResourceContext.All);
            WebView.CoreWebView2.AddWebResourceRequestedFilter(
                "https://media-preview.aspatoys.hiynet.localhost/*", CoreWebView2WebResourceContext.All);
            WebView.CoreWebView2.WebResourceRequested += EmbeddedRequested;
            for (var index = 0; index < _materialDirectories.Count; index++)
                WebView.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    $"materials{index}.aspatoys.hiynet.localhost", _materialDirectories[index], CoreWebView2HostResourceAccessKind.Allow);
            // 市场封面：宿主下载到本地缓存目录，页面只读这个虚拟域名。
            WorkshopService.EnsureCoverDirectory();
            WebView.CoreWebView2.SetVirtualHostNameToFolderMapping(
                "workshop.aspatoys.hiynet.localhost", WorkshopService.CoverDirectory, CoreWebView2HostResourceAccessKind.DenyCors);
            Directory.CreateDirectory(ToysPaths.HubAvatarCacheDirectory);
            WebView.CoreWebView2.SetVirtualHostNameToFolderMapping(
                "hubavatars.aspatoys.hiynet.localhost", ToysPaths.HubAvatarCacheDirectory, CoreWebView2HostResourceAccessKind.DenyCors);
            MapBackgroundHost();
            WebView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
            WebView.CoreWebView2.Settings.IsStatusBarEnabled = false;
            WebView.CoreWebView2.WebMessageReceived += WebMessageReceived;
            WebView.CoreWebView2.NewWindowRequested += (_, args) =>
            {
                args.Handled = true;
                TryOpenExternal(args.Uri);
            };
            WebView.CoreWebView2.NavigationStarting += (_, args) =>
            {
                _myAccountPageVisible = false;
                StopMyAccount();
                if (!args.Uri.StartsWith("https://app.aspatoys.hiynet.localhost/", StringComparison.OrdinalIgnoreCase))
                {
                    args.Cancel = true;
                    TryOpenExternal(args.Uri);
                }
            };
            WebView.CoreWebView2.ProcessFailed += (_, _) => { _webReady = false; _myAccountPageVisible = false; StopMyAccount(); };
            WebView.Source = new Uri("https://app.aspatoys.hiynet.localhost/index.html");
        }
        catch (Exception ex)
        {
            ToysLog.Error("web", "主界面启动失败", ex);
            StartupDetail.Text = $"主界面启动失败：{ex.Message}";
            ClassicButton.Visibility = Visibility.Visible;
            _startupFailure = _startupWarning is null ? ex.Message : $"{ex.Message}\n{_startupWarning}";
        }
    }


    private static string FormatBytes(long bytes)
    {
        if (bytes >= 1024 * 1024) return $"{bytes / 1024.0 / 1024.0:0.##} MB";
        if (bytes >= 1024) return $"{bytes / 1024.0:0.#} KB";
        return $"{bytes} B";
    }

    private static readonly JsonSerializerOptions WebReadOptions = new() { PropertyNameCaseInsensitive = true };

    /// <summary>
    /// 数据文件夹换了以后，把指向数据根的虚拟域名重新映射一次
    /// （市场封面在 cache\workshop，背景图在 backgrounds\，都在数据根下面）。
    /// </summary>
    private void RemapDataHosts()
    {
        if (WebView.CoreWebView2 is null) return;
        try
        {
            WorkshopService.EnsureCoverDirectory();
            WebView.CoreWebView2.SetVirtualHostNameToFolderMapping(
                "workshop.aspatoys.hiynet.localhost", WorkshopService.CoverDirectory, CoreWebView2HostResourceAccessKind.DenyCors);
            Directory.CreateDirectory(ToysPaths.HubAvatarCacheDirectory);
            WebView.CoreWebView2.SetVirtualHostNameToFolderMapping(
                "hubavatars.aspatoys.hiynet.localhost", ToysPaths.HubAvatarCacheDirectory, CoreWebView2HostResourceAccessKind.DenyCors);
            MapBackgroundHost();
        }
        catch (Exception ex)
        {
            ToysLog.Error("web", "重新映射数据目录失败", ex);
        }
    }

    private void Post(object message)
    {
        // 可能从后台线程调用（如深度扫描的进度回调）：WebView2 必须在 UI 线程上访问
        if (!Dispatcher.CheckAccess())
        {
            if (Dispatcher.HasShutdownStarted || Dispatcher.HasShutdownFinished) return;
            Dispatcher.BeginInvoke(() => Post(message));
            return;
        }
        SendToWebView(message, null);
    }

    private void SendToWebView(object? message, string? serialized)
    {
        Dispatcher.VerifyAccess();
        if (!_webReady || WebView.CoreWebView2 is null) return;
        try
        {
            WebView.CoreWebView2.PostWebMessageAsJson(serialized ?? JsonSerializer.Serialize(message, JsonOptions));
        }
        catch (Exception ex) when (ex is ObjectDisposedException or InvalidOperationException or System.Runtime.InteropServices.COMException)
        {
            _logger.LogTrace(ex, "窗口关闭期间忽略 WebView 消息发送");
        }
    }

    private void ClassicButton_Click(object sender, RoutedEventArgs e) => OpenClassicWindow();

    /// <summary>
    /// 打开引导页。主界面起不来基本都是 WebView2 运行时的问题，那一页会告诉用户怎么装。
    /// </summary>
    private void OpenClassicWindow()
    {
        var window = new MainWindow();
        window.ShowFailure(_startupFailure);
        Application.Current.MainWindow = window;
        window.Show();
        Close();
    }

    /// <summary>
    /// 立刻在调用线程上执行回调的 <see cref="IProgress{T}"/>。
    /// 用于「进度必须按顺序到达」的场合：<see cref="Progress{T}"/> 会把回调异步投递到 UI 上下文，
    /// 排在收尾消息之后到达的最后一个进度会让界面回退一格。
    /// </summary>
    private sealed class InlineProgress<T> : IProgress<T>
    {
        private readonly Action<T> _callback;

        public InlineProgress(Action<T> callback) => _callback = callback;

        public void Report(T value) => _callback(value);
    }
}
