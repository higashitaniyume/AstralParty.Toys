using AssetsTools.NET;
using AssetsTools.NET.Extra;
using AstralParty.Toys.AssetEngine.Bundles;
using AstralParty.Toys.AssetEngine.Catalog;
using AstralParty.Toys.AssetEngine.Layout;
using AstralParty.Toys.AssetEngine.Patchers;
using AstralParty.Toys.AssetEngine.Planners;

namespace AstralParty.Toys.AssetEngine.Engine;

public sealed record ModPackageInput(string Id, string Name, string DirectoryPath);

/// <summary>
/// 《吉星派对》Prism 资源替换引擎总控。
/// 负责：环境解析与备份 → 增量索引 → 模组规划/Dry-Run → 纯托管资源构建与合并 → 结构化 CAB 对齐 → 原子写回 Catalog。
/// </summary>
public sealed class AssetEngine
{
    private readonly IReadOnlyList<IAssetPatcher> _patchers;

    public AssetEngine(IEnumerable<IAssetPatcher>? patchers = null)
    {
        _patchers = patchers?.ToArray() ?? new IAssetPatcher[]
        {
            new BinPatcher(),
            new ProtoPatcher(),
            new FguiPatcher(),
            new WwisePatcher()
        };
    }

    /// <summary>
    /// 预检（Dry-Run）：扫描启用模组并匹配当前官方 Catalog/Bundle，不修改任何游戏目录与 Catalog 文件。
    /// </summary>
    public EnginePlanReport Plan(
        AstralGameLayout layout,
        IReadOnlyList<ModPackageInput> enabledMods,
        EngineSession session)
    {
        session.Checkpoint("plan-start");
        var (backupJson, backupBundle) = CatalogBackupStore.EnsureBackups(layout);
        var workspace = CatalogWorkspace.OpenFromSources(
            layout,
            backupJson,
            File.Exists(backupBundle) ? backupBundle : null,
            File.Exists(backupBundle) ? backupBundle : null);

        var officialBundles = workspace.EnumerateOfficialBundles();
        var indexer = CatalogIndexer.LoadOrCreate(layout.Prism.IndexFilePath(layout.CatalogVersion), layout.CatalogVersion);
        indexer.EnsureSynchronized(officialBundles, scanContentsNow: false, session);

        var rawOps = CollectOperations(enabledMods, workspace, session);
        var planned = new List<EnginePlannedOperation>();

        foreach (var op in rawOps)
        {
            session.Checkpoint(op.SourceFile);
            planned.Add(ResolveOperationForPlan(op, workspace, indexer, officialBundles, session));
        }

        indexer.SaveIfDirty();
        return new EnginePlanReport
        {
            CatalogVersion = layout.CatalogVersion,
            EnabledModCount = enabledMods.Count,
            Operations = planned,
            Diagnostics = session.SnapshotDiagnostics()
        };
    }

    /// <summary>
    /// 全量应用已启用模组；支持暂停、取消自动还原、异常隔离与增量产物缓存。
    /// </summary>
    public EngineApplyResult Apply(
        AstralGameLayout layout,
        IReadOnlyList<ModPackageInput> enabledMods,
        EngineSession session)
    {
        if (enabledMods.Count == 0)
            throw new InvalidOperationException("没有已启用的资源模组。");

        session.Report(EngineStage.BackingUp, 5, "检查并备份官方 Catalog", layout.CatalogVersion);
        var (backupJson, backupBundle) = CatalogBackupStore.EnsureBackups(layout);

        try
        {
            Directory.CreateDirectory(layout.Prism.WorkDirectory);
            var workspace = CatalogWorkspace.OpenFromSources(
                layout,
                backupJson,
                File.Exists(backupBundle) ? backupBundle : null,
                File.Exists(backupBundle) ? backupBundle : null);

            if (workspace.LoadedCatalogCount == 0)
                throw new InvalidOperationException("未能加载 Addressables catalog，请先启动一次游戏下载资源。");

            var officialBundles = workspace.EnumerateOfficialBundles();
            session.Report(EngineStage.Indexing, 10, "同步官方资源索引", $"{officialBundles.Count} 个官方 Bundle");
            var indexer = CatalogIndexer.LoadOrCreate(layout.Prism.IndexFilePath(layout.CatalogVersion), layout.CatalogVersion);
            indexer.EnsureSynchronized(officialBundles, scanContentsNow: false, session);

            session.Report(EngineStage.Planning, 30, "规划资源替换清单", $"{enabledMods.Count} 个启用模组");
            var operations = CollectOperations(enabledMods, workspace, session);

            var generatedDir = layout.Prism.GeneratedDirectory(layout.CatalogVersion);
            var wrappedDir = Path.Combine(generatedDir, "wrapped");
            var mergedDir = Path.Combine(generatedDir, "merged");
            var alignedDir = Path.Combine(generatedDir, "aligned");

            var builder = new AssetBundleBuilder(officialBundles, indexer);
            var aligner = new CabAligner();
            var merger = new BundleMerger();
            var mergeCache = BundleMergeCache.LoadOrCreate(layout.Prism.MergeCachePath(layout.CatalogVersion));

            var plannedReportOps = new List<EnginePlannedOperation>();
            var mergeGroups = new Dictionary<string, (OfficialBundleEntry Official, List<ModOperation> Mods, List<ModOperation> Patches)>(StringComparer.OrdinalIgnoreCase);
            var directBundleOps = new List<ModOperation>();
            var patchOps = new List<ModOperation>();
            var redirectOps = new List<ModOperation>();
            var addOps = new List<ModOperation>();

            foreach (var op in operations)
            {
                session.Checkpoint(op.SourceFile);
                switch (op.Kind)
                {
                    case ModOperationKind.MergeBundle:
                    case ModOperationKind.ReplaceBundle:
                        directBundleOps.Add(op);
                        break;
                    case ModOperationKind.PatchAsset:
                        patchOps.Add(op);
                        break;
                    case ModOperationKind.RedirectAddressable:
                        redirectOps.Add(op);
                        break;
                    case ModOperationKind.AddAddressable:
                        addOps.Add(op);
                        break;
                }
            }

            // 1. 解析 Patch 目标 Bundle（支持按资产名反查官方 Bundle）
            foreach (var p in patchOps)
            {
                var resolved = ResolvePatchTarget(p, workspace, indexer, officialBundles, session);
                if (resolved is null)
                {
                    plannedReportOps.Add(new EnginePlannedOperation
                    {
                        ModId = p.ModId,
                        Kind = "PatchAsset",
                        SourceFile = p.SourceFile,
                        TargetBundle = p.TargetBundleHint,
                        IsMatched = false,
                        MatchReason = "unmatched"
                    });
                    continue;
                }

                if (!mergeGroups.TryGetValue(resolved.PrimaryKey, out var group))
                {
                    var off = officialBundles.First(o => o.PrimaryKey.Equals(resolved.PrimaryKey, StringComparison.OrdinalIgnoreCase));
                    group = (off, new List<ModOperation>(), new List<ModOperation>());
                    mergeGroups[resolved.PrimaryKey] = group;
                }
                group.Patches.Add(p);
                plannedReportOps.Add(new EnginePlannedOperation
                {
                    ModId = p.ModId,
                    Kind = "PatchAsset",
                    SourceFile = p.SourceFile,
                    TargetBundle = resolved.PrimaryKey,
                    IsMatched = true,
                    MatchReason = "resolved"
                });
            }

            // 2. 解析 Bundle 替换/合并目标
            int matchedCount = 0;
            foreach (var b in directBundleOps)
            {
                session.Checkpoint(b.SourceFile);
                var match = indexer.MatchModBundle(b.SourceFile, b.TargetBundleHint, officialBundles, workspace, session);
                if (!match.Matched)
                {
                    session.AddDiagnostic(
                        DiagnosticSeverity.Warning,
                        $"未能匹配官方 Bundle：{Path.GetFileName(b.SourceFile)}",
                        code: "BUNDLE_UNMATCHED",
                        modId: b.ModId,
                        sourceFile: b.SourceFile);
                    plannedReportOps.Add(new EnginePlannedOperation
                    {
                        ModId = b.ModId,
                        Kind = b.Kind.ToString(),
                        SourceFile = b.SourceFile,
                        IsMatched = false,
                        MatchReason = match.MatchMethod
                    });
                    continue;
                }

                matchedCount++;
                var off = officialBundles.First(o => o.PrimaryKey.Equals(match.OfficialPrimaryKey, StringComparison.OrdinalIgnoreCase));
                if (!mergeGroups.TryGetValue(off.PrimaryKey, out var group))
                {
                    group = (off, new List<ModOperation>(), new List<ModOperation>());
                    mergeGroups[off.PrimaryKey] = group;
                }
                group.Mods.Add(b);

                plannedReportOps.Add(new EnginePlannedOperation
                {
                    ModId = b.ModId,
                    Kind = b.Kind.ToString(),
                    SourceFile = b.SourceFile,
                    TargetBundle = off.PrimaryKey,
                    IsMatched = true,
                    MatchReason = match.MatchMethod
                });
            }

            // 3. 包装散装图片/文本，并执行 Redirect / Add
            int wrappedAssets = 0;
            int totalRedirects = 0;
            int alignedBundles = 0;
            var followUpOps = new List<ModOperation>();

            session.Report(EngineStage.Building, 45, "处理散装资源与 Addressable 映射", "");
            foreach (var op in redirectOps)
            {
                session.Checkpoint(op.SourceFile);
                if (string.IsNullOrWhiteSpace(op.AddressableKey)) continue;

                var bundleFile = ResolveOrWrapBundle(op, builder, wrappedDir, session, ref wrappedAssets);
                if (bundleFile is null) continue;

                var (ok, count, _) = workspace.RedirectTarget(
                    op.AddressableKey,
                    bundleFile,
                    op.Container,
                    op.DependencyFilter,
                    op.CabAlign ? aligner : null,
                    alignedDir,
                    session);

                if (ok) totalRedirects += count;
                else session.AddDiagnostic(DiagnosticSeverity.Warning, $"目标 Addressable 不存在：{op.AddressableKey}", code: "ADDRESSABLE_NOT_FOUND", modId: op.ModId, sourceFile: op.SourceFile, target: op.AddressableKey);

                plannedReportOps.Add(new EnginePlannedOperation
                {
                    ModId = op.ModId,
                    Kind = "RedirectAddressable",
                    SourceFile = op.SourceFile,
                    TargetAddressableKey = op.AddressableKey,
                    IsMatched = ok,
                    MatchReason = ok ? "addressable_key" : "missing_key"
                });
            }

            foreach (var op in addOps)
            {
                session.Checkpoint(op.SourceFile);
                if (string.IsNullOrWhiteSpace(op.AddressableKey)) continue;

                var bundleFile = ResolveOrWrapBundle(op, builder, wrappedDir, session, ref wrappedAssets);
                if (bundleFile is null) continue;

                var ok = workspace.AddOrOverwriteAddressable(
                    op.AddressableKey,
                    bundleFile,
                    op.Container,
                    op.ReferenceKey,
                    op.CabAlign ? aligner : null,
                    alignedDir,
                    session);

                if (ok) totalRedirects++;
                plannedReportOps.Add(new EnginePlannedOperation
                {
                    ModId = op.ModId,
                    Kind = "AddAddressable",
                    SourceFile = op.SourceFile,
                    TargetAddressableKey = op.AddressableKey,
                    IsMatched = ok,
                    MatchReason = ok ? "added_key" : "skipped_existing_or_no_ref"
                });
            }

            // 4. 按官方 Bundle 分组合并（单包失败隔离）
            int mergedBundles = 0;
            int groupIndex = 0;
            int groupTotal = Math.Max(1, mergeGroups.Count);

            foreach (var (_, group) in mergeGroups)
            {
                groupIndex++;
                session.Checkpoint(group.Official.PrimaryKey);
                int pct = 55 + (int)(35.0 * groupIndex / groupTotal);
                session.Report(EngineStage.Merging, pct, "合并与对齐 Bundle", $"{groupIndex}/{groupTotal}: {group.Official.Stem}");

                try
                {
                    // 单模组且无需 Patch 且类型为 ReplaceBundle 时可直接 CAB 对齐整包替换
                    if (group.Mods.Count == 1
                        && group.Patches.Count == 0
                        && group.Mods[0].Kind == ModOperationKind.ReplaceBundle)
                    {
                        var single = group.Mods[0];
                        var (_, count, _) = workspace.RedirectTarget(
                            group.Official.PrimaryKey,
                            single.SourceFile,
                            null,
                            null,
                            single.CabAlign ? aligner : null,
                            alignedDir,
                            session);
                        totalRedirects += count;
                        if (single.CabAlign) alignedBundles++;
                        continue;
                    }

                    var modInputs = group.Mods.Select(m => m.SourceFile).ToList();
                    var patchInputs = group.Patches.Select(p => p.SourceFile).ToList();
                    var allInputs = new List<string> { group.Official.DiskPath };
                    allInputs.AddRange(modInputs);
                    allInputs.AddRange(patchInputs);

                    var signature = BundleMergeCache.ComputeInputSignature(allInputs);
                    var outputPath = Path.Combine(mergedDir, group.Official.Stem + ".bundle");

                    string finalBundlePath;
                    IReadOnlyList<MergeConflictRecord> conflicts;

                    if (group.Patches.All(p => !string.Equals(p.PatcherHint, "fgui", StringComparison.OrdinalIgnoreCase))
                        && mergeCache.TryGetReusableOutput(group.Official.PrimaryKey, signature, out var cachedOut, out var cachedConflicts))
                    {
                        finalBundlePath = cachedOut;
                        conflicts = cachedConflicts;
                    }
                    else
                    {
                        var outcome = merger.Merge(
                            group.Official.DiskPath,
                            modInputs,
                            outputPath,
                            session,
                            specialAssetMerger: WwisePatcher.TryMergeSoundBank,
                            postPatch: group.Patches.Count > 0
                                ? (mgr, bun, assets, _) => ApplyAssetPatchers(mgr, assets, group.Patches, followUpOps, session)
                                : null);

                        if (!outcome.Success)
                        {
                            // 若合并无法进行（例如流结构差异），退化为重定向第一个兼容模组包并告警
                            if (modInputs.Count > 0)
                            {
                                var fallback = modInputs[0];
                                var (_, cnt, _) = workspace.RedirectTarget(
                                    group.Official.PrimaryKey,
                                    fallback,
                                    null,
                                    null,
                                    aligner,
                                    alignedDir,
                                    session);
                                totalRedirects += cnt;
                                session.AddDiagnostic(
                                    DiagnosticSeverity.Warning,
                                    $"Bundle {group.Official.Stem} 无法增量合并，已退化为直接重定向首包。",
                                    code: "MERGE_FALLBACK_REDIRECT",
                                    sourceFile: fallback,
                                    target: group.Official.PrimaryKey);
                            }
                            continue;
                        }

                        finalBundlePath = outcome.OutputPath;
                        conflicts = outcome.Conflicts;
                        mergeCache.Record(group.Official.PrimaryKey, signature, finalBundlePath, conflicts);
                        mergedBundles++;
                    }

                    foreach (var c in conflicts)
                    {
                        session.AddDiagnostic(
                            DiagnosticSeverity.Warning,
                            $"合并 {group.Official.Stem} 时资产 {c.AssetName} 与前序模组冲突（已跳过后序覆盖）。",
                            code: "MERGE_ASSET_CONFLICT",
                            sourceFile: c.IncomingFile,
                            target: c.AssetName);
                    }

                    var (_, rCount, _) = workspace.RedirectTarget(
                        group.Official.PrimaryKey,
                        finalBundlePath,
                        null,
                        null,
                        null,
                        null,
                        session);
                    totalRedirects += rCount;
                }
                catch (OperationCanceledException)
                {
                    throw;
                }
                catch (Exception ex)
                {
                    session.AddDiagnostic(
                        DiagnosticSeverity.Error,
                        $"处理 {group.Official.Stem} 失败，已隔离跳过：{ex.Message}",
                        code: "BUNDLE_ISOLATED_ERROR",
                        target: group.Official.PrimaryKey);
                }
            }

            // 处理 Patcher（例如 FGUI）附带产出的新增图集资产
            foreach (var fu in followUpOps)
            {
                var bundleFile = ResolveOrWrapBundle(fu, builder, wrappedDir, session, ref wrappedAssets);
                if (bundleFile is null || string.IsNullOrWhiteSpace(fu.AddressableKey)) continue;
                if (workspace.AddOrOverwriteAddressable(fu.AddressableKey, bundleFile, fu.Container, fu.ReferenceKey, aligner, alignedDir, session))
                    totalRedirects++;
            }

            session.Report(EngineStage.Committing, 93, "写入并校验 Catalog", layout.CatalogVersion);
            workspace.CommitAtomic();
            indexer.SaveIfDirty();
            mergeCache.SaveIfDirty();

            var diagnostics = session.SnapshotDiagnostics();
            var errors = diagnostics.Count(d => d.Severity == DiagnosticSeverity.Error);
            var warnings = diagnostics.Count(d => d.Severity == DiagnosticSeverity.Warning);

            session.Report(EngineStage.Completed, 100, "应用完成", $"重定向 {totalRedirects} 处", phase: "done", canPause: false, canCancel: false);
            return new EngineApplyResult
            {
                CatalogVersion = layout.CatalogVersion,
                Redirects = totalRedirects,
                AppliedModCount = enabledMods.Count,
                MergedBundles = mergedBundles,
                WrappedAssets = wrappedAssets,
                AlignedBundles = alignedBundles,
                Errors = errors,
                Warnings = warnings,
                Diagnostics = diagnostics,
                Plan = new EnginePlanReport
                {
                    CatalogVersion = layout.CatalogVersion,
                    EnabledModCount = enabledMods.Count,
                    Operations = plannedReportOps,
                    Diagnostics = diagnostics
                }
            };
        }
        catch (OperationCanceledException)
        {
            session.Report(EngineStage.Cancelled, 100, "已取消并还原", "", phase: "cancelled", canPause: false, canCancel: false);
            CatalogBackupStore.RestoreFiles(layout, backupJson, backupBundle);
            throw;
        }
        catch
        {
            CatalogBackupStore.RestoreFiles(layout, backupJson, backupBundle);
            throw;
        }
        finally
        {
            TryDeleteDirectory(layout.Prism.WorkDirectory);
        }
    }

    public void Restore(AstralGameLayout layout) => CatalogBackupStore.RestoreFromBackup(layout);

    /// <summary>
    /// 针对一个已解压的模组包目录自动匹配官方资源并生成语义化的 <see cref="AstralPackManifest"/>（<c>prism-pack.json</c>）。
    /// </summary>
    public AstralPackManifest GenerateManifestForDirectory(
        AstralGameLayout layout,
        string modId,
        string modName,
        string packageDirectory,
        EngineSession session)
    {
        var (backupJson, backupBundle) = CatalogBackupStore.EnsureBackups(layout);
        var workspace = CatalogWorkspace.OpenFromSources(
            layout,
            backupJson,
            File.Exists(backupBundle) ? backupBundle : null,
            File.Exists(backupBundle) ? backupBundle : null);

        var officialBundles = workspace.EnumerateOfficialBundles();
        var indexer = CatalogIndexer.LoadOrCreate(layout.Prism.IndexFilePath(layout.CatalogVersion), layout.CatalogVersion);
        indexer.EnsureSynchronized(officialBundles, scanContentsNow: false, session);

        var ops = CollectOperations(new[] { new ModPackageInput(modId, modName, packageDirectory) }, workspace, session);
        var manifest = new AstralPackManifest
        {
            SchemaVersion = 1,
            Id = modId,
            Name = modName,
            Version = "1.0.0",
            TargetGameVersion = layout.CatalogVersion,
            Priority = 100
        };

        var rootFull = Path.GetFullPath(packageDirectory).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        foreach (var op in ops)
        {
            var relPath = op.SourceFile.StartsWith(rootFull, StringComparison.OrdinalIgnoreCase)
                ? op.SourceFile[rootFull.Length..].Replace('\\', '/')
                : Path.GetFileName(op.SourceFile);

            if (op.Kind is ModOperationKind.MergeBundle or ModOperationKind.ReplaceBundle)
            {
                var sig = CatalogIndexer.ReadBundleSignature(op.SourceFile, session.WorkDirectory);
                var match = indexer.MatchModBundle(op.SourceFile, op.TargetBundleHint, officialBundles, workspace, session);
                var containers = sig?.Containers
                    .Select(c => c.ContainerPath)
                    .Where(p => !string.IsNullOrWhiteSpace(p))
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .Take(16)
                    .ToList() ?? new List<string>();

                manifest.Operations.Add(new PrismPackOperation
                {
                    Kind = op.Kind == ModOperationKind.ReplaceBundle ? "replaceBundle" : "mergeBundle",
                    File = relPath,
                    CabAlign = true,
                    Match = new PrismBundleMatchHint
                    {
                        BundleStem = match.Matched ? CatalogWorkspace.Stem(match.OfficialPrimaryKey) : null,
                        AddressableKeys = match.ChangedAssetKeys.Take(16).ToList(),
                        Containers = containers,
                        AutoDetect = true
                    }
                });
            }
            else if (op.Kind == ModOperationKind.RedirectAddressable)
            {
                manifest.Operations.Add(new PrismPackOperation
                {
                    Kind = "redirectAddressable",
                    File = relPath,
                    AddressableKey = op.AddressableKey,
                    WrapType = op.WrapType,
                    Container = op.Container,
                    CabAlign = true
                });
            }
            else if (op.Kind == ModOperationKind.AddAddressable)
            {
                manifest.Operations.Add(new PrismPackOperation
                {
                    Kind = "addAddressable",
                    File = relPath,
                    AddressableKey = op.AddressableKey,
                    ReferenceKey = op.ReferenceKey,
                    WrapType = op.WrapType,
                    Container = op.Container,
                    CabAlign = true
                });
            }
            else if (op.Kind == ModOperationKind.PatchAsset)
            {
                manifest.Operations.Add(new PrismPackOperation
                {
                    Kind = "patchAsset",
                    File = relPath,
                    Patcher = op.PatcherHint,
                    TargetAssetName = op.TargetAssetName,
                    TargetBundle = op.TargetBundleHint
                });
            }
        }

        indexer.SaveIfDirty();
        return manifest;
    }

    private List<ModOperation> CollectOperations(
        IReadOnlyList<ModPackageInput> mods,
        CatalogWorkspace workspace,
        EngineSession session)
    {
        var astralPlanner = new AstralPackPlanner();
        var rmlPlanner = new LegacyRmlPlanner(workspace);
        var all = new List<ModOperation>();

        foreach (var mod in mods)
        {
            if (!Directory.Exists(mod.DirectoryPath)) continue;
            var ops = astralPlanner.CanPlan(mod.DirectoryPath)
                ? astralPlanner.Plan(mod.Id, mod.DirectoryPath, session)
                : rmlPlanner.Plan(mod.Id, mod.DirectoryPath, session);
            all.AddRange(ops);
        }

        return all.OrderBy(o => o.Priority).ToList();
    }

    private static EnginePlannedOperation ResolveOperationForPlan(
        ModOperation op,
        CatalogWorkspace workspace,
        CatalogIndexer indexer,
        IReadOnlyList<OfficialBundleEntry> officialBundles,
        EngineSession session)
    {
        if (op.Kind is ModOperationKind.MergeBundle or ModOperationKind.ReplaceBundle)
        {
            var match = indexer.MatchModBundle(op.SourceFile, op.TargetBundleHint, officialBundles, workspace, session);
            return new EnginePlannedOperation
            {
                ModId = op.ModId,
                Kind = op.Kind.ToString(),
                SourceFile = op.SourceFile,
                TargetBundle = match.Matched ? match.OfficialPrimaryKey : null,
                IsMatched = match.Matched,
                MatchReason = match.MatchMethod
            };
        }

        if (op.Kind == ModOperationKind.RedirectAddressable)
        {
            var ok = !string.IsNullOrWhiteSpace(op.AddressableKey) && workspace.HasAddressable(op.AddressableKey);
            return new EnginePlannedOperation
            {
                ModId = op.ModId,
                Kind = "RedirectAddressable",
                SourceFile = op.SourceFile,
                TargetAddressableKey = op.AddressableKey,
                IsMatched = ok,
                MatchReason = ok ? "addressable_key" : "missing_key"
            };
        }

        if (op.Kind == ModOperationKind.AddAddressable)
        {
            return new EnginePlannedOperation
            {
                ModId = op.ModId,
                Kind = "AddAddressable",
                SourceFile = op.SourceFile,
                TargetAddressableKey = op.AddressableKey,
                IsMatched = !string.IsNullOrWhiteSpace(op.AddressableKey),
                MatchReason = "new_key"
            };
        }

        var patchTarget = ResolvePatchTarget(op, workspace, indexer, officialBundles, session);
        return new EnginePlannedOperation
        {
            ModId = op.ModId,
            Kind = "PatchAsset",
            SourceFile = op.SourceFile,
            TargetBundle = patchTarget?.PrimaryKey,
            IsMatched = patchTarget is not null,
            MatchReason = patchTarget is not null ? "patch_target" : "unmatched"
        };
    }

    private static IndexedOfficialBundle? ResolvePatchTarget(
        ModOperation op,
        CatalogWorkspace workspace,
        CatalogIndexer indexer,
        IReadOnlyList<OfficialBundleEntry> officialBundles,
        EngineSession session)
    {
        if (!string.IsNullOrWhiteSpace(op.TargetBundleHint))
        {
            var direct = indexer.FindByKeyOrStem(op.TargetBundleHint);
            if (direct is not null) return direct;
        }

        if (string.IsNullOrWhiteSpace(op.TargetAssetName)) return null;
        indexer.EnsureSynchronized(officialBundles, scanContentsNow: true, session);

        var matches = indexer.Bundles.Values
            .Where(b => b.Containers.Any(c =>
                string.Equals(c.AssetName, op.TargetAssetName, StringComparison.OrdinalIgnoreCase)
                && (string.IsNullOrWhiteSpace(op.Container) || string.Equals(c.ContainerPath, op.Container, StringComparison.OrdinalIgnoreCase))))
            .ToList();

        if (matches.Count == 1) return matches[0];
        if (matches.Count > 1)
        {
            session.AddDiagnostic(
                DiagnosticSeverity.Error,
                $"补丁资产 {op.TargetAssetName} 匹配到多个 Bundle，请明确指定目标 Bundle。",
                code: "PATCH_AMBIGUOUS",
                modId: op.ModId,
                sourceFile: op.SourceFile);
        }
        return null;
    }

    private static string? ResolveOrWrapBundle(
        ModOperation op,
        AssetBundleBuilder builder,
        string wrappedDir,
        EngineSession session,
        ref int wrappedCount)
    {
        if (string.IsNullOrWhiteSpace(op.WrapType))
            return File.Exists(op.SourceFile) ? op.SourceFile : null;

        try
        {
            if (op.WrapType.Equals("image", StringComparison.OrdinalIgnoreCase))
            {
                wrappedCount++;
                return builder.BuildImageBundle(op.SourceFile, op.AddressableKey, wrappedDir, session);
            }
            if (op.WrapType.Equals("text", StringComparison.OrdinalIgnoreCase))
            {
                wrappedCount++;
                return builder.BuildTextBundle(op.SourceFile, op.AddressableKey, wrappedDir, session);
            }

            session.AddDiagnostic(
                DiagnosticSeverity.Warning,
                $"不支持的包装类型：{op.WrapType}",
                code: "WRAP_UNSUPPORTED",
                modId: op.ModId,
                sourceFile: op.SourceFile);
            return null;
        }
        catch (Exception ex)
        {
            session.AddDiagnostic(
                DiagnosticSeverity.Error,
                $"打包资源失败 ({op.AddressableKey})：{ex.Message}",
                code: "WRAP_BUILD_FAIL",
                modId: op.ModId,
                sourceFile: op.SourceFile);
            return null;
        }
    }

    private void ApplyAssetPatchers(
        AssetsManager manager,
        AssetsFileInstance[] assets,
        List<ModOperation> patchOps,
        List<ModOperation> followUpOps,
        EngineSession session)
    {
        foreach (var af in assets)
        {
            if (af is null) continue;
            foreach (var info in af.file.AssetInfos)
            {
                if (info.TypeId == (int)AssetClassID.AssetBundle) continue;
                var field = manager.GetBaseField(af, info);
                var nameField = field?["m_Name"];
                if (nameField is null || nameField.IsDummy) continue;
                var assetName = nameField.AsString ?? "";

                var matched = patchOps
                    .Where(p => string.Equals(p.TargetAssetName, assetName, StringComparison.OrdinalIgnoreCase))
                    .GroupBy(p => Path.GetExtension(p.SourceFile), StringComparer.OrdinalIgnoreCase);

                foreach (var group in matched)
                {
                    var patcher = _patchers.FirstOrDefault(p => p.CanHandleExtension(group.Key));
                    if (patcher is null) continue;

                    var files = group.Select(g => g.SourceFile).ToArray();
                    var followUps = patcher.ApplyPatches(manager, af, info, files, group.First().Priority, session);
                    foreach (var fu in followUps)
                    {
                        followUpOps.Add(new ModOperation
                        {
                            Kind = ModOperationKind.AddAddressable,
                            ModId = group.First().ModId,
                            Priority = fu.Priority,
                            SourceFile = fu.FilePath,
                            AddressableKey = fu.AssetName,
                            ReferenceKey = fu.ReferenceKey,
                            WrapType = "image",
                            Container = "d",
                            CabAlign = true
                        });
                    }
                }
            }
        }
    }

    private static void TryDeleteDirectory(string path)
    {
        try { if (Directory.Exists(path)) Directory.Delete(path, true); } catch { }
    }
}
