#nullable enable
using System.Buffers.Binary;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using AssetsTools.NET.Extra;
using AstralParty.Toys.Services.Common;
using AstralParty.Toys.Services.Skins.Media;
using NVorbis;

namespace AstralParty.Toys.Services.Skins.ContentPatcher;

/// <summary>
/// 根据 <see cref="BundleScanSession"/> 与用户确认的 <see cref="BundleImportRequest"/>，
/// 将 Bundle 中的贴图、角色动画、CRI USM 视频和 Wwise 音频解码并原子写入 Content Patcher 内容包。
/// </summary>
public sealed class ContentPackBundleImporter
{
    private readonly ContentPackManager _packManager;
    private readonly ILogger<ContentPackBundleImporter> _logger;

    public ContentPackBundleImporter(
        ContentPackManager packManager,
        ILogger<ContentPackBundleImporter>? logger = null)
    {
        _packManager = packManager;
        _logger = logger ?? ToysLog.CreateLogger<ContentPackBundleImporter>();
    }

    public BundleImportResult Execute(
        string gameDirectory,
        BundleScanSession session,
        BundleImportRequest request,
        Action<BundleImportProgress>? progress = null,
        CancellationToken ct = default)
    {
        ct.ThrowIfCancellationRequested();
        var preview = session.Preview;
        bool isMerge = string.Equals(request.TargetMode, "merge", StringComparison.OrdinalIgnoreCase);

        string packId;
        string packName;
        if (isMerge)
        {
            if (string.IsNullOrWhiteSpace(request.TargetPackId))
                throw new InvalidOperationException("请选择要合并的目标内容包。");
            var (_, existingManifest, _) = _packManager.LoadPack(gameDirectory, request.TargetPackId);
            packId = existingManifest.Id;
            packName = string.IsNullOrWhiteSpace(existingManifest.Name) ? packId : existingManifest.Name;
        }
        else
        {
            packId = string.IsNullOrWhiteSpace(request.PackId)
                ? preview.Metadata.SuggestedId
                : request.PackId.Trim();
            ContentPackManager.ValidatePackId(packId);
            string targetDir = ContentPackManager.PackDirectory(gameDirectory, packId);
            if (Directory.Exists(targetDir))
                throw new InvalidOperationException($"内容包 ID「{packId}」已存在，请更换 ID 或改用「合并到已有内容包」。");
            packName = string.IsNullOrWhiteSpace(request.Name)
                ? (string.IsNullOrWhiteSpace(preview.Metadata.Name) ? packId : preview.Metadata.Name)
                : request.Name.Trim();
        }

        // 预先统计待处理条目用于进度条
        var selectedTextures = request.IncludeTextures
            ? preview.Textures.Where(t => request.IncludeUnchanged || !t.IsUnchanged).ToList()
            : [];
        int skippedUnchanged = 0;
        if (request.IncludeTextures) skippedUnchanged += preview.Textures.Count - selectedTextures.Count;

        var selectedVideos = request.IncludeVideos
            ? preview.Videos.Where(v => request.IncludeUnchanged || !v.IsUnchanged).ToList()
            : [];
        if (request.IncludeVideos) skippedUnchanged += preview.Videos.Count - selectedVideos.Count;

        var selectedAnimPlans = new List<(BundleScannedAnimGroup Group, int HeroId, int SkinItemId, List<BundleScannedAnimClip> Clips)>();
        int skippedUnassignedGroups = 0;
        var warnings = new List<string>();
        if (request.IncludeAnimations)
        {
            foreach (var g in preview.AnimationGroups)
            {
                request.AnimationTargets.TryGetValue(g.GroupId, out var assign);
                if (assign is { Enabled: false }) continue;

                int heroId = assign is { HeroId: > 0 } ? assign.HeroId : g.InferredHeroId;
                int skinId = assign != null ? assign.SkinItemId : g.InferredSkinItemId;
                if (heroId <= 0)
                {
                    skippedUnassignedGroups++;
                    warnings.Add($"未指定角色目标，已跳过动作组「{Path.GetFileName(g.SourceLabel)}」（含 {g.Clips.Count} 个动作）。");
                    continue;
                }

                var clips = g.Clips.Where(c => request.IncludeUnchanged || !c.IsUnchanged).ToList();
                skippedUnchanged += g.Clips.Count - clips.Count;
                if (clips.Count > 0)
                    selectedAnimPlans.Add((g, heroId, Math.Max(0, skinId), clips));
            }
        }

        var rawSelectedAudio = request.IncludeAudio
            ? preview.AudioItems.Where(a => request.IncludeUnchanged || !a.IsUnchanged).ToList()
            : [];
        if (request.IncludeAudio) skippedUnchanged += preview.AudioItems.Count - rawSelectedAudio.Count;

        var (audioPlan, configSchemaLanguages) = BuildAudioExecutionPlan(rawSelectedAudio, request.AudioLanguageMode);

        int totalWork = Math.Max(1,
            selectedTextures.Count
            + selectedAnimPlans.Sum(p => p.Clips.Count)
            + selectedVideos.Count
            + audioPlan.Count);
        int doneWork = 0;

        void Report(string stage)
        {
            ct.ThrowIfCancellationRequested();
            int pct = Math.Clamp((int)Math.Round(doneWork * 96.0 / totalWork), 1, 96);
            progress?.Invoke(new BundleImportProgress("importing", pct, doneWork, totalWork, stage));
        }

        string packsRoot = ContentPackManager.PacksRoot(gameDirectory);
        Directory.CreateDirectory(packsRoot);
        string stagingDir = Path.Combine(packsRoot, ".bundle-import-" + Guid.NewGuid().ToString("N")[..10]);
        Directory.CreateDirectory(stagingDir);

        try
        {
            ContentPackManifest manifest;
            ContentPatchDocument doc;
            string? existingPackDir = null;

            if (isMerge)
            {
                var loaded = _packManager.LoadPack(gameDirectory, packId);
                existingPackDir = loaded.PackDir;
                manifest = loaded.Manifest;
                doc = loaded.Doc;
            }
            else
            {
                manifest = new ContentPackManifest
                {
                    Format = "1.0",
                    Id = packId,
                    Name = packName,
                    Author = string.IsNullOrWhiteSpace(request.Author) ? preview.Metadata.Author : request.Author.Trim(),
                    Version = string.IsNullOrWhiteSpace(request.Version) ? preview.Metadata.Version : request.Version.Trim(),
                    Description = string.IsNullOrWhiteSpace(request.Description) ? preview.Metadata.Description : request.Description.Trim(),
                    License = string.IsNullOrWhiteSpace(request.License) ? preview.Metadata.License : request.License.Trim()
                };
                doc = new ContentPatchDocument { Format = "1.0", Changes = [] };
            }

            var existingRuleKeys = new HashSet<string>(
                doc.Changes.Where(e => e != null && !string.IsNullOrWhiteSpace(e.Target)).Select(RuleIdentityKey),
                StringComparer.OrdinalIgnoreCase);

            int texRules = 0, animRules = 0, vidRules = 0, audRules = 0, skippedExisting = 0;

            bool TryApplyRule(ContentPatchEntry entry, out bool applied)
            {
                string key = RuleIdentityKey(entry);
                if (isMerge && !request.OverwriteExisting && existingRuleKeys.Contains(key))
                {
                    skippedExisting++;
                    applied = false;
                    return false;
                }

                int idx = doc.Changes.FindIndex(x => x != null && string.Equals(RuleIdentityKey(x), key, StringComparison.OrdinalIgnoreCase));
                if (idx >= 0) doc.Changes[idx] = entry;
                else doc.Changes.Add(entry);
                existingRuleKeys.Add(key);
                applied = true;
                return true;
            }

            string ResolveWritePath(string relPath) => _packManager.ResolveSafePackFilePath(stagingDir, relPath);

            // 1. 导出贴图（按 Bundle 分组，每个 Bundle 只打开一次）
            Report("准备导出贴图…");
            var looseTextures = selectedTextures.Where(t => t.IsLooseImage).ToList();
            var bundleTextureGroups = selectedTextures
                .Where(t => !t.IsLooseImage)
                .GroupBy(t => t.PhysicalBundlePath, StringComparer.OrdinalIgnoreCase);

            foreach (var group in bundleTextureGroups)
            {
                ct.ThrowIfCancellationRequested();
                using var res = new CharacterUnityResources();
                try
                {
                    res.Load([group.Key], ct);
                }
                catch (OperationCanceledException) { throw; }
                catch (Exception ex)
                {
                    warnings.Add($"打开贴图包失败（{Path.GetFileName(group.Key)}）：{ex.Message}");
                    doneWork += group.Count();
                    continue;
                }

                foreach (var tex in group)
                {
                    ct.ThrowIfCancellationRequested();
                    string target = "Texture:" + tex.AssetKey;
                    if (isMerge && !request.OverwriteExisting && existingRuleKeys.Contains(RuleIdentityKey("Load", target, null)))
                    {
                        skippedExisting++;
                        doneWork++;
                        Report($"跳过已存在贴图：{tex.AssetKey}");
                        continue;
                    }

                    var obj = res.Objects.FirstOrDefault(o => o.Info.TypeId == 28 && o.Info.PathId == tex.PathId)
                              ?? res.Objects.FirstOrDefault(o => o.Info.TypeId == 28 && string.Equals(o.Value["m_Name"].AsString, tex.AssetKey, StringComparison.OrdinalIgnoreCase));
                    if (obj == null)
                    {
                        warnings.Add($"未找到贴图对象：{tex.AssetKey}");
                        doneWork++;
                        continue;
                    }

                    try
                    {
                        string folder = tex.IsCard ? "assets/cards" : "assets/images";
                        string safeName = ContentPackManager.SanitizeFolderName(tex.AssetKey);
                        string rel = $"{folder}/{safeName}.png";
                        res.ExportTexture(obj, ResolveWritePath(rel));
                        res.ReleaseTextures();

                        if (TryApplyRule(new ContentPatchEntry
                        {
                            LogName = (tex.IsCard ? "Card " : "Texture ") + tex.AssetKey,
                            Action = "Load",
                            Target = target,
                            FromFile = rel
                        }, out _))
                        {
                            texRules++;
                        }
                    }
                    catch (OperationCanceledException) { throw; }
                    catch (Exception ex)
                    {
                        warnings.Add($"解码贴图失败（{tex.AssetKey}）：{ex.Message}");
                    }
                    finally
                    {
                        doneWork++;
                        Report($"导出贴图 ({doneWork}/{totalWork})：{tex.AssetKey}");
                    }
                }
            }

            foreach (var tex in looseTextures)
            {
                ct.ThrowIfCancellationRequested();
                string target = "Texture:" + tex.AssetKey;
                if (isMerge && !request.OverwriteExisting && existingRuleKeys.Contains(RuleIdentityKey("Load", target, null)))
                {
                    skippedExisting++;
                    doneWork++;
                    continue;
                }
                try
                {
                    if (string.IsNullOrWhiteSpace(tex.LooseImagePath) || !File.Exists(tex.LooseImagePath))
                        throw new FileNotFoundException("散图文件已不存在", tex.LooseImagePath);

                    string folder = tex.IsCard ? "assets/cards" : "assets/images";
                    string safeName = ContentPackManager.SanitizeFolderName(tex.AssetKey);
                    string rel = $"{folder}/{safeName}.png";
                    string dst = ResolveWritePath(rel);
                    Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
                    if (tex.LooseImagePath.EndsWith(".png", StringComparison.OrdinalIgnoreCase))
                        File.Copy(tex.LooseImagePath, dst, overwrite: true);
                    else
                        ConvertImageToPng(tex.LooseImagePath, dst);

                    if (TryApplyRule(new ContentPatchEntry
                    {
                        LogName = (tex.IsCard ? "Card " : "Texture ") + tex.AssetKey,
                        Action = "Load",
                        Target = target,
                        FromFile = rel
                    }, out _))
                    {
                        texRules++;
                    }
                }
                catch (OperationCanceledException) { throw; }
                catch (Exception ex)
                {
                    warnings.Add($"导入散图失败（{tex.AssetKey}）：{ex.Message}");
                }
                finally
                {
                    doneWork++;
                    Report($"导入散图 ({doneWork}/{totalWork})：{tex.AssetKey}");
                }
            }

            // 2. 导出角色动画（逐 Bundle 解帧并打包多页图集，控制内存峰值）
            if (selectedAnimPlans.Count > 0)
            {
                string frameTempRoot = Path.Combine(stagingDir, ".frames-tmp");
                Directory.CreateDirectory(frameTempRoot);
                try
                {
                    foreach (var (group, heroId, skinItemId, clips) in selectedAnimPlans)
                    {
                        ct.ThrowIfCancellationRequested();
                        string scopeTag = skinItemId > 0 ? $"{heroId}_{skinItemId}" : $"{heroId}";

                        foreach (var byBundle in clips.GroupBy(c => c.PhysicalBundlePath, StringComparer.OrdinalIgnoreCase))
                        {
                            ct.ThrowIfCancellationRequested();
                            using var res = new CharacterUnityResources();
                            try
                            {
                                res.Load([byBundle.Key], ct);
                            }
                            catch (OperationCanceledException) { throw; }
                            catch (Exception ex)
                            {
                                warnings.Add($"打开动画包失败（{Path.GetFileName(byBundle.Key)}）：{ex.Message}");
                                doneWork += byBundle.Count();
                                continue;
                            }

                            // 预先找出本次需要导出的所有 Sprite，按图集贴图分组一次解完释放内存
                            var clipFramesMap = new Dictionary<BundleScannedAnimClip, List<(string SpriteName, CharacterUnityObject SpriteObj, float Ppu)>>();
                            var spritesByAtlas = new Dictionary<(AssetsFileInstance File, long PathId), List<CharacterUnityObject>>();

                            foreach (var clip in byBundle)
                            {
                                string target = FormatCharacterAnimTarget(heroId, skinItemId, clip.ActionName);
                                if (isMerge && !request.OverwriteExisting && existingRuleKeys.Contains(RuleIdentityKey("Load", target, null)))
                                {
                                    skippedExisting++;
                                    doneWork++;
                                    Report($"跳过已存在动作：{clip.ActionName}");
                                    continue;
                                }

                                var clipObj = res.Objects.FirstOrDefault(o => o.Info.TypeId == 74 && o.Info.PathId == clip.ClipPathId)
                                              ?? res.Objects.FirstOrDefault(o => o.Info.TypeId == 74 && string.Equals(o.Value["m_Name"].AsString, clip.ActionName, StringComparison.OrdinalIgnoreCase));
                                if (clipObj == null)
                                {
                                    warnings.Add($"未找到动作对象：{clip.ActionName}");
                                    doneWork++;
                                    continue;
                                }

                                var curveChildren = clipObj.Value["m_ClipBindingConstant"]["pptrCurveMapping"]["Array"].Children;
                                IReadOnlyList<int> indices = clip.ActiveCurveIndices.Count > 0
                                    ? clip.ActiveCurveIndices
                                    : Enumerable.Range(0, curveChildren.Count).ToList();

                                var frames = new List<(string SpriteName, CharacterUnityObject SpriteObj, float Ppu)>(indices.Count);
                                bool ok = true;
                                foreach (int idx in indices)
                                {
                                    try
                                    {
                                        if (idx < 0 || idx >= curveChildren.Count)
                                            throw new InvalidDataException($"曲线引用的精灵下标 {idx} 超出范围 ({curveChildren.Count})。");
                                        var spObj = res.Resolve(clipObj, curveChildren[idx]);
                                        var s = spObj.Value;
                                        string spName = s["m_Name"].AsString;
                                        float ppu = s["m_PixelsToUnits"].AsFloat;
                                        frames.Add((spName, spObj, ppu > 0 ? ppu : 100f));

                                        var texObj = res.Resolve(spObj, s["m_RD"]["texture"]);
                                        var texKey = (texObj.File, texObj.Info.PathId);
                                        if (!spritesByAtlas.TryGetValue(texKey, out var spList))
                                            spritesByAtlas[texKey] = spList = [];
                                        if (!spList.Contains(spObj)) spList.Add(spObj);
                                    }
                                    catch (Exception ex)
                                    {
                                        warnings.Add($"动作 {clip.ActionName} 帧解析失败：{ex.Message}");
                                        ok = false;
                                        break;
                                    }
                                }

                                if (ok && frames.Count > 0)
                                    clipFramesMap[clip] = frames;
                                else if (!ok)
                                    doneWork++;
                            }

                            // 按图集贴图逐张导出精灵帧，并记录基于网格原点计算的精确画布 Pivot
                            var exportedSpriteFiles = new Dictionary<(AssetsFileInstance File, long PathId), (string Path, double PivotX, double PivotY)>();
                            int spIdx = 0;
                            foreach (var spList in spritesByAtlas.Values)
                            {
                                foreach (var spObj in spList)
                                {
                                    ct.ThrowIfCancellationRequested();
                                    var key = (spObj.File, spObj.Info.PathId);
                                    if (exportedSpriteFiles.ContainsKey(key)) continue;
                                    string outPng = Path.Combine(frameTempRoot, $"sp_{spIdx++:D6}.png");
                                    try
                                    {
                                        res.ExportSprite(spObj, outPng, out double expPx, out double expPy);
                                        exportedSpriteFiles[key] = (outPng, expPx, expPy);
                                    }
                                    catch (OperationCanceledException) { throw; }
                                    catch (Exception ex)
                                    {
                                        warnings.Add($"导出精灵帧失败（{spObj.Value["m_Name"].AsString}）：{ex.Message}");
                                    }
                                }
                                res.ReleaseTextures();
                            }

                            // 打包每个动作到多页图集
                            foreach (var (clip, frames) in clipFramesMap)
                            {
                                ct.ThrowIfCancellationRequested();
                                try
                                {
                                    var packInputs = new List<SpriteFrameInput>(frames.Count);
                                    foreach (var f in frames)
                                    {
                                        if (!exportedSpriteFiles.TryGetValue((f.SpriteObj.File, f.SpriteObj.Info.PathId), out var exported))
                                        {
                                            packInputs.Clear();
                                            break;
                                        }
                                        packInputs.Add(new SpriteFrameInput(exported.Path, exported.PivotX, exported.PivotY));
                                    }
                                    if (packInputs.Count == 0)
                                    {
                                        warnings.Add($"动作 {clip.ActionName} 存在失败帧，已跳过。");
                                        continue;
                                    }

                                    var sortedPx = packInputs.Select(p => p.PivotX).OrderBy(v => v).ToList();
                                    var sortedPy = packInputs.Select(p => p.PivotY).OrderBy(v => v).ToList();
                                    float fallbackPx = (float)Math.Round(sortedPx[sortedPx.Count / 2], 4);
                                    float fallbackPy = (float)Math.Round(sortedPy[sortedPy.Count / 2], 4);

                                    string safeAct = ContentPackManager.SanitizeFolderName(clip.ActionName);
                                    string relPng = $"assets/atlases/{scopeTag}_{safeAct}.png";
                                    string relJson = $"assets/atlases/{scopeTag}_{safeAct}.atlas.json";
                                    var packed = SpriteAtlasPacker.PackFromFiles(
                                        packInputs,
                                        ResolveWritePath(relPng),
                                        ResolveWritePath(relJson));

                                    string target = FormatCharacterAnimTarget(heroId, skinItemId, clip.ActionName);
                                    string pageSuffix = packed.PageCount > 1 ? $", {packed.PageCount}p" : "";
                                    if (TryApplyRule(new ContentPatchEntry
                                    {
                                        LogName = $"Anim {clip.ActionName} ({packed.FrameCount}f, {packed.Width}x{packed.Height}{pageSuffix})",
                                        Action = "Load",
                                        Target = target,
                                        AtlasFile = relPng,
                                        AtlasData = relJson,
                                        Fps = clip.Fps > 0 ? clip.Fps : 30f,
                                        Loop = clip.Loop,
                                        PixelsPerUnit = frames[0].Ppu,
                                        PivotX = fallbackPx,
                                        PivotY = fallbackPy,
                                        Scale = 1.0f
                                    }, out _))
                                    {
                                        animRules++;
                                    }
                                }
                                catch (OperationCanceledException) { throw; }
                                catch (Exception ex)
                                {
                                    warnings.Add($"打包动作图集失败（{clip.ActionName}）：{ex.Message}");
                                }
                                finally
                                {
                                    doneWork++;
                                    Report($"打包动作 ({doneWork}/{totalWork})：{clip.ActionName}");
                                }
                            }
                        }
                    }
                }
                finally
                {
                    try { if (Directory.Exists(frameTempRoot)) Directory.Delete(frameTempRoot, true); } catch { }
                }
            }

            // 3. 导出 CRI USM 视频
            foreach (var group in selectedVideos.GroupBy(v => v.PhysicalBundlePath, StringComparer.OrdinalIgnoreCase))
            {
                ct.ThrowIfCancellationRequested();
                var mgr = new AssetsManager();
                try
                {
                    var bun = mgr.LoadBundleFile(group.Key, true);
                    var afByIdx = new Dictionary<int, AssetsFileInstance>();
                    foreach (var vid in group)
                    {
                        ct.ThrowIfCancellationRequested();
                        string target = "Video:" + vid.VideoKey;
                        if (isMerge && !request.OverwriteExisting && existingRuleKeys.Contains(RuleIdentityKey("Load", target, null)))
                        {
                            skippedExisting++;
                            doneWork++;
                            Report($"跳过已存在视频：{vid.VideoKey}");
                            continue;
                        }

                        try
                        {
                            if (!afByIdx.TryGetValue(vid.AssetsFileIndex, out var af))
                            {
                                af = mgr.LoadAssetsFileFromBundle(bun, vid.AssetsFileIndex, false);
                                if (af != null) afByIdx[vid.AssetsFileIndex] = af;
                            }
                            if (af == null) throw new InvalidDataException("无法加载视频所在的资源文件。");

                            var info = af.file.GetAssetInfo(vid.PathId)
                                       ?? throw new InvalidDataException($"找不到视频对象 PathId={vid.PathId}");
                            var field = mgr.GetBaseField(af, info);
                            if (!ContentPackBundleScanner.TryExtractCriUsmBytes(field, out var usmBytes))
                                throw new InvalidDataException("无法提取有效的 CRI USM 数据。");

                            string safeName = ContentPackManager.SanitizeFolderName(vid.VideoKey);
                            string rel = $"assets/videos/{safeName}.usm";
                            string dst = ResolveWritePath(rel);
                            Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
                            File.WriteAllBytes(dst, usmBytes);

                            if (TryApplyRule(new ContentPatchEntry
                            {
                                LogName = "Video " + vid.VideoKey,
                                Action = "Load",
                                Target = target,
                                FromFile = rel
                            }, out _))
                            {
                                vidRules++;
                            }
                        }
                        catch (OperationCanceledException) { throw; }
                        catch (Exception ex)
                        {
                            warnings.Add($"提取视频失败（{vid.VideoKey}）：{ex.Message}");
                        }
                        finally
                        {
                            doneWork++;
                            Report($"导出视频 ({doneWork}/{totalWork})：{vid.VideoKey}");
                        }
                    }
                }
                catch (OperationCanceledException) { throw; }
                catch (Exception ex)
                {
                    warnings.Add($"打开视频包失败（{Path.GetFileName(group.Key)}）：{ex.Message}");
                    doneWork += group.Count();
                }
                finally
                {
                    mgr.UnloadAll(true);
                }
            }

            // 4. 导出并转码 Wwise 音频为通用 .wav（Windows/Android 双端兼容）
            bool generatedVoiceLangOpt = false;
            if (audioPlan.Count > 0)
            {
                if (configSchemaLanguages.Count > 1)
                {
                    manifest.ConfigSchema ??= new Dictionary<string, ContentConfigSchemaEntry>(StringComparer.OrdinalIgnoreCase);
                    manifest.ConfigSchema["VoiceLanguage"] = new ContentConfigSchemaEntry
                    {
                        AllowValues = string.Join(", ", configSchemaLanguages),
                        Default = configSchemaLanguages[0],
                        AllowMultiple = false,
                        Description = "选择生效的语音语言（来自多语言 Wwise 声音库）"
                    };
                    generatedVoiceLangOpt = true;
                }

                string? ffmpegPath = null;
                bool ffmpegProbed = false;
                string? ResolveFfmpegOnce()
                {
                    if (!ffmpegProbed)
                    {
                        ffmpegProbed = true;
                        try { ffmpegPath = MediaToolsService.ResolveFfmpeg().Path; } catch { ffmpegPath = null; }
                    }
                    return ffmpegPath;
                }

                // 缓存同一 (Bundle, FileIdx, AssetPathId) 的 .bnk RawData，避免重复解压同一个大声音库
                var cachedBankRaw = new Dictionary<(string Bundle, int FileIdx, long PathId), byte[]>();
                byte[]? ReadBankRawData(BundleScannedAudio item)
                {
                    var key = (item.PhysicalBundlePath, item.AssetsFileIndex, item.AssetPathId);
                    if (cachedBankRaw.TryGetValue(key, out var raw)) return raw;

                    var mgr = new AssetsManager();
                    try
                    {
                        var bun = mgr.LoadBundleFile(item.PhysicalBundlePath, true);
                        var af = mgr.LoadAssetsFileFromBundle(bun, item.AssetsFileIndex, false);
                        var info = af?.file.GetAssetInfo(item.AssetPathId);
                        if (af == null || info == null) return null;
                        var field = mgr.GetBaseField(af, info);
                        var rawArr = field["RawData"]["Array"];
                        var bytes = !rawArr.IsDummy ? rawArr.AsByteArray : field["RawData"].AsByteArray;
                        cachedBankRaw[key] = bytes;
                        return bytes;
                    }
                    finally
                    {
                        mgr.UnloadAll(true);
                    }
                }

                // 按声音库分组，控制同一时刻仅缓存 1 个声音库字节数组
                foreach (var bankGroup in audioPlan.GroupBy(p => (p.Item.PhysicalBundlePath, p.Item.AssetsFileIndex, p.Item.AssetPathId)))
                {
                    cachedBankRaw.Clear();
                    foreach (var (item, whenLang) in bankGroup)
                    {
                        ct.ThrowIfCancellationRequested();
                        Dictionary<string, string>? whenDict = !string.IsNullOrWhiteSpace(whenLang)
                            ? new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) { ["VoiceLanguage"] = whenLang! }
                            : null;

                        bool wantConfigIdRule = item.ConfigId > 0;
                        bool wantEventNameRule = !string.IsNullOrWhiteSpace(item.EventName);
                        if (!wantConfigIdRule && !wantEventNameRule)
                        {
                            doneWork++;
                            continue;
                        }

                        bool skipId = !wantConfigIdRule || (isMerge && !request.OverwriteExisting && existingRuleKeys.Contains(RuleIdentityKey("Load", $"Audio:{item.ConfigId}", whenDict)));
                        bool skipEv = !wantEventNameRule || (isMerge && !request.OverwriteExisting && existingRuleKeys.Contains(RuleIdentityKey("Load", $"Audio:{item.EventName}", whenDict)));
                        if (skipId && skipEv)
                        {
                            skippedExisting++;
                            doneWork++;
                            Report($"跳过已存在音频：{item.Label}");
                            continue;
                        }

                        try
                        {
                            byte[] wemBytes;
                            if (item.IsPatchBnk)
                            {
                                if (string.IsNullOrWhiteSpace(item.PatchFilePath) || !File.Exists(item.PatchFilePath))
                                    throw new FileNotFoundException("找不到 .patch.bnk 文件", item.PatchFilePath);
                                wemBytes = File.ReadAllBytes(item.PatchFilePath);
                            }
                            else
                            {
                                var rawBank = ReadBankRawData(item) ?? throw new InvalidDataException("无法读取声音库字节流。");
                                if (item.WemOffset < 0 || item.SizeBytes <= 0 || item.WemOffset + (long)item.SizeBytes > rawBank.Length)
                                    throw new InvalidDataException("声音段偏移超出范围。");
                                wemBytes = rawBank.AsSpan(item.WemOffset, item.SizeBytes).ToArray();
                            }

                            byte[] wavBytes = ConvertWemToWavBytes(wemBytes, ResolveFfmpegOnce, ct);

                            string baseStem = ContentPackManager.SanitizeFolderName(
                                (item.ConfigId > 0 ? $"{item.ConfigId}_" : "") + (string.IsNullOrWhiteSpace(item.EventName) ? item.ItemId : item.EventName));
                            string rel = !string.IsNullOrWhiteSpace(whenLang)
                                ? $"assets/audio/{ContentPackManager.SanitizeFolderName(whenLang!)}/{baseStem}.wav"
                                : $"assets/audio/{baseStem}.wav";
                            string dst = ResolveWritePath(rel);
                            Directory.CreateDirectory(Path.GetDirectoryName(dst)!);
                            File.WriteAllBytes(dst, wavBytes);

                            bool isBgm = string.Equals(item.Channel, "Bgm", StringComparison.OrdinalIgnoreCase);
                            bool anyRuleAdded = false;

                            if (wantConfigIdRule)
                            {
                                if (TryApplyRule(new ContentPatchEntry
                                {
                                    LogName = string.IsNullOrWhiteSpace(item.EventName)
                                        ? $"Audio {item.ConfigId}"
                                        : $"{item.EventName} ({item.ConfigId})" + (!string.IsNullOrWhiteSpace(whenLang) ? $" [{whenLang}]" : ""),
                                    Action = "Load",
                                    Target = $"Audio:{item.ConfigId}",
                                    FromFile = rel,
                                    Channel = item.Channel,
                                    Volume = 1.0f,
                                    Loop = isBgm ? true : null,
                                    When = whenDict != null ? new Dictionary<string, string>(whenDict, StringComparer.OrdinalIgnoreCase) : null
                                }, out _))
                                {
                                    anyRuleAdded = true;
                                }
                            }
                            if (wantEventNameRule)
                            {
                                if (TryApplyRule(new ContentPatchEntry
                                {
                                    LogName = item.EventName + (!string.IsNullOrWhiteSpace(whenLang) ? $" [{whenLang}]" : ""),
                                    Action = "Load",
                                    Target = $"Audio:{item.EventName}",
                                    FromFile = rel,
                                    Channel = item.Channel,
                                    Volume = 1.0f,
                                    Loop = isBgm ? true : null,
                                    When = whenDict != null ? new Dictionary<string, string>(whenDict, StringComparer.OrdinalIgnoreCase) : null
                                }, out _))
                                {
                                    anyRuleAdded = true;
                                }
                            }
                            if (anyRuleAdded) audRules++;
                        }
                        catch (OperationCanceledException) { throw; }
                        catch (Exception ex)
                        {
                            warnings.Add($"转码音频失败（{item.EventName} / {item.Language}）：{ex.Message}");
                        }
                        finally
                        {
                            doneWork++;
                            Report($"转码音频 ({doneWork}/{totalWork})：{item.Label}");
                        }
                    }
                }
            }

            int createdTotal = texRules + animRules + vidRules + audRules;
            if (!isMerge && createdTotal == 0)
            {
                string detail = warnings.Count > 0 ? "原因：" + string.Join("；", warnings.Take(3)) : "请检查勾选分类或开启「包含未改动原版资产」。";
                throw new InvalidOperationException("没有任何资产成功转换为内容包规则。" + detail);
            }

            // 5. 原子落盘
            progress?.Invoke(new BundleImportProgress("importing", 98, totalWork, totalWork, "正在保存内容包清单…"));
            ct.ThrowIfCancellationRequested();

            if (isMerge)
            {
                // 把 stagingDir 中生成的 assets/ 复制覆盖进已有内容包目录，再保存更新后的 manifest.json 与 content.json
                string stagedAssets = Path.Combine(stagingDir, "assets");
                if (Directory.Exists(stagedAssets))
                {
                    CopyDirectoryMerge(stagedAssets, Path.Combine(existingPackDir!, "assets"));
                }
                _packManager.SavePackDocuments(existingPackDir!, manifest, doc);
            }
            else
            {
                Directory.CreateDirectory(Path.Combine(stagingDir, "assets"));
                _packManager.SavePackDocuments(stagingDir, manifest, doc);

                string license = manifest.License ?? "";
                string licenseText = !string.IsNullOrWhiteSpace(request.LicenseText)
                    ? request.LicenseText.Trim()
                    : preview.Metadata.LicenseText;

                ResourcePackageManifestWriter.SaveToDirectory(stagingDir, new ResourcePackageMetadata
                {
                    Id = manifest.Id,
                    Type = "content_pack",
                    Version = manifest.Version,
                    Name = manifest.Name,
                    Summary = manifest.Description,
                    Description = manifest.Description,
                    Author = manifest.Author,
                    Tags = preview.Metadata.Tags.ToList(),
                    ContentRating = string.IsNullOrWhiteSpace(preview.Metadata.ContentRating) ? "general" : preview.Metadata.ContentRating,
                    License = license,
                    LicenseText = licenseText,
                    RepositoryUrl = preview.Metadata.RepositoryUrl,
                    Platforms = ["windows", "android"]
                });

                string finalDir = ContentPackManager.PackDirectory(gameDirectory, packId);
                if (Directory.Exists(finalDir))
                    throw new InvalidOperationException($"内容包目录已存在：{packId}");
                Directory.Move(stagingDir, finalDir);
                _packManager.SetPackEnabled(gameDirectory, packId, true);
            }

            progress?.Invoke(new BundleImportProgress("importing", 100, totalWork, totalWork, "导入完成"));

            _logger.LogInformation(
                "Bundle 转换内容包完成：packId={PackId}, mode={Mode}, tex={Tex}, anim={Anim}, vid={Vid}, aud={Aud}, skipExist={SkipEx}, warnings={Warn}",
                packId,
                isMerge ? "merge" : "new",
                texRules,
                animRules,
                vidRules,
                audRules,
                skippedExisting,
                warnings.Count);

            return new BundleImportResult
            {
                PackId = packId,
                PackName = packName,
                IsMerged = isMerge,
                CreatedRules = createdTotal,
                TextureRules = texRules,
                AnimationRules = animRules,
                VideoRules = vidRules,
                AudioRules = audRules,
                SkippedUnchanged = skippedUnchanged,
                SkippedExistingRules = skippedExisting,
                SkippedUnassignedAnimGroups = skippedUnassignedGroups,
                GeneratedVoiceLanguageOption = generatedVoiceLangOpt,
                SkippedUnsupported = preview.Skipped.ToList(),
                Warnings = warnings,
                SourceModId = preview.SourceModId,
                SourceModName = preview.SourceModName,
                SourceModEnabled = preview.SourceModEnabled
            };
        }
        finally
        {
            try { if (Directory.Exists(stagingDir)) Directory.Delete(stagingDir, true); } catch { }
        }
    }

    // =========================================================================
    // Multi-Language Audio Planning
    // =========================================================================

    private static (List<(BundleScannedAudio Item, string? WhenLanguage)> Plan, List<string> SchemaLanguages) BuildAudioExecutionPlan(
        List<BundleScannedAudio> items,
        string? languageMode)
    {
        var plan = new List<(BundleScannedAudio Item, string? WhenLanguage)>();
        var schemaLangs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (items.Count == 0) return (plan, []);

        string mode = string.IsNullOrWhiteSpace(languageMode) ? "auto" : languageMode.Trim();
        bool useConfigSchema = string.Equals(mode, "config_schema", StringComparison.OrdinalIgnoreCase);
        bool useAuto = string.Equals(mode, "auto", StringComparison.OrdinalIgnoreCase);

        var grouped = items.GroupBy(a => a.ConfigId > 0 ? $"id:{a.ConfigId}" : $"ev:{a.EventName}", StringComparer.OrdinalIgnoreCase);
        foreach (var g in grouped)
        {
            var byLang = g
                .GroupBy(x => x.Language, StringComparer.OrdinalIgnoreCase)
                .Select(lg => lg.First())
                .OrderBy(x => ContentPackBundleScanner.LanguagePriority(x.Language))
                .ThenBy(x => x.Language, StringComparer.OrdinalIgnoreCase)
                .ToList();

            if (byLang.Count == 1)
            {
                plan.Add((byLang[0], null));
                continue;
            }

            // 如果不同语言下的音频字节完全相同，只输出一份即可
            if (byLang.Select(x => x.ContentHash).Distinct(StringComparer.Ordinal).Count() == 1)
            {
                plan.Add((byLang[0], null));
                continue;
            }

            if (useConfigSchema)
            {
                foreach (var variant in byLang)
                {
                    schemaLangs.Add(variant.Language);
                    plan.Add((variant, variant.Language));
                }
            }
            else if (useAuto)
            {
                plan.Add((byLang[0], null));
            }
            else
            {
                var exact = byLang.FirstOrDefault(x => string.Equals(x.Language, mode, StringComparison.OrdinalIgnoreCase));
                plan.Add((exact ?? byLang[0], null));
            }
        }

        var orderedLangs = schemaLangs
            .OrderBy(ContentPackBundleScanner.LanguagePriority)
            .ThenBy(x => x, StringComparer.OrdinalIgnoreCase)
            .ToList();
        return (plan, orderedLangs);
    }

    // =========================================================================
    // WEM -> PCM WAV Decoding (Pure C# Ww2Ogg + NVorbis, optional FFmpeg fallback)
    // =========================================================================

    internal static byte[] ConvertWemToWavBytes(byte[] wemBytes, Func<string?>? resolveFfmpeg = null, CancellationToken ct = default)
    {
        if (IsStandardPcmWav(wemBytes))
            return wemBytes;

        // 1. Wwise Vorbis -> Ogg Vorbis (Ww2Ogg) -> 16-bit PCM WAV (NVorbis)
        Exception? vorbisErr = null;
        try
        {
            byte[] oggBytes = GameAudioIndex.WemToOgg(wemBytes);
            return DecodeOggVorbisToPcmWav(oggBytes, ct);
        }
        catch (OperationCanceledException) { throw; }
        catch (Exception ex)
        {
            vorbisErr = ex;
        }

        // 2. 回退 FFmpeg（处理非 Vorbis 编码如 Wwise ADPCM/Opus）
        string? ffmpeg = resolveFfmpeg?.Invoke();
        if (!string.IsNullOrWhiteSpace(ffmpeg) && File.Exists(ffmpeg))
        {
            try
            {
                return TranscodeWithFfmpegToWav(ffmpeg, wemBytes, ct);
            }
            catch (OperationCanceledException) { throw; }
            catch (Exception ffEx)
            {
                throw new InvalidDataException($"音频解码失败（Vorbis: {vorbisErr?.Message}；FFmpeg: {ffEx.Message}）");
            }
        }

        throw new InvalidDataException($"不支持的 WEM 音频编码（{vorbisErr?.Message}）；如需解码非 Vorbis 音频请在「设置 → 媒体工具」安装 FFmpeg。");
    }

    internal static bool IsStandardPcmWav(ReadOnlySpan<byte> data)
    {
        if (data.Length < 44) return false;
        if (!data[..4].SequenceEqual("RIFF"u8) || !data.Slice(8, 4).SequenceEqual("WAVE"u8))
            return false;
        int pos = 12;
        bool hasPcmFmt = false, hasData = false;
        while (pos + 8 <= data.Length)
        {
            var tag = data.Slice(pos, 4);
            int size = BinaryPrimitives.ReadInt32LittleEndian(data.Slice(pos + 4, 4));
            if (size < 0 || pos + 8L + size > data.Length) break;
            if (tag.SequenceEqual("fmt "u8) && size >= 16)
            {
                ushort fmtTag = BinaryPrimitives.ReadUInt16LittleEndian(data.Slice(pos + 8, 2));
                if (fmtTag == 1) hasPcmFmt = true; // WAVE_FORMAT_PCM
            }
            else if (tag.SequenceEqual("data"u8) && size > 0)
            {
                hasData = true;
            }
            pos += 8 + size + (size & 1);
        }
        return hasPcmFmt && hasData;
    }

    internal static byte[] DecodeOggVorbisToPcmWav(byte[] oggBytes, CancellationToken ct = default)
    {
        using var inStream = new MemoryStream(oggBytes, writable: false);
        using var vorbis = new VorbisReader(inStream, closeOnDispose: false);
        int channels = vorbis.Channels;
        int sampleRate = vorbis.SampleRate;
        if (channels <= 0 || sampleRate <= 0)
            throw new InvalidDataException("无效的 Ogg Vorbis 声道或采样率。");

        using var pcmData = new MemoryStream();
        float[] floatBuf = new float[channels * 4096];
        byte[] byteBuf = new byte[floatBuf.Length * 2];

        int read;
        while ((read = vorbis.ReadSamples(floatBuf, 0, floatBuf.Length)) > 0)
        {
            ct.ThrowIfCancellationRequested();
            for (int i = 0; i < read; i++)
            {
                float s = Math.Clamp(floatBuf[i], -1f, 1f);
                short pcm = s >= 1f ? short.MaxValue : (short)Math.Round(s * 32767f);
                BinaryPrimitives.WriteInt16LittleEndian(byteBuf.AsSpan(i * 2, 2), pcm);
            }
            pcmData.Write(byteBuf, 0, read * 2);
        }

        byte[] rawPcm = pcmData.ToArray();
        return BuildPcm16Wav(rawPcm, channels, sampleRate);
    }

    internal static byte[] BuildPcm16Wav(ReadOnlySpan<byte> pcm16Data, int channels, int sampleRate)
    {
        int dataSize = pcm16Data.Length;
        byte[] wav = new byte[44 + dataSize];
        var span = wav.AsSpan();
        "RIFF"u8.CopyTo(span[0..4]);
        BinaryPrimitives.WriteInt32LittleEndian(span[4..8], 36 + dataSize);
        "WAVE"u8.CopyTo(span[8..12]);
        "fmt "u8.CopyTo(span[12..16]);
        BinaryPrimitives.WriteInt32LittleEndian(span[16..20], 16);
        BinaryPrimitives.WriteUInt16LittleEndian(span[20..22], 1); // PCM
        BinaryPrimitives.WriteUInt16LittleEndian(span[22..24], (ushort)channels);
        BinaryPrimitives.WriteInt32LittleEndian(span[24..28], sampleRate);
        BinaryPrimitives.WriteInt32LittleEndian(span[28..32], sampleRate * channels * 2);
        BinaryPrimitives.WriteUInt16LittleEndian(span[32..34], (ushort)(channels * 2));
        BinaryPrimitives.WriteUInt16LittleEndian(span[34..36], 16);
        "data"u8.CopyTo(span[36..40]);
        BinaryPrimitives.WriteInt32LittleEndian(span[40..44], dataSize);
        pcm16Data.CopyTo(span[44..]);
        return wav;
    }

    private static byte[] TranscodeWithFfmpegToWav(string ffmpegPath, byte[] inputBytes, CancellationToken ct)
    {
        string tmpDir = Path.Combine(Path.GetTempPath(), "ap-wem-ff-" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(tmpDir);
        try
        {
            string inFile = Path.Combine(tmpDir, "in.wem");
            string outFile = Path.Combine(tmpDir, "out.wav");
            File.WriteAllBytes(inFile, inputBytes);

            var psi = new ProcessStartInfo(ffmpegPath)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardError = true,
                RedirectStandardOutput = true
            };
            psi.ArgumentList.Add("-y");
            psi.ArgumentList.Add("-hide_banner");
            psi.ArgumentList.Add("-loglevel");
            psi.ArgumentList.Add("error");
            psi.ArgumentList.Add("-i");
            psi.ArgumentList.Add(inFile);
            psi.ArgumentList.Add("-acodec");
            psi.ArgumentList.Add("pcm_s16le");
            psi.ArgumentList.Add(outFile);

            using var proc = Process.Start(psi) ?? throw new InvalidOperationException("无法启动 ffmpeg。");
            using var reg = ct.Register(() => { try { if (!proc.HasExited) proc.Kill(true); } catch { } });
            string stderr = proc.StandardError.ReadToEnd();
            if (!proc.WaitForExit(30_000))
            {
                try { proc.Kill(true); } catch { }
                throw new TimeoutException("ffmpeg 转码超时。");
            }
            ct.ThrowIfCancellationRequested();
            if (proc.ExitCode != 0 || !File.Exists(outFile))
                throw new InvalidDataException(string.IsNullOrWhiteSpace(stderr) ? $"ffmpeg 退出码 {proc.ExitCode}" : stderr.Trim());

            return File.ReadAllBytes(outFile);
        }
        finally
        {
            try { if (Directory.Exists(tmpDir)) Directory.Delete(tmpDir, true); } catch { }
        }
    }

    // =========================================================================
    // Misc Helpers
    // =========================================================================

    private static void ConvertImageToPng(string srcPath, string dstPath)
    {
        using var fs = File.OpenRead(srcPath);
        var decoder = BitmapDecoder.Create(fs, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(decoder.Frames[0]));
        Directory.CreateDirectory(Path.GetDirectoryName(dstPath)!);
        using var outFs = File.Create(dstPath);
        encoder.Save(outFs);
    }

    private static void CopyDirectoryMerge(string sourceDir, string destDir)
    {
        Directory.CreateDirectory(destDir);
        foreach (string file in Directory.GetFiles(sourceDir))
            File.Copy(file, Path.Combine(destDir, Path.GetFileName(file)), overwrite: true);
        foreach (string sub in Directory.GetDirectories(sourceDir))
            CopyDirectoryMerge(sub, Path.Combine(destDir, Path.GetFileName(sub)));
    }

    private static string FormatCharacterAnimTarget(int heroId, int skinItemId, string actionName)
        => skinItemId > 0 ? $"CharacterAnim:{heroId}:{skinItemId}/{actionName}" : $"CharacterAnim:{heroId}/{actionName}";

    private static string RuleIdentityKey(ContentPatchEntry entry)
        => RuleIdentityKey(entry.Action, entry.Target, entry.When);

    private static string RuleIdentityKey(string action, string target, Dictionary<string, string>? when)
    {
        string baseKey = $"{action.Trim()}|{target.Trim()}";
        if (when == null || when.Count == 0) return baseKey;
        var cond = string.Join("&", when.OrderBy(kv => kv.Key, StringComparer.OrdinalIgnoreCase).Select(kv => $"{kv.Key}={kv.Value}"));
        return $"{baseKey}?{cond}";
    }
}
