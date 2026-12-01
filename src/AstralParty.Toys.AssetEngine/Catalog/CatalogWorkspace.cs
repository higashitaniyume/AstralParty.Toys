using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using AddressablesTools;
using AddressablesTools.Catalog;
using AddressablesTools.Classes;
using AssetsTools.NET.Extra;
using AstralParty.Toys.AssetEngine.Engine;
using AstralParty.Toys.AssetEngine.Layout;

namespace AstralParty.Toys.AssetEngine.Catalog;

public sealed record OfficialBundleEntry(
    string PrimaryKey,
    string BundleName,
    string Stem,
    string DiskPath,
    int CatalogIndex,
    ResourceLocation Location);

/// <summary>
/// 封装 Addressables <c>catalog_&lt;ver&gt;.json</c> 与 <c>catalog.bundle</c> 的加载、依赖解析、
/// 重定向/新增操作、以及原子校验写回。
/// </summary>
public sealed class CatalogWorkspace
{
    public const string AssetBundleProviderId = "UnityEngine.ResourceManagement.ResourceProviders.AssetBundleProvider";
    public const string BundledAssetProviderId = "UnityEngine.ResourceManagement.ResourceProviders.BundledAssetProvider";

    private static readonly Regex CabNameRegex = new(@"CAB-[0-9a-f]{32}", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private readonly List<CatalogSlot> _slots;
    private readonly Dictionary<ContentCatalogData, ResourceLocation?> _sharedScriptBundleCache = new();
    private readonly Dictionary<ContentCatalogData, string?> _sharedScriptCabCache = new();

    private sealed class CatalogSlot
    {
        public required string TargetPath { get; init; }
        public required string? TemplateBundlePath { get; init; }
        public required bool IsBundle { get; init; }
        public required ContentCatalogData Catalog { get; init; }
        public Dictionary<string, ResourceLocation> SyntheticBundles { get; } = new(StringComparer.OrdinalIgnoreCase);
    }

    private CatalogWorkspace(AstralGameLayout layout, List<CatalogSlot> slots)
    {
        Layout = layout;
        _slots = slots;
    }

    public AstralGameLayout Layout { get; }
    public int LoadedCatalogCount => _slots.Count;

    public static ContentCatalogData LoadJson(string path) =>
        AddressablesCatalogFileParser.FromJsonString(File.ReadAllText(path));

    public static ContentCatalogData LoadBundle(string path) =>
        AddressablesCatalogFileParser.FromBundle(path);

    public static CatalogWorkspace OpenFromSources(
        AstralGameLayout layout,
        string jsonSourcePath,
        string? bundleSourcePath,
        string? bundleTemplatePath = null)
    {
        var slots = new List<CatalogSlot>();
        if (File.Exists(jsonSourcePath))
        {
            slots.Add(new CatalogSlot
            {
                TargetPath = layout.CatalogJsonPath,
                TemplateBundlePath = null,
                IsBundle = false,
                Catalog = LoadJson(jsonSourcePath)
            });
        }

        if (!string.IsNullOrEmpty(bundleSourcePath) && File.Exists(bundleSourcePath))
        {
            slots.Add(new CatalogSlot
            {
                TargetPath = layout.CatalogBundlePath,
                TemplateBundlePath = bundleTemplatePath ?? bundleSourcePath,
                IsBundle = true,
                Catalog = LoadBundle(bundleSourcePath)
            });
        }

        return new CatalogWorkspace(layout, slots);
    }

    public IEnumerable<ContentCatalogData> Catalogs => _slots.Select(s => s.Catalog);

    public bool HasAddressable(string key) =>
        !string.IsNullOrWhiteSpace(key) && _slots.Any(s => s.Catalog.Resources.ContainsKey(key));

    /// <summary>
    /// 通过 Mod 包内资产的 Addressable Key 直接在 Catalog 中 O(1) 定位其所属官方 Bundle PrimaryKey，
    /// 无需全量扫描所有官方包即可命中大多数贴图/角色立绘/技能包。
    /// </summary>
    public string? TryResolveOfficialBundleKeyByAssetKeys(IEnumerable<string> assetKeys)
    {
        var counts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        foreach (var key in assetKeys)
        {
            if (string.IsNullOrWhiteSpace(key)) continue;
            foreach (var slot in _slots)
            {
                if (!slot.Catalog.Resources.TryGetValue(key, out var locs)) continue;
                foreach (var loc in locs)
                {
                    if (loc.ProviderId != BundledAssetProviderId) continue;
                    var dep = GetPrimaryBundleDependency(slot.Catalog, loc);
                    if (dep is null || string.IsNullOrEmpty(dep.PrimaryKey)) continue;
                    var disk = ResolveBundleDiskPath(dep);
                    if (string.IsNullOrEmpty(disk) || !File.Exists(disk)) continue;
                    counts[dep.PrimaryKey] = counts.TryGetValue(dep.PrimaryKey, out var c) ? c + 1 : 1;
                }
            }
        }

        if (counts.Count == 0) return null;
        return counts.OrderByDescending(kv => kv.Value).First().Key;
    }

    public IReadOnlyList<OfficialBundleEntry> EnumerateOfficialBundles()
    {
        var results = new List<OfficialBundleEntry>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        for (int i = 0; i < _slots.Count; i++)
        {
            var ccd = _slots[i].Catalog;
            foreach (var pair in ccd.Resources)
            {
                foreach (var loc in pair.Value)
                {
                    if (loc.ProviderId != AssetBundleProviderId) continue;
                    var pk = loc.PrimaryKey ?? pair.Key.ToString() ?? "";
                    if (pk.Length == 0 || !seen.Add(pk)) continue;
                    if (loc.Data is not WrappedSerializedObject { Object: AssetBundleRequestOptions abro }) continue;
                    var diskPath = ResolveBundleDiskPath(loc);
                    if (string.IsNullOrEmpty(diskPath) || !File.Exists(diskPath)) continue;
                    results.Add(new OfficialBundleEntry(
                        pk,
                        abro.BundleName ?? pk,
                        Stem(abro.BundleName ?? pk),
                        diskPath,
                        i,
                        loc));
                    break;
                }
            }
        }
        return results;
    }

    public string ResolveBundleDiskPath(ResourceLocation dep)
    {
        var id = dep.InternalId ?? "";
        if (string.IsNullOrEmpty(id)) return "";

        if (Path.IsPathRooted(id) && File.Exists(id))
            return id;

        if (id.StartsWith("{UnityEngine.AddressableAssets.Addressables.RuntimePath}", StringComparison.Ordinal))
        {
            var rel = id["{UnityEngine.AddressableAssets.Addressables.RuntimePath}".Length..].TrimStart('/', '\\');
            var candidate = Path.Combine(Layout.StreamingAssetsAaDirectory, rel.Replace('/', Path.DirectorySeparatorChar));
            if (File.Exists(candidate)) return candidate;
        }

        if (id.StartsWith("{App.WebServerConfig.Path}", StringComparison.Ordinal)
            && dep.Data is WrappedSerializedObject { Object: AssetBundleRequestOptions abro })
        {
            var pkStem = Path.GetFileNameWithoutExtension(dep.PrimaryKey ?? "");
            var bundleStem = Path.GetFileNameWithoutExtension(abro.BundleName ?? "");
            var hash = abro.Hash ?? "";

            foreach (var cacheDir in Layout.BundleCacheDirectories)
            {
                // Addressables 缓存目录常见布局：<AssetBundles>\<BundleNameStem>\<PrimaryKeyStem>\__data 或 <BundleNameStem>\<Hash>\__data
                if (bundleStem.Length > 0 && pkStem.Length > 0)
                {
                    var p1 = Path.Combine(cacheDir, bundleStem, pkStem, "__data");
                    if (File.Exists(p1)) return p1;
                }
                if (bundleStem.Length > 0 && hash.Length > 0)
                {
                    var p2 = Path.Combine(cacheDir, bundleStem, hash, "__data");
                    if (File.Exists(p2)) return p2;
                }
                if (pkStem.Length > 0 && hash.Length > 0)
                {
                    var p3 = Path.Combine(cacheDir, pkStem, hash, "__data");
                    if (File.Exists(p3)) return p3;
                }
            }
        }

        return "";
    }

    public (bool Success, int RedirectCount, string? OfficialDiskPath) RedirectTarget(
        string targetKey,
        string modBundleFile,
        string? containerOverride,
        string? requiredDependencyKey,
        CabAligner? cabAligner,
        string? alignedOutputDir,
        EngineSession session)
    {
        if (!File.Exists(modBundleFile) || !HasAddressable(targetKey))
            return (false, 0, null);

        var totalRedirects = 0;
        string? firstOfficialDisk = null;

        foreach (var slot in _slots)
        {
            if (!slot.Catalog.Resources.TryGetValue(targetKey, out var locations) || locations.Count == 0)
                continue;

            foreach (var loc in locations.ToList())
            {
                if (loc.ProviderId == AssetBundleProviderId)
                {
                    var officialDisk = ResolveBundleDiskPath(loc);
                    firstOfficialDisk ??= officialDisk;
                    var effectiveBundle = modBundleFile;
                    if (cabAligner is not null && !string.IsNullOrEmpty(alignedOutputDir))
                    {
                        effectiveBundle = cabAligner.AlignReplacedBundle(
                            modBundleFile,
                            officialDisk,
                            TryResolveLocalSharedMonoScriptCab(slot.Catalog),
                            alignedOutputDir,
                            session);
                    }

                    loc.InternalId = effectiveBundle;
                    totalRedirects++;
                    continue;
                }

                if (loc.ProviderId != BundledAssetProviderId)
                    continue;

                var firstDep = GetPrimaryBundleDependency(slot.Catalog, loc);
                if (firstDep is null) continue;

                if (!string.IsNullOrWhiteSpace(requiredDependencyKey)
                    && !string.Equals(requiredDependencyKey, firstDep.PrimaryKey, StringComparison.OrdinalIgnoreCase)
                    && !string.Equals("prism." + requiredDependencyKey, firstDep.PrimaryKey, StringComparison.OrdinalIgnoreCase)
                    && !string.Equals("patched." + requiredDependencyKey, firstDep.PrimaryKey, StringComparison.OrdinalIgnoreCase))
                {
                    if (locations.Count > 1) continue;
                }

                firstOfficialDisk ??= ResolveBundleDiskPath(firstDep);
                var alignedBundle = modBundleFile;
                if (cabAligner is not null && !string.IsNullOrEmpty(alignedOutputDir))
                {
                    alignedBundle = cabAligner.AlignContentBundle(
                        modBundleFile,
                        CollectReferenceCabs(slot.Catalog, loc),
                        TryResolveLocalSharedMonoScriptCab(slot.Catalog),
                        alignedOutputDir,
                        session);
                }

                var synthetic = GetOrCreateSyntheticBundle(slot, alignedBundle, firstDep);
                if (synthetic is null) continue;

                AttachExtraDependencies(slot.Catalog, loc, synthetic);
                if (loc.Dependencies is not null)
                {
                    loc.Dependencies.Clear();
                    loc.Dependencies.Add(synthetic);
                    foreach (var sibling in slot.Catalog.Resources[synthetic.PrimaryKey].Skip(1))
                        loc.Dependencies.Add(sibling);
                }
                else if (loc.DependencyKey is not null)
                {
                    loc.DependencyKey = synthetic.PrimaryKey;
                    loc.DependencyHashCode = synthetic.HashCode;
                }

                if (!string.IsNullOrWhiteSpace(containerOverride))
                    loc.InternalId = containerOverride;

                totalRedirects++;
            }
        }

        return (totalRedirects > 0, totalRedirects, firstOfficialDisk);
    }

    public bool AddOrOverwriteAddressable(
        string newKey,
        string modBundleFile,
        string? containerOverride,
        string? referenceKey,
        CabAligner? cabAligner,
        string? alignedOutputDir,
        EngineSession session)
    {
        if (string.IsNullOrWhiteSpace(newKey) || !File.Exists(modBundleFile))
            return false;

        var exists = HasAddressable(newKey);
        if (exists && string.IsNullOrWhiteSpace(containerOverride))
            return false;

        var changed = false;
        foreach (var slot in _slots)
        {
            var ccd = slot.Catalog;
            var resolvedRef = ResolveReferenceKeyOrLocalFallback(ccd, referenceKey);
            if (resolvedRef is null) continue;

            var referenceLoc = FindBundledAsset(ccd, resolvedRef);
            if (referenceLoc is null) continue;

            var refDep = GetPrimaryBundleDependency(ccd, referenceLoc);
            if (refDep is null) continue;

            var alignedBundle = modBundleFile;
            if (cabAligner is not null && !string.IsNullOrEmpty(alignedOutputDir))
            {
                alignedBundle = cabAligner.AlignContentBundle(
                    modBundleFile,
                    CollectReferenceCabs(ccd, referenceLoc),
                    TryResolveLocalSharedMonoScriptCab(ccd),
                    alignedOutputDir,
                    session);
            }

            var synthetic = GetOrCreateSyntheticBundle(slot, alignedBundle, refDep);
            if (synthetic is null) continue;
            AttachExtraDependencies(ccd, referenceLoc, synthetic);

            if (exists)
            {
                if (!ccd.Resources.TryGetValue(newKey, out var existingLocs)) continue;
                foreach (var loc in existingLocs)
                {
                    if (loc.ProviderId != BundledAssetProviderId) continue;
                    loc.InternalId = containerOverride!;
                    if (loc.Dependencies is not null)
                    {
                        loc.Dependencies.Clear();
                        loc.Dependencies.Add(synthetic);
                        foreach (var sibling in ccd.Resources[synthetic.PrimaryKey].Skip(1))
                            loc.Dependencies.Add(sibling);
                    }
                    else
                    {
                        loc.DependencyKey = synthetic.PrimaryKey;
                        loc.DependencyHashCode = synthetic.HashCode;
                    }
                    changed = true;
                }
            }
            else
            {
                var internalId = string.IsNullOrEmpty(containerOverride) ? referenceLoc.InternalId : containerOverride;
                var newLoc = new ResourceLocation
                {
                    ProviderId = BundledAssetProviderId,
                    InternalId = internalId,
                    PrimaryKey = newKey,
                    Type = referenceLoc.Type,
                    DependencyKey = synthetic.PrimaryKey,
                    DependencyHashCode = synthetic.HashCode,
                    HashCode = ComputeDeterministicHashCode("key:" + newKey),
                    Data = referenceLoc.Data
                };
                ccd.Resources[newKey] = new List<ResourceLocation> { newLoc };
                changed = true;
            }
        }

        return changed;
    }

    public void CommitAtomic()
    {
        foreach (var slot in _slots)
        {
            if (slot.IsBundle)
            {
                if (string.IsNullOrEmpty(slot.TemplateBundlePath) || !File.Exists(slot.TemplateBundlePath))
                    continue;
                WriteBundle(slot.Catalog, slot.TemplateBundlePath, slot.TargetPath);
            }
            else
            {
                WriteJson(slot.Catalog, slot.TargetPath);
            }
        }
    }

    public static void WriteJson(ContentCatalogData catalog, string targetPath)
    {
        var text = AddressablesCatalogFileParser.ToJsonString(catalog);
        var temp = targetPath + ".prism-tmp";
        File.WriteAllText(temp, text);
        _ = AddressablesCatalogFileParser.FromJsonString(File.ReadAllText(temp));
        File.Move(temp, targetPath, overwrite: true);
    }

    public static void WriteBundle(ContentCatalogData catalog, string templatePath, string targetPath)
    {
        var temp = targetPath + ".prism-tmp";
        AddressablesCatalogFileParser.ToBundle(catalog, templatePath, temp);
        _ = AddressablesCatalogFileParser.FromBundle(temp);
        File.Move(temp, targetPath, overwrite: true);
    }

    public static HashSet<string> ReadBundleStems(ContentCatalogData catalog)
    {
        var stems = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var locations in catalog.Resources.Values)
        {
            foreach (var location in locations)
            {
                if (location.ProviderId != AssetBundleProviderId) continue;
                if (location.Data is WrappedSerializedObject { Object: AssetBundleRequestOptions options })
                {
                    var stem = Stem(options.BundleName);
                    if (stem.Length > 0) stems.Add(stem);
                }
            }
        }
        return stems;
    }

    public static int ApplyDirectBundleRedirects(ContentCatalogData catalog, IReadOnlyDictionary<string, string> stemToFile)
    {
        if (stemToFile.Count == 0) return 0;
        var count = 0;
        foreach (var locations in catalog.Resources.Values)
        {
            foreach (var location in locations)
            {
                if (location.ProviderId != AssetBundleProviderId) continue;
                if (location.Data is not WrappedSerializedObject { Object: AssetBundleRequestOptions options }) continue;
                var stem = Stem(options.BundleName);
                if (stem.Length == 0 || !stemToFile.TryGetValue(stem, out var file)) continue;
                if (!File.Exists(file)) continue;
                if (string.Equals(location.InternalId, file, StringComparison.OrdinalIgnoreCase)) continue;
                location.InternalId = file;
                count++;
            }
        }
        return count;
    }

    public static int CountRedirectsUnderPrefixes(string catalogJsonPath, params string[] prefixes)
    {
        try
        {
            var catalog = LoadJson(catalogJsonPath);
            var normalized = prefixes
                .Where(p => !string.IsNullOrWhiteSpace(p))
                .Select(p => p.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar)
                .ToArray();

            var count = 0;
            foreach (var locations in catalog.Resources.Values)
            {
                foreach (var loc in locations)
                {
                    if (loc.ProviderId != AssetBundleProviderId || string.IsNullOrEmpty(loc.InternalId)) continue;
                    if (normalized.Any(prefix => loc.InternalId.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)))
                        count++;
                }
            }
            return count;
        }
        catch
        {
            return 0;
        }
    }

    public static string Stem(string? bundleName)
    {
        if (string.IsNullOrWhiteSpace(bundleName)) return "";
        var name = Path.GetFileName(bundleName.Trim());
        var withoutExt = Path.GetFileNameWithoutExtension(name);
        return withoutExt.Length > 0 ? withoutExt : name;
    }

    private ResourceLocation? GetOrCreateSyntheticBundle(CatalogSlot slot, string file, ResourceLocation reference)
    {
        if (slot.SyntheticBundles.TryGetValue(file, out var cached))
            return cached;

        if (reference.Data is not WrappedSerializedObject { Object: AssetBundleRequestOptions refOpt, Type: SerializedType refType })
            return null;

        string fileHash;
        using (var fs = File.OpenRead(file))
        {
            fileHash = Convert.ToHexString(SHA256.HashData(fs))[..16].ToLowerInvariant();
        }
        var stem = Path.GetFileNameWithoutExtension(file);
        if (stem.Length > 40) stem = stem[..40];
        var primaryKey = $"prism.{stem}.{fileHash}.bundle";

        var opt = new AssetBundleRequestOptions
        {
            Hash = "",
            BundleName = primaryKey,
            ComInfo = refOpt.ComInfo,
            Crc = 0
        };

        var rl = new ResourceLocation
        {
            ProviderId = AssetBundleProviderId,
            InternalId = file,
            PrimaryKey = primaryKey,
            Type = reference.Type,
            HashCode = ComputeDeterministicHashCode(primaryKey),
            Data = new WrappedSerializedObject(refType, opt)
        };

        slot.Catalog.Resources[primaryKey] = new List<ResourceLocation> { rl };
        slot.SyntheticBundles[file] = rl;
        return rl;
    }

    private static ResourceLocation? FindBundledAsset(ContentCatalogData ccd, string name) =>
        ccd.Resources.TryGetValue(name, out var locations)
            ? locations.FirstOrDefault(r => r.ProviderId == BundledAssetProviderId)
            : null;

    private static ResourceLocation? GetPrimaryBundleDependency(ContentCatalogData ccd, ResourceLocation reference) =>
        ListReferenceBundleDependencies(ccd, reference)?.FirstOrDefault(r => r.ProviderId == AssetBundleProviderId);

    private static List<ResourceLocation>? ListReferenceBundleDependencies(ContentCatalogData ccd, ResourceLocation reference)
    {
        if (reference.Dependencies is { Count: > 0 })
            return reference.Dependencies;

        if (reference.DependencyKey is { } key)
        {
            if (ccd.Resources.TryGetValue(key, out var deps) && deps.Count > 0)
                return deps;

            var keyText = key.ToString();
            foreach (var pair in ccd.Resources)
            {
                if (string.Equals(pair.Key.ToString(), keyText, StringComparison.Ordinal) && pair.Value.Count > 0)
                    return pair.Value;
            }
        }
        return null;
    }

    private void AttachExtraDependencies(ContentCatalogData ccd, ResourceLocation reference, ResourceLocation contentDep)
    {
        var refDeps = ListReferenceBundleDependencies(ccd, reference);
        var contentList = ccd.Resources[contentDep.PrimaryKey];

        if (refDeps is { Count: > 1 })
        {
            for (int i = 1; i < refDeps.Count; i++)
            {
                var sibling = refDeps[i];
                if (sibling is null) continue;
                if (contentList.Any(d => d.InternalId == sibling.InternalId && Equals(d.PrimaryKey, sibling.PrimaryKey)))
                    continue;
                contentList.Add(sibling);
            }
        }

        var shared = TryFindLocalSharedScriptBundle(ccd);
        if (shared is not null && !contentList.Any(d => Equals(d.PrimaryKey, shared.PrimaryKey)))
            contentList.Add(shared);
    }

    private string? ResolveReferenceKeyOrLocalFallback(ContentCatalogData ccd, string? refName)
    {
        if (!string.IsNullOrWhiteSpace(refName) && ccd.Resources.ContainsKey(refName))
            return refName;

        var shared = TryFindLocalSharedScriptBundle(ccd);
        var sharedPk = shared?.PrimaryKey;
        string? fallbackAny = null;

        foreach (var kv in ccd.Resources)
        {
            var key = kv.Key.ToString() ?? "";
            if (key.Length == 0
                || key.StartsWith("prism.", StringComparison.OrdinalIgnoreCase)
                || key.StartsWith("patched.", StringComparison.OrdinalIgnoreCase))
                continue;

            foreach (var loc in kv.Value)
            {
                if (loc.ProviderId != BundledAssetProviderId || string.IsNullOrEmpty(loc.InternalId))
                    continue;

                fallbackAny ??= key;
                if (sharedPk is null) continue;

                var deps = ListReferenceBundleDependencies(ccd, loc);
                if (deps is { Count: > 1 } && deps.Skip(1).Any(d => Equals(d.PrimaryKey, sharedPk)))
                    return key;
            }
        }

        return fallbackAny;
    }

    private ResourceLocation? TryFindLocalSharedScriptBundle(ContentCatalogData ccd)
    {
        if (_sharedScriptBundleCache.TryGetValue(ccd, out var cached))
            return cached;

        var freq = new Dictionary<string, (int Count, ResourceLocation Loc)>(StringComparer.Ordinal);
        foreach (var kv in ccd.Resources)
        {
            foreach (var loc in kv.Value)
            {
                if (loc.ProviderId != BundledAssetProviderId) continue;
                var deps = ListReferenceBundleDependencies(ccd, loc);
                if (deps is not { Count: > 1 }) continue;

                for (int i = 1; i < deps.Count; i++)
                {
                    var d = deps[i];
                    var pk = d.PrimaryKey ?? "";
                    if (pk.Length == 0
                        || pk.StartsWith("prism.", StringComparison.OrdinalIgnoreCase)
                        || pk.StartsWith("patched.", StringComparison.OrdinalIgnoreCase))
                        continue;

                    freq[pk] = freq.TryGetValue(pk, out var cur) ? (cur.Count + 1, cur.Loc) : (1, d);
                }
            }
        }

        ResourceLocation? best = null;
        if (freq.Count > 0)
        {
            best = freq.Values
                .OrderByDescending(x => x.Count)
                .ThenBy(x => EstimateBundleSize(x.Loc))
                .First().Loc;
        }

        _sharedScriptBundleCache[ccd] = best;
        return best;
    }

    private string? TryResolveLocalSharedMonoScriptCab(ContentCatalogData ccd)
    {
        if (_sharedScriptCabCache.TryGetValue(ccd, out var cached))
            return cached;

        var shared = TryFindLocalSharedScriptBundle(ccd);
        string? cab = null;
        if (shared is not null)
        {
            var path = ResolveBundleDiskPath(shared);
            if (!string.IsNullOrEmpty(path) && File.Exists(path))
                cab = CabAligner.FindFirstCabInExternalsOrHeader(path);
        }

        _sharedScriptCabCache[ccd] = cab;
        return cab;
    }

    private List<string> CollectReferenceCabs(ContentCatalogData ccd, ResourceLocation reference)
    {
        var result = new List<string>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        var primary = GetPrimaryBundleDependency(ccd, reference);
        if (primary is not null)
        {
            var primaryPath = ResolveBundleDiskPath(primary);
            foreach (var cab in CabAligner.CollectExternalCabsOrdered(primaryPath))
            {
                if (seen.Add(cab)) result.Add(cab);
            }
        }

        if (result.Count == 0)
        {
            var deps = ListReferenceBundleDependencies(ccd, reference);
            if (deps is not null)
            {
                foreach (var dep in deps)
                {
                    var p = ResolveBundleDiskPath(dep);
                    foreach (var cab in CabAligner.CollectExternalCabsOrdered(p))
                    {
                        if (seen.Add(cab)) result.Add(cab);
                    }
                }
            }
        }

        return result;
    }

    private static long EstimateBundleSize(ResourceLocation dep) =>
        dep.Data is WrappedSerializedObject { Object: AssetBundleRequestOptions opt } && opt.BundleSize > 0
            ? opt.BundleSize
            : 1_000_000;

    private static int ComputeDeterministicHashCode(string text)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(text));
        var value = BitConverter.ToInt32(bytes, 0);
        return value == 0 ? 1 : value;
    }

    public static bool TryExtractCab(string? input, out string cab)
    {
        cab = "";
        if (string.IsNullOrEmpty(input)) return false;
        var m = CabNameRegex.Match(input);
        if (!m.Success) return false;
        cab = m.Value;
        return true;
    }
}
