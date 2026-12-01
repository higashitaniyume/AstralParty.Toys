using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using AstralParty.Toys.AssetEngine.Engine;

namespace AstralParty.Toys.AssetEngine.Planners;

/// <summary>
/// 统一的安全 ZIP 打开与嵌套解压器：严格 UTF-8 失败时回退 GBK (936)，防止路径穿越与解压炸弹。
/// </summary>
public static class ArchiveExtractor
{
    public const long MaxEntryBytes = 512L << 20;
    public const long MaxTotalBytes = 2L << 30;
    public const int MaxEntries = 16384;

    public static ZipArchive OpenRead(string zipPath)
    {
        var archive = ZipFile.Open(zipPath, ZipArchiveMode.Read, new UTF8Encoding(false, true));
        try
        {
            _ = archive.Entries.Count;
            return archive;
        }
        catch (DecoderFallbackException)
        {
            archive.Dispose();
        }
        catch
        {
            archive.Dispose();
            throw;
        }

        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
        archive = ZipFile.Open(
            zipPath,
            ZipArchiveMode.Read,
            Encoding.GetEncoding(936, EncoderFallback.ExceptionFallback, DecoderFallback.ExceptionFallback));
        try
        {
            _ = archive.Entries.Count;
            return archive;
        }
        catch
        {
            archive.Dispose();
            throw;
        }
    }

    public static string ExtractToWorkDirectory(string zipPath, string workRoot, EngineSession? session = null)
    {
        if (!File.Exists(zipPath)) return "";

        string hash;
        using (var fs = File.OpenRead(zipPath))
            hash = Convert.ToHexString(SHA256.HashData(fs))[..16].ToLowerInvariant();

        var stem = Path.GetFileNameWithoutExtension(zipPath);
        var targetDir = Path.Combine(workRoot, "nested-zips", $"{stem}-{hash}");
        var doneMarker = Path.Combine(targetDir, ".extracted");
        if (Directory.Exists(targetDir) && File.Exists(doneMarker))
            return targetDir;

        if (Directory.Exists(targetDir))
            Directory.Delete(targetDir, recursive: true);
        Directory.CreateDirectory(targetDir);

        var rootFull = Path.GetFullPath(targetDir) + Path.DirectorySeparatorChar;
        using var archive = OpenRead(zipPath);
        long totalBytes = 0;
        int count = 0;

        foreach (var entry in archive.Entries)
        {
            session?.Checkpoint(entry.FullName);
            if (string.IsNullOrEmpty(entry.Name)) continue;

            count++;
            if (count > MaxEntries)
                throw new InvalidDataException($"压缩包条目数超出上限 ({MaxEntries})：{zipPath}");
            if (entry.Length > MaxEntryBytes)
                throw new InvalidDataException($"压缩包单文件过大：{entry.FullName}");

            totalBytes += entry.Length;
            if (totalBytes > MaxTotalBytes)
                throw new InvalidDataException($"压缩包解压总体积超出上限：{zipPath}");

            var relative = entry.FullName.Replace('\\', '/').TrimStart('/');
            if (relative.Length == 0 || relative.Contains("..", StringComparison.Ordinal)) continue;

            var dest = Path.GetFullPath(Path.Combine(targetDir, relative.Replace('/', Path.DirectorySeparatorChar)));
            if (!dest.StartsWith(rootFull, StringComparison.OrdinalIgnoreCase)) continue;

            Directory.CreateDirectory(Path.GetDirectoryName(dest)!);
            entry.ExtractToFile(dest, overwrite: true);
        }

        File.WriteAllText(doneMarker, hash);
        return targetDir;
    }
}
