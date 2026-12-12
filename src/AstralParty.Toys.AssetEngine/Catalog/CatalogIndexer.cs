using System.Buffers;
using System.Collections.Concurrent;
using System.Text.Json;
using AssetsTools.NET;
using AssetsTools.NET.Extra;
using AstralParty.Toys.AssetEngine.Bundles;
using AstralParty.Toys.AssetEngine.Engine;

namespace AstralParty.Toys.AssetEngine.Catalog;

public sealed record IndexedContainerAsset(string ContainerPath, string AssetName, int TypeId, long PathId);

public sealed record IndexedNamedAsset(long PathId, string AssetName, int TypeId);

public sealed class IndexedOfficialBundle
{
    public string PrimaryKey { get; set; } = "";
    public string BundleName { get; set; } = "";
    public string Stem { get; set; } = "";
    public string DiskPath { get; set; } = "";
    public long FileLength { get; set; }
    public long LastWriteUtcTicks { get; set; }
    public bool ContentScanned { get; set; }
    public string UnityVersion { get; set; } = "";
    public List<string> CabNames { get; set; } = new();
    public List<string> Dependencies { get; set; } = new();
    public List<IndexedContainerAsset> Containers { get; set; } = new();
    public List<IndexedNamedAsset> NamedAssets { get; set; } = new();
}

public sealed class BundleCatalogIndexData
{
    public int SchemaVersion { get; set; } = 1;
    public string CatalogVersion { get; set; } = "";
    public Dictionary<string, IndexedOfficialBundle> Bundles { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, string> LegacyStemMap { get; set; } = new(StringComparer.OrdinalIgnoreCase);
}

public sealed record BundleMatchResult(
    bool Matched,
    string OfficialPrimaryKey,
    string OfficialDiskPath,
    string ModBundleName,
    string MatchMethod,
    double Confidence,
    IReadOnlyList<string> ChangedAssetKeys,
    string ModUnityVersion = "",
    string OfficialUnityVersion = "");

/// <summary>
/// 持久化、增量式官方 AssetBundle 索引器。
/// 按 <c>CatalogVersion</c> 缓存于 <c>prism\cache\index-&lt;ver&gt;.json</c>，仅并发扫描新增或变动的官方 Bundle。
/// </summary>
public sealed class CatalogIndexer
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = false,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true
    };

    private sealed record CachedBundleTokens(
        HashSet<string> Containers,
        HashSet<string> ContainerAssets,
        HashSet<string> ContainerPaths,
        HashSet<string> NamedPathIds,
        HashSet<string> NamesOnly,
        Dictionary<string, HashSet<string>> HeroSkins);

    private readonly string _indexPath;
    private readonly BundleCatalogIndexData _data;
    private readonly Dictionary<string, IndexedOfficialBundle> _byStem = new(StringComparer.OrdinalIgnoreCase);
    private Dictionary<string, int>? _nameDocFreqCache;
    private Dictionary<string, CachedBundleTokens>? _tokenCache;
    private bool _dirty;
    private bool _lookupDirty;

    private CatalogIndexer(string indexPath, BundleCatalogIndexData data)
    {
        _indexPath = indexPath;
        _data = data;
        RebuildLookup();
    }

    public IReadOnlyDictionary<string, IndexedOfficialBundle> Bundles => _data.Bundles;

    public static CatalogIndexer LoadOrCreate(string indexPath, string catalogVersion)
    {
        BundleCatalogIndexData? data = null;
        if (File.Exists(indexPath))
        {
            try
            {
                using var input = File.OpenRead(indexPath);
                try
                {
                    data = JsonSerializer.Deserialize<BundleCatalogIndexData>(input, JsonOptions);
                }
                catch (JsonException)
                {
                    // 兼容旧读取路径支持的带 BOM 的 UTF-16/32 索引。
                    input.Position = 0;
                    using var reader = new StreamReader(input);
                    data = JsonSerializer.Deserialize<BundleCatalogIndexData>(reader.ReadToEnd(), JsonOptions);
                }
                if (data is not null && data.SchemaVersion != 1)
                    data = null;
            }
            catch
            {
                data = null;
            }
        }

        data ??= new BundleCatalogIndexData { CatalogVersion = catalogVersion };
        return new CatalogIndexer(indexPath, data);
    }

    public void EnsureSynchronized(
        IReadOnlyList<OfficialBundleEntry> officialBundles,
        bool scanContentsNow,
        EngineSession session)
    {
        var currentKeys = new HashSet<string>(officialBundles.Select(b => b.PrimaryKey), StringComparer.OrdinalIgnoreCase);

        // 清除已经不在 catalog 里的过期缓存项
        foreach (var staleKey in _data.Bundles.Keys.Where(k => !currentKeys.Contains(k)).ToList())
        {
            _data.Bundles.Remove(staleKey);
            _lookupDirty = _dirty = true;
        }

        var toScan = new List<OfficialBundleEntry>();
        foreach (var entry in officialBundles)
        {
            var info = new FileInfo(entry.DiskPath);
            if (!info.Exists) continue;

            if (_data.Bundles.TryGetValue(entry.PrimaryKey, out var cached)
                && string.Equals(cached.DiskPath, entry.DiskPath, StringComparison.OrdinalIgnoreCase)
                && cached.FileLength == info.Length
                && cached.LastWriteUtcTicks == info.LastWriteTimeUtc.Ticks
                && (!scanContentsNow || cached.ContentScanned || cached.Containers.Count > 0 || cached.NamedAssets.Count > 0))
            {
                continue;
            }

            if (scanContentsNow)
            {
                toScan.Add(entry);
            }
            else if (!_data.Bundles.ContainsKey(entry.PrimaryKey))
            {
                _data.Bundles[entry.PrimaryKey] = new IndexedOfficialBundle
                {
                    PrimaryKey = entry.PrimaryKey,
                    BundleName = entry.BundleName,
                    Stem = entry.Stem,
                    DiskPath = entry.DiskPath,
                    FileLength = info.Length,
                    LastWriteUtcTicks = info.LastWriteTimeUtc.Ticks
                };
                _lookupDirty = _dirty = true;
            }
        }

        if (toScan.Count > 0)
        {
            session.Report(EngineStage.Indexing, 12, "建立官方资源索引", $"需增量扫描 {toScan.Count} 个官方 Bundle",
                logMessage: $"官方资源内容索引尚未覆盖全部 Bundle，开始多核增量扫描 {toScan.Count} 个文件…");
            var scanned = new ConcurrentBag<IndexedOfficialBundle>();
            var processed = 0;

            var parallelOptions = new ParallelOptions
            {
                CancellationToken = session.CancellationToken,
                MaxDegreeOfParallelism = Math.Clamp(Environment.ProcessorCount, 1, 4)
            };

            Parallel.ForEach(toScan, parallelOptions, entry =>
            {
                session.Checkpoint(entry.Stem);
                var result = InspectOfficialBundle(entry, session.WorkDirectory);
                if (result is not null)
                    scanned.Add(result);

                var cur = Interlocked.Increment(ref processed);
                if (cur % 10 == 0 || cur == toScan.Count)
                {
                    var pct = 12 + (int)(16.0 * cur / toScan.Count);
                    session.Report(EngineStage.Indexing, pct, "建立官方资源索引", $"{cur}/{toScan.Count}: {entry.Stem}",
                        logMessage: cur % 50 == 0 || cur == toScan.Count ? $"官方索引进度 {cur}/{toScan.Count} ({entry.Stem})" : null);
                }
            });

            foreach (var item in scanned)
            {
                _data.Bundles[item.PrimaryKey] = item;
                _lookupDirty = _dirty = true;
            }
        }

        // 每个未直接命中的 Mod 都会同步一次。只更新旧名映射或 Unity 版本时，
        // 官方包的内容没有改变，可复用分词和词频索引。
        if (_lookupDirty) RebuildLookup();
        SaveIfDirty();
    }

    public IndexedOfficialBundle? FindByKeyOrStem(string? keyOrStem)
    {
        if (string.IsNullOrWhiteSpace(keyOrStem)) return null;
        if (_data.Bundles.TryGetValue(keyOrStem, out var exact)) return exact;
        var stem = CatalogWorkspace.Stem(keyOrStem);
        return _byStem.TryGetValue(stem, out var byStem) ? byStem : null;
    }

    public BundleMatchResult MatchModBundle(
        string modBundlePath,
        string? preferredTarget,
        IReadOnlyList<OfficialBundleEntry> officialBundles,
        CatalogWorkspace workspace,
        EngineSession session,
        bool includeChangedKeys = false,
        IndexedOfficialBundle? preReadSignature = null)
    {
        var signature = preReadSignature ?? ReadBundleSignature(modBundlePath, session.WorkDirectory);
        if (signature is null)
            return new BundleMatchResult(false, "", "", "", "invalid_bundle", 0, Array.Empty<string>());

        IndexedOfficialBundle? target = null;
        string method = "";
        double confidence = 0;

        if (!string.IsNullOrWhiteSpace(preferredTarget))
        {
            target = FindByKeyOrStem(preferredTarget);
            if (target is not null)
            {
                method = "explicit_target";
                confidence = 1.0;
            }
        }

        if (target is null && !string.IsNullOrEmpty(signature.BundleName))
        {
            target = FindByKeyOrStem(signature.BundleName);
            if (target is not null)
            {
                method = "exact_bundle_name";
                confidence = 1.0;
            }
        }

        var fileStem = CatalogWorkspace.Stem(modBundlePath);
        if (target is null && fileStem.Length > 0)
        {
            target = FindByKeyOrStem(fileStem);
            if (target is not null)
            {
                method = "exact_file_stem";
                confidence = 1.0;
            }
        }

        var legacyKey = !string.IsNullOrEmpty(signature.BundleName) ? signature.BundleName : fileStem;
        if (target is null && !string.IsNullOrEmpty(legacyKey)
            && _data.LegacyStemMap.TryGetValue(legacyKey, out var cachedPk))
        {
            target = FindByKeyOrStem(cachedPk);
            if (target is not null)
            {
                method = "cached_legacy_map";
                confidence = 0.9;
            }
        }

        // O(1) 快车道：如果 Mod 的 Container / 资产名本身就是 Catalog 里的 Addressable Key，直接定位所属官方包
        if (target is null)
        {
            var candidateKeys = signature.Containers
                .Select(c => c.AssetName)
                .Concat(signature.NamedAssets.Where(n => n.TypeId != 213).Select(n => n.AssetName))
                .Where(k => !string.IsNullOrWhiteSpace(k))
                .Distinct(StringComparer.OrdinalIgnoreCase);

            var directPk = workspace.TryResolveOfficialBundleKeyByAssetKeys(candidateKeys);
            if (!string.IsNullOrEmpty(directPk))
            {
                target = FindByKeyOrStem(directPk);
                if (target is not null)
                {
                    method = "catalog_key_direct";
                    confidence = 1.0;
                    if (!string.IsNullOrEmpty(legacyKey))
                    {
                        _data.LegacyStemMap[legacyKey] = target.PrimaryKey;
                        _dirty = true;
                    }
                }
            }
        }

        // 名称与 Key 均未命中：按需补齐官方资源内容索引后，基于 Container 与资产名反查
        if (target is null)
        {
            EnsureSynchronized(officialBundles, scanContentsNow: true, session);
            (target, confidence, method) = MatchByContents(signature);
            if (target is not null && !string.IsNullOrEmpty(legacyKey))
            {
                _data.LegacyStemMap[legacyKey] = target.PrimaryKey;
                _dirty = true;
            }
        }

        if (target is null || !File.Exists(target.DiskPath))
        {
            return new BundleMatchResult(false, "", "", signature.BundleName, "unmatched", 0, Array.Empty<string>(), signature.UnityVersion);
        }

        var officialUnityVersion = EnsureUnityVersion(target, session.WorkDirectory);
        var changedKeys = includeChangedKeys
            ? CollectChangedAddressableKeys(modBundlePath, target.DiskPath, workspace, session.WorkDirectory)
            : new List<string>();
        return new BundleMatchResult(
            true,
            target.PrimaryKey,
            target.DiskPath,
            signature.BundleName,
            method,
            confidence,
            changedKeys,
            signature.UnityVersion,
            officialUnityVersion);
    }

    public void SaveIfDirty()
    {
        if (!_dirty) return;
        var dir = Path.GetDirectoryName(_indexPath);
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
        var temp = _indexPath + ".prism-tmp";
        using (var output = File.Create(temp))
            JsonSerializer.Serialize(output, _data, JsonOptions);
        File.Move(temp, _indexPath, overwrite: true);
        _dirty = false;
    }

    private void RebuildLookup()
    {
        _byStem.Clear();
        _nameDocFreqCache = null;
        _tokenCache = null;
        foreach (var bundle in _data.Bundles.Values)
        {
            if (bundle.Stem.Length > 0 && !_byStem.ContainsKey(bundle.Stem))
                _byStem[bundle.Stem] = bundle;
        }
        _lookupDirty = false;
    }

    private (Dictionary<string, int> NameDocFreq, Dictionary<string, CachedBundleTokens> Tokens) GetOrBuildContentCaches()
    {
        if (_nameDocFreqCache is not null && _tokenCache is not null)
            return (_nameDocFreqCache, _tokenCache);

        var freq = new Dictionary<string, int>(StringComparer.Ordinal);
        var tokens = new Dictionary<string, CachedBundleTokens>(StringComparer.OrdinalIgnoreCase);

        foreach (var b in _data.Bundles.Values)
        {
            var ctrs = new HashSet<string>(StringComparer.Ordinal);
            var ctrAssets = new HashSet<string>(StringComparer.Ordinal);
            var ctrPaths = new HashSet<string>(StringComparer.Ordinal);
            foreach (var c in b.Containers)
            {
                var cp = c.ContainerPath.ToLowerInvariant();
                var an = c.AssetName.ToLowerInvariant();
                ctrs.Add($"{cp}|{an}");
                if (an.Length > 0) ctrAssets.Add(an);
                if (cp.Length > 0) ctrPaths.Add(cp);
            }

            var namedPids = new HashSet<string>(StringComparer.Ordinal);
            var namesOnly = new HashSet<string>(StringComparer.Ordinal);
            foreach (var n in b.NamedAssets)
            {
                var an = n.AssetName.ToLowerInvariant();
                namedPids.Add($"{n.PathId}|{an}");
                if (an.Length > 0) namesOnly.Add(an);
            }

            foreach (var u in namesOnly)
                freq[u] = freq.TryGetValue(u, out var cnt) ? cnt + 1 : 1;

            tokens[b.PrimaryKey] = new CachedBundleTokens(ctrs, ctrAssets, ctrPaths, namedPids, namesOnly, ExtractHeroSkins(b));
        }

        _nameDocFreqCache = freq;
        _tokenCache = tokens;
        return (freq, tokens);
    }

    private static readonly System.Text.RegularExpressions.Regex HeroTokenRegex =
        new(@"Hero(?<id>\d+)(?:_(?<skin>\d+))?", System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.Compiled);

    private (IndexedOfficialBundle? Target, double Score, string Method) MatchByContents(IndexedOfficialBundle modSig)
    {
        var modContainers = modSig.Containers
            .Select(c => $"{c.ContainerPath.ToLowerInvariant()}|{c.AssetName.ToLowerInvariant()}")
            .ToHashSet(StringComparer.Ordinal);
        var modContainerAssets = modSig.Containers
            .Select(c => c.AssetName.ToLowerInvariant())
            .Where(a => a.Length > 0)
            .ToHashSet(StringComparer.Ordinal);
        var modContainerPaths = modSig.Containers
            .Select(c => c.ContainerPath.ToLowerInvariant())
            .Where(p => p.Length > 0)
            .ToHashSet(StringComparer.Ordinal);
        var modNamed = modSig.NamedAssets
            .Select(n => $"{n.PathId}|{n.AssetName.ToLowerInvariant()}")
            .ToHashSet(StringComparer.Ordinal);
        var modNamesOnly = modSig.NamedAssets
            .Select(n => n.AssetName.ToLowerInvariant())
            .Where(n => n.Length > 0)
            .ToHashSet(StringComparer.Ordinal);

        var (nameDocFreq, tokenCache) = GetOrBuildContentCaches();
        var modHeroIds = ExtractHeroIds(modSig);

        IndexedOfficialBundle? best = null;
        double bestScore = 0;
        string bestMethod = "";

        foreach (var candidate in _data.Bundles.Values)
        {
            if (!tokenCache.TryGetValue(candidate.PrimaryKey, out var tok))
                continue;

            if (modContainers.Count > 0 && tok.Containers.Count > 0)
            {
                int exactHits = modContainers.Count(tok.Containers.Contains);
                if (exactHits > 0)
                {
                    double score = 3.0 + (double)exactHits / Math.Max(modContainers.Count, 1);
                    if (exactHits == modContainers.Count) score += 2.0;
                    if (score > bestScore)
                    {
                        bestScore = score;
                        best = candidate;
                        bestMethod = "container_asset_match";
                    }
                    continue;
                }

                if (modContainerAssets.Count > 0 && tok.ContainerAssets.Count > 0)
                {
                    int assetHits = modContainerAssets.Count(tok.ContainerAssets.Contains);
                    if (assetHits > 0)
                    {
                        double idf = 0;
                        foreach (var ma in modContainerAssets)
                        {
                            if (!tok.ContainerAssets.Contains(ma)) continue;
                            int df = nameDocFreq.TryGetValue(ma, out var f) ? Math.Max(1, f) : 1;
                            idf += 1.0 / df;
                        }
                        if (idf >= 0.5 || assetHits == modContainerAssets.Count)
                        {
                            double score = 2.0 + (double)assetHits / Math.Max(modContainerAssets.Count, 1) + Math.Min(idf, 3.0) * 0.5;
                            if (score > bestScore)
                            {
                                bestScore = score;
                                best = candidate;
                                bestMethod = "container_asset_name_match";
                            }
                            continue;
                        }
                    }
                }

                int pathHits = modContainerPaths.Count(tok.ContainerPaths.Contains);
                bool onlyShortBuckets = modContainerPaths.All(p => p.Length <= 2);
                if (pathHits > 0 && !onlyShortBuckets)
                {
                    double score = 1.5 + 0.85 * pathHits / Math.Max(modContainerPaths.Count, 1);
                    if (score > bestScore)
                    {
                        bestScore = score;
                        best = candidate;
                        bestMethod = "container_path_match";
                    }
                    continue;
                }
            }

            if (modNamed.Count > 0 && tok.NamedPathIds.Count > 0)
            {
                int idHits = modNamed.Count(tok.NamedPathIds.Contains);
                if (idHits > 0 && (idHits >= 2 || idHits == modNamed.Count))
                {
                    double score = 1.0 + 0.7 * idHits / Math.Max(modNamed.Count, 1);
                    if (score > bestScore)
                    {
                        bestScore = score;
                        best = candidate;
                        bestMethod = "pathid_name_match";
                    }
                }

                if (modNamesOnly.Count > 0)
                {
                    double idfScore = 0;
                    int rawHits = 0;
                    foreach (var mn in modNamesOnly)
                    {
                        if (!tok.NamesOnly.Contains(mn)) continue;
                        rawHits++;
                        int df = nameDocFreq.TryGetValue(mn, out var f) ? Math.Max(1, f) : 1;
                        idfScore += 1.0 / df;
                    }

                    if (rawHits > 0 && (idfScore >= 0.5 || rawHits >= 3 || rawHits == modNamesOnly.Count))
                    {
                        double score = 0.5 * rawHits / Math.Max(modNamesOnly.Count, 1) + Math.Min(idfScore, 5.0) * 0.25;

                        if (modHeroIds.Count == 1)
                        {
                            var candHeroSkins = tok.HeroSkins;
                            var targetHeroId = modHeroIds.First();
                            if (candHeroSkins.TryGetValue(targetHeroId, out var skins))
                            {
                                score += 2.0;
                                if (skins.Contains("01") || skins.Contains(""))
                                    score += 0.5;
                            }
                            else if (candHeroSkins.Count > 0)
                            {
                                score -= 1.5;
                            }
                        }

                        if (score > bestScore)
                        {
                            bestScore = score;
                            best = candidate;
                            bestMethod = modHeroIds.Count == 1 ? "hero_asset_idf_match" : "asset_name_idf_match";
                        }
                    }
                }
            }
        }

        if (bestScore < 0.25)
            return (null, 0, "");

        return (best, bestScore, bestMethod);
    }

    private static HashSet<string> ExtractHeroIds(IndexedOfficialBundle sig)
    {
        var ids = new HashSet<string>(StringComparer.Ordinal);
        foreach (var n in sig.NamedAssets)
        {
            if (n.TypeId == 213) continue;
            var m = HeroTokenRegex.Match(n.AssetName);
            if (m.Success) ids.Add(m.Groups["id"].Value);
        }
        foreach (var c in sig.Containers)
        {
            var m = HeroTokenRegex.Match(c.AssetName);
            if (m.Success) ids.Add(m.Groups["id"].Value);
        }
        return ids;
    }

    private static Dictionary<string, HashSet<string>> ExtractHeroSkins(IndexedOfficialBundle sig)
    {
        var map = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
        void AddFrom(string text)
        {
            var m = HeroTokenRegex.Match(text);
            if (!m.Success) return;
            var id = m.Groups["id"].Value;
            var skin = m.Groups["skin"].Success ? m.Groups["skin"].Value : "";
            if (!map.TryGetValue(id, out var set))
            {
                set = new HashSet<string>(StringComparer.Ordinal);
                map[id] = set;
            }
            set.Add(skin);
        }

        foreach (var c in sig.Containers) AddFrom(c.AssetName);
        foreach (var n in sig.NamedAssets)
        {
            if (n.TypeId != 213) AddFrom(n.AssetName);
        }
        return map;
    }

    private static IndexedOfficialBundle InspectOfficialBundle(OfficialBundleEntry entry, string? workDirectory)
    {
        var sig = ReadBundleSignature(entry.DiskPath, workDirectory) ?? new IndexedOfficialBundle();
        var info = new FileInfo(entry.DiskPath);
        sig.PrimaryKey = entry.PrimaryKey;
        sig.BundleName = entry.BundleName;
        sig.Stem = entry.Stem;
        sig.DiskPath = entry.DiskPath;
        sig.FileLength = info.Exists ? info.Length : 0;
        sig.LastWriteUtcTicks = info.Exists ? info.LastWriteTimeUtc.Ticks : 0;
        sig.ContentScanned = true;
        return sig;
    }

    public static IndexedOfficialBundle? ReadBundleSignature(string bundlePath, string? workDirectory = null)
    {
        if (!File.Exists(bundlePath)) return null;
        try
        {
            using var scope = BundleFileScope.Open(bundlePath, workDirectory);
            var am = scope.Manager;
            var bun = scope.Bundle;
            var sig = new IndexedOfficialBundle { DiskPath = bundlePath };

            for (int i = 0; i < bun.file.BlockAndDirInfo.DirectoryInfos.Count; i++)
            {
                var dirInfo = bun.file.BlockAndDirInfo.DirectoryInfos[i];
                if (CatalogWorkspace.TryExtractCab(dirInfo.Name, out var cab))
                    sig.CabNames.Add(cab);

                if (!BundleFileScope.IsSerializedAssetsEntry(bun, i)) continue;
                try
                {
                    var assetInst = am.LoadAssetsFileFromBundle(bun, i);
                    if (assetInst is null) continue;

                    var assetsFile = assetInst.file;
                    if (string.IsNullOrEmpty(sig.UnityVersion) && !string.IsNullOrWhiteSpace(assetsFile.Metadata.UnityVersion))
                        sig.UnityVersion = assetsFile.Metadata.UnityVersion.Trim();
                    var containerByPathId = new Dictionary<long, string>();
                    var abInfos = assetsFile.GetAssetsOfType(AssetClassID.AssetBundle);
                    if (abInfos.Count > 0)
                    {
                        var abField = am.GetBaseField(assetInst, abInfos[0]);
                        if (abField is not null)
                        {
                            var mName = abField["m_Name"];
                            if (!mName.IsDummy && !string.IsNullOrEmpty(mName.AsString))
                                sig.BundleName = mName.AsString;

                            var deps = abField["m_Dependencies.Array"];
                            if (!deps.IsDummy)
                            {
                                foreach (var d in deps.Children)
                                {
                                    if (!d.IsDummy && !string.IsNullOrEmpty(d.AsString))
                                        sig.Dependencies.Add(d.AsString);
                                }
                            }

                            var containers = abField["m_Container.Array"];
                            if (!containers.IsDummy)
                            {
                                foreach (var c in containers.Children)
                                {
                                    var ctrPath = c["first"].AsString ?? "";
                                    var pathId = c["second"]["asset"]["m_PathID"].AsLong;
                                    containerByPathId[pathId] = ctrPath;
                                }
                            }
                        }
                    }

                    foreach (var info in assetsFile.AssetInfos)
                    {
                        if (info.TypeId == (int)AssetClassID.AssetBundle) continue;
                        var assetName = TryReadAssetNameFast(am, assetInst, info);

                        if (containerByPathId.TryGetValue(info.PathId, out var ctr))
                        {
                            sig.Containers.Add(new IndexedContainerAsset(ctr, assetName, info.TypeId, info.PathId));
                        }

                        if (assetName.Length > 0)
                        {
                            sig.NamedAssets.Add(new IndexedNamedAsset(info.PathId, assetName, info.TypeId));
                        }
                    }
                }
                catch
                {
                    // 单个节读取失败时跳过该节，保留其余有效节
                }
            }

            return sig;
        }
        catch
        {
            return null;
        }
    }

    private static string TryReadAssetNameFast(AssetsManager am, AssetsFileInstance assetInst, AssetFileInfo info)
    {
        var af = assetInst.file;
        try
        {
            var scriptIdx = info.GetScriptIndex(af);
            var tt = af.Metadata.FindTypeTreeTypeByScriptIndex(scriptIdx)
                ?? af.Metadata.TypeTreeTypes.FirstOrDefault(t => t.TypeId == info.TypeId);

            if (tt is not null
                && tt.Nodes.Count >= 2
                && string.Equals(tt.Nodes[1].GetNameString(tt.StringBufferBytes), "m_Name", StringComparison.Ordinal)
                && string.Equals(tt.Nodes[1].GetTypeString(tt.StringBufferBytes), "string", StringComparison.Ordinal))
            {
                var start = info.GetAbsoluteByteOffset(af);
                if (info.ByteSize >= 4)
                {
                    af.Reader.Position = start;
                    int len = af.Reader.ReadInt32();
                    if (len == 0) return "";
                    if (len > 0 && len <= 512 && len + 4 <= info.ByteSize)
                    {
                        var bytes = af.Reader.ReadBytes(len);
                        return System.Text.Encoding.UTF8.GetString(bytes);
                    }
                }
            }
        }
        catch
        {
            // 回退到完整 BaseField 解析
        }

        var bf = am.GetBaseField(assetInst, info);
        var nameField = bf?["m_Name"];
        return nameField is not null && !nameField.IsDummy ? (nameField.AsString ?? "") : "";
    }

    public string EnsureUnityVersion(IndexedOfficialBundle bundle, string? workDirectory = null)
    {
        if (!string.IsNullOrWhiteSpace(bundle.UnityVersion))
            return bundle.UnityVersion;
        if (string.IsNullOrWhiteSpace(bundle.DiskPath) || !File.Exists(bundle.DiskPath))
            return "";

        var version = ReadBundleUnityVersion(bundle.DiskPath, workDirectory);
        if (!string.IsNullOrWhiteSpace(version))
        {
            bundle.UnityVersion = version;
            _dirty = true;
        }
        return version;
    }

    public static string ReadBundleUnityVersion(string bundlePath, string? workDirectory = null)
    {
        if (!File.Exists(bundlePath)) return "";
        try
        {
            using var scope = BundleFileScope.Open(bundlePath, workDirectory);
            var am = scope.Manager;
            var bun = scope.Bundle;
            for (int i = 0; i < bun.file.BlockAndDirInfo.DirectoryInfos.Count; i++)
            {
                if (!BundleFileScope.IsSerializedAssetsEntry(bun, i)) continue;
                var assetInst = am.LoadAssetsFileFromBundle(bun, i);
                var ver = assetInst?.file.Metadata.UnityVersion?.Trim();
                if (!string.IsNullOrEmpty(ver))
                    return ver;
            }
        }
        catch { }
        return "";
    }

    private static List<string> CollectChangedAddressableKeys(string modPath, string officialPath, CatalogWorkspace workspace, string? workDirectory)
    {
        var changed = new List<string>();
        try
        {
            using var modScope = BundleFileScope.Open(modPath, workDirectory);
            using var offScope = BundleFileScope.Open(officialPath, workDirectory);
            var modAm = modScope.Manager;
            var offAm = offScope.Manager;
            var modBun = modScope.Bundle;
            var offBun = offScope.Bundle;

            AssetsFileInstance? LoadPrimaryAssets(AssetsManager am, BundleFileInstance bun)
            {
                for (int i = 0; i < bun.file.BlockAndDirInfo.DirectoryInfos.Count; i++)
                {
                    if (!BundleFileScope.IsSerializedAssetsEntry(bun, i)) continue;
                    var af = am.LoadAssetsFileFromBundle(bun, i);
                    if (af is not null) return af;
                }
                return null;
            }

            var modAf = LoadPrimaryAssets(modAm, modBun);
            var offAf = LoadPrimaryAssets(offAm, offBun);
            if (modAf is null || offAf is null) return changed;

            var modContainers = ReadContainerMap(modAm, modAf);
            var offContainers = ReadContainerMap(offAm, offAf);

            var offByPath = new Dictionary<long, AssetFileInfo>();
            foreach (var oi in offAf.file.AssetInfos) offByPath[oi.PathId] = oi;

            foreach (var mi in modAf.file.AssetInfos)
            {
                if (mi.TypeId == (int)AssetClassID.AssetBundle) continue;
                var mbf = modAm.GetBaseField(modAf, mi);
                var mName = mbf?["m_Name"];
                if (mName is null || mName.IsDummy || string.IsNullOrEmpty(mName.AsString)) continue;
                var assetKey = mName.AsString;

                var modCtr = modContainers.GetValueOrDefault(mi.PathId, "");
                if (offByPath.TryGetValue(mi.PathId, out var oiMatch) && oiMatch.TypeId == mi.TypeId)
                {
                    if (!BytesEqual(mi, modAf.file, oiMatch, offAf.file) && workspace.HasAddressable(assetKey))
                        changed.Add(assetKey);
                }
                else if (modCtr.Length > 0 && workspace.HasAddressable(assetKey))
                {
                    changed.Add(assetKey);
                }
            }
        }
        catch
        {
            // 非关键诊断信息，忽略读取失败
        }

        return changed;
    }

    private static Dictionary<long, string> ReadContainerMap(AssetsManager am, AssetsFileInstance inst)
    {
        var map = new Dictionary<long, string>();
        foreach (var ab in inst.file.GetAssetsOfType(AssetClassID.AssetBundle))
        {
            var field = am.GetBaseField(inst, ab);
            if (field is null) continue;
            var arr = field["m_Container.Array"];
            if (arr.IsDummy) continue;
            foreach (var item in arr.Children)
            {
                var pathId = item["second"]["asset"]["m_PathID"].AsLong;
                map[pathId] = item["first"].AsString ?? "";
            }
        }
        return map;
    }

    private static bool BytesEqual(AssetFileInfo a, AssetsFile afA, AssetFileInfo b, AssetsFile afB)
    {
        if (a.ByteSize != b.ByteSize) return false;
        afA.Reader.Position = a.GetAbsoluteByteOffset(afA);
        afB.Reader.Position = b.GetAbsoluteByteOffset(afB);
        return AssetBytesEqual(afA.Reader.BaseStream, afB.Reader.BaseStream, checked((int)a.ByteSize));
    }

    internal static bool AssetBytesEqual(Stream left, Stream right, int length)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(length);
        if (length == 0) return true;

        // 两个独立 Bundle 的资源可能很大，按块比较，不把两份完整资源载入内存。
        int chunkSize = Math.Min(length, 32 * 1024);
        var buffer = ArrayPool<byte>.Shared.Rent(chunkSize * 2);
        try
        {
            while (length > 0)
            {
                int count = Math.Min(chunkSize, length);
                var a = buffer.AsSpan(0, count);
                var b = buffer.AsSpan(chunkSize, count);
                int readA = left.ReadAtLeast(a, count, throwOnEndOfStream: false);
                int readB = right.ReadAtLeast(b, count, throwOnEndOfStream: false);
                if (readA != readB || !a[..readA].SequenceEqual(b[..readB])) return false;
                // 原 ReadBytes 在 EOF 返回实际读到的字节，两边同时截断时沿用此行为。
                if (readA < count) return true;
                length -= count;
            }
            return true;
        }
        finally
        {
            ArrayPool<byte>.Shared.Return(buffer);
        }
    }
}
