using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using AstralParty.Toys.AssetEngine.Engine;

namespace AstralParty.Toys.AssetEngine.Planners;

/// <summary>
/// 统一的安全 ZIP 打开与嵌套解压器：按严格 UTF-8 → GBK (936) → Shift-JIS (932) → 宽松 UTF-8 顺序解码，防止路径穿越与解压炸弹。
/// </summary>
public static class ArchiveExtractor
{
    public const long MaxEntryBytes = 512L << 20;
    public const long MaxTotalBytes = 2L << 30;
    public const int MaxEntries = 16384;

    private static readonly Lazy<Encoding[]> FallbackEncodings = new(() =>
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
        return
        [
            new UTF8Encoding(false, true),
            Encoding.GetEncoding(936, EncoderFallback.ExceptionFallback, DecoderFallback.ExceptionFallback),
            Encoding.GetEncoding(932, EncoderFallback.ExceptionFallback, DecoderFallback.ExceptionFallback),
            new UTF8Encoding(false, false)
        ];
    });

    public static ZipArchive OpenRead(string zipPath)
    {
        var encodings = FallbackEncodings.Value;
        for (var i = 0; i < encodings.Length; i++)
        {
            var archive = ZipFile.Open(zipPath, ZipArchiveMode.Read, encodings[i]);
            try
            {
                _ = archive.Entries.Count;
                return archive;
            }
            catch (DecoderFallbackException) when (i < encodings.Length - 1)
            {
                archive.Dispose();
            }
            catch
            {
                archive.Dispose();
                throw;
            }
        }

        throw new InvalidDataException($"无法读取压缩包：{zipPath}");
    }

    public static string ExtractToWorkDirectory(string zipPath, string workRoot, EngineSession? session = null) =>
        ExtractToWorkDirectory(zipPath, workRoot, MaxEntryBytes, MaxTotalBytes, MaxEntries, session);

    internal static string ExtractToWorkDirectory(
        string zipPath,
        string workRoot,
        long maxEntryBytes,
        long maxTotalBytes,
        int maxEntries,
        EngineSession? session = null)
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
        try
        {
            using var archive = OpenRead(zipPath);
            long totalBytes = 0;
            int count = 0;
            var buffer = new byte[81920];

            foreach (var entry in archive.Entries)
            {
                session?.Checkpoint(entry.FullName);
                if (string.IsNullOrEmpty(entry.Name)) continue;

                count++;
                if (count > maxEntries)
                    throw new InvalidDataException($"压缩包条目数超出上限 ({maxEntries})：{zipPath}");
                if (entry.Length > maxEntryBytes)
                    throw new InvalidDataException($"压缩包单文件过大：{entry.FullName}");
                if (entry.Length > maxTotalBytes - totalBytes)
                    throw new InvalidDataException($"压缩包解压总体积超出上限：{zipPath}");

                var relative = entry.FullName.Replace('\\', '/').TrimStart('/');
                if (relative.Length == 0 || Array.Exists(relative.Split('/'), s => s == "..")) continue;

                var dest = Path.GetFullPath(Path.Combine(targetDir, relative.Replace('/', Path.DirectorySeparatorChar)));
                if (!dest.StartsWith(rootFull, StringComparison.OrdinalIgnoreCase)) continue;

                Directory.CreateDirectory(Path.GetDirectoryName(dest)!);
                using var src = entry.Open();
                using var dst = File.Create(dest);
                long entryBytes = 0;
                int read;
                while ((read = src.Read(buffer, 0, buffer.Length)) > 0)
                {
                    entryBytes += read;
                    if (entryBytes > maxEntryBytes)
                        throw new InvalidDataException($"压缩包单文件过大：{entry.FullName}");
                    totalBytes += read;
                    if (totalBytes > maxTotalBytes)
                        throw new InvalidDataException($"压缩包解压总体积超出上限：{zipPath}");
                    dst.Write(buffer, 0, read);
                }
            }

            File.WriteAllText(doneMarker, hash);
            return targetDir;
        }
        catch
        {
            try
            {
                if (Directory.Exists(targetDir))
                    Directory.Delete(targetDir, recursive: true);
            }
            catch
            {
            }
            throw;
        }
    }
}
