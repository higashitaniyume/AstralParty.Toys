using System.Text.Json;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class ReplayRoutingTests
{
    [Theory]
    [InlineData(3, 2, 2)]
    [InlineData(12, 1, 2)]
    public void ArchiveOldest_PreservesSlotLimitAndOriginalOrder(int games, int count, int archived)
    {
        using var sandbox = new TestSandbox("ap-archive-slots");
        var service = new ReplayLibraryService(TestPaths.AppDirectory,
            sandbox.EnsureDirectory("game"), sandbox.EnsureDirectory("profile"));
        service.EnsureLibrary();
        var ids = Enumerable.Range(1, games).Select(i => i.ToString("D32")).ToArray();
        var options = ReplayFixture.Resolve(new ReplayFixtureOptions());
        for (int i = 0; i < ids.Length; i++)
        {
            var id = ids[i];
            var bytes = ReplayFixture.Build(options with { ReplayId = id, FinishTime = options.FinishTime + i });
            sandbox.WriteFile($"game/{id}/{id}", bytes);
        }
        var result = service.ArchiveOldest(count);
        Assert.Equal(archived, result.Applied);
        foreach (var id in ids.Take(archived))
        {
            Assert.True(File.Exists(service.LibraryFile(id)));
            Assert.False(File.Exists(sandbox.Combine("game", id, id)));
        }
        foreach (var id in ids.Skip(archived))
            Assert.True(File.Exists(sandbox.Combine("game", id, id)));
    }

    [Fact]
    public async Task AnalysisSession_SerializesConcurrentLanguageChangesAndRecoversAfterFailure()
    {
        using var sandbox = new TestSandbox("ap-analysis-session");
        var path = sandbox.WriteFile("test", ReplayFixture.Create());
        int created = 0;
        var session = new ReplayAnalysisSession(language =>
        {
            Interlocked.Increment(ref created);
            return new ReplayAnalyzer(TestPaths.AppDirectory, TestPaths.AssetsDirectory, [], language: language);
        });
        await session.ReloadLanguageAsync(AppLanguage.SimplifiedChinese);
        Assert.Equal(0, created);
        var first = session.AnalyzeAsync(path, AppLanguage.SimplifiedChinese);
        var reload = session.ReloadLanguageAsync(AppLanguage.English);
        var second = session.AnalyzeAsync(path, AppLanguage.English);
        await Task.WhenAll(first, reload, second);
        var cn = await first;
        var en = await second;
        Assert.Equal(cn.Sha256, en.Sha256);
        // 部分角色没有本地化名字，按上游多语言用例核对结算与玩家状态。
        Assert.Equal("胜利", cn.ResultText);
        Assert.Equal("Victory", en.ResultText);
        Assert.Equal("存活至结算", cn.Players[0].FinalStatus);
        Assert.Equal("Survived until settlement", en.Players[0].FinalStatus);
        Assert.Equal(cn.FrameCount, en.FrameCount);
        await Assert.ThrowsAsync<FileNotFoundException>(() => session.AnalyzeAsync(sandbox.Combine("missing"), AppLanguage.English));
        var again = await session.AnalyzeAsync(path, AppLanguage.SimplifiedChinese);
        Assert.Equal(cn.ResultText, again.ResultText);
        Assert.Equal(cn.Players[0].FinalStatus, again.Players[0].FinalStatus);
        Assert.Equal(1, created);
        Assert.Equal(await session.FormatFrameAsync(cn.Frames[0]), await session.FormatFrameAsync(again.Frames[0]));
    }

    [Fact]
    public void ClientReport_EncodesOnlyMetadataAndRetainsFirstMonsterNameAndOrder()
    {
        var report = new ReplayReport { FrameCount = 1, MapImagePath = "map" };
        report.Frames.Add(new ProtocolFrame { Index = 0, CmdId = 1003, Payload = [1, 2, 3] });
        report.Monsters.Add(new MonsterRecord { Id = 3, MonsterName = "甲" });
        report.Monsters.Add(new MonsterRecord { Id = 3, MonsterName = "乙" });
        report.Monsters.Add(new MonsterRecord { Id = 4, MonsterName = "丙" });
        report.MonsterTileSteps.Add(new MonsterTileStep { MonsterIds = { 4, 99, 3, 3 } });
        var message = new ReplayClientReport(path => "asset/" + path).Build(report);
        var json = JsonSerializer.SerializeToElement(message, new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase });
        Assert.Equal("asset/map", json.GetProperty("match").GetProperty("mapImage").GetString());
        var frame = json.GetProperty("frames")[0];
        Assert.Equal(3, frame.GetProperty("payloadLength").GetInt32());
        Assert.Equal(new[] { "index", "offset", "offsetText", "cmdId", "messageName", "payloadLength" },
            frame.EnumerateObject().Select(p => p.Name));
        Assert.Equal(new[] { "丙", "甲", "甲" },
            json.GetProperty("monsterTileSteps")[0].GetProperty("monsterNames").EnumerateArray().Select(x => x.GetString()));
    }
}
