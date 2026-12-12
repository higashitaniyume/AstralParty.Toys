using System.Buffers;
using System.Buffers.Text;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace AstralParty.Toys.Services.Replay;

internal static class ReplayJsonExporter
{
    private static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true
    };

    public static async Task<long> WriteReportAsync(string path, ReplayReport report)
    {
        // 在切换到后台线程前保留快照，窗口切换回放不会使这次导出失效。
        using var lease = report.AcquireFrameLease();
        return await Task.Run(() => WriteAsync(path, stream =>
        {
            WriteReport(stream, report);
            return Task.CompletedTask;
        }, useAsync: false)).ConfigureAwait(false);
    }

    private static void WriteReport(Stream stream, ReplayReport report)
    {
        using var pending = new ReportBuffer();
        pending.Write(Encoding.UTF8.Preamble);
        using var writer = new Utf8JsonWriter(pending, new JsonWriterOptions { Indented = true });
        void Drain(bool force = false)
        {
            if (!force && pending.WrittenCount + writer.BytesPending < 56 * 1024) return;
            writer.Flush();
            stream.Write(pending.WrittenSpan);
            pending.ResetWrittenCount();
        }

        void WriteRows<T>(string name, IEnumerable<T> rows)
        {
            writer.WriteStartArray(name);
            foreach (var row in rows)
            {
                JsonSerializer.Serialize(writer, row, Options);
                Drain();
            }
            writer.WriteEndArray();
        }

        writer.WriteStartObject();
        writer.WriteNumber("schemaVersion", 1);
        writer.WritePropertyName("source");
        JsonSerializer.Serialize(writer, new { report.FileName, report.FileSizeText, report.Sha256 }, Options);
        writer.WritePropertyName("match");
        JsonSerializer.Serialize(writer, new
        {
            report.ReplayId, report.GameVersion, report.RoomId, report.RoomServerId,
            report.MapId, report.MapName, report.MapType, report.Difficulty,
            report.StartTimeText, report.FinishTimeText, report.DurationText,
            report.ResultText, report.WinnerText, report.RoundCount, report.TurnCount,
            report.PlayerDeaths, report.GameProgress, report.GameMaxProgress,
            report.BossName, report.AwardsText
        }, Options);
        WriteRows("players", report.Players);
        WriteRows("performance", report.Performance);
        WriteRows("timeline", report.Events);
        WriteRows("relics", report.Relics);
        WriteRows("shops", report.Shops);
        WriteRows("monsters", report.Monsters);
        WriteRows("monsterTileSteps", report.MonsterTileSteps);
        writer.WritePropertyName("statistics");
        JsonSerializer.Serialize(writer, new { commands = report.CommandStats, actions = report.ActionStats, relicQualities = report.RelicQualityStats }, Options);
        writer.WriteStartArray("frames");
        foreach (var frame in report.Frames)
        {
            writer.WriteStartObject();
            writer.WriteNumber("index", frame.Index);
            writer.WriteNumber("offset", frame.Offset);
            writer.WriteNumber("cmdId", frame.CmdId);
            writer.WriteString("messageName", frame.MessageName);
            writer.WriteNumber("payloadLength", frame.PayloadLength);
            writer.WritePropertyName("payloadBase64");
            WritePayload(frame, writer, pending, stream);
            writer.WriteEndObject();
            Drain();
        }
        writer.WriteEndArray();
        WriteRows("warnings", report.Warnings);
        writer.WriteEndObject();
        Drain(force: true);
    }

    public static Task<long> WriteRelicsAsync(string path, ReplayReport report) => WriteAsync(path, stream => JsonSerializer.SerializeAsync(stream, new
    {
        replayFile = report.FileName,
        totalRelicEvents = report.Relics.Count,
        relics = report.Relics.Select(r => new
        {
            frameIndex = r.FrameIndex,
            round = r.Round,
            playerId = r.PlayerId,
            playerName = r.PlayerName,
            heroName = r.HeroName,
            actionKind = r.Kind,
            level = r.Level,
            relicId = r.RelicId,
            relicName = r.RelicName,
            quality = r.Quality,
            source = r.Source,
            refreshCount = r.RefreshNumber,
            isRefresh = r.IsRefresh,
            refreshText = r.RefreshText,
            optionsText = r.OptionsText
        })
    }, Options));

    private static async Task<long> WriteAsync(string path, Func<Stream, Task> write, bool useAsync = true)
    {
        // 同目录写完、关闭后再替换。序列化失败或磁盘空间不足时，旧报告仍然可用。
        path = Path.GetFullPath(path);
        var temp = Path.Combine(Path.GetDirectoryName(path)!, Path.GetRandomFileName());
        var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None,
            bufferSize: useAsync ? 16384 : 1, useAsync: useAsync);
        try
        {
            long length;
            await using (stream)
            {
                var bom = Encoding.UTF8.GetPreamble();
                if (useAsync) await stream.WriteAsync(bom).ConfigureAwait(false);
                // 完整报告将 BOM 和第一批数据合并写出。
                await write(stream).ConfigureAwait(false);
                // 默认 JSON 编码器将非 ASCII 字符转义，扣掉 BOM 后即为原日志中的字符数。
                length = stream.Position - bom.Length;
            }
            File.Move(temp, path, overwrite: true);
            return length;
        }
        catch
        {
            try { File.Delete(temp); } catch { /* 保留原始异常 */ }
            throw;
        }
    }

    // 一次导出独占一个写缓冲，队列清空后归还。罕见的超长单行允许扩容。
    private sealed class ReportBuffer : IBufferWriter<byte>, IDisposable
    {
        private byte[] _buffer = ArrayPool<byte>.Shared.Rent(64 * 1024);
        public int WrittenCount { get; private set; }
        public ReadOnlySpan<byte> WrittenSpan => _buffer.AsSpan(0, WrittenCount);
        public void ResetWrittenCount() => WrittenCount = 0;

        public void Advance(int count)
        {
            if ((uint)count > (uint)(_buffer.Length - WrittenCount)) throw new ArgumentOutOfRangeException(nameof(count));
            WrittenCount += count;
        }

        public Memory<byte> GetMemory(int sizeHint = 0)
        {
            ArgumentOutOfRangeException.ThrowIfNegative(sizeHint);
            int size = checked(WrittenCount + Math.Max(1, sizeHint));
            if (size > _buffer.Length)
            {
                var larger = ArrayPool<byte>.Shared.Rent(size);
                WrittenSpan.CopyTo(larger);
                ArrayPool<byte>.Shared.Return(_buffer);
                _buffer = larger;
            }
            return _buffer.AsMemory(WrittenCount);
        }

        public Span<byte> GetSpan(int sizeHint = 0) => GetMemory(sizeHint).Span;
        public void Dispose() => ArrayPool<byte>.Shared.Return(_buffer);
    }

    // 每个非末块的大小必须是 3 的倍数，否则 Base64 会在数据中途插入填充。
    private const int ChunkSize = 192 * 1024;

    private static void WritePayload(ProtocolFrame frame, Utf8JsonWriter writer,
        ReportBuffer pending, Stream stream)
    {
        if (frame.PayloadLength <= 4096)
        {
            Span<byte> small = stackalloc byte[Base64.GetMaxEncodedToUtf8Length(frame.PayloadLength)];
            Base64.EncodeToUtf8(frame.ReadPayload(), small, out _, out var count);
            writer.WriteStringValue(small[..count]);
            return;
        }

        // .NET 8 的 Utf8JsonWriter 不能分段写一个字符串。让它写空字符串并提交，
        // 在输出端将分块编码的载荷插入双引号之间，缩进与后续逗号仍由写入器管理。
        writer.WriteStringValue("");
        writer.Flush();
        stream.Write(pending.WrittenSpan[..^1]);
        pending.ResetWrittenCount();

        int inputSize = Math.Min(ChunkSize, frame.PayloadLength);
        int encodedSize = Base64.GetMaxEncodedToUtf8Length(inputSize);
        using var source = MemoryPool<byte>.Shared.Rent(inputSize);
        using var encoded = MemoryPool<byte>.Shared.Rent(encodedSize);
        using var escaped = MemoryPool<byte>.Shared.Rent(2 * encodedSize);
        for (var offset = 0; offset < frame.PayloadLength; offset += ChunkSize)
        {
            var chunk = source.Memory.Span[..Math.Min(ChunkSize, frame.PayloadLength - offset)];
            frame.CopyPayload(offset, chunk);
            if (Base64.EncodeToUtf8(chunk, encoded.Memory.Span, out _, out var count) != OperationStatus.Done)
                throw new JsonException("回放帧 Base64 编码失败。");

            // 沿用原版字符串转义规则（尤其是 '+' → \u002B）。连续 '+' 可能需要多次写出。
            ReadOnlySpan<byte> remaining = encoded.Memory.Span[..count];
            while (!remaining.IsEmpty)
            {
                JavaScriptEncoder.Default.EncodeUtf8(remaining, escaped.Memory.Span, out var used, out var written);
                if (used == 0) throw new JsonException("回放帧 Base64 转义失败。");
                stream.Write(escaped.Memory.Span[..written]);
                remaining = remaining[used..];
            }
        }
        stream.WriteByte((byte)'"');
    }
}
