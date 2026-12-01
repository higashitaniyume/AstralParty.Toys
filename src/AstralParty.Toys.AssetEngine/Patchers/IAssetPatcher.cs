using AssetsTools.NET;
using AssetsTools.NET.Extra;
using AstralParty.Toys.AssetEngine.Engine;

namespace AstralParty.Toys.AssetEngine.Patchers;

public sealed record GeneratedFollowUpAsset(string AssetName, string ReferenceKey, string FilePath, int Priority);

public interface IAssetPatcher
{
    bool CanHandleExtension(string extension);

    IReadOnlyList<GeneratedFollowUpAsset> ApplyPatches(
        AssetsManager manager,
        AssetsFileInstance assetsFile,
        AssetFileInfo assetInfo,
        IReadOnlyList<string> patchFiles,
        int priority,
        EngineSession session);
}
