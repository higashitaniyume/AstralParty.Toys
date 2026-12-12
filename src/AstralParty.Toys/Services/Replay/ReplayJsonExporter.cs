using System.Buffers;
using System.Buffers.Text;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace AstralParty.Toys.Services.Replay;

internal static class ReplayJsonExporter
{
    private static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true,
        Converters = { new FramePayloadConverter() }
    };

    public static Task<long> WriteReportAsync(string path, ReplayReport report) => WriteAsync(path, new
    {
        schemaVersion = 1,
        source = new { report.FileName, report.FileSizeText, report.Sha256 },
        match = new
        {
            report.ReplayId, report.GameVersion, report.RoomId, report.RoomServerId,
            report.MapId, report.MapName, report.MapType, report.Difficulty,
            report.StartTimeText, report.FinishTimeText, report.DurationText,
            report.ResultText, report.WinnerText, report.RoundCount, report.TurnCount,
            report.PlayerDeaths, report.GameProgress, report.GameMaxProgress,
            report.BossName, report.AwardsText
        },
        players = report.Players,
        performance = report.Performance,
        timeline = report.Events,
        relics = report.Relics,
        shops = report.Shops,
        monsters = report.Monsters,
        monsterTileSteps = report.MonsterTileSteps,
        statistics = new { commands = report.CommandStats, actions = report.ActionStats, relicQualities = report.RelicQualityStats },
        frames = report.Frames.Select(frame => new
        {
            frame.Index, frame.Offset, frame.CmdId, frame.MessageName, frame.PayloadLength,
            payloadBase64 = new ReadOnlyMemory<byte>(frame.Payload)
        }),
        warnings = report.Warnings
    });

    public static Task<long> WriteRelicsAsync(string path, ReplayReport report) => WriteAsync(path, new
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
    });

    private static async Task<long> WriteAsync<T>(string path, T data)
    {
        // 同目录写完、关闭后再替换。序列化失败或磁盘空间不足时，旧报告仍然可用。
        path = Path.GetFullPath(path);
        var temp = Path.Combine(Path.GetDirectoryName(path)!, Path.GetRandomFileName());
        var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None,
            bufferSize: 16384, useAsync: true);
        try
        {
            long length;
            await using (stream)
            {
                var bom = Encoding.UTF8.GetPreamble();
                await stream.WriteAsync(bom).ConfigureAwait(false);
                await JsonSerializer.SerializeAsync(stream, data, Options).ConfigureAwait(false);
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

    // 默认 Base64 写入器会直接输出 '+'。旧报告使用字符串转义（\u002B），因此逐帧
    // 编码为 UTF-8 后交给同一个 JSON 字符串编码器，不再创建各帧的 UTF-16 字符串。
    private sealed class FramePayloadConverter : JsonConverter<ReadOnlyMemory<byte>>
    {
        public override void Write(Utf8JsonWriter writer, ReadOnlyMemory<byte> value, JsonSerializerOptions options)
        {
            var buffer = ArrayPool<byte>.Shared.Rent(Base64.GetMaxEncodedToUtf8Length(value.Length));
            try
            {
                if (Base64.EncodeToUtf8(value.Span, buffer, out _, out var written) != OperationStatus.Done)
                    throw new JsonException("回放帧 Base64 编码失败。");
                writer.WriteStringValue(buffer.AsSpan(0, written));
            }
            finally
            {
                ArrayPool<byte>.Shared.Return(buffer);
            }
        }

        public override ReadOnlyMemory<byte> Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
            => throw new NotSupportedException();
    }
}
