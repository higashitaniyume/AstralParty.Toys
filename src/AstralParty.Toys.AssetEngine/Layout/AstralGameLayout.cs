using System.Text.RegularExpressions;

namespace AstralParty.Toys.AssetEngine.Layout;

/// <summary>
/// 新引擎工作区路径布局：<c>&lt;游戏目录&gt;\AstralParty_ModLoader\prism\</c>。
/// </summary>
public sealed record PrismStoreLayout(string GameDirectory)
{
    public const string LoaderFolderName = "AstralParty_ModLoader";
    public const string PrismFolderName = "prism";
    public const string LegacyStoreFolderName = "AstralParty_ResourceMods";

    public string LoaderRoot => Path.Combine(GameDirectory, LoaderFolderName);
    public string Root => Path.Combine(LoaderRoot, PrismFolderName);
    public string LegacyRoot => Path.Combine(GameDirectory, LegacyStoreFolderName);

    public string ManifestPath => Path.Combine(Root, "installed.json");
    public string PackagesDirectory => Path.Combine(Root, "packages");
    public string DisabledDirectory => Path.Combine(Root, "disabled");
    public string BackupRoot => Path.Combine(Root, "backup");
    public string CacheDirectory => Path.Combine(Root, "cache");
    public string GeneratedRoot => Path.Combine(Root, "generated");
    public string WorkDirectory => Path.Combine(Root, ".work");

    public string BackupDirectory(string catalogVersion) => Path.Combine(BackupRoot, SanitizeSegment(catalogVersion));
    public string GeneratedDirectory(string catalogVersion) => Path.Combine(GeneratedRoot, SanitizeSegment(catalogVersion));
    public string IndexFilePath(string catalogVersion) => Path.Combine(CacheDirectory, $"index-{SanitizeSegment(catalogVersion)}.json");
    public string MergeCachePath(string catalogVersion) => Path.Combine(CacheDirectory, $"merge-cache-{SanitizeSegment(catalogVersion)}.json");

    private static string SanitizeSegment(string value)
    {
        if (string.IsNullOrWhiteSpace(value)) return "unknown";
        var invalid = Path.GetInvalidFileNameChars();
        var chars = value.Trim().Select(ch => invalid.Contains(ch) ? '_' : ch).ToArray();
        return new string(chars);
    }
}

/// <summary>
/// 解析《吉星派对》游戏安装目录、Addressables catalog（LocalLow 与 StreamingAssets）
/// 以及所有官方 AssetBundle 存放目录（支持 Unity 2022 的 <c>*_Data\com.unity.addressables\AssetBundles</c>）。
/// </summary>
public sealed record AstralGameLayout(
    string GameDirectory,
    string DataDirectory,
    string Company,
    string Product,
    string CatalogVersion,
    string CatalogJsonPath,
    string CatalogBundlePath,
    string StreamingAssetsAaDirectory,
    IReadOnlyList<string> BundleCacheDirectories)
{
    private static readonly Regex CatalogVersionPattern = new(@"catalog_(?<v>[0-9A-Za-z._\-]+)\.hash", RegexOptions.Compiled);

    public bool CatalogJsonExists => CatalogJsonPath.Length > 0 && File.Exists(CatalogJsonPath);
    public bool CatalogBundleExists => CatalogBundlePath.Length > 0 && File.Exists(CatalogBundlePath);
    public PrismStoreLayout Prism => new(GameDirectory);

    public static AstralGameLayout? TryResolve(string? gameDirectory, string? localLowOverride = null)
    {
        if (string.IsNullOrWhiteSpace(gameDirectory)) return null;
        string root;
        try { root = Path.GetFullPath(gameDirectory.Trim()); }
        catch { return null; }
        if (!Directory.Exists(root)) return null;

        string? dataDir = FindDataDirectory(root);
        if (dataDir is null) return null;

        var (company, product) = ReadAppInfo(dataDir);
        var localLowRoot = !string.IsNullOrWhiteSpace(localLowOverride)
            ? localLowOverride
            : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "AppData", "LocalLow");
        var localLowAa = Path.Combine(localLowRoot, company, product, "com.unity.addressables");

        var streamingAa = Path.Combine(dataDir, "StreamingAssets", "aa");
        var version = ResolveCatalogVersion(streamingAa, localLowAa);
        var jsonPath = version.Length > 0 ? Path.Combine(localLowAa, $"catalog_{version}.json") : "";
        var bundlePath = Path.Combine(streamingAa, "catalog.bundle");

        // 新版星趴把缓存 AssetBundles 放在 *_Data\com.unity.addressables\AssetBundles，
        // 旧版或部分环境则放在 LocalLow\...\com.unity.addressables\AssetBundles；全部纳入索引。
        var cacheDirs = new[]
        {
            Path.Combine(dataDir, "com.unity.addressables", "AssetBundles"),
            Path.Combine(root, "com.unity.addressables", "AssetBundles"),
            Path.Combine(localLowAa, "AssetBundles")
        }
        .Distinct(StringComparer.OrdinalIgnoreCase)
        .ToArray();

        return new AstralGameLayout(
            root,
            dataDir,
            company,
            product,
            version,
            jsonPath,
            bundlePath,
            streamingAa,
            cacheDirs);
    }

    private static string? FindDataDirectory(string root)
    {
        try
        {
            return Directory.EnumerateDirectories(root, "*_Data", SearchOption.TopDirectoryOnly)
                .FirstOrDefault(dir => File.Exists(Path.Combine(dir, "app.info")))
                ?? Directory.EnumerateDirectories(root, "*_Data", SearchOption.TopDirectoryOnly).FirstOrDefault();
        }
        catch (IOException) { return null; }
        catch (UnauthorizedAccessException) { return null; }
    }

    private static (string Company, string Product) ReadAppInfo(string dataDir)
    {
        const string defaultCompany = "feimo";
        const string defaultProduct = "AstralParty_CN";
        var appInfo = Path.Combine(dataDir, "app.info");
        if (!File.Exists(appInfo)) return (defaultCompany, defaultProduct);

        try
        {
            var lines = File.ReadAllLines(appInfo)
                .Select(line => line.Trim())
                .Where(line => line.Length > 0)
                .ToArray();
            if (lines.Length >= 2)
                return (lines[0], lines[1]);
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        return (defaultCompany, defaultProduct);
    }

    private static string ResolveCatalogVersion(string streamingAa, string localLowAa)
    {
        var settings = Path.Combine(streamingAa, "settings.json");
        if (File.Exists(settings))
        {
            try
            {
                var match = CatalogVersionPattern.Match(File.ReadAllText(settings));
                if (match.Success) return match.Groups["v"].Value;
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        if (Directory.Exists(localLowAa))
        {
            try
            {
                return Directory.EnumerateFiles(localLowAa, "catalog_*.json", SearchOption.TopDirectoryOnly)
                    .Select(Path.GetFileName)
                    .Where(name => !string.IsNullOrEmpty(name))
                    .Select(name => name!["catalog_".Length..^".json".Length])
                    .OrderByDescending(name => name, StringComparer.OrdinalIgnoreCase)
                    .FirstOrDefault() ?? "";
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        return "";
    }
}
