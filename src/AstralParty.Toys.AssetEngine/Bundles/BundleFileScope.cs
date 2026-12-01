using AssetsTools.NET;
using AssetsTools.NET.Extra;

namespace AstralParty.Toys.AssetEngine.Bundles;

/// <summary>
/// 封装单个 AssetBundle 的安全加载（大文件自动解压到 <c>.work\</c> 临时文件而非撑爆内存）
/// 与确定性释放（退出作用域即调用 <see cref="AssetsManager.UnloadAll"/> 并删除临时文件）。
/// </summary>
internal sealed class BundleFileScope : IDisposable
{
    private const long MemoryUnpackThresholdBytes = 20L * 1024 * 1024;
    private readonly string? _tempUnpackedPath;

    public AssetsManager Manager { get; }
    public BundleFileInstance Bundle { get; }

    private BundleFileScope(AssetsManager manager, BundleFileInstance bundle, string? tempUnpackedPath)
    {
        Manager = manager;
        Bundle = bundle;
        _tempUnpackedPath = tempUnpackedPath;
    }

    public static BundleFileScope Open(string bundlePath, string? workDirectory = null)
    {
        var probeManager = new AssetsManager();
        var probeBundle = probeManager.LoadBundleFile(bundlePath, unpackIfPacked: false);
        long totalDecompressed = 0;
        foreach (var d in probeBundle.file.BlockAndDirInfo.DirectoryInfos)
            totalDecompressed += d.DecompressedSize;

        var needsDiskUnpack = !string.IsNullOrEmpty(workDirectory)
            && totalDecompressed > MemoryUnpackThresholdBytes;

        if (!needsDiskUnpack)
        {
            probeManager.UnloadAll();
            var am = new AssetsManager();
            var bun = am.LoadBundleFile(bundlePath, unpackIfPacked: true);
            return new BundleFileScope(am, bun, null);
        }

        Directory.CreateDirectory(workDirectory!);
        var tempPath = Path.Combine(workDirectory!, $"unpack-{Guid.NewGuid():N}.tmp");
        try
        {
            using (var fs = File.Create(tempPath))
            {
                probeBundle.file.Unpack(new AssetsFileWriter(fs));
            }
        }
        finally
        {
            probeManager.UnloadAll();
        }

        var diskManager = new AssetsManager();
        var diskBundle = diskManager.LoadBundleFile(tempPath, unpackIfPacked: true);
        return new BundleFileScope(diskManager, diskBundle, tempPath);
    }

    public static bool IsSerializedAssetsEntry(BundleFileInstance bun, int index)
    {
        var dirs = bun.file.BlockAndDirInfo.DirectoryInfos;
        if ((uint)index >= (uint)dirs.Count) return false;
        var info = dirs[index];
        if (info.Name.EndsWith(".resS", StringComparison.OrdinalIgnoreCase)
            || info.Name.EndsWith(".resource", StringComparison.OrdinalIgnoreCase))
            return false;
        // UnityFS 目录项 flags bit 2 (0x4) 标记 SerializedFile；未置位则为外部流或裸资源数据
        if ((info.Flags & 4) == 0)
            return false;
        return bun.file.IsAssetsFile(index);
    }

    public void Dispose()
    {
        try { Manager.UnloadAll(); } catch { }
        if (!string.IsNullOrEmpty(_tempUnpackedPath))
        {
            try { if (File.Exists(_tempUnpackedPath)) File.Delete(_tempUnpackedPath); } catch { }
        }
    }
}
