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

    private const int FinishAchieveTypeTotalDie = 4;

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

        foreach (var entry in ReflectionValue.Items(ReflectionValue.Get(finish, "Achieve")))
        {
            if (ReflectionValue.Int(entry, "Type") != FinishAchieveTypeTotalDie) continue;
            var playerId = ReflectionValue.Long(entry, "PlayerId");
            if (playerId <= 0) continue;
            hasData = true;
            byPlayer[playerId] = byPlayer.GetValueOrDefault(playerId) + ReflectionValue.Int(entry, "Value");
        }

        return new SettlementDeaths(hasData, byPlayer.Values.Sum(), byPlayer);
    }

    private void FillMatchSummary(ReplayReport report, object initialRoom, object? finalRoom, object? finish,
        List<(ProtocolFrame Frame, object Value)> snapshots, SettlementDeaths settlementDeaths)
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
        var winner = ReflectionValue.Long(finish, "Winer");
        report.WinnerText = LocalizeWinner(winner);
        report.ResultText = LocalizeResult(winner);

        var awards = ReflectionValue.Items(ReflectionValue.Get(finish, "Awards"))
            .Select(x => (Id: ReflectionValue.Int(x, "Key"), Count: ReflectionValue.Int(x, "Value")))
            .Where(x => x.Count != 0)
            .Select(x => $"{_config.Item(x.Id)} ×{x.Count}")
            .ToList();
        report.AwardsText = awards.Count > 0 ? string.Join(" · ", awards) : LocalizeAwards("");
    }

    private List<PlayerSummary> FillPlayers(ReplayReport report, object initialRoom, object? finalRoom)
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
                Attack = ReflectionValue.Int(finalHero, "Attack"),
                Defense = ReflectionValue.Int(finalHero, "Defense"),
                Damage = ReflectionValue.Int(cond, "TotalDamage"),
                Injured = ReflectionValue.Int(cond, "TotalInjured"),
                Kills = ReflectionValue.Int(cond, "KillPveMonster"),
                Healing = ReflectionValue.Int(cond, "TreatmentScore"),
                MovePoints = ReflectionValue.Int(cond, "MovePoint"),
                UsedCards = ReflectionValue.Int(cond, "UseCard"),
                UsedSkills = ReflectionValue.Int(cond, "UseSkill"),
                TransferGold = ReflectionValue.Int(cond, "TransferGold"),
                BoughtRelics = ReflectionValue.Int(finalHero, "BuyRelicNum"),
                FinalBossKill = ReflectionValue.Bool(cond, "FinalKillBoss")
            };
            report.Players.Add(summary);
            players.Add(summary);
        }
        return players;
    }

    private static void PopulatePerformancePoints(
        List<PlayerSummary> players,
        object initialRoom,
        object? finalRoom,
        List<(ProtocolFrame Frame, object Value)> snapshots,
        ReplayFrameMetricsAccumulator frameMetrics,
        Dictionary<long, PlayerPerformance> performanceByPlayer,
        IReadOnlyDictionary<long, List<int>> playerDeathRounds,
        IReadOnlyDictionary<long, int> settlementDeathsByPlayer)
    {
        var initialPlayers = ReflectionValue.Items(ReflectionValue.Get(initialRoom, "Players"))
            .ToDictionary(x => ReflectionValue.Long(x, "Id"));
        var finalPlayers = ReflectionValue.Items(ReflectionValue.Get(finalRoom, "Players"))
            .ToDictionary(x => ReflectionValue.Long(x, "Id"));
        var lastSnapshotFrame = snapshots.Count > 0 ? snapshots[^1].Frame.Index : -1;

        foreach (var player in players)
        {
            initialPlayers.TryGetValue(player.Id, out var baseline);
            var initialHero = ReflectionValue.Get(baseline, "Hero");
            var initialCond = ReflectionValue.Get(initialHero, "Cond");

            // 快照记录的是回合边界上的累计值：回合结束后的快照归到刚结束的回合，
            // 最后一个快照保留当前回合，避免把决胜回合的数字算到下一回合。
            var rounds = new SortedDictionary<int, PerformanceTotals>();
            var boundaryHeroes = new Dictionary<int, object?>();
            var ownTurnHeroes = new Dictionary<int, object?>();

            foreach (var (frame, value) in snapshots)
            {
                var room = ReflectionValue.Get(value, "Room");
                var actorId = ReflectionValue.Long(value, "PlayerId");
                var roomRound = ReflectionValue.Int(room, "Round");
                var snapshotPlayer = ReflectionValue.Items(ReflectionValue.Get(room, "Players"))
                    .FirstOrDefault(x => ReflectionValue.Long(x, "Id") == player.Id);
                var hero = ReflectionValue.Get(snapshotPlayer, "Hero");
                if (hero is null) continue;
                var cond = ReflectionValue.Get(hero, "Cond");

                if (actorId == player.Id && roomRound >= 1)
                {
                    ownTurnHeroes[roomRound] = hero;
                }

                int round = Math.Max(0, roomRound - (frame.Index == lastSnapshotFrame ? 0 : 1));
                if (!rounds.ContainsKey(round) || frame.Index == lastSnapshotFrame)
                {
                    rounds[round] = new PerformanceTotals(
                        ReflectionValue.Int(cond, "TotalDamage"),
                        ReflectionValue.Int(cond, "TransferGold"),
                        ReflectionValue.Int(cond, "UseCard"),
                        ReflectionValue.Int(cond, "Gold"),
                        ReflectionValue.Int(hero, "Gold"),
                        ReflectionValue.Int(cond, "SelfDie"),
                        ReflectionValue.Int(cond, "KillPveMonster"));
                    boundaryHeroes[round] = hero;
                }
            }

            int damage = ReflectionValue.Int(initialCond, "TotalDamage");
            int transfer = ReflectionValue.Int(initialCond, "TransferGold");
            int cards = ReflectionValue.Int(initialCond, "UseCard");
            int earnedGold = ReflectionValue.Int(initialCond, "Gold");
            int currentGold = ReflectionValue.Int(initialHero, "Gold");
            int deaths = ReflectionValue.Int(initialCond, "SelfDie");
            int kills = ReflectionValue.Int(initialCond, "KillPveMonster");

            int effectiveDamageTotal = 0;
            int receivedTransferTotal = 0;
            int takenBattle = 0, takenSkill = 0, takenCard = 0, takenLandEvent = 0, takenOther = 0;

            // 真实回放的快照几乎不携带 Cond.SelfDie（恒为 0），玩家阵亡要从 ReplayDieS2C 事件按回合累计；
            // 结算帧里的逐玩家 TotalDie 作为末点下限，防止事件缺失时整条曲线归零。
            var deathRounds = playerDeathRounds.GetValueOrDefault(player.Id);
            var settlementDeaths = settlementDeathsByPlayer.GetValueOrDefault(player.Id);

            var roundKeys = rounds.Keys.ToList();
            var points = new List<PerformancePoint>(roundKeys.Count);
            var previousRound = 0;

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
                        frameMetrics.SumRange(player.Id, previousRound, isLastPoint ? int.MaxValue : round);
                    previousRound = round;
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
                    : (ownTurnHeroes.GetValueOrDefault(round) ?? boundaryHeroes.GetValueOrDefault(round));
                var attackEval = EvaluateHeroAttack(attackHero);

                var eventDeaths = deathRounds is { Count: > 0 }
                    ? deathRounds.Count(deathRound => deathRound <= round || isLastPoint)
                    : 0;
                var pointDeaths = Math.Max(totals.Deaths, eventDeaths);
                if (isLastPoint) pointDeaths = Math.Max(pointDeaths, settlementDeaths);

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
                    Damage = totals.Damage,
                    EffectiveDamage = effectiveDamageTotal,
                    Transfer = totals.Transfer,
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
                    Kills = totals.Kills,
                    DamageDelta = totals.Damage - damage,
                    EffectiveDamageDelta = effectiveDelta,
                    TransferDelta = totals.Transfer - transfer,
                    ReceivedTransferDelta = receivedDelta,
                    CardsDelta = totals.Cards - cards,
                    EarnedGoldDelta = totals.EarnedGold - earnedGold,
                    CurrentGoldDelta = totals.CurrentGold - currentGold,
                    DamageTakenDelta = deltaSources.Total,
                    DamageTakenDeltaSources = deltaSources,
                    DeathsDelta = pointDeaths - deaths,
                    KillsDelta = totals.Kills - kills
                });
                damage = totals.Damage;
                transfer = totals.Transfer;
                cards = totals.Cards;
                earnedGold = totals.EarnedGold;
                currentGold = totals.CurrentGold;
                deaths = pointDeaths;
                kills = totals.Kills;
            }

            if (performanceByPlayer.TryGetValue(player.Id, out var perf))
            {
                perf.Points.AddRange(points);
            }

            // 结算汇总字段同步回 PlayerSummary；若无分帧数据，总计保持 0（不虚构）
            var (allEff, allRecv, sumBattle, sumSkill, sumCard, sumLandEvent, sumOther) =
                frameMetrics.SumAll(player.Id);
            player.EffectiveDamage = allEff;
            player.ReceivedTransferGold = allRecv;
            player.DamageTakenSources = new DamageSourceBreakdown
            {
                Battle = sumBattle,
                Skill = sumSkill,
                Card = sumCard,
                LandEvent = sumLandEvent,
                Other = sumOther
            };
            _ = finalPlayers;
        }
    }

    private static ReplayRelicAtkBonus.Evaluation EvaluateHeroAttack(object? hero)
    {
        if (hero is null)
            return new ReplayRelicAtkBonus.Evaluation(0, 0, 0, []);

        var baseAttack = ReflectionValue.Int(hero, "Attack");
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

        public ReplayFrameMetricsAccumulator(IEnumerable<long> playerIds)
        {
            _playerIds = [.. playerIds];
            foreach (var id in _playerIds) _byPlayerRound[id] = [];
        }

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

        public (int EffectiveDamage, int ReceivedTransfer, int Battle, int Skill, int Card, int LandEvent, int Other)
            SumRange(long playerId, int exclusiveStartRound, int inclusiveEndRound)
        {
            if (!_byPlayerRound.TryGetValue(playerId, out var rounds))
                return default;
            int eff = 0, recv = 0, b = 0, s = 0, c = 0, l = 0, o = 0;
            foreach (var (round, bucket) in rounds)
            {
                if (round <= exclusiveStartRound || round > inclusiveEndRound) continue;
                eff += bucket.EffectiveDamage;
                recv += bucket.ReceivedTransfer;
                b += bucket.TakenBattle;
                s += bucket.TakenSkill;
                c += bucket.TakenCard;
                l += bucket.TakenLandEvent;
                o += bucket.TakenOther;
            }
            return (eff, recv, b, s, c, l, o);
        }

        public (int EffectiveDamage, int ReceivedTransfer, int Battle, int Skill, int Card, int LandEvent, int Other)
            SumAll(long playerId) => SumRange(playerId, int.MinValue, int.MaxValue);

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

            foreach (var eff in ReflectionValue.Items(ReflectionValue.Get(msg, "EffectDatas")))
            {
                var effPlayerId = ReflectionValue.Long(eff, "PlayerId");

                var gold = ReflectionValue.Get(eff, "Gold");
                if (gold is not null && causeSource == "ShopBuy")
                {
                    var changeGold = ReflectionValue.Int(gold, "ChangeGold");
                    var goldTarget = ReflectionValue.Long(gold, "PlayerId");
                    var receiverId = goldTarget != 0 ? goldTarget : effPlayerId;
                    if (changeGold > 0 && receiverId != 0 && _playerIds.Contains(receiverId))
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

                if (effectiveDmg > 0 && _playerIds.Contains(killerId) && targetId != killerId)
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
