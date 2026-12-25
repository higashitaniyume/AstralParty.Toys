#nullable enable
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Text.Unicode;
using AstralParty.Toys.Services.Common;

namespace AstralParty.Toys.Services.Skins.ContentPatcher;

/// <summary>
/// 管理 &lt;游戏目录&gt;\AstralParty_ModLoader\content-packs\* 下的 ContentPatcher 内容包，
/// 以及 mods\ContentPatcherMod\config.json 的启停、选项、导入导出和旧版资产迁移。
/// </summary>
public sealed partial class ContentPackManager
{
    public const string ModId = "ContentPatcherMod";
    public const string PacksFolderName = "content-packs";

    private static readonly Regex SafeIdRegex = new("^[A-Za-z0-9._-]{1,120}$", RegexOptions.Compiled);
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNameCaseInsensitive = true,
        // 配置与内容包里的中文名/注释保持可读，避免被写成 \uXXXX 转义。
        Encoder = JavaScriptEncoder.Create(UnicodeRanges.All)
    };

    private readonly string _appDirectory;
    private readonly SkinManager _legacySkinManager;
    private readonly CharacterSkinManager _legacyCharacterManager;
    private readonly AudioSkinSchemeManager _legacyAudioManager;
    private readonly ILogger<ContentPackManager> _logger;
    private readonly GameProtocolContext? _protocol;
    private readonly string _gameDataDir;

    public ContentPackManager(
        string appDirectory,
        SkinManager legacySkinManager,
        CharacterSkinManager legacyCharacterManager,
        AudioSkinSchemeManager legacyAudioManager,
        ILogger<ContentPackManager>? logger = null)
    {
        _appDirectory = appDirectory;
        _legacySkinManager = legacySkinManager;
        _legacyCharacterManager = legacyCharacterManager;
        _legacyAudioManager = legacyAudioManager;
        _logger = logger ?? ToysLog.CreateLogger<ContentPackManager>();
        _gameDataDir = Path.Combine(appDirectory, "GameData");
        var protoDir = Path.Combine(appDirectory, "Protocol");
        if (Directory.Exists(protoDir) && Directory.Exists(_gameDataDir))
        {
            try { _protocol = new GameProtocolContext(protoDir); }
            catch (Exception ex) { _logger.LogDebug(ex, "初始化 GameProtocolContext 失败"); }
        }
    }

    public static string PacksRoot(string gameDirectory) =>
        Path.Combine(ModConfigLocator.LoaderDirectory(gameDirectory), PacksFolderName);

    public ContentPackBundleScanner CreateBundleScanner() =>
        new(_gameDataDir, _protocol, _legacyAudioManager);

    public ContentPackBundleImporter CreateBundleImporter() =>
        new(this);

    public static string PackDirectory(string gameDirectory, string packFolderOrId) =>
        Path.Combine(PacksRoot(gameDirectory), SanitizeFolderName(packFolderOrId));

    public static string SanitizeFolderName(string name)
    {
        if (string.IsNullOrWhiteSpace(name))
            throw new ArgumentException("内容包名称不能为空");
        var trimmed = name.Trim();
        if (trimmed is "." or ".." || trimmed.Contains('/') || trimmed.Contains('\\') || trimmed.Contains(':'))
            throw new ArgumentException("非法的内容包目录名: " + name);
        foreach (char c in Path.GetInvalidFileNameChars())
            if (trimmed.Contains(c))
                throw new ArgumentException("内容包目录名包含非法字符: " + name);
        return trimmed;
    }

    public static void ValidatePackId(string id)
    {
        if (string.IsNullOrWhiteSpace(id) || !SafeIdRegex.IsMatch(id) || id is "." or ".." || id.Contains(".."))
            throw new ArgumentException("内容包 Id 只能包含字母、数字、点、下划线和短横线（1-120字符）");
    }

    public static string NormalizeRelativePath(string relative)
    {
        if (string.IsNullOrWhiteSpace(relative))
            throw new ArgumentException("相对路径不能为空");
        var trimmed = relative.Trim();
        if (trimmed.Contains(':') || trimmed.StartsWith('/') || trimmed.StartsWith('\\'))
            throw new ArgumentException("不允许绝对路径或盘符: " + relative);
        var parts = trimmed.Replace('\\', '/').Split('/');
        var clean = new List<string>(parts.Length);
        foreach (var part in parts)
        {
            if (string.IsNullOrEmpty(part) || part == ".") continue;
            if (part == "..") throw new ArgumentException("不允许包含 .. 越界路径");
            clean.Add(part);
        }
        if (clean.Count == 0) throw new ArgumentException("无效相对路径");
        return string.Join('/', clean);
    }

    public string ResolveSafePackFilePath(string packDir, string relativePath)
    {
        string fullRoot = Path.GetFullPath(packDir).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
        string norm = NormalizeRelativePath(relativePath);
        string full = Path.GetFullPath(Path.Combine(packDir, norm.Replace('/', Path.DirectorySeparatorChar)));
        if (!full.StartsWith(fullRoot, StringComparison.OrdinalIgnoreCase))
            throw new UnauthorizedAccessException("路径越界: " + relativePath);
        return full;
    }

    // ------------------------------------------------------------------ Config

    public ContentPatcherModSettings GetModSettings(string gameDirectory)
    {
        var s = new ContentPatcherModSettings();
        if (string.IsNullOrWhiteSpace(gameDirectory)) return s;

        string enabledDir = Path.Combine(ModConfigLocator.ModsDirectory(gameDirectory), ModId);
        string disabledDir = Path.Combine(ModConfigLocator.DisabledModsDirectory(gameDirectory), ModId);
        bool inMods = Directory.Exists(enabledDir) && File.Exists(Path.Combine(enabledDir, ModId + ".dll"));
        bool inDisabled = Directory.Exists(disabledDir) && File.Exists(Path.Combine(disabledDir, ModId + ".dll"));
        s.ModInstalled = inMods || inDisabled;
        s.ModEnabledInLoader = inMods;

        string cfgPath = ModConfigLocator.ResolveForRead(gameDirectory, ModId);
        if (!File.Exists(cfgPath)) return s;

        try
        {
            var root = JsonNode.Parse(File.ReadAllText(cfgPath)) as JsonObject;
            if (root == null) return s;
            if (root["Enabled"] is JsonValue en && en.TryGetValue<bool>(out var bEn)) s.Enabled = bEn;
            if (root["FixCharacterFlicker"] is JsonValue fx && fx.TryGetValue<bool>(out var bFx)) s.FixCharacterFlicker = bFx;
            if (root["EnableUsmCardVideos"] is JsonValue usm && usm.TryGetValue<bool>(out var bUsm)) s.EnableUsmCardVideos = bUsm;
            if (root["DebugLogging"] is JsonValue dbg && dbg.TryGetValue<bool>(out var bDbg)) s.DebugLogging = bDbg;
            if (root["DisabledPacks"] is JsonArray arr)
            {
                foreach (var n in arr)
                {
                    var str = n?.ToString();
                    if (!string.IsNullOrWhiteSpace(str)) s.DisabledPacks.Add(str);
                }
            }
            if (root["PackOptions"] is JsonObject opts)
            {
                foreach (var kv in opts)
                {
                    if (kv.Value is not JsonObject inner) continue;
                    var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                    foreach (var ikv in inner)
                        if (ikv.Value != null) dict[ikv.Key] = ikv.Value.ToString();
                    s.PackOptions[kv.Key] = dict;
                }
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "读取 ContentPatcherMod 配置失败");
        }
        return s;
    }

    public ContentPatcherModSettings SaveModSettings(string gameDirectory, ContentPatcherModSettings settings)
    {
        string cfgPath = ModConfigLocator.ResolveForRead(gameDirectory, ModId);
        JsonObject root = new();
        JsonNode? preservedComments = null;

        if (File.Exists(cfgPath))
        {
            try
            {
                root = JsonNode.Parse(File.ReadAllText(cfgPath)) as JsonObject ?? new JsonObject();
                preservedComments = root["_comments"]?.DeepClone();
                root.Remove("_comments");
            }
            catch { root = new JsonObject(); }
        }

        root["Enabled"] = settings.Enabled;
        root["FixCharacterFlicker"] = settings.FixCharacterFlicker;
        root["EnableUsmCardVideos"] = settings.EnableUsmCardVideos;
        root["DebugLogging"] = settings.DebugLogging;

        var disArr = new JsonArray();
        foreach (var id in settings.DisabledPacks.Where(x => !string.IsNullOrWhiteSpace(x)).Distinct(StringComparer.OrdinalIgnoreCase))
            disArr.Add(id);
        root["DisabledPacks"] = disArr;

        var optsObj = new JsonObject();
        foreach (var kv in settings.PackOptions)
        {
            var inner = new JsonObject();
            foreach (var ikv in kv.Value)
                inner[ikv.Key] = ikv.Value;
            optsObj[kv.Key] = inner;
        }
        root["PackOptions"] = optsObj;
        if (preservedComments != null) root["_comments"] = preservedComments;

        ModConfigLocator.WriteText(gameDirectory, ModId, root.ToJsonString(JsonOptions));
        return GetModSettings(gameDirectory);
    }

    // ------------------------------------------------------------------ Packs CRUD

    public List<ContentPackSummary> ListPacks(string gameDirectory)
    {
        var result = new List<ContentPackSummary>();
        if (string.IsNullOrWhiteSpace(gameDirectory)) return result;

        string packsDir = PacksRoot(gameDirectory);
        if (!Directory.Exists(packsDir)) return result;

        var settings = GetModSettings(gameDirectory);
        var disabled = new HashSet<string>(settings.DisabledPacks, StringComparer.OrdinalIgnoreCase);

        foreach (string dir in Directory.GetDirectories(packsDir).OrderBy(Path.GetFileName, StringComparer.OrdinalIgnoreCase))
        {
            string folderName = Path.GetFileName(dir);
            if (string.IsNullOrEmpty(folderName) || folderName.StartsWith('.')) continue;

            string mPath = Path.Combine(dir, "manifest.json");
            string cPath = Path.Combine(dir, "content.json");
            if (!File.Exists(mPath) || !File.Exists(cPath)) continue;

            var summary = new ContentPackSummary { FolderName = folderName };
            try
            {
                var manifest = JsonSerializer.Deserialize<ContentPackManifest>(File.ReadAllText(mPath), JsonOptions)
                               ?? new ContentPackManifest();
                var doc = JsonSerializer.Deserialize<ContentPatchDocument>(File.ReadAllText(cPath), JsonOptions)
                          ?? new ContentPatchDocument();

                string packId = string.IsNullOrWhiteSpace(manifest.Id) ? folderName : manifest.Id.Trim();
                summary.Id = packId;
                summary.Name = string.IsNullOrWhiteSpace(manifest.Name) ? packId : manifest.Name;
                summary.Author = manifest.Author ?? "";
                summary.Version = string.IsNullOrWhiteSpace(manifest.Version) ? "1.0.0" : manifest.Version;
                summary.Description = manifest.Description ?? "";
                var pkgMeta = ResourcePackageManifestWriter.ReadFromDirectory(dir, "content_pack", packId, summary.Name);
                summary.HasResourceJson = File.Exists(Path.Combine(dir, "resource.json"));
                summary.HasLicenseText = !string.IsNullOrWhiteSpace(pkgMeta.LicenseText);
                summary.License = !string.IsNullOrWhiteSpace(pkgMeta.License)
                    ? pkgMeta.License
                    : (manifest.License ?? "");
                summary.Enabled = !disabled.Contains(packId);
                summary.ConfigSchema = manifest.ConfigSchema ?? new(StringComparer.OrdinalIgnoreCase);

                if (settings.PackOptions.TryGetValue(packId, out var selected))
                    summary.SelectedOptions = new(selected, StringComparer.OrdinalIgnoreCase);

                foreach (var entry in doc.Changes)
                {
                    if (entry == null || !entry.Enabled) continue;
                    summary.TotalRules++;
                    var target = entry.Target ?? "";
                    if (target.StartsWith("CharacterAnim:", StringComparison.OrdinalIgnoreCase))
                        summary.CharacterAnimRules++;
                    else if (target.StartsWith("Audio:", StringComparison.OrdinalIgnoreCase))
                        summary.AudioRules++;
                    else if (target.StartsWith("Video:", StringComparison.OrdinalIgnoreCase)
                          || target.StartsWith("CardVideo:", StringComparison.OrdinalIgnoreCase)
                          || target.StartsWith("CardVideoFull:", StringComparison.OrdinalIgnoreCase))
                        summary.VideoRules++;
                    else if (target.StartsWith("Texture:", StringComparison.OrdinalIgnoreCase)
                          || target.StartsWith("Card:", StringComparison.OrdinalIgnoreCase)
                          || target.StartsWith("CardSfw:", StringComparison.OrdinalIgnoreCase)
                          || target.StartsWith("CardFull:", StringComparison.OrdinalIgnoreCase))
                        summary.TextureRules++;
                    else
                        summary.OtherRules++;
                }

                long bytes = 0;
                DateTime latest = Directory.GetLastWriteTime(dir);
                foreach (var fi in new DirectoryInfo(dir).EnumerateFiles("*", SearchOption.AllDirectories))
                {
                    bytes += fi.Length;
                    if (fi.LastWriteTime > latest) latest = fi.LastWriteTime;
                }
                summary.TotalBytes = bytes;
                summary.LastModified = latest.ToString("yyyy-MM-dd HH:mm");
            }
            catch (Exception ex)
            {
                summary.Id = folderName;
                summary.Name = folderName;
                summary.ParseError = ex.Message;
            }
            result.Add(summary);
        }

        return result;
    }

    public string ResolvePackDirectoryById(string gameDirectory, string packIdOrFolder)
    {
        string packsDir = PacksRoot(gameDirectory);
        Directory.CreateDirectory(packsDir);

        string direct = Path.Combine(packsDir, SanitizeFolderName(packIdOrFolder));
        if (Directory.Exists(direct) && File.Exists(Path.Combine(direct, "manifest.json")))
            return direct;

        foreach (string dir in Directory.GetDirectories(packsDir))
        {
            if (Path.GetFileName(dir).StartsWith('.')) continue;
            string mPath = Path.Combine(dir, "manifest.json");
            if (!File.Exists(mPath)) continue;
            try
            {
                var m = JsonSerializer.Deserialize<ContentPackManifest>(File.ReadAllText(mPath), JsonOptions);
                if (m != null && string.Equals(m.Id, packIdOrFolder, StringComparison.OrdinalIgnoreCase))
                    return dir;
            }
            catch { }
        }
        throw new DirectoryNotFoundException("找不到指定的内容包: " + packIdOrFolder);
    }

    public (string PackDir, ContentPackManifest Manifest, ContentPatchDocument Doc) LoadPack(string gameDirectory, string packIdOrFolder)
    {
        string dir = ResolvePackDirectoryById(gameDirectory, packIdOrFolder);
        var manifest = JsonSerializer.Deserialize<ContentPackManifest>(File.ReadAllText(Path.Combine(dir, "manifest.json")), JsonOptions)
                       ?? throw new InvalidDataException("manifest.json 无效");
        var doc = JsonSerializer.Deserialize<ContentPatchDocument>(File.ReadAllText(Path.Combine(dir, "content.json")), JsonOptions)
                  ?? new ContentPatchDocument();
        return (dir, manifest, doc);
    }

    public void SavePackDocuments(string packDir, ContentPackManifest manifest, ContentPatchDocument doc)
    {
        Directory.CreateDirectory(packDir);
        File.WriteAllText(Path.Combine(packDir, "manifest.json"), JsonSerializer.Serialize(manifest, JsonOptions), new UTF8Encoding(false));
        File.WriteAllText(Path.Combine(packDir, "content.json"), JsonSerializer.Serialize(doc, JsonOptions), new UTF8Encoding(false));
    }

    public ContentPackSummary CreatePack(
        string gameDirectory,
        string id,
        string name,
        string author = "",
        string version = "1.0.0",
        string description = "",
        string license = "",
        string licenseText = "")
    {
        ValidatePackId(id);
        string dir = PackDirectory(gameDirectory, id);
        if (Directory.Exists(dir))
            throw new InvalidOperationException("同名内容包目录已存在: " + id);

        var manifest = new ContentPackManifest
        {
            Format = "1.0",
            Id = id.Trim(),
            Name = string.IsNullOrWhiteSpace(name) ? id.Trim() : name.Trim(),
            Author = author?.Trim() ?? "",
            Version = string.IsNullOrWhiteSpace(version) ? "1.0.0" : version.Trim(),
            Description = description?.Trim() ?? "",
            License = license?.Trim() ?? ""
        };
        var doc = new ContentPatchDocument { Format = "1.0", Changes = [] };
        Directory.CreateDirectory(Path.Combine(dir, "assets"));
        SavePackDocuments(dir, manifest, doc);
        ResourcePackageManifestWriter.SaveToDirectory(dir, new ResourcePackageMetadata
        {
            Id = manifest.Id,
            Type = "content_pack",
            Version = manifest.Version,
            Name = manifest.Name,
            Summary = manifest.Description,
            Description = manifest.Description,
            Author = manifest.Author,
            License = manifest.License,
            LicenseText = licenseText?.Trim() ?? "",
            Platforms = ["windows"]
        });
        _logger.LogInformation("新建 ContentPatcher 内容包: {Id}", manifest.Id);
        return ListPacks(gameDirectory).First(p => string.Equals(p.Id, manifest.Id, StringComparison.OrdinalIgnoreCase));
    }

    public ResourcePackageMetadata GetPackageMetadata(string gameDirectory, string packId)
    {
        var (dir, manifest, _) = LoadPack(gameDirectory, packId);
        var meta = ResourcePackageManifestWriter.ReadFromDirectory(
            dir,
            "content_pack",
            string.IsNullOrWhiteSpace(manifest.Id) ? packId : manifest.Id,
            string.IsNullOrWhiteSpace(manifest.Name) ? packId : manifest.Name);
        if (string.IsNullOrWhiteSpace(meta.Version) && !string.IsNullOrWhiteSpace(manifest.Version))
            meta.Version = manifest.Version;
        if (string.IsNullOrWhiteSpace(meta.Author) && !string.IsNullOrWhiteSpace(manifest.Author))
            meta.Author = manifest.Author;
        if (string.IsNullOrWhiteSpace(meta.Summary) && !string.IsNullOrWhiteSpace(manifest.Description))
            meta.Summary = manifest.Description;
        if (string.IsNullOrWhiteSpace(meta.Description) && !string.IsNullOrWhiteSpace(manifest.Description))
            meta.Description = manifest.Description;
        if (string.IsNullOrWhiteSpace(meta.License) && !string.IsNullOrWhiteSpace(manifest.License))
            meta.License = manifest.License;
        meta.Type = "content_pack";
        return meta;
    }

    public ResourcePackageMetadata SavePackageMetadata(string gameDirectory, string packId, ResourcePackageMetadata metadata)
    {
        var (dir, manifest, doc) = LoadPack(gameDirectory, packId);
        var normalized = ResourcePackageManifestWriter.NormalizeForType(
            metadata,
            "content_pack",
            string.IsNullOrWhiteSpace(manifest.Id) ? packId : manifest.Id,
            string.IsNullOrWhiteSpace(manifest.Name) ? packId : manifest.Name);

        manifest.Name = normalized.Name;
        manifest.Author = normalized.Author;
        manifest.Version = normalized.Version;
        manifest.Description = !string.IsNullOrWhiteSpace(normalized.Summary)
            ? normalized.Summary
            : normalized.Description;
        manifest.License = normalized.License;

        SavePackDocuments(dir, manifest, doc);
        ResourcePackageManifestWriter.SaveToDirectory(dir, normalized);
        return GetPackageMetadata(gameDirectory, packId);
    }

    public void UpdateManifest(string gameDirectory, string packId, string name, string author, string version, string description)
    {
        var meta = GetPackageMetadata(gameDirectory, packId);
        if (!string.IsNullOrWhiteSpace(name)) meta.Name = name.Trim();
        meta.Author = author?.Trim() ?? "";
        meta.Version = string.IsNullOrWhiteSpace(version) ? "1.0.0" : version.Trim();
        meta.Summary = description?.Trim() ?? "";
        meta.Description = description?.Trim() ?? "";
        SavePackageMetadata(gameDirectory, packId, meta);
    }

    public void SetPackEnabled(string gameDirectory, string packId, bool enabled)
    {
        var settings = GetModSettings(gameDirectory);
        settings.DisabledPacks.RemoveAll(x => string.Equals(x, packId, StringComparison.OrdinalIgnoreCase));
        if (!enabled) settings.DisabledPacks.Add(packId);
        SaveModSettings(gameDirectory, settings);
    }

    public void SetPackOption(string gameDirectory, string packId, string optionKey, string value)
    {
        var settings = GetModSettings(gameDirectory);
        if (!settings.PackOptions.TryGetValue(packId, out var dict))
        {
            dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            settings.PackOptions[packId] = dict;
        }
        dict[optionKey] = value;
        SaveModSettings(gameDirectory, settings);
    }

    public void DeletePack(string gameDirectory, string packId)
    {
        var (dir, manifest, _) = LoadPack(gameDirectory, packId);
        SetPackEnabled(gameDirectory, manifest.Id, true);
        string trash = Path.Combine(PacksRoot(gameDirectory), ".deleted");
        Directory.CreateDirectory(trash);
        Directory.Move(dir, Path.Combine(trash, Path.GetFileName(dir) + "-" + Guid.NewGuid().ToString("N")[..8]));
        _logger.LogInformation("删除 ContentPatcher 内容包: {Id}", manifest.Id);
    }

    // ------------------------------------------------------------------ Import & Export

    public void ExportZip(string gameDirectory, string packId, string destinationZipPath, ResourcePackageMetadata? marketMeta = null)
    {
        if (marketMeta != null)
        {
            marketMeta = SavePackageMetadata(gameDirectory, packId, marketMeta);
        }
        else
        {
            marketMeta = GetPackageMetadata(gameDirectory, packId);
        }

        var (dir, manifest, _) = LoadPack(gameDirectory, packId);
        string tempDir = Path.Combine(PacksRoot(gameDirectory), ".export-" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(tempDir);
        try
        {
            CopyDirectory(dir, tempDir);
            marketMeta.Type = "content_pack";
            if (string.IsNullOrWhiteSpace(marketMeta.Name)) marketMeta.Name = manifest.Name;
            if (string.IsNullOrWhiteSpace(marketMeta.Version)) marketMeta.Version = manifest.Version;
            if (string.IsNullOrWhiteSpace(marketMeta.Author)) marketMeta.Author = manifest.Author;
            if (string.IsNullOrWhiteSpace(marketMeta.Summary)) marketMeta.Summary = manifest.Description;
            ResourcePackageManifestWriter.SaveToDirectory(tempDir, marketMeta);
            if (File.Exists(destinationZipPath)) File.Delete(destinationZipPath);
            Directory.CreateDirectory(Path.GetDirectoryName(destinationZipPath)!);
            ZipFile.CreateFromDirectory(tempDir, destinationZipPath, CompressionLevel.Optimal, includeBaseDirectory: false);
        }
        finally
        {
            try { if (Directory.Exists(tempDir)) Directory.Delete(tempDir, true); } catch { }
        }
    }

    public ContentPackSummary ImportZip(string gameDirectory, string zipPath, bool overwrite = false)
    {
        using var archive = CompatZipArchive.OpenRead(zipPath);
        var entries = archive.Entries
            .Where(e => !string.IsNullOrEmpty(e.Name) && !e.FullName.EndsWith('/'))
            .Select(e => (Entry: e, Path: e.FullName.Replace('\\', '/').TrimStart('/')))
            .ToList();

        var manifestEntry = entries.FirstOrDefault(x =>
            System.IO.Path.GetFileName(x.Path).Equals("manifest.json", StringComparison.OrdinalIgnoreCase));
        var contentEntry = entries.FirstOrDefault(x =>
            System.IO.Path.GetFileName(x.Path).Equals("content.json", StringComparison.OrdinalIgnoreCase));

        if (manifestEntry.Entry == null || contentEntry.Entry == null)
            throw new InvalidDataException("ZIP 内必须包含 manifest.json 和 content.json");

        string prefix = "";
        int lastSlash = manifestEntry.Path.LastIndexOf('/');
        if (lastSlash >= 0)
        {
            string candidatePrefix = manifestEntry.Path[..(lastSlash + 1)];
            if (contentEntry.Path.StartsWith(candidatePrefix, StringComparison.OrdinalIgnoreCase))
                prefix = candidatePrefix;
        }

        ContentPackManifest manifest;
        using (var sr = new StreamReader(manifestEntry.Entry.Open()))
            manifest = JsonSerializer.Deserialize<ContentPackManifest>(sr.ReadToEnd(), JsonOptions)
                       ?? throw new InvalidDataException("manifest.json 解析失败");

        string packId = string.IsNullOrWhiteSpace(manifest.Id)
            ? System.IO.Path.GetFileNameWithoutExtension(zipPath)
            : manifest.Id.Trim();
        manifest.Id = packId;
        ValidatePackId(packId);

        string targetDir = PackDirectory(gameDirectory, packId);
        if (Directory.Exists(targetDir))
        {
            if (!overwrite)
                throw new InvalidOperationException($"内容包 {packId} 已存在，请先删除或选择覆盖导入。");
        }

        string staging = Path.Combine(PacksRoot(gameDirectory), ".import-" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(staging);
        try
        {
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var (entry, rawPath) in entries)
            {
                if (prefix.Length > 0 && !rawPath.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) continue;
                string rel = prefix.Length > 0 ? rawPath[prefix.Length..] : rawPath;
                if (string.IsNullOrWhiteSpace(rel)) continue;
                string dstPath = ResolveSafePackFilePath(staging, rel);
                if (!seen.Add(dstPath)) continue;
                Directory.CreateDirectory(System.IO.Path.GetDirectoryName(dstPath)!);
                entry.ExtractToFile(dstPath, overwrite: true);
            }

            if (Directory.Exists(targetDir))
                Directory.Delete(targetDir, true);
            Directory.CreateDirectory(PacksRoot(gameDirectory));
            Directory.Move(staging, targetDir);
        }
        finally
        {
            try { if (Directory.Exists(staging)) Directory.Delete(staging, true); } catch { }
        }

        return ListPacks(gameDirectory).First(p => string.Equals(p.Id, packId, StringComparison.OrdinalIgnoreCase));
    }

    // ------------------------------------------------------------------ Legacy Migration

    public List<LegacyMigrationCandidate> DiscoverLegacyCandidates(string gameDirectory)
    {
        var list = new List<LegacyMigrationCandidate>();
        if (string.IsNullOrWhiteSpace(gameDirectory) || !Directory.Exists(gameDirectory)) return list;

        string skinsDir = _legacySkinManager.GetSkinsDirectory(gameDirectory);
        if (Directory.Exists(skinsDir))
        {
            foreach (var dir in Directory.GetDirectories(skinsDir))
            {
                string id = Path.GetFileName(dir);
                if (id.StartsWith('.') || id.Equals("default", StringComparison.OrdinalIgnoreCase)) continue;
                int pngCount = Directory.EnumerateFiles(dir, "*.png", SearchOption.TopDirectoryOnly).Count();
                int usmCount = Directory.EnumerateFiles(dir, "*.usm", SearchOption.TopDirectoryOnly).Count();
                if (pngCount == 0 && usmCount == 0) continue;
                list.Add(new LegacyMigrationCandidate
                {
                    Kind = "card_skin",
                    Id = id,
                    Name = id,
                    Detail = $"{pngCount} 张卡面图片" + (usmCount > 0 ? $", {usmCount} 个 .usm" : "")
                });
            }
        }

        string audioRoot = AudioSkinSchemeManager.Root(gameDirectory);
        if (Directory.Exists(audioRoot))
        {
            foreach (var dir in Directory.GetDirectories(audioRoot))
            {
                string id = Path.GetFileName(dir);
                if (id.StartsWith('.')) continue;
                string schemeFile = Path.Combine(dir, "audio-scheme.json");
                if (!File.Exists(schemeFile)) schemeFile = Path.Combine(dir, "scheme.json");
                if (!File.Exists(schemeFile)) continue;
                try
                {
                    var scheme = JsonSerializer.Deserialize<AudioSkinScheme>(File.ReadAllText(schemeFile), JsonOptions);
                    int rules = scheme?.Rules?.Count ?? 0;
                    if (rules == 0) continue;
                    list.Add(new LegacyMigrationCandidate
                    {
                        Kind = "audio_skin",
                        Id = id,
                        Name = string.IsNullOrWhiteSpace(scheme?.Name) ? id : scheme!.Name,
                        Detail = $"{rules} 条音效/BGM 规则"
                    });
                }
                catch { }
            }
        }

        string charRoot = Path.Combine(ModConfigLocator.LoaderDirectory(gameDirectory), "character-skins");
        if (Directory.Exists(charRoot))
        {
            foreach (var dir in Directory.GetDirectories(charRoot))
            {
                string id = Path.GetFileName(dir);
                if (id.StartsWith('.')) continue;
                string mf = Path.Combine(dir, "character-skin.json");
                if (!File.Exists(mf)) continue;
                try
                {
                    var m = JsonSerializer.Deserialize<CharacterSkinManifest>(File.ReadAllText(mf), JsonOptions);
                    if (m == null) continue;
                    int animCount = m.Animations?.Count ?? 0;
                    int imgCount = m.Images?.Count ?? 0;
                    list.Add(new LegacyMigrationCandidate
                    {
                        Kind = "character_package",
                        Id = id,
                        Name = string.IsNullOrWhiteSpace(m.Name) ? id : m.Name,
                        Detail = $"Hero {m.HeroId} · {imgCount} 张贴图 · {animCount} 套动作"
                    });
                }
                catch { }
            }
        }

        return list;
    }

    public bool PackExists(string gameDirectory, string packId)
    {
        if (string.IsNullOrWhiteSpace(gameDirectory) || string.IsNullOrWhiteSpace(packId)) return false;
        try
        {
            string dir = ResolvePackDirectoryById(gameDirectory, packId);
            return File.Exists(Path.Combine(dir, "manifest.json")) && File.Exists(Path.Combine(dir, "content.json"));
        }
        catch
        {
            return false;
        }
    }

    public ContentPackSummary ConvertCardSkinDirectoryToPack(
        string gameDirectory,
        string srcDir,
        string packId,
        string displayName,
        string author,
        string version,
        string description,
        bool replaceExisting = false,
        Action<int, int, string>? onProgress = null,
        CancellationToken ct = default)
    {
        if (!Directory.Exists(srcDir)) throw new DirectoryNotFoundException("找不到卡面目录: " + srcDir);
        packId = MakeSafePackId(packId);
        ValidatePackId(packId);

        var mediaFiles = Directory.EnumerateFiles(srcDir, "*.*", SearchOption.TopDirectoryOnly)
            .Where(f =>
            {
                string ext = Path.GetExtension(f).ToLowerInvariant();
                return ext is ".png" or ".jpg" or ".jpeg" or ".webp" or ".bmp" or ".usm";
            })
            .OrderBy(f => f, StringComparer.OrdinalIgnoreCase)
            .ToList();

        return BuildOrUpdatePack(gameDirectory, packId, displayName, author, version, description, replaceExisting, (packDir, _, doc) =>
        {
            int total = Math.Max(1, mediaFiles.Count);
            onProgress?.Invoke(0, total, "准备转换卡面…");

            int count = 0;
            foreach (string file in mediaFiles)
            {
                ct.ThrowIfCancellationRequested();
                string ext = Path.GetExtension(file).ToLowerInvariant();
                string stem = Path.GetFileNameWithoutExtension(file);
                if (ext == ".usm")
                {
                    if (int.TryParse(stem, out int cardId) && cardId > 0)
                    {
                        string rel = "assets/videos/" + Path.GetFileName(file);
                        string dst = ResolveSafePackFilePath(packDir, rel);
                        Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
                        File.Copy(file, dst, overwrite: true);
                        UpsertRule(doc, new ContentPatchEntry
                        {
                            LogName = $"Card Video {cardId}",
                            Action = "Load",
                            Target = $"Video:{cardId}",
                            FromFile = rel
                        });
                    }
                }
                else
                {
                    string rel = "assets/cards/" + Path.GetFileName(file);
                    string dst = ResolveSafePackFilePath(packDir, rel);
                    Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
                    File.Copy(file, dst, overwrite: true);
                    UpsertRule(doc, new ContentPatchEntry
                    {
                        LogName = "Card " + stem,
                        Action = "Load",
                        Target = "Texture:" + stem,
                        FromFile = rel
                    });
                }
                count++;
                onProgress?.Invoke(count, total, Path.GetFileName(file));
            }
            onProgress?.Invoke(total, total, "写入清单…");
        });
    }

    public ContentPackSummary ConvertAudioSchemeDirectoryToPack(
        string gameDirectory,
        string srcDir,
        string packId,
        string displayName,
        string author,
        string version,
        string description,
        bool replaceExisting = false,
        Action<int, int, string>? onProgress = null,
        CancellationToken ct = default)
    {
        if (!Directory.Exists(srcDir)) throw new DirectoryNotFoundException("找不到音效目录: " + srcDir);
        string manifestFile = Path.Combine(srcDir, "audio-scheme.json");
        if (!File.Exists(manifestFile)) manifestFile = Path.Combine(srcDir, "scheme.json");

        AudioSkinScheme scheme = new();
        if (File.Exists(manifestFile))
        {
            scheme = JsonSerializer.Deserialize<AudioSkinScheme>(File.ReadAllText(manifestFile), JsonOptions)
                     ?? new AudioSkinScheme();
        }

        packId = MakeSafePackId(packId);
        ValidatePackId(packId);

        string finalName = string.IsNullOrWhiteSpace(displayName)
            ? (string.IsNullOrWhiteSpace(scheme.Name) ? packId : scheme.Name)
            : displayName;
        string finalAuthor = string.IsNullOrWhiteSpace(author) ? (scheme.Author ?? "") : author;
        string finalDesc = string.IsNullOrWhiteSpace(description) ? (scheme.Description ?? "从旧版音效方案转换。") : description;

        return BuildOrUpdatePack(gameDirectory, packId, finalName, finalAuthor, version, finalDesc, replaceExisting, (packDir, _, doc) =>
        {
            var rules = scheme.Rules ?? [];
            int total = Math.Max(1, rules.Count);
            int done = 0;
            onProgress?.Invoke(0, total, "准备转换音效…");

            foreach (var r in rules)
            {
                ct.ThrowIfCancellationRequested();
                done++;
                if (r == null)
                {
                    onProgress?.Invoke(done, total, "跳过空条目");
                    continue;
                }
                string action = (r.Action ?? "replace").ToLowerInvariant();
                bool isBgm = !string.IsNullOrEmpty(r.EventName) && r.EventName.StartsWith("BGM_", StringComparison.OrdinalIgnoreCase);
                string channel = isBgm ? "Bgm" : "Sfx";
                string? relDst = null;

                if (action == "replace" && !string.IsNullOrWhiteSpace(r.File))
                {
                    string srcAudio = Path.Combine(srcDir, r.File);
                    if (!File.Exists(srcAudio))
                    {
                        onProgress?.Invoke(done, total, r.EventName ?? $"#{r.ConfigId}");
                        continue;
                    }
                    relDst = "assets/audio/" + Path.GetFileName(srcAudio);
                    string dst = ResolveSafePackFilePath(packDir, relDst);
                    Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
                    File.Copy(srcAudio, dst, overwrite: true);
                }
                else if (action != "mute")
                {
                    onProgress?.Invoke(done, total, r.EventName ?? $"#{r.ConfigId}");
                    continue;
                }

                if (r.ConfigId > 0)
                {
                    UpsertRule(doc, new ContentPatchEntry
                    {
                        LogName = (r.EventName ?? r.ConfigId.ToString()) + $" (ConfigId {r.ConfigId})",
                        Action = "Load",
                        Target = "Audio:" + r.ConfigId,
                        FromFile = relDst ?? "",
                        Channel = channel,
                        Volume = r.Volume > 0 ? r.Volume : 1.0f,
                        Loop = isBgm ? true : null
                    });
                }
                if (!string.IsNullOrWhiteSpace(r.EventName))
                {
                    UpsertRule(doc, new ContentPatchEntry
                    {
                        LogName = r.EventName,
                        Action = "Load",
                        Target = "Audio:" + r.EventName,
                        FromFile = relDst ?? "",
                        Channel = channel,
                        Volume = r.Volume > 0 ? r.Volume : 1.0f,
                        Loop = isBgm ? true : null
                    });
                }
                onProgress?.Invoke(done, total, r.EventName ?? $"#{r.ConfigId}");
            }

            onProgress?.Invoke(total, total, "写入清单…");
        });
    }

    public ContentPackSummary ConvertCharacterPackagesToPack(
        string gameDirectory,
        IReadOnlyList<(string PkgDir, int? OverrideSkinItemId)> packages,
        string packId,
        string displayName,
        string author,
        string version,
        string description,
        bool replaceExisting = false,
        Action<int, int, string>? onProgress = null,
        CancellationToken ct = default)
    {
        if (packages.Count == 0) throw new InvalidDataException("没有可转换的角色皮肤包。");
        packId = MakeSafePackId(packId);
        ValidatePackId(packId);

        // 预先解析每个包的清单与待处理条目数，便于上报全局进度
        var parsed = new List<(string PkgDir, CharacterSkinManifest Manifest, int SkinItemId, List<(string Key, string Path)> Textures, List<KeyValuePair<string, CharacterAnimation>> Anims)>();
        foreach (var (pkgDir, overrideSkinId) in packages)
        {
            string mfPath = Path.Combine(pkgDir, "character-skin.json");
            if (!File.Exists(mfPath)) continue;
            var cm = JsonSerializer.Deserialize<CharacterSkinManifest>(File.ReadAllText(mfPath), JsonOptions);
            if (cm == null) continue;
            int effectiveSkinId = overrideSkinId ?? cm.SkinItemId;

            var slotTextures = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            string legacySrcPath = Path.Combine(pkgDir, "legacy-source.json");
            if (File.Exists(legacySrcPath))
            {
                try
                {
                    var root = JsonNode.Parse(File.ReadAllText(legacySrcPath)) as JsonObject;
                    if (root?["Textures"] is JsonObject texObj)
                        foreach (var kv in texObj)
                            if (kv.Value != null) slotTextures[kv.Key] = kv.Value.ToString();
                }
                catch { }
            }

            if (slotTextures.Count == 0 && cm.Images != null && _protocol != null && Directory.Exists(_gameDataDir))
            {
                var resolved = CharacterImageSize.ResolveSlots(_protocol, _gameDataDir, cm.HeroId, effectiveSkinId);
                foreach (var kv in cm.Images)
                {
                    if (kv.Key.StartsWith("asset:", StringComparison.Ordinal))
                        slotTextures[kv.Key["asset:".Length..]] = kv.Value;
                    else if (resolved.TryGetValue(kv.Key, out var target) && !string.IsNullOrEmpty(target.Asset))
                        slotTextures[target.Asset] = kv.Value;
                }
            }

            var validTextures = slotTextures
                .Select(kv => (Key: kv.Key, Path: ResolveSafePackFilePath(pkgDir, kv.Value)))
                .Where(x => File.Exists(x.Path))
                .ToList();
            var validAnims = (cm.Animations ?? new Dictionary<string, CharacterAnimation>())
                .Where(kv => kv.Value?.Frames is { Count: > 0 })
                .ToList();

            parsed.Add((pkgDir, cm, effectiveSkinId, validTextures, validAnims));
        }

        if (parsed.Count == 0) throw new InvalidDataException("找不到有效的 character-skin.json。");

        int total = Math.Max(1, parsed.Sum(p => p.Textures.Count + p.Anims.Count));
        return BuildOrUpdatePack(gameDirectory, packId, displayName, author, version, description, replaceExisting, (packDir, _, doc) =>
        {
            int done = 0;
            onProgress?.Invoke(0, total, "准备转换角色皮肤…");

            foreach (var (pkgDir, cm, effectiveSkinId, validTextures, validAnims) in parsed)
            {
                foreach (var (texKey, srcImg) in validTextures)
                {
                    ct.ThrowIfCancellationRequested();
                    string relDst = $"assets/images/{cm.HeroId}_{Path.GetFileName(srcImg)}";
                    string dstImg = ResolveSafePackFilePath(packDir, relDst);
                    Directory.CreateDirectory(Path.GetDirectoryName(dstImg)!);
                    File.Copy(srcImg, dstImg, overwrite: true);
                    UpsertRule(doc, new ContentPatchEntry
                    {
                        LogName = $"Texture {texKey}",
                        Action = "Load",
                        Target = "Texture:" + texKey,
                        FromFile = relDst
                    });
                    done++;
                    onProgress?.Invoke(done, total, $"贴图 {texKey}");
                }

                var frameMeta = new Dictionary<string, (double Px, double Py, float Ppu)>(StringComparer.OrdinalIgnoreCase);
                string legacyAnimPath = Path.Combine(pkgDir, "legacy-animation-source.json");
                if (File.Exists(legacyAnimPath))
                {
                    try
                    {
                        var root = JsonNode.Parse(File.ReadAllText(legacyAnimPath)) as JsonObject;
                        if (root?["Sprites"] is JsonArray arr)
                        {
                            foreach (var item in arr)
                            {
                                if (item is not JsonObject obj) continue;
                                string? spName = obj["Name"]?.ToString();
                                if (string.IsNullOrEmpty(spName) || obj["Pivot"] is not JsonArray piv || piv.Count < 2) continue;
                                double px = piv[0]?.GetValue<double>() ?? 0.5;
                                double py = piv[1]?.GetValue<double>() ?? 0.1;
                                float ppu = obj["PPU"]?.GetValue<float>() ?? 100f;
                                frameMeta[spName] = (px, py, ppu);
                            }
                        }
                    }
                    catch { }
                }

                float defPx = cm.Layout?.PivotX ?? 0.5f;
                float defPy = cm.Layout?.PivotY ?? 0.1f;
                float defPpu = cm.Layout?.PixelsPerUnit > 0 ? cm.Layout.PixelsPerUnit : 100f;
                float defScale = cm.Layout?.Scale > 0 ? cm.Layout.Scale : 1.0f;

                foreach (var kv in validAnims)
                {
                    ct.ThrowIfCancellationRequested();
                    var anim = kv.Value;
                    var inputs = new List<SpriteFrameInput>(anim.Frames.Count);
                    float ppu = defPpu;
                    foreach (var relFr in anim.Frames)
                    {
                        string frPath = ResolveSafePackFilePath(pkgDir, relFr);
                        if (!File.Exists(frPath)) continue;
                        string stem = Path.GetFileNameWithoutExtension(frPath);
                        if (frameMeta.TryGetValue(stem, out var fm))
                        {
                            inputs.Add(new SpriteFrameInput(frPath, fm.Px, fm.Py));
                            ppu = fm.Ppu;
                        }
                        else
                        {
                            inputs.Add(new SpriteFrameInput(frPath, defPx, defPy));
                        }
                    }
                    if (inputs.Count == 0)
                    {
                        done++;
                        onProgress?.Invoke(done, total, $"动作 {kv.Key}");
                        continue;
                    }

                    onProgress?.Invoke(done, total, $"处理动作 {kv.Key} ({inputs.Count} 帧)…");

                    string safeAct = kv.Key.Replace('/', '_').Replace('\\', '_');
                    string scopeTag = effectiveSkinId > 0 ? $"{cm.HeroId}_{effectiveSkinId}" : $"{cm.HeroId}";
                    string relPng = $"assets/atlases/{scopeTag}_{safeAct}.png";
                    string relJson = $"assets/atlases/{scopeTag}_{safeAct}.atlas.json";
                    var packRes = SpriteAtlasPacker.PackFromFiles(
                        inputs,
                        ResolveSafePackFilePath(packDir, relPng),
                        ResolveSafePackFilePath(packDir, relJson));

                    string target = effectiveSkinId > 0
                        ? $"CharacterAnim:{cm.HeroId}:{effectiveSkinId}/{kv.Key}"
                        : $"CharacterAnim:{cm.HeroId}/{kv.Key}";
                    string pageSuffix = packRes.PageCount > 1 ? $", {packRes.PageCount}p" : "";
                    UpsertRule(doc, new ContentPatchEntry
                    {
                        LogName = $"Anim {kv.Key} ({packRes.FrameCount}f, {packRes.Width}x{packRes.Height}{pageSuffix})",
                        Action = "Load",
                        Target = target,
                        AtlasFile = relPng,
                        AtlasData = relJson,
                        Fps = anim.Fps > 0 ? anim.Fps : 30f,
                        Loop = anim.Loop || IsDefaultLoopingAction(kv.Key),
                        PixelsPerUnit = ppu,
                        Scale = defScale
                    });
                    done++;
                    onProgress?.Invoke(done, total, $"动作 {kv.Key}");
                }
            }

            onProgress?.Invoke(total, total, "写入清单…");
        });
    }

    private ContentPackSummary BuildOrUpdatePack(
        string gameDirectory,
        string packId,
        string displayName,
        string author,
        string version,
        string description,
        bool replaceExisting,
        Action<string, ContentPackManifest, ContentPatchDocument> populate)
    {
        if (!replaceExisting)
        {
            string existingId = EnsureOrCreatePack(gameDirectory, packId, displayName, author, description);
            var (packDir, manifest, doc) = LoadPack(gameDirectory, existingId);
            if (!string.IsNullOrWhiteSpace(version)) manifest.Version = version;
            populate(packDir, manifest, doc);
            SavePackDocuments(packDir, manifest, doc);
            return ListPacks(gameDirectory).First(p => string.Equals(p.Id, existingId, StringComparison.OrdinalIgnoreCase));
        }

        string root = PacksRoot(gameDirectory);
        Directory.CreateDirectory(root);
        string targetDir;
        try
        {
            targetDir = ResolvePackDirectoryById(gameDirectory, packId);
        }
        catch
        {
            targetDir = PackDirectory(gameDirectory, packId);
        }

        string stagingDir = Path.Combine(root, ".convert-" + Guid.NewGuid().ToString("N")[..8]);
        string backupDir = Path.Combine(root, ".backup-" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(stagingDir);
        try
        {
            var manifest = new ContentPackManifest
            {
                Id = packId,
                Name = string.IsNullOrWhiteSpace(displayName) ? packId : displayName.Trim(),
                Author = author?.Trim() ?? "",
                Version = string.IsNullOrWhiteSpace(version) ? "1.0.0" : version.Trim(),
                Description = description?.Trim() ?? ""
            };
            var doc = new ContentPatchDocument { Format = "1.0", Changes = [] };
            populate(stagingDir, manifest, doc);
            SavePackDocuments(stagingDir, manifest, doc);

            if (Directory.Exists(targetDir)) Directory.Move(targetDir, backupDir);
            try
            {
                Directory.Move(stagingDir, targetDir);
                if (Directory.Exists(backupDir)) Directory.Delete(backupDir, true);
            }
            catch
            {
                if (!Directory.Exists(targetDir) && Directory.Exists(backupDir))
                    Directory.Move(backupDir, targetDir);
                throw;
            }
        }
        finally
        {
            try { if (Directory.Exists(stagingDir)) Directory.Delete(stagingDir, true); } catch { }
        }

        return ListPacks(gameDirectory).First(p => string.Equals(p.Id, packId, StringComparison.OrdinalIgnoreCase));
    }

    public ContentPackSummary MigrateLegacy(
        string gameDirectory,
        string kind,
        string sourceId,
        string? targetPackId = null,
        Action<int, int, string>? onProgress = null)
    {
        return kind switch
        {
            "card_skin" => MigrateLegacyCardSkin(gameDirectory, sourceId, targetPackId, onProgress),
            "audio_skin" => MigrateLegacyAudioScheme(gameDirectory, sourceId, targetPackId, onProgress),
            "character_package" => MigrateLegacyCharacterPackage(gameDirectory, sourceId, targetPackId, onProgress),
            _ => throw new ArgumentException("不支持的旧版资产类型: " + kind)
        };
    }

    private ContentPackSummary MigrateLegacyCardSkin(
        string gameDirectory,
        string skinFolderName,
        string? targetPackId,
        Action<int, int, string>? onProgress)
    {
        string srcDir = Path.Combine(_legacySkinManager.GetSkinsDirectory(gameDirectory), SanitizeFolderName(skinFolderName));
        if (!Directory.Exists(srcDir)) throw new DirectoryNotFoundException("找不到旧版卡面目录: " + skinFolderName);

        string displayName = skinFolderName;
        string author = "";
        string skinJsonPath = Path.Combine(srcDir, "skin.json");
        if (File.Exists(skinJsonPath))
        {
            try
            {
                var node = JsonNode.Parse(File.ReadAllText(skinJsonPath)) as JsonObject;
                displayName = node?["Name"]?.ToString() ?? node?["name"]?.ToString() ?? displayName;
                author = node?["Author"]?.ToString() ?? node?["author"]?.ToString() ?? "";
            }
            catch { }
        }

        return ConvertCardSkinDirectoryToPack(
            gameDirectory,
            srcDir,
            targetPackId ?? MakeSafePackId("Cards." + skinFolderName),
            displayName,
            author,
            "1.0.0",
            "从旧版卡面方案迁移。",
            replaceExisting: false,
            onProgress: onProgress);
    }

    private ContentPackSummary MigrateLegacyAudioScheme(
        string gameDirectory,
        string schemeId,
        string? targetPackId,
        Action<int, int, string>? onProgress)
    {
        string srcDir = AudioSkinSchemeManager.SchemeDirectory(gameDirectory, schemeId);
        string manifestFile = Path.Combine(srcDir, "audio-scheme.json");
        if (!File.Exists(manifestFile)) manifestFile = Path.Combine(srcDir, "scheme.json");
        if (!File.Exists(manifestFile)) throw new FileNotFoundException("找不到 audio-scheme.json", manifestFile);

        return ConvertAudioSchemeDirectoryToPack(
            gameDirectory,
            srcDir,
            targetPackId ?? MakeSafePackId("Audio." + schemeId),
            "",
            "",
            "1.0.0",
            "",
            replaceExisting: false,
            onProgress: onProgress);
    }

    private ContentPackSummary MigrateLegacyCharacterPackage(
        string gameDirectory,
        string packageId,
        string? targetPackId,
        Action<int, int, string>? onProgress)
    {
        string pkgDir = Path.Combine(ModConfigLocator.LoaderDirectory(gameDirectory), "character-skins", SanitizeFolderName(packageId));
        string mfPath = Path.Combine(pkgDir, "character-skin.json");
        if (!File.Exists(mfPath)) throw new FileNotFoundException("找不到 character-skin.json", mfPath);

        var cm = JsonSerializer.Deserialize<CharacterSkinManifest>(File.ReadAllText(mfPath), JsonOptions)
                 ?? throw new InvalidDataException("character-skin.json 无效");

        return ConvertCharacterPackagesToPack(
            gameDirectory,
            [(pkgDir, null)],
            targetPackId ?? MakeSafePackId($"Char.{cm.HeroId}.{packageId}"),
            string.IsNullOrWhiteSpace(cm.Name) ? packageId : cm.Name,
            cm.Author ?? "",
            "1.0.0",
            cm.Description ?? "从旧版角色皮肤迁移。",
            replaceExisting: false,
            onProgress: onProgress);
    }

    private string EnsureOrCreatePack(string gameDirectory, string candidateId, string name, string author, string description)
    {
        try
        {
            var (dir, existingManifest, _) = LoadPack(gameDirectory, candidateId);
            return existingManifest.Id;
        }
        catch
        {
            var created = CreatePack(gameDirectory, candidateId, name, author, "1.0.0", description);
            return created.Id;
        }
    }

    internal static string MakeSafePackId(string raw)
    {
        var sb = new StringBuilder(raw.Length);
        foreach (char c in raw)
        {
            if (char.IsAsciiLetterOrDigit(c) || c is '.' or '_' or '-') sb.Append(c);
            else sb.Append('_');
        }
        var s = sb.ToString();
        while (s.Contains("..", StringComparison.Ordinal))
            s = s.Replace("..", ".", StringComparison.Ordinal);
        s = s.Trim('.');
        if (s.Length == 0) s = "Pack." + Guid.NewGuid().ToString("N")[..8];
        if (s.Length > 100) s = s[..100].TrimEnd('.');
        return s;
    }

    private static void UpsertRule(ContentPatchDocument doc, ContentPatchEntry newEntry)
    {
        int idx = doc.Changes.FindIndex(x =>
            string.Equals(x.Action, newEntry.Action, StringComparison.OrdinalIgnoreCase)
            && string.Equals(x.Target, newEntry.Target, StringComparison.OrdinalIgnoreCase));
        if (idx >= 0) doc.Changes[idx] = newEntry;
        else doc.Changes.Add(newEntry);
    }

    private static void RemoveRule(ContentPatchDocument doc, string target, string action = "Load")
    {
        doc.Changes.RemoveAll(x =>
            string.Equals(x.Action, action, StringComparison.OrdinalIgnoreCase)
            && string.Equals(x.Target, target, StringComparison.OrdinalIgnoreCase));
    }

    private static void CopyDirectory(string sourceDir, string destinationDir)
    {
        Directory.CreateDirectory(destinationDir);
        foreach (var file in Directory.EnumerateFiles(sourceDir))
            File.Copy(file, Path.Combine(destinationDir, Path.GetFileName(file)), overwrite: true);
        foreach (var sub in Directory.EnumerateDirectories(sourceDir))
        {
            string name = Path.GetFileName(sub);
            if (name.StartsWith('.')) continue;
            CopyDirectory(sub, Path.Combine(destinationDir, name));
        }
    }
}
