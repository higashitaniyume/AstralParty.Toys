using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using AstralParty.Toys.AssetEngine.Catalog;
using AstralParty.Toys.AssetEngine.Engine;
using AstralParty.Toys.AssetEngine.Layout;
using AstralParty.Toys.AssetEngine.Planners;
using AstralParty.Toys.Services.Skins;

namespace AstralParty.Toys.Services.ResourceMods;

public sealed partial class ResourceModManager
{
    public EnginePlanReport Plan(string gameDirectory, CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var layout = ResourceModCatalog.TryResolve(gameDirectory)
                ?? throw new InvalidOperationException("未能识别游戏目录，请先在「模组管理」里选择游戏目录。");
            MigrateLegacyStoreIfNeeded(layout.Inner);

            var store = layout.Inner.Prism.Root;
            var manifest = LoadManifest(store);
            SyncPackageFolders(store, manifest);

            var enabledInputs = manifest.Mods
                .Where(m => m.Enabled)
                .Select(m => new ModPackageInput(m.Id, m.Name, Path.Combine(store, PackagesFolderName, m.Id)))
                .ToList();

            var session = new EngineSession(
                layout.Inner.Prism.WorkDirectory,
                pauseGate: _pauseGate,
                imageDecoder: WpfImageDecoder.Instance,
                logger: _logger,
                cancellationToken: cancellationToken);

            return _engine.Plan(layout.Inner, enabledInputs, session);
        }
    }

    public AstralPackManifest GeneratePackManifest(string gameDirectory, string modId, CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var layout = ResourceModCatalog.TryResolve(gameDirectory)
                ?? throw new InvalidOperationException("未能识别游戏目录。");
            MigrateLegacyStoreIfNeeded(layout.Inner);

            var store = layout.Inner.Prism.Root;
            var manifest = LoadManifest(store);
            var mod = manifest.Mods.FirstOrDefault(m => string.Equals(m.Id, modId, StringComparison.OrdinalIgnoreCase))
                ?? throw new InvalidOperationException("找不到该资源模组。");

            var dir = PackageDirectory(store, mod);
            var session = new EngineSession(
                layout.Inner.Prism.WorkDirectory,
                imageDecoder: WpfImageDecoder.Instance,
                logger: _logger,
                cancellationToken: cancellationToken);

            return _engine.GenerateManifestForDirectory(layout.Inner, mod.Id, mod.Name, dir, session);
        }
    }

    public ResourceModApplyResult Apply(
        string gameDirectory,
        IProgress<ResourceModProgress>? progress = null,
        CancellationToken cancellationToken = default,
        string operationPhase = "apply")
    {
        lock (_gate)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var sw = Stopwatch.StartNew();
            ReportProgress(progress, operationPhase, 2, "解析游戏 Catalog 路径", gameDirectory, canPause: false,
                logMessage: $"开始执行资源应用（阶段={operationPhase}）：检查游戏目录与版本");
            var layout = ResourceModCatalog.TryResolve(gameDirectory)
                ?? throw new InvalidOperationException("未能识别游戏目录，请先在「模组管理」里选择游戏目录。");
            if (layout.CatalogVersion.Length == 0)
                throw new InvalidOperationException("未能从 settings.json 读取资源版本，请先启动一次游戏。");
            if (!layout.CatalogJsonExists)
                throw new InvalidOperationException("尚未找到 catalog_" + layout.CatalogVersion + ".json，请先启动一次游戏，让客户端下载资源。");
            if (SpeedhackManager.IsGameRunning())
                throw new InvalidOperationException("游戏正在运行，请先退出游戏再应用资源模组。");

            MigrateLegacyStoreIfNeeded(layout.Inner);

            var store = layout.Inner.Prism.Root;
            var manifest = LoadManifest(store);
            var enabled = manifest.Mods.Where(mod => mod.Enabled).ToList();
            if (enabled.Count == 0)
                throw new InvalidOperationException("没有已启用的资源模组。");

            SyncPackageFolders(store, manifest);

            var enabledInputs = enabled
                .Select(m => new ModPackageInput(m.Id, m.Name, Path.Combine(store, PackagesFolderName, m.Id)))
                .ToList();

            var bridgedProgress = progress is null
                ? null
                : new SyncEngineProgress(progress);

            _pauseGate.Reset();
            var session = new EngineSession(
                layout.Inner.Prism.WorkDirectory,
                bridgedProgress,
                _pauseGate,
                WpfImageDecoder.Instance,
                _logger,
                cancellationToken)
            {
                OperationPhase = operationPhase
            };

            _logger.LogInformation("Prism 引擎开始应用资源模组：gameDir={GameDir}, catalogVersion={Version}, enabledCount={Count}, phase={Phase}",
                layout.GameDirectory, layout.CatalogVersion, enabled.Count, operationPhase);

            EngineApplyResult result;
            try
            {
                result = _engine.Apply(layout.Inner, enabledInputs, session);
            }
            finally
            {
                _pauseGate.Reset();
            }

            var redirects = CatalogWorkspace.CountRedirectsUnderPrefixes(
                layout.CatalogJsonPath,
                store,
                layout.Inner.Prism.GeneratedRoot);
            if (redirects == 0)
                redirects = result.Redirects;

            var messages = FormatApplyMessages(result.Diagnostics);

            if (redirects == 0)
            {
                var detail = messages.Length > 0
                    ? "\n" + string.Join("\n", messages.TakeLast(6))
                    : "\n没有匹配到任何可替换的游戏资源。";
                throw new InvalidOperationException("没有任何资源替换写入 catalog，资源模组未生效。" + detail);
            }

            manifest.Applied = new ResourceModAppliedState
            {
                CatalogVersion = layout.CatalogVersion,
                AppliedAt = DateTimeOffset.Now,
                Redirects = redirects,
                Bundles = enabled.Count,
                Errors = result.Errors,
                Warnings = result.Warnings,
                Messages = messages,
                Signature = ComputeSignature(store, enabled)
            };
            SaveManifest(store, manifest);

            _logger.LogInformation("Prism 引擎应用完成：redirects={Redirects}, bundles={Bundles}, elapsedMs={Ms}",
                redirects, enabled.Count, sw.ElapsedMilliseconds);

            return new ResourceModApplyResult
            {
                CatalogVersion = layout.CatalogVersion,
                Redirects = redirects,
                Bundles = enabled.Count,
                Errors = result.Errors,
                Warnings = result.Warnings,
                Messages = messages
            };
        }
    }

    public void Restore(
        string gameDirectory,
        IProgress<ResourceModProgress>? progress = null,
        CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            var sw = Stopwatch.StartNew();
            cancellationToken.ThrowIfCancellationRequested();
            ReportProgress(progress, "restore", 5, "检查游戏目录与备份", gameDirectory, canPause: false, canCancel: false,
                logMessage: "正在检查官方 Catalog 备份位置…");
            var layout = ResourceModCatalog.TryResolve(gameDirectory)
                ?? throw new InvalidOperationException("未能识别游戏目录。");
            MigrateLegacyStoreIfNeeded(layout.Inner);

            var store = layout.Inner.Prism.Root;
            var manifest = LoadManifest(store);
            if (manifest.Applied is null)
                throw new InvalidOperationException("当前没有已应用的资源模组。");

            ReportProgress(progress, "restore", 15, "校验版本与备份文件", $"资源版本 {layout.CatalogVersion}", canPause: false, canCancel: false,
                logMessage: $"当前游戏资源版本 {layout.CatalogVersion}，已应用记录版本 {manifest.Applied.CatalogVersion}");

            if (string.Equals(manifest.Applied.CatalogVersion, layout.CatalogVersion, StringComparison.OrdinalIgnoreCase))
            {
                CatalogBackupStore.RestoreFromBackup(layout.Inner, (pct, task, detail) =>
                    ReportProgress(progress, "restore", pct, task, detail, canPause: false, canCancel: false,
                        logMessage: $"{task}：{detail}"));
            }
            else
            {
                ReportProgress(progress, "restore", 85, "版本已变更，跳过旧版本备份写回",
                    $"{manifest.Applied.CatalogVersion} != {layout.CatalogVersion}", canPause: false, canCancel: false,
                    logMessage: $"游戏资源版本已变化（备份={manifest.Applied.CatalogVersion}，当前={layout.CatalogVersion}），仅清理应用状态标记");
            }

            ReportProgress(progress, "restore", 94, "清理应用状态记录", "更新 installed.json", canPause: false, canCancel: false,
                logMessage: "正在更新 installed.json，清除已应用标记…");
            manifest.Applied = null;
            SaveManifest(store, manifest);
            _logger.LogInformation("已还原官方游戏资源：gameDir={GameDir}, elapsedMs={Ms}", gameDirectory, sw.ElapsedMilliseconds);
            ReportProgress(progress, "done", 100, "已还原官方资源", $"耗时 {sw.ElapsedMilliseconds} ms", canPause: false, canCancel: false,
                logMessage: $"[完成] 官方游戏 Catalog 还原完成，总耗时 {sw.ElapsedMilliseconds} ms");
        }
    }

    public void SetEnabled(string gameDirectory, string id, bool enabled, IProgress<ResourceModProgress>? progress = null, CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            var sw = Stopwatch.StartNew();
            var phase = enabled ? "enable" : "disable";
            var verb = enabled ? "启用" : "停用";
            cancellationToken.ThrowIfCancellationRequested();

            ReportProgress(progress, phase, 5, $"准备{verb} Bundle 包", id, canPause: false, canCancel: true,
                logMessage: $"开始{verb} Bundle 资源包：{id}");
            var store = GetStoreDirectory(gameDirectory);
            var manifest = LoadManifest(store);
            var mod = manifest.Mods.FirstOrDefault(item => string.Equals(item.Id, id, StringComparison.OrdinalIgnoreCase))
                ?? throw new InvalidOperationException("找不到该资源模组。");
            if (mod.Enabled == enabled)
            {
                ReportProgress(progress, "done", 100, $"包已处于{(enabled ? "启用" : "停用")}状态", mod.Name, canPause: false, canCancel: false);
                return;
            }
            if (manifest.Applied is not null && SpeedhackManager.IsGameRunning())
                throw new InvalidOperationException("游戏正在运行，请先退出游戏再启停已应用的资源模组。");

            var actualFrom = PackageDirectory(store, mod);
            var to = Path.Combine(store, enabled ? PackagesFolderName : DisabledFolderName, id);
            ReportProgress(progress, phase, 14, $"迁移{verb}目录", $"{mod.Name}", canPause: false, canCancel: true,
                logMessage: $"正在迁移包目录：{(enabled ? "disabled → packages" : "packages → disabled")}（{mod.FileCount} 个文件，{mod.Size / 1024.0 / 1024.0:F2} MB）");

            if (Directory.Exists(actualFrom) && !string.Equals(actualFrom, to, StringComparison.OrdinalIgnoreCase))
            {
                Directory.CreateDirectory(Path.GetDirectoryName(to)!);
                if (Directory.Exists(to)) Directory.Delete(to, true);
                Directory.Move(actualFrom, to);
            }

            ReportProgress(progress, phase, 22, "保存包状态清单", mod.Name, canPause: false, canCancel: true,
                logMessage: $"包目录迁移完成（{sw.ElapsedMilliseconds} ms），正在更新 installed.json…");
            mod.Enabled = enabled;
            SaveManifest(store, manifest);
            try
            {
                ReapplyOrRestore(gameDirectory, store, manifest, progress, cancellationToken, phase);
                _logger.LogInformation("{Verb} Bundle 资源包完成：{Name} ({Id}), totalMs={Ms}", verb, mod.Name, id, sw.ElapsedMilliseconds);
                ReportProgress(progress, "done", 100, $"{verb}完成", $"{mod.Name}（总耗时 {sw.ElapsedMilliseconds} ms）", canPause: false, canCancel: false,
                    logMessage: $"[完成] {verb}「{mod.Name}」全部流程结束，总耗时 {sw.ElapsedMilliseconds} ms");
            }
            catch (OperationCanceledException)
            {
                if (Directory.Exists(to) && !string.Equals(actualFrom, to, StringComparison.OrdinalIgnoreCase))
                    Directory.Move(to, actualFrom);
                mod.Enabled = !enabled;
                SaveManifest(store, manifest);
                ReportProgress(progress, "cancelled", 100, "已取消并还原", mod.Name, canPause: false, canCancel: false,
                    logMessage: $"已取消{verb}「{mod.Name}」，目录与清单已回滚");
                throw;
            }
        }
    }

    public void Remove(string gameDirectory, string id, IProgress<ResourceModProgress>? progress = null, CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            var sw = Stopwatch.StartNew();
            cancellationToken.ThrowIfCancellationRequested();
            ReportProgress(progress, "delete", 5, "准备删除 Bundle 包", id, canPause: false, canCancel: true,
                logMessage: $"开始删除 Bundle 资源包：{id}");
            var store = GetStoreDirectory(gameDirectory);
            var manifest = LoadManifest(store);
            var mod = manifest.Mods.FirstOrDefault(item => string.Equals(item.Id, id, StringComparison.OrdinalIgnoreCase));
            if (mod is null)
            {
                ReportProgress(progress, "done", 100, "已完成", "", canPause: false, canCancel: false);
                return;
            }
            if (manifest.Applied is not null && SpeedhackManager.IsGameRunning())
                throw new InvalidOperationException("游戏正在运行，请先退出游戏再删除已应用的资源模组。");

            ReportProgress(progress, "delete", 15, "从清单移除记录", mod.Name, canPause: false, canCancel: true,
                logMessage: $"从 installed.json 移除「{mod.Name}」（{mod.Size / 1024.0 / 1024.0:F2} MB）");
            manifest.Mods.Remove(mod);
            SaveManifest(store, manifest);
            try
            {
                ReapplyOrRestore(gameDirectory, store, manifest, progress, cancellationToken, "delete");
            }
            catch
            {
                manifest.Mods.Add(mod);
                SaveManifest(store, manifest);
                throw;
            }

            ReportProgress(progress, "delete", 92, "清理磁盘文件", mod.Name, canPause: false, canCancel: false,
                logMessage: $"正在删除磁盘目录：{PackageDirectory(store, mod)}");
            TryDeleteDirectory(PackageDirectory(store, mod));
            _logger.LogInformation("删除 Bundle 资源包完成：{Name} ({Id}), totalMs={Ms}", mod.Name, id, sw.ElapsedMilliseconds);
            ReportProgress(progress, "done", 100, "删除完成", $"{mod.Name}（总耗时 {sw.ElapsedMilliseconds} ms）", canPause: false, canCancel: false,
                logMessage: $"[完成] 已彻底删除「{mod.Name}」，总耗时 {sw.ElapsedMilliseconds} ms");
        }
    }

    private void ReapplyOrRestore(
        string gameDirectory,
        string store,
        ResourceModManifest manifest,
        IProgress<ResourceModProgress>? progress = null,
        CancellationToken cancellationToken = default,
        string operationPhase = "apply")
    {
        var remainingEnabled = manifest.Mods.Where(mod => mod.Enabled).ToList();
        if (remainingEnabled.Count > 0)
        {
            var layout = ResourceModCatalog.TryResolve(gameDirectory);
            if (layout is null)
            {
                ReportProgress(progress, operationPhase, 90, "跳过目录重算（未找到游戏资源布局）", "", canPause: false, canCancel: false);
                return;
            }
            if (SpeedhackManager.IsGameRunning())
            {
                ReportProgress(progress, operationPhase, 95, "游戏运行中：清单已更新，退出游戏后点「应用」生效", "", canPause: false, canCancel: false,
                    logMessage: $"游戏正在运行，跳过重写 catalog；仍有 {remainingEnabled.Count} 个启用包待应用");
                return;
            }
            ReportProgress(progress, operationPhase, 28, $"重算并应用其余 {remainingEnabled.Count} 个启用包",
                string.Join("、", remainingEnabled.Select(m => m.Name)), canPause: false,
                logMessage: $"检测到仍有 {remainingEnabled.Count} 个启用的 Bundle 包，需要重算并写回游戏 Catalog（{string.Join("、", remainingEnabled.Select(m => m.Name))}）");
            Apply(gameDirectory, new ScaledModProgress(progress, operationPhase, 28, 96), cancellationToken, operationPhase);
            return;
        }

        if (manifest.Applied is null)
        {
            ReportProgress(progress, operationPhase, 95, "当前未写入过游戏 Catalog，无需还原", "", canPause: false, canCancel: false,
                logMessage: "所有包已停用且当前游戏 Catalog 未曾改写，无需还原备份");
            return;
        }
        ReportProgress(progress, operationPhase, 30, "已无剩余启用包，开始还原官方 Catalog", "", canPause: false, canCancel: false,
            logMessage: "已无剩余启用的 Bundle 包，开始还原官方纯净 Catalog 备份…");
        Restore(gameDirectory, new ScaledModProgress(progress, operationPhase, 30, 96), cancellationToken);
    }

    public ResourcePackageMetadata GetPackageMetadata(string gameDirectory, string id)
    {
        lock (_gate)
        {
            var store = GetStoreDirectory(gameDirectory);
            var manifest = LoadManifest(store);
            var mod = manifest.Mods.FirstOrDefault(m => string.Equals(m.Id, id, StringComparison.OrdinalIgnoreCase))
                ?? throw new InvalidOperationException("找不到该 Bundle 资源包。");
            var dir = PackageDirectory(store, mod);
            if (!Directory.Exists(dir))
                throw new DirectoryNotFoundException("资源包目录不存在。");

            var availableImages = ListPackageImages(dir);
            var meta = ReadMetadataWithNestedFallback(dir, mod.Id, mod.Name, availableImages);
            meta.AvailableImages = availableImages;
            if (meta.Previews.Count == 0 && availableImages.Count > 0)
                meta.Previews = availableImages.Take(4).ToList();
            return meta;
        }
    }

    public ResourcePackageMetadata SavePackageMetadata(string gameDirectory, string id, ResourcePackageMetadata metadata)
    {
        lock (_gate)
        {
            var store = GetStoreDirectory(gameDirectory);
            var manifest = LoadManifest(store);
            var mod = manifest.Mods.FirstOrDefault(m => string.Equals(m.Id, id, StringComparison.OrdinalIgnoreCase))
                ?? throw new InvalidOperationException("找不到该 Bundle 资源包。");
            var dir = PackageDirectory(store, mod);
            if (!Directory.Exists(dir))
                throw new DirectoryNotFoundException("资源包目录不存在。");

            var availableImages = ListPackageImages(dir);
            var normalized = ResourcePackageManifestWriter.NormalizeForType(metadata, "rml_bundle", mod.Id, mod.Name);
            normalized.AvailableImages = availableImages;
            var bundleCount = Directory.EnumerateFiles(dir, "*.bundle", SearchOption.AllDirectories).Count();
            var json = ResourcePackageManifestWriter.BuildResourceJsonString(
                normalized,
                new Dictionary<string, object?> { ["bundleCount"] = bundleCount, ["targetCatalogVersion"] = "1.0.0" },
                null);
            var resTemp = Path.Combine(dir, "resource.json.tmp");
            File.WriteAllText(resTemp, json, new UTF8Encoding(false));
            File.Move(resTemp, Path.Combine(dir, "resource.json"), overwrite: true);

            var licPath = Path.Combine(dir, "LICENSE.txt");
            if (!string.IsNullOrWhiteSpace(normalized.LicenseText))
            {
                var licTemp = licPath + ".tmp";
                File.WriteAllText(licTemp, normalized.LicenseText.TrimEnd() + "\n", new UTF8Encoding(false));
                File.Move(licTemp, licPath, overwrite: true);
            }
            else if (File.Exists(licPath))
            {
                File.Delete(licPath);
            }

            if (!string.IsNullOrWhiteSpace(normalized.Name) && !string.Equals(mod.Name, normalized.Name, StringComparison.Ordinal))
            {
                mod.Name = normalized.Name;
                SaveManifest(store, manifest);
            }

            return normalized;
        }
    }

    public void ExportPackageZip(string gameDirectory, string id, string destinationZip, ResourcePackageMetadata? overrideMetadata = null)
    {
        if (string.IsNullOrWhiteSpace(destinationZip))
            throw new ArgumentException("导出路径不能为空。", nameof(destinationZip));

        lock (_gate)
        {
            var store = GetStoreDirectory(gameDirectory);
            var manifest = LoadManifest(store);
            var mod = manifest.Mods.FirstOrDefault(m => string.Equals(m.Id, id, StringComparison.OrdinalIgnoreCase))
                ?? throw new InvalidOperationException("找不到该 Bundle 资源包。");
            var dir = PackageDirectory(store, mod);
            if (!Directory.Exists(dir))
                throw new DirectoryNotFoundException("资源包目录不存在。");

            var meta = overrideMetadata is not null
                ? SavePackageMetadata(gameDirectory, id, overrideMetadata)
                : GetPackageMetadata(gameDirectory, id);

            var files = Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories)
                .Where(f =>
                {
                    var rel = Path.GetRelativePath(dir, f).Replace('\\', '/');
                    if (rel.StartsWith("_generated/", StringComparison.OrdinalIgnoreCase)
                        || rel.Split('/').Any(seg => seg.StartsWith('.')))
                        return false;
                    var fileName = Path.GetFileName(rel);
                    if (fileName.EndsWith(".bak", StringComparison.OrdinalIgnoreCase)) return false;
                    if (fileName.Equals("resource.json", StringComparison.OrdinalIgnoreCase)) return false;
                    if (fileName.Equals("LICENSE", StringComparison.OrdinalIgnoreCase)
                        || fileName.StartsWith("LICENSE.", StringComparison.OrdinalIgnoreCase))
                        return false;
                    return true;
                })
                .OrderBy(f => f, StringComparer.OrdinalIgnoreCase)
                .ToList();

            if (files.Count == 0)
                throw new InvalidOperationException("该资源包目录里没有可导出的文件。");

            long requiredBytes = files.Sum(f => new FileInfo(f).Length) + 64 * 1024;
            var fullDest = Path.GetFullPath(destinationZip);
            ImportLimits.EnsureFreeSpace(fullDest, requiredBytes);

            var bundleCount = files.Count(f => f.EndsWith(".bundle", StringComparison.OrdinalIgnoreCase));
            var typeMeta = new Dictionary<string, object?>
            {
                ["bundleCount"] = bundleCount,
                ["targetCatalogVersion"] = "1.0.0"
            };

            var tempZip = fullDest + "." + Guid.NewGuid().ToString("N") + ".partial";
            try
            {
                using (var archive = ZipFile.Open(tempZip, ZipArchiveMode.Create))
                {
                    foreach (var file in files)
                    {
                        var rel = Path.GetRelativePath(dir, file).Replace('\\', '/');
                        archive.CreateEntryFromFile(file, rel, CompressionLevel.Optimal);
                    }
                    ResourcePackageManifestWriter.WriteMetadataEntriesToZip(archive, "", meta, typeMeta, null);
                }
                File.Move(tempZip, fullDest, overwrite: true);
            }
            finally
            {
                if (File.Exists(tempZip)) File.Delete(tempZip);
            }
        }
    }

    internal static string[] FormatApplyMessages(IEnumerable<EngineDiagnostic> diagnostics) =>
        diagnostics
            .Where(d => d.Severity is DiagnosticSeverity.Error or DiagnosticSeverity.Warning)
            .OrderBy(d => d.Severity == DiagnosticSeverity.Error ? 0 : 1)
            .ThenBy(d => string.Equals(d.Code, "UNITY_VERSION_MISMATCH", StringComparison.Ordinal) ? 0 : 1)
            .Select(d => $"[{(d.Severity == DiagnosticSeverity.Error ? "E" : "W")}] {d.Message}")
            .Take(50)
            .ToArray();

    private static ResourcePackageMetadata ReadPackageMetadataSummary(string dir, ResourceModPackage mod)
    {
        if (!Directory.Exists(dir))
            return new ResourcePackageMetadata { Id = mod.Id, Type = "rml_bundle", Name = mod.Name };
        return ReadMetadataWithNestedFallback(dir, mod.Id, mod.Name);
    }

    private static ResourcePackageMetadata ReadMetadataWithNestedFallback(
        string dir,
        string fallbackId,
        string fallbackName,
        IReadOnlyList<string>? availableImages = null)
    {
        var meta = ResourcePackageManifestWriter.ReadFromDirectory(dir, "rml_bundle", fallbackId, fallbackName, availableImages);
        if (!File.Exists(Path.Combine(dir, "resource.json")))
        {
            var nestedRes = Directory.EnumerateFiles(dir, "resource.json", SearchOption.AllDirectories)
                .FirstOrDefault();
            if (nestedRes is not null)
            {
                var nestedDir = Path.GetDirectoryName(nestedRes)!;
                var nested = ResourcePackageManifestWriter.ReadFromDirectory(nestedDir, "rml_bundle", fallbackId, fallbackName, availableImages);
                if (!string.IsNullOrWhiteSpace(nested.Name)) meta.Name = nested.Name;
                if (!string.IsNullOrWhiteSpace(nested.Author)) meta.Author = nested.Author;
                if (!string.IsNullOrWhiteSpace(nested.Summary)) meta.Summary = nested.Summary;
                if (!string.IsNullOrWhiteSpace(nested.Description)) meta.Description = nested.Description;
                if (!string.IsNullOrWhiteSpace(nested.License)) meta.License = nested.License;
                if (!string.IsNullOrWhiteSpace(nested.LicenseText) && string.IsNullOrWhiteSpace(meta.LicenseText))
                    meta.LicenseText = nested.LicenseText;
                if (nested.Tags.Count > 0) meta.Tags = nested.Tags;
                if (nested.Credits.Count > 0) meta.Credits = nested.Credits;
                if (!string.IsNullOrWhiteSpace(nested.Id)) meta.Id = nested.Id;
                if (!string.IsNullOrWhiteSpace(nested.Version)) meta.Version = nested.Version;
            }
        }
        return meta;
    }

    private static List<string> ListPackageImages(string dir)
    {
        if (!Directory.Exists(dir)) return [];
        return Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories)
            .Where(f =>
            {
                var ext = Path.GetExtension(f).ToLowerInvariant();
                if (ext is not (".png" or ".jpg" or ".jpeg" or ".webp" or ".bmp")) return false;
                var rel = Path.GetRelativePath(dir, f).Replace('\\', '/');
                return !rel.StartsWith("_generated/", StringComparison.OrdinalIgnoreCase);
            })
            .Select(f => Path.GetRelativePath(dir, f).Replace('\\', '/'))
            .OrderBy(rel => rel.StartsWith("previews/", StringComparison.OrdinalIgnoreCase) ? 0 : 1)
            .ThenBy(rel => rel, StringComparer.OrdinalIgnoreCase)
            .Take(16)
            .ToList();
    }

    private static string ComputeSignature(string store, IEnumerable<ResourceModPackage> mods)
    {
        var builder = new StringBuilder();
        foreach (var mod in mods.OrderBy(item => item.Id, StringComparer.OrdinalIgnoreCase))
        {
            builder.Append(mod.Id).Append('/').Append(mod.Enabled ? '1' : '0').Append('/').Append(mod.FileCount).Append('\n');
        }
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(builder.ToString())));
    }

    private static string BuildPackageId(string name, long length)
    {
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(name + "\n" + length.ToString()));
        return "rm-" + Convert.ToHexString(hash)[..12].ToLowerInvariant();
    }

    private static void SyncPackageFolders(string store, ResourceModManifest manifest)
    {
        foreach (var mod in manifest.Mods)
        {
            var expected = Path.Combine(store, mod.Enabled ? PackagesFolderName : DisabledFolderName, mod.Id);
            var other = Path.Combine(store, mod.Enabled ? DisabledFolderName : PackagesFolderName, mod.Id);
            if (Directory.Exists(expected))
            {
                if (Directory.Exists(other)) TryDeleteDirectory(other);
                continue;
            }
            if (!Directory.Exists(other)) continue;
            Directory.CreateDirectory(Path.GetDirectoryName(expected)!);
            Directory.Move(other, expected);
        }
    }

    private static string PackageDirectory(string store, ResourceModPackage mod)
    {
        var primary = Path.Combine(store, mod.Enabled ? PackagesFolderName : DisabledFolderName, mod.Id);
        if (Directory.Exists(primary)) return primary;
        var fallback = Path.Combine(store, mod.Enabled ? DisabledFolderName : PackagesFolderName, mod.Id);
        return Directory.Exists(fallback) ? fallback : primary;
    }

    private static (int Files, long Size) MeasureDirectory(string dir)
    {
        if (!Directory.Exists(dir)) return (0, 0);
        try
        {
            var files = Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories).ToList();
            var assetCount = files.Count(f =>
                !Skins.ResourcePackageManifestWriter.IsIgnoredPackageDocOrPreview(
                    Path.GetRelativePath(dir, f).Replace('\\', '/')));
            return (assetCount, files.Sum(file => new FileInfo(file).Length));
        }
        catch (IOException) { return (0, 0); }
        catch (UnauthorizedAccessException) { return (0, 0); }
    }

    private static bool ContainsMojibakeNames(string dir)
    {
        if (!Directory.Exists(dir)) return false;
        try
        {
            foreach (var entry in Directory.EnumerateFileSystemEntries(dir, "*", SearchOption.AllDirectories))
                if (entry.Contains('\uFFFD')) return true;
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        return false;
    }

    private static bool HasRecognizableContent(string dir)
    {
        foreach (var file in Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories))
        {
            var name = Path.GetFileName(file);
            if (name.EndsWith(".bundle", StringComparison.OrdinalIgnoreCase)
                || name.Equals("__data", StringComparison.OrdinalIgnoreCase)
                || name.Equals(AstralPackManifest.FileName, StringComparison.OrdinalIgnoreCase)
                || name.Equals("mod.json", StringComparison.OrdinalIgnoreCase)
                || name.Equals("replace.txt", StringComparison.OrdinalIgnoreCase)
                || name.EndsWith(".png", StringComparison.OrdinalIgnoreCase)
                || name.EndsWith(".jpg", StringComparison.OrdinalIgnoreCase)
                || name.EndsWith(".jpeg", StringComparison.OrdinalIgnoreCase)
                || name.Contains(".patch.", StringComparison.OrdinalIgnoreCase))
                return true;
        }
        return false;
    }

    private static bool fileExists(string dir, string pattern) =>
        Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories)
            .Any(file => Path.GetFileName(file).Contains(pattern, StringComparison.OrdinalIgnoreCase));

    private static ResourceModManifest LoadManifest(string store)
    {
        var path = Path.Combine(store, ManifestFileName);
        if (!File.Exists(path)) return new ResourceModManifest();
        try
        {
            return JsonSerializer.Deserialize<ResourceModManifest>(File.ReadAllText(path), JsonOptions)
                ?? new ResourceModManifest();
        }
        catch (JsonException ex)
        {
            throw new InvalidDataException("资源模组清单已损坏：" + path, ex);
        }
    }

    private static void SaveManifest(string store, ResourceModManifest manifest)
    {
        Directory.CreateDirectory(store);
        var path = Path.Combine(store, ManifestFileName);
        var temp = path + ".tmp";
        File.WriteAllText(temp, JsonSerializer.Serialize(manifest, JsonOptions));
        File.Move(temp, path, overwrite: true);
    }

    private static void TryDeleteDirectory(string path)
    {
        try { if (Directory.Exists(path)) Directory.Delete(path, true); } catch { }
    }

    private static void ReportProgress(
        IProgress<ResourceModProgress>? progress,
        string phase,
        int percent,
        string task,
        string detail,
        bool canPause = true,
        bool canCancel = true,
        string? logMessage = null)
    {
        progress?.Report(new ResourceModProgress
        {
            Phase = phase,
            Percent = Math.Clamp(percent, 0, 100),
            Task = task,
            Detail = detail,
            LogMessage = logMessage,
            Paused = false,
            CanPause = canPause,
            CanCancel = canCancel
        });
    }

    private sealed class SyncEngineProgress(IProgress<ResourceModProgress> inner) : IProgress<EngineProgress>
    {
        public void Report(EngineProgress p) => inner.Report(new ResourceModProgress
        {
            Phase = p.Phase,
            Percent = p.Percent,
            Task = p.Task,
            Detail = p.Detail,
            LogMessage = p.LogMessage,
            Paused = p.Paused,
            CanPause = p.CanPause,
            CanCancel = p.CanCancel
        });
    }

    private sealed class ScaledModProgress(
        IProgress<ResourceModProgress>? inner,
        string phaseOverride,
        int startPercent,
        int endPercent) : IProgress<ResourceModProgress>
    {
        public void Report(ResourceModProgress value)
        {
            if (inner is null) return;
            var isTerminal = value.Phase is "done" or "cancelled";
            var clamped = Math.Clamp(value.Percent, 0, 100);
            var scaled = isTerminal && value.Percent >= 100
                ? (endPercent >= 100 ? 100 : endPercent)
                : startPercent + (int)Math.Round((endPercent - startPercent) * (clamped / 100.0));

            inner.Report(new ResourceModProgress
            {
                Phase = isTerminal ? value.Phase : phaseOverride,
                Percent = Math.Clamp(scaled, 0, 100),
                Task = value.Task,
                Detail = value.Detail,
                LogMessage = value.LogMessage,
                Paused = value.Paused,
                CanPause = value.CanPause,
                CanCancel = value.CanCancel
            });
        }
    }

    /// <summary>纯托管 WPF WIC 图片解码器：输出 RGBA8888 像素，彻底淘汰 PVRTexLib.dll 与 System.Drawing.Common。</summary>
    private sealed class WpfImageDecoder : IImageDecoder
    {
        public static readonly WpfImageDecoder Instance = new();

        public DecodedImageRgba32 DecodeRgba32(string filePath)
        {
            using var stream = File.OpenRead(filePath);
            var decoder = BitmapDecoder.Create(stream, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
            var frame = decoder.Frames[0];
            var converted = new FormatConvertedBitmap(frame, PixelFormats.Bgra32, null, 0);
            int width = converted.PixelWidth;
            int height = converted.PixelHeight;
            int stride = width * 4;
            var pixels = new byte[stride * height];
            converted.CopyPixels(pixels, stride, 0);

            // BGRA -> RGBA 原地交换红蓝通道
            for (int i = 0; i < pixels.Length; i += 4)
            {
                (pixels[i], pixels[i + 2]) = (pixels[i + 2], pixels[i]);
            }

            return new DecodedImageRgba32(width, height, pixels);
        }
    }
}
