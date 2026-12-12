using System.Buffers.Binary;
using System.Security.Cryptography;

namespace AstralParty.Toys.Services.Replay;

/// <summary>负责帧边界校验、摘要与命令计数。载荷归返回的帧所有，分析和导出共用。</summary>
internal static class ReplayFrameReader
{
    private const int MaxFileSize = 512 * 1024 * 1024;
    private const int MaxPayloadSize = 64 * 1024 * 1024;

    internal static (List<ProtocolFrame> Frames, Dictionary<int, int> Counts, long Length, string Sha256)
        Read(string path, GameProtocolContext protocol)
    {
        using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read,
            bufferSize: 64 * 1024, FileOptions.SequentialScan);
        var length = stream.Length;
        if (length == 0) throw new InvalidDataException("回放文件为空。");
        if (length > MaxFileSize) throw new InvalidDataException("回放文件超过 512 MB 安全限制。");

        // 原始帧查看与 JSON 导出都需要载荷。只保留这一份数据，读完即关闭文件，允许随后归档。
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

            var payload = GC.AllocateUninitializedArray<byte>(payloadLength);
            stream.ReadExactly(payload);
            hash.AppendData(header);
            hash.AppendData(payload);
            counts[cmdId] = counts.GetValueOrDefault(cmdId) + 1;
            frames.Add(new ProtocolFrame
            {
                Index = frames.Count,
                Offset = frameOffset,
                CmdId = cmdId,
                Payload = payload,
                MessageName = protocol.MessageName(cmdId)
            });
            offset += payloadLength;
        }
        return (frames, counts, length, Convert.ToHexString(hash.GetHashAndReset()));
    }
}
