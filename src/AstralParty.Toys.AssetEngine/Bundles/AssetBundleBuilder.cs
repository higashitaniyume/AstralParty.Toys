using System.Security.Cryptography;
using AssetsTools.NET;
using AssetsTools.NET.Extra;
using AstralParty.Toys.AssetEngine.Catalog;
using AstralParty.Toys.AssetEngine.Engine;

namespace AstralParty.Toys.AssetEngine.Bundles;

/// <summary>
/// 纯托管构建单资产 AssetBundle（支持 Texture2D 图片与 TextAsset 文本）。
/// 彻底摆脱 RML 的 <c>PVRTexLib.dll</c>、<c>System.Drawing.Common</c> 与硬编码 <c>ref.bundle</c> 模板：
/// 直接从当前游戏官方 Bundle 借用版本匹配的 Unity TypeTree 骨架来生成。
/// </summary>
public sealed class AssetBundleBuilder
{
    private readonly IReadOnlyList<OfficialBundleEntry> _officialBundles;
    private readonly CatalogIndexer? _indexer;
    private readonly string? _fallbackTemplateBundle;

    public AssetBundleBuilder(
        IReadOnlyList<OfficialBundleEntry> officialBundles,
        CatalogIndexer? indexer = null,
        string? fallbackTemplateBundle = null)
    {
        _officialBundles = officialBundles;
        _indexer = indexer;
        _fallbackTemplateBundle = fallbackTemplateBundle;
    }

    public string BuildTextBundle(string textFilePath, string? assetNameOverride, string outputDir, EngineSession session)
    {
        var assetName = string.IsNullOrWhiteSpace(assetNameOverride)
            ? Path.GetFileNameWithoutExtension(textFilePath)
            : assetNameOverride.Trim();
        var content = File.ReadAllBytes(textFilePath);
        return BuildTextBundleFromBytes(assetName, content, outputDir, session);
    }

    public string BuildTextBundleFromBytes(string assetName, byte[] scriptBytes, string outputDir, EngineSession session)
    {
        Directory.CreateDirectory(outputDir);
        var hash = Convert.ToHexString(SHA256.HashData(scriptBytes))[..12].ToLowerInvariant();
        var safeName = SanitizeFileName(assetName);
        var outPath = Path.Combine(outputDir, $"{safeName}.{hash}.text.bundle");
        if (File.Exists(outPath)) return outPath;

        var templatePath = FindTemplateBundleContaining(AssetClassID.TextAsset)
            ?? throw new InvalidOperationException("未能从游戏目录找到包含 TextAsset TypeTree 的官方 Bundle 模板。");

        var pid = session.NextSyntheticPathId();
        var bundleName = $"{safeName}.bundle";
        BuildSingleAssetBundle(
            templatePath,
            AssetClassID.TextAsset,
            bundleName,
            pid,
            session.WorkDirectory,
            outPath,
            field =>
            {
                field["m_Name"].AsString = assetName;
                field["m_Script"].AsByteArray = scriptBytes;
            });

        return outPath;
    }

    public string BuildImageBundle(string imageFilePath, string? assetNameOverride, string outputDir, EngineSession session)
    {
        if (session.ImageDecoder is null)
            throw new InvalidOperationException("当前引擎会话未配置 IImageDecoder，无法将图片打包为 Texture2D Bundle。");

        var assetName = string.IsNullOrWhiteSpace(assetNameOverride)
            ? Path.GetFileNameWithoutExtension(imageFilePath)
            : assetNameOverride.Trim();

        Directory.CreateDirectory(outputDir);
        string srcHash;
        using (var fs = File.OpenRead(imageFilePath))
            srcHash = Convert.ToHexString(SHA256.HashData(fs))[..12].ToLowerInvariant();

        var safeName = SanitizeFileName(assetName);
        var outPath = Path.Combine(outputDir, $"{safeName}.{srcHash}.img.bundle");
        if (File.Exists(outPath)) return outPath;

        var decoded = session.ImageDecoder.DecodeRgba32(imageFilePath);
        var flipped = FlipVerticalRgba32(decoded.Width, decoded.Height, decoded.RgbaPixels);

        var templatePath = FindTemplateBundleContaining(AssetClassID.Texture2D)
            ?? throw new InvalidOperationException("未能从游戏目录找到包含 Texture2D TypeTree 的官方 Bundle 模板。");

        var pid = session.NextSyntheticPathId();
        var bundleName = $"{safeName}.bundle";
        BuildSingleAssetBundle(
            templatePath,
            AssetClassID.Texture2D,
            bundleName,
            pid,
            session.WorkDirectory,
            outPath,
            field =>
            {
                field["m_Name"].AsString = assetName;
                var streamData = field["m_StreamData"];
                if (!streamData.IsDummy)
                {
                    streamData["offset"].AsInt = 0;
                    streamData["size"].AsInt = 0;
                    streamData["path"].AsString = "";
                }

                field["m_Width"].AsInt = decoded.Width;
                field["m_Height"].AsInt = decoded.Height;
                // Unity TextureFormat.RGBA32 = 4（纯托管无损，无需 PVRTexLib 转码）
                field["m_TextureFormat"].AsInt = 4;
                field["m_TextureDimension"].AsInt = 2;
                field["m_ImageCount"].AsInt = 1;
                field["m_MipCount"].AsInt = 1;
                field["m_ForcedFallbackFormat"].AsInt = 4;
                field["m_ColorSpace"].AsInt = 1;
                field["m_CompleteImageSize"].AsInt = flipped.Length;

                var settings = field["m_TextureSettings"];
                if (!settings.IsDummy)
                {
                    settings["m_FilterMode"].AsInt = 1;
                    settings["m_Aniso"].AsInt = 1;
                    settings["m_WrapU"].AsInt = 1;
                    settings["m_WrapV"].AsInt = 1;
                    settings["m_WrapW"].AsInt = 1;
                }

                var imageData = field["image data"];
                imageData.Value.ValueType = AssetValueType.ByteArray;
                imageData.TemplateField.ValueType = AssetValueType.ByteArray;
                imageData.AsByteArray = flipped;
            });

        return outPath;
    }

    private string? FindTemplateBundleContaining(AssetClassID classId)
    {
        if (!string.IsNullOrEmpty(_fallbackTemplateBundle) && File.Exists(_fallbackTemplateBundle))
        {
            if (BundleHasClass(_fallbackTemplateBundle, classId))
                return _fallbackTemplateBundle;
        }

        if (_indexer is not null)
        {
            var typeId = (int)classId;
            var candidate = _indexer.Bundles.Values
                .Where(b => b.FileLength > 0 && File.Exists(b.DiskPath) && b.NamedAssets.Any(a => a.TypeId == typeId))
                .OrderBy(b => b.FileLength)
                .FirstOrDefault();
            if (candidate is not null)
                return candidate.DiskPath;
        }

        // 兜底：按体积从小到大探测官方 Bundle（优先找小包，毫秒级命中）
        foreach (var entry in _officialBundles.OrderBy(b => File.Exists(b.DiskPath) ? new FileInfo(b.DiskPath).Length : long.MaxValue).Take(60))
        {
            if (BundleHasClass(entry.DiskPath, classId))
                return entry.DiskPath;
        }

        return null;
    }

    private static bool BundleHasClass(string bundlePath, AssetClassID classId)
    {
        var am = new AssetsManager();
        try
        {
            var bun = am.LoadBundleFile(bundlePath);
            for (int i = 0; i < bun.file.BlockAndDirInfo.DirectoryInfos.Count; i++)
            {
                if (!BundleFileScope.IsSerializedAssetsEntry(bun, i)) continue;
                var af = am.LoadAssetsFileFromBundle(bun, i);
                if (af is null) continue;
                if (af.file.GetAssetsOfType(AssetClassID.AssetBundle).Count > 0
                    && af.file.GetAssetsOfType(classId).Count > 0)
                    return true;
            }
        }
        catch { }
        finally
        {
            try { am.UnloadAll(); } catch { }
        }
        return false;
    }

    private static void BuildSingleAssetBundle(
        string templateBundlePath,
        AssetClassID targetClass,
        string bundleName,
        long pathId,
        string workDir,
        string outputPath,
        Action<AssetTypeValueField> populateAsset)
    {
        using var scope = BundleFileScope.Open(templateBundlePath, workDir);
        var bundleInst = scope.Bundle;
        var assetsIdx = -1;
        AssetsFileInstance? assetsInst = null;

        for (int i = 0; i < bundleInst.file.BlockAndDirInfo.DirectoryInfos.Count; i++)
        {
            if (!BundleFileScope.IsSerializedAssetsEntry(bundleInst, i)) continue;
            var af = scope.Manager.LoadAssetsFileFromBundle(bundleInst, i);
            if (af is not null && af.file.GetAssetsOfType(AssetClassID.AssetBundle).Count > 0 && af.file.GetAssetsOfType(targetClass).Count > 0)
            {
                assetsIdx = i;
                assetsInst = af;
                break;
            }
        }

        if (assetsInst is null || assetsIdx < 0)
            throw new InvalidOperationException($"模板 Bundle 中缺少 {targetClass} 资产定义：{templateBundlePath}");

        var assetsFile = assetsInst.file;
        // 清理除 AssetBundle 外的所有模板原有资产，并清空外部依赖与脚本引用，保证生成的包干净无额外依赖
        foreach (var info in assetsFile.AssetInfos.ToList())
        {
            if (info.TypeId != (int)AssetClassID.AssetBundle)
                info.SetRemoved();
        }
        assetsFile.Metadata.Externals.Clear();

        var abInfo = assetsFile.GetAssetsOfType(AssetClassID.AssetBundle).First();
        var abField = scope.Manager.GetBaseField(assetsInst, abInfo);
        abField["m_Name"].AsString = bundleName;
        abField["m_AssetBundleName"].AsString = bundleName;

        var containerArr = abField["m_Container.Array"];
        if (!containerArr.IsDummy)
        {
            while (containerArr.Children.Count > 1)
                containerArr.Children.RemoveAt(containerArr.Children.Count - 1);
            if (containerArr.Children.Count == 1)
            {
                containerArr.Children[0]["first"].AsString = Path.GetFileNameWithoutExtension(bundleName);
                containerArr.Children[0]["second"]["preloadIndex"].AsInt = 0;
                containerArr.Children[0]["second"]["preloadSize"].AsInt = 1;
                containerArr.Children[0]["second"]["asset"]["m_FileID"].AsInt = 0;
                containerArr.Children[0]["second"]["asset"]["m_PathID"].AsLong = pathId;
            }
        }

        var preloadArr = abField["m_PreloadTable.Array"];
        if (!preloadArr.IsDummy)
        {
            while (preloadArr.Children.Count > 1)
                preloadArr.Children.RemoveAt(preloadArr.Children.Count - 1);
            if (preloadArr.Children.Count == 1)
            {
                preloadArr.Children[0]["m_FileID"].AsInt = 0;
                preloadArr.Children[0]["m_PathID"].AsLong = pathId;
            }
        }

        var depsArr = abField["m_Dependencies.Array"];
        if (!depsArr.IsDummy)
            depsArr.Children.Clear();

        abInfo.SetNewData(abField);

        var assetField = scope.Manager.CreateValueBaseField(assetsInst, (int)targetClass);
        populateAsset(assetField);

        var newAssetInfo = AssetFileInfo.Create(assetsFile, pathId, (int)targetClass);
        newAssetInfo.SetNewData(assetField);
        assetsFile.Metadata.AddAssetInfo(newAssetInfo);

        var dirInfo = bundleInst.file.BlockAndDirInfo.DirectoryInfos[assetsIdx];
        dirInfo.Name = "CAB-" + SanitizeCabSuffix(bundleName);
        dirInfo.SetNewData(assetsFile);

        // 只保留当前这一个 SerializedFile
        for (int i = bundleInst.file.BlockAndDirInfo.DirectoryInfos.Count - 1; i >= 0; i--)
        {
            if (i != assetsIdx)
                bundleInst.file.BlockAndDirInfo.DirectoryInfos.RemoveAt(i);
        }

        var tempOut = outputPath + ".tmp";
        using (var fs = File.Create(tempOut))
        {
            bundleInst.file.Write(new AssetsFileWriter(fs));
        }
        File.Move(tempOut, outputPath, overwrite: true);
    }

    private static byte[] FlipVerticalRgba32(int width, int height, byte[] rgba)
    {
        var stride = width * 4;
        if (rgba.Length < stride * height)
            throw new InvalidDataException($"RGBA 像素缓冲长度不足：期望 {stride * height}，实际 {rgba.Length}");

        var flipped = new byte[stride * height];
        for (int y = 0; y < height; y++)
        {
            Buffer.BlockCopy(rgba, y * stride, flipped, (height - 1 - y) * stride, stride);
        }
        return flipped;
    }

    private static string SanitizeFileName(string name)
    {
        var invalid = Path.GetInvalidFileNameChars();
        return new string(name.Select(c => invalid.Contains(c) ? '_' : c).ToArray());
    }

    private static string SanitizeCabSuffix(string bundleName) =>
        new string(bundleName.Where(char.IsLetterOrDigit).ToArray()).ToLowerInvariant();
}
