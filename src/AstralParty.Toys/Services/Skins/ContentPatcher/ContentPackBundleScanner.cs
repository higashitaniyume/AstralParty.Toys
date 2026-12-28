#nullable enable
using System.Buffers.Binary;
using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using AddressablesTools;
using AddressablesTools.Catalog;
using AddressablesTools.Classes;
using AssetsTools.NET;
using AssetsTools.NET.Extra;
using AssetsTools.NET.Texture;
using AstralParty.Toys.Services.Common;
using AstralParty.Toys.Services.ResourceMods;

namespace AstralParty.Toys.Services.Skins.ContentPatcher;

/// <summary>
/// 扫描 Unity <c>.bundle</c> / <c>__data</c>、含 bundle 的 <c>.zip</c>（含 RML 风格包）或已安装的 Prism Bundle 包，
/// 提取贴图、角色动作、CRI USM 视频与 Wwise 音频的轻量清单，并在本地游戏原版缓存可用时执行原版差异比对。
/// </summary>
public sealed class ContentPackBundleScanner
{
    private const string SoundBankAssetType = "AK.Wwise.Unity.WwiseAddressables.WwiseSoundBankAsset";
    private const string SharedLanguage = "SFX";

    private static readonly Regex SpriteIndexNameRegex = new(@"^[A-Za-z0-9_-]+_\d+$", RegexOptions.Compiled);
    private static readonly Regex HeroTimelineRegex = new(@"^Hero([1-9]\d*)_", RegexOptions.Compiled);
    private static readonly Regex SkillVideoHeroRegex = new(@"^VSkill_Hero([1-9]\d*)(?:_|$)", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex SafeAnimNameRegex = new(@"^[A-Za-z0-9_-]+$", RegexOptions.Compiled);

    private static readonly HashSet<string> LooseImageExts = new(StringComparer.OrdinalIgnoreCase)
        { ".png", ".jpg", ".jpeg", ".bmp", ".webp" };

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private readonly string _gameDataDir;
    private readonly GameProtocolContext? _protocol;
    private readonly AudioSkinSchemeManager _audioManager;
    private readonly ILogger<ContentPackBundleScanner> _logger;

    public ContentPackBundleScanner(
        string gameDataDir,
        GameProtocolContext? protocol,
        AudioSkinSchemeManager audioManager,
        ILogger<ContentPackBundleScanner>? logger = null)
    {
        _gameDataDir = gameDataDir;
        _protocol = protocol;
        _audioManager = audioManager;
        _logger = logger ?? ToysLog.CreateLogger<ContentPackBundleScanner>();
    }

    public BundleScanSession Scan(
        string? gameDirectory,
        BundleScanSource source,
        Action<BundleImportProgress>? progress = null,
        CancellationToken ct = default)
    {
        ct.ThrowIfCancellationRequested();
        string? tempDir = null;
        bool transferred = false;

        try
        {
            void Report(int pct, int cur, int total, string stage)
            {
                ct.ThrowIfCancellationRequested();
                progress?.Invoke(new BundleImportProgress("scanning", Math.Clamp(pct, 0, 100), cur, total, stage));
            }

            Report(2, 0, 1, "正在准备输入文件…");
            tempDir = Path.Combine(Path.GetTempPath(), "ap-cp-bundle-scan-" + Guid.NewGuid().ToString("N")[..10]);
            Directory.CreateDirectory(tempDir);

            var skippedBuckets = new Dictionary<string, (string Reason, int Count, List<string> Examples)>(StringComparer.Ordinal);
            void AddSkip(string category, string reason, string example)
            {
                if (!skippedBuckets.TryGetValue(category, out var bucket))
                    bucket = (reason, 0, new List<string>());
                bucket.Count++;
                if (!string.IsNullOrWhiteSpace(example) && bucket.Examples.Count < 8 && !bucket.Examples.Contains(example, StringComparer.OrdinalIgnoreCase))
                    bucket.Examples.Add(example);
                skippedBuckets[category] = bucket;
            }

            var notices = new List<string>();
            var metadata = new BundleInheritedMetadata();
            var bundleEntries = new List<(string DisplayPath, string PhysicalPath)>();
            var patchBnkEntries = new List<(string DisplayPath, string PhysicalPath)>();
            var looseImageEntries = new List<(string TargetKey, string DisplayPath, string PhysicalPath, bool ExplicitTarget)>();

            // 1. 收集所有输入源并解压嵌套 ZIP / 读取元信息
            CollectInputs(source, tempDir, metadata, bundleEntries, patchBnkEntries, looseImageEntries, notices, AddSkip, ct);

            if (bundleEntries.Count == 0 && patchBnkEntries.Count == 0 && looseImageEntries.Count == 0)
                throw new InvalidDataException("未找到可解析的 .bundle、__data、.patch.bnk 或图片资源。");

            // 2. 加载角色/皮肤/音频目录，用于目标推断与事件解析
            var heroCatalogDetails = LoadHeroSkinDetails();
            var heroTargets = BuildHeroMatchTargets(heroCatalogDetails);
            var knownAssetKeys = BuildKnownAssetKeySet(heroTargets);
            var audioCatalog = _audioManager.LoadCatalog();
            var audioByWwiseId = new Dictionary<uint, AudioSkinCatalogItem>();
            var audioByName = new Dictionary<string, AudioSkinCatalogItem>(StringComparer.OrdinalIgnoreCase);
            foreach (var item in audioCatalog)
            {
                if (item.WwiseId != 0) audioByWwiseId.TryAdd(unchecked((uint)item.WwiseId), item);
                if (!string.IsNullOrWhiteSpace(item.Name)) audioByName.TryAdd(item.Name, item);
            }

            // 3. 逐个扫描 Unity Bundle
            var textures = new List<BundleScannedTexture>();
            var textureKeysSeen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var animGroups = new List<BundleScannedAnimGroup>();
            var rawAnimAnchors = new Dictionary<string, (HashSet<int> TimelineHeroes, HashSet<string> BundleTextureNames, HashSet<string> BundleVideoKeys)>(StringComparer.OrdinalIgnoreCase);
            var videos = new List<BundleScannedVideo>();
            var videoKeysSeen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var rawBanks = new List<ScannedBankHolder>();

            string normalizedDir = Path.Combine(tempDir, "_norm");
            for (int bi = 0; bi < bundleEntries.Count; bi++)
            {
                ct.ThrowIfCancellationRequested();
                var (displayPath, physicalPath) = bundleEntries[bi];
                int pct = 8 + (int)Math.Round(55.0 * bi / Math.Max(1, bundleEntries.Count));
                Report(pct, bi + 1, bundleEntries.Count, $"解析 Bundle ({bi + 1}/{bundleEntries.Count})：{Path.GetFileName(displayPath)}");

                var fi = new FileInfo(physicalPath);
                if (!fi.Exists || fi.Length == 0)
                {
                    AddSkip("空或损坏的文件", "文件不存在或为空字节，已跳过。", displayPath);
                    continue;
                }
                if (fi.Length > ImportLimits.MaxBundleBytes)
                {
                    AddSkip("超大 Bundle 文件", "单个资源包超过 2 GiB，无法读入内存。", displayPath);
                    continue;
                }

                string effectiveBundlePath = physicalPath;
                try
                {
                    var rawBytes = File.ReadAllBytes(physicalPath);
                    var normalized = LegacyCharacterSkinImporter.NormalizeBundle(rawBytes, displayPath, out var notice);
                    if (notice != null)
                    {
                        notices.Add(notice);
                        Directory.CreateDirectory(normalizedDir);
                        effectiveBundlePath = Path.Combine(normalizedDir, $"norm_{bi:D4}.bundle");
                        File.WriteAllBytes(effectiveBundlePath, normalized);
                    }
                }
                catch (Exception ex)
                {
                    AddSkip("非 UnityFS Bundle", $"无法识别或修复 UnityFS 文件头（{ex.Message}）。", displayPath);
                    continue;
                }

                ScanSingleBundle(
                    bi,
                    displayPath,
                    effectiveBundlePath,
                    textures,
                    textureKeysSeen,
                    animGroups,
                    rawAnimAnchors,
                    videos,
                    videoKeysSeen,
                    rawBanks,
                    notices,
                    AddSkip,
                    ct);
            }

            // 4. 纳入散图与 .patch.bnk
            foreach (var (targetKey, displayPath, physicalPath, explicitTarget) in looseImageEntries)
            {
                ct.ThrowIfCancellationRequested();
                if (!explicitTarget && !LegacyCardSkinImporter.IsCardAsset(targetKey) && !knownAssetKeys.Contains(targetKey))
                    continue;
                if (!textureKeysSeen.Add(targetKey)) continue;

                try
                {
                    var (w, h, sha) = ProbeLooseImage(physicalPath);
                    textures.Add(new BundleScannedTexture
                    {
                        AssetKey = targetKey,
                        Width = w,
                        Height = h,
                        IsCard = LegacyCardSkinImporter.IsCardAsset(targetKey),
                        IsLooseImage = true,
                        SourceFile = displayPath,
                        LooseImagePath = physicalPath,
                        ContentHash = sha
                    });
                }
                catch (Exception ex)
                {
                    AddSkip("无法读取的散图", $"读取图片失败（{ex.Message}）。", displayPath);
                }
            }

            // 5. 解析所有扫描到的 Wwise SoundBank 与 .patch.bnk 事件
            Report(66, 0, 1, "解析 Wwise 音频事件映射…");
            var audioItems = ResolveScannedAudio(rawBanks, patchBnkEntries, audioCatalog, audioByWwiseId, audioByName, AddSkip, ct);

            // 6. 推断角色动画组目标 (HeroId / SkinItemId)
            Report(72, 0, 1, "推断角色动画目标…");
            InferAnimationGroupTargets(
                animGroups,
                rawAnimAnchors,
                textures,
                videos,
                heroTargets,
                heroCatalogDetails);

            // 7. 与本地游戏原版资产做差异比对（容错：查不到本地原版时自动回退为全量提取）
            Report(76, 0, 1, "对比本地游戏原版资产…");
            bool vanillaCompareAvailable = CompareAgainstVanilla(
                gameDirectory,
                textures,
                animGroups,
                videos,
                audioItems,
                heroCatalogDetails,
                Report,
                ct);

            // 8. 统计多语言 Wwise 音频冲突
            var (audioLanguages, multiLangConflicts) = AnalyzeAudioLanguages(audioItems);

            // 9. 补全默认元信息
            FinalizeMetadata(source, metadata);

            var preview = new BundleScanPreview
            {
                SourceKind = source.Kind,
                SourceLabel = string.IsNullOrWhiteSpace(source.DisplayLabel) ? metadata.Name : source.DisplayLabel,
                SourceModId = source.ResourceModId ?? "",
                SourceModName = source.ResourceModName ?? "",
                SourceModEnabled = source.ResourceModEnabled,
                BundleFileCount = bundleEntries.Count,
                VanillaCompareAvailable = vanillaCompareAvailable,
                Metadata = metadata,
                Textures = textures,
                AnimationGroups = animGroups,
                Videos = videos,
                AudioItems = audioItems,
                AudioLanguages = audioLanguages,
                MultiLanguageConflictCount = multiLangConflicts,
                Skipped = skippedBuckets
                    .OrderByDescending(kv => kv.Value.Count)
                    .Select(kv => new BundleSkippedSummary
                    {
                        Category = kv.Key,
                        Count = kv.Value.Count,
                        Reason = kv.Value.Reason,
                        Examples = kv.Value.Examples
                    })
                    .ToList(),
                Notices = notices,
                HeroCatalog = BuildHeroCatalogOptions(heroCatalogDetails)
            };

            var session = new BundleScanSession
            {
                TempWorkingDirectory = tempDir,
                Preview = preview
            };
            preview.Token = session.Token;

            _logger.LogInformation(
                "Bundle 扫描完成：source={Source}, bundles={Bundles}, textures={Tex}, animGroups={Anims}, videos={Vid}, audio={Aud}, skipped={Skip}, vanillaCompare={Vanilla}",
                preview.SourceLabel,
                bundleEntries.Count,
                textures.Count,
                animGroups.Count,
                videos.Count,
                audioItems.Count,
                preview.Skipped.Sum(x => x.Count),
                vanillaCompareAvailable);

            Report(100, 1, 1, "扫描完成");
            transferred = true;
            return session;
        }
        finally
        {
            if (!transferred && !string.IsNullOrWhiteSpace(tempDir) && Directory.Exists(tempDir))
            {
                try { Directory.Delete(tempDir, true); } catch { }
            }
        }
    }

    // =========================================================================
    // 1. Input Collection (Files / Zip / Installed Resource Mod Directory)
    // =========================================================================

    private void CollectInputs(
        BundleScanSource source,
        string tempDir,
        BundleInheritedMetadata metadata,
        List<(string DisplayPath, string PhysicalPath)> bundleEntries,
        List<(string DisplayPath, string PhysicalPath)> patchBnkEntries,
        List<(string TargetKey, string DisplayPath, string PhysicalPath, bool ExplicitTarget)> looseImageEntries,
        List<string> notices,
        Action<string, string, string> addSkip,
        CancellationToken ct)
    {
        int zipCounter = 0;

        void ExtractZipInto(string zipPath, string prefixLabel, int depth)
        {
            if (depth > 3)
            {
                addSkip("过深的嵌套压缩包", "ZIP 嵌套超过 3 层，已跳过。", prefixLabel);
                return;
            }
            string extractRoot = Path.Combine(tempDir, $"zip_{zipCounter++:D3}");
            Directory.CreateDirectory(extractRoot);
            string fullRoot = Path.GetFullPath(extractRoot).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;

            using var archive = CompatZipArchive.OpenRead(zipPath);
            long totalDeclared = 0;
            foreach (var e in archive.Entries) totalDeclared += Math.Max(0, e.Length);
            ImportLimits.EnsureFreeSpace(extractRoot, totalDeclared + (16L << 20));

            foreach (var entry in archive.Entries)
            {
                ct.ThrowIfCancellationRequested();
                if (string.IsNullOrEmpty(entry.Name) || entry.FullName.EndsWith('/') || entry.FullName.EndsWith('\\'))
                    continue;
                string rel = entry.FullName.Replace('\\', '/').TrimStart('/');
                if (string.IsNullOrWhiteSpace(rel) || IsSystemJunk(rel)) continue;
                if (rel.StartsWith('/') || rel.Contains(':') || rel.Split('/').Any(s => s is "." or ".."))
                {
                    addSkip("不安全路径", "压缩包条目包含越界路径，已跳过。", rel);
                    continue;
                }
                if (((entry.ExternalAttributes >> 16) & 0xf000) == 0xa000)
                {
                    addSkip("符号链接", "压缩包包含符号链接，已跳过。", rel);
                    continue;
                }
                string dst = Path.GetFullPath(Path.Combine(extractRoot, rel.Replace('/', Path.DirectorySeparatorChar)));
                if (!dst.StartsWith(fullRoot, StringComparison.OrdinalIgnoreCase)) continue;
                Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
                try
                {
                    entry.ExtractToFile(dst, overwrite: true);
                }
                catch (Exception ex)
                {
                    addSkip("解压失败的条目", $"无法解压文件（{ex.Message}）。", rel);
                }
            }

            ScanDirectoryTree(extractRoot, extractRoot, prefixLabel, depth, ct);
        }

        void ScanDirectoryTree(string rootDir, string currentDir, string prefixLabel, int depth, CancellationToken token)
        {
            token.ThrowIfCancellationRequested();

            // 尝试读取元信息与许可证
            TryReadDirectoryMetadata(currentDir, metadata);

            // 检查 mod.json 显式声明的散图（WrapType: image）
            string modJsonPath = Path.Combine(currentDir, "mod.json");
            if (File.Exists(modJsonPath))
            {
                TryParseModJsonMetadataAndImages(modJsonPath, rootDir, prefixLabel, metadata, looseImageEntries, addSkip);
            }

            foreach (string file in Directory.GetFiles(currentDir).OrderBy(f => f, StringComparer.OrdinalIgnoreCase))
            {
                token.ThrowIfCancellationRequested();
                string fileName = Path.GetFileName(file);
                string ext = Path.GetExtension(file);
                string rel = Path.GetRelativePath(rootDir, file).Replace('\\', '/');
                string display = string.IsNullOrEmpty(prefixLabel) ? rel : $"{prefixLabel}/{rel}";

                if (IsSystemJunk(rel) || fileName.EndsWith(".bak", StringComparison.OrdinalIgnoreCase))
                    continue;

                if (ext.Equals(".zip", StringComparison.OrdinalIgnoreCase))
                {
                    try { ExtractZipInto(file, display, depth + 1); }
                    catch (Exception ex) { addSkip("损坏的嵌套压缩包", $"解压失败（{ex.Message}）。", display); }
                    continue;
                }

                if (ext.Equals(".bundle", StringComparison.OrdinalIgnoreCase)
                    || fileName.Equals("__data", StringComparison.OrdinalIgnoreCase))
                {
                    bundleEntries.Add((display, file));
                    continue;
                }

                if (fileName.Contains(".patch.", StringComparison.OrdinalIgnoreCase))
                {
                    if (ext.Equals(".bnk", StringComparison.OrdinalIgnoreCase))
                    {
                        patchBnkEntries.Add((display, file));
                    }
                    else
                    {
                        addSkip("Prism/RML 底层补丁文件", "Content Patcher 暂不支持自动转换 .patch.proto / .patch.bin / .patch.fgui 补丁。", display);
                    }
                    continue;
                }

                if (LooseImageExts.Contains(ext))
                {
                    string stem = Path.GetFileNameWithoutExtension(file);
                    if (stem.Contains('@')) stem = stem.Split('@', 2)[0];
                    if (!looseImageEntries.Any(x => string.Equals(x.PhysicalPath, file, StringComparison.OrdinalIgnoreCase)))
                        looseImageEntries.Add((stem, display, file, false));
                    continue;
                }

                // 检查无扩展名文件是否为 UnityFS bundle（例如从缓存目录复制出来的散装文件）
                if (string.IsNullOrEmpty(ext) && LooksLikeUnityFsFile(file))
                {
                    bundleEntries.Add((display, file));
                }
            }

            foreach (string sub in Directory.GetDirectories(currentDir).OrderBy(d => d, StringComparer.OrdinalIgnoreCase))
            {
                string subName = Path.GetFileName(sub);
                if (subName.StartsWith('.')
                    || subName.Equals("_generated", StringComparison.OrdinalIgnoreCase)
                    || subName.Equals("previews", StringComparison.OrdinalIgnoreCase)
                    || subName.Equals("__MACOSX", StringComparison.OrdinalIgnoreCase))
                    continue;
                ScanDirectoryTree(rootDir, sub, prefixLabel, depth, token);
            }
        }

        if (string.Equals(source.Kind, "resource_mod", StringComparison.OrdinalIgnoreCase))
        {
            if (string.IsNullOrWhiteSpace(source.DirectoryPath) || !Directory.Exists(source.DirectoryPath))
                throw new DirectoryNotFoundException("找不到指定的已安装 Bundle 包目录。");
            if (!string.IsNullOrWhiteSpace(source.ResourceModName))
                metadata.Name = source.ResourceModName;
            ScanDirectoryTree(source.DirectoryPath, source.DirectoryPath, "", 0, ct);
            return;
        }

        foreach (string path in source.FilePaths)
        {
            ct.ThrowIfCancellationRequested();
            if (string.IsNullOrWhiteSpace(path) || !File.Exists(path))
            {
                addSkip("缺失的文件", "文件不存在，已跳过。", path);
                continue;
            }
            string fileName = Path.GetFileName(path);
            string ext = Path.GetExtension(path);
            if (ext.Equals(".zip", StringComparison.OrdinalIgnoreCase))
            {
                ExtractZipInto(path, "", 0);
            }
            else if (ext.Equals(".bundle", StringComparison.OrdinalIgnoreCase)
                  || fileName.Equals("__data", StringComparison.OrdinalIgnoreCase)
                  || LooksLikeUnityFsFile(path))
            {
                bundleEntries.Add((fileName, path));
            }
            else if (fileName.Contains(".patch.", StringComparison.OrdinalIgnoreCase) && ext.Equals(".bnk", StringComparison.OrdinalIgnoreCase))
            {
                patchBnkEntries.Add((fileName, path));
            }
            else
            {
                addSkip("不支持的输入文件", "仅支持 Unity .bundle / __data、含 bundle 的 .zip 或 .patch.bnk 文件。", fileName);
            }
        }
    }

    private static void TryReadDirectoryMetadata(string dir, BundleInheritedMetadata metadata)
    {
        string resJson = Path.Combine(dir, "resource.json");
        if (File.Exists(resJson))
        {
            try
            {
                var read = ResourcePackageManifestWriter.ReadFromDirectory(dir, "rml_bundle", "", "");
                if (string.IsNullOrWhiteSpace(metadata.SuggestedId) && !string.IsNullOrWhiteSpace(read.Id))
                    metadata.SuggestedId = ContentPackManager.MakeSafePackId(read.Id);
                if (string.IsNullOrWhiteSpace(metadata.Name) && !string.IsNullOrWhiteSpace(read.Name))
                    metadata.Name = read.Name;
                if (string.IsNullOrWhiteSpace(metadata.Author) && !string.IsNullOrWhiteSpace(read.Author))
                    metadata.Author = read.Author;
                if ((string.IsNullOrWhiteSpace(metadata.Version) || metadata.Version == "1.0.0") && !string.IsNullOrWhiteSpace(read.Version))
                    metadata.Version = read.Version;
                if (string.IsNullOrWhiteSpace(metadata.Description))
                    metadata.Description = !string.IsNullOrWhiteSpace(read.Summary) ? read.Summary : read.Description;
                if (string.IsNullOrWhiteSpace(metadata.License) && !string.IsNullOrWhiteSpace(read.License))
                    metadata.License = read.License;
                if (string.IsNullOrWhiteSpace(metadata.LicenseText) && !string.IsNullOrWhiteSpace(read.LicenseText))
                    metadata.LicenseText = read.LicenseText;
                if (metadata.Tags.Count == 0 && read.Tags.Count > 0)
                    metadata.Tags = read.Tags.ToList();
                if (!string.IsNullOrWhiteSpace(read.ContentRating))
                    metadata.ContentRating = read.ContentRating;
                if (string.IsNullOrWhiteSpace(metadata.RepositoryUrl) && !string.IsNullOrWhiteSpace(read.RepositoryUrl))
                    metadata.RepositoryUrl = read.RepositoryUrl;
            }
            catch { }
        }

        if (string.IsNullOrWhiteSpace(metadata.LicenseText))
        {
            foreach (var candidate in ResourcePackageManifestWriter.LicenseFileCandidates)
            {
                string lp = Path.Combine(dir, candidate);
                if (!File.Exists(lp)) continue;
                try
                {
                    var fi = new FileInfo(lp);
                    if (fi.Length is > 0 and <= 256 * 1024)
                    {
                        metadata.LicenseText = File.ReadAllText(lp).Trim();
                        if (string.IsNullOrWhiteSpace(metadata.License))
                            metadata.License = LicenseCatalog.DetectLicenseId(metadata.LicenseText);
                        break;
                    }
                }
                catch { }
            }
        }
    }

    private static void TryParseModJsonMetadataAndImages(
        string modJsonPath,
        string rootDir,
        string prefixLabel,
        BundleInheritedMetadata metadata,
        List<(string TargetKey, string DisplayPath, string PhysicalPath, bool ExplicitTarget)> looseImageEntries,
        Action<string, string, string> addSkip)
    {
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(modJsonPath));
            var root = doc.RootElement;
            if (string.IsNullOrWhiteSpace(metadata.Name) && TryGetPropStr(root, "name", out var n))
                metadata.Name = n;
            if ((string.IsNullOrWhiteSpace(metadata.Version) || metadata.Version == "1.0.0") && TryGetPropStr(root, "version", out var v))
                metadata.Version = v;

            string baseDir = Path.GetDirectoryName(modJsonPath) ?? rootDir;
            if (TryGetPropStr(root, "baseDir", out var bd))
                baseDir = Path.GetFullPath(Path.Combine(baseDir, bd));

            void ReadWrapArray(string propName)
            {
                if (!root.TryGetProperty(propName, out var arr) || arr.ValueKind != JsonValueKind.Array) return;
                foreach (var item in arr.EnumerateArray())
                {
                    if (item.ValueKind != JsonValueKind.Object) continue;
                    if (!TryGetPropStr(item, "wrapType", out var wt)) continue;
                    if (!TryGetPropStr(item, "name", out var targetName) || !TryGetPropStr(item, "file", out var relFile)) continue;
                    string full = Path.GetFullPath(Path.Combine(baseDir, relFile));
                    if (!File.Exists(full)) continue;
                    if (string.Equals(wt, "image", StringComparison.OrdinalIgnoreCase))
                    {
                        string rel = Path.GetRelativePath(rootDir, full).Replace('\\', '/');
                        string disp = string.IsNullOrEmpty(prefixLabel) ? rel : $"{prefixLabel}/{rel}";
                        looseImageEntries.Add((targetName, disp, full, true));
                    }
                    else
                    {
                        addSkip("RML 文本包裹条目", $"mod.json 中的 WrapType={wt} 暂不支持直接转换为 Content Patcher 规则。", targetName);
                    }
                }
            }

            ReadWrapArray("redirect");
            ReadWrapArray("add");
        }
        catch { }
    }

    // =========================================================================
    // 2. Single Bundle Scanning
    // =========================================================================

    private sealed class ScannedBankHolder
    {
        public required string BankName { get; init; }
        public required string Language { get; init; }
        public required string SourceFile { get; init; }
        public required string PhysicalBundlePath { get; init; }
        public required int AssetsFileIndex { get; init; }
        public required long AssetPathId { get; init; }
        public required byte[] RawData { get; init; }
        public required WwiseBank Bank { get; init; }
        public required string[] EventNames { get; init; }
    }

    private void ScanSingleBundle(
        int bundleIndex,
        string displayPath,
        string physicalBundlePath,
        List<BundleScannedTexture> textures,
        HashSet<string> textureKeysSeen,
        List<BundleScannedAnimGroup> animGroups,
        Dictionary<string, (HashSet<int> TimelineHeroes, HashSet<string> BundleTextureNames, HashSet<string> BundleVideoKeys)> rawAnimAnchors,
        List<BundleScannedVideo> videos,
        HashSet<string> videoKeysSeen,
        List<ScannedBankHolder> rawBanks,
        List<string> notices,
        Action<string, string, string> addSkip,
        CancellationToken ct)
    {
        var manager = new AssetsManager();
        try
        {
            var bundle = manager.LoadBundleFile(physicalBundlePath, true);
            var assetsFiles = new List<(int Index, AssetsFileInstance File)>();
            var filesByName = new Dictionary<string, AssetsFileInstance>(StringComparer.OrdinalIgnoreCase);

            for (int i = 0; i < bundle.file.BlockAndDirInfo.DirectoryInfos.Count; i++)
            {
                ct.ThrowIfCancellationRequested();
                string entryName = bundle.file.GetFileName(i);
                if (entryName.EndsWith(".resS", StringComparison.OrdinalIgnoreCase)
                    || entryName.EndsWith(".resource", StringComparison.OrdinalIgnoreCase))
                    continue;

                AssetsFileInstance? af;
                try { af = manager.LoadAssetsFileFromBundle(bundle, i, false); }
                catch { continue; }
                if (af is null) continue;

                assetsFiles.Add((i, af));
                filesByName[Path.GetFileName(af.path)] = af;
            }

            // 建立当前 Bundle 内的资产索引，支持跨 AssetsFile 指针解析
            var loadedSprites = new Dictionary<(AssetsFileInstance File, long PathId), (int FileIndex, AssetFileInfo Info, AssetTypeValueField Field)>();
            var loadedClips = new List<(int FileIndex, AssetsFileInstance File, AssetFileInfo Info, AssetTypeValueField Field)>();
            var loadedTextures = new List<(int FileIndex, AssetsFileInstance File, AssetFileInfo Info, AssetTypeValueField Field)>();
            var loadedMonos = new List<(int FileIndex, AssetsFileInstance File, AssetFileInfo Info, AssetTypeValueField Field)>();

            foreach (var (fi, af) in assetsFiles)
            {
                foreach (var info in af.file.AssetInfos)
                {
                    ct.ThrowIfCancellationRequested();
                    switch (info.TypeId)
                    {
                        case 28: // Texture2D
                        {
                            var f = SafeGetBaseField(manager, af, info);
                            if (f != null) loadedTextures.Add((fi, af, info, f));
                            break;
                        }
                        case 213: // Sprite
                        {
                            var f = SafeGetBaseField(manager, af, info);
                            if (f != null) loadedSprites[(af, info.PathId)] = (fi, info, f);
                            break;
                        }
                        case 74: // AnimationClip
                        {
                            var f = SafeGetBaseField(manager, af, info);
                            if (f != null) loadedClips.Add((fi, af, info, f));
                            break;
                        }
                        case 114: // MonoBehaviour
                        {
                            var f = SafeGetBaseField(manager, af, info);
                            if (f != null) loadedMonos.Add((fi, af, info, f));
                            break;
                        }
                        case 142: // AssetBundle container
                        case 115: // MonoScript
                        case 91:  // AnimatorController
                        case 110: // AnimatorState
                        case 1101: // AnimatorStateTransition
                        case 1102: // AnimatorState
                        case 1107: // AnimatorStateMachine
                        case 1109: // AnimatorTransition
                            break;
                        default:
                        {
                            var (cat, reason) = DescribeUnsupportedAssetType(info.TypeId);
                            addSkip(cat, reason, $"{Path.GetFileName(displayPath)} (#{info.PathId})");
                            break;
                        }
                    }
                }
            }

            // 解析 AnimationClip → 按曲线实际引用下标解析 Sprite → 引用的图集 Texture2D
            var animAtlasTextures = new HashSet<(AssetsFileInstance File, long PathId)>();
            var clipsInBundle = new List<BundleScannedAnimClip>();
            int totalAnimFrames = 0;
            int strippedClipCount = 0;
            int strippedUnusedFrameCount = 0;

            (AssetsFileInstance File, long PathId)? ResolvePointer(AssetsFileInstance owner, AssetTypeValueField ptr)
            {
                if (ptr.IsDummy) return null;
                long pid = ptr["m_PathID"].AsLong;
                if (pid == 0) return null;
                int fileId = ptr["m_FileID"].AsInt;
                AssetsFileInstance target = owner;
                if (fileId != 0)
                {
                    if (fileId < 1 || fileId > owner.file.Metadata.Externals.Count) return null;
                    string extName = Path.GetFileName(owner.file.Metadata.Externals[fileId - 1].PathName.Replace('\\', '/'));
                    if (!filesByName.TryGetValue(extName, out target!)) return null;
                }
                return (target, pid);
            }

            foreach (var (fi, af, info, field) in loadedClips)
            {
                ct.ThrowIfCancellationRequested();
                string clipName = field["m_Name"].IsDummy ? "" : field["m_Name"].AsString;
                if (string.IsNullOrWhiteSpace(clipName) || !SafeAnimNameRegex.IsMatch(clipName))
                {
                    addSkip("无效动作名", "AnimationClip 名称不合法，已跳过。", $"{Path.GetFileName(displayPath)}:{clipName}");
                    continue;
                }

                var curveArray = field["m_ClipBindingConstant"]["pptrCurveMapping"]["Array"];
                if (curveArray.IsDummy || curveArray.Children.Count == 0) continue;

                var curveChildren = curveArray.Children;
                float sampleRate = field["m_SampleRate"].IsDummy ? 30f : field["m_SampleRate"].AsFloat;
                var (activeIndices, estimatedFps, hasNonUniformTiming, maxHoldGapSec, filteredUnused) =
                    AnalyzeAnimationClipFrames(field, curveChildren.Count, sampleRate);

                int validFrames = 0;
                bool hasSpriteAtlasIssue = false;
                bool missingSprite = false;

                foreach (int curveIdx in activeIndices)
                {
                    if (curveIdx < 0 || curveIdx >= curveChildren.Count)
                    {
                        missingSprite = true;
                        break;
                    }
                    var resolved = ResolvePointer(af, curveChildren[curveIdx]);
                    if (resolved is null || !loadedSprites.TryGetValue(resolved.Value, out var spTuple))
                    {
                        missingSprite = true;
                        break;
                    }

                    var spField = spTuple.Field;
                    if (!spField["m_SpriteAtlas"].IsDummy && spField["m_SpriteAtlas"]["m_PathID"].AsLong != 0)
                    {
                        hasSpriteAtlasIssue = true;
                        break;
                    }
                    var rd = spField["m_RD"];
                    if (!rd["alphaTexture"].IsDummy && rd["alphaTexture"]["m_PathID"].AsLong != 0)
                    {
                        hasSpriteAtlasIssue = true;
                        break;
                    }
                    var texKey = ResolvePointer(resolved.Value.File, rd["texture"]);
                    if (texKey is null)
                    {
                        missingSprite = true;
                        break;
                    }
                    animAtlasTextures.Add(texKey.Value);
                    validFrames++;
                }

                if (hasSpriteAtlasIssue)
                {
                    addSkip("独立 SpriteAtlas 精灵", "动作精灵使用了独立 SpriteAtlas 或独立透明通道纹理，暂不支持提取。", $"{Path.GetFileName(displayPath)}:{clipName}");
                    continue;
                }
                if (missingSprite || validFrames == 0)
                {
                    addSkip("不完整的动作帧引用", "AnimationClip 引用的部分 Sprite 缺失或位于外部未提供的 Bundle 中。", $"{Path.GetFileName(displayPath)}:{clipName}");
                    continue;
                }

                if (filteredUnused > 0)
                {
                    strippedClipCount++;
                    strippedUnusedFrameCount += filteredUnused;
                }
                if (maxHoldGapSec >= 0.25f)
                {
                    notices.Add($"动作「{clipName}」含长停顿关键帧（最长间隔 {maxHoldGapSec:F2}s，常见于等待战斗视频演出）；已按主体帧率 {estimatedFps:0.##} fps 导出，如需精确对齐请手动补配视频或 HitCues。");
                }
                else if (hasNonUniformTiming)
                {
                    notices.Add($"动作「{clipName}」含非均匀关键帧间隔，已按总时长换算为 {estimatedFps:0.##} fps。");
                }

                bool loop = (!field["m_MuscleClip"].IsDummy && !field["m_MuscleClip"]["m_LoopTime"].IsDummy && field["m_MuscleClip"]["m_LoopTime"].AsBool)
                            || IsDefaultLoopingAction(clipName);

                clipsInBundle.Add(new BundleScannedAnimClip
                {
                    ActionName = clipName,
                    FrameCount = validFrames,
                    Fps = estimatedFps > 0 ? estimatedFps : 30f,
                    Loop = loop,
                    PhysicalBundlePath = physicalBundlePath,
                    AssetsFileIndex = fi,
                    ClipPathId = info.PathId,
                    ActiveCurveIndices = activeIndices,
                    TotalCurveFrames = curveChildren.Count,
                    HasNonUniformTiming = hasNonUniformTiming,
                    MaxHoldGapSec = maxHoldGapSec
                });
                totalAnimFrames += validFrames;
            }

            if (strippedClipCount > 0)
            {
                notices.Add($"资源包「{Path.GetFileName(displayPath)}」中有 {strippedClipCount} 个动作包含未被动画曲线引用的旧版/原皮精灵（共 {strippedUnusedFrameCount} 帧），已自动剔除。");
            }

            // 处理独立 Texture2D（跳过被动画帧引用的图集底图，但保留独立立绘/卡面/UI 贴图）
            var bundleTextureNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var (fi, af, info, field) in loadedTextures)
            {
                ct.ThrowIfCancellationRequested();
                if (animAtlasTextures.Contains((af, info.PathId))) continue;

                string texName = field["m_Name"].IsDummy ? "" : field["m_Name"].AsString;
                if (string.IsNullOrWhiteSpace(texName)) continue;
                int width = field["m_Width"].IsDummy ? 0 : field["m_Width"].AsInt;
                int height = field["m_Height"].IsDummy ? 0 : field["m_Height"].AsInt;
                if (width <= 0 || height <= 0 || width > ImportLimits.MaxTextureDimension || height > ImportLimits.MaxTextureDimension)
                {
                    addSkip("无效尺寸贴图", "Texture2D 尺寸非法或超过 16384。", $"{Path.GetFileName(displayPath)}:{texName}");
                    continue;
                }

                bundleTextureNames.Add(texName);
                if (!textureKeysSeen.Add(texName)) continue;

                string contentHash = ComputeTextureRawSignature(af, field);
                textures.Add(new BundleScannedTexture
                {
                    AssetKey = texName,
                    Width = width,
                    Height = height,
                    IsCard = LegacyCardSkinImporter.IsCardAsset(texName),
                    IsLooseImage = false,
                    SourceFile = displayPath,
                    PhysicalBundlePath = physicalBundlePath,
                    AssetsFileIndex = fi,
                    PathId = info.PathId,
                    ContentHash = contentHash
                });
            }

            // 处理 MonoBehaviour（CRI USM 视频、Wwise SoundBank、动画附属组件、其它）
            var timelineHeroes = new HashSet<int>();
            var bundleVideoKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var customTimelineVideoTracks = new List<string>();

            foreach (var (fi, af, info, field) in loadedMonos)
            {
                ct.ThrowIfCancellationRequested();
                string monoName = field["m_Name"].IsDummy ? "" : field["m_Name"].AsString;

                // A. CRI USM 视频 (CriSerializedBytesAssetImpl)
                if (TryExtractCriUsmBytes(field, out var usmBytes))
                {
                    if (!string.IsNullOrWhiteSpace(monoName))
                    {
                        bundleVideoKeys.Add(monoName);
                        if (videoKeysSeen.Add(monoName))
                        {
                            videos.Add(new BundleScannedVideo
                            {
                                VideoKey = monoName,
                                SizeBytes = usmBytes.Length,
                                SourceFile = displayPath,
                                PhysicalBundlePath = physicalBundlePath,
                                AssetsFileIndex = fi,
                                PathId = info.PathId,
                                ContentHash = ComputeSha256(usmBytes)
                            });
                        }
                    }
                    continue;
                }

                // B. Wwise SoundBank (WwiseSoundBankAsset: RawData)
                var rawDataField = field["RawData"];
                if (!rawDataField.IsDummy)
                {
                    var rawArr = rawDataField["Array"];
                    byte[] rawBytes = !rawArr.IsDummy ? rawArr.AsByteArray : rawDataField.AsByteArray;
                    if (rawBytes is { Length: >= 8 } && rawBytes.AsSpan(0, 4).SequenceEqual("BKHD"u8))
                    {
                        try
                        {
                            var bank = WwiseBank.Parse(rawBytes);
                            string language = field["language"].IsDummy ? SharedLanguage : (field["language"].AsString ?? SharedLanguage);
                            if (string.IsNullOrWhiteSpace(language)) language = SharedLanguage;
                            string[] eventNames = !field["eventNames"].IsDummy && !field["eventNames"]["Array"].IsDummy
                                ? field["eventNames"]["Array"].Children.Select(c => c.AsString ?? "").Where(s => s.Length > 0).ToArray()
                                : [];

                            rawBanks.Add(new ScannedBankHolder
                            {
                                BankName = string.IsNullOrWhiteSpace(monoName) ? Path.GetFileNameWithoutExtension(displayPath) : monoName,
                                Language = language,
                                SourceFile = displayPath,
                                PhysicalBundlePath = physicalBundlePath,
                                AssetsFileIndex = fi,
                                AssetPathId = info.PathId,
                                RawData = rawBytes,
                                Bank = bank,
                                EventNames = eventNames
                            });
                        }
                        catch (Exception ex)
                        {
                            addSkip("损坏的 Wwise 声音库", $"解析 .bnk 失败（{ex.Message}）。", $"{Path.GetFileName(displayPath)}:{monoName}");
                        }
                        continue;
                    }
                }

                // C. 动画附属 Timeline / Playable / Curve / Shake MonoBehaviour（用于辅助识别角色 ID）
                var heroMatch = HeroTimelineRegex.Match(monoName);
                if (heroMatch.Success && int.TryParse(heroMatch.Groups[1].Value, out int th))
                {
                    timelineHeroes.Add(th);
                    continue;
                }
                if (!field["template"].IsDummy && !field["template"]["VideoConfigId"].IsDummy)
                {
                    customTimelineVideoTracks.Add(string.IsNullOrWhiteSpace(monoName) ? "PlayVideoClip" : monoName);
                    addSkip("自定义 Timeline 视频轨", "Content Patcher 不会自动迁移 Timeline 中的自定义视频触发时机（如 CBE PlayVideoClip），请在视频页手动补配。", $"{Path.GetFileName(displayPath)}:{(string.IsNullOrWhiteSpace(monoName) ? "PlayVideoClip" : monoName)}");
                    continue;
                }
                if (clipsInBundle.Count > 0 && IsKnownAnimationAuxMono(field, monoName))
                    continue;

                addSkip("MonoBehaviour 脚本数据", "Content Patcher 不支持通用 Unity MonoBehaviour 脚本资产。", string.IsNullOrWhiteSpace(monoName) ? Path.GetFileName(displayPath) : monoName);
            }

            if (customTimelineVideoTracks.Count > 0)
            {
                notices.Add($"资源包「{Path.GetFileName(displayPath)}」包含自定义 Timeline 视频触发轨（{customTimelineVideoTracks.Count} 处），Content Patcher 不会自动迁移触发时机，请在导入后手动补充 Video 规则。");
            }

            if (clipsInBundle.Count > 0)
            {
                string groupId = $"anim_{bundleIndex:D3}";
                animGroups.Add(new BundleScannedAnimGroup
                {
                    GroupId = groupId,
                    SourceLabel = displayPath,
                    Clips = clipsInBundle.OrderBy(c => c.ActionName, StringComparer.OrdinalIgnoreCase).ToList(),
                    TotalFrames = totalAnimFrames,
                    PhysicalBundlePaths = [physicalBundlePath]
                });
                rawAnimAnchors[groupId] = (timelineHeroes, bundleTextureNames, bundleVideoKeys);
            }
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "扫描单个 Bundle 失败：{Path}", displayPath);
            addSkip("解析失败的 Bundle", $"读取资源包结构失败（{ex.Message}）。", displayPath);
        }
        finally
        {
            manager.UnloadAll(true);
        }
    }

    // =========================================================================
    // 3. Wwise Audio Resolution (SoundBanks + .patch.bnk)
    // =========================================================================

    private List<BundleScannedAudio> ResolveScannedAudio(
        List<ScannedBankHolder> banks,
        List<(string DisplayPath, string PhysicalPath)> patchBnks,
        List<AudioSkinCatalogItem> audioCatalog,
        Dictionary<uint, AudioSkinCatalogItem> audioByWwiseId,
        Dictionary<string, AudioSkinCatalogItem> audioByName,
        Action<string, string, string> addSkip,
        CancellationToken ct)
    {
        var result = new List<BundleScannedAudio>();
        var dedupKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        if (banks.Count > 0)
        {
            // 按语言合并 HIRC 对象与 Media 表（SFX 通用库打底，语言库覆盖）
            var languages = banks.Select(b => b.Language).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
            var objectsByLang = new Dictionary<string, Dictionary<uint, (byte Type, byte[] Payload)>>(StringComparer.OrdinalIgnoreCase);
            foreach (var lang in languages)
            {
                var merged = new Dictionary<uint, (byte Type, byte[] Payload)>();
                foreach (var b in banks.OrderBy(x => string.Equals(x.Language, SharedLanguage, StringComparison.OrdinalIgnoreCase) ? 0 : 1))
                {
                    if (!string.Equals(b.Language, SharedLanguage, StringComparison.OrdinalIgnoreCase)
                        && !string.Equals(b.Language, lang, StringComparison.OrdinalIgnoreCase))
                        continue;
                    foreach (var kv in b.Bank.Objects) merged[kv.Key] = kv.Value;
                }
                objectsByLang[lang] = merged;
            }

            int seq = 0;
            foreach (var bank in banks)
            {
                ct.ThrowIfCancellationRequested();
                if (bank.Bank.Media.Count == 0) continue;

                var hircObjects = objectsByLang[bank.Language];
                var bankKey = GameAudioIndex.BankKey(bank.BankName, bank.Language);
                var matchedEvents = new HashSet<uint>();

                void TryAddEvent(uint wwiseEventId, string eventName, AudioSkinCatalogItem? catItem)
                {
                    if (!matchedEvents.Add(wwiseEventId)) return;
                    var wems = WwiseEventResolver.Resolve(wwiseEventId, hircObjects, bank.Bank.Media.ContainsKey);
                    if (wems is null || wems.Count == 0) return;

                    uint chosenWem = wems[0];
                    if (catItem != null)
                    {
                        var (_, relWem) = GameAudioIndex.ParseRelOgg(catItem.RelOgg);
                        if (relWem is uint rw && wems.Contains(rw)) chosenWem = rw;
                    }
                    if (!bank.Bank.Media.TryGetValue(chosenWem, out var slice)) return;

                    string effName = !string.IsNullOrWhiteSpace(catItem?.Name) ? catItem!.Name : eventName;
                    string dedup = $"{bank.Language}\n{(catItem?.Id > 0 ? catItem.Id.ToString() : effName)}";
                    if (!dedupKeys.Add(dedup)) return;

                    var wemBytes = bank.RawData.AsSpan(slice.Offset, slice.Size);
                    string channel = InferAudioChannel(effName, catItem?.Category);
                    result.Add(new BundleScannedAudio
                    {
                        ItemId = $"aud_{seq++:D4}",
                        BankName = bank.BankName,
                        Language = bank.Language,
                        EventName = effName,
                        ConfigId = catItem?.Id ?? 0,
                        Label = !string.IsNullOrWhiteSpace(catItem?.Label) ? catItem!.Label : effName,
                        Category = catItem?.Category ?? (channel == "Bgm" ? "BGM" : "Audio"),
                        Channel = channel,
                        WemId = chosenWem,
                        SizeBytes = slice.Size,
                        SourceFile = bank.SourceFile,
                        IsPatchBnk = false,
                        PhysicalBundlePath = bank.PhysicalBundlePath,
                        AssetsFileIndex = bank.AssetsFileIndex,
                        AssetPathId = bank.AssetPathId,
                        WemOffset = slice.Offset,
                        ContentHash = ComputeSha256(wemBytes)
                    });
                }

                // Pass 1: 通过 AudioCatalog.json 的 WwiseId 解析
                foreach (var item in audioCatalog)
                {
                    if (item.WwiseId == 0) continue;
                    var (relBank, _) = GameAudioIndex.ParseRelOgg(item.RelOgg);
                    // 如果 relBank 明确指出是别的 bank 且当前 bank 的 HIRC 也不含此事件，跳过快速路径
                    uint evId = unchecked((uint)item.WwiseId);
                    if (!hircObjects.ContainsKey(evId)) continue;
                    TryAddEvent(evId, item.Name, item);
                }

                // Pass 2: 通过 WwiseSoundBankAsset.eventNames 补充（涵盖目录里可能未收录的新事件）
                foreach (var evName in bank.EventNames)
                {
                    if (string.IsNullOrWhiteSpace(evName)) continue;
                    uint evId = ComputeWwiseEventHash(evName);
                    if (evId == 0) continue;
                    audioByName.TryGetValue(evName, out var catItem);
                    if (catItem == null) audioByWwiseId.TryGetValue(evId, out catItem);
                    TryAddEvent(evId, evName, catItem);
                }

                // Pass 3: 兜底用 relOgg 精确匹配（处理 HIRC 不在同包、仅带媒体数据的纯语音库）
                foreach (var item in audioCatalog)
                {
                    var (relBank, relWem) = GameAudioIndex.ParseRelOgg(item.RelOgg);
                    if (relWem is not uint rw || !bank.Bank.Media.ContainsKey(rw)) continue;
                    if (!string.IsNullOrWhiteSpace(relBank)
                        && !string.Equals(relBank, bankKey, StringComparison.OrdinalIgnoreCase)
                        && !string.Equals(relBank, bank.BankName, StringComparison.OrdinalIgnoreCase))
                        continue;

                    string dedup = $"{bank.Language}\n{item.Id}";
                    if (!dedupKeys.Add(dedup)) continue;

                    var slice = bank.Bank.Media[rw];
                    var wemBytes = bank.RawData.AsSpan(slice.Offset, slice.Size);
                    string channel = InferAudioChannel(item.Name, item.Category);
                    result.Add(new BundleScannedAudio
                    {
                        ItemId = $"aud_{seq++:D4}",
                        BankName = bank.BankName,
                        Language = bank.Language,
                        EventName = item.Name,
                        ConfigId = item.Id,
                        Label = string.IsNullOrWhiteSpace(item.Label) ? item.Name : item.Label,
                        Category = item.Category,
                        Channel = channel,
                        WemId = rw,
                        SizeBytes = slice.Size,
                        SourceFile = bank.SourceFile,
                        IsPatchBnk = false,
                        PhysicalBundlePath = bank.PhysicalBundlePath,
                        AssetsFileIndex = bank.AssetsFileIndex,
                        AssetPathId = bank.AssetPathId,
                        WemOffset = slice.Offset,
                        ContentHash = ComputeSha256(wemBytes)
                    });
                }
            }
        }

        // 处理 RML *.patch.bnk 文件（命名规则：... @eventName.patch.bnk）
        int patchSeq = 0;
        foreach (var (displayPath, physicalPath) in patchBnks)
        {
            ct.ThrowIfCancellationRequested();
            string baseName = Path.GetFileNameWithoutExtension(physicalPath);
            if (baseName.EndsWith(".patch", StringComparison.OrdinalIgnoreCase))
                baseName = baseName[..^".patch".Length];
            var segs = (baseName + "@@@").Split('@');
            string eventName = segs.Length > 3 ? segs[3].Trim() : "";
            if (string.IsNullOrWhiteSpace(eventName))
            {
                addSkip("无事件名的 .patch.bnk", "文件名未包含 @eventName 目标事件段，无法映射为 Content Patcher 音频规则。", displayPath);
                continue;
            }

            audioByName.TryGetValue(eventName, out var catItem);
            if (catItem == null)
            {
                uint hash = ComputeWwiseEventHash(eventName);
                audioByWwiseId.TryGetValue(hash, out catItem);
            }

            byte[] bytes = File.ReadAllBytes(physicalPath);
            string channel = InferAudioChannel(eventName, catItem?.Category);
            string dedup = $"PATCH\n{(catItem?.Id > 0 ? catItem.Id.ToString() : eventName)}";
            if (!dedupKeys.Add(dedup)) continue;

            result.Add(new BundleScannedAudio
            {
                ItemId = $"pbnk_{patchSeq++:D4}",
                BankName = segs.Length > 1 ? segs[1].Trim() : "PatchBnk",
                Language = SharedLanguage,
                EventName = !string.IsNullOrWhiteSpace(catItem?.Name) ? catItem!.Name : eventName,
                ConfigId = catItem?.Id ?? 0,
                Label = !string.IsNullOrWhiteSpace(catItem?.Label) ? catItem!.Label : eventName,
                Category = catItem?.Category ?? (channel == "Bgm" ? "BGM" : "Audio"),
                Channel = channel,
                WemId = 0,
                SizeBytes = bytes.Length,
                SourceFile = displayPath,
                IsPatchBnk = true,
                PatchFilePath = physicalPath,
                ContentHash = ComputeSha256(bytes)
            });
        }

        return result;
    }

    // =========================================================================
    // 4. Character Animation Target Inference
    // =========================================================================

    private sealed record HeroMatchTarget(
        int HeroId,
        string HeroName,
        int SkinItemId,
        string SkinName,
        string Label,
        HashSet<string> Assets);

    private List<CharacterSkinDetail> LoadHeroSkinDetails()
    {
        if (_protocol == null || !Directory.Exists(_gameDataDir)) return [];
        try { return CharacterSkinCatalog.LoadDetailed(_protocol, _gameDataDir); }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "读取角色皮肤目录失败");
            return [];
        }
    }

    private List<HeroMatchTarget> BuildHeroMatchTargets(List<CharacterSkinDetail> details)
    {
        var list = new List<HeroMatchTarget>();
        if (_protocol == null || !Directory.Exists(_gameDataDir) || details.Count == 0) return list;

        foreach (var d in details)
        {
            var assets = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            try
            {
                var slots = CharacterImageSize.ResolveSlots(_protocol, _gameDataDir, d.HeroId, d.ItemId);
                foreach (var target in slots.Values)
                {
                    if (!string.IsNullOrWhiteSpace(target.Asset)) assets.Add(target.Asset);
                }
            }
            catch { }

            if (!string.IsNullOrWhiteSpace(d.Label)) assets.Add(d.Label);
            if (!string.IsNullOrWhiteSpace(d.SkillVideo)) assets.Add(d.SkillVideo);
            if (!string.IsNullOrWhiteSpace(d.SfwSkillVideo)) assets.Add(d.SfwSkillVideo);
            if (!string.IsNullOrWhiteSpace(d.PreviewVideo)) assets.Add(d.PreviewVideo);
            list.Add(new HeroMatchTarget(
                d.HeroId,
                string.IsNullOrWhiteSpace(d.HeroName) ? $"角色 {d.HeroId}" : d.HeroName,
                d.ItemId,
                d.Name,
                d.Label,
                assets));
        }
        return list;
    }

    private static HashSet<string> BuildKnownAssetKeySet(List<HeroMatchTarget> targets)
    {
        var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var t in targets)
            foreach (var a in t.Assets)
                set.Add(a);
        return set;
    }

    private static List<BundleHeroCatalogOption> BuildHeroCatalogOptions(List<CharacterSkinDetail> details)
    {
        var result = new List<BundleHeroCatalogOption>();
        foreach (var g in details.GroupBy(d => d.HeroId).OrderBy(g => g.Key))
        {
            var first = g.First();
            var skins = new List<BundleSkinCatalogOption> { new(0, "全部皮肤通用") };
            foreach (var s in g)
                skins.Add(new BundleSkinCatalogOption(s.ItemId, s.Name));
            result.Add(new BundleHeroCatalogOption
            {
                HeroId = g.Key,
                HeroName = string.IsNullOrWhiteSpace(first.HeroName) ? $"角色 {g.Key}" : first.HeroName,
                Skins = skins
            });
        }
        return result;
    }

    private static void InferAnimationGroupTargets(
        List<BundleScannedAnimGroup> groups,
        Dictionary<string, (HashSet<int> TimelineHeroes, HashSet<string> BundleTextureNames, HashSet<string> BundleVideoKeys)> anchors,
        List<BundleScannedTexture> allTextures,
        List<BundleScannedVideo> allVideos,
        List<HeroMatchTarget> targets,
        List<CharacterSkinDetail> details)
    {
        if (groups.Count == 0 || targets.Count == 0) return;

        // 预先算整包级别的候选皮肤（当动画与立绘拆在两个独立 bundle 时非常有用）
        var packWideCandidates = MatchTargetsByAssetNames(
            targets,
            allTextures.Select(t => t.AssetKey).Concat(allVideos.Select(v => v.VideoKey)));
        var packWideVideoHeroes = new HashSet<int>();
        foreach (var v in allVideos)
        {
            var m = SkillVideoHeroRegex.Match(v.VideoKey);
            if (m.Success && int.TryParse(m.Groups[1].Value, out int hid)) packWideVideoHeroes.Add(hid);
        }

        foreach (var group in groups)
        {
            anchors.TryGetValue(group.GroupId, out var a);
            var localCandidates = new List<HeroMatchTarget>();

            // 1) 同 bundle 内的贴图 / 视频锚点
            if (a.BundleTextureNames is { Count: > 0 } || a.BundleVideoKeys is { Count: > 0 })
            {
                localCandidates = MatchTargetsByAssetNames(
                    targets,
                    (a.BundleTextureNames ?? []).Concat(a.BundleVideoKeys ?? []));
            }

            // 2) 同 bundle 内的 HeroXXX_ Timeline 名称
            if (a.TimelineHeroes is { Count: > 0 })
            {
                if (localCandidates.Count > 0)
                {
                    var narrowed = localCandidates.Where(c => a.TimelineHeroes.Contains(c.HeroId)).ToList();
                    if (narrowed.Count > 0) localCandidates = narrowed;
                }
                else
                {
                    localCandidates = targets.Where(t => a.TimelineHeroes.Contains(t.HeroId)).ToList();
                }
            }

            // 3) 若同 bundle 没有锚点，用 CharacterLabel 在源文件名中尝试匹配
            if (localCandidates.Count == 0)
            {
                string fileStem = Path.GetFileNameWithoutExtension(group.SourceLabel);
                var byLabel = targets.Where(t =>
                    !string.IsNullOrWhiteSpace(t.Label)
                    && fileStem.Contains(t.Label, StringComparison.OrdinalIgnoreCase)).ToList();
                if (byLabel.Count > 0) localCandidates = byLabel;
            }

            // 4) 回退到整包锚点（例如角色立绘与动作拆分为两个 .bundle）
            if (localCandidates.Count == 0 && packWideCandidates.Count > 0)
            {
                localCandidates = packWideCandidates;
            }
            else if (localCandidates.Count == 0 && packWideVideoHeroes.Count == 1)
            {
                int hid = packWideVideoHeroes.First();
                localCandidates = targets.Where(t => t.HeroId == hid).ToList();
            }

            // 如果只有 1 个角色但多个皮肤，同时同包有明确的 packWideCandidates 且缩小范围，则收窄
            if (localCandidates.Count > 1 && packWideCandidates.Count > 0)
            {
                var intersect = localCandidates
                    .Where(c => packWideCandidates.Any(p => p.HeroId == c.HeroId && p.SkinItemId == c.SkinItemId))
                    .ToList();
                if (intersect.Count > 0) localCandidates = intersect;
            }

            if (localCandidates.Count == 1)
            {
                var hit = localCandidates[0];
                group.InferredHeroId = hit.HeroId;
                group.InferredSkinItemId = hit.SkinItemId;
                group.InferredHeroName = hit.HeroName;
                group.InferredSkinName = hit.SkinName;
                group.MatchStatus = "matched";
                group.Candidates = [new(hit.HeroId, hit.HeroName, hit.SkinItemId, hit.SkinName)];
            }
            else if (localCandidates.Count > 1)
            {
                var distinctHeroes = localCandidates.Select(c => c.HeroId).Distinct().ToList();
                var first = localCandidates[0];
                group.InferredHeroId = distinctHeroes.Count == 1 ? first.HeroId : 0;
                group.InferredSkinItemId = 0; // 同一角色多皮肤歧义时默认建议“全部皮肤通用”，同时列出各皮肤供选
                group.InferredHeroName = distinctHeroes.Count == 1 ? first.HeroName : "";
                group.InferredSkinName = distinctHeroes.Count == 1 ? "全部皮肤通用" : "";
                group.MatchStatus = "ambiguous";
                group.Candidates = localCandidates
                    .Take(12)
                    .Select(c => new BundleHeroSkinCandidate(c.HeroId, c.HeroName, c.SkinItemId, c.SkinName))
                    .ToList();
            }
            else
            {
                group.MatchStatus = "unmatched";
            }
        }
    }

    private static List<HeroMatchTarget> MatchTargetsByAssetNames(
        List<HeroMatchTarget> targets,
        IEnumerable<string> assetNames)
    {
        var candidates = targets.ToList();
        bool anyMatched = false;
        foreach (string name in assetNames)
        {
            if (string.IsNullOrWhiteSpace(name)) continue;
            var owners = targets.Where(t => t.Assets.Contains(name)).ToList();
            if (owners.Count == 0) continue;
            anyMatched = true;
            var next = candidates.Where(c => owners.Any(o => o.HeroId == c.HeroId && o.SkinItemId == c.SkinItemId)).ToList();
            if (next.Count > 0) candidates = next;
        }
        return anyMatched ? candidates : [];
    }

    // =========================================================================
    // 5. Vanilla Comparison (Textures, Videos, Audio Banks, Animations)
    // =========================================================================

    private bool CompareAgainstVanilla(
        string? gameDirectory,
        List<BundleScannedTexture> textures,
        List<BundleScannedAnimGroup> animGroups,
        List<BundleScannedVideo> videos,
        List<BundleScannedAudio> audioItems,
        List<CharacterSkinDetail> heroCatalogDetails,
        Action<int, int, int, string> report,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(gameDirectory) || !Directory.Exists(gameDirectory))
            return false;

        bool anyVanillaSource = false;

        // A. 贴图 / 视频 / 动画走 CharacterBundleCatalog
        CharacterBundleCatalog? catalog = null;
        try
        {
            string cacheDir = CharacterBundleCatalog.DefaultTemplateCacheDirectory(gameDirectory);
            catalog = new CharacterBundleCatalog(gameDirectory, cacheDir, ct);
            anyVanillaSource = true;
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "本地 Addressables Catalog 不可用，跳过贴图/视频/动画原版比对");
        }

        if (catalog != null && (textures.Count > 0 || videos.Count > 0 || animGroups.Count > 0))
        {
            try
            {
                CompareVisualAssetsWithVanilla(catalog, textures, animGroups, videos, heroCatalogDetails, report, ct);
            }
            catch (OperationCanceledException) { throw; }
            catch (Exception ex)
            {
                _logger.LogDebug(ex, "视觉资产原版比对异常，回退为全量可提取");
            }
        }

        // B. Wwise 音频按 (BankName, Language) 对比本地原版声音库
        if (audioItems.Any(a => !a.IsPatchBnk))
        {
            try
            {
                report(90, 0, 1, "对比本地原版 Wwise 声音库…");
                bool audioCompared = CompareAudioBanksWithVanilla(gameDirectory, audioItems, ct);
                anyVanillaSource |= audioCompared;
            }
            catch (OperationCanceledException) { throw; }
            catch (Exception ex)
            {
                _logger.LogDebug(ex, "Wwise 音频原版比对异常，回退为全量可提取");
            }
        }

        return anyVanillaSource;
    }

    private static void CompareVisualAssetsWithVanilla(
        CharacterBundleCatalog catalog,
        List<BundleScannedTexture> textures,
        List<BundleScannedAnimGroup> animGroups,
        List<BundleScannedVideo> videos,
        List<CharacterSkinDetail> heroCatalogDetails,
        Action<int, int, int, string> report,
        CancellationToken ct)
    {
        var keys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var t in textures) keys.Add(t.AssetKey);
        foreach (var v in videos) keys.Add(v.VideoKey);

        var groupLabels = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var g in animGroups)
        {
            if (g.InferredHeroId <= 0 || g.InferredSkinItemId <= 0) continue;
            var skin = heroCatalogDetails.FirstOrDefault(d => d.HeroId == g.InferredHeroId && d.ItemId == g.InferredSkinItemId);
            if (skin != null && !string.IsNullOrWhiteSpace(skin.Label))
            {
                groupLabels[g.GroupId] = skin.Label;
                keys.Add(skin.Label + "_PC");
                keys.Add(skin.Label + "_Walk_PC");
            }
        }

        if (keys.Count == 0) return;

        var vanillaBundles = catalog.Resolve(keys);
        if (vanillaBundles.Count == 0) return;

        var vanillaTextures = new Dictionary<string, (string RawSig, string BundlePath, int FileIdx, long PathId)>(StringComparer.OrdinalIgnoreCase);
        var vanillaVideos = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var vanillaClipSignatures = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        var neededTexNames = new HashSet<string>(textures.Select(t => t.AssetKey), StringComparer.OrdinalIgnoreCase);
        var neededVidNames = new HashSet<string>(videos.Select(v => v.VideoKey), StringComparer.OrdinalIgnoreCase);
        bool needClips = groupLabels.Count > 0;

        for (int bi = 0; bi < vanillaBundles.Count; bi++)
        {
            ct.ThrowIfCancellationRequested();
            string vbPath = vanillaBundles[bi];
            report(78 + (int)Math.Round(10.0 * bi / Math.Max(1, vanillaBundles.Count)), bi + 1, vanillaBundles.Count, "读取原版资源对照…");

            var mgr = new AssetsManager();
            try
            {
                var bun = mgr.LoadBundleFile(vbPath, true);
                var filesByName = new Dictionary<string, AssetsFileInstance>(StringComparer.OrdinalIgnoreCase);
                var afList = new List<(int Idx, AssetsFileInstance File)>();

                for (int i = 0; i < bun.file.BlockAndDirInfo.DirectoryInfos.Count; i++)
                {
                    string name = bun.file.GetFileName(i);
                    if (name.EndsWith(".resS", StringComparison.OrdinalIgnoreCase) || name.EndsWith(".resource", StringComparison.OrdinalIgnoreCase)) continue;
                    AssetsFileInstance? af;
                    try { af = mgr.LoadAssetsFileFromBundle(bun, i, false); }
                    catch { continue; }
                    if (af == null) continue;
                    afList.Add((i, af));
                    filesByName[Path.GetFileName(af.path)] = af;
                }

                var spriteSigs = needClips ? new Dictionary<(AssetsFileInstance, long), string>() : null;
                var texSigsForClips = needClips ? new Dictionary<(AssetsFileInstance, long), string>() : null;

                foreach (var (fi, af) in afList)
                {
                    foreach (var info in af.file.AssetInfos)
                    {
                        ct.ThrowIfCancellationRequested();
                        if (info.TypeId == 28)
                        {
                            var f = SafeGetBaseField(mgr, af, info);
                            if (f == null) continue;
                            string tName = f["m_Name"].IsDummy ? "" : f["m_Name"].AsString;
                            if (neededTexNames.Contains(tName) && !vanillaTextures.ContainsKey(tName))
                            {
                                vanillaTextures[tName] = (ComputeTextureRawSignature(af, f), vbPath, fi, info.PathId);
                            }
                            if (texSigsForClips != null)
                            {
                                texSigsForClips[(af, info.PathId)] = ComputeTextureRawSignature(af, f);
                            }
                        }
                        else if (info.TypeId == 114 && neededVidNames.Count > 0)
                        {
                            var f = SafeGetBaseField(mgr, af, info);
                            if (f == null) continue;
                            string mName = f["m_Name"].IsDummy ? "" : f["m_Name"].AsString;
                            if (neededVidNames.Contains(mName) && !vanillaVideos.ContainsKey(mName) && TryExtractCriUsmBytes(f, out var bytes))
                            {
                                vanillaVideos[mName] = ComputeSha256(bytes);
                            }
                        }
                        else if (info.TypeId == 213 && spriteSigs != null)
                        {
                            var f = SafeGetBaseField(mgr, af, info);
                            if (f != null)
                            {
                                spriteSigs[(af, info.PathId)] = ComputeSpriteSignature(af, f, filesByName, texSigsForClips!);
                            }
                        }
                    }
                }

                if (needClips && spriteSigs != null)
                {
                    foreach (var (_, af) in afList)
                    {
                        foreach (var info in af.file.AssetInfos)
                        {
                            if (info.TypeId != 74) continue;
                            var f = SafeGetBaseField(mgr, af, info);
                            if (f == null) continue;
                            string cName = f["m_Name"].IsDummy ? "" : f["m_Name"].AsString;
                            if (string.IsNullOrWhiteSpace(cName)) continue;
                            string sig = ComputeClipSignature(af, f, filesByName, spriteSigs);
                            if (!string.IsNullOrEmpty(sig))
                                vanillaClipSignatures.TryAdd(cName, sig);
                        }
                    }
                }
            }
            catch { }
            finally
            {
                mgr.UnloadAll(true);
            }
        }

        // 贴图比对
        foreach (var t in textures)
        {
            if (!vanillaTextures.TryGetValue(t.AssetKey, out var vt)) continue;
            if (!t.IsLooseImage && string.Equals(t.ContentHash, vt.RawSig, StringComparison.Ordinal))
            {
                t.IsUnchanged = true;
                t.VanillaStatus = "unchanged";
            }
            else
            {
                // 尺寸一致但压缩格式可能不同（如 BC7 vs RGBA32 或散图 PNG），做解码像素精确比对
                bool pixelEqual = TryCompareTexturePixels(t, vt.BundlePath, vt.FileIdx, vt.PathId);
                t.IsUnchanged = pixelEqual;
                t.VanillaStatus = pixelEqual ? "unchanged" : "modified";
            }
        }

        // 视频比对
        foreach (var v in videos)
        {
            if (!vanillaVideos.TryGetValue(v.VideoKey, out var vh)) continue;
            v.IsUnchanged = string.Equals(v.ContentHash, vh, StringComparison.Ordinal);
            v.VanillaStatus = v.IsUnchanged ? "unchanged" : "modified";
        }

        // 角色动作比对
        if (vanillaClipSignatures.Count > 0)
        {
            foreach (var g in animGroups)
            {
                if (!groupLabels.ContainsKey(g.GroupId)) continue;
                int unchanged = 0;
                foreach (var bundlePath in g.PhysicalBundlePaths.Distinct(StringComparer.OrdinalIgnoreCase))
                {
                    var modClipSigs = ComputeAllClipSignaturesInBundle(bundlePath, ct);
                    foreach (var clip in g.Clips)
                    {
                        if (!string.Equals(clip.PhysicalBundlePath, bundlePath, StringComparison.OrdinalIgnoreCase)) continue;
                        if (!vanillaClipSignatures.TryGetValue(clip.ActionName, out var vSig)) continue;
                        if (modClipSigs.TryGetValue(clip.ActionName, out var mSig) && string.Equals(mSig, vSig, StringComparison.Ordinal))
                        {
                            clip.IsUnchanged = true;
                            clip.VanillaStatus = "unchanged";
                            unchanged++;
                        }
                        else
                        {
                            clip.IsUnchanged = false;
                            clip.VanillaStatus = "modified";
                        }
                    }
                }
                g.UnchangedClips = unchanged;
            }
        }
    }

    private static bool CompareAudioBanksWithVanilla(
        string gameDirectory,
        List<BundleScannedAudio> audioItems,
        CancellationToken ct)
    {
        var layout = ResourceModCatalog.TryResolve(gameDirectory);
        if (layout == null) return false;

        var neededBanks = new HashSet<string>(
            audioItems.Where(a => !a.IsPatchBnk).Select(a => GameAudioIndex.BankKey(a.BankName, a.Language)),
            StringComparer.OrdinalIgnoreCase);
        if (neededBanks.Count == 0) return false;

        var addressablesDirs = ResolveAddressablesDirectories(gameDirectory, layout);
        var catalogs = LoadCatalogDatas(layout, addressablesDirs);
        if (catalogs.Count == 0) return false;

        var localBundles = IndexLocalBundles(layout.DataDirectory);
        var vanillaBankWemHashes = new Dictionary<string, (Dictionary<uint, string> ByWemId, HashSet<string> AllHashes)>(StringComparer.OrdinalIgnoreCase);
        var opened = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var data in catalogs)
        {
            foreach (var loc in data.Resources.Values.SelectMany(x => x).Where(IsSoundBankLocation).Distinct())
            {
                ct.ThrowIfCancellationRequested();
                // 快速过滤：如果 location PrimaryKey/InternalId 包含已知 bank 名才打开，或全部打开（声音库 bundle 通常只有十几个）
                foreach (var dep in ResolveDependencies(data, loc))
                {
                    var file = ResolveVanillaBundleFile(dep, addressablesDirs, localBundles);
                    if (file == null || !opened.Add(file)) continue;
                    ReadMatchingVanillaBankHashes(file, neededBanks, vanillaBankWemHashes);
                    if (vanillaBankWemHashes.Count >= neededBanks.Count) break;
                }
                if (vanillaBankWemHashes.Count >= neededBanks.Count) break;
            }
            if (vanillaBankWemHashes.Count >= neededBanks.Count) break;
        }

        if (vanillaBankWemHashes.Count == 0) return false;

        foreach (var item in audioItems)
        {
            if (item.IsPatchBnk) continue;
            string key = GameAudioIndex.BankKey(item.BankName, item.Language);
            if (!vanillaBankWemHashes.TryGetValue(key, out var vanilla)) continue;

            bool same = (vanilla.ByWemId.TryGetValue(item.WemId, out var vh) && string.Equals(vh, item.ContentHash, StringComparison.Ordinal))
                        || vanilla.AllHashes.Contains(item.ContentHash);
            item.IsUnchanged = same;
            item.VanillaStatus = same ? "unchanged" : "modified";
        }
        return true;
    }

    private static void ReadMatchingVanillaBankHashes(
        string bundlePath,
        HashSet<string> neededBanks,
        Dictionary<string, (Dictionary<uint, string> ByWemId, HashSet<string> AllHashes)> target)
    {
        var manager = new AssetsManager();
        try
        {
            var bundle = manager.LoadBundleFile(bundlePath, true);
            for (int i = 0; i < bundle.file.BlockAndDirInfo.DirectoryInfos.Count; i++)
            {
                string name = bundle.file.GetFileName(i);
                if (name.EndsWith(".resS", StringComparison.OrdinalIgnoreCase) || name.EndsWith(".resource", StringComparison.OrdinalIgnoreCase)) continue;
                var af = manager.LoadAssetsFileFromBundle(bundle, i, false);
                if (af == null) continue;
                foreach (var info in af.file.GetAssetsOfType(AssetClassID.MonoBehaviour))
                {
                    var field = SafeGetBaseField(manager, af, info);
                    if (field == null || field["RawData"].IsDummy) continue;
                    string bankName = field["m_Name"].AsString ?? "";
                    string language = field["language"].IsDummy ? SharedLanguage : (field["language"].AsString ?? SharedLanguage);
                    string key = GameAudioIndex.BankKey(bankName, language);
                    if (!neededBanks.Contains(key) || target.ContainsKey(key)) continue;

                    var rawArr = field["RawData"]["Array"];
                    byte[] rawBytes = !rawArr.IsDummy ? rawArr.AsByteArray : field["RawData"].AsByteArray;
                    var bank = WwiseBank.Parse(rawBytes);
                    var byWem = new Dictionary<uint, string>(bank.Media.Count);
                    var allHashes = new HashSet<string>(StringComparer.Ordinal);
                    foreach (var (wemId, (offset, size)) in bank.Media)
                    {
                        string h = ComputeSha256(rawBytes.AsSpan(offset, size));
                        byWem[wemId] = h;
                        allHashes.Add(h);
                    }
                    target[key] = (byWem, allHashes);
                }
            }
        }
        catch { }
        finally { manager.UnloadAll(true); }
    }

    // =========================================================================
    // 6. Helpers (Hashing, Signatures, Multi-language Analysis, Classification)
    // =========================================================================

    private static (List<string> Languages, int ConflictCount) AnalyzeAudioLanguages(List<BundleScannedAudio> audioItems)
    {
        var modified = audioItems.Where(a => !a.IsUnchanged).ToList();
        var active = modified.Count > 0 ? modified : audioItems;

        var languages = active
            .Select(a => a.Language)
            .Where(l => !string.IsNullOrWhiteSpace(l))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderBy(l => LanguagePriority(l))
            .ThenBy(l => l, StringComparer.OrdinalIgnoreCase)
            .ToList();

        int conflicts = 0;
        var grouped = active.GroupBy(a => a.ConfigId > 0 ? $"id:{a.ConfigId}" : $"ev:{a.EventName}", StringComparer.OrdinalIgnoreCase);
        foreach (var g in grouped)
        {
            var distinctLangs = g.Select(x => x.Language).Distinct(StringComparer.OrdinalIgnoreCase).Count();
            var distinctHashes = g.Select(x => x.ContentHash).Distinct(StringComparer.Ordinal).Count();
            if (distinctLangs > 1 && distinctHashes > 1)
                conflicts++;
        }

        return (languages, conflicts);
    }

    internal static int LanguagePriority(string lang)
    {
        if (string.Equals(lang, "Simplified Chinese", StringComparison.OrdinalIgnoreCase)) return 0;
        if (string.Equals(lang, "Japanese", StringComparison.OrdinalIgnoreCase)) return 1;
        if (string.Equals(lang, SharedLanguage, StringComparison.OrdinalIgnoreCase)) return 2;
        return 3;
    }

    private static void FinalizeMetadata(BundleScanSource source, BundleInheritedMetadata metadata)
    {
        string fallbackName = source.DisplayLabel;
        if (string.IsNullOrWhiteSpace(fallbackName))
        {
            fallbackName = !string.IsNullOrWhiteSpace(source.ResourceModName)
                ? source.ResourceModName
                : source.FilePaths.Count > 0
                    ? Path.GetFileNameWithoutExtension(source.FilePaths[0])
                    : "ImportedBundle";
        }
        if (string.IsNullOrWhiteSpace(metadata.Name))
            metadata.Name = fallbackName;
        if (string.IsNullOrWhiteSpace(metadata.SuggestedId))
            metadata.SuggestedId = ContentPackManager.MakeSafePackId("Bundle." + metadata.Name);
        if (string.IsNullOrWhiteSpace(metadata.Version))
            metadata.Version = "1.0.0";
        if (string.IsNullOrWhiteSpace(metadata.Description))
            metadata.Description = $"从 Bundle 资源包「{fallbackName}」解析导入。";
    }

    internal static bool TryExtractCriUsmBytes(AssetTypeValueField field, out byte[] usmBytes)
    {
        usmBytes = [];
        if (field["implementation"].IsDummy || field["movieInfo"].IsDummy || field["assetInfo"].IsDummy || field["references"].IsDummy)
            return false;
        try
        {
            var refs = field["references"].Value?.AsManagedReferencesRegistry?.references;
            if (refs == null || refs.Count == 0) return false;
            long rid = field["implementation"]["rid"].AsLong;
            var matched = refs.FirstOrDefault(r => r.rid == rid) ?? refs[0];
            if (!string.Equals(matched.type.ClassName, "CriSerializedBytesAssetImpl", StringComparison.Ordinal))
                return false;
            var dataField = matched.data["data"]["Array"];
            byte[] data = !dataField.IsDummy ? dataField.AsByteArray : matched.data["data"].AsByteArray;
            if (data is not { Length: >= 32 } || !data.AsSpan(0, 4).SequenceEqual("CRID"u8))
                return false;
            usmBytes = data;
            return true;
        }
        catch
        {
            return false;
        }
    }

    internal static uint ComputeWwiseEventHash(string eventName)
    {
        if (string.IsNullOrEmpty(eventName)) return 0u;
        uint h = 2166136261u;
        for (int i = 0; i < eventName.Length; i++)
        {
            char ch = eventName[i];
            if (ch is >= 'A' and <= 'Z') ch = (char)(ch - 'A' + 'a');
            h = unchecked(h * 16777619u) ^ (byte)(ch & 0xFF);
        }
        return h;
    }

    internal static string InferAudioChannel(string? eventName, string? category)
    {
        if ((!string.IsNullOrWhiteSpace(eventName) && eventName.StartsWith("BGM_", StringComparison.OrdinalIgnoreCase))
            || string.Equals(category, "BGM", StringComparison.OrdinalIgnoreCase))
            return "Bgm";
        if ((!string.IsNullOrWhiteSpace(eventName) && eventName.StartsWith("Voice_", StringComparison.OrdinalIgnoreCase))
            || string.Equals(category, "Voice", StringComparison.OrdinalIgnoreCase))
            return "Voice";
        return "Sfx";
    }

    private static string ComputeTextureRawSignature(AssetsFileInstance af, AssetTypeValueField field)
    {
        try
        {
            var tf = TextureFile.ReadTextureFile(field);
            var raw = tf.FillPictureData(af) ?? [];
            using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            Span<byte> hdr = stackalloc byte[12];
            BinaryPrimitives.WriteInt32LittleEndian(hdr[..4], tf.m_Width);
            BinaryPrimitives.WriteInt32LittleEndian(hdr[4..8], tf.m_Height);
            BinaryPrimitives.WriteInt32LittleEndian(hdr[8..12], tf.m_TextureFormat);
            sha.AppendData(hdr);
            sha.AppendData(raw);
            return Convert.ToHexString(sha.GetCurrentHash());
        }
        catch
        {
            return "";
        }
    }

    private static bool TryCompareTexturePixels(BundleScannedTexture modTex, string vanillaBundlePath, int vanillaFileIdx, long vanillaPathId)
    {
        try
        {
            byte[] modPixels;
            int mw, mh;
            if (modTex.IsLooseImage && !string.IsNullOrWhiteSpace(modTex.LooseImagePath))
            {
                (mw, mh, modPixels) = DecodeLooseImageBottomUpBgra(modTex.LooseImagePath);
            }
            else
            {
                using var res = new CharacterUnityResources();
                res.Load([modTex.PhysicalBundlePath]);
                var obj = res.Objects.FirstOrDefault(x => x.Info.TypeId == 28 && x.Info.PathId == modTex.PathId);
                if (obj == null) return false;
                var dec = res.Texture(obj);
                mw = dec.Width; mh = dec.Height; modPixels = dec.Pixels;
            }

            using var vRes = new CharacterUnityResources();
            vRes.Load([vanillaBundlePath]);
            var vObj = vRes.Objects.FirstOrDefault(x => x.Info.TypeId == 28 && x.Info.PathId == vanillaPathId);
            if (vObj == null) return false;
            var vDec = vRes.Texture(vObj);
            if (vDec.Width != mw || vDec.Height != mh || vDec.Pixels.Length != modPixels.Length)
                return false;
            return modPixels.AsSpan().SequenceEqual(vDec.Pixels);
        }
        catch
        {
            return false;
        }
    }

    private static (int Width, int Height, string Sha256) ProbeLooseImage(string path)
    {
        using var fs = File.OpenRead(path);
        var decoder = System.Windows.Media.Imaging.BitmapDecoder.Create(
            fs,
            System.Windows.Media.Imaging.BitmapCreateOptions.DelayCreation,
            System.Windows.Media.Imaging.BitmapCacheOption.None);
        var frame = decoder.Frames[0];
        fs.Position = 0;
        var hash = Convert.ToHexString(SHA256.HashData(fs));
        return (frame.PixelWidth, frame.PixelHeight, hash);
    }

    private static (int Width, int Height, byte[] BottomUpBgra) DecodeLooseImageBottomUpBgra(string path)
    {
        using var fs = File.OpenRead(path);
        var decoder = System.Windows.Media.Imaging.BitmapDecoder.Create(
            fs,
            System.Windows.Media.Imaging.BitmapCreateOptions.PreservePixelFormat,
            System.Windows.Media.Imaging.BitmapCacheOption.OnLoad);
        var converted = new System.Windows.Media.Imaging.FormatConvertedBitmap(
            decoder.Frames[0],
            System.Windows.Media.PixelFormats.Bgra32,
            null,
            0);
        int w = converted.PixelWidth, h = converted.PixelHeight, stride = w * 4;
        var topDown = new byte[h * stride];
        converted.CopyPixels(topDown, stride, 0);
        var bottomUp = new byte[topDown.Length];
        for (int y = 0; y < h; y++)
            Buffer.BlockCopy(topDown, y * stride, bottomUp, (h - 1 - y) * stride, stride);
        return (w, h, bottomUp);
    }

    private static string ComputeSpriteSignature(
        AssetsFileInstance af,
        AssetTypeValueField s,
        Dictionary<string, AssetsFileInstance> filesByName,
        Dictionary<(AssetsFileInstance, long), string> texSigs)
    {
        var sb = new StringBuilder();
        sb.Append(s["m_Name"].IsDummy ? "" : s["m_Name"].AsString).Append('|');
        if (!s["m_Rect"].IsDummy)
        {
            sb.Append(s["m_Rect"]["x"].AsFloat.ToString("R")).Append(',')
              .Append(s["m_Rect"]["y"].AsFloat.ToString("R")).Append(',')
              .Append(s["m_Rect"]["width"].AsFloat.ToString("R")).Append(',')
              .Append(s["m_Rect"]["height"].AsFloat.ToString("R")).Append('|');
        }
        var texPtr = s["m_RD"]["texture"];
        if (!texPtr.IsDummy)
        {
            int fid = texPtr["m_FileID"].AsInt;
            long pid = texPtr["m_PathID"].AsLong;
            AssetsFileInstance target = af;
            if (fid > 0 && fid <= af.file.Metadata.Externals.Count)
            {
                string extName = Path.GetFileName(af.file.Metadata.Externals[fid - 1].PathName.Replace('\\', '/'));
                filesByName.TryGetValue(extName, out target!);
            }
            if (target != null && texSigs.TryGetValue((target, pid), out var tSig))
                sb.Append(tSig);
        }
        return ComputeSha256(Encoding.UTF8.GetBytes(sb.ToString()));
    }

    private static string ComputeClipSignature(
        AssetsFileInstance af,
        AssetTypeValueField c,
        Dictionary<string, AssetsFileInstance> filesByName,
        Dictionary<(AssetsFileInstance, long), string> spriteSigs)
    {
        var arr = c["m_ClipBindingConstant"]["pptrCurveMapping"]["Array"];
        if (arr.IsDummy || arr.Children.Count == 0) return "";
        float sampleRate = c["m_SampleRate"].IsDummy ? 30f : c["m_SampleRate"].AsFloat;
        var (activeIndices, estimatedFps, _, _, _) = AnalyzeAnimationClipFrames(c, arr.Children.Count, sampleRate);
        var sb = new StringBuilder();
        sb.Append(c["m_Name"].AsString).Append('|');
        sb.Append(estimatedFps.ToString("R")).Append('|');
        sb.Append(c["m_MuscleClip"]["m_LoopTime"].AsBool ? '1' : '0').Append('|');
        foreach (int idx in activeIndices)
        {
            if (idx < 0 || idx >= arr.Children.Count) return "";
            var ptr = arr.Children[idx];
            int fid = ptr["m_FileID"].AsInt;
            long pid = ptr["m_PathID"].AsLong;
            AssetsFileInstance target = af;
            if (fid > 0 && fid <= af.file.Metadata.Externals.Count)
            {
                string extName = Path.GetFileName(af.file.Metadata.Externals[fid - 1].PathName.Replace('\\', '/'));
                filesByName.TryGetValue(extName, out target!);
            }
            if (target == null || !spriteSigs.TryGetValue((target, pid), out var sSig)) return "";
            sb.Append(sSig).Append(';');
        }
        return ComputeSha256(Encoding.UTF8.GetBytes(sb.ToString()));
    }

    internal static (List<int> ActiveIndices, float EstimatedFps, bool HasNonUniformTiming, float MaxHoldGapSec, int FilteredUnusedCount)
        AnalyzeAnimationClipFrames(AssetTypeValueField clipField, int pptrCount, float sampleRate)
    {
        float fallbackFps = sampleRate > 0f && float.IsFinite(sampleRate) ? sampleRate : 30f;
        if (pptrCount <= 0)
            return ([], fallbackFps, false, 0f, 0);

        float stopTime = !clipField["m_MuscleClip"].IsDummy && !clipField["m_MuscleClip"]["m_StopTime"].IsDummy
            ? clipField["m_MuscleClip"]["m_StopTime"].AsFloat
            : 0f;

        var bindingsField = clipField["m_ClipBindingConstant"]["genericBindings"]["Array"];
        int? targetCurveIndex = ResolveSpritePPtrCurveIndex(bindingsField);
        var keyframes = new List<(float Time, int Index)>();

        if (targetCurveIndex is int curveIdx)
        {
            var clipData = clipField["m_MuscleClip"]["m_Clip"]["data"];
            var streamedField = clipData["m_StreamedClip"]["data"]["Array"];
            if (!streamedField.IsDummy && streamedField.Children.Count > 0)
            {
                var words = new uint[streamedField.Children.Count];
                for (int i = 0; i < words.Length; i++)
                {
                    var child = streamedField.Children[i];
                    words[i] = child.Value?.ValueType == AssetValueType.Int32
                        ? unchecked((uint)child.AsInt)
                        : child.AsUInt;
                }
                keyframes = DecodeStreamedSpritePPtrKeyframes(words, curveIdx, pptrCount);
            }

            // 兜底：部分动画可能存储在 m_DenseClip 或 m_ConstantClip 中（仅在单一绑定时安全读取）
            if (keyframes.Count == 0 && bindingsField.Children.Count == 1)
            {
                var dense = clipData["m_DenseClip"];
                int denseCurveCount = dense["m_CurveCount"].IsDummy ? 0 : dense["m_CurveCount"].AsInt;
                int denseFrameCount = dense["m_FrameCount"].IsDummy ? 0 : dense["m_FrameCount"].AsInt;
                float denseRate = dense["m_SampleRate"].IsDummy ? fallbackFps : dense["m_SampleRate"].AsFloat;
                var denseSamples = dense["m_SampleArray"]["Array"];
                if (denseCurveCount == 1 && denseFrameCount > 0 && !denseSamples.IsDummy && denseSamples.Children.Count >= denseFrameCount && denseRate > 0f)
                {
                    for (int i = 0; i < denseFrameCount; i++)
                    {
                        float val = denseSamples.Children[i].AsFloat;
                        int idx = (int)MathF.Round(val);
                        if (MathF.Abs(val - idx) <= 1e-3f && idx >= 0 && idx < pptrCount)
                            keyframes.Add((i / denseRate, idx));
                    }
                }
                else
                {
                    var constSamples = clipData["m_ConstantClip"]["data"]["Array"];
                    if (!constSamples.IsDummy && constSamples.Children.Count == 1)
                    {
                        float val = constSamples.Children[0].AsFloat;
                        int idx = (int)MathF.Round(val);
                        if (MathF.Abs(val - idx) <= 1e-3f && idx >= 0 && idx < pptrCount)
                            keyframes.Add((0f, idx));
                    }
                }
            }
        }

        if (keyframes.Count == 0)
        {
            var all = new List<int>(pptrCount);
            for (int i = 0; i < pptrCount; i++) all.Add(i);
            return (all, fallbackFps, false, 0f, 0);
        }

        var activeIndices = keyframes.Select(k => k.Index).ToList();
        var usedUnique = activeIndices.ToHashSet();
        int filteredUnused = Math.Max(0, pptrCount - usedUnique.Count);
        float fps = EstimateClipPlaybackFps(keyframes, fallbackFps, stopTime, out bool nonUniform, out float maxHoldGapSec);
        return (activeIndices, fps, nonUniform, maxHoldGapSec, filteredUnused);
    }

    private static int? ResolveSpritePPtrCurveIndex(AssetTypeValueField bindingsArray)
    {
        if (bindingsArray.IsDummy || bindingsArray.Children.Count == 0)
            return null;

        var bindings = bindingsArray.Children;
        if (bindings.Count == 1)
        {
            var b = bindings[0];
            bool isPPtr = !b["isPPtrCurve"].IsDummy && b["isPPtrCurve"].AsInt != 0;
            int typeId = b["typeID"].IsDummy ? 0 : b["typeID"].AsInt;
            return isPPtr && typeId == 212 ? 0 : null;
        }

        // 多曲线情况下仅当全部绑定均为 PPtr 且唯一指向 SpriteRenderer(212) 时才可无歧义确定 curveIndex
        int? match = null;
        for (int i = 0; i < bindings.Count; i++)
        {
            var b = bindings[i];
            bool isPPtr = !b["isPPtrCurve"].IsDummy && b["isPPtrCurve"].AsInt != 0;
            if (!isPPtr) return null;
            int typeId = b["typeID"].IsDummy ? 0 : b["typeID"].AsInt;
            if (typeId == 212)
            {
                if (match.HasValue) return null;
                match = i;
            }
        }
        return match;
    }

    internal static List<(float Time, int Index)> DecodeStreamedSpritePPtrKeyframes(
        ReadOnlySpan<uint> words,
        int targetCurveIndex,
        int pptrCount)
    {
        var raw = new List<(float Time, int Seq, int Index)>();
        int pos = 0;
        int seq = 0;
        while (pos + 2 <= words.Length)
        {
            float t = BitConverter.UInt32BitsToSingle(words[pos]);
            uint numCurves = words[pos + 1];
            pos += 2;
            if (numCurves > 100_000 || pos + numCurves * 5L > words.Length)
                break;

            for (uint c = 0; c < numCurves; c++)
            {
                uint curveIdx = words[pos];
                float val = BitConverter.UInt32BitsToSingle(words[pos + 4]);
                pos += 5;
                if (curveIdx != (uint)targetCurveIndex) continue;
                if (float.IsNaN(t) || float.IsPositiveInfinity(t) || t > 1e20f) continue;

                int idx = (int)MathF.Round(val);
                if (!float.IsFinite(val) || MathF.Abs(val - idx) > 1e-3f || idx < 0 || idx >= pptrCount)
                    continue;

                // Unity 在 m_StreamedClip 头部常写入 -FLT_MAX 哨兵帧表示 t=0 的初值
                float clampedTime = t < 0f ? 0f : t;
                raw.Add((clampedTime, seq++, idx));
            }
        }

        if (raw.Count == 0) return [];

        // 同一时刻（如多个负哨兵帧归零到 t=0）仅保留最后一条关键帧
        var dedup = new List<(float Time, int Index)>(raw.Count);
        foreach (var item in raw.OrderBy(r => r.Time).ThenBy(r => r.Seq))
        {
            if (dedup.Count > 0 && MathF.Abs(dedup[^1].Time - item.Time) <= 1e-5f)
                dedup[^1] = (item.Time, item.Index);
            else
                dedup.Add((item.Time, item.Index));
        }
        return dedup;
    }

    internal static float EstimateClipPlaybackFps(
        IReadOnlyList<(float Time, int Index)> keyframes,
        float fallbackFps,
        float stopTime,
        out bool hasNonUniformTiming,
        out float maxHoldGapSec)
    {
        hasNonUniformTiming = false;
        maxHoldGapSec = 0f;
        float safeFallback = fallbackFps > 0f && float.IsFinite(fallbackFps) ? fallbackFps : 30f;
        if (keyframes.Count < 2) return safeFallback;

        var dts = new List<float>(keyframes.Count - 1);
        for (int i = 0; i < keyframes.Count - 1; i++)
        {
            float dt = keyframes[i + 1].Time - keyframes[i].Time;
            if (dt > 1e-4f && float.IsFinite(dt))
                dts.Add(dt);
        }
        if (dts.Count == 0) return safeFallback;

        dts.Sort();
        float minDt = dts[0];
        float maxDt = dts[^1];
        float medianDt = dts[dts.Count / 2];
        maxHoldGapSec = maxDt;

        bool isUniform = maxDt <= medianDt * 1.15f && minDt >= medianDt * 0.85f;
        if (isUniform)
        {
            float rawFps = 1f / medianDt;
            float roundedInt = MathF.Round(rawFps);
            float snapped = MathF.Abs(rawFps - roundedInt) <= 0.15f ? roundedInt : MathF.Round(rawFps * 100f) / 100f;
            return Math.Clamp(snapped, 1f, 240f);
        }

        hasNonUniformTiming = true;
        // 若存在长停顿帧（如等待视频演出的 2.4s 静止帧），保持主体帧率避免整段动作被拖成慢动作
        if (maxDt >= 0.25f || maxDt > medianDt * 2.5f)
        {
            float baseFps = 1f / medianDt;
            float roundedInt = MathF.Round(baseFps);
            float snapped = MathF.Abs(baseFps - roundedInt) <= 0.15f ? roundedInt : MathF.Round(baseFps * 100f) / 100f;
            return Math.Clamp(snapped, 1f, 240f);
        }

        // 轻度变速（例如 50fps 与 30fps 混排），按总时长换算使整体播放时长与原动作一致
        if (stopTime > 0.01f && float.IsFinite(stopTime))
        {
            return Math.Clamp(MathF.Round((keyframes.Count / stopTime) * 100f) / 100f, 1f, 240f);
        }

        float medianFps = 1f / medianDt;
        return Math.Clamp(MathF.Round(medianFps * 100f) / 100f, 1f, 240f);
    }

    private static Dictionary<string, string> ComputeAllClipSignaturesInBundle(string bundlePath, CancellationToken ct)
    {
        var result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var mgr = new AssetsManager();
        try
        {
            var bun = mgr.LoadBundleFile(bundlePath, true);
            var filesByName = new Dictionary<string, AssetsFileInstance>(StringComparer.OrdinalIgnoreCase);
            var afList = new List<AssetsFileInstance>();
            for (int i = 0; i < bun.file.BlockAndDirInfo.DirectoryInfos.Count; i++)
            {
                string name = bun.file.GetFileName(i);
                if (name.EndsWith(".resS", StringComparison.OrdinalIgnoreCase) || name.EndsWith(".resource", StringComparison.OrdinalIgnoreCase)) continue;
                var af = mgr.LoadAssetsFileFromBundle(bun, i, false);
                if (af == null) continue;
                afList.Add(af);
                filesByName[Path.GetFileName(af.path)] = af;
            }
            var texSigs = new Dictionary<(AssetsFileInstance, long), string>();
            var spriteSigs = new Dictionary<(AssetsFileInstance, long), string>();
            foreach (var af in afList)
            {
                foreach (var info in af.file.AssetInfos)
                {
                    ct.ThrowIfCancellationRequested();
                    if (info.TypeId == 28)
                    {
                        var f = SafeGetBaseField(mgr, af, info);
                        if (f != null) texSigs[(af, info.PathId)] = ComputeTextureRawSignature(af, f);
                    }
                }
            }
            foreach (var af in afList)
            {
                foreach (var info in af.file.AssetInfos)
                {
                    ct.ThrowIfCancellationRequested();
                    if (info.TypeId == 213)
                    {
                        var f = SafeGetBaseField(mgr, af, info);
                        if (f != null) spriteSigs[(af, info.PathId)] = ComputeSpriteSignature(af, f, filesByName, texSigs);
                    }
                }
            }
            foreach (var af in afList)
            {
                foreach (var info in af.file.AssetInfos)
                {
                    ct.ThrowIfCancellationRequested();
                    if (info.TypeId != 74) continue;
                    var f = SafeGetBaseField(mgr, af, info);
                    if (f == null) continue;
                    string cName = f["m_Name"].IsDummy ? "" : f["m_Name"].AsString;
                    string sig = ComputeClipSignature(af, f, filesByName, spriteSigs);
                    if (!string.IsNullOrWhiteSpace(cName) && !string.IsNullOrEmpty(sig))
                        result.TryAdd(cName, sig);
                }
            }
        }
        catch { }
        finally { mgr.UnloadAll(true); }
        return result;
    }

    internal static List<string> ResolveAddressablesDirectories(string gameDirectory, ResourceModGameLayout layout)
    {
        var candidates = new List<string>
        {
            Path.Combine(layout.DataDirectory, "com.unity.addressables"),
            Path.Combine(layout.DataDirectory, "StreamingAssets", "aa"),
            Path.Combine(gameDirectory, "com.unity.addressables")
        };
        string? lowRoot = AccountProfileService.LocalLowRoot();
        if (!string.IsNullOrWhiteSpace(lowRoot))
        {
            candidates.Add(Path.Combine(lowRoot, layout.Company, layout.Product, "com.unity.addressables"));
        }
        return candidates
            .Where(Directory.Exists)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    private static List<ContentCatalogData> LoadCatalogDatas(ResourceModGameLayout layout, IReadOnlyList<string> addressablesDirs)
    {
        var paths = new List<string>();
        void AddJsons(string dir)
        {
            if (!Directory.Exists(dir)) return;
            paths.AddRange(Directory.EnumerateFiles(dir, "catalog*.json", SearchOption.TopDirectoryOnly)
                .OrderByDescending(File.GetLastWriteTimeUtc));
        }
        foreach (var dir in addressablesDirs)
            AddJsons(dir);

        var result = new List<ContentCatalogData>();
        foreach (var p in paths.Distinct(StringComparer.OrdinalIgnoreCase))
        {
            try { result.Add(ResourceModCatalog.LoadJson(p)); } catch { }
        }
        try
        {
            if (ResourceModCatalog.TryLoadBundle(layout.CatalogBundlePath) is { } b) result.Add(b);
        }
        catch { }
        return result;
    }

    private static Dictionary<string, string> IndexLocalBundles(string dataDirectory)
    {
        var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var root in new[] { Path.Combine(dataDirectory, "StreamingAssets", "aa"), Path.Combine(dataDirectory, "com.unity.addressables") })
        {
            if (!Directory.Exists(root)) continue;
            foreach (var file in Directory.EnumerateFiles(root, "*.bundle", SearchOption.AllDirectories))
                map.TryAdd(Path.GetFileName(file), file);
        }
        return map;
    }

    private static bool IsSoundBankLocation(ResourceLocation loc) =>
        string.Equals(loc.Type?.ClassName, SoundBankAssetType, StringComparison.Ordinal);

    private static IEnumerable<ResourceLocation> ResolveDependencies(ContentCatalogData data, ResourceLocation loc)
    {
        if (loc.Dependencies is { Count: > 0 } direct) return direct;
        if (loc.DependencyKey != null && data.Resources.TryGetValue(loc.DependencyKey, out var list)) return list;
        return [];
    }

    private static string? ResolveVanillaBundleFile(ResourceLocation loc, IReadOnlyList<string> addressablesDirs, Dictionary<string, string> localBundles)
    {
        if (loc.ProviderId != ResourceModCatalog.AssetBundleProviderId) return null;
        if (loc.Data is WrappedSerializedObject { Object: AssetBundleRequestOptions opt }
            && !string.IsNullOrEmpty(opt.BundleName) && !string.IsNullOrEmpty(opt.Hash))
        {
            foreach (var dir in addressablesDirs)
            {
                var cached = Path.Combine(dir, "AssetBundles", opt.BundleName, opt.Hash, "__data");
                if (File.Exists(cached)) return cached;
            }
        }
        var internalId = loc.InternalId ?? "";
        if (internalId.Length == 0 || Path.IsPathRooted(internalId)) return null;
        var name = internalId[(internalId.LastIndexOfAny(['\\', '/']) + 1)..];
        return localBundles.TryGetValue(name, out var local) ? local : null;
    }

    private static AssetTypeValueField? SafeGetBaseField(AssetsManager manager, AssetsFileInstance af, AssetFileInfo info)
    {
        try { return manager.GetBaseField(af, info); }
        catch { return null; }
    }

    private static bool IsKnownAnimationAuxMono(AssetTypeValueField s, string name)
    {
        bool Has(params string[] fields) => fields.All(f => !s[f].IsDummy);
        return (Has("sprites", "textures") && SafeAnimNameRegex.IsMatch(name))
            || (Has("m_Tracks", "m_DurationMode", "m_MarkerTrack") && HeroTimelineRegex.IsMatch(name))
            || (Has("m_Clips", "m_Markers", "m_Parent", "m_Children") && Regex.IsMatch(name, @"^(Animation Track|Hit Track|Dodge Track|Wwise Audio Track)( \(\d+\))?$"))
            || (name == "AnimationPlayableAsset" && Has("m_Clip", "m_ApplyFootIK", "m_Loop"))
            || (Regex.IsMatch(name, @"^(HHShake|LHShake)$") && Has("_noiseSettings", "_amplitudeGain", "_frequencyGain"))
            || (name == "HurtNoise" && Has("PositionNoise", "OrientationNoise"))
            || (Regex.IsMatch(name, @"^(HeavyHurtCurve|LightHurtCurve)$") && Has("_xCurve", "_yCurve", "_zCurve"))
            || (Regex.IsMatch(name, @"^(HitClip|DodgeClip|WwiseAudioClip)(\(Clone\))*$") && Has("template"));
    }

    private static (string Category, string Reason) DescribeUnsupportedAssetType(int typeId) => typeId switch
    {
        1 or 4 or 224 => ("预制体 / 节点 (Prefab)", "Content Patcher 不支持替换 3D/2D 预制体节点结构。"),
        21 => ("材质 (Material)", "Content Patcher 不支持替换 Unity 材质资产。"),
        43 => ("模型网格 (Mesh)", "Content Patcher 不支持替换 3D 网格。"),
        48 => ("着色器 (Shader)", "Content Patcher 不支持替换着色器。"),
        49 => ("文本 / 二进制资产 (TextAsset)", "常见于 FGUI 布局或配表二进制，当前未纳入自动转换。"),
        83 => ("Unity AudioClip", "游戏音频走 Wwise 通道，独立 Unity AudioClip 无法映射事件。"),
        128 => ("字体 (Font)", "如需替换字体请使用「自定义 → 字体」功能。"),
        687078895 => ("SpriteAtlas 图集资产", "独立 SpriteAtlas 资产暂不支持直接解包。"),
        _ => ($"其它 Unity 资产 (TypeId {typeId})", "Content Patcher 暂不支持该 Unity 资产类型。")
    };

    private static bool LooksLikeUnityFsFile(string path)
    {
        try
        {
            using var fs = File.OpenRead(path);
            if (fs.Length < 16) return false;
            Span<byte> head = stackalloc byte[8];
            fs.ReadExactly(head);
            return head.SequenceEqual("UnityFS\0"u8);
        }
        catch { return false; }
    }

    private static bool IsSystemJunk(string relPath)
    {
        string name = Path.GetFileName(relPath);
        return relPath.StartsWith("__MACOSX/", StringComparison.OrdinalIgnoreCase)
            || relPath.Contains("/__MACOSX/", StringComparison.OrdinalIgnoreCase)
            || name.Equals(".DS_Store", StringComparison.OrdinalIgnoreCase)
            || name.Equals("Thumbs.db", StringComparison.OrdinalIgnoreCase)
            || name.StartsWith("._", StringComparison.Ordinal);
    }

    private static bool TryGetPropStr(JsonElement el, string name, out string value)
    {
        value = "";
        foreach (var prop in el.EnumerateObject())
        {
            if (string.Equals(prop.Name, name, StringComparison.OrdinalIgnoreCase) && prop.Value.ValueKind == JsonValueKind.String)
            {
                value = prop.Value.GetString()?.Trim() ?? "";
                return value.Length > 0;
            }
        }
        return false;
    }

    internal static bool IsDefaultLoopingAction(string actionName)
    {
        return actionName.StartsWith("Fight-idle", StringComparison.OrdinalIgnoreCase)
            || actionName.Equals("Idle", StringComparison.OrdinalIgnoreCase)
            || actionName.Equals("Walk", StringComparison.OrdinalIgnoreCase)
            || actionName.Equals("Walk-back", StringComparison.OrdinalIgnoreCase)
            || actionName.StartsWith("Idle", StringComparison.OrdinalIgnoreCase)
            || actionName.StartsWith("Walk", StringComparison.OrdinalIgnoreCase);
    }

    internal static string ComputeSha256(ReadOnlySpan<byte> data) =>
        Convert.ToHexString(SHA256.HashData(data));
}
