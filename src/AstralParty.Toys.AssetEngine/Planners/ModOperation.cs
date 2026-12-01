using AstralParty.Toys.AssetEngine.Engine;

namespace AstralParty.Toys.AssetEngine.Planners;

public enum ModOperationKind
{
    MergeBundle,
    ReplaceBundle,
    RedirectAddressable,
    AddAddressable,
    PatchAsset
}

public sealed record ModOperation
{
    public required ModOperationKind Kind { get; init; }
    public required string ModId { get; init; }
    public required int Priority { get; init; }
    public required string SourceFile { get; init; }

    public string? TargetBundleHint { get; init; }
    public IReadOnlyList<string> ContainerHints { get; init; } = Array.Empty<string>();
    public IReadOnlyList<string> AddressableKeyHints { get; init; } = Array.Empty<string>();
    public bool AutoDetectTarget { get; init; } = true;
    public bool CabAlign { get; init; } = true;

    public string? AddressableKey { get; init; }
    public string? ReferenceKey { get; init; }
    public string? WrapType { get; init; }
    public string? Container { get; init; }
    public string? DependencyFilter { get; init; }

    public string? PatcherHint { get; init; }
    public string? TargetAssetName { get; init; }
}

public interface IPackagePlanner
{
    bool CanPlan(string packageDirectory);
    IReadOnlyList<ModOperation> Plan(string modId, string packageDirectory, EngineSession session);
}
