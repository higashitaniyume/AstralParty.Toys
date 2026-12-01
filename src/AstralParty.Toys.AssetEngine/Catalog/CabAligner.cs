using System.Security.Cryptography;
using System.Text;
using AssetsTools.NET;
using AssetsTools.NET.Extra;
using AstralParty.Toys.AssetEngine.Bundles;
using AstralParty.Toys.AssetEngine.Engine;

namespace AstralParty.Toys.AssetEngine.Catalog;

/// <summary>
/// 结构化 CAB / Externals 对齐器（通过 AssetsTools.NET 读写 DirectoryInfos 与 Externals，
/// 不再对磁盘原文件暴力搜 ASCII 字符串，也不再修改 <c>packages\</c> 中的原始模组文件）。
/// </summary>
public sealed class CabAligner
{
    public string AlignContentBundle(
        string modBundlePath,
        IReadOnlyList<string> localReferenceCabs,
        string? sharedScriptCab,
        string alignedOutputDir,
        EngineSession session)
    {
        var modCabs = CollectExternalCabsOrdered(modBundlePath);
        if (modCabs.Count == 0)
            return modBundlePath;

        var siblingCabs = IndexSiblingCabs(Path.GetDirectoryName(modBundlePath), modBundlePath);
        var map = BuildRemap(modCabs, localReferenceCabs, sharedScriptCab, siblingCabs);
        if (map.Count == 0)
            return modBundlePath;

        return WriteAlignedBundle(modBundlePath, map, alignedOutputDir, session);
    }

    public string AlignReplacedBundle(
        string modBundlePath,
        string? officialBundlePath,
        string? sharedScriptCab,
        string alignedOutputDir,
        EngineSession session)
    {
        var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var modCabs = CollectExternalCabsOrdered(modBundlePath);
        var siblingCabs = IndexSiblingCabs(Path.GetDirectoryName(modBundlePath), modBundlePath);

        if (!string.IsNullOrEmpty(officialBundlePath) && File.Exists(officialBundlePath))
        {
            var modIdentities = CollectBundleDirectoryCabs(modBundlePath);
            var offIdentities = CollectBundleDirectoryCabs(officialBundlePath);
            int minId = Math.Min(modIdentities.Count, offIdentities.Count);
            for (int i = 0; i < minId; i++)
            {
                if (!modIdentities[i].Equals(offIdentities[i], StringComparison.OrdinalIgnoreCase))
                    map[modIdentities[i]] = offIdentities[i];
            }

            var localCabs = CollectExternalCabsOrdered(officialBundlePath);
            FillCrossServerMap(modCabs, localCabs, sharedScriptCab, siblingCabs, map);
        }
        else if (modCabs.Count > 0)
        {
            var built = BuildRemap(modCabs, Array.Empty<string>(), sharedScriptCab, siblingCabs);
            foreach (var kv in built) map[kv.Key] = kv.Value;
        }

        if (map.Count == 0)
            return modBundlePath;

        return WriteAlignedBundle(modBundlePath, map, alignedOutputDir, session);
    }

    public static List<string> CollectExternalCabsOrdered(string? bundlePath)
    {
        var result = new List<string>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (string.IsNullOrEmpty(bundlePath) || !File.Exists(bundlePath)) return result;

        var am = new AssetsManager();
        try
        {
            var bun = am.LoadBundleFile(bundlePath);
            for (int i = 0; i < bun.file.BlockAndDirInfo.DirectoryInfos.Count; i++)
            {
                if (!BundleFileScope.IsSerializedAssetsEntry(bun, i)) continue;
                var af = am.LoadAssetsFileFromBundle(bun, i);
                if (af is null) continue;
                foreach (var ext in af.file.Metadata.Externals)
                {
                    if (CatalogWorkspace.TryExtractCab(ext.PathName, out var cab) && seen.Add(cab))
                        result.Add(cab);
                }
            }
        }
        catch { }
        finally
        {
            try { am.UnloadAll(); } catch { }
        }
        return result;
    }

    public static List<string> CollectBundleDirectoryCabs(string? bundlePath)
    {
        var result = new List<string>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (string.IsNullOrEmpty(bundlePath) || !File.Exists(bundlePath)) return result;

        var am = new AssetsManager();
        try
        {
            var bun = am.LoadBundleFile(bundlePath);
            for (int i = 0; i < bun.file.BlockAndDirInfo.DirectoryInfos.Count; i++)
            {
                if (!BundleFileScope.IsSerializedAssetsEntry(bun, i)) continue;
                var dirName = bun.file.BlockAndDirInfo.DirectoryInfos[i].Name;
                if (CatalogWorkspace.TryExtractCab(dirName, out var cab) && seen.Add(cab))
                    result.Add(cab);
            }
        }
        catch { }
        finally
        {
            try { am.UnloadAll(); } catch { }
        }
        return result;
    }

    public static string? FindFirstCabInExternalsOrHeader(string bundlePath)
    {
        var externals = CollectExternalCabsOrdered(bundlePath);
        if (externals.Count > 0) return externals[0];
        var dirs = CollectBundleDirectoryCabs(bundlePath);
        return dirs.Count > 0 ? dirs[0] : null;
    }

    private static Dictionary<string, string> BuildRemap(
        List<string> modCabs,
        IReadOnlyList<string> localCabs,
        string? sharedCab,
        Dictionary<string, string> siblingCabs)
    {
        var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (modCabs.Count == 0) return map;

        if (localCabs.Count > 0)
        {
            if (localCabs.Count == modCabs.Count)
            {
                for (int i = 0; i < modCabs.Count; i++)
                {
                    if (!modCabs[i].Equals(localCabs[i], StringComparison.OrdinalIgnoreCase))
                        map[modCabs[i]] = localCabs[i];
                }
                return map;
            }

            FillCrossServerMap(modCabs, localCabs, sharedCab, siblingCabs, map);
            if (map.Count > 0) return map;
        }

        if (!string.IsNullOrEmpty(sharedCab) && !modCabs.Any(m => m.Equals(sharedCab, StringComparison.OrdinalIgnoreCase)))
        {
            var victim = modCabs.FirstOrDefault(m => !m.Equals(sharedCab, StringComparison.OrdinalIgnoreCase));
            if (!string.IsNullOrEmpty(victim))
                map[victim] = sharedCab;
        }

        return map;
    }

    private static void FillCrossServerMap(
        List<string> modCabs,
        IReadOnlyList<string> localCabs,
        string? sharedCab,
        Dictionary<string, string> siblingCabs,
        Dictionary<string, string> map)
    {
        var localSet = new HashSet<string>(localCabs, StringComparer.OrdinalIgnoreCase);
        var modSet = new HashSet<string>(modCabs, StringComparer.OrdinalIgnoreCase);

        var foreign = modCabs.Where(mc => !localSet.Contains(mc)).ToList();
        var unusedLocal = localCabs.Where(lc => !modSet.Contains(lc)).ToList();

        var unusedNonShared = new List<string>();
        bool sharedMissing = false;
        foreach (var lc in unusedLocal)
        {
            if (!string.IsNullOrEmpty(sharedCab) && lc.Equals(sharedCab, StringComparison.OrdinalIgnoreCase))
            {
                sharedMissing = true;
                continue;
            }
            unusedNonShared.Add(lc);
        }
        if (!string.IsNullOrEmpty(sharedCab) && !modSet.Contains(sharedCab))
            sharedMissing = true;

        var scriptForeign = new List<string>();
        var siblingForeign = new List<string>();
        foreach (var fc in foreign)
        {
            if (siblingCabs.ContainsKey(fc)) siblingForeign.Add(fc);
            else scriptForeign.Add(fc);
        }

        int scriptIdx = 0;
        if (sharedMissing && !string.IsNullOrEmpty(sharedCab) && scriptForeign.Count > 0)
        {
            map[scriptForeign[0]] = sharedCab;
            scriptIdx = 1;
        }

        int nonSharedIdx = 0;
        for (; scriptIdx < scriptForeign.Count && nonSharedIdx < unusedNonShared.Count; scriptIdx++)
            map[scriptForeign[scriptIdx]] = unusedNonShared[nonSharedIdx++];

        foreach (var sf in siblingForeign)
        {
            if (nonSharedIdx >= unusedNonShared.Count) break;
            map[sf] = unusedNonShared[nonSharedIdx++];
        }
    }

    private static Dictionary<string, string> IndexSiblingCabs(string? modDir, string excludeFile)
    {
        var result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (string.IsNullOrEmpty(modDir) || !Directory.Exists(modDir)) return result;

        foreach (var file in Directory.EnumerateFiles(modDir, "*", SearchOption.TopDirectoryOnly))
        {
            if (file.Equals(excludeFile, StringComparison.OrdinalIgnoreCase)) continue;
            var name = Path.GetFileName(file);
            if (!name.EndsWith(".bundle", StringComparison.OrdinalIgnoreCase) && !name.Equals("__data", StringComparison.OrdinalIgnoreCase))
                continue;

            foreach (var cab in CollectBundleDirectoryCabs(file))
            {
                if (!result.ContainsKey(cab))
                    result[cab] = file;
            }
        }
        return result;
    }

    private static string WriteAlignedBundle(
        string sourceBundlePath,
        Dictionary<string, string> map,
        string alignedOutputDir,
        EngineSession session)
    {
        Directory.CreateDirectory(alignedOutputDir);
        string srcHash;
        using (var fs = File.OpenRead(sourceBundlePath))
            srcHash = Convert.ToHexString(SHA256.HashData(fs))[..12].ToLowerInvariant();

        var mapSig = string.Join(";", map.OrderBy(k => k.Key, StringComparer.OrdinalIgnoreCase).Select(k => $"{k.Key}>{k.Value}"));
        var mapHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(mapSig)))[..8].ToLowerInvariant();
        var stem = Path.GetFileNameWithoutExtension(sourceBundlePath);
        var outPath = Path.Combine(alignedOutputDir, $"{stem}.{srcHash}.{mapHash}.bundle");
        if (File.Exists(outPath)) return outPath;

        var am = new AssetsManager();
        var streams = new List<MemoryStream>();
        try
        {
            var bun = am.LoadBundleFile(sourceBundlePath);
            var changed = false;

            for (int i = 0; i < bun.file.BlockAndDirInfo.DirectoryInfos.Count; i++)
            {
                var dirInfo = bun.file.BlockAndDirInfo.DirectoryInfos[i];
                if (!string.IsNullOrEmpty(dirInfo.Name))
                {
                    var replacedDir = ReplaceCabs(dirInfo.Name, map);
                    if (!string.Equals(replacedDir, dirInfo.Name, StringComparison.Ordinal))
                    {
                        dirInfo.Name = replacedDir;
                        changed = true;
                    }
                }

                if (!BundleFileScope.IsSerializedAssetsEntry(bun, i)) continue;
                var af = am.LoadAssetsFileFromBundle(bun, i);
                if (af is null) continue;

                var afChanged = false;
                foreach (var ext in af.file.Metadata.Externals)
                {
                    if (string.IsNullOrEmpty(ext.PathName)) continue;
                    var next = ReplaceCabs(ext.PathName, map);
                    if (!string.Equals(next, ext.PathName, StringComparison.Ordinal))
                    {
                        ext.PathName = next;
                        afChanged = true;
                        changed = true;
                    }
                }

                if (afChanged)
                {
                    var ms = new MemoryStream();
                    streams.Add(ms);
                    var writer = new AssetsFileWriter(ms);
                    af.file.Write(writer);
                    ms.Position = 0;
                    dirInfo.Replacer = new ContentReplacerFromStream(ms);
                }
            }

            if (!changed)
                return sourceBundlePath;

            var uncompressedTmp = outPath + ".uncompressed.tmp";
            using (var tmpWrite = File.Create(uncompressedTmp))
            {
                bun.file.Write(new AssetsFileWriter(tmpWrite));
            }

            var outTmp = outPath + ".tmp";
            using (var unpackedFs = File.OpenRead(uncompressedTmp))
            {
                var packBun = new AssetBundleFile();
                packBun.Read(new AssetsFileReader(unpackedFs));
                using (var packOut = File.Create(outTmp))
                {
                    packBun.Pack(new AssetsFileWriter(packOut), AssetBundleCompressionType.LZ4, false);
                }
                packBun.Close();
            }
            try { File.Delete(uncompressedTmp); } catch { }
            File.Move(outTmp, outPath, overwrite: true);
            session.AddDiagnostic(
                DiagnosticSeverity.Info,
                $"已对齐 CAB 依赖：{Path.GetFileName(sourceBundlePath)} -> {Path.GetFileName(outPath)}",
                code: "CAB_ALIGNED",
                sourceFile: sourceBundlePath);
            return outPath;
        }
        finally
        {
            foreach (var ms in streams) ms.Dispose();
            try { am.UnloadAll(); } catch { }
        }
    }

    private static string ReplaceCabs(string text, Dictionary<string, string> map)
    {
        var current = text;
        foreach (var kv in map)
        {
            if (current.Contains(kv.Key, StringComparison.OrdinalIgnoreCase))
                current = current.Replace(kv.Key, kv.Value, StringComparison.OrdinalIgnoreCase);
        }
        return current;
    }
}
