namespace AstralParty.Toys.Services;

/// <summary>
/// 工具箱统一配置的落盘模型，对应 <c>AstralParty.Toys.Config.json</c>。
///
/// 只放"设置"：语言、主题、回放库、市场、更新、日志。高频写入的运行状态（游戏目录、加载器安装状态、
/// 变速器状态）仍然单独放在 <c>state\</c>，避免一次模组安装就重写整份配置、把损坏的波及面放大。
/// </summary>
public sealed class ToysConfig
{
    public int SchemaVersion { get; set; } = ToysConfigStore.CurrentSchemaVersion;

    public AppConfigSection App { get; set; } = new();

    public LoggingConfigSection Logging { get; set; } = new();

    public ReplayConfigSection Replay { get; set; } = new();

    public WorkshopConfigSection Workshop { get; set; } = new();

    public UpdateConfigSection Update { get; set; } = new();

    public MigrationConfigSection Migration { get; set; } = new();

    public MobileConfigSection Mobile { get; set; } = new();

    public HubConfigSection Hub { get; set; } = new();

    public MediaToolsConfigSection MediaTools { get; set; } = new();

    /// <summary>把外部写进来的值收拢到合法区间；文件被手改坏时也能继续用。</summary>
    public ToysConfig Normalize()
    {
        App ??= new AppConfigSection();
        Logging ??= new LoggingConfigSection();
        Replay ??= new ReplayConfigSection();
        Workshop ??= new WorkshopConfigSection();
        Update ??= new UpdateConfigSection();
        Migration ??= new MigrationConfigSection();
        Mobile ??= new MobileConfigSection();
        Mobile.AdbPath = (Mobile.AdbPath ?? "").Trim();
        Hub ??= new HubConfigSection();
        Hub.Normalize();
        MediaTools ??= new MediaToolsConfigSection();
        MediaTools.Normalize();

        App.Language = AppLanguage.Normalize(App.Language);
        App.Theme = string.Equals(App.Theme, "light", StringComparison.OrdinalIgnoreCase) ? "light" : "dark";
        App.HiddenSidebarPages = AppConfigSection.NormalizeHiddenSidebarPages(App.HiddenSidebarPages);
        App.ContentPatcherLegacyCheckDirs = AppConfigSection.NormalizeDirectoryPaths(App.ContentPatcherLegacyCheckDirs);

        Logging.Normalize();

        Replay.KeepInGame = Math.Clamp(Replay.KeepInGame, 1, ReplayServiceLimits.GameSlotCapacity);

        Workshop.Url = WorkshopService.NormalizeBaseUrl(Workshop.Url);
        Workshop.ConsentVersion = Math.Max(0, Workshop.ConsentVersion);

        Update.GitHubMirrorType = (Update.GitHubMirrorType ?? "").Trim().ToLowerInvariant();
        if (Update.GitHubMirrorType is not (GitHubMirrorHelper.TypeCnb or GitHubMirrorHelper.TypeDirect
            or GitHubMirrorHelper.TypeGhProxy or GitHubMirrorHelper.TypeGhFast or GitHubMirrorHelper.TypeCustom))
        {
            Update.GitHubMirrorType = GitHubMirrorHelper.DefaultMirrorType;
        }
        Update.CustomGitHubMirrorUrl = GitHubMirrorHelper.NormalizePrefix(Update.CustomGitHubMirrorUrl);
        Update.LastSeenAppVersion = (Update.LastSeenAppVersion ?? "").Trim();
        Update.LastSeenEmbeddedLoaderVersion = (Update.LastSeenEmbeddedLoaderVersion ?? "").Trim();

        SchemaVersion = ToysConfigStore.CurrentSchemaVersion;
        return this;
    }
}

public sealed class AppConfigSection
{
    /// <summary>可在设置中控制显示/隐藏的左侧边栏入口（按界面展示顺序，从「概览」到「移动设备」）。</summary>
    public static readonly IReadOnlyList<string> ManageableSidebarPages =
    [
        "home", "tools", "speedhack", "mods", "workshop", "skins", "profiles", "account", "hub", "devices"
    ];

    /// <summary>默认隐藏的左侧边栏入口。</summary>
    public static readonly IReadOnlyList<string> DefaultHiddenSidebarPages = ["hub"];

    /// <summary>界面与配表语言（zh-Hans, zh-Hant, en, ja）。</summary>
    public string Language { get; set; } = AppLanguage.SimplifiedChinese;

    /// <summary>启动画面用的深浅色（dark / light）。</summary>
    public string Theme { get; set; } = "dark";

    /// <summary>「我的账号」免责说明是否已同意。</summary>
    public bool MyAccountConsent { get; set; }

    /// <summary>
    /// 左侧边栏隐藏的入口列表。
    /// 为 <c>null</c> 表示尚未自定义（含旧版升级），归一化后采用默认值（仅隐藏 <c>hub</c>）；
    /// 显式空列表 <c>[]</c> 表示全部显示。
    /// </summary>
    public List<string>? HiddenSidebarPages { get; set; }

    /// <summary>已完成首次打开 Content Patcher 页旧版替换 Mod 自动切换检查的游戏目录列表。</summary>
    public List<string>? ContentPatcherLegacyCheckDirs { get; set; }

    public static List<string> NormalizeDirectoryPaths(IEnumerable<string>? dirs)
    {
        if (dirs is null) return [];
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var list = new List<string>();
        foreach (var raw in dirs)
        {
            var trimmed = (raw ?? "").Trim().TrimEnd('\\', '/');
            if (trimmed.Length > 0 && seen.Add(trimmed))
                list.Add(trimmed);
        }
        return list;
    }

    public static List<string> NormalizeHiddenSidebarPages(IEnumerable<string>? pages)
    {
        if (pages is null) return [.. DefaultHiddenSidebarPages];
        var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var raw in pages)
        {
            var trimmed = (raw ?? "").Trim();
            if (trimmed.Length > 0) set.Add(trimmed);
        }
        var normalized = new List<string>();
        foreach (var page in ManageableSidebarPages)
        {
            if (set.Contains(page)) normalized.Add(page);
        }
        return normalized;
    }
}

public sealed class LoggingConfigSection
{
    /// <summary>兼容字段：最低有效级别（trace / debug / info / warn / error / critical / none）。</summary>
    public string Level { get; set; } = "info";

    /// <summary>
    /// 勾选开启记录的日志级别集合（支持任意组合：trace / debug / info / warn / error / critical）。
    /// 为 null 表示旧版配置，归一化时自动按 <see cref="Level"/> 推导（该级别及以上全部开启）。
    /// </summary>
    public List<string>? EnabledLevels { get; set; }

    /// <summary>可选的按功能模块独立级别覆盖（例如 Workshop -> debug、Mobile -> trace）。</summary>
    public Dictionary<string, string>? CategoryLevels { get; set; }

    /// <summary>日志保留天数。</summary>
    public int RetentionDays { get; set; } = ToysLog.DefaultRetentionDays;

    /// <summary>单次启动日志文件的上限字节数，超了自动分卷。</summary>
    public long MaxFileBytes { get; set; } = ToysLog.DefaultMaxFileBytes;

    public void Normalize()
    {
        var fallback = ToysLog.NormalizeLevel(Level);
        var normalizedEnabled = ToysLog.NormalizeEnabledLevels(EnabledLevels, fallback);
        EnabledLevels = normalizedEnabled;
        Level = normalizedEnabled.Count > 0 ? normalizedEnabled[0] : "none";
        CategoryLevels = ToysLog.NormalizeCategoryLevels(CategoryLevels);
        RetentionDays = Math.Clamp(RetentionDays, 1, 365);
        MaxFileBytes = Math.Clamp(MaxFileBytes, 256 * 1024, 256L * 1024 * 1024);
    }
}

public sealed class ReplayConfigSection
{
    /// <summary>开启后每次刷新列表都会自动把游戏目录里超出保留名额的旧回放归档进库。</summary>
    public bool AutoMaintain { get; set; }

    /// <summary>游戏目录里保留的最新回放数量。</summary>
    public int KeepInGame { get; set; } = ReplayServiceLimits.GameSlotCapacity;
}

public sealed class WorkshopConfigSection
{
    /// <summary>市场地址（Forge 公共站点根地址）。</summary>
    public string Url { get; set; } = WorkshopService.DefaultBaseUrl;

    /// <summary>已同意的市场免责说明版本；小于当前版本时进入市场会先询问。</summary>
    public int ConsentVersion { get; set; }

    /// <summary>同意时间（UTC）。</summary>
    public DateTimeOffset? ConsentAtUtc { get; set; }

    /// <summary>市场下载并发线程数（1–16，默认 8；支持断点续传）。</summary>
    public int DownloadThreads { get; set; } = 8;

    /// <summary>按 Forge 站点地址隔离保存的 DPAPI 加密会话。</summary>
    public Dictionary<string, ForgeStoredSession> ForgeSessions { get; set; } = new(StringComparer.OrdinalIgnoreCase);
}

public sealed class ForgeStoredSession
{
    /// <summary>Windows DPAPI 加密后的 PAT（Base64）。</summary>
    public string ProtectedTokenBase64 { get; set; } = "";
    public long TokenId { get; set; }
    public string TokenName { get; set; } = "";
    public string Scope { get; set; } = "full";
    public DateTimeOffset? ExpiresAtUtc { get; set; }
    public long UserId { get; set; }
    public long PublicUid { get; set; }
    public string DisplayName { get; set; } = "";
    public string Handle { get; set; } = "";
    public string AvatarUrl { get; set; } = "";
    public string Role { get; set; } = "user";
    public DateTimeOffset SavedAtUtc { get; set; }
}

public sealed class UpdateConfigSection
{
    public bool AutoCheck { get; set; } = true;
    public bool AutoDownload { get; set; }
    public bool AutoInstall { get; set; }

    /// <summary>发现新版本、更新完毕或首次安装时自动弹窗展示更新日志。</summary>
    public bool AutoChangelogPopup { get; set; } = true;

    /// <summary>上次已展示/确认更新日志的工具箱版本号（空串代表尚未记录，即全新安装或老版本升级）。</summary>
    public string LastSeenAppVersion { get; set; } = "";

    /// <summary>上次已知晓的随包内置加载器版本号。</summary>
    public string LastSeenEmbeddedLoaderVersion { get; set; } = "";

    /// <summary>gh-proxy / ghfast / custom / direct。</summary>
    public string GitHubMirrorType { get; set; } = GitHubMirrorHelper.DefaultMirrorType;

    public string CustomGitHubMirrorUrl { get; set; } = "";
}

public sealed class MigrationConfigSection
{
    /// <summary>旧布局迁移完成时间（UTC）。为空表示还没迁移过。</summary>
    public DateTimeOffset? CompletedUtc { get; set; }

    /// <summary>迁移来源目录，便于排查。</summary>
    public string FromRoot { get; set; } = "";
}

public sealed class MobileConfigSection
{
    /// <summary>玩家指定的 adb.exe 绝对路径；为空时自动按 SDK / PATH 查找。</summary>
    public string AdbPath { get; set; } = "";
}

public sealed class MediaToolsConfigSection
{
    /// <summary>玩家指定的 ffmpeg.exe 绝对路径；为空时自动按环境变量 / tools 目录 / PATH 查找。</summary>
    public string FfmpegPath { get; set; } = "";

    /// <summary>玩家指定的 ffprobe.exe 绝对路径；为空时自动与 ffmpeg 同目录或从 PATH 查找。</summary>
    public string FfprobePath { get; set; } = "";

    public void Normalize()
    {
        FfmpegPath = (FfmpegPath ?? "").Trim().Trim('"');
        FfprobePath = (FfprobePath ?? "").Trim().Trim('"');
    }
}

public sealed class HubConfigSection
{
    public const string DefaultServerUrl = "https://connect.hiynet.com";

    /// <summary>组队大厅后端服务根地址（默认 connect.hiynet.com）。</summary>
    public string ServerUrl { get; set; } = DefaultServerUrl;

    /// <summary>当前选择的区服（cn / int）。</summary>
    public string ActiveRegion { get; set; } = "cn";

    /// <summary>上次登录的大厅用户 ID。</summary>
    public string UserId { get; set; } = "";

    /// <summary>上次登录的昵称缓存。</summary>
    public string DisplayName { get; set; } = "";

    /// <summary>使用当前 Windows 用户 DPAPI 加密后的 hubToken（Base64）。</summary>
    public string ProtectedTokenBase64 { get; set; } = "";

    /// <summary>令牌过期时间（Unix 毫秒）。</summary>
    public long TokenExpiresAt { get; set; }

    public void Normalize()
    {
        ServerUrl = NormalizeServerUrl(ServerUrl);
        ActiveRegion = string.Equals(ActiveRegion?.Trim(), "int", StringComparison.OrdinalIgnoreCase) ? "int" : "cn";
        UserId = (UserId ?? "").Trim();
        DisplayName = (DisplayName ?? "").Trim();
        ProtectedTokenBase64 = (ProtectedTokenBase64 ?? "").Trim();
        if (TokenExpiresAt < 0) TokenExpiresAt = 0;
    }

    public static string NormalizeServerUrl(string? raw)
    {
        var text = (raw ?? "").Trim().TrimEnd('/');
        if (text.Length == 0) return DefaultServerUrl;
        if (!text.Contains("://", StringComparison.Ordinal))
        {
            text = text.StartsWith("127.0.0.1", StringComparison.Ordinal) ||
                   text.StartsWith("localhost", StringComparison.OrdinalIgnoreCase)
                ? "http://" + text
                : "https://" + text;
        }

        if (!Uri.TryCreate(text, UriKind.Absolute, out var uri)) return DefaultServerUrl;
        if (string.Equals(uri.Scheme, "https", StringComparison.OrdinalIgnoreCase))
            return text.TrimEnd('/');
        if (string.Equals(uri.Scheme, "http", StringComparison.OrdinalIgnoreCase) &&
            (uri.IsLoopback || string.Equals(uri.Host, "localhost", StringComparison.OrdinalIgnoreCase) ||
             string.Equals(uri.Host, "127.0.0.1", StringComparison.Ordinal)))
            return text.TrimEnd('/');

        return DefaultServerUrl;
    }
}

/// <summary>
/// 回放库的常量。放在这里而不是 <c>ReplayLibraryService</c> 上，是为了让配置模型不必依赖那个大服务的静态成员。
/// </summary>
public static class ReplayServiceLimits
{
    /// <summary>游戏客户端写死的本地回放席位上限（Global 配置 MAX_BATTLE_RECORDS）。</summary>
    public const int GameSlotCapacity = 10;
}
