using System.Buffers;
using System.Buffers.Binary;
using System.Security.Cryptography;

namespace AstralParty.Toys.Services.Replay;

/// <summary>负责帧边界校验、摘要与命令计数。载荷归返回的帧所有，分析和导出共用。</summary>
internal static class ReplayFrameReader
{
    private const int MaxFileSize = 512 * 1024 * 1024;
    private const int MaxPayloadSize = 64 * 1024 * 1024;

    internal static (List<ProtocolFrame> Frames, Dictionary<int, int> Counts, long Length, string Sha256)
        Read(string path, GameProtocolContext protocol, ReplayPayloadStore storage)
    {
        using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read,
            bufferSize: 4096, FileOptions.SequentialScan);
        var length = stream.Length;
        if (length == 0) throw new InvalidDataException("回放文件为空。");
        if (length > MaxFileSize) throw new InvalidDataException("回放文件超过 512 MB 安全限制。");

        try
        {
            return ReadCore(stream, protocol, storage);
        }
        catch (ReplayPayloadStore.SnapshotWriteException)
        {
            // 临时目录不可写或磁盘空间不足时，仍能按原版的纯内存路径打开回放。
            storage.Discard();
            stream.Position = 0;
            return ReadCore(stream, protocol, null);
        }
    }

    private static (List<ProtocolFrame>, Dictionary<int, int>, long, string)
        ReadCore(FileStream stream, GameProtocolContext protocol, ReplayPayloadStore? storage)
    {
        var length = stream.Length;
        // 小回放不访问临时文件。优先为常见的小协议帧保留内存，避免频繁随机读。
        const int MiB = 1024 * 1024;
        var budget = length >= 32 * MiB ? 4 * MiB : 16 * MiB;
        var spillAt = length >= 32 * MiB ? 64 * 1024 : MiB;
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        Span<byte> header = stackalloc byte[6];
        var frames = new List<ProtocolFrame>();
        var counts = new Dictionary<int, int>();
        var offset = 0;
        while (offset < length)
        {
            var frameOffset = offset;
            if (length - offset < header.Length)
                throw new InvalidDataException($"帧头被截断：offset=0x{offset:X}，剩余 {length - offset} 字节。");

            stream.ReadExactly(header);
            int cmdId = BinaryPrimitives.ReadInt16BigEndian(header);
            var payloadLength = BinaryPrimitives.ReadInt32BigEndian(header[2..]);
            offset += header.Length;
            if (cmdId <= 0) throw new InvalidDataException($"无效命令号 {cmdId}：offset=0x{frameOffset:X}。");
            if (payloadLength < 0 || payloadLength > MaxPayloadSize)
                throw new InvalidDataException($"无效载荷长度 {payloadLength}：帧 {frames.Count}，offset=0x{frameOffset:X}。");
            if (payloadLength > length - offset)
                throw new InvalidDataException($"帧载荷被截断：帧 {frames.Count}，需要 {payloadLength} 字节，只剩 {length - offset} 字节。");

            hash.AppendData(header);
            byte[]? payload;
            var storedOffset = 0;
            if (storage is not null && length > 4 * MiB && (payloadLength >= spillAt || payloadLength > budget))
            {
                storedOffset = storage.Position;
                CopyToSnapshot(stream, storage, hash, payloadLength);
                payload = null;
            }
            else
            {
                payload = GC.AllocateUninitializedArray<byte>(payloadLength);
                stream.ReadExactly(payload);
                hash.AppendData(payload);
                budget -= payloadLength;
            }
            counts[cmdId] = counts.GetValueOrDefault(cmdId) + 1;
            frames.Add(new ProtocolFrame(payload, payload is null ? storage : null, payloadLength, storedOffset)
            {
                Index = frames.Count,
                Offset = frameOffset,
                CmdId = cmdId,
                MessageName = protocol.MessageName(cmdId)
            });
            offset += payloadLength;
        }
        storage?.Complete();
        return (frames, counts, length, Convert.ToHexString(hash.GetHashAndReset()));
    }

    private static void CopyToSnapshot(Stream input, ReplayPayloadStore storage, IncrementalHash hash, int length)
    {
        var buffer = ArrayPool<byte>.Shared.Rent(Math.Min(length, 512 * 1024));
        try
        {
            while (length > 0)
            {
                var chunk = buffer.AsSpan(0, Math.Min(buffer.Length, length));
                input.ReadExactly(chunk);
                hash.AppendData(chunk);
                storage.Write(chunk);
                length -= chunk.Length;
            }
        }
        finally
        {
            ArrayPool<byte>.Shared.Return(buffer);
        }
    }
}
