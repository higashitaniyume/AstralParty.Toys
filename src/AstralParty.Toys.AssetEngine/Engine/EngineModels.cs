namespace AstralParty.Toys.AssetEngine.Engine;

public enum EngineStage
{
    Preparing,
    BackingUp,
    Indexing,
    Planning,
    Building,
    Merging,
    Aligning,
    Committing,
    Restoring,
    Completed,
    Cancelled
}

public enum DiagnosticSeverity
{
    Info,
    Warning,
    Error
}

public sealed record EngineProgress
{
    public required EngineStage Stage { get; init; }
    public string Phase { get; init; } = "apply";
    public int Percent { get; init; }
    public string Task { get; init; } = "";
    public string Detail { get; init; } = "";
    public string? LogMessage { get; init; }
    public bool Paused { get; init; }
    public bool CanPause { get; init; } = true;
    public bool CanCancel { get; init; } = true;
}

public sealed record EngineDiagnostic
{
    public required DiagnosticSeverity Severity { get; init; }
    public string Code { get; init; } = "";
    public required string Message { get; init; }
    public string? ModId { get; init; }
    public string? SourceFile { get; init; }
    public string? Target { get; init; }
}

public sealed record DecodedImageRgba32(int Width, int Height, byte[] RgbaPixels);

/// <summary>
/// 宿主提供的图片解码器（输入图片文件或流，输出从上到下、RGBA8888 字节序像素），
/// 让引擎保持纯 net8.0 零原生图形库依赖。
/// </summary>
public interface IImageDecoder
{
    DecodedImageRgba32 DecodeRgba32(string filePath);
}

public sealed class EnginePlannedOperation
{
    public required string ModId { get; init; }
    public required string Kind { get; init; }
    public required string SourceFile { get; init; }
    public string? TargetBundle { get; init; }
    public string? TargetAddressableKey { get; init; }
    public string? MatchReason { get; init; }
    public bool IsMatched { get; init; }
}

public sealed class EnginePlanReport
{
    public string CatalogVersion { get; init; } = "";
    public int EnabledModCount { get; init; }
    public IReadOnlyList<EnginePlannedOperation> Operations { get; init; } = Array.Empty<EnginePlannedOperation>();
    public IReadOnlyList<EngineDiagnostic> Diagnostics { get; init; } = Array.Empty<EngineDiagnostic>();

    public int MatchedCount => Operations.Count(op => op.IsMatched);
    public int UnmatchedCount => Operations.Count(op => !op.IsMatched);
    public int ErrorCount => Diagnostics.Count(d => d.Severity == DiagnosticSeverity.Error);
    public int WarningCount => Diagnostics.Count(d => d.Severity == DiagnosticSeverity.Warning);
}

public sealed class EngineApplyResult
{
    public required string CatalogVersion { get; init; }
    public int Redirects { get; init; }
    public int AppliedModCount { get; init; }
    public int MergedBundles { get; init; }
    public int WrappedAssets { get; init; }
    public int AlignedBundles { get; init; }
    public int Errors { get; init; }
    public int Warnings { get; init; }
    public IReadOnlyList<EngineDiagnostic> Diagnostics { get; init; } = Array.Empty<EngineDiagnostic>();
    public EnginePlanReport? Plan { get; init; }
}
