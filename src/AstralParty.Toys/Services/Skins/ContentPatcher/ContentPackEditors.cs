#nullable enable
using System.IO;
using System.Text.Json;
using System.Windows.Media.Imaging;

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

    public void SetCardVideoFile(string gameDirectory, string packId, int cardId, string sourceUsmPath, bool fullCard)
    {
        if (cardId <= 0) throw new ArgumentException("需要有效的卡牌数字 ID。");
        if (!File.Exists(sourceUsmPath) || !sourceUsmPath.EndsWith(".usm", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("请选择 .usm 动态卡面视频文件。");

        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        string rel = $"assets/videos/VCard_{cardId}.usm";
        string dst = ResolveSafePackFilePath(packDir, rel);
        Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
        File.Copy(sourceUsmPath, dst, overwrite: true);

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
        foreach (var entry in doc.Changes)
        {
            if (entry == null || !entry.Enabled || string.IsNullOrWhiteSpace(entry.Target)) continue;
            if (entry.Target.StartsWith("Texture:", StringComparison.OrdinalIgnoreCase))
            {
                customTextureKeys.Add(entry.Target["Texture:".Length..].Trim());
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

            var skins = new List<ContentPackSkinScopeSummary>
            {
                new()
                {
                    SkinItemId = 0,
                    SkinName = "全部皮肤通用",
                    CharacterLabel = "",
                    CustomAnimCount = animCounts.GetValueOrDefault((heroId, 0))
                }
            };
            int heroAnimTotal = animCounts.GetValueOrDefault((heroId, 0));
            foreach (var s in group)
            {
                int c = animCounts.GetValueOrDefault((heroId, s.ItemId));
                heroAnimTotal += c;
                skins.Add(new ContentPackSkinScopeSummary
                {
                    SkinItemId = s.ItemId,
                    SkinName = s.Name,
                    CharacterLabel = s.Label,
                    CustomAnimCount = c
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

            result.Add(new ContentPackHeroScopeSummary
            {
                HeroId = heroId,
                HeroName = heroName,
                Skins = skins,
                CustomTextureCount = texCount,
                CustomAnimCount = heroAnimTotal
            });
        }
        return result;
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
            SkinName = skinItemId == 0 ? "全部皮肤通用" : skinItemId.ToString()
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
                var targetSkin = skinItemId > 0 ? details.FirstOrDefault(d => d.ItemId == skinItemId) : details[0];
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
                        TryReadAtlasSummary(ResolveSafePackFilePath(packDir, entry.AtlasData), item);
                    }
                    else
                    {
                        item.FrameCount = entry.FrameCount ?? ((entry.Cols ?? 1) * (entry.Rows ?? 1));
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
        UpsertRule(doc, new ContentPatchEntry
        {
            LogName = $"Anim {actionName} ({packRes.FrameCount}f, {packRes.Width}x{packRes.Height})",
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

    private static void TryReadAtlasSummary(string atlasJsonPath, ContentPackHeroAnimEntry item)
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
            if (root.TryGetProperty("meta", out var meta) && meta.TryGetProperty("size", out var sz))
            {
                if (sz.TryGetProperty("w", out var w)) item.AtlasWidth = w.GetInt32();
                if (sz.TryGetProperty("h", out var h)) item.AtlasHeight = h.GetInt32();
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
