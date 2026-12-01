using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using AstralParty.Toys.AssetEngine.Catalog;
using AstralParty.Toys.AssetEngine.Engine;
using AstralParty.Toys.AssetEngine.Layout;
using AstralParty.Toys.AssetEngine.Planners;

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

    public ResourceModApplyResult Apply(string gameDirectory, IProgress<ResourceModProgress>? progress = null, CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            cancellationToken.ThrowIfCancellationRequested();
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
                cancellationToken);

            _logger.LogInformation("Prism 引擎开始应用资源模组：gameDir={GameDir}, catalogVersion={Version}",
                layout.GameDirectory, layout.CatalogVersion);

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

            var messages = result.Diagnostics
                .Where(d => d.Severity is DiagnosticSeverity.Error or DiagnosticSeverity.Warning)
                .OrderBy(d => d.Severity == DiagnosticSeverity.Error ? 0 : 1)
                .Select(d => $"[{(d.Severity == DiagnosticSeverity.Error ? "E" : "W")}] {d.Message}")
                .Take(50)
                .ToArray();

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

    public void Restore(string gameDirectory)
    {
        lock (_gate)
        {
            var layout = ResourceModCatalog.TryResolve(gameDirectory)
                ?? throw new InvalidOperationException("未能识别游戏目录。");
            MigrateLegacyStoreIfNeeded(layout.Inner);

            var store = layout.Inner.Prism.Root;
            var manifest = LoadManifest(store);
            if (manifest.Applied is null)
                throw new InvalidOperationException("当前没有已应用的资源模组。");

            if (string.Equals(manifest.Applied.CatalogVersion, layout.CatalogVersion, StringComparison.OrdinalIgnoreCase))
            {
                _engine.Restore(layout.Inner);
            }

            manifest.Applied = null;
            SaveManifest(store, manifest);
        }
    }

    public void SetEnabled(string gameDirectory, string id, bool enabled, IProgress<ResourceModProgress>? progress = null, CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var store = GetStoreDirectory(gameDirectory);
            var manifest = LoadManifest(store);
            var mod = manifest.Mods.FirstOrDefault(item => string.Equals(item.Id, id, StringComparison.OrdinalIgnoreCase))
                ?? throw new InvalidOperationException("找不到该资源模组。");
            if (mod.Enabled == enabled) return;
            if (manifest.Applied is not null && SpeedhackManager.IsGameRunning())
                throw new InvalidOperationException("游戏正在运行，请先退出游戏再启停已应用的资源模组。");

            var actualFrom = PackageDirectory(store, mod);
            var to = Path.Combine(store, enabled ? PackagesFolderName : DisabledFolderName, id);
            if (Directory.Exists(actualFrom) && !string.Equals(actualFrom, to, StringComparison.OrdinalIgnoreCase))
            {
                Directory.CreateDirectory(Path.GetDirectoryName(to)!);
                if (Directory.Exists(to)) Directory.Delete(to, true);
                Directory.Move(actualFrom, to);
            }

            mod.Enabled = enabled;
            SaveManifest(store, manifest);
            try
            {
                ReapplyOrRestore(gameDirectory, store, manifest, progress, cancellationToken);
            }
            catch (OperationCanceledException)
            {
                if (Directory.Exists(to) && !string.Equals(actualFrom, to, StringComparison.OrdinalIgnoreCase))
                    Directory.Move(to, actualFrom);
                mod.Enabled = !enabled;
                SaveManifest(store, manifest);
                throw;
            }
        }
    }

    public void Remove(string gameDirectory, string id, IProgress<ResourceModProgress>? progress = null, CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var store = GetStoreDirectory(gameDirectory);
            var manifest = LoadManifest(store);
            var mod = manifest.Mods.FirstOrDefault(item => string.Equals(item.Id, id, StringComparison.OrdinalIgnoreCase));
            if (mod is null) return;
            if (manifest.Applied is not null && SpeedhackManager.IsGameRunning())
                throw new InvalidOperationException("游戏正在运行，请先退出游戏再删除已应用的资源模组。");

            manifest.Mods.Remove(mod);
            SaveManifest(store, manifest);
            try
            {
                ReapplyOrRestore(gameDirectory, store, manifest, progress, cancellationToken);
            }
            catch
            {
                manifest.Mods.Add(mod);
                SaveManifest(store, manifest);
                throw;
            }
            TryDeleteDirectory(PackageDirectory(store, mod));
        }
    }

    private void ReapplyOrRestore(
        string gameDirectory,
        string store,
        ResourceModManifest manifest,
        IProgress<ResourceModProgress>? progress = null,
        CancellationToken cancellationToken = default)
    {
        if (manifest.Mods.Any(mod => mod.Enabled))
        {
            var layout = ResourceModCatalog.TryResolve(gameDirectory);
            if (layout is null || SpeedhackManager.IsGameRunning()) return;
            Apply(gameDirectory, progress, cancellationToken);
            return;
        }

        if (manifest.Applied is null) return;
        Restore(gameDirectory);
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
            return (files.Count, files.Sum(file => new FileInfo(file).Length));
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
        bool canCancel = true)
    {
        progress?.Report(new ResourceModProgress
        {
            Phase = phase,
            Percent = Math.Clamp(percent, 0, 100),
            Task = task,
            Detail = detail,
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
            Paused = p.Paused,
            CanPause = p.CanPause,
            CanCancel = p.CanCancel
        });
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
