#nullable enable
using System.IO;
using System.Text.Json;
using System.Windows.Media.Imaging;
using AstralParty.Toys.Services.Skins.Media;

namespace AstralParty.Toys.Services.Skins.ContentPatcher;

public sealed partial class ContentPackManager
{
    public static readonly string[] StandardHeroActions =
    [
        "Idle", "Walk", "Walk-back", "Show", "Talent",
        "Hit", "Hit-01", "Hit-02", "Cheer", "Cry", "Lose", "Die",
        "Eat", "Vomit", "Electricshock", "Hospitalized",
        "Fight-idle-attack", "Fight-idle-defense", "Fight-move",
        "Fight-attack", "Fight-hit", "Fight-dodge"
    ];

    private static readonly (string Slot, string Label)[] HeroTextureSlotOrder =
    [
        ("Character", "完整立绘"),
        ("SfwCharacter", "SFW 立绘"),
        ("CharacterReady", "准备/半身立绘"),
        ("SfwCharacterReady", "SFW 准备立绘"),
        ("CharacterThin", "选人细卡立绘"),
        ("SfwCharacterThin", "SFW 细卡立绘"),
        ("ProfilePhoto", "角色头像"),
        ("RolePhoto", "角色缩略图"),
        ("SfwRolePhoto", "SFW 缩略图"),
        ("Bust0", "常规半身 0"),
        ("Bust1", "特写半身 1"),
        ("SfwBust0", "SFW 半身 0"),
        ("SfwBust1", "SFW 半身 1"),
        ("CharacterLevelUp", "觉醒立绘"),
        ("InGameCharacter", "HUD 角色图"),
        ("InGameCharacterSFW", "SFW HUD 图")
    ];

    private string PackFileUrl(string packId, string packDir, string relativePath)
    {
        string norm = NormalizeRelativePath(relativePath);
        string stamp = "0";
        try
        {
            string full = ResolveSafePackFilePath(packDir, norm);
            if (File.Exists(full)) stamp = File.GetLastWriteTimeUtc(full).Ticks.ToString();
        }
        catch { }

        string encodedRel = string.Join('/', norm.Split('/').Select(Uri.EscapeDataString));
        return $"https://contentpacks.aspatoys.hiynet.localhost/{Uri.EscapeDataString(packId)}/{encodedRel}?v={stamp}";
    }

    // ------------------------------------------------------------------ Cards Editor

    public List<ContentPackCardItem> GetCardsWorkspace(string gameDirectory, string packId)
    {
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        var baseCards = _legacySkinManager.GetCards(gameDirectory, "default");
        var ruleByTarget = new Dictionary<string, ContentPatchEntry>(StringComparer.OrdinalIgnoreCase);
        foreach (var entry in doc.Changes)
        {
            if (entry != null && entry.Enabled && !string.IsNullOrWhiteSpace(entry.Target))
                ruleByTarget[entry.Target.Trim()] = entry;
        }

        var result = new List<ContentPackCardItem>(baseCards.Count);
        var coveredKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var card in baseCards)
        {
            coveredKeys.Add(card.AssetKey);
            var item = new ContentPackCardItem
            {
                AssetKey = card.AssetKey,
                FileName = card.FileName,
                CardId = card.CardId,
                CardName = card.CardName,
                Category = card.Category,
                IsSfw = card.IsSfw,
                DefaultPreviewUrl = card.FallbackUrl
            };

            if (card.CardId > 0 && (
                ruleByTarget.TryGetValue($"CardVideoFull:{card.CardId}", out var vidEntry)
                || ruleByTarget.TryGetValue($"CardVideo:{card.CardId}", out vidEntry)))
            {
                item.IsCustomized = true;
                item.IsVideo = true;
                item.FullCard = vidEntry.Target.StartsWith("CardVideoFull:", StringComparison.OrdinalIgnoreCase)
                                || (vidEntry.FullCard ?? false);
                item.CustomFromFile = vidEntry.FromFile ?? "";
                item.PreviewUrl = TryResolveVideoPosterUrl(manifest.Id, packDir, item.CustomFromFile);
            }
            else if (ruleByTarget.TryGetValue($"Texture:{card.AssetKey}", out var texEntry)
                     || (card.CardId > 0 && ruleByTarget.TryGetValue($"Card:{card.CardId}", out texEntry)))
            {
                item.IsCustomized = true;
                item.CustomFromFile = texEntry.FromFile ?? "";
                if (!string.IsNullOrWhiteSpace(item.CustomFromFile))
                    item.PreviewUrl = PackFileUrl(manifest.Id, packDir, item.CustomFromFile);
            }

            result.Add(item);
        }

        // 补充仅存在于内容包里、未出现在默认清单里的卡面目标
        foreach (var kv in ruleByTarget)
        {
            if (!kv.Key.StartsWith("Texture:UT_", StringComparison.OrdinalIgnoreCase)) continue;
            string assetKey = kv.Key["Texture:".Length..];
            if (!coveredKeys.Add(assetKey)) continue;
            if (!assetKey.StartsWith("UT_HandCard_", StringComparison.OrdinalIgnoreCase)
                && !assetKey.StartsWith("UT_Event_", StringComparison.OrdinalIgnoreCase)
                && !assetKey.StartsWith("UT_Destiny_", StringComparison.OrdinalIgnoreCase)
                && !assetKey.StartsWith("UT_MapEvent_", StringComparison.OrdinalIgnoreCase)
                && !assetKey.StartsWith("UT_Item_AltArt_", StringComparison.OrdinalIgnoreCase))
                continue;

            string rel = kv.Value.FromFile ?? "";
            result.Add(new ContentPackCardItem
            {
                AssetKey = assetKey,
                FileName = assetKey + ".png",
                CardName = assetKey,
                Category = "其它卡面",
                IsCustomized = true,
                CustomFromFile = rel,
                PreviewUrl = string.IsNullOrEmpty(rel) ? "" : PackFileUrl(manifest.Id, packDir, rel)
            });
        }

        return result.OrderByDescending(c => c.IsCustomized)
            .ThenBy(c => c.Category)
            .ThenBy(c => c.CardId > 0 ? c.CardId : int.MaxValue)
            .ThenBy(c => c.AssetKey, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    public void SetCardImageFile(string gameDirectory, string packId, string assetKey, string sourceImagePath)
    {
        string ext = Path.GetExtension(sourceImagePath).ToLowerInvariant();
        if (ext is not (".png" or ".jpg" or ".jpeg"))
            throw new InvalidOperationException("请选择 PNG 或 JPG 格式的图片。");

        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        string safeKey = SanitizeFolderName(assetKey);
        string rel = $"assets/cards/{safeKey}{ext}";
        string dst = ResolveSafePackFilePath(packDir, rel);
        Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
        File.Copy(sourceImagePath, dst, overwrite: true);

        UpsertRule(doc, new ContentPatchEntry
        {
            LogName = "Card " + safeKey,
            Action = "Load",
            Target = "Texture:" + safeKey,
            FromFile = rel
        });
        SavePackDocuments(packDir, manifest, doc);
    }

    public void SaveCroppedCardImage(string gameDirectory, string packId, string assetKey, BitmapSource bitmap)
    {
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        string safeKey = SanitizeFolderName(assetKey);
        string rel = $"assets/cards/{safeKey}.png";
        string dst = ResolveSafePackFilePath(packDir, rel);
        SaveBitmapPng(bitmap, dst);

        UpsertRule(doc, new ContentPatchEntry
        {
            LogName = "Card " + safeKey,
            Action = "Load",
            Target = "Texture:" + safeKey,
            FromFile = rel
        });
        SavePackDocuments(packDir, manifest, doc);
    }

    public void SetCardVideoFile(string gameDirectory, string packId, int cardId, string sourceUsmPath, bool fullCard, string? posterPngPath = null)
    {
        if (cardId <= 0) throw new ArgumentException("需要有效的卡牌数字 ID。");
        if (!File.Exists(sourceUsmPath) || !sourceUsmPath.EndsWith(".usm", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("请选择 .usm 动态卡面视频文件。");
        if (!CriUsmMuxer.IsValidUsmFile(sourceUsmPath, out var usmErr))
            throw new InvalidOperationException(usmErr ?? "无效的 CRI USM 视频文件。");

        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        string rel = $"assets/videos/VCard_{cardId}.usm";
        string dst = ResolveSafePackFilePath(packDir, rel);
        Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
        if (!string.Equals(Path.GetFullPath(sourceUsmPath), Path.GetFullPath(dst), StringComparison.OrdinalIgnoreCase))
            File.Copy(sourceUsmPath, dst, overwrite: true);

        CopyOptionalPoster(packDir, rel, posterPngPath);

        RemoveRule(doc, $"CardVideo:{cardId}");
        RemoveRule(doc, $"CardVideoFull:{cardId}");
        UpsertRule(doc, new ContentPatchEntry
        {
            LogName = $"CardVideo {cardId}",
            Action = "Load",
            Target = (fullCard ? "CardVideoFull:" : "CardVideo:") + cardId,
            FromFile = rel,
            FullCard = fullCard ? true : null
        });
        SavePackDocuments(packDir, manifest, doc);
    }

    public void UpdateCardVideoMode(string gameDirectory, string packId, int cardId, bool fullCard)
    {
        if (cardId <= 0) throw new ArgumentException("需要有效的卡牌数字 ID。");
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        var existing = doc.Changes.FirstOrDefault(e =>
            e != null && (
                string.Equals(e.Target, $"CardVideo:{cardId}", StringComparison.OrdinalIgnoreCase)
                || string.Equals(e.Target, $"CardVideoFull:{cardId}", StringComparison.OrdinalIgnoreCase)))
            ?? throw new InvalidOperationException("该卡牌尚未绑定动态卡面视频。");

        string fromFile = existing.FromFile ?? "";
        RemoveRule(doc, $"CardVideo:{cardId}");
        RemoveRule(doc, $"CardVideoFull:{cardId}");
        UpsertRule(doc, new ContentPatchEntry
        {
            LogName = $"CardVideo {cardId}",
            Action = "Load",
            Target = (fullCard ? "CardVideoFull:" : "CardVideo:") + cardId,
            FromFile = fromFile,
            FullCard = fullCard ? true : null
        });
        SavePackDocuments(packDir, manifest, doc);
    }

    public void RemoveCardRule(string gameDirectory, string packId, string assetKey, int cardId = 0)
    {
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        if (!string.IsNullOrWhiteSpace(assetKey)) RemoveRule(doc, "Texture:" + assetKey.Trim());
        if (cardId > 0)
        {
            RemoveRule(doc, "Card:" + cardId);
            RemoveRule(doc, "CardVideo:" + cardId);
            RemoveRule(doc, "CardVideoFull:" + cardId);
        }
        SavePackDocuments(packDir, manifest, doc);
    }

    // ------------------------------------------------------------------ Characters Editor (No Schemes)

    public List<ContentPackHeroScopeSummary> GetHeroesSummary(string gameDirectory, string packId)
    {
        var (_, _, doc) = LoadPack(gameDirectory, packId);
        if (_protocol == null || !Directory.Exists(_gameDataDir)) return [];

        var details = CharacterSkinCatalog.LoadDetailed(_protocol, _gameDataDir);
        var heroTextures = new Dictionary<int, HashSet<string>>();
        foreach (var d in details)
        {
            if (heroTextures.ContainsKey(d.HeroId)) continue;
            var slots = CharacterImageSize.ResolveSlots(_protocol, _gameDataDir, d.HeroId, d.ItemId);
            heroTextures[d.HeroId] = new HashSet<string>(slots.Values.Select(s => s.Asset), StringComparer.OrdinalIgnoreCase);
        }

        // 统计各 Hero / Skin 在当前内容包内的规则数量
        var animCounts = new Dictionary<(int HeroId, int SkinId), int>();
        var customTextureKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var customVideoKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var entry in doc.Changes)
        {
            if (entry == null || !entry.Enabled || string.IsNullOrWhiteSpace(entry.Target)) continue;
            if (entry.Target.StartsWith("Texture:", StringComparison.OrdinalIgnoreCase))
            {
                customTextureKeys.Add(entry.Target["Texture:".Length..].Trim());
            }
            else if (entry.Target.StartsWith("Video:", StringComparison.OrdinalIgnoreCase))
            {
                customVideoKeys.Add(entry.Target["Video:".Length..].Trim());
            }
            else if (TryParseCharacterAnimTarget(entry.Target, out int hId, out int sId, out _))
            {
                var k = (hId, sId);
                animCounts[k] = animCounts.GetValueOrDefault(k) + 1;
            }
        }

        var result = new List<ContentPackHeroScopeSummary>();
        foreach (var group in details.GroupBy(d => d.HeroId).OrderBy(g => g.Key))
        {
            var first = group.First();
            int heroId = group.Key;
            string heroName = string.IsNullOrWhiteSpace(first.HeroName) ? $"角色 {heroId}" : first.HeroName;

            var heroVideoKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var defaultSkin = group.FirstOrDefault(s => s.ItemId == 100000000 + heroId * 1000 + 1) ?? first;
            var skins = new List<ContentPackSkinScopeSummary>
            {
                new()
                {
                    SkinItemId = 0,
                    SkinName = "全部皮肤通用",
                    CharacterLabel = "",
                    SkillVideoKey = defaultSkin.SkillVideo,
                    SfwSkillVideoKey = defaultSkin.SfwSkillVideo,
                    CustomAnimCount = animCounts.GetValueOrDefault((heroId, 0)),
                    CustomVideoCount = CountMatchingVideos(customVideoKeys, defaultSkin)
                }
            };
            int heroAnimTotal = animCounts.GetValueOrDefault((heroId, 0));
            foreach (var s in group)
            {
                int c = animCounts.GetValueOrDefault((heroId, s.ItemId));
                heroAnimTotal += c;
                if (!string.IsNullOrWhiteSpace(s.SkillVideo)) heroVideoKeys.Add(s.SkillVideo);
                if (!string.IsNullOrWhiteSpace(s.SfwSkillVideo)) heroVideoKeys.Add(s.SfwSkillVideo);
                if (!string.IsNullOrWhiteSpace(s.PreviewVideo)) heroVideoKeys.Add(s.PreviewVideo);
                skins.Add(new ContentPackSkinScopeSummary
                {
                    SkinItemId = s.ItemId,
                    SkinName = s.Name,
                    CharacterLabel = s.Label,
                    SkillVideoKey = s.SkillVideo,
                    SfwSkillVideoKey = s.SfwSkillVideo,
                    CustomAnimCount = c,
                    CustomVideoCount = CountMatchingVideos(customVideoKeys, s)
                });
            }

            // 粗统计关联到此角色的自定义贴图规则数
            int texCount = 0;
            if (heroTextures.TryGetValue(heroId, out var knownAssets))
            {
                foreach (var k in customTextureKeys)
                    if (knownAssets.Contains(k) || k.Contains($"_{heroId}_", StringComparison.OrdinalIgnoreCase) || k.EndsWith($"_{heroId}", StringComparison.OrdinalIgnoreCase))
                        texCount++;
            }
            int vidCount = heroVideoKeys.Count(k => customVideoKeys.Contains(k));

            result.Add(new ContentPackHeroScopeSummary
            {
                HeroId = heroId,
                HeroName = heroName,
                Skins = skins,
                CustomTextureCount = texCount,
                CustomAnimCount = heroAnimTotal,
                CustomVideoCount = vidCount
            });
        }
        return result;
    }

    private static int CountMatchingVideos(HashSet<string> customVideoKeys, CharacterSkinDetail skin)
    {
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        int count = 0;
        foreach (var k in new[] { skin.SkillVideo, skin.SfwSkillVideo, skin.PreviewVideo })
        {
            if (string.IsNullOrWhiteSpace(k) || !seen.Add(k)) continue;
            if (customVideoKeys.Contains(k)) count++;
        }
        return count;
    }

    public ContentPackCharacterWorkspace GetCharacterWorkspace(string gameDirectory, string packId, int heroId, int skinItemId)
    {
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        var ws = new ContentPackCharacterWorkspace
        {
            PackId = manifest.Id,
            HeroId = heroId,
            HeroName = $"角色 {heroId}",
            SkinItemId = skinItemId,
            SkinName = skinItemId == 0 ? "全部皮肤通用" : skinItemId.ToString(),
            TemplateCacheDirectory = CharacterBundleCatalog.DefaultTemplateCacheDirectory(gameDirectory)
        };

        var ruleByTarget = new Dictionary<string, ContentPatchEntry>(StringComparer.OrdinalIgnoreCase);
        foreach (var e in doc.Changes)
        {
            if (e != null && e.Enabled && !string.IsNullOrWhiteSpace(e.Target))
                ruleByTarget[e.Target.Trim()] = e;
        }

        if (_protocol != null && Directory.Exists(_gameDataDir))
        {
            var details = CharacterSkinCatalog.LoadDetailed(_protocol, _gameDataDir).Where(d => d.HeroId == heroId).ToList();
            if (details.Count > 0)
            {
                ws.HeroName = string.IsNullOrWhiteSpace(details[0].HeroName) ? ws.HeroName : details[0].HeroName;
                var defaultSkin = details.FirstOrDefault(d => d.ItemId == 100000000 + heroId * 1000 + 1) ?? details[0];
                var targetSkin = skinItemId > 0 ? details.FirstOrDefault(d => d.ItemId == skinItemId) : defaultSkin;
                if (skinItemId > 0 && targetSkin != null) ws.SkinName = targetSkin.Name;

                int probeSkinId = targetSkin?.ItemId ?? 0;
                var resolved = CharacterImageSize.ResolveSlots(_protocol, _gameDataDir, heroId, probeSkinId);
                var seenAssets = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

                foreach (var (slot, label) in HeroTextureSlotOrder)
                {
                    if (!resolved.TryGetValue(slot, out var target) || string.IsNullOrWhiteSpace(target.Asset)) continue;
                    if (!seenAssets.Add(target.Asset)) continue;
                    var slotItem = new ContentPackHeroTextureSlot
                    {
                        Slot = slot,
                        Label = label,
                        AssetKey = target.Asset,
                        RecommendedWidth = target.Width,
                        RecommendedHeight = target.Height
                    };
                    if (ruleByTarget.TryGetValue("Texture:" + target.Asset, out var rule))
                    {
                        slotItem.IsCustomized = true;
                        slotItem.CustomFromFile = rule.FromFile ?? "";
                        if (!string.IsNullOrWhiteSpace(slotItem.CustomFromFile))
                            slotItem.PreviewUrl = PackFileUrl(manifest.Id, packDir, slotItem.CustomFromFile);
                    }
                    ws.TextureSlots.Add(slotItem);
                }

                // 角色技能视频 / 预览视频槽位
                if (targetSkin != null)
                {
                    var videoCandidates = new (string Slot, string Label, string Key, int W, int H, bool Alpha)[]
                    {
                        ("SkillVideo", "技能释放视频", targetSkin.SkillVideo, 1500, 1080, true),
                        ("SfwSkillVideo", "技能释放视频 (SFW)", targetSkin.SfwSkillVideo, 1500, 1080, true),
                        ("PreviewVideo", "皮肤展示视频", targetSkin.PreviewVideo, 704, 396, false)
                    };
                    var seenVideoKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                    foreach (var vc in videoCandidates)
                    {
                        if (string.IsNullOrWhiteSpace(vc.Key) || !seenVideoKeys.Add(vc.Key)) continue;
                        var vSlot = new ContentPackHeroVideoSlot
                        {
                            Slot = vc.Slot,
                            Label = vc.Label,
                            VideoKey = vc.Key,
                            RecommendedWidth = vc.W,
                            RecommendedHeight = vc.H,
                            DefaultPreserveAlpha = vc.Alpha
                        };
                        if (ruleByTarget.TryGetValue("Video:" + vc.Key, out var vRule))
                        {
                            vSlot.IsCustomized = true;
                            vSlot.CustomFromFile = vRule.FromFile ?? "";
                            vSlot.PosterUrl = TryResolveVideoPosterUrl(manifest.Id, packDir, vSlot.CustomFromFile);
                            vSlot.FileSizeBytes = TryGetPackFileSize(packDir, vSlot.CustomFromFile);
                            vSlot.HasAlpha = TryCheckPackUsmHasAlpha(packDir, vSlot.CustomFromFile);
                        }
                        ws.VideoSlots.Add(vSlot);
                    }
                }
            }
        }

        // 动作规则列表：标准动作 + 当前包内额外自定义动作名
        var actionMap = new Dictionary<string, ContentPatchEntry>(StringComparer.OrdinalIgnoreCase);
        foreach (var e in doc.Changes)
        {
            if (e == null || !e.Enabled || string.IsNullOrWhiteSpace(e.Target)) continue;
            if (!TryParseCharacterAnimTarget(e.Target, out int hId, out int sId, out string act)) continue;
            if (hId == heroId && sId == skinItemId)
                actionMap[act] = e;
        }

        var actionNames = new List<string>(StandardHeroActions);
        foreach (var act in actionMap.Keys)
            if (!actionNames.Contains(act, StringComparer.OrdinalIgnoreCase))
                actionNames.Add(act);

        foreach (var act in actionNames)
        {
            string target = FormatCharacterAnimTarget(heroId, skinItemId, act);
            var item = new ContentPackHeroAnimEntry { ActionName = act, Target = target };
            if (actionMap.TryGetValue(act, out var entry))
            {
                item.IsCustomized = true;
                item.Fps = entry.Fps ?? 30f;
                item.Loop = entry.Loop ?? true;
                item.PivotX = entry.PivotX ?? 0.5f;
                item.PivotY = entry.PivotY ?? 0.1f;
                item.PixelsPerUnit = entry.PixelsPerUnit ?? 100f;
                item.Scale = entry.Scale ?? 1.0f;

                if (!string.IsNullOrWhiteSpace(entry.AtlasFile))
                {
                    item.Mode = !string.IsNullOrWhiteSpace(entry.AtlasData) ? "atlas" : "grid";
                    item.AtlasFile = entry.AtlasFile;
                    item.AtlasData = entry.AtlasData ?? "";
                    item.AtlasPreviewUrl = PackFileUrl(manifest.Id, packDir, entry.AtlasFile);
                    if (!string.IsNullOrWhiteSpace(entry.AtlasData))
                    {
                        item.AtlasDataUrl = PackFileUrl(manifest.Id, packDir, entry.AtlasData);
                        TryReadAtlasSummary(ResolveSafePackFilePath(packDir, entry.AtlasData), item, manifest.Id, packDir, entry.AtlasFile);
                    }
                    else
                    {
                        item.Cols = entry.Cols ?? 1;
                        item.Rows = entry.Rows ?? 1;
                        item.FrameCount = entry.FrameCount ?? (item.Cols * item.Rows);
                    }
                }
                else if (entry.Frames is { Count: > 0 })
                {
                    item.Mode = "frames";
                    item.FrameCount = entry.Frames.Count;
                    foreach (var fr in entry.Frames)
                        item.FrameUrls.Add(PackFileUrl(manifest.Id, packDir, fr));
                }
            }
            ws.Animations.Add(item);
        }

        return ws;
    }

    public void SetCharacterTextureFile(string gameDirectory, string packId, string assetKey, string sourceFile)
    {
        string ext = Path.GetExtension(sourceFile).ToLowerInvariant();
        if (ext is not (".png" or ".jpg" or ".jpeg"))
            throw new InvalidOperationException("请选择 PNG 或 JPG 图片。");

        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        string safeKey = SanitizeFolderName(assetKey);
        string rel = $"assets/images/{safeKey}{ext}";
        string dst = ResolveSafePackFilePath(packDir, rel);
        Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
        File.Copy(sourceFile, dst, overwrite: true);

        UpsertRule(doc, new ContentPatchEntry
        {
            LogName = "Texture " + safeKey,
            Action = "Load",
            Target = "Texture:" + safeKey,
            FromFile = rel
        });
        SavePackDocuments(packDir, manifest, doc);
    }

    public void SaveCroppedCharacterTexture(string gameDirectory, string packId, string assetKey, BitmapSource bitmap)
    {
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        string safeKey = SanitizeFolderName(assetKey);
        string rel = $"assets/images/{safeKey}.png";
        SaveBitmapPng(bitmap, ResolveSafePackFilePath(packDir, rel));

        UpsertRule(doc, new ContentPatchEntry
        {
            LogName = "Texture " + safeKey,
            Action = "Load",
            Target = "Texture:" + safeKey,
            FromFile = rel
        });
        SavePackDocuments(packDir, manifest, doc);
    }

    public void RemoveTextureRule(string gameDirectory, string packId, string assetKey)
    {
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        RemoveRule(doc, "Texture:" + assetKey.Trim());
        SavePackDocuments(packDir, manifest, doc);
    }

    public AtlasPackResult PackCharacterAnimationFromFrames(
        string gameDirectory,
        string packId,
        int heroId,
        int skinItemId,
        string actionName,
        IReadOnlyList<string> frameFiles,
        float fps = 30f,
        bool loop = true,
        float pivotX = 0.5f,
        float pivotY = 0.1f,
        float ppu = 100f,
        float scale = 1f)
    {
        if (heroId <= 0 || string.IsNullOrWhiteSpace(actionName))
            throw new ArgumentException("角色 ID 与动作名称不能为空。");

        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        string safeAct = SanitizeFolderName(actionName);
        string scopeTag = skinItemId > 0 ? $"{heroId}_{skinItemId}" : $"{heroId}";
        string relPng = $"assets/atlases/{scopeTag}_{safeAct}.png";
        string relJson = $"assets/atlases/{scopeTag}_{safeAct}.atlas.json";

        var inputs = frameFiles.Select(f => new SpriteFrameInput(f, pivotX, pivotY)).ToList();
        var packRes = SpriteAtlasPacker.PackFromFiles(
            inputs,
            ResolveSafePackFilePath(packDir, relPng),
            ResolveSafePackFilePath(packDir, relJson));

        string target = FormatCharacterAnimTarget(heroId, skinItemId, actionName.Trim());
        string pageSuffix = packRes.PageCount > 1 ? $", {packRes.PageCount}p" : "";
        UpsertRule(doc, new ContentPatchEntry
        {
            LogName = $"Anim {actionName} ({packRes.FrameCount}f, {packRes.Width}x{packRes.Height}{pageSuffix})",
            Action = "Load",
            Target = target,
            AtlasFile = relPng,
            AtlasData = relJson,
            Fps = fps > 0 ? fps : 30f,
            Loop = loop,
            PivotX = pivotX,
            PivotY = pivotY,
            PixelsPerUnit = ppu > 0 ? ppu : 100f,
            Scale = scale > 0 ? scale : 1f
        });
        SavePackDocuments(packDir, manifest, doc);
        return packRes;
    }

    public void ImportCharacterAtlas(
        string gameDirectory,
        string packId,
        int heroId,
        int skinItemId,
        string actionName,
        string atlasPngPath,
        string? atlasJsonPath,
        float fps,
        bool loop,
        int cols,
        int rows,
        int frameCount,
        float pivotX,
        float pivotY,
        float ppu,
        float scale)
    {
        if (!File.Exists(atlasPngPath)) throw new FileNotFoundException("找不到图集 PNG", atlasPngPath);
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        string safeAct = SanitizeFolderName(actionName);
        string scopeTag = skinItemId > 0 ? $"{heroId}_{skinItemId}" : $"{heroId}";
        string relPng = $"assets/atlases/{scopeTag}_{safeAct}.png";
        string dstPng = ResolveSafePackFilePath(packDir, relPng);
        Directory.CreateDirectory(Path.GetDirectoryName(dstPng)!);
        File.Copy(atlasPngPath, dstPng, overwrite: true);

        string? relJson = null;
        if (!string.IsNullOrWhiteSpace(atlasJsonPath) && File.Exists(atlasJsonPath))
        {
            relJson = $"assets/atlases/{scopeTag}_{safeAct}.atlas.json";
            string dstJson = ResolveSafePackFilePath(packDir, relJson);
            File.Copy(atlasJsonPath, dstJson, overwrite: true);
        }

        var entry = new ContentPatchEntry
        {
            LogName = $"Anim {actionName}",
            Action = "Load",
            Target = FormatCharacterAnimTarget(heroId, skinItemId, actionName.Trim()),
            AtlasFile = relPng,
            AtlasData = relJson,
            Fps = fps > 0 ? fps : 30f,
            Loop = loop,
            PivotX = pivotX,
            PivotY = pivotY,
            PixelsPerUnit = ppu > 0 ? ppu : 100f,
            Scale = scale > 0 ? scale : 1f
        };
        if (relJson == null)
        {
            entry.Cols = cols > 0 ? cols : 1;
            entry.Rows = rows > 0 ? rows : 1;
            if (frameCount > 0) entry.FrameCount = frameCount;
        }
        UpsertRule(doc, entry);
        SavePackDocuments(packDir, manifest, doc);
    }

    public void UpdateCharacterAnimationParams(
        string gameDirectory,
        string packId,
        int heroId,
        int skinItemId,
        string actionName,
        float fps,
        bool loop,
        float pivotX,
        float pivotY,
        float ppu,
        float scale)
    {
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        string target = FormatCharacterAnimTarget(heroId, skinItemId, actionName.Trim());
        var existing = doc.Changes.FirstOrDefault(x =>
            string.Equals(x.Target, target, StringComparison.OrdinalIgnoreCase))
            ?? throw new InvalidOperationException("找不到该动作规则: " + target);

        existing.Fps = fps > 0 ? fps : 30f;
        existing.Loop = loop;
        existing.PivotX = pivotX;
        existing.PivotY = pivotY;
        existing.PixelsPerUnit = ppu > 0 ? ppu : 100f;
        existing.Scale = scale > 0 ? scale : 1f;
        SavePackDocuments(packDir, manifest, doc);
    }

    public void RemoveCharacterAnimation(string gameDirectory, string packId, int heroId, int skinItemId, string actionName)
    {
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        RemoveRule(doc, FormatCharacterAnimTarget(heroId, skinItemId, actionName.Trim()));
        SavePackDocuments(packDir, manifest, doc);
    }

    // ------------------------------------------------------------------ Audio Editor

    public List<ContentPackAudioItem> GetAudioWorkspace(string gameDirectory, string packId)
    {
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        var catalog = _legacyAudioManager.LoadCatalog();
        var gameIndex = GameAudioIndex.TryLoad(gameDirectory);

        var byId = new Dictionary<int, ContentPatchEntry>();
        var byName = new Dictionary<string, ContentPatchEntry>(StringComparer.OrdinalIgnoreCase);
        foreach (var entry in doc.Changes)
        {
            if (entry == null || !entry.Enabled || string.IsNullOrWhiteSpace(entry.Target)) continue;
            if (!entry.Target.StartsWith("Audio:", StringComparison.OrdinalIgnoreCase)) continue;
            string key = entry.Target["Audio:".Length..].Trim();
            if (int.TryParse(key, out int id) && id > 0) byId[id] = entry;
            else if (key.Length > 0) byName[key] = entry;
        }

        var result = new List<ContentPackAudioItem>(catalog.Count);
        foreach (var c in catalog)
        {
            bool hasOriginal = gameIndex != null && gameIndex.Entries.ContainsKey(c.Id);
            var item = new ContentPackAudioItem
            {
                Id = c.Id,
                EventName = c.Name,
                Label = c.Label,
                Category = c.Category,
                CharacterId = c.CharacterId ?? 0,
                CharacterName = c.CharacterName ?? "",
                SkinName = c.SkinName ?? "",
                SlotName = c.SlotName ?? "",
                HasOriginal = hasOriginal,
                OriginalAudioUrl = hasOriginal ? $"https://audio.aspatoys.hiynet.localhost/original/{c.Id}" : "",
                Channel = c.Category.Equals("BGM", StringComparison.OrdinalIgnoreCase) ? "Bgm"
                        : c.Category.Equals("Voice", StringComparison.OrdinalIgnoreCase) ? "Voice"
                        : "Sfx"
            };

            ContentPatchEntry? matched = null;
            if (byId.TryGetValue(c.Id, out var eId)) matched = eId;
            else if (!string.IsNullOrEmpty(c.Name) && byName.TryGetValue(c.Name, out var eName)) matched = eName;

            if (matched != null)
            {
                item.Action = string.IsNullOrWhiteSpace(matched.FromFile) ? "mute" : "replace";
                item.Channel = string.IsNullOrWhiteSpace(matched.Channel) ? item.Channel : matched.Channel;
                item.Volume = matched.Volume ?? 1.0f;
                item.Loop = matched.Loop ?? true;
                item.CustomFromFile = matched.FromFile ?? "";
                if (!string.IsNullOrWhiteSpace(item.CustomFromFile))
                    item.CustomAudioUrl = PackFileUrl(manifest.Id, packDir, item.CustomFromFile);
            }
            result.Add(item);
        }
        return result;
    }

    public void SetAudioReplacement(
        string gameDirectory,
        string packId,
        int configId,
        string eventName,
        string? wavSourcePath,
        string channel,
        float volume,
        bool loop,
        bool muteOnly)
    {
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        string fromFile = "";
        if (!muteOnly)
        {
            if (string.IsNullOrWhiteSpace(wavSourcePath) || !File.Exists(wavSourcePath))
                throw new FileNotFoundException("找不到音频文件", wavSourcePath);
            if (!wavSourcePath.EndsWith(".wav", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("ContentPatcher 音频目前要求 .wav 文件。");

            string safeBase = SanitizeFolderName((configId > 0 ? configId + "_" : "") + Path.GetFileNameWithoutExtension(wavSourcePath));
            fromFile = $"assets/audio/{safeBase}.wav";
            string dst = ResolveSafePackFilePath(packDir, fromFile);
            Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
            File.Copy(wavSourcePath, dst, overwrite: true);
        }

        string ch = string.IsNullOrWhiteSpace(channel) ? "Sfx" : channel.Trim();
        float vol = Math.Clamp(volume, 0.0f, 2.0f);
        bool? loopOpt = string.Equals(ch, "Bgm", StringComparison.OrdinalIgnoreCase) ? loop : null;

        if (configId > 0)
        {
            UpsertRule(doc, new ContentPatchEntry
            {
                LogName = string.IsNullOrWhiteSpace(eventName) ? $"Audio {configId}" : $"{eventName} ({configId})",
                Action = "Load",
                Target = $"Audio:{configId}",
                FromFile = fromFile,
                Channel = ch,
                Volume = vol,
                Loop = loopOpt
            });
        }
        if (!string.IsNullOrWhiteSpace(eventName))
        {
            UpsertRule(doc, new ContentPatchEntry
            {
                LogName = eventName,
                Action = "Load",
                Target = $"Audio:{eventName.Trim()}",
                FromFile = fromFile,
                Channel = ch,
                Volume = vol,
                Loop = loopOpt
            });
        }
        SavePackDocuments(packDir, manifest, doc);
    }

    public void RemoveAudioRule(string gameDirectory, string packId, int configId, string eventName)
    {
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        if (configId > 0) RemoveRule(doc, $"Audio:{configId}");
        if (!string.IsNullOrWhiteSpace(eventName)) RemoveRule(doc, $"Audio:{eventName.Trim()}");
        SavePackDocuments(packDir, manifest, doc);
    }

    // ------------------------------------------------------------------ Videos Editor (Video:<Key>)

    private static readonly (string Key, string Label, string Category, int W, int H)[] BuiltinVideoPresets =
    [
        ("VMonthlyCard", "月卡宣传视频", "界面视频", 1920, 1080),
        ("VKVLoop_Default", "登录 / 活动主视觉循环", "主视觉", 1920, 1080),
        ("VAccountBackground_Default", "个人信息动态背景", "界面背景", 1920, 1080),
        ("VDice_72130", "骰子动画示例 (VDice_72130)", "骰子动画", 560, 314),
        ("VSkill_Hero124_03", "技能演出示例 (VSkill_Hero124_03)", "技能演出", 1500, 1080),
        ("VHandCard_13021002", "原生动态手牌示例 (VHandCard_13021002)", "动态手牌", 880, 1205)
    ];

    public List<ContentPackVideoItem> GetVideosWorkspace(string gameDirectory, string packId)
    {
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        var byKey = new Dictionary<string, ContentPatchEntry>(StringComparer.OrdinalIgnoreCase);
        foreach (var e in doc.Changes)
        {
            if (e == null || !e.Enabled || string.IsNullOrWhiteSpace(e.Target)) continue;
            if (e.Target.StartsWith("Video:", StringComparison.OrdinalIgnoreCase))
            {
                string key = e.Target["Video:".Length..].Trim();
                if (key.Length > 0) byKey[key] = e;
            }
        }

        var items = new List<ContentPackVideoItem>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        // 动态补充全部角色皮肤的技能视频 Key 作为友好标签索引
        var dynamicPresets = new Dictionary<string, (string Label, string Category, int W, int H)>(StringComparer.OrdinalIgnoreCase);
        foreach (var p in BuiltinVideoPresets)
            dynamicPresets[p.Key] = (p.Label, p.Category, p.W, p.H);

        if (_protocol != null && Directory.Exists(_gameDataDir))
        {
            try
            {
                var details = CharacterSkinCatalog.LoadDetailed(_protocol, _gameDataDir);
                foreach (var d in details)
                {
                    string who = string.IsNullOrWhiteSpace(d.HeroName) ? $"角色 {d.HeroId}" : d.HeroName;
                    string skinLabel = string.IsNullOrWhiteSpace(d.Name) ? d.ItemId.ToString() : d.Name;
                    if (!string.IsNullOrWhiteSpace(d.SkillVideo) && !dynamicPresets.ContainsKey(d.SkillVideo))
                        dynamicPresets[d.SkillVideo] = ($"{who} · {skinLabel} 技能演出", "技能演出", 1500, 1080);
                    if (!string.IsNullOrWhiteSpace(d.SfwSkillVideo) && !dynamicPresets.ContainsKey(d.SfwSkillVideo))
                        dynamicPresets[d.SfwSkillVideo] = ($"{who} · {skinLabel} 技能演出 (SFW)", "技能演出", 1500, 1080);
                    if (!string.IsNullOrWhiteSpace(d.PreviewVideo) && !dynamicPresets.ContainsKey(d.PreviewVideo))
                        dynamicPresets[d.PreviewVideo] = ($"{who} · {skinLabel} 皮肤展示", "皮肤演出", 704, 396);
                }
            }
            catch { }
        }

        // 先放内容包中已配置的自定义 Video:<Key>
        foreach (var (key, entry) in byKey)
        {
            seen.Add(key);
            bool hasPreset = dynamicPresets.TryGetValue(key, out var preset);
            var (cat, rw, rh) = InferVideoSpec(key, hasPreset ? preset.Category : null, hasPreset ? preset.W : 0, hasPreset ? preset.H : 0);
            string rel = entry.FromFile ?? "";
            items.Add(new ContentPackVideoItem
            {
                VideoKey = key,
                Label = hasPreset && !string.IsNullOrWhiteSpace(preset.Label) ? preset.Label : (!string.IsNullOrWhiteSpace(entry.LogName) ? entry.LogName : key),
                Category = cat,
                RecommendedWidth = rw,
                RecommendedHeight = rh,
                IsCustomized = true,
                IsCustomKey = !hasPreset,
                HasAlpha = TryCheckPackUsmHasAlpha(packDir, rel),
                CustomFromFile = rel,
                PosterUrl = TryResolveVideoPosterUrl(manifest.Id, packDir, rel),
                FileSizeBytes = TryGetPackFileSize(packDir, rel)
            });
        }

        // 再放常用预设与全角色技能演出参考项
        foreach (var (key, info) in dynamicPresets)
        {
            if (!seen.Add(key)) continue;
            items.Add(new ContentPackVideoItem
            {
                VideoKey = key,
                Label = info.Label,
                Category = info.Category,
                RecommendedWidth = info.W,
                RecommendedHeight = info.H,
                IsCustomized = false,
                IsCustomKey = false
            });
        }

        return items
            .OrderByDescending(x => x.IsCustomized)
            .ThenBy(x => x.Category)
            .ThenBy(x => x.VideoKey, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    public void SetVideoFile(string gameDirectory, string packId, string videoKey, string sourceUsmPath, string? posterPngPath = null)
    {
        var key = (videoKey ?? "").Trim();
        if (key.StartsWith("Video:", StringComparison.OrdinalIgnoreCase))
            key = key["Video:".Length..].Trim();
        if (string.IsNullOrWhiteSpace(key))
            throw new ArgumentException("请填写有效的视频 Key（如 VSkill_Hero124_03、VDice_72130）。");
        if (!File.Exists(sourceUsmPath) || !sourceUsmPath.EndsWith(".usm", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("请选择有效的 .usm 视频文件。");
        if (!CriUsmMuxer.IsValidUsmFile(sourceUsmPath, out var usmErr))
            throw new InvalidOperationException(usmErr ?? "无效的 CRI USM 视频文件。");

        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        string safeKey = SanitizeFolderName(key);
        string rel = $"assets/videos/{safeKey}.usm";
        string dst = ResolveSafePackFilePath(packDir, rel);
        Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
        if (!string.Equals(Path.GetFullPath(sourceUsmPath), Path.GetFullPath(dst), StringComparison.OrdinalIgnoreCase))
            File.Copy(sourceUsmPath, dst, overwrite: true);

        CopyOptionalPoster(packDir, rel, posterPngPath);

        UpsertRule(doc, new ContentPatchEntry
        {
            LogName = $"Video {key}",
            Action = "Load",
            Target = "Video:" + key,
            FromFile = rel
        });
        SavePackDocuments(packDir, manifest, doc);
    }

    public void RemoveVideoRule(string gameDirectory, string packId, string videoKey)
    {
        var key = (videoKey ?? "").Trim();
        if (key.StartsWith("Video:", StringComparison.OrdinalIgnoreCase))
            key = key["Video:".Length..].Trim();
        if (string.IsNullOrWhiteSpace(key)) return;

        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        RemoveRule(doc, "Video:" + key);
        SavePackDocuments(packDir, manifest, doc);
    }

    // ------------------------------------------------------------------ Custom Key Editor (All Targets)

    public List<ContentPackCustomRuleItem> GetCustomRulesWorkspace(string gameDirectory, string packId)
    {
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        var list = new List<ContentPackCustomRuleItem>(doc.Changes.Count);

        for (int i = 0; i < doc.Changes.Count; i++)
        {
            var e = doc.Changes[i];
            if (e == null || string.IsNullOrWhiteSpace(e.Target)) continue;

            var target = e.Target.Trim();
            var colon = target.IndexOf(':');
            string targetType = colon > 0 ? target[..colon].Trim() : "Custom";
            string targetKey = colon > 0 ? target[(colon + 1)..].Trim() : target;
            string fromFile = e.FromFile ?? "";
            string mediaKind = InferRuleMediaKind(targetType, fromFile, e);
            string previewUrl = "";

            if (mediaKind == "image" && !string.IsNullOrWhiteSpace(fromFile))
                previewUrl = PackFileUrl(manifest.Id, packDir, fromFile);
            else if (mediaKind == "video" && !string.IsNullOrWhiteSpace(fromFile))
                previewUrl = TryResolveVideoPosterUrl(manifest.Id, packDir, fromFile);
            else if (mediaKind == "audio" && !string.IsNullOrWhiteSpace(fromFile))
                previewUrl = PackFileUrl(manifest.Id, packDir, fromFile);
            else if (mediaKind == "anim" && !string.IsNullOrWhiteSpace(e.AtlasFile))
                previewUrl = PackFileUrl(manifest.Id, packDir, e.AtlasFile);

            list.Add(new ContentPackCustomRuleItem
            {
                Index = i,
                LogName = e.LogName ?? "",
                Action = string.IsNullOrWhiteSpace(e.Action) ? "Load" : e.Action,
                Target = target,
                TargetType = targetType,
                TargetKey = targetKey,
                FromFile = fromFile,
                Enabled = e.Enabled,
                FullCard = targetType.Equals("CardVideoFull", StringComparison.OrdinalIgnoreCase) || (e.FullCard ?? false),
                Channel = e.Channel ?? "",
                Volume = e.Volume,
                Loop = e.Loop,
                PreviewUrl = previewUrl,
                MediaKind = mediaKind,
                FileSizeBytes = TryGetPackFileSize(packDir, string.IsNullOrWhiteSpace(fromFile) ? (e.AtlasFile ?? "") : fromFile)
            });
        }

        return list;
    }

    public void UpsertCustomKeyRule(
        string gameDirectory,
        string packId,
        string targetType,
        string targetKey,
        string? sourceFilePath,
        string? logName = null,
        bool? fullCard = null,
        string? channel = null,
        float? volume = null,
        bool? loop = null,
        bool muteOnly = false,
        string? posterPngPath = null)
    {
        var type = (targetType ?? "").Trim().TrimEnd(':');
        var key = (targetKey ?? "").Trim();
        if (string.IsNullOrWhiteSpace(key))
            throw new ArgumentException("请填写要替换的资源 Key。");

        string fullTarget;
        if (string.IsNullOrWhiteSpace(type) || type.Equals("Raw", StringComparison.OrdinalIgnoreCase))
        {
            if (!key.Contains(':'))
                throw new ArgumentException("完整 Target 必须包含类型前缀，例如 Texture:UT_... 或 Video:VSkill_...。");
            fullTarget = key;
            type = key[..key.IndexOf(':')].Trim();
            key = key[(key.IndexOf(':') + 1)..].Trim();
        }
        else
        {
            if (key.StartsWith(type + ":", StringComparison.OrdinalIgnoreCase))
                key = key[(type.Length + 1)..].Trim();
            if (string.IsNullOrWhiteSpace(key))
                throw new ArgumentException("资源 Key 不能为空。");
            fullTarget = $"{type}:{key}";
        }

        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        string relPath = "";
        bool isAudio = type.Equals("Audio", StringComparison.OrdinalIgnoreCase);
        bool isVideo = type.Equals("Video", StringComparison.OrdinalIgnoreCase)
                       || type.Equals("CardVideo", StringComparison.OrdinalIgnoreCase)
                       || type.Equals("CardVideoFull", StringComparison.OrdinalIgnoreCase);
        bool isImage = type.Equals("Texture", StringComparison.OrdinalIgnoreCase)
                       || type.Equals("Card", StringComparison.OrdinalIgnoreCase)
                       || type.Equals("CardSfw", StringComparison.OrdinalIgnoreCase);

        if (!(isAudio && muteOnly))
        {
            if (string.IsNullOrWhiteSpace(sourceFilePath) || !File.Exists(sourceFilePath))
                throw new FileNotFoundException("请选择要替换的资源文件。", sourceFilePath);

            var ext = Path.GetExtension(sourceFilePath).ToLowerInvariant();
            if (isImage && ext is not (".png" or ".jpg" or ".jpeg"))
                throw new InvalidOperationException("贴图 / 卡面资源需要 PNG 或 JPG 图片文件。");
            if (isVideo)
            {
                if (ext != ".usm")
                    throw new InvalidOperationException("视频资源需要 .usm 文件（视频 / GIF 请通过转码窗口转换）。");
                if (!CriUsmMuxer.IsValidUsmFile(sourceFilePath, out var usmErr))
                    throw new InvalidOperationException(usmErr ?? "无效的 CRI USM 视频文件。");
            }
            if (isAudio && ext != ".wav")
                throw new InvalidOperationException("音频替换需要 .wav 文件。");

            string subDir = isVideo ? "videos" : isAudio ? "audio" : isImage ? "images" : "custom";
            string safeName = SanitizeFolderName(key);
            relPath = $"assets/{subDir}/{safeName}{ext}";
            string dst = ResolveSafePackFilePath(packDir, relPath);
            Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
            if (!string.Equals(Path.GetFullPath(sourceFilePath), Path.GetFullPath(dst), StringComparison.OrdinalIgnoreCase))
                File.Copy(sourceFilePath, dst, overwrite: true);

            if (isVideo)
                CopyOptionalPoster(packDir, relPath, posterPngPath);
        }

        var entry = new ContentPatchEntry
        {
            LogName = string.IsNullOrWhiteSpace(logName) ? fullTarget : logName.Trim(),
            Action = "Load",
            Target = fullTarget,
            FromFile = relPath,
            Enabled = true
        };

        if (type.Equals("CardVideoFull", StringComparison.OrdinalIgnoreCase) || fullCard == true)
            entry.FullCard = true;
        if (isAudio)
        {
            entry.Channel = string.IsNullOrWhiteSpace(channel) ? "Sfx" : channel.Trim();
            entry.Volume = Math.Clamp(volume ?? 1.0f, 0f, 2f);
            if (string.Equals(entry.Channel, "Bgm", StringComparison.OrdinalIgnoreCase))
                entry.Loop = loop ?? true;
        }

        UpsertRule(doc, entry);
        SavePackDocuments(packDir, manifest, doc);
    }

    public void ToggleCustomRuleEnabled(string gameDirectory, string packId, string target, bool enabled)
    {
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        var hit = doc.Changes.FirstOrDefault(e => e != null && string.Equals(e.Target, target.Trim(), StringComparison.OrdinalIgnoreCase))
            ?? throw new InvalidOperationException("找不到目标规则：" + target);
        hit.Enabled = enabled;
        SavePackDocuments(packDir, manifest, doc);
    }

    public void RemoveCustomRule(string gameDirectory, string packId, string target)
    {
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        RemoveRule(doc, target.Trim());
        SavePackDocuments(packDir, manifest, doc);
    }

    private void CopyOptionalPoster(string packDir, string videoRelPath, string? posterPngPath)
    {
        if (string.IsNullOrWhiteSpace(posterPngPath) || !File.Exists(posterPngPath)) return;
        try
        {
            string posterRel = Path.ChangeExtension(videoRelPath, ".poster.png").Replace('\\', '/');
            string posterDst = ResolveSafePackFilePath(packDir, posterRel);
            Directory.CreateDirectory(Path.GetDirectoryName(posterDst)!);
            if (!string.Equals(Path.GetFullPath(posterPngPath), Path.GetFullPath(posterDst), StringComparison.OrdinalIgnoreCase))
                File.Copy(posterPngPath, posterDst, overwrite: true);
        }
        catch { }
    }

    private string TryResolveVideoPosterUrl(string packId, string packDir, string videoRelPath)
    {
        if (string.IsNullOrWhiteSpace(videoRelPath)) return "";
        try
        {
            string posterRel = Path.ChangeExtension(videoRelPath, ".poster.png").Replace('\\', '/');
            string posterFull = ResolveSafePackFilePath(packDir, posterRel);
            if (File.Exists(posterFull))
                return PackFileUrl(packId, packDir, posterRel);
        }
        catch { }
        return "";
    }

    private long TryGetPackFileSize(string packDir, string relPath)
    {
        if (string.IsNullOrWhiteSpace(relPath)) return 0;
        try
        {
            string full = ResolveSafePackFilePath(packDir, relPath);
            if (File.Exists(full)) return new FileInfo(full).Length;
        }
        catch { }
        return 0;
    }

    private bool TryCheckPackUsmHasAlpha(string packDir, string relPath)
    {
        if (string.IsNullOrWhiteSpace(relPath)) return false;
        try
        {
            string full = ResolveSafePackFilePath(packDir, relPath);
            return File.Exists(full) && CriUsmMuxer.HasAlphaStream(full);
        }
        catch { return false; }
    }

    private static (string Category, int Width, int Height) InferVideoSpec(string key, string? presetCat, int pw, int ph)
    {
        if (!string.IsNullOrWhiteSpace(presetCat) && pw > 0 && ph > 0)
            return (presetCat, pw, ph);
        if (key.StartsWith("VHandCard_", StringComparison.OrdinalIgnoreCase) || key.StartsWith("VCard_", StringComparison.OrdinalIgnoreCase))
            return ("动态手牌", 880, 1205);
        if (key.StartsWith("VSkill_", StringComparison.OrdinalIgnoreCase))
            return ("技能演出", 1500, 1080);
        if (key.StartsWith("VDice_", StringComparison.OrdinalIgnoreCase))
            return ("骰子动画", 560, 314);
        if (key.StartsWith("VSkin_", StringComparison.OrdinalIgnoreCase))
            return ("皮肤演出", 704, 396);
        if (key.StartsWith("VKVLoop_", StringComparison.OrdinalIgnoreCase))
            return ("主视觉", 1920, 1080);
        if (key.StartsWith("VAccountBackground_", StringComparison.OrdinalIgnoreCase))
            return ("界面背景", 1920, 1080);
        return ("自定义视频", 1280, 720);
    }

    private static string InferRuleMediaKind(string targetType, string fromFile, ContentPatchEntry entry)
    {
        if (targetType.Equals("Video", StringComparison.OrdinalIgnoreCase)
            || targetType.Equals("CardVideo", StringComparison.OrdinalIgnoreCase)
            || targetType.Equals("CardVideoFull", StringComparison.OrdinalIgnoreCase)
            || fromFile.EndsWith(".usm", StringComparison.OrdinalIgnoreCase))
            return "video";
        if (targetType.Equals("Audio", StringComparison.OrdinalIgnoreCase)
            || fromFile.EndsWith(".wav", StringComparison.OrdinalIgnoreCase))
            return "audio";
        if (targetType.Equals("CharacterAnim", StringComparison.OrdinalIgnoreCase)
            || !string.IsNullOrWhiteSpace(entry.AtlasFile))
            return "anim";
        if (targetType.Equals("Data", StringComparison.OrdinalIgnoreCase))
            return "data";
        if (targetType.Equals("Texture", StringComparison.OrdinalIgnoreCase)
            || targetType.Equals("Card", StringComparison.OrdinalIgnoreCase)
            || targetType.Equals("CardSfw", StringComparison.OrdinalIgnoreCase)
            || fromFile.EndsWith(".png", StringComparison.OrdinalIgnoreCase)
            || fromFile.EndsWith(".jpg", StringComparison.OrdinalIgnoreCase)
            || fromFile.EndsWith(".jpeg", StringComparison.OrdinalIgnoreCase))
            return "image";
        return "other";
    }

    // ------------------------------------------------------------------ Helpers

    private static string FormatCharacterAnimTarget(int heroId, int skinItemId, string actionName) =>
        skinItemId > 0 ? $"CharacterAnim:{heroId}:{skinItemId}/{actionName}" : $"CharacterAnim:{heroId}/{actionName}";

    private static bool TryParseCharacterAnimTarget(string target, out int heroId, out int skinId, out string action)
    {
        heroId = 0;
        skinId = 0;
        action = "";
        if (!target.StartsWith("CharacterAnim:", StringComparison.OrdinalIgnoreCase)) return false;
        string spec = target["CharacterAnim:".Length..].Trim();
        int slash = spec.IndexOf('/');
        if (slash <= 0 || slash == spec.Length - 1) return false;
        string left = spec[..slash].Trim();
        action = spec[(slash + 1)..].Trim();
        int colon = left.IndexOf(':');
        if (colon > 0)
        {
            if (!int.TryParse(left[..colon], out heroId)) return false;
            int.TryParse(left[(colon + 1)..], out skinId);
        }
        else if (!int.TryParse(left, out heroId))
        {
            return false;
        }
        return heroId > 0 && action.Length > 0;
    }

    private void TryReadAtlasSummary(
        string atlasJsonPath,
        ContentPackHeroAnimEntry item,
        string packId = "",
        string packDir = "",
        string primaryAtlasRel = "")
    {
        try
        {
            if (!File.Exists(atlasJsonPath)) return;
            using var doc = JsonDocument.Parse(File.ReadAllText(atlasJsonPath));
            var root = doc.RootElement;
            if (root.TryGetProperty("frames", out var frames))
            {
                if (frames.ValueKind == JsonValueKind.Array) item.FrameCount = frames.GetArrayLength();
                else if (frames.ValueKind == JsonValueKind.Object) item.FrameCount = frames.EnumerateObject().Count();
            }
            if (root.TryGetProperty("meta", out var meta))
            {
                if (meta.TryGetProperty("size", out var sz))
                {
                    if (sz.TryGetProperty("w", out var w)) item.AtlasWidth = w.GetInt32();
                    if (sz.TryGetProperty("h", out var h)) item.AtlasHeight = h.GetInt32();
                }
                if (!string.IsNullOrEmpty(packId)
                    && !string.IsNullOrEmpty(packDir)
                    && meta.TryGetProperty("pages", out var pages)
                    && pages.ValueKind == JsonValueKind.Array)
                {
                    string relDir = "";
                    string normPrimary = (primaryAtlasRel ?? "").Replace('\\', '/');
                    int slash = normPrimary.LastIndexOf('/');
                    if (slash >= 0) relDir = normPrimary[..(slash + 1)];

                    item.AtlasPageUrls.Clear();
                    foreach (var pEl in pages.EnumerateArray())
                    {
                        string? imgName = pEl.ValueKind == JsonValueKind.Object && pEl.TryGetProperty("image", out var imEl)
                            ? imEl.GetString()
                            : (pEl.ValueKind == JsonValueKind.String ? pEl.GetString() : null);
                        if (string.IsNullOrWhiteSpace(imgName)) continue;
                        string pageRel = imgName.Contains('/') || imgName.Contains('\\')
                            ? imgName.Replace('\\', '/')
                            : relDir + imgName;
                        item.AtlasPageUrls.Add(PackFileUrl(packId, packDir, pageRel));
                    }
                }
            }
        }
        catch { }
    }

    private static void SaveBitmapPng(BitmapSource bitmap, string destinationPath)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(destinationPath)!);
        var encoder = new PngBitmapEncoder { Interlace = PngInterlaceOption.Off };
        encoder.Frames.Add(BitmapFrame.Create(bitmap));
        using var fs = File.Create(destinationPath);
        encoder.Save(fs);
    }
}
