using System;
using System.Collections.Generic;
using System.Linq;

namespace AstralParty.Toys.Services.Replay;

public sealed partial class ReplayAnalyzer
{
    /// <summary>
    /// 结算帧里的逐玩家阵亡次数。新版回放放在 <c>NewAchieve</c>（map&lt;playerId, PlayerFinishAchieve&gt;），
    /// 旧版回放可能放在 <c>Achieve</c>（Type = TotalDie 的扁平记录）。
    /// 快照里的 <c>Cond.SelfDie</c> 在真实回放中基本恒为 0，不能作为死亡数据来源。
    /// </summary>
    private readonly record struct SettlementDeaths(bool HasData, int Total, IReadOnlyDictionary<long, int> ByPlayer);

    private readonly record struct SettlementPlayerStats(
        int TotalDamage,
        int TotalInjured,
        int KillCount,
        int TreatmentScore,
        int MovePoint,
        int PveTransferGold,
        int TotalDie,
        bool FinalKillBoss,
        int[] Relics);

    private const int FinishAchieveTypeTotalDie = 4;
    private const int SharedHpBuffLion = 10131102;
    private const int SharedHpBuffPlatform = 10141201;
    private const int SkillHannahTransfer = 30512;

    private static SettlementDeaths ReadSettlementDeaths(object? finish)
    {
        var byPlayer = new Dictionary<long, int>();
        var hasData = false;

        foreach (var entry in ReflectionValue.Items(ReflectionValue.Get(finish, "NewAchieve")))
        {
            var playerId = ReflectionValue.Long(entry, "Key");
            if (playerId <= 0) continue;
            hasData = true;
            byPlayer[playerId] = ReflectionValue.Int(ReflectionValue.Get(entry, "Value"), "TotalDie");
        }

        if (!hasData)
        {
            foreach (var entry in ReflectionValue.Items(ReflectionValue.Get(finish, "Achieve")))
            {
                if (ReflectionValue.Int(entry, "Type") != FinishAchieveTypeTotalDie) continue;
                var playerId = ReflectionValue.Long(entry, "PlayerId");
                if (playerId <= 0) continue;
                hasData = true;
                byPlayer[playerId] = byPlayer.GetValueOrDefault(playerId) + ReflectionValue.Int(entry, "Value");
            }
        }

        return new SettlementDeaths(hasData, byPlayer.Values.Sum(), byPlayer);
    }

    private static IReadOnlyDictionary<long, SettlementPlayerStats> ReadSettlementPlayerStats(object? finish)
    {
        var result = new Dictionary<long, SettlementPlayerStats>();
        foreach (var entry in ReflectionValue.Items(ReflectionValue.Get(finish, "NewAchieve")))
        {
            var playerId = ReflectionValue.Long(entry, "Key");
            if (playerId <= 0) continue;
            var value = ReflectionValue.Get(entry, "Value");
            if (value is null) continue;
            var relics = ReflectionValue.Items(ReflectionValue.Get(value, "Relics"))
                .Select(Convert.ToInt32)
                .Where(id => id > 0)
                .ToArray();
            result[playerId] = new SettlementPlayerStats(
                TotalDamage: ReflectionValue.Int(value, "TotalDamage"),
                TotalInjured: ReflectionValue.Int(value, "TotalInjured"),
                KillCount: ReflectionValue.Int(value, "KillCount"),
                TreatmentScore: ReflectionValue.Int(value, "TreatmentScore"),
                MovePoint: ReflectionValue.Int(value, "MovePoint"),
                PveTransferGold: ReflectionValue.Int(value, "PveTransferGold"),
                TotalDie: ReflectionValue.Int(value, "TotalDie"),
                FinalKillBoss: ReflectionValue.Bool(value, "FinalKillBoss"),
                Relics: relics);
        }
        return result;
    }

    private static int ReadCondKills(object? cond)
    {
        if (cond is null) return 0;
        var total = ReflectionValue.Int(cond, "KillCount");
        var parts = ReflectionValue.Int(cond, "KillPveMonster")
                  + ReflectionValue.Int(cond, "KillThief")
                  + ReflectionValue.Int(cond, "KillPvpMonster");
        return Math.Max(total, parts);
    }

    private static int ReadCondDeaths(object? cond)
        => cond is null ? 0 : Math.Max(ReflectionValue.Int(cond, "TotalDie"), ReflectionValue.Int(cond, "SelfDie"));

    private void FillMatchSummary(ReplayReport report, object initialRoom, object? finalRoom, object? finish,
        List<(ProtocolFrame Frame, object Value)> snapshots, SettlementDeaths settlementDeaths,
        IReadOnlyList<PlayerSummary> players)
    {
        report.RoomId = ReflectionValue.Long(initialRoom, "Id");
        report.RoomServerId = ReflectionValue.Int(initialRoom, "RoomServerId");
        report.MapId = ReflectionValue.Int(initialRoom, "MapId");
        report.MapName = _config.Map(report.MapId);
        report.MapImagePath = _assets.Map(report.MapId, _config.MapAssets(report.MapId));
        report.MapType = ReflectionValue.Int(initialRoom, "MapType");
        report.Difficulty = ReflectionValue.Int(initialRoom, "Difficulty");
        var roomDeaths = ReflectionValue.Int(finalRoom, "PlayerTotalDie");
        report.PlayerDeaths = settlementDeaths.HasData
            ? Math.Max(roomDeaths, settlementDeaths.Total)
            : roomDeaths;
        report.GameProgress = ReflectionValue.Int(finalRoom, "GameProgress");
        report.GameMaxProgress = ReflectionValue.Int(finalRoom, "GameMaxProgress");
        report.RoundCount = snapshots.Select(x => ReflectionValue.Int(ReflectionValue.Get(x.Value, "Room"), "Round")).DefaultIfEmpty(0).Max();
        report.TurnCount = Math.Max(0, snapshots.Count - 1);

        var start = ReflectionValue.Long(initialRoom, "StartTime");
        var end = ReflectionValue.Long(finish, "FinishTime");
        report.StartTimeText = FormatUnixTime(start);
        report.FinishTimeText = FormatUnixTime(end);
        if (start > 0 && end >= start) report.DurationText = TimeSpan.FromSeconds(end - start).ToString(@"hh\:mm\:ss");

        report.ReplayId = ReflectionValue.Text(finish, "ReplayId") is { Length: > 0 } replayId ? replayId : report.FileName;
        report.GameVersion = ReflectionValue.Text(finish, "Version") is { Length: > 0 } version ? version : "—";
        (report.ResultText, report.WinnerText) = ResolveMatchOutcome(initialRoom, finalRoom, finish, players);

        var awards = ReflectionValue.Items(ReflectionValue.Get(finish, "Awards"))
            .Select(x => (Id: ReflectionValue.Int(x, "Key"), Count: ReflectionValue.Int(x, "Value")))
            .Where(x => x.Count != 0)
            .Select(x => $"{_config.Item(x.Id)} ×{x.Count}")
            .ToList();
        report.AwardsText = awards.Count > 0 ? string.Join(" · ", awards) : LocalizeAwards("");
    }

    private (string ResultText, string WinnerText) ResolveMatchOutcome(
        object initialRoom,
        object? finalRoom,
        object? finish,
        IReadOnlyList<PlayerSummary> players)
    {
        if (finish is null)
            return (LocalizeResult(0), LocalizeWinner(0));

        var winner = ReflectionValue.Long(finish, "Winer");
        if (winner > 0)
        {
            var directPlayer = players.FirstOrDefault(p => p.Id == winner);
            if (directPlayer is not null)
            {
                var label = directPlayer.Nickname == directPlayer.Id.ToString()
                    ? directPlayer.Id.ToString()
                    : $"{directPlayer.Nickname} ({directPlayer.Id})";
                return (LocalizeVictory(), LocalizeWinnerLabel(label));
            }
        }

        var mapType = ReflectionValue.Int(initialRoom, "MapType");
        if (mapType == 0) mapType = ReflectionValue.Int(finish, "MapType");
        var mapTypeText = ReflectionValue.Text(initialRoom, "MapType");
        if (string.IsNullOrEmpty(mapTypeText)) mapTypeText = ReflectionValue.Text(finish, "MapType");

        var isPve = mapType is 4 or 5 or 6 or 8 or 12 or 13 or 14
                    || mapTypeText.Contains("Pve", StringComparison.OrdinalIgnoreCase)
                    || mapTypeText.Contains("Trial", StringComparison.OrdinalIgnoreCase);

        if (isPve)
        {
            return winner > 0
                ? (LocalizeVictory(), LocalizePveClearWinner())
                : (LocalizeDefeat(), LocalizePveDefeatWinner());
        }

        var playerTeams = new Dictionary<long, long>();
        foreach (var room in new[] { initialRoom, finalRoom })
        {
            foreach (var p in ReflectionValue.Items(ReflectionValue.Get(room, "Players")))
            {
                var pid = ReflectionValue.Long(p, "Id");
                var teamId = ReflectionValue.Long(ReflectionValue.Get(p, "Hero"), "TeamId");
                if (pid > 0 && teamId > 0) playerTeams[pid] = teamId;
            }
        }

        var rankOneIds = new HashSet<long>(
            ReflectionValue.Items(ReflectionValue.Get(finish, "Rank"))
                .Where(entry => ReflectionValue.Int(entry, "Value") == 1)
                .Select(entry => ReflectionValue.Long(entry, "Key"))
                .Where(id => id > 0));

        List<PlayerSummary> winPlayers = [];
        if (winner > 0)
        {
            winPlayers = players.Where(p => playerTeams.GetValueOrDefault(p.Id) == winner).ToList();
        }
        if (winPlayers.Count == 0 && rankOneIds.Count > 0)
        {
            winPlayers = players.Where(p => rankOneIds.Contains(p.Id)).ToList();
        }

        if (winPlayers.Count > 0)
        {
            var names = string.Join(" · ", winPlayers.Select(p => p.Nickname));
            return (LocalizeVictory(), LocalizeWinnerLabel(names));
        }

        return (LocalizeResult(winner), LocalizeWinner(winner));
    }

    private List<PlayerSummary> FillPlayers(
        ReplayReport report,
        object initialRoom,
        object? finalRoom,
        IReadOnlyDictionary<long, SettlementPlayerStats> settlementStats)
    {
        var finalPlayers = ReflectionValue.Items(ReflectionValue.Get(finalRoom, "Players"))
            .ToDictionary(x => ReflectionValue.Long(x, "Id"));
        var players = new List<PlayerSummary>();
        foreach (var player in ReflectionValue.Items(ReflectionValue.Get(initialRoom, "Players")))
        {
            var id = ReflectionValue.Long(player, "Id");
            var initialHero = ReflectionValue.Get(player, "Hero");
            var heroId = ReflectionValue.Int(initialHero, "HeroId");
            finalPlayers.TryGetValue(id, out var finalPlayer);
            var finalHero = ReflectionValue.Get(finalPlayer, "Hero");
            var cond = ReflectionValue.Get(finalHero, "Cond");
            var finalIsBot = ReflectionValue.Bool(finalPlayer, "IsBot");
            var hp = ReflectionValue.Int(finalHero, "Hp");
            var maxHp = ReflectionValue.Int(finalHero, "MaxHp");

            var cleanNick = Services.Common.NickSanitizer.Clean(ReflectionValue.Text(player, "Nick"));

            var summary = new PlayerSummary
            {
                Id = id,
                Nickname = cleanNick.Length > 0 ? cleanNick : id.ToString(),
                Slot = ReflectionValue.Int(player, "Slot"),
                AccountLevel = ReflectionValue.Int(player, "Level"),
                HeroId = heroId,
                HeroName = _config.Character(heroId),
                AvatarPath = _assets.Character(heroId, _config.CharacterAssets(heroId)),
                FinalStatus = LocalizeFinalStatus(finalHero is null, finalIsBot, hp),
                Hp = hp,
                MaxHp = maxHp,
                Gold = ReflectionValue.Int(finalHero, "Gold"),
                Attack = ReadHeroPanelAttack(finalHero),
                Defense = ReadHeroPanelDefense(finalHero),
                Damage = ReflectionValue.Int(cond, "TotalDamage"),
                Injured = ReflectionValue.Int(cond, "TotalInjured"),
                Kills = ReadCondKills(cond),
                Deaths = ReadCondDeaths(cond),
                Healing = ReflectionValue.Int(cond, "TreatmentScore"),
                MovePoints = ReflectionValue.Int(cond, "MovePoint"),
                UsedCards = ReflectionValue.Int(cond, "UseCard"),
                UsedSkills = ReflectionValue.Int(cond, "UseSkill"),
                TransferGold = ReflectionValue.Int(cond, "TransferGold"),
                BoughtRelics = ReflectionValue.Int(finalHero, "BuyRelicNum"),
                FinalBossKill = ReflectionValue.Bool(cond, "FinalKillBoss")
            };

            if (settlementStats.TryGetValue(id, out var s))
            {
                summary.Damage = Math.Max(summary.Damage, s.TotalDamage);
                summary.Injured = Math.Max(summary.Injured, s.TotalInjured);
                summary.Kills = Math.Max(summary.Kills, s.KillCount);
                summary.Deaths = Math.Max(summary.Deaths, s.TotalDie);
                summary.Healing = Math.Max(summary.Healing, s.TreatmentScore);
                summary.MovePoints = Math.Max(summary.MovePoints, s.MovePoint);
                summary.TransferGold = Math.Max(summary.TransferGold, s.PveTransferGold);
                summary.FinalBossKill = summary.FinalBossKill || s.FinalKillBoss;
            }

            report.Players.Add(summary);
            players.Add(summary);
        }
        return players;
    }

    private static void PopulatePerformancePoints(
        List<PlayerSummary> players,
        object initialRoom,
        List<(ProtocolFrame Frame, object Value)> snapshots,
        ReplayFrameMetricsAccumulator frameMetrics,
        Dictionary<long, PlayerPerformance> performanceByPlayer,
        IReadOnlyDictionary<long, List<int>> playerDeathRounds,
        IReadOnlyDictionary<long, int> settlementDeathsByPlayer)
    {
        var initialPlayers = ReflectionValue.Items(ReflectionValue.Get(initialRoom, "Players"))
            .ToDictionary(x => ReflectionValue.Long(x, "Id"));
        var histories = players.ToDictionary(p => p.Id, _ => new PlayerRoundHistory());
        var lastSnapshotFrame = snapshots.Count > 0 ? snapshots[^1].Frame.Index : -1;
        // 逐快照读一次玩家列表，避免每个玩家都重新遍历其余玩家。重复 ID 沿用首次出现的记录。
        foreach (var (frame, value) in snapshots)
        {
            var room = ReflectionValue.Get(value, "Room");
            var actorId = ReflectionValue.Long(value, "PlayerId");
            var roomRound = ReflectionValue.Int(room, "Round");
            foreach (var snapshotPlayer in ReflectionValue.Items(ReflectionValue.Get(room, "Players")))
            {
                var id = ReflectionValue.Long(snapshotPlayer, "Id");
                if (!histories.TryGetValue(id, out var history) || history.LastFrame == frame.Index) continue;
                history.LastFrame = frame.Index;
                var hero = ReflectionValue.Get(snapshotPlayer, "Hero");
                if (hero is not null) history.Record(hero, roomRound, id == actorId, frame.Index == lastSnapshotFrame);
            }
        }

        foreach (var player in players)
        {
            initialPlayers.TryGetValue(player.Id, out var baseline);
            var initialHero = ReflectionValue.Get(baseline, "Hero");
            var initialCond = ReflectionValue.Get(initialHero, "Cond");
            var history = histories[player.Id];
            var rounds = history.Totals;
            int damage = ReflectionValue.Int(initialCond, "TotalDamage");
            int transfer = ReflectionValue.Int(initialCond, "TransferGold");
            int cards = ReflectionValue.Int(initialCond, "UseCard");
            int earnedGold = ReflectionValue.Int(initialCond, "Gold");
            int currentGold = ReflectionValue.Int(initialHero, "Gold");
            int deaths = ReadCondDeaths(initialCond);
            int kills = ReadCondKills(initialCond);

            int effectiveDamageTotal = 0;
            int receivedTransferTotal = 0;
            int takenBattle = 0, takenSkill = 0, takenCard = 0, takenLandEvent = 0, takenOther = 0;

            // 真实回放的快照几乎不携带 Cond.SelfDie（恒为 0），玩家阵亡要从 ReplayDieS2C 事件按回合累计；
            // 结算帧里的逐玩家 TotalDie 作为末点下限，防止事件缺失时整条曲线归零。
            var deathRounds = playerDeathRounds.GetValueOrDefault(player.Id);
            var settlementDeaths = settlementDeathsByPlayer.GetValueOrDefault(player.Id);

            var roundKeys = rounds.Keys.ToList();
            var points = performanceByPlayer[player.Id].Points;
            points.EnsureCapacity(roundKeys.Count);
            deathRounds?.Sort();
            var eventDeaths = 0;
            var metrics = frameMetrics.GroupByBoundary(player.Id, roundKeys);

            for (var i = 0; i < roundKeys.Count; i++)
            {
                var round = roundKeys[i];
                var totals = rounds[round];
                var isLastPoint = i == roundKeys.Count - 1;

                int effectiveDelta = 0;
                int receivedDelta = 0;
                int deltaBattle = 0, deltaSkill = 0, deltaCard = 0, deltaLandEvent = 0, deltaOther = 0;

                if (round > 0)
                {
                    (effectiveDelta, receivedDelta, deltaBattle, deltaSkill, deltaCard, deltaLandEvent, deltaOther) =
                        metrics[i];
                }

                effectiveDamageTotal += effectiveDelta;
                receivedTransferTotal += receivedDelta;
                takenBattle += deltaBattle;
                takenSkill += deltaSkill;
                takenCard += deltaCard;
                takenLandEvent += deltaLandEvent;
                takenOther += deltaOther;

                var attackHero = round == 0
                    ? initialHero
                    : (history.OwnTurnHeroes.GetValueOrDefault(round)
                       ?? history.RoundStartHeroes.GetValueOrDefault(round)
                       ?? history.BoundaryHeroes.GetValueOrDefault(round));
                var attackEval = EvaluateHeroAttack(attackHero);

                while (deathRounds is not null && eventDeaths < deathRounds.Count &&
                       (isLastPoint || deathRounds[eventDeaths] <= round))
                    eventDeaths++;
                var pointDeaths = Math.Max(totals.Deaths, eventDeaths);
                if (isLastPoint) pointDeaths = Math.Max(pointDeaths, settlementDeaths);
                var pointKills = isLastPoint ? Math.Max(totals.Kills, player.Kills) : totals.Kills;
                var pointDamage = isLastPoint ? Math.Max(totals.Damage, player.Damage) : totals.Damage;
                var pointTransfer = isLastPoint ? Math.Max(totals.Transfer, player.TransferGold) : totals.Transfer;

                var deltaSources = new DamageSourceBreakdown
                {
                    Battle = deltaBattle,
                    Skill = deltaSkill,
                    Card = deltaCard,
                    LandEvent = deltaLandEvent,
                    Other = deltaOther
                };
                var totalSources = new DamageSourceBreakdown
                {
                    Battle = takenBattle,
                    Skill = takenSkill,
                    Card = takenCard,
                    LandEvent = takenLandEvent,
                    Other = takenOther
                };

                points.Add(new PerformancePoint
                {
                    Round = round,
                    Damage = pointDamage,
                    EffectiveDamage = effectiveDamageTotal,
                    Transfer = pointTransfer,
                    ReceivedTransfer = receivedTransferTotal,
                    Cards = totals.Cards,
                    EarnedGold = totals.EarnedGold,
                    CurrentGold = totals.CurrentGold,
                    Attack = attackEval.TotalAttack,
                    BaseAttack = attackEval.BaseAttack,
                    RelicAttackBonus = attackEval.BonusAttack,
                    AttackBonusItems = attackEval.Items
                        .Select(item => new AttackBonusDetail
                        {
                            RelicId = item.RelicId,
                            Name = item.Name,
                            Value = item.Value
                        })
                        .ToArray(),
                    DamageTaken = totalSources.Total,
                    DamageTakenSources = totalSources,
                    Deaths = pointDeaths,
                    Kills = pointKills,
                    DamageDelta = pointDamage - damage,
                    EffectiveDamageDelta = effectiveDelta,
                    TransferDelta = pointTransfer - transfer,
                    ReceivedTransferDelta = receivedDelta,
                    CardsDelta = totals.Cards - cards,
                    EarnedGoldDelta = totals.EarnedGold - earnedGold,
                    CurrentGoldDelta = totals.CurrentGold - currentGold,
                    DamageTakenDelta = deltaSources.Total,
                    DamageTakenDeltaSources = deltaSources,
                    DeathsDelta = pointDeaths - deaths,
                    KillsDelta = pointKills - kills
                });
                damage = pointDamage;
                transfer = pointTransfer;
                cards = totals.Cards;
                earnedGold = totals.EarnedGold;
                currentGold = totals.CurrentGold;
                deaths = pointDeaths;
                kills = pointKills;
            }

            // 结算汇总字段同步回 PlayerSummary；若无分帧数据，总计保持 0（不虚构）
            var (allEff, allRecv, sumBattle, sumSkill, sumCard, sumLandEvent, sumOther) =
                frameMetrics.SumAll(player.Id);
            player.EffectiveDamage = allEff;
            player.ReceivedTransferGold = allRecv;
            player.Deaths = Math.Max(player.Deaths, deaths);
            player.DamageTakenSources = new DamageSourceBreakdown
            {
                Battle = sumBattle,
                Skill = sumSkill,
                Card = sumCard,
                LandEvent = sumLandEvent,
                Other = sumOther
            };
        }
    }

    /// <summary>
    /// 与游戏客户端 <c>Core.Unit.BattleProperty.UpdateBattleData</c> 同口径：
    /// 面板攻击力 = max(0, Hero.Attack + Σ Hero.AdditionAttrs[*].Attack)。
    /// Hero.Attack 仅记录基础/永久攻击，技能、Buff、筹码提供的常规攻击加成均存在 AdditionAttrs 中。
    /// </summary>
    private static int ReadHeroPanelAttack(object? hero)
    {
        if (hero is null) return 0;
        var total = ReflectionValue.Int(hero, "Attack");
        foreach (var entry in ReflectionValue.Items(ReflectionValue.Get(hero, "AdditionAttrs")))
        {
            total += ReflectionValue.Int(ReflectionValue.Get(entry, "Value"), "Attack");
        }
        return Math.Max(0, total);
    }

    /// <summary>
    /// 与游戏客户端 <c>Core.Unit.BattleProperty.UpdateBattleData</c> 同口径：
    /// 面板防御力 = max(0, Hero.Defense + Σ Hero.AdditionAttrs[*].Defense)。
    /// </summary>
    private static int ReadHeroPanelDefense(object? hero)
    {
        if (hero is null) return 0;
        var total = ReflectionValue.Int(hero, "Defense");
        foreach (var entry in ReflectionValue.Items(ReflectionValue.Get(hero, "AdditionAttrs")))
        {
            total += ReflectionValue.Int(ReflectionValue.Get(entry, "Value"), "Defense");
        }
        return Math.Max(0, total);
    }

    private static ReplayRelicAtkBonus.Evaluation EvaluateHeroAttack(object? hero)
    {
        if (hero is null)
            return new ReplayRelicAtkBonus.Evaluation(0, 0, 0, []);

        var baseAttack = ReadHeroPanelAttack(hero);
        bool hasHammer = false, hasFlashlight = false, hasKnifeBasic = false, hasKnifeSharp = false;
        foreach (var entry in ReflectionValue.Items(ReflectionValue.Get(hero, "SelectRelics")))
        {
            if (!ReflectionValue.Bool(entry, "Value")) continue;
            switch (ReflectionValue.Int(entry, "Key"))
            {
                case ReplayRelicAtkBonus.CoinHammerId: hasHammer = true; break;
                case ReplayRelicAtkBonus.FlashlightId: hasFlashlight = true; break;
                case ReplayRelicAtkBonus.KnifeBasicId: hasKnifeBasic = true; break;
                case ReplayRelicAtkBonus.KnifeSharpId: hasKnifeSharp = true; break;
            }
        }

        var input = new ReplayRelicAtkBonus.Input(
            HasCoinHammer: hasHammer,
            HasFlashlight: hasFlashlight,
            HasKnifeBasic: hasKnifeBasic,
            HasKnifeSharp: hasKnifeSharp,
            Gold: ReflectionValue.Int(hero, "Gold"),
            CureLayers: ReflectionValue.Int(hero, "CureNum"),
            SalaryLayers: ReflectionValue.Int(hero, "SalaryNum"),
            Hp: ReflectionValue.Int(hero, "Hp"),
            MaxHp: ReflectionValue.Int(hero, "MaxHp"));

        return ReplayRelicAtkBonus.Evaluate(baseAttack, input);
    }

    private readonly record struct PerformanceTotals(int Damage, int Transfer, int Cards, int EarnedGold,
        int CurrentGold, int Deaths, int Kills);

    private sealed class PlayerRoundHistory
    {
        public int LastFrame = -1;
        public readonly SortedDictionary<int, PerformanceTotals> Totals = [];
        public readonly Dictionary<int, object> BoundaryHeroes = [];
        public readonly Dictionary<int, object> RoundStartHeroes = [];
        public readonly Dictionary<int, object> OwnTurnHeroes = [];

        public void Record(object hero, int roomRound, bool ownTurn, bool final)
        {
            if (roomRound >= 1)
            {
                RoundStartHeroes.TryAdd(roomRound, hero);
                if (ownTurn) OwnTurnHeroes.TryAdd(roomRound, hero);
            }
            // 边界快照归到刚结束的回合，末个快照覆盖当前回合。
            int round = Math.Max(0, roomRound - (final ? 0 : 1));
            if (!final && Totals.ContainsKey(round)) return;
            var cond = ReflectionValue.Get(hero, "Cond");
            Totals[round] = new PerformanceTotals(
                ReflectionValue.Int(cond, "TotalDamage"),
                ReflectionValue.Int(cond, "TransferGold"),
                ReflectionValue.Int(cond, "UseCard"),
                ReflectionValue.Int(cond, "Gold"),
                ReflectionValue.Int(hero, "Gold"),
                ReadCondDeaths(cond), ReadCondKills(cond));
            BoundaryHeroes[round] = hero;
        }
    }

    private readonly record struct RoundMetrics(int Effective, int Received, int Battle,
        int Skill, int Card, int LandEvent, int Other);

    private sealed class ReplayFrameMetricsAccumulator
    {
        private sealed class EndedBattleInfo
        {
            public long AttackerId { get; init; }
            public long DefenderId { get; init; }
            public long AttackerChainAttacker { get; init; }
            public int AttackerChainDamage { get; init; }
            public bool AttackerChainConsumed { get; set; }
            public long DefenderChainAttacker { get; init; }
            public int DefenderChainDamage { get; init; }
            public bool DefenderChainConsumed { get; set; }
        }

        private sealed class RoundBucket
        {
            public int EffectiveDamage;
            public int ReceivedTransfer;
            public int TakenBattle;
            public int TakenSkill;
            public int TakenCard;
            public int TakenLandEvent;
            public int TakenOther;
        }

        private readonly HashSet<long> _playerIds;
        private readonly Dictionary<long, EndedBattleInfo> _endedBattles = [];
        private readonly Dictionary<long, Dictionary<int, RoundBucket>> _byPlayerRound = [];
        private readonly Dictionary<long, int> _buffByUniqueId = [];

        public ReplayFrameMetricsAccumulator(IEnumerable<long> playerIds)
        {
            _playerIds = [.. playerIds];
            foreach (var id in _playerIds) _byPlayerRound[id] = [];
        }

        public void SeedRoom(object? room)
        {
            if (room is null) return;
            foreach (var player in ReflectionValue.Items(ReflectionValue.Get(room, "Players")))
                RegisterHeroBuffs(ReflectionValue.Get(player, "Hero"));
            foreach (var monster in ReflectionValue.Items(ReflectionValue.Get(room, "Monsters")))
                RegisterHeroBuffs(ReflectionValue.Get(monster, "Hero"));
        }

        public void RecordMonsterRefresh(object? monsterRefreshMsg)
        {
            if (monsterRefreshMsg is null) return;
            var monster = ReflectionValue.Get(monsterRefreshMsg, "Monster");
            RegisterHeroBuffs(ReflectionValue.Get(monster, "Hero"));
        }

        private void RegisterHeroBuffs(object? hero)
        {
            if (hero is null) return;
            foreach (var entry in ReflectionValue.Items(ReflectionValue.Get(hero, "Buffs")))
            {
                var buffInfo = ReflectionValue.Get(entry, "Value") ?? entry;
                var uid = ReflectionValue.Long(buffInfo, "UniqueId");
                if (uid <= 0) uid = ReflectionValue.Long(entry, "Key");
                var buffId = ReflectionValue.Int(buffInfo, "BuffId");
                if (uid > 0 && buffId > 0) _buffByUniqueId[uid] = buffId;
            }
        }

        private void RegisterBuffChange(object? buffChange)
        {
            if (buffChange is null) return;
            var single = ReflectionValue.Get(buffChange, "Buff");
            if (single is not null)
            {
                var uid = ReflectionValue.Long(single, "UniqueId");
                var buffId = ReflectionValue.Int(single, "BuffId");
                if (uid > 0 && buffId > 0) _buffByUniqueId[uid] = buffId;
            }
            foreach (var item in ReflectionValue.Items(ReflectionValue.Get(buffChange, "Buffs")))
            {
                var uid = ReflectionValue.Long(item, "UniqueId");
                var buffId = ReflectionValue.Int(item, "BuffId");
                if (uid > 0 && buffId > 0) _buffByUniqueId[uid] = buffId;
            }
        }

        private bool IsSharedHpMirror(string causeSource, long causeId)
            => causeSource is "HeroBuff" or "heroBuff"
               && causeId > 0
               && _buffByUniqueId.TryGetValue(causeId, out var buffId)
               && buffId is SharedHpBuffLion or SharedHpBuffPlatform;

        public void RecordBattle(object battleMessage)
        {
            var battle = ReflectionValue.Get(battleMessage, "Battle");
            if (battle is null || !ReflectionValue.Bool(battle, "IsEnd")) return;
            var battleId = ReflectionValue.Long(battle, "BattleId");
            if (battleId == 0) return;

            var atk = ReflectionValue.Get(battle, "Attacker");
            var def = ReflectionValue.Get(battle, "Defender");
            _endedBattles[battleId] = new EndedBattleInfo
            {
                AttackerId = ReflectionValue.Long(atk, "PlayerId"),
                DefenderId = ReflectionValue.Long(def, "PlayerId"),
                AttackerChainAttacker = ReflectionValue.Long(atk, "ChainAttacker"),
                AttackerChainDamage = ReflectionValue.Int(atk, "ChainAttackDamage"),
                DefenderChainAttacker = ReflectionValue.Long(def, "ChainAttacker"),
                DefenderChainDamage = ReflectionValue.Int(def, "ChainAttackDamage")
            };
        }

        public void RecordAttrMessage(int cmdId, object decoded, int round)
        {
            if (cmdId == 1040)
            {
                ProcessUpdateHeroAttr(decoded, round);
                return;
            }

            if (cmdId == 1096)
            {
                foreach (var entry in ReflectionValue.Items(ReflectionValue.Get(decoded, "EffectData")))
                {
                    var moveEffect = ReflectionValue.Get(entry, "Value");
                    foreach (var attrMsg in ReflectionValue.Items(ReflectionValue.Get(moveEffect, "Effects")))
                    {
                        ProcessUpdateHeroAttr(attrMsg, round);
                    }
                }
            }
        }

        // 每个事件桶只归入一个区间 (上一边界, 当前边界]，晚于最后边界的事件并入末点。
        public RoundMetrics[] GroupByBoundary(long playerId, List<int> boundaries)
        {
            var result = new RoundMetrics[boundaries.Count];
            if (boundaries.Count == 0 || !_byPlayerRound.TryGetValue(playerId, out var rounds)) return result;
            foreach (var (round, bucket) in rounds)
            {
                if (round <= 0) continue;
                var index = boundaries.BinarySearch(round);
                if (index < 0) index = Math.Min(~index, boundaries.Count - 1);
                ref var current = ref result[index];
                current = Add(current, bucket);
            }
            return result;
        }

        public RoundMetrics SumAll(long playerId)
        {
            RoundMetrics total = default;
            if (_byPlayerRound.TryGetValue(playerId, out var rounds))
                foreach (var (round, bucket) in rounds)
                    if (round > int.MinValue) total = Add(total, bucket);
            return total;
        }

        private static RoundMetrics Add(
            RoundMetrics a, RoundBucket b)
            => new(a.Effective + b.EffectiveDamage, a.Received + b.ReceivedTransfer,
                a.Battle + b.TakenBattle, a.Skill + b.TakenSkill, a.Card + b.TakenCard,
                a.LandEvent + b.TakenLandEvent, a.Other + b.TakenOther);

        private RoundBucket BucketOf(long playerId, int round)
        {
            if (!_byPlayerRound.TryGetValue(playerId, out var rounds))
                _byPlayerRound[playerId] = rounds = [];
            if (!rounds.TryGetValue(round, out var bucket))
                rounds[round] = bucket = new RoundBucket();
            return bucket;
        }

        private void ProcessUpdateHeroAttr(object msg, int round)
        {
            var actorId = ReflectionValue.Long(msg, "PlayerId");
            var cause = ReflectionValue.Get(msg, "Cause");
            var causeSource = ReflectionValue.Text(cause, "S");
            var causeId = ReflectionValue.Long(cause, "Id");
            var effectDatas = ReflectionValue.Items(ReflectionValue.Get(msg, "EffectDatas")).ToList();

            foreach (var eff in effectDatas)
            {
                var buffChange = ReflectionValue.Get(eff, "Buff");
                if (buffChange is not null) RegisterBuffChange(buffChange);
            }

            var isSharedHpMirror = IsSharedHpMirror(causeSource, causeId);

            foreach (var eff in effectDatas)
            {
                var effPlayerId = ReflectionValue.Long(eff, "PlayerId");

                var gold = ReflectionValue.Get(eff, "Gold");
                if (gold is not null)
                {
                    var changeGold = ReflectionValue.Int(gold, "ChangeGold");
                    var goldTarget = ReflectionValue.Long(gold, "PlayerId");
                    var receiverId = goldTarget != 0 ? goldTarget : effPlayerId;
                    var isShopTransfer = causeSource is "ShopBuy" or "shop_buy";
                    var isSkillTransfer = causeSource is "Skill" or "skill"
                                          && causeId == SkillHannahTransfer
                                          && actorId != 0
                                          && _playerIds.Contains(actorId)
                                          && receiverId != actorId;
                    if ((isShopTransfer || isSkillTransfer) && changeGold > 0 && receiverId != 0 && _playerIds.Contains(receiverId))
                    {
                        BucketOf(receiverId, round).ReceivedTransfer += changeGold;
                    }
                }

                var hp = ReflectionValue.Get(eff, "Hp");
                if (hp is null) continue;
                var realChangeHp = ReflectionValue.Int(hp, "RealChangeHp");
                if (realChangeHp >= 0) continue;

                var hpTarget = ReflectionValue.Long(hp, "PlayerId");
                var targetId = hpTarget != 0 ? hpTarget : effPlayerId;
                var rawDamage = -realChangeHp;
                var oriHp = Math.Max(0, ReflectionValue.Int(hp, "OriHp"));
                var effectiveDmg = Math.Min(rawDamage, oriHp);
                var killerId = ReflectionValue.Long(hp, "Killer");

                if (causeSource == "Battle" && _endedBattles.TryGetValue(causeId, out var battle))
                {
                    if (targetId == battle.DefenderId &&
                        battle.DefenderChainAttacker > 0 &&
                        !battle.DefenderChainConsumed &&
                        realChangeHp == battle.DefenderChainDamage)
                    {
                        killerId = battle.DefenderChainAttacker;
                        battle.DefenderChainConsumed = true;
                    }
                    else if (targetId == battle.AttackerId &&
                             battle.AttackerChainAttacker > 0 &&
                             !battle.AttackerChainConsumed &&
                             realChangeHp == battle.AttackerChainDamage)
                    {
                        killerId = battle.AttackerChainAttacker;
                        battle.AttackerChainConsumed = true;
                    }
                }

                if (!isSharedHpMirror && effectiveDmg > 0 && _playerIds.Contains(killerId) && targetId != killerId)
                {
                    BucketOf(killerId, round).EffectiveDamage += effectiveDmg;
                }

                if (rawDamage > 0 && _playerIds.Contains(targetId))
                {
                    var bucket = BucketOf(targetId, round);
                    switch (ClassifyDamageSource(causeSource, ReflectionValue.Int(hp, "DamageType")))
                    {
                        case "battle": bucket.TakenBattle += rawDamage; break;
                        case "skill": bucket.TakenSkill += rawDamage; break;
                        case "card": bucket.TakenCard += rawDamage; break;
                        case "landEvent": bucket.TakenLandEvent += rawDamage; break;
                        default: bucket.TakenOther += rawDamage; break;
                    }
                }
            }
        }

        private static string ClassifyDamageSource(string causeSource, int damageType) => causeSource switch
        {
            "Battle" => "battle",
            "Skill" => "skill",
            "Card" => "card",
            "Land" or "Event" or "MapEvent" or "Destiny" or "Divination" => "landEvent",
            "HeroBuff" or "LandBuff" or "BombDie" or "Building" or "SelectRelic" => "other",
            _ => damageType switch
            {
                7 => "battle",
                1 => "skill",
                2 => "card",
                3 or 4 or 5 or 6 or 11 => "landEvent",
                _ => "other"
            }
        };
    }
}
