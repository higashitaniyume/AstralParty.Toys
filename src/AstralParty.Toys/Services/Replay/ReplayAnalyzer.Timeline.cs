using System;
using System.Collections.Generic;
using System.Linq;
using AstralParty.Toys.Services.Common;
using AstralParty.Toys.Services.Game;

namespace AstralParty.Toys.Services.Replay;

public sealed partial class ReplayAnalyzer
{
    /// <summary>
    /// 在单遍帧扫描中同步构建帧级多泳道战局时间轴：
    /// 回合分段（R1/R2…）、行动与子阶段语义跨度（战斗/技能/商店/筹码/移动）、
    /// 全量帧事件点、以及每个行动快照的属性状态用于片段对比。
    /// </summary>
    private sealed class ReplayTimelineBuilder
    {
        private readonly ReplayAnalyzer _owner;
        private readonly ConfigCatalog _config;
        private readonly AssetLocator _assets;
        private readonly GameProtocolContext _protocol;
        private readonly HashSet<long> _playerIds;
        private readonly Dictionary<long, string> _playerNames;
        private readonly Dictionary<long, string> _playerHeroes;
        private readonly Dictionary<long, MonsterMeta> _monsters = [];
        private readonly Dictionary<int, int> _landTypes;
        private readonly Dictionary<(long EntityId, int UniqueId), int> _cardInstances = [];
        private readonly Dictionary<int, int> _cardInstancesAnyOwner = [];
        private readonly Dictionary<(long EntityId, int UniqueId), int> _battleCardFallback = [];
        private readonly Dictionary<long, int> _buffByUniqueId = [];
        private readonly Dictionary<long, int> _playerDeathsSoFar = [];
        private readonly Dictionary<int, TimelineRoundSegment> _roundMap = [];
        private readonly Dictionary<long, (int Level, string Source)> _pendingRelicMeta = [];
        private readonly Dictionary<long, TimelineActionSpan> _activeRelicSpans = [];
        private readonly string _resultText;
        private readonly string _winnerText;

        private int _nextEventId;
        private int _nextSpanSeq;
        private int _currentRound;
        private long _currentTurnPlayerId;
        private long _lastBattleAttackerId;
        private long _lastBattleDefenderId;
        private TimelineActionSpan? _activeTurnSpan;
        private ActiveSubSpan? _activeSubSpan;
        private readonly HashSet<long> _activeBattles = [];
        private readonly Dictionary<long, int> _battleAttackers = [];
        private readonly Dictionary<long, long> _battleInitiators = [];
        private readonly Dictionary<long, long> _battleTargets = [];

        public ReplayTimeline Timeline { get; } = new();

        private sealed record MonsterMeta(int HeroId, string Name, string ImagePath);

        private sealed class ActiveSubSpan
        {
            public TimelineActionSpan Span { get; init; } = null!;
            public bool PendingCloseAftermath { get; set; }
            public int? DamageAccum { get; set; }
            public int EffectiveDamageAccum { get; set; }
            public int DamageTakenAccum { get; set; }
            public int KillsAccum { get; set; }
            public int DeathsAccum { get; set; }
            public int TransferAccum { get; set; }
            public int GoldSpentAccum { get; set; }
            public string? Highlight { get; set; }
        }

        public ReplayTimelineBuilder(
            ReplayAnalyzer owner,
            int frameCount,
            long startUnix,
            long finishUnix,
            IReadOnlyList<PlayerSummary> players,
            IReadOnlyDictionary<int, int> landTypes,
            string resultText = "",
            string winnerText = "")
        {
            _owner = owner;
            _config = owner._config;
            _assets = owner._assets;
            _protocol = owner._protocol;
            _playerIds = [.. players.Select(p => p.Id)];
            _playerNames = players.ToDictionary(p => p.Id, p => p.Nickname);
            _playerHeroes = players.ToDictionary(p => p.Id, p => p.HeroName);
            _landTypes = new Dictionary<int, int>(landTypes);
            _resultText = resultText;
            _winnerText = winnerText;
            Timeline.FrameCount = frameCount;
            Timeline.MatchStartUnix = startUnix;
            Timeline.MatchFinishUnix = finishUnix;
        }

        public void SeedBattleCardFallback(IEnumerable<ProtocolFrame> frames)
        {
            foreach (var frame in frames)
            {
                if (frame.CmdId != 1007) continue;
                var msg = _protocol.TryDecode(1007, frame.ReadPayload());
                var battle = ReflectionValue.Get(msg, "Battle");
                if (battle is null) continue;
                RegisterBattleRoleCards(ReflectionValue.Get(battle, "Attacker"));
                RegisterBattleRoleCards(ReflectionValue.Get(battle, "Defender"));
            }
        }

        private void RegisterBattleRoleCards(object? role)
        {
            if (role is null) return;
            var ownerId = ReflectionValue.Long(role, "PlayerId");
            if (ownerId == 0) return;
            var useCards = ReflectionValue.Items(ReflectionValue.Get(role, "UseCards"))
                .Select(Convert.ToInt32)
                .ToArray();
            if (useCards.Length == 0) return;
            var bonuses = ReflectionValue.Items(ReflectionValue.Get(role, "CardCombatBonus")).ToArray();
            var count = Math.Min(useCards.Length, bonuses.Length);
            for (var i = 0; i < count; i++)
            {
                var uid = useCards[i];
                var cid = ReflectionValue.Int(bonuses[i], "CardId");
                if (uid > 0 && cid > 0)
                {
                    _battleCardFallback[(ownerId, uid)] = cid;
                }
            }
        }

        private void RegisterCardItems(long entityId, object? cardsCollection)
        {
            if (cardsCollection is null) return;
            foreach (var card in ReflectionValue.Items(cardsCollection))
            {
                var uid = ReflectionValue.Int(card, "UniqueId");
                var cid = ReflectionValue.Int(card, "CardId");
                if (uid > 0 && cid > 0)
                {
                    if (entityId != 0) _cardInstances[(entityId, uid)] = cid;
                    _cardInstancesAnyOwner[uid] = cid;
                }
            }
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

        private int ResolveCardConfigId(long entityId, int rawId)
        {
            if (rawId <= 0) return 0;
            if (entityId != 0 && _cardInstances.TryGetValue((entityId, rawId), out var cid)) return cid;
            if (entityId != 0 && _battleCardFallback.TryGetValue((entityId, rawId), out cid)) return cid;
            if (_cardInstancesAnyOwner.TryGetValue(rawId, out cid)) return cid;
            return rawId >= 10000 ? rawId : 0;
        }

        private bool IsSharedHpMirror(string causeSource, long causeId)
            => causeSource == "heroBuff"
               && causeId > 0
               && _buffByUniqueId.TryGetValue(causeId, out var buffId)
               && buffId is SharedHpBuffLion or SharedHpBuffPlatform;

        public void SeedInitialRoom(ProtocolFrame runningFrame, object initialRoom, int initialRound)
        {
            RegisterRoomEntities(initialRoom);
            _currentRound = Math.Max(0, initialRound);
            EnsureRound(_currentRound, runningFrame.Index);
            CaptureSnapshot(runningFrame.Index, _currentRound, 0, initialRoom);

            AddEvent(
                frame: runningFrame,
                round: _currentRound,
                lane: "system",
                playerId: 0,
                category: "system",
                isRoutine: false,
                title: "对局初始化",
                detail: $"进入地图「{_config.Map(ReflectionValue.Int(initialRoom, "MapId"))}」，初始第 {Math.Max(1, initialRound)} 回合开始前准备就绪",
                iconKey: "turn");
        }

        public void OnFrame(ProtocolFrame frame, int currentRound, long currentPlayerId, object? preDecoded = null, bool isLastSnapshot = false)
        {
            var effectiveRound = Math.Max(_currentRound, currentRound);
            if (effectiveRound != _currentRound)
            {
                CloseRound(_currentRound, frame.Index - 1);
                _currentRound = effectiveRound;
            }
            EnsureRound(effectiveRound, frame.Index);

            switch (frame.CmdId)
            {
                case 1015: // RoundStartS2C
                    HandleRoundStart(frame);
                    break;
                case 1026: // ActionStartNotifyS2C
                    HandleActionStartNotify(frame);
                    break;
                case 1113: // ReplaySnapshotS2C
                    HandleSnapshot(frame, preDecoded, isLastSnapshot);
                    break;
                case 5308: // TimeWastingS2C
                    HandleTimeWasting(frame);
                    break;
                case 1002: // PredictActionS2C
                    HandlePredictAction(frame, preDecoded);
                    break;
                case 5056: // UseEffectCardS2C
                    HandleUseEffectCard(frame);
                    break;
                case 5074: // UseQuickCardS2C
                    HandleUseQuickCard(frame);
                    break;
                case 5048: // AskBattleS2C
                    HandleAskBattle(frame);
                    break;
                case 1007: // BattleS2C
                    HandleBattle(frame, preDecoded);
                    break;
                case 5036: // BattleUseCardS2C
                    HandleBattleUseCard(frame);
                    break;
                case 5038: // BattleThrowDiceS2C
                case 5040: // BattleChoiceS2C
                    HandleBattleDiceOrChoice(frame, preDecoded);
                    break;
                case 5022: // ThrowDiceS2C
                    HandleThrowDice(frame, preDecoded);
                    break;
                case 5028: // MoveS2C
                    HandleMove(frame);
                    break;
                case 5030: // ShopBuyS2C
                case 5216: // PVEShopBuyS2C
                    HandleShopBuy(frame, preDecoded);
                    break;
                case 5324: // VendorBuyCardS2C
                    HandleVendorBuy(frame, preDecoded);
                    break;
                case 5400: // BuyPlantS2C
                case 5402: // SelectPlantCardS2C
                case 5404: // SelectCardS2C
                    HandlePlantOrCardSelect(frame);
                    break;
                case 5212: // SelectRelicS2C
                    HandleSelectRelic(frame, preDecoded);
                    break;
                case 5250: // BuyRelicS2C
                    HandleBuyRelic(frame, preDecoded);
                    break;
                case 5318: // SelectEventS2C
                    HandleSelectEvent(frame, preDecoded);
                    break;
                case 1040: // UpdateHeroAttrS2C
                    HandleUpdateHeroAttr(frame, preDecoded, effectiveRound);
                    break;
                case 1096: // HeroSkillMoveEffectS2C
                    HandleSkillMoveEffect(frame, preDecoded, effectiveRound);
                    break;
                case 1115: // ReplayDieS2C
                    HandleDie(frame, preDecoded, effectiveRound);
                    break;
                case 1018: // MonsterRefreshS2C
                    HandleMonsterRefresh(frame, preDecoded, effectiveRound);
                    break;
                case 1071: // GameProgressChangeS2C
                    HandleProgressChange(frame, effectiveRound);
                    break;
                case 1072: // MapMissionNotifyS2C
                case 1122: // SwordMissionNotifyS2C
                    HandleMission(frame, effectiveRound);
                    break;
                case 1055: // MapEventS2C
                    HandleMapEvent(frame, effectiveRound);
                    break;
                case 1098: // SayPhraseNotifyS2C
                    HandleSayPhrase(frame, effectiveRound);
                    break;
                case 1109: // RoomHeroCardChangeS2C
                    HandleRoomHeroCardChange(frame, effectiveRound);
                    break;
                case 1019: // MovePointBuffS2C
                case 1013: // LandBuffsS2C
                case 1118: // BuildingChangeS2C
                case 1119: // LandTypeChangeS2C
                case 5050: // RollGoldS2C
                case 5052: // EventThrowDiceS2C
                case 5054: // TriggerEventS2C
                case 5060: // BombThrowDiceS2C
                case 5068: // ThrowDiceResultS2C
                case 5076: // AbandonCardS2C
                case 5078: // StopOrContinueS2C
                case 5084: // GambleThrowDicS2C
                case 5214: // MonsterPursuitS2C
                case 1049: // PlayerOnlineS2C
                case 5012: // ExitRoomS2C
                case 1077: // KillMessageS2C
                case 1078: // GameScoreChangeS2C
                case 1112: // SyncRelicsS2C
                case 1043: // BossSleepS2C
                case 1020: // ChangeDirS2C
                case 1022: // GambleChangeS2C
                    HandleMiscGameplayFrame(frame, effectiveRound, currentPlayerId, preDecoded);
                    break;
                case 1016: // GameFinishS2C
                    HandleFinish(frame, preDecoded, effectiveRound);
                    break;
            }
        }

        public void FinalizeTimeline(int totalFrames)
        {
            var lastIdx = Math.Max(0, totalFrames - 1);
            CloseSubSpan(lastIdx);
            if (_activeTurnSpan is not null)
            {
                _activeTurnSpan.EndFrame = Math.Max(_activeTurnSpan.StartFrame, lastIdx);
                _activeTurnSpan = null;
            }
            foreach (var roundSeg in _roundMap.Values)
            {
                if (roundSeg.EndFrame < roundSeg.StartFrame)
                    roundSeg.EndFrame = lastIdx;
            }
            var orderedRounds = _roundMap.Values.OrderBy(r => r.Round).ToList();
            for (var i = 0; i < orderedRounds.Count; i++)
            {
                orderedRounds[i].EndFrame = i + 1 < orderedRounds.Count
                    ? Math.Max(orderedRounds[i].StartFrame, orderedRounds[i + 1].StartFrame - 1)
                    : Math.Max(orderedRounds[i].StartFrame, lastIdx);
            }
            Timeline.Rounds.Clear();
            Timeline.Rounds.AddRange(orderedRounds);
        }

        private void HandleRoundStart(ProtocolFrame frame)
        {
            var msg = _protocol.TryDecode(1015, frame.ReadPayload());
            if (msg is null) return;
            var round = ReflectionValue.Int(msg, "Round");
            var playerId = ReflectionValue.Long(msg, "PlayerId");
            var gold = ReflectionValue.Int(msg, "Gold");
            var cardNum = ReflectionValue.Int(msg, "CardNum");
            var useMax = ReflectionValue.Int(msg, "UseCardMaxNum");

            if (round > 0 && round != _currentRound)
            {
                CloseSubSpan(Math.Max(0, frame.Index - 1));
                CloseTurnSpan(Math.Max(0, frame.Index - 1));
                CloseRound(_currentRound, frame.Index - 1);
                _currentRound = round;
                EnsureRound(round, frame.Index);
            }

            var isPlayer = _playerIds.Contains(playerId);
            AddEvent(
                frame,
                _currentRound,
                isPlayer ? "player" : "system",
                isPlayer ? playerId : 0,
                "turn",
                isRoutine: false,
                title: $"R{Math.Max(1, _currentRound)} 回合开始补给",
                detail: $"{EntityName(playerId)} 进入第 {round} 回合准备：回合工资 +{gold} 星币，摸牌 {cardNum} 张，本回合可用卡上限 {useMax} 张",
                iconKey: "starCoin",
                goldDelta: gold);
        }

        private void HandleActionStartNotify(ProtocolFrame frame)
        {
            var msg = _protocol.TryDecode(1026, frame.ReadPayload());
            if (msg is null) return;
            CloseSubSpan(Math.Max(0, frame.Index - 1));
            var playerId = ReflectionValue.Long(msg, "PlayerId");
            var isDie = ReflectionValue.Bool(msg, "IsDie");
            var isHospital = ReflectionValue.Bool(msg, "IsHospital");
            var isStop = ReflectionValue.Bool(msg, "IsStopRound");
            var status = isDie ? "倒地休整中" : isHospital ? "住院治疗中" : isStop ? "跳过行动" : "开始行动";
            AddEvent(
                frame,
                _currentRound,
                LaneOf(playerId),
                playerId,
                "turn",
                isRoutine: !isDie && !isHospital && !isStop,
                title: status,
                detail: $"{EntityName(playerId)} {status}",
                iconKey: isHospital ? "healing" : "turn");
        }

        private void HandleSnapshot(ProtocolFrame frame, object? decoded, bool isLastSnapshot)
        {
            // 分析器已按帧号传入预解码结果。空值表示该快照无法解码。
            if (decoded is null) return;
            var actorId = ReflectionValue.Long(decoded, "PlayerId");
            var room = ReflectionValue.Get(decoded, "Room");
            var roomRound = ReflectionValue.Int(room, "Round");
            RegisterRoomEntities(room);
            CaptureSnapshot(frame.Index, roomRound, actorId, room);

            if (isLastSnapshot)
            {
                CloseSubSpan(frame.Index);
                CloseTurnSpan(frame.Index);
                return;
            }

            CloseSubSpan(Math.Max(0, frame.Index - 1));
            CloseTurnSpan(Math.Max(0, frame.Index - 1));
            _currentTurnPlayerId = actorId;
            if (roomRound > 0)
            {
                _currentRound = roomRound;
                var r = EnsureRound(roomRound, frame.Index);
                r.TurnCount++;
            }

            _activeTurnSpan = new TimelineActionSpan
            {
                Id = $"span-{_nextSpanSeq++}",
                Level = 0,
                Lane = LaneOf(actorId),
                PlayerId = actorId,
                Round = _currentRound,
                StartFrame = frame.Index,
                EndFrame = frame.Index,
                Category = "turn",
                Title = $"{EntityName(actorId)} 行动回合",
                IconKey = "turn"
            };
            Timeline.Spans.Add(_activeTurnSpan);

            var actorState = Timeline.Snapshots[^1].Players.FirstOrDefault(p => p.PlayerId == actorId);
            var statSummary = actorState is not null
                ? $"HP {actorState.Hp}/{actorState.MaxHp} · 攻击 {actorState.Attack}{(actorState.RelicAttackBonus > 0 ? $"（含筹码 +{actorState.RelicAttackBonus}）" : "")} · 星币 {actorState.Gold}" +
                  (actorState.LandName.Length > 0 ? $" · 位于「{actorState.LandName}」" : "")
                : $"{EntityName(actorId)} 行动开始";

            AddEvent(
                frame,
                _currentRound,
                LaneOf(actorId),
                actorId,
                "turn",
                isRoutine: false,
                title: "行动回合开始",
                detail: $"{EntityName(actorId)} 开启第 {_currentRound} 回合行动（{statSummary}）",
                iconKey: "turn",
                spanId: _activeTurnSpan.Id,
                landType: actorState?.LandType ?? 0);
        }

        private void HandleTimeWasting(ProtocolFrame frame)
        {
            var msg = _protocol.TryDecode(5308, frame.ReadPayload());
            if (msg is null) return;
            var seconds = ReflectionValue.Int(msg, "Time");
            var playerId = ReflectionValue.Long(msg, "PlayerId");
            if (seconds > 0)
            {
                if (_activeTurnSpan is not null && (_activeTurnSpan.PlayerId == playerId || playerId == 0))
                    _activeTurnSpan.TimerSeconds = Math.Max(_activeTurnSpan.TimerSeconds ?? 0, seconds);
                if (_activeSubSpan is not null && (_activeSubSpan.Span.PlayerId == playerId || playerId == 0))
                    _activeSubSpan.Span.TimerSeconds = Math.Max(_activeSubSpan.Span.TimerSeconds ?? 0, seconds);
            }
            AddEvent(
                frame,
                _currentRound,
                LaneOf(playerId),
                playerId,
                "system",
                isRoutine: true,
                title: seconds > 0 ? $"操作读秒 {seconds}s" : "结束操作读秒",
                detail: seconds > 0 ? $"{EntityName(playerId)} 进入操作计时（限时 {seconds} 秒）" : $"{EntityName(playerId)} 操作确认，关闭计时器",
                iconKey: "turn");
        }

        private void HandlePredictAction(ProtocolFrame frame, object? decoded)
        {
            decoded ??= _protocol.TryDecode(1002, frame.ReadPayload());
            if (decoded is null) return;

            var actions = ReflectionValue.Items(ReflectionValue.Get(decoded, "Actions")).ToList();
            if (actions.Count == 0) return;

            // 仅当存在新行动指令且当前处于上一子片段的「收尾窗口」时关闭旧片段
            if (_activeSubSpan is { PendingCloseAftermath: true })
            {
                CloseSubSpan(Math.Max(0, frame.Index - 1));
            }

            foreach (var action in actions)
            {
                var actionId = ReflectionValue.Int(action, "Id");
                var playerId = ReflectionValue.Long(action, "PlayerId");
                if (actionId == 5211)
                {
                    try
                    {
                        var offer = _protocol.Decode("party.protocol.SelectRelicC2S", ReflectionValue.Bytes(ReflectionValue.Get(action, "Data")));
                        var level = ReflectionValue.Int(offer, "Lv");
                        var supLv = ReflectionValue.Int(offer, "SupLv");
                        var source = _owner.RelicSource(level, supLv, 0);
                        _pendingRelicMeta[playerId] = (level, source);
                        var ids = ReflectionValue.Items(ReflectionValue.Get(offer, "Relics")).Select(Convert.ToInt32).ToArray();
                        var span = new TimelineActionSpan
                        {
                            Id = $"span-{_nextSpanSeq++}",
                            Level = 1,
                            Lane = LaneOf(playerId),
                            PlayerId = playerId,
                            Round = _currentRound,
                            StartFrame = frame.Index,
                            EndFrame = frame.Index,
                            Category = "relic",
                            Title = $"筹码三选一 · {source}",
                            IconKey = "relicLand"
                        };
                        Timeline.Spans.Add(span);
                        _activeRelicSpans[playerId] = span;
                        var names = string.Join(" / ", ids.Select(_config.Relic));
                        AddEvent(
                            frame,
                            _currentRound,
                            LaneOf(playerId),
                            playerId,
                            "relic",
                            isRoutine: false,
                            title: $"{source} 筹码三选一",
                            detail: $"{EntityName(playerId)} 触发 {source} 筹码候选：{names}",
                            iconKey: "relicLand",
                            spanId: span.Id,
                            relicId: ids.FirstOrDefault());
                    }
                    catch { }
                }
                else if (actionId is 5029 or 5215)
                {
                    var label = actionId == 5029 ? "PVP 商店" : "PVE 商店";
                    if (_activeSubSpan is null || _activeSubSpan.Span.Category != "shop" || _activeSubSpan.Span.PlayerId != playerId)
                    {
                        OpenSubSpan(frame.Index, playerId, "shop", $"进入 {label}", iconPath: EventIcon("shop"), iconKey: "starCoin");
                    }
                }
                else if (actionId == 5323)
                {
                    if (_activeSubSpan is null || _activeSubSpan.Span.Category != "shop")
                    {
                        OpenSubSpan(frame.Index, playerId, "shop", "流浪商人交易", iconPath: EventIcon("shop"), iconKey: "starCoin");
                    }
                }
                else if (actionId == 5399)
                {
                    if (_activeSubSpan is null || _activeSubSpan.Span.Category != "shop")
                    {
                        OpenSubSpan(frame.Index, playerId, "shop", "植物建筑商店", iconPath: EventIcon("shop"), iconKey: "starCoin");
                    }
                }
                else if (actionId is 5041 or 5049 or 5053 or 5063 or 5067 or 5069 or 5071 or 5073 or 5075 or 5081 or 5093 or 5233 or 5259 or 5309 or 5313 or 5317 or 5377)
                {
                    var meta = ActionNames.TryGetValue(actionId, out var m) ? m : (Name: $"行动 {actionId}", Key: "event");
                    AddEvent(
                        frame,
                        _currentRound,
                        LaneOf(playerId),
                        playerId,
                        meta.Key is "card" ? "card" : meta.Key is "heal" ? "heal" : meta.Key is "skill" ? "skill" : "event",
                        isRoutine: false,
                        title: $"待操作 · {meta.Name}",
                        detail: $"{EntityName(playerId)} 进入「{meta.Name}」决策阶段",
                        iconKey: meta.Key);
                }
                else
                {
                    var meta = ActionNames.TryGetValue(actionId, out var m) ? m : (Name: $"行动 {actionId}", Key: "event");
                    AddEvent(
                        frame,
                        _currentRound,
                        LaneOf(playerId),
                        playerId,
                        "system",
                        isRoutine: true,
                        title: $"等待{meta.Name}",
                        detail: $"服务器下发指令：{EntityName(playerId)} · {meta.Name} (Action {actionId})",
                        iconKey: meta.Key);
                }
            }
        }

        private void HandleUseEffectCard(ProtocolFrame frame)
        {
            var msg = _protocol.TryDecode(5056, frame.ReadPayload());
            if (msg is null) return;
            var playerId = ReflectionValue.Long(msg, "PlayerId");
            var cardId = ReflectionValue.Int(msg, "CardId");
            var useSkill = ReflectionValue.Bool(msg, "UseSkill");
            var skillId = ReflectionValue.Int(msg, "SkillId");
            var reverse = ReflectionValue.Bool(msg, "EnterReverse");

            if (useSkill || skillId > 0)
            {
                var skillName = skillId > 0 ? _config.Skill(skillId) : "角色主动技能";
                var (_, skillDesc) = skillId > 0 ? _config.SkillDetail(skillId) : ("", "");
                var reverseTag = reverse ? "（进入反转形态）" : "";
                var span = OpenSubSpan(frame.Index, playerId, "skill", $"发动技能 · {skillName}", iconKey: "attack");
                _activeSubSpan!.PendingCloseAftermath = true;
                AddEvent(
                    frame,
                    _currentRound,
                    LaneOf(playerId),
                    playerId,
                    "skill",
                    isRoutine: false,
                    title: $"发动技能《{skillName}》{reverseTag}",
                    detail: $"{EntityName(playerId)} 发动主动技能《{skillName}》{reverseTag}" + (skillDesc.Length > 0 ? $" — {skillDesc}" : ""),
                    iconKey: "attack",
                    spanId: span.Id,
                    skillId: skillId);
            }
            else if (cardId > 0)
            {
                var cardName = _config.Card(cardId);
                var cardImg = CardImage(cardId);
                var span = OpenSubSpan(frame.Index, playerId, "card", $"使用效果卡 · {cardName}", iconPath: cardImg, iconKey: "card");
                _activeSubSpan!.PendingCloseAftermath = true;
                AddEvent(
                    frame,
                    _currentRound,
                    LaneOf(playerId),
                    playerId,
                    "card",
                    isRoutine: false,
                    title: $"打出效果卡《{cardName}》",
                    detail: $"{EntityName(playerId)} 在行动阶段使用了效果卡《{cardName}》",
                    iconPath: cardImg,
                    iconKey: "card",
                    spanId: span.Id,
                    cardId: cardId);
            }
        }

        private void HandleUseQuickCard(ProtocolFrame frame)
        {
            var msg = _protocol.TryDecode(5074, frame.ReadPayload());
            if (msg is null) return;
            var playerId = ReflectionValue.Long(msg, "PlayerId");
            var cardId = ReflectionValue.Int(msg, "CardId");
            if (cardId <= 0) return;
            var cardName = _config.Card(cardId);
            var cardImg = CardImage(cardId);
            AddEvent(
                frame,
                _currentRound,
                LaneOf(playerId),
                playerId,
                "card",
                isRoutine: false,
                title: $"使用快捷卡《{cardName}》",
                detail: $"{EntityName(playerId)} 使用了快捷卡《{cardName}》",
                iconPath: cardImg,
                iconKey: "card",
                spanId: _activeSubSpan?.Span.Id,
                cardId: cardId);
        }

        private void HandleAskBattle(ProtocolFrame frame)
        {
            var msg = _protocol.TryDecode(5048, frame.ReadPayload());
            if (msg is null) return;
            var deciderId = ReflectionValue.Long(msg, "PlayerId");
            var askId = ReflectionValue.Long(msg, "AskPlayerId");
            var isBattle = ReflectionValue.Bool(msg, "IsBattle");
            var initiator = _currentTurnPlayerId != 0 ? _currentTurnPlayerId : deciderId;
            var targetId = askId != 0 ? askId : (deciderId != initiator ? deciderId : 0);
            var span = _activeSubSpan?.Span;
            if (isBattle && (span is null || span.Category != "battle"))
            {
                span = OpenSubSpan(frame.Index, initiator, "battle", $"发起交战 · vs {EntityName(targetId)}", iconKey: "attack");
                AttachTarget(span, targetId);
            }
            AddEvent(
                frame,
                _currentRound,
                LaneOf(initiator),
                initiator,
                "battle",
                isRoutine: false,
                targetId: targetId,
                title: isBattle ? $"确认交战 vs {EntityName(targetId)}" : $"回避交战 ({EntityName(targetId)})",
                detail: isBattle ? $"{EntityName(initiator)} 向 {EntityName(targetId)} 发起战斗交锋" : $"{EntityName(deciderId)} 选择不与 {EntityName(targetId)} 交战",
                iconKey: "attack",
                spanId: span?.Id);
        }

        private void HandleBattle(ProtocolFrame frame, object? decoded)
        {
            decoded ??= _protocol.TryDecode(1007, frame.ReadPayload());
            if (decoded is null) return;
            var battle = ReflectionValue.Get(decoded, "Battle");
            if (battle is null) return;

            var battleId = ReflectionValue.Long(battle, "BattleId");
            var isEnd = ReflectionValue.Bool(battle, "IsEnd");
            var isPursuit = ReflectionValue.Bool(battle, "IsPursuit");
            var isFightBack = ReflectionValue.Bool(battle, "FightBack");
            var atk = ReflectionValue.Get(battle, "Attacker");
            var def = ReflectionValue.Get(battle, "Defender");
            RegisterBattleRoleCards(atk);
            RegisterBattleRoleCards(def);
            var atkId = ReflectionValue.Long(atk, "PlayerId");
            var defId = ReflectionValue.Long(def, "PlayerId");
            var atkInit = ReflectionValue.Int(atk, "InitAtk");
            var atkAtk = ReflectionValue.Int(atk, "Atk");
            var atkBonus = ReflectionValue.Int(atk, "AttackBonus");
            var atkPoint = ReflectionValue.Int(atk, "Point");
            var atkCardBonus = ReflectionValue.Items(ReflectionValue.Get(atk, "CardCombatBonus"))
                .Sum(x => ReflectionValue.Int(x, "CardBonus"));
            var defInit = ReflectionValue.Int(def, "InitDef");
            var defDef = ReflectionValue.Int(def, "Def");
            var defPoint = ReflectionValue.Int(def, "Point");
            var defCardBonus = ReflectionValue.Items(ReflectionValue.Get(def, "CardCombatBonus"))
                .Sum(x => ReflectionValue.Int(x, "CardBonus"));
            var defDodge = ReflectionValue.Bool(def, "Dodge");
            if (_monsters.ContainsKey(defId) == false && ReflectionValue.Int(def, "HeroId") > 0 && !_playerIds.Contains(defId))
                RegisterMonster(defId, ReflectionValue.Int(def, "HeroId"));
            if (_monsters.ContainsKey(atkId) == false && ReflectionValue.Int(atk, "HeroId") > 0 && !_playerIds.Contains(atkId))
                RegisterMonster(atkId, ReflectionValue.Int(atk, "HeroId"));

            _battleAttackers[battleId] = (int)Math.Clamp(atkId, int.MinValue, int.MaxValue);
            _battleInitiators[battleId] = atkId;
            _battleTargets[battleId] = defId;
            _lastBattleAttackerId = atkId;
            _lastBattleDefenderId = defId;

            var lanePlayer = _playerIds.Contains(atkId) ? atkId : (_playerIds.Contains(defId) ? defId : _currentTurnPlayerId);
            var opponentId = lanePlayer == atkId ? defId : atkId;
            if (_activeSubSpan is null || _activeSubSpan.Span.Category != "battle")
            {
                var tag = isPursuit ? "追击交战" : "战斗交锋";
                var newSpan = OpenSubSpan(frame.Index, lanePlayer, "battle", $"{tag} · vs {EntityName(opponentId)}", iconKey: "attack");
                AttachTarget(newSpan, opponentId);
            }
            var battleSpan = _activeSubSpan!.Span;

            if (_activeBattles.Add(battleId))
            {
                EnsureRound(_currentRound, frame.Index).BattleCount++;
                var modeTag = isPursuit ? "追击战" : isFightBack ? "先手交战" : "遭遇战";
                AddEvent(
                    frame,
                    _currentRound,
                    LaneOf(lanePlayer),
                    lanePlayer,
                    "battle",
                    isRoutine: false,
                    targetId: opponentId,
                    title: $"战斗开始（{modeTag}）",
                    detail: $"{EntityName(atkId)}（攻 {atkAtk}）向 {EntityName(defId)}（防 {defDef}）发起{modeTag}",
                    iconKey: "attack",
                    spanId: battleSpan.Id);
            }
            else if (isEnd)
            {
                string FormatSigned(int val, string prefix) => val > 0 ? $"+{prefix}{val}" : $"{prefix}{val}";
                var atkSummary = atkInit + atkCardBonus + atkBonus + atkPoint == atkAtk
                    ? $"基础{atkInit}{(atkCardBonus != 0 ? FormatSigned(atkCardBonus, "卡") : "")}{(atkBonus != 0 ? FormatSigned(atkBonus, "加成") : "")}+骰{atkPoint}＝{atkAtk}"
                    : $"总攻 {atkAtk}（基础{atkInit}，骰{atkPoint}{(atkCardBonus != 0 ? $"，卡{(atkCardBonus > 0 ? "+" : "")}{atkCardBonus}" : "")}{(atkBonus != 0 ? $"，加成{(atkBonus > 0 ? "+" : "")}{atkBonus}" : "")}）";
                var defLabel = defDodge
                    ? $"闪避判定 {defPoint}"
                    : defInit + defCardBonus + defPoint == defDef
                        ? $"基础{defInit}{(defCardBonus != 0 ? FormatSigned(defCardBonus, "卡") : "")}+骰{defPoint}＝{defDef}"
                        : $"总防 {defDef}（基础{defInit}，骰{defPoint}{(defCardBonus != 0 ? $"，卡{(defCardBonus > 0 ? "+" : "")}{defCardBonus}" : "")}）";
                AddEvent(
                    frame,
                    _currentRound,
                    LaneOf(lanePlayer),
                    lanePlayer,
                    "battle",
                    isRoutine: false,
                    targetId: opponentId,
                    title: "战斗结算完成",
                    detail: $"{EntityName(atkId)}（{atkSummary}） vs {EntityName(defId)}（{defLabel}）",
                    iconKey: "attack",
                    spanId: battleSpan.Id);
                _activeSubSpan.PendingCloseAftermath = true;
            }
            else
            {
                AddEvent(
                    frame,
                    _currentRound,
                    LaneOf(lanePlayer),
                    lanePlayer,
                    "battle",
                    isRoutine: true,
                    targetId: opponentId,
                    title: "战斗状态同步",
                    detail: $"交战面板更新：{EntityName(atkId)} 攻{atkAtk} / {EntityName(defId)} 防{defDef}",
                    iconKey: "attack",
                    spanId: battleSpan.Id);
            }
        }

        private void HandleBattleUseCard(ProtocolFrame frame)
        {
            var msg = _protocol.TryDecode(5036, frame.ReadPayload());
            if (msg is null) return;
            var playerId = ReflectionValue.Long(msg, "PlayerId");
            var rawCardId = ReflectionValue.Int(msg, "CardId");
            var noCard = ReflectionValue.Bool(msg, "NoCard");

            if (noCard)
            {
                AddEvent(
                    frame,
                    _currentRound,
                    LaneOf(playerId),
                    playerId,
                    "card",
                    isRoutine: true,
                    title: "跳过战斗出牌",
                    detail: $"{EntityName(playerId)} 本次交战不出战斗牌",
                    iconKey: "card",
                    spanId: _activeSubSpan?.Span.Id);
                return;
            }

            if (rawCardId <= 0)
            {
                AddEvent(
                    frame,
                    _currentRound,
                    LaneOf(playerId),
                    playerId,
                    "card",
                    isRoutine: true,
                    title: "确认战斗出牌",
                    detail: $"{EntityName(playerId)} 结束战斗出牌阶段",
                    iconKey: "card",
                    spanId: _activeSubSpan?.Span.Id);
                return;
            }

            var resolvedCardId = ResolveCardConfigId(playerId, rawCardId);
            var cardName = resolvedCardId > 0 ? _config.Card(resolvedCardId) : $"未知手牌 #{rawCardId}";
            var cardImg = resolvedCardId > 0 ? CardImage(resolvedCardId) : "";
            var (roleTitle, roleDetail) = _lastBattleAttackerId != _lastBattleDefenderId && playerId == _lastBattleAttackerId
                ? ("进攻出牌", "在进攻阶段打出战斗牌")
                : _lastBattleAttackerId != _lastBattleDefenderId && playerId == _lastBattleDefenderId
                    ? ("防守出牌", "在防守阶段打出战斗牌")
                    : ("战斗出牌", "在战斗中使用了");
            AddEvent(
                frame,
                _currentRound,
                LaneOf(playerId),
                playerId,
                "card",
                isRoutine: false,
                title: $"{roleTitle}《{cardName}》",
                detail: $"{EntityName(playerId)} {roleDetail}《{cardName}》",
                iconPath: cardImg,
                iconKey: "card",
                spanId: _activeSubSpan?.Span.Id,
                cardId: resolvedCardId);
        }

        private void HandleBattleDiceOrChoice(ProtocolFrame frame, object? decoded)
        {
            decoded ??= _protocol.TryDecode(frame.CmdId, frame.ReadPayload());
            if (decoded is null) return;
            var playerId = ReflectionValue.Long(decoded, "PlayerId");
            var val = ReflectionValue.Int(decoded, "Val");
            if (frame.CmdId == 5038)
            {
                AddEvent(
                    frame,
                    _currentRound,
                    LaneOf(playerId),
                    playerId,
                    "dice",
                    isRoutine: false,
                    title: $"攻击掷骰 {val} 点",
                    detail: $"{EntityName(playerId)} 战斗攻击骰点结果：{val}",
                    iconKey: "attack",
                    spanId: _activeSubSpan?.Span.Id,
                    diceValues: val > 0 ? [val] : []);
            }
            else
            {
                var dodge = ReflectionValue.Bool(decoded, "Dodge");
                var choice = dodge ? "闪避" : "防御";
                AddEvent(
                    frame,
                    _currentRound,
                    LaneOf(playerId),
                    playerId,
                    "dice",
                    isRoutine: false,
                    title: $"{choice}掷骰 {val} 点",
                    detail: $"{EntityName(playerId)} 选择「{choice}」，掷骰结果：{val}",
                    iconKey: "defense",
                    spanId: _activeSubSpan?.Span.Id,
                    diceValues: val > 0 ? [val] : []);
            }
        }

        private void HandleThrowDice(ProtocolFrame frame, object? decoded)
        {
            decoded ??= _protocol.TryDecode(5022, frame.ReadPayload());
            if (decoded is null) return;
            var playerId = ReflectionValue.Long(decoded, "PlayerId");
            var vals = ReflectionValue.Items(ReflectionValue.Get(decoded, "Vals")).Select(Convert.ToInt32).ToArray();
            var movePoint = ReflectionValue.Int(decoded, "MovePoint");
            var controlled = ReflectionValue.Bool(decoded, "IsControlMovePoint");
            var span = _activeSubSpan is { Span.Category: "move" } s && s.Span.PlayerId == playerId
                ? s.Span
                : OpenSubSpan(frame.Index, playerId, "move", $"移动行进 · {movePoint} 步", iconKey: "move");
            var diceText = vals.Length > 0 ? string.Join(" + ", vals) : movePoint.ToString();
            AddEvent(
                frame,
                _currentRound,
                LaneOf(playerId),
                playerId,
                "dice",
                isRoutine: false,
                title: controlled ? $"遥控步数 {movePoint} 点" : $"移动掷骰 [{diceText}]",
                detail: $"{EntityName(playerId)} {(controlled ? "触发遥控掷骰" : "投掷移动骰")}，点数 [{diceText}]，总步数 {movePoint} 步",
                iconKey: "move",
                spanId: span.Id,
                diceValues: vals);
        }

        private void HandleMove(ProtocolFrame frame)
        {
            var msg = _protocol.TryDecode(5028, frame.ReadPayload());
            if (msg is null) return;
            var playerId = ReflectionValue.Long(msg, "PlayerId");
            var end = ReflectionValue.Bool(msg, "End");
            var nodes = ReflectionValue.Items(ReflectionValue.Get(msg, "NodeIds")).Select(Convert.ToInt32).ToArray();
            var lastNode = nodes.Length > 0 ? nodes[^1] : 0;
            var landType = lastNode > 0 ? _landTypes.GetValueOrDefault(lastNode) : 0;
            var landName = landType > 0 ? _config.Land(landType) : "";
            var moveSpan = _activeSubSpan is { Span.Category: "move" } s && s.Span.PlayerId == playerId
                ? s.Span
                : OpenSubSpan(frame.Index, playerId, "move", "棋盘移动", iconKey: "move");

            AddEvent(
                frame,
                _currentRound,
                LaneOf(playerId),
                playerId,
                "move",
                isRoutine: !end && nodes.Length <= 1,
                title: end ? (landName.Length > 0 ? $"停留在「{landName}」" : "结束本段移动") : $"移动途经 {nodes.Length} 格",
                detail: $"{EntityName(playerId)} 沿棋盘节点 [{string.Join(" → ", nodes)}] {(end ? "完成本段移动" : "行进")}" + (landName.Length > 0 ? $"，落点地块：「{landName}」" : ""),
                iconKey: "move",
                spanId: moveSpan.Id,
                landType: landType);

            if (end && _activeSubSpan is not null && _activeSubSpan.Span.Id == moveSpan.Id)
            {
                if (landName.Length > 0) _activeSubSpan.Span.Subtitle = $"落点 · {landName}";
                _activeSubSpan.PendingCloseAftermath = true;
            }
        }

        private void HandleShopBuy(ProtocolFrame frame, object? decoded)
        {
            decoded ??= _protocol.TryDecode(frame.CmdId, frame.ReadPayload());
            if (decoded is null) return;
            var playerId = ReflectionValue.Long(decoded, "PlayerId");
            var buyIndices = ReflectionValue.Items(ReflectionValue.Get(decoded, "BuyCards")).Select(Convert.ToInt32).ToArray();
            var isClose = frame.CmdId == 5216
                ? ReflectionValue.Bool(decoded, "IsClose")
                : buyIndices.Length == 0;
            var label = frame.CmdId == 5216 ? "PVE 商店" : "PVP 商店";

            if (_activeSubSpan is null || _activeSubSpan.Span.Category != "shop")
                OpenSubSpan(frame.Index, playerId, "shop", $"访问 {label}", iconPath: EventIcon("shop"), iconKey: "starCoin");

            AddEvent(
                frame,
                _currentRound,
                LaneOf(playerId),
                playerId,
                "shop",
                isRoutine: isClose && buyIndices.Length == 0,
                title: buyIndices.Length > 0 ? $"{label}购入 {buyIndices.Length} 张卡" : $"离开 {label}",
                detail: buyIndices.Length > 0
                    ? $"{EntityName(playerId)} 在{label}购入了第 {string.Join("、", buyIndices.Select(i => i + 1))} 号货架卡牌"
                    : $"{EntityName(playerId)} 未购买更多卡牌，离开{label}",
                iconPath: EventIcon("shop"),
                iconKey: "starCoin",
                spanId: _activeSubSpan?.Span.Id);

            if (isClose && _activeSubSpan is not null)
                _activeSubSpan.PendingCloseAftermath = true;
        }

        private void HandleVendorBuy(ProtocolFrame frame, object? decoded)
        {
            decoded ??= _protocol.TryDecode(5324, frame.ReadPayload());
            if (decoded is null) return;
            var playerId = ReflectionValue.Long(decoded, "PlayerId");
            var isBuy = ReflectionValue.Bool(decoded, "IsBuy");
            AddEvent(
                frame,
                _currentRound,
                LaneOf(playerId),
                playerId,
                "shop",
                isRoutine: false,
                title: isBuy ? "从流浪商人买卡" : "婉拒流浪商人",
                detail: $"{EntityName(playerId)} {(isBuy ? "向流浪商人购入卡牌" : "放弃向流浪商人购卡")}",
                iconPath: EventIcon("shop"),
                iconKey: "starCoin",
                spanId: _activeSubSpan?.Span.Id);
            if (_activeSubSpan is { Span.Category: "shop" })
                _activeSubSpan.PendingCloseAftermath = true;
        }

        private void HandlePlantOrCardSelect(ProtocolFrame frame)
        {
            var msg = _protocol.TryDecode(frame.CmdId, frame.ReadPayload());
            if (msg is null) return;
            var playerId = ReflectionValue.Long(msg, "PlayerId");
            var cardId = ReflectionValue.Int(msg, "CardId");
            var isBuy = ReflectionValue.Bool(msg, "IsBuy");
            var cardName = cardId > 0 ? _config.Card(cardId) : "";
            var cardImg = cardId > 0 ? CardImage(cardId) : "";
            var title = frame.CmdId switch
            {
                5400 => isBuy ? "购买植物/建筑卡包" : "离开植物建筑商店",
                5402 => $"选择植物建筑卡《{cardName}》",
                _ => $"选择卡牌《{cardName}》"
            };
            AddEvent(
                frame,
                _currentRound,
                LaneOf(playerId),
                playerId,
                cardId > 0 ? "card" : "shop",
                isRoutine: false,
                title: title,
                detail: $"{EntityName(playerId)} {title}",
                iconPath: cardImg,
                iconKey: "card",
                spanId: _activeSubSpan?.Span.Id,
                cardId: cardId);
        }

        private void HandleSelectRelic(ProtocolFrame frame, object? decoded)
        {
            decoded ??= _protocol.TryDecode(5212, frame.ReadPayload());
            if (decoded is null) return;
            var playerId = ReflectionValue.Long(decoded, "PlayerId");
            var relicId = ReflectionValue.Int(decoded, "RelicId");
            var reroll = ReflectionValue.Bool(decoded, "IsReroll");
            var relicName = relicId > 0 ? _config.Relic(relicId) : "—";
            var quality = relicId > 0 ? _config.RelicQuality(relicId) : "";
            var relicImg = relicId > 0 ? _assets.Relic(relicId, _config.RelicAssets(relicId)) : "";
            _pendingRelicMeta.TryGetValue(playerId, out var meta);

            TimelineActionSpan span;
            if (_activeRelicSpans.TryGetValue(playerId, out var pendingSpan))
            {
                span = pendingSpan;
                span.EndFrame = Math.Max(span.StartFrame, frame.Index);
            }
            else if (_activeSubSpan is { Span.Category: "relic" } s && s.Span.PlayerId == playerId)
            {
                span = s.Span;
            }
            else
            {
                span = OpenSubSpan(frame.Index, playerId, "relic", $"筹码选择 · {meta.Source ?? "事件"}", iconKey: "relicLand");
            }

            AddEvent(
                frame,
                _currentRound,
                LaneOf(playerId),
                playerId,
                "relic",
                isRoutine: false,
                title: reroll ? "刷新候选筹码" : $"选定筹码【{relicName}】",
                detail: reroll
                    ? $"{EntityName(playerId)} 花费机会刷新当前三个候选筹码"
                    : $"{EntityName(playerId)} 选定{quality}筹码【{relicName}】",
                iconPath: relicImg,
                iconKey: "relicLand",
                spanId: span.Id,
                relicId: relicId);

            if (!reroll)
            {
                if (_activeRelicSpans.Remove(playerId, out var doneRelicSpan))
                {
                    doneRelicSpan.EndFrame = Math.Max(doneRelicSpan.StartFrame, frame.Index);
                    if (string.IsNullOrEmpty(doneRelicSpan.Subtitle)) doneRelicSpan.Subtitle = relicName;
                    if (string.IsNullOrEmpty(doneRelicSpan.IconPath)) doneRelicSpan.IconPath = relicImg;
                }
                else if (_activeSubSpan is not null && _activeSubSpan.Span.Id == span.Id)
                {
                    _activeSubSpan.Highlight = relicName;
                    _activeSubSpan.Span.IconPath = relicImg;
                    _activeSubSpan.PendingCloseAftermath = true;
                }
            }
        }

        private void HandleBuyRelic(ProtocolFrame frame, object? decoded)
        {
            decoded ??= _protocol.TryDecode(5250, frame.ReadPayload());
            if (decoded is null) return;
            var playerId = ReflectionValue.Long(decoded, "PlayerId");
            var select = ReflectionValue.Int(decoded, "Select");
            var exit = ReflectionValue.Bool(decoded, "Exit");
            if (select <= 0 && !exit) return;

            AddEvent(
                frame,
                _currentRound,
                LaneOf(playerId),
                playerId,
                "relic",
                isRoutine: false,
                title: select > 0 ? $"购买第 {select} 档筹码" : "放弃购买筹码",
                detail: select > 0 ? $"{EntityName(playerId)} 在筹码商店选择了第 {select} 档方案" : $"{EntityName(playerId)} 未在筹码地块购买筹码",
                iconKey: "relicLand",
                spanId: _activeSubSpan?.Span.Id);

            if (exit && _activeSubSpan is { Span.Category: "relic" })
                _activeSubSpan.PendingCloseAftermath = true;
        }

        private void HandleSelectEvent(ProtocolFrame frame, object? decoded)
        {
            decoded ??= _protocol.TryDecode(5318, frame.ReadPayload());
            if (decoded is null) return;
            var playerId = ReflectionValue.Long(decoded, "PlayerId");
            var eventId = ReflectionValue.Int(decoded, "EventId");
            var (eventName, eventDesc) = eventId > 0 ? _config.EventDetail(eventId) : ("未知事件", "");
            var span = OpenSubSpan(frame.Index, playerId, "skill", $"触发事件《{eventName}》", iconKey: "event");
            _activeSubSpan!.PendingCloseAftermath = true;
            AddEvent(
                frame,
                _currentRound,
                LaneOf(playerId),
                playerId,
                "skill",
                isRoutine: false,
                title: $"主动技能触发《{eventName}》",
                detail: $"{EntityName(playerId)} 二选一触发地图事件《{eventName}》" + (eventDesc.Length > 0 ? $" — {eventDesc}" : ""),
                iconPath: _assets.Skill(10202),
                iconKey: "event",
                spanId: span.Id);
        }

        private void HandleUpdateHeroAttr(ProtocolFrame frame, object? decoded, int round)
        {
            decoded ??= _protocol.TryDecode(1040, frame.ReadPayload());
            if (decoded is null) return;
            EmitAttrMessage(frame, decoded, round, skillMoveId: 0);
        }

        private void HandleSkillMoveEffect(ProtocolFrame frame, object? decoded, int round)
        {
            decoded ??= _protocol.TryDecode(1096, frame.ReadPayload());
            if (decoded is null) return;
            foreach (var entry in ReflectionValue.Items(ReflectionValue.Get(decoded, "EffectData")))
            {
                var moveEffect = ReflectionValue.Get(entry, "Value");
                foreach (var attrMsg in ReflectionValue.Items(ReflectionValue.Get(moveEffect, "Effects")))
                {
                    EmitAttrMessage(frame, attrMsg, round, skillMoveId: 1);
                }
            }
        }

        private void EmitAttrMessage(ProtocolFrame frame, object msg, int round, int skillMoveId)
        {
            var effectDatas = ReflectionValue.Items(ReflectionValue.Get(msg, "EffectDatas")).ToList();
            if (effectDatas.Count == 0) return;

            var actorId = ReflectionValue.Long(msg, "PlayerId");
            var cause = ReflectionValue.Get(msg, "Cause");
            var causeSource = NormalizeCause(ReflectionValue.Text(cause, "S"));
            var causeId = ReflectionValue.Long(cause, "Id");

            foreach (var eff in effectDatas)
            {
                if (ReflectionValue.Text(eff, "DataCase") == "Buff")
                    RegisterBuffChange(ReflectionValue.Get(eff, "Buff"));
            }

            var causeLabel = DescribeCause(causeSource, causeId);
            var isSharedHpMirror = IsSharedHpMirror(causeSource, causeId);

            foreach (var eff in effectDatas)
            {
                var effPlayerId = ReflectionValue.Long(eff, "PlayerId");
                var dataCase = ReflectionValue.Text(eff, "DataCase");
                if (dataCase == "None") continue;

                if (dataCase == "Hp")
                {
                    var hp = ReflectionValue.Get(eff, "Hp");
                    if (hp is null) continue;
                    var targetId = NonZeroLong(ReflectionValue.Long(hp, "PlayerId"), effPlayerId);
                    var realDelta = ReflectionValue.Int(hp, "RealChangeHp");
                    var changeHp = ReflectionValue.Int(hp, "ChangeHp");
                    var oriHp = Math.Max(0, ReflectionValue.Int(hp, "OriHp"));
                    var currHp = ReflectionValue.Int(hp, "CurrHp");
                    var killerId = ReflectionValue.Long(hp, "Killer");
                    var dmgType = ReflectionValue.Int(hp, "DamageType");
                    if (realDelta < 0)
                    {
                        var raw = -realDelta;
                        var effDmg = Math.Min(raw, oriHp);
                        if (causeSource == "battle" && killerId == 0 && _battleInitiators.TryGetValue(causeId, out var initId) && targetId != initId)
                            killerId = initId;
                        var isPlayerDealt = !isSharedHpMirror && _playerIds.Contains(killerId) && killerId != targetId;
                        var isPlayerTaken = _playerIds.Contains(targetId);
                        var ownerId = isPlayerDealt
                            ? killerId
                            : (isPlayerTaken ? targetId : (_playerIds.Contains(actorId) ? actorId : targetId));

                        var srcName = causeLabel.Length > 0 ? causeLabel : ClassifyDamageTerm(causeSource, dmgType);
                        var targetName = EntityName(targetId);
                        var killerName = killerId > 0 ? EntityName(killerId) : "环境/未知来源";

                        if (isPlayerDealt)
                        {
                            var rSeg = EnsureRound(round, frame.Index);
                            rSeg.DamageTotal += raw;
                            if (_activeSubSpan is not null)
                            {
                                _activeSubSpan.DamageAccum = (_activeSubSpan.DamageAccum ?? 0) + raw;
                                _activeSubSpan.EffectiveDamageAccum += effDmg;
                            }
                        }
                        if (isPlayerTaken && _activeSubSpan is not null && _activeSubSpan.Span.PlayerId == targetId)
                        {
                            _activeSubSpan.DamageTakenAccum += raw;
                        }

                        var cardId = causeSource == "card" ? (int)causeId : 0;
                        var skillId = causeSource == "skill" ? (int)causeId : 0;
                        var title = isSharedHpMirror
                            ? $"生命共享同步 -{raw} HP（{targetName}）"
                            : killerId > 0 && killerId != targetId
                                ? $"对「{targetName}」造成 {raw} 伤（有效 {effDmg}）"
                                : $"受到 {raw} 点{srcName}伤害";
                        var detail = isSharedHpMirror
                            ? $"{targetName} 因【{srcName}】同步扣除 {raw} 点生命（HP {oriHp} → {currHp}，不重复计入输出伤害）"
                            : $"{killerName} 通过【{srcName}】对 {targetName} 造成 {raw} 点伤害（有效伤害 {effDmg}，HP {oriHp} → {currHp}）";

                        AddEvent(
                            frame,
                            round,
                            LaneOf(ownerId),
                            ownerId,
                            "damage",
                            isRoutine: isSharedHpMirror,
                            targetId: killerId > 0 && ownerId != targetId ? targetId : killerId,
                            title: title,
                            detail: detail,
                            iconPath: cardId > 0 ? CardImage(cardId) : "",
                            iconKey: "damage",
                            spanId: _activeSubSpan?.Span.Id,
                            damageDealt: isPlayerDealt ? raw : 0,
                            effectiveDamageDealt: isPlayerDealt ? effDmg : 0,
                            damageTaken: isPlayerTaken ? raw : 0,
                            cardId: cardId,
                            skillId: skillId);
                    }
                    else if (realDelta > 0 || changeHp > 0)
                    {
                        var heal = realDelta > 0 ? realDelta : changeHp;
                        AddEvent(
                            frame,
                            round,
                            LaneOf(targetId),
                            targetId,
                            "heal",
                            isRoutine: false,
                            targetId: actorId != targetId ? actorId : 0,
                            title: $"恢复 {heal} 点生命",
                            detail: $"{EntityName(targetId)} 因【{(causeLabel.Length > 0 ? causeLabel : "效果")}】恢复 {heal} 点生命（HP {oriHp} → {currHp}）",
                            iconKey: "healing",
                            spanId: _activeSubSpan?.Span.Id,
                            healAmount: heal);
                    }
                    continue;
                }

                if (dataCase == "Gold")
                {
                    var gold = ReflectionValue.Get(eff, "Gold");
                    if (gold is null) continue;
                    var targetId = NonZeroLong(ReflectionValue.Long(gold, "PlayerId"), effPlayerId);
                    var delta = ReflectionValue.Int(gold, "ChangeGold");
                    var ori = ReflectionValue.Int(gold, "OriGold");
                    var curr = ReflectionValue.Int(gold, "CurrGold");
                    if (delta == 0) continue;

                    var isShopTransfer = causeSource == "shop_buy" && delta > 0 && _playerIds.Contains(targetId);
                    var isSkillTransfer = causeSource == "skill"
                                          && causeId == SkillHannahTransfer
                                          && delta > 0
                                          && _playerIds.Contains(actorId)
                                          && _playerIds.Contains(targetId)
                                          && actorId != targetId;
                    var isTransfer = isShopTransfer || isSkillTransfer;
                    if (isTransfer && _activeSubSpan is not null)
                        _activeSubSpan.TransferAccum += delta;
                    if (causeSource == "shop_buy" && delta < 0 && _activeSubSpan is not null)
                        _activeSubSpan.GoldSpentAccum += -delta;

                    var category = isTransfer ? "transfer" : "gold";
                    var srcText = isShopTransfer
                        ? "购物分红转账"
                        : isSkillTransfer
                            ? $"技能《{_config.Skill(SkillHannahTransfer)}》转账"
                            : (causeLabel.Length > 0 ? causeLabel : "星币结算");
                    var sign = delta > 0 ? $"+{delta}" : delta.ToString();
                    AddEvent(
                        frame,
                        round,
                        LaneOf(targetId),
                        targetId,
                        category,
                        isRoutine: false,
                        title: isTransfer ? $"收到转账 +{delta} 星币" : $"星币 {sign}（{srcText}）",
                        detail: $"{EntityName(targetId)} {srcText} {sign} 星币（{ori} → {curr}）",
                        iconKey: "starCoin",
                        spanId: _activeSubSpan?.Span.Id,
                        goldDelta: delta,
                        transferAmount: isTransfer ? delta : 0);
                    continue;
                }

                if (dataCase == "Buff")
                {
                    var buffChange = ReflectionValue.Get(eff, "Buff");
                    if (buffChange is null) continue;
                    var targetId = NonZeroLong(ReflectionValue.Long(buffChange, "PlayerId"), effPlayerId);
                    var op = ReflectionValue.Text(buffChange, "Op");
                    var buffObj = ReflectionValue.Get(buffChange, "Buff");
                    var buffId = ReflectionValue.Int(buffObj, "BuffId");
                    if (buffId <= 0)
                    {
                        var firstBuff = ReflectionValue.Items(ReflectionValue.Get(buffChange, "Buffs")).FirstOrDefault();
                        buffId = ReflectionValue.Int(firstBuff, "BuffId");
                    }
                    if (buffId <= 0) continue;
                    var (buffName, buffDesc, _) = _config.BuffDetail(buffId);
                    var opLabel = op switch
                    {
                        "Insert" => "获得状态",
                        "Delete" => "移除状态",
                        "Update" => "层数更新",
                        _ => "状态变化"
                    };
                    var isMinor = op == "Delete" && _playerIds.Contains(targetId) == false;
                    AddEvent(
                        frame,
                        round,
                        LaneOf(targetId),
                        targetId,
                        "buff",
                        isRoutine: isMinor,
                        title: $"{opLabel}《{buffName}》",
                        detail: $"{EntityName(targetId)} {opLabel}《{buffName}》" +
                                (causeLabel.Length > 0 ? $"（来源：{causeLabel}）" : "") +
                                (buffDesc.Length > 0 ? $" — {buffDesc}" : ""),
                        iconKey: "buff",
                        spanId: _activeSubSpan?.Span.Id,
                        buffId: buffId);
                    continue;
                }

                if (dataCase == "Card")
                {
                    var cardChange = ReflectionValue.Get(eff, "Card");
                    var targetId = NonZeroLong(ReflectionValue.Long(cardChange, "PlayerId"), effPlayerId);
                    var cardsObj = ReflectionValue.Get(cardChange, "Cards");
                    RegisterCardItems(targetId, cardsObj);
                    var cardIds = ReflectionValue.Items(cardsObj)
                        .Select(c => ReflectionValue.Int(c, "CardId"))
                        .Where(id => id > 0)
                        .ToArray();
                    if (cardIds.Length == 0) continue;
                    var cardList = string.Join("、", cardIds.Take(4).Select(id => $"《{_config.Card(id)}》")) +
                                   (cardIds.Length > 4 ? $" 等 {cardIds.Length} 张" : "");
                    var isShopOpenHint = causeSource == "shop_open";
                    AddEvent(
                        frame,
                        round,
                        LaneOf(targetId),
                        targetId,
                        "card",
                        isRoutine: isShopOpenHint,
                        title: isShopOpenHint ? $"商店刷出 {cardIds.Length} 张货架卡" : $"手牌变动：{cardList}",
                        detail: $"{EntityName(targetId)} {(causeLabel.Length > 0 ? $"因【{causeLabel}】" : "")}{(isShopOpenHint ? "商店货架生成：" : "手牌变化：")}{cardList}",
                        iconPath: CardImage(cardIds[0]),
                        iconKey: "card",
                        spanId: _activeSubSpan?.Span.Id,
                        cardId: cardIds[0]);
                    continue;
                }

                if (dataCase == "Atk" || dataCase == "Def")
                {
                    var sub = ReflectionValue.Get(eff, dataCase);
                    var targetId = NonZeroLong(ReflectionValue.Long(sub, "PlayerId"), effPlayerId);
                    var currVal = ReflectionValue.Int(sub, dataCase == "Atk" ? "CurrAtk" : "CurrDef");
                    var label = dataCase == "Atk" ? "攻击力" : "防御力";
                    AddEvent(
                        frame,
                        round,
                        LaneOf(targetId),
                        targetId,
                        "buff",
                        isRoutine: false,
                        title: $"{label}调整为 {currVal}",
                        detail: $"{EntityName(targetId)} {(causeLabel.Length > 0 ? $"受【{causeLabel}】影响，" : "")}当前基础{label}变为 {currVal}",
                        iconKey: dataCase == "Atk" ? "attack" : "defense",
                        spanId: _activeSubSpan?.Span.Id);
                    continue;
                }

                if (dataCase == "Lv")
                {
                    var lvObj = ReflectionValue.Get(eff, "Lv");
                    var targetId = NonZeroLong(ReflectionValue.Long(lvObj, "PlayerId"), effPlayerId);
                    var currLv = ReflectionValue.Int(lvObj, "CurrLv");
                    AddEvent(
                        frame,
                        round,
                        LaneOf(targetId),
                        targetId,
                        "turn",
                        isRoutine: false,
                        title: $"升星 · Lv.{currLv}",
                        detail: $"{EntityName(targetId)} 角色等级提升至 {currLv} 星",
                        iconKey: "relicLand",
                        spanId: _activeSubSpan?.Span.Id);
                    continue;
                }

                if (dataCase == "UseCardNum")
                {
                    var obj = ReflectionValue.Get(eff, "UseCardNum");
                    var targetId = NonZeroLong(ReflectionValue.Long(obj, "PlayerId"), effPlayerId);
                    var currNum = ReflectionValue.Int(obj, "CurrNum");
                    AddEvent(
                        frame,
                        round,
                        LaneOf(targetId),
                        targetId,
                        "system",
                        isRoutine: true,
                        title: $"同步出牌次数（{currNum}）",
                        detail: $"{EntityName(targetId)} 出牌计数更新为 {currNum}" + (skillMoveId > 0 ? "（移动技能链）" : ""),
                        iconKey: "card",
                        spanId: _activeSubSpan?.Span.Id);
                    continue;
                }

                if (dataCase is "CureNum" or "SalaryNum" or "MarkNum" or "EnergyNum" or "CrimeNum" or "UniqueNum" or "SpecialScore")
                {
                    var sub = ReflectionValue.Get(eff, dataCase);
                    var targetId = NonZeroLong(ReflectionValue.Long(sub, "PlayerId"), effPlayerId);
                    var curr = ReflectionValue.Int(sub, dataCase == "SpecialScore" ? "CurrScore" : "CurrNum");
                    var statName = dataCase switch
                    {
                        "CureNum" => "治疗计数",
                        "SalaryNum" => "低保层数",
                        "MarkNum" => "印记层数",
                        "EnergyNum" => "能量层数",
                        "CrimeNum" => "通缉值",
                        "UniqueNum" => "专属计数",
                        _ => "特殊积分"
                    };
                    AddEvent(
                        frame,
                        round,
                        LaneOf(targetId),
                        targetId,
                        "buff",
                        isRoutine: false,
                        title: $"{statName} → {curr}",
                        detail: $"{EntityName(targetId)} 的{statName}更新为 {curr}" + (causeLabel.Length > 0 ? $"（{causeLabel}）" : ""),
                        iconKey: "damage",
                        spanId: _activeSubSpan?.Span.Id);
                }
            }
        }

        private void HandleDie(ProtocolFrame frame, object? decoded, int round)
        {
            decoded ??= _protocol.TryDecode(1115, frame.ReadPayload());
            if (decoded is null) return;
            var dyingId = ReflectionValue.Long(decoded, "PlayerId");
            var killerId = ReflectionValue.Long(decoded, "KillerId");
            var heroId = ReflectionValue.Int(decoded, "HeroId");
            var isPlayerDying = _playerIds.Contains(dyingId);
            var isPlayerKiller = _playerIds.Contains(killerId) && killerId != dyingId;
            if (!isPlayerDying && heroId > 0)
                RegisterMonster(dyingId, heroId);

            var dyingName = EntityName(dyingId);
            var killerName = killerId > 0 ? EntityName(killerId) : "系统/效果";
            var monsterImg = !isPlayerDying && heroId > 0
                ? _assets.Monster(heroId, _config.MonsterAssets(heroId))
                : "";

            if (isPlayerDying)
            {
                _playerDeathsSoFar[dyingId] = _playerDeathsSoFar.GetValueOrDefault(dyingId) + 1;
            }

            if (isPlayerKiller)
            {
                EnsureRound(round, frame.Index).KillCount++;
                if (_activeSubSpan is not null) _activeSubSpan.KillsAccum++;
            }
            else if (isPlayerDying && _activeSubSpan is not null)
            {
                _activeSubSpan.DeathsAccum++;
            }

            var isPlayerDeathEvent = isPlayerDying && !isPlayerKiller;
            var ownerId = isPlayerDeathEvent
                ? dyingId
                : (isPlayerKiller ? killerId : (isPlayerDying ? dyingId : 0));
            AddEvent(
                frame,
                round,
                ownerId != 0 ? LaneOf(ownerId) : "system",
                ownerId,
                isPlayerDeathEvent ? "death" : "kill",
                isRoutine: false,
                targetId: isPlayerDeathEvent ? killerId : dyingId,
                targetHeroId: isPlayerDeathEvent ? 0 : heroId,
                targetAvatarPath: monsterImg,
                title: isPlayerDying ? $"玩家倒地 · {dyingName}" : $"击败 {dyingName}",
                detail: isPlayerDying
                    ? $"{dyingName} 被 {killerName} 击倒进入休整"
                    : $"{killerName} 击杀了 {dyingName}",
                iconPath: monsterImg,
                iconKey: "monster",
                spanId: _activeSubSpan?.Span.Id);
        }

        private void HandleMonsterRefresh(ProtocolFrame frame, object? decoded, int round)
        {
            var msg = decoded ?? _protocol.TryDecode(1018, frame.ReadPayload());
            if (msg is null) return;
            var monster = ReflectionValue.Get(msg, "Monster");
            if (monster is null) return;
            var id = ReflectionValue.Long(monster, "Id");
            var hero = ReflectionValue.Get(monster, "Hero");
            var heroId = ReflectionValue.Int(hero, "HeroId");
            var hp = ReflectionValue.Int(hero, "Hp");
            var atk = ReflectionValue.Int(hero, "Attack");
            var def = ReflectionValue.Int(hero, "Defense");
            RegisterMonster(id, heroId);
            RegisterHeroBuffs(hero);
            RegisterCardItems(id, ReflectionValue.Get(hero, "Cards"));
            var mName = _config.Monster(heroId);
            var mImg = _assets.Monster(heroId, _config.MonsterAssets(heroId));
            AddEvent(
                frame,
                round,
                "system",
                0,
                "event",
                isRoutine: false,
                targetId: id,
                targetHeroId: heroId,
                targetAvatarPath: mImg,
                title: $"怪物登场 · {mName}",
                detail: $"场上刷出「{mName}」（HP {hp} / 攻 {atk} / 防 {def}）",
                iconPath: mImg,
                iconKey: "monster",
                spanId: _activeSubSpan?.Span.Id);
        }

        private void HandleProgressChange(ProtocolFrame frame, int round)
        {
            var msg = _protocol.TryDecode(1071, frame.ReadPayload());
            if (msg is null) return;
            var cur = ReflectionValue.Int(msg, "Progress");
            var max = ReflectionValue.Int(msg, "MaxProgress");
            AddEvent(
                frame,
                round,
                "system",
                0,
                "mission",
                isRoutine: false,
                title: $"战局进度 {cur}/{max}",
                detail: $"副本/战局进度推进至 {cur} / {max}",
                iconKey: "mission");
        }

        private void HandleMission(ProtocolFrame frame, int round)
        {
            var msg = _protocol.TryDecode(frame.CmdId, frame.ReadPayload());
            if (msg is null) return;
            var mission = ReflectionValue.Get(msg, "Mission");
            var actorId = frame.CmdId == 1122
                ? ReflectionValue.Long(msg, "PlayerId")
                : ReflectionValue.Long(mission, "LastProgressPlayerId");
            var missionId = ReflectionValue.Int(mission, frame.CmdId == 1122 ? "SwordMissionId" : "MissionId");
            var state = ReflectionValue.Text(mission, frame.CmdId == 1122 ? "State" : "MissionState");
            var stateLabel = state switch
            {
                "Accept" => "接取任务",
                "Complete" => "完成任务",
                "Remove" => "任务移除",
                "Failed" => "任务失败",
                _ => state
            };
            var kindName = frame.CmdId == 1122 ? "剑徽试炼" : "地图任务";
            AddEvent(
                frame,
                round,
                LaneOf(actorId),
                _playerIds.Contains(actorId) ? actorId : 0,
                "mission",
                isRoutine: false,
                title: $"{kindName} · {stateLabel}",
                detail: $"{(_playerIds.Contains(actorId) ? EntityName(actorId) + " " : "")}{kindName} #{missionId} {stateLabel}",
                iconKey: "mission",
                spanId: _activeSubSpan?.Span.Id);
        }

        private void HandleMapEvent(ProtocolFrame frame, int round)
        {
            var msg = _protocol.TryDecode(1055, frame.ReadPayload());
            if (msg is null) return;
            var eventId = ReflectionValue.Int(msg, "EventId");
            if (eventId <= 0) return;
            var name = _config.Card(eventId);
            AddEvent(
                frame,
                round,
                "system",
                0,
                "event",
                isRoutine: false,
                title: $"全局地图事件《{name}》",
                detail: $"本轮触发全局地图事件：《{name}》",
                iconPath: EventIcon("event"),
                iconKey: "mission");
        }

        private void HandleSayPhrase(ProtocolFrame frame, int round)
        {
            var msg = _protocol.TryDecode(1098, frame.ReadPayload());
            if (msg is null) return;
            var phrase = ReflectionValue.Get(msg, "Phrase");
            if (phrase is null) return;
            var activeId = ReflectionValue.Long(phrase, "ActivePlayerId");
            var passiveId = ReflectionValue.Long(phrase, "PassivePlayerId");
            var type = ReflectionValue.Text(phrase, "TriggerType");
            var phraseName = type switch
            {
                "TransferGold" => "发送「谢谢老板 / 转账语音」",
                "GiveCard" => "发送「赠牌致谢语音」",
                "CureFriend" => "发送「治疗队友语音」",
                "KillBoss" => "发送「斩杀首领语音」",
                _ => $"快捷短语 ({type})"
            };
            AddEvent(
                frame,
                round,
                LaneOf(activeId),
                activeId,
                "chat",
                isRoutine: false,
                targetId: passiveId,
                title: phraseName,
                detail: $"{EntityName(activeId)} {(passiveId > 0 ? $"向 {EntityName(passiveId)} " : "")}{phraseName}",
                iconKey: "turn",
                spanId: _activeSubSpan?.Span.Id);
        }

        private void HandleRoomHeroCardChange(ProtocolFrame frame, int round)
        {
            var msg = _protocol.TryDecode(1109, frame.ReadPayload());
            if (msg is null) return;
            var playerId = ReflectionValue.Long(msg, "PlayerId");
            var cardsObj = ReflectionValue.Get(msg, "Cards");
            RegisterCardItems(playerId, cardsObj);
            var cardIds = ReflectionValue.Items(cardsObj)
                .Select(c => ReflectionValue.Int(c, "CardId"))
                .Where(id => id > 0)
                .ToArray();
            var desc = cardIds.Length > 0
                ? string.Join("、", cardIds.Take(5).Select(id => $"《{_config.Card(id)}》")) + (cardIds.Length > 5 ? $" 等{cardIds.Length}张" : "")
                : "手牌同步";
            AddEvent(
                frame,
                round,
                LaneOf(playerId),
                playerId,
                "system",
                isRoutine: true,
                title: $"手牌数量同步（{cardIds.Length} 张）",
                detail: $"{EntityName(playerId)} 当前持有手牌：{desc}",
                iconKey: "card",
                spanId: _activeSubSpan?.Span.Id,
                cardId: cardIds.FirstOrDefault());
        }

        private void HandleMiscGameplayFrame(ProtocolFrame frame, int round, long fallbackPlayerId, object? decoded)
        {
            decoded ??= _protocol.TryDecode(frame.CmdId, frame.ReadPayload());
            if (decoded is null) return;
            var playerId = ReflectionValue.Long(decoded, "PlayerId");
            if (playerId == 0) playerId = fallbackPlayerId;

            switch (frame.CmdId)
            {
                case 5050: // RollGoldS2C
                {
                    var pt = ReflectionValue.Int(decoded, "Point");
                    AddEvent(frame, round, LaneOf(_currentTurnPlayerId), _currentTurnPlayerId, "gold", false,
                        title: pt > 0 ? $"摇星币地块掷出 {pt} 点" : "触发摇星币地块",
                        detail: $"{EntityName(_currentTurnPlayerId)} 在摇星币地块结算" + (pt > 0 ? $"（点数 {pt}）" : ""),
                        iconKey: "starCoin", spanId: _activeSubSpan?.Span.Id);
                    break;
                }
                case 5052: // EventThrowDiceS2C
                case 5060: // BombThrowDiceS2C
                case 5084: // GambleThrowDicS2C
                {
                    var pt = ReflectionValue.Int(decoded, "Point");
                    var label = frame.CmdId == 5052 ? "事件判定骰" : frame.CmdId == 5060 ? "炸弹判定骰" : "博弈赌骰";
                    AddEvent(frame, round, LaneOf(playerId), playerId, "dice", false,
                        title: $"{label} · {pt} 点",
                        detail: $"{EntityName(playerId)} 投掷{label}：{pt} 点",
                        iconKey: "event", spanId: _activeSubSpan?.Span.Id, diceValues: pt > 0 ? [pt] : []);
                    break;
                }
                case 5068: // ThrowDiceResultS2C
                {
                    var pt = ReflectionValue.Int(decoded, "Point");
                    var max = ReflectionValue.Int(decoded, "MaxPoint");
                    AddEvent(frame, round, LaneOf(playerId), playerId, "dice", false,
                        title: $"比拼掷骰 {pt}/{max}",
                        detail: $"{EntityName(playerId)} 掷骰结果 {pt}（最大点数 {max}）",
                        iconKey: "turn", spanId: _activeSubSpan?.Span.Id, diceValues: pt > 0 ? [pt] : []);
                    break;
                }
                case 5054: // TriggerEventS2C
                {
                    var evId = ReflectionValue.Int(decoded, "EventId");
                    var evName = _config.Card(evId);
                    AddEvent(frame, round, LaneOf(playerId), playerId, "event", false,
                        title: $"触发事件《{evName}》",
                        detail: $"{EntityName(playerId)} 触发效果事件《{evName}》",
                        iconPath: CardImage(evId), iconKey: "event", spanId: _activeSubSpan?.Span.Id);
                    break;
                }
                case 5076: // AbandonCardS2C
                {
                    var rawUids = ReflectionValue.Items(ReflectionValue.Get(decoded, "CardUniqueIds"))
                        .Select(Convert.ToInt32)
                        .ToArray();
                    if (rawUids.Length == 0)
                    {
                        rawUids = ReflectionValue.Items(ReflectionValue.Get(decoded, "Cards"))
                            .Select(Convert.ToInt32)
                            .ToArray();
                    }
                    var resolvedIds = rawUids
                        .Select(uid => ResolveCardConfigId(playerId, uid))
                        .Where(cid => cid > 0)
                        .ToArray();
                    var cardList = resolvedIds.Length > 0
                        ? string.Join("、", resolvedIds.Select(cid => $"《{_config.Card(cid)}》"))
                        : "";
                    AddEvent(frame, round, LaneOf(playerId), playerId, "card", false,
                        title: resolvedIds.Length > 0 ? $"弃牌结算（{resolvedIds.Length} 张）" : "弃牌结算",
                        detail: cardList.Length > 0
                            ? $"{EntityName(playerId)} 回合末弃置手牌：{cardList}"
                            : $"{EntityName(playerId)} 完成回合末弃牌",
                        iconPath: resolvedIds.Length > 0 ? CardImage(resolvedIds[0]) : "",
                        iconKey: "card",
                        spanId: _activeSubSpan?.Span.Id,
                        cardId: resolvedIds.FirstOrDefault());
                    break;
                }
                case 5078: // StopOrContinueS2C
                {
                    var stop = ReflectionValue.Bool(decoded, "Stop");
                    AddEvent(frame, round, LaneOf(playerId), playerId, "move", false,
                        title: stop ? "补给站选择停留" : "补给站继续前进",
                        detail: $"{EntityName(playerId)} {(stop ? "停在当前站点" : "选择继续移动")}",
                        iconKey: "move", spanId: _activeSubSpan?.Span.Id);
                    break;
                }
                case 5214: // MonsterPursuitS2C
                    AddEvent(frame, round, LaneOf(playerId), playerId, "battle", false,
                        title: "怪物追击判定",
                        detail: $"{EntityName(playerId)} 触发怪物追击（{(ReflectionValue.Bool(decoded, "Exit") ? "脱离追击" : "迎战/被拦停")}）",
                        iconKey: "monster", spanId: _activeSubSpan?.Span.Id);
                    break;
                case 1019: // MovePointBuffS2C
                {
                    var mp = ReflectionValue.Int(decoded, "MovePoint");
                    AddEvent(frame, round, LaneOf(playerId), playerId, "move", false,
                        title: $"移动步数修正 → {mp}",
                        detail: $"{EntityName(playerId)} 剩余/修正移动点数：{mp}",
                        iconKey: "move", spanId: _activeSubSpan?.Span.Id);
                    break;
                }
                case 1118: // BuildingChangeS2C
                case 1119: // LandTypeChangeS2C
                {
                    var isLand = frame.CmdId == 1119;
                    var oldT = ReflectionValue.Int(decoded, "OldLandType");
                    var newT = ReflectionValue.Int(decoded, "NewLandType");
                    if (isLand)
                    {
                        var nodeId = ReflectionValue.Int(decoded, "NodeId");
                        if (nodeId > 0 && newT > 0) _landTypes[nodeId] = newT;
                    }
                    AddEvent(frame, round, LaneOf(playerId), _playerIds.Contains(playerId) ? playerId : 0, "event", false,
                        title: isLand ? $"地块变为「{_config.Land(newT)}」" : "地图建筑变化",
                        detail: isLand
                            ? $"{EntityName(playerId)} 将节点地块从「{_config.Land(oldT)}」改为「{_config.Land(newT)}」"
                            : $"{EntityName(playerId)} 触发地图建筑变动",
                        iconKey: "mission", spanId: _activeSubSpan?.Span.Id, landType: newT);
                    break;
                }
                case 1049: // PlayerOnlineS2C
                {
                    var online = ReflectionValue.Bool(decoded, "IsOnline");
                    AddEvent(frame, round, LaneOf(playerId), playerId, "system", false,
                        title: online ? "玩家重连上线" : "玩家离线/托管",
                        detail: $"{EntityName(playerId)} {(online ? "已重新连接对局" : "暂时掉线/由系统托管")}",
                        iconKey: "turn");
                    break;
                }
                case 1077: // KillMessageS2C
                {
                    var atk = ReflectionValue.Long(decoded, "AttackerId");
                    var def = ReflectionValue.Long(decoded, "DefenderId");
                    AddEvent(frame, round, LaneOf(atk), _playerIds.Contains(atk) ? atk : 0, "kill", false,
                        targetId: def,
                        title: $"击杀播报：{EntityName(atk)} → {EntityName(def)}",
                        detail: $"{EntityName(atk)} 击杀了 {EntityName(def)}",
                        iconKey: "monster", spanId: _activeSubSpan?.Span.Id);
                    break;
                }
                default:
                    AddEvent(frame, round, LaneOf(playerId), _playerIds.Contains(playerId) ? playerId : 0, "system", true,
                        title: _protocol.MessageName(frame.CmdId),
                        detail: $"{EntityName(playerId)} 触发 {_protocol.MessageName(frame.CmdId)}",
                        iconKey: "turn", spanId: _activeSubSpan?.Span.Id);
                    break;
            }
        }

        private void HandleFinish(ProtocolFrame frame, object? decoded, int round)
        {
            decoded ??= _protocol.TryDecode(1016, frame.ReadPayload());
            CloseSubSpan(frame.Index);
            CloseTurnSpan(frame.Index);
            var winner = ReflectionValue.Long(decoded, "Winer");
            var resultLabel = !string.IsNullOrEmpty(_resultText) ? _resultText : _owner.LocalizeResult(winner);
            var winnerLabel = !string.IsNullOrEmpty(_winnerText) ? _winnerText : _owner.LocalizeWinner(winner);
            AddEvent(
                frame,
                round,
                "system",
                0,
                "turn",
                isRoutine: false,
                title: "对局终局结算",
                detail: $"对局正式结束，{resultLabel}（{winnerLabel}）",
                iconPath: EventIcon("finish"),
                iconKey: "turn");
        }

        private void CaptureSnapshot(int frameIndex, int round, long activePlayerId, object? room)
        {
            if (room is null) return;
            var state = new TimelineSnapshotState
            {
                FrameIndex = frameIndex,
                Round = round,
                ActivePlayerId = activePlayerId,
                AliveMonsters = ReflectionValue.Items(ReflectionValue.Get(room, "Monsters"))
                    .Count(m => ReflectionValue.Int(ReflectionValue.Get(m, "Hero"), "Hp") > 0)
            };

            foreach (var p in ReflectionValue.Items(ReflectionValue.Get(room, "Players")))
            {
                var pid = ReflectionValue.Long(p, "Id");
                var hero = ReflectionValue.Get(p, "Hero");
                if (pid == 0 || hero is null) continue;
                var cond = ReflectionValue.Get(hero, "Cond");
                var nodeId = ReflectionValue.Int(hero, "NodeId");
                var landType = _landTypes.GetValueOrDefault(nodeId);
                var atkEval = EvaluateHeroAttack(hero);
                var buffIds = ReflectionValue.Items(ReflectionValue.Get(hero, "Buffs"))
                    .Select(entry => ReflectionValue.Int(ReflectionValue.Get(entry, "Value"), "BuffId"))
                    .Where(id => id > 0)
                    .Distinct()
                    .ToArray();

                state.Players.Add(new TimelinePlayerState
                {
                    PlayerId = pid,
                    Hp = ReflectionValue.Int(hero, "Hp"),
                    MaxHp = ReflectionValue.Int(hero, "MaxHp"),
                    Gold = ReflectionValue.Int(hero, "Gold"),
                    Attack = atkEval.TotalAttack,
                    BaseAttack = atkEval.BaseAttack,
                    RelicAttackBonus = atkEval.BonusAttack,
                    Defense = ReadHeroPanelDefense(hero),
                    NodeId = nodeId,
                    LandType = landType,
                    LandName = landType > 0 ? _config.Land(landType) : "",
                    HandCardCount = ReflectionValue.Items(ReflectionValue.Get(hero, "Cards")).Count(),
                    RelicCount = ReflectionValue.Items(ReflectionValue.Get(hero, "SelectRelics"))
                        .Count(x => ReflectionValue.Bool(x, "Value")),
                    Kills = ReadCondKills(cond),
                    Deaths = Math.Max(ReadCondDeaths(cond), _playerDeathsSoFar.GetValueOrDefault(pid)),
                    BuffIds = buffIds,
                    BuffNames = buffIds.Select(_config.Buff).ToArray()
                });
            }

            Timeline.Snapshots.Add(state);
        }

        private void RegisterRoomEntities(object? room)
        {
            if (room is null) return;
            foreach (var land in ReflectionValue.Items(ReflectionValue.Get(room, "Lands")))
            {
                var nodeId = ReflectionValue.Int(land, "Key");
                var lt = ReflectionValue.Int(ReflectionValue.Get(land, "Value"), "LandType");
                if (nodeId > 0 && lt > 0) _landTypes[nodeId] = lt;
            }
            foreach (var player in ReflectionValue.Items(ReflectionValue.Get(room, "Players")))
            {
                var pid = ReflectionValue.Long(player, "Id");
                var hero = ReflectionValue.Get(player, "Hero");
                RegisterHeroBuffs(hero);
                RegisterCardItems(pid, ReflectionValue.Get(hero, "Cards"));
            }
            foreach (var monster in ReflectionValue.Items(ReflectionValue.Get(room, "Monsters")))
            {
                var id = ReflectionValue.Long(monster, "Id");
                var hero = ReflectionValue.Get(monster, "Hero");
                var heroId = ReflectionValue.Int(hero, "HeroId");
                if (id != 0 && heroId > 0) RegisterMonster(id, heroId);
                RegisterHeroBuffs(hero);
                RegisterCardItems(id, ReflectionValue.Get(hero, "Cards"));
            }
        }

        private void RegisterMonster(long entityId, int heroId)
        {
            if (entityId == 0 || heroId <= 0 || _playerIds.Contains(entityId)) return;
            if (_monsters.ContainsKey(entityId)) return;
            var name = _config.Monster(heroId);
            var img = _assets.Monster(heroId, _config.MonsterAssets(heroId));
            _monsters[entityId] = new MonsterMeta(heroId, name, img);
        }

        private TimelineRoundSegment EnsureRound(int round, int startFrame)
        {
            if (_roundMap.TryGetValue(round, out var existing))
            {
                if (startFrame < existing.StartFrame) existing.StartFrame = startFrame;
                if (startFrame > existing.EndFrame) existing.EndFrame = startFrame;
                return existing;
            }
            var seg = new TimelineRoundSegment
            {
                Round = round,
                StartFrame = startFrame,
                EndFrame = startFrame
            };
            _roundMap[round] = seg;
            return seg;
        }

        private void CloseRound(int round, int endFrame)
        {
            if (_roundMap.TryGetValue(round, out var seg) && endFrame >= seg.StartFrame)
                seg.EndFrame = Math.Max(seg.EndFrame, endFrame);
        }

        private TimelineActionSpan OpenSubSpan(int frameIndex, long playerId, string category, string title, string iconPath = "", string iconKey = "")
        {
            CloseSubSpan(Math.Max(0, frameIndex - 1));
            var ownerId = _playerIds.Contains(playerId) ? playerId : _currentTurnPlayerId;
            var span = new TimelineActionSpan
            {
                Id = $"span-{_nextSpanSeq++}",
                Level = 1,
                Lane = LaneOf(ownerId),
                PlayerId = ownerId,
                Round = _currentRound,
                StartFrame = frameIndex,
                EndFrame = frameIndex,
                Category = category,
                Title = title,
                IconPath = iconPath,
                IconKey = iconKey
            };
            Timeline.Spans.Add(span);
            _activeSubSpan = new ActiveSubSpan { Span = span };
            return span;
        }

        private void CloseSubSpan(int endFrame)
        {
            if (_activeSubSpan is null) return;
            var sub = _activeSubSpan;
            sub.Span.EndFrame = Math.Max(sub.Span.StartFrame, endFrame);
            if (string.IsNullOrEmpty(sub.Span.Subtitle))
            {
                var parts = new List<string>();
                if ((sub.DamageAccum ?? 0) > 0)
                    parts.Add($"伤害 {sub.DamageAccum}（有效 {sub.EffectiveDamageAccum}）");
                if (sub.DamageTakenAccum > 0) parts.Add($"承伤 {sub.DamageTakenAccum}");
                if (sub.KillsAccum > 0) parts.Add($"击杀 ×{sub.KillsAccum}");
                if (sub.DeathsAccum > 0) parts.Add($"倒地 ×{sub.DeathsAccum}");
                if (sub.TransferAccum > 0) parts.Add($"分红转账 +{sub.TransferAccum}");
                if (sub.GoldSpentAccum > 0) parts.Add($"消费 {sub.GoldSpentAccum} 星币");
                if (!string.IsNullOrEmpty(sub.Highlight)) parts.Add(sub.Highlight);
                sub.Span.Subtitle = string.Join(" · ", parts);
            }
            _activeSubSpan = null;
        }

        private void CloseTurnSpan(int endFrame)
        {
            if (_activeTurnSpan is null) return;
            _activeTurnSpan.EndFrame = Math.Max(_activeTurnSpan.StartFrame, endFrame);
            _activeTurnSpan = null;
        }

        private void AttachTarget(TimelineActionSpan span, long targetId)
        {
            if (targetId == 0) return;
            span.TargetId = targetId;
            if (_monsters.TryGetValue(targetId, out var meta))
            {
                span.TargetHeroId = meta.HeroId;
                span.TargetAvatarPath = meta.ImagePath;
            }
        }

        private void AddEvent(
            ProtocolFrame frame,
            int round,
            string lane,
            long playerId,
            string category,
            bool isRoutine,
            string title,
            string detail,
            long targetId = 0,
            int targetHeroId = 0,
            string targetAvatarPath = "",
            string iconPath = "",
            string iconKey = "",
            string? spanId = null,
            int damageDealt = 0,
            int effectiveDamageDealt = 0,
            int damageTaken = 0,
            int healAmount = 0,
            int goldDelta = 0,
            int transferAmount = 0,
            int[]? diceValues = null,
            int cardId = 0,
            int skillId = 0,
            int relicId = 0,
            int buffId = 0,
            int landType = 0)
        {
            if (targetId != 0 && targetHeroId == 0 && _monsters.TryGetValue(targetId, out var m))
            {
                targetHeroId = m.HeroId;
                if (targetAvatarPath.Length == 0) targetAvatarPath = m.ImagePath;
            }

            if (_activeTurnSpan is not null && frame.Index > _activeTurnSpan.EndFrame)
                _activeTurnSpan.EndFrame = frame.Index;
            if (_activeSubSpan is not null && frame.Index > _activeSubSpan.Span.EndFrame)
                _activeSubSpan.Span.EndFrame = frame.Index;

            var seg = EnsureRound(round, frame.Index);
            if (!isRoutine) seg.EventCount++;

            Timeline.Events.Add(new TimelineFrameEvent
            {
                Id = _nextEventId++,
                FrameIndex = frame.Index,
                CmdId = frame.CmdId,
                MessageName = _protocol.MessageName(frame.CmdId),
                Round = round,
                Lane = lane,
                PlayerId = playerId,
                PlayerName = playerId != 0 ? EntityName(playerId) : "系统",
                TargetId = targetId,
                TargetName = targetId != 0 ? EntityName(targetId) : "",
                TargetHeroId = targetHeroId,
                TargetAvatarPath = targetAvatarPath,
                Category = category,
                IsRoutine = isRoutine,
                Title = title,
                Detail = detail,
                IconPath = iconPath,
                IconKey = iconKey,
                SpanId = spanId,
                DamageDealt = damageDealt,
                EffectiveDamageDealt = effectiveDamageDealt,
                DamageTaken = damageTaken,
                HealAmount = healAmount,
                GoldDelta = goldDelta,
                TransferAmount = transferAmount,
                DiceValues = diceValues ?? [],
                CardId = cardId,
                SkillId = skillId,
                RelicId = relicId,
                BuffId = buffId,
                LandType = landType
            });
        }

        private string LaneOf(long playerId)
            => _playerIds.Contains(playerId) ? "player" : "system";

        private string EntityName(long id)
        {
            if (id == 0) return "系统";
            if (_playerNames.TryGetValue(id, out var p)) return p;
            if (_monsters.TryGetValue(id, out var m)) return m.Name;
            return $"单位 {id}";
        }

        private string EventIcon(string key) => _owner.EventIcon(key);

        private string CardImage(int cardId)
        {
            if (cardId <= 0) return "";
            var path = _assets.Named(_config.CardAssets(cardId));
            return path.Length > 0 ? path : _assets.Card(cardId);
        }

        private static long NonZeroLong(long first, long fallback) => first != 0 ? first : fallback;

        private static string NormalizeCause(string raw) => raw switch
        {
            "Battle" or "battle" => "battle",
            "Skill" or "skill" => "skill",
            "Card" or "card" => "card",
            "ShopBuy" or "shop_buy" => "shop_buy",
            "ShopOpen" or "shop_open" => "shop_open",
            "HeroBuff" or "heroBuff" => "heroBuff",
            "LandBuff" or "landBuff" => "landBuff",
            "Land" or "land" => "land",
            "Event" or "event" => "event",
            "Destiny" or "destiny" => "destiny",
            "Divination" or "divination" => "divination",
            "MapEvent" or "map_event" => "map_event",
            "BombDie" or "bomb_die" => "bomb_die",
            "RoundAward" or "round_award" => "round_award",
            "RoundEnd" or "round_end" => "round_end",
            "SelectRelic" or "select_relic" => "select_relic",
            "Mission" or "mission" => "mission",
            "BountyKill" or "bounty_kill" => "bounty_kill",
            "BountyDefend" or "bounty_defend" => "bounty_defend",
            "Building" or "building" => "building",
            _ => raw
        };

        private string DescribeCause(string causeSource, long causeId) => causeSource switch
        {
            "battle" => "战斗交锋",
            "skill" => causeId > 0 ? $"技能《{_config.Skill((int)causeId)}》" : "角色技能",
            "card" => causeId > 0 ? $"卡牌《{_config.Card((int)causeId)}》" : "效果卡牌",
            "shop_buy" => "商店交易",
            "shop_open" => "打开商店",
            "heroBuff" => causeId > 0 && _buffByUniqueId.TryGetValue(causeId, out var buffId) && buffId > 0
                ? $"状态《{_config.Buff(buffId)}》"
                : causeId > 0 ? "角色状态" : "角色 Buff",
            "landBuff" => "地块效果",
            "land" => causeId > 0 ? _config.Land((int)causeId) : "地块触发",
            "event" => causeId > 0 ? $"事件《{_config.Card((int)causeId)}》" : "随机事件",
            "destiny" => "命运事件",
            "divination" => "占卜事件",
            "map_event" => causeId > 0 ? $"地图事件《{_config.Card((int)causeId)}》" : "地图事件",
            "bomb_die" => "炸弹引爆",
            "round_award" => "回合奖励",
            "round_end" => "回合结算",
            "select_relic" => "筹码效果",
            "mission" => "任务奖励",
            "bounty_kill" => "击杀悬赏",
            "bounty_defend" => "防卫赏金",
            "building" => "建筑效果",
            _ => ""
        };

        private static string ClassifyDamageTerm(string causeSource, int damageType) => causeSource switch
        {
            "battle" => "战斗",
            "skill" => "技能",
            "card" => "卡牌",
            "land" or "event" or "map_event" or "destiny" or "divination" => "地块/事件",
            "heroBuff" or "landBuff" or "bomb_die" or "building" => "状态/机制",
            _ => damageType switch
            {
                7 => "战斗",
                1 => "技能",
                2 => "卡牌",
                3 or 4 or 5 or 6 or 11 => "地块/事件",
                _ => "其他"
            }
        };
    }
}
