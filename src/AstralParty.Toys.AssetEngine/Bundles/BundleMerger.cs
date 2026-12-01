using AssetsTools.NET;
using AssetsTools.NET.Extra;
using AstralParty.Toys.AssetEngine.Engine;

namespace AstralParty.Toys.AssetEngine.Bundles;

/// <summary>
/// 将多个指向同一官方 Bundle 的 mod Bundle 与资产级 Patcher 合并为单个优化 Bundle：
/// <list type="bullet">
/// <item>按 <c>Container / PathId / m_Name + TypeId</c> 精准匹配原有资产</item>
/// <item>支持 Wwise SoundBank 事件级合并</item>
/// <item>支持 MonoBehaviour TypeTree 校对与增量添加新资产</item>
/// <item>自动拼接 <c>.resS</c> 资源流并重算所有 <c>m_StreamData</c> 偏移</item>
/// <item>严格作用域释放资源并压缩为 LZ4，杜绝文件占用与垃圾残留</item>
/// </list>
/// </summary>
public sealed class BundleMerger
{
    public delegate void PostPatchCallback(
        AssetsManager manager,
        BundleFileInstance bundle,
        AssetsFileInstance[] assets,
        Dictionary<long, string>[] patchedOwners);

    public sealed record MergeOutcome(
        bool Success,
        string OutputPath,
        IReadOnlyList<MergeConflictRecord> Conflicts,
        int PatchedAssetCount);

    private sealed class PatchEntry
    {
        public int FileIndex { get; init; }
        public long PathId { get; init; }
        public byte[]? Data { get; init; }
        public int? TypeId { get; init; }
        public ushort? ScriptIndex { get; init; }
    }

    private sealed class ResSAccumulator
    {
        public required string ArchivePath { get; init; }
        public List<byte[]> Chunks { get; } = new();
        public long TotalLength { get; set; }

        public byte[] BuildCombined()
        {
            var result = new byte[TotalLength];
            int offset = 0;
            foreach (var chunk in Chunks)
            {
                Buffer.BlockCopy(chunk, 0, result, offset, chunk.Length);
                offset += chunk.Length;
            }
            return result;
        }
    }

    public MergeOutcome Merge(
        string officialBundlePath,
        IReadOnlyList<string> modBundlePaths,
        string outputBundlePath,
        EngineSession session,
        Func<AssetFileInfo, AssetTypeValueField, AssetTypeValueField, bool>? specialAssetMerger = null,
        PostPatchCallback? postPatch = null)
    {
        if (!File.Exists(officialBundlePath))
            throw new FileNotFoundException("找不到官方基础 Bundle。", officialBundlePath);

        Directory.CreateDirectory(Path.GetDirectoryName(outputBundlePath)!);
        var conflicts = new List<MergeConflictRecord>();
        int patchedCount = 0;

        var preloadPath = Path.Combine(session.WorkDirectory, $"merge-preload-{Guid.NewGuid():N}.tmp");
        var uncompressedPath = Path.Combine(session.WorkDirectory, $"merge-raw-{Guid.NewGuid():N}.tmp");
        Directory.CreateDirectory(session.WorkDirectory);

        try
        {
            ResSAccumulator? resS = null;
            var patches = new List<List<PatchEntry>>();

            using (var baseScope = BundleFileScope.Open(officialBundlePath, session.WorkDirectory))
            {
                var manager = baseScope.Manager;
                var bundle = baseScope.Bundle;
                var dirNames = bundle.file.GetAllFileNames();
                if (dirNames.Count == 0)
                    return new MergeOutcome(false, "", conflicts, 0);

                var assets = new AssetsFileInstance[dirNames.Count];
                var patchedOwners = new Dictionary<long, string>[dirNames.Count];
                for (int i = 0; i < dirNames.Count; i++)
                {
                    patchedOwners[i] = new Dictionary<long, string>();
                    if (BundleFileScope.IsSerializedAssetsEntry(bundle, i))
                        assets[i] = manager.LoadAssetsFileFromBundle(bundle, i);
                }

                for (int i = 1; i < dirNames.Count; i++)
                {
                    if (BundleFileScope.IsSerializedAssetsEntry(bundle, i)) continue;
                    bundle.file.GetFileRange(i, out long iStart, out long iLen);
                    bundle.file.DataReader.Position = iStart;
                    var originalChunk = bundle.file.DataReader.ReadBytes((int)iLen);
                    resS = new ResSAccumulator { ArchivePath = $"archive:/{dirNames[0]}/{dirNames[i]}" };
                    resS.Chunks.Add(originalChunk);
                    resS.TotalLength = iLen;
                    break;
                }

                foreach (var modPath in modBundlePaths)
                {
                    session.Checkpoint(modPath);
                    var modPatches = ExtractPatchEntries(
                        manager,
                        assets,
                        modPath,
                        patchedOwners,
                        resS,
                        conflicts,
                        session,
                        specialAssetMerger);

                    if (modPatches is null)
                    {
                        conflicts.Add(new MergeConflictRecord(Path.GetFileName(modPath), modPath, ""));
                        return new MergeOutcome(false, "", conflicts, 0);
                    }

                    patches.Add(modPatches);
                    patchedCount += modPatches.Count;
                    MergeContainers(manager, bundle, assets, modPath, session.WorkDirectory);
                }

                postPatch?.Invoke(manager, bundle, assets, patchedOwners);

                foreach (var pl in patches)
                {
                    foreach (var entry in pl)
                    {
                        if (entry.Data is null) continue;
                        var af = assets[entry.FileIndex].file;
                        if (entry.TypeId is null)
                        {
                            var info = af.GetAssetInfo(entry.PathId);
                            if (info is not null)
                                info.Replacer = new ContentReplacerFromBuffer(entry.Data);
                        }
                        else
                        {
                            var created = AssetFileInfo.Create(af, entry.PathId, entry.TypeId.Value, entry.ScriptIndex ?? 0);
                            if (created is not null)
                            {
                                created.Replacer = new ContentReplacerFromBuffer(entry.Data);
                                af.Metadata.AddAssetInfo(created);
                            }
                        }
                    }
                }

                var memStreams = new List<MemoryStream>();
                try
                {
                    for (int i = 0; i < assets.Length; i++)
                    {
                        if (assets[i] is null) continue;
                        var ms = new MemoryStream();
                        memStreams.Add(ms);
                        assets[i].file.Write(new AssetsFileWriter(ms));
                        ms.Position = 0;
                        bundle.file.BlockAndDirInfo.DirectoryInfos[i].Replacer = new ContentReplacerFromStream(ms);
                    }

                    using var fsw = File.Create(preloadPath);
                    bundle.file.Write(new AssetsFileWriter(fsw));
                }
                finally
                {
                    foreach (var ms in memStreams) ms.Dispose();
                }
            }

            if (resS is not null && resS.Chunks.Count > 1)
            {
                RelocateStreamData(preloadPath, uncompressedPath, resS, patches, session);
            }
            else
            {
                File.Move(preloadPath, uncompressedPath, overwrite: true);
            }

            var outTmp = outputBundlePath + ".tmp";
            using (var fsr = File.OpenRead(uncompressedPath))
            {
                var packBundle = new AssetBundleFile();
                packBundle.Read(new AssetsFileReader(fsr));
                using (var fsw = File.Create(outTmp))
                {
                    packBundle.Pack(new AssetsFileWriter(fsw), AssetBundleCompressionType.LZ4, false);
                }
                packBundle.Close();
            }
            File.Move(outTmp, outputBundlePath, overwrite: true);

            return new MergeOutcome(true, outputBundlePath, conflicts, patchedCount);
        }
        finally
        {
            try { if (File.Exists(preloadPath)) File.Delete(preloadPath); } catch { }
            try { if (File.Exists(uncompressedPath)) File.Delete(uncompressedPath); } catch { }
        }
    }

    private static List<PatchEntry>? ExtractPatchEntries(
        AssetsManager baseManager,
        AssetsFileInstance[] baseAssets,
        string modBundlePath,
        Dictionary<long, string>[] patchedOwners,
        ResSAccumulator? resS,
        List<MergeConflictRecord> conflicts,
        EngineSession session,
        Func<AssetFileInfo, AssetTypeValueField, AssetTypeValueField, bool>? specialAssetMerger)
    {
        var entries = new List<PatchEntry>();
        using var modScope = BundleFileScope.Open(modBundlePath, session.WorkDirectory);
        var modMgr = modScope.Manager;
        var modBun = modScope.Bundle;

        bool foundResS = false;
        for (int i = 0; i < modBun.file.BlockAndDirInfo.DirectoryInfos.Count; i++)
        {
            if (BundleFileScope.IsSerializedAssetsEntry(modBun, i)) continue;
            if (resS is null || foundResS) return null;
            modBun.file.GetFileRange(i, out long start, out long len);
            modBun.file.DataReader.Position = start;
            var bytes = modBun.file.DataReader.ReadBytes((int)len);
            resS.Chunks.Add(bytes);
            resS.TotalLength += len;
            foundResS = true;
        }
        if (!foundResS && resS is not null)
            resS.Chunks.Add(Array.Empty<byte>());

        for (int i = 0; i < modBun.file.BlockAndDirInfo.DirectoryInfos.Count; i++)
        {
            if (!BundleFileScope.IsSerializedAssetsEntry(modBun, i)) continue;
            var modAf = modMgr.LoadAssetsFileFromBundle(modBun, i);
            if (modAf is null) continue;

            var modContainers = ReadContainers(modMgr, modAf);
            for (int ai = 0; ai < baseAssets.Length; ai++)
            {
                var baseAf = baseAssets[ai];
                if (baseAf is null) continue;
                var baseContainers = ReadContainers(baseManager, baseAf);
                bool sameUnityVersion = string.Equals(
                    modAf.file.Metadata.UnityVersion,
                    baseAf.file.Metadata.UnityVersion,
                    StringComparison.OrdinalIgnoreCase);

                // 预构建 base 侧按 (Name, TypeId) 的索引，供跨版本 Container/PathId 变化时唯一名称回退匹配
                var baseInfoCache = new List<(AssetFileInfo Info, AssetTypeValueField Field, string Name)>();
                var baseNameTypeCounts = new Dictionary<(string Name, int TypeId), int>();
                foreach (var bi in baseAf.file.AssetInfos)
                {
                    if (bi.TypeId == (int)AssetClassID.AssetBundle) continue;
                    var bf = baseManager.GetBaseField(baseAf, bi);
                    var bnf = bf?["m_Name"];
                    if (bf is null || bnf is null || bnf.IsDummy) continue;
                    var bName = bnf.AsString ?? "";
                    baseInfoCache.Add((bi, bf, bName));
                    var key = (bName, bi.TypeId);
                    baseNameTypeCounts[key] = baseNameTypeCounts.TryGetValue(key, out var c) ? c + 1 : 1;
                }

                var modNameTypeCounts = new Dictionary<(string Name, int TypeId), int>();
                foreach (var mi in modAf.file.AssetInfos)
                {
                    if (mi.TypeId == (int)AssetClassID.AssetBundle) continue;
                    var mf = modMgr.GetBaseField(modAf, mi);
                    var mnf = mf?["m_Name"];
                    if (mf is null || mnf is null || mnf.IsDummy) continue;
                    var key = (mnf.AsString ?? "", mi.TypeId);
                    modNameTypeCounts[key] = modNameTypeCounts.TryGetValue(key, out var c) ? c + 1 : 1;
                }

                foreach (var modInfo in modAf.file.AssetInfos)
                {
                    if (modInfo.TypeId == (int)AssetClassID.AssetBundle) continue;
                    var modField = modMgr.GetBaseField(modAf, modInfo);
                    var modNameField = modField?["m_Name"];
                    if (modField is null || modNameField is null || modNameField.IsDummy) continue;
                    var modAssetName = modNameField.AsString ?? "";

                    // Pass 1: Container 路径或 PathId 一致 + 同名
                    (AssetFileInfo Info, AssetTypeValueField Field, string Name)? matchedBase = null;
                    foreach (var cand in baseInfoCache)
                    {
                        if ((!modContainers.TryGetValue(modInfo.PathId, out var mc)
                             || !baseContainers.TryGetValue(cand.Info.PathId, out var bc)
                             || !string.Equals(mc, bc, StringComparison.OrdinalIgnoreCase))
                            && modInfo.PathId != cand.Info.PathId)
                        {
                            continue;
                        }

                        if (!string.Equals(modAssetName, cand.Name, StringComparison.Ordinal))
                            continue;

                        if (modInfo.TypeId != cand.Info.TypeId)
                        {
                            session.AddDiagnostic(
                                DiagnosticSeverity.Warning,
                                $"资产类型不匹配：{modAssetName} ({modInfo.TypeId}/{cand.Info.TypeId})",
                                code: "MERGE_TYPE_MISMATCH",
                                sourceFile: modBundlePath,
                                target: modAssetName);
                            continue;
                        }

                        matchedBase = cand;
                        break;
                    }

                    // Pass 2: 跨版本导致 Container 与 PathId 都变化时，若双方同 (Name, TypeId) 唯一则回退匹配
                    if (matchedBase is null && modAssetName.Length > 0)
                    {
                        var ntKey = (modAssetName, modInfo.TypeId);
                        if (modNameTypeCounts.GetValueOrDefault(ntKey) == 1
                            && baseNameTypeCounts.GetValueOrDefault(ntKey) == 1)
                        {
                            matchedBase = baseInfoCache.First(c => c.Info.TypeId == modInfo.TypeId
                                && string.Equals(c.Name, modAssetName, StringComparison.Ordinal));
                        }
                    }

                    bool needCreate = true;
                    if (matchedBase is { } target)
                    {
                        var baseInfo = target.Info;
                        var baseField = target.Field;
                        if (!AreFieldsEqual(modField, baseField))
                        {
                            if (patchedOwners[ai].TryGetValue(baseInfo.PathId, out var prevOwner))
                            {
                                conflicts.Add(new MergeConflictRecord(modAssetName, modBundlePath, prevOwner));
                                needCreate = false;
                                continue;
                            }

                            if (specialAssetMerger is not null && specialAssetMerger(modInfo, modField, baseField))
                            {
                                baseInfo.SetNewData(baseField);
                                entries.Add(new PatchEntry { FileIndex = ai, PathId = baseInfo.PathId });
                                patchedOwners[ai][baseInfo.PathId] = modBundlePath;
                                needCreate = false;
                                continue;
                            }

                            // MonoBehaviour 或跨 Unity 版本 / TypeTree 差异：按字段名迁移到目标 TypeTree，避免原生字节错位
                            if (modInfo.TypeId == (int)AssetClassID.MonoBehaviour
                                || !sameUnityVersion
                                || !IsTypeTreeMatch(modInfo, modAf.file, baseInfo, baseAf.file))
                            {
                                CopyFieldValues(modField, baseField);
                                baseInfo.SetNewData(baseField);
                                entries.Add(new PatchEntry { FileIndex = ai, PathId = baseInfo.PathId });
                            }
                            else
                            {
                                entries.Add(ReadRawEntry(modInfo, modAf.file, ai, baseInfo.PathId, null, null));
                            }
                            patchedOwners[ai][baseInfo.PathId] = modBundlePath;
                        }

                        needCreate = false;
                    }

                    if (needCreate)
                    {
                        if (patchedOwners[ai].TryGetValue(modInfo.PathId, out var prevOwner))
                        {
                            conflicts.Add(new MergeConflictRecord(modAssetName, modBundlePath, prevOwner));
                            continue;
                        }

                        var existing = baseAf.file.GetAssetInfo(modInfo.PathId);
                        if (existing is null)
                        {
                            var matchedTt = GetMatchedTypeTree(modInfo, modAf.file, baseAf.file);
                            if (matchedTt is not null)
                            {
                                entries.Add(ReadRawEntry(modInfo, modAf.file, ai, modInfo.PathId, modInfo.TypeId, matchedTt.ScriptTypeIndex));
                                patchedOwners[ai][modInfo.PathId] = modBundlePath;
                            }
                            else
                            {
                                session.AddDiagnostic(
                                    DiagnosticSeverity.Warning,
                                    $"目标 Bundle 缺少对应 TypeTree，已跳过新增资产：{modAssetName}",
                                    code: "MERGE_MISSING_TYPETREE",
                                    sourceFile: modBundlePath,
                                    target: modAssetName);
                            }
                        }
                        else if (existing.TypeId == modInfo.TypeId)
                        {
                            entries.Add(ReadRawEntry(modInfo, modAf.file, ai, modInfo.PathId, null, null));
                            patchedOwners[ai][modInfo.PathId] = modBundlePath;
                        }
                        else
                        {
                            conflicts.Add(new MergeConflictRecord(modAssetName, modBundlePath, $"PathId {modInfo.PathId}"));
                        }
                    }
                }
            }
        }

        return entries;
    }

    private static void MergeContainers(
        AssetsManager baseManager,
        BundleFileInstance baseBundle,
        AssetsFileInstance[] baseAssets,
        string modBundlePath,
        string workDir)
    {
        using var patchScope = BundleFileScope.Open(modBundlePath, workDir);
        var patchMgr = patchScope.Manager;
        var patchBun = patchScope.Bundle;

        for (int pi = 0; pi < patchBun.file.BlockAndDirInfo.DirectoryInfos.Count; pi++)
        {
            if (!BundleFileScope.IsSerializedAssetsEntry(patchBun, pi)) continue;
            var patchAf = patchMgr.LoadAssetsFileFromBundle(patchBun, pi);
            if (patchAf is null) continue;

            var patchAbInfo = patchAf.file.GetAssetsOfType(AssetClassID.AssetBundle).FirstOrDefault();
            if (patchAbInfo is null) continue;

            var patchAbField = patchMgr.GetBaseField(patchAf, patchAbInfo);
            var patchContArr = patchAbField?["m_Container.Array"];
            var patchPreloadArr = patchAbField?["m_PreloadTable.Array"];
            if (patchContArr is null || patchContArr.IsDummy || patchPreloadArr is null || patchPreloadArr.IsDummy)
                continue;

            var patchNames = patchContArr.Children
                .Select(c => c["first"].AsString ?? "")
                .Where(n => n.Length > 0)
                .ToHashSet(StringComparer.OrdinalIgnoreCase);

            for (int ai = 0; ai < baseAssets.Length; ai++)
            {
                var baseAf = baseAssets[ai];
                if (baseAf is null) continue;
                var baseAbInfo = baseAf.file.GetAssetsOfType(AssetClassID.AssetBundle).FirstOrDefault();
                if (baseAbInfo is null) continue;

                var baseAbField = baseManager.GetBaseField(baseAf, baseAbInfo);
                var baseContainers = baseAbField["m_Container.Array"].Children;
                if (!baseContainers.Any(c => patchNames.Contains(c["first"].AsString ?? "")))
                    continue;

                var existingNames = baseContainers.Select(c => c["first"].AsString ?? "").ToHashSet(StringComparer.OrdinalIgnoreCase);
                var basePreload = baseAbField["m_PreloadTable.Array"].Children;
                var existingPreloadIds = basePreload.Select(p => p["m_PathID"].AsLong).ToHashSet();

                bool modified = false;
                foreach (var pc in patchContArr.Children)
                {
                    var name = pc["first"].AsString ?? "";
                    if (name.Length == 0 || existingNames.Contains(name)) continue;
                    var item = ValueBuilder.DefaultValueFieldFromTemplate(pc.TemplateField);
                    item["first"].AsString = name;
                    item["second"]["asset"]["m_PathID"].AsLong = pc["second"]["asset"]["m_PathID"].AsLong;
                    baseContainers.Add(item);
                    modified = true;
                }

                foreach (var pp in patchPreloadArr.Children)
                {
                    var pid = pp["m_PathID"].AsLong;
                    if (existingPreloadIds.Contains(pid)) continue;
                    var item = ValueBuilder.DefaultValueFieldFromTemplate(pp.TemplateField);
                    item["m_PathID"].AsLong = pid;
                    basePreload.Add(item);
                    modified = true;
                }

                if (modified)
                {
                    baseAbInfo.SetNewData(baseAbField);
                    baseBundle.file.BlockAndDirInfo.DirectoryInfos[ai].SetNewData(baseAf.file);
                }
                break;
            }
        }
    }

    private static void RelocateStreamData(
        string preloadPath,
        string uncompressedOutPath,
        ResSAccumulator resS,
        List<List<PatchEntry>> patches,
        EngineSession session)
    {
        var am = new AssetsManager();
        try
        {
            using var fsr = File.OpenRead(preloadPath);
            var bundle = am.LoadBundleFile(fsr);

            ulong offset = (ulong)resS.Chunks[0].Length;
            for (int i = 0; i < patches.Count; i++)
            {
                var chunkIdx = i + 1;
                foreach (var entry in patches[i])
                {
                    var af = am.LoadAssetsFileFromBundle(bundle, entry.FileIndex);
                    var info = af?.file.GetAssetInfo(entry.PathId);
                    if (af is null || info is null) continue;

                    try
                    {
                        var field = am.GetBaseField(af, info);
                        var stream = field?["m_StreamData"];
                        if (stream is null || stream.IsDummy || stream["size"].AsULong == 0) continue;

                        stream["path"].AsString = resS.ArchivePath;
                        stream["offset"].AsULong += offset;
                        info.SetNewData(field);
                        bundle.file.BlockAndDirInfo.DirectoryInfos[entry.FileIndex].SetNewData(af.file);
                    }
                    catch (Exception ex)
                    {
                        session.AddDiagnostic(
                            DiagnosticSeverity.Warning,
                            $"重定位 Streaming 数据失败 (PathId={entry.PathId})：{ex.Message}",
                            code: "RESS_RELOCATE_WARN");
                    }
                }

                if (chunkIdx < resS.Chunks.Count)
                    offset += (ulong)resS.Chunks[chunkIdx].Length;
            }

            var names = bundle.file.GetAllFileNames();
            for (int i = 0; i < names.Count; i++)
            {
                if (BundleFileScope.IsSerializedAssetsEntry(bundle, i)) continue;
                bundle.file.BlockAndDirInfo.DirectoryInfos[i].SetNewData(resS.BuildCombined());
                break;
            }

            using var fsw = File.Create(uncompressedOutPath);
            bundle.file.Write(new AssetsFileWriter(fsw));
        }
        finally
        {
            try { am.UnloadAll(); } catch { }
        }
    }

    private static PatchEntry ReadRawEntry(AssetFileInfo info, AssetsFile af, int fileIndex, long pathId, int? typeId, ushort? scriptIndex)
    {
        af.Reader.Position = info.GetAbsoluteByteOffset(af);
        var bytes = af.Reader.ReadBytes((int)info.ByteSize);
        return new PatchEntry
        {
            FileIndex = fileIndex,
            PathId = pathId,
            Data = bytes,
            TypeId = typeId,
            ScriptIndex = scriptIndex
        };
    }

    private static Dictionary<long, string> ReadContainers(AssetsManager am, AssetsFileInstance af)
    {
        var dic = new Dictionary<long, string>();
        foreach (var ab in af.file.GetAssetsOfType(AssetClassID.AssetBundle))
        {
            var field = am.GetBaseField(af, ab);
            if (field is null) continue;
            var arr = field["m_Container.Array"];
            if (arr.IsDummy) continue;
            foreach (var c in arr.Children)
                dic[c["second"]["asset"]["m_PathID"].AsLong] = c["first"].AsString ?? "";
        }
        return dic;
    }

    private static bool HashEquals(Hash128 left, Hash128 right) =>
        left.data is { Length: 16 } && right.data is { Length: 16 } && left.Equals(right);

    private static bool IsTypeTreeMatch(AssetFileInfo a, AssetsFile afA, AssetFileInfo b, AssetsFile afB)
    {
        var ttA = afA.Metadata.FindTypeTreeTypeByScriptIndex(a.GetScriptIndex(afA));
        var ttB = afB.Metadata.FindTypeTreeTypeByScriptIndex(b.GetScriptIndex(afB));
        return ttA is not null && ttB is not null && HashEquals(ttA.TypeHash, ttB.TypeHash);
    }

    private static TypeTreeType? GetMatchedTypeTree(AssetFileInfo info, AssetsFile src, AssetsFile target)
    {
        var typeId = info.GetTypeId(src);
        var candidates = target.Metadata.TypeTreeTypes.Where(t => t.TypeId == typeId).ToList();
        if (candidates.Count == 0) return null;
        if (typeId != (int)AssetClassID.MonoBehaviour) return candidates[0];

        var srcTt = src.Metadata.FindTypeTreeTypeByScriptIndex(info.GetScriptIndex(src));
        if (srcTt is null) return null;

        return candidates.FirstOrDefault(t => HashEquals(t.ScriptIdHash, srcTt.ScriptIdHash))
            ?? candidates.FirstOrDefault(t => HashEquals(t.TypeHash, srcTt.TypeHash));
    }

    private static bool AreFieldsEqual(AssetTypeValueField a, AssetTypeValueField b)
    {
        if (a.TypeName != b.TypeName) return false;
        if (a.Children.Count != b.Children.Count) return false;

        if (a.Value is not null && b.Value is not null)
        {
            if (a.Value.ValueType != b.Value.ValueType) return false;
            if (a.Value.ValueType == AssetValueType.ByteArray)
            {
                var ba = a.AsByteArray;
                var bb = b.AsByteArray;
                if (ba is null && bb is null) return true;
                if (ba is null || bb is null || !ba.AsSpan().SequenceEqual(bb)) return false;
            }
            else if (a.Value.AsObject?.ToString() != b.Value.AsObject?.ToString())
            {
                return false;
            }
        }

        for (int i = 0; i < a.Children.Count; i++)
        {
            if (!AreFieldsEqual(a.Children[i], b.Children[i]))
                return false;
        }
        return true;
    }

    private static void CopyFieldValues(AssetTypeValueField src, AssetTypeValueField dst)
    {
        if (src.IsDummy || dst.IsDummy) return;
        if (src.Value is not null && dst.Value is not null && src.Value.ValueType == dst.Value.ValueType)
        {
            if (src.Value.ValueType == AssetValueType.ByteArray)
                dst.AsByteArray = src.AsByteArray;
            else
                dst.Value.AsObject = src.Value.AsObject;
        }

        for (int i = 0; i < src.Children.Count; i++)
        {
            var srcChild = src.Children[i];
            var dstChild = dst[srcChild.FieldName];
            if (!dstChild.IsDummy)
                CopyFieldValues(srcChild, dstChild);
        }
    }
}
