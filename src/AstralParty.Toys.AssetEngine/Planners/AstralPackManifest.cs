namespace AstralParty.Toys.AssetEngine.Planners;

/// <summary>
/// 《吉星派对》Prism 资源包清单（<c>prism-pack.json</c>）。
/// 支持语义化资源定位（Addressable Key / Container 路径）与跨版本 Bundle 智能回退，
/// 避免游戏热更后因 MD5 Bundle 文件名变化而整体失效。
/// </summary>
public sealed class AstralPackManifest
{
    public const string FileName = "prism-pack.json";

    public int SchemaVersion { get; set; } = 1;
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Version { get; set; } = "1.0.0";
    public string? Author { get; set; }
    public string? Description { get; set; }
    public int Priority { get; set; } = 100;
    public string? TargetGameVersion { get; set; }
    public List<string> IgnorePatterns { get; set; } = new() { "*.bak", "*.tmp" };
    public List<PrismPackOperation> Operations { get; set; } = new();
}

public sealed class PrismPackOperation
{
    /// <summary>
    /// 支持值：<c>mergeBundle</c> | <c>replaceBundle</c> | <c>redirectAddressable</c> | <c>addAddressable</c> | <c>patchAsset</c>
    /// </summary>
    public string Kind { get; set; } = "mergeBundle";

    /// <summary>相对于清单所在目录的模组文件路径。</summary>
    public string File { get; set; } = "";

    public PrismBundleMatchHint? Match { get; set; }

    public string? AddressableKey { get; set; }
    public string? ReferenceKey { get; set; }
    public string? WrapType { get; set; }
    public string? Container { get; set; }

    public string? Patcher { get; set; }
    public string? TargetAssetName { get; set; }
    public string? TargetBundle { get; set; }
    public bool CabAlign { get; set; } = true;
}

public sealed class PrismBundleMatchHint
{
    public string? BundleStem { get; set; }
    public List<string> AddressableKeys { get; set; } = new();
    public List<string> Containers { get; set; } = new();
    public bool AutoDetect { get; set; } = true;
}
