#nullable enable
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text.Json;
using System.Windows;
using AstralParty.Toys.Services.Skins;
using AstralParty.Toys.Services.Skins.ContentPatcher;
using Microsoft.Win32;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private sealed record PendingCpCharacterCrop(
        string Token,
        string Directory,
        string PackId,
        string AssetKey,
        int HeroId,
        int SkinItemId,
        string Slot,
        System.Windows.Media.Imaging.BitmapSource Image,
        CharacterImageTarget Target);

    private (string Token, string Directory, string PackId, string AssetKey, System.Windows.Media.Imaging.BitmapSource Image)? _pendingCpCrop;
    private PendingCpCharacterCrop? _pendingCpCharacterCrop;
    private bool _cpMigrating;

    private async Task<bool> HandleContentPatcherMessageAsync(string? type, JsonElement root)
    {
        if (string.IsNullOrEmpty(type) || !type.StartsWith("cp", StringComparison.Ordinal))
            return false;

        try
        {
            if (type.StartsWith("cpBundle", StringComparison.Ordinal))
            {
                return await HandleContentPatcherBundleMessageAsync(type, root);
            }

            switch (type)
            {
                case "cpGetOverview":
                {
                    var game = _modManager.GetStatus().GameDirectory ?? "";
                    bool onPageOpen = root.TryGetProperty("onPageOpen", out var openEl) && openEl.ValueKind == JsonValueKind.True;
                    if (onPageOpen && !string.IsNullOrWhiteSpace(game))
                        TryRunFirstOpenCpModTransition(game);
                    PushCpOverview(game);
                    return true;
                }
                case "cpSaveSettings":
                {
                    var game = RequireModGameDirectory();
                    var cur = _contentPacks.GetModSettings(game);
                    if (root.TryGetProperty("enabled", out var enEl) && enEl.ValueKind is JsonValueKind.True or JsonValueKind.False)
                        cur.Enabled = enEl.GetBoolean();
                    if (root.TryGetProperty("fixCharacterFlicker", out var fxEl) && fxEl.ValueKind is JsonValueKind.True or JsonValueKind.False)
                        cur.FixCharacterFlicker = fxEl.GetBoolean();
                    if (root.TryGetProperty("enableUsmCardVideos", out var usmEl) && usmEl.ValueKind is JsonValueKind.True or JsonValueKind.False)
                        cur.EnableUsmCardVideos = usmEl.GetBoolean();
                    if (root.TryGetProperty("debugLogging", out var dbgEl) && dbgEl.ValueKind is JsonValueKind.True or JsonValueKind.False)
                        cur.DebugLogging = dbgEl.GetBoolean();
                    _contentPacks.SaveModSettings(game, cur);
                    PushCpOverview(game);
                    Post(new { type = "toast", message = "已保存 ContentPatcher 设置。" });
                    return true;
                }
                case "cpCreatePack":
                {
                    var game = RequireModGameDirectory();
                    var id = GetStr(root, "id");
                    var name = GetStr(root, "name");
                    var author = GetStr(root, "author");
                    var version = GetStr(root, "version", "1.0.0");
                    var desc = GetStr(root, "description");
                    var license = GetStr(root, "license");
                    var licenseText = GetStr(root, "licenseText");
                    var created = _contentPacks.CreatePack(game, id, name, author, version, desc, license, licenseText);
                    PushCpOverview(game);
                    Post(new { type = "cpPackCreated", payload = new { packId = created.Id } });
                    Post(new { type = "toast", message = $"已创建内容包「{created.Name}」({created.Id})。" });
                    return true;
                }
                case "cpSavePackageMeta":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    if (!root.TryGetProperty("metadata", out var metaEl) || metaEl.ValueKind != JsonValueKind.Object)
                        throw new InvalidOperationException("缺少元数据内容。");
                    var meta = JsonSerializer.Deserialize<ResourcePackageMetadata>(
                                   metaEl.GetRawText(),
                                   new JsonSerializerOptions { PropertyNameCaseInsensitive = true })
                               ?? throw new InvalidOperationException("元数据格式无效。");
                    _contentPacks.SavePackageMetadata(game, packId, meta);
                    PushCpOverview(game);
                    Post(new { type = "resourceModMetaSaved", payload = new { ok = true, id = packId } });
                    Post(new { type = "toast", message = "已保存内容包信息与许可证。" });
                    return true;
                }
                case "cpUpdateManifest":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    _contentPacks.UpdateManifest(
                        game,
                        packId,
                        GetStr(root, "name"),
                        GetStr(root, "author"),
                        GetStr(root, "version", "1.0.0"),
                        GetStr(root, "description"));
                    PushCpOverview(game);
                    Post(new { type = "toast", message = "已更新内容包信息。" });
                    return true;
                }
                case "cpSetPackEnabled":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    bool enabled = root.TryGetProperty("enabled", out var eEl) && eEl.GetBoolean();
                    _contentPacks.SetPackEnabled(game, packId, enabled);
                    PushCpOverview(game);
                    return true;
                }
                case "cpSetPackOption":
                {
                    var game = RequireModGameDirectory();
                    _contentPacks.SetPackOption(game, GetStr(root, "packId"), GetStr(root, "optionKey"), GetStr(root, "value"));
                    PushCpOverview(game);
                    return true;
                }
                case "cpDeletePack":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    _contentPacks.DeletePack(game, packId);
                    PushCpOverview(game);
                    Post(new { type = "toast", message = $"已删除内容包 {packId}。" });
                    return true;
                }
                case "cpOpenPackFolder":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    string dir = string.IsNullOrWhiteSpace(packId)
                        ? ContentPackManager.PacksRoot(game)
                        : _contentPacks.ResolvePackDirectoryById(game, packId);
                    Directory.CreateDirectory(dir);
                    Process.Start(new ProcessStartInfo("explorer.exe", $"\"{dir}\"") { UseShellExecute = true });
                    return true;
                }
                case "cpImportZip":
                {
                    var game = RequireModGameDirectory();
                    bool overwrite = root.TryGetProperty("overwrite", out var ovEl) && ovEl.GetBoolean();
                    var dialog = new OpenFileDialog
                    {
                        Title = "导入 Content Patcher 内容包或 Bundle 压缩包 (.zip)",
                        Filter = "内容包 / Bundle 压缩包 (*.zip)|*.zip|所有文件 (*.*)|*.*",
                        CheckFileExists = true
                    };
                    if (dialog.ShowDialog(this) != true) return true;

                    // 若选中的不是标准内容包 ZIP，而是含 .bundle / RML 结构的压缩包，自动转入 Bundle 解析预览流程
                    SkinArchiveInspectionResult? inspected = null;
                    try { inspected = await Task.Run(() => SkinArchiveInspector.Inspect(dialog.FileName)); }
                    catch { }
                    if (inspected != null && string.Equals(inspected.DetectedType, "rml_bundle", StringComparison.OrdinalIgnoreCase))
                    {
                        await StartCpBundleScanAsync(game, new BundleScanSource
                        {
                            Kind = "zip",
                            FilePaths = [dialog.FileName],
                            DisplayLabel = string.IsNullOrWhiteSpace(inspected.Name)
                                ? Path.GetFileNameWithoutExtension(dialog.FileName)
                                : inspected.Name
                        });
                        return true;
                    }

                    var imported = await Task.Run(() => _contentPacks.ImportZip(game, dialog.FileName, overwrite));
                    PushCpOverview(game);
                    Post(new { type = "cpPackCreated", payload = new { packId = imported.Id } });
                    Post(new { type = "toast", message = $"已导入内容包「{imported.Name}」（{imported.TotalRules} 条规则）。" });
                    return true;
                }
                case "cpExportZip":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    var (_, manifest, _) = _contentPacks.LoadPack(game, packId);
                    var dialog = new SaveFileDialog
                    {
                        Title = $"导出内容包「{manifest.Name}」(.zip)",
                        Filter = "Content Patcher 内容包 (*.zip)|*.zip",
                        DefaultExt = ".zip",
                        AddExtension = true,
                        FileName = manifest.Id + ".zip"
                    };
                    if (dialog.ShowDialog(this) != true) return true;

                    ResourcePackageMetadata? marketMeta = null;
                    if (root.TryGetProperty("metadata", out var metaEl) && metaEl.ValueKind == JsonValueKind.Object)
                    {
                        marketMeta = JsonSerializer.Deserialize<ResourcePackageMetadata>(
                            metaEl.GetRawText(),
                            new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
                    }
                    await Task.Run(() => _contentPacks.ExportZip(game, packId, dialog.FileName, marketMeta));
                    if (marketMeta != null) PushCpOverview(game);
                    Post(new { type = "toast", message = $"已导出内容包到 {Path.GetFileName(dialog.FileName)}。" });
                    return true;
                }
                case "cpMigrateLegacy":
                {
                    if (_cpMigrating)
                    {
                        Post(new { type = "toast", message = "正在迁移中，请稍候。" });
                        return true;
                    }
                    var game = RequireModGameDirectory();
                    var kind = GetStr(root, "kind");
                    var sourceId = GetStr(root, "sourceId");
                    var displayName = GetStr(root, "name", sourceId);
                    var targetPackId = GetStr(root, "targetPackId");

                    _cpMigrating = true;
                    Post(new
                    {
                        type = "cpMigrateProgress",
                        payload = new
                        {
                            active = true,
                            kind,
                            sourceId,
                            name = displayName,
                            current = 0,
                            total = 0,
                            percent = (int?)null,
                            stage = "准备迁移…"
                        }
                    });

                    try
                    {
                        var sw = Stopwatch.StartNew();
                        long lastSentMs = -1000;
                        var migrated = await Task.Run(() => _contentPacks.MigrateLegacy(
                            game,
                            kind,
                            sourceId,
                            string.IsNullOrWhiteSpace(targetPackId) ? null : targetPackId,
                            (current, total, stage) =>
                            {
                                long now = sw.ElapsedMilliseconds;
                                bool important = current == 0 || current >= total || total <= 40 || (now - lastSentMs) >= 60;
                                if (!important) return;
                                lastSentMs = now;
                                int pct = total > 0 ? Math.Clamp((int)Math.Round(current * 100.0 / total), 0, 100) : 0;
                                Post(new
                                {
                                    type = "cpMigrateProgress",
                                    payload = new
                                    {
                                        active = true,
                                        kind,
                                        sourceId,
                                        name = displayName,
                                        current,
                                        total,
                                        percent = (int?)pct,
                                        stage
                                    }
                                });
                            }));
                        PushCpOverview(game);
                        Post(new { type = "toast", message = $"已迁移为内容包「{migrated.Name}」（{migrated.TotalRules} 条规则）。" });
                    }
                    finally
                    {
                        _cpMigrating = false;
                        Post(new
                        {
                            type = "cpMigrateProgress",
                            payload = new
                            {
                                active = false,
                                kind,
                                sourceId,
                                name = displayName,
                                current = 0,
                                total = 0,
                                percent = (int?)100,
                                stage = ""
                            }
                        });
                    }
                    return true;
                }

                // ---- Cards ----
                case "cpGetCards":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    var cards = await Task.Run(() => _contentPacks.GetCardsWorkspace(game, packId));
                    Post(new { type = "cpCardsData", payload = new { packId, cards } });
                    return true;
                }
                case "cpPickCardImage":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    var assetKey = GetStr(root, "assetKey");
                    var dialog = new OpenFileDialog
                    {
                        Title = $"选择替换卡面图片 ({assetKey})",
                        Filter = "图片文件 (*.png;*.jpg;*.jpeg;*.bmp)|*.png;*.jpg;*.jpeg;*.bmp|所有文件 (*.*)|*.*",
                        CheckFileExists = true
                    };
                    if (dialog.ShowDialog(this) != true) return true;

                    var image = SkinCropImage.Load(dialog.FileName);
                    var token = Guid.NewGuid().ToString("N");
                    _pendingCpCrop = (token, game, packId, assetKey, image);
                    Post(new
                    {
                        type = "skinsCropSource",
                        payload = new
                        {
                            token,
                            fileName = assetKey + ".png",
                            width = image.PixelWidth,
                            height = image.PixelHeight,
                            previewUrl = SkinCropImage.Preview(image)
                        }
                    });
                    return true;
                }
                case "cpPickCardVideo":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int cardId = GetInt(root, "cardId");
                    bool fullCard = root.TryGetProperty("fullCard", out var fEl) && fEl.ValueKind == JsonValueKind.True;
                    var cardName = GetStr(root, "cardName", $"卡牌 #{cardId}");
                    await StartUsmMediaPickFlowAsync(
                        targetKind: "card_video",
                        gameDirectory: game,
                        packId: packId,
                        cardId: cardId,
                        videoKey: $"VCard_{cardId}",
                        customTargetType: fullCard ? "CardVideoFull" : "CardVideo",
                        customLogName: $"CardVideo {cardId}",
                        targetLabel: cardName,
                        suggestedWidth: fullCard ? 880 : 404,
                        suggestedHeight: fullCard ? 1205 : 400,
                        defaultFullCard: fullCard);
                    return true;
                }
                case "cpSetCardVideoMode":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int cardId = GetInt(root, "cardId");
                    bool fullCard = root.TryGetProperty("fullCard", out var fEl) && fEl.ValueKind == JsonValueKind.True;
                    _contentPacks.UpdateCardVideoMode(game, packId, cardId, fullCard);
                    PushCpCardsAndOverview(game, packId);
                    Post(new { type = "toast", message = $"已切换为{(fullCard ? "全图" : "普通")}动态卡面模式。" });
                    return true;
                }
                case "cpRemoveCard":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    _contentPacks.RemoveCardRule(game, packId, GetStr(root, "assetKey"), GetInt(root, "cardId"));
                    PushCpCardsAndOverview(game, packId);
                    return true;
                }

                // ---- Characters (No Schemes) ----
                case "cpGetHeroes":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    var heroes = await Task.Run(() => _contentPacks.GetHeroesSummary(game, packId));
                    Post(new { type = "cpHeroesData", payload = new { packId, heroes } });
                    return true;
                }
                case "cpGetCharacterWorkspace":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int heroId = GetInt(root, "heroId");
                    int skinItemId = GetInt(root, "skinItemId");
                    var ws = await Task.Run(() => _contentPacks.GetCharacterWorkspace(game, packId, heroId, skinItemId));
                    Post(new { type = "cpCharacterWorkspace", payload = ws });
                    return true;
                }
                case "cpPickCharacterTexture":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    var assetKey = GetStr(root, "assetKey");
                    int heroId = GetInt(root, "heroId");
                    int skinItemId = GetInt(root, "skinItemId");
                    var slot = GetStr(root, "slot");
                    var dialog = new OpenFileDialog
                    {
                        Title = $"选择角色贴图 ({assetKey})",
                        Filter = "图片文件 (*.png;*.jpg;*.jpeg;*.bmp)|*.png;*.jpg;*.jpeg;*.bmp|所有文件 (*.*)|*.*",
                        CheckFileExists = true
                    };
                    if (dialog.ShowDialog(this) != true) return true;

                    var bitmap = SkinCropImage.Load(dialog.FileName);
                    var targetSize = CharacterImageSize.ResolveAsset(assetKey, slot);
                    var token = Guid.NewGuid().ToString("N");
                    _pendingCpCharacterCrop = new PendingCpCharacterCrop(
                        token, game, packId, assetKey, heroId, skinItemId, slot, bitmap, targetSize);
                    Post(new
                    {
                        type = "characterCropOpen",
                        payload = new
                        {
                            token,
                            slot,
                            asset = assetKey,
                            fileName = Path.GetFileName(dialog.FileName),
                            width = bitmap.PixelWidth,
                            height = bitmap.PixelHeight,
                            targetWidth = targetSize.Width,
                            targetHeight = targetSize.Height,
                            verified = targetSize.Verified,
                            allowFreeCrop = true,
                            previewUrl = SkinCropImage.Preview(bitmap)
                        }
                    });
                    return true;
                }
                case "cpRemoveCharacterTexture":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    _contentPacks.RemoveTextureRule(game, packId, GetStr(root, "assetKey"));
                    PushCpCharacterAndOverview(game, packId, GetInt(root, "heroId"), GetInt(root, "skinItemId"));
                    return true;
                }
                case "cpPackCharacterFrames":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int heroId = GetInt(root, "heroId");
                    int skinItemId = GetInt(root, "skinItemId");
                    var actionName = GetStr(root, "actionName");
                    var dialog = new OpenFileDialog
                    {
                        Title = $"选择「{actionName}」动作帧图片",
                        Filter = "PNG 图片 (*.png)|*.png|所有图片 (*.png;*.jpg;*.jpeg)|*.png;*.jpg;*.jpeg",
                        Multiselect = true,
                        CheckFileExists = true
                    };
                    if (dialog.ShowDialog(this) != true || dialog.FileNames.Length == 0) return true;

                    var files = dialog.FileNames.OrderBy(f => f, StringComparer.OrdinalIgnoreCase).ToList();
                    float fps = GetFloat(root, "fps", 30f);
                    bool loop = !root.TryGetProperty("loop", out var lpEl) || lpEl.GetBoolean();
                    float px = GetFloat(root, "pivotX", 0.5f);
                    float py = GetFloat(root, "pivotY", 0.1f);
                    float ppu = GetFloat(root, "ppu", 100f);
                    float scale = GetFloat(root, "scale", 1.0f);

                    var res = await Task.Run(() => _contentPacks.PackCharacterAnimationFromFrames(
                        game, packId, heroId, skinItemId, actionName, files, fps, loop, px, py, ppu, scale));
                    PushCpCharacterAndOverview(game, packId, heroId, skinItemId);
                    string mobileHint = res.ExceedsMobileLimit ? "（尺寸超过 4096，仅建议 PC 使用）" : "";
                    Post(new { type = "toast", message = $"已导入 {actionName}：{res.FrameCount} 帧 ({res.Width}×{res.Height}){mobileHint}" });
                    return true;
                }
                case "cpImportCharacterAtlas":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int heroId = GetInt(root, "heroId");
                    int skinItemId = GetInt(root, "skinItemId");
                    var actionName = GetStr(root, "actionName");

                    var pngDialog = new OpenFileDialog
                    {
                        Title = $"选择「{actionName}」图集 PNG",
                        Filter = "PNG 图片 (*.png)|*.png",
                        CheckFileExists = true
                    };
                    if (pngDialog.ShowDialog(this) != true) return true;

                    string? autoJson = Path.ChangeExtension(pngDialog.FileName, ".atlas.json");
                    if (!File.Exists(autoJson))
                    {
                        autoJson = Path.ChangeExtension(pngDialog.FileName, ".json");
                        if (!File.Exists(autoJson)) autoJson = null;
                    }

                    _contentPacks.ImportCharacterAtlas(
                        game, packId, heroId, skinItemId, actionName,
                        pngDialog.FileName, autoJson,
                        GetFloat(root, "fps", 30f),
                        !root.TryGetProperty("loop", out var lpEl) || lpEl.GetBoolean(),
                        GetInt(root, "cols", 1),
                        GetInt(root, "rows", 1),
                        GetInt(root, "frameCount", 0),
                        GetFloat(root, "pivotX", 0.5f),
                        GetFloat(root, "pivotY", 0.1f),
                        GetFloat(root, "ppu", 100f),
                        GetFloat(root, "scale", 1.0f));
                    PushCpCharacterAndOverview(game, packId, heroId, skinItemId);
                    Post(new { type = "toast", message = $"已导入 {actionName} 图集。" });
                    return true;
                }
                case "cpUpdateCharacterAnim":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int heroId = GetInt(root, "heroId");
                    int skinItemId = GetInt(root, "skinItemId");
                    var actionName = GetStr(root, "actionName");
                    _contentPacks.UpdateCharacterAnimationParams(
                        game, packId, heroId, skinItemId, actionName,
                        GetFloat(root, "fps", 30f),
                        !root.TryGetProperty("loop", out var lpEl) || lpEl.GetBoolean(),
                        GetFloat(root, "pivotX", 0.5f),
                        GetFloat(root, "pivotY", 0.1f),
                        GetFloat(root, "ppu", 100f),
                        GetFloat(root, "scale", 1.0f));
                    PushCpCharacterAndOverview(game, packId, heroId, skinItemId);
                    Post(new { type = "toast", message = $"已更新 {actionName} 动作参数。" });
                    return true;
                }
                case "cpRemoveCharacterAnim":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int heroId = GetInt(root, "heroId");
                    int skinItemId = GetInt(root, "skinItemId");
                    var actionName = GetStr(root, "actionName");
                    _contentPacks.RemoveCharacterAnimation(game, packId, heroId, skinItemId, actionName);
                    PushCpCharacterAndOverview(game, packId, heroId, skinItemId);
                    return true;
                }
                case "cpPickCharacterVideo":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int heroId = GetInt(root, "heroId");
                    int skinItemId = GetInt(root, "skinItemId");
                    var videoKey = GetStr(root, "videoKey").Trim();
                    if (videoKey.StartsWith("Video:", StringComparison.OrdinalIgnoreCase))
                        videoKey = videoKey["Video:".Length..].Trim();
                    if (string.IsNullOrWhiteSpace(videoKey))
                        throw new InvalidOperationException("该皮肤未配置可用的技能视频 Key。");

                    int w = GetInt(root, "recommendedWidth", 1500);
                    int h = GetInt(root, "recommendedHeight", 1080);
                    var label = GetStr(root, "label", videoKey);
                    bool defaultAlpha = root.TryGetProperty("defaultPreserveAlpha", out var aEl)
                        ? aEl.ValueKind == JsonValueKind.True
                        : videoKey.StartsWith("VSkill_", StringComparison.OrdinalIgnoreCase);

                    await StartUsmMediaPickFlowAsync(
                        targetKind: "character_video",
                        gameDirectory: game,
                        packId: packId,
                        cardId: 0,
                        videoKey: videoKey,
                        customTargetType: "Video",
                        customLogName: $"Video {videoKey}",
                        targetLabel: label,
                        suggestedWidth: w > 0 ? w : 1500,
                        suggestedHeight: h > 0 ? h : 1080,
                        defaultFullCard: false,
                        heroId: heroId,
                        skinItemId: skinItemId,
                        defaultPreserveAlpha: defaultAlpha);
                    return true;
                }
                case "cpRemoveCharacterVideo":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int heroId = GetInt(root, "heroId");
                    int skinItemId = GetInt(root, "skinItemId");
                    var videoKey = GetStr(root, "videoKey");
                    _contentPacks.RemoveVideoRule(game, packId, videoKey);
                    PushCpVideosAndOverview(game, packId);
                    if (heroId > 0) PushCpCharacterAndOverview(game, packId, heroId, skinItemId);
                    Post(new { type = "toast", message = $"已还原技能视频 Video:{videoKey}。" });
                    return true;
                }
                case "cpExportGameCharacterSkin":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int heroId = GetInt(root, "heroId");
                    int skinItemId = GetInt(root, "skinItemId");
                    int sourceSkinItemId = GetInt(root, "sourceSkinItemId", skinItemId);
                    var mode = GetStr(root, "mode", "pack"); // "pack" | "folder"
                    bool overwriteExisting = root.TryGetProperty("overwriteExisting", out var ovEl) && ovEl.ValueKind == JsonValueKind.True;
                    bool keepLooseFrames = !root.TryGetProperty("keepLooseFrames", out var klEl) || klEl.ValueKind != JsonValueKind.False;
                    var cache = GetStr(root, "cacheDirectory");
                    if (string.IsNullOrWhiteSpace(cache))
                        cache = CharacterBundleCatalog.DefaultTemplateCacheDirectory(game);

                    string? destinationFolder = null;
                    if (string.Equals(mode, "folder", StringComparison.OrdinalIgnoreCase))
                    {
                        var folderDialog = new OpenFolderDialog
                        {
                            Title = "选择导出角色皮肤示例的目标文件夹"
                        };
                        if (folderDialog.ShowDialog(this) != true || string.IsNullOrWhiteSpace(folderDialog.FolderName))
                            return true;
                        destinationFolder = Path.Combine(
                            folderDialog.FolderName,
                            sourceSkinItemId > 0 ? $"Hero_{heroId}_{sourceSkinItemId}" : $"Hero_{heroId}_Default");
                    }

                    EnsureCharacterExports();
                    string protocolDir = Path.Combine(_appDirectory, "Protocol");
                    string taskTag = mode == "folder"
                        ? $"cp-char-folder:{heroId}:{sourceSkinItemId}"
                        : $"cp-char-pack:{packId}:{heroId}:{skinItemId}";
                    string taskLabel = mode == "folder"
                        ? $"导出角色 #{heroId} 原版皮肤示例"
                        : $"导入角色 #{heroId} 原版皮肤到内容包";

                    _characterExports.Enqueue(game, taskTag, taskLabel, async (progress, cancellation) =>
                    {
                        var res = mode == "folder"
                            ? await _contentPacks.ExportGameCharacterSkinToFolderAsync(
                                game, cache, destinationFolder!, heroId, sourceSkinItemId, protocolDir, progress, cancellation)
                            : await _contentPacks.ExportGameCharacterSkinToPackAsync(
                                game, cache, packId, heroId, skinItemId, sourceSkinItemId, overwriteExisting, keepLooseFrames, protocolDir, progress, cancellation);

                        _ = Dispatcher.BeginInvoke(new Action(() =>
                        {
                            if (mode != "folder")
                            {
                                try { PushCpCharacterAndOverview(game, packId, heroId, skinItemId); } catch { }
                            }
                            Post(new
                            {
                                type = "cpCharacterExportDone",
                                payload = new
                                {
                                    ok = true,
                                    mode,
                                    packId,
                                    heroId,
                                    skinItemId,
                                    sourceSkinItemId = res.SourceSkinItemId,
                                    images = res.Images,
                                    actions = res.Actions,
                                    frames = res.Frames,
                                    skippedRules = res.SkippedRules,
                                    missing = res.Missing,
                                    outputDirectory = res.OutputDirectory
                                }
                            });
                        }));

                        string skipText = res.SkippedRules > 0 ? $"（跳过 {res.SkippedRules} 项已有修改）" : "";
                        string missText = res.Missing.Length > 0 ? $"；缺失 {res.Missing.Length} 项" : "";
                        return $"已提取 {res.Images} 张贴图、{res.Actions} 个动作（{res.Frames} 帧）{skipText}{missText}";
                    });

                    Post(new { type = "toast", message = "已加入后台导出队列，完成后将自动刷新工作区。" });
                    return true;
                }
                case "cpExportCharacterAnimFrames":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int heroId = GetInt(root, "heroId");
                    int skinItemId = GetInt(root, "skinItemId");
                    var actionName = GetStr(root, "actionName");

                    var folderDialog = new OpenFolderDialog
                    {
                        Title = $"选择导出「{actionName}」动作散帧的目标文件夹"
                    };
                    if (folderDialog.ShowDialog(this) != true || string.IsNullOrWhiteSpace(folderDialog.FolderName))
                        return true;

                    string outDir = Path.Combine(folderDialog.FolderName, actionName);
                    int count = await Task.Run(() => _contentPacks.ExportCharacterAnimationFrames(
                        game, packId, heroId, skinItemId, actionName, outDir));
                    Process.Start(new ProcessStartInfo("explorer.exe", $"\"{outDir}\"") { UseShellExecute = true });
                    Post(new { type = "toast", message = $"已导出 {actionName} 共 {count} 帧到 {outDir}。" });
                    return true;
                }
                case "cpReplaceCharacterAnimFrame":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int heroId = GetInt(root, "heroId");
                    int skinItemId = GetInt(root, "skinItemId");
                    var actionName = GetStr(root, "actionName");
                    int frameIndex = GetInt(root, "frameIndex");

                    var dialog = new OpenFileDialog
                    {
                        Title = $"替换「{actionName}」第 {frameIndex + 1} 帧图片",
                        Filter = "PNG 图片 (*.png)|*.png|所有图片 (*.png;*.jpg;*.jpeg;*.bmp)|*.png;*.jpg;*.jpeg;*.bmp",
                        CheckFileExists = true
                    };
                    if (dialog.ShowDialog(this) != true) return true;

                    var res = await Task.Run(() => _contentPacks.ReplaceCharacterAnimationFrame(
                        game, packId, heroId, skinItemId, actionName, frameIndex, dialog.FileName));
                    PushCpCharacterAndOverview(game, packId, heroId, skinItemId);
                    string sizeText = res.Width > 0 ? $"（图集 {res.Width}×{res.Height}）" : "";
                    Post(new { type = "toast", message = $"已替换 {actionName} 第 {frameIndex + 1} 帧{sizeText}。" });
                    return true;
                }
                case "cpInsertCharacterAnimFrames":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int heroId = GetInt(root, "heroId");
                    int skinItemId = GetInt(root, "skinItemId");
                    var actionName = GetStr(root, "actionName");
                    int insertIndex = GetInt(root, "insertIndex");

                    var dialog = new OpenFileDialog
                    {
                        Title = $"在「{actionName}」第 {insertIndex + 1} 位插入帧图片",
                        Filter = "PNG 图片 (*.png)|*.png|所有图片 (*.png;*.jpg;*.jpeg;*.bmp)|*.png;*.jpg;*.jpeg;*.bmp",
                        Multiselect = true,
                        CheckFileExists = true
                    };
                    if (dialog.ShowDialog(this) != true || dialog.FileNames.Length == 0) return true;

                    var files = dialog.FileNames.OrderBy(f => f, StringComparer.OrdinalIgnoreCase).ToList();
                    var res = await Task.Run(() => _contentPacks.InsertCharacterAnimationFrames(
                        game, packId, heroId, skinItemId, actionName, insertIndex, files));
                    PushCpCharacterAndOverview(game, packId, heroId, skinItemId);
                    Post(new { type = "toast", message = $"已插入 {files.Count} 帧到 {actionName}（共 {res.FrameCount} 帧）。" });
                    return true;
                }
                case "cpDeleteCharacterAnimFrame":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int heroId = GetInt(root, "heroId");
                    int skinItemId = GetInt(root, "skinItemId");
                    var actionName = GetStr(root, "actionName");
                    int frameIndex = GetInt(root, "frameIndex");

                    var res = await Task.Run(() => _contentPacks.DeleteCharacterAnimationFrame(
                        game, packId, heroId, skinItemId, actionName, frameIndex));
                    PushCpCharacterAndOverview(game, packId, heroId, skinItemId);
                    Post(new { type = "toast", message = $"已删除 {actionName} 第 {frameIndex + 1} 帧（剩余 {res.FrameCount} 帧）。" });
                    return true;
                }
                case "cpMoveCharacterAnimFrame":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int heroId = GetInt(root, "heroId");
                    int skinItemId = GetInt(root, "skinItemId");
                    var actionName = GetStr(root, "actionName");
                    int fromIndex = GetInt(root, "fromIndex");
                    int toIndex = GetInt(root, "toIndex");

                    await Task.Run(() => _contentPacks.MoveCharacterAnimationFrame(
                        game, packId, heroId, skinItemId, actionName, fromIndex, toIndex));
                    PushCpCharacterAndOverview(game, packId, heroId, skinItemId);
                    Post(new { type = "toast", message = $"已将第 {fromIndex + 1} 帧移至第 {toIndex + 1} 帧。" });
                    return true;
                }
                case "cpExportCharacterAnimSingleFrame":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int heroId = GetInt(root, "heroId");
                    int skinItemId = GetInt(root, "skinItemId");
                    var actionName = GetStr(root, "actionName");
                    int frameIndex = GetInt(root, "frameIndex");

                    var dialog = new SaveFileDialog
                    {
                        Title = $"导出「{actionName}」第 {frameIndex + 1} 帧 PNG",
                        Filter = "PNG 图片 (*.png)|*.png",
                        DefaultExt = ".png",
                        AddExtension = true,
                        FileName = $"{actionName}_{frameIndex + 1:D3}.png"
                    };
                    if (dialog.ShowDialog(this) != true) return true;

                    await Task.Run(() => _contentPacks.ExportCharacterAnimationSingleFrame(
                        game, packId, heroId, skinItemId, actionName, frameIndex, dialog.FileName));
                    Process.Start(new ProcessStartInfo("explorer.exe", $"/select,\"{dialog.FileName}\"") { UseShellExecute = true });
                    Post(new { type = "toast", message = $"已导出第 {frameIndex + 1} 帧到 {Path.GetFileName(dialog.FileName)}。" });
                    return true;
                }
                case "cpPackCharacterFramesFromFolder":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int heroId = GetInt(root, "heroId");
                    int skinItemId = GetInt(root, "skinItemId");
                    var actionName = GetStr(root, "actionName");

                    var folderDialog = new OpenFolderDialog
                    {
                        Title = $"选择包含「{actionName}」散帧 PNG 的文件夹"
                    };
                    if (folderDialog.ShowDialog(this) != true || string.IsNullOrWhiteSpace(folderDialog.FolderName))
                        return true;

                    var files = Directory.EnumerateFiles(folderDialog.FolderName)
                        .Where(f => Path.GetExtension(f).ToLowerInvariant() is ".png" or ".jpg" or ".jpeg")
                        .OrderBy(f => f, StringComparer.OrdinalIgnoreCase)
                        .ToList();
                    if (files.Count == 0)
                        throw new InvalidOperationException("所选文件夹中找不到 PNG / JPG 动画帧图片。");

                    float fps = GetFloat(root, "fps", 30f);
                    bool loop = !root.TryGetProperty("loop", out var lpEl) || lpEl.GetBoolean();
                    float px = GetFloat(root, "pivotX", 0.5f);
                    float py = GetFloat(root, "pivotY", 0.1f);
                    float ppu = GetFloat(root, "ppu", 100f);
                    float scale = GetFloat(root, "scale", 1.0f);

                    var res = await Task.Run(() => _contentPacks.PackCharacterAnimationFromFrames(
                        game, packId, heroId, skinItemId, actionName, files, fps, loop, px, py, ppu, scale));
                    PushCpCharacterAndOverview(game, packId, heroId, skinItemId);
                    Post(new { type = "toast", message = $"已从文件夹导入 {actionName}：{res.FrameCount} 帧 ({res.Width}×{res.Height})。" });
                    return true;
                }
                case "cpRevealPackFile":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    var relPath = GetStr(root, "relativePath");
                    var rawDir = GetStr(root, "directory");
                    if (!string.IsNullOrWhiteSpace(rawDir) && Directory.Exists(rawDir))
                    {
                        Process.Start(new ProcessStartInfo("explorer.exe", $"\"{rawDir}\"") { UseShellExecute = true });
                        return true;
                    }
                    if (!string.IsNullOrWhiteSpace(packId) && !string.IsNullOrWhiteSpace(relPath))
                    {
                        string full = _contentPacks.ResolveCharacterPackFilePath(game, packId, relPath);
                        if (File.Exists(full))
                            Process.Start(new ProcessStartInfo("explorer.exe", $"/select,\"{full}\"") { UseShellExecute = true });
                        else
                        {
                            string dir = Path.GetDirectoryName(full) ?? _contentPacks.ResolvePackDirectoryById(game, packId);
                            if (Directory.Exists(dir))
                                Process.Start(new ProcessStartInfo("explorer.exe", $"\"{dir}\"") { UseShellExecute = true });
                        }
                    }
                    return true;
                }

                // ---- Audio ----
                case "cpGetAudio":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    var items = await Task.Run(() => _contentPacks.GetAudioWorkspace(game, packId));
                    var index = GameAudioIndex.TryLoad(game);
                    Post(new
                    {
                        type = "cpAudioData",
                        payload = new
                        {
                            packId,
                            items,
                            indexReady = index != null,
                            indexEntries = index?.Entries.Count ?? 0
                        }
                    });
                    return true;
                }
                case "cpPickAudioWav":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int configId = GetInt(root, "configId");
                    var eventName = GetStr(root, "eventName");
                    var channel = GetStr(root, "channel", "Sfx");
                    float vol = GetFloat(root, "volume", 1.0f);
                    bool loop = !root.TryGetProperty("loop", out var lpEl) || lpEl.GetBoolean();

                    var dialog = new OpenFileDialog
                    {
                        Title = $"选择替换音频 WAV ({eventName})",
                        Filter = "WAV 音频 (*.wav)|*.wav|所有文件 (*.*)|*.*",
                        CheckFileExists = true
                    };
                    if (dialog.ShowDialog(this) != true) return true;

                    _contentPacks.SetAudioReplacement(game, packId, configId, eventName, dialog.FileName, channel, vol, loop, muteOnly: false);
                    PushCpAudioAndOverview(game, packId);
                    Post(new { type = "toast", message = $"已替换音频：{eventName}" });
                    return true;
                }
                case "cpMuteAudio":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int configId = GetInt(root, "configId");
                    var eventName = GetStr(root, "eventName");
                    var channel = GetStr(root, "channel", "Sfx");
                    _contentPacks.SetAudioReplacement(game, packId, configId, eventName, null, channel, 1.0f, true, muteOnly: true);
                    PushCpAudioAndOverview(game, packId);
                    return true;
                }
                case "cpUpdateAudioMeta":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    int configId = GetInt(root, "configId");
                    var eventName = GetStr(root, "eventName");
                    var channel = GetStr(root, "channel", "Sfx");
                    float vol = GetFloat(root, "volume", 1.0f);
                    bool loop = !root.TryGetProperty("loop", out var lpEl) || lpEl.GetBoolean();
                    var items = _contentPacks.GetAudioWorkspace(game, packId);
                    var hit = items.FirstOrDefault(x => x.Id == configId && x.EventName == eventName);
                    if (hit != null && hit.Action != "default")
                    {
                        var (packDir, _, _) = _contentPacks.LoadPack(game, packId);
                        string? srcPath = hit.Action == "mute" || string.IsNullOrEmpty(hit.CustomFromFile)
                            ? null
                            : _contentPacks.ResolveSafePackFilePath(packDir, hit.CustomFromFile);
                        _contentPacks.SetAudioReplacement(game, packId, configId, eventName, srcPath, channel, vol, loop, muteOnly: hit.Action == "mute");
                    }
                    PushCpAudioAndOverview(game, packId);
                    return true;
                }
                case "cpRemoveAudio":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    _contentPacks.RemoveAudioRule(game, packId, GetInt(root, "configId"), GetStr(root, "eventName"));
                    PushCpAudioAndOverview(game, packId);
                    return true;
                }

                // ---- Videos (Video:<Key>) ----
                case "cpGetVideos":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    var items = await Task.Run(() => _contentPacks.GetVideosWorkspace(game, packId));
                    Post(new { type = "cpVideosData", payload = new { packId, items } });
                    return true;
                }
                case "cpPickVideo":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    var videoKey = GetStr(root, "videoKey").Trim();
                    if (videoKey.StartsWith("Video:", StringComparison.OrdinalIgnoreCase))
                        videoKey = videoKey["Video:".Length..].Trim();
                    if (string.IsNullOrWhiteSpace(videoKey))
                        throw new InvalidOperationException("请先填写有效的视频 Key（如 VSkill_Hero124_03、VDice_72130）。");

                    int w = GetInt(root, "recommendedWidth", 1280);
                    int h = GetInt(root, "recommendedHeight", 720);
                    var label = GetStr(root, "label", videoKey);
                    await StartUsmMediaPickFlowAsync(
                        targetKind: "video",
                        gameDirectory: game,
                        packId: packId,
                        cardId: 0,
                        videoKey: videoKey,
                        customTargetType: "Video",
                        customLogName: $"Video {videoKey}",
                        targetLabel: label,
                        suggestedWidth: w > 0 ? w : 1280,
                        suggestedHeight: h > 0 ? h : 720,
                        defaultFullCard: false);
                    return true;
                }
                case "cpRemoveVideo":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    var videoKey = GetStr(root, "videoKey");
                    _contentPacks.RemoveVideoRule(game, packId, videoKey);
                    PushCpVideosAndOverview(game, packId);
                    Post(new { type = "toast", message = $"已移除视频规则 Video:{videoKey}。" });
                    return true;
                }

                // ---- Custom Key Rules ----
                case "cpGetCustomRules":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    var items = await Task.Run(() => _contentPacks.GetCustomRulesWorkspace(game, packId));
                    Post(new { type = "cpCustomRulesData", payload = new { packId, items } });
                    return true;
                }
                case "cpPickCustomRuleFile":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    var targetType = GetStr(root, "targetType", "Texture").Trim().TrimEnd(':');
                    var targetKey = GetStr(root, "targetKey").Trim();
                    var logName = GetStr(root, "logName");
                    var channel = GetStr(root, "channel", "Sfx");
                    float vol = GetFloat(root, "volume", 1.0f);
                    bool loop = !root.TryGetProperty("loop", out var lpEl) || lpEl.GetBoolean();

                    if (string.IsNullOrWhiteSpace(targetKey))
                        throw new InvalidOperationException("请先填写目标资源的 Key。");

                    bool isVideo = targetType.Equals("Video", StringComparison.OrdinalIgnoreCase)
                                   || targetType.Equals("CardVideo", StringComparison.OrdinalIgnoreCase)
                                   || targetType.Equals("CardVideoFull", StringComparison.OrdinalIgnoreCase);
                    if (isVideo)
                    {
                        bool isFull = targetType.Equals("CardVideoFull", StringComparison.OrdinalIgnoreCase);
                        int sw = isFull ? 880 : targetType.Equals("CardVideo", StringComparison.OrdinalIgnoreCase) ? 404 : 1280;
                        int sh = isFull ? 1205 : targetType.Equals("CardVideo", StringComparison.OrdinalIgnoreCase) ? 400 : 720;
                        await StartUsmMediaPickFlowAsync(
                            targetKind: "custom_video",
                            gameDirectory: game,
                            packId: packId,
                            cardId: 0,
                            videoKey: targetKey,
                            customTargetType: targetType,
                            customLogName: string.IsNullOrWhiteSpace(logName) ? $"{targetType}:{targetKey}" : logName,
                            targetLabel: $"{targetType}:{targetKey}",
                            suggestedWidth: sw,
                            suggestedHeight: sh,
                            defaultFullCard: isFull);
                        return true;
                    }

                    bool isAudio = targetType.Equals("Audio", StringComparison.OrdinalIgnoreCase);
                    bool isImage = targetType.Equals("Texture", StringComparison.OrdinalIgnoreCase)
                                   || targetType.Equals("Card", StringComparison.OrdinalIgnoreCase)
                                   || targetType.Equals("CardSfw", StringComparison.OrdinalIgnoreCase);

                    string filter = isAudio
                        ? "WAV 音频 (*.wav)|*.wav|所有文件 (*.*)|*.*"
                        : isImage
                            ? "图片文件 (*.png;*.jpg;*.jpeg)|*.png;*.jpg;*.jpeg|所有文件 (*.*)|*.*"
                            : "所有文件 (*.*)|*.*";

                    var dialog = new OpenFileDialog
                    {
                        Title = $"选择替换资源 ({targetType}:{targetKey})",
                        Filter = filter,
                        CheckFileExists = true
                    };
                    if (dialog.ShowDialog(this) != true) return true;

                    _contentPacks.UpsertCustomKeyRule(
                        game, packId, targetType, targetKey, dialog.FileName,
                        logName: logName,
                        channel: channel,
                        volume: vol,
                        loop: loop,
                        muteOnly: false);
                    PushCpCustomRulesAndOverview(game, packId);
                    Post(new { type = "toast", message = $"已保存自定义规则 {targetType}:{targetKey}。" });
                    return true;
                }
                case "cpMuteCustomAudio":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    var targetKey = GetStr(root, "targetKey").Trim();
                    var logName = GetStr(root, "logName");
                    var channel = GetStr(root, "channel", "Sfx");
                    _contentPacks.UpsertCustomKeyRule(
                        game, packId, "Audio", targetKey, null,
                        logName: logName, channel: channel, volume: 1.0f, loop: true, muteOnly: true);
                    PushCpCustomRulesAndOverview(game, packId);
                    Post(new { type = "toast", message = $"已添加静音规则 Audio:{targetKey}。" });
                    return true;
                }
                case "cpToggleCustomRule":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    var target = GetStr(root, "target");
                    bool enabled = root.TryGetProperty("enabled", out var enEl) && enEl.ValueKind == JsonValueKind.True;
                    _contentPacks.ToggleCustomRuleEnabled(game, packId, target, enabled);
                    PushCpCustomRulesAndOverview(game, packId);
                    return true;
                }
                case "cpRemoveCustomRule":
                {
                    var game = RequireModGameDirectory();
                    var packId = GetStr(root, "packId");
                    var target = GetStr(root, "target");
                    _contentPacks.RemoveCustomRule(game, packId, target);
                    PushCpCustomRulesAndOverview(game, packId);
                    Post(new { type = "toast", message = $"已删除规则 {target}。" });
                    return true;
                }
            }
        }
        catch (Exception ex)
        {
            _skinsLogger.LogError(ex, "ContentPatcher 操作失败 ({Type}): {Message}", type, ex.Message);
            Post(new { type = "toast", message = ex.Message });
            return true;
        }
        return false;
    }

    private void HandleSaveCpCardCrop(
        JsonElement root,
        string token,
        (string Token, string Directory, string PackId, string AssetKey, System.Windows.Media.Imaging.BitmapSource Image) pending)
    {
        try
        {
            if (!string.Equals(pending.Directory, RequireModGameDirectory(), StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("当前游戏已切换，请重新选择图片。");

            int x = root.GetProperty("x").GetInt32();
            int y = root.GetProperty("y").GetInt32();
            int size = root.GetProperty("size").GetInt32();
            var bitmap = SkinCropImage.RenderSquare(pending.Image, new Int32Rect(x, y, size, size));
            _contentPacks.SaveCroppedCardImage(pending.Directory, pending.PackId, pending.AssetKey, bitmap);
            _pendingCpCrop = null;

            Post(new { type = "skinsCropSaved", payload = new { token, success = true } });
            PushCpCardsAndOverview(pending.Directory, pending.PackId);
            Post(new { type = "toast", message = $"已保存卡面 {pending.AssetKey} 到内容包。" });
        }
        catch (Exception ex)
        {
            Post(new { type = "skinsCropSaved", payload = new { token, success = false, error = ex.Message } });
        }
    }

    private void HandleSaveCpCharacterCrop(
        JsonElement root,
        string token,
        PendingCpCharacterCrop pending)
    {
        try
        {
            if (!string.Equals(pending.Directory, RequireModGameDirectory(), StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("当前游戏已切换，请重新选择图片。");

            bool containFlag = root.TryGetProperty("contain", out var containEl) && containEl.ValueKind == JsonValueKind.True;
            string mode = root.TryGetProperty("mode", out var modeEl) ? (modeEl.GetString() ?? "") : "";
            if (string.IsNullOrEmpty(mode))
                mode = containFlag ? "contain" : "crop";

            System.Windows.Media.Imaging.BitmapSource rendered;
            if (string.Equals(mode, "contain", StringComparison.OrdinalIgnoreCase))
            {
                var fullRect = new Int32Rect(0, 0, pending.Image.PixelWidth, pending.Image.PixelHeight);
                rendered = SkinCropImage.RenderRegion(pending.Image, fullRect, pending.Target.Width, pending.Target.Height, contain: true);
            }
            else
            {
                var rect = new Int32Rect(
                    root.GetProperty("x").GetInt32(),
                    root.GetProperty("y").GetInt32(),
                    root.GetProperty("width").GetInt32(),
                    root.GetProperty("height").GetInt32());
                rendered = string.Equals(mode, "free", StringComparison.OrdinalIgnoreCase)
                    ? SkinCropImage.CropRegion(pending.Image, rect)
                    : SkinCropImage.RenderRegion(pending.Image, rect, pending.Target.Width, pending.Target.Height, contain: false);
            }

            _contentPacks.SaveCroppedCharacterTexture(pending.Directory, pending.PackId, pending.AssetKey, rendered);
            _pendingCpCharacterCrop = null;

            Post(new { type = "characterCropSaved", payload = new { token, success = true } });
            PushCpCharacterAndOverview(pending.Directory, pending.PackId, pending.HeroId, pending.SkinItemId);
            Post(new { type = "toast", message = $"已保存裁剪贴图 {pending.AssetKey}。" });
        }
        catch (Exception ex)
        {
            _skinsLogger.LogError(ex, "保存角色贴图裁剪失败：{Message}", ex.Message);
            Post(new { type = "characterCropSaved", payload = new { token, success = false, error = ex.Message } });
        }
    }

    private void TryRunFirstOpenCpModTransition(string game)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(game) || !Directory.Exists(Path.Combine(game, Services.Modding.ModManager.LoaderFolderName)))
                return;

            var normalized = Path.GetFullPath(game).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            var cfg = AppConfigStore.Load();
            var checkedDirs = cfg.App.ContentPatcherLegacyCheckDirs ?? [];
            if (checkedDirs.Any(d => string.Equals(d, normalized, StringComparison.OrdinalIgnoreCase)))
                return;

            var transition = _modManager.EnsureContentPatcherModTransition(game);

            // 停用旧模组后顺带确保 ContentPatcher 自身总开关处于开启状态
            if (transition.LegacyModsFound
                && transition.ContentPatcherInstalled
                && (transition.EnabledContentPatcher || transition.ContentPatcherAlreadyEnabled))
            {
                var cpCfg = _contentPacks.GetModSettings(game);
                if (!cpCfg.Enabled)
                {
                    cpCfg.Enabled = true;
                    _contentPacks.SaveModSettings(game, cpCfg);
                }
            }

            // 仅在没有文件占用失败时记为已处理；若因游戏运行失败，下次打开仍可自动重试
            if (transition.FailedMods.Count == 0)
            {
                AppConfigStore.Update(c =>
                {
                    var list = c.App.ContentPatcherLegacyCheckDirs ?? [];
                    if (!list.Any(d => string.Equals(d, normalized, StringComparison.OrdinalIgnoreCase)))
                    {
                        list.Add(normalized);
                        c.App.ContentPatcherLegacyCheckDirs = list;
                    }
                });
            }

            if (transition.LegacyModsFound)
            {
                _ = PushModStatusAsync();
                if (!string.IsNullOrWhiteSpace(transition.NoticeMessage))
                {
                    Post(new
                    {
                        type = "cpTransitionNotice",
                        payload = new
                        {
                            message = transition.NoticeMessage,
                            disabledMods = transition.DisabledLegacyMods,
                            enabledContentPatcher = transition.EnabledContentPatcher,
                            contentPatcherInstalled = transition.ContentPatcherInstalled,
                            failedMods = transition.FailedMods,
                            severity = transition.FailedMods.Count > 0 || !transition.ContentPatcherInstalled ? "warn" : "info"
                        }
                    });
                    Post(new { type = "toast", message = transition.NoticeMessage });
                }
            }
        }
        catch (Exception ex)
        {
            _skinsLogger.LogWarning(ex, "首次打开 Content Patcher 页检查旧版替换模组时异常");
        }
    }

    private void PushCpOverview(string game)
    {
        var settings = _contentPacks.GetModSettings(game);
        var packs = string.IsNullOrWhiteSpace(game) ? new List<ContentPackSummary>() : _contentPacks.ListPacks(game);
        var legacy = string.IsNullOrWhiteSpace(game) ? new List<LegacyMigrationCandidate>() : _contentPacks.DiscoverLegacyCandidates(game);
        var packsRoot = string.IsNullOrWhiteSpace(game) ? "" : ContentPackManager.PacksRoot(game);
        Post(new { type = "cpOverviewData", payload = new { settings, packs, legacyCandidates = legacy, packsRoot } });
    }

    private void PushCpCardsAndOverview(string game, string packId)
    {
        var cards = _contentPacks.GetCardsWorkspace(game, packId);
        Post(new { type = "cpCardsData", payload = new { packId, cards } });
        PushCpOverview(game);
    }

    private void PushCpCharacterAndOverview(string game, string packId, int heroId, int skinItemId)
    {
        if (heroId > 0)
        {
            var ws = _contentPacks.GetCharacterWorkspace(game, packId, heroId, skinItemId);
            Post(new { type = "cpCharacterWorkspace", payload = ws });
        }
        var heroes = _contentPacks.GetHeroesSummary(game, packId);
        Post(new { type = "cpHeroesData", payload = new { packId, heroes } });
        PushCpOverview(game);
    }

    private void PushCpAudioAndOverview(string game, string packId)
    {
        var items = _contentPacks.GetAudioWorkspace(game, packId);
        var index = GameAudioIndex.TryLoad(game);
        Post(new
        {
            type = "cpAudioData",
            payload = new
            {
                packId,
                items,
                indexReady = index != null,
                indexEntries = index?.Entries.Count ?? 0
            }
        });
        PushCpOverview(game);
    }

    private void PushCpVideosAndOverview(string game, string packId)
    {
        var items = _contentPacks.GetVideosWorkspace(game, packId);
        Post(new { type = "cpVideosData", payload = new { packId, items } });
        PushCpOverview(game);
    }

    private void PushCpCustomRulesAndOverview(string game, string packId)
    {
        var items = _contentPacks.GetCustomRulesWorkspace(game, packId);
        Post(new { type = "cpCustomRulesData", payload = new { packId, items } });
        PushCpOverview(game);
    }

    private static string GetStr(JsonElement root, string prop, string fallback = "") =>
        root.TryGetProperty(prop, out var el) && el.ValueKind == JsonValueKind.String ? (el.GetString() ?? fallback) : fallback;

    private static int GetInt(JsonElement root, string prop, int fallback = 0) =>
        root.TryGetProperty(prop, out var el) && el.TryGetInt32(out int val) ? val : fallback;

    private static float GetFloat(JsonElement root, string prop, float fallback = 0f) =>
        root.TryGetProperty(prop, out var el) && el.TryGetSingle(out float val) ? val : fallback;
}
