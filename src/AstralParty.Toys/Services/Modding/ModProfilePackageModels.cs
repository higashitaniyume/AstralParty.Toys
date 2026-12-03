using System.Text.Json.Serialization;

namespace AstralParty.Toys.Services.Modding;

/// <summary><c>.mp</c> 模组方案包的清单（<c>mp-manifest.json</c>）。</summary>
public sealed class ModProfilePackageManifest
{
    public int SchemaVersion { get; set; } = 1;
    public string Format { get; set; } = ModProfilePackageService.PackageFormat;
    public string ExportedAtUtc { get; set; } = "";
    public string ToysVersion { get; set; } = "";
    public string LoaderVersion { get; set; } = "";
    public string SdkVersion { get; set; } = "";
    public string ProfileName { get; set; } = "";
    public string Note { get; set; } = "";
    public bool IncludesConfigs { get; set; } = true;
    public bool IncludesLoader { get; set; }
    public bool IncludesBootOverlay { get; set; }
    public List<ModProfilePackageModEntry> Mods { get; set; } = new();
}

/// <summary>清单里的单个模组记录。</summary>
public sealed class ModProfilePackageModEntry
{
    public string ModId { get; set; } = "";
    public string Id { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public string Version { get; set; } = "";
    public string SdkVersion { get; set; } = "";
    public List<string> Platforms { get; set; } = new();
    public bool Enabled { get; set; } = true;
    public bool HasConfig { get; set; }
    public bool IsBuiltIn { get; set; }
    public bool MissingBinary { get; set; }
    public int FileCount { get; set; }
    public long TotalBytes { get; set; }
    public List<ModProfilePackageFileEntry> Files { get; set; } = new();
}

/// <summary>清单里的单个文件校验信息。</summary>
public sealed class ModProfilePackageFileEntry
{
    public string RelativePath { get; set; } = "";
    public long Size { get; set; }
}

/// <summary>导出 <c>.mp</c> 包的参数。</summary>
public sealed class ModProfilePackageExportOptions
{
    /// <summary>要导出的已保存方案名；为空表示直接导出当前游戏目录状态。</summary>
    public string? ProfileName { get; set; }

    /// <summary>导出当前状态时写入包内的方案名称（留空则自动命名）。</summary>
    public string? ExportName { get; set; }

    /// <summary>导出当前状态时写入包内的备注。</summary>
    public string? Note { get; set; }

    /// <summary>是否包含内置模组本体（关闭时内置模组仅导出启用状态与配置）。</summary>
    public bool IncludeBuiltInBinaries { get; set; } = true;
}

/// <summary>导出 <c>.mp</c> 包的结果。</summary>
public sealed class ModProfilePackageExportResult
{
    public string DestinationPath { get; set; } = "";
    public string ProfileName { get; set; } = "";
    public int ModCount { get; set; }
    public int EnabledCount { get; set; }
    public int ExportedBinaryCount { get; set; }
    public int ConfigCount { get; set; }
    public bool IncludesLoader { get; set; }
    public bool IncludesBootOverlay { get; set; }
    public long PackageBytes { get; set; }
    public List<string> MissingBinaries { get; set; } = new();
    public List<string> Warnings { get; set; } = new();
}

/// <summary>导入 <c>.mp</c> / <c>.zip</c> 方案包前的预检结果。</summary>
public sealed class ModProfilePackageInspection
{
    public string SourcePath { get; set; } = "";
    public string SourceName { get; set; } = "";
    public string ProfileName { get; set; } = "";
    public string Note { get; set; } = "";
    public string ExportedAtUtc { get; set; } = "";
    public string SourceLoaderVersion { get; set; } = "";
    public string SourceSdkVersion { get; set; } = "";
    public string TargetSdkVersion { get; set; } = "";
    public bool IncludesLoader { get; set; }
    public bool IncludesBootOverlay { get; set; }
    public long TotalDeclaredBytes { get; set; }

    public bool Blocked { get; set; }
    public string BlockReason { get; set; } = "";

    public bool NeedsLoaderInstall { get; set; }
    public bool CanInstallEmbeddedLoader { get; set; }
    public string EmbeddedLoaderVersion { get; set; } = "";
    public bool HasUnmanagedVersionDll { get; set; }
    public bool LoaderDisabledWarning { get; set; }

    public bool HasDowngrade { get; set; }
    public bool HasSdkIncompatible { get; set; }
    public bool HasProfileNameConflict { get; set; }
    public string SuggestedProfileName { get; set; } = "";

    public List<ModProfilePackageInspectMod> Mods { get; set; } = new();
    public List<string> ExtraLocalMods { get; set; } = new();
    public List<string> Warnings { get; set; } = new();
}

/// <summary>预检报告中的单个模组变化。</summary>
public sealed class ModProfilePackageInspectMod
{
    public string ModId { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public string PackageVersion { get; set; } = "";
    public string InstalledVersion { get; set; } = "";
    public string SdkVersion { get; set; } = "";
    public bool TargetEnabled { get; set; }
    public bool Installed { get; set; }
    public bool InstalledEnabled { get; set; }

    /// <summary>install | upgrade | same | downgrade | metadataOnly</summary>
    public string Action { get; set; } = "install";

    public bool IsUpgrade { get; set; }
    public bool IsDowngrade { get; set; }
    public bool SdkIncompatible { get; set; }
    public bool HasConfig { get; set; }
    public bool ConfigWillOverwrite { get; set; }
    public bool IsBuiltIn { get; set; }
    public bool MissingBinary { get; set; }
    public long TotalBytes { get; set; }
}

/// <summary>执行导入 <c>.mp</c> / <c>.zip</c> 方案包的选项。</summary>
public sealed class ModProfilePackageImportOptions
{
    public string SourcePath { get; set; } = "";
    public bool InstallEmbeddedLoader { get; set; }
    public bool OverwriteUnmanagedDll { get; set; }
    public bool AllowDowngrade { get; set; }
    public bool OverwriteConfigs { get; set; } = true;
    public bool ApplyLoaderConfig { get; set; } = true;
    public bool ApplyBootOverlay { get; set; } = true;
    public bool DisableExtraMods { get; set; }

    /// <summary>rename | overwrite | skip</summary>
    public string ProfileConflictMode { get; set; } = "rename";
}

/// <summary>导入 <c>.mp</c> / <c>.zip</c> 方案包的执行结果。</summary>
public sealed class ModProfilePackageImportResult
{
    public bool Ok { get; set; }
    public string Message { get; set; } = "";
    public string SavedProfileName { get; set; } = "";
    public bool InstalledLoader { get; set; }
    public string InstalledLoaderVersion { get; set; } = "";
    public List<string> Applied { get; set; } = new();
    public List<string> Skipped { get; set; } = new();
    public List<string> Failed { get; set; } = new();
    public List<string> Warnings { get; set; } = new();
    public List<string> RemovedFiles { get; set; } = new();
    public List<string> KeptFiles { get; set; } = new();
}
