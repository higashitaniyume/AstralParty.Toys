#nullable enable
using System.IO;
using System.IO.Compression;
using System.Text.Json;
using AstralParty.Toys.Services.Skins;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private void HandleSkinsOverviewInspect(JsonElement root, IReadOnlyList<object>? additionalObjects)
    {
        try
        {
            string? path = null;
            if (additionalObjects is { Count: > 0 })
            {
                foreach (var obj in additionalObjects)
                {
                    if (obj is CoreWebView2File droppedFile && !string.IsNullOrWhiteSpace(droppedFile.Path))
                    {
                        path = droppedFile.Path;
                        break;
                    }
                }
            }

            if (string.IsNullOrWhiteSpace(path)
                && root.TryGetProperty("filePath", out var pathEl)
                && pathEl.ValueKind == JsonValueKind.String)
            {
                path = pathEl.GetString();
            }

            if (string.IsNullOrWhiteSpace(path)
                && root.TryGetProperty("pickFile", out var pickEl)
                && pickEl.ValueKind == JsonValueKind.True)
            {
                var dialog = new OpenFileDialog
                {
                    Title = "选择要识别并导入的皮肤 / 资源包 (.zip)",
                    Filter = "资源压缩包 (*.zip)|*.zip|所有文件 (*.*)|*.*",
                    CheckFileExists = true
                };
                if (dialog.ShowDialog(this) != true) return;
                path = dialog.FileName;
            }

            if (string.IsNullOrWhiteSpace(path))
                throw new InvalidOperationException("请拖入或选择一个 .zip 皮肤 / 资源包。");

            var inspection = SkinArchiveInspector.Inspect(path);
            Post(new { type = "skinsOverviewInspected", payload = new { ok = true, inspection } });
        }
        catch (Exception ex)
        {
            _skinsLogger.LogWarning(ex, "概览页识别压缩包失败：{Message}", ex.Message);
            Post(new { type = "skinsOverviewInspected", payload = new { ok = false, error = ex.Message } });
        }
    }

    private async void HandleSkinsOverviewImport(JsonElement root)
    {
        var path = root.TryGetProperty("filePath", out var pEl) ? pEl.GetString() ?? "" : "";
        var overrideType = root.TryGetProperty("targetType", out var tEl) ? tEl.GetString() ?? "" : "";
        try
        {
            var game = RequireModGameDirectory();
            var inspection = SkinArchiveInspector.Inspect(path);
            var effectiveType = !string.IsNullOrWhiteSpace(overrideType) ? overrideType.Trim().ToLowerInvariant() : inspection.DetectedType;

            string targetTab;
            string message;
            string? packId = null;
            switch (effectiveType)
            {
                case "content_pack":
                {
                    var imported = await Task.Run(() => _contentPacks.ImportZip(game, path, overwrite: false));
                    PushCpOverview(game);
                    targetTab = "contentPatcher";
                    packId = imported.Id;
                    message = $"已导入 Content Patcher 内容包「{imported.Name}」（{imported.TotalRules} 条规则）。";
                    break;
                }
                case "card_skin":
                {
                    var importedName = await Task.Run(() => _skinManager.ImportSkinZip(game, path));
                    PushSkinProfiles();
                    targetTab = "cards";
                    message = $"已导入卡面方案「{importedName}」。";
                    break;
                }
                case "audio_skin":
                {
                    await Task.Run(() => _audioSkins.ImportZip(game, path));
                    PushAudioSkinProfiles(game);
                    PushAudioSkinItems(game, _audioSkins.GetActiveSchemeId(game));
                    targetTab = "audio";
                    message = $"已导入音效皮肤方案「{inspection.Name}」。";
                    break;
                }
                case "character_skin":
                {
                    using var archive = CompatZipArchive.OpenRead(path);
                    var hasScheme = archive.Entries.Any(e =>
                        Path.GetFileName(e.FullName.Replace('\\', '/')).Equals("character-scheme.json", StringComparison.OrdinalIgnoreCase));
                    if (hasScheme)
                    {
                        var schemeId = await Task.Run(() => CharacterSchemeManager().Import(game, path));
                        message = $"已导入角色皮肤方案「{inspection.Name}」（{schemeId}）。";
                    }
                    else
                    {
                        var pkgId = await Task.Run(() => _characterSkins.Import(game, path));
                        message = $"已导入单角色皮肤包「{inspection.Name}」（{pkgId}）。";
                    }
                    PushCharacterSkins();
                    targetTab = "characters";
                    break;
                }
                case "home_background":
                {
                    await Task.Run(() => ImportHomeBackgroundFromZip(game, path));
                    PushHomeBgStatus(game);
                    targetTab = "homebg";
                    message = $"已导入并设置主页背景「{inspection.Name}」。";
                    break;
                }
                case "rml_bundle":
                {
                    if (_resourceModBusy)
                        throw new InvalidOperationException("Bundle 资源包操作正在进行，请稍候。");
                    await ImportResourceModZipAsync(game, path);
                    targetTab = "resource";
                    message = $"已导入 Bundle 资源包「{inspection.Name}」。";
                    break;
                }
                default:
                    throw new InvalidOperationException("该压缩包类型暂不支持直接导入。");
            }

            _skinsLogger.LogInformation("概览页智能导入完成：type={Type}, file={File}", effectiveType, Path.GetFileName(path));
            Post(new { type = "skinsOverviewImported", payload = new { ok = true, targetType = effectiveType, targetTab, packId, message } });
            Post(new { type = "toast", message });
        }
        catch (Exception ex)
        {
            _skinsLogger.LogError(ex, "概览页导入失败：{Message}", ex.Message);
            Post(new { type = "skinsOverviewImported", payload = new { ok = false, error = ex.Message } });
            Post(new { type = "toast", message = "导入失败：" + ex.Message });
        }
    }

    private void ImportHomeBackgroundFromZip(string game, string zipPath)
    {
        using var archive = CompatZipArchive.OpenRead(zipPath);
        var entries = archive.Entries
            .Where(e => !string.IsNullOrEmpty(e.Name) && !e.FullName.EndsWith('/'))
            .ToList();
        var videoEntry = entries.FirstOrDefault(e =>
            HomeBackgroundService.VideoExtensions.Contains(Path.GetExtension(e.Name), StringComparer.OrdinalIgnoreCase));
        var imageEntry = entries.FirstOrDefault(e =>
        {
            var rel = e.FullName.Replace('\\', '/');
            return HomeBackgroundService.ImageExtensions.Contains(Path.GetExtension(e.Name), StringComparer.OrdinalIgnoreCase)
                   && !rel.StartsWith("previews/", StringComparison.OrdinalIgnoreCase);
        });
        if (videoEntry is null && imageEntry is null)
            throw new InvalidOperationException("压缩包内没有可用的背景图片或视频文件。");

        if (videoEntry is not null)
        {
            var ext = Path.GetExtension(videoEntry.Name).ToLowerInvariant();
            var temp = Path.Combine(Path.GetTempPath(), $"ap-homebg-v-{Guid.NewGuid():N}{ext}");
            try
            {
                videoEntry.ExtractToFile(temp, overwrite: true);
                HomeBackground.SetVideo(game, temp);
            }
            finally
            {
                if (File.Exists(temp)) File.Delete(temp);
            }
        }
        if (imageEntry is not null)
        {
            var ext = Path.GetExtension(imageEntry.Name).ToLowerInvariant();
            var temp = Path.Combine(Path.GetTempPath(), $"ap-homebg-i-{Guid.NewGuid():N}{ext}");
            try
            {
                imageEntry.ExtractToFile(temp, overwrite: true);
                HomeBackground.SetImage(game, temp);
            }
            finally
            {
                if (File.Exists(temp)) File.Delete(temp);
            }
        }
    }

    private void HandleSkinsExportDefaults(JsonElement root)
    {
        try
        {
            var game = RequireModGameDirectory();
            var kind = root.TryGetProperty("kind", out var kEl) ? kEl.GetString() ?? "" : "";
            var id = root.TryGetProperty("id", out var iEl) ? iEl.GetString() ?? "" : "";
            ResourcePackageMetadata meta = kind switch
            {
                "content_pack" => _contentPacks.GetPackageMetadata(game, id),
                "rml_bundle" => _resourceModManager.GetPackageMetadata(game, id),
                "card_skin" => BuildCardExportDefaults(game, id),
                "audio_skin" => BuildAudioExportDefaults(game, id),
                "character_skin" => BuildCharacterSchemeExportDefaults(game, id),
                "home_background" => new ResourcePackageMetadata
                {
                    Id = "custom_home_bg",
                    Type = "home_background",
                    Version = "1.0.0",
                    Name = "自定义主页背景",
                    Platforms = ["windows"]
                },
                _ => throw new InvalidOperationException($"未知的导出类型：{kind}")
            };
            Post(new { type = "skinsExportDefaults", payload = new { ok = true, kind, id, metadata = meta, licensePresets = LicenseCatalog.Presets } });
        }
        catch (Exception ex)
        {
            Post(new { type = "skinsExportDefaults", payload = new { ok = false, error = ex.Message } });
        }
    }

    private ResourcePackageMetadata BuildCardExportDefaults(string game, string skinName)
    {
        var dir = Path.Combine(_skinManager.GetSkinsDirectory(game), skinName);
        var meta = ResourcePackageManifestWriter.ReadFromDirectory(dir, "card_skin", skinName, skinName);
        var skinJson = Path.Combine(dir, "skin.json");
        if (File.Exists(skinJson))
        {
            try
            {
                using var doc = JsonDocument.Parse(File.ReadAllText(skinJson));
                if (doc.RootElement.TryGetProperty("name", out var n) && n.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(n.GetString()))
                    meta.Name = n.GetString()!.Trim();
                if (doc.RootElement.TryGetProperty("author", out var a) && a.ValueKind == JsonValueKind.String && string.IsNullOrWhiteSpace(meta.Author))
                    meta.Author = a.GetString()?.Trim() ?? "";
                if (doc.RootElement.TryGetProperty("description", out var d) && d.ValueKind == JsonValueKind.String && string.IsNullOrWhiteSpace(meta.Description))
                    meta.Description = d.GetString()?.Trim() ?? "";
            }
            catch { }
        }
        meta.Platforms = ["windows", "android"];
        return meta;
    }

    private ResourcePackageMetadata BuildAudioExportDefaults(string game, string schemeId)
    {
        var dir = AudioSkinSchemeManager.SchemeDirectory(game, schemeId);
        var meta = ResourcePackageManifestWriter.ReadFromDirectory(dir, "audio_skin", schemeId, schemeId);
        var schemeJson = Path.Combine(dir, "audio-scheme.json");
        if (File.Exists(schemeJson))
        {
            try
            {
                var scheme = JsonSerializer.Deserialize<AudioSkinScheme>(File.ReadAllText(schemeJson), ResourcePackageManifestWriter.JsonOptions);
                if (scheme is not null)
                {
                    if (!string.IsNullOrWhiteSpace(scheme.Name)) meta.Name = scheme.Name;
                    if (string.IsNullOrWhiteSpace(meta.Author) && !string.IsNullOrWhiteSpace(scheme.Author)) meta.Author = scheme.Author;
                    if (string.IsNullOrWhiteSpace(meta.Description) && !string.IsNullOrWhiteSpace(scheme.Description)) meta.Description = scheme.Description;
                }
            }
            catch { }
        }
        return meta;
    }

    private ResourcePackageMetadata BuildCharacterSchemeExportDefaults(string game, string schemeId)
    {
        var manager = CharacterSchemeManager();
        var scheme = manager.Load(game, schemeId);
        var dir = manager.SchemeDirectory(game, schemeId);
        var meta = ResourcePackageManifestWriter.ReadFromDirectory(dir, "character_skin", scheme.Id, string.IsNullOrWhiteSpace(scheme.Name) ? scheme.Id : scheme.Name);
        if (string.IsNullOrWhiteSpace(meta.Author) && !string.IsNullOrWhiteSpace(scheme.Author)) meta.Author = scheme.Author;
        if (string.IsNullOrWhiteSpace(meta.Description) && !string.IsNullOrWhiteSpace(scheme.Description)) meta.Description = scheme.Description;
        return meta;
    }
}
