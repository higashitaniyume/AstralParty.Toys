using System.Text;
using AstralParty.Toys.Mobile.Models;

namespace AstralParty.Toys.Mobile.Channels;

/// <summary>
/// 离线安卓目录的布局探测结果（将用户选择的任意层级目录归一到与手机 <c>files/</c> 对齐的容器根）。
/// </summary>
public sealed record LocalDirectoryLayout(
    string ContainerRoot,
    string DetectedAppId,
    bool HasAddressables,
    string Note = "");

/// <summary>
/// 本地离线安卓目录通道（适用于华为鸿蒙 7.0+ / 卓易通等无法开启 ADB 的安卓环境，或离线预配与打包场景）。
///
/// 目录结构与手机上 <c>/sdcard/Android/data/&lt;AppId&gt;/files/</c> 一一对应：
/// 玩家把手机里的 <c>com.unity.addressables</c> 拷入电脑目录后，Toys 复用全部注入、载荷投放、
/// 模组/内容包管理能力在该目录内就地操作，最后导出标准 <c>files/</c> 覆盖压缩包回传手机即可。
/// </summary>
public sealed class LocalDirectoryChannel : IDeviceChannel
{
    public const string ChannelKind = "android-offline";
    public const string VirtualRoot = "files/";

    private readonly Func<IReadOnlyList<MobileTarget>> _targetsProvider;

    public LocalDirectoryChannel(Func<IReadOnlyList<MobileTarget>>? targetsProvider = null)
    {
        _targetsProvider = targetsProvider ?? (() => []);
    }

    public string Kind => ChannelKind;

    public string BuildRoot(MobileTarget target) => VirtualRoot;

    /// <summary>
    /// 检查已保存的离线目录目标：本地目录仍存在即视为在线，目录被移动或删除则由调用方标离线。
    /// </summary>
    public Task<IReadOnlyList<DeviceInfo>> DiscoverAsync(CancellationToken cancellationToken = default)
    {
        var results = new List<DeviceInfo>();
        foreach (var target in _targetsProvider())
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (!string.Equals(target.Kind, ChannelKind, StringComparison.OrdinalIgnoreCase))
                continue;
            if (string.IsNullOrWhiteSpace(target.Serial) || !Directory.Exists(target.Serial))
                continue;

            results.Add(new DeviceInfo
            {
                Kind = ChannelKind,
                Id = target.Serial,
                Label = string.IsNullOrWhiteSpace(target.Label) ? DefaultLabelFor(target.Serial) : target.Label,
                Model = string.IsNullOrWhiteSpace(target.Model) ? "离线目录（无 ADB / 鸿蒙）" : target.Model,
                OsVersion = string.IsNullOrWhiteSpace(target.OsVersion) ? "Android / HarmonyOS" : target.OsVersion,
                Paired = true,
                State = "offline-dir",
                LastSeen = DateTimeOffset.Now.ToString("o"),
            });
        }

        return Task.FromResult<IReadOnlyList<DeviceInfo>>(results);
    }

    /// <summary>
    /// 离线目录没有真机 PackageManager，列出常见安卓游戏包名（含目录路径中自动识别的包名）供用户确认或切换渠道服。
    /// </summary>
    public Task<IReadOnlyList<MobilePackageCandidate>> FindGamePackagesAsync(
        string serial, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(serial) || !Directory.Exists(serial))
            return Task.FromResult<IReadOnlyList<MobilePackageCandidate>>([]);

        var layout = ResolveLayout(serial);
        var hasCache = Directory.Exists(Path.Combine(layout.ContainerRoot, MobilePaths.AddressablesRelative));

        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var list = new List<MobilePackageCandidate>();

        void AddCandidate(string appId, string matchedBy)
        {
            if (string.IsNullOrWhiteSpace(appId) || !seen.Add(appId))
                return;
            list.Add(new MobilePackageCandidate
            {
                AppId = appId,
                Name = "离线目录包名",
                Version = "",
                HasCache = hasCache,
                ContainerAccessible = true,
                MatchedBy = matchedBy,
            });
        }

        if (!string.IsNullOrWhiteSpace(layout.DetectedAppId))
            AddCandidate(layout.DetectedAppId, "目录路径识别");

        foreach (var known in _targetsProvider())
        {
            if (string.Equals(known.Kind, ChannelKind, StringComparison.OrdinalIgnoreCase) &&
                string.Equals(known.Serial, serial, StringComparison.OrdinalIgnoreCase) &&
                !string.IsNullOrWhiteSpace(known.AppId))
            {
                AddCandidate(known.AppId, "当前绑定包名");
            }
        }

        foreach (var candidate in MobilePaths.AndroidCandidateIds)
            AddCandidate(candidate, "常见安卓包名");

        return Task.FromResult<IReadOnlyList<MobilePackageCandidate>>(list);
    }

    public Task<IDeviceFileSystem> OpenAsync(MobileTarget target, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(target.Serial))
            throw new InvalidOperationException("离线目录目标缺少本地路径");
        var full = NormalizeDirectoryPath(target.Serial);
        if (!Directory.Exists(full))
            throw new DirectoryNotFoundException($"离线目录不存在：{full}");

        return Task.FromResult<IDeviceFileSystem>(new LocalDirectoryFileSystem(full));
    }

    /// <summary>
    /// 根据用户选择的目录自动探测与规范化布局：
    /// 支持选择 <c>files/</c>、<c>&lt;pkg&gt;/</c>、<c>com.unity.addressables/</c> 或包含 <c>Android/data/&lt;pkg&gt;/files/</c> 的目录。
    /// </summary>
    public static LocalDirectoryLayout ResolveLayout(string selectedPath)
    {
        if (string.IsNullOrWhiteSpace(selectedPath))
            throw new ArgumentException("请选择一个有效的本地文件夹", nameof(selectedPath));

        var full = NormalizeDirectoryPath(selectedPath);
        if (!Directory.Exists(full))
            throw new DirectoryNotFoundException($"目录不存在：{full}");

        // 1. 直接选了容器根（内含 com.unity.addressables）
        if (Directory.Exists(Path.Combine(full, MobilePaths.AddressablesRelative)))
        {
            return new LocalDirectoryLayout(
                full,
                InferAppIdFromContainerRoot(full),
                HasAddressables: true);
        }

        // 2. 选了 <pkg> 目录（内含 files/com.unity.addressables）
        var filesSub = Path.Combine(full, "files");
        if (Directory.Exists(Path.Combine(filesSub, MobilePaths.AddressablesRelative)))
        {
            var folderName = Path.GetFileName(full);
            var appId = LooksLikePackageName(folderName) ? folderName : InferAppIdFromContainerRoot(filesSub);
            return new LocalDirectoryLayout(
                filesSub,
                appId,
                HasAddressables: true,
                Note: "已自动定位到其下的 files 目录");
        }

        // 3. 玩家直接选了 com.unity.addressables 文件夹本身
        if (string.Equals(Path.GetFileName(full), MobilePaths.AddressablesRelative, StringComparison.OrdinalIgnoreCase))
        {
            var parent = Directory.GetParent(full)?.FullName;
            if (!string.IsNullOrWhiteSpace(parent) && !IsDriveRoot(parent))
            {
                return new LocalDirectoryLayout(
                    parent,
                    InferAppIdFromContainerRoot(parent),
                    HasAddressables: true,
                    Note: "已自动使用 com.unity.addressables 的上级目录作为容器根");
            }
        }

        // 4. 选了包含 Android/data/<pkg>/files/com.unity.addressables 的整棵拷贝目录
        var androidData = Path.Combine(full, "Android", "data");
        if (Directory.Exists(androidData))
        {
            string? fallbackContainer = null;
            string fallbackAppId = "";
            foreach (var pkgDir in Directory.EnumerateDirectories(androidData))
            {
                var pkgName = Path.GetFileName(pkgDir);
                var candidateFiles = Path.Combine(pkgDir, "files");
                if (!Directory.Exists(Path.Combine(candidateFiles, MobilePaths.AddressablesRelative)))
                    continue;

                if (MobilePaths.MatchGameIdMarker(pkgName) is not null)
                {
                    return new LocalDirectoryLayout(
                        candidateFiles,
                        pkgName,
                        HasAddressables: true,
                        Note: $"已自动定位到 Android/data/{pkgName}/files");
                }

                fallbackContainer ??= candidateFiles;
                if (string.IsNullOrEmpty(fallbackAppId))
                    fallbackAppId = pkgName;
            }

            if (fallbackContainer is not null)
            {
                return new LocalDirectoryLayout(
                    fallbackContainer,
                    fallbackAppId,
                    HasAddressables: true,
                    Note: $"已自动定位到 Android/data/{fallbackAppId}/files");
            }
        }

        // 5. 空目录或尚未放入热更缓存的目录：仍允许绑定，方便玩家稍后把 com.unity.addressables 拷入
        return new LocalDirectoryLayout(
            full,
            InferAppIdFromContainerRoot(full),
            HasAddressables: false,
            Note: "目录内暂未发现 com.unity.addressables，请将手机中的热更目录拷入后再执行检测或注入");
    }

    /// <summary>构建稳定的离线目录目标对象（同路径生成相同 Id）。</summary>
    public static MobileTarget CreateTarget(
        string selectedPath,
        out LocalDirectoryLayout layout,
        string? customLabel = null,
        string? customAppId = null)
    {
        layout = ResolveLayout(selectedPath);
        var containerRoot = layout.ContainerRoot;
        var appId = !string.IsNullOrWhiteSpace(customAppId)
            ? customAppId.Trim()
            : !string.IsNullOrWhiteSpace(layout.DetectedAppId)
                ? layout.DetectedAppId
                : MobilePaths.AndroidCandidateIds[0];
        var label = !string.IsNullOrWhiteSpace(customLabel)
            ? customLabel.Trim()
            : DefaultLabelFor(containerRoot);

        return new MobileTarget
        {
            Id = BuildTargetId(containerRoot),
            Kind = ChannelKind,
            Serial = containerRoot,
            Label = label,
            Model = "离线目录（无 ADB / 鸿蒙）",
            OsVersion = "Android / HarmonyOS",
            State = "offline-dir",
            Paired = true,
            AppId = appId,
            Online = true,
            LastSeen = DateTimeOffset.Now.ToString("o"),
        };
    }

    public static string BuildTargetId(string containerRoot) =>
        $"{ChannelKind}:{NormalizeDirectoryPath(containerRoot)}";

    public static string DefaultLabelFor(string containerRoot)
    {
        var full = NormalizeDirectoryPath(containerRoot);
        var name = Path.GetFileName(full);
        if (string.Equals(name, "files", StringComparison.OrdinalIgnoreCase))
        {
            var parent = Directory.GetParent(full)?.Name;
            if (!string.IsNullOrWhiteSpace(parent))
                return $"{parent} (离线)";
        }

        return string.IsNullOrWhiteSpace(name) ? "离线安卓目录" : name;
    }

    private static string InferAppIdFromContainerRoot(string containerRoot)
    {
        var name = Path.GetFileName(containerRoot);
        if (string.Equals(name, "files", StringComparison.OrdinalIgnoreCase))
        {
            var parent = Directory.GetParent(containerRoot)?.Name ?? "";
            if (LooksLikePackageName(parent))
                return parent;
        }

        if (LooksLikePackageName(name))
            return name;

        return "";
    }

    private static bool LooksLikePackageName(string? segment)
    {
        if (string.IsNullOrWhiteSpace(segment) || !segment.Contains('.'))
            return false;
        foreach (var ch in segment)
        {
            if (!(char.IsAsciiLetterOrDigit(ch) || ch is '.' or '_'))
                return false;
        }
        return !segment.StartsWith('.') && !segment.EndsWith('.');
    }

    private static bool IsDriveRoot(string path)
    {
        var root = Path.GetPathRoot(path);
        return !string.IsNullOrEmpty(root) &&
               string.Equals(
                   path.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar),
                   root.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar),
                   StringComparison.OrdinalIgnoreCase);
    }

    internal static string NormalizeDirectoryPath(string rawPath)
    {
        var full = Path.GetFullPath(rawPath.Trim().Trim('"'));
        var root = Path.GetPathRoot(full);
        if (!string.IsNullOrEmpty(root) &&
            string.Equals(full, root, StringComparison.OrdinalIgnoreCase))
        {
            return full;
        }

        return full.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
    }
}

/// <summary>
/// 沙盒化的本地目录文件系统实现：将虚拟容器路径（<c>files/...</c>）安全映射到指定的本地工作目录。
/// </summary>
internal sealed class LocalDirectoryFileSystem : IDeviceFileSystem
{
    private readonly string _rootDir;
    private readonly string _rootPrefix;

    public LocalDirectoryFileSystem(string rootDir)
    {
        _rootDir = LocalDirectoryChannel.NormalizeDirectoryPath(rootDir);
        _rootPrefix = _rootDir.EndsWith(Path.DirectorySeparatorChar)
            ? _rootDir
            : _rootDir + Path.DirectorySeparatorChar;
    }

    private string MapPath(string virtualPath)
    {
        var normalized = (virtualPath ?? "").Trim().Replace('\\', '/').TrimStart('/');
        if (normalized.Contains('\0'))
            throw new InvalidOperationException("路径包含非法空字符");

        if (string.Equals(normalized, "files", StringComparison.OrdinalIgnoreCase))
            normalized = "";
        else if (normalized.StartsWith("files/", StringComparison.OrdinalIgnoreCase))
            normalized = normalized["files/".Length..];

        var combined = string.IsNullOrEmpty(normalized)
            ? _rootDir
            : Path.Combine(_rootDir, normalized.Replace('/', Path.DirectorySeparatorChar));
        var full = Path.GetFullPath(combined);

        if (!string.Equals(full, _rootDir, StringComparison.OrdinalIgnoreCase) &&
            !full.StartsWith(_rootPrefix, StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException($"路径越界（超出离线容器根目录）：{virtualPath}");
        }

        return full;
    }

    public Task<bool> ExistsAsync(string path, CancellationToken cancellationToken = default)
    {
        var full = MapPath(path);
        return Task.FromResult(File.Exists(full) || Directory.Exists(full));
    }

    public Task<DeviceFileInfo?> StatAsync(string path, CancellationToken cancellationToken = default)
    {
        var full = MapPath(path);
        if (Directory.Exists(full))
        {
            var info = new DirectoryInfo(full);
            return Task.FromResult<DeviceFileInfo?>(new DeviceFileInfo(0, info.LastWriteTimeUtc, IsDirectory: true));
        }

        if (File.Exists(full))
        {
            var info = new FileInfo(full);
            return Task.FromResult<DeviceFileInfo?>(new DeviceFileInfo(info.Length, info.LastWriteTimeUtc, IsDirectory: false));
        }

        return Task.FromResult<DeviceFileInfo?>(null);
    }

    public Task<IReadOnlyList<string>> ListAsync(string path, CancellationToken cancellationToken = default)
    {
        var full = MapPath(path);
        if (!Directory.Exists(full))
            return Task.FromResult<IReadOnlyList<string>>([]);

        var names = Directory.EnumerateFileSystemEntries(full)
            .Select(Path.GetFileName)
            .Where(n => !string.IsNullOrEmpty(n))
            .Select(n => n!)
            .OrderBy(n => n, StringComparer.OrdinalIgnoreCase)
            .ToList();
        return Task.FromResult<IReadOnlyList<string>>(names);
    }

    public Task<IReadOnlyList<DeviceDirectoryEntry>> ListDetailedAsync(
        string path, bool includeHidden = false, CancellationToken cancellationToken = default)
    {
        var full = MapPath(path);
        if (!Directory.Exists(full))
            return Task.FromResult<IReadOnlyList<DeviceDirectoryEntry>>([]);

        var dirInfo = new DirectoryInfo(full);
        var entries = new List<DeviceDirectoryEntry>();
        foreach (var item in dirInfo.EnumerateFileSystemInfos())
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (!includeHidden && item.Name.StartsWith('.'))
                continue;
            var isDir = item is DirectoryInfo;
            var size = item is FileInfo fi ? fi.Length : 0;
            entries.Add(new DeviceDirectoryEntry(item.Name, isDir, size, item.LastWriteTimeUtc));
        }

        return Task.FromResult<IReadOnlyList<DeviceDirectoryEntry>>(entries);
    }

    public Task<byte[]> ReadAllBytesAsync(string path, CancellationToken cancellationToken = default)
    {
        var full = MapPath(path);
        return File.ReadAllBytesAsync(full, cancellationToken);
    }

    public Task<string> ReadAllTextAsync(string path, CancellationToken cancellationToken = default)
    {
        var full = MapPath(path);
        return File.ReadAllTextAsync(full, Encoding.UTF8, cancellationToken);
    }

    public async Task WriteAllBytesAsync(string path, byte[] data, CancellationToken cancellationToken = default)
    {
        var full = MapPath(path);
        var dir = Path.GetDirectoryName(full);
        if (!string.IsNullOrEmpty(dir))
            Directory.CreateDirectory(dir);

        var temp = full + ".cesium-tmp-" + Guid.NewGuid().ToString("N")[..8];
        try
        {
            await File.WriteAllBytesAsync(temp, data, cancellationToken);
            File.Move(temp, full, overwrite: true);
        }
        finally
        {
            try
            {
                if (File.Exists(temp))
                    File.Delete(temp);
            }
            catch
            {
                // 清理临时文件尽力而为
            }
        }
    }

    public Task DeleteAsync(string path, CancellationToken cancellationToken = default)
    {
        var full = MapPath(path);
        if (string.Equals(full, _rootDir, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("不允许删除离线容器根目录本身");

        if (File.Exists(full))
            File.Delete(full);
        else if (Directory.Exists(full))
            Directory.Delete(full, recursive: true);

        return Task.CompletedTask;
    }

    public Task MakeDirectoriesAsync(string path, CancellationToken cancellationToken = default)
    {
        var full = MapPath(path);
        Directory.CreateDirectory(full);
        return Task.CompletedTask;
    }

    public Task RenameAsync(string from, string to, CancellationToken cancellationToken = default)
    {
        var src = MapPath(from);
        var dst = MapPath(to);
        if (string.Equals(src, _rootDir, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("不允许移动离线容器根目录本身");

        var dstParent = Path.GetDirectoryName(dst);
        if (!string.IsNullOrEmpty(dstParent))
            Directory.CreateDirectory(dstParent);

        if (File.Exists(src))
        {
            File.Move(src, dst, overwrite: true);
        }
        else if (Directory.Exists(src))
        {
            if (Directory.Exists(dst))
                throw new IOException($"目标目录已存在：{to}");
            Directory.Move(src, dst);
        }
        else
        {
            throw new FileNotFoundException($"找不到要移动的路径：{from}");
        }

        return Task.CompletedTask;
    }

    public ValueTask DisposeAsync() => ValueTask.CompletedTask;
}
