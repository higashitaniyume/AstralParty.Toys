using AstralParty.Toys.Services;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

/// <summary>
/// 解析管线：合成回放 → 游戏自己的结算解析器 → <see cref="ReplayAnalyzer"/> 报告。
/// 覆盖帧拆分、锚点、回合/轮次统计、玩家摘要、时间线事件与筹码流转。
/// </summary>
public sealed class ReplayAnalysisTests
{
    private const string ReplayId = "1234567890123456";

    private static readonly Lazy<ReplayAnalyzer> SharedAnalyzer = new(TestPaths.CreateAnalyzer);
    private static readonly Lazy<(ReplayAnalyzer Analyzer, ReplayFixtureOptions Options, ReplayReport Report)> DefaultReport = new(() =>
    {
        using var sandbox = new TestSandbox("ap-analysis-shared");
        return ReportFactory.Create(sandbox, new ReplayFixtureOptions
        {
            ReplayId = ReplayId,
            RoundCount = 3
        });
    });

    [Fact]
    public void SyntheticReplay_IsAcceptedByGameSettlementParser()
    {
        var bytes = ReplayFixture.Create();
        var protocol = new GameProtocolContext(Path.Combine(TestPaths.AppDirectory, "Protocol"));

        Assert.True(protocol.TryParseSettlement(bytes, out var finish, out var snapshot),
            "游戏自己的结算解析器读不出合成回放，合成夹具或协议已经变了");
        Assert.NotNull(finish);
        Assert.NotNull(snapshot);
    }

    [Fact]
    public void Analyze_MapsEverySummaryField()
    {
        var (analyzer, options, report) = DefaultReport.Value;

        // 帧结构与协议分布
        Assert.Equal(1 + options.RoundCount * 3 + options.RoundCount + 1 + 7, report.FrameCount);   // +7 = 商店进店/回执帧（3 回合共 3+2+2）
        Assert.Equal(1003, report.Frames[0].CmdId);
        Assert.Equal(1016, report.Frames[^1].CmdId);
        Assert.Equal(9, report.CommandTypeCount);
        Assert.Equal(64, report.Sha256.Length);
        Assert.Equal(ReplayId, report.FileName);
        Assert.NotEqual("—", report.FileSizeText);

        // 对局信息
        Assert.Equal(options.RoundCount, report.RoundCount);
        Assert.Equal(options.RoundCount - 1, report.TurnCount);
        Assert.Equal(options.MapId, report.MapId);
        Assert.Equal(analyzer.Config.Map(options.MapId), report.MapName);
        Assert.NotEqual("未知地图", report.MapName);
        Assert.Equal(options.MapType, report.MapType);
        Assert.Equal(options.Difficulty, report.Difficulty);
        Assert.Equal(options.PlayerDeaths, report.PlayerDeaths);
        Assert.Equal(options.GameProgress, report.GameProgress);
        Assert.Equal(options.GameMaxProgress, report.GameMaxProgress);
        Assert.Equal(options.RoomId, report.RoomId);
        Assert.Equal(options.RoomServerId, report.RoomServerId);
        Assert.NotEqual("—", report.StartTimeText);
        Assert.NotEqual("—", report.FinishTimeText);
        Assert.Equal("01:00:00", report.DurationText);

        // 结算信息
        Assert.Equal(ReplayId, report.ReplayId);
        Assert.Equal(options.GameVersion, report.GameVersion);
        Assert.Equal("胜利", report.ResultText);
        Assert.Contains(options.WinnerId.ToString(), report.WinnerText);
        Assert.Contains("×5", report.AwardsText);
        Assert.Contains(analyzer.Config.Item(options.ItemId), report.AwardsText);
        Assert.Equal(analyzer.Config.Monster(options.MonsterId), report.BossName);
        Assert.NotEqual("—", report.BossName);

        // 玩家摘要
        Assert.Equal(options.PlayerIds.Length, report.Players.Count);
        for (var index = 0; index < options.PlayerIds.Length; index++)
        {
            var player = report.Players[index];
            Assert.Equal(options.PlayerIds[index], player.Id);
            Assert.Equal(options.Nicks[index], player.Nickname);
            Assert.Equal(index, player.Slot);
            Assert.Equal(30 + index, player.AccountLevel);
            Assert.Equal(options.HeroIds[index], player.HeroId);
            Assert.Equal(analyzer.Config.Character(options.HeroIds[index]), player.HeroName);
        }
        Assert.Equal("存活至结算", report.Players[0].FinalStatus);
        Assert.Equal("结算时生命值为 0", report.Players[1].FinalStatus);
        Assert.Equal(20, report.Players[0].MaxHp);
        Assert.Equal(103, report.Players[0].Gold);          // 100 + 0*10 + 末回合 3
        Assert.Equal(5, report.Players[0].Attack);
        Assert.Equal(3, report.Players[0].Defense);
        Assert.Equal(2, report.Players[0].BoughtRelics);    // 0 + 3 - 1
    }

    [Fact]
    public void Analyze_BuildsTimelineEventsAndRelicRecords()
    {
        var (analyzer, options, report) = DefaultReport.Value;

        // 每个回合一个行动快照，最后一个快照不产生「回合开始」事件
        var turns = report.Events.Where(item => item.Type == "回合").ToList();
        Assert.Equal(options.RoundCount - 1, turns.Count);
        Assert.All(turns, item => Assert.Equal("行动回合开始", item.Title));

        // 中间那一回合走的是「请求刷新」分支，不记入筹码选择
        var refresh = Assert.Single(report.Events, item => item.Title == "请求刷新筹码");
        Assert.Equal(2, refresh.Round);
        Assert.Equal("筹码", refresh.Type);

        var kills = report.Events.Where(item => item.Type == "击败").ToList();
        Assert.Equal(options.RoundCount, kills.Count);
        Assert.All(kills, item => Assert.Equal($"击败 {analyzer.Config.Monster(options.MonsterId)}", item.Title));
        Assert.Equal(options.Nicks[0], kills[0].PlayerName);
        Assert.Equal(options.Nicks[1], kills[1].PlayerName);
        Assert.Equal(options.Nicks[2], kills[2].PlayerName);

        var finish = Assert.Single(report.Events, item => item.Type == "结算");
        Assert.Equal("对局结束 · 胜利", finish.Title);
        Assert.Contains(report.WinnerText, finish.Description);

        // 第 1、3 回合各记录一次「选择」，筹码名与品质来自配表
        Assert.Equal(2, report.Relics.Count);
        Assert.All(report.Relics, record => Assert.Equal("选择", record.Kind));
        Assert.Equal(options.RelicIds[0], report.Relics[0].RelicId);
        Assert.Equal(analyzer.Config.Relic(options.RelicIds[0]), report.Relics[0].RelicName);
        Assert.Equal(analyzer.Config.RelicQuality(options.RelicIds[0]), report.Relics[0].Quality);
        Assert.Equal(1, report.Relics[0].Round);
        Assert.Equal(options.RelicIds[2], report.Relics[1].RelicId);
        Assert.Equal(3, report.Relics[1].Round);

        // 选择过的筹码会回填到玩家摘要
        var first = report.Players.Single(player => player.Id == options.PlayerIds[0]);
        Assert.Equal(1, first.SelectedRelicCount);
        Assert.Contains(analyzer.Config.Relic(options.RelicIds[0]), first.SelectedRelicsText);
        var third = report.Players.Single(player => player.Id == options.PlayerIds[2]);
        Assert.Equal(1, third.SelectedRelicCount);

        // 统计条
        Assert.NotEmpty(report.CommandStats);
        Assert.NotEmpty(report.RelicQualityStats);
    }

    [Fact]
    public void Analyze_BuildsPerRoundPerformanceTransfersAndDice()
    {
        var (_, options, report) = DefaultReport.Value;

        Assert.Equal(options.PlayerIds.Length, report.Performance.Count);
        var first = report.Performance.Single(item => item.PlayerId == options.PlayerIds[0]);
        Assert.Equal([0, 1, 3], first.Points.Select(item => item.Round));
        Assert.Equal([0, 1, 1], first.Points.Select(item => item.DamageDelta));
        Assert.Equal([0, 5, 5], first.Points.Select(item => item.TransferDelta));
        Assert.Equal([0, 10, 10], first.Points.Select(item => item.EarnedGoldDelta));
        Assert.Equal(15, first.Points[^1].Transfer);
        Assert.Equal(30, first.Points[^1].EarnedGold);
        Assert.Equal(103, first.Points[^1].CurrentGold);   // 100 + 0*10 + 末回合 3
        Assert.Equal(3, first.Points[^1].Kills);
        Assert.Equal(0, first.Points[^1].Deaths);

        // 中间玩家在末回合阵亡：累计死亡只在最后一段增加。
        var second = report.Performance.Single(item => item.PlayerId == options.PlayerIds[1]);
        Assert.Equal([0, 0, 1], second.Points.Select(item => item.Deaths));
        Assert.Equal(1, second.Points[^1].DeathsDelta);

        // 掷骰按帧顺序归到当前回合；受控移动单独标记。
        var dice = report.Performance.SelectMany(item => item.Dice).ToList();
        Assert.Equal(options.RoundCount, dice.Count);
        Assert.Equal([1, 2, 3], dice.Select(item => item.Round));
        Assert.All(dice, item => Assert.Equal(2, item.Values.Length));
        Assert.Single(dice, item => item.Controlled);
        Assert.Single(first.Dice);
        Assert.Equal(1, first.Dice[0].Round);
    }

    [Fact]
    public void Analyze_BuildsShopTimeline()
    {
        var (analyzer, options, report) = DefaultReport.Value;

        // 三回合每回合一次进店（同候选重复广播被合并为一条）
        Assert.Equal(options.RoundCount, report.Shops.Count);

        // 第 1 回合 PVE 商店，买了第 2 张卡（下标 1），有折扣
        var pve = report.Shops[0];
        Assert.Equal("PVE商店", pve.ShopType);
        Assert.Equal(1, pve.Round);
        Assert.Equal(options.PlayerIds[0], pve.PlayerId);
        Assert.Equal(options.CardIds.Length, pve.Cards.Length);
        Assert.True(pve.HasPurchase);
        Assert.Equal([1], pve.BuyIndices);
        Assert.Contains(analyzer.Config.Card(options.CardIds[1]), pve.BoughtText);
        Assert.Equal(3, pve.Price);
        Assert.Equal(1, pve.Discount);
        Assert.True(pve.IsClosed);

        // 第 2 回合 PVP 商店，未购买直接关闭
        var pvp = report.Shops[1];
        Assert.Equal("PVP商店", pvp.ShopType);
        Assert.Equal(2, pvp.Round);
        Assert.False(pvp.HasPurchase);
        Assert.True(pvp.IsClosed);
        Assert.Contains("未购买", pvp.PurchaseText);

        // 第 3 回合 PVP 商店也合并为一条
        Assert.Equal(3, report.Shops[2].Round);
        Assert.Equal("PVP商店", report.Shops[2].ShopType);

        // 进店事件写进了时间线（每回合一条）
        var enters = report.Events.Where(item => item.Title == "进入PVE商店" || item.Title == "进入PVP商店").ToList();
        Assert.Equal(options.RoundCount, enters.Count);
        Assert.All(enters, item => Assert.Equal("商店", item.Type));
        Assert.Contains(options.CardIds.Select(analyzer.Config.Card).First(), enters[0].Description);
    }

    [Fact]
    public void Analyze_RecordsMonsterTileStepsAndAttributesSameSnapshotSpawns()
    {
        using var sandbox = new TestSandbox("ap-analysis-monster-tile");
        var spawnMonsterId = SharedAnalyzer.Value.Config.MonsterIds.Skip(1).First();
        var (_, options, report) = ReportFactory.Create(sandbox, new ReplayFixtureOptions
        {
            ReplayId = ReplayId,
            RoundCount = 3,
            MonsterTileNode = 0,
            MonsterTileStepRound = 2,
            SpawnMonsterId = spawnMonsterId,
            SpawnMonsterFromRound = 2,
            SpawnMonsterDeathRound = 3
        });

        var step = Assert.Single(report.MonsterTileSteps);
        Assert.Equal(2, step.Round);
        Assert.Equal(0, step.NodeId);
        Assert.Equal(options.PlayerIds[0], step.PlayerId);
        Assert.Equal([spawnMonsterId * 1000L + 1], step.MonsterIds);

        var spawned = Assert.Single(report.Monsters, monster => monster.Id == spawnMonsterId * 1000L + 1);
        Assert.Equal(spawnMonsterId, spawned.HeroId);
        Assert.True(spawned.SpawnedByMonsterTile);
        Assert.Equal(2, spawned.SpawnRound);
        Assert.Equal("defeated", spawned.StatusKey);
        Assert.Equal(options.Nicks[2], spawned.KillerName);
        Assert.Equal(3, spawned.DeathRound);

        // 普通快照里的 BOSS 不应被误归因为刷怪格刷新。
        Assert.Contains(report.Monsters, monster => monster.HeroId == options.MonsterId && !monster.SpawnedByMonsterTile);
    }

    [Fact]
    public void Analyze_DoesNotRecordMonsterTileLandingWithoutMonsterRefresh()
    {
        using var sandbox = new TestSandbox("ap-analysis-monster-tile-no-spawn");
        var (_, _, report) = ReportFactory.Create(sandbox, new ReplayFixtureOptions
        {
            ReplayId = ReplayId,
            RoundCount = 3,
            MonsterTileNode = 0,
            MonsterTileStepRound = 2
        });

        Assert.Empty(report.MonsterTileSteps);
        Assert.DoesNotContain(report.Monsters, monster => monster.SpawnedByMonsterTile);
    }

    [Fact]
    public void Analyze_RejectsCorruptedFiles()
    {
        using var sandbox = new TestSandbox("ap-analysis-corrupt");
        var analyzer = TestPaths.CreateAnalyzer();

        var empty = sandbox.WriteFile(@"empty\empty", []);
        Assert.Throws<InvalidDataException>(() => analyzer.Analyze(empty));

        // 帧头声称 3 字节载荷，实际只剩 1 字节
        var truncated = ReplayFixture.FrameStream([(1016, [1, 2, 3])])[..^2];
        var truncatedPath = sandbox.WriteFile(@"truncated\truncated", truncated);
        Assert.Throws<InvalidDataException>(() => analyzer.Analyze(truncatedPath));

        var random = sandbox.WriteFile(@"random\random", ReplayFixture.CreateUnparseable());
        Assert.Throws<InvalidDataException>(() => analyzer.Analyze(random));

        Assert.Throws<FileNotFoundException>(() => analyzer.Analyze(Path.Combine(sandbox.Root, "missing", "missing")));
    }

    [RealReplayFact]
    public void Analyze_RealReplay_ProducesConsistentReport()
    {
        var path = RealReplay.FindFile()!;
        var analyzer = TestPaths.CreateAnalyzer();

        var report = analyzer.Analyze(path);

        Assert.True(report.FrameCount > 0);
        // 有的录像会在 1003 开局锚点前带若干 1040 属性帧，锚点由解析器按 cmd 定位，这里按同样口径校验
        Assert.Contains(report.Frames, frame => frame.CmdId == 1003);
        Assert.Contains(report.Frames, frame => frame.CmdId == 1016);
        Assert.True(report.RoundCount > 0, $"{path} 解析不出回合数");
        Assert.True(report.TurnCount > 0, $"{path} 解析不出行动轮次");
        Assert.True(report.MapId > 0);
        Assert.NotEqual("未知地图", report.MapName);
        Assert.NotEqual("—", report.GameVersion);
        Assert.NotEmpty(report.Players);
        Assert.Equal(64, report.Sha256.Length);
        // 候选记录（首次/刷新）不带单张 ID，只有「选择」记录一定带
        Assert.All(report.Relics.Where(record => record.Kind == "选择"),
            record => Assert.True(record.RelicId > 0, "筹码「选择」记录缺少 ID"));
        Assert.Contains(report.Shops, shop => shop.Cards.Length > 0 && shop.OptionsText.Length > 0);

        Assert.All(report.MonsterTileSteps, step =>
        {
            Assert.Equal(step.MonsterCount, step.MonsterIds.Count);
            Assert.All(step.MonsterIds, id => Assert.Contains(report.Monsters, monster => monster.Id == id));
        });
        Assert.All(report.Monsters.Where(monster => monster.SpawnedByMonsterTile), monster =>
            Assert.Contains(report.MonsterTileSteps, step => step.MonsterIds.Contains(monster.Id)));
    }

    [RealReplayFact]
    public void Analyze_RealReplay_IsAcceptedByGameSettlementParser()
    {
        var bytes = File.ReadAllBytes(RealReplay.FindFile()!);
        var protocol = new GameProtocolContext(Path.Combine(TestPaths.AppDirectory, "Protocol"));

        Assert.True(protocol.TryParseSettlement(bytes, out var finish, out _), "游戏自己的结算解析器读不出这局回放");
        Assert.NotNull(finish);
    }

    [Fact]
    public void Analyze_WithDifferentLanguages_ProducesLocalizedReports()
    {
        using var sandbox = new TestSandbox("ap-analysis-languages");
        var bytes = ReplayFixture.Create(new ReplayFixtureOptions
        {
            ReplayId = ReplayId,
            RoundCount = 2
        });
        var replayPath = sandbox.WriteFile("replay", bytes);

        // 1. English
        var enAnalyzer = new ReplayAnalyzer(TestPaths.AppDirectory, language: AppLanguage.English);
        var enReport = enAnalyzer.Analyze(replayPath);
        Assert.Equal("Victory", enReport.ResultText);
        Assert.StartsWith("Winner ", enReport.WinnerText);
        Assert.Equal("Survived until settlement", enReport.Players[0].FinalStatus);

        // 2. Japanese
        var jaAnalyzer = new ReplayAnalyzer(TestPaths.AppDirectory, language: AppLanguage.Japanese);
        var jaReport = jaAnalyzer.Analyze(replayPath);
        Assert.Equal("勝利", jaReport.ResultText);
        Assert.StartsWith("勝者 ", jaReport.WinnerText);
        Assert.Equal("決着まで生存", jaReport.Players[0].FinalStatus);

        // 3. Traditional Chinese
        var tcAnalyzer = new ReplayAnalyzer(TestPaths.AppDirectory, language: AppLanguage.TraditionalChinese);
        var tcReport = tcAnalyzer.Analyze(replayPath);
        Assert.Equal("勝利", tcReport.ResultText);
        Assert.StartsWith("獲勝方 ", tcReport.WinnerText);
        Assert.Equal("存活至結算", tcReport.Players[0].FinalStatus);

        // 4. Simplified Chinese (Default)
        var scAnalyzer = new ReplayAnalyzer(TestPaths.AppDirectory, language: AppLanguage.SimplifiedChinese);
        var scReport = scAnalyzer.Analyze(replayPath);
        Assert.Equal("胜利", scReport.ResultText);
        Assert.StartsWith("获胜方 ", scReport.WinnerText);
        Assert.Equal("存活至结算", scReport.Players[0].FinalStatus);
    }

    [Fact]
    public void Analyze_StripsUbbTagsFromPlayerNamesAndFallsBackToIdWhenEmpty()
    {
        using var sandbox = new TestSandbox("ap-replay-ubb");
        var options = new ReplayFixtureOptions
        {
            Nicks = ["[b][color=#9B5CFF]炫彩玩家[/color][/b]", "[GG]保留方括号", "[color=#9B5CFF", "四号"]
        };
        var replayPath = sandbox.WriteFile("ubb.replay", ReplayFixture.Create(options));

        var report = new ReplayAnalyzer(TestPaths.AppDirectory).Analyze(replayPath);

        Assert.Equal(["炫彩玩家", "[GG]保留方括号", options.PlayerIds[2].ToString(), "四号"],
            report.Players.Select(p => p.Nickname));
        Assert.DoesNotContain(report.Events, e => e.PlayerName.Contains("[color=", StringComparison.Ordinal));
        Assert.DoesNotContain(report.Events, e => e.Description.Contains("[color=", StringComparison.Ordinal));
    }

    [Fact]
    public void Analyze_RecordsBattleEventDiceAndFannyEventSelection()
    {
        using var sandbox = new TestSandbox("ap-analysis-dice-and-fanny");
        var (_, options, report) = ReportFactory.Create(sandbox, new ReplayFixtureOptions
        {
            ReplayId = ReplayId,
            RoundCount = 2,
            IncludeBattleAndEventDice = true,
            IncludeFannySkillSelection = true
        });

        var firstPerf = report.Performance.Single(p => p.PlayerId == options.PlayerIds[0]);
        Assert.Contains(firstPerf.Dice, d => d.Kind == "move");
        Assert.Contains(firstPerf.Dice, d => d.Kind == "battle_attack" && d.Values.SequenceEqual([6]));
        Assert.Contains(firstPerf.Dice, d => d.Kind == "battle_defense" && d.Values.SequenceEqual([4]));
        Assert.Contains(firstPerf.Dice, d => d.Kind == "event" && d.Values.SequenceEqual([5]));
        Assert.DoesNotContain(firstPerf.Dice, d => d.Kind == "event" && d.Values.SequenceEqual([3]));

        var skillEvent = Assert.Single(report.Events, e => e.EventSelection is not null);
        Assert.Equal("技能", skillEvent.Type);
        Assert.Equal(options.PlayerIds[0], skillEvent.PlayerId);
        Assert.NotNull(skillEvent.EventSelection);
        Assert.Equal(30008, skillEvent.EventSelection!.SelectedId);
        Assert.Equal(2, skillEvent.EventSelection.Options.Length);
        Assert.Equal(30008, skillEvent.EventSelection.Options[0].Id);
        Assert.True(skillEvent.EventSelection.Options[0].Selected);
        Assert.Equal(30206, skillEvent.EventSelection.Options[1].Id);
        Assert.False(skillEvent.EventSelection.Options[1].Selected);
        Assert.False(string.IsNullOrWhiteSpace(skillEvent.EventSelection.Options[0].Name));
        Assert.False(string.IsNullOrWhiteSpace(skillEvent.EventSelection.Options[0].Description));
    }
}
