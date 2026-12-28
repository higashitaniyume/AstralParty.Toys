using System.Text.Json;
using AstralParty.Toys.AssetEngine.Catalog;
using AstralParty.Toys.AssetEngine.Engine;

namespace AstralParty.Toys.AssetEngine.Planners;

/// <summary>
/// 只读兼容传统 RML 格式模组包（<c>mod.json</c>、<c>replace.txt</c>、散装 <c>.bundle</c> / 图片 / 文本 / <c>*.patch.*</c> / 嵌套 ZIP）。
/// 明确跳过 <c>*.bak</c> 等备份残留，避免将 UABEA 残留的备份包当成模组处理。
/// </summary>
public sealed class LegacyRmlPlanner : IPackagePlanner
{
    private sealed class LegacyModJson
    {
        public string? Name { get; set; }
        public string? Version { get; set; }
        public string? BaseDir { get; set; }
        public List<string>? Patch { get; set; }
        public List<LegacyBundleItem>? Bundle { get; set; }
        public List<LegacyAddItem>? Add { get; set; }
        public List<LegacyRedirectItem>? Redirect { get; set; }
    }

    private sealed class LegacyBundleItem
    {
        public string Target { get; set; } = "";
        public string File { get; set; } = "";
    }

    private sealed class LegacyAddItem
    {
        public string Name { get; set; } = "";
        public string File { get; set; } = "";
        public string? WrapType { get; set; }
        public string? Container { get; set; }
        public string Reference { get; set; } = "";
    }

    private sealed class LegacyRedirectItem
    {
        public string Name { get; set; } = "";
        public string File { get; set; } = "";
        public string? WrapType { get; set; }
        public string? Container { get; set; }
    }

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private static readonly HashSet<string> ImageExts = new(StringComparer.OrdinalIgnoreCase)
        { ".png", ".jpg", ".jpeg", ".gif", ".bmp" };

    private static readonly HashSet<string> TextExts = new(StringComparer.OrdinalIgnoreCase)
        { ".txt", ".text" };

    private static readonly HashSet<string> PatchExts = new(StringComparer.OrdinalIgnoreCase)
        { ".bin", ".proto", ".fgui", ".bnk" };

    private readonly CatalogWorkspace _workspace;

    public LegacyRmlPlanner(CatalogWorkspace workspace)
    {
        _workspace = workspace;
    }

    public bool CanPlan(string packageDirectory) => Directory.Exists(packageDirectory);

    public IReadOnlyList<ModOperation> Plan(string modId, string packageDirectory, EngineSession session)
    {
        var ops = new List<ModOperation>();
        ScanDirectory(modId, packageDirectory, priority: 100, ops, session);
        return ops;
    }

    private void ScanDirectory(
        string modId,
        string dir,
        int priority,
        List<ModOperation> ops,
        EngineSession session)
    {
        session.Checkpoint(dir);

        var prioFile = File.Exists(Path.Combine(dir, "priority.txt"))
            ? Path.Combine(dir, "priority.txt")
            : File.Exists(Path.Combine(dir, "优先级.txt"))
                ? Path.Combine(dir, "优先级.txt")
                : null;
        if (prioFile is not null && int.TryParse(File.ReadAllText(prioFile).Trim(), out var parsedPrio))
            priority = parsedPrio;

        var replaceTxt = Path.Combine(dir, "replace.txt");
        if (File.Exists(replaceTxt))
        {
            ParseReplaceTxt(modId, replaceTxt, priority, ops, session);
            return;
        }

        var modJson = Path.Combine(dir, "mod.json");
        if (File.Exists(modJson))
        {
            ParseModJson(modId, modJson, priority, ops, session);
            return;
        }

        var files = Directory.GetFiles(dir);
        Array.Sort(files, StringComparer.OrdinalIgnoreCase);
        foreach (var file in files)
        {
            session.Checkpoint(file);
            var fileName = Path.GetFileName(file);
            var ext = Path.GetExtension(file);

            // 明确忽略编辑器残留备份文件与市场分发元数据/许可证文档
            if (fileName.EndsWith(".bak", StringComparison.OrdinalIgnoreCase)
                || IsPackageDocumentationOrMetadata(fileName))
            {
                if (fileName.EndsWith(".bak", StringComparison.OrdinalIgnoreCase))
                {
                    session.AddDiagnostic(
                        DiagnosticSeverity.Info,
                        $"已忽略备份文件：{fileName}",
                        code: "SKIP_BACKUP_FILE",
                        modId: modId,
                        sourceFile: file);
                }
                continue;
            }

            if (ext.Equals(".zip", StringComparison.OrdinalIgnoreCase))
            {
                try
                {
                    var extracted = ArchiveExtractor.ExtractToWorkDirectory(file, session.WorkDirectory, session);
                    if (!string.IsNullOrEmpty(extracted))
                        ScanDirectory(modId, extracted, priority, ops, session);
                }
                catch (Exception ex)
                {
                    session.AddDiagnostic(
                        DiagnosticSeverity.Warning,
                        $"解压嵌套压缩包失败：{fileName} ({ex.Message})",
                        code: "NESTED_ZIP_FAIL",
                        modId: modId,
                        sourceFile: file);
                }
                continue;
            }

            if (ext.Equals(".bundle", StringComparison.OrdinalIgnoreCase)
                || fileName.Equals("__data", StringComparison.OrdinalIgnoreCase))
            {
                ops.Add(new ModOperation
                {
                    Kind = ModOperationKind.MergeBundle,
                    ModId = modId,
                    Priority = priority,
                    SourceFile = file,
                    AutoDetectTarget = true,
                    CabAlign = true
                });
                continue;
            }

            if (TryParseCommonPatch(modId, file, priority, out var patchOp))
            {
                ops.Add(patchOp!);
                continue;
            }

            if (TryParseWrappableLooseFile(modId, file, priority, out var wrapOp))
            {
                ops.Add(wrapOp!);
            }
        }

        var subDirs = Directory.GetDirectories(dir);
        Array.Sort(subDirs, StringComparer.OrdinalIgnoreCase);
        foreach (var sub in subDirs)
        {
            var subName = Path.GetFileName(sub);
            if (subName.Equals("_generated", StringComparison.OrdinalIgnoreCase)
                || subName.Equals("previews", StringComparison.OrdinalIgnoreCase)
                || subName.StartsWith('.'))
                continue;

            ScanDirectory(modId, sub, priority, ops, session);
        }
    }

    private static void ParseReplaceTxt(
        string modId,
        string txtPath,
        int priority,
        List<ModOperation> ops,
        EngineSession session)
    {
        var baseDir = Path.GetDirectoryName(txtPath) ?? "";
        foreach (var line in File.ReadAllLines(txtPath))
        {
            var trimmed = line.Trim();
            if (trimmed.Length == 0 || trimmed.StartsWith('#')) continue;

            var parts = trimmed.Split(':');
            if (parts.Length < 2) continue;

            var name = parts[0].Trim();
            var bundleRel = parts[1].Trim();
            var req = parts.Length < 3 ? bundleRel : parts[2].Trim();
            var container = parts.Length < 4 ? "" : parts[3].Trim();
            var file = Path.GetFullPath(Path.Combine(baseDir, bundleRel));

            if (!File.Exists(file))
            {
                session.AddDiagnostic(
                    DiagnosticSeverity.Warning,
                    $"replace.txt 指向的文件不存在：{bundleRel}",
                    code: "REPLACETXT_MISSING_FILE",
                    modId: modId,
                    sourceFile: txtPath,
                    target: name);
                continue;
            }

            if (name.EndsWith(".bundle", StringComparison.OrdinalIgnoreCase))
            {
                ops.Add(new ModOperation
                {
                    Kind = ModOperationKind.MergeBundle,
                    ModId = modId,
                    Priority = priority,
                    SourceFile = file,
                    TargetBundleHint = name,
                    AutoDetectTarget = true,
                    CabAlign = true
                });
            }
            else
            {
                ops.Add(new ModOperation
                {
                    Kind = ModOperationKind.RedirectAddressable,
                    ModId = modId,
                    Priority = priority,
                    SourceFile = file,
                    AddressableKey = name,
                    Container = container,
                    DependencyFilter = req,
                    CabAlign = true
                });
            }
        }
    }

    private static void ParseModJson(
        string modId,
        string jsonPath,
        int priority,
        List<ModOperation> ops,
        EngineSession session)
    {
        LegacyModJson? model;
        try
        {
            model = JsonSerializer.Deserialize<LegacyModJson>(File.ReadAllText(jsonPath), JsonOptions);
        }
        catch (Exception ex)
        {
            session.AddDiagnostic(
                DiagnosticSeverity.Error,
                $"解析 mod.json 失败：{ex.Message}",
                code: "MODJSON_INVALID",
                modId: modId,
                sourceFile: jsonPath);
            return;
        }
        if (model is null) return;

        var baseDir = Path.GetDirectoryName(jsonPath) ?? "";
        if (!string.IsNullOrWhiteSpace(model.BaseDir))
            baseDir = Path.Combine(baseDir, model.BaseDir);

        if (model.Patch is not null)
        {
            foreach (var p in model.Patch)
            {
                var file = Path.GetFullPath(Path.Combine(baseDir, p));
                if (!File.Exists(file))
                {
                    session.AddDiagnostic(
                        DiagnosticSeverity.Warning,
                        $"mod.json 指向的补丁文件不存在：{p}",
                        code: "MODJSON_MISSING_FILE",
                        modId: modId,
                        sourceFile: jsonPath);
                    continue;
                }
                if (TryParseCommonPatch(modId, file, priority, out var op))
                    ops.Add(op!);
            }
        }

        if (model.Bundle is not null)
        {
            foreach (var b in model.Bundle)
            {
                var file = Path.GetFullPath(Path.Combine(baseDir, b.File));
                if (!File.Exists(file))
                {
                    session.AddDiagnostic(
                        DiagnosticSeverity.Warning,
                        $"mod.json 指向的 Bundle 文件不存在：{b.File}",
                        code: "MODJSON_MISSING_FILE",
                        modId: modId,
                        sourceFile: jsonPath,
                        target: b.Target);
                    continue;
                }
                ops.Add(new ModOperation
                {
                    Kind = ModOperationKind.MergeBundle,
                    ModId = modId,
                    Priority = priority,
                    SourceFile = file,
                    TargetBundleHint = b.Target,
                    AutoDetectTarget = true,
                    CabAlign = true
                });
            }
        }

        if (model.Redirect is not null)
        {
            foreach (var r in model.Redirect)
            {
                var file = Path.GetFullPath(Path.Combine(baseDir, r.File));
                if (!File.Exists(file))
                {
                    session.AddDiagnostic(
                        DiagnosticSeverity.Warning,
                        $"mod.json 指向的重定向文件不存在：{r.File}",
                        code: "MODJSON_MISSING_FILE",
                        modId: modId,
                        sourceFile: jsonPath,
                        target: r.Name);
                    continue;
                }
                ops.Add(new ModOperation
                {
                    Kind = ModOperationKind.RedirectAddressable,
                    ModId = modId,
                    Priority = priority,
                    SourceFile = file,
                    AddressableKey = r.Name,
                    WrapType = r.WrapType,
                    Container = r.Container,
                    CabAlign = true
                });
            }
        }

        if (model.Add is not null)
        {
            foreach (var a in model.Add)
            {
                var file = Path.GetFullPath(Path.Combine(baseDir, a.File));
                if (!File.Exists(file))
                {
                    session.AddDiagnostic(
                        DiagnosticSeverity.Warning,
                        $"mod.json 指向的新增文件不存在：{a.File}",
                        code: "MODJSON_MISSING_FILE",
                        modId: modId,
                        sourceFile: jsonPath,
                        target: a.Name);
                    continue;
                }
                ops.Add(new ModOperation
                {
                    Kind = ModOperationKind.AddAddressable,
                    ModId = modId,
                    Priority = priority,
                    SourceFile = file,
                    AddressableKey = a.Name,
                    ReferenceKey = a.Reference,
                    WrapType = a.WrapType,
                    Container = a.Container,
                    CabAlign = true
                });
            }
        }
    }

    private bool TryParseWrappableLooseFile(string modId, string file, int priority, out ModOperation? op)
    {
        op = null;
        var ext = Path.GetExtension(file);
        string? wrapType = ImageExts.Contains(ext) ? "image" : TextExts.Contains(ext) ? "text" : null;
        if (wrapType is null) return false;

        var stem = Path.GetFileNameWithoutExtension(file);
        string targetKey = stem;
        string? refKey = null;
        if (stem.Contains('@', StringComparison.Ordinal))
        {
            var parts = stem.Split('@', 2);
            targetKey = parts[0];
            refKey = parts[1];
        }
        else if (!_workspace.HasAddressable(targetKey))
        {
            return false;
        }

        op = new ModOperation
        {
            Kind = string.IsNullOrEmpty(refKey) ? ModOperationKind.RedirectAddressable : ModOperationKind.AddAddressable,
            ModId = modId,
            Priority = priority,
            SourceFile = file,
            AddressableKey = targetKey,
            ReferenceKey = refKey,
            WrapType = wrapType,
            Container = wrapType == "image" ? "d" : "2",
            CabAlign = true
        };
        return true;
    }

    private static bool TryParseCommonPatch(string modId, string file, int priority, out ModOperation? op)
    {
        op = null;
        var ext = Path.GetExtension(file);
        if (!PatchExts.Contains(ext)) return false;

        var stem = Path.GetFileNameWithoutExtension(file);
        if (!stem.EndsWith(".patch", StringComparison.OrdinalIgnoreCase)) return false;

        var body = stem[..^".patch".Length];
        var parts = (body + "@@").Split('@');
        if (parts.Length < 2 || string.IsNullOrWhiteSpace(parts[1])) return false;

        op = new ModOperation
        {
            Kind = ModOperationKind.PatchAsset,
            ModId = modId,
            Priority = priority,
            SourceFile = file,
            TargetAssetName = parts[0].Trim(),
            TargetBundleHint = parts[1].Trim(),
            Container = parts.Length > 2 ? parts[2].Trim() : "",
            PatcherHint = ext.TrimStart('.').ToLowerInvariant()
        };
        return true;
    }

    private static bool IsPackageDocumentationOrMetadata(string fileName)
        => fileName.Equals("resource.json", StringComparison.OrdinalIgnoreCase)
           || fileName.Equals("LICENSE", StringComparison.OrdinalIgnoreCase)
           || fileName.StartsWith("LICENSE.", StringComparison.OrdinalIgnoreCase)
           || fileName.Equals("COPYING", StringComparison.OrdinalIgnoreCase)
           || fileName.StartsWith("COPYING.", StringComparison.OrdinalIgnoreCase)
           || fileName.Equals("README", StringComparison.OrdinalIgnoreCase)
           || fileName.StartsWith("README.", StringComparison.OrdinalIgnoreCase)
           || fileName.Equals("CHANGELOG", StringComparison.OrdinalIgnoreCase)
           || fileName.StartsWith("CHANGELOG.", StringComparison.OrdinalIgnoreCase);
}
