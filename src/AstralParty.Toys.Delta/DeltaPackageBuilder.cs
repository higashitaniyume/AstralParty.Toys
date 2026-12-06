using System.IO.Compression;
using System.Text;
using System.Text.Json;

namespace AstralParty.Toys.Delta;

/// <summary>
/// 构建目录增量包（安装版 + 便携版共用）与单文件增量包（单文件版）。
/// </summary>
public static class DeltaPackageBuilder
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true
    };

    /// <summary>
    /// 对比两个发布目录，生成目录增量 zip（仅包含变更/新增文件与删除清单）。
    /// </summary>
    public static DeltaBuildSummary BuildDirectoryDelta(
        string oldDirectory,
        string newDirectory,
        string outputZipPath,
        string fromVersion,
        string toVersion,
        string runtimeKind,
        int compressionLevel = ZstdPatchCodec.DefaultCompressionLevel)
    {
        if (!Directory.Exists(oldDirectory))
            throw new DirectoryNotFoundException($"找不到旧版本目录：{oldDirectory}");
        if (!Directory.Exists(newDirectory))
            throw new DirectoryNotFoundException($"找不到新版本目录：{newDirectory}");

        var oldFiles = EnumerateNormalizedFiles(oldDirectory);
        var newFiles = EnumerateNormalizedFiles(newDirectory);

        var manifest = new DeltaPackageManifest
        {
            FormatVersion = DeltaConstants.CurrentFormatVersion,
            Kind = DeltaConstants.KindDirectory,
            RuntimeKind = runtimeKind,
            FromVersion = fromVersion,
            ToVersion = toVersion
        };

        var dir = Path.GetDirectoryName(Path.GetFullPath(outputZipPath));
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
        var tempZip = outputZipPath + ".tmp";
        if (File.Exists(tempZip)) File.Delete(tempZip);

        int unchanged = 0, patched = 0, replaced = 0, deleted = 0;

        try
        {
            using (var zip = ZipFile.Open(tempZip, ZipArchiveMode.Create))
            {
                // 1. 新增与修改文件
                foreach (var (relPath, newFullPath) in newFiles.OrderBy(k => k.Key, StringComparer.OrdinalIgnoreCase))
                {
                    var newSha = ZstdPatchCodec.Sha256File(newFullPath);
                    var newInfo = new FileInfo(newFullPath);

                    if (oldFiles.TryGetValue(relPath, out var oldFullPath))
                    {
                        var oldSha = ZstdPatchCodec.Sha256File(oldFullPath);
                        if (string.Equals(oldSha, newSha, StringComparison.OrdinalIgnoreCase))
                        {
                            unchanged++;
                            continue;
                        }

                        var oldInfo = new FileInfo(oldFullPath);
                        if (newInfo.Length >= DeltaConstants.MinPatchFileBytes
                            && oldInfo.Length > 0
                            && newInfo.Length <= DeltaConstants.MaxTargetFileBytes
                            && oldInfo.Length <= DeltaConstants.MaxTargetFileBytes)
                        {
                            var oldBytes = File.ReadAllBytes(oldFullPath);
                            var newBytes = File.ReadAllBytes(newFullPath);
                            var (patchBytes, windowLog) = ZstdPatchCodec.CreatePatch(oldBytes, newBytes, compressionLevel);
                            var deflateSize = MeasureDeflateSize(newBytes);

                            // 只有 patch 确实比直接 zip 压缩更省体积时才采用 patch
                            if (patchBytes.Length < deflateSize)
                            {
                                var entryName = $"patches/{relPath}.zstpatch";
                                WriteBytesEntry(zip, entryName, patchBytes, CompressionLevel.NoCompression);
                                manifest.Operations.Add(new DeltaFileOperation
                                {
                                    Path = relPath,
                                    Op = DeltaConstants.OpPatch,
                                    BaseSha256 = oldSha,
                                    TargetSha256 = newSha,
                                    TargetSize = newBytes.Length,
                                    EntryName = entryName,
                                    WindowLog = windowLog
                                });
                                patched++;
                                continue;
                            }
                        }
                    }

                    // 新增文件或直接替换更小：整文件压缩写入 files/
                    var replaceEntry = $"files/{relPath}";
                    zip.CreateEntryFromFile(newFullPath, replaceEntry, CompressionLevel.SmallestSize);
                    manifest.Operations.Add(new DeltaFileOperation
                    {
                        Path = relPath,
                        Op = DeltaConstants.OpReplace,
                        TargetSha256 = newSha,
                        TargetSize = newInfo.Length,
                        EntryName = replaceEntry
                    });
                    replaced++;
                }

                // 2. 已删除文件
                foreach (var relPath in oldFiles.Keys.OrderBy(k => k, StringComparer.OrdinalIgnoreCase))
                {
                    if (newFiles.ContainsKey(relPath)) continue;
                    manifest.Operations.Add(new DeltaFileOperation
                    {
                        Path = relPath,
                        Op = DeltaConstants.OpDelete
                    });
                    deleted++;
                }

                // 3. 写入清单
                WriteManifestEntry(zip, manifest);
            }

            if (File.Exists(outputZipPath)) File.Delete(outputZipPath);
            File.Move(tempZip, outputZipPath);
        }
        catch
        {
            if (File.Exists(tempZip)) File.Delete(tempZip);
            throw;
        }

        return new DeltaBuildSummary(
            OutputPath: outputZipPath,
            OutputSizeBytes: new FileInfo(outputZipPath).Length,
            UnchangedFiles: unchanged,
            PatchedFiles: patched,
            ReplacedFiles: replaced,
            DeletedFiles: deleted);
    }

    /// <summary>
    /// 对比两个单文件 EXE，生成单文件增量 zip。
    /// </summary>
    public static DeltaBuildSummary BuildSingleFileDelta(
        string oldExePath,
        string newExePath,
        string outputZipPath,
        string fromVersion,
        string toVersion,
        string runtimeKind,
        string logicalFileName = "AstralParty.Toys.exe",
        int compressionLevel = ZstdPatchCodec.DefaultCompressionLevel)
    {
        if (!File.Exists(oldExePath))
            throw new FileNotFoundException($"找不到旧单文件程序：{oldExePath}", oldExePath);
        if (!File.Exists(newExePath))
            throw new FileNotFoundException($"找不到新单文件程序：{newExePath}", newExePath);

        var safeName = NormalizeRelativePath(logicalFileName);
        var oldBytes = File.ReadAllBytes(oldExePath);
        var newBytes = File.ReadAllBytes(newExePath);
        var oldSha = ZstdPatchCodec.Sha256Hex(oldBytes);
        var newSha = ZstdPatchCodec.Sha256Hex(newBytes);

        var (patchBytes, windowLog) = ZstdPatchCodec.CreatePatch(oldBytes, newBytes, compressionLevel);

        var manifest = new DeltaPackageManifest
        {
            FormatVersion = DeltaConstants.CurrentFormatVersion,
            Kind = DeltaConstants.KindSingleFile,
            RuntimeKind = runtimeKind,
            FromVersion = fromVersion,
            ToVersion = toVersion,
            Operations =
            {
                new DeltaFileOperation
                {
                    Path = safeName,
                    Op = DeltaConstants.OpPatch,
                    BaseSha256 = oldSha,
                    TargetSha256 = newSha,
                    TargetSize = newBytes.Length,
                    EntryName = $"patches/{safeName}.zstpatch",
                    WindowLog = windowLog
                }
            }
        };

        var dir = Path.GetDirectoryName(Path.GetFullPath(outputZipPath));
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
        var tempZip = outputZipPath + ".tmp";
        if (File.Exists(tempZip)) File.Delete(tempZip);

        try
        {
            using (var zip = ZipFile.Open(tempZip, ZipArchiveMode.Create))
            {
                WriteBytesEntry(zip, manifest.Operations[0].EntryName!, patchBytes, CompressionLevel.NoCompression);
                WriteManifestEntry(zip, manifest);
            }

            if (File.Exists(outputZipPath)) File.Delete(outputZipPath);
            File.Move(tempZip, outputZipPath);
        }
        catch
        {
            if (File.Exists(tempZip)) File.Delete(tempZip);
            throw;
        }

        return new DeltaBuildSummary(
            OutputPath: outputZipPath,
            OutputSizeBytes: new FileInfo(outputZipPath).Length,
            UnchangedFiles: 0,
            PatchedFiles: 1,
            ReplacedFiles: 0,
            DeletedFiles: 0);
    }

    internal static string NormalizeRelativePath(string rawPath)
    {
        if (string.IsNullOrWhiteSpace(rawPath))
            throw new ArgumentException("相对路径不能为空。", nameof(rawPath));

        var normalized = rawPath.Replace('\\', '/').Trim();
        if (normalized.StartsWith('/') || normalized.Contains(':'))
            throw new ArgumentException($"不允许绝对路径或含冒号的路径：{rawPath}", nameof(rawPath));

        var segments = normalized.Split('/', StringSplitOptions.None);
        foreach (var seg in segments)
        {
            if (string.IsNullOrEmpty(seg) || seg == "." || seg == "..")
                throw new ArgumentException($"路径包含非法片段：{rawPath}", nameof(rawPath));
            if (seg.Any(c => char.IsControl(c) || c == '"'))
                throw new ArgumentException($"路径包含非法字符：{rawPath}", nameof(rawPath));
        }

        return string.Join('/', segments);
    }

    private static Dictionary<string, string> EnumerateNormalizedFiles(string rootDirectory)
    {
        var result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var file in Directory.EnumerateFiles(rootDirectory, "*", SearchOption.AllDirectories))
        {
            var rel = NormalizeRelativePath(Path.GetRelativePath(rootDirectory, file));
            // 排除 Inno Setup 安装器私有文件，避免误删安装器卸载程序
            if (IsInstallerPrivateFile(rel)) continue;
            result[rel] = file;
        }
        return result;
    }

    internal static bool IsInstallerPrivateFile(string normalizedRelPath)
    {
        return normalizedRelPath.Equals("unins000.exe", StringComparison.OrdinalIgnoreCase)
            || normalizedRelPath.Equals("unins000.dat", StringComparison.OrdinalIgnoreCase)
            || normalizedRelPath.Equals("unins000.msg", StringComparison.OrdinalIgnoreCase);
    }

    private static long MeasureDeflateSize(byte[] data)
    {
        using var counter = new CountingStream();
        using (var deflate = new DeflateStream(counter, CompressionLevel.Optimal, leaveOpen: true))
        {
            deflate.Write(data, 0, data.Length);
        }
        return counter.BytesWritten;
    }

    private static void WriteBytesEntry(ZipArchive zip, string entryName, byte[] data, CompressionLevel level)
    {
        var entry = zip.CreateEntry(entryName, level);
        using var stream = entry.Open();
        stream.Write(data, 0, data.Length);
    }

    private static void WriteManifestEntry(ZipArchive zip, DeltaPackageManifest manifest)
    {
        var json = JsonSerializer.Serialize(manifest, JsonOptions);
        var bytes = new UTF8Encoding(false).GetBytes(json);
        WriteBytesEntry(zip, DeltaConstants.ManifestEntryName, bytes, CompressionLevel.Optimal);
    }

    private sealed class CountingStream : Stream
    {
        public long BytesWritten { get; private set; }
        public override bool CanRead => false;
        public override bool CanSeek => false;
        public override bool CanWrite => true;
        public override long Length => BytesWritten;
        public override long Position { get => BytesWritten; set => throw new NotSupportedException(); }
        public override void Flush() { }
        public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => BytesWritten += count;
        public override void Write(ReadOnlySpan<byte> buffer) => BytesWritten += buffer.Length;
    }
}
