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
    public void Analyze_CountsPlayerDeathsFromDieEvents_WhenSnapshotCounterIsEmpty()
    {
        using var sandbox = new TestSandbox("ap-analysis-player-death");
        var (_, options, report) = ReportFactory.Create(sandbox, new ReplayFixtureOptions
        {
            ReplayId = ReplayId,
            RoundCount = 3,
            PlayerDeaths = 0,
            EmitSnapshotSelfDie = false,
            PlayerDeathRound = 2,
            PlayerDeathIndex = 0
        });

        // 真实回放的快照 Cond.SelfDie 恒为 0，阵亡只能从 ReplayDieS2C 事件累计。
        Assert.Equal(1, report.PlayerDeaths);

        var victim = report.Performance.Single(item => item.PlayerId == options.PlayerIds[0]);
        Assert.Equal([0, 0, 1], victim.Points.Select(item => item.Deaths));
        Assert.Equal(1, victim.Points[^1].DeathsDelta);
        Assert.Contains(report.Events, item => item.Type == "阵亡" && item.PlayerId == options.PlayerIds[0]);

        // 其它玩家不应被算上阵亡。
        Assert.All(report.Performance.Where(item => item.PlayerId != options.PlayerIds[0]),
            item => Assert.All(item.Points, point => Assert.Equal(0, point.Deaths)));
    }

    [Fact]
    public void Analyze_PrefersSettlementDeathTotals()
    {
        using var sandbox = new TestSandbox("ap-analysis-settlement-deaths");
        var (_, options, report) = ReportFactory.Create(sandbox, new ReplayFixtureOptions
        {
            ReplayId = ReplayId,
            RoundCount = 3,
            PlayerDeaths = 0,
            EmitSnapshotSelfDie = false,
            SettlementDeaths = [0, 2, 0, 0]
        });

        Assert.Equal(2, report.PlayerDeaths);

        // 结算帧的逐玩家 TotalDie 作为末点下限，事件缺失时曲线也不会归零。
        var victim = report.Performance.Single(item => item.PlayerId == options.PlayerIds[1]);
        Assert.Equal(2, victim.Points[^1].Deaths);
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

        Assert.Equal(
            report.Players.Sum(p => p.TransferGold),
            report.Players.Sum(p => p.ReceivedTransferGold));
        Assert.Contains(report.Players, p => p.EffectiveDamage > 0);
        Assert.All(report.Players, p =>
        {
            Assert.True(p.EffectiveDamage <= p.Damage, $"{p.Nickname} 有效伤害不应超过总伤害");
            Assert.Equal(p.Injured, p.DamageTakenSources.Total);
        });
        Assert.All(report.Performance, perf =>
        {
            Assert.All(perf.Points, pt =>
            {
                Assert.True(pt.Attack >= pt.BaseAttack);
                Assert.True(pt.EffectiveDamage <= pt.Damage);
                Assert.Equal(pt.DamageTaken, pt.DamageTakenSources.Total);
            });
        });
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

    [Fact]
    public void ReplayRelicAtkBonus_MatchesCombatOddsFormulas()
    {
        var eval = ReplayRelicAtkBonus.Evaluate(6, new ReplayRelicAtkBonus.Input(
            HasCoinHammer: true,
            HasFlashlight: true,
            HasKnifeBasic: true,
            HasKnifeSharp: true,
            Gold: 106,
            CureLayers: 7,
            SalaryLayers: 11,
            Hp: 11,
            MaxHp: 11));

        Assert.Equal(6, eval.BaseAttack);
        // 星币锤 round(106*0.3)=32 + 手电筒 floor(11/4)=2 + 初级美工刀 7 + 锋利美工刀 7 = 48
        Assert.Equal(48, eval.BonusAttack);
        Assert.Equal(54, eval.TotalAttack);
        Assert.Equal(4, eval.Items.Count);

        // 星币<=20 且未满血时：星币锤与双美工刀均不触发，仅保留手电筒
        var partial = ReplayRelicAtkBonus.Evaluate(6, new ReplayRelicAtkBonus.Input(
            HasCoinHammer: true,
            HasFlashlight: true,
            HasKnifeBasic: true,
            HasKnifeSharp: true,
            Gold: 20,
            CureLayers: 7,
            SalaryLayers: 11,
            Hp: 10,
            MaxHp: 11));
        Assert.Equal(2, partial.BonusAttack);
        Assert.Equal(8, partial.TotalAttack);
    }

    [Fact]
    public void Analyze_ComputesEffectiveDamageReceivedTransferOwnTurnAttackAndDamageTakenSources()
    {
        using var sandbox = new TestSandbox("ap-analysis-extended-metrics");
        var game = new GameProtocolTypes();
        var config = SharedAnalyzer.Value.Config;
        var mapId = config.MapIds.First();
        var monsterId = config.MonsterIds.First(config.IsBossMonster);
        var itemId = config.ItemIds.First();
        var heroIds = config.CharacterIds.Take(2).ToArray();
        const long p1 = 101L;
        const long p2 = 202L;
        const long monsterEntityId = 9001L;

        object BuildCustomRoom(int round, int p1Atk, int p1Gold, int p1Hp, int p1MaxHp, int p1Cure, int p1Salary, bool withRelics)
        {
            var room = game.New("party.model.Room");
            game.SetNumber(room, "Id", 99001);
            game.SetText(room, "Name", "扩展指标测试");
            game.SetNumber(room, "MapId", mapId);
            game.SetNumber(room, "State", 25);
            game.SetNumber(room, "Round", round);
            game.SetNumber(room, "StartTime", 1_760_000_000);

            foreach (var (id, nick, slot, heroId, atk, gold, hp, maxHp, cure, salary, relics) in new[]
            {
                (p1, "一号", 0, heroIds[0], p1Atk, p1Gold, p1Hp, p1MaxHp, p1Cure, p1Salary, withRelics),
                (p2, "二号", 1, heroIds[1], 2, 10, 10, 10, 0, 0, false)
            })
            {
                var pl = game.New("party.model.Player");
                game.SetNumber(pl, "Id", id);
                game.SetText(pl, "Nick", nick);
                game.SetNumber(pl, "Slot", slot);
                var h = game.New("party.model.Hero");
                game.SetNumber(h, "PlayerId", id);
                game.SetNumber(h, "HeroId", heroId);
                game.SetNumber(h, "Attack", atk);
                game.SetNumber(h, "Defense", 1);
                game.SetNumber(h, "Gold", gold);
                game.SetNumber(h, "Hp", hp);
                game.SetNumber(h, "MaxHp", maxHp);
                game.SetNumber(h, "CureNum", cure);
                game.SetNumber(h, "SalaryNum", salary);
                if (relics)
                {
                    var map = h.GetType().GetProperty("SelectRelics")!.GetValue(h)!;
                    var add = map.GetType().GetMethod("Add", [typeof(int), typeof(bool)])!;
                    add.Invoke(map, [ReplayRelicAtkBonus.CoinHammerId, true]);
                    add.Invoke(map, [ReplayRelicAtkBonus.FlashlightId, true]);
                    add.Invoke(map, [ReplayRelicAtkBonus.KnifeBasicId, true]);
                    add.Invoke(map, [ReplayRelicAtkBonus.KnifeSharpId, true]);
                }
                game.SetMessage(pl, "Hero", h);
                game.Add(room, "Players", pl);
            }

            var mon = game.New("party.model.Player");
            game.SetNumber(mon, "Id", monsterEntityId);
            var mh = game.New("party.model.Hero");
            game.SetNumber(mh, "HeroId", monsterId);
            game.SetNumber(mh, "Hp", 20);
            game.SetNumber(mh, "MaxHp", 20);
            game.SetNumber(mh, "MonsterType", 2);
            game.SetMessage(mon, "Hero", mh);
            game.Add(room, "Monsters", mon);
            return room;
        }

        object BuildHpAttr(long actorId, int causeSource, long causeId, long targetId, int oriHp, int realChangeHp, long killerId)
        {
            var msg = game.New("party.protocol.UpdateHeroAttrS2C");
            game.SetNumber(msg, "PlayerId", actorId);
            var cause = game.New("party.protocol.CauseOrigin");
            game.SetNumber(cause, "S", causeSource);
            game.SetNumber(cause, "Id", causeId);
            game.SetMessage(msg, "Cause", cause);

            var eff = game.New("party.protocol.HeroAttrEffect");
            game.SetNumber(eff, "PlayerId", targetId);
            var hp = game.New("party.protocol.HeroHpChangeS2C");
            game.SetNumber(hp, "PlayerId", targetId);
            game.SetNumber(hp, "OriHp", oriHp);
            game.SetNumber(hp, "ChangeHp", realChangeHp);
            game.SetNumber(hp, "RealChangeHp", realChangeHp);
            game.SetNumber(hp, "Killer", killerId);
            game.SetMessage(eff, "Hp", hp);
            game.Add(msg, "EffectDatas", eff);
            return msg;
        }

        var frames = new List<(int CmdId, byte[] Payload)>();
        var running = game.New("party.protocol.RunningGameS2C");
        game.SetMessage(running, "Room", BuildCustomRoom(1, p1Atk: 3, p1Gold: 10, p1Hp: 10, p1MaxHp: 10, p1Cure: 0, p1Salary: 0, withRelics: false));
        frames.Add((1003, game.Serialize(running)));

        // Round 1: p1 自己行动快照（持星币锤+手电筒+双美工刀，106币、4治愈、8星光、满血）=> 5 + 32 + 2 + 4 + 4 = 47
        var snap1 = game.New("party.protocol.ReplaySnapshotS2C");
        game.SetNumber(snap1, "PlayerId", p1);
        game.SetMessage(snap1, "Room", BuildCustomRoom(1, p1Atk: 5, p1Gold: 106, p1Hp: 10, p1MaxHp: 10, p1Cure: 4, p1Salary: 8, withRelics: true));
        frames.Add((1113, game.Serialize(snap1)));

        // p1 用 30 点伤害打 6 血怪（有效伤害 6）+ p2 援护 -5 打 2 血怪（有效伤害 2 归 p2）
        var battleEnd = game.New("party.protocol.BattleS2C");
        var battle = game.New("party.model.Battle");
        game.SetNumber(battle, "BattleId", 77701);
        game.SetFlag(battle, "IsEnd", true);
        var bAtk = game.New("party.model.BattleRole");
        game.SetNumber(bAtk, "PlayerId", p1);
        var bDef = game.New("party.model.BattleRole");
        game.SetNumber(bDef, "PlayerId", monsterEntityId);
        game.SetNumber(bDef, "ChainAttacker", p2);
        game.SetNumber(bDef, "ChainAttackDamage", -5);
        game.SetMessage(battle, "Attacker", bAtk);
        game.SetMessage(battle, "Defender", bDef);
        game.SetMessage(battleEnd, "Battle", battle);
        frames.Add((1007, game.Serialize(battleEnd)));

        var hitMsg = BuildHpAttr(monsterEntityId, 12 /* Battle */, 77701, monsterEntityId, oriHp: 6, realChangeHp: -30, killerId: p1);
        var chainEff = game.New("party.protocol.HeroAttrEffect");
        game.SetNumber(chainEff, "PlayerId", monsterEntityId);
        var chainHp = game.New("party.protocol.HeroHpChangeS2C");
        game.SetNumber(chainHp, "PlayerId", monsterEntityId);
        game.SetNumber(chainHp, "OriHp", 2);
        game.SetNumber(chainHp, "ChangeHp", -5);
        game.SetNumber(chainHp, "RealChangeHp", -5);
        game.SetNumber(chainHp, "Killer", p1);
        game.SetMessage(chainEff, "Hp", chainHp);
        game.Add(hitMsg, "EffectDatas", chainEff);
        frames.Add((1040, game.Serialize(hitMsg)));

        // p2 通过 ATM 转给 p1 5 星币（ShopBuy = 14）
        var transferMsg = game.New("party.protocol.UpdateHeroAttrS2C");
        game.SetNumber(transferMsg, "PlayerId", p2);
        var tCause = game.New("party.protocol.CauseOrigin");
        game.SetNumber(tCause, "S", 14);
        game.SetMessage(transferMsg, "Cause", tCause);
        var tEff = game.New("party.protocol.HeroAttrEffect");
        game.SetNumber(tEff, "PlayerId", p1);
        var tGold = game.New("party.protocol.HeroGoldChangeS2C");
        game.SetNumber(tGold, "PlayerId", p1);
        game.SetNumber(tGold, "ChangeGold", 5);
        game.SetMessage(tEff, "Gold", tGold);
        game.Add(transferMsg, "EffectDatas", tEff);
        frames.Add((1040, game.Serialize(transferMsg)));

        // p1 在 Round 1 结束前被怪打 3 点（Battle=12），又在 Round 2 吃技能 4 点（Skill=1）和卡牌 2 点（Card=2）
        frames.Add((1040, game.Serialize(BuildHpAttr(p1, 12, 888, p1, 10, -3, monsterEntityId))));

        // Round 1 结束 / Round 2 开始前先抓一个快照，使 Points 产生 Round=1 节点（p1 自己在 Round 1 行动过）
        var snap2P2 = game.New("party.protocol.ReplaySnapshotS2C");
        game.SetNumber(snap2P2, "PlayerId", p2);
        game.SetMessage(snap2P2, "Room", BuildCustomRoom(2, p1Atk: 5, p1Gold: 111, p1Hp: 7, p1MaxHp: 10, p1Cure: 4, p1Salary: 8, withRelics: true));
        frames.Add((1113, game.Serialize(snap2P2)));

        frames.Add((1040, game.Serialize(BuildHpAttr(p1, 1, 107201, p1, 7, -4, monsterEntityId))));
        frames.Add((1040, game.Serialize(BuildHpAttr(p1, 2, 20029, p1, 3, -2, 0))));

        var snap3Final = game.New("party.protocol.ReplaySnapshotS2C");
        game.SetNumber(snap3Final, "PlayerId", p2);
        game.SetMessage(snap3Final, "Room", BuildCustomRoom(3, p1Atk: 5, p1Gold: 111, p1Hp: 1, p1MaxHp: 10, p1Cure: 4, p1Salary: 8, withRelics: true));
        frames.Add((1113, game.Serialize(snap3Final)));

        var finish = game.New("party.protocol.GameFinishS2C");
        game.SetNumber(finish, "RoomId", 99001);
        game.SetNumber(finish, "Winer", p1);
        game.SetNumber(finish, "FinishTime", 1_760_000_900);
        game.SetEntry(finish, "Awards", itemId, 1);
        game.SetText(finish, "ReplayId", "ext-metrics");
        game.SetText(finish, "Version", "0.0.0-test");
        game.SetNumber(finish, "MapType", 1);
        frames.Add((1016, game.Serialize(finish)));

        var path = sandbox.WriteFile("ext", ReplayFixture.FrameStream(frames));
        var report = SharedAnalyzer.Value.Analyze(path);

        var s1 = report.Players.Single(p => p.Id == p1);
        var s2 = report.Players.Single(p => p.Id == p2);
        Assert.Equal(6, s1.EffectiveDamage);
        Assert.Equal(2, s2.EffectiveDamage);
        Assert.Equal(5, s1.ReceivedTransferGold);
        Assert.Equal(3, s1.DamageTakenSources.Battle);
        Assert.Equal(4, s1.DamageTakenSources.Skill);
        Assert.Equal(2, s1.DamageTakenSources.Card);
        Assert.Equal(9, s1.DamageTakenSources.Total);

        var perf1 = report.Performance.Single(p => p.PlayerId == p1);
        var r1Pt = perf1.Points.Single(pt => pt.Round == 1);
        // Round 1 自己行动回合：5 + 32 + 2 + 4 + 4 = 47
        Assert.Equal(47, r1Pt.Attack);
        Assert.Equal(5, r1Pt.BaseAttack);
        Assert.Equal(42, r1Pt.RelicAttackBonus);
        Assert.Equal(6, r1Pt.EffectiveDamageDelta);
        Assert.Equal(5, r1Pt.ReceivedTransferDelta);
        Assert.Equal(3, r1Pt.DamageTakenDeltaSources.Battle);

        var finalPt = perf1.Points[^1];
        Assert.Equal(9, finalPt.DamageTaken);
        Assert.Equal(4, finalPt.DamageTakenSources.Skill);
        Assert.Equal(2, finalPt.DamageTakenSources.Card);

        // Timeline 构建验证：回合边界、子阶段片段、伤害/转账事件及前后状态快照
        Assert.NotEmpty(report.Timeline.Rounds);
        Assert.Contains(report.Timeline.Rounds, r => r.Round == 1);
        Assert.Contains(report.Timeline.Rounds, r => r.Round == 2);
        Assert.Contains(report.Timeline.Spans, s => s.Level == 0 && s.PlayerId == p1);
        Assert.Contains(report.Timeline.Spans, s => s.Level == 1 && s.Category == "battle");
        Assert.Contains(report.Timeline.Events, ev => ev.Category == "damage" && ev.EffectiveDamageDealt == 6);
        Assert.Contains(report.Timeline.Events, ev => ev.Category == "transfer" && ev.PlayerId == p1 && ev.TransferAmount == 5);
        Assert.True(report.Timeline.Snapshots.Count >= 2);
        var p1Snap = report.Timeline.Snapshots[1].Players.Single(p => p.PlayerId == p1);
        Assert.Equal(47, p1Snap.Attack);
        Assert.NotEqual("技能 10801", SharedAnalyzer.Value.Config.Skill(10801));
    }

    [Fact]
    public void Analyze_ResolvesBattleCardUniqueIds_FiltersSharedHpMirror_AndCountsSkillTransferAndPveOutcome()
    {
        using var sandbox = new TestSandbox("ap-analysis-battle-cards-and-summary");
        var game = new GameProtocolTypes();
        var config = SharedAnalyzer.Value.Config;
        var mapId = config.MapIds.First();
        var monsterId = config.MonsterIds.First(config.IsBossMonster);
        var itemId = config.ItemIds.First();
        var heroIds = config.CharacterIds.Take(2).ToArray();
        var cardIds = config.CardIds.Take(2).ToArray();
        const long p1 = 500001L;
        const long p2 = 500002L;
        const long bossId = 99001L;
        const long bossWingId = 99002L;

        object BuildPveRoom(int round, bool includeBoss, int p1KillPve, int p1KillThief)
        {
            var room = game.New("party.model.Room");
            game.SetNumber(room, "Id", 88001);
            game.SetText(room, "Name", "战斗出牌与汇总校验");
            game.SetNumber(room, "MapId", mapId);
            game.SetNumber(room, "MapType", 4); // PVE
            game.SetNumber(room, "State", 25);
            game.SetNumber(room, "Round", round);
            game.SetNumber(room, "StartTime", 1_760_000_000);

            foreach (var (id, nick, slot, heroId, handUid, handCardId) in new[]
            {
                (p1, "攻方玩家", 0, heroIds[0], 1, cardIds[0]),
                (p2, "守方玩家", 1, heroIds[1], 2, cardIds[1])
            })
            {
                var pl = game.New("party.model.Player");
                game.SetNumber(pl, "Id", id);
                game.SetText(pl, "Nick", nick);
                game.SetNumber(pl, "Slot", slot);
                var h = game.New("party.model.Hero");
                game.SetNumber(h, "PlayerId", id);
                game.SetNumber(h, "HeroId", heroId);
                game.SetNumber(h, "TeamId", 10);
                game.SetNumber(h, "Attack", 4);
                game.SetNumber(h, "Defense", 2);
                game.SetNumber(h, "Gold", 20);
                game.SetNumber(h, "Hp", 10);
                game.SetNumber(h, "MaxHp", 10);

                var cardInfo = game.New("party.model.CardInfo");
                game.SetNumber(cardInfo, "UniqueId", handUid);
                game.SetNumber(cardInfo, "CardId", handCardId);
                game.Add(h, "Cards", cardInfo);

                var cond = game.New("party.model.ConditionalInfo");
                if (id == p1)
                {
                    game.SetNumber(cond, "TotalDamage", 10);
                    game.SetNumber(cond, "KillPveMonster", p1KillPve);
                    game.SetNumber(cond, "KillThief", p1KillThief);
                    game.SetNumber(cond, "TransferGold", 3);
                }
                game.SetMessage(h, "Cond", cond);
                game.SetMessage(pl, "Hero", h);
                game.Add(room, "Players", pl);
            }

            if (includeBoss)
            {
                var boss = game.New("party.model.Player");
                game.SetNumber(boss, "Id", bossId);
                var bh = game.New("party.model.Hero");
                game.SetNumber(bh, "HeroId", monsterId);
                game.SetNumber(bh, "Hp", 50);
                game.SetNumber(bh, "MaxHp", 50);
                game.SetNumber(bh, "MonsterType", 12); // PveEliteMonster（模拟《园林中庭》等服务端标为精英但配表为 Boss 的首领）
                var buff = game.New("party.model.Buff");
                game.SetNumber(buff, "UniqueId", 77);
                game.SetNumber(buff, "BuffId", 10141201); // 生命共享
                game.SetMessageEntry(bh, "Buffs", 77, buff);
                game.SetMessage(boss, "Hero", bh);
                game.Add(room, "Monsters", boss);
            }

            return room;
        }

        var frames = new List<(int CmdId, byte[] Payload)>();
        var running = game.New("party.protocol.RunningGameS2C");
        game.SetMessage(running, "Room", BuildPveRoom(1, includeBoss: true, p1KillPve: 0, p1KillThief: 0));
        frames.Add((1003, game.Serialize(running)));

        var snap1 = game.New("party.protocol.ReplaySnapshotS2C");
        game.SetNumber(snap1, "PlayerId", p1);
        game.SetMessage(snap1, "Room", BuildPveRoom(1, includeBoss: true, p1KillPve: 2, p1KillThief: 1));
        frames.Add((1113, game.Serialize(snap1)));

        // 战斗开始：p1 攻 vs p2 守
        var battleStart = game.New("party.protocol.BattleS2C");
        var b0 = game.New("party.model.Battle");
        game.SetNumber(b0, "BattleId", 66001);
        game.SetFlag(b0, "IsEnd", false);
        var b0Atk = game.New("party.model.BattleRole");
        game.SetNumber(b0Atk, "PlayerId", p1);
        game.SetNumber(b0Atk, "InitAtk", 4);
        game.SetNumber(b0Atk, "Atk", 4);
        var b0Def = game.New("party.model.BattleRole");
        game.SetNumber(b0Def, "PlayerId", p2);
        game.SetNumber(b0Def, "InitDef", 2);
        game.SetNumber(b0Def, "Def", 2);
        game.SetMessage(b0, "Attacker", b0Atk);
        game.SetMessage(b0, "Defender", b0Def);
        game.SetMessage(battleStart, "Battle", b0);
        frames.Add((1007, game.Serialize(battleStart)));

        // 5036: 攻方出 UniqueId=1，随后发送 CardId=0 结束出牌；守方出 UniqueId=2，随后发送 CardId=0 结束出牌
        foreach (var (uidPlayer, cardUid, noCard) in new[]
        {
            (p1, 1, false),
            (p1, 0, false),
            (p2, 2, false),
            (p2, 0, false)
        })
        {
            var play = game.New("party.protocol.BattleUseCardS2C");
            game.SetNumber(play, "PlayerId", uidPlayer);
            game.SetNumber(play, "CardId", cardUid);
            game.SetFlag(play, "NoCard", noCard);
            frames.Add((5036, game.Serialize(play)));
        }

        // 战斗结束：Atk=11 (InitAtk 4 + Card 2 + Dice 5)，Def=7 (InitDef 2 + Card 1 + Dice 4)
        var battleEnd = game.New("party.protocol.BattleS2C");
        var b1 = game.New("party.model.Battle");
        game.SetNumber(b1, "BattleId", 66001);
        game.SetFlag(b1, "IsEnd", true);
        var b1Atk = game.New("party.model.BattleRole");
        game.SetNumber(b1Atk, "PlayerId", p1);
        game.SetNumber(b1Atk, "InitAtk", 4);
        game.SetNumber(b1Atk, "Atk", 11);
        game.SetNumber(b1Atk, "Point", 5);
        var atkCombat = game.New("party.model.cardCombat");
        game.SetNumber(atkCombat, "CardId", cardIds[0]);
        game.SetNumber(atkCombat, "CardBonus", 2);
        game.Add(b1Atk, "CardCombatBonus", atkCombat);
        var b1Def = game.New("party.model.BattleRole");
        game.SetNumber(b1Def, "PlayerId", p2);
        game.SetNumber(b1Def, "InitDef", 2);
        game.SetNumber(b1Def, "Def", 7);
        game.SetNumber(b1Def, "Point", 4);
        var defCombat = game.New("party.model.cardCombat");
        game.SetNumber(defCombat, "CardId", cardIds[1]);
        game.SetNumber(defCombat, "CardBonus", 1);
        game.Add(b1Def, "CardCombatBonus", defCombat);
        game.SetMessage(b1, "Attacker", b1Atk);
        game.SetMessage(b1, "Defender", b1Def);
        game.SetMessage(battleEnd, "Battle", b1);
        frames.Add((1007, game.Serialize(battleEnd)));

        // 主体伤害 10（计入有效伤害）+ 生命共享 Buff 77 镜像扣血 10（不得重复计入有效伤害）
        object BuildAttr(long actorId, int causeSource, long causeId, long targetId, int oriHp, int realDelta, long killer)
        {
            var m = game.New("party.protocol.UpdateHeroAttrS2C");
            game.SetNumber(m, "PlayerId", actorId);
            var c = game.New("party.protocol.CauseOrigin");
            game.SetNumber(c, "S", causeSource);
            game.SetNumber(c, "Id", causeId);
            game.SetMessage(m, "Cause", c);
            var e = game.New("party.protocol.HeroAttrEffect");
            game.SetNumber(e, "PlayerId", targetId);
            var hp = game.New("party.protocol.HeroHpChangeS2C");
            game.SetNumber(hp, "PlayerId", targetId);
            game.SetNumber(hp, "OriHp", oriHp);
            game.SetNumber(hp, "ChangeHp", realDelta);
            game.SetNumber(hp, "RealChangeHp", realDelta);
            game.SetNumber(hp, "Killer", killer);
            game.SetMessage(e, "Hp", hp);
            game.Add(m, "EffectDatas", e);
            return m;
        }
        frames.Add((1040, game.Serialize(BuildAttr(p1, 12 /* Battle */, 66001, bossId, 50, -10, p1))));
        frames.Add((1040, game.Serialize(BuildAttr(bossId, 7 /* HeroBuff */, 77, bossWingId, 50, -10, p1))));

        // 远野汉娜技能 30512 给队友 p2 发 +3 星币（计入 ReceivedTransferGold）
        var skillGold = game.New("party.protocol.UpdateHeroAttrS2C");
        game.SetNumber(skillGold, "PlayerId", p1);
        var sc = game.New("party.protocol.CauseOrigin");
        game.SetNumber(sc, "S", 1 /* Skill */);
        game.SetNumber(sc, "Id", 30512);
        game.SetMessage(skillGold, "Cause", sc);
        var se = game.New("party.protocol.HeroAttrEffect");
        game.SetNumber(se, "PlayerId", p2);
        var sg = game.New("party.protocol.HeroGoldChangeS2C");
        game.SetNumber(sg, "PlayerId", p2);
        game.SetNumber(sg, "ChangeGold", 3);
        game.SetMessage(se, "Gold", sg);
        game.Add(skillGold, "EffectDatas", se);
        frames.Add((1040, game.Serialize(skillGold)));

        // 怪物击倒玩家 p2：时间轴必须标为 death，且不增加回合击杀数
        var playerDie = game.New("party.protocol.ReplayDieS2C");
        game.SetNumber(playerDie, "PlayerId", p2);
        game.SetNumber(playerDie, "HeroId", heroIds[1]);
        game.SetNumber(playerDie, "KillerId", bossId);
        frames.Add((1115, game.Serialize(playerDie)));

        // 末局快照不再包含 Boss（模拟一阶段 Boss 阵亡离场）
        var snapFinal = game.New("party.protocol.ReplaySnapshotS2C");
        game.SetNumber(snapFinal, "PlayerId", p2);
        game.SetMessage(snapFinal, "Room", BuildPveRoom(2, includeBoss: false, p1KillPve: 5, p1KillThief: 2));
        frames.Add((1113, game.Serialize(snapFinal)));

        object BuildFinish(long winnerTeam)
        {
            var f = game.New("party.protocol.GameFinishS2C");
            game.SetNumber(f, "RoomId", 88001);
            game.SetNumber(f, "Winer", winnerTeam);
            game.SetNumber(f, "FinishTime", 1_760_000_600);
            game.SetEntry(f, "Awards", itemId, 1);
            game.SetText(f, "ReplayId", "battle-card-test");
            game.SetText(f, "Version", "0.0.0-test");
            game.SetNumber(f, "MapType", 4);
            return f;
        }

        // 情况 A：PVE 通关（Winer = 10）
        var winFrames = new List<(int, byte[])>(frames) { (1016, game.Serialize(BuildFinish(10))) };
        var winPath = sandbox.WriteFile("pve-win", ReplayFixture.FrameStream(winFrames));
        var winReport = SharedAnalyzer.Value.Analyze(winPath);

        Assert.Equal("胜利", winReport.ResultText);
        Assert.Equal("获胜方 全员通关", winReport.WinnerText);
        Assert.DoesNotContain("10", winReport.WinnerText);
        Assert.Equal(config.Monster(monsterId), winReport.BossName);

        var p1Summary = winReport.Players.Single(p => p.Id == p1);
        var p2Summary = winReport.Players.Single(p => p.Id == p2);
        Assert.Equal(7, p1Summary.Kills); // 5 PVE + 2 Thief
        Assert.Equal(10, p1Summary.EffectiveDamage); // 生命共享镜像 10 不重复计入
        Assert.True(p1Summary.EffectiveDamage <= p1Summary.Damage);
        Assert.Equal(3, p2Summary.ReceivedTransferGold);
        Assert.Equal(1, p2Summary.Deaths);

        var atkCardName = config.Card(cardIds[0]);
        var defCardName = config.Card(cardIds[1]);
        var cardEvents = winReport.Timeline.Events.Where(ev => ev.CmdId == 5036).ToList();
        Assert.Equal(4, cardEvents.Count);
        Assert.Contains(cardEvents, ev => !ev.IsRoutine && ev.PlayerId == p1 && ev.CardId == cardIds[0] && ev.Title.Contains($"《{atkCardName}》"));
        Assert.Contains(cardEvents, ev => !ev.IsRoutine && ev.PlayerId == p2 && ev.CardId == cardIds[1] && ev.Title.Contains($"《{defCardName}》"));
        Assert.DoesNotContain(cardEvents, ev => ev.Title.Contains("卡牌 1") || ev.Title.Contains("卡牌 2") || ev.Title.Contains("《》"));
        Assert.Equal(2, cardEvents.Count(ev => ev.IsRoutine && ev.Title == "确认战斗出牌"));

        var battleEndEv = Assert.Single(winReport.Timeline.Events, ev => ev.Title == "战斗结算完成");
        Assert.Contains("＝11", battleEndEv.Detail);
        Assert.Contains("＝7", battleEndEv.Detail);

        var deathEv = Assert.Single(winReport.Timeline.Events, ev => ev.CmdId == 1115 && ev.PlayerId == p2);
        Assert.Equal("death", deathEv.Category);
        Assert.Equal(0, winReport.Timeline.Rounds.Sum(r => r.KillCount));

        // 情况 B：PVE 失败（Winer = 0）
        var loseFrames = new List<(int, byte[])>(frames) { (1016, game.Serialize(BuildFinish(0))) };
        var losePath = sandbox.WriteFile("pve-lose", ReplayFixture.FrameStream(loseFrames));
        var loseReport = SharedAnalyzer.Value.Analyze(losePath);
        Assert.Equal("失败", loseReport.ResultText);
        Assert.Equal("未能通关", loseReport.WinnerText);
    }

    [Fact]
    public void Analyze_SumsHeroAdditionAttrsForPanelAttackAndPreservesTurnStartSnapshot()
    {
        using var sandbox = new TestSandbox("ap-analysis-addition-attrs");
        var game = new GameProtocolTypes();
        var config = SharedAnalyzer.Value.Config;
        var mapId = config.MapIds.First();
        var itemId = config.ItemIds.First();
        var heroIds = config.CharacterIds.Take(2).ToArray();
        const long p1 = 101L;
        const long p2 = 202L;

        object BuildRoom(int round, int p1BaseAtk, (long key, int atk, int def)[] p1Adds, int p1Gold, bool p1Hammer)
        {
            var room = game.New("party.model.Room");
            game.SetNumber(room, "Id", 99100);
            game.SetText(room, "Name", "AdditionAttrs测试");
            game.SetNumber(room, "MapId", mapId);
            game.SetNumber(room, "State", 25);
            game.SetNumber(room, "Round", round);
            game.SetNumber(room, "StartTime", 1_760_000_000);

            foreach (var (id, nick, slot, heroId, atk, def, adds, gold, hammer) in new[]
            {
                (p1, "清梦", 0, heroIds[0], p1BaseAtk, 1, p1Adds, p1Gold, p1Hammer),
                (p2, "队友", 1, heroIds[1], 1, 2, new (long, int, int)[] { (9001L, -5, -10) }, 10, false)
            })
            {
                var pl = game.New("party.model.Player");
                game.SetNumber(pl, "Id", id);
                game.SetText(pl, "Nick", nick);
                game.SetNumber(pl, "Slot", slot);
                var h = game.New("party.model.Hero");
                game.SetNumber(h, "PlayerId", id);
                game.SetNumber(h, "HeroId", heroId);
                game.SetNumber(h, "Attack", atk);
                game.SetNumber(h, "Defense", def);
                game.SetNumber(h, "Gold", gold);
                game.SetNumber(h, "Hp", 12);
                game.SetNumber(h, "MaxHp", 12);

                var addMap = h.GetType().GetProperty("AdditionAttrs")!.GetValue(h)!;
                foreach (var (k, addAtk, addDef) in adds)
                {
                    var attr = game.New("party.model.AdditionAttribute");
                    game.SetNumber(attr, "Attack", addAtk);
                    game.SetNumber(attr, "Defense", addDef);
                    addMap.GetType().GetMethod("Add", [typeof(long), attr.GetType()])!.Invoke(addMap, [k, attr]);
                }

                if (hammer)
                {
                    var relicMap = h.GetType().GetProperty("SelectRelics")!.GetValue(h)!;
                    var addRelic = relicMap.GetType().GetMethod("Add", [typeof(int), typeof(bool)])!;
                    addRelic.Invoke(relicMap, [ReplayRelicAtkBonus.CoinHammerId, true]);
                }

                game.SetMessage(pl, "Hero", h);
                game.Add(room, "Players", pl);
            }
            return room;
        }

        var frames = new List<(int CmdId, byte[] Payload)>();
        var running = game.New("party.protocol.RunningGameS2C");
        game.SetMessage(running, "Room", BuildRoom(0, p1BaseAtk: 1, [], p1Gold: 6, p1Hammer: false));
        frames.Add((1003, game.Serialize(running)));

        // Round 1 p1 回合开始快照：基础 4 + AdditionAttrs(2 + 2 + 2 + 5 = 11) => 面板 15
        var snap1Start = game.New("party.protocol.ReplaySnapshotS2C");
        game.SetNumber(snap1Start, "PlayerId", p1);
        game.SetMessage(snap1Start, "Room", BuildRoom(1, p1BaseAtk: 4,
            [(1L, 2, 0), (2L, 2, 2), (3L, 2, 0), (4L, 5, 0)], p1Gold: 30, p1Hammer: true));
        frames.Add((1113, game.Serialize(snap1Start)));

        // Round 1 终局追加快照（同 actor=p1、同 Round=1，但出手花掉星币且增益减少）：
        // 攻击成长曲线的 R1 节点必须保留“行动回合开始”的 15+9=24，而不是被终局快照覆盖成 13+0=13。
        var snap1Final = game.New("party.protocol.ReplaySnapshotS2C");
        game.SetNumber(snap1Final, "PlayerId", p1);
        game.SetMessage(snap1Final, "Room", BuildRoom(1, p1BaseAtk: 4,
            [(1L, 9, 1)], p1Gold: 10, p1Hammer: true));
        frames.Add((1113, game.Serialize(snap1Final)));

        var finish = game.New("party.protocol.GameFinishS2C");
        game.SetNumber(finish, "RoomId", 99100);
        game.SetNumber(finish, "Winer", 10);
        game.SetNumber(finish, "FinishTime", 1_760_000_500);
        game.SetEntry(finish, "Awards", itemId, 1);
        game.SetText(finish, "ReplayId", "addition-attrs");
        game.SetText(finish, "Version", "0.0.0-test");
        game.SetNumber(finish, "MapType", 4);
        frames.Add((1016, game.Serialize(finish)));

        var path = sandbox.WriteFile("addition-attrs", ReplayFixture.FrameStream(frames));
        var report = SharedAnalyzer.Value.Analyze(path);

        // 结算摘要与时间轴快照都反映面板值（含 AdditionAttrs，下限 0）
        var s1 = report.Players.Single(p => p.Id == p1);
        var s2 = report.Players.Single(p => p.Id == p2);
        Assert.Equal(13, s1.Attack);  // 4 + 9
        Assert.Equal(2, s1.Defense);  // 1 + 1
        Assert.Equal(0, s2.Attack);   // max(0, 1 - 5)
        Assert.Equal(0, s2.Defense);  // max(0, 2 - 10)

        var perf1 = report.Performance.Single(p => p.PlayerId == p1);
        var r1 = perf1.Points.Single(pt => pt.Round == 1);
        Assert.Equal(15, r1.BaseAttack);        // 回合开始面板 4 + 11
        Assert.Equal(9, r1.RelicAttackBonus);   // 星币锤 30 * 30% = 9
        Assert.Equal(24, r1.Attack);            // 15 + 9（未被终局快照覆盖）

        var snapStartPlayer = report.Timeline.Snapshots[1].Players.Single(p => p.PlayerId == p1);
        Assert.Equal(15, snapStartPlayer.BaseAttack);
        Assert.Equal(24, snapStartPlayer.Attack);
        Assert.Equal(3, snapStartPlayer.Defense); // 1 + 2
    }
}
