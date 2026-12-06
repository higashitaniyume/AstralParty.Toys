using System.Text.Json.Serialization;

namespace AstralParty.Toys.Delta;

public static class DeltaConstants
{
    public const int CurrentFormatVersion = 1;
    public const string ManifestEntryName = "delta-manifest.json";

    public const string KindDirectory = "directory";
    public const string KindSingleFile = "single-file";

    public const string RuntimeSelfContained = "self-contained";
    public const string RuntimeFrameworkDependent = "framework-dependent";

    public const string OpReplace = "replace";
    public const string OpPatch = "patch";
    public const string OpDelete = "delete";

    /// <summary>单文件还原允许的最大体积上限（512 MiB），防止恶意构造的超大帧头导致 OOM。</summary>
    public const long MaxTargetFileBytes = 512L * 1024 * 1024;

    /// <summary>低于此阈值的修改文件直接整文件打入 zip，避免极小文件的字典开销。</summary>
    public const long MinPatchFileBytes = 32 * 1024;
}

/// <summary>
/// 增量更新包内的清单（delta-manifest.json）。
/// </summary>
public sealed class DeltaPackageManifest
{
    [JsonPropertyName("formatVersion")]
    public int FormatVersion { get; set; } = DeltaConstants.CurrentFormatVersion;

    /// <summary>directory（安装版/便携版共用）或 single-file（单文件版）。</summary>
    [JsonPropertyName("kind")]
    public string Kind { get; set; } = DeltaConstants.KindDirectory;

    /// <summary>self-contained 或 framework-dependent。</summary>
    [JsonPropertyName("runtimeKind")]
    public string RuntimeKind { get; set; } = DeltaConstants.RuntimeSelfContained;

    [JsonPropertyName("fromVersion")]
    public string FromVersion { get; set; } = "";

    [JsonPropertyName("toVersion")]
    public string ToVersion { get; set; } = "";

    [JsonPropertyName("operations")]
    public List<DeltaFileOperation> Operations { get; set; } = new();
}

/// <summary>
/// 增量包内的单条文件变更操作。
/// </summary>
public sealed class DeltaFileOperation
{
    /// <summary>使用正斜杠分隔的相对路径（单文件模式为目标 exe 文件名）。</summary>
    [JsonPropertyName("path")]
    public string Path { get; set; } = "";

    /// <summary>replace / patch / delete。</summary>
    [JsonPropertyName("op")]
    public string Op { get; set; } = DeltaConstants.OpReplace;

    /// <summary>patch 时的本地基线文件预期 SHA-256（小写十六进制）。</summary>
    [JsonPropertyName("baseSha256")]
    public string? BaseSha256 { get; set; }

    /// <summary>replace / patch 后的目标文件预期 SHA-256（小写十六进制）。</summary>
    [JsonPropertyName("targetSha256")]
    public string? TargetSha256 { get; set; }

    /// <summary>replace / patch 后的目标文件预期字节数。</summary>
    [JsonPropertyName("targetSize")]
    public long TargetSize { get; set; }

    /// <summary>压缩包内的条目路径（replace 为 files/...，patch 为 patches/...）。</summary>
    [JsonPropertyName("entryName")]
    public string? EntryName { get; set; }

    /// <summary>Zstd 解压窗口对数（仅 patch 有效）。</summary>
    [JsonPropertyName("windowLog")]
    public int WindowLog { get; set; }
}

/// <summary>
/// 构建增量包后的统计结果。
/// </summary>
public sealed record DeltaBuildSummary(
    string OutputPath,
    long OutputSizeBytes,
    int UnchangedFiles,
    int PatchedFiles,
    int ReplacedFiles,
    int DeletedFiles);

/// <summary>
/// 目录增量还原结果：StagingDirectory 中只包含新增或修改后的文件，DeleteRelativePaths 包含待清理的旧文件相对路径。
/// </summary>
public sealed record DirectoryDeltaApplyResult(
    string StagingDirectory,
    IReadOnlyList<string> DeleteRelativePaths,
    int PatchedFiles,
    int ReplacedFiles);
