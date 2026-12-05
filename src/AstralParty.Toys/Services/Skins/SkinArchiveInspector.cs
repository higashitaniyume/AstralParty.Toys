#nullable enable
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace AstralParty.Toys.Services.Skins;

public sealed class SkinArchiveInspectionResult
{
    public string FilePath { get; set; } = "";
    public string FileName { get; set; } = "";
    public long FileSize { get; set; }
    public int FileCount { get; set; }
    public string DetectedType { get; set; } = "unknown";
    public string TypeLabel { get; set; } = "未识别类型";
    public string SubKind { get; set; } = "";
    public string TargetTab { get; set; } = "";
    public bool CanImport { get; set; }
    public string Reason { get; set; } = "";
    public string Name { get; set; } = "";
    public string Author { get; set; } = "";
    public string Version { get; set; } = "";
    public string Summary { get; set; } = "";
    public bool HasResourceJson { get; set; }
    public string License { get; set; } = "";
    public string LicenseTitle { get; set; } = "";
    public string LicenseSummary { get; set; } = "";
    public string LicenseText { get; set; } = "";
    public List<LicenseBadgeInfo> LicenseBadges { get; set; } = [];
    public List<string> Highlights { get; set; } = [];
    public List<string> Warnings { get; set; } = [];
}

public static class SkinArchiveInspector
{
    private static readonly HashSet<string> ImageExts = new(StringComparer.OrdinalIgnoreCase)
        { ".png", ".jpg", ".jpeg", ".webp", ".bmp" };
    private static readonly HashSet<string> AudioExts = new(StringComparer.OrdinalIgnoreCase)
        { ".ogg", ".wav", ".mp3" };
    private static readonly HashSet<string> VideoExts = new(StringComparer.OrdinalIgnoreCase)
        { ".mp4", ".webm" };

    public static SkinArchiveInspectionResult Inspect(string zipPath)
    {
        if (string.IsNullOrWhiteSpace(zipPath) || !File.Exists(zipPath))
            throw new FileNotFoundException("找不到指定的压缩包。", zipPath);
        if (!zipPath.EndsWith(".zip", StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("仅支持识别 .zip 格式的资源压缩包。");

        var info = new FileInfo(zipPath);
        using var archive = CompatZipArchive.OpenRead(zipPath);

        var entries = archive.Entries
            .Where(e => !string.IsNullOrEmpty(e.Name) && !e.FullName.EndsWith('/'))
            .Select(e => (Entry: e, Path: e.FullName.Replace('\\', '/').TrimStart('/')))
            .Where(x => x.Path.Length > 0 && !IsSystemJunk(x.Path))
            .ToList();

        if (entries.Count == 0)
            throw new InvalidDataException("压缩包内没有任何文件。");

        foreach (var (_, rel) in entries)
        {
            if (rel.StartsWith('/') || rel.Contains(':') || rel.Split('/').Any(s => s is ".." or "."))
                throw new InvalidDataException($"压缩包包含不安全的路径：{rel}");
        }

        var result = new SkinArchiveInspectionResult
        {
            FilePath = Path.GetFullPath(zipPath),
            FileName = Path.GetFileName(zipPath),
            FileSize = info.Length,
            FileCount = entries.Count,
            Name = Path.GetFileNameWithoutExtension(zipPath)
        };

        // 1. 提取 resource.json 与 LICENSE*
        var resourceEntry = entries.FirstOrDefault(x =>
            Path.GetFileName(x.Path).Equals("resource.json", StringComparison.OrdinalIgnoreCase));
        string declaredType = "";
        if (resourceEntry.Entry is not null && resourceEntry.Entry.Length is > 0 and <= 512 * 1024)
        {
            result.HasResourceJson = true;
            try
            {
                using var doc = JsonDocument.Parse(ReadText(resourceEntry.Entry));
                var root = doc.RootElement;
                var parsedMeta = new ResourcePackageMetadata();
                ResourcePackageManifestWriter.ApplyManifestJson(parsedMeta, root);
                if (!string.IsNullOrWhiteSpace(parsedMeta.Name)) result.Name = parsedMeta.Name;
                result.Author = parsedMeta.Author;
                result.Version = parsedMeta.Version;
                result.Summary = parsedMeta.Summary;
                result.License = parsedMeta.License;
                if (TryGetStringIgnoreCase(root, "type", out var rawType))
                    declaredType = rawType.Trim().ToLowerInvariant();
            }
            catch
            {
                result.Warnings.Add("resource.json 解析失败，将改按包内目录结构识别类型。");
            }
        }

        var licenseEntry = entries
            .Where(x => ResourcePackageManifestWriter.LicenseFileCandidates.Any(c =>
                Path.GetFileName(x.Path).Equals(c, StringComparison.OrdinalIgnoreCase)))
            .OrderBy(x => x.Path.Count(ch => ch == '/'))
            .FirstOrDefault();
        if (licenseEntry.Entry is not null && licenseEntry.Entry.Length is > 0 and <= 256 * 1024)
        {
            result.LicenseText = ReadText(licenseEntry.Entry).Trim();
            if (string.IsNullOrWhiteSpace(result.License))
                result.License = LicenseCatalog.DetectLicenseId(result.LicenseText);
        }

        ApplyLicenseDescription(result);

        // 2. 扫描结构特征
        var dllFiles = entries.Where(x => x.Path.EndsWith(".dll", StringComparison.OrdinalIgnoreCase)).ToList();
        if (dllFiles.Count > 0)
        {
            result.DetectedType = "mod_dll";
            result.TypeLabel = "代码模组 (DLL)";
            result.CanImport = false;
            result.Reason = $"检测到托管/原生模块（{Path.GetFileName(dllFiles[0].Path)}），这属于功能模组而不是皮肤资源包。";
            result.Warnings.Add("请前往「模组」页面导入该功能模组包。");
            return result;
        }

        var charScheme = entries.FirstOrDefault(x => Path.GetFileName(x.Path).Equals("character-scheme.json", StringComparison.OrdinalIgnoreCase));
        var charSkin = entries.FirstOrDefault(x => Path.GetFileName(x.Path).Equals("character-skin.json", StringComparison.OrdinalIgnoreCase));
        var cpManifest = entries.FirstOrDefault(x => Path.GetFileName(x.Path).Equals("manifest.json", StringComparison.OrdinalIgnoreCase));
        var cpContent = entries.FirstOrDefault(x => Path.GetFileName(x.Path).Equals("content.json", StringComparison.OrdinalIgnoreCase));
        var audioScheme = entries.FirstOrDefault(x =>
            Path.GetFileName(x.Path).Equals("audio-scheme.json", StringComparison.OrdinalIgnoreCase)
            || Path.GetFileName(x.Path).Equals("scheme.json", StringComparison.OrdinalIgnoreCase));
        var skinJson = entries.FirstOrDefault(x => Path.GetFileName(x.Path).Equals("skin.json", StringComparison.OrdinalIgnoreCase));
        var prismPack = entries.FirstOrDefault(x => Path.GetFileName(x.Path).Equals("prism-pack.json", StringComparison.OrdinalIgnoreCase));
        var modJson = entries.FirstOrDefault(x => Path.GetFileName(x.Path).Equals("mod.json", StringComparison.OrdinalIgnoreCase));
        var replaceTxt = entries.FirstOrDefault(x => Path.GetFileName(x.Path).Equals("replace.txt", StringComparison.OrdinalIgnoreCase));
        var homepageJson = entries.FirstOrDefault(x => Path.GetFileName(x.Path).Equals("homepage.json", StringComparison.OrdinalIgnoreCase));

        var bundles = entries.Where(x => x.Path.EndsWith(".bundle", StringComparison.OrdinalIgnoreCase)).ToList();
        var patches = entries.Where(x => Path.GetFileName(x.Path).Contains(".patch.", StringComparison.OrdinalIgnoreCase)).ToList();
        var cardAnims = entries.Where(x => x.Path.EndsWith(".cardanim", StringComparison.OrdinalIgnoreCase)).ToList();
        var cardImages = entries.Where(x => IsCardFileName(Path.GetFileName(x.Path))).ToList();
        var images = entries.Where(x =>
            ImageExts.Contains(Path.GetExtension(x.Path))
            && !x.Path.Contains(".frames/", StringComparison.OrdinalIgnoreCase)).ToList();
        var audios = entries.Where(x => AudioExts.Contains(Path.GetExtension(x.Path))).ToList();
        var videos = entries.Where(x => VideoExts.Contains(Path.GetExtension(x.Path))).ToList();

        // 3. 判定最终类别（resource.json / ContentPatcher 优先，其次按内容结构）
        if ((declaredType == "content_pack" || (cpManifest.Entry is not null && cpContent.Entry is not null))
            && cpContent.Entry is not null)
        {
            result.DetectedType = "content_pack";
            result.TypeLabel = "Content Patcher 内容包";
            result.TargetTab = "contentPatcher";
            result.CanImport = true;
            if (cpManifest.Entry is not null && cpManifest.Entry.Length is > 0 and <= 512 * 1024)
            {
                try
                {
                    using var mDoc = JsonDocument.Parse(ReadText(cpManifest.Entry));
                    var mr = mDoc.RootElement;
                    if (TryGetStringIgnoreCase(mr, "Name", out var n) && !string.IsNullOrWhiteSpace(n)) result.Name = n;
                    if (TryGetStringIgnoreCase(mr, "Author", out var a) && string.IsNullOrWhiteSpace(result.Author)) result.Author = a;
                    if (TryGetStringIgnoreCase(mr, "Version", out var v) && string.IsNullOrWhiteSpace(result.Version)) result.Version = v;
                    if (TryGetStringIgnoreCase(mr, "Description", out var d) && string.IsNullOrWhiteSpace(result.Summary)) result.Summary = d;
                }
                catch { }
            }
            int ruleCount = 0;
            try
            {
                using var cDoc = JsonDocument.Parse(ReadText(cpContent.Entry));
                if (cDoc.RootElement.TryGetProperty("Changes", out var ch) && ch.ValueKind == JsonValueKind.Array)
                    ruleCount = ch.GetArrayLength();
            }
            catch { }
            result.SubKind = "Content Patcher 内容包";
            result.Reason = $"检测到 manifest.json 与 content.json（包含 {ruleCount} 条资源补丁规则）。";
            result.Highlights.Add($"{ruleCount} 条补丁规则");
            if (result.HasResourceJson) result.Highlights.Add("含 resource.json");
            if (!string.IsNullOrWhiteSpace(result.LicenseText)) result.Highlights.Add("含许可证全文");
            return result;
        }

        var detected = ResolveType(
            declaredType,
            charScheme.Entry is not null,
            charSkin.Entry is not null,
            audioScheme.Entry is not null,
            skinJson.Entry is not null,
            prismPack.Entry is not null || modJson.Entry is not null || replaceTxt.Entry is not null,
            homepageJson.Entry is not null,
            bundles.Count,
            patches.Count,
            cardImages.Count,
            cardAnims.Count,
            audios.Count,
            videos.Count,
            images.Count);

        switch (detected)
        {
            case "character_skin":
                result.DetectedType = "character_skin";
                result.TypeLabel = "角色皮肤";
                result.TargetTab = "characters";
                result.CanImport = true;
                if (charScheme.Entry is not null)
                {
                    result.SubKind = "多角色皮肤方案";
                    var (schemeName, ruleCount, heroCount) = ReadCharacterSchemeSummary(charScheme.Entry);
                    if (!result.HasResourceJson && !string.IsNullOrWhiteSpace(schemeName))
                        result.Name = schemeName;
                    result.Reason = $"检测到 character-scheme.json（包含 {heroCount} 位角色、{ruleCount} 条替换规则）。";
                    result.Highlights.Add($"{heroCount} 位角色");
                    result.Highlights.Add($"{ruleCount} 条规则");
                }
                else
                {
                    result.SubKind = "单角色皮肤包";
                    var (skinName, heroId) = charSkin.Entry is not null ? ReadCharacterSkinSummary(charSkin.Entry) : ("", 0);
                    if (!result.HasResourceJson && !string.IsNullOrWhiteSpace(skinName))
                        result.Name = skinName;
                    result.Reason = heroId > 0
                        ? $"检测到 character-skin.json（目标角色 #{heroId}）。"
                        : "检测到单角色皮肤清单 character-skin.json。";
                    if (heroId > 0) result.Highlights.Add($"角色 #{heroId}");
                }
                break;

            case "audio_skin":
                result.DetectedType = "audio_skin";
                result.TypeLabel = "音效皮肤";
                result.TargetTab = "audio";
                result.CanImport = true;
                if (audioScheme.Entry is not null)
                {
                    var (schemeName, ruleCount) = ReadAudioSchemeSummary(audioScheme.Entry);
                    if (!result.HasResourceJson && !string.IsNullOrWhiteSpace(schemeName))
                        result.Name = schemeName;
                    result.Reason = $"检测到 {Path.GetFileName(audioScheme.Path)}（{ruleCount} 条语音/音效规则，{audios.Count} 个音频文件）。";
                    result.Highlights.Add($"{ruleCount} 条规则");
                }
                else
                {
                    result.Reason = $"检测到 {audios.Count} 个音频文件（OGG/WAV/MP3）。";
                }
                if (audios.Count > 0) result.Highlights.Add($"{audios.Count} 个音频文件");
                break;

            case "card_skin":
                result.DetectedType = "card_skin";
                result.TypeLabel = "卡面皮肤";
                result.TargetTab = "cards";
                result.CanImport = true;
                if (skinJson.Entry is not null && !result.HasResourceJson)
                {
                    try
                    {
                        using var doc = JsonDocument.Parse(ReadText(skinJson.Entry));
                        if (TryGetStringIgnoreCase(doc.RootElement, "name", out var sName) && sName.Length > 0)
                            result.Name = sName;
                        if (TryGetStringIgnoreCase(doc.RootElement, "author", out var sAuthor) && string.IsNullOrWhiteSpace(result.Author))
                            result.Author = sAuthor;
                    }
                    catch { }
                }
                var cardTotal = cardImages.Count > 0 ? cardImages.Count : images.Count;
                result.Reason = skinJson.Entry is not null
                    ? $"检测到卡面清单 skin.json（含 {cardTotal} 张卡面图{(cardAnims.Count > 0 ? $"、{cardAnims.Count} 个动态卡面" : "")}）。"
                    : $"检测到标准卡面资源命名（{cardTotal} 张卡面{(cardAnims.Count > 0 ? $"、{cardAnims.Count} 个 .cardanim" : "")}）。";
                if (cardTotal > 0) result.Highlights.Add($"{cardTotal} 张卡面");
                if (cardAnims.Count > 0) result.Highlights.Add($"{cardAnims.Count} 个动态卡面");
                break;

            case "rml_bundle":
                result.DetectedType = "rml_bundle";
                result.TypeLabel = "Bundle 资源包";
                result.TargetTab = "resource";
                result.CanImport = true;
                var reasons = new List<string>();
                if (bundles.Count > 0)
                {
                    reasons.Add($"{bundles.Count} 个 .bundle 文件");
                    result.Highlights.Add($"{bundles.Count} 个 .bundle");
                }
                if (patches.Count > 0)
                {
                    reasons.Add($"{patches.Count} 个 .patch 补丁");
                    result.Highlights.Add($"{patches.Count} 个补丁");
                }
                if (prismPack.Entry is not null) reasons.Add("prism-pack.json");
                else if (modJson.Entry is not null) reasons.Add("mod.json");
                else if (replaceTxt.Entry is not null) reasons.Add("replace.txt");
                if (images.Count > 0)
                {
                    var sampleImg = Path.GetFileName(images[0].Path);
                    result.Highlights.Add(images.Count == 1 ? $"附图：{sampleImg}" : $"{images.Count} 张附图");
                }
                result.Reason = $"检测到 {string.Join("、", reasons)}，属于 Prism Bundle 资源替换包。";
                break;

            case "home_background":
                result.DetectedType = "home_background";
                result.TypeLabel = "主页背景";
                result.TargetTab = "homebg";
                result.CanImport = true;
                if (videos.Count > 0 && images.Count > 0)
                    result.Reason = $"检测到主页背景视频（{Path.GetFileName(videos[0].Path)}）与回退图片（{Path.GetFileName(images[0].Path)}）。";
                else if (videos.Count > 0)
                    result.Reason = $"检测到主页动态视频背景（{Path.GetFileName(videos[0].Path)}）。";
                else
                    result.Reason = $"检测到主页静态背景图片（{Path.GetFileName(images[0].Path)}）。";
                if (videos.Count > 0) result.Highlights.Add("含视频背景");
                if (images.Count > 0) result.Highlights.Add("含静态背景图");
                break;

            default:
                result.DetectedType = "unknown";
                result.TypeLabel = "无法自动识别";
                result.CanImport = false;
                result.Reason = "未在压缩包内找到卡面、音效、角色皮肤、主页背景或 .bundle 资源特征。";
                result.Warnings.Add("可检查压缩包结构，或前往对应子页签手动导入。");
                break;
        }

        if (result.HasResourceJson)
            result.Highlights.Add("含 resource.json");
        if (!string.IsNullOrWhiteSpace(result.LicenseText))
            result.Highlights.Add("含许可证全文");

        return result;
    }

    private static string ResolveType(
        string declaredType,
        bool hasCharScheme,
        bool hasCharSkin,
        bool hasAudioScheme,
        bool hasSkinJson,
        bool hasBundleManifest,
        bool hasHomepageJson,
        int bundleCount,
        int patchCount,
        int cardImageCount,
        int cardAnimCount,
        int audioCount,
        int videoCount,
        int imageCount)
    {
        if (declaredType is "card_skin" or "character_skin" or "audio_skin" or "home_background" or "rml_bundle")
            return declaredType;

        if (hasCharScheme || hasCharSkin) return "character_skin";
        if (hasAudioScheme) return "audio_skin";
        if (hasBundleManifest || bundleCount > 0 || patchCount > 0) return "rml_bundle";
        if (hasSkinJson || cardImageCount > 0 || cardAnimCount > 0) return "card_skin";
        if (hasHomepageJson || videoCount > 0) return "home_background";
        if (audioCount > 0 && imageCount == 0) return "audio_skin";
        if (imageCount == 1) return "home_background";
        if (imageCount > 1) return "card_skin";
        return "unknown";
    }

    private static void ApplyLicenseDescription(SkinArchiveInspectionResult result)
    {
        var preset = LicenseCatalog.FindPreset(result.License);
        if (preset is not null)
        {
            result.LicenseTitle = preset.Title;
            result.LicenseSummary = preset.Summary;
            result.LicenseBadges = preset.Badges.ToList();
        }
        else if (!string.IsNullOrWhiteSpace(result.License))
        {
            result.LicenseTitle = result.License;
            result.LicenseSummary = "作者声明的自定义许可协议，请阅读下方条款全文。";
        }
        else if (!string.IsNullOrWhiteSpace(result.LicenseText))
        {
            result.LicenseTitle = "自定义许可证条款";
            result.LicenseSummary = "已从压缩包内读取许可证全文，请阅读下方条款。";
        }
    }

    private static bool IsCardFileName(string fileName)
        => fileName.StartsWith("UT_HandCard_", StringComparison.OrdinalIgnoreCase)
           || fileName.StartsWith("UT_Destiny_", StringComparison.OrdinalIgnoreCase)
           || fileName.StartsWith("UT_MapEvent_", StringComparison.OrdinalIgnoreCase)
           || fileName.StartsWith("UT_Event_", StringComparison.OrdinalIgnoreCase)
           || fileName.StartsWith("UT_Item_AltArt_", StringComparison.OrdinalIgnoreCase)
           || fileName.StartsWith("UT_IAltArt_", StringComparison.OrdinalIgnoreCase);

    private static bool IsSystemJunk(string path)
        => path.StartsWith("__MACOSX/", StringComparison.OrdinalIgnoreCase)
           || Path.GetFileName(path).Equals(".DS_Store", StringComparison.OrdinalIgnoreCase)
           || Path.GetFileName(path).Equals("Thumbs.db", StringComparison.OrdinalIgnoreCase);

    private static string ReadText(ZipArchiveEntry entry)
    {
        using var stream = entry.Open();
        using var reader = new StreamReader(stream, Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
        return reader.ReadToEnd();
    }

    private static (string Name, int Rules, int Heroes) ReadCharacterSchemeSummary(ZipArchiveEntry entry)
    {
        try
        {
            using var doc = JsonDocument.Parse(ReadText(entry));
            var root = doc.RootElement;
            TryGetStringIgnoreCase(root, "name", out var name);
            var heroes = new HashSet<int>();
            var ruleCount = 0;
            if (TryGetPropIgnoreCase(root, "rules", out var rules) && rules.ValueKind == JsonValueKind.Array)
            {
                foreach (var r in rules.EnumerateArray())
                {
                    ruleCount++;
                    if (TryGetPropIgnoreCase(r, "heroId", out var hEl) && hEl.TryGetInt32(out var hid) && hid > 0)
                        heroes.Add(hid);
                }
            }
            return (name, ruleCount, heroes.Count);
        }
        catch { return ("", 0, 0); }
    }

    private static (string Name, int HeroId) ReadCharacterSkinSummary(ZipArchiveEntry entry)
    {
        try
        {
            using var doc = JsonDocument.Parse(ReadText(entry));
            var root = doc.RootElement;
            TryGetStringIgnoreCase(root, "name", out var name);
            var heroId = TryGetPropIgnoreCase(root, "heroId", out var hEl) && hEl.TryGetInt32(out var hid) ? hid : 0;
            return (name, heroId);
        }
        catch { return ("", 0); }
    }

    private static (string Name, int Rules) ReadAudioSchemeSummary(ZipArchiveEntry entry)
    {
        try
        {
            using var doc = JsonDocument.Parse(ReadText(entry));
            var root = doc.RootElement;
            TryGetStringIgnoreCase(root, "name", out var name);
            var ruleCount = TryGetPropIgnoreCase(root, "rules", out var rules) && rules.ValueKind == JsonValueKind.Array
                ? rules.GetArrayLength()
                : 0;
            return (name, ruleCount);
        }
        catch { return ("", 0); }
    }

    private static bool TryGetPropIgnoreCase(JsonElement obj, string name, out JsonElement value)
    {
        if (obj.ValueKind == JsonValueKind.Object)
        {
            if (obj.TryGetProperty(name, out value)) return true;
            foreach (var p in obj.EnumerateObject())
            {
                if (p.Name.Equals(name, StringComparison.OrdinalIgnoreCase))
                {
                    value = p.Value;
                    return true;
                }
            }
        }
        value = default;
        return false;
    }

    private static bool TryGetStringIgnoreCase(JsonElement obj, string name, out string value)
    {
        if (TryGetPropIgnoreCase(obj, name, out var el) && el.ValueKind == JsonValueKind.String)
        {
            value = el.GetString()?.Trim() ?? "";
            return true;
        }
        value = "";
        return false;
    }
}
