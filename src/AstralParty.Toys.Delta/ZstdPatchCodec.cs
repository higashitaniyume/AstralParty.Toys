using System.Security.Cryptography;
using ZstdSharp.Unsafe;

namespace AstralParty.Toys.Delta;

/// <summary>
/// 基于 Zstandard <c>ZSTD_CCtx_refPrefix</c> / <c>ZSTD_DCtx_refPrefix</c> 的纯托管二进制差分编解码器。
/// 无需任何平台原生动态库，Windows/Linux CI 生成与客户端还原完全一致。
/// </summary>
public static class ZstdPatchCodec
{
    public const int DefaultCompressionLevel = 9;
    public const int MinWindowLog = 20;
    public const int MaxWindowLog = 30; // 1 GiB

    public static int ComputeWindowLog(long oldLength, long newLength)
    {
        var needed = Math.Max(oldLength + newLength, 1L << MinWindowLog);
        var windowLog = MinWindowLog;
        while ((1L << windowLog) < needed && windowLog < MaxWindowLog)
        {
            windowLog++;
        }
        return Math.Clamp(windowLog, MinWindowLog, MaxWindowLog);
    }

    public static unsafe (byte[] PatchData, int WindowLog) CreatePatch(
        ReadOnlySpan<byte> oldData,
        ReadOnlySpan<byte> newData,
        int compressionLevel = DefaultCompressionLevel)
    {
        if (newData.Length > DeltaConstants.MaxTargetFileBytes)
            throw new InvalidOperationException($"目标文件超出补丁体积上限：{newData.Length} > {DeltaConstants.MaxTargetFileBytes}");

        var windowLog = ComputeWindowLog(oldData.Length, newData.Length);
        var cctx = Methods.ZSTD_createCCtx();
        if (cctx == null)
            throw new InvalidOperationException("无法创建 Zstd 压缩上下文。");

        try
        {
            CheckZstd(Methods.ZSTD_CCtx_setParameter(cctx, ZSTD_cParameter.ZSTD_c_compressionLevel, compressionLevel), "set compressionLevel");
            CheckZstd(Methods.ZSTD_CCtx_setParameter(cctx, ZSTD_cParameter.ZSTD_c_windowLog, windowLog), "set windowLog");
            CheckZstd(Methods.ZSTD_CCtx_setParameter(cctx, ZSTD_cParameter.ZSTD_c_enableLongDistanceMatching, 1), "enable LDM");
            CheckZstd(Methods.ZSTD_CCtx_setParameter(cctx, ZSTD_cParameter.ZSTD_c_ldmHashLog, Math.Min(windowLog, 25)), "set ldmHashLog");
            CheckZstd(Methods.ZSTD_CCtx_setParameter(cctx, ZSTD_cParameter.ZSTD_c_ldmMinMatch, 16), "set ldmMinMatch");
            CheckZstd(Methods.ZSTD_CCtx_setParameter(cctx, ZSTD_cParameter.ZSTD_c_ldmBucketSizeLog, 3), "set ldmBucketSizeLog");
            CheckZstd(Methods.ZSTD_CCtx_setParameter(cctx, ZSTD_cParameter.ZSTD_c_ldmHashRateLog, 1), "set ldmHashRateLog");
            CheckZstd(Methods.ZSTD_CCtx_setParameter(cctx, ZSTD_cParameter.ZSTD_c_contentSizeFlag, 1), "set contentSizeFlag");

            var maxOut = Methods.ZSTD_compressBound((nuint)newData.Length);
            var outBuf = new byte[(int)maxOut];

            // 空 span 固定指针可能是 null，给 1 字节哨兵避免传入空指针
            byte dummy = 0;
            fixed (byte* pOldRaw = oldData)
            fixed (byte* pNewRaw = newData)
            fixed (byte* pOutRaw = outBuf)
            {
                var pOld = oldData.IsEmpty ? &dummy : pOldRaw;
                var pNew = newData.IsEmpty ? &dummy : pNewRaw;
                var pOut = outBuf.Length == 0 ? &dummy : pOutRaw;

                if (!oldData.IsEmpty)
                {
                    CheckZstd(Methods.ZSTD_CCtx_refPrefix(cctx, pOld, (nuint)oldData.Length), "ZSTD_CCtx_refPrefix");
                }

                var written = Methods.ZSTD_compress2(cctx, pOut, maxOut, pNew, (nuint)newData.Length);
                CheckZstd(written, "ZSTD_compress2");
                return (outBuf.AsSpan(0, (int)written).ToArray(), windowLog);
            }
        }
        finally
        {
            Methods.ZSTD_freeCCtx(cctx);
        }
    }

    public static unsafe byte[] ApplyPatch(
        ReadOnlySpan<byte> oldData,
        ReadOnlySpan<byte> patchData,
        long expectedTargetSize,
        int windowLog = MaxWindowLog)
    {
        if (expectedTargetSize < 0 || expectedTargetSize > DeltaConstants.MaxTargetFileBytes)
            throw new InvalidOperationException($"目标文件大小非法：{expectedTargetSize}");
        if (patchData.IsEmpty)
            throw new InvalidOperationException("补丁数据为空。");

        var dctx = Methods.ZSTD_createDCtx();
        if (dctx == null)
            throw new InvalidOperationException("无法创建 Zstd 解压上下文。");

        try
        {
            var maxWindow = Math.Clamp(Math.Max(windowLog, ComputeWindowLog(oldData.Length, expectedTargetSize)), MinWindowLog, MaxWindowLog);
            CheckZstd(Methods.ZSTD_DCtx_setParameter(dctx, ZSTD_dParameter.ZSTD_d_windowLogMax, maxWindow), "set windowLogMax");

            var restored = new byte[expectedTargetSize];
            byte dummy = 0;
            fixed (byte* pOldRaw = oldData)
            fixed (byte* pPatchRaw = patchData)
            fixed (byte* pOutRaw = restored)
            {
                var pOld = oldData.IsEmpty ? &dummy : pOldRaw;
                var pPatch = pPatchRaw;
                var pOut = restored.Length == 0 ? &dummy : pOutRaw;

                const ulong ZstdContentSizeUnknown = unchecked((ulong)-1);
                const ulong ZstdContentSizeError = unchecked((ulong)-2);
                var frameSize = Methods.ZSTD_getFrameContentSize(pPatch, (nuint)patchData.Length);
                if (frameSize == ZstdContentSizeError || frameSize == ZstdContentSizeUnknown)
                    throw new InvalidOperationException("补丁帧头缺少有效的内容长度声明。");
                if ((long)frameSize != expectedTargetSize)
                    throw new InvalidOperationException($"补丁帧头声明的大小与清单不符：{frameSize} != {expectedTargetSize}");

                if (!oldData.IsEmpty)
                {
                    CheckZstd(Methods.ZSTD_DCtx_refPrefix(dctx, pOld, (nuint)oldData.Length), "ZSTD_DCtx_refPrefix");
                }

                var written = Methods.ZSTD_decompressDCtx(dctx, pOut, (nuint)restored.Length, pPatch, (nuint)patchData.Length);
                CheckZstd(written, "ZSTD_decompressDCtx");
                if ((long)written != expectedTargetSize)
                    throw new InvalidOperationException($"补丁还原字节数不符：{written} != {expectedTargetSize}");
            }

            return restored;
        }
        finally
        {
            Methods.ZSTD_freeDCtx(dctx);
        }
    }

    public static string Sha256Hex(ReadOnlySpan<byte> data)
    {
        Span<byte> hash = stackalloc byte[32];
        SHA256.HashData(data, hash);
        return Convert.ToHexString(hash).ToLowerInvariant();
    }

    public static string Sha256File(string path)
    {
        using var stream = File.OpenRead(path);
        return Convert.ToHexString(SHA256.HashData(stream)).ToLowerInvariant();
    }

    private static void CheckZstd(nuint code, string op)
    {
        if (Methods.ZSTD_isError(code))
            throw new InvalidOperationException($"Zstd {op} 失败：{Methods.ZSTD_getErrorName(code)}");
    }
}
