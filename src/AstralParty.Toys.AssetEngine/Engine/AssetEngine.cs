using System.Collections.Concurrent;
using System.Diagnostics;
using AssetsTools.NET;
using AssetsTools.NET.Extra;
using AstralParty.Toys.AssetEngine.Bundles;
using AstralParty.Toys.AssetEngine.Catalog;
using AstralParty.Toys.AssetEngine.Layout;
using AstralParty.Toys.AssetEngine.Patchers;
using AstralParty.Toys.AssetEngine.Planners;
using Microsoft.Extensions.Logging;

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

        var modNames = enabledMods.ToDictionary(m => m.Id, m => m.Name, StringComparer.OrdinalIgnoreCase);
        var rawOps = CollectOperations(enabledMods, workspace, session);
        var planned = new List<EnginePlannedOperation>();
        var mismatchStats = new Dictionary<string, (HashSet<string> ModVersions, HashSet<string> GameVersions, int Count)>(StringComparer.OrdinalIgnoreCase);

        foreach (var op in rawOps)
        {
            session.Checkpoint(op.SourceFile);
            planned.Add(ResolveOperationForPlan(op, workspace, indexer, officialBundles, session, mismatchStats));
        }

        EmitUnityVersionMismatchWarnings(mismatchStats, modNames, session, isPlanOnly: true);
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

        var sw = Stopwatch.StartNew();
        session.Report(EngineStage.BackingUp, 5, "检查并备份官方 Catalog", layout.CatalogVersion,
            logMessage: $"[步骤 1/6] 检查并备份官方 Catalog（版本 {layout.CatalogVersion}）…");
        var (backupJson, backupBundle) = CatalogBackupStore.EnsureBackups(layout);

        try
        {
            Directory.CreateDirectory(layout.Prism.WorkDirectory);
            session.Report(EngineStage.Indexing, 8, "加载官方 Catalog 数据", Path.GetFileName(backupJson),
                logMessage: $"正在加载官方 Catalog JSON 与 Bundle（{Path.GetFileName(backupJson)}）…");
            var workspace = CatalogWorkspace.OpenFromSources(
                layout,
                backupJson,
                File.Exists(backupBundle) ? backupBundle : null,
                File.Exists(backupBundle) ? backupBundle : null);

            if (workspace.LoadedCatalogCount == 0)
                throw new InvalidOperationException("未能加载 Addressables catalog，请先启动一次游戏下载资源。");

            var officialBundles = workspace.EnumerateOfficialBundles();
            session.Report(EngineStage.Indexing, 12, "同步官方资源索引", $"{officialBundles.Count} 个官方 Bundle",
                logMessage: $"[步骤 2/6] 已读取官方 Catalog，共 {officialBundles.Count} 个官方 Bundle（耗时 {sw.ElapsedMilliseconds} ms），正在同步本地索引…");
            var indexer = CatalogIndexer.LoadOrCreate(layout.Prism.IndexFilePath(layout.CatalogVersion), layout.CatalogVersion);
            indexer.EnsureSynchronized(officialBundles, scanContentsNow: false, session);

            session.Report(EngineStage.Planning, 27, "扫描模组操作清单", $"{enabledMods.Count} 个启用模组",
                logMessage: $"[步骤 3/6] 正在扫描 {enabledMods.Count} 个启用中的资源包目录…");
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
            var mergeGroups = new Dictionary<string, (OfficialBundleEntry Official, List<ModOperation> Mods, List<ModOperation> Patches, bool HasUnityMismatch)>(StringComparer.OrdinalIgnoreCase);
            var modNames = enabledMods.ToDictionary(m => m.Id, m => m.Name, StringComparer.OrdinalIgnoreCase);
            var mismatchStats = new Dictionary<string, (HashSet<string> ModVersions, HashSet<string> GameVersions, int Count)>(StringComparer.OrdinalIgnoreCase);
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
                    group = (off, new List<ModOperation>(), new List<ModOperation>(), false);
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

            // 2. 并发预读取 Bundle 头部并匹配目标官方 Bundle
            int matchedCount = 0;
            var signaturesByPath = new ConcurrentDictionary<string, IndexedOfficialBundle?>(StringComparer.OrdinalIgnoreCase);
            if (directBundleOps.Count >= 2)
            {
                session.Report(EngineStage.Planning, 30, "并发读取 Mod Bundle 结构", $"共 {directBundleOps.Count} 个 Bundle",
                    logMessage: $"开始多核并发解析 {directBundleOps.Count} 个 Mod Bundle 的头部签名与资源清单…");
                int readDone = 0;
                var uniqueFiles = directBundleOps.Select(b => b.SourceFile).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
                BundleBudget.ForEach(uniqueFiles, session.CancellationToken,
                    path => BundleBudget.ForRead(BundleBudget.FileBytes(path)), file =>
                {
                    session.Checkpoint(file);
                    signaturesByPath[file] = CatalogIndexer.ReadBundleSignature(file, session.WorkDirectory);
                    var cur = Interlocked.Increment(ref readDone);
                    if (cur % 10 == 0 || cur == uniqueFiles.Count)
                    {
                        var pct = 30 + (int)(10.0 * cur / Math.Max(1, uniqueFiles.Count));
                        session.Report(EngineStage.Planning, pct, "读取 Mod Bundle 结构", $"{cur}/{uniqueFiles.Count}: {Path.GetFileName(file)}",
                            logMessage: cur % 30 == 0 || cur == uniqueFiles.Count ? $"已解析 Bundle 头 {cur}/{uniqueFiles.Count}" : null);
                    }
                });
            }

            int matchIdx = 0;
            int matchTotal = Math.Max(1, directBundleOps.Count);
            foreach (var b in directBundleOps)
            {
                session.Checkpoint(b.SourceFile);
                matchIdx++;
                signaturesByPath.TryGetValue(b.SourceFile, out var preSig);
                var match = indexer.MatchModBundle(b.SourceFile, b.TargetBundleHint, officialBundles, workspace, session,
                    includeChangedKeys: false, preReadSignature: preSig);

                var pct = 40 + (int)(10.0 * matchIdx / matchTotal);
                var fileName = Path.GetFileName(b.SourceFile);
                if (matchIdx == 1 || matchIdx % 10 == 0 || matchIdx == directBundleOps.Count || !match.Matched)
                {
                    var desc = match.Matched
                        ? $"[{matchIdx}/{matchTotal}] {fileName} -> {CatalogWorkspace.Stem(match.OfficialPrimaryKey)} ({match.MatchMethod})"
                        : $"[{matchIdx}/{matchTotal}] 未匹配：{fileName}";
                    session.Report(EngineStage.Planning, pct, "匹配官方资源目标", desc,
                        logMessage: matchIdx == 1 || matchIdx % 25 == 0 || matchIdx == directBundleOps.Count ? desc : null);
                }

                if (!match.Matched)
                {
                    session.AddDiagnostic(
                        DiagnosticSeverity.Warning,
                        $"未能匹配官方 Bundle：{fileName}",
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
                bool unityMismatch = IsUnityVersionMismatch(match.ModUnityVersion, match.OfficialUnityVersion);
                if (unityMismatch)
                {
                    RecordUnityVersionMismatch(mismatchStats, b.ModId, match.ModUnityVersion, match.OfficialUnityVersion);
                    session.Report(EngineStage.Planning, pct, "检测到跨版本资源包",
                        $"{fileName} ({match.ModUnityVersion} -> {match.OfficialUnityVersion})",
                        logMessage: $"[版本警告] {fileName} Unity 版本（{match.ModUnityVersion}）与当前游戏（{match.OfficialUnityVersion}）不一致，将执行跨版本升级兼容合并");
                }

                var off = officialBundles.First(o => o.PrimaryKey.Equals(match.OfficialPrimaryKey, StringComparison.OrdinalIgnoreCase));
                if (!mergeGroups.TryGetValue(off.PrimaryKey, out var group))
                {
                    group = (off, new List<ModOperation>(), new List<ModOperation>(), unityMismatch);
                }
                else if (unityMismatch && !group.HasUnityMismatch)
                {
                    group = (group.Official, group.Mods, group.Patches, true);
                }
                group.Mods.Add(b);
                mergeGroups[off.PrimaryKey] = group;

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

            EmitUnityVersionMismatchWarnings(mismatchStats, modNames, session, isPlanOnly: false);

            session.Report(EngineStage.Planning, 50, "目标匹配完成", $"命中 {matchedCount}/{directBundleOps.Count} 个 Bundle，分组 {mergeGroups.Count} 个",
                logMessage: $"[步骤 3/6 完成] 目标匹配完成：命中 {matchedCount}/{directBundleOps.Count} 个 Bundle，合并为 {mergeGroups.Count} 个官方 Bundle 分组（累计 {sw.ElapsedMilliseconds} ms）");

            // 3. 包装散装图片/文本，并执行 Redirect / Add
            int wrappedAssets = 0;
            int totalRedirects = 0;
            int alignedBundles = 0;
            var followUpOps = new List<ModOperation>();

            session.Report(EngineStage.Building, 51, "处理散装资源与 Addressable 映射",
                $"重定向 {redirectOps.Count} 项，新增 {addOps.Count} 项",
                logMessage: redirectOps.Count + addOps.Count > 0
                    ? $"[步骤 4/6] 正在处理散装资源映射（重定向 {redirectOps.Count} 项、新增 {addOps.Count} 项）…"
                    : null);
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

            // 4. 按官方 Bundle 分组合并（支持缓存命中 + 多核并发合并 + 单包失败隔离）
            int mergedBundles = 0;
            int cacheHitBundles = 0;
            var directGroups = new List<(OfficialBundleEntry Official, List<ModOperation> Mods, List<ModOperation> Patches, bool HasUnityMismatch)>();
            var cachedGroups = new List<(OfficialBundleEntry Official, string OutputPath, IReadOnlyList<MergeConflictRecord> Conflicts)>();
            var pendingMerges = new List<(OfficialBundleEntry Official, List<string> ModInputs, List<ModOperation> Patches, string Signature, string OutputPath)>();

            foreach (var (_, group) in mergeGroups)
            {
                if (group.Mods.Count == 1
                    && group.Patches.Count == 0
                    && group.Mods[0].Kind == ModOperationKind.ReplaceBundle
                    && !group.HasUnityMismatch)
                {
                    directGroups.Add(group);
                    continue;
                }

                var modInputs = DeduplicateIdenticalFiles(
                    group.Mods.Select(m => m.SourceFile).ToList(),
                    session,
                    group.Official.Stem);
                var patchInputs = group.Patches.Select(p => p.SourceFile).ToList();
                var allInputs = new List<string>(1 + modInputs.Count + patchInputs.Count) { group.Official.DiskPath };
                allInputs.AddRange(modInputs);
                allInputs.AddRange(patchInputs);

                var signature = BundleMergeCache.ComputeInputSignature(allInputs, new[] { "merger:v2-cross-unity-upgrade" });
                var outputPath = Path.Combine(mergedDir, group.Official.Stem + ".bundle");

                if (group.Patches.All(p => !string.Equals(p.PatcherHint, "fgui", StringComparison.OrdinalIgnoreCase))
                    && mergeCache.TryGetReusableOutput(group.Official.PrimaryKey, signature, out var cachedOut, out var cachedConflicts))
                {
                    cachedGroups.Add((group.Official, cachedOut, cachedConflicts));
                    cacheHitBundles++;
                }
                else
                {
                    pendingMerges.Add((group.Official, modInputs, group.Patches, signature, outputPath));
                }
            }

            session.Report(EngineStage.Merging, 52, "准备合并与对齐 Bundle",
                $"共 {mergeGroups.Count} 组（直接替换 {directGroups.Count}，缓存命中 {cacheHitBundles}，待合并 {pendingMerges.Count}）",
                logMessage: $"[步骤 4/6] Bundle 合并计划：共 {mergeGroups.Count} 组（直接替换 {directGroups.Count}、命中合并缓存 {cacheHitBundles}、需新合并 {pendingMerges.Count}）");

            if (pendingMerges.Count > 0)
            {
                var mergeResults = new ConcurrentBag<(
                    OfficialBundleEntry Official,
                    List<string> ModInputs,
                    string Signature,
                    BundleMerger.MergeOutcome? Outcome,
                    List<ModOperation> LocalFollowUps,
                    long ElapsedMs,
                    Exception? Error)>();

                int doneMerge = 0;
                int totalMerge = pendingMerges.Count;
                BundleBudget.ForEach(pendingMerges, session.CancellationToken,
                    item => BundleBudget.ForMerge(BundleBudget.FileBytes(item.Official.DiskPath)
                        + item.ModInputs.Sum(BundleBudget.FileBytes)
                        + item.Patches.Sum(p => BundleBudget.FileBytes(p.SourceFile))), item =>
                {
                    session.Checkpoint(item.Official.PrimaryKey);
                    var itemSw = Stopwatch.StartNew();
                    var localFollowUps = new List<ModOperation>();
                    try
                    {
                        var outcome = merger.Merge(
                            item.Official.DiskPath,
                            item.ModInputs,
                            item.OutputPath,
                            session,
                            specialAssetMerger: WwisePatcher.TryMergeSoundBank,
                            postPatch: item.Patches.Count > 0
                                ? (mgr, bun, assets, _) => ApplyAssetPatchers(mgr, assets, item.Patches, localFollowUps, session)
                                : null);

                        itemSw.Stop();
                        mergeResults.Add((item.Official, item.ModInputs, item.Signature, outcome, localFollowUps, itemSw.ElapsedMilliseconds, null));
                    }
                    catch (OperationCanceledException)
                    {
                        throw;
                    }
                    catch (Exception ex)
                    {
                        itemSw.Stop();
                        mergeResults.Add((item.Official, item.ModInputs, item.Signature, null, localFollowUps, itemSw.ElapsedMilliseconds, ex));
                    }

                    var cur = Interlocked.Increment(ref doneMerge);
                    int pct = 53 + (int)(33.0 * cur / Math.Max(1, totalMerge));
                    session.Report(EngineStage.Merging, pct, "多核合并 Bundle",
                        $"[{cur}/{totalMerge}] {item.Official.Stem} ({itemSw.ElapsedMilliseconds} ms)",
                        logMessage: cur == 1 || cur % 10 == 0 || cur == totalMerge
                            ? $"合并进度 [{cur}/{totalMerge}] {item.Official.Stem}（耗时 {itemSw.ElapsedMilliseconds} ms）"
                            : null);
                });

                foreach (var mr in mergeResults)
                {
                    if (mr.Error is not null)
                    {
                        session.AddDiagnostic(
                            DiagnosticSeverity.Error,
                            $"处理 {mr.Official.Stem} 失败，已隔离跳过：{mr.Error.Message}",
                            code: "BUNDLE_ISOLATED_ERROR",
                            target: mr.Official.PrimaryKey);
                        continue;
                    }

                    if (mr.Outcome is null || !mr.Outcome.Success)
                    {
                        if (mr.ModInputs.Count > 0)
                        {
                            var fallback = mr.ModInputs[0];
                            var (_, cnt, _) = workspace.RedirectTarget(
                                mr.Official.PrimaryKey,
                                fallback,
                                null,
                                null,
                                aligner,
                                alignedDir,
                                session);
                            totalRedirects += cnt;
                            session.AddDiagnostic(
                                DiagnosticSeverity.Warning,
                                $"Bundle {mr.Official.Stem} 无法增量合并，已退化为直接重定向首包。",
                                code: "MERGE_FALLBACK_REDIRECT",
                                sourceFile: fallback,
                                target: mr.Official.PrimaryKey);
                        }
                        continue;
                    }

                    if (mr.LocalFollowUps.Count > 0)
                        followUpOps.AddRange(mr.LocalFollowUps);

                    mergeCache.Record(mr.Official.PrimaryKey, mr.Signature, mr.Outcome.OutputPath, mr.Outcome.Conflicts);
                    cachedGroups.Add((mr.Official, mr.Outcome.OutputPath, mr.Outcome.Conflicts));
                    mergedBundles++;
                }
            }

            session.Report(EngineStage.Aligning, 87, "更新 Catalog 重定向表",
                $"共 {directGroups.Count + cachedGroups.Count} 组映射",
                logMessage: $"[步骤 5/6] 正在更新 Addressables 重定向映射（直接替换 {directGroups.Count} 组、合并/缓存产物 {cachedGroups.Count} 组）…");

            foreach (var group in directGroups)
            {
                session.Checkpoint(group.Official.PrimaryKey);
                try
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
                }
                catch (OperationCanceledException) { throw; }
                catch (Exception ex)
                {
                    session.AddDiagnostic(
                        DiagnosticSeverity.Error,
                        $"处理 {group.Official.Stem} 失败，已隔离跳过：{ex.Message}",
                        code: "BUNDLE_ISOLATED_ERROR",
                        target: group.Official.PrimaryKey);
                }
            }

            int redirectIdx = 0;
            int redirectTotal = Math.Max(1, cachedGroups.Count);
            foreach (var item in cachedGroups)
            {
                redirectIdx++;
                session.Checkpoint(item.Official.PrimaryKey);
                try
                {
                    foreach (var c in item.Conflicts)
                    {
                        session.AddDiagnostic(
                            DiagnosticSeverity.Warning,
                            $"合并 {item.Official.Stem} 时资产 {c.AssetName} 与前序模组冲突（已跳过后序覆盖）。",
                            code: "MERGE_ASSET_CONFLICT",
                            sourceFile: c.IncomingFile,
                            target: c.AssetName);
                    }

                    var (_, rCount, _) = workspace.RedirectTarget(
                        item.Official.PrimaryKey,
                        item.OutputPath,
                        null,
                        null,
                        null,
                        null,
                        session);
                    totalRedirects += rCount;

                    if (redirectIdx % 30 == 0 || redirectIdx == cachedGroups.Count)
                    {
                        int pct = 87 + (int)(5.0 * redirectIdx / redirectTotal);
                        session.Report(EngineStage.Aligning, pct, "写入 Catalog 重定向表", $"{redirectIdx}/{cachedGroups.Count}: {item.Official.Stem}");
                    }
                }
                catch (OperationCanceledException) { throw; }
                catch (Exception ex)
                {
                    session.AddDiagnostic(
                        DiagnosticSeverity.Error,
                        $"重定向 {item.Official.Stem} 失败，已隔离跳过：{ex.Message}",
                        code: "BUNDLE_ISOLATED_ERROR",
                        target: item.Official.PrimaryKey);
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

            session.Report(EngineStage.Committing, 93, "写入并校验游戏 Catalog", layout.CatalogVersion,
                logMessage: $"[步骤 6/6] 正在序列化并校验写回 catalog_{layout.CatalogVersion}.json 与 catalog.bundle…");
            workspace.CommitAtomic();
            session.Report(EngineStage.Committing, 97, "保存官方索引与合并缓存", layout.CatalogVersion,
                logMessage: "正在保存本地索引与 Bundle 合并缓存…");
            indexer.SaveIfDirty();
            mergeCache.SaveIfDirty();

            var diagnostics = session.SnapshotDiagnostics();
            var errors = diagnostics.Count(d => d.Severity == DiagnosticSeverity.Error);
            var warnings = diagnostics.Count(d => d.Severity == DiagnosticSeverity.Warning);

            session.Report(EngineStage.Completed, 100, "应用完成",
                $"重定向 {totalRedirects} 处（总耗时 {sw.ElapsedMilliseconds} ms）",
                phase: "done", canPause: false, canCancel: false,
                logMessage: $"[完成] 资源引擎应用结束：重定向 {totalRedirects} 处，新合并 {mergedBundles} 组，缓存命中 {cacheHitBundles} 组，错 {errors} / 警 {warnings}，总耗时 {sw.ElapsedMilliseconds} ms");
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
                var match = indexer.MatchModBundle(op.SourceFile, op.TargetBundleHint, officialBundles, workspace, session,
                    includeChangedKeys: true, preReadSignature: sig);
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
        EngineSession session,
        Dictionary<string, (HashSet<string> ModVersions, HashSet<string> GameVersions, int Count)> mismatchStats)
    {
        if (op.Kind is ModOperationKind.MergeBundle or ModOperationKind.ReplaceBundle)
        {
            var match = indexer.MatchModBundle(op.SourceFile, op.TargetBundleHint, officialBundles, workspace, session);
            if (match.Matched && IsUnityVersionMismatch(match.ModUnityVersion, match.OfficialUnityVersion))
                RecordUnityVersionMismatch(mismatchStats, op.ModId, match.ModUnityVersion, match.OfficialUnityVersion);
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

    internal static bool IsUnityVersionMismatch(string? modVersion, string? officialVersion)
    {
        if (string.IsNullOrWhiteSpace(modVersion) || string.IsNullOrWhiteSpace(officialVersion))
            return false;
        return !string.Equals(modVersion.Trim(), officialVersion.Trim(), StringComparison.OrdinalIgnoreCase);
    }

    internal static void RecordUnityVersionMismatch(
        Dictionary<string, (HashSet<string> ModVersions, HashSet<string> GameVersions, int Count)> stats,
        string modId,
        string modVersion,
        string officialVersion)
    {
        if (!stats.TryGetValue(modId, out var entry))
        {
            entry = (new HashSet<string>(StringComparer.OrdinalIgnoreCase), new HashSet<string>(StringComparer.OrdinalIgnoreCase), 0);
        }
        entry.ModVersions.Add(modVersion.Trim());
        entry.GameVersions.Add(officialVersion.Trim());
        stats[modId] = (entry.ModVersions, entry.GameVersions, entry.Count + 1);
    }

    internal static void EmitUnityVersionMismatchWarnings(
        Dictionary<string, (HashSet<string> ModVersions, HashSet<string> GameVersions, int Count)> stats,
        IReadOnlyDictionary<string, string> modNames,
        EngineSession session,
        bool isPlanOnly)
    {
        foreach (var (modId, entry) in stats)
        {
            var name = modNames.TryGetValue(modId, out var mn) && !string.IsNullOrWhiteSpace(mn) ? mn : modId;
            var modVers = string.Join(" / ", entry.ModVersions.OrderBy(v => v, StringComparer.OrdinalIgnoreCase));
            var gameVers = string.Join(" / ", entry.GameVersions.OrderBy(v => v, StringComparer.OrdinalIgnoreCase));
            var actionText = isPlanOnly
                ? "应用时将自动执行跨版本升级兼容合并"
                : "已自动执行跨版本升级兼容合并";
            session.AddDiagnostic(
                DiagnosticSeverity.Warning,
                $"模组「{name}」中有 {entry.Count} 个 Bundle 的 Unity 版本（{modVers}）与当前游戏（{gameVers}）不一致，{actionText}；官包新增或重构的资源结构将保留官方原版，请留意游戏内实际表现。",
                code: "UNITY_VERSION_MISMATCH",
                modId: modId);
        }
    }

    internal static List<string> DeduplicateIdenticalFiles(
        IReadOnlyList<string> paths,
        EngineSession? session = null,
        string? targetBundle = null)
    {
        var result = new List<string>(paths.Count);
        var seenByLength = new Dictionary<long, (string FirstPath, HashSet<string>? Hashes)>();

        foreach (var path in paths)
        {
            if (!File.Exists(path))
            {
                result.Add(path);
                continue;
            }

            var len = new FileInfo(path).Length;
            if (!seenByLength.TryGetValue(len, out var entry))
            {
                seenByLength[len] = (path, null);
                result.Add(path);
                continue;
            }

            var hashes = entry.Hashes ?? new HashSet<string>(StringComparer.Ordinal)
            {
                ComputeFileSha256Hex(entry.FirstPath)
            };
            if (entry.Hashes is null)
                seenByLength[len] = (entry.FirstPath, hashes);

            var hash = ComputeFileSha256Hex(path);
            if (!hashes.Add(hash))
            {
                session?.AddDiagnostic(
                    DiagnosticSeverity.Info,
                    $"已跳过内容完全相同的重复 Bundle：{Path.GetFileName(path)}",
                    code: "DUPLICATE_BUNDLE_SKIPPED",
                    sourceFile: path,
                    target: targetBundle);
                continue;
            }

            result.Add(path);
        }

        return result;
    }

    private static string ComputeFileSha256Hex(string path)
    {
        using var fs = File.OpenRead(path);
        return Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(fs));
    }

    private static void TryDeleteDirectory(string path)
    {
        try { if (Directory.Exists(path)) Directory.Delete(path, true); } catch { }
    }
}
