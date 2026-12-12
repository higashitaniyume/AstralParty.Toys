using System.Text;
using System.Text.Json;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class ReplayJsonExporterTests
{
    private static readonly JsonSerializerOptions LegacyOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        WriteIndented = true
    };

    [Fact]
    public async Task Report_MatchesOriginalBytesAcrossBufferBoundaries()
    {
        using var sandbox = new TestSandbox(nameof(ReplayJsonExporterTests));
        var (_, _, report) = ReportFactory.Create(sandbox);
        var path = sandbox.WriteFile("report.json", "旧报告");
        report.Warnings.Add("测试 \"+\" <&>\n🎲");
        // 覆盖空载荷、Base64 填充、'+' 与 '/' 以及超过序列化缓冲区的单帧。
        foreach (var length in new[] { 0, 1, 2, 3, 64 * 1024 + 1 })
        {
            var payload = new byte[length];
            new Random(42).NextBytes(payload);
            if (length > 0) payload[0] = 0xfb;
            if (length > 1) payload[1] = 0xff;
            report.Frames.Add(new ProtocolFrame { Index = report.Frames.Count, CmdId = 65535, Payload = payload });
        }

        // 保存原版投影作为对照，直接逐字节检查字段顺序、缩进、转义和 BOM。
        var expected = JsonSerializer.Serialize(new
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
                payloadBase64 = Convert.ToBase64String(frame.Payload)
            }),
            warnings = report.Warnings
        }, LegacyOptions);

        var lengthWritten = await ReplayJsonExporter.WriteReportAsync(path, report);

        Assert.Equal((long)expected.Length, lengthWritten);
        Assert.Equal(WithBom(expected), File.ReadAllBytes(path));
    }

    [Fact]
    public async Task Relics_MatchOriginalBytes()
    {
        using var sandbox = new TestSandbox(nameof(ReplayJsonExporterTests));
        var path = sandbox.Combine("relics.json");
        var report = new ReplayReport { FileName = "测试 + 回放" };
        var record = new RelicRecord
        {
            FrameIndex = 7, Round = 3, PlayerId = 42, PlayerName = "测试", HeroName = "角色",
            Kind = "刷新", Level = 2, RelicId = 101, RelicName = "筹码", Quality = "普通",
            Source = "商店", RefreshNumber = 1, IsRefresh = true, OptionsText = "甲 / 乙"
        };
        report.Relics.Add(record);
        var expected = JsonSerializer.Serialize(new
        {
            replayFile = report.FileName,
            totalRelicEvents = 1,
            relics = new[]
            {
                new
                {
                    record.FrameIndex, record.Round, record.PlayerId, record.PlayerName, record.HeroName,
                    actionKind = record.Kind, record.Level, record.RelicId, record.RelicName, record.Quality,
                    record.Source, refreshCount = record.RefreshNumber, record.IsRefresh, record.RefreshText, record.OptionsText
                }
            }
        }, LegacyOptions);

        await ReplayJsonExporter.WriteRelicsAsync(path, report);

        Assert.Equal(WithBom(expected), File.ReadAllBytes(path));
    }

    [Fact]
    public async Task Report_SerializationFailureKeepsExistingFileAndCleansUp()
    {
        using var sandbox = new TestSandbox(nameof(ReplayJsonExporterTests));
        var path = sandbox.WriteFile("report.json", "旧报告");
        var report = new ReplayReport { MapName = new string('x', 64 * 1024) };
        report.CommandStats.Add(new StatItem { Percent = double.NaN });

        await Assert.ThrowsAnyAsync<ArgumentException>(() => ReplayJsonExporter.WriteReportAsync(path, report));

        Assert.Equal("旧报告", File.ReadAllText(path));
        Assert.Equal(path, Assert.Single(Directory.GetFiles(sandbox.Root)));
    }

    private static byte[] WithBom(string json) => [.. Encoding.UTF8.GetPreamble(), .. Encoding.UTF8.GetBytes(json)];
}
