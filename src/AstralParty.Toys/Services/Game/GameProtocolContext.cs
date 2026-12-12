using System.Linq.Expressions;
using System.Reflection;
using System.Runtime.Loader;

namespace AstralParty.Toys.Services.Game;

public sealed class GameProtocolContext
{
    private readonly Assembly _gameAssembly;
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, Func<byte[], object?>> _parsers = new(StringComparer.Ordinal);
    private static readonly HashSet<string> ProtocolDirectories = new(StringComparer.OrdinalIgnoreCase);
    private MethodInfo? _settlementMethod;
    private bool _settlementProbed;

    public static readonly IReadOnlyDictionary<int, string> MessageTypes = new Dictionary<int, string>
    {
        [1001] = "party.protocol.KickS2C",
        [1002] = "party.protocol.PredictActionS2C",
        [1003] = "party.protocol.RunningGameS2C",
        [1007] = "party.protocol.BattleS2C",
        [1011] = "party.protocol.LotteryDrawS2C",
        [1013] = "party.protocol.LandBuffsS2C",
        [1015] = "party.protocol.RoundStartS2C",
        [1016] = "party.protocol.GameFinishS2C",
        [1018] = "party.protocol.MonsterRefreshS2C",
        [1019] = "party.protocol.MovePointBuffS2C",
        [1020] = "party.protocol.ChangeDirS2C",
        [1022] = "party.protocol.GambleChangeS2C",
        [1023] = "party.protocol.HeroBarBoxChangeS2C",
        [1024] = "party.protocol.RoomNotifyS2C",
        [1026] = "party.protocol.ActionStartNotifyS2C",
        [1031] = "party.protocol.NoGambleNotifyS2C",
        [1040] = "party.protocol.UpdateHeroAttrS2C",
        [1043] = "party.protocol.BossSleepS2C",
        [1049] = "party.protocol.PlayerOnlineS2C",
        [1055] = "party.protocol.MapEventS2C",
        [1057] = "party.protocol.MapEventTrainS2C",
        [1069] = "party.protocol.BattlePassInfoS2C",
        [1071] = "party.protocol.GameProgressChangeS2C",
        [1072] = "party.protocol.MapMissionNotifyS2C",
        [1077] = "party.protocol.KillMessageS2C",
        [1078] = "party.protocol.GameScoreChangeS2C",
        [1084] = "party.protocol.MapStatusChangeS2C",
        [1092] = "party.protocol.MapEventCrabS2C",
        [1093] = "party.protocol.PkAfterVoteS2C",
        [1096] = "party.protocol.HeroSkillMoveEffectS2C",
        [1098] = "party.protocol.SayPhraseNotifyS2C",
        [1103] = "party.protocol.DelayProgressMapEventS2C",
        [1109] = "party.protocol.RoomHeroCardChangeS2C",
        [1112] = "party.protocol.SyncRelicsS2C",
        [1113] = "party.protocol.ReplaySnapshotS2C",
        [1114] = "party.protocol.ClueNotifyS2C",
        [1115] = "party.protocol.ReplayDieS2C",
        // 3.3.0 建筑与地块变更推送；命令号来自游戏 RPCMsgManager。
        [1118] = "party.protocol.BuildingChangeS2C",
        [1119] = "party.protocol.LandTypeChangeS2C",
        [1121] = "party.protocol.NotifyTutorialS2C",
        [1122] = "party.protocol.SwordMissionNotifyS2C",
        [1123] = "party.protocol.TrialLevelFinishS2C",
        [1124] = "party.protocol.RelicContendPkS2C",
        [1125] = "party.protocol.RelicContendResultS2C",
        [1126] = "party.protocol.S4ElectionResultS2C",
        [5012] = "party.protocol.ExitRoomS2C",
        [5022] = "party.protocol.ThrowDiceS2C",
        [5028] = "party.protocol.MoveS2C",
        [5030] = "party.protocol.ShopBuyS2C",
        [5034] = "party.protocol.PursuitS2C",
        [5036] = "party.protocol.BattleUseCardS2C",
        [5038] = "party.protocol.BattleThrowDiceS2C",
        [5040] = "party.protocol.BattleChoiceS2C",
        [5042] = "party.protocol.LotteryChoiceS2C",
        [5044] = "party.protocol.MoveAgainS2C",
        [5048] = "party.protocol.AskBattleS2C",
        [5050] = "party.protocol.RollGoldS2C",
        [5052] = "party.protocol.EventThrowDiceS2C",
        [5054] = "party.protocol.TriggerEventS2C",
        [5056] = "party.protocol.UseEffectCardS2C",
        [5060] = "party.protocol.BombThrowDiceS2C",
        [5064] = "party.protocol.LandChoiceTargetS2C",
        [5068] = "party.protocol.ThrowDiceResultS2C",
        [5070] = "party.protocol.TriggerDivinationS2C",
        [5072] = "party.protocol.TriggerDestinyS2C",
        [5074] = "party.protocol.UseQuickCardS2C",
        [5076] = "party.protocol.AbandonCardS2C",
        [5078] = "party.protocol.StopOrContinueS2C",
        [5082] = "party.protocol.StartGambleS2C",
        [5084] = "party.protocol.GambleThrowDicS2C",
        [5212] = "party.protocol.SelectRelicS2C",
        [5214] = "party.protocol.MonsterPursuitS2C",
        [5216] = "party.protocol.PVEShopBuyS2C",
        [5234] = "party.protocol.ReviveTeammateS2C",
        [5238] = "party.protocol.ChatMapMarkersS2C",
        [5250] = "party.protocol.BuyRelicS2C",
        [5260] = "party.protocol.SelectMechanismS2C",
        [5308] = "party.protocol.TimeWastingS2C",
        [5310] = "party.protocol.VoteS2C",
        [5312] = "party.protocol.VoteSelectS2C",
        [5314] = "party.protocol.NotifyStoryS2C",
        [5318] = "party.protocol.SelectEventS2C",
        [5324] = "party.protocol.VendorBuyCardS2C",
        [5378] = "party.protocol.SelectRewardCardS2C",
        [5400] = "party.protocol.BuyPlantS2C",
        [5402] = "party.protocol.SelectPlantCardS2C",
        [5404] = "party.protocol.SelectCardS2C",
        [5406] = "party.protocol.ActivityMissionRewardAllS2C",
        [5408] = "party.protocol.OpenCardPackS2C",
        [5410] = "party.protocol.CardCollectComposeS2C",
        [5412] = "party.protocol.CardCollectAlbumRewardS2C",
        [5414] = "party.protocol.RelicContendS2C",
        [5416] = "party.protocol.RelicContendSelectS2C",
        [5418] = "party.protocol.RelicContendPkEndS2C"
    };

    private static readonly Dictionary<int, string> ShortNames =
        MessageTypes.ToDictionary(x => x.Key, x => x.Value[(x.Value.LastIndexOf('.') + 1)..]);

    public GameProtocolContext(string protocolDirectory)
    {
        protocolDirectory = Path.TrimEndingDirectorySeparator(Path.GetFullPath(protocolDirectory));
        var gamePath = Path.Combine(protocolDirectory, "AstralParty.Runtime.dll");
        if (!File.Exists(gamePath))
            throw new FileNotFoundException("找不到游戏协议程序集 AstralParty.Runtime.dll。", gamePath);

        Assembly? Resolve(AssemblyLoadContext context, AssemblyName name)
        {
            if (name.Name is null || name.Name is "System.Runtime" or "netstandard" or "mscorlib" || name.Name.StartsWith("System."))
                return null;
            var candidate = Path.Combine(protocolDirectory, name.Name + ".dll");
            return File.Exists(candidate) ? context.LoadFromAssemblyPath(candidate) : null;
        }

        // 默认程序集加载上下文与进程同寿命。同一协议目录只注册一次，避免每次打开回放都累积回调。
        lock (ProtocolDirectories)
        {
            if (ProtocolDirectories.Add(protocolDirectory))
                AssemblyLoadContext.Default.Resolving += Resolve;
        }
        _gameAssembly = AssemblyLoadContext.Default.LoadFromAssemblyPath(gamePath);
    }

    public object Decode(string typeName, byte[] payload)
    {
        var parseFrom = _parsers.GetOrAdd(typeName, name =>
        {
            var type = _gameAssembly.GetType(name, throwOnError: true)!;
            var instance = type.GetProperty("Parser", BindingFlags.Public | BindingFlags.Static)?.GetValue(null)
                     ?? throw new InvalidOperationException($"{name} 没有 protobuf Parser。");
            var method = instance.GetType().GetMethod("ParseFrom", [typeof(byte[])])
                ?? throw new InvalidDataException($"无法解码 {name}。");
            var payloadParam = Expression.Parameter(typeof(byte[]), "payload");
            var call = Expression.Call(Expression.Constant(instance), method, payloadParam);
            return Expression.Lambda<Func<byte[], object?>>(
                Expression.Convert(call, typeof(object)), payloadParam).Compile();
        });

        return parseFrom(payload)
               ?? throw new InvalidDataException($"无法解码 {typeName}。");
    }

    public object? TryDecode(int cmdId, byte[] payload)
    {
        if (!MessageTypes.TryGetValue(cmdId, out var typeName) || payload.Length == 0) return null;
        try { return Decode(typeName, payload); }
        catch { return null; }
    }

    /// <summary>
    /// 直接调用游戏自己的 <c>GameLogic.Replay.ReplayLoader.TryParseReplaySettlementOnly</c>。
    /// 与游戏内「本地回放」列表用的是同一个函数，因此结果天然一致：
    /// 解析不出来就意味着游戏列到它会把整个目录删掉。
    /// </summary>
    public bool TryParseSettlement(byte[] bytes, out object? gameFinish, out object? lastSnapshot)
    {
        gameFinish = null;
        lastSnapshot = null;
        if (bytes.Length < 6) return false;

        if (!_settlementProbed)
        {
            _settlementProbed = true;
            _settlementMethod = _gameAssembly
                .GetType("GameLogic.Replay.ReplayLoader", throwOnError: false)
                ?.GetMethod("TryParseReplaySettlementOnly", BindingFlags.Public | BindingFlags.Static,
                    binder: null, types: [typeof(byte[])], modifiers: null);
        }
        if (_settlementMethod is null) return false;

        try
        {
            var tuple = _settlementMethod.Invoke(null, [bytes]);
            if (tuple is null) return false;
            var tupleType = tuple.GetType();
            gameFinish = tupleType.GetField("Item1")?.GetValue(tuple);
            lastSnapshot = tupleType.GetField("Item2")?.GetValue(tuple);
            return gameFinish is not null;
        }
        catch
        {
            return false;
        }
    }

    public string MessageName(int cmdId)
        => ShortNames.TryGetValue(cmdId, out var name) ? name : $"CMD {cmdId}";

    public string FormatFrame(ProtocolFrame frame)
    {
        if (frame.PayloadLength == 0) return "（空载荷）";
        // 未登记的消息只显示十六进制预览，不能为了前 4 KiB 读入整个大载荷。
        var payload = MessageTypes.ContainsKey(frame.CmdId) ? frame.ReadPayload() : null;
        var decoded = payload is null ? null : TryDecode(frame.CmdId, payload);
        if (decoded is not null) return decoded.ToString() ?? "（已解码，无可显示字段）";

        var length = Math.Min(4096, frame.PayloadLength);
        var truncated = frame.PayloadLength > length;
        var prefix = truncated ? $"未注册的消息类型。原始十六进制（前 {length} 字节）：\n" : "未注册的消息类型。原始十六进制：\n";
        var suffix = truncated ? $"\n\n已省略 {frame.PayloadLength - length:N0} 字节。" : "";
        // 直接写入最后的字符串。4 KiB 的预览无需 4096 个两字符子串和一份中间十六进制字符串。
        return string.Create(prefix.Length + length * 3 - 1 + suffix.Length,
            (frame, payload, length, prefix, suffix), static (destination, state) =>
            {
                const string digits = "0123456789ABCDEF";
                Span<byte> preview = stackalloc byte[state.length];
                if (state.payload is null) state.frame.CopyPayload(0, preview);
                else state.payload.AsSpan(0, state.length).CopyTo(preview);
                state.prefix.AsSpan().CopyTo(destination);
                int pos = state.prefix.Length;
                for (int i = 0; i < preview.Length; i++)
                {
                    if (i != 0) destination[pos++] = ' ';
                    destination[pos++] = digits[preview[i] >> 4];
                    destination[pos++] = digits[preview[i] & 15];
                }
                state.suffix.AsSpan().CopyTo(destination[pos..]);
            });
    }
}
