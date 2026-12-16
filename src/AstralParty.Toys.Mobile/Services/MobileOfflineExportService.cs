using System.IO.Compression;
using AstralParty.Toys.Mobile.Bundles;
using AstralParty.Toys.Mobile.Channels;
using AstralParty.Toys.Mobile.Logging;
using AstralParty.Toys.Mobile.Models;
using AstralParty.Toys.Mobile.Patching;
using AstralParty.Toys.Mobile.Payload;

namespace AstralParty.Toys.Mobile.Services;

/// <summary>
/// 离线安卓覆盖包（<c>.zip</c>）导出结果。
/// </summary>
public sealed class MobileOfflineExportResult
{
    public bool Ok { get; init; }
    public string Message { get; init; } = "";
    public string Detail { get; init; } = "";
    public string OutputPath { get; init; } = "";
    public int FileCount { get; init; }
    public long ArchiveBytes { get; init; }
    public string BundleOuter { get; init; } = "";
    public string BundleInner { get; init; } = "";
    public bool IncludedPatchedBundle { get; init; }
    public int LoaderFileCount { get; init; }
    public List<string> Warnings { get; init; } = [];
}

/// <summary>
/// 将离线安卓工作目录打包为可直接传回手机解压覆盖的标准 <c>files/</c> 压缩包：
/// <list type="bullet">
///   <item><c>files/com.unity.addressables/AssetBundles/&lt;outer&gt;/&lt;inner&gt;/__data</c>（仅打包当前已注入代码包，不把数百 MB 未改动缓存一并塞入）</item>
///   <item><c>files/CesiumLoader/**</c>（引导、SDK、已安装/停用模组及配置、内容包与皮肤、数据文件）</item>
/// </list>
/// 玩家在华为鸿蒙 / 无 ADB 手机上用自带文件管理解压出 <c>files</c> 文件夹，直接覆盖到
/// <c>Android/data/&lt;AppId&gt;/</c> 即可生效。
/// </summary>
public static class MobileOfflineExportService
{
    private static readonly string[] SkipFileNames =
    [
        ".aspatoys-write-probe",
        ".DS_Store",
        "Thumbs.db",
    ];

    public static async Task<MobileOfflineExportResult> ExportAsync(
        MobileTarget target,
        string outputZipPath,
        MobileOperationLog? log = null,
        Action<string, int>? progress = null,
        CancellationToken cancellationToken = default)
    {
        if (!string.Equals(target.Kind, LocalDirectoryChannel.ChannelKind, StringComparison.OrdinalIgnoreCase))
        {
            return new MobileOfflineExportResult
            {
                Ok = false,
                Message = "仅离线安卓目录目标支持导出覆盖压缩包",
            };
        }

        if (string.IsNullOrWhiteSpace(target.Serial) || !Directory.Exists(target.Serial))
        {
            return new MobileOfflineExportResult
            {
                Ok = false,
                Message = $"离线目录不存在：{target.Serial}",
            };
        }

        if (string.IsNullOrWhiteSpace(outputZipPath))
        {
            return new MobileOfflineExportResult
            {
                Ok = false,
                Message = "未指定导出压缩包保存路径",
            };
        }

        var containerRoot = LocalDirectoryChannel.NormalizeDirectoryPath(target.Serial);
        var loaderDir = Path.Combine(containerRoot, MobilePaths.LoaderRelative);
        var warnings = new List<string>();

        if (!Directory.Exists(loaderDir))
        {
            return new MobileOfflineExportResult
            {
                Ok = false,
                Message = "目录中尚未部署 CesiumLoader，请先点击「一键部署并注入」后再导出",
            };
        }

        var expectedBootstrap = Path.Combine(
            loaderDir,
            MobilePayload.DeviceRelativePath(MobileInstallService.BootDll, android: true)
                .Replace('/', Path.DirectorySeparatorChar));
        if (!File.Exists(expectedBootstrap))
        {
            warnings.Add($"未找到 {MobilePayload.DeviceRelativePath(MobileInstallService.BootDll, android: true)}，请确认已完整投放移动端载荷");
        }

        progress?.Invoke("正在定位已注入的代码包…", 15);
        var (bundleOuter, bundleInner, bundlePath, bundleWarning) = await LocateBundleAsync(
            containerRoot, target, cancellationToken);
        if (!string.IsNullOrEmpty(bundleWarning))
            warnings.Add(bundleWarning);

        var includedPatchedBundle = false;
        if (!string.IsNullOrEmpty(bundlePath) && File.Exists(bundlePath))
        {
            try
            {
                var bundleBytes = await File.ReadAllBytesAsync(bundlePath, cancellationToken);
                var assembly = RuntimeAssemblyReader.Read(bundleBytes, AddressablesCatalog.RuntimeAssetKey);
                var dll = assembly.Assembly ?? [];
                var injected = PatchMarkerDetector.ContainsCurrentMarker(dll) || PatchMarkerDetector.ContainsLegacyMarker(dll);
                var hasAndroidBoot = PatchMarkerDetector.ContainsAndroidBootstrapPath(dll);
                if (!injected)
                {
                    warnings.Add("当前代码包尚未注入引导标记，建议先点击「一键部署并注入」再导出");
                }
                else if (PatchMarkerDetector.ContainsCurrentMarker(dll) && !hasAndroidBoot)
                {
                    warnings.Add("检测到旧版注入路径（未指向 bootstrap/），建议先重新注入");
                }
                else
                {
                    includedPatchedBundle = true;
                }
            }
            catch (Exception ex)
            {
                warnings.Add($"校验代码包失败（仍会按原样打入）：{ex.Message}");
            }
        }

        progress?.Invoke("正在收集 CesiumLoader 文件…", 35);
        var loaderFiles = Directory.EnumerateFiles(loaderDir, "*", SearchOption.AllDirectories)
            .Where(path => !ShouldSkip(loaderDir, path))
            .OrderBy(path => path, StringComparer.OrdinalIgnoreCase)
            .ToList();

        if (loaderFiles.Count == 0 && string.IsNullOrEmpty(bundlePath))
        {
            return new MobileOfflineExportResult
            {
                Ok = false,
                Message = "没有可导出的加载器文件或补丁代码包",
            };
        }

        var fullOutput = Path.GetFullPath(outputZipPath);
        var outParent = Path.GetDirectoryName(fullOutput);
        if (!string.IsNullOrEmpty(outParent))
            Directory.CreateDirectory(outParent);

        var tempZip = fullOutput + ".tmp-" + Guid.NewGuid().ToString("N")[..8];
        var writtenCount = 0;
        try
        {
            await using (var fs = new FileStream(tempZip, FileMode.Create, FileAccess.ReadWrite, FileShare.None))
            using (var zip = new ZipArchive(fs, ZipArchiveMode.Create, leaveOpen: false))
            {
                var totalWork = loaderFiles.Count + (string.IsNullOrEmpty(bundlePath) ? 0 : 1);
                var processed = 0;

                if (!string.IsNullOrEmpty(bundlePath) && File.Exists(bundlePath))
                {
                    progress?.Invoke($"正在写入代码包 {bundleInner}/__data…", 45);
                    var entryName = $"files/{MobilePaths.BundlesRelative}/{bundleOuter}/{bundleInner}/__data";
                    await AddFileAsync(zip, bundlePath, entryName, cancellationToken);
                    writtenCount++;
                    processed++;
                }

                foreach (var file in loaderFiles)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    var rel = Path.GetRelativePath(loaderDir, file).Replace('\\', '/');
                    var entryName = $"files/{MobilePaths.LoaderRelative}/{rel}";
                    await AddFileAsync(zip, file, entryName, cancellationToken);
                    writtenCount++;
                    processed++;
                    if (processed % 15 == 0 || processed == totalWork)
                    {
                        var pct = 45 + (int)(processed * 50.0 / Math.Max(1, totalWork));
                        progress?.Invoke($"正在打包 CesiumLoader（{processed}/{totalWork}）…", pct);
                    }
                }
            }

            File.Move(tempZip, fullOutput, overwrite: true);
        }
        catch
        {
            try
            {
                if (File.Exists(tempZip))
                    File.Delete(tempZip);
            }
            catch
            {
                // 清理临时 zip 尽力而为
            }
            throw;
        }

        var archiveBytes = new FileInfo(fullOutput).Length;
        var appId = string.IsNullOrWhiteSpace(target.AppId) ? MobilePaths.AndroidCandidateIds[0] : target.AppId;
        var summaryParts = new List<string>
        {
            $"共 {writtenCount} 个文件（{archiveBytes / (1024.0 * 1024.0):F2} MB）",
            string.IsNullOrEmpty(bundleInner) ? "不含代码包" : $"含代码包 {bundleOuter}/{bundleInner}",
            $"解压后将 files 覆盖至 Android/data/{appId}/",
        };
        if (warnings.Count > 0)
            summaryParts.Add("注意：" + string.Join("；", warnings));

        var detail = string.Join(" · ", summaryParts);
        log?.Info($"已导出离线覆盖包：{fullOutput}（{detail}）");
        progress?.Invoke("导出完成", 100);

        return new MobileOfflineExportResult
        {
            Ok = true,
            Message = warnings.Count == 0
                ? $"已导出手机覆盖包：{Path.GetFileName(fullOutput)}"
                : $"已导出手机覆盖包（含 {warnings.Count} 条提示）：{Path.GetFileName(fullOutput)}",
            Detail = detail,
            OutputPath = fullOutput,
            FileCount = writtenCount,
            ArchiveBytes = archiveBytes,
            BundleOuter = bundleOuter,
            BundleInner = bundleInner,
            IncludedPatchedBundle = includedPatchedBundle,
            LoaderFileCount = loaderFiles.Count,
            Warnings = warnings,
        };
    }

    private static async Task<(string Outer, string Inner, string Path, string Warning)> LocateBundleAsync(
        string containerRoot,
        MobileTarget target,
        CancellationToken cancellationToken)
    {
        IDeviceFileSystem fs = new LocalDirectoryFileSystem(containerRoot);
        var root = LocalDirectoryChannel.VirtualRoot;
        var addressablesDir = root + MobilePaths.AddressablesRelative;
        var bundlesRoot = root + MobilePaths.BundlesRelative;

        try
        {
            var catalogName = await MobileDeviceAccess.SelectLatestCatalogAsync(fs, addressablesDir, cancellationToken);
            if (!string.IsNullOrEmpty(catalogName))
            {
                var catalogBytes = await fs.ReadAllBytesAsync($"{addressablesDir}/{catalogName}", cancellationToken);
                var catalog = AddressablesCatalog.Parse(catalogBytes);
                var inner = catalog.BundleHashFor(AddressablesCatalog.RuntimeAssetKey);
                if (!string.IsNullOrEmpty(inner))
                {
                    string? outer = null;
                    if (!string.IsNullOrEmpty(target.BundleOuter) &&
                        await fs.ExistsAsync($"{bundlesRoot}/{target.BundleOuter}/{inner}/__data", cancellationToken))
                    {
                        outer = target.BundleOuter;
                    }
                    outer ??= await fs.FindBundleOuterAsync(bundlesRoot, inner, cancellationToken);
                    if (!string.IsNullOrEmpty(outer))
                    {
                        var diskPath = Path.Combine(
                            containerRoot,
                            MobilePaths.BundlesRelative.Replace('/', Path.DirectorySeparatorChar),
                            outer,
                            inner,
                            "__data");
                        return (outer, inner, diskPath, "");
                    }
                }
            }
        }
        catch
        {
            // catalog 解析失败时继续尝试回退查找已注入的 __data
        }

        // 回退：若用户只记录了 BundleOuter/InstalledInner，或直接扫描 AssetBundles 寻找带注入标记的 __data
        var bundlesDisk = Path.Combine(containerRoot, MobilePaths.BundlesRelative.Replace('/', Path.DirectorySeparatorChar));
        if (!string.IsNullOrEmpty(target.BundleOuter) && !string.IsNullOrEmpty(target.InstalledInner))
        {
            var recorded = Path.Combine(bundlesDisk, target.BundleOuter, target.InstalledInner, "__data");
            if (File.Exists(recorded))
                return (target.BundleOuter, target.InstalledInner, recorded, "");
        }

        if (Directory.Exists(bundlesDisk))
        {
            foreach (var outerDir in Directory.EnumerateDirectories(bundlesDisk))
            {
                foreach (var innerDir in Directory.EnumerateDirectories(outerDir))
                {
                    var candidate = Path.Combine(innerDir, "__data");
                    if (!File.Exists(candidate))
                        continue;
                    try
                    {
                        var bytes = await File.ReadAllBytesAsync(candidate, cancellationToken);
                        var asm = RuntimeAssemblyReader.Read(bytes, AddressablesCatalog.RuntimeAssetKey);
                        if (asm.Assembly is { Length: > 0 } dll && PatchMarkerDetector.ContainsMarker(dll))
                        {
                            return (Path.GetFileName(outerDir), Path.GetFileName(innerDir), candidate, "");
                        }
                    }
                    catch
                    {
                        // 非代码包或损坏文件，跳过
                    }
                }
            }
        }

        return ("", "", "", "未在 com.unity.addressables 中找到当前代码包（仅打包了 CesiumLoader 目录）");
    }

    private static bool ShouldSkip(string loaderDir, string filePath)
    {
        var fileName = Path.GetFileName(filePath);
        if (SkipFileNames.Contains(fileName, StringComparer.OrdinalIgnoreCase))
            return true;
        if (fileName.Contains(".cesium-tmp", StringComparison.OrdinalIgnoreCase))
            return true;

        var rel = Path.GetRelativePath(loaderDir, filePath).Replace('\\', '/');
        // 不把旧的本机运行日志带回手机覆盖
        if (rel.StartsWith("logs/", StringComparison.OrdinalIgnoreCase))
            return true;

        return false;
    }

    private static async Task AddFileAsync(
        ZipArchive zip, string sourcePath, string entryName, CancellationToken cancellationToken)
    {
        var entry = zip.CreateEntry(entryName, CompressionLevel.Optimal);
        await using var source = new FileStream(sourcePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        await using var dest = entry.Open();
        await source.CopyToAsync(dest, cancellationToken);
    }
}
