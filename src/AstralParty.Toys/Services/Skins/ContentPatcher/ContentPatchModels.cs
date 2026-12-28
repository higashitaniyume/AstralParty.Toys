#nullable enable
using System.Text.Json;
using System.Text.Json.Serialization;

namespace AstralParty.Toys.Services.Skins.ContentPatcher;

public sealed class ContentPackManifest
{
    public string Format { get; set; } = "1.0";
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Author { get; set; } = "";
    public string Version { get; set; } = "1.0.0";
    public string Description { get; set; } = "";
    public string License { get; set; } = "";
    public string MinimumSdkVersion { get; set; } = "";
    public List<ContentPackDependency> Dependencies { get; set; } = [];
    public Dictionary<string, ContentConfigSchemaEntry> ConfigSchema { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    [JsonExtensionData]
    public Dictionary<string, JsonElement>? ExtensionData { get; set; }
}

public sealed class ContentPackDependency
{
    public string Id { get; set; } = "";
    public bool IsRequired { get; set; } = true;
}

public sealed class ContentConfigSchemaEntry
{
    public string AllowValues { get; set; } = "";
    public string Default { get; set; } = "";
    public bool AllowMultiple { get; set; }
    public string Description { get; set; } = "";
}

public sealed class ContentPatchDocument
{
    public string Format { get; set; } = "1.0";
    public List<DynamicTokenEntry> DynamicTokens { get; set; } = [];
    public List<ContentPatchEntry> Changes { get; set; } = [];

    [JsonExtensionData]
    public Dictionary<string, JsonElement>? ExtensionData { get; set; }
}

public sealed class DynamicTokenEntry
{
    public string Name { get; set; } = "";
    public string Value { get; set; } = "";
    public Dictionary<string, string> When { get; set; } = new(StringComparer.OrdinalIgnoreCase);
}

public sealed class ContentAreaRect
{
    public int X { get; set; }
    public int Y { get; set; }
    public int Width { get; set; }
    public int Height { get; set; }
}

public sealed class VideoVariantEntry
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public string Video { get; set; } = "";

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public string Voice { get; set; } = "";

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? Volume { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? Weight { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? MinDice { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? MaxDice { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? DiceSource { get; set; }

    [JsonExtensionData]
    public Dictionary<string, JsonElement>? ExtensionData { get; set; }
}

public sealed class AnimHitCueEntry
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public double? TimeSec { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? Frame { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public string Sfx { get; set; } = "";

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? Volume { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Channel { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? VictimPlayHit { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? VictimKnockback { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? KnockbackDuration { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? VictimFlash { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? FlashColor { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? FlashDuration { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? CameraShake { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? ShakeDuration { get; set; }

    [JsonExtensionData]
    public Dictionary<string, JsonElement>? ExtensionData { get; set; }
}

public sealed class ContentPatchEntry
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public string LogName { get; set; } = "";

    public string Action { get; set; } = "Load";
    public string Target { get; set; } = "";

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)]
    public string FromFile { get; set; } = "";

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? FullScreen { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? Foreground { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? SortingOrder { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? RespectBattleSpeed { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? RespectTimeScale { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? UseUnscaledTime { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? WaitForPhaseAnim { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? MaxWaitSec { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? OncePerAttack { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? DedupePerAttack { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? FadeInSec { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? FadeOutSec { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? FadeInMs { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? FadeOutMs { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? FadeInScale { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? FadeOutScale { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? MaxFrameDrop { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? Hide { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? TextureProperty { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<VideoVariantEntry>? Variants { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<string>? RandomVideos { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<string>? RandomVoices { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public ContentAreaRect? FromArea { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public ContentAreaRect? ToArea { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? PatchMode { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Dictionary<string, object>? Fields { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Dictionary<string, Dictionary<string, object>>? Entries { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Dictionary<string, string>? When { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Priority { get; set; }

    public bool Enabled { get; set; } = true;

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Channel { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? Volume { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Dictionary<string, string>? States { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? Fps { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? Loop { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<string>? Frames { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? AtlasFile { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? AtlasData { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? Cols { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? Rows { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? FrameCount { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? CellWidth { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? CellHeight { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? PivotX { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? PivotY { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? PixelsPerUnit { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public float? Scale { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? UseOriginalSpriteLayout { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? TriggerPhase { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? TriggerVideoKey { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? BattleRole { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? HoldAfter { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? CompleteBeforeYield { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? MinDice { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? MaxDice { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<AnimHitCueEntry>? HitCues { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<AnimHitCueEntry>? FrameEvents { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? FullCard { get; set; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? SelfOnly { get; set; }

    [JsonExtensionData]
    public Dictionary<string, JsonElement>? ExtensionData { get; set; }
}

public sealed class ContentPatcherModSettings
{
    public bool ModInstalled { get; set; }
    public bool ModEnabledInLoader { get; set; }
    public bool Enabled { get; set; } = true;
    public bool FixCharacterFlicker { get; set; } = true;
    public bool EnableUsmCardVideos { get; set; } = true;
    public bool DebugLogging { get; set; }
    public List<string> DisabledPacks { get; set; } = [];
    public Dictionary<string, Dictionary<string, string>> PackOptions { get; set; } = new(StringComparer.OrdinalIgnoreCase);
}

public sealed class ContentPackSummary
{
    public string FolderName { get; set; } = "";
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Author { get; set; } = "";
    public string Version { get; set; } = "1.0.0";
    public string Description { get; set; } = "";
    public string License { get; set; } = "";
    public bool HasLicenseText { get; set; }
    public bool HasResourceJson { get; set; }
    public bool Enabled { get; set; } = true;
    public int TotalRules { get; set; }
    public int TextureRules { get; set; }
    public int VideoRules { get; set; }
    public int CharacterAnimRules { get; set; }
    public int AudioRules { get; set; }
    public int OtherRules { get; set; }
    public long TotalBytes { get; set; }
    public string LastModified { get; set; } = "";
    public Dictionary<string, ContentConfigSchemaEntry> ConfigSchema { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, string> SelectedOptions { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public string? ParseError { get; set; }
}

public sealed class LegacyMigrationCandidate
{
    public string Kind { get; set; } = ""; // card_skin | audio_skin | character_scheme | character_package
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Detail { get; set; } = "";
}

public sealed class ContentPackCardItem
{
    public string AssetKey { get; set; } = "";
    public string FileName { get; set; } = "";
    public int CardId { get; set; }
    public string CardName { get; set; } = "";
    public string Category { get; set; } = "";
    public bool IsSfw { get; set; }
    public bool IsCustomized { get; set; }
    public bool IsVideo { get; set; }
    public bool FullCard { get; set; }
    public string CustomFromFile { get; set; } = "";
    public string PreviewUrl { get; set; } = "";
    public string DefaultPreviewUrl { get; set; } = "";
}

public sealed class ContentPackHeroScopeSummary
{
    public int HeroId { get; set; }
    public string HeroName { get; set; } = "";
    public List<ContentPackSkinScopeSummary> Skins { get; set; } = [];
    public int CustomTextureCount { get; set; }
    public int CustomAnimCount { get; set; }
    public int CustomVideoCount { get; set; }
}

public sealed class ContentPackSkinScopeSummary
{
    public int SkinItemId { get; set; }
    public string SkinName { get; set; } = "";
    public string CharacterLabel { get; set; } = "";
    public string SkillVideoKey { get; set; } = "";
    public string SfwSkillVideoKey { get; set; } = "";
    public int CustomAnimCount { get; set; }
    public int CustomVideoCount { get; set; }
}

public sealed class ContentPackHeroTextureSlot
{
    public string Slot { get; set; } = "";
    public string Label { get; set; } = "";
    public string AssetKey { get; set; } = "";
    public bool IsCustomized { get; set; }
    public string CustomFromFile { get; set; } = "";
    public string PreviewUrl { get; set; } = "";
    public int RecommendedWidth { get; set; }
    public int RecommendedHeight { get; set; }
}

public sealed class ContentPackHeroAnimEntry
{
    public string ActionName { get; set; } = "";
    public string Target { get; set; } = "";
    public bool IsCustomized { get; set; }
    public string Mode { get; set; } = ""; // atlas | grid | frames
    public string AtlasFile { get; set; } = "";
    public string AtlasData { get; set; } = "";
    public string AtlasPreviewUrl { get; set; } = "";
    public string AtlasDataUrl { get; set; } = "";
    public List<string> AtlasPageUrls { get; set; } = [];
    public List<string> FrameUrls { get; set; } = [];
    public int FrameCount { get; set; }
    public int Cols { get; set; }
    public int Rows { get; set; }
    public int AtlasWidth { get; set; }
    public int AtlasHeight { get; set; }
    public float Fps { get; set; } = 30f;
    public bool Loop { get; set; } = true;
    public float PivotX { get; set; } = 0.5f;
    public float PivotY { get; set; } = 0.1f;
    public float PixelsPerUnit { get; set; } = 100f;
    public float Scale { get; set; } = 1f;
}

public sealed class ContentPackHeroVideoSlot
{
    public string Slot { get; set; } = "";
    public string Label { get; set; } = "";
    public string VideoKey { get; set; } = "";
    public int RecommendedWidth { get; set; } = 1500;
    public int RecommendedHeight { get; set; } = 1080;
    public bool DefaultPreserveAlpha { get; set; } = true;
    public bool IsCustomized { get; set; }
    public bool HasAlpha { get; set; }
    public string CustomFromFile { get; set; } = "";
    public string PosterUrl { get; set; } = "";
    public long FileSizeBytes { get; set; }
}

public sealed class ContentPackCharacterWorkspace
{
    public string PackId { get; set; } = "";
    public int HeroId { get; set; }
    public string HeroName { get; set; } = "";
    public int SkinItemId { get; set; }
    public string SkinName { get; set; } = "";
    public string TemplateCacheDirectory { get; set; } = "";
    public List<ContentPackHeroTextureSlot> TextureSlots { get; set; } = [];
    public List<ContentPackHeroAnimEntry> Animations { get; set; } = [];
    public List<ContentPackHeroVideoSlot> VideoSlots { get; set; } = [];
}

public sealed class ContentPackAudioItem
{
    public int Id { get; set; }
    public string EventName { get; set; } = "";
    public string Label { get; set; } = "";
    public string Category { get; set; } = "";
    public int CharacterId { get; set; }
    public string CharacterName { get; set; } = "";
    public string SkinName { get; set; } = "";
    public string SlotName { get; set; } = "";
    public string Action { get; set; } = "default"; // default | replace | mute
    public string Channel { get; set; } = "Sfx";
    public float Volume { get; set; } = 1.0f;
    public bool Loop { get; set; } = true;
    public string CustomFromFile { get; set; } = "";
    public string CustomAudioUrl { get; set; } = "";
    public bool HasOriginal { get; set; }
    public string OriginalAudioUrl { get; set; } = "";
}

public sealed class ContentPackVideoItem
{
    public string VideoKey { get; set; } = "";
    public string Label { get; set; } = "";
    public string Category { get; set; } = "";
    public int RecommendedWidth { get; set; }
    public int RecommendedHeight { get; set; }
    public bool IsCustomized { get; set; }
    public bool IsCustomKey { get; set; }
    public bool HasAlpha { get; set; }
    public string CustomFromFile { get; set; } = "";
    public string PosterUrl { get; set; } = "";
    public long FileSizeBytes { get; set; }
}

public sealed class ContentPackCustomRuleItem
{
    public int Index { get; set; }
    public string LogName { get; set; } = "";
    public string Action { get; set; } = "Load";
    public string Target { get; set; } = "";
    public string TargetType { get; set; } = "";
    public string TargetKey { get; set; } = "";
    public string FromFile { get; set; } = "";
    public bool Enabled { get; set; } = true;
    public bool FullCard { get; set; }
    public string Channel { get; set; } = "";
    public float? Volume { get; set; }
    public bool? Loop { get; set; }
    public string PreviewUrl { get; set; } = "";
    public string MediaKind { get; set; } = "other"; // image | video | audio | anim | data | other
    public long FileSizeBytes { get; set; }
}
