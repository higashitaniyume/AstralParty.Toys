#nullable enable
using System.IO;
using System.Text.Json.Serialization;

namespace AstralParty.Toys.Services.Skins.ContentPatcher;

/// <summary>描述一次 Bundle 导入扫描的输入来源。</summary>
public sealed class BundleScanSource
{
    /// <summary><c>files</c> | <c>zip</c> | <c>resource_mod</c></summary>
    public string Kind { get; init; } = "files";

    /// <summary>待扫描的本地文件路径（单个或多个 .bundle/__data 或单个 .zip）。</summary>
    public IReadOnlyList<string> FilePaths { get; init; } = [];

    /// <summary>当 <see cref="Kind"/> 为 <c>resource_mod</c> 时，已安装 Bundle 包的目录路径。</summary>
    public string? DirectoryPath { get; init; }

    /// <summary>已安装 Bundle 包的 ID（仅 <c>resource_mod</c>）。</summary>
    public string? ResourceModId { get; init; }

    /// <summary>已安装 Bundle 包的显示名称（仅 <c>resource_mod</c>）。</summary>
    public string? ResourceModName { get; init; }

    /// <summary>已安装 Bundle 包当前是否处于启用状态（仅 <c>resource_mod</c>）。</summary>
    public bool ResourceModEnabled { get; init; }

    /// <summary>来源展示标签（文件名或模组名）。</summary>
    public string DisplayLabel { get; init; } = "";
}

/// <summary>扫描/转换阶段的进度汇报。</summary>
public sealed record BundleImportProgress(
    string Phase,
    int Percent,
    int Current,
    int Total,
    string Stage);

/// <summary>扫描阶段发现的贴图资源（来自 Unity Texture2D 或 RML 散图）。</summary>
public sealed class BundleScannedTexture
{
    public string AssetKey { get; set; } = "";
    public int Width { get; set; }
    public int Height { get; set; }
    public bool IsCard { get; set; }
    public bool IsLooseImage { get; set; }
    public string SourceFile { get; set; } = "";
    public bool IsUnchanged { get; set; }
    /// <summary><c>modified</c> | <c>unchanged</c> | <c>unavailable</c></summary>
    public string VanillaStatus { get; set; } = "unavailable";

    [JsonIgnore] public string PhysicalBundlePath { get; set; } = "";
    [JsonIgnore] public int AssetsFileIndex { get; set; }
    [JsonIgnore] public long PathId { get; set; }
    [JsonIgnore] public string? LooseImagePath { get; set; }
    [JsonIgnore] public string ContentHash { get; set; } = "";
}

/// <summary>角色动画分组内的单个动作条目。</summary>
public sealed class BundleScannedAnimClip
{
    public string ActionName { get; set; } = "";
    public int FrameCount { get; set; }
    public float Fps { get; set; } = 30f;
    public bool Loop { get; set; }
    public bool IsUnchanged { get; set; }
    public string VanillaStatus { get; set; } = "unavailable";

    [JsonIgnore] public string PhysicalBundlePath { get; set; } = "";
    [JsonIgnore] public int AssetsFileIndex { get; set; }
    [JsonIgnore] public long ClipPathId { get; set; }
    /// <summary>动画曲线实际引用的 <c>pptrCurveMapping</c> 下标序列（为空时回退为全部条目）。</summary>
    [JsonIgnore] public List<int> ActiveCurveIndices { get; set; } = [];
    [JsonIgnore] public int TotalCurveFrames { get; set; }
    [JsonIgnore] public bool HasNonUniformTiming { get; set; }
    [JsonIgnore] public float MaxHoldGapSec { get; set; }
}

/// <summary>可供前端展示与选择的候选角色皮肤目标。</summary>
public sealed record BundleHeroSkinCandidate(
    int HeroId,
    string HeroName,
    int SkinItemId,
    string SkinName);

/// <summary>按 Bundle / 角色分组的角色动作集合。</summary>
public sealed class BundleScannedAnimGroup
{
    public string GroupId { get; set; } = "";
    public string SourceLabel { get; set; } = "";
    public int InferredHeroId { get; set; }
    public int InferredSkinItemId { get; set; }
    public string InferredHeroName { get; set; } = "";
    public string InferredSkinName { get; set; } = "";
    /// <summary><c>matched</c> | <c>ambiguous</c> | <c>unmatched</c></summary>
    public string MatchStatus { get; set; } = "unmatched";
    public List<BundleHeroSkinCandidate> Candidates { get; set; } = [];
    public List<BundleScannedAnimClip> Clips { get; set; } = [];
    public int TotalFrames { get; set; }
    public int UnchangedClips { get; set; }
    public bool AllClipsUnchanged => Clips.Count > 0 && UnchangedClips == Clips.Count;

    [JsonIgnore] public List<string> PhysicalBundlePaths { get; set; } = [];
}

/// <summary>扫描阶段发现的 CRI USM 视频资源。</summary>
public sealed class BundleScannedVideo
{
    public string VideoKey { get; set; } = "";
    public long SizeBytes { get; set; }
    public string SourceFile { get; set; } = "";
    public bool IsUnchanged { get; set; }
    public string VanillaStatus { get; set; } = "unavailable";

    [JsonIgnore] public string PhysicalBundlePath { get; set; } = "";
    [JsonIgnore] public int AssetsFileIndex { get; set; }
    [JsonIgnore] public long PathId { get; set; }
    [JsonIgnore] public string ContentHash { get; set; } = "";
}

/// <summary>扫描阶段发现的 Wwise 音频事件条目（来自 SoundBank 或 RML .patch.bnk）。</summary>
public sealed class BundleScannedAudio
{
    public string ItemId { get; set; } = "";
    public string BankName { get; set; } = "";
    public string Language { get; set; } = "SFX";
    public string EventName { get; set; } = "";
    public int ConfigId { get; set; }
    public string Label { get; set; } = "";
    public string Category { get; set; } = "";
    public string Channel { get; set; } = "Sfx";
    public uint WemId { get; set; }
    public int SizeBytes { get; set; }
    public string SourceFile { get; set; } = "";
    public bool IsPatchBnk { get; set; }
    public bool IsUnchanged { get; set; }
    public string VanillaStatus { get; set; } = "unavailable";

    [JsonIgnore] public string PhysicalBundlePath { get; set; } = "";
    [JsonIgnore] public int AssetsFileIndex { get; set; }
    [JsonIgnore] public long AssetPathId { get; set; }
    [JsonIgnore] public int WemOffset { get; set; }
    [JsonIgnore] public string? PatchFilePath { get; set; }
    [JsonIgnore] public string ContentHash { get; set; } = "";
}

/// <summary>不支持或跳过的资产分类汇总。</summary>
public sealed class BundleSkippedSummary
{
    public string Category { get; set; } = "";
    public int Count { get; set; }
    public string Reason { get; set; } = "";
    public List<string> Examples { get; set; } = [];
}

/// <summary>供角色动画目标指派用的完整角色与皮肤目录项。</summary>
public sealed class BundleHeroCatalogOption
{
    public int HeroId { get; set; }
    public string HeroName { get; set; } = "";
    public List<BundleSkinCatalogOption> Skins { get; set; } = [];
}

public sealed record BundleSkinCatalogOption(int SkinItemId, string SkinName);

/// <summary>从源包继承或推断的默认元信息。</summary>
public sealed class BundleInheritedMetadata
{
    public string SuggestedId { get; set; } = "";
    public string Name { get; set; } = "";
    public string Author { get; set; } = "";
    public string Version { get; set; } = "1.0.0";
    public string Description { get; set; } = "";
    public string License { get; set; } = "";
    public string LicenseText { get; set; } = "";
    public List<string> Tags { get; set; } = [];
    public string ContentRating { get; set; } = "general";
    public string RepositoryUrl { get; set; } = "";
}

/// <summary>返回给前端的扫描预览 DTO。</summary>
public sealed class BundleScanPreview
{
    public string Token { get; set; } = "";
    public string SourceKind { get; set; } = "";
    public string SourceLabel { get; set; } = "";
    public string SourceModId { get; set; } = "";
    public string SourceModName { get; set; } = "";
    public bool SourceModEnabled { get; set; }
    public int BundleFileCount { get; set; }
    public bool VanillaCompareAvailable { get; set; }
    public BundleInheritedMetadata Metadata { get; set; } = new();
    public List<BundleScannedTexture> Textures { get; set; } = [];
    public List<BundleScannedAnimGroup> AnimationGroups { get; set; } = [];
    public List<BundleScannedVideo> Videos { get; set; } = [];
    public List<BundleScannedAudio> AudioItems { get; set; } = [];
    public List<string> AudioLanguages { get; set; } = [];
    public int MultiLanguageConflictCount { get; set; }
    public List<BundleSkippedSummary> Skipped { get; set; } = [];
    public List<string> Notices { get; set; } = [];
    public List<BundleHeroCatalogOption> HeroCatalog { get; set; } = [];
}

/// <summary>一次扫描会话（持有临时解压目录与完整扫描模型，关闭或导入后统一释放）。</summary>
public sealed class BundleScanSession : IDisposable
{
    private bool _disposed;

    public string Token { get; } = Guid.NewGuid().ToString("N");
    public string? TempWorkingDirectory { get; init; }
    public BundleScanPreview Preview { get; init; } = new();

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        if (!string.IsNullOrWhiteSpace(TempWorkingDirectory) && Directory.Exists(TempWorkingDirectory))
        {
            try { Directory.Delete(TempWorkingDirectory, true); } catch { }
        }
    }
}

/// <summary>用户在预览弹窗中指派的单个角色动画组目标。</summary>
public sealed class BundleAnimTargetAssignment
{
    public bool Enabled { get; set; } = true;
    public int HeroId { get; set; }
    public int SkinItemId { get; set; }
}

/// <summary>用户确认执行 Bundle 导入时的配置参数。</summary>
public sealed class BundleImportRequest
{
    public string Token { get; set; } = "";
    /// <summary><c>new</c> | <c>merge</c></summary>
    public string TargetMode { get; set; } = "new";
    public string TargetPackId { get; set; } = "";
    public string PackId { get; set; } = "";
    public string Name { get; set; } = "";
    public string Author { get; set; } = "";
    public string Version { get; set; } = "1.0.0";
    public string Description { get; set; } = "";
    public string License { get; set; } = "";
    public string LicenseText { get; set; } = "";
    public bool OverwriteExisting { get; set; }
    public bool IncludeUnchanged { get; set; }
    public bool IncludeTextures { get; set; } = true;
    public bool IncludeAnimations { get; set; } = true;
    public bool IncludeVideos { get; set; } = true;
    public bool IncludeAudio { get; set; } = true;
    /// <summary>
    /// 多语言 Wwise 音频冲突处理模式：
    /// <c>auto</c>（默认优先简体中文）| <c>config_schema</c>（生成内容包可切换选项）| 具体语言名（如 <c>Simplified Chinese</c> / <c>Japanese</c>）。
    /// </summary>
    public string AudioLanguageMode { get; set; } = "auto";
    public Dictionary<string, BundleAnimTargetAssignment> AnimationTargets { get; set; } = new(StringComparer.OrdinalIgnoreCase);
}

/// <summary>Bundle 转换完成后的结果摘要。</summary>
public sealed class BundleImportResult
{
    public string PackId { get; set; } = "";
    public string PackName { get; set; } = "";
    public bool IsMerged { get; set; }
    public int CreatedRules { get; set; }
    public int TextureRules { get; set; }
    public int AnimationRules { get; set; }
    public int VideoRules { get; set; }
    public int AudioRules { get; set; }
    public int SkippedUnchanged { get; set; }
    public int SkippedExistingRules { get; set; }
    public int SkippedUnassignedAnimGroups { get; set; }
    public bool GeneratedVoiceLanguageOption { get; set; }
    public List<BundleSkippedSummary> SkippedUnsupported { get; set; } = [];
    public List<string> Warnings { get; set; } = [];
    public string SourceModId { get; set; } = "";
    public string SourceModName { get; set; } = "";
    public bool SourceModEnabled { get; set; }
}
