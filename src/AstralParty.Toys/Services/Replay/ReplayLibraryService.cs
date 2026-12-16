using System.Buffers;
using System.Buffers.Binary;
using System.Diagnostics;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using AstralParty.Toys.Services.Game;
using AstralParty.Toys.Services.Speedhack;

namespace AstralParty.Toys.Services.Replay;

/// <summary>
/// 回放库：游戏目录 <c>Temp\Replay</c> 只当"热位"用，长期归档放在库目录。
///
/// 依据（反编译确认）：游戏判定"本地回放已满"只看
/// <c>ListAllReplayIds().Count &gt;= MAX_BATTLE_RECORDS(=10)</c>，
/// 即 <c>Temp\Replay</c> 下有多少个「目录名 == 内部文件名」的子目录，与服务器无关。
/// 因此把回放移出该目录即可立刻腾出席位；需要时再按同样结构复制回去，游戏就能认出它。
/// </summary>
public sealed partial class ReplayLibraryService : IDisposable
{
    /// <summary>游戏客户端写死的本地回放席位上限（Global 配置 MAX_BATTLE_RECORDS）。</summary>
    public const int GameSlotCapacity = 10;

    /// <summary>单局回放的下载上限，与 <c>ReplayAnalyzer</c> 的文件上限保持一致（实测一局约 1 MB）。</summary>
    public const long MaxDownloadBytes = 512L * 1024 * 1024;

    private const string IndexFolderName = "_index";
    private const int CurrentSchemaVersion = 1;

    internal static readonly JsonSerializerOptions StoreJson = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    private sealed record CacheEntry(long Size, long Ticks, ReplayMeta Meta)
    {
        public int LastScan { get; set; }
    }

    private readonly string _appDirectory;
    private readonly string? _dataRootOverride;
    private string? _configStoreRoot;
    private ToysConfigStore? _configStore;
    private readonly string? _gameDirectoryOverride;
    private string? _gameInstallDirectory;
    private readonly Dictionary<string, CacheEntry> _cache = new(StringComparer.OrdinalIgnoreCase);
    private const int MaxCachedReplays = 16_384;
    private readonly ReplayDirectoryIndex _gameIndex = new();
    private readonly ReplayDirectoryIndex _libraryIndex = new();
    private readonly object _indexGate = new();
    private readonly object _protocolGate = new();
    private readonly object _scanGate = new();
    private readonly object _archiveGate = new();
    private Lazy<LibrarySnapshot>? _activeScan;
    private int _scanId;
    private bool _disposed;
    private GameProtocolContext? _protocol;
    private ConfigCatalog? _config;
    private bool _protocolUnavailable;
    private string? _supportedGameVersion;
    private bool _supportedGameVersionProbed;
    private HttpClient? _httpClient;
    private readonly ILogger<ReplayLibraryService> _logger;

    public ReplayLibraryService(string appDirectory, string? gameReplayDirectory = null,
        string? profileDirectory = null, ILogger<ReplayLibraryService>? logger = null)
    {
        _appDirectory = appDirectory;
        _dataRootOverride = profileDirectory is { Length: > 0 } ? Path.GetFullPath(profileDirectory) : null;
        _gameDirectoryOverride = gameReplayDirectory;
        _logger = logger ?? ToysLog.CreateLogger<ReplayLibraryService>();
        Settings = LoadSettings();
    }

    /// <summary>
    /// 数据根目录。没显式指定时跟随 <see cref="ToysPaths.Root"/>：用户在设置里换了数据文件夹，
    /// 回放库与统一配置会立刻跟着走。
    /// </summary>
    public string DataRoot => _dataRootOverride ?? SpeedhackManager.ResolveProfileDirectory();

    /// <summary>统一配置句柄；数据根变了就换一个（同一把进程内锁，不会互相覆盖）。</summary>
    private ToysConfigStore ConfigStore
    {
        get
        {
            var root = DataRoot;
            if (_configStore is null || _configStoreRoot != root)
            {
                _configStoreRoot = root;
                _configStore = ToysConfigStore.ForRoot(root);
            }
            return _configStore;
        }
    }

    public ReplayLibrarySettings Settings { get; private set; }

    /// <summary>库根目录：固定为「数据根\replays」，不再单独配置。</summary>
    public string LibraryRoot => Path.Combine(DataRoot, ToysPaths.ReplaysFolderName);

    /// <summary>当前绑定的游戏安装目录（用于通过 <c>*_Data\app.info</c> 精确识别渠道服与区服的 LocalLow 回放目录）。</summary>
    public string? GameInstallDirectory => _gameInstallDirectory;

    /// <summary>绑定当前激活的游戏安装目录；传空表示退回按 LocalLow 已知产品目录自动探测。</summary>
    public void SetGameInstallDirectory(string? gameInstallDirectory)
    {
        var normalized = SpeedhackManager.NormalizeDirectoryPath(gameInstallDirectory);
        var next = normalized.Length == 0 ? null : normalized;
        if (_gameInstallDirectory == next) return;
        _gameInstallDirectory = next;
        _gameIndex.Invalidate();
        InvalidateScan();
    }

    /// <summary>游戏的本地回放热位目录。</summary>
    public string GameDirectory
        => string.IsNullOrWhiteSpace(_gameDirectoryOverride)
            ? ResolveGameReplayDirectory(_gameInstallDirectory)
            : _gameDirectoryOverride!;

    /// <summary>统一配置文件路径。</summary>
    public string SettingsPath => ConfigStore.FilePath;

    /// <summary>回放操作流水（与应用程序日志同在 logs\，单独一份方便对照）。</summary>
    public string OperationsLogPath =>
        Path.Combine(DataRoot, ToysPaths.LogsFolderName, "replay-operations.log");

    public string IndexDirectory => Path.Combine(LibraryRoot, IndexFolderName);

    /// <summary>
    /// 本工具内置协议/配表对应的游戏版本（<c>APP_VERSION-RES_VERSION</c>）。
    /// 与游戏 <c>BattleShortRecord.IsValidVersion()</c> 的比较口径一致；读不到时为 null。
    /// </summary>
    public string? SupportedGameVersion
    {
        get
        {
            lock (_protocolGate)
            {
                if (!_supportedGameVersionProbed)
                {
                    try { _supportedGameVersion = ReadSupportedGameVersion(); }
                    catch { _supportedGameVersion = null; }
                    _supportedGameVersionProbed = true;
                }
                return _supportedGameVersion;
            }
        }
    }

    private string? ReadSupportedGameVersion()
    {
        if (!EnsureProtocolCore()) return null;
        var path = Path.Combine(_appDirectory, "GameData", "Version.bin");
        if (!File.Exists(path)) return null;
        var config = _protocol!.Decode("VersionConfigure", File.ReadAllBytes(path));
        var data = ReflectionValue.Items(ReflectionValue.Get(config, "DataDict"))
            .FirstOrDefault(item => ReflectionValue.Int(item, "Key") == 1);
        var value = ReflectionValue.Get(data, "Value");
        var app = ReflectionValue.Text(value, "AppVersion");
        var res = ReflectionValue.Text(value, "ResVersion");
        return app.Length > 0 && res.Length > 0 ? $"{app}-{res}" : null;
    }

    /// <summary>
    /// 下载用的 HTTP 管道。只有测试会替换它（拿本地假响应跑通「下载 → 落库」全流程，
    /// 让测试套件继续离线可跑）；生产路径永远是下面那份真实 <see cref="HttpClient"/>。
    /// </summary>
    internal HttpMessageHandler? DownloadHandlerOverride { get; set; }

    private HttpClient DownloadClient => _httpClient ??= DownloadHandlerOverride is null
        ? CreateDownloadClient()
        : new HttpClient(DownloadHandlerOverride, disposeHandler: false);

    private static HttpClient CreateDownloadClient()
    {
        // 下载靠 CancellationToken 取消，所以超时交给调用方；UA 与工具其它联网处保持一致。
        var client = new HttpClient { Timeout = Timeout.InfiniteTimeSpan };
        client.DefaultRequestHeaders.UserAgent.ParseAdd("AstralParty.Toys/" + typeof(ReplayLibraryService).Assembly.GetName().Version);
        return client;
    }

    // ============================== 目录定位 ==============================

    /// <summary>已知游戏产品名（按常用优先级顺序：Steam 国服、渠道服「吉星派对」、Steam 国际服、旧版/通用名）。</summary>
    private static readonly string[] KnownLocalLowProducts =
    [
        "AstralParty_CN",
        "吉星派对",
        "AstralParty_INT",
        "AstralParty"
    ];

    /// <summary>解析游戏的本地回放目录（%LocalLow%\&lt;公司&gt;\&lt;产品&gt;\Temp\Replay）。</summary>
    public static string ResolveGameReplayDirectory() => ResolveGameReplayDirectory(null);

    /// <summary>
    /// 优先依据游戏安装目录里的 <c>*_Data\app.info</c> 定位对应区服/渠道的 <c>Temp\Replay</c>；
    /// 未选择游戏目录或读取失败时，再按 <c>feimo</c> 下已知及已存在的子目录自动探测。
    /// </summary>
    public static string ResolveGameReplayDirectory(string? gameInstallDirectory, string? localLowOverride = null)
    {
        var localLowRoot = !string.IsNullOrWhiteSpace(localLowOverride)
            ? localLowOverride
            : AccountProfileService.LocalLowRoot() ?? Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                "AppData", "LocalLow");

        if (!string.IsNullOrWhiteSpace(gameInstallDirectory) &&
            AccountProfileService.TryReadAppInfo(gameInstallDirectory, out var company, out var product))
        {
            return Path.Combine(localLowRoot, company, product, "Temp", "Replay");
        }

        var feimoRoot = Path.Combine(localLowRoot, "feimo");
        var products = new List<string>(KnownLocalLowProducts);
        if (Directory.Exists(feimoRoot))
        {
            try
            {
                foreach (var dir in Directory.EnumerateDirectories(feimoRoot, "*", SearchOption.TopDirectoryOnly)
                             .OrderBy(path => path, StringComparer.OrdinalIgnoreCase))
                {
                    var name = Path.GetFileName(dir);
                    if (string.IsNullOrWhiteSpace(name) ||
                        name.EndsWith("_profiles", StringComparison.OrdinalIgnoreCase))
                    {
                        continue;
                    }
                    if (!products.Contains(name, StringComparer.OrdinalIgnoreCase))
                    {
                        products.Add(name);
                    }
                }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        var replayCandidates = products
            .Select(name => Path.Combine(feimoRoot, name, "Temp", "Replay"))
            .ToList();

        // 1. 若用户只玩过其中一个版本，优先命中确实存有回放文件的目录；
        // 2. 否则命中已存在的 Temp\Replay 目录；
        // 3. 若游戏尚未保存过回放，命中已存在的游戏产品数据目录；
        // 4. 兼容历史拼接目录（仅当真实存在时）。
        var withReplays = replayCandidates.FirstOrDefault(dir => EnumerateReplayFiles(dir).Any());
        if (withReplays is not null) return withReplays;

        var existingReplayDir = replayCandidates.FirstOrDefault(Directory.Exists);
        if (existingReplayDir is not null) return existingReplayDir;

        var existingProduct = products.FirstOrDefault(name => Directory.Exists(Path.Combine(feimoRoot, name)));
        if (existingProduct is not null)
            return Path.Combine(feimoRoot, existingProduct, "Temp", "Replay");

        var legacyUnderscore = Path.Combine(feimoRoot, "AstralParty", "_CN", "Temp", "Replay");
        if (Directory.Exists(legacyUnderscore)) return legacyUnderscore;

        return Path.Combine(feimoRoot, "AstralParty_CN", "Temp", "Replay");
    }

    /// <summary>默认回放库目录：数据根下的 replays\。</summary>
    public static string DefaultLibraryRoot() =>
        Path.Combine(SpeedhackManager.ResolveProfileDirectory(), ToysPaths.ReplaysFolderName);

    private string GameFile(string replayId) => Path.Combine(GameDirectory, replayId, replayId);

    internal string LibraryFile(string replayId) => Path.Combine(LibraryRoot, replayId, replayId);

    private string SidecarFile(string replayId) => Path.Combine(IndexDirectory, replayId + ".json");

    public bool IsSameFolder() => IsSameFolder(GameDirectory, LibraryRoot);

    private static bool IsSameFolder(string gameDirectory, string libraryRoot)
    {
        try
        {
            return string.Equals(
                Path.GetFullPath(gameDirectory).TrimEnd('\\'),
                Path.GetFullPath(libraryRoot).TrimEnd('\\'),
                StringComparison.OrdinalIgnoreCase);
        }
        catch
        {
            return false;
        }
    }

    // ============================== 设置 ==============================

    private ReplayLibrarySettings LoadSettings()
    {
        var config = ConfigStore.Load();
        return Normalize(new ReplayLibrarySettings
        {
            AutoMaintain = config.Replay.AutoMaintain,
            KeepInGame = config.Replay.KeepInGame,
            Language = config.App.Language,
            WorkshopUrl = config.Workshop.Url,
            WorkshopConsentVersion = config.Workshop.ConsentVersion,
            WorkshopConsentAt = config.Workshop.ConsentAtUtc,
            WorkshopDownloadThreads = config.Workshop.DownloadThreads,
            AutoCheckUpdates = config.Update.AutoCheck,
            AutoDownloadUpdates = config.Update.AutoDownload,
            AutoInstallUpdates = config.Update.AutoInstall,
            AutoChangelogPopup = config.Update.AutoChangelogPopup,
            GitHubMirrorType = config.Update.GitHubMirrorType,
            CustomGitHubMirrorUrl = config.Update.CustomGitHubMirrorUrl
        });
    }

    private static ReplayLibrarySettings Normalize(ReplayLibrarySettings settings)
    {
        settings.KeepInGame = Math.Clamp(settings.KeepInGame, 1, GameSlotCapacity);
        if (string.IsNullOrWhiteSpace(settings.LibraryRoot)) settings.LibraryRoot = null;
        settings.Language = AppLanguage.Normalize(settings.Language);
        settings.WorkshopUrl = WorkshopService.NormalizeBaseUrl(settings.WorkshopUrl);
        settings.WorkshopConsentVersion = Math.Max(0, settings.WorkshopConsentVersion);
        settings.WorkshopDownloadThreads = Math.Clamp(settings.WorkshopDownloadThreads <= 0 ? 8 : settings.WorkshopDownloadThreads, 1, 16);
        settings.GitHubMirrorType = (settings.GitHubMirrorType ?? "").Trim().ToLowerInvariant();
        if (settings.GitHubMirrorType is not (GitHubMirrorHelper.TypeCnb or GitHubMirrorHelper.TypeDirect or GitHubMirrorHelper.TypeGhProxy or GitHubMirrorHelper.TypeGhFast or GitHubMirrorHelper.TypeCustom))
        {
            settings.GitHubMirrorType = GitHubMirrorHelper.DefaultMirrorType;
        }
        settings.CustomGitHubMirrorUrl = GitHubMirrorHelper.NormalizePrefix(settings.CustomGitHubMirrorUrl);
        return settings;
    }

    public void SaveSettings(ReplayLibrarySettings settings)
    {
        var current = Settings;
        var prevLang = current.Language;
        var normalized = Normalize(settings);
        // 同意记录没有撤销入口：普通设置保存（语言、市场地址）不能把它抹掉。
        if (normalized.WorkshopConsentVersion < current.WorkshopConsentVersion)
        {
            normalized.WorkshopConsentVersion = current.WorkshopConsentVersion;
            normalized.WorkshopConsentAt ??= current.WorkshopConsentAt;
        }

        Settings = normalized;
        ConfigStore.Update(config =>
        {
            config.App.Language = normalized.Language;
            config.Replay.AutoMaintain = normalized.AutoMaintain;
            config.Replay.KeepInGame = normalized.KeepInGame;
            config.Workshop.Url = normalized.WorkshopUrl;
            config.Workshop.ConsentVersion = normalized.WorkshopConsentVersion;
            config.Workshop.ConsentAtUtc = normalized.WorkshopConsentAt;
            config.Workshop.DownloadThreads = normalized.WorkshopDownloadThreads;
            config.Update.AutoCheck = normalized.AutoCheckUpdates;
            config.Update.AutoDownload = normalized.AutoDownloadUpdates;
            config.Update.AutoInstall = normalized.AutoInstallUpdates;
            config.Update.AutoChangelogPopup = normalized.AutoChangelogPopup;
            config.Update.GitHubMirrorType = normalized.GitHubMirrorType;
            config.Update.CustomGitHubMirrorUrl = normalized.CustomGitHubMirrorUrl;
        });

        if (prevLang != null && Settings.Language != prevLang)
        {
            lock (_protocolGate) _config?.Reload(Settings.Language);
        }
        InvalidateScan();
    }

    public void EnsureLibrary()
    {
        Directory.CreateDirectory(LibraryRoot);
        Directory.CreateDirectory(IndexDirectory);
    }

    /// <summary>重新读一遍统一配置（数据文件夹换了以后调用）。</summary>
    public void ReloadSettings()
    {
        Settings = LoadSettings();
        lock (_indexGate)
        {
            _libraryIndex.Dispose();
            _gameIndex.Dispose();
            _cache.Clear();
            InvalidateScan();
        }
    }

    // ============================== 扫描 ==============================

    public LibrarySnapshot Snapshot()
    {
        // 只合并时间重叠的刷新。上一次完成后即销毁请求，下一次始终检查磁盘。
        Lazy<LibrarySnapshot> scan;
        lock (_scanGate)
            scan = _activeScan ??= new Lazy<LibrarySnapshot>(Scan);
        try { return scan.Value; }
        finally
        {
            lock (_scanGate)
                if (ReferenceEquals(scan, _activeScan)) _activeScan = null;
        }
    }

    private void InvalidateScan()
    {
        lock (_scanGate) _activeScan = null;
    }

    private LibrarySnapshot Scan()
    {
        lock (_indexGate)
        {
            ObjectDisposedException.ThrowIf(_disposed, this);
            return ScanCore(GameDirectory, LibraryRoot);
        }
    }

    private LibrarySnapshot ScanCore(string gameDirectory, string libraryRoot)
    {
        _scanId++;
        var snapshot = new LibrarySnapshot
        {
            GameDirectory = gameDirectory,
            GameDirectoryAvailable = Directory.Exists(gameDirectory),
            LibraryRoot = libraryRoot,
            LibraryAvailable = Directory.Exists(libraryRoot),
            KeepInGame = Settings.KeepInGame,
            AutoMaintain = Settings.AutoMaintain,
            SameFolder = IsSameFolder(gameDirectory, libraryRoot),
            GameRunning = GameRunningProbe()
        };

        if (snapshot.SameFolder)
            snapshot.Warnings.Add("回放库目录与游戏回放目录被设置成了同一个路径，已停用所有归档操作。请在设置里改成别的目录。");

        var merged = new Dictionary<string, (ReplayEntry Entry, FileInfo Source)>(_cache.Count, StringComparer.Ordinal);

        foreach (var file in _gameIndex.Enumerate(gameDirectory))
        {
            var id = file.Name;
            var entry = new ReplayEntry
            {
                ReplayId = id,
                InGame = true,
                GamePath = file.ToString(),
                SizeBytes = file.Length,
                ModifiedUtc = file.LastWriteTimeUtc
            };
            merged[id] = (entry, file);
            snapshot.GameCount++;
        }

        foreach (var file in _libraryIndex.Enumerate(libraryRoot))
        {
            var id = file.Name;
            var entry = merged.TryGetValue(id, out var existing) ? existing.Entry : new ReplayEntry { ReplayId = id };
            entry.InLibrary = true;
            entry.LibraryPath = file.ToString();
            if (!entry.InGame)
            {
                entry.SizeBytes = file.Length;
                entry.ModifiedUtc = file.LastWriteTimeUtc;
            }
            // 两边都有副本时，列表的长度和修改时间仍来自游戏，解析和索引来自库内副本。
            merged[id] = (entry, file);
            snapshot.LibraryCount++;
            snapshot.LibraryBytes = checked(snapshot.LibraryBytes + entry.SizeBytes);
        }

        var entries = new List<ReplayEntry>(merged.Count);
        foreach (var (entry, source) in merged.Values)
        {
            entries.Add(entry);
            try
            {
                entry.Meta = ReadMeta(entry.ReplayId, source, entry.InLibrary, libraryRoot);
            }
            catch (Exception ex)
            {
                snapshot.Warnings.Add($"{entry.ReplayId} 元数据读取失败：{ex.Message}");
            }
        }

        // 扫描完成后只保留本次实际用到的元数据，避免旧目录、已删除或被遮蔽的副本常驻。
        foreach (var (path, entry) in _cache)
            if (entry.LastScan != _scanId) _cache.Remove(path);

        entries.Sort(static (left, right) =>
        {
            int result = right.SortTime.CompareTo(left.SortTime);
            return result != 0 ? result : StringComparer.Ordinal.Compare(right.ReplayId, left.ReplayId);
        });
        snapshot.Entries = entries;
        return snapshot;
    }

    /// <summary>游戏只认「目录名 == 内部文件名」的结构，这里用同一套规则列举。</summary>
    private static IEnumerable<FileInfo> EnumerateReplayFiles(string root)
    {
        if (!Directory.Exists(root)) yield break;
        string[] directories;
        try
        {
            directories = Directory.GetDirectories(root);
        }
        catch (IOException) { yield break; }
        catch (UnauthorizedAccessException) { yield break; }

        foreach (var directory in directories)
        {
            var id = Path.GetFileName(directory);
            if (string.IsNullOrEmpty(id)) continue;
            var file = new FileInfo(Path.Combine(directory, id));
            if (file.Exists) yield return file;
        }
    }

    /// <summary>注意用游戏主程序的精确进程名判断：工具自己是 AstralParty.Toys.exe，前缀匹配会误判成"游戏在运行"。</summary>
    internal Func<bool> GameRunningProbe { get; init; } = SpeedhackManager.IsGameRunning;

    // ============================== 元数据 ==============================

    private ReplayMeta ReadMeta(string replayId, FileInfo info, bool useSidecar, string libraryRoot)
    {
        var filePath = info.ToString();
        var ticks = info.LastWriteTimeUtc.Ticks;
        if (_cache.TryGetValue(filePath, out var hit) && hit.Size == info.Length && hit.Ticks == ticks)
        {
            hit.LastScan = _scanId;
            return hit.Meta;
        }

        if (useSidecar && TryReadSidecar(replayId, out var sidecar, libraryRoot) &&
            sidecar!.SizeBytes == info.Length && sidecar.ModifiedUtcTicks == ticks)
        {
            CacheMeta(filePath, sidecar);
            return sidecar;
        }

        var bytes = File.ReadAllBytes(filePath);
        var meta = BuildMeta(replayId, bytes, useSidecar ? "library-scan" : "game-scan");
        meta.SizeBytes = info.Length;
        meta.ModifiedUtcTicks = ticks;
        CacheMeta(filePath, meta);
        if (useSidecar)
        {
            try { WriteSidecar(meta, libraryRoot); } catch { /* sidecar 只是缓存，写不进去不影响主流程 */ }
        }
        return meta;
    }

    private bool TryReadSidecar(string replayId, out ReplayMeta? meta, string? libraryRoot = null)
    {
        meta = null;
        try
        {
            var path = Path.Combine(libraryRoot ?? LibraryRoot, IndexFolderName, replayId + ".json");
            if (!File.Exists(path)) return false;
            var loaded = JsonSerializer.Deserialize<ReplayMeta>(File.ReadAllText(path), StoreJson);
            if (loaded is null || loaded.SchemaVersion != CurrentSchemaVersion) return false;
            foreach (var player in loaded.Players)
                player.Nick = Services.Common.NickSanitizer.Clean(player.Nick);
            loaded.WinnerName = Services.Common.NickSanitizer.Clean(loaded.WinnerName);
            if (loaded.WinnerId > 0 && loaded.Players.All(x => x.Id != loaded.WinnerId))
            {
                loaded.WinnerId = 0;
                loaded.WinnerName = "";
            }
            else if (loaded.WinnerName.Length == 0 && loaded.WinnerId > 0)
            {
                loaded.WinnerName = loaded.Players.FirstOrDefault(x => x.Id == loaded.WinnerId)?.Nick ?? "";
            }
            meta = loaded;
            return true;
        }
        catch
        {
            return false;
        }
    }

    /// <summary>Read an existing map index only; never scan, import or maintain the library.</summary>
    public int IndexedMapId(string replayId) => ReplayCdn.IsValidReplayId(replayId, out _) &&
        TryReadSidecar(replayId, out var meta) && meta?.ReplayId == replayId ? Math.Max(0, meta.MapId) : 0;

    /// <summary>直接探测本机回放库或游戏目录是否已有该局回放，不触发全库扫描。</summary>
    public string? FindLocalReplayPath(string replayId)
    {
        if (!ReplayCdn.IsValidReplayId(replayId, out _)) return null;
        var id = replayId.Trim();
        var libPath = LibraryFile(id);
        if (File.Exists(libPath)) return libPath;
        var gamePath = GameFile(id);
        return File.Exists(gamePath) ? gamePath : null;
    }

    private static void WriteSidecar(ReplayMeta meta, string libraryRoot)
    {
        var file = Path.Combine(libraryRoot, IndexFolderName, meta.ReplayId + ".json");
        WriteAtomic(file, JsonSerializer.Serialize(meta, StoreJson));
    }

    private void CacheMeta(string path, ReplayMeta meta)
    {
        if (_cache.Count < MaxCachedReplays || _cache.ContainsKey(path))
            _cache[path] = new CacheEntry(meta.SizeBytes, meta.ModifiedUtcTicks, meta) { LastScan = _scanId };
    }

    private void RecordWrite(string path, ReplayMeta meta, bool inLibrary)
    {
        lock (_indexGate)
        {
            _cache.Remove(path);
            (inLibrary ? _libraryIndex : _gameIndex).Invalidate();
            InvalidateScan();
            if (inLibrary) WriteSidecar(meta, Path.GetDirectoryName(Path.GetDirectoryName(path))!);
            CacheMeta(path, meta);
        }
    }

    private void Forget(string path, bool inLibrary = false)
    {
        lock (_indexGate)
        {
            _cache.Remove(path);
            (inLibrary ? _libraryIndex : _gameIndex).Invalidate();
            InvalidateScan();
        }
    }

    public void Dispose()
    {
        lock (_indexGate)
        {
            _disposed = true;
            _libraryIndex.Dispose();
            _gameIndex.Dispose();
            _cache.Clear();
            _httpClient?.Dispose();
        }
    }

    private ReplayMeta BuildMeta(string replayId, byte[] bytes, string source, string? sha256 = null)
    {
        var meta = new ReplayMeta
        {
            ReplayId = replayId,
            SizeBytes = bytes.LongLength,
            Sha256 = sha256 ?? ReplaySha256(bytes),
            Source = source,
            CapturedUtc = DateTime.UtcNow,
            FrameCount = CountFrames(bytes)
        };

        // 扫描与下载可能同时生成元数据。锁住解析器初始化和配表读取，不阻塞文件下载、哈希计算。
        lock (_protocolGate) return PopulateMeta(meta, bytes);
    }

    private ReplayMeta PopulateMeta(ReplayMeta meta, byte[] bytes)
    {
        if (!EnsureProtocolCore())
        {
            meta.Error = "协议程序集不可用，无法解析结算信息。";
            return meta;
        }

        if (!_protocol!.TryParseSettlement(bytes, out var finish, out var snapshot))
        {
            meta.Error = "解析不出结算帧（cmd 1016），文件可能已损坏或来自不兼容的版本。";
            return meta;
        }

        var room = ReflectionValue.Get(snapshot, "Room");
        meta.Healthy = true;
        meta.GameVersion = ReflectionValue.Text(finish, "Version");
        meta.FinishTime = ReflectionValue.Long(finish, "FinishTime");
        meta.StartTime = ReflectionValue.Long(room, "StartTime");
        if (meta.StartTime > 0 && meta.FinishTime >= meta.StartTime)
            meta.DurationSeconds = (int)(meta.FinishTime - meta.StartTime);

        meta.MapId = ReflectionValue.Int(room, "MapId");
        meta.MapName = _config?.Map(meta.MapId) ?? $"地图 {meta.MapId}";
        var roomMapType = ReflectionValue.Int(room, "MapType");
        meta.MapType = roomMapType != 0 ? roomMapType : ReflectionValue.Int(finish, "MapType");
        meta.Difficulty = ReflectionValue.Int(room, "Difficulty");
        meta.FileReplayId = ReflectionValue.Text(finish, "ReplayId");
        meta.RoundCount = ReflectionValue.Int(room, "Round");

        foreach (var player in ReflectionValue.Items(ReflectionValue.Get(room, "Players")))
        {
            var heroId = ReflectionValue.Int(ReflectionValue.Get(player, "Hero"), "HeroId");
            meta.Players.Add(new ReplayPlayerBrief
            {
                Id = ReflectionValue.Long(player, "Id"),
                Nick = Services.Common.NickSanitizer.Clean(ReflectionValue.Text(player, "Nick")),
                HeroId = heroId,
                HeroName = _config?.Character(heroId) ?? $"角色 {heroId}"
            });
        }

        var rawWinner = ReflectionValue.Long(finish, "Winer");
        var directWinner = rawWinner > 0 ? meta.Players.FirstOrDefault(x => x.Id == rawWinner) : null;
        if (directWinner is not null)
        {
            meta.WinnerId = directWinner.Id;
            meta.WinnerName = directWinner.Nick;
        }
        else
        {
            var rankOneIds = ReflectionValue.Items(ReflectionValue.Get(finish, "Rank"))
                .Where(entry => ReflectionValue.Int(entry, "Value") == 1)
                .Select(entry => ReflectionValue.Long(entry, "Key"))
                .Where(id => id > 0)
                .Distinct()
                .ToList();
            var rankWinner = rankOneIds.Count == 1
                ? meta.Players.FirstOrDefault(x => x.Id == rankOneIds[0])
                : null;
            meta.WinnerId = rankWinner?.Id ?? 0;
            meta.WinnerName = rankWinner?.Nick ?? "";
        }
        return meta;
    }

    private bool EnsureProtocol()
    {
        lock (_protocolGate) return EnsureProtocolCore();
    }

    private bool EnsureProtocolCore()
    {
        if (_protocol is not null) return true;
        if (_protocolUnavailable) return false;
        try
        {
            _protocol = new GameProtocolContext(Path.Combine(_appDirectory, "Protocol"));
            _config = new ConfigCatalog(_protocol, Path.Combine(_appDirectory, "GameData"), Settings.Language);
            return true;
        }
        catch
        {
            _protocolUnavailable = true;
            return false;
        }
    }

    /// <summary>只走帧头，不解析载荷；失败时返回 0。</summary>
    private static int CountFrames(byte[] bytes)
    {
        try
        {
            var count = 0;
            var offset = 0;
            while (offset < bytes.Length)
            {
                if (bytes.Length - offset < 6) return count;
                var payloadLength = BinaryPrimitives.ReadInt32BigEndian(bytes.AsSpan(offset + 2, 4));
                offset += 6;
                if (payloadLength < 0 || payloadLength > bytes.Length - offset) return count;
                offset += payloadLength;
                count++;
            }
            return count;
        }
        catch
        {
            return 0;
        }
    }

    // ============================== 下载（按 ID 从官方 CDN 收进库） ==============================

}
