#nullable enable
using System.Buffers.Binary;
using System.IO;
using System.Text;

namespace AstralParty.Toys.Services.Skins.Media;

public sealed record CriUsmMuxOptions(
    string BaseName,
    int CodedWidth,
    int CodedHeight,
    int DisplayWidth,
    int DisplayHeight,
    int FrameRateNum,
    int FrameRateDen = 1000,
    byte MpegCodec = 1,
    byte MpegDcPrec = 0);

public sealed record CriUsmMuxResult(
    int FrameCount,
    int KeyFrameCount,
    long TotalBytes,
    bool HasAlpha = false);

/// <summary>
/// 纯 C# CRI USM（Sofdec2）封装器：将标准 MPEG-1 视频基本流（mpeg1video）封装为未加密的
/// CRI Mana 可播放 <c>.usm</c> 容器（匹配游戏内 <c>mpeg_codec = 1</c> / <c>CriMana/SofdecPrimeYuv</c>），
/// 支持单流不透明（<c>@SFV</c>）与双流透明通道（<c>@SFV + @ALP</c>）。
/// </summary>
public static class CriUsmMuxer
{
    private const uint StmIdSfv = 0x40534656; // "@SFV"
    private const uint StmIdAlp = 0x40414C50; // "@ALP"
    private static readonly byte[] HeaderEndPayload = Encoding.ASCII.GetBytes("#HEADER END     ===============\0");
    private static readonly byte[] MetadataEndPayload = Encoding.ASCII.GetBytes("#METADATA END   ===============\0");
    private static readonly byte[] ContentsEndPayload = Encoding.ASCII.GetBytes("#CONTENTS END   ===============\0");

    public static bool IsValidUsmFile(string path, out string? error)
    {
        error = null;
        if (string.IsNullOrWhiteSpace(path) || !File.Exists(path))
        {
            error = "找不到 .usm 文件。";
            return false;
        }

        try
        {
            var fi = new FileInfo(path);
            if (fi.Length < 64)
            {
                error = "文件过小，不是有效的 CRI USM 视频。";
                return false;
            }
            Span<byte> header = stackalloc byte[32];
            using var fs = File.OpenRead(path);
            fs.ReadExactly(header);
            if (!header[..4].SequenceEqual("CRID"u8))
            {
                error = "文件头不是 CRID，不是可识别的 CRI USM 视频。";
                return false;
            }
            return true;
        }
        catch (Exception ex)
        {
            error = "无法读取 .usm 文件：" + ex.Message;
            return false;
        }
    }

    /// <summary>检查 .usm 文件头部是否包含 <c>@ALP</c> 透明通道流。</summary>
    public static bool HasAlphaStream(string path)
    {
        if (string.IsNullOrWhiteSpace(path) || !File.Exists(path)) return false;
        try
        {
            using var fs = File.OpenRead(path);
            Span<byte> hdr = stackalloc byte[32];
            long pos = 0;
            long maxScan = Math.Min(fs.Length, 128 * 1024);
            for (int i = 0; i < 16 && pos + 32 <= maxScan; i++)
            {
                fs.Position = pos;
                fs.ReadExactly(hdr);
                if (hdr[..4].SequenceEqual("@ALP"u8)) return true;
                uint size = BinaryPrimitives.ReadUInt32BigEndian(hdr[4..8]);
                if (size < 24) break;
                pos += 8L + size;
            }
        }
        catch { }
        return false;
    }

    /// <summary>将 MPEG-1 视频基本流文件封装为 <c>.usm</c> 文件，并按帧回调进度。</summary>
    public static CriUsmMuxResult MuxMpeg1ElementaryStream(
        string m1vPath,
        string outputUsmPath,
        CriUsmMuxOptions options,
        Action<int, int>? onFrameProgress = null,
        CancellationToken cancellationToken = default)
    {
        if (!File.Exists(m1vPath))
            throw new FileNotFoundException("找不到编码后的 MPEG-1 视频流。", m1vPath);

        byte[] raw = File.ReadAllBytes(m1vPath);
        if (raw.Length < 16)
            throw new InvalidDataException("编码后的视频流为空。");

        var frames = SplitMpeg1Frames(raw);
        if (frames.Count == 0)
            throw new InvalidDataException("无法从编码输出中解析出任何 MPEG-1 视频帧。");

        var keyFrames = new List<(int FrameIndex, int FrameListIndex)>();
        int maxFrameSize = 0;
        for (int i = 0; i < frames.Count; i++)
        {
            if (frames[i].Length > maxFrameSize) maxFrameSize = frames[i].Length;
            if (frames[i].IsKeyFrame || i == 0)
                keyFrames.Add((i, i));
        }

        // 1. 预计算各头部块大小，以得出精准的文件字节偏移（供 VIDEO_SEEKINFO 与 CRID.filesize 使用）
        var dummySeek = BuildSeekInfoUtf(keyFrames.Select(k => (0UL, k.FrameIndex)).ToList());
        int seekChunkTotal = ComputeAlignedChunkTotal(dummySeek.Length, 32);

        uint ixSize = (uint)ComputeAlignedChunkTotal(maxFrameSize, 32);
        var videoHdrUtf = BuildVideoHdrInfoUtf(options, frames.Count, seekChunkTotal, ixSize);
        int videoHdrChunkTotal = ComputeAlignedChunkTotal(videoHdrUtf.Length, 32);
        int headerEndChunkTotal = ComputeAlignedChunkTotal(HeaderEndPayload.Length, 32);
        int metaEndChunkTotal = ComputeAlignedChunkTotal(MetadataEndPayload.Length, 32);
        int contentsEndChunkTotal = ComputeAlignedChunkTotal(ContentsEndPayload.Length, 32);

        // CRID 块对齐到 2048 字节（与游戏原生 .usm 保持一致）
        const int cridChunkTotal = 2048;

        long firstDataOffset = cridChunkTotal
            + videoHdrChunkTotal
            + headerEndChunkTotal
            + seekChunkTotal
            + metaEndChunkTotal;

        var frameOffsets = new long[frames.Count];
        long cursor = firstDataOffset;
        for (int i = 0; i < frames.Count; i++)
        {
            frameOffsets[i] = cursor;
            cursor += ComputeAlignedChunkTotal(frames[i].Length, 32);
        }

        long totalFileSize = cursor + contentsEndChunkTotal;
        if (totalFileSize > uint.MaxValue)
            throw new InvalidOperationException("生成的 .usm 体积超过 4 GB CRI 格式限制，请缩短片段或降低画质。");

        double fps = options.FrameRateDen > 0
            ? (double)options.FrameRateNum / options.FrameRateDen
            : 30.0;
        double durationSec = Math.Max(0.05, frames.Count / Math.Max(1.0, fps));
        uint avbps = (uint)Math.Clamp((long)Math.Round(raw.Length * 8.0 / durationSec), 64_000, int.MaxValue);
        uint minBufMain = (uint)Math.Min(int.MaxValue, ixSize + 65536);
        uint minBufVideo = (uint)Math.Min(int.MaxValue, maxFrameSize + 16384);

        var cridUtf = BuildCridUtf(
            options.BaseName,
            (uint)totalFileSize,
            (uint)raw.Length,
            minBufMain,
            minBufVideo,
            avbps);

        if (32 + cridUtf.Length > cridChunkTotal)
            throw new InvalidOperationException("CRID 文件名过长，超出头部块容量。");

        var realSeekRows = keyFrames.Select(k => ((ulong)frameOffsets[k.FrameListIndex], k.FrameIndex)).ToList();
        var realSeekUtf = BuildSeekInfoUtf(realSeekRows);
        if (realSeekUtf.Length != dummySeek.Length)
            throw new InvalidOperationException("VIDEO_SEEKINFO 表尺寸不一致。");

        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(outputUsmPath))!);
        var tempPath = outputUsmPath + ".mux-tmp";
        try
        {
            using (var fs = new FileStream(tempPath, FileMode.Create, FileAccess.Write, FileShare.None, 65536))
            {
                // Chunk 0: CRID (固定 2048 字节)
                WriteChunk(fs, "CRID"u8, cridUtf, dtype: 1, frameTime: 0, frameRate: 30, fixedTotalSize: cridChunkTotal);

                // Chunk 1: @SFV VIDEO_HDRINFO
                WriteChunk(fs, "@SFV"u8, videoHdrUtf, dtype: 1, frameTime: 0, frameRate: 30);

                // Chunk 2: @SFV #HEADER END
                WriteChunk(fs, "@SFV"u8, HeaderEndPayload, dtype: 2, frameTime: 0, frameRate: 30);

                // Chunk 3: @SFV VIDEO_SEEKINFO
                WriteChunk(fs, "@SFV"u8, realSeekUtf, dtype: 3, frameTime: 0, frameRate: 30);

                // Chunk 4: @SFV #METADATA END
                WriteChunk(fs, "@SFV"u8, MetadataEndPayload, dtype: 2, frameTime: 0, frameRate: 30);

                // Data chunks: 逐帧写入 @SFV
                uint chunkFrameRate = (uint)Math.Max(100, Math.Round(fps * 100.0));
                for (int i = 0; i < frames.Count; i++)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    var f = frames[i];
                    uint frameTime = (uint)(i * 100L);
                    WriteChunk(fs, "@SFV"u8, raw.AsSpan(f.Offset, f.Length), dtype: 0, frameTime: frameTime, frameRate: chunkFrameRate);

                    if (onFrameProgress != null && (i == 0 || i == frames.Count - 1 || (i & 7) == 0))
                        onFrameProgress(i + 1, frames.Count);
                }

                // Footer: @SFV #CONTENTS END
                WriteChunk(fs, "@SFV"u8, ContentsEndPayload, dtype: 2, frameTime: 0, frameRate: 30);
            }

            if (File.Exists(outputUsmPath))
                File.SetAttributes(outputUsmPath, FileAttributes.Normal);
            File.Move(tempPath, outputUsmPath, overwrite: true);
        }
        finally
        {
            try { if (File.Exists(tempPath)) File.Delete(tempPath); } catch { }
        }

        return new CriUsmMuxResult(frames.Count, keyFrames.Count, totalFileSize, HasAlpha: false);
    }

    /// <summary>
    /// 将色彩流（@SFV）与灰度透明流（@ALP）两条 MPEG-1 基本流按帧交错封装为带 Alpha 通道的 <c>.usm</c> 容器
    /// （匹配游戏内 <c>VSkill_*.usm</c> 的双流结构）。
    /// </summary>
    public static CriUsmMuxResult MuxMpeg1WithAlpha(
        string colorM1vPath,
        string alphaM1vPath,
        string outputUsmPath,
        CriUsmMuxOptions options,
        Action<int, int>? onFrameProgress = null,
        CancellationToken cancellationToken = default)
    {
        if (!File.Exists(colorM1vPath))
            throw new FileNotFoundException("找不到编码后的 MPEG-1 色彩视频流。", colorM1vPath);
        if (!File.Exists(alphaM1vPath))
            throw new FileNotFoundException("找不到编码后的 MPEG-1 透明通道流。", alphaM1vPath);

        byte[] rawColor = File.ReadAllBytes(colorM1vPath);
        byte[] rawAlpha = File.ReadAllBytes(alphaM1vPath);
        if (rawColor.Length < 16 || rawAlpha.Length < 16)
            throw new InvalidDataException("编码后的色彩或透明视频流为空。");

        var colorFrames = SplitMpeg1Frames(rawColor);
        var alphaFrames = SplitMpeg1Frames(rawAlpha);
        if (colorFrames.Count == 0 || alphaFrames.Count == 0)
            throw new InvalidDataException("无法从编码输出中解析出完整的色彩/透明视频帧。");

        int frameCount = Math.Min(colorFrames.Count, alphaFrames.Count);
        var colorKeys = new List<(int FrameIndex, int FrameListIndex)>();
        var alphaKeys = new List<(int FrameIndex, int FrameListIndex)>();
        int maxColorSize = 0;
        int maxAlphaSize = 0;

        for (int i = 0; i < frameCount; i++)
        {
            if (colorFrames[i].Length > maxColorSize) maxColorSize = colorFrames[i].Length;
            if (alphaFrames[i].Length > maxAlphaSize) maxAlphaSize = alphaFrames[i].Length;
            if (colorFrames[i].IsKeyFrame || i == 0) colorKeys.Add((i, i));
            if (alphaFrames[i].IsKeyFrame || i == 0) alphaKeys.Add((i, i));
        }

        // 1. 预计算各头部块尺寸，以准确计算双流 VIDEO_SEEKINFO 偏移与总文件长度
        var dummyColorSeek = BuildSeekInfoUtf(colorKeys.Select(k => (0UL, k.FrameIndex)).ToList());
        var dummyAlphaSeek = BuildSeekInfoUtf(alphaKeys.Select(k => (0UL, k.FrameIndex)).ToList());
        int colorSeekTotal = ComputeAlignedChunkTotal(dummyColorSeek.Length, 32);
        int alphaSeekTotal = ComputeAlignedChunkTotal(dummyAlphaSeek.Length, 32);

        uint colorIxSize = (uint)ComputeAlignedChunkTotal(maxColorSize, 32);
        uint alphaIxSize = (uint)ComputeAlignedChunkTotal(maxAlphaSize, 32);
        var colorHdrUtf = BuildVideoHdrInfoUtf(options, frameCount, colorSeekTotal, colorIxSize, alphaType: 0u);
        var alphaHdrUtf = BuildVideoHdrInfoUtf(options, frameCount, alphaSeekTotal, alphaIxSize, alphaType: 1u);

        int colorHdrTotal = ComputeAlignedChunkTotal(colorHdrUtf.Length, 32);
        int alphaHdrTotal = ComputeAlignedChunkTotal(alphaHdrUtf.Length, 32);
        int headerEndTotal = ComputeAlignedChunkTotal(HeaderEndPayload.Length, 32);
        int metaEndTotal = ComputeAlignedChunkTotal(MetadataEndPayload.Length, 32);
        int contentsEndTotal = ComputeAlignedChunkTotal(ContentsEndPayload.Length, 32);

        const int cridChunkTotal = 2048;

        long firstDataOffset = cridChunkTotal
            + colorHdrTotal
            + alphaHdrTotal
            + headerEndTotal * 2L
            + colorSeekTotal
            + alphaSeekTotal
            + metaEndTotal * 2L;

        var colorOffsets = new long[frameCount];
        var alphaOffsets = new long[frameCount];
        long cursor = firstDataOffset;
        for (int i = 0; i < frameCount; i++)
        {
            colorOffsets[i] = cursor;
            cursor += ComputeAlignedChunkTotal(colorFrames[i].Length, 32);
            alphaOffsets[i] = cursor;
            cursor += ComputeAlignedChunkTotal(alphaFrames[i].Length, 32);
        }

        long totalFileSize = cursor + contentsEndTotal * 2L;
        if (totalFileSize > uint.MaxValue)
            throw new InvalidOperationException("生成的透明 .usm 体积超过 4 GB CRI 格式限制，请缩短片段或降低画质。");

        double fps = options.FrameRateDen > 0
            ? (double)options.FrameRateNum / options.FrameRateDen
            : 30.0;
        double durationSec = Math.Max(0.05, frameCount / Math.Max(1.0, fps));
        uint avbpsColor = (uint)Math.Clamp((long)Math.Round(rawColor.Length * 8.0 / durationSec), 64_000, int.MaxValue);
        uint avbpsAlpha = (uint)Math.Clamp((long)Math.Round(rawAlpha.Length * 8.0 / durationSec), 64_000, int.MaxValue);
        uint avbpsTotal = (uint)Math.Min(int.MaxValue, (long)avbpsColor + avbpsAlpha);

        uint minBufColor = (uint)Math.Min(int.MaxValue, maxColorSize + 16384);
        uint minBufAlpha = (uint)Math.Min(int.MaxValue, maxAlphaSize + 16384);
        uint minBufMain = (uint)Math.Min(int.MaxValue, (long)colorIxSize + alphaIxSize + 65536);

        var cridUtf = BuildCridWithAlphaUtf(
            options.BaseName,
            (uint)totalFileSize,
            (uint)rawColor.Length,
            (uint)rawAlpha.Length,
            minBufMain,
            minBufColor,
            minBufAlpha,
            avbpsTotal,
            avbpsColor,
            avbpsAlpha);

        if (32 + cridUtf.Length > cridChunkTotal)
            throw new InvalidOperationException("CRID 文件名过长，超出头部块容量。");

        var realColorSeek = BuildSeekInfoUtf(colorKeys.Select(k => ((ulong)colorOffsets[k.FrameListIndex], k.FrameIndex)).ToList());
        var realAlphaSeek = BuildSeekInfoUtf(alphaKeys.Select(k => ((ulong)alphaOffsets[k.FrameListIndex], k.FrameIndex)).ToList());
        if (realColorSeek.Length != dummyColorSeek.Length || realAlphaSeek.Length != dummyAlphaSeek.Length)
            throw new InvalidOperationException("双流 VIDEO_SEEKINFO 表尺寸不一致。");

        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(outputUsmPath))!);
        var tempPath = outputUsmPath + ".mux-tmp";
        try
        {
            using (var fs = new FileStream(tempPath, FileMode.Create, FileAccess.Write, FileShare.None, 65536))
            {
                // Chunk 0: CRID (固定 2048 字节)
                WriteChunk(fs, "CRID"u8, cridUtf, dtype: 1, frameTime: 0, frameRate: 30, fixedTotalSize: cridChunkTotal);

                // Headers
                WriteChunk(fs, "@SFV"u8, colorHdrUtf, dtype: 1, frameTime: 0, frameRate: 30);
                WriteChunk(fs, "@ALP"u8, alphaHdrUtf, dtype: 1, frameTime: 0, frameRate: 30);
                WriteChunk(fs, "@SFV"u8, HeaderEndPayload, dtype: 2, frameTime: 0, frameRate: 30);
                WriteChunk(fs, "@ALP"u8, HeaderEndPayload, dtype: 2, frameTime: 0, frameRate: 30);

                // Metadata (Seek Tables)
                WriteChunk(fs, "@SFV"u8, realColorSeek, dtype: 3, frameTime: 0, frameRate: 30);
                WriteChunk(fs, "@ALP"u8, realAlphaSeek, dtype: 3, frameTime: 0, frameRate: 30);
                WriteChunk(fs, "@SFV"u8, MetadataEndPayload, dtype: 2, frameTime: 0, frameRate: 30);
                WriteChunk(fs, "@ALP"u8, MetadataEndPayload, dtype: 2, frameTime: 0, frameRate: 30);

                // Data chunks: 逐帧交错写入 @SFV 与 @ALP
                uint chunkFrameRate = (uint)Math.Max(100, Math.Round(fps * 100.0));
                for (int i = 0; i < frameCount; i++)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    uint frameTime = (uint)(i * 100L);
                    var cf = colorFrames[i];
                    var af = alphaFrames[i];
                    WriteChunk(fs, "@SFV"u8, rawColor.AsSpan(cf.Offset, cf.Length), dtype: 0, frameTime: frameTime, frameRate: chunkFrameRate);
                    WriteChunk(fs, "@ALP"u8, rawAlpha.AsSpan(af.Offset, af.Length), dtype: 0, frameTime: frameTime, frameRate: chunkFrameRate);

                    if (onFrameProgress != null && (i == 0 || i == frameCount - 1 || (i & 7) == 0))
                        onFrameProgress(i + 1, frameCount);
                }

                // Footers
                WriteChunk(fs, "@SFV"u8, ContentsEndPayload, dtype: 2, frameTime: 0, frameRate: 30);
                WriteChunk(fs, "@ALP"u8, ContentsEndPayload, dtype: 2, frameTime: 0, frameRate: 30);
            }

            if (File.Exists(outputUsmPath))
                File.SetAttributes(outputUsmPath, FileAttributes.Normal);
            File.Move(tempPath, outputUsmPath, overwrite: true);
        }
        finally
        {
            try { if (File.Exists(tempPath)) File.Delete(tempPath); } catch { }
        }

        return new CriUsmMuxResult(frameCount, colorKeys.Count, totalFileSize, HasAlpha: true);
    }

    internal readonly record struct Mpeg1FrameSlice(int Offset, int Length, bool IsKeyFrame);

    /// <summary>
    /// 按 MPEG-1 起始码（00 00 01 B3 / B8 / 00）将原始基本流切分为逐帧单元：
    /// 序列头（0xB3）与 GOP 头（0xB8）归属紧随其后的那一帧，确保关键帧数据完整自包含。
    /// </summary>
    internal static List<Mpeg1FrameSlice> SplitMpeg1Frames(byte[] data)
    {
        var startCodes = new List<(int Offset, byte Code)>();
        for (int i = 0; i <= data.Length - 4; i++)
        {
            if (data[i] == 0x00 && data[i + 1] == 0x00 && data[i + 2] == 0x01)
            {
                byte code = data[i + 3];
                if (code is 0x00 or 0xB3 or 0xB8 or 0xB7)
                    startCodes.Add((i, code));
            }
        }

        var boundaries = new List<(int Offset, bool IsKey)>();
        int? pendingPrefixStart = null;
        bool pendingHasSeqHeader = false;

        foreach (var (offset, code) in startCodes)
        {
            if (code is 0xB3 or 0xB8)
            {
                pendingPrefixStart ??= offset;
                if (code == 0xB3) pendingHasSeqHeader = true;
            }
            else if (code == 0x00)
            {
                int frameStart = pendingPrefixStart ?? offset;
                // MPEG-1 picture_coding_type 位于 00 00 01 00 后第 2 字节的 bit[5..3]（1 = I-frame）
                bool isIFrame = false;
                if (offset + 5 < data.Length)
                {
                    int pct = (data[offset + 5] >> 3) & 0x07;
                    isIFrame = pct == 1;
                }
                boundaries.Add((frameStart, isIFrame || pendingHasSeqHeader));
                pendingPrefixStart = null;
                pendingHasSeqHeader = false;
            }
        }

        var slices = new List<Mpeg1FrameSlice>(boundaries.Count);
        for (int i = 0; i < boundaries.Count; i++)
        {
            int start = boundaries[i].Offset;
            int end = i + 1 < boundaries.Count ? boundaries[i + 1].Offset : data.Length;
            if (end > start)
                slices.Add(new Mpeg1FrameSlice(start, end - start, boundaries[i].IsKey));
        }

        return slices;
    }

    private static int ComputeAlignedChunkTotal(int payloadLength, int alignment)
    {
        int rawTotal = 32 + payloadLength;
        int rem = rawTotal % alignment;
        return rem == 0 ? rawTotal : rawTotal + (alignment - rem);
    }

    private static void WriteChunk(
        Stream stream,
        ReadOnlySpan<byte> tag,
        ReadOnlySpan<byte> payload,
        byte dtype,
        uint frameTime,
        uint frameRate,
        int fixedTotalSize = 0)
    {
        int totalSize = fixedTotalSize > 0
            ? fixedTotalSize
            : ComputeAlignedChunkTotal(payload.Length, 32);
        int paddingSize = totalSize - 32 - payload.Length;
        if (paddingSize < 0 || paddingSize > ushort.MaxValue)
            throw new InvalidOperationException($"USM 分块填充长度异常：{paddingSize}");

        Span<byte> header = stackalloc byte[32];
        header.Clear();
        tag[..4].CopyTo(header[..4]);
        BinaryPrimitives.WriteUInt32BigEndian(header[4..8], (uint)(totalSize - 8));
        header[8] = 0; // reserved
        header[9] = 0x18; // payload offset from byte 8
        BinaryPrimitives.WriteUInt16BigEndian(header[10..12], (ushort)paddingSize);
        header[12] = 0; // channel
        header[13] = 0;
        header[14] = 0;
        header[15] = dtype;
        BinaryPrimitives.WriteUInt32BigEndian(header[16..20], frameTime);
        BinaryPrimitives.WriteUInt32BigEndian(header[20..24], frameRate);
        // [24..32] reserved zeros

        stream.Write(header);
        stream.Write(payload);
        if (paddingSize > 0)
        {
            byte[] zeros = paddingSize <= 256 ? ZeroPad256 : new byte[paddingSize];
            stream.Write(zeros, 0, paddingSize);
        }
    }

    private static readonly byte[] ZeroPad256 = new byte[256];

    // ============================== @UTF 表构造 ==============================

    private enum UtfType : byte
    {
        UInt8 = 0,
        Int8 = 1,
        UInt16 = 2,
        Int16 = 3,
        UInt32 = 4,
        Int32 = 5,
        UInt64 = 6,
        Int64 = 7,
        Float = 8,
        Double = 9,
        String = 10
    }

    private sealed class UtfColumn
    {
        public required string Name { get; init; }
        public required UtfType Type { get; init; }
        public bool IsConstant { get; init; }
        public object? ConstantValue { get; init; }
    }

    private static byte[] BuildCridUtf(
        string baseName,
        uint totalFileSize,
        uint rawVideoSize,
        uint minBufMain,
        uint minBufVideo,
        uint avbps)
    {
        var safeBase = string.IsNullOrWhiteSpace(baseName) ? "video" : baseName;
        var cols = new List<UtfColumn>
        {
            new() { Name = "fmtver", Type = UtfType.UInt32, IsConstant = true, ConstantValue = 0u },
            new() { Name = "filename", Type = UtfType.String },
            new() { Name = "filesize", Type = UtfType.UInt32 },
            new() { Name = "datasize", Type = UtfType.UInt32, IsConstant = true, ConstantValue = 0u },
            new() { Name = "stmid", Type = UtfType.UInt32 },
            new() { Name = "chno", Type = UtfType.UInt16 },
            new() { Name = "minchk", Type = UtfType.UInt16 },
            new() { Name = "minbuf", Type = UtfType.UInt32 },
            new() { Name = "avbps", Type = UtfType.UInt32, IsConstant = true, ConstantValue = avbps }
        };

        var rows = new List<Dictionary<string, object>>
        {
            new()
            {
                ["filename"] = safeBase + ".usm",
                ["filesize"] = totalFileSize,
                ["stmid"] = 0u,
                ["chno"] = (ushort)0xFFFF,
                ["minchk"] = (ushort)1,
                ["minbuf"] = minBufMain
            },
            new()
            {
                ["filename"] = safeBase + ".m1v",
                ["filesize"] = rawVideoSize,
                ["stmid"] = StmIdSfv,
                ["chno"] = (ushort)0,
                ["minchk"] = (ushort)3,
                ["minbuf"] = minBufVideo
            }
        };

        return SerializeUtfTable("CRIUSF_DIR_STREAM", cols, rows);
    }

    private static byte[] BuildCridWithAlphaUtf(
        string baseName,
        uint totalFileSize,
        uint rawColorSize,
        uint rawAlphaSize,
        uint minBufMain,
        uint minBufColor,
        uint minBufAlpha,
        uint avbpsTotal,
        uint avbpsColor,
        uint avbpsAlpha)
    {
        var safeBase = string.IsNullOrWhiteSpace(baseName) ? "video" : baseName;
        var cols = new List<UtfColumn>
        {
            new() { Name = "fmtver", Type = UtfType.UInt32, IsConstant = true, ConstantValue = 0u },
            new() { Name = "filename", Type = UtfType.String },
            new() { Name = "filesize", Type = UtfType.UInt32 },
            new() { Name = "datasize", Type = UtfType.UInt32, IsConstant = true, ConstantValue = 0u },
            new() { Name = "stmid", Type = UtfType.UInt32 },
            new() { Name = "chno", Type = UtfType.UInt16 },
            new() { Name = "minchk", Type = UtfType.UInt16 },
            new() { Name = "minbuf", Type = UtfType.UInt32 },
            new() { Name = "avbps", Type = UtfType.UInt32 }
        };

        var rows = new List<Dictionary<string, object>>
        {
            new()
            {
                ["filename"] = safeBase + ".usm",
                ["filesize"] = totalFileSize,
                ["stmid"] = 0u,
                ["chno"] = (ushort)0xFFFF,
                ["minchk"] = (ushort)1,
                ["minbuf"] = minBufMain,
                ["avbps"] = avbpsTotal
            },
            new()
            {
                ["filename"] = safeBase + ".m1v",
                ["filesize"] = rawColorSize,
                ["stmid"] = StmIdSfv,
                ["chno"] = (ushort)0,
                ["minchk"] = (ushort)3,
                ["minbuf"] = minBufColor,
                ["avbps"] = avbpsColor
            },
            new()
            {
                ["filename"] = safeBase + "_alpha.m1v",
                ["filesize"] = rawAlphaSize,
                ["stmid"] = StmIdAlp,
                ["chno"] = (ushort)0,
                ["minchk"] = (ushort)3,
                ["minbuf"] = minBufAlpha,
                ["avbps"] = avbpsAlpha
            }
        };

        return SerializeUtfTable("CRIUSF_DIR_STREAM", cols, rows);
    }

    private static byte[] BuildVideoHdrInfoUtf(CriUsmMuxOptions o, int totalFrames, int metadataSize, uint ixSize, uint alphaType = 0u)
    {
        var cols = new List<UtfColumn>
        {
            new() { Name = "width", Type = UtfType.UInt32 },
            new() { Name = "height", Type = UtfType.UInt32 },
            new() { Name = "mat_width", Type = UtfType.UInt32 },
            new() { Name = "mat_height", Type = UtfType.UInt32 },
            new() { Name = "disp_width", Type = UtfType.UInt32 },
            new() { Name = "disp_height", Type = UtfType.UInt32 },
            new() { Name = "scrn_width", Type = UtfType.UInt32 },
            new() { Name = "mpeg_dcprec", Type = UtfType.UInt8 },
            new() { Name = "mpeg_codec", Type = UtfType.UInt8 },
            new() { Name = "alpha_type", Type = UtfType.UInt32 },
            new() { Name = "total_frames", Type = UtfType.UInt32 },
            new() { Name = "framerate_n", Type = UtfType.UInt32 },
            new() { Name = "framerate_d", Type = UtfType.UInt32 },
            new() { Name = "metadata_count", Type = UtfType.UInt32 },
            new() { Name = "metadata_size", Type = UtfType.UInt32 },
            new() { Name = "ixsize", Type = UtfType.UInt32 },
            new() { Name = "pre_padding", Type = UtfType.UInt32 },
            new() { Name = "max_picture_size", Type = UtfType.UInt32 },
            new() { Name = "color_space", Type = UtfType.UInt32 },
            new() { Name = "picture_type", Type = UtfType.UInt32 }
        };

        var rows = new List<Dictionary<string, object>>
        {
            new()
            {
                ["width"] = (uint)o.CodedWidth,
                ["height"] = (uint)o.CodedHeight,
                ["mat_width"] = (uint)o.DisplayWidth,
                ["mat_height"] = (uint)o.DisplayHeight,
                ["disp_width"] = (uint)o.DisplayWidth,
                ["disp_height"] = (uint)o.DisplayHeight,
                ["scrn_width"] = 0u,
                ["mpeg_dcprec"] = o.MpegDcPrec,
                ["mpeg_codec"] = o.MpegCodec,
                ["alpha_type"] = alphaType,
                ["total_frames"] = (uint)totalFrames,
                ["framerate_n"] = (uint)o.FrameRateNum,
                ["framerate_d"] = (uint)o.FrameRateDen,
                ["metadata_count"] = 1u,
                ["metadata_size"] = (uint)metadataSize,
                ["ixsize"] = ixSize,
                ["pre_padding"] = 0u,
                ["max_picture_size"] = 0u,
                ["color_space"] = 0u,
                ["picture_type"] = 0u
            }
        };

        return SerializeUtfTable("VIDEO_HDRINFO", cols, rows);
    }

    private static byte[] BuildSeekInfoUtf(List<(ulong OffsetBytes, int FrameIndex)> entries)
    {
        var cols = new List<UtfColumn>
        {
            new() { Name = "ofs_byte", Type = UtfType.UInt64 },
            new() { Name = "ofs_frmid", Type = UtfType.Int32 },
            new() { Name = "num_skip", Type = UtfType.Int16, IsConstant = true, ConstantValue = (short)0 },
            new() { Name = "resv", Type = UtfType.Int16, IsConstant = true, ConstantValue = (short)0 }
        };

        var rows = entries.Select(e => new Dictionary<string, object>
        {
            ["ofs_byte"] = e.OffsetBytes,
            ["ofs_frmid"] = e.FrameIndex
        }).ToList();

        return SerializeUtfTable("VIDEO_SEEKINFO", cols, rows);
    }

    private static byte[] SerializeUtfTable(string tableName, List<UtfColumn> cols, List<Dictionary<string, object>> rows)
    {
        var strPool = new MemoryStream();
        var strOffsets = new Dictionary<string, uint>(StringComparer.Ordinal);

        uint AddString(string s)
        {
            if (strOffsets.TryGetValue(s, out uint existing)) return existing;
            uint off = (uint)strPool.Position;
            var bytes = Encoding.UTF8.GetBytes(s);
            strPool.Write(bytes);
            strPool.WriteByte(0);
            strOffsets[s] = off;
            return off;
        }

        AddString("<NULL>");
        uint tableNameOff = AddString(tableName);
        var colNameOffs = cols.Select(c => AddString(c.Name)).ToArray();

        // 先把所有常量和行里的字符串注册进字符串池
        foreach (var c in cols)
        {
            if (c.IsConstant && c.Type == UtfType.String)
                AddString(c.ConstantValue as string ?? "");
        }
        foreach (var r in rows)
        {
            foreach (var c in cols)
            {
                if (!c.IsConstant && c.Type == UtfType.String)
                    AddString(r.TryGetValue(c.Name, out var v) ? (v as string ?? "") : "");
            }
        }

        // 列定义段
        using var colStream = new MemoryStream();
        for (int i = 0; i < cols.Count; i++)
        {
            var c = cols[i];
            byte flag = (byte)((c.IsConstant ? 0x30 : 0x50) | (byte)c.Type);
            colStream.WriteByte(flag);
            WriteU32(colStream, colNameOffs[i]);
            if (c.IsConstant)
                WriteUtfValue(colStream, c.Type, c.ConstantValue, AddString);
        }

        // 行数据段
        using var rowStream = new MemoryStream();
        ushort rowLength = 0;
        for (int r = 0; r < rows.Count; r++)
        {
            long rowStart = rowStream.Position;
            foreach (var c in cols)
            {
                if (c.IsConstant) continue;
                rows[r].TryGetValue(c.Name, out var val);
                WriteUtfValue(rowStream, c.Type, val, AddString);
            }
            if (r == 0) rowLength = (ushort)(rowStream.Position - rowStart);
        }

        byte[] colBytes = colStream.ToArray();
        byte[] rowBytes = rowStream.ToArray();
        byte[] strBytes = strPool.ToArray();

        // @UTF 表头为 32 字节（含 "@UTF" + tableSize 8 字节 + 24 字节头）
        // 所有偏移均相对第 8 字节起算
        uint rowsOffset = (uint)(24 + colBytes.Length);
        uint stringsOffset = rowsOffset + (uint)rowBytes.Length;
        uint dataOffset = stringsOffset + (uint)strBytes.Length;

        int rawTableLen = (int)dataOffset;
        int alignedTableLen = (rawTableLen + 7) & ~7;
        int pad = alignedTableLen - rawTableLen;

        using var ms = new MemoryStream(8 + alignedTableLen);
        ms.Write("@UTF"u8);
        WriteU32(ms, (uint)alignedTableLen);
        WriteU32(ms, rowsOffset);
        WriteU32(ms, stringsOffset);
        WriteU32(ms, dataOffset);
        WriteU32(ms, tableNameOff);
        WriteU16(ms, (ushort)cols.Count);
        WriteU16(ms, rowLength);
        WriteU32(ms, (uint)rows.Count);
        ms.Write(colBytes);
        ms.Write(rowBytes);
        ms.Write(strBytes);
        for (int i = 0; i < pad; i++) ms.WriteByte(0);
        return ms.ToArray();
    }

    private static void WriteUtfValue(Stream s, UtfType type, object? val, Func<string, uint> addString)
    {
        switch (type)
        {
            case UtfType.UInt8: s.WriteByte(Convert.ToByte(val ?? 0)); break;
            case UtfType.Int8: s.WriteByte(unchecked((byte)Convert.ToSByte(val ?? 0))); break;
            case UtfType.UInt16: WriteU16(s, Convert.ToUInt16(val ?? 0)); break;
            case UtfType.Int16: WriteU16(s, unchecked((ushort)Convert.ToInt16(val ?? 0))); break;
            case UtfType.UInt32: WriteU32(s, Convert.ToUInt32(val ?? 0)); break;
            case UtfType.Int32: WriteU32(s, unchecked((uint)Convert.ToInt32(val ?? 0))); break;
            case UtfType.UInt64: WriteU64(s, Convert.ToUInt64(val ?? 0)); break;
            case UtfType.Int64: WriteU64(s, unchecked((ulong)Convert.ToInt64(val ?? 0))); break;
            case UtfType.Float:
                Span<byte> fb = stackalloc byte[4];
                BinaryPrimitives.WriteSingleBigEndian(fb, Convert.ToSingle(val ?? 0f));
                s.Write(fb);
                break;
            case UtfType.Double:
                Span<byte> db = stackalloc byte[8];
                BinaryPrimitives.WriteDoubleBigEndian(db, Convert.ToDouble(val ?? 0d));
                s.Write(db);
                break;
            case UtfType.String:
                WriteU32(s, addString(val as string ?? ""));
                break;
        }
    }

    private static void WriteU16(Stream s, ushort v)
    {
        Span<byte> b = stackalloc byte[2];
        BinaryPrimitives.WriteUInt16BigEndian(b, v);
        s.Write(b);
    }

    private static void WriteU32(Stream s, uint v)
    {
        Span<byte> b = stackalloc byte[4];
        BinaryPrimitives.WriteUInt32BigEndian(b, v);
        s.Write(b);
    }

    private static void WriteU64(Stream s, ulong v)
    {
        Span<byte> b = stackalloc byte[8];
        BinaryPrimitives.WriteUInt64BigEndian(b, v);
        s.Write(b);
    }
}
