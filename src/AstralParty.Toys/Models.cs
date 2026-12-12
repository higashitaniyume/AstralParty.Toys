using System.Collections.ObjectModel;

namespace AstralParty.Toys;

public sealed class ReplayReport : IDisposable
{
    private ReplayPayloadStore? _payloadStore;
    private IDisposable? _payloadLease;

    internal void RetainPayloads(ReplayPayloadStore store)
    {
        _payloadLease = store.Acquire();
        if (_payloadLease is not null) _payloadStore = store;
    }

    // 帧详情和导出开始时各自取得引用。切换报告不会中断已经开始的读操作。
    internal IDisposable? AcquireFrameLease() => _payloadStore?.Acquire();
    public void Dispose() => Interlocked.Exchange(ref _payloadLease, null)?.Dispose();

    public string FilePath { get; init; } = "";
    public string FileName { get; init; } = "";
    public string FileSizeText { get; init; } = "";
    public string Sha256 { get; init; } = "";
    public string ReplayId { get; set; } = "—";
    public string GameVersion { get; set; } = "—";
    public long RoomId { get; set; }
    public int RoomServerId { get; set; }
    public int MapId { get; set; }
    public string MapName { get; set; } = "未知地图";
    public string MapImagePath { get; set; } = "";
    public int MapType { get; set; }
    public int Difficulty { get; set; }
    public int RoundCount { get; set; }
    public int TurnCount { get; set; }
    public int FrameCount { get; set; }
    public int CommandTypeCount { get; set; }
    public int PlayerDeaths { get; set; }
    public int GameProgress { get; set; }
    public int GameMaxProgress { get; set; }
    public string StartTimeText { get; set; } = "—";
    public string FinishTimeText { get; set; } = "—";
    public string DurationText { get; set; } = "—";
    public string ResultText { get; set; } = "未知";
    public string WinnerText { get; set; } = "—";
    public string BossName { get; set; } = "—";
    public string AwardsText { get; set; } = "—";
    public int WarningCount { get; set; }
    public ObservableCollection<PlayerSummary> Players { get; } = [];
    public ObservableCollection<TimelineEvent> Events { get; } = [];
    public ObservableCollection<RelicRecord> Relics { get; } = [];
    public ObservableCollection<ShopRecord> Shops { get; } = [];
    /// <summary>按玩家、按回合边界快照归集的表现曲线；旧回放可能为空。</summary>
    public ObservableCollection<PlayerPerformance> Performance { get; } = [];
    /// <summary>本局在快照中观测到的怪物；按实体 ID 合并，死亡由 ReplayDieS2C 回填。</summary>
    public ObservableCollection<MonsterRecord> Monsters { get; } = [];
    /// <summary>玩家从其他节点踩中“刷怪地块”（LandType 19）的快照记录。</summary>
    public ObservableCollection<MonsterTileStep> MonsterTileSteps { get; } = [];
    public ObservableCollection<ProtocolFrame> Frames { get; } = [];
    public ObservableCollection<StatItem> CommandStats { get; } = [];
    public ObservableCollection<StatItem> ActionStats { get; } = [];
    public ObservableCollection<StatItem> RelicQualityStats { get; } = [];
    public ObservableCollection<string> Warnings { get; } = [];
    public Dictionary<string, string> UiAssets { get; } = new(StringComparer.OrdinalIgnoreCase);
    /// <summary>帧级全量时间轴：回合边界、行动/战斗/商店等语义片段、全量帧事件与回合快照。</summary>
    public ReplayTimeline Timeline { get; set; } = new();

    public string ProgressText => GameMaxProgress > 0 ? $"{GameProgress} / {GameMaxProgress}" : "—";
    public string RoomText => RoomId == 0 ? "—" : $"{RoomId} · 服务器 {RoomServerId}";
    public string FormatText => $"{FrameCount:N0} 帧 · {CommandTypeCount} 种命令";
}

public sealed class PlayerSummary
{
    public long Id { get; init; }
    public string Nickname { get; init; } = "";
    public int Slot { get; init; }
    public int AccountLevel { get; init; }
    public int HeroId { get; init; }
    public string HeroName { get; init; } = "未知角色";
    public string AvatarPath { get; init; } = "";
    public string FinalStatus { get; set; } = "未知";
    public int Hp { get; set; }
    public int MaxHp { get; set; }
    public int Gold { get; set; }
    public int Attack { get; set; }
    public int Defense { get; set; }
    public int Damage { get; set; }
    public int Injured { get; set; }
    public int Kills { get; set; }
    public int Deaths { get; set; }
    public int Healing { get; set; }
    public int MovePoints { get; set; }
    public int UsedCards { get; set; }
    public int UsedSkills { get; set; }
    public int TransferGold { get; set; }
    public int ReceivedTransferGold { get; set; }
    public int EffectiveDamage { get; set; }
    public DamageSourceBreakdown DamageTakenSources { get; set; } = new();
    public int BoughtRelics { get; set; }
    public bool FinalBossKill { get; set; }
    public int SelectedRelicCount { get; set; }
    public string SelectedRelicsText { get; set; } = "—";
    public RelicDisplay[] SelectedRelics { get; set; } = [];
    public string HpText => MaxHp > 0 ? $"{Hp} / {MaxHp}" : "—";
    public string CombatText => MaxHp > 0 ? $"{Attack} / {Defense}" : "—";
    public string IdentityText => $"ID {Id} · 槽位 {Slot + 1} · 账号等级 {AccountLevel}";
}

public sealed class DamageSourceBreakdown
{
    public int Battle { get; init; }
    public int Skill { get; init; }
    public int Card { get; init; }
    public int LandEvent { get; init; }
    public int Other { get; init; }
    public int Total => Battle + Skill + Card + LandEvent + Other;
}

public sealed class AttackBonusDetail
{
    public int RelicId { get; init; }
    public string Name { get; init; } = "";
    public int Value { get; init; }
}

public sealed class PlayerPerformance
{
    public long PlayerId { get; init; }
    /// <summary>按回合升序；数值为快照时的累计值，Delta 为相对上一回合的增量。</summary>
    public List<PerformancePoint> Points { get; init; } = [];
    public List<DiceRoll> Dice { get; init; } = [];
}

public sealed class PerformancePoint
{
    public int Round { get; init; }
    public int Damage { get; init; }
    public int EffectiveDamage { get; init; }
    public int Transfer { get; init; }
    public int ReceivedTransfer { get; init; }
    public int Cards { get; init; }
    public int EarnedGold { get; init; }
    public int CurrentGold { get; init; }
    public int Attack { get; init; }
    public int BaseAttack { get; init; }
    public int RelicAttackBonus { get; init; }
    public AttackBonusDetail[] AttackBonusItems { get; init; } = [];
    public int DamageTaken { get; init; }
    public DamageSourceBreakdown DamageTakenSources { get; init; } = new();
    public int Deaths { get; init; }
    public int Kills { get; init; }
    public int DamageDelta { get; init; }
    public int EffectiveDamageDelta { get; init; }
    public int TransferDelta { get; init; }
    public int ReceivedTransferDelta { get; init; }
    public int CardsDelta { get; init; }
    public int EarnedGoldDelta { get; init; }
    public int CurrentGoldDelta { get; init; }
    public int DamageTakenDelta { get; init; }
    public DamageSourceBreakdown DamageTakenDeltaSources { get; init; } = new();
    public int DeathsDelta { get; init; }
    public int KillsDelta { get; init; }
}

public sealed class DiceRoll
{
    public int Round { get; init; }
    /// <summary>骰子类型：move / battle_attack / battle_defense / event</summary>
    public string Kind { get; init; } = "move";
    public int[] Values { get; init; } = [];
    public int MovePoint { get; init; }
    public bool Controlled { get; init; }
}

/// <summary>一只在回放中出现过的怪物。出生信息来自首次出现的回合快照，死亡信息来自 ReplayDieS2C。</summary>
public sealed class MonsterRecord
{
    public long Id { get; init; }
    public int HeroId { get; init; }
    public string MonsterName { get; init; } = "未知怪物";
    public string ImagePath { get; init; } = "";
    public int MonsterIndex { get; set; }
    public int SpawnFrameIndex { get; init; }
    public int SpawnRound { get; init; }
    public int SpawnNodeId { get; init; }
    public int SpawnLandType { get; init; }
    public bool SpawnedOnMonsterTile => SpawnLandType == 19;
    /// <summary>是否可归因到一次“踩中刷怪地块”的快照（同帧出现的新怪物）。</summary>
    public bool SpawnedByMonsterTile { get; set; }
    public int Hp { get; set; }
    public int MaxHp { get; set; }
    public int Attack { get; set; }
    public int Defense { get; set; }
    public int LastFrameIndex { get; set; }
    public int LastRound { get; set; }
    public int LastNodeId { get; set; }
    public int? DeathFrameIndex { get; set; }
    public int? DeathRound { get; set; }
    public long KillerId { get; set; }
    public string KillerName { get; set; } = "";
    public string Status { get; set; } = "存活至结算";
    /// <summary>稳定状态键，供界面选择样式；不受语言影响。</summary>
    public string StatusKey { get; set; } = "alive";
}

/// <summary>一次踩中刷怪地块的快照。连续停留在同一格不会重复计数，离开后再次踩中才计下一次。</summary>
public sealed class MonsterTileStep
{
    public int FrameIndex { get; init; }
    public int Round { get; init; }
    public long PlayerId { get; init; }
    public string PlayerName { get; init; } = "";
    public int NodeId { get; init; }
    /// <summary>同一快照里新出现、可归因到这次踩格的怪物实体。</summary>
    public List<long> MonsterIds { get; } = [];
    public int MonsterCount => MonsterIds.Count;
}

public sealed class EventSelectionOption
{
    public int Id { get; init; }
    public string Name { get; init; } = "";
    public string Description { get; init; } = "";
    public string ImagePath { get; init; } = "";
    public bool Selected { get; init; }
}

public sealed class EventSelectionRecord
{
    public string SkillName { get; init; } = "";
    public int SelectedId { get; init; }
    public string SelectedName { get; init; } = "";
    public EventSelectionOption[] Options { get; init; } = [];
}

public sealed class TimelineEvent
{
    public int FrameIndex { get; init; }
    public int Round { get; init; }
    public long PlayerId { get; init; }
    public string PlayerName { get; init; } = "系统";
    public string Type { get; init; } = "协议";
    public string Title { get; init; } = "";
    public string Description { get; init; } = "";
    public string IconPath { get; init; } = "";
    public EventSelectionRecord? EventSelection { get; init; }
    public string RoundText => Round > 0 ? $"第 {Round} 回合" : "对局";
}

public sealed class RelicDisplay
{
    public int Id { get; init; }
    public string Name { get; init; } = "";
    public string Quality { get; init; } = "";
    public string ImagePath { get; init; } = "";
}

public sealed class RelicRecord
{
    public int FrameIndex { get; init; }
    public int Round { get; init; }
    public long PlayerId { get; init; }
    public string PlayerName { get; init; } = "未知玩家";
    public string HeroName { get; init; } = "未知角色";
    public string Kind { get; init; } = "";
    public int Level { get; init; }
    public int RelicId { get; init; }
    public string RelicName { get; init; } = "";
    public string Quality { get; init; } = "";
    public string OptionsText { get; init; } = "";
    public RelicDisplay[] Options { get; init; } = [];
    public string ImagePath { get; init; } = "";
    public string Source { get; init; } = "来源未记录";
    public string SourceIconPath { get; init; } = "";
    public int RefreshNumber { get; init; }
    public bool IsRefresh { get; init; }
    public string LevelText => Level > 0 ? $"第 {Level} 档" : "—";
    public string RefreshText => IsRefresh ? $"第 {Math.Max(1, RefreshNumber)} 次刷新" : RefreshNumber > 0 ? $"刷新 {RefreshNumber} 次后选择" : "未刷新";
}

/// <summary>
/// 一次商店进店记录：候选卡牌（<see cref="Cards"/>）+ 该次购买结果（<see cref="BoughtText"/>）。
/// 同一候选组会被服务器重复广播，按 Action.Sn 与候选内容去重后合并为一条。
/// </summary>
public sealed class ShopRecord
{
    public int FrameIndex { get; init; }
    public int Round { get; init; }
    public long PlayerId { get; init; }
    public string PlayerName { get; init; } = "未知玩家";
    public string HeroName { get; init; } = "未知角色";
    /// <summary>PVE商店 / PVP商店</summary>
    public string ShopType { get; init; } = "商店";
    public int[] Cards { get; init; } = [];
    public string OptionsText { get; init; } = "";
    public int Price { get; init; }
    public int Discount { get; init; }
    public int FreeCard { get; init; }
    public int FreeCardNum { get; init; }
    /// <summary>逐槽位售出标记：某张卡被买走后对应位置为 true（服务器 Alreadys）。</summary>
    public bool[] Alreadys { get; init; } = [];
    public int[] BuyIndices { get; init; } = [];
    public string BoughtText { get; init; } = "";
    public bool IsClosed { get; init; }
    public bool HasPurchase => BuyIndices.Length > 0;
    public string PriceText => Discount > 0 ? $"{Price}（折后 {Math.Max(0, Price - Discount)}）" : Price > 0 ? $"{Price}" : "—";
    public string SoldOutText => Alreadys.Length > 0 && Alreadys.Any(x => x)
        ? string.Join("、", Alreadys.Select((sold, index) => sold ? $"第{index + 1}格已售出" : "").Where(s => s.Length > 0))
        : "";
    public string PurchaseText => HasPurchase ? BoughtText : IsClosed ? "未购买，关闭商店" : "—";
}

public sealed class ProtocolFrame
{
    private byte[]? _payload;
    private readonly ReplayPayloadStore? _store;
    private readonly int _storedLength;
    private readonly int _storedOffset;

    public ProtocolFrame() => _payload = [];

    internal ProtocolFrame(byte[]? payload, ReplayPayloadStore? store, int length, int storedOffset)
    {
        _payload = payload;
        _store = store;
        _storedLength = length;
        _storedOffset = storedOffset;
    }

    public int Index { get; init; }
    public int Offset { get; init; }
    public int CmdId { get; init; }
    public int PayloadLength => _payload?.Length ?? _storedLength;
    // 保留原有 byte[] 接口。只有显式索取数组才物化且保留，后续修改也会反映在导出中。
    public byte[] Payload
    {
        get
        {
            if (_payload is { } bytes) return bytes;
            var loaded = ReadPayload();
            return Interlocked.CompareExchange(ref _payload, loaded, null) ?? loaded;
        }
        init => _payload = value;
    }

    internal byte[] ReadPayload()
    {
        if (_payload is { } bytes) return bytes;
        var loaded = GC.AllocateUninitializedArray<byte>(_storedLength);
        CopyPayload(0, loaded);
        return loaded;
    }

    internal void CopyPayload(int offset, Span<byte> destination)
    {
        if ((uint)offset > (uint)PayloadLength || destination.Length > PayloadLength - offset)
            throw new ArgumentOutOfRangeException(nameof(offset));
        if (_payload is { } bytes) bytes.AsSpan(offset, destination.Length).CopyTo(destination);
        else _store!.Read(_storedOffset + offset, destination);
    }
    public string MessageName { get; init; } = "未知消息";
    public string OffsetText => $"0x{Offset:X8}";
}

public sealed class StatItem
{
    public string Name { get; init; } = "";
    public int Count { get; init; }
    public double Percent { get; init; }
    public double BarWidth { get; init; }
    public string Detail => $"{Count:N0} · {Percent:P1}";
}

public sealed class ReplayTimeline
{
    public int FrameCount { get; set; }
    public long MatchStartUnix { get; set; }
    public long MatchFinishUnix { get; set; }
    public List<TimelineRoundSegment> Rounds { get; } = [];
    public List<TimelineActionSpan> Spans { get; } = [];
    public List<TimelineFrameEvent> Events { get; } = [];
    public List<TimelineSnapshotState> Snapshots { get; } = [];
}

public sealed class TimelineRoundSegment
{
    public int Round { get; init; }
    public int StartFrame { get; set; }
    public int EndFrame { get; set; }
    public int TurnCount { get; set; }
    public int EventCount { get; set; }
    public int BattleCount { get; set; }
    public int KillCount { get; set; }
    public int DamageTotal { get; set; }
}

public sealed class TimelineActionSpan
{
    public string Id { get; init; } = "";
    /// <summary>0 = 行动回合（Turn），1 = 子阶段片段（战斗/商店/筹码/技能/出牌/移动等）。</summary>
    public int Level { get; init; }
    /// <summary>system | player | monster</summary>
    public string Lane { get; init; } = "player";
    public long PlayerId { get; init; }
    public int Round { get; set; }
    public int StartFrame { get; set; }
    public int EndFrame { get; set; }
    public string Category { get; init; } = "turn";
    public string Title { get; init; } = "";
    public string Subtitle { get; set; } = "";
    public int? TimerSeconds { get; set; }
    public long TargetId { get; set; }
    public int TargetHeroId { get; set; }
    public string TargetAvatarPath { get; set; } = "";
    public string IconPath { get; set; } = "";
    public string IconKey { get; set; } = "";
}

public sealed class TimelineFrameEvent
{
    public int Id { get; init; }
    public int FrameIndex { get; init; }
    public int CmdId { get; init; }
    public string MessageName { get; init; } = "";
    public int Round { get; init; }
    /// <summary>system | player | monster</summary>
    public string Lane { get; init; } = "system";
    public long PlayerId { get; init; }
    public string PlayerName { get; init; } = "";
    public long TargetId { get; init; }
    public string TargetName { get; init; } = "";
    public int TargetHeroId { get; init; }
    public string TargetAvatarPath { get; init; } = "";
    public string Category { get; init; } = "system";
    public bool IsRoutine { get; init; }
    public string Title { get; init; } = "";
    public string Detail { get; init; } = "";
    public string IconPath { get; init; } = "";
    public string IconKey { get; init; } = "";
    public string? SpanId { get; set; }
    public int DamageDealt { get; init; }
    public int EffectiveDamageDealt { get; init; }
    public int DamageTaken { get; init; }
    public int HealAmount { get; init; }
    public int GoldDelta { get; init; }
    public int TransferAmount { get; init; }
    public int[] DiceValues { get; init; } = [];
    public int CardId { get; init; }
    public int SkillId { get; init; }
    public int RelicId { get; init; }
    public int BuffId { get; init; }
    public int LandType { get; init; }
}

public sealed class TimelineSnapshotState
{
    public int FrameIndex { get; init; }
    public int Round { get; init; }
    public long ActivePlayerId { get; init; }
    public int AliveMonsters { get; init; }
    public List<TimelinePlayerState> Players { get; } = [];
}

public sealed class TimelinePlayerState
{
    public long PlayerId { get; init; }
    public int Hp { get; init; }
    public int MaxHp { get; init; }
    public int Gold { get; init; }
    public int Attack { get; init; }
    public int BaseAttack { get; init; }
    public int RelicAttackBonus { get; init; }
    public int Defense { get; init; }
    public int NodeId { get; init; }
    public int LandType { get; init; }
    public string LandName { get; init; } = "";
    public int HandCardCount { get; init; }
    public int RelicCount { get; init; }
    public int Kills { get; init; }
    public int Deaths { get; init; }
    public int[] BuffIds { get; init; } = [];
    public string[] BuffNames { get; init; } = [];
}



