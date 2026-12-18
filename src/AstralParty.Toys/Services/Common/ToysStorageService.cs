using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text.Json;
using AstralParty.Toys.Services.Game;
using Microsoft.Win32.SafeHandles;

namespace AstralParty.Toys.Services.Common;

public sealed record ToysStorageItem(
    string Id,
    string Group,
    string Title,
    string Description,
    string Path,
    long Bytes,
    long ApparentBytes,
    int FileCount,
    bool Exists,
    bool SafeToClean,
    bool DefaultSelected,
    string Risk,
    string? BlockedReason,
    string? LatestWriteTime,
    bool IsHardLinked = false,
    int HardLinkFileCount = 0,
    long HardLinkBytes = 0,
    int JunctionCount = 0,
    string? Notice = null,
    bool DirectDeleteOnly = false);

public sealed record ModLoaderStorageStatus(
    bool Available,
    bool Installed,
    string? Error,
    string? GameDirectory,
    string? LoaderRoot,
    long TotalBytes,
    long ReclaimableBytes,
    IReadOnlyList<ToysStorageItem> Items);

public sealed record ToysStorageStatus(
    bool Available,
    string? Error,
    string DataRoot,
    string LocalRoot,
    long TotalBytes,
    long ReclaimableBytes,
    bool GameRunning,
    IReadOnlyList<ToysStorageItem> Items,
    ModLoaderStorageStatus? ModLoader = null);

public sealed record ToysStorageCleanResult(
    bool Ok,
    bool Cancelled,
    string Message,
    long FreedBytes,
    int DeletedFiles,
    string? Warning = null,
    ToysStorageStatus? Status = null);

/// <summary>
/// 扫描与清理 AstralParty.Toys 自身的所有存储目录：
/// - %LOCALAPPDATA%\AstralParty.Toys（WebView2 缓存、多开实例外壳 [硬链接 + 目录联接]、旧本地残留）
/// - 文档\AstralParty.Toys（市场缓存、头像缓存、日志、回放、自定义背景、安装历史、内置工具、移动载荷、变速器、配置）
/// - 旧版残留（文档\AstralPartyReplays、%APPDATA%\AstralParty.Toys、%TEMP%\.net\AstralParty.Toys）
/// </summary>
public static class ToysStorageService
{
    public const string ItemWebView2 = "toys_webview2";
    public const string ItemInstances = "toys_instances";
    public const string ItemLocalLegacy = "toys_local_legacy";
    public const string ItemTempExtract = "toys_temp_extract";

    public const string ItemCacheWorkshop = "toys_cache_workshop";
    public const string ItemCacheHubAvatars = "toys_cache_hub";
    public const string ItemCacheOther = "toys_cache_other";
    public const string ItemLogs = "toys_logs";
    public const string ItemReplays = "toys_replays";
    public const string ItemBackgrounds = "toys_backgrounds";
    public const string ItemInstallHistory = "toys_install_history";
    public const string ItemTools = "toys_tools";
    public const string ItemMobile = "toys_mobile";
    public const string ItemSpeedhack = "toys_speedhack";
    public const string ItemStateConfig = "toys_state_config";
    public const string ItemRootOther = "toys_root_other";

    public const string ItemLegacyDocs = "toys_legacy_docs";
    public const string ItemLegacyRoaming = "toys_legacy_roaming";

    public const string ItemModLoaderMods = "ml_mods";
    public const string ItemModLoaderDisabledMods = "ml_disabled_mods";
    public const string ItemModLoaderContentPacks = "ml_content_packs";
    public const string ItemModLoaderSkins = "ml_skins";
    public const string ItemModLoaderCharacterSkins = "ml_character_skins";
    public const string ItemModLoaderAudioSchemes = "ml_audio_schemes";
    public const string ItemModLoaderAudioCache = "ml_audio_cache";
    public const string ItemModLoaderPrism = "ml_prism";
    public const string ItemModLoaderData = "ml_data";
    public const string ItemModLoaderLogs = "ml_logs";
    public const string ItemModLoaderDumps = "ml_dumps";
    public const string ItemModLoaderConfigsBak = "ml_configs_bak";
    public const string ItemModLoaderRuntime = "ml_runtime";
    public const string ItemModLoaderOther = "ml_other";

    private sealed record ModLoaderSubdirSpec(
        string Id,
        string FolderName,
        string Title,
        string Description,
        bool SafeToClean,
        bool DefaultSelected,
        string Risk,
        string? BlockedReason = null,
        string? Notice = null);

    private static readonly ModLoaderSubdirSpec[] ModLoaderSubdirSpecs =
    {
        new(
            ItemModLoaderMods,
            "mods",
            "已启用模组与配置 (mods)",
            "当前已启用的托管模组 DLL、配置及随包资源；如需停用或移除请在「模组」页面管理。",
            SafeToClean: false,
            DefaultSelected: false,
            Risk: "protected",
            BlockedReason: "已安装模组请在「模组」页面停用或卸载，避免破坏配置与安装清单。"),
        new(
            ItemModLoaderDisabledMods,
            "disabled_mods",
            "已停用模组 (disabled_mods)",
            "已停用但保留文件与配置的模组目录；可在「模组」页面重新启用或卸载。",
            SafeToClean: false,
            DefaultSelected: false,
            Risk: "protected",
            BlockedReason: "请通过「模组」页面管理停用的模组。"),
        new(
            ItemModLoaderContentPacks,
            "content-packs",
            "Content Patcher 内容包 (content-packs)",
            "统一内容包（卡面、角色立绘/动作图集/技能演出、音效/BGM 等自定义资源包）；请在「自定义 → Content Patcher」页面管理。",
            SafeToClean: false,
            DefaultSelected: false,
            Risk: "protected",
            BlockedReason: "Content Patcher 内容包属于用户资源，请在「自定义 → Content Patcher」页面启用、停用或删除。"),
        new(
            ItemModLoaderSkins,
            "skins",
            "卡牌自定义皮肤 (skins)",
            "卡面皮肤方案及默认卡面素材库（default）；请在「自定义 → 卡牌」页面管理。",
            SafeToClean: false,
            DefaultSelected: false,
            Risk: "protected",
            BlockedReason: "卡面方案属于用户资源，请在「自定义 → 卡牌」页面管理。"),
        new(
            ItemModLoaderCharacterSkins,
            "character-skins",
            "角色自定义皮肤 (character-skins)",
            "角色立绘与外观皮肤方案资源；请在「自定义 → 角色」页面管理。",
            SafeToClean: false,
            DefaultSelected: false,
            Risk: "protected",
            BlockedReason: "角色皮肤请在「自定义 → 角色」页面管理。"),
        new(
            ItemModLoaderAudioSchemes,
            "audio-schemes",
            "自定义音效方案 (audio-schemes)",
            "自定义语音与音效替换方案文件；请在「自定义 → 音效」页面管理。",
            SafeToClean: false,
            DefaultSelected: false,
            Risk: "protected",
            BlockedReason: "音效方案请在「自定义 → 音效」页面管理。"),
        new(
            ItemModLoaderAudioCache,
            "audio-cache",
            "原版音频提取与试听缓存 (audio-cache)",
            "试听或导出游戏原版音频时按需转换缓存的 OGG/WAV 与索引文件；清理后试听时会自动重新提取。",
            SafeToClean: true,
            DefaultSelected: false,
            Risk: "safe"),
        new(
            ItemModLoaderPrism,
            "prism",
            "Prism 资源模组 (prism)",
            "Addressables 资源覆写与贴图/模型模组包；请在「自定义 → 资源模组」页面管理。",
            SafeToClean: false,
            DefaultSelected: false,
            Risk: "protected",
            BlockedReason: "资源模组请在「自定义 → 资源模组」页面管理。"),
        new(
            ItemModLoaderData,
            "data",
            "模组运行数据 (data)",
            "工坊内容与模组本地运行时数据（如主页背景资源等）。",
            SafeToClean: false,
            DefaultSelected: false,
            Risk: "protected",
            BlockedReason: "模组运行数据受保护，请打开目录核对或在对应功能页管理。"),
        new(
            ItemModLoaderLogs,
            "logs",
            "加载器与模组日志 (logs)",
            "CesiumLoader 代理、引导及模组历史运行日志；清理时会自动跳过游戏正在写入的日志文件。",
            SafeToClean: true,
            DefaultSelected: false,
            Risk: "safe",
            Notice: "正在被游戏进程占用的当前日志会自动跳过。"),
        new(
            ItemModLoaderDumps,
            "dumps",
            "崩溃转储文件 (dumps)",
            "游戏或加载器异常退出时保存的诊断转储（.dmp），通常体积较大，确认无需排障后可安全清理。",
            SafeToClean: true,
            DefaultSelected: true,
            Risk: "safe"),
        new(
            ItemModLoaderConfigsBak,
            "configs.bak",
            "旧版配置迁移备份 (configs.bak)",
            "加载器 4.0.0 将集中配置迁往各模组目录后留下的旧配置备份；确认当前模组配置正常后可清理。",
            SafeToClean: true,
            DefaultSelected: false,
            Risk: "caution"),
    };

    private static readonly string[] WebView2CleanableSubPaths =
    {
        Path.Combine("EBWebView", "Default", "Cache"),
        Path.Combine("EBWebView", "Default", "Code Cache"),
        Path.Combine("EBWebView", "Default", "GPUCache"),
        Path.Combine("EBWebView", "Default", "GrShaderCache"),
        Path.Combine("EBWebView", "Default", "GraphiteDawnCache"),
        Path.Combine("EBWebView", "Default", "DawnGraphiteCache"),
        Path.Combine("EBWebView", "Default", "DawnWebGPUCache"),
        Path.Combine("EBWebView", "Default", "Service Worker", "CacheStorage"),
        Path.Combine("EBWebView", "Default", "Service Worker", "ScriptCache"),
        Path.Combine("EBWebView", "GrShaderCache"),
        Path.Combine("EBWebView", "GraphiteDawnCache"),
        Path.Combine("EBWebView", "ShaderCache"),
        Path.Combine("EBWebView", "Crashpad", "reports"),
    };

    private sealed class DirectoryScanStats
    {
        public long UniqueBytes { get; set; }
        public long ApparentBytes { get; set; }
        public int FileCount { get; set; }
        public int HardLinkFileCount { get; set; }
        public long HardLinkBytes { get; set; }
        public int JunctionCount { get; set; }
        public DateTime LatestUtc { get; set; } = DateTime.MinValue;
        public readonly HashSet<(ulong Volume, ulong Index)> SeenInodes = new();
    }

    public static ToysStorageStatus Inspect(
        string? gameDirectory = null,
        string? dataRoot = null,
        string? localDataRoot = null,
        string? legacyDocumentsRoot = null,
        string? legacyRoamingRoot = null,
        string? tempRoot = null,
        string? currentBaseDir = null,
        Func<bool>? isGameRunning = null)
    {
        var resolvedDataRoot = Path.GetFullPath(string.IsNullOrWhiteSpace(dataRoot) ? ToysPaths.Root : dataRoot.Trim());
        var resolvedLocalRoot = Path.GetFullPath(string.IsNullOrWhiteSpace(localDataRoot) ? ToysPaths.LocalDataRoot : localDataRoot.Trim());
        var resolvedLegacyDocs = Path.GetFullPath(string.IsNullOrWhiteSpace(legacyDocumentsRoot) ? ToysPaths.LegacyDocumentsRoot : legacyDocumentsRoot.Trim());
        var resolvedLegacyRoaming = Path.GetFullPath(string.IsNullOrWhiteSpace(legacyRoamingRoot) ? ToysPaths.LegacyRoamingRoot : legacyRoamingRoot.Trim());
        var resolvedTempRoot = Path.GetFullPath(string.IsNullOrWhiteSpace(tempRoot) ? Path.GetTempPath() : tempRoot.Trim());
        var resolvedBaseDir = Path.TrimEndingDirectorySeparator(Path.GetFullPath(
            string.IsNullOrWhiteSpace(currentBaseDir) ? AppContext.BaseDirectory : currentBaseDir.Trim()));

        var running = GameDataMigrationService.SafeCheckRunning(gameDirectory, isGameRunning);
        var items = new List<ToysStorageItem>();

        // ---------------- 1. Local (%LOCALAPPDATA%\AstralParty.Toys) ----------------
        var webView2Dir = Path.Combine(resolvedLocalRoot, "WebView2");
        items.Add(BuildStandardDirItem(
            id: ItemWebView2,
            group: "local",
            title: "WebView2 网页与脚本缓存",
            description: "界面渲染引擎产生的磁盘缓存、着色器与代码缓存；清理时会自动跳过当前正在占用的锁文件，下次启动自动重建。",
            path: webView2Dir,
            safeToClean: true,
            defaultSelected: true,
            risk: "safe",
            blockedReason: null,
            notice: "使用内置浏览引擎缓存清理 + 安全删除缓存子目录，不经过回收站且不会丢失任何配置。",
            directDeleteOnly: true));

        var instancesDir = Path.Combine(resolvedLocalRoot, "instances");
        items.Add(BuildInstancesItem(instancesDir, running));

        var localLegacyTargets = CollectLocalLegacyPaths(resolvedLocalRoot, resolvedDataRoot);
        if (localLegacyTargets.Count > 0)
        {
            var stats = ScanEntries(localLegacyTargets, countAllHardLinksAsShared: false);
            if (stats.UniqueBytes > 0 || stats.FileCount > 0)
            {
                items.Add(new ToysStorageItem(
                    Id: ItemLocalLegacy,
                    Group: "local",
                    Title: "本地旧版缓存与多余文件",
                    Description: "LocalAppData 下的旧版封面缓存（workshop-covers）或未识别的遗留文件夹。",
                    Path: resolvedLocalRoot,
                    Bytes: stats.UniqueBytes,
                    ApparentBytes: stats.ApparentBytes,
                    FileCount: stats.FileCount,
                    Exists: true,
                    SafeToClean: true,
                    DefaultSelected: stats.UniqueBytes > 0,
                    Risk: "safe",
                    BlockedReason: null,
                    LatestWriteTime: FormatDate(stats.LatestUtc)));
            }
        }

        var oldTempDirs = CollectOldTempExtractDirs(resolvedTempRoot, resolvedBaseDir);
        if (oldTempDirs.Count > 0)
        {
            var stats = ScanEntries(oldTempDirs, countAllHardLinksAsShared: false);
            if (stats.UniqueBytes > 0 || stats.FileCount > 0)
            {
                items.Add(new ToysStorageItem(
                    Id: ItemTempExtract,
                    Group: "legacy",
                    Title: "单文件旧版本临时解压残留",
                    Description: "此前版本运行时在系统 Temp\\.net\\AstralParty.Toys 留下的已退出旧副本，当前正在使用的版本会自动排除。",
                    Path: Path.Combine(resolvedTempRoot, ".net", "AstralParty.Toys"),
                    Bytes: stats.UniqueBytes,
                    ApparentBytes: stats.ApparentBytes,
                    FileCount: stats.FileCount,
                    Exists: true,
                    SafeToClean: true,
                    DefaultSelected: true,
                    Risk: "safe",
                    BlockedReason: null,
                    LatestWriteTime: FormatDate(stats.LatestUtc)));
            }
        }

        // ---------------- 2. Documents Data Root (ToysPaths.Root) ----------------
        var cacheDir = Path.Combine(resolvedDataRoot, ToysPaths.CacheFolderName);
        var workshopCacheDir = Path.Combine(cacheDir, "workshop");
        items.Add(BuildStandardDirItem(
            id: ItemCacheWorkshop,
            group: "documents",
            title: "工坊封面与贴纸缓存",
            description: "创意工坊预览图、表情贴纸与下载断点临时缓存，删除后浏览工坊时会自动重新拉取。",
            path: workshopCacheDir,
            safeToClean: true,
            defaultSelected: true,
            risk: "safe",
            blockedReason: null));

        var hubAvatarDir = Path.Combine(cacheDir, "hub-avatars");
        items.Add(BuildStandardDirItem(
            id: ItemCacheHubAvatars,
            group: "documents",
            title: "组队大厅头像缓存",
            description: "大厅成员与联机房间缓存的头像图片，删除后会在需要时重新获取。",
            path: hubAvatarDir,
            safeToClean: true,
            defaultSelected: true,
            risk: "safe",
            blockedReason: null));

        var otherCachePaths = CollectRemainderEntries(cacheDir, new[] { "workshop", "hub-avatars" });
        if (otherCachePaths.Count > 0)
        {
            var stats = ScanEntries(otherCachePaths, countAllHardLinksAsShared: false);
            if (stats.UniqueBytes > 0 || stats.FileCount > 0)
            {
                items.Add(new ToysStorageItem(
                    Id: ItemCacheOther,
                    Group: "documents",
                    Title: "其他缓存目录文件",
                    Description: "位于工具 cache 根目录下的其余缓存与临时文件。",
                    Path: cacheDir,
                    Bytes: stats.UniqueBytes,
                    ApparentBytes: stats.ApparentBytes,
                    FileCount: stats.FileCount,
                    Exists: true,
                    SafeToClean: true,
                    DefaultSelected: true,
                    Risk: "safe",
                    BlockedReason: null,
                    LatestWriteTime: FormatDate(stats.LatestUtc)));
            }
        }

        items.Add(BuildStandardDirItem(
            id: ItemLogs,
            group: "documents",
            title: "工具运行日志 (logs)",
            description: "历史诊断与排障日志文件；正在写入的当前日志文件会自动跳过。",
            path: Path.Combine(resolvedDataRoot, ToysPaths.LogsFolderName),
            safeToClean: true,
            defaultSelected: false,
            risk: "safe",
            blockedReason: null));

        items.Add(BuildStandardDirItem(
            id: ItemReplays,
            group: "documents",
            title: "回放归档与索引 (replays)",
            description: "由工具托管保存的对局回放文件及分析索引。清理前请确认无需保留，或先自行备份重要回放。",
            path: Path.Combine(resolvedDataRoot, ToysPaths.ReplaysFolderName),
            safeToClean: true,
            defaultSelected: false,
            risk: "caution",
            blockedReason: null));

        items.Add(BuildStandardDirItem(
            id: ItemBackgrounds,
            group: "documents",
            title: "自定义壁纸与主题资源 (backgrounds)",
            description: "上传到工具背景与主页背景页面的本地图片与动画资源。",
            path: Path.Combine(resolvedDataRoot, ToysPaths.BackgroundsFolderName),
            safeToClean: true,
            defaultSelected: false,
            risk: "caution",
            blockedReason: null));

        items.Add(BuildStandardDirItem(
            id: ItemInstallHistory,
            group: "documents",
            title: "模组与加载器安装历史 (install-history)",
            description: "用于判断文件归属、卸载与安全回滚历史版本的发布包快照。删除后已装加载器将无法精确按历史回滚。",
            path: Path.Combine(resolvedDataRoot, ToysPaths.InstallHistoryFolderName),
            safeToClean: true,
            defaultSelected: false,
            risk: "warning",
            blockedReason: null));

        items.Add(BuildStandardDirItem(
            id: ItemTools,
            group: "documents",
            title: "内置辅助工具 (tools)",
            description: "工具下载的 ffmpeg 等外部处理组件，清理后涉及视频/转码功能时需重新下载。",
            path: Path.Combine(resolvedDataRoot, ToysPaths.ToolsFolderName),
            safeToClean: true,
            defaultSelected: false,
            risk: "caution",
            blockedReason: null));

        items.Add(BuildStandardDirItem(
            id: ItemMobile,
            group: "documents",
            title: "移动设备载荷缓存 (mobile)",
            description: "Android / iOS 移动端部署所需的本地解压载荷包与安装状态缓存，清理后连接移动端时会重新准备。",
            path: Path.Combine(resolvedDataRoot, "mobile"),
            safeToClean: true,
            defaultSelected: false,
            risk: "caution",
            blockedReason: null));

        items.Add(BuildStandardDirItem(
            id: ItemSpeedhack,
            group: "documents",
            title: "变速器预设文件 (speedhack)",
            description: "保存的全局变速热键与倍率主配置；清理后会恢复默认规则。",
            path: Path.Combine(resolvedDataRoot, ToysPaths.SpeedhackFolderName),
            safeToClean: true,
            defaultSelected: false,
            risk: "warning",
            blockedReason: null));

        var protectedPaths = CollectProtectedPaths(resolvedDataRoot);
        var protectedStats = ScanEntries(protectedPaths, countAllHardLinksAsShared: false);
        items.Add(new ToysStorageItem(
            Id: ItemStateConfig,
            Group: "documents",
            Title: "核心配置与状态档案 (state & Config)",
            Description: "包含游戏目录登记、模组方案预设、加载器状态、语言与设置项。该分类受保护，不提供一键删除。",
            Path: Path.Combine(resolvedDataRoot, ToysPaths.StateFolderName),
            Bytes: protectedStats.UniqueBytes,
            ApparentBytes: protectedStats.ApparentBytes,
            FileCount: protectedStats.FileCount,
            Exists: protectedPaths.Count > 0,
            SafeToClean: false,
            DefaultSelected: false,
            Risk: "protected",
            BlockedReason: "核心配置与状态档案受系统保护，避免误删导致游戏目录与预设方案丢失。",
            LatestWriteTime: FormatDate(protectedStats.LatestUtc)));

        var knownRootEntries = new[]
        {
            ToysPaths.CacheFolderName,
            ToysPaths.LogsFolderName,
            ToysPaths.ReplaysFolderName,
            ToysPaths.BackgroundsFolderName,
            ToysPaths.InstallHistoryFolderName,
            ToysPaths.ToolsFolderName,
            "mobile",
            ToysPaths.SpeedhackFolderName,
            ToysPaths.StateFolderName,
            ToysPaths.ConfigFileName,
            ToysPaths.ConfigFileName + ".bak",
            ToysPaths.ConfigFileName + ".tmp",
            "hub-active-room.json",
        };
        var otherRootPaths = CollectRemainderEntries(resolvedDataRoot, knownRootEntries);
        if (otherRootPaths.Count > 0)
        {
            var stats = ScanEntries(otherRootPaths, countAllHardLinksAsShared: false);
            if (stats.UniqueBytes > 0 || stats.FileCount > 0)
            {
                items.Add(new ToysStorageItem(
                    Id: ItemRootOther,
                    Group: "documents",
                    Title: "数据根目录内其他自定义文件",
                    Description: "用户在工具数据根目录下自行存放的其他文件或文件夹（不提供自动删除，可点打开手动整理）。",
                    Path: resolvedDataRoot,
                    Bytes: stats.UniqueBytes,
                    ApparentBytes: stats.ApparentBytes,
                    FileCount: stats.FileCount,
                    Exists: true,
                    SafeToClean: false,
                    DefaultSelected: false,
                    Risk: "protected",
                    BlockedReason: "未在预设白名单内的目录不支持一键删除，请打开目录手动核对。",
                    LatestWriteTime: FormatDate(stats.LatestUtc)));
            }
        }

        // ---------------- 3. Legacy directories ----------------
        if (!ToysMigration.IsSamePath(resolvedLegacyDocs, resolvedDataRoot) && Directory.Exists(resolvedLegacyDocs))
        {
            items.Add(BuildStandardDirItem(
                id: ItemLegacyDocs,
                group: "legacy",
                title: "旧版文档数据目录 (AstralPartyReplays)",
                description: "早期版本的遗留数据目录；确认当前工具数据已正常迁移后可清理释放空间。",
                path: resolvedLegacyDocs,
                safeToClean: true,
                defaultSelected: false,
                risk: "caution",
                blockedReason: null));
        }

        if (!ToysMigration.IsSamePath(resolvedLegacyRoaming, resolvedDataRoot) && Directory.Exists(resolvedLegacyRoaming))
        {
            items.Add(BuildStandardDirItem(
                id: ItemLegacyRoaming,
                group: "legacy",
                title: "旧版 Roaming 配置目录",
                description: "%APPDATA%\\AstralParty.Toys 下的早期版本旧数据残留。",
                path: resolvedLegacyRoaming,
                safeToClean: true,
                defaultSelected: false,
                risk: "caution",
                blockedReason: null));
        }

        var totalBytes = items.Sum(i => Math.Max(0, i.Bytes));
        var reclaimableBytes = items.Where(i => i.SafeToClean).Sum(i => Math.Max(0, i.Bytes));
        var modLoader = InspectModLoader(gameDirectory);

        return new ToysStorageStatus(
            Available: true,
            Error: null,
            DataRoot: resolvedDataRoot,
            LocalRoot: resolvedLocalRoot,
            TotalBytes: totalBytes,
            ReclaimableBytes: reclaimableBytes,
            GameRunning: running,
            Items: items,
            ModLoader: modLoader);
    }

    public static async Task<ToysStorageCleanResult> CleanAsync(
        IReadOnlyCollection<string> selectedItemIds,
        bool toRecycleBin = false,
        Func<Task>? clearWebViewCacheAsync = null,
        IProgress<GameDataMigrationProgress>? progress = null,
        CancellationToken cancellationToken = default,
        string? gameDirectory = null,
        string? dataRoot = null,
        string? localDataRoot = null,
        string? legacyDocumentsRoot = null,
        string? legacyRoamingRoot = null,
        string? tempRoot = null,
        string? currentBaseDir = null,
        Func<bool>? isGameRunning = null)
    {
        cancellationToken.ThrowIfCancellationRequested();

        var initial = Inspect(
            gameDirectory,
            dataRoot,
            localDataRoot,
            legacyDocumentsRoot,
            legacyRoamingRoot,
            tempRoot,
            currentBaseDir,
            isGameRunning);

        var selectedSet = new HashSet<string>(selectedItemIds ?? Array.Empty<string>(), StringComparer.OrdinalIgnoreCase);
        var allInspectItems = initial.Items.Concat(initial.ModLoader?.Items ?? Array.Empty<ToysStorageItem>());
        var targets = allInspectItems.Where(i => selectedSet.Contains(i.Id) && i.SafeToClean && i.Exists).ToList();
        if (targets.Count == 0)
        {
            return new ToysStorageCleanResult(
                Ok: false,
                Cancelled: false,
                Message: "没有可清理的工具数据项。",
                FreedBytes: 0,
                DeletedFiles: 0,
                Status: initial);
        }

        if (targets.Any(t => t.Id == ItemInstances) && GameDataMigrationService.SafeCheckRunning(gameDirectory, isGameRunning))
        {
            return new ToysStorageCleanResult(
                Ok: false,
                Cancelled: false,
                Message: "检测到游戏正在运行，请先退出游戏后再清理多开实例目录。",
                FreedBytes: 0,
                DeletedFiles: 0,
                Status: initial);
        }

        var resolvedDataRoot = initial.DataRoot;
        var resolvedLocalRoot = initial.LocalRoot;
        var resolvedTempRoot = Path.GetFullPath(string.IsNullOrWhiteSpace(tempRoot) ? Path.GetTempPath() : tempRoot.Trim());
        var resolvedBaseDir = Path.TrimEndingDirectorySeparator(Path.GetFullPath(
            string.IsNullOrWhiteSpace(currentBaseDir) ? AppContext.BaseDirectory : currentBaseDir.Trim()));

        var totalBytes = targets.Sum(i => Math.Max(0, i.Bytes));
        var totalFiles = targets.Sum(i => Math.Max(0, i.FileCount));

        long freedBytes = 0;
        var deletedFiles = 0;
        long progressBytes = 0;
        var progressFiles = 0;
        var errors = new List<string>();
        var cancelled = false;

        void ReportProgress(string msg)
        {
            if (progress is null) return;
            var pct = totalBytes > 0
                ? (int)Math.Clamp(progressBytes * 100 / totalBytes, 0, 99)
                : totalFiles > 0
                    ? (int)Math.Clamp(progressFiles * 100L / totalFiles, 0, 99)
                    : 0;
            progress.Report(new GameDataMigrationProgress(
                Stage: "deleting",
                Message: msg,
                CopiedBytes: Math.Min(progressBytes, totalBytes),
                TotalBytes: totalBytes,
                CopiedFiles: Math.Min(progressFiles, Math.Max(totalFiles, progressFiles)),
                TotalFiles: Math.Max(totalFiles, progressFiles),
                Percent: pct));
        }

        var webViewTarget = targets.FirstOrDefault(t => t.Id == ItemWebView2);
        if (webViewTarget is not null && clearWebViewCacheAsync is not null)
        {
            cancellationToken.ThrowIfCancellationRequested();
            ReportProgress("正在通知 WebView2 清理浏览器磁盘缓存…");
            try
            {
                await clearWebViewCacheAsync().ConfigureAwait(false);
            }
            catch (Exception ex)
            {
                errors.Add($"WebView2 内置清理失败: {ex.Message}");
            }
        }

        long webViewSubdirFreed = 0;

        await Task.Run(() =>
        {
            try
            {
                foreach (var item in targets)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    ReportProgress($"正在清理：{item.Title}");

                    switch (item.Id)
                    {
                        case ItemWebView2:
                        {
                            CleanWebView2Directory(
                                item.Path,
                                cancellationToken,
                                len =>
                                {
                                    webViewSubdirFreed += len;
                                    deletedFiles++;
                                    progressBytes += len;
                                    progressFiles++;
                                    ReportProgress($"正在清理：{item.Title}");
                                });
                            break;
                        }
                        case ItemInstances:
                        {
                            CleanInstancesDirectory(
                                item.Path,
                                cancellationToken,
                                (uniqueLen, _) =>
                                {
                                    freedBytes += uniqueLen;
                                    deletedFiles++;
                                    progressBytes += uniqueLen;
                                    progressFiles++;
                                    ReportProgress($"正在清理：{item.Title}");
                                },
                                errors);
                            break;
                        }
                        case ItemLocalLegacy:
                        {
                            var paths = CollectLocalLegacyPaths(resolvedLocalRoot, resolvedDataRoot);
                            CleanEntriesList(paths, deleteRootDirs: true, toRecycleBin, cancellationToken,
                                (len, isFile) =>
                                {
                                    freedBytes += len;
                                    if (isFile) deletedFiles++;
                                    progressBytes += len;
                                    if (isFile) progressFiles++;
                                    ReportProgress($"正在清理：{item.Title}");
                                }, errors);
                            break;
                        }
                        case ItemTempExtract:
                        {
                            var dirs = CollectOldTempExtractDirs(resolvedTempRoot, resolvedBaseDir);
                            CleanEntriesList(dirs, deleteRootDirs: true, toRecycleBin: false, cancellationToken,
                                (len, isFile) =>
                                {
                                    freedBytes += len;
                                    if (isFile) deletedFiles++;
                                    progressBytes += len;
                                    if (isFile) progressFiles++;
                                    ReportProgress($"正在清理：{item.Title}");
                                }, errors);
                            break;
                        }
                        case ItemCacheOther:
                        {
                            var cacheDir = Path.Combine(resolvedDataRoot, ToysPaths.CacheFolderName);
                            var paths = CollectRemainderEntries(cacheDir, new[] { "workshop", "hub-avatars" });
                            CleanEntriesList(paths, deleteRootDirs: true, toRecycleBin, cancellationToken,
                                (len, isFile) =>
                                {
                                    freedBytes += len;
                                    if (isFile) deletedFiles++;
                                    progressBytes += len;
                                    if (isFile) progressFiles++;
                                    ReportProgress($"正在清理：{item.Title}");
                                }, errors);
                            break;
                        }
                        case ItemModLoaderDumps:
                        case ItemModLoaderConfigsBak:
                        case ItemLegacyDocs:
                        case ItemLegacyRoaming:
                        {
                            CleanDirectoryContents(
                                item.Path,
                                deleteRootDir: true,
                                toRecycleBin,
                                cancellationToken,
                                ignoreLockedFiles: false,
                                (len, isFile) =>
                                {
                                    freedBytes += len;
                                    if (isFile) deletedFiles++;
                                    progressBytes += len;
                                    if (isFile) progressFiles++;
                                    ReportProgress($"正在清理：{item.Title}");
                                }, errors);
                            break;
                        }
                        default:
                        {
                            // 持久工作目录保留顶层空文件夹，确保 WebView2 虚拟主机映射与运行期路径不失效
                            var ignoreLocked = item.Id is ItemLogs or ItemModLoaderLogs or ItemModLoaderAudioCache;
                            CleanDirectoryContents(
                                item.Path,
                                deleteRootDir: false,
                                toRecycleBin,
                                cancellationToken,
                                ignoreLockedFiles: ignoreLocked,
                                (len, isFile) =>
                                {
                                    freedBytes += len;
                                    if (isFile) deletedFiles++;
                                    progressBytes += len;
                                    if (isFile) progressFiles++;
                                    ReportProgress($"正在清理：{item.Title}");
                                }, errors);
                            break;
                        }
                    }
                }
            }
            catch (OperationCanceledException)
            {
                cancelled = true;
            }
        }, CancellationToken.None).ConfigureAwait(false);

        var finalStatus = Inspect(
            gameDirectory,
            dataRoot,
            localDataRoot,
            legacyDocumentsRoot,
            legacyRoamingRoot,
            tempRoot,
            currentBaseDir,
            isGameRunning);

        if (webViewTarget is not null)
        {
            var afterWebView = finalStatus.Items.FirstOrDefault(i => i.Id == ItemWebView2)?.Bytes ?? 0;
            var diff = Math.Max(0, webViewTarget.Bytes - afterWebView);
            freedBytes += Math.Max(webViewSubdirFreed, diff);
        }

        var warning = errors.Count > 0 ? string.Join("；", errors.Take(3)) : null;

        if (cancelled)
        {
            var cancelMsg = deletedFiles > 0 || freedBytes > 0
                ? $"已取消清理，取消前已处理 {deletedFiles} 个文件（释放 {GameDataMigrationService.FormatBytes(freedBytes)}）。"
                : "已取消清理，未删除任何文件。";
            return new ToysStorageCleanResult(
                Ok: false,
                Cancelled: true,
                Message: cancelMsg,
                FreedBytes: freedBytes,
                DeletedFiles: deletedFiles,
                Warning: warning,
                Status: finalStatus);
        }

        progress?.Report(new GameDataMigrationProgress(
            Stage: "deleting",
            Message: "工具数据清理完成",
            CopiedBytes: totalBytes,
            TotalBytes: totalBytes,
            CopiedFiles: Math.Max(totalFiles, deletedFiles),
            TotalFiles: Math.Max(totalFiles, deletedFiles),
            Percent: 100));

        var modeText = toRecycleBin ? "已移入回收站" : "已清理完成";
        var msg = deletedFiles > 0 || freedBytes > 0
            ? $"{modeText}，共清理 {deletedFiles} 个文件（释放实际磁盘空间 {GameDataMigrationService.FormatBytes(freedBytes)}）。"
            : "已尝试清理，当前运行占用的活跃文件已保留。";

        return new ToysStorageCleanResult(
            Ok: errors.Count == 0 || deletedFiles > 0,
            Cancelled: false,
            Message: msg,
            FreedBytes: freedBytes,
            DeletedFiles: deletedFiles,
            Warning: warning,
            Status: finalStatus);
    }

    // ============================== 目录构建与扫描 ==============================

    private static ToysStorageItem BuildStandardDirItem(
        string id,
        string group,
        string title,
        string description,
        string path,
        bool safeToClean,
        bool defaultSelected,
        string risk,
        string? blockedReason,
        string? notice = null,
        bool directDeleteOnly = false)
    {
        if (!Directory.Exists(path))
        {
            return new ToysStorageItem(
                Id: id,
                Group: group,
                Title: title,
                Description: description,
                Path: path,
                Bytes: 0,
                ApparentBytes: 0,
                FileCount: 0,
                Exists: false,
                SafeToClean: false,
                DefaultSelected: false,
                Risk: risk,
                BlockedReason: blockedReason,
                LatestWriteTime: null,
                Notice: notice,
                DirectDeleteOnly: directDeleteOnly);
        }

        var stats = ScanEntries(new[] { path }, countAllHardLinksAsShared: false);
        var hasContent = stats.UniqueBytes > 0 || stats.FileCount > 0;
        return new ToysStorageItem(
            Id: id,
            Group: group,
            Title: title,
            Description: description,
            Path: path,
            Bytes: stats.UniqueBytes,
            ApparentBytes: stats.ApparentBytes,
            FileCount: stats.FileCount,
            Exists: hasContent,
            SafeToClean: safeToClean && hasContent,
            DefaultSelected: defaultSelected && safeToClean && hasContent,
            Risk: risk,
            BlockedReason: blockedReason,
            LatestWriteTime: FormatDate(stats.LatestUtc),
            Notice: notice,
            DirectDeleteOnly: directDeleteOnly);
    }

    private static ToysStorageItem BuildContentPacksItem(ModLoaderSubdirSpec spec, string packsDir)
    {
        var totalStats = new DirectoryScanStats();
        var packs = new List<(string Name, long Bytes)>();

        if (!GameDataMigrationService.IsDirectoryReparsePoint(packsDir))
        {
            string[] looseFiles;
            try { looseFiles = Directory.GetFiles(packsDir); }
            catch { looseFiles = Array.Empty<string>(); }

            foreach (var file in looseFiles)
            {
                AccumulateFile(file, totalStats, countAllHardLinksAsShared: false);
            }

            string[] subDirs;
            try { subDirs = Directory.GetDirectories(packsDir); }
            catch { subDirs = Array.Empty<string>(); }

            foreach (var sub in subDirs)
            {
                if (GameDataMigrationService.IsDirectoryReparsePoint(sub))
                {
                    totalStats.JunctionCount++;
                    continue;
                }

                var beforeBytes = totalStats.UniqueBytes;
                ScanDirectoryRecursive(sub, totalStats, countAllHardLinksAsShared: false);
                var folderName = Path.GetFileName(sub);
                if (!string.IsNullOrEmpty(folderName) && !folderName.StartsWith('.'))
                {
                    var packBytes = Math.Max(0, totalStats.UniqueBytes - beforeBytes);
                    packs.Add((ReadContentPackDisplayName(sub, folderName), packBytes));
                }
            }
        }
        else
        {
            totalStats.JunctionCount++;
        }

        string? notice = spec.Notice;
        if (packs.Count > 0)
        {
            const int maxShown = 5;
            var ordered = packs
                .OrderByDescending(p => p.Bytes)
                .ThenBy(p => p.Name, StringComparer.OrdinalIgnoreCase)
                .ToList();
            var summary = string.Join(
                "、",
                ordered.Take(maxShown).Select(p => $"{p.Name}（{GameDataMigrationService.FormatBytes(p.Bytes)}）"));
            notice = ordered.Count > maxShown
                ? $"共 {ordered.Count} 个内容包，体积前 {maxShown}：{summary} 等"
                : $"共 {ordered.Count} 个内容包：{summary}";
        }

        var hasContent = totalStats.UniqueBytes > 0 || totalStats.FileCount > 0;
        return new ToysStorageItem(
            Id: spec.Id,
            Group: "modloader",
            Title: spec.Title,
            Description: spec.Description,
            Path: packsDir,
            Bytes: totalStats.UniqueBytes,
            ApparentBytes: totalStats.ApparentBytes,
            FileCount: totalStats.FileCount,
            Exists: hasContent,
            SafeToClean: spec.SafeToClean && hasContent,
            DefaultSelected: spec.DefaultSelected && spec.SafeToClean && hasContent,
            Risk: spec.Risk,
            BlockedReason: spec.BlockedReason,
            LatestWriteTime: FormatDate(totalStats.LatestUtc),
            Notice: notice);
    }

    private static string ReadContentPackDisplayName(string packDir, string fallbackName)
    {
        var manifestPath = Path.Combine(packDir, "manifest.json");
        try
        {
            if (!File.Exists(manifestPath)) return fallbackName;
            var info = new FileInfo(manifestPath);
            if (info.Length is <= 0 or > 256 * 1024) return fallbackName;
            using var doc = JsonDocument.Parse(File.ReadAllBytes(manifestPath));
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return fallbackName;
            foreach (var prop in doc.RootElement.EnumerateObject())
            {
                if (string.Equals(prop.Name, "name", StringComparison.OrdinalIgnoreCase) &&
                    prop.Value.ValueKind == JsonValueKind.String)
                {
                    var value = prop.Value.GetString()?.Trim();
                    if (!string.IsNullOrEmpty(value)) return value;
                }
            }
            foreach (var prop in doc.RootElement.EnumerateObject())
            {
                if (string.Equals(prop.Name, "id", StringComparison.OrdinalIgnoreCase) &&
                    prop.Value.ValueKind == JsonValueKind.String)
                {
                    var value = prop.Value.GetString()?.Trim();
                    if (!string.IsNullOrEmpty(value)) return value;
                }
            }
        }
        catch
        {
            // manifest 读取失败时回退目录名
        }
        return fallbackName;
    }

    private static ModLoaderStorageStatus InspectModLoader(string? gameDirectory)
    {
        if (string.IsNullOrWhiteSpace(gameDirectory) || !Directory.Exists(gameDirectory))
        {
            return new ModLoaderStorageStatus(
                Available: false,
                Installed: false,
                Error: "未检测到当前游戏目录，请先在「设置 → 游戏目录」添加游戏。",
                GameDirectory: null,
                LoaderRoot: null,
                TotalBytes: 0,
                ReclaimableBytes: 0,
                Items: Array.Empty<ToysStorageItem>());
        }

        var fullGameDir = Path.GetFullPath(gameDirectory.Trim());
        var loaderRoot = Path.Combine(fullGameDir, "AstralParty_ModLoader");
        var hasLoaderDir = Directory.Exists(loaderRoot);
        var proxyDll = Path.Combine(fullGameDir, "version.dll");
        var coreDll = Path.Combine(fullGameDir, "CesiumLoader.dll");
        var hasLoaderDlls = File.Exists(coreDll);

        if (!hasLoaderDir && !hasLoaderDlls)
        {
            return new ModLoaderStorageStatus(
                Available: true,
                Installed: false,
                Error: null,
                GameDirectory: fullGameDir,
                LoaderRoot: loaderRoot,
                TotalBytes: 0,
                ReclaimableBytes: 0,
                Items: Array.Empty<ToysStorageItem>());
        }

        var items = new List<ToysStorageItem>();
        foreach (var spec in ModLoaderSubdirSpecs)
        {
            var dirPath = Path.Combine(loaderRoot, spec.FolderName);
            if (!Directory.Exists(dirPath)) continue;
            var item = spec.Id == ItemModLoaderContentPacks
                ? BuildContentPacksItem(spec, dirPath)
                : BuildStandardDirItem(
                    id: spec.Id,
                    group: "modloader",
                    title: spec.Title,
                    description: spec.Description,
                    path: dirPath,
                    safeToClean: spec.SafeToClean,
                    defaultSelected: spec.DefaultSelected,
                    risk: spec.Risk,
                    blockedReason: spec.BlockedReason,
                    notice: spec.Notice);
            if (item.Bytes > 0 || item.FileCount > 0)
            {
                items.Add(item);
            }
        }

        var runtimeEntries = new[] { "sdk", "bootstrap", "manifests", "configs", "hub-bridge", "doorstop_config.json", "cesium-loader.json" };
        var runtimePaths = new List<string>();
        foreach (var rel in runtimeEntries)
        {
            var full = Path.Combine(loaderRoot, rel);
            if (Directory.Exists(full) || File.Exists(full)) runtimePaths.Add(full);
        }
        if (File.Exists(coreDll)) runtimePaths.Add(coreDll);
        if (hasLoaderDir && File.Exists(proxyDll)) runtimePaths.Add(proxyDll);

        if (runtimePaths.Count > 0)
        {
            var runtimeStats = ScanEntries(runtimePaths, countAllHardLinksAsShared: false);
            if (runtimeStats.UniqueBytes > 0 || runtimeStats.FileCount > 0)
            {
                items.Add(new ToysStorageItem(
                    Id: ItemModLoaderRuntime,
                    Group: "modloader",
                    Title: "加载器核心组件与清单 (sdk / bootstrap / config)",
                    Description: "CesiumLoader 引导、核心运行库、安装清单及配置文件（含游戏目录中的 version.dll / CesiumLoader.dll）；请在「模组」页面管理加载器安装与卸载。",
                    Path: hasLoaderDir ? loaderRoot : fullGameDir,
                    Bytes: runtimeStats.UniqueBytes,
                    ApparentBytes: runtimeStats.ApparentBytes,
                    FileCount: runtimeStats.FileCount,
                    Exists: true,
                    SafeToClean: false,
                    DefaultSelected: false,
                    Risk: "protected",
                    BlockedReason: "加载器核心文件受保护，避免破坏游戏加载环境。",
                    LatestWriteTime: FormatDate(runtimeStats.LatestUtc)));
            }
        }

        if (hasLoaderDir)
        {
            var knownChildren = ModLoaderSubdirSpecs.Select(s => s.FolderName)
                .Concat(runtimeEntries)
                .ToArray();
            var otherPaths = CollectRemainderEntries(loaderRoot, knownChildren);
            if (otherPaths.Count > 0)
            {
                var otherStats = ScanEntries(otherPaths, countAllHardLinksAsShared: false);
                if (otherStats.UniqueBytes > 0 || otherStats.FileCount > 0)
                {
                    items.Add(new ToysStorageItem(
                        Id: ItemModLoaderOther,
                        Group: "modloader",
                        Title: "ModLoader 目录内其他文件",
                        Description: "位于 AstralParty_ModLoader 根目录下的其余自定义或未分类文件（不提供自动删除，可打开目录核对）。",
                        Path: loaderRoot,
                        Bytes: otherStats.UniqueBytes,
                        ApparentBytes: otherStats.ApparentBytes,
                        FileCount: otherStats.FileCount,
                        Exists: true,
                        SafeToClean: false,
                        DefaultSelected: false,
                        Risk: "protected",
                        BlockedReason: "未在预设清单中的自定义文件不支持一键删除，请打开目录手动核对。",
                        LatestWriteTime: FormatDate(otherStats.LatestUtc)));
                }
            }
        }

        var totalBytes = items.Sum(i => Math.Max(0, i.Bytes));
        var reclaimableBytes = items.Where(i => i.SafeToClean).Sum(i => Math.Max(0, i.Bytes));

        return new ModLoaderStorageStatus(
            Available: true,
            Installed: items.Count > 0 || hasLoaderDir,
            Error: null,
            GameDirectory: fullGameDir,
            LoaderRoot: loaderRoot,
            TotalBytes: totalBytes,
            ReclaimableBytes: reclaimableBytes,
            Items: items);
    }

    private static ToysStorageItem BuildInstancesItem(string instancesDir, bool gameRunning)
    {
        const string title = "多开实例外壳目录 (instances)";
        const string desc = "用于多开时突破游戏单实例路径限制，通过 NTFS 硬链接与目录联接映射主游戏目录，删除外壳绝不影响原游戏文件。";
        if (!Directory.Exists(instancesDir))
        {
            return new ToysStorageItem(
                Id: ItemInstances,
                Group: "local",
                Title: title,
                Description: desc,
                Path: instancesDir,
                Bytes: 0,
                ApparentBytes: 0,
                FileCount: 0,
                Exists: false,
                SafeToClean: false,
                DefaultSelected: false,
                Risk: "safe",
                BlockedReason: null,
                LatestWriteTime: null,
                IsHardLinked: true,
                Notice: "当前暂无多开实例缓存。",
                DirectDeleteOnly: true);
        }

        var stats = ScanEntries(new[] { instancesDir }, countAllHardLinksAsShared: true);
        var hasContent = stats.FileCount > 0 || stats.JunctionCount > 0 || stats.UniqueBytes > 0;
        var blocked = gameRunning ? "检测到游戏正在运行，请先退出所有多开窗口后再清理外壳目录。" : null;
        var linkDesc = stats.HardLinkFileCount > 0 || stats.JunctionCount > 0
            ? $"检测到 {stats.HardLinkFileCount} 个硬链接文件（表观共 {GameDataMigrationService.FormatBytes(stats.HardLinkBytes)}，与游戏主目录共享磁盘扇区，实际 0 额外占用）及 {stats.JunctionCount} 个目录联接（清理时仅解除链接，不进入目标目录也不进回收站）。"
            : "清理时会先安全解除目录联接再移除外壳文件，且不进入回收站。";

        return new ToysStorageItem(
            Id: ItemInstances,
            Group: "local",
            Title: title,
            Description: desc,
            Path: instancesDir,
            Bytes: stats.UniqueBytes,
            ApparentBytes: stats.ApparentBytes,
            FileCount: stats.FileCount,
            Exists: hasContent,
            SafeToClean: !gameRunning && hasContent,
            DefaultSelected: false,
            Risk: "safe",
            BlockedReason: blocked,
            LatestWriteTime: FormatDate(stats.LatestUtc),
            IsHardLinked: true,
            HardLinkFileCount: stats.HardLinkFileCount,
            HardLinkBytes: stats.HardLinkBytes,
            JunctionCount: stats.JunctionCount,
            Notice: linkDesc,
            DirectDeleteOnly: true);
    }

    private static List<string> CollectLocalLegacyPaths(string localRoot, string dataRoot)
    {
        var list = new List<string>();
        if (!Directory.Exists(localRoot)) return list;
        var fallbackDataDir = Path.GetFullPath(Path.Combine(localRoot, "data"));
        var fullDataRoot = Path.GetFullPath(dataRoot);
        var ignoreFallbackData = ToysMigration.IsSamePath(fallbackDataDir, fullDataRoot);

        try
        {
            foreach (var entry in Directory.EnumerateFileSystemEntries(localRoot))
            {
                var name = Path.GetFileName(entry);
                if (string.Equals(name, "WebView2", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(name, "instances", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(name, ToysPaths.PointerFileName, StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }
                if (ignoreFallbackData && string.Equals(name, "data", StringComparison.OrdinalIgnoreCase))
                    continue;
                list.Add(entry);
            }
        }
        catch { }

        return list;
    }

    private static List<string> CollectOldTempExtractDirs(string tempRoot, string currentBaseDir)
    {
        var list = new List<string>();
        var netAppDir = Path.Combine(tempRoot, ".net", "AstralParty.Toys");
        if (!Directory.Exists(netAppDir)) return list;
        try
        {
            foreach (var dir in Directory.EnumerateDirectories(netAppDir))
            {
                var full = Path.TrimEndingDirectorySeparator(Path.GetFullPath(dir));
                if (string.Equals(full, currentBaseDir, StringComparison.OrdinalIgnoreCase)) continue;
                list.Add(dir);
            }
        }
        catch { }
        return list;
    }

    private static List<string> CollectProtectedPaths(string dataRoot)
    {
        var list = new List<string>();
        var stateDir = Path.Combine(dataRoot, ToysPaths.StateFolderName);
        if (Directory.Exists(stateDir)) list.Add(stateDir);
        foreach (var fileName in new[]
                 {
                     ToysPaths.ConfigFileName,
                     ToysPaths.ConfigFileName + ".bak",
                     ToysPaths.ConfigFileName + ".tmp",
                     "hub-active-room.json"
                 })
        {
            var full = Path.Combine(dataRoot, fileName);
            if (File.Exists(full)) list.Add(full);
        }
        return list;
    }

    private static List<string> CollectRemainderEntries(string parentDir, IReadOnlyCollection<string> knownNames)
    {
        var list = new List<string>();
        if (!Directory.Exists(parentDir)) return list;
        var known = new HashSet<string>(knownNames, StringComparer.OrdinalIgnoreCase);
        try
        {
            foreach (var entry in Directory.EnumerateFileSystemEntries(parentDir))
            {
                var name = Path.GetFileName(entry);
                if (!known.Contains(name))
                    list.Add(entry);
            }
        }
        catch { }
        return list;
    }

    // ============================== Win32 硬链接检测与统计 ==============================

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle CreateFileW(
        string lpFileName,
        uint dwDesiredAccess,
        FileShare dwShareMode,
        IntPtr lpSecurityAttributes,
        FileMode dwCreationDisposition,
        uint dwFlagsAndAttributes,
        IntPtr hTemplateFile);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetFileInformationByHandle(
        SafeFileHandle hFile,
        out BY_HANDLE_FILE_INFORMATION lpFileInformation);

    [StructLayout(LayoutKind.Sequential)]
    private struct BY_HANDLE_FILE_INFORMATION
    {
        public uint FileAttributes;
        public FILETIME CreationTime;
        public FILETIME LastAccessTime;
        public FILETIME LastWriteTime;
        public uint VolumeSerialNumber;
        public uint FileSizeHigh;
        public uint FileSizeLow;
        public uint NumberOfLinks;
        public uint FileIndexHigh;
        public uint FileIndexLow;
    }

    private static bool TryGetFileLinkInfo(string filePath, out uint numberOfLinks, out ulong volumeSerial, out ulong fileIndex)
    {
        numberOfLinks = 1;
        volumeSerial = 0;
        fileIndex = 0;
        try
        {
            using var handle = CreateFileW(
                filePath,
                0,
                FileShare.ReadWrite | FileShare.Delete,
                IntPtr.Zero,
                FileMode.Open,
                0x02000000 /* FILE_FLAG_BACKUP_SEMANTICS */,
                IntPtr.Zero);
            if (handle.IsInvalid) return false;
            if (!GetFileInformationByHandle(handle, out var info)) return false;
            numberOfLinks = info.NumberOfLinks;
            volumeSerial = info.VolumeSerialNumber;
            fileIndex = ((ulong)info.FileIndexHigh << 32) | info.FileIndexLow;
            return true;
        }
        catch
        {
            return false;
        }
    }

    private static DirectoryScanStats ScanEntries(IEnumerable<string> paths, bool countAllHardLinksAsShared)
    {
        var stats = new DirectoryScanStats();
        foreach (var path in paths)
        {
            if (string.IsNullOrWhiteSpace(path)) continue;
            if (File.Exists(path))
            {
                AccumulateFile(path, stats, countAllHardLinksAsShared);
            }
            else if (Directory.Exists(path))
            {
                ScanDirectoryRecursive(path, stats, countAllHardLinksAsShared);
            }
        }
        return stats;
    }

    private static void ScanDirectoryRecursive(string dir, DirectoryScanStats stats, bool countAllHardLinksAsShared)
    {
        if (GameDataMigrationService.IsDirectoryReparsePoint(dir))
        {
            stats.JunctionCount++;
            return;
        }

        string[] files;
        try { files = Directory.GetFiles(dir); }
        catch { return; }

        foreach (var file in files)
        {
            AccumulateFile(file, stats, countAllHardLinksAsShared);
        }

        string[] subDirs;
        try { subDirs = Directory.GetDirectories(dir); }
        catch { return; }

        foreach (var sub in subDirs)
        {
            if (GameDataMigrationService.IsDirectoryReparsePoint(sub))
            {
                stats.JunctionCount++;
                continue;
            }
            ScanDirectoryRecursive(sub, stats, countAllHardLinksAsShared);
        }
    }

    private static void AccumulateFile(string file, DirectoryScanStats stats, bool countAllHardLinksAsShared)
    {
        try
        {
            var fi = new FileInfo(file);
            var len = fi.Length;
            stats.FileCount++;
            stats.ApparentBytes += len;
            if (fi.LastWriteTimeUtc > stats.LatestUtc)
                stats.LatestUtc = fi.LastWriteTimeUtc;

            if (TryGetFileLinkInfo(file, out var nLinks, out var vol, out var idx))
            {
                if (nLinks > 1)
                {
                    stats.HardLinkFileCount++;
                    stats.HardLinkBytes += len;
                    if (countAllHardLinksAsShared)
                    {
                        // 多开实例中的硬链接均指向主游戏安装目录，删除外壳文件不会释放额外物理磁盘块
                        return;
                    }
                    if (!stats.SeenInodes.Add((vol, idx)))
                        return;
                }
            }

            stats.UniqueBytes += len;
        }
        catch { }
    }

    // ============================== 可取消清理实现 ==============================

    private static void CleanWebView2Directory(
        string webView2Root,
        CancellationToken ct,
        Action<long> onFileDeleted)
    {
        if (!Directory.Exists(webView2Root)) return;
        foreach (var rel in WebView2CleanableSubPaths)
        {
            ct.ThrowIfCancellationRequested();
            var target = Path.Combine(webView2Root, rel);
            if (!Directory.Exists(target)) continue;
            var dummyErrors = new List<string>();
            CleanDirectoryContents(
                target,
                deleteRootDir: false,
                toRecycleBin: false,
                ct,
                ignoreLockedFiles: true,
                (len, isFile) => { if (isFile) onFileDeleted(len); },
                dummyErrors);
        }
    }

    private static void CleanInstancesDirectory(
        string instancesRoot,
        CancellationToken ct,
        Action<long, int> onFileDeleted,
        List<string> errors)
    {
        if (!Directory.Exists(instancesRoot)) return;
        if (GameDataMigrationService.IsDirectoryReparsePoint(instancesRoot))
        {
            errors.Add($"安全拦截：拒绝将整个联接根目录当作实例目录删除 {instancesRoot}");
            return;
        }

        // 第一阶段：只递归查找并安全解除目录联接（junction），绝不进入链接目标
        UnlinkJunctionsRecursive(instancesRoot, ct, errors);

        // 第二阶段：删除普通文件/硬链接（只减少硬链接计数）并清扫空子目录，保留 instances 根
        CleanDirectoryContents(
            instancesRoot,
            deleteRootDir: false,
            toRecycleBin: false,
            ct,
            ignoreLockedFiles: false,
            (len, isFile) =>
            {
                if (isFile) onFileDeleted(len, 1);
            },
            errors,
            countAllHardLinksAsShared: true);
    }

    private static void UnlinkJunctionsRecursive(string dir, CancellationToken ct, List<string> errors)
    {
        ct.ThrowIfCancellationRequested();
        string[] subDirs;
        try { subDirs = Directory.GetDirectories(dir); }
        catch { return; }

        foreach (var sub in subDirs)
        {
            ct.ThrowIfCancellationRequested();
            if (GameDataMigrationService.IsDirectoryReparsePoint(sub))
            {
                try
                {
                    Directory.Delete(sub, recursive: false);
                }
                catch (Exception ex)
                {
                    errors.Add($"解除目录联接失败 {Path.GetFileName(sub)}: {ex.Message}");
                }
            }
            else
            {
                UnlinkJunctionsRecursive(sub, ct, errors);
            }
        }
    }

    private static void CleanEntriesList(
        IReadOnlyList<string> entries,
        bool deleteRootDirs,
        bool toRecycleBin,
        CancellationToken ct,
        Action<long, bool> onFileDeleted,
        List<string> errors)
    {
        foreach (var entry in entries)
        {
            ct.ThrowIfCancellationRequested();
            if (File.Exists(entry))
            {
                long len = 0;
                try { len = new FileInfo(entry).Length; } catch { }
                if (DeleteFile(entry, toRecycleBin, ignoreLocked: false, out var err))
                {
                    onFileDeleted(len, true);
                }
                else if (!string.IsNullOrEmpty(err))
                {
                    errors.Add($"{Path.GetFileName(entry)}: {err}");
                }
            }
            else if (Directory.Exists(entry))
            {
                CleanDirectoryContents(
                    entry,
                    deleteRootDir: deleteRootDirs,
                    toRecycleBin: toRecycleBin,
                    ct: ct,
                    ignoreLockedFiles: false,
                    onFileDeleted: onFileDeleted,
                    errors: errors);
            }
        }
    }

    private static void CleanDirectoryContents(
        string dirPath,
        bool deleteRootDir,
        bool toRecycleBin,
        CancellationToken ct,
        bool ignoreLockedFiles,
        Action<long, bool> onFileDeleted,
        List<string> errors,
        bool countAllHardLinksAsShared = false)
    {
        ct.ThrowIfCancellationRequested();
        if (!Directory.Exists(dirPath)) return;
        if (GameDataMigrationService.IsDirectoryReparsePoint(dirPath))
        {
            try
            {
                Directory.Delete(dirPath, recursive: false);
            }
            catch (Exception ex)
            {
                errors.Add($"解除联接 {Path.GetFileName(dirPath)}: {ex.Message}");
            }
            return;
        }

        string[] subDirs;
        try { subDirs = Directory.GetDirectories(dirPath); }
        catch (Exception ex)
        {
            if (!ignoreLockedFiles) errors.Add($"{Path.GetFileName(dirPath)}: {ex.Message}");
            return;
        }

        foreach (var sub in subDirs)
        {
            ct.ThrowIfCancellationRequested();
            CleanDirectoryContents(sub, deleteRootDir: true, toRecycleBin, ct, ignoreLockedFiles, onFileDeleted, errors, countAllHardLinksAsShared);
        }

        string[] files;
        try { files = Directory.GetFiles(dirPath); }
        catch (Exception ex)
        {
            if (!ignoreLockedFiles) errors.Add($"{Path.GetFileName(dirPath)}: {ex.Message}");
            return;
        }

        foreach (var file in files)
        {
            ct.ThrowIfCancellationRequested();
            long len = 0;
            bool countsAsUnique = true;
            try
            {
                len = new FileInfo(file).Length;
                if (countAllHardLinksAsShared &&
                    TryGetFileLinkInfo(file, out var nLinks, out _, out _) &&
                    nLinks > 1)
                {
                    countsAsUnique = false;
                }
            }
            catch { }

            if (DeleteFile(file, toRecycleBin, ignoreLockedFiles, out var err))
            {
                onFileDeleted(countsAsUnique ? len : 0L, true);
            }
            else if (!string.IsNullOrEmpty(err) && !ignoreLockedFiles)
            {
                errors.Add($"{Path.GetFileName(file)}: {err}");
            }
        }

        if (deleteRootDir)
        {
            try
            {
                if (!Directory.EnumerateFileSystemEntries(dirPath).Any())
                    Directory.Delete(dirPath, recursive: false);
            }
            catch (Exception ex)
            {
                if (!ignoreLockedFiles) errors.Add($"{Path.GetFileName(dirPath)}: {ex.Message}");
            }
        }
    }

    private static bool DeleteFile(string filePath, bool toRecycleBin, bool ignoreLocked, out string error)
    {
        error = "";
        if (!File.Exists(filePath)) return true;

        if (toRecycleBin)
        {
            var (recycled, recErr) = RecycleBinHelper.TryRecycleFile(filePath);
            if (recycled) return true;
            error = recErr;
            return false;
        }

        try
        {
            File.Delete(filePath);
            return true;
        }
        catch (UnauthorizedAccessException)
        {
            try
            {
                File.SetAttributes(filePath, FileAttributes.Normal);
                File.Delete(filePath);
                return true;
            }
            catch (Exception ex2)
            {
                if (!ignoreLocked) error = ex2.Message;
                return false;
            }
        }
        catch (IOException ex)
        {
            if (!ignoreLocked) error = ex.Message;
            return false;
        }
        catch (Exception ex)
        {
            if (!ignoreLocked) error = ex.Message;
            return false;
        }
    }

    private static string? FormatDate(DateTime utc)
    {
        if (utc <= DateTime.MinValue.AddDays(1)) return null;
        return utc.ToLocalTime().ToString("yyyy-MM-dd");
    }
}
