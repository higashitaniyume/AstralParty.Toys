using System.Text.Json;
using Microsoft.Win32;

namespace AstralParty.Toys.Services.Game;

/// <summary>
/// 多个游戏位置（国服 / 国际服 / TapTap 端…）的统一存放处，外加"当前正在操作的游戏"指针。
/// 模组页与变速器页都以这里的「当前游戏」为准（HybridWindow 负责把它同步进两个管理器各自的状态文件）。
/// </summary>
public sealed class GameLibraryService
{
    private readonly string? _profileDirectoryOverride;
    private readonly object _gate = new();
    private readonly ILogger<GameLibraryService> _logger;

    public GameLibraryService(string? profileDirectory = null, ILogger<GameLibraryService>? logger = null)
    {
        _profileDirectoryOverride = profileDirectory is { Length: > 0 } ? Path.GetFullPath(profileDirectory) : null;
        _logger = logger ?? ToysLog.CreateLogger<GameLibraryService>();
    }

    /// <summary>数据根目录；没显式指定时跟随 <see cref="ToysPaths.Root"/>。</summary>
    public string ProfileDirectory =>
        _profileDirectoryOverride ?? SpeedhackManager.ResolveProfileDirectory();

    private string StorePath => Path.Combine(ProfileDirectory, ToysPaths.StateFolderName, "game-profiles.json");

    // ============================== 读写 ==============================

    public GameLibraryData Load()
    {
        lock (_gate)
        {
            try
            {
                if (!File.Exists(StorePath)) return new GameLibraryData();
                var data = JsonSerializer.Deserialize<GameLibraryData>(File.ReadAllText(StorePath));
                return Sanitize(data ?? new GameLibraryData());
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "读取游戏目录档案失败，使用空档案：{Path}", StorePath);
                return new GameLibraryData();
            }
        }
    }

    private void Save(GameLibraryData data)
    {
        lock (_gate)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(StorePath)!);
            File.WriteAllText(StorePath, JsonSerializer.Serialize(Sanitize(data),
                new JsonSerializerOptions { WriteIndented = true }));
        }
    }

    /// <summary>去重（按规范化路径）、剔空、修正 activeId 指向。</summary>
    private static GameLibraryData Sanitize(GameLibraryData data)
    {
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var cleaned = new List<GameProfile>();
        foreach (var profile in data.Profiles ?? new List<GameProfile>())
        {
            var normalized = SpeedhackManager.NormalizeDirectoryPath(profile.Directory);
            if (normalized.Length == 0) continue;
            profile.Directory = normalized;
            var key = NormalizePath(normalized);
            if (!seen.Add(key)) continue;
            if (string.IsNullOrWhiteSpace(profile.Id)) profile.Id = NewId();
            if (string.IsNullOrWhiteSpace(profile.Edition)) profile.Edition = "custom";
            if (string.IsNullOrWhiteSpace(profile.Label))
                profile.Label = DefaultLabel(profile.Edition, profile.Directory);
            cleaned.Add(profile);
        }

        var activeId = data.ActiveId;
        if (activeId is null || cleaned.All(p => p.Id != activeId))
            activeId = cleaned.FirstOrDefault()?.Id;

        return new GameLibraryData { Profiles = cleaned, ActiveId = activeId };
    }

    // ============================== 迁移 ==============================

    /// <summary>档案为空时，用给定的目录（旧的单目录记忆 + Steam 自动检测结果）各播一颗种子；首个有效目录设为当前。</summary>
    public void SeedFromLegacyIfEmpty(IEnumerable<string?> candidateDirectories) =>
        SeedFromLegacyIfEmpty(() => candidateDirectories);

    /// <summary>只在档案为空时调用目录提供者，避免已有档案仍执行昂贵的 Steam 扫描。</summary>
    public void SeedFromLegacyIfEmpty(Func<IEnumerable<string?>> candidateDirectories)
    {
        var data = Load();
        if (data.Profiles.Count > 0) return;

        var seeds = candidateDirectories()
            .Where(dir => !string.IsNullOrWhiteSpace(dir) && Directory.Exists(dir))
            .Select(dir => dir!)
            .ToList();
        if (seeds.Count == 0) return;

        foreach (var dir in seeds) AddDirectory(dir, activate: false);

        // 首个种子设为当前
        var refreshed = Load();
        if (refreshed.ActiveId is null && refreshed.Profiles.Count > 0)
        {
            refreshed.ActiveId = refreshed.Profiles[0].Id;
            Save(refreshed);
        }
    }

    // ============================== 档案 CRUD ==============================

    public IReadOnlyList<GameProfileView> GetProfiles()
    {
        var data = Load();
        return data.Profiles.Select(p => ToView(p, p.Id == data.ActiveId)).ToArray();
    }

    public GameProfile? GetActive()
    {
        var data = Load();
        return data.Profiles.FirstOrDefault(p => p.Id == data.ActiveId);
    }

    /// <summary>当前游戏目录（校验存在）；没有有效档案时返回 null。</summary>
    public string? GetActiveDirectory()
    {
        var active = GetActive();
        return active is not null && Directory.Exists(active.Directory) ? active.Directory : null;
    }

    /// <summary>添加一个目录（已存在则返回既有档案）；activate=true 时顺便设为当前。</summary>
    public GameProfileView AddDirectory(string directory, bool activate = true, string? label = null, string? edition = null)
    {
        directory = SpeedhackManager.NormalizeDirectoryPath(directory);
        var data = Load();
        var key = NormalizePath(directory);
        var existing = data.Profiles.FirstOrDefault(p => NormalizePath(p.Directory) == key);
        if (existing is null)
        {
            var exe = DetectExe(directory);
            var resolvedEdition = edition ?? DetectEdition(directory, exe);
            existing = new GameProfile
            {
                Id = NewId(),
                Directory = directory,
                Edition = resolvedEdition,
                Label = string.IsNullOrWhiteSpace(label) ? DefaultLabel(resolvedEdition, directory) : label!
            };
            data.Profiles.Add(existing);
        }
        else if (!string.IsNullOrWhiteSpace(label))
        {
            existing.Label = label!;
        }

        if (activate) data.ActiveId = existing.Id;
        Save(data);

        var reloaded = Load();
        var view = reloaded.Profiles.FirstOrDefault(p => NormalizePath(p.Directory) == key);
        return view is not null ? ToView(view, view.Id == reloaded.ActiveId) : ToView(existing, activate);
    }

    public void SetActive(string id)
    {
        var data = Load();
        if (data.Profiles.Any(p => p.Id == id))
        {
            data.ActiveId = id;
            Save(data);
        }
    }

    public void UpdateProfile(string id, string? label, string? edition)
    {
        var data = Load();
        var profile = data.Profiles.FirstOrDefault(p => p.Id == id);
        if (profile is null) return;
        if (!string.IsNullOrWhiteSpace(label)) profile.Label = label!.Trim();
        if (!string.IsNullOrWhiteSpace(edition)) profile.Edition = edition!;
        Save(data);
    }

    public void Remove(string id)
    {
        var data = Load();
        data.Profiles.RemoveAll(p => p.Id == id);
        if (data.ActiveId == id) data.ActiveId = data.Profiles.FirstOrDefault()?.Id;
        Save(data);
    }

    public string? GetDirectory(string id) => Load().Profiles.FirstOrDefault(p => p.Id == id)?.Directory;

    // ============================== 校验 / 识别 ==============================

    /// <summary>目录里的游戏主程序；优先匹配已知主程序名（AstralParty*.exe / 吉星派对.exe），Unity 目录中排除崩溃处理器并优先匹配存在同名 *_Data 的 exe。</summary>
    public static string? DetectExe(string directory)
    {
        var knownExe = SpeedhackManager.FindKnownGameExe(directory);
        if (knownExe is not null) return knownExe;

        try
        {
            // 玩家手动选中的渠道目录可能使用完全不同的 exe 名。
            // 只有同时具备 UnityPlayer.dll 与 Unity *_Data 目录时才回退，避免把普通目录里的 exe 当游戏。
            if (!File.Exists(Path.Combine(directory, "UnityPlayer.dll"))
                || !Directory.EnumerateDirectories(directory, "*_Data").Any())
                return null;

            var candidates = Directory.EnumerateFiles(directory, "*.exe")
                .Select(Path.GetFileName)
                .Where(name => !string.IsNullOrEmpty(name) && !IsIgnoredHelperExe(name!))
                .Select(name => name!)
                .OrderByDescending(name => Directory.Exists(Path.Combine(directory, Path.GetFileNameWithoutExtension(name) + "_Data")))
                .ThenBy(name => name, StringComparer.OrdinalIgnoreCase)
                .ToList();
            return candidates.FirstOrDefault();
        }
        catch
        {
            return null;
        }
    }

    private static bool IsIgnoredHelperExe(string fileName)
        => fileName.StartsWith("UnityCrashHandler", StringComparison.OrdinalIgnoreCase)
           || fileName.Equals("createdump.exe", StringComparison.OrdinalIgnoreCase);

    /// <summary>判断目录是否确实为吉星派对（优先核对 *_Data\app.info，缺失时回退已知 exe 名）。</summary>
    public static bool IsKnownAstralGame(string directory, string? exeName = null)
        => IsKnownAstralGame(directory, exeName, out _, out _);

    public static bool IsKnownAstralGame(string directory, string? exeName, out string? company, out string? product)
    {
        company = null;
        product = null;
        if (string.IsNullOrWhiteSpace(directory) || !Directory.Exists(directory)) return false;

        if (AccountProfileService.TryReadAppInfo(directory, out var appCompany, out var appProduct))
        {
            company = appCompany;
            product = appProduct;
            if (string.Equals(appCompany, "feimo", StringComparison.OrdinalIgnoreCase)
                || appProduct.StartsWith("AstralParty", StringComparison.OrdinalIgnoreCase)
                || appProduct.Contains("吉星派对", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
        }

        if (!ValidateUnityStructure(directory)) return false;

        var exe = exeName ?? DetectExe(directory);
        if (string.IsNullOrWhiteSpace(exe)) return false;
        return exe.StartsWith("AstralParty", StringComparison.OrdinalIgnoreCase)
               || string.Equals(exe, SpeedhackManager.ChannelGameExeName, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// 当所选目录本身不是 Unity 游戏目录（例如官方/B 站启动器根目录 <c>W:\AstralParty</c>）时，
    /// 在其直接子目录中查找唯一一个有效的吉星派对游戏目录（如 <c>AstralParty Game</c>）。
    /// </summary>
    public static string? ResolveGameSubdirectory(string? directory)
    {
        if (string.IsNullOrWhiteSpace(directory) || !Directory.Exists(directory)) return null;
        if (ValidateUnityStructure(directory)) return null;

        var matches = new List<string>();
        foreach (var sub in SafeDirs(directory))
        {
            if (ValidateUnityStructure(sub) && IsKnownAstralGame(sub))
                matches.Add(SpeedhackManager.NormalizeDirectoryPath(sub));
        }
        return matches.Count == 1 ? matches[0] : null;
    }

    /// <summary>
    /// 是否是标准 Unity 游戏目录：存在 <c>&lt;exe名&gt;_Data\</c>（或任意 <c>*_Data\</c>）且同目录有 UnityPlayer.dll。
    /// </summary>
    public static bool ValidateUnityStructure(string directory)
    {
        try
        {
            if (!Directory.Exists(directory)) return false;
            if (!File.Exists(Path.Combine(directory, "UnityPlayer.dll"))) return false;

            var exe = DetectExe(directory);
            if (exe is not null)
            {
                var dataDir = Path.Combine(directory, Path.GetFileNameWithoutExtension(exe) + "_Data");
                if (Directory.Exists(dataDir)) return true;
            }
            // 回退：任意 *_Data 文件夹
            return Directory.EnumerateDirectories(directory, "*_Data").Any();
        }
        catch
        {
            return false;
        }
    }

    /// <summary>按 exe 名 / 路径猜测区服（用户可在界面改）。</summary>
    public static string DetectEdition(string directory, string? exeName = null)
    {
        var dirLower = (directory ?? "").ToLowerInvariant();
        if (dirLower.Contains("taptap")) return "taptap";

        var exe = (exeName ?? DetectExe(directory ?? "") ?? "").ToLowerInvariant();
        if (exe.Contains("_cn")) return "cn";
        if (exe == "astralparty.exe") return "global";
        return "custom";
    }

    public static string EditionLabel(string edition) => edition switch
    {
        "cn" => "国服",
        "global" => "国际服",
        "taptap" => "TapTap",
        _ => "自定义"
    };

    private static string DefaultLabel(string edition, string directory)
    {
        var name = EditionLabel(edition);
        if (edition == "custom")
        {
            var leaf = SafeLeafName(directory);
            return string.IsNullOrEmpty(leaf) ? "吉星派对" : leaf;
        }
        return $"吉星派对 · {name}";
    }

    // ============================== 系统搜索 ==============================

    /// <summary>快速扫描：Steam 库 + 注册表卸载项 / App Paths + 常见安装位置（秒级返回）。</summary>
    public IReadOnlyList<GameScanCandidate> QuickScan()
    {
        var dirs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var sources = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        void Consider(string? dir, string source)
        {
            if (string.IsNullOrWhiteSpace(dir)) return;
            var full = TryFullPath(dir);
            if (full is null || !Directory.Exists(full)) return;
            if (DetectExe(full) is null || !ValidateUnityStructure(full)) return;
            if (dirs.Add(NormalizePath(full))) sources[NormalizePath(full)] = source;
        }

        foreach (var dir in SpeedhackManager.EnumerateGameDirectories()) Consider(dir, "steam");
        foreach (var dir in ScanRegistry()) Consider(dir, "registry");
        foreach (var dir in ScanCommonLocations()) Consider(dir, "common");

        return BuildCandidates(dirs, sources);
    }

    /// <summary>深度扫描：遍历指定盘符的所有目录找 AstralParty*.exe（慢、可取消，带进度回调）。</summary>
    public IReadOnlyList<GameScanCandidate> DeepScan(string driveRoot, CancellationToken token,
        Action<int, string>? onProgress = null)
    {
        var dirs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var sources = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var scanned = 0;

        var stack = new Stack<string>();
        stack.Push(driveRoot);
        while (stack.Count > 0)
        {
            token.ThrowIfCancellationRequested();
            var current = stack.Pop();
            scanned++;
            if (scanned % 200 == 0) onProgress?.Invoke(scanned, current);

            // exe 命中且具备 Unity 游戏结构（跳过仅含启动器 exe 的根目录）
            if (SpeedhackManager.HasKnownGameExe(current) && ValidateUnityStructure(current))
            {
                var norm = NormalizePath(current);
                if (dirs.Add(norm)) sources[norm] = "deep";
            }

            try
            {
                foreach (var sub in Directory.EnumerateDirectories(current))
                {
                    var name = SafeLeafName(sub);
                    // 跳过明显不含游戏的系统目录，省时间
                    if (name is "Windows" or "$Recycle.Bin" or "System Volume Information") continue;
                    stack.Push(sub);
                }
            }
            catch { /* 无权限，跳过 */ }
        }

        onProgress?.Invoke(scanned, driveRoot);
        return BuildCandidates(dirs, sources);
    }

    public static IReadOnlyList<string> FixedDriveRoots()
    {
        try
        {
            return DriveInfo.GetDrives()
                .Where(d => d.DriveType == DriveType.Fixed && d.IsReady)
                .Select(d => d.RootDirectory.FullName)
                .ToArray();
        }
        catch
        {
            return new[] { @"C:\" };
        }
    }

    private IReadOnlyList<GameScanCandidate> BuildCandidates(HashSet<string> dirs, Dictionary<string, string> sources)
    {
        var added = Load().Profiles.Select(p => NormalizePath(p.Directory)).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var list = new List<GameScanCandidate>();
        foreach (var norm in dirs)
        {
            // norm 是规范化后的 key；直接用它作为展示路径即可（已 FullPath 过）
            var directory = norm;
            var exe = DetectExe(directory) ?? "";
            var edition = DetectEdition(directory, exe);
            var isKnown = IsKnownAstralGame(directory, exe.Length > 0 ? exe : null, out var appCompany, out var appProduct);
            list.Add(new GameScanCandidate
            {
                Directory = directory,
                ExeName = exe,
                Edition = edition,
                EditionLabel = EditionLabel(edition),
                Valid = ValidateUnityStructure(directory),
                AlreadyAdded = added.Contains(norm),
                IsKnownAstralGame = isKnown,
                AppCompany = appCompany,
                AppProduct = appProduct,
                Source = sources.TryGetValue(norm, out var src) ? src : ""
            });
        }
        return list.OrderByDescending(c => c.Valid).ThenBy(c => c.Directory, StringComparer.OrdinalIgnoreCase).ToArray();
    }

    private static IEnumerable<string> ScanRegistry()
    {
        var results = new List<string>();

        // 卸载项：DisplayName 含 Astral Party 或 InstallLocation 指向游戏
        foreach (var (hive, subKey) in new (RegistryKey, string)[]
                 {
                     (Registry.LocalMachine, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
                     (Registry.LocalMachine, @"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
                     (Registry.CurrentUser, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall")
                 })
        {
            try
            {
                using var root = hive.OpenSubKey(subKey);
                if (root is null) continue;
                foreach (var name in root.GetSubKeyNames())
                {
                    try
                    {
                        using var entry = root.OpenSubKey(name);
                        if (entry is null) continue;
                        var display = entry.GetValue("DisplayName") as string ?? "";
                        var location = entry.GetValue("InstallLocation") as string ?? "";
                        var isAstral = display.Contains("Astral", StringComparison.OrdinalIgnoreCase)
                                       && display.Contains("Party", StringComparison.OrdinalIgnoreCase);
                        if (!string.IsNullOrWhiteSpace(location) && (isAstral || DirectoryHasGameExe(location)))
                        {
                            results.Add(location);
                            foreach (var sub in SafeDirs(location))
                                results.Add(sub);
                        }
                    }
                    catch { /* 单个项读不动就跳过 */ }
                }
            }
            catch { /* 该 hive 读不动就跳过 */ }
        }

        // App Paths：AstralParty*.exe
        foreach (var hive in new[] { Registry.LocalMachine, Registry.CurrentUser })
        {
            try
            {
                using var appPaths = hive.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths");
                if (appPaths is null) continue;
                foreach (var name in appPaths.GetSubKeyNames())
                {
                    if (!name.StartsWith("AstralParty", StringComparison.OrdinalIgnoreCase)) continue;
                    try
                    {
                        using var entry = appPaths.OpenSubKey(name);
                        var path = entry?.GetValue("Path") as string
                                   ?? Path.GetDirectoryName(entry?.GetValue(null) as string ?? "");
                        if (!string.IsNullOrWhiteSpace(path))
                        {
                            results.Add(path!);
                            foreach (var sub in SafeDirs(path!))
                                results.Add(sub);
                        }
                    }
                    catch { /* 跳过 */ }
                }
            }
            catch { /* 跳过 */ }
        }

        return results;
    }

    private static IEnumerable<string> ScanCommonLocations()
    {
        var roots = new List<string>();
        foreach (var special in new[]
                 {
                     Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                     Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                     Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
                 })
        {
            if (!string.IsNullOrWhiteSpace(special)) roots.Add(special);
        }
        // 各固定盘根下的 TapTap / Games 常见目录
        foreach (var drive in FixedDriveRoots())
        {
            roots.Add(Path.Combine(drive, "TapTap"));
            roots.Add(Path.Combine(drive, "Program Files", "TapTap"));
            roots.Add(Path.Combine(drive, "Games"));
        }

        var results = new List<string>();
        foreach (var root in roots.Where(Directory.Exists).Distinct(StringComparer.OrdinalIgnoreCase))
        {
            if (DirectoryHasGameExe(root)) results.Add(root);
            foreach (var sub in SafeDirs(root))
            {
                if (DirectoryHasGameExe(sub)) results.Add(sub);
                foreach (var sub2 in SafeDirs(sub)) // TapTap 常见嵌套：TapTap\Games\<游戏>\
                    if (DirectoryHasGameExe(sub2)) results.Add(sub2);
            }
        }
        return results;
    }

    // ============================== 小工具 ==============================

    private static bool DirectoryHasGameExe(string directory)
    {
        try
        {
            return Directory.Exists(directory) && DetectExe(directory) is not null;
        }
        catch
        {
            return false;
        }
    }

    private static IEnumerable<string> SafeDirs(string path)
    {
        try { return Directory.EnumerateDirectories(path); }
        catch { return Array.Empty<string>(); }
    }

    private GameProfileView ToView(GameProfile profile, bool active)
    {
        var exists = Directory.Exists(profile.Directory);
        var exe = exists ? DetectExe(profile.Directory) : null;
        string? companyOut = null;
        string? productOut = null;
        var isKnown = exists && IsKnownAstralGame(profile.Directory, exe, out companyOut, out productOut);
        return new GameProfileView
        {
            Id = profile.Id,
            Label = profile.Label,
            Directory = profile.Directory,
            Edition = profile.Edition,
            EditionLabel = EditionLabel(profile.Edition),
            Active = active,
            DirectoryExists = exists,
            Valid = exists && ValidateUnityStructure(profile.Directory),
            ExeName = exe,
            IsKnownAstralGame = isKnown,
            AppCompany = companyOut,
            AppProduct = productOut
        };
    }

    private static string NormalizePath(string path)
    {
        var full = TryFullPath(path) ?? path;
        return full.TrimEnd('\\', '/').ToLowerInvariant();
    }

    private static string? TryFullPath(string path)
    {
        try { return Path.GetFullPath(path); }
        catch { return null; }
    }

    private static string SafeLeafName(string path)
    {
        try { return new DirectoryInfo(path.TrimEnd('\\', '/')).Name; }
        catch { return ""; }
    }

    private static string NewId() => Guid.NewGuid().ToString("N")[..8];
}
