using System.IO.Compression;
using System.Text.Json;

namespace AstralParty.Toys.Delta;

/// <summary>
/// 本地基线文件缺失或哈希不匹配时抛出，调用方据此无感降级为完整安装包下载。
/// </summary>
public sealed class DeltaBaseMismatchException : Exception
{
    public DeltaBaseMismatchException(string message) : base(message) { }
}

/// <summary>
/// 在旧进程退出前，把下载好的增量更新包在临时目录中安全还原并完成全量 SHA-256 校验。
/// </summary>
public static class DeltaPackageApplier
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    /// <summary>
    /// 读取并验证增量包清单。
    /// </summary>
    public static DeltaPackageManifest ReadManifest(ZipArchive zip)
    {
        var entry = zip.GetEntry(DeltaConstants.ManifestEntryName)
            ?? throw new InvalidOperationException($"增量包缺少 {DeltaConstants.ManifestEntryName}。");
        using var stream = entry.Open();
        var manifest = JsonSerializer.Deserialize<DeltaPackageManifest>(stream, JsonOptions)
            ?? throw new InvalidOperationException("无法解析增量包清单。");
        if (manifest.FormatVersion != DeltaConstants.CurrentFormatVersion)
            throw new InvalidOperationException($"不支持的增量包格式版本：{manifest.FormatVersion}");
        return manifest;
    }

    /// <summary>
    /// 还原目录增量包（安装版 + 便携版共用）到指定 stagingDirectory。
    /// 仅包含变更与新增文件，未变文件不复制；若任何基线文件不匹配或还原校验失败则清理 staging 并抛异常。
    /// </summary>
    public static DirectoryDeltaApplyResult ApplyDirectoryDelta(
        string deltaZipPath,
        string currentAppDirectory,
        string stagingDirectory,
        string? expectedToVersion = null,
        CancellationToken cancellationToken = default)
    {
        if (!File.Exists(deltaZipPath))
            throw new FileNotFoundException($"找不到增量更新包：{deltaZipPath}", deltaZipPath);
        if (!Directory.Exists(currentAppDirectory))
            throw new DirectoryNotFoundException($"找不到当前程序目录：{currentAppDirectory}");

        var appRoot = Path.TrimEndingDirectorySeparator(Path.GetFullPath(currentAppDirectory));
        var stagingRoot = Path.TrimEndingDirectorySeparator(Path.GetFullPath(stagingDirectory));

        using var zip = ZipFile.OpenRead(deltaZipPath);
        var manifest = ReadManifest(zip);
        if (!string.Equals(manifest.Kind, DeltaConstants.KindDirectory, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException($"增量包类型不匹配：期望 {DeltaConstants.KindDirectory}，实际 {manifest.Kind}");
        if (!string.IsNullOrWhiteSpace(expectedToVersion)
            && !VersionsEquivalent(manifest.ToVersion, expectedToVersion))
            throw new InvalidOperationException($"增量包目标版本不符：期望 {expectedToVersion}，实际 {manifest.ToVersion}");

        // 阶段 1：预检所有 patch 操作对应的本地基线文件是否完好且哈希一致
        foreach (var op in manifest.Operations)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var relPath = DeltaPackageBuilder.NormalizeRelativePath(op.Path);
            if (DeltaPackageBuilder.IsInstallerPrivateFile(relPath))
                throw new InvalidOperationException($"增量包不允许修改安装器私有文件：{relPath}");

            if (string.Equals(op.Op, DeltaConstants.OpPatch, StringComparison.OrdinalIgnoreCase))
            {
                var basePath = SafeResolvePath(appRoot, relPath);
                if (!File.Exists(basePath))
                    throw new DeltaBaseMismatchException($"缺少本地基线文件：{relPath}");
                if (string.IsNullOrWhiteSpace(op.BaseSha256))
                    throw new InvalidOperationException($"增量清单中的 patch 条目缺少 baseSha256：{relPath}");
                var actualBaseSha = Sha256FileShared(basePath);
                if (!string.Equals(actualBaseSha, op.BaseSha256.Trim(), StringComparison.OrdinalIgnoreCase))
                    throw new DeltaBaseMismatchException($"本地文件 {relPath} 哈希与基线不符（可能已被修改）");
            }
        }

        // 阶段 2：在 stagingDirectory 中还原变更/新增文件，并校验每一个目标文件的 SHA-256
        if (Directory.Exists(stagingRoot)) Directory.Delete(stagingRoot, recursive: true);
        Directory.CreateDirectory(stagingRoot);

        var deletePaths = new List<string>();
        int patched = 0, replaced = 0;

        try
        {
            foreach (var op in manifest.Operations)
            {
                cancellationToken.ThrowIfCancellationRequested();
                var relPath = DeltaPackageBuilder.NormalizeRelativePath(op.Path);

                if (string.Equals(op.Op, DeltaConstants.OpDelete, StringComparison.OrdinalIgnoreCase))
                {
                    // 只收集当前目录确实存在的待删文件
                    var existing = SafeResolvePath(appRoot, relPath);
                    if (File.Exists(existing))
                        deletePaths.Add(relPath);
                    continue;
                }

                var destPath = SafeResolvePath(stagingRoot, relPath);
                Directory.CreateDirectory(Path.GetDirectoryName(destPath)!);

                if (string.Equals(op.Op, DeltaConstants.OpReplace, StringComparison.OrdinalIgnoreCase))
                {
                    if (string.IsNullOrWhiteSpace(op.EntryName))
                        throw new InvalidOperationException($"replace 条目缺少 entryName：{relPath}");
                    var entry = zip.GetEntry(op.EntryName)
                        ?? throw new InvalidOperationException($"增量包缺少条目：{op.EntryName}");
                    if (op.TargetSize < 0 || op.TargetSize > DeltaConstants.MaxTargetFileBytes)
                        throw new InvalidOperationException($"目标文件体积超出限制：{relPath} ({op.TargetSize})");

                    using (var src = entry.Open())
                    using (var dst = File.Create(destPath))
                    {
                        CopyWithLimit(src, dst, op.TargetSize);
                    }

                    VerifyTargetFile(destPath, op, relPath);
                    replaced++;
                }
                else if (string.Equals(op.Op, DeltaConstants.OpPatch, StringComparison.OrdinalIgnoreCase))
                {
                    if (string.IsNullOrWhiteSpace(op.EntryName))
                        throw new InvalidOperationException($"patch 条目缺少 entryName：{relPath}");
                    var entry = zip.GetEntry(op.EntryName)
                        ?? throw new InvalidOperationException($"增量包缺少补丁条目：{op.EntryName}");

                    var basePath = SafeResolvePath(appRoot, relPath);
                    var oldBytes = ReadAllBytesShared(basePath);
                    var patchBytes = ReadEntryBytes(entry, DeltaConstants.MaxTargetFileBytes);

                    var windowLog = op.WindowLog > 0 ? op.WindowLog : ZstdPatchCodec.MaxWindowLog;
                    var restored = ZstdPatchCodec.ApplyPatch(oldBytes, patchBytes, op.TargetSize, windowLog);

                    var actualSha = ZstdPatchCodec.Sha256Hex(restored);
                    if (string.IsNullOrWhiteSpace(op.TargetSha256)
                        || !string.Equals(actualSha, op.TargetSha256.Trim(), StringComparison.OrdinalIgnoreCase))
                    {
                        throw new InvalidOperationException($"补丁还原后 SHA-256 校验失败：{relPath}");
                    }

                    File.WriteAllBytes(destPath, restored);
                    patched++;
                }
                else
                {
                    throw new InvalidOperationException($"未知的增量操作类型：{op.Op}");
                }
            }

            return new DirectoryDeltaApplyResult(stagingRoot, deletePaths, patched, replaced);
        }
        catch
        {
            try
            {
                if (Directory.Exists(stagingRoot)) Directory.Delete(stagingRoot, recursive: true);
            }
            catch
            {
                // 清理失败不影响把原始异常向上抛出
            }
            throw;
        }
    }

    /// <summary>
    /// 还原单文件增量包，生成完整校验通过的新 EXE 到 outputNewExePath。
    /// </summary>
    public static string ApplySingleFileDelta(
        string deltaZipPath,
        string currentExePath,
        string outputNewExePath,
        string? expectedToVersion = null,
        CancellationToken cancellationToken = default)
    {
        if (!File.Exists(deltaZipPath))
            throw new FileNotFoundException($"找不到增量更新包：{deltaZipPath}", deltaZipPath);
        if (!File.Exists(currentExePath))
            throw new DeltaBaseMismatchException($"找不到当前程序文件：{currentExePath}");

        using var zip = ZipFile.OpenRead(deltaZipPath);
        var manifest = ReadManifest(zip);
        if (!string.Equals(manifest.Kind, DeltaConstants.KindSingleFile, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException($"增量包类型不匹配：期望 {DeltaConstants.KindSingleFile}，实际 {manifest.Kind}");
        if (!string.IsNullOrWhiteSpace(expectedToVersion)
            && !VersionsEquivalent(manifest.ToVersion, expectedToVersion))
            throw new InvalidOperationException($"增量包目标版本不符：期望 {expectedToVersion}，实际 {manifest.ToVersion}");
        if (manifest.Operations.Count != 1)
            throw new InvalidOperationException($"单文件增量包应包含 1 条操作，实际 {manifest.Operations.Count} 条。");

        cancellationToken.ThrowIfCancellationRequested();
        var op = manifest.Operations[0];
        if (!string.Equals(op.Op, DeltaConstants.OpPatch, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException($"单文件增量包仅支持 patch 操作，实际：{op.Op}");
        if (string.IsNullOrWhiteSpace(op.BaseSha256) || string.IsNullOrWhiteSpace(op.TargetSha256) || string.IsNullOrWhiteSpace(op.EntryName))
            throw new InvalidOperationException("单文件增量包清单缺少必要校验字段。");

        var oldBytes = ReadAllBytesShared(currentExePath);
        var actualBaseSha = ZstdPatchCodec.Sha256Hex(oldBytes);
        if (!string.Equals(actualBaseSha, op.BaseSha256.Trim(), StringComparison.OrdinalIgnoreCase))
            throw new DeltaBaseMismatchException("当前单文件程序与增量基线哈希不符（可能已被修改或版本不一致）。");

        var entry = zip.GetEntry(op.EntryName)
            ?? throw new InvalidOperationException($"单文件增量包缺少补丁条目：{op.EntryName}");
        var patchBytes = ReadEntryBytes(entry, DeltaConstants.MaxTargetFileBytes);

        cancellationToken.ThrowIfCancellationRequested();
        var windowLog = op.WindowLog > 0 ? op.WindowLog : ZstdPatchCodec.MaxWindowLog;
        var restored = ZstdPatchCodec.ApplyPatch(oldBytes, patchBytes, op.TargetSize, windowLog);

        var actualTargetSha = ZstdPatchCodec.Sha256Hex(restored);
        if (!string.Equals(actualTargetSha, op.TargetSha256.Trim(), StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("单文件补丁还原后 SHA-256 校验失败。");

        var fullOut = Path.GetFullPath(outputNewExePath);
        Directory.CreateDirectory(Path.GetDirectoryName(fullOut)!);
        var partOut = fullOut + ".part";
        try
        {
            File.WriteAllBytes(partOut, restored);
            if (File.Exists(fullOut)) File.Delete(fullOut);
            File.Move(partOut, fullOut);
            return fullOut;
        }
        catch
        {
            if (File.Exists(partOut)) File.Delete(partOut);
            throw;
        }
    }

    private static string SafeResolvePath(string rootDirectory, string normalizedRelPath)
    {
        var combined = Path.GetFullPath(Path.Combine(rootDirectory, normalizedRelPath.Replace('/', Path.DirectorySeparatorChar)));
        var prefix = rootDirectory + Path.DirectorySeparatorChar;
        if (!combined.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException($"非法路径越界：{normalizedRelPath}");
        return combined;
    }

    private static byte[] ReadAllBytesShared(string path)
    {
        // 运行中的 EXE / DLL 必须用 ReadWrite|Delete 共享模式打开，避免共享冲突
        using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        if (fs.Length > DeltaConstants.MaxTargetFileBytes)
            throw new InvalidOperationException($"文件体积超出补丁上限：{path}");
        var data = new byte[fs.Length];
        fs.ReadExactly(data);
        return data;
    }

    private static string Sha256FileShared(string path)
    {
        using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        return Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(fs)).ToLowerInvariant();
    }

    private static byte[] ReadEntryBytes(ZipArchiveEntry entry, long maxBytes)
    {
        using var src = entry.Open();
        using var ms = new MemoryStream();
        CopyWithLimit(src, ms, maxBytes);
        return ms.ToArray();
    }

    private static void CopyWithLimit(Stream source, Stream destination, long maxBytes)
    {
        var buffer = new byte[81920];
        long total = 0;
        int read;
        while ((read = source.Read(buffer, 0, buffer.Length)) > 0)
        {
            total += read;
            if (total > maxBytes)
                throw new InvalidOperationException($"解压条目超出预期大小上限（>{maxBytes} 字节）。");
            destination.Write(buffer, 0, read);
        }
    }

    private static void VerifyTargetFile(string filePath, DeltaFileOperation op, string relPath)
    {
        var info = new FileInfo(filePath);
        if (info.Length != op.TargetSize)
            throw new InvalidOperationException($"文件大小不符：{relPath}（期望 {op.TargetSize}，实际 {info.Length}）");
        if (string.IsNullOrWhiteSpace(op.TargetSha256))
            throw new InvalidOperationException($"增量清单缺少 targetSha256：{relPath}");
        var actualSha = ZstdPatchCodec.Sha256File(filePath);
        if (!string.Equals(actualSha, op.TargetSha256.Trim(), StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException($"文件 SHA-256 校验失败：{relPath}");
    }

    private static bool VersionsEquivalent(string a, string b)
    {
        static string Norm(string v) => (v ?? "").Trim().TrimStart('v', 'V');
        return string.Equals(Norm(a), Norm(b), StringComparison.OrdinalIgnoreCase);
    }
}
