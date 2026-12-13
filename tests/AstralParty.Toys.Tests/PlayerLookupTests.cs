using System.Net;
using System.Net.Http;
using AstralParty.Toys.Services.Game;
using AstralParty.Toys.Services.Replay;
using Xunit;

namespace AstralParty.Toys.Tests;

public sealed class PlayerLookupTests
{
    [Theory]
    [InlineData(0, true, AppLanguage.SimplifiedChinese, "普通")]
    [InlineData(1, true, AppLanguage.SimplifiedChinese, "困难")]
    [InlineData(2, true, AppLanguage.SimplifiedChinese, "噩梦")]
    [InlineData(3, true, AppLanguage.SimplifiedChinese, "疯狂")]
    [InlineData(4, true, AppLanguage.SimplifiedChinese, "极限")]
    [InlineData(4, true, AppLanguage.English, "Extreme")]
    [InlineData(4, false, AppLanguage.SimplifiedChinese, "")]
    public void FormatDifficulty_MatchesGamePveLadderAndOmitsPvp(int diff, bool isPve, string lang, string expected)
    {
        Assert.Equal(expected, ReplayQuickAnalyzer.FormatDifficulty(diff, isPve, lang));
    }

    [Fact]
    public void ExtractSummary_ExtractsTargetDamageEarnedGoldRelicsDifficultyAndOtherPlayers()
    {
        var report = new ReplayReport
        {
            ReplayId = "1234567890123456",
            MapId = 82011,
            MapName = "水乡古镇",
            MapType = 4,
            Difficulty = 4,
            RoundCount = 15,
            DurationText = "00:16:20",
            ResultText = "胜利",
            WinnerText = "PVE 通关",
            BossName = "年兽"
        };
        report.Players.Add(new PlayerSummary
        {
            Id = 1234567,
            Nickname = "目标玩家",
            HeroId = 101,
            HeroName = "帕露南",
            Damage = 210,
            EffectiveDamage = 180,
            Gold = 18,
            Kills = 5,
            Deaths = 1,
            FinalBossKill = true,
            SelectedRelics =
            [
                new RelicDisplay { Id = 50001, Name = "幸运星币袋", Quality = "传说", ImagePath = "relic_1.png" },
                new RelicDisplay { Id = 50002, Name = "重击护腕", Quality = "稀有", ImagePath = "relic_2.png" }
            ]
        });
        report.Players.Add(new PlayerSummary
        {
            Id = 900001,
            Nickname = "队友A",
            HeroId = 102,
            HeroName = "米米",
            Damage = 120,
            EffectiveDamage = 120,
            Gold = 12,
            Kills = 3,
            Deaths = 0
        });
        report.Players.Add(new PlayerSummary
        {
            Id = 900002,
            Nickname = "队友B",
            HeroId = 103,
            HeroName = "恋",
            Damage = 95,
            EffectiveDamage = 95,
            Gold = 9,
            Kills = 2,
            Deaths = 2
        });
        report.Performance.Add(new PlayerPerformance
        {
            PlayerId = 1234567,
            Points = [new PerformancePoint { Round = 1, EarnedGold = 25 }, new PerformancePoint { Round = 15, EarnedGold = 132 }]
        });
        report.Performance.Add(new PlayerPerformance
        {
            PlayerId = 900001,
            Points = [new PerformancePoint { Round = 15, EarnedGold = 94 }]
        });

        var summary = ReplayQuickAnalyzer.ExtractSummary(report, 1234567, fallbackRank: null, AppLanguage.SimplifiedChinese);

        Assert.Equal("win", summary.Outcome);
        Assert.Equal("胜利", summary.OutcomeText);
        Assert.True(summary.IsPve);
        Assert.Equal("极限", summary.DifficultyLabel);
        Assert.Equal("水乡古镇", summary.MapName);
        Assert.NotNull(summary.TargetPlayer);
        Assert.Equal("帕露南", summary.TargetPlayer!.HeroName);
        Assert.Equal(210, summary.TargetPlayer.Damage);
        Assert.Equal(180, summary.TargetPlayer.EffectiveDamage);
        Assert.Equal(132, summary.TargetPlayer.EarnedGold);
        Assert.Equal(18, summary.TargetPlayer.FinalGold);
        Assert.Equal(2, summary.TargetPlayer.Relics.Count);
        Assert.Equal(["幸运星币袋", "重击护腕"], summary.TargetPlayer.Relics.Select(r => r.Name).ToArray());
        Assert.Equal("传说", summary.TargetPlayer.Relics[0].Quality);
        Assert.Equal(2, summary.OtherPlayers.Count);
        Assert.Equal(["米米", "恋"], summary.OtherPlayers.Select(p => p.HeroName).ToArray());
        Assert.Equal(94, summary.OtherPlayers[0].EarnedGold);
        Assert.Equal(9, summary.OtherPlayers[1].EarnedGold);
    }

    [Fact]
    public async Task DownloadAndAnalyzeAsync_FallsBackToSecondaryCdnOn404AndCleansTempFile()
    {
        var seenUrls = new List<string>();
        string? capturedTempPath = null;
        using var handler = new StubHandler(req =>
        {
            var url = req.RequestUri!.AbsoluteUri;
            seenUrls.Add(url);
            if (url.Contains("sereplaycn", StringComparison.OrdinalIgnoreCase))
                return new HttpResponseMessage(HttpStatusCode.NotFound);
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent([1, 2, 3, 4, 5, 6]) };
        });
        using var client = new HttpClient(handler);

        var summary = await ReplayQuickAnalyzer.DownloadAndAnalyzeAsync(
            replayId: "1234567890123456",
            targetPlayerId: 1234567,
            primaryCdn: ReplayCdnEndpoint.CnProd,
            analyzeFile: path =>
            {
                capturedTempPath = path;
                Assert.True(File.Exists(path));
                var r = new ReplayReport { ReplayId = "1234567890123456", MapName = "测试图", MapType = 1, ResultText = "胜利" };
                r.Players.Add(new PlayerSummary { Id = 1234567, HeroName = "恋", Damage = 50, Gold = 30 });
                return r;
            },
            findLocalReplay: _ => null,
            fallbackRank: 2,
            language: AppLanguage.SimplifiedChinese,
            onStage: null,
            ct: CancellationToken.None,
            client: client);

        Assert.Equal(2, seenUrls.Count);
        Assert.Contains("sereplaycn", seenUrls[0]);
        Assert.Contains("sereplayjp", seenUrls[1]);
        Assert.Equal("loss", summary.Outcome);
        Assert.Equal("测试图", summary.MapName);
        Assert.NotNull(capturedTempPath);
        Assert.False(File.Exists(capturedTempPath!));
    }

    private sealed class StubHandler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            => Task.FromResult(respond(request));
    }
}
