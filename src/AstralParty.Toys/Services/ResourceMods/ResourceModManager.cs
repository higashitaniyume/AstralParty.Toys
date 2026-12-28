using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using AstralParty.Toys.AssetEngine.Engine;
using AstralParty.Toys.AssetEngine.Layout;
using AstralParty.Toys.AssetEngine.Planners;
using AstralParty.Toys.Services.Skins;

namespace AstralParty.Toys.Services.ResourceMods;

/// <summary>
/// 资源模组安装器：模组包保存在 <c>AstralParty_ModLoader\prism\</c>，
/// 交给内置的 <see cref="AssetEngine.Engine.AssetEngine"/>（Prism 引擎）规划、合并、对齐并改写 Addressables catalog。
/// </summary>
public sealed partial class ResourceModManager
{
    public const string StoreFolderName = @"AstralParty_ModLoader\prism";
    public const string LegacyStoreFolderName = PrismStoreLayout.LegacyStoreFolderName;
    private const string ManifestFileName = "installed.json";
    private const string PackagesFolderName = "packages";
    private const string DisabledFolderName = "disabled";
    private const string BackupFolderName = "backup";

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true
    };

    private readonly object _gate = new();
    private readonly ILogger<ResourceModManager> _logger;
    private readonly Func<bool> _isGameRunning;
    private readonly PauseGate _pauseGate = new();
    private readonly AssetEngine.Engine.AssetEngine _engine = new();

    public ResourceModManager(ILogger<ResourceModManager>? logger = null, Func<bool>? isGameRunning = null)
    {
        _logger = logger ?? ToysLog.CreateLogger<ResourceModManager>();
        _isGameRunning = isGameRunning ?? SpeedhackManager.IsGameRunning;
    }

    public bool IsPaused => _pauseGate.IsPaused;

    public void SetPaused(bool paused) => _pauseGate.SetPaused(paused);

    public string GetStoreDirectory(string gameDirectory)
    {
        var layout = ResourceModCatalog.TryResolve(gameDirectory)
            ?? throw new InvalidOperationException("未能识别游戏目录，请先在「模组管理」里选择游戏目录。");
        MigrateLegacyStoreIfNeeded(layout.Inner);
        return layout.Inner.Prism.Root;
    }

    /// <summary>定位已安装 Bundle 资源包的实际磁盘目录及基础状态（供 Content Patcher 解析导入使用）。</summary>
    public bool TryResolvePackageDirectory(
        string gameDirectory,
        string modId,
        out string packageDirectory,
        out ResourceModPackageStatus? packageInfo)
    {
        packageDirectory = "";
        packageInfo = null;
        if (string.IsNullOrWhiteSpace(gameDirectory) || string.IsNullOrWhiteSpace(modId))
            return false;

        lock (_gate)
        {
            var layout = ResourceModCatalog.TryResolve(gameDirectory);
            if (layout is null) return false;
            MigrateLegacyStoreIfNeeded(layout.Inner);

            var store = layout.Inner.Prism.Root;
            var manifest = LoadManifest(store);
            var mod = manifest.Mods.FirstOrDefault(m => string.Equals(m.Id, modId, StringComparison.OrdinalIgnoreCase));
            if (mod is null) return false;

            var dir = PackageDirectory(store, mod);
            if (!Directory.Exists(dir)) return false;

            var (fileCount, size) = MeasureDirectory(dir);
            var meta = ReadPackageMetadataSummary(dir, mod);
            packageDirectory = dir;
            packageInfo = new ResourceModPackageStatus
            {
                Id = mod.Id,
                Name = mod.Name,
                SourceFile = mod.SourceFile,
                Enabled = mod.Enabled,
                BundleCount = fileCount,
                MatchedBundles = fileCount,
                Size = size,
                ImportedAt = mod.ImportedAt,
                HasResourceJson = File.Exists(Path.Combine(dir, "resource.json")),
                License = meta.License,
                HasLicenseText = !string.IsNullOrWhiteSpace(meta.LicenseText),
                Author = meta.Author,
                Version = meta.Version,
                Summary = meta.Summary
            };
            return true;
        }
    }

    public ResourceModStatus GetStatus(string? gameDirectory)
    {
        var status = new ResourceModStatus { GameDirectory = gameDirectory ?? "" };
        try
        {
            var layout = ResourceModCatalog.TryResolve(gameDirectory);
            if (layout is null)
            {
                status.CatalogError = "尚未选择有效的游戏目录。";
                return status;
            }

            var migrationNotice = MigrateLegacyStoreIfNeeded(layout.Inner);

            status.GameDirectory = layout.GameDirectory;
            status.StoreDirectory = layout.Inner.Prism.Root;
            status.StoreExists = Directory.Exists(status.StoreDirectory);
            status.CatalogVersion = layout.CatalogVersion;
            status.GameRunning = _isGameRunning();

            if (layout.CatalogVersion.Length == 0)
                status.CatalogError = "未能从 settings.json 读取资源版本。";
            else if (!layout.CatalogJsonExists)
                status.CatalogError = "尚未找到资源目录，请先启动一次游戏，让客户端下载资源。";
            else
                status.CatalogAvailable = true;

            // 若因游戏运行或缺失备份暂未迁移旧目录，则只读回显旧清单以免界面短暂为空
            var activeStore = !File.Exists(layout.Inner.Prism.ManifestPath)
                && Directory.Exists(layout.Inner.Prism.LegacyRoot)
                && File.Exists(Path.Combine(layout.Inner.Prism.LegacyRoot, ManifestFileName))
                ? layout.Inner.Prism.LegacyRoot
                : status.StoreDirectory;
            var manifest = LoadManifest(activeStore);

            if (migrationNotice is not null)
            {
                status.CatalogNotice = migrationNotice.Value.Notice;
                status.CatalogNoticeSeverity = migrationNotice.Value.Severity;
            }
            else if (activeStore.Equals(status.StoreDirectory, StringComparison.OrdinalIgnoreCase))
            {
                var repairNotice = RepairDanglingLegacyCatalogIfNeeded(layout.Inner, status.StoreDirectory, manifest);
                if (repairNotice is not null)
                {
                    status.CatalogNotice = repairNotice.Value.Notice;
                    status.CatalogNoticeSeverity = repairNotice.Value.Severity;
                }
            }

            var packages = new List<ResourceModPackageStatus>();
            long totalSize = 0;
            foreach (var mod in manifest.Mods)
            {
                var dir = PackageDirectory(activeStore, mod);
                var (fileCount, size) = MeasureDirectory(dir);
                totalSize += size;
                var meta = ReadPackageMetadataSummary(dir, mod);
                packages.Add(new ResourceModPackageStatus
                {
                    Id = mod.Id,
                    Name = mod.Name,
                    SourceFile = mod.SourceFile,
                    Enabled = mod.Enabled,
                    BundleCount = fileCount,
                    MatchedBundles = fileCount,
                    UnmatchedBundles = 0,
                    Size = size,
                    ImportedAt = mod.ImportedAt,
                    HasMojibakeNames = ContainsMojibakeNames(dir),
                    HasResourceJson = File.Exists(Path.Combine(dir, "resource.json")),
                    License = meta.License,
                    HasLicenseText = !string.IsNullOrWhiteSpace(meta.LicenseText),
                    Author = meta.Author,
                    Version = meta.Version,
                    Summary = meta.Summary
                });
            }

            status.Mods = packages.ToArray();
            status.TotalSize = totalSize;
            status.AppliedVersion = manifest.Applied?.CatalogVersion;
            status.AppliedAt = manifest.Applied?.AppliedAt;
            status.AppliedRedirects = manifest.Applied?.Redirects;
            status.AppliedErrors = manifest.Applied?.Errors ?? 0;
            status.AppliedWarnings = manifest.Applied?.Warnings ?? 0;
            status.AppliedMessages = manifest.Applied?.Messages ?? Array.Empty<string>();

            var enabled = manifest.Mods.Where(mod => mod.Enabled).ToList();
            if (enabled.Count > 0)
            {
                status.NeedsApply = manifest.Applied is null
                    || !string.Equals(manifest.Applied.CatalogVersion, layout.CatalogVersion, StringComparison.OrdinalIgnoreCase)
                    || !string.Equals(manifest.Applied.Signature, ComputeSignature(status.StoreDirectory, enabled), StringComparison.Ordinal);
            }
        }
        catch (Exception ex)
        {
            status.CatalogError = "读取资源模组状态失败：" + ex.Message;
        }
        return status;
    }

    public ResourceModImportResult Import(string gameDirectory, string zipPath, IProgress<ResourceModProgress>? progress = null, CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (string.IsNullOrWhiteSpace(zipPath) || !File.Exists(zipPath))
                throw new FileNotFoundException("找不到要导入的压缩包。", zipPath);
            if (!zipPath.EndsWith(".zip", StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("只支持 .zip 格式的资源模组包。");

            var store = GetStoreDirectory(gameDirectory);
            var name = Path.GetFileNameWithoutExtension(zipPath);
            var id = BuildPackageId(name, new FileInfo(zipPath).Length);
            var manifest = LoadManifest(store);
            if (manifest.Applied is not null
                && manifest.Mods.Any(mod => string.Equals(mod.Id, id, StringComparison.OrdinalIgnoreCase))
                && _isGameRunning())
                throw new InvalidOperationException("游戏正在运行，请先退出游戏再覆盖已应用的资源模组。");

            var packagesDir = Path.Combine(store, PackagesFolderName);
            var finalDir = Path.Combine(packagesDir, id);
            var tempDir = Path.Combine(packagesDir, ".import-" + id);
            var retiredDir = Path.Combine(store, ".replaced-" + id);
            Directory.CreateDirectory(packagesDir);
            if (Directory.Exists(tempDir)) Directory.Delete(tempDir, true);
            Directory.CreateDirectory(tempDir);

            var package = new ResourceModPackage
            {
                Id = id,
                Name = name,
                SourceFile = Path.GetFileName(zipPath),
                ImportedAt = DateTimeOffset.Now,
                Enabled = true
            };

            var sw = Stopwatch.StartNew();
            try
            {
                ReportProgress(progress, "import", 1, "解析压缩包目录", Path.GetFileName(zipPath), canPause: false, canCancel: true,
                    logMessage: $"开始导入 Bundle 资源包：{Path.GetFileName(zipPath)}（{new FileInfo(zipPath).Length / 1024.0 / 1024.0:F2} MB）");

                using var archive = ArchiveExtractor.OpenRead(zipPath);
                var files = archive.Entries.Where(entry => !string.IsNullOrEmpty(entry.Name)).ToList();
                var totalUncompressed = files.Sum(entry => entry.Length);
                ImportLimits.EnsureFreeSpace(store, totalUncompressed + (32L << 20));
                ReportProgress(progress, "import", 2, "准备解压包文件", $"共 {files.Count} 个条目（{totalUncompressed / 1024.0 / 1024.0:F2} MB）", canPause: false, canCancel: true,
                    logMessage: $"压缩包校验通过：共 {files.Count} 个条目，解压预计 {totalUncompressed / 1024.0 / 1024.0:F2} MB，开始写入包存储目录");

                var root = Path.GetFullPath(tempDir) + Path.DirectorySeparatorChar;
                var index = 0;
                foreach (var entry in files)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    index++;
                    if (index == 1 || index % 5 == 0 || index == files.Count)
                    {
                        ReportProgress(progress, "import", 2 + (int)(36.0 * index / Math.Max(1, files.Count)),
                            "解压模组文件", $"[{index}/{files.Count}] {entry.FullName}", canPause: false,
                            logMessage: index % 30 == 0 || index == files.Count
                                ? $"正在解压 [{index}/{files.Count}] {entry.FullName}"
                                : null);
                    }

                    var relative = entry.FullName.Replace('\\', '/').TrimStart('/');
                    if (relative.Length == 0 || relative.Contains("..", StringComparison.Ordinal)) continue;

                    // 跳过误打包的编辑器备份残留（如 *.bundle.bak）
                    if (Path.GetFileName(relative).EndsWith(".bak", StringComparison.OrdinalIgnoreCase))
                    {
                        package.SkippedEntries.Add(entry.FullName);
                        continue;
                    }

                    var destination = Path.GetFullPath(Path.Combine(tempDir, relative.Replace('/', Path.DirectorySeparatorChar)));
                    if (!destination.StartsWith(root, StringComparison.OrdinalIgnoreCase)) continue;
                    Directory.CreateDirectory(Path.GetDirectoryName(destination)!);
                    try { entry.ExtractToFile(destination, overwrite: true); }
                    catch (InvalidDataException) { package.SkippedEntries.Add(entry.FullName); }
                    catch (IOException) { package.SkippedEntries.Add(entry.FullName); }
                }

                package.FileCount = files.Count - package.SkippedEntries.Count;
                package.Size = Directory.EnumerateFiles(tempDir, "*", SearchOption.AllDirectories).Sum(file => new FileInfo(file).Length);
                package.HasModJson = fileExists(tempDir, "mod.json") || fileExists(tempDir, AstralPackManifest.FileName);
                package.HasPatch = fileExists(tempDir, ".patch.");

                ReportProgress(progress, "import", 39, "校验包结构与清单", package.Name, canPause: false,
                    logMessage: $"解压完成：{package.FileCount} 个有效文件（跳过 {package.SkippedEntries.Count} 项），总大小 {package.Size / 1024.0 / 1024.0:F2} MB（耗时 {sw.ElapsedMilliseconds} ms）");

                var importedMeta = ReadMetadataWithNestedFallback(tempDir, id, name);
                if (!string.IsNullOrWhiteSpace(importedMeta.Name))
                    package.Name = importedMeta.Name;

                if (package.FileCount == 0)
                    throw new InvalidDataException("压缩包里没有可安装的文件。");
                if (!HasRecognizableContent(tempDir))
                    throw new InvalidDataException("压缩包里没有可识别的资源模组内容（bundle / prism-pack.json / mod.json / replace.txt / 图片 / patch）。");

                TryDeleteDirectory(retiredDir);
                if (Directory.Exists(finalDir)) Directory.Move(finalDir, retiredDir);
                Directory.Move(tempDir, finalDir);
                ReportProgress(progress, "import", 41, "写入本地包清单", package.Name, canPause: false,
                    logMessage: $"已保存包文件至：{finalDir}");
            }
            catch (OperationCanceledException)
            {
                TryDeleteDirectory(tempDir);
                ReportProgress(progress, "cancelled", 100, "已取消并还原", "", canPause: false, canCancel: false,
                    logMessage: "用户取消了导入操作，临时解压文件已清理");
                throw;
            }
            catch
            {
                TryDeleteDirectory(tempDir);
                throw;
            }

            var previous = manifest.Mods.FirstOrDefault(mod => string.Equals(mod.Id, id, StringComparison.OrdinalIgnoreCase));
            manifest.Mods.RemoveAll(mod => string.Equals(mod.Id, id, StringComparison.OrdinalIgnoreCase));
            manifest.Mods.Add(package);
            SaveManifest(store, manifest);

            var result = new ResourceModImportResult { Package = package };
            var layout = ResourceModCatalog.TryResolve(gameDirectory);
            if (layout is not { CatalogJsonExists: true })
            {
                result.PendingReason = "尚未找到游戏资源目录，请先启动一次游戏后再点「应用」。";
                ReportProgress(progress, "done", 100, "导入完成（待应用）", result.PendingReason, canPause: false, canCancel: false,
                    logMessage: result.PendingReason);
            }
            else if (_isGameRunning())
            {
                result.PendingReason = "游戏正在运行，退出游戏后点「应用」即可生效。";
                ReportProgress(progress, "done", 100, "导入完成（待应用）", result.PendingReason, canPause: false, canCancel: false,
                    logMessage: result.PendingReason);
            }
            else
            {
                try
                {
                    ReportProgress(progress, "import", 42, "启动资源引擎写入游戏 Catalog", $"{package.FileCount} 个文件", canPause: false,
                        logMessage: $"开始通过 Prism 资源引擎应用「{package.Name}」到游戏 Catalog…");
                    var scaled = new ScaledModProgress(progress, "import", 42, 100);
                    var applied = Apply(gameDirectory, scaled, cancellationToken, "import");
                    result.Applied = true;
                    result.Redirects = applied.Redirects;
                    result.ApplyErrors = applied.Errors;
                    result.ApplyWarnings = applied.Warnings;
                    result.ApplyMessages = applied.Messages;
                    TryDeleteDirectory(retiredDir);
                }
                catch (OperationCanceledException)
                {
                    TryDeleteDirectory(finalDir);
                    if (Directory.Exists(retiredDir)) Directory.Move(retiredDir, finalDir);
                    manifest.Mods.RemoveAll(mod => string.Equals(mod.Id, id, StringComparison.OrdinalIgnoreCase));
                    if (previous is not null) manifest.Mods.Add(previous);
                    SaveManifest(store, manifest);
                    ReportProgress(progress, "cancelled", 100, "已取消并还原", "", canPause: false, canCancel: false,
                        logMessage: "应用阶段被取消，已自动还原旧状态与包目录");
                    throw;
                }
                catch (Exception ex)
                {
                    result.ApplyError = ex.Message;
                    TryDeleteDirectory(retiredDir);
                    ReportProgress(progress, "done", 100, "导入成功（自动应用失败）", ex.Message, canPause: false, canCancel: false,
                        logMessage: $"导入完成但自动应用失败：{ex.Message}");
                }
            }
            TryDeleteDirectory(retiredDir);
            if (!result.Applied && result.PendingReason is null && result.ApplyError is null)
                ReportProgress(progress, "done", 100, "安装完成", "", canPause: false, canCancel: false);
            return result;
        }
    }

    private (string Notice, string Severity)? MigrateLegacyStoreIfNeeded(AstralGameLayout layout)
    {
        var legacyRoot = layout.Prism.LegacyRoot;
        var newRoot = layout.Prism.Root;
        if (!Directory.Exists(legacyRoot)) return null;
        if (File.Exists(layout.Prism.ManifestPath)) return null;

        if (_isGameRunning())
        {
            _logger.LogWarning("检测到旧版资源模组目录，游戏正在运行，已跳过迁移以免破坏正在加载的资源：{Legacy}", legacyRoot);
            return ("检测到旧版资源包目录（AstralParty_ResourceMods），游戏运行期间已跳过自动迁移。请先退出游戏后再重新打开本页。", "warn");
        }

        try
        {
            var catalogRefsLegacy = CatalogBackupStore.HasLegacyCatalogReferences(layout.CatalogJsonPath);
            var restoredCatalog = false;
            var missingBackupBundle = false;

            if (catalogRefsLegacy)
            {
                var (backupJson, backupBundle) = FindCleanCatalogBackupCandidates(layout, legacyRoot);
                if (backupJson is null)
                {
                    _logger.LogWarning(
                        "现行 Catalog 仍引用旧版路径（AstralParty_ResourceMods / _generated），但未找到可用的官方备份，已保留旧目录：{Legacy}",
                        legacyRoot);
                    return ($"检测到游戏 Catalog 仍引用旧版资源路径（AstralParty_ResourceMods / _generated），但未找到可用的官方备份，已保留旧目录避免进图卡 0%。请退出游戏后删除 LocalLow 下的 catalog_{layout.CatalogVersion}.json/.hash，并在 Steam 中「验证游戏文件的完整性」。", "warn");
                }

                // 在搬走 legacy 目录和清理 .modded_bak/_generated 之前先持久化纯净备份并还原官方 catalog，避免留下悬空路径。
                PersistCleanBackupIntoPrism(layout, backupJson, backupBundle);
                missingBackupBundle = layout.CatalogBundleExists && backupBundle is null;
                CatalogBackupStore.RestoreFiles(layout, backupJson, backupBundle ?? "");
                restoredCatalog = true;
                _logger.LogInformation(
                    "旧目录迁移前已还原官方 Catalog：backupJson={BackupJson}, backupBundle={BackupBundle}, missingBackupBundle={MissingBundle}",
                    backupJson, backupBundle ?? "(none)", missingBackupBundle);
            }

            Directory.CreateDirectory(newRoot);
            foreach (var folder in new[] { PackagesFolderName, DisabledFolderName, BackupFolderName })
            {
                var src = Path.Combine(legacyRoot, folder);
                var dst = Path.Combine(newRoot, folder);
                if (Directory.Exists(src) && !Directory.Exists(dst))
                    Directory.Move(src, dst);
            }

            var legacyManifest = Path.Combine(legacyRoot, ManifestFileName);
            if (File.Exists(legacyManifest) && !File.Exists(layout.Prism.ManifestPath))
                File.Move(legacyManifest, layout.Prism.ManifestPath);

            if (File.Exists(layout.Prism.ManifestPath))
            {
                var manifest = LoadManifest(newRoot);
                if (manifest.Applied is not null)
                {
                    if (restoredCatalog)
                        manifest.Applied = null;
                    else
                        manifest.Applied.Signature = "";
                    SaveManifest(newRoot, manifest);
                }
            }

            CatalogBackupStore.CleanupLegacyRmlSidecars(layout);
            TryDeleteDirectory(legacyRoot);
            _logger.LogInformation("已自动迁移旧资源模组目录：{Legacy} -> {Prism} (restoredCatalog={Restored})",
                legacyRoot, newRoot, restoredCatalog);

            if (!restoredCatalog)
                return null;

            return missingBackupBundle
                ? ("已自动迁移旧版资源包目录并还原 catalog JSON（防止进图卡 0%），但缺少 catalog.bundle 备份。如仍异常请在 Steam「验证游戏文件的完整性」；如需继续使用 Bundle 资源包，请点「应用」。", "warn")
                : ("已自动迁移旧版资源包目录并同步还原官方 Catalog（防止进图卡 0%）。如需继续使用 Bundle 资源包，请点「应用」。", "info");
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "迁移旧资源模组目录失败：{Legacy}", legacyRoot);
            return ($"迁移旧版资源包目录失败，已保留原状态：{ex.Message}", "warn");
        }
    }

    private (string Notice, string Severity)? RepairDanglingLegacyCatalogIfNeeded(
        AstralGameLayout layout,
        string store,
        ResourceModManifest manifest)
    {
        var dangling = CatalogBackupStore.FindDanglingLegacyCatalogPaths(layout, maxResults: 10);
        if (dangling.Count == 0) return null;

        if (_isGameRunning())
        {
            _logger.LogWarning("检测到悬空旧版 Catalog 路径（count={Count}, sample={Sample}），因游戏正在运行暂缓自动修复",
                dangling.Count, dangling[0]);
            return ($"检测到游戏 Catalog 有 {dangling.Count} 处已失效的旧版资源路径（可能导致进图卡 0%）。请退出游戏后重新打开本页自动修复。", "warn");
        }

        var (backupJson, backupBundle) = FindCleanCatalogBackupCandidates(layout, legacyRoot: null);
        if (backupJson is null)
        {
            _logger.LogWarning("检测到悬空旧版 Catalog 路径（count={Count}, sample={Sample}），但未找到可用官方备份",
                dangling.Count, dangling[0]);
            return ($"检测到游戏 Catalog 存在 {dangling.Count} 处已失效的旧版资源路径（AstralParty_ResourceMods / _generated），可能导致进图卡 0%，但未找到可用的官方备份。请退出游戏后删除 LocalLow 下的 catalog_{layout.CatalogVersion}.json/.hash，并在 Steam 中「验证游戏文件的完整性」。", "warn");
        }

        try
        {
            PersistCleanBackupIntoPrism(layout, backupJson, backupBundle);
            var missingBackupBundle = layout.CatalogBundleExists && backupBundle is null;
            CatalogBackupStore.RestoreFiles(layout, backupJson, backupBundle ?? "");

            if (manifest.Applied is not null)
            {
                manifest.Applied = null;
                SaveManifest(store, manifest);
            }

            _logger.LogInformation(
                "已自动修复悬空旧版 Catalog 路径：danglingCount={Count}, sample={Sample}, backupJson={BackupJson}, missingBackupBundle={MissingBundle}",
                dangling.Count, dangling[0], backupJson, missingBackupBundle);

            return missingBackupBundle
                ? ($"检测到 {dangling.Count} 处已失效的旧版资源路径，已自动还原 catalog JSON，但未找到 catalog.bundle 备份。如仍卡 0% 请在 Steam 中「验证游戏文件的完整性」。", "warn")
                : ($"检测到 {dangling.Count} 处已失效的旧版资源路径（AstralParty_ResourceMods / _generated），已自动从官方备份还原 Catalog，避免进图卡 0%。如需继续使用 Bundle 资源包，请点「应用」。", "info");
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "自动修复悬空旧版 Catalog 路径失败：sample={Sample}", dangling[0]);
            return ($"检测到已失效的旧版资源路径，但自动还原官方 Catalog 失败：{ex.Message}", "warn");
        }
    }

    private static (string? BackupJson, string? BackupBundle) FindCleanCatalogBackupCandidates(
        AstralGameLayout layout,
        string? legacyRoot)
    {
        var jsonCandidates = new List<string>();
        var bundleCandidates = new List<string>();

        if (!string.IsNullOrEmpty(legacyRoot))
        {
            var legacyBackupDir = Path.Combine(legacyRoot, BackupFolderName, layout.CatalogVersion);
            jsonCandidates.Add(Path.Combine(legacyBackupDir, $"catalog_{layout.CatalogVersion}.json"));
            bundleCandidates.Add(Path.Combine(legacyBackupDir, "catalog.bundle"));
        }

        var prismBackupDir = layout.Prism.BackupDirectory(layout.CatalogVersion);
        jsonCandidates.Add(Path.Combine(prismBackupDir, $"catalog_{layout.CatalogVersion}.json"));
        bundleCandidates.Add(Path.Combine(prismBackupDir, "catalog.bundle"));

        if (!string.IsNullOrEmpty(layout.CatalogJsonPath))
            jsonCandidates.Add(layout.CatalogJsonPath + ".modded_bak");
        if (!string.IsNullOrEmpty(layout.CatalogBundlePath))
            bundleCandidates.Add(layout.CatalogBundlePath + ".modded_bak");

        var validJson = jsonCandidates.FirstOrDefault(CatalogBackupStore.IsCleanValidCatalogJson);
        var validBundle = bundleCandidates.FirstOrDefault(CatalogBackupStore.IsValidCatalogBundle);
        return (validJson, validBundle);
    }

    private static void PersistCleanBackupIntoPrism(AstralGameLayout layout, string sourceJson, string? sourceBundle)
    {
        var prismBackupDir = layout.Prism.BackupDirectory(layout.CatalogVersion);
        Directory.CreateDirectory(prismBackupDir);

        var targetJson = Path.Combine(prismBackupDir, $"catalog_{layout.CatalogVersion}.json");
        if (!string.Equals(Path.GetFullPath(sourceJson), Path.GetFullPath(targetJson), StringComparison.OrdinalIgnoreCase)
            && !CatalogBackupStore.IsCleanValidCatalogJson(targetJson))
        {
            File.Copy(sourceJson, targetJson, overwrite: true);
        }

        if (sourceBundle is not null)
        {
            var targetBundle = Path.Combine(prismBackupDir, "catalog.bundle");
            if (!string.Equals(Path.GetFullPath(sourceBundle), Path.GetFullPath(targetBundle), StringComparison.OrdinalIgnoreCase)
                && !CatalogBackupStore.IsValidCatalogBundle(targetBundle))
            {
                File.Copy(sourceBundle, targetBundle, overwrite: true);
            }
        }
    }
}
