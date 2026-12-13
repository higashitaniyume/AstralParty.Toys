#nullable enable
using System.IO;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace AstralParty.Toys.Services.Skins.ContentPatcher;

public sealed record ContentPackCharacterExportResult(
    int Images,
    int Actions,
    int Frames,
    int SkippedRules,
    string[] Missing,
    string OutputDirectory,
    int SourceSkinItemId);

public sealed partial class ContentPackManager
{
    private static readonly Regex SpriteIndexNameRegex = new(@"^[A-Za-z0-9_-]+_\d+$", RegexOptions.Compiled);

    /// <summary>
    /// 从本地游戏安装目录与热更新缓存提取指定角色与皮肤的原版立绘和全部动作，
    /// 直接写入当前 Content Patcher 内容包（打包为图集并生成规则，可选保留散帧目录以便外部修图）。
    /// </summary>
    public Task<ContentPackCharacterExportResult> ExportGameCharacterSkinToPackAsync(
        string gameDirectory,
        string cacheDirectory,
        string packId,
        int heroId,
        int targetSkinItemId,
        int sourceSkinItemId,
        bool overwriteExisting,
        bool keepLooseFrames,
        string protocolDirectory,
        Action<CharacterExportProgress>? progress = null,
        CancellationToken cancellationToken = default)
    {
        return Task.Run(() => ExportGameCharacterSkinCore(
            gameDirectory,
            cacheDirectory,
            packId,
            heroId,
            targetSkinItemId,
            sourceSkinItemId,
            overwriteExisting,
            keepLooseFrames,
            referenceFolder: null,
            protocolDirectory,
            progress,
            cancellationToken), cancellationToken);
    }

    /// <summary>
    /// 仅将指定角色与皮肤的原版立绘与动画散帧导出到用户指定的参考文件夹，不修改任何内容包。
    /// </summary>
    public Task<ContentPackCharacterExportResult> ExportGameCharacterSkinToFolderAsync(
        string gameDirectory,
        string cacheDirectory,
        string destinationFolder,
        int heroId,
        int sourceSkinItemId,
        string protocolDirectory,
        Action<CharacterExportProgress>? progress = null,
        CancellationToken cancellationToken = default)
    {
        return Task.Run(() => ExportGameCharacterSkinCore(
            gameDirectory,
            cacheDirectory,
            packId: "",
            heroId,
            targetSkinItemId: sourceSkinItemId,
            sourceSkinItemId,
            overwriteExisting: true,
            keepLooseFrames: true,
            referenceFolder: destinationFolder,
            protocolDirectory,
            progress,
            cancellationToken), cancellationToken);
    }

    private ContentPackCharacterExportResult ExportGameCharacterSkinCore(
        string gameDirectory,
        string cacheDirectory,
        string packId,
        int heroId,
        int targetSkinItemId,
        int sourceSkinItemId,
        bool overwriteExisting,
        bool keepLooseFrames,
        string? referenceFolder,
        string protocolDirectory,
        Action<CharacterExportProgress>? progress,
        CancellationToken ct)
    {
        void Report(int percent, string message)
        {
            ct.ThrowIfCancellationRequested();
            progress?.Invoke(new CharacterExportProgress(Math.Clamp(percent, 0, 100), message));
        }

        Report(2, "定位安装目录与热更新缓存资源…");
        var catalog = new CharacterBundleCatalog(gameDirectory, cacheDirectory, ct);
        using var resources = new CharacterUnityResources();
        var bundles = catalog.Resolve(["GameData_CN"]);
        resources.Load(bundles, ct);

        var protocol = new GameProtocolContext(protocolDirectory);
        object DecodeConfig(string asset, string type)
        {
            var obj = resources.Objects.FirstOrDefault(x => x.Info.TypeId == 49 && x.Value["m_Name"].AsString == asset);
            return protocol.Decode(type, obj != null
                ? obj.Value["m_Script"].AsByteArray
                : File.ReadAllBytes(Path.Combine(_gameDataDir, asset + ".bin")));
        }

        var characters = DecodeConfig("Character", "CharacterConfigure");
        var hero = ReflectionValue.Items(ReflectionValue.Get(characters, "Infos"))
            .FirstOrDefault(x => ReflectionValue.Int(x, "Id") == heroId)
            ?? throw new InvalidOperationException($"角色 {heroId} 不存在。");

        var skins = DecodeConfig("Skin", "SkinConfigure");
        var skin = CharacterTemplateExporter.SelectSourceSkin(hero, skins, sourceSkinItemId);
        int selectedSkinItemId = ReflectionValue.Int(skin, "ItemID");

        var slotToAsset = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (string slot in CharacterSkinRules.ImageSlots)
        {
            string asset;
            if (slot == "CharacterMap")
            {
                asset = ReflectionValue.Text(hero, slot);
            }
            else if (slot.StartsWith("Bust", StringComparison.Ordinal) || slot.StartsWith("SfwBust", StringComparison.Ordinal))
            {
                var values = ReflectionValue.Items(ReflectionValue.Get(skin, slot.StartsWith("Sfw", StringComparison.Ordinal) ? "SfwBust" : "Bust"))
                    .Select(x => x.ToString() ?? "").ToArray();
                int idx = slot.EndsWith('1') ? 1 : 0;
                asset = idx < values.Length ? values[idx] : "";
            }
            else
            {
                asset = ReflectionValue.Text(skin, slot);
            }
            if (string.IsNullOrEmpty(asset) && slot.StartsWith("InGameCharacter", StringComparison.Ordinal))
                asset = ReflectionValue.Text(skin, slot.EndsWith("SFW", StringComparison.Ordinal) ? "SfwCharacter" : "Character");
            if (!string.IsNullOrEmpty(asset))
                slotToAsset[slot] = asset;
        }
        string levelUp = ReflectionValue.Text(skin, "CharacterLevelUp");
        if (!string.IsNullOrEmpty(levelUp))
            slotToAsset["CharacterLevelUp"] = levelUp;

        string label = ReflectionValue.Text(skin, "CharacterLabel");
        var neededKeys = slotToAsset.Values.Distinct(StringComparer.OrdinalIgnoreCase)
            .Concat(string.IsNullOrWhiteSpace(label) ? Array.Empty<string>() : [label + "_PC", label + "_Walk_PC"]);
        bundles = bundles.Concat(catalog.Resolve(neededKeys)).Distinct().ToList();

        Report(10, $"读取 {bundles.Count} 个游戏原版资源包…");
        resources.Load(bundles, ct);

        string staging = Path.Combine(Path.GetTempPath(), "ToysCpCharExport-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(staging);
        try
        {
            var missing = new List<string>();
            var exportedImages = new List<(string Slot, string AssetKey, string FilePath)>();
            var seenAssets = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            Report(18, $"导出皮肤 {selectedSkinItemId} 的立绘与贴图…");
            foreach (var (slot, asset) in slotToAsset)
            {
                ct.ThrowIfCancellationRequested();
                if (!seenAssets.Add(asset)) continue;
                var obj = resources.Objects.FirstOrDefault(x => x.Info.TypeId == 28 && x.Value["m_Name"].AsString == asset);
                if (obj == null)
                {
                    missing.Add($"{slot}: {asset}");
                    continue;
                }
                string outFile = Path.Combine(staging, "images", asset + ".png");
                Directory.CreateDirectory(Path.GetDirectoryName(outFile)!);
                resources.ExportTexture(obj, outFile);
                exportedImages.Add((slot, asset, outFile));
            }

            var sprites = resources.Objects.Where(x => x.Info.TypeId == 213).ToArray();
            var spriteFiles = new Dictionary<string, (string Path, double PivotX, double PivotY, float Ppu, float W, float H)>(StringComparer.OrdinalIgnoreCase);
            int spriteDone = 0;
            foreach (var obj in sprites)
            {
                ct.ThrowIfCancellationRequested();
                var s = obj.Value;
                string spriteName = s["m_Name"].AsString;
                if (!SpriteIndexNameRegex.IsMatch(spriteName)) continue;
                if (spriteFiles.ContainsKey(spriteName)) continue;

                string actionFolder = spriteName[..spriteName.LastIndexOf('_')];
                string outFile = Path.Combine(staging, "sprites", actionFolder, spriteName + ".png");
                Directory.CreateDirectory(Path.GetDirectoryName(outFile)!);
                resources.ExportSprite(obj, outFile);

                float rw = s["m_Rect"]["width"].AsFloat;
                float rh = s["m_Rect"]["height"].AsFloat;
                float px = s["m_Pivot"]["x"].AsFloat;
                float py = s["m_Pivot"]["y"].AsFloat;
                float ppu = s["m_PixelsToUnits"].AsFloat;
                // Unity Sprite.m_Pivot 在序列化里可能是像素或归一化坐标；大于 1 时按像素换算
                double normPx = Math.Abs(px) > 1.0001f && rw > 0 ? px / rw : px;
                double normPy = Math.Abs(py) > 1.0001f && rh > 0 ? py / rh : py;
                spriteFiles[spriteName] = (outFile, normPx, normPy, ppu > 0 ? ppu : 100f, rw, rh);

                spriteDone++;
                if (spriteDone % 40 == 0 || spriteDone == sprites.Length)
                {
                    int pct = 22 + (int)Math.Round(42.0 * spriteDone / Math.Max(1, sprites.Length));
                    Report(pct, $"已提取 {spriteDone} / {sprites.Length} 张动画精灵帧…");
                }
            }

            Report(66, "解析动作帧序列与播放参数…");
            var clips = new List<(string ActionName, float Fps, bool Loop, List<(string SpriteName, string Path, double Px, double Py, float Ppu)> Frames)>();
            foreach (var obj in resources.Objects.Where(x => x.Info.TypeId == 74))
            {
                ct.ThrowIfCancellationRequested();
                var c = obj.Value;
                string clipName = c["m_Name"].AsString;
                float fps = c["m_SampleRate"].AsFloat;
                bool loop = c["m_MuscleClip"]["m_LoopTime"].AsBool || IsDefaultLoopingAction(clipName);
                var frames = new List<(string SpriteName, string Path, double Px, double Py, float Ppu)>();
                foreach (var pointer in c["m_ClipBindingConstant"]["pptrCurveMapping"]["Array"].Children)
                {
                    var sp = resources.Resolve(obj, pointer);
                    string spName = sp.Value["m_Name"].AsString;
                    if (!spriteFiles.TryGetValue(spName, out var info))
                    {
                        frames.Clear();
                        break;
                    }
                    frames.Add((spName, info.Path, info.PivotX, info.PivotY, info.Ppu));
                }
                if (frames.Count > 0)
                    clips.Add((clipName, fps > 0 ? fps : 30f, loop, frames));
            }

            if (exportedImages.Count == 0 && clips.Count == 0)
            {
                throw new InvalidOperationException(
                    $"未能定位皮肤 {selectedSkinItemId} 的图片或动画资源。请先在游戏内查看该角色/皮肤触发热更缓存后再重试。");
            }

            // 模式 A：仅导出到参考文件夹
            if (!string.IsNullOrWhiteSpace(referenceFolder))
            {
                Report(76, "写入参考示例文件夹…");
                Directory.CreateDirectory(referenceFolder);
                var imgDir = Path.Combine(referenceFolder, "images");
                Directory.CreateDirectory(imgDir);
                foreach (var (_, asset, srcFile) in exportedImages)
                    File.Copy(srcFile, Path.Combine(imgDir, asset + ".png"), overwrite: true);

                int totalFramesWritten = 0;
                var animRoot = Path.Combine(referenceFolder, "animations");
                foreach (var clip in clips)
                {
                    ct.ThrowIfCancellationRequested();
                    string safeAct = SanitizeFolderName(clip.ActionName);
                    string actDir = Path.Combine(animRoot, safeAct);
                    Directory.CreateDirectory(actDir);
                    for (int i = 0; i < clip.Frames.Count; i++)
                    {
                        var f = clip.Frames[i];
                        string dst = Path.Combine(actDir, $"{safeAct}_{i:D3}.png");
                        File.Copy(f.Path, dst, overwrite: true);
                        totalFramesWritten++;
                    }
                }

                var meta = new
                {
                    HeroId = heroId,
                    SourceSkinItemId = selectedSkinItemId,
                    CharacterLabel = label,
                    Images = exportedImages.Select(x => new { x.Slot, x.AssetKey, File = "images/" + x.AssetKey + ".png" }),
                    Animations = clips.Select(c => new
                    {
                        c.ActionName,
                        c.Fps,
                        c.Loop,
                        FrameCount = c.Frames.Count,
                        PPU = c.Frames[0].Ppu,
                        PivotX = Math.Round(c.Frames[0].Px, 4),
                        PivotY = Math.Round(c.Frames[0].Py, 4)
                    }),
                    Missing = missing
                };
                File.WriteAllText(
                    Path.Combine(referenceFolder, "skin-template-info.json"),
                    JsonSerializer.Serialize(meta, JsonOptions));
                File.WriteAllText(
                    Path.Combine(referenceFolder, "README.md"),
                    $"# 角色皮肤制作参考示例\n\n- 角色 ID：{heroId}\n- 来源皮肤 ID：{selectedSkinItemId}\n- 立绘图片：{exportedImages.Count} 张（`images/`）\n- 动作数量：{clips.Count} 个（`animations/`，共 {totalFramesWritten} 帧）\n\n修改后可在 AstralParty.Toys 的 Content Patcher「角色」页签中直接导入单张立绘或对应动作文件夹的序列帧。\n");

                Report(100, "参考示例导出完成。");
                return new ContentPackCharacterExportResult(
                    exportedImages.Count,
                    clips.Count,
                    totalFramesWritten,
                    0,
                    missing.ToArray(),
                    referenceFolder,
                    selectedSkinItemId);
            }

            // 模式 B：直接导入当前 Content Patcher 内容包作为可编辑示例
            var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
            var existingTargets = new HashSet<string>(
                doc.Changes.Where(e => e != null && !string.IsNullOrWhiteSpace(e.Target)).Select(e => e.Target.Trim()),
                StringComparer.OrdinalIgnoreCase);

            int skipped = 0;
            int imagesApplied = 0;
            int actionsApplied = 0;
            int framesApplied = 0;
            string scopeTag = targetSkinItemId > 0 ? $"{heroId}_{targetSkinItemId}" : $"{heroId}";

            Report(70, "写入立绘与贴图到内容包…");
            foreach (var (_, asset, srcFile) in exportedImages)
            {
                ct.ThrowIfCancellationRequested();
                string target = "Texture:" + asset;
                if (!overwriteExisting && existingTargets.Contains(target))
                {
                    skipped++;
                    continue;
                }
                string relImg = $"assets/images/{scopeTag}_{asset}.png";
                string dstImg = ResolveSafePackFilePath(packDir, relImg);
                Directory.CreateDirectory(Path.GetDirectoryName(dstImg)!);
                File.Copy(srcFile, dstImg, overwrite: true);
                UpsertRule(doc, new ContentPatchEntry
                {
                    LogName = $"Texture {asset}",
                    Action = "Load",
                    Target = target,
                    FromFile = relImg
                });
                imagesApplied++;
            }

            string looseFramesRoot = Path.Combine(packDir, "workspace", "frames", scopeTag);
            for (int ci = 0; ci < clips.Count; ci++)
            {
                ct.ThrowIfCancellationRequested();
                var clip = clips[ci];
                int pct = 72 + (int)Math.Round(24.0 * ci / Math.Max(1, clips.Count));
                Report(pct, $"打包动作 {clip.ActionName}（{ci + 1}/{clips.Count}，{clip.Frames.Count} 帧）…");

                string target = FormatCharacterAnimTarget(heroId, targetSkinItemId, clip.ActionName);
                if (!overwriteExisting && existingTargets.Contains(target))
                {
                    skipped++;
                    continue;
                }

                var packInputs = new List<SpriteFrameInput>(clip.Frames.Count);
                string safeAct = SanitizeFolderName(clip.ActionName);
                string? looseActDir = keepLooseFrames ? Path.Combine(looseFramesRoot, safeAct) : null;
                if (looseActDir != null) Directory.CreateDirectory(looseActDir);

                for (int fi = 0; fi < clip.Frames.Count; fi++)
                {
                    var fr = clip.Frames[fi];
                    packInputs.Add(new SpriteFrameInput(fr.Path, fr.Px, fr.Py));
                    if (looseActDir != null)
                        File.Copy(fr.Path, Path.Combine(looseActDir, $"{safeAct}_{fi:D3}.png"), overwrite: true);
                }

                string relPng = $"assets/atlases/{scopeTag}_{safeAct}.png";
                string relJson = $"assets/atlases/{scopeTag}_{safeAct}.atlas.json";
                var packed = SpriteAtlasPacker.PackFromFiles(
                    packInputs,
                    ResolveSafePackFilePath(packDir, relPng),
                    ResolveSafePackFilePath(packDir, relJson));

                float ppu = clip.Frames[0].Ppu;
                float avgPx = (float)Math.Round(clip.Frames[0].Px, 4);
                float avgPy = (float)Math.Round(clip.Frames[0].Py, 4);

                string pageSuffix = packed.PageCount > 1 ? $", {packed.PageCount}p" : "";
                UpsertRule(doc, new ContentPatchEntry
                {
                    LogName = $"Anim {clip.ActionName} ({packed.FrameCount}f, {packed.Width}x{packed.Height}{pageSuffix})",
                    Action = "Load",
                    Target = target,
                    AtlasFile = relPng,
                    AtlasData = relJson,
                    Fps = clip.Fps,
                    Loop = clip.Loop,
                    PivotX = avgPx,
                    PivotY = avgPy,
                    PixelsPerUnit = ppu,
                    Scale = 1.0f
                });
                actionsApplied++;
                framesApplied += packed.FrameCount;
            }

            Report(98, "保存内容包配置…");
            SavePackDocuments(packDir, manifest, doc);
            Report(100, "已导出并导入内容包。");

            return new ContentPackCharacterExportResult(
                imagesApplied,
                actionsApplied,
                framesApplied,
                skipped,
                missing.ToArray(),
                keepLooseFrames && Directory.Exists(looseFramesRoot) ? looseFramesRoot : packDir,
                selectedSkinItemId);
        }
        finally
        {
            try { if (Directory.Exists(staging)) Directory.Delete(staging, recursive: true); } catch { }
        }
    }

    /// <summary>
    /// 将当前内容包中某个已自定义的动作拆回逐帧 PNG 到指定文件夹，方便外部逐帧精修后再重新导入打包。
    /// </summary>
    public int ExportCharacterAnimationFrames(
        string gameDirectory,
        string packId,
        int heroId,
        int skinItemId,
        string actionName,
        string destinationFolder)
    {
        var (packDir, _, doc) = LoadPack(gameDirectory, packId);
        string target = FormatCharacterAnimTarget(heroId, skinItemId, actionName.Trim());
        var entry = doc.Changes.FirstOrDefault(e => e != null && string.Equals(e.Target, target, StringComparison.OrdinalIgnoreCase))
            ?? throw new InvalidOperationException($"当前内容包中尚未自定义动作「{actionName}」。");

        Directory.CreateDirectory(destinationFolder);
        string safeAct = SanitizeFolderName(actionName);

        // 情况 1：散帧模式
        if (entry.Frames is { Count: > 0 } && string.IsNullOrWhiteSpace(entry.AtlasFile))
        {
            int written = 0;
            for (int i = 0; i < entry.Frames.Count; i++)
            {
                string src = ResolveSafePackFilePath(packDir, entry.Frames[i]);
                if (!File.Exists(src)) continue;
                File.Copy(src, Path.Combine(destinationFolder, $"{safeAct}_{i:D3}.png"), overwrite: true);
                written++;
            }
            return written;
        }

        var (atlases, rects) = LoadAtlasPagesAndRects(packDir, entry);

        // 统一画布并按各帧 pivot 对齐，确保导出的散帧在外部绘图软件里脚底位置稳定不抖动
        var (canvasW, canvasH, maxLeft, maxAbove) = ComputeUnifiedCanvas(rects);

        for (int i = 0; i < rects.Count; i++)
        {
            var r = rects[i];
            var pageAtlas = r.Page >= 0 && r.Page < atlases.Count ? atlases[r.Page] : atlases[0];
            var frameBmp = RenderAlignedFrame(pageAtlas, r, canvasW, canvasH, maxLeft, maxAbove);
            if (frameBmp == null) continue;
            SaveBitmapPng(frameBmp, Path.Combine(destinationFolder, $"{safeAct}_{i:D3}.png"));
        }

        return rects.Count;
    }

    /// <summary>
    /// 替换当前内容包中某个角色动作的指定单帧图片；图集模式会自动保留其余帧像素与锚点并重新打包图集。
    /// </summary>
    public AtlasPackResult ReplaceCharacterAnimationFrame(
        string gameDirectory,
        string packId,
        int heroId,
        int skinItemId,
        string actionName,
        int frameIndex,
        string sourceImagePath)
    {
        if (!File.Exists(sourceImagePath))
            throw new FileNotFoundException("找不到指定的帧图片文件。", sourceImagePath);
        string ext = Path.GetExtension(sourceImagePath).ToLowerInvariant();
        if (ext is not (".png" or ".jpg" or ".jpeg" or ".bmp"))
            throw new InvalidOperationException("请选择 PNG / JPG / BMP 格式的图片。");

        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        var entry = RequireCharacterAnimEntry(doc, heroId, skinItemId, actionName);

        if (IsLooseFramesEntry(entry))
        {
            var list = entry.Frames!;
            if (frameIndex < 0 || frameIndex >= list.Count)
                throw new ArgumentOutOfRangeException(nameof(frameIndex), "帧索引超出范围。");

            string rel = CopyLooseFrameIntoPack(packDir, heroId, skinItemId, actionName, sourceImagePath);
            list[frameIndex] = rel;
            SavePackDocuments(packDir, manifest, doc);
            return new AtlasPackResult(0, 0, list.Count, 0, false);
        }

        var frames = ExtractAtlasFrameBitmaps(packDir, entry);
        if (frameIndex < 0 || frameIndex >= frames.Count)
            throw new ArgumentOutOfRangeException(nameof(frameIndex), "帧索引超出范围。");

        double pivotX = entry.PivotX ?? 0.5;
        double pivotY = entry.PivotY ?? 0.1;
        frames[frameIndex] = new SpriteBitmapInput(
            SpriteAtlasPacker.DecodeImage(sourceImagePath),
            pivotX,
            pivotY,
            Trim: true);

        return RepackAtlasEntry(packDir, manifest, doc, entry, heroId, skinItemId, actionName, frames);
    }

    /// <summary>
    /// 在指定位置插入一张或多张动画帧；图集模式会自动保留已有帧像素与锚点并重新打包。
    /// </summary>
    public AtlasPackResult InsertCharacterAnimationFrames(
        string gameDirectory,
        string packId,
        int heroId,
        int skinItemId,
        string actionName,
        int insertIndex,
        IReadOnlyList<string> sourceImagePaths)
    {
        if (sourceImagePaths == null || sourceImagePaths.Count == 0)
            throw new InvalidOperationException("请至少选择一张要插入的帧图片。");

        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        var entry = RequireCharacterAnimEntry(doc, heroId, skinItemId, actionName);

        if (IsLooseFramesEntry(entry))
        {
            var list = entry.Frames!;
            int clamped = Math.Clamp(insertIndex, 0, list.Count);
            var added = new List<string>(sourceImagePaths.Count);
            foreach (var src in sourceImagePaths)
            {
                if (!File.Exists(src)) continue;
                added.Add(CopyLooseFrameIntoPack(packDir, heroId, skinItemId, actionName, src));
            }
            if (added.Count == 0) throw new InvalidOperationException("未找到有效的帧图片文件。");
            list.InsertRange(clamped, added);
            SavePackDocuments(packDir, manifest, doc);
            return new AtlasPackResult(0, 0, list.Count, 0, false);
        }

        var frames = ExtractAtlasFrameBitmaps(packDir, entry);
        int pos = Math.Clamp(insertIndex, 0, frames.Count);
        double pivotX = entry.PivotX ?? 0.5;
        double pivotY = entry.PivotY ?? 0.1;
        var additions = new List<SpriteBitmapInput>(sourceImagePaths.Count);
        foreach (var src in sourceImagePaths)
        {
            if (!File.Exists(src)) continue;
            additions.Add(new SpriteBitmapInput(SpriteAtlasPacker.DecodeImage(src), pivotX, pivotY, Trim: true));
        }
        if (additions.Count == 0) throw new InvalidOperationException("未找到有效的帧图片文件。");

        frames.InsertRange(pos, additions);
        return RepackAtlasEntry(packDir, manifest, doc, entry, heroId, skinItemId, actionName, frames);
    }

    /// <summary>
    /// 删除当前动作中的指定单帧（至少保留 1 帧）。
    /// </summary>
    public AtlasPackResult DeleteCharacterAnimationFrame(
        string gameDirectory,
        string packId,
        int heroId,
        int skinItemId,
        string actionName,
        int frameIndex)
    {
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        var entry = RequireCharacterAnimEntry(doc, heroId, skinItemId, actionName);

        if (IsLooseFramesEntry(entry))
        {
            var list = entry.Frames!;
            if (list.Count <= 1)
                throw new InvalidOperationException("动作至少需要保留 1 帧；若要恢复原版动作，请点击右上角「还原」。");
            if (frameIndex < 0 || frameIndex >= list.Count)
                throw new ArgumentOutOfRangeException(nameof(frameIndex), "帧索引超出范围。");

            list.RemoveAt(frameIndex);
            SavePackDocuments(packDir, manifest, doc);
            return new AtlasPackResult(0, 0, list.Count, 0, false);
        }

        var frames = ExtractAtlasFrameBitmaps(packDir, entry);
        if (frames.Count <= 1)
            throw new InvalidOperationException("动作至少需要保留 1 帧；若要恢复原版动作，请点击右上角「还原」。");
        if (frameIndex < 0 || frameIndex >= frames.Count)
            throw new ArgumentOutOfRangeException(nameof(frameIndex), "帧索引超出范围。");

        frames.RemoveAt(frameIndex);
        return RepackAtlasEntry(packDir, manifest, doc, entry, heroId, skinItemId, actionName, frames);
    }

    /// <summary>
    /// 调整指定帧在动作序列中的顺序。
    /// </summary>
    public AtlasPackResult MoveCharacterAnimationFrame(
        string gameDirectory,
        string packId,
        int heroId,
        int skinItemId,
        string actionName,
        int fromIndex,
        int toIndex)
    {
        var (packDir, manifest, doc) = LoadPack(gameDirectory, packId);
        var entry = RequireCharacterAnimEntry(doc, heroId, skinItemId, actionName);

        if (IsLooseFramesEntry(entry))
        {
            var list = entry.Frames!;
            if (fromIndex < 0 || fromIndex >= list.Count || toIndex < 0 || toIndex >= list.Count)
                throw new ArgumentOutOfRangeException(nameof(toIndex), "帧索引超出范围。");
            if (fromIndex != toIndex)
            {
                var moved = list[fromIndex];
                list.RemoveAt(fromIndex);
                list.Insert(toIndex, moved);
                SavePackDocuments(packDir, manifest, doc);
            }
            return new AtlasPackResult(0, 0, list.Count, 0, false);
        }

        var frames = ExtractAtlasFrameBitmaps(packDir, entry);
        if (fromIndex < 0 || fromIndex >= frames.Count || toIndex < 0 || toIndex >= frames.Count)
            throw new ArgumentOutOfRangeException(nameof(toIndex), "帧索引超出范围。");
        if (fromIndex == toIndex)
            return new AtlasPackResult(0, 0, frames.Count, 0, false);

        var item = frames[fromIndex];
        frames.RemoveAt(fromIndex);
        frames.Insert(toIndex, item);
        return RepackAtlasEntry(packDir, manifest, doc, entry, heroId, skinItemId, actionName, frames);
    }

    /// <summary>
    /// 导出当前动作的单个指定帧为 PNG，画布按动作默认锚点对齐，方便外部修图后直接替换回原位不抖动。
    /// </summary>
    public void ExportCharacterAnimationSingleFrame(
        string gameDirectory,
        string packId,
        int heroId,
        int skinItemId,
        string actionName,
        int frameIndex,
        string outputPngPath)
    {
        var (packDir, _, doc) = LoadPack(gameDirectory, packId);
        var entry = RequireCharacterAnimEntry(doc, heroId, skinItemId, actionName);

        if (IsLooseFramesEntry(entry))
        {
            var list = entry.Frames!;
            if (frameIndex < 0 || frameIndex >= list.Count)
                throw new ArgumentOutOfRangeException(nameof(frameIndex), "帧索引超出范围。");
            string src = ResolveSafePackFilePath(packDir, list[frameIndex]);
            if (!File.Exists(src)) throw new FileNotFoundException("找不到该帧的图片文件。", src);
            Directory.CreateDirectory(Path.GetDirectoryName(outputPngPath)!);
            if (Path.GetExtension(src).Equals(".png", StringComparison.OrdinalIgnoreCase))
                File.Copy(src, outputPngPath, overwrite: true);
            else
                SaveBitmapPng(SpriteAtlasPacker.DecodeImage(src), outputPngPath);
            return;
        }

        var (atlases, rects) = LoadAtlasPagesAndRects(packDir, entry);
        if (frameIndex < 0 || frameIndex >= rects.Count)
            throw new ArgumentOutOfRangeException(nameof(frameIndex), "帧索引超出范围。");

        var targetRect = rects[frameIndex];
        double actionPx = entry.PivotX ?? 0.5;
        double actionPy = entry.PivotY ?? 0.1;

        var (canvasW, canvasH, maxLeft, maxAbove) = ComputePivotMatchedCanvas(targetRect, rects, actionPx, actionPy);
        var pageAtlas = targetRect.Page >= 0 && targetRect.Page < atlases.Count ? atlases[targetRect.Page] : atlases[0];
        var frameBmp = RenderAlignedFrame(pageAtlas, targetRect, canvasW, canvasH, maxLeft, maxAbove)
            ?? throw new InvalidOperationException("导出该帧失败：帧区域无效。");
        SaveBitmapPng(frameBmp, outputPngPath);
    }

    private static bool IsLooseFramesEntry(ContentPatchEntry entry) =>
        entry.Frames is { Count: > 0 } && string.IsNullOrWhiteSpace(entry.AtlasFile);

    private static ContentPatchEntry RequireCharacterAnimEntry(ContentPatchDocument doc, int heroId, int skinItemId, string actionName)
    {
        string target = FormatCharacterAnimTarget(heroId, skinItemId, actionName.Trim());
        return doc.Changes.FirstOrDefault(e => e != null && string.Equals(e.Target, target, StringComparison.OrdinalIgnoreCase))
            ?? throw new InvalidOperationException($"当前内容包中尚未自定义动作「{actionName}」。");
    }

    private string CopyLooseFrameIntoPack(string packDir, int heroId, int skinItemId, string actionName, string sourceImagePath)
    {
        string ext = Path.GetExtension(sourceImagePath).ToLowerInvariant();
        if (string.IsNullOrWhiteSpace(ext)) ext = ".png";
        string safeAct = SanitizeFolderName(actionName);
        string scopeTag = skinItemId > 0 ? $"{heroId}_{skinItemId}" : $"{heroId}";
        string rel = $"assets/frames/{scopeTag}_{safeAct}/frame_{Guid.NewGuid():N}{ext}";
        string dst = ResolveSafePackFilePath(packDir, rel);
        Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
        File.Copy(sourceImagePath, dst, overwrite: true);
        return rel;
    }

    private AtlasPackResult RepackAtlasEntry(
        string packDir,
        ContentPackManifest manifest,
        ContentPatchDocument doc,
        ContentPatchEntry entry,
        int heroId,
        int skinItemId,
        string actionName,
        List<SpriteBitmapInput> frames)
    {
        string safeAct = SanitizeFolderName(actionName);
        string scopeTag = skinItemId > 0 ? $"{heroId}_{skinItemId}" : $"{heroId}";
        string relPng = $"assets/atlases/{scopeTag}_{safeAct}.png";
        string relJson = $"assets/atlases/{scopeTag}_{safeAct}.atlas.json";

        var packRes = SpriteAtlasPacker.PackFromBitmaps(
            frames,
            ResolveSafePackFilePath(packDir, relPng),
            ResolveSafePackFilePath(packDir, relJson));

        string pageSuffix = packRes.PageCount > 1 ? $", {packRes.PageCount}p" : "";
        entry.LogName = $"Anim {actionName} ({packRes.FrameCount}f, {packRes.Width}x{packRes.Height}{pageSuffix})";
        entry.AtlasFile = relPng;
        entry.AtlasData = relJson;
        entry.Frames = null;
        entry.Cols = null;
        entry.Rows = null;
        entry.FrameCount = null;
        SavePackDocuments(packDir, manifest, doc);
        return packRes;
    }

    private static bool IsDefaultLoopingAction(string actionName)
    {
        if (string.IsNullOrWhiteSpace(actionName)) return false;
        return actionName.StartsWith("Fight-idle", StringComparison.OrdinalIgnoreCase)
            || string.Equals(actionName, "Fight-move", StringComparison.OrdinalIgnoreCase)
            || string.Equals(actionName, "Fight-dead", StringComparison.OrdinalIgnoreCase)
            || string.Equals(actionName, "Fight-win", StringComparison.OrdinalIgnoreCase)
            || actionName.StartsWith("Idle", StringComparison.OrdinalIgnoreCase)
            || actionName.StartsWith("Walk", StringComparison.OrdinalIgnoreCase);
    }

    private static BitmapSource LoadBgra32Bitmap(string path)
    {
        using var fs = File.OpenRead(path);
        var dec = BitmapDecoder.Create(fs, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
        BitmapSource bmp = dec.Frames[0];
        if (bmp.Format != PixelFormats.Bgra32)
            bmp = new FormatConvertedBitmap(bmp, PixelFormats.Bgra32, null, 0);
        if (bmp.CanFreeze) bmp.Freeze();
        return bmp;
    }

    private (List<BitmapSource> Atlases, List<(int X, int Y, int W, int H, double Px, double Py, int Page)> Rects) LoadAtlasPagesAndRects(
        string packDir,
        ContentPatchEntry entry)
    {
        if (string.IsNullOrWhiteSpace(entry.AtlasFile))
            throw new InvalidOperationException("该动作未关联可读取的图集文件。");

        string atlasPngPath = ResolveSafePackFilePath(packDir, entry.AtlasFile);
        if (!File.Exists(atlasPngPath))
            throw new FileNotFoundException("找不到图集图片文件。", atlasPngPath);

        var atlases = new List<BitmapSource> { LoadBgra32Bitmap(atlasPngPath) };
        string atlasDir = Path.GetDirectoryName(atlasPngPath) ?? packDir;

        var rects = new List<(int X, int Y, int W, int H, double Px, double Py, int Page)>();
        if (!string.IsNullOrWhiteSpace(entry.AtlasData))
        {
            string atlasJsonPath = ResolveSafePackFilePath(packDir, entry.AtlasData);
            if (File.Exists(atlasJsonPath))
            {
                using var jsonDoc = JsonDocument.Parse(File.ReadAllText(atlasJsonPath));
                var root = jsonDoc.RootElement;
                if (root.TryGetProperty("meta", out var metaEl)
                    && metaEl.TryGetProperty("pages", out var pagesEl)
                    && pagesEl.ValueKind == JsonValueKind.Array)
                {
                    int pageIdx = 0;
                    foreach (var pEl in pagesEl.EnumerateArray())
                    {
                        if (pageIdx > 0)
                        {
                            string? imgName = pEl.ValueKind == JsonValueKind.Object && pEl.TryGetProperty("image", out var imEl)
                                ? imEl.GetString()
                                : (pEl.ValueKind == JsonValueKind.String ? pEl.GetString() : null);
                            if (!string.IsNullOrWhiteSpace(imgName))
                            {
                                string pagePath = Path.IsPathRooted(imgName)
                                    ? imgName
                                    : Path.GetFullPath(Path.Combine(atlasDir, imgName));
                                if (File.Exists(pagePath))
                                    atlases.Add(LoadBgra32Bitmap(pagePath));
                                else
                                    atlases.Add(atlases[0]);
                            }
                        }
                        pageIdx++;
                    }
                }

                if (root.TryGetProperty("frames", out var framesEl))
                {
                    var items = framesEl.ValueKind == JsonValueKind.Array
                        ? framesEl.EnumerateArray().ToList()
                        : framesEl.ValueKind == JsonValueKind.Object
                            ? framesEl.EnumerateObject().OrderBy(p => p.Name, StringComparer.Ordinal).Select(p => p.Value).ToList()
                            : [];
                    foreach (var item in items)
                    {
                        var rEl = item.TryGetProperty("frame", out var fe) ? fe : item;
                        int x = rEl.TryGetProperty("x", out var xe) ? xe.GetInt32() : 0;
                        int y = rEl.TryGetProperty("y", out var ye) ? ye.GetInt32() : 0;
                        int w = rEl.TryGetProperty("w", out var we) ? we.GetInt32() : 0;
                        int h = rEl.TryGetProperty("h", out var he) ? he.GetInt32() : 0;
                        int page = item.TryGetProperty("page", out var pgEl) && pgEl.TryGetInt32(out var pgVal) ? Math.Max(0, pgVal) : 0;
                        double px = entry.PivotX ?? 0.5;
                        double py = entry.PivotY ?? 0.1;
                        if (item.TryGetProperty("pivot", out var pe) && pe.ValueKind == JsonValueKind.Object)
                        {
                            if (pe.TryGetProperty("x", out var pxe) && pxe.TryGetDouble(out var v)) px = v;
                            if (pe.TryGetProperty("y", out var pye) && pye.TryGetDouble(out var v2)) py = v2;
                        }
                        if (w > 0 && h > 0) rects.Add((x, y, w, h, px, py, page));
                    }
                }
            }
        }
        else if ((entry.Cols ?? 0) > 0 && (entry.Rows ?? 0) > 0)
        {
            int cols = entry.Cols!.Value;
            int rows = entry.Rows!.Value;
            int cellW = atlases[0].PixelWidth / cols;
            int cellH = atlases[0].PixelHeight / rows;
            int count = entry.FrameCount is > 0 ? Math.Min(entry.FrameCount.Value, cols * rows) : cols * rows;
            for (int i = 0; i < count; i++)
                rects.Add(((i % cols) * cellW, (i / cols) * cellH, cellW, cellH, entry.PivotX ?? 0.5, entry.PivotY ?? 0.1, 0));
        }

        if (rects.Count == 0)
            throw new InvalidOperationException("图集数据中未解析到有效帧区域。");

        return (atlases, rects);
    }

    private List<SpriteBitmapInput> ExtractAtlasFrameBitmaps(string packDir, ContentPatchEntry entry)
    {
        var (atlases, rects) = LoadAtlasPagesAndRects(packDir, entry);
        var frames = new List<SpriteBitmapInput>(rects.Count);
        foreach (var r in rects)
        {
            var atlas = r.Page >= 0 && r.Page < atlases.Count ? atlases[r.Page] : atlases[0];
            int cx = Math.Clamp(r.X, 0, Math.Max(0, atlas.PixelWidth - 1));
            int cy = Math.Clamp(r.Y, 0, Math.Max(0, atlas.PixelHeight - 1));
            int cw = Math.Min(r.W, atlas.PixelWidth - cx);
            int ch = Math.Min(r.H, atlas.PixelHeight - cy);
            if (cw <= 0 || ch <= 0)
            {
                var blank = BitmapSource.Create(2, 2, 96, 96, PixelFormats.Bgra32, null, new byte[16], 8);
                blank.Freeze();
                frames.Add(new SpriteBitmapInput(blank, 0.5, 0.5, Trim: false));
                continue;
            }

            // 图集已使用 OnLoad 解码并关闭文件，所有待编辑帧共享只读图集。
            var crop = new CroppedBitmap(atlas, new Int32Rect(cx, cy, cw, ch));
            crop.Freeze();
            frames.Add(new SpriteBitmapInput(crop, r.Px, r.Py, Trim: false));
        }
        return frames;
    }

    private static (int CanvasW, int CanvasH, int MaxLeft, int MaxAbove) ComputeUnifiedCanvas(
        List<(int X, int Y, int W, int H, double Px, double Py, int Page)> rects)
    {
        int maxLeft = 0, maxRight = 0, maxAbove = 0, maxBelow = 0;
        foreach (var r in rects)
        {
            int left = (int)Math.Ceiling(r.Px * r.W);
            int right = r.W - left;
            int below = (int)Math.Ceiling(r.Py * r.H);
            int above = r.H - below;
            if (left > maxLeft) maxLeft = left;
            if (right > maxRight) maxRight = right;
            if (above > maxAbove) maxAbove = above;
            if (below > maxBelow) maxBelow = below;
        }
        return (Math.Max(4, maxLeft + maxRight), Math.Max(4, maxAbove + maxBelow), maxLeft, maxAbove);
    }

    /// <summary>
    /// 计算一个与动作 (actionPx, actionPy) 严格对齐的画布尺寸，使得该单帧导出修改后直接按动作默认锚点导回时像素坐标完全一致。
    /// 若动作锚点接近边界导致画布过大，则回退到动作统一画布。
    /// </summary>
    private static (int CanvasW, int CanvasH, int AnchorLeft, int AnchorAbove) ComputePivotMatchedCanvas(
        (int X, int Y, int W, int H, double Px, double Py, int Page) frame,
        List<(int X, int Y, int W, int H, double Px, double Py, int Page)> allRects,
        double actionPx,
        double actionPy)
    {
        var unified = ComputeUnifiedCanvas(allRects);
        if (actionPx is < 0.02 or > 0.98 || actionPy is < 0.02 or > 0.98)
            return unified;

        double ax = Math.Max(1.0, frame.Px * frame.W);
        double bx = Math.Max(1.0, (1.0 - frame.Px) * frame.W);
        double ay = Math.Max(1.0, frame.Py * frame.H);
        double by = Math.Max(1.0, (1.0 - frame.Py) * frame.H);

        int reqW = (int)Math.Ceiling(Math.Max(ax / actionPx, bx / (1.0 - actionPx)));
        int reqH = (int)Math.Ceiling(Math.Max(ay / actionPy, by / (1.0 - actionPy)));
        int canvasW = Math.Max(unified.CanvasW, reqW);
        int canvasH = Math.Max(unified.CanvasH, reqH);
        if (canvasW > 4096 || canvasH > 4096)
            return unified;

        int anchorLeft = (int)Math.Round(actionPx * canvasW);
        int anchorAbove = (int)Math.Round((1.0 - actionPy) * canvasH);
        return (Math.Max(4, canvasW), Math.Max(4, canvasH), anchorLeft, anchorAbove);
    }

    private static BitmapSource? RenderAlignedFrame(
        BitmapSource atlas,
        (int X, int Y, int W, int H, double Px, double Py, int Page) r,
        int canvasW,
        int canvasH,
        int anchorLeft,
        int anchorAbove)
    {
        int cx = Math.Clamp(r.X, 0, Math.Max(0, atlas.PixelWidth - 1));
        int cy = Math.Clamp(r.Y, 0, Math.Max(0, atlas.PixelHeight - 1));
        int cw = Math.Min(r.W, atlas.PixelWidth - cx);
        int ch = Math.Min(r.H, atlas.PixelHeight - cy);
        if (cw <= 0 || ch <= 0) return null;

        int dstX = Math.Clamp(anchorLeft - (int)Math.Round(r.Px * cw), 0, Math.Max(0, canvasW - cw));
        int dstY = Math.Clamp(anchorAbove - (int)Math.Round((1.0 - r.Py) * ch), 0, Math.Max(0, canvasH - ch));

        var frameBmp = new WriteableBitmap(canvasW, canvasH, 96, 96, PixelFormats.Bgra32, null);
        SpriteAtlasPacker.CopyRegion(atlas, new Int32Rect(cx, cy, cw, ch), frameBmp, dstX, dstY);
        frameBmp.Freeze();
        return frameBmp;
    }

    public string ResolveCharacterPackFilePath(string gameDirectory, string packId, string relativePath)
    {
        var (packDir, _, _) = LoadPack(gameDirectory, packId);
        return ResolveSafePackFilePath(packDir, relativePath);
    }
}
