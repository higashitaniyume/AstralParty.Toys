using System.Text.Json.Serialization;
using AstralParty.Toys.Mobile.Services;

namespace AstralParty.Toys.Mobile.Models;

/// <summary>设备上 ContentPatcherMod 的配置与安装状态。</summary>
public sealed class MobileContentPackSettings
{
    [JsonPropertyName("modInstalled")]
    public bool ModInstalled { get; set; }

    [JsonPropertyName("modEnabledInLoader")]
    public bool ModEnabledInLoader { get; set; }

    [JsonPropertyName("enabled")]
    public bool Enabled { get; set; } = true;

    [JsonPropertyName("fixCharacterFlicker")]
    public bool FixCharacterFlicker { get; set; } = true;

    [JsonPropertyName("enableUsmCardVideos")]
    public bool EnableUsmCardVideos { get; set; } = true;

    [JsonPropertyName("debugLogging")]
    public bool DebugLogging { get; set; }

    [JsonPropertyName("disabledPacks")]
    public List<string> DisabledPacks { get; set; } = [];

    [JsonPropertyName("packOptions")]
    public Dictionary<string, Dictionary<string, string>> PackOptions { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>当前仍在 mods/ 目录处于启用状态的旧版皮肤模组。</summary>
    [JsonPropertyName("activeLegacyMods")]
    public List<string> ActiveLegacyMods { get; set; } = [];
}

/// <summary>内容包 manifest.json 的单个可配置项声明。</summary>
public sealed class MobileContentConfigSchemaEntry
{
    [JsonPropertyName("allowValues")]
    public string AllowValues { get; set; } = "";

    [JsonPropertyName("default")]
    public string Default { get; set; } = "";

    [JsonPropertyName("allowMultiple")]
    public bool AllowMultiple { get; set; }

    [JsonPropertyName("description")]
    public string Description { get; set; } = "";
}

/// <summary>设备上单个 Content Patcher 内容包摘要（位于 &lt;loaderRoot&gt;/content-packs/&lt;folderName&gt;/）。</summary>
public sealed class MobileContentPackSummary
{
    [JsonPropertyName("folderName")]
    public string FolderName { get; set; } = "";

    [JsonPropertyName("id")]
    public string Id { get; set; } = "";

    [JsonPropertyName("name")]
    public string Name { get; set; } = "";

    [JsonPropertyName("author")]
    public string Author { get; set; } = "";

    [JsonPropertyName("version")]
    public string Version { get; set; } = "1.0.0";

    [JsonPropertyName("description")]
    public string Description { get; set; } = "";

    [JsonPropertyName("license")]
    public string License { get; set; } = "";

    [JsonPropertyName("enabled")]
    public bool Enabled { get; set; } = true;

    [JsonPropertyName("totalRules")]
    public int TotalRules { get; set; }

    [JsonPropertyName("textureRules")]
    public int TextureRules { get; set; }

    [JsonPropertyName("videoRules")]
    public int VideoRules { get; set; }

    [JsonPropertyName("characterAnimRules")]
    public int CharacterAnimRules { get; set; }

    [JsonPropertyName("audioRules")]
    public int AudioRules { get; set; }

    [JsonPropertyName("otherRules")]
    public int OtherRules { get; set; }

    [JsonPropertyName("configSchema")]
    public Dictionary<string, MobileContentConfigSchemaEntry> ConfigSchema { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    [JsonPropertyName("selectedOptions")]
    public Dictionary<string, string> SelectedOptions { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    [JsonPropertyName("parseError")]
    public string? ParseError { get; set; }
}

/// <summary>设备上发现的、可一键迁移至 Content Patcher 的旧版皮肤目录。</summary>
public sealed class MobileLegacySkinCandidate
{
    /// <summary><c>card_skin</c> / <c>audio_skin</c> / <c>character_package</c>。</summary>
    [JsonPropertyName("kind")]
    public string Kind { get; set; } = "";

    [JsonPropertyName("id")]
    public string Id { get; set; } = "";

    [JsonPropertyName("name")]
    public string Name { get; set; } = "";

    [JsonPropertyName("detail")]
    public string Detail { get; set; } = "";
}

/// <summary>设备上 Content Patcher 的完整状态快照。</summary>
public sealed class MobileContentPackState
{
    [JsonPropertyName("targetId")]
    public string TargetId { get; set; } = "";

    [JsonPropertyName("packsRoot")]
    public string PacksRoot { get; set; } = "";

    [JsonPropertyName("settings")]
    public MobileContentPackSettings Settings { get; set; } = new();

    [JsonPropertyName("packs")]
    public List<MobileContentPackSummary> Packs { get; set; } = [];

    [JsonPropertyName("legacyCandidates")]
    public List<MobileLegacySkinCandidate> LegacyCandidates { get; set; } = [];

    [JsonPropertyName("issues")]
    public List<string> Issues { get; set; } = [];
}

/// <summary>自动停用旧版冲突皮肤模组并启用 ContentPatcherMod 的执行结果。</summary>
public sealed class MobileLegacyTransitionResult
{
    [JsonPropertyName("contentPatcherInstalled")]
    public bool ContentPatcherInstalled { get; set; }

    [JsonPropertyName("disabledLegacyMods")]
    public List<string> DisabledLegacyMods { get; set; } = [];

    [JsonPropertyName("enabledContentPatcher")]
    public bool EnabledContentPatcher { get; set; }

    [JsonPropertyName("skippedConflicts")]
    public List<string> SkippedConflicts { get; set; } = [];
}

/// <summary>设备资源市场安装记录（与桌面端及 Android Toys 的 data/workshop-resources.json 字段一致）。</summary>
public sealed class MobileWorkshopResourceRecord
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = "";

    [JsonPropertyName("type")]
    public string Type { get; set; } = "";

    [JsonPropertyName("version")]
    public string Version { get; set; } = "";

    [JsonPropertyName("targetId")]
    public string TargetId { get; set; } = "";

    [JsonPropertyName("name")]
    public string Name { get; set; } = "";

    [JsonPropertyName("sha256")]
    public string Sha256 { get; set; } = "";

    [JsonPropertyName("installedAt")]
    public string InstalledAt { get; set; } = "";
}

/// <summary>推送内容包到设备的结果。</summary>
public sealed class MobileContentPackDeployResult
{
    public bool Ok { get; set; }
    public string Message { get; set; } = "";
    public string Detail { get; set; } = "";
    public string FolderName { get; set; } = "";
    public string PackId { get; set; } = "";
    public string PackName { get; set; } = "";
    public int TotalRules { get; set; }
    public int FilesWritten { get; set; }
    public MobileLegacyTransitionResult Transition { get; set; } = new();

    public MobileOperationResult ToOperationResult() => new()
    {
        Ok = Ok,
        Message = Message,
        Detail = Detail,
    };
}
