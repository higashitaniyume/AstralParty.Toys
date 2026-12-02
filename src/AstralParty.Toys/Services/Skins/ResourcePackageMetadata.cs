#nullable enable
using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace AstralParty.Toys.Services.Skins;

public sealed class ResourcePackageCredit
{
    public string Role { get; set; } = "other";
    public string Name { get; set; } = "";
    public string Url { get; set; } = "";
    public string Note { get; set; } = "";
}

public sealed class ResourcePackageMetadata
{
    public string Id { get; set; } = "";
    public string Type { get; set; } = "";
    public string Version { get; set; } = "1.0.0";
    public string Name { get; set; } = "";
    public string Summary { get; set; } = "";
    public string Description { get; set; } = "";
    public string Author { get; set; } = "";
    public List<string> Tags { get; set; } = [];
    public string ContentRating { get; set; } = "general";
    public string License { get; set; } = "";
    public string LicenseText { get; set; } = "";
    public string RepositoryUrl { get; set; } = "";
    public string GameVersion { get; set; } = "3.3.0";
    public List<string> Platforms { get; set; } = ["windows"];
    public List<ResourcePackageCredit> Credits { get; set; } = [];
    public List<string> Previews { get; set; } = [];
    public List<string> AvailableImages { get; set; } = [];
}

public sealed record LicenseBadgeInfo(string Label, string Tone);

public sealed record LicensePresetInfo(
    string Id,
    string Title,
    string Summary,
    IReadOnlyList<LicenseBadgeInfo> Badges,
    string Template);

public static class LicenseCatalog
{
    private static readonly Regex SpdxRegex = new(
        @"SPDX-License-Identifier:\s*(?<id>[^\r\n*/]+)",
        RegexOptions.CultureInvariant);

    public static readonly IReadOnlyList<LicensePresetInfo> Presets =
    [
        new(
            "CC-BY-NC-4.0",
            "知识共享 署名-非商业性使用 4.0 (CC BY-NC 4.0)",
            "允许自由分享与二次改编，但必须保留原作者署名，且不得用于任何商业用途。",
            [
                new("需保留署名", "warn"),
                new("禁止商业用途", "deny"),
                new("允许自由分享", "allow"),
                new("允许二次修改", "allow")
            ],
            """
            SPDX-License-Identifier: CC-BY-NC-4.0

            Creative Commons Attribution-NonCommercial 4.0 International (CC BY-NC 4.0)

            您可以在遵守以下条款的前提下自由复制、分发、展示与改编本资源包：
            1. 署名（Attribution）：您必须给出适当的署名，提供指向本许可协议的链接，并标明是否对原始作品作了修改。
            2. 非商业性使用（NonCommercial）：您不得将本作品用于商业目的或盈利性分发。
            3. 不得添加附加限制：您不得适用法律术语或技术措施从而限制其他人做许可协议允许的事情。

            完整条款见：https://creativecommons.org/licenses/by-nc/4.0/legalcode
            """.Trim()),
        new(
            "CC-BY-4.0",
            "知识共享 署名 4.0 (CC BY 4.0)",
            "允许在保留原作者署名的前提下自由分享、修改并用于任意合法用途。",
            [
                new("需保留署名", "warn"),
                new("允许分享与修改", "allow"),
                new("允许商业用途", "allow")
            ],
            """
            SPDX-License-Identifier: CC-BY-4.0

            Creative Commons Attribution 4.0 International (CC BY 4.0)

            您可以自由共享（以任何媒介或格式复制和再分发本作品）与演绎（修改、转换或以本作品为基础进行创作），只要您遵守许可条款中的署名要求：提供适当的署名、许可协议链接并说明是否作出了修改。

            完整条款见：https://creativecommons.org/licenses/by/4.0/legalcode
            """.Trim()),
        new(
            "CC0-1.0",
            "知识共享 公共领域贡献声明 (CC0 1.0)",
            "作者放弃著作权范围内的全部权利，可自由使用、修改与再分发。",
            [
                new("无需署名", "allow"),
                new("允许商用", "allow"),
                new("允许修改与再分发", "allow")
            ],
            """
            SPDX-License-Identifier: CC0-1.0

            Creative Commons CC0 1.0 Universal (Public Domain Dedication)

            作者在法律允许的最大范围内放弃对本作品的所有著作权及相关权利，任何人均可出于任何目的复制、修改、分发和展示本作品，无需另行征得许可。
            """.Trim()),
        new(
            "MIT",
            "MIT 许可证 (MIT License)",
            "宽松开源许可，允许使用、复制、修改、合并、发布与分发，仅需保留版权与许可声明。",
            [
                new("需保留版权声明", "warn"),
                new("允许商用与修改", "allow"),
                new("不提供担保", "warn")
            ],
            """
            SPDX-License-Identifier: MIT

            MIT License

            Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Package"), to deal in the Package without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Package, subject to the following conditions:

            The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Package.

            THE PACKAGE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.
            """.Trim()),
        new(
            "Apache-2.0",
            "Apache 2.0 许可证",
            "允许自由使用、修改与再分发，需保留版权声明、声明修改记录并附带专利授权。",
            [
                new("需保留声明与改动说明", "warn"),
                new("允许商用与修改", "allow"),
                new("含专利授权", "allow")
            ],
            """
            SPDX-License-Identifier: Apache-2.0

            Apache License, Version 2.0

            Licensed under the Apache License, Version 2.0 (the "License");
            you may not use this file except in compliance with the License.
            You may obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0
            """.Trim()),
        new(
            "All-Rights-Reserved",
            "保留所有权利 (All Rights Reserved)",
            "仅限个人下载体验使用；未经原作者明确授权，禁止二次修改、倒卖或在其他平台重新分发。",
            [
                new("仅限个人使用", "warn"),
                new("禁止二次分发", "deny"),
                new("禁止商业用途", "deny")
            ],
            """
            SPDX-License-Identifier: All-Rights-Reserved

            All Rights Reserved（保留所有权利）

            1. 本资源包仅供玩家个人免费下载并在《吉星派对》本地游戏客户端中使用。
            2. 未经原作者书面许可，禁止对本资源包内的美术、音频或打包文件进行二次修改、拆包复用、转售或在其他站点/群聊二次打包分发。
            """.Trim())
    ];

    public static LicensePresetInfo? FindPreset(string? licenseId)
    {
        var clean = (licenseId ?? "").Trim();
        if (clean.Length == 0) return null;
        return Presets.FirstOrDefault(p => p.Id.Equals(clean, StringComparison.OrdinalIgnoreCase));
    }

    public static string DetectLicenseId(string? licenseText)
    {
        if (string.IsNullOrWhiteSpace(licenseText)) return "";
        var head = licenseText.Length > 4096 ? licenseText[..4096] : licenseText;
        var match = SpdxRegex.Match(head);
        if (match.Success)
            return match.Groups["id"].Value.Trim();

        if (head.Contains("Attribution-NonCommercial 4.0", StringComparison.OrdinalIgnoreCase)
            || head.Contains("CC BY-NC 4.0", StringComparison.OrdinalIgnoreCase))
            return "CC-BY-NC-4.0";
        if (head.Contains("Attribution 4.0 International", StringComparison.OrdinalIgnoreCase)
            || head.Contains("CC BY 4.0", StringComparison.OrdinalIgnoreCase))
            return "CC-BY-4.0";
        if (head.Contains("CC0 1.0 Universal", StringComparison.OrdinalIgnoreCase))
            return "CC0-1.0";
        if (head.Contains("Permission is hereby granted, free of charge", StringComparison.OrdinalIgnoreCase))
            return "MIT";
        if (head.Contains("Apache License, Version 2.0", StringComparison.OrdinalIgnoreCase))
            return "Apache-2.0";
        if (head.Contains("All Rights Reserved", StringComparison.OrdinalIgnoreCase))
            return "All-Rights-Reserved";
        return "";
    }
}

public static partial class ResourcePackageManifestWriter
{
    public static readonly string[] LicenseFileCandidates =
        ["LICENSE.txt", "LICENSE.md", "LICENSE", "COPYING.txt", "COPYING.md", "COPYING"];

    public static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    [GeneratedRegex("^[A-Za-z_][A-Za-z0-9_.-]{1,63}$", RegexOptions.CultureInvariant)]
    private static partial Regex ResourceIdPattern();

    public static string SanitizeResourceId(string? raw, string fallbackSeed)
    {
        var trimmed = (raw ?? "").Trim();
        if (ResourceIdPattern().IsMatch(trimmed))
            return trimmed;

        var sb = new StringBuilder(trimmed.Length);
        foreach (var ch in trimmed)
        {
            if (char.IsAsciiLetterOrDigit(ch) || ch is '_' or '-' or '.')
                sb.Append(char.ToLowerInvariant(ch));
            else if (sb.Length > 0 && sb[^1] != '_')
                sb.Append('_');
        }

        var cleaned = sb.ToString().Trim('.', '-', '_');
        if (cleaned.Length >= 2 && (char.IsAsciiLetter(cleaned[0]) || cleaned[0] == '_'))
            return cleaned.Length > 64 ? cleaned[..64] : cleaned;

        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(string.IsNullOrEmpty(fallbackSeed) ? "resource" : fallbackSeed));
        return "res_" + Convert.ToHexString(hash)[..10].ToLowerInvariant();
    }

    public static string NormalizeVersion(string? raw)
    {
        var v = (raw ?? "").Trim();
        if (v.Length == 0) return "1.0.0";
        return Regex.IsMatch(v, @"^\d+\.\d+\.\d+([+-][0-9A-Za-z.-]+)?$") ? v : "1.0.0";
    }

    public static bool IsIgnoredPackageDocOrPreview(string relativePath)
    {
        var norm = (relativePath ?? "").Replace('\\', '/').TrimStart('/');
        if (norm.Length == 0) return false;
        var fileName = Path.GetFileName(norm);
        return fileName.Equals("resource.json", StringComparison.OrdinalIgnoreCase)
               || fileName.Equals("LICENSE", StringComparison.OrdinalIgnoreCase)
               || fileName.StartsWith("LICENSE.", StringComparison.OrdinalIgnoreCase)
               || fileName.Equals("COPYING", StringComparison.OrdinalIgnoreCase)
               || fileName.StartsWith("COPYING.", StringComparison.OrdinalIgnoreCase)
               || fileName.StartsWith("README.", StringComparison.OrdinalIgnoreCase)
               || fileName.Equals("README", StringComparison.OrdinalIgnoreCase)
               || fileName.StartsWith("CHANGELOG.", StringComparison.OrdinalIgnoreCase)
               || fileName.Equals("CHANGELOG", StringComparison.OrdinalIgnoreCase)
               || norm.StartsWith("previews/", StringComparison.OrdinalIgnoreCase);
    }

    public static ResourcePackageMetadata ReadFromDirectory(
        string directory,
        string resourceType,
        string fallbackId,
        string fallbackName,
        IReadOnlyList<string>? availableImages = null)
    {
        var meta = new ResourcePackageMetadata
        {
            Id = SanitizeResourceId(fallbackId, fallbackName + "\n" + fallbackId),
            Type = resourceType,
            Version = "1.0.0",
            Name = fallbackName,
            Platforms = ["windows"],
            AvailableImages = availableImages?.ToList() ?? []
        };

        var resourceJsonPath = Path.Combine(directory, "resource.json");
        if (File.Exists(resourceJsonPath))
        {
            try
            {
                using var doc = JsonDocument.Parse(File.ReadAllText(resourceJsonPath, Encoding.UTF8));
                ApplyManifestJson(meta, doc.RootElement);
            }
            catch
            {
                // 解析失败时使用默认回退值
            }
        }

        foreach (var cand in LicenseFileCandidates)
        {
            var licPath = Path.Combine(directory, cand);
            if (!File.Exists(licPath)) continue;
            try
            {
                var info = new FileInfo(licPath);
                if (info.Length is > 0 and <= 256 * 1024)
                {
                    meta.LicenseText = File.ReadAllText(licPath, Encoding.UTF8);
                    if (string.IsNullOrWhiteSpace(meta.License))
                        meta.License = LicenseCatalog.DetectLicenseId(meta.LicenseText);
                    break;
                }
            }
            catch
            {
                // 忽略单文件读取失败
            }
        }

        if (string.IsNullOrWhiteSpace(meta.Id))
            meta.Id = SanitizeResourceId(fallbackId, fallbackName);
        if (string.IsNullOrWhiteSpace(meta.Name))
            meta.Name = fallbackName;
        if (meta.Platforms.Count == 0)
            meta.Platforms = ["windows"];
        return meta;
    }

    public static void SaveToDirectory(string directory, ResourcePackageMetadata metadata)
    {
        Directory.CreateDirectory(directory);
        var normalized = NormalizeForType(metadata, metadata.Type, metadata.Id, metadata.Name);
        var json = BuildResourceJsonString(normalized, null, null);
        WriteAtomicUtf8(Path.Combine(directory, "resource.json"), json);

        var licensePath = Path.Combine(directory, "LICENSE.txt");
        if (!string.IsNullOrWhiteSpace(normalized.LicenseText))
        {
            WriteAtomicUtf8(licensePath, normalized.LicenseText.TrimEnd() + "\n");
        }
        else if (File.Exists(licensePath))
        {
            File.Delete(licensePath);
        }
    }

    public static ResourcePackageMetadata NormalizeForType(
        ResourcePackageMetadata? input,
        string resourceType,
        string fallbackId,
        string fallbackName)
    {
        var m = input ?? new ResourcePackageMetadata();
        var cleanName = string.IsNullOrWhiteSpace(m.Name) ? fallbackName : m.Name.Trim();
        var cleanId = SanitizeResourceId(string.IsNullOrWhiteSpace(m.Id) ? fallbackId : m.Id, cleanName + "\n" + fallbackId);
        var licenseText = (m.LicenseText ?? "").Trim();
        var license = (m.License ?? "").Trim();
        if (license.Length == 0 && licenseText.Length > 0)
            license = LicenseCatalog.DetectLicenseId(licenseText);

        var platforms = m.Platforms
            .Where(p => p.Equals("windows", StringComparison.OrdinalIgnoreCase) || p.Equals("android", StringComparison.OrdinalIgnoreCase))
            .Select(p => p.ToLowerInvariant())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        if (platforms.Count == 0) platforms = ["windows"];

        return new ResourcePackageMetadata
        {
            Id = cleanId,
            Type = resourceType,
            Version = NormalizeVersion(m.Version),
            Name = cleanName,
            Summary = (m.Summary ?? "").Trim(),
            Description = (m.Description ?? "").Trim(),
            Author = (m.Author ?? "").Trim(),
            Tags = m.Tags.Where(t => !string.IsNullOrWhiteSpace(t)).Select(t => t.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).Take(16).ToList(),
            ContentRating = m.ContentRating?.Trim().ToLowerInvariant() is "suggestive" or "mature" ? m.ContentRating.Trim().ToLowerInvariant() : "general",
            License = license,
            LicenseText = licenseText,
            RepositoryUrl = (m.RepositoryUrl ?? "").Trim(),
            GameVersion = string.IsNullOrWhiteSpace(m.GameVersion) ? "3.3.0" : m.GameVersion.Trim(),
            Platforms = platforms,
            Credits = m.Credits
                .Where(c => !string.IsNullOrWhiteSpace(c.Name))
                .Select(c => new ResourcePackageCredit
                {
                    Role = string.IsNullOrWhiteSpace(c.Role) ? "other" : c.Role.Trim().ToLowerInvariant(),
                    Name = c.Name.Trim(),
                    Url = (c.Url ?? "").Trim(),
                    Note = (c.Note ?? "").Trim()
                })
                .Take(24)
                .ToList(),
            Previews = m.Previews.Where(p => !string.IsNullOrWhiteSpace(p)).Select(p => p.Replace('\\', '/').TrimStart('/')).Distinct(StringComparer.OrdinalIgnoreCase).Take(8).ToList(),
            AvailableImages = m.AvailableImages
        };
    }

    public static string BuildResourceJsonString(
        ResourcePackageMetadata meta,
        Dictionary<string, object?>? typeMeta,
        IReadOnlyList<string>? requiredModIds)
    {
        var modDeps = (requiredModIds ?? [])
            .Where(id => !string.IsNullOrWhiteSpace(id))
            .Select(id => new Dictionary<string, object?> { ["id"] = id })
            .ToList();

        var docObj = new Dictionary<string, object?>
        {
            ["schemaVersion"] = 1,
            ["id"] = meta.Id,
            ["type"] = meta.Type,
            ["version"] = meta.Version,
            ["name"] = meta.Name,
            ["summary"] = string.IsNullOrWhiteSpace(meta.Summary) ? meta.Name : meta.Summary,
            ["description"] = meta.Description,
            ["author"] = meta.Author,
            ["tags"] = meta.Tags,
            ["contentRating"] = meta.ContentRating,
            ["license"] = meta.License,
            ["repositoryUrl"] = string.IsNullOrWhiteSpace(meta.RepositoryUrl) ? null : meta.RepositoryUrl,
            ["credits"] = meta.Credits.Count > 0 ? meta.Credits : null,
            ["compatibility"] = new Dictionary<string, object?>
            {
                ["gameVersion"] = meta.GameVersion,
                ["platforms"] = meta.Platforms,
                ["dependencies"] = new Dictionary<string, object?>
                {
                    ["mods"] = modDeps,
                    ["resources"] = Array.Empty<object>()
                }
            },
            ["previews"] = meta.Previews.Count > 0 ? meta.Previews : null,
            ["docs"] = !string.IsNullOrWhiteSpace(meta.LicenseText)
                ? new Dictionary<string, object?> { ["license"] = "LICENSE.txt" }
                : null,
            ["meta"] = typeMeta
        };

        return JsonSerializer.Serialize(docObj, JsonOptions) + "\n";
    }

    public static void WriteMetadataEntriesToZip(
        ZipArchive archive,
        string entryPrefix,
        ResourcePackageMetadata meta,
        Dictionary<string, object?>? typeMeta,
        IReadOnlyList<string>? requiredModIds)
    {
        var prefix = string.IsNullOrEmpty(entryPrefix) ? "" : entryPrefix.TrimEnd('/') + "/";
        var json = BuildResourceJsonString(meta, typeMeta, requiredModIds);
        WriteZipTextEntry(archive, prefix + "resource.json", json);

        if (!string.IsNullOrWhiteSpace(meta.LicenseText))
            WriteZipTextEntry(archive, prefix + "LICENSE.txt", meta.LicenseText.TrimEnd() + "\n");
    }

    public static void WriteZipTextEntry(ZipArchive archive, string entryName, string content)
    {
        var entry = archive.CreateEntry(entryName, CompressionLevel.Optimal);
        using var writer = new StreamWriter(entry.Open(), new UTF8Encoding(false));
        writer.Write(content);
    }

    public static void ApplyManifestJson(ResourcePackageMetadata target, JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object) return;
        if (TryGetString(root, "id", out var id) && id.Length > 0) target.Id = id;
        if (TryGetString(root, "version", out var ver) && ver.Length > 0) target.Version = ver;
        if (TryGetString(root, "name", out var name) && name.Length > 0) target.Name = name;
        if (TryGetString(root, "summary", out var summary)) target.Summary = summary;
        if (TryGetString(root, "description", out var desc)) target.Description = desc;
        if (TryGetString(root, "author", out var author)) target.Author = author;
        if (TryGetString(root, "contentRating", out var rating) && rating.Length > 0) target.ContentRating = rating;
        if (TryGetString(root, "license", out var lic)) target.License = lic;
        if (TryGetString(root, "repositoryUrl", out var repo)) target.RepositoryUrl = repo;

        if (TryGetProp(root, "tags", out var tagsEl) && tagsEl.ValueKind == JsonValueKind.Array)
        {
            target.Tags = tagsEl.EnumerateArray()
                .Where(e => e.ValueKind == JsonValueKind.String)
                .Select(e => e.GetString()?.Trim() ?? "")
                .Where(s => s.Length > 0)
                .ToList();
        }
        if (TryGetProp(root, "previews", out var prevEl) && prevEl.ValueKind == JsonValueKind.Array)
        {
            target.Previews = prevEl.EnumerateArray()
                .Where(e => e.ValueKind == JsonValueKind.String)
                .Select(e => e.GetString()?.Trim() ?? "")
                .Where(s => s.Length > 0)
                .ToList();
        }
        if (TryGetProp(root, "compatibility", out var compat) && compat.ValueKind == JsonValueKind.Object)
        {
            if (TryGetString(compat, "gameVersion", out var gv) && gv.Length > 0) target.GameVersion = gv;
            if (TryGetProp(compat, "platforms", out var plats) && plats.ValueKind == JsonValueKind.Array)
            {
                var list = plats.EnumerateArray()
                    .Where(e => e.ValueKind == JsonValueKind.String)
                    .Select(e => e.GetString()?.Trim().ToLowerInvariant() ?? "")
                    .Where(s => s.Length > 0)
                    .ToList();
                if (list.Count > 0) target.Platforms = list;
            }
        }
        if (TryGetProp(root, "credits", out var credEl) && credEl.ValueKind == JsonValueKind.Array)
        {
            var credits = new List<ResourcePackageCredit>();
            foreach (var item in credEl.EnumerateArray())
            {
                if (item.ValueKind != JsonValueKind.Object) continue;
                var cName = TryGetString(item, "name", out var cn) ? cn : "";
                if (cName.Length == 0) continue;
                credits.Add(new ResourcePackageCredit
                {
                    Role = TryGetString(item, "role", out var cr) && cr.Length > 0 ? cr : "other",
                    Name = cName,
                    Url = TryGetString(item, "url", out var cu) ? cu : "",
                    Note = TryGetString(item, "note", out var cnote) ? cnote : ""
                });
            }
            if (credits.Count > 0) target.Credits = credits;
        }
    }

    private static bool TryGetProp(JsonElement obj, string name, out JsonElement val)
    {
        if (obj.TryGetProperty(name, out val)) return true;
        foreach (var p in obj.EnumerateObject())
        {
            if (p.Name.Equals(name, StringComparison.OrdinalIgnoreCase))
            {
                val = p.Value;
                return true;
            }
        }
        val = default;
        return false;
    }

    private static bool TryGetString(JsonElement obj, string name, out string val)
    {
        if (TryGetProp(obj, name, out var el) && el.ValueKind == JsonValueKind.String)
        {
            val = el.GetString()?.Trim() ?? "";
            return true;
        }
        val = "";
        return false;
    }

    private static void WriteAtomicUtf8(string path, string content)
    {
        var temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        File.WriteAllText(temp, content, new UTF8Encoding(false));
        File.Move(temp, path, overwrite: true);
    }
}
