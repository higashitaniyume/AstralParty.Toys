using System.Text.Json;
using AstralParty.Toys.AssetEngine.Engine;

namespace AstralParty.Toys.AssetEngine.Planners;

/// <summary>解析 <c>prism-pack.json</c> 包清单。</summary>
public sealed class AstralPackPlanner : IPackagePlanner
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true
    };

    public bool CanPlan(string packageDirectory) =>
        FindManifestPath(packageDirectory) is not null;

    public static string? FindManifestPath(string packageDirectory)
    {
        var rootManifest = Path.Combine(packageDirectory, AstralPackManifest.FileName);
        if (File.Exists(rootManifest)) return rootManifest;

        try
        {
            return Directory.EnumerateFiles(packageDirectory, AstralPackManifest.FileName, SearchOption.AllDirectories)
                .OrderBy(p => p.Length)
                .FirstOrDefault();
        }
        catch { return null; }
    }

    public IReadOnlyList<ModOperation> Plan(string modId, string packageDirectory, EngineSession session)
    {
        var manifestPath = FindManifestPath(packageDirectory);
        if (manifestPath is null) return Array.Empty<ModOperation>();

        AstralPackManifest? manifest;
        try
        {
            manifest = JsonSerializer.Deserialize<AstralPackManifest>(File.ReadAllText(manifestPath), JsonOptions);
        }
        catch (Exception ex)
        {
            session.AddDiagnostic(
                DiagnosticSeverity.Error,
                $"解析 {AstralPackManifest.FileName} 失败：{ex.Message}",
                code: "PACK_MANIFEST_INVALID",
                modId: modId,
                sourceFile: manifestPath);
            return Array.Empty<ModOperation>();
        }

        if (manifest is null) return Array.Empty<ModOperation>();
        if (manifest.SchemaVersion != 1)
        {
            session.AddDiagnostic(
                DiagnosticSeverity.Warning,
                $"未知的 prism-pack schemaVersion={manifest.SchemaVersion}，尝试兼容读取。",
                code: "PACK_SCHEMA_UNKNOWN",
                modId: modId,
                sourceFile: manifestPath);
        }

        var baseDir = Path.GetDirectoryName(manifestPath) ?? packageDirectory;
        var ops = new List<ModOperation>();

        foreach (var item in manifest.Operations)
        {
            session.Checkpoint(item.File);
            if (string.IsNullOrWhiteSpace(item.File)) continue;

            var rel = item.File.Replace('/', Path.DirectorySeparatorChar).Replace('\\', Path.DirectorySeparatorChar);
            var fullPath = Path.GetFullPath(Path.Combine(baseDir, rel));
            if (!File.Exists(fullPath))
            {
                session.AddDiagnostic(
                    DiagnosticSeverity.Warning,
                    $"清单引用的文件不存在：{item.File}",
                    code: "PACK_MISSING_FILE",
                    modId: modId,
                    sourceFile: fullPath);
                continue;
            }

            if (MatchesIgnore(fullPath, manifest.IgnorePatterns))
                continue;

            var kind = item.Kind.Trim().ToLowerInvariant() switch
            {
                "mergebundle" => ModOperationKind.MergeBundle,
                "replacebundle" => ModOperationKind.ReplaceBundle,
                "redirectaddressable" => ModOperationKind.RedirectAddressable,
                "addaddressable" => ModOperationKind.AddAddressable,
                "patchasset" => ModOperationKind.PatchAsset,
                _ => (ModOperationKind?)null
            };

            if (kind is null)
            {
                session.AddDiagnostic(
                    DiagnosticSeverity.Warning,
                    $"不支持的操作类型：{item.Kind}",
                    code: "PACK_UNKNOWN_OP",
                    modId: modId,
                    sourceFile: fullPath);
                continue;
            }

            ops.Add(new ModOperation
            {
                Kind = kind.Value,
                ModId = modId,
                Priority = manifest.Priority,
                SourceFile = fullPath,
                TargetBundleHint = item.Match?.BundleStem ?? item.TargetBundle,
                ContainerHints = item.Match?.Containers ?? new List<string>(),
                AddressableKeyHints = item.Match?.AddressableKeys ?? new List<string>(),
                AutoDetectTarget = item.Match?.AutoDetect ?? true,
                CabAlign = item.CabAlign,
                AddressableKey = item.AddressableKey,
                ReferenceKey = item.ReferenceKey,
                WrapType = item.WrapType,
                Container = item.Container,
                PatcherHint = item.Patcher,
                TargetAssetName = item.TargetAssetName
            });
        }

        return ops;
    }

    private static bool MatchesIgnore(string path, IEnumerable<string> patterns)
    {
        var fileName = Path.GetFileName(path);
        foreach (var pattern in patterns)
        {
            if (string.IsNullOrWhiteSpace(pattern)) continue;
            if (pattern.StartsWith("*.", StringComparison.Ordinal))
            {
                if (fileName.EndsWith(pattern[1..], StringComparison.OrdinalIgnoreCase))
                    return true;
            }
            else if (fileName.Equals(pattern, StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
        }
        return false;
    }
}
