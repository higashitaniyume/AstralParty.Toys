using System.Buffers.Binary;
using System.Security.Cryptography;

namespace AstralParty.Toys.Services.Replay;

public sealed partial class ReplayAnalyzer
{
    private const int MaxFileSize = 512 * 1024 * 1024;
    private const int MaxPayloadSize = 64 * 1024 * 1024;

    private readonly GameProtocolContext _protocol;
    private readonly ConfigCatalog _config;
    private readonly AssetLocator _assets;

    public ConfigCatalog Config => _config;


    public ReplayAnalyzer(
        string appDirectory,
        string? assetDirectory = null,
        IEnumerable<string>? materialDirectories = null,
        bool useEmbeddedAssets = true,
        string language = AppLanguage.SimplifiedChinese)
    {
        _protocol = new GameProtocolContext(Path.Combine(appDirectory, "Protocol"));
        _config = new ConfigCatalog(_protocol, Path.Combine(appDirectory, "GameData"), language);
        _assets = new AssetLocator(
            assetDirectory ?? Path.Combine(appDirectory, "Assets"),
            materialDirectories ?? MaterialSource.DiscoverAll(appDirectory),
            useEmbeddedAssets);
    }

    public void Reload(string language)
    {
        _config.Reload(language);
    }

    public ReplayReport Analyze(string filePath, IProgress<string>? progress = null)
    {
        progress?.Report("读取回放文件…");
        var file = new FileInfo(filePath);
        if (!file.Exists) throw new FileNotFoundException("回放文件不存在。", filePath);
        if (file.Length == 0) throw new InvalidDataException("回放文件为空。");
        if (file.Length > MaxFileSize) throw new InvalidDataException("回放文件超过 512 MB 安全限制。");

        var bytes = File.ReadAllBytes(filePath);
        var frames = ReadFrames(bytes);
        progress?.Report($"已拆分 {frames.Count:N0} 帧，正在解析协议…");

        var report = new ReplayReport
        {
            FilePath = file.FullName,
            FileName = file.Name,
            FileSizeText = FormatSize(file.Length),
            Sha256 = Convert.ToHexString(SHA256.HashData(bytes)),
            FrameCount = frames.Count
        };
        foreach (var frame in frames) report.Frames.Add(frame);
        FillUiAssets(report);

        var runningFrame = frames.FirstOrDefault(x => x.CmdId == 1003)
            ?? throw new InvalidDataException("找不到开局锚点 RunningGameS2C（cmd 1003）。");
        var running = _protocol.TryDecode(1003, runningFrame.Payload)
            ?? throw new InvalidDataException("RunningGameS2C 解码失败，可能与当前游戏协议版本不兼容。");
        var initialRoom = ReflectionValue.Get(running, "Room")
            ?? throw new InvalidDataException("开局消息中没有 Room 数据。");

        var finishFrame = frames.LastOrDefault(x => x.CmdId == 1016);
        var finish = finishFrame is null ? null : _protocol.TryDecode(1016, finishFrame.Payload);
        var snapshots = frames.Where(x => x.CmdId == 1113)
            .Select(x => (Frame: x, Value: _protocol.TryDecode(1113, x.Payload)))
            .Where(x => x.Value is not null)
            .Select(x => (x.Frame, Value: x.Value!))
            .ToList();
        var finalRoom = snapshots.Count > 0 ? ReflectionValue.Get(snapshots[^1].Value, "Room") : initialRoom;
        var settlementDeaths = ReadSettlementDeaths(finish);
        var settlementStats = ReadSettlementPlayerStats(finish);

        var players = FillPlayers(report, initialRoom, finalRoom, settlementStats);
        FillMatchSummary(report, initialRoom, finalRoom, finish, snapshots, settlementDeaths, players);
        foreach (var player in players) report.Performance.Add(new PlayerPerformance { PlayerId = player.Id });
        var performanceByPlayer = report.Performance.ToDictionary(x => x.PlayerId);
        var frameMetrics = new ReplayFrameMetricsAccumulator(players.Select(p => p.Id));
        frameMetrics.SeedRoom(initialRoom);
        var playerNames = players.ToDictionary(x => x.Id, x => x.Nickname);
        var playerHeroes = players.ToDictionary(x => x.Id, x => x.HeroName);
        var refreshedMonsters = new List<object>();
        report.BossName = FindBossName(finalRoom, snapshots, initialRoom);

        var commandCounts = frames.GroupBy(x => x.CmdId).ToDictionary(x => x.Key, x => x.Count());
        report.CommandTypeCount = commandCounts.Count;
        FillStats(commandCounts.ToDictionary(x => $"{x.Key} · {_protocol.MessageName(x.Key)}", x => x.Value), frames.Count, report.CommandStats);

        var actionCounts = new Dictionary<string, int>();
        var qualityCounts = new Dictionary<string, int>(StringComparer.Ordinal);
        var selectedByPlayer = new Dictionary<long, List<int>>();
        var seenActions = new HashSet<long>();
        var pendingRelicOffers = new Dictionary<long, PendingRelicOffer>();
        var pendingRelicPurchaseCosts = new Dictionary<long, int>();
        var confirmedRelicPurchases = new HashSet<long>();
        var pendingShopVisits = new Dictionary<long, PendingShopVisit>();
        var pendingEventSelections = new Dictionary<long, PendingEventSelection>();
        var currentRound = 0;
        var currentPlayer = 0L;
        var lastSnapshotFrame = snapshots.Count > 0 ? snapshots[^1].Frame.Index : -1;
        var initialRound = Math.Max(1, ReflectionValue.Int(initialRoom, "Round"));
        var landTypes = new Dictionary<int, int>();
        var lastPlayerNodes = new Dictionary<long, int>();
        var monsters = new Dictionary<long, MonsterRecord>();
        // ReplayDieS2C 同时用于怪物与玩家阵亡；玩家阵亡按回合累计，供表现曲线使用。
        var playerDeathRounds = new Dictionary<long, List<int>>();
        ReadLandTypes(initialRoom, landTypes);
        SeedPlayerNodes(initialRoom, lastPlayerNodes);
        TrackMonsters(initialRoom, runningFrame.Index, initialRound, landTypes, monsters, report);

        var timelineBuilder = new ReplayTimelineBuilder(
            this,
            frames.Count,
            ReflectionValue.Long(initialRoom, "StartTime"),
            ReflectionValue.Long(finish, "FinishTime"),
            players,
            landTypes,
            report.ResultText,
            report.WinnerText);
        timelineBuilder.SeedBattleCardFallback(frames);
        timelineBuilder.SeedInitialRoom(runningFrame, initialRoom, initialRound);

        foreach (var frame in frames)
        {
            object? decodedForTimeline = null;
            if (frame.Index > runningFrame.Index && frame.CmdId == 1007)
            {
                decodedForTimeline = _protocol.TryDecode(1007, frame.Payload);
                if (decodedForTimeline is not null) frameMetrics.RecordBattle(decodedForTimeline);
            }
            else if (frame.Index > runningFrame.Index && frame.CmdId is 1040 or 1096)
            {
                decodedForTimeline = _protocol.TryDecode(frame.CmdId, frame.Payload);
                if (decodedForTimeline is not null)
                    frameMetrics.RecordAttrMessage(frame.CmdId, decodedForTimeline, Math.Max(initialRound, currentRound));
            }
            else if (frame.Index > runningFrame.Index && frame.CmdId == 1018)
            {
                decodedForTimeline = _protocol.TryDecode(1018, frame.Payload);
                if (decodedForTimeline is not null)
                {
                    frameMetrics.RecordMonsterRefresh(decodedForTimeline);
                    var refreshedMonster = ReflectionValue.Get(decodedForTimeline, "Monster");
                    if (refreshedMonster is not null) refreshedMonsters.Add(refreshedMonster);
                }
            }
            else if (frame.CmdId == 5022)
            {
                decodedForTimeline = _protocol.TryDecode(5022, frame.Payload);
                if (decodedForTimeline is not null)
                {
                    var playerId = ReflectionValue.Long(decodedForTimeline, "PlayerId");
                    if (performanceByPlayer.TryGetValue(playerId, out var performance))
                    {
                        performance.Dice.Add(new DiceRoll
                        {
                            Round = currentRound,
                            Kind = "move",
                            Values = ReflectionValue.Items(ReflectionValue.Get(decodedForTimeline, "Vals"))
                                .Select(x => Convert.ToInt32(x)).ToArray(),
                            MovePoint = ReflectionValue.Int(decodedForTimeline, "MovePoint"),
                            Controlled = ReflectionValue.Bool(decodedForTimeline, "IsControlMovePoint")
                        });
                    }
                }
            }
            else if (frame.CmdId is 5038 or 5040)
            {
                decodedForTimeline = _protocol.TryDecode(frame.CmdId, frame.Payload);
                if (decodedForTimeline is not null)
                {
                    var playerId = ReflectionValue.Long(decodedForTimeline, "PlayerId");
                    var val = ReflectionValue.Int(decodedForTimeline, "Val");
                    if (val > 0 && performanceByPlayer.TryGetValue(playerId, out var performance))
                    {
                        performance.Dice.Add(new DiceRoll
                        {
                            Round = currentRound,
                            Kind = frame.CmdId == 5038 ? "battle_attack" : "battle_defense",
                            Values = [val]
                        });
                    }
                }
            }
            else if (frame.CmdId is 5052 or 5060 or 5084)
            {
                decodedForTimeline = _protocol.TryDecode(frame.CmdId, frame.Payload);
                if (decodedForTimeline is not null)
                {
                    var playerId = ReflectionValue.Long(decodedForTimeline, "PlayerId");
                    var point = ReflectionValue.Int(decodedForTimeline, "Point");
                    if (point > 0 && performanceByPlayer.TryGetValue(playerId, out var performance))
                    {
                        performance.Dice.Add(new DiceRoll
                        {
                            Round = currentRound,
                            Kind = "event",
                            Values = [point]
                        });
                    }
                }
            }
            else if (frame.CmdId == 1113)
            {
                decodedForTimeline = _protocol.TryDecode(1113, frame.Payload);
                if (decodedForTimeline is not null)
                {
                    currentPlayer = ReflectionValue.Long(decodedForTimeline, "PlayerId");
                    var room = ReflectionValue.Get(decodedForTimeline, "Room");
                    currentRound = ReflectionValue.Int(room, "Round");
                    frameMetrics.SeedRoom(room);
                    ReadLandTypes(room, landTypes);
                    var steps = TrackMonsterTileSteps(room, frame.Index, currentRound, landTypes, lastPlayerNodes, playerNames, report);
                    var spawnedMonsters = TrackMonsters(room, frame.Index, currentRound, landTypes, monsters, report);
                    AttributeTileSpawns(steps, spawnedMonsters, currentPlayer, report);
                    if (frame.Index != lastSnapshotFrame)
                    {
                        report.Events.Add(new TimelineEvent
                        {
                            FrameIndex = frame.Index,
                            Round = currentRound,
                            PlayerId = currentPlayer,
                            PlayerName = PlayerName(playerNames, currentPlayer),
                            Type = "回合",
                            Title = "行动回合开始",
                            Description = $"{PlayerName(playerNames, currentPlayer)} 的行动快照",
                            IconPath = EventIcon("turn")
                        });
                    }
                }
            }
            else if (frame.CmdId == 1002)
            {
                decodedForTimeline = _protocol.TryDecode(1002, frame.Payload);
                ParseActions(frame, currentRound, playerNames, playerHeroes, seenActions, pendingRelicOffers,
                    pendingRelicPurchaseCosts, confirmedRelicPurchases, pendingShopVisits, pendingEventSelections,
                    actionCounts, report);
            }
            else if (frame.CmdId == 5318)
            {
                decodedForTimeline = _protocol.TryDecode(5318, frame.Payload);
                if (decodedForTimeline is not null)
                {
                    var playerId = ReflectionValue.Long(decodedForTimeline, "PlayerId");
                    var selectedEventId = ReflectionValue.Int(decodedForTimeline, "EventId");
                    pendingEventSelections.Remove(playerId, out var pendingSelection);
                    var candidateIds = pendingSelection?.CandidateIds ?? [];
                    if (selectedEventId > 0 && !candidateIds.Contains(selectedEventId))
                    {
                        candidateIds = [.. candidateIds, selectedEventId];
                    }
                    var options = candidateIds.Select(id => BuildEventOption(id, id == selectedEventId)).ToArray();
                    var (selectedName, _) = selectedEventId > 0 ? _config.EventDetail(selectedEventId) : ("未知事件", "");
                    var playerName = PlayerName(playerNames, playerId);
                    var heroName = playerHeroes.GetValueOrDefault(playerId, "");
                    var skillLabel = heroName.Length > 0 ? $"{heroName}主动技能" : "主动技能";
                    var candidatesSummary = options.Length > 0
                        ? string.Join(" / ", options.Select(o => $"「{o.Name}」"))
                        : "候选未记录";
                    report.Events.Add(new TimelineEvent
                    {
                        FrameIndex = frame.Index,
                        Round = currentRound > 0 ? currentRound : (pendingSelection?.Round ?? 0),
                        PlayerId = playerId,
                        PlayerName = playerName,
                        Type = "技能",
                        Title = $"{skillLabel} · 触发「{selectedName}」",
                        Description = $"{playerName}发动{skillLabel}，从 {candidatesSummary} 中选择了「{selectedName}」",
                        IconPath = _assets.Skill(10202) is { Length: > 0 } skillIcon ? skillIcon : EventIcon("event"),
                        EventSelection = new EventSelectionRecord
                        {
                            SkillName = skillLabel,
                            SelectedId = selectedEventId,
                            SelectedName = selectedName,
                            Options = options
                        }
                    });
                }
            }
            else if (frame.CmdId == 5212)
            {
                decodedForTimeline = _protocol.TryDecode(5212, frame.Payload);
                if (decodedForTimeline is not null)
                {
                    var playerId = ReflectionValue.Long(decodedForTimeline, "PlayerId");
                    var relicId = ReflectionValue.Int(decodedForTimeline, "RelicId");
                    var reroll = ReflectionValue.Bool(decodedForTimeline, "IsReroll");
                    var relicName = relicId > 0 ? _config.Relic(relicId) : "—";
                    var quality = relicId > 0 ? _config.RelicQuality(relicId) : "—";
                    pendingRelicOffers.TryGetValue(playerId, out var pendingOffer);
                    var refreshNumber = pendingOffer?.RefreshCount ?? 0;
                    if (reroll)
                    {
                        report.Events.Add(new TimelineEvent
                        {
                            FrameIndex = frame.Index,
                            Round = currentRound,
                            PlayerId = playerId,
                            PlayerName = PlayerName(playerNames, playerId),
                            Type = "筹码",
                            Title = "请求刷新筹码",
                            Description = $"{PlayerName(playerNames, playerId)}请求更换这一组三个候选筹码",
                            IconPath = pendingOffer?.SourceIconPath ?? EventIcon("relic")
                        });
                    }
                    else
                    {
                        pendingRelicOffers.Remove(playerId);
                        report.Relics.Add(new RelicRecord
                        {
                            FrameIndex = frame.Index,
                            Round = currentRound,
                            PlayerId = playerId,
                            PlayerName = PlayerName(playerNames, playerId),
                            HeroName = playerHeroes.GetValueOrDefault(playerId, "未知角色"),
                            Kind = "选择",
                            RelicId = relicId,
                            RelicName = relicName,
                            Quality = quality,
                            ImagePath = relicId > 0 ? _assets.Relic(relicId, _config.RelicAssets(relicId)) : "",
                            Level = pendingOffer?.Level ?? 0,
                            Source = pendingOffer?.Source ?? "来源未记录",
                            SourceIconPath = pendingOffer?.SourceIconPath ?? "",
                            RefreshNumber = refreshNumber,
                            IsRefresh = false
                        });
                        report.Events.Add(new TimelineEvent
                        {
                            FrameIndex = frame.Index,
                            Round = currentRound,
                            PlayerId = playerId,
                            PlayerName = PlayerName(playerNames, playerId),
                            Type = "筹码",
                            Title = $"获得筹码 · {relicName}",
                            Description = $"{PlayerName(playerNames, playerId)}通过{pendingOffer?.Source ?? "未知途径"}获得了{relicName}，此前刷新 {refreshNumber} 次",
                            IconPath = EventIcon("relic")
                        });

                        if (relicId > 0)
                        {
                            if (!selectedByPlayer.TryGetValue(playerId, out var selected)) selectedByPlayer[playerId] = selected = [];
                            selected.Add(relicId);
                            qualityCounts[quality] = qualityCounts.GetValueOrDefault(quality) + 1;
                        }
                    }
                }
            }
            else if (frame.CmdId == 5250)
            {
                decodedForTimeline = _protocol.TryDecode(5250, frame.Payload);
                if (decodedForTimeline is not null)
                {
                    var playerId = ReflectionValue.Long(decodedForTimeline, "PlayerId");
                    if (ReflectionValue.Int(decodedForTimeline, "Select") > 0)
                    {
                        confirmedRelicPurchases.Add(playerId);
                    }
                    else if (ReflectionValue.Bool(decodedForTimeline, "Exit"))
                    {
                        pendingRelicPurchaseCosts.Remove(playerId);
                        report.Events.Add(new TimelineEvent
                        {
                            FrameIndex = frame.Index,
                            Round = currentRound,
                            PlayerId = playerId,
                            PlayerName = PlayerName(playerNames, playerId),
                            Type = "筹码",
                            Title = "离开筹码地块",
                            Description = $"{PlayerName(playerNames, playerId)}没有购买筹码",
                            IconPath = EventIcon("relic")
                        });
                    }
                }
            }
            else if (frame.CmdId == 1115)
            {
                decodedForTimeline = _protocol.TryDecode(1115, frame.Payload);
                if (decodedForTimeline is not null)
                {
                    var heroId = ReflectionValue.Int(decodedForTimeline, "HeroId");
                    var killerId = ReflectionValue.Long(decodedForTimeline, "KillerId");
                    var dyingId = ReflectionValue.Long(decodedForTimeline, "PlayerId");
                    if (playerNames.ContainsKey(dyingId))
                    {
                        var deathRound = Math.Max(initialRound, currentRound);
                        if (!playerDeathRounds.TryGetValue(dyingId, out var deathRounds))
                            playerDeathRounds[dyingId] = deathRounds = [];
                        deathRounds.Add(deathRound);
                        report.Events.Add(new TimelineEvent
                        {
                            FrameIndex = frame.Index,
                            Round = deathRound,
                            PlayerId = dyingId,
                            PlayerName = PlayerName(playerNames, dyingId),
                            Type = "阵亡",
                            Title = $"玩家倒地 · {PlayerName(playerNames, dyingId)}",
                            Description = killerId > 0
                                ? $"{PlayerName(playerNames, dyingId)} 被 {PlayerName(playerNames, killerId)} 击倒"
                                : $"{PlayerName(playerNames, dyingId)} 倒地进入休整",
                            IconPath = EventIcon("monster")
                        });
                    }
                    else
                    {
                        if (monsters.TryGetValue(dyingId, out var defeated))
                        {
                            defeated.DeathFrameIndex = frame.Index;
                            defeated.DeathRound = currentRound;
                            defeated.KillerId = killerId;
                            defeated.KillerName = PlayerName(playerNames, killerId);
                        }
                        else
                        {
                            var deathOnly = new MonsterRecord
                            {
                                Id = dyingId,
                                HeroId = heroId,
                                MonsterName = _config.Monster(heroId),
                                ImagePath = _assets.Monster(heroId, _config.MonsterAssets(heroId)),
                                SpawnFrameIndex = -1,
                                SpawnRound = 0,
                                SpawnNodeId = 0,
                                SpawnLandType = 0,
                                DeathFrameIndex = frame.Index,
                                DeathRound = currentRound,
                                KillerId = killerId,
                                KillerName = PlayerName(playerNames, killerId)
                            };
                            monsters[dyingId] = deathOnly;
                            report.Monsters.Add(deathOnly);
                        }

                        report.Events.Add(new TimelineEvent
                        {
                            FrameIndex = frame.Index,
                            Round = currentRound,
                            PlayerId = killerId,
                            PlayerName = PlayerName(playerNames, killerId),
                            Type = "击败",
                            Title = $"击败 {_config.Monster(heroId)}",
                            Description = $"目标 ID {heroId} · 击杀者 {PlayerName(playerNames, killerId)}",
                            IconPath = _assets.Monster(heroId, _config.MonsterAssets(heroId)) is { Length: > 0 } monsterImage ? monsterImage : EventIcon("monster")
                        });
                    }
                }
            }
            else if (frame.CmdId is 5030 or 5216)
            {
                decodedForTimeline = _protocol.TryDecode(frame.CmdId, frame.Payload);
                if (decodedForTimeline is not null)
                {
                    var playerId = ReflectionValue.Long(decodedForTimeline, "PlayerId");
                    var buyIndices = ReflectionValue.Items(ReflectionValue.Get(decodedForTimeline, "BuyCards"))
                        .Select(x => Convert.ToInt32(x)).ToArray();
                    // PVE 回执带 IsClose；PVP 回执（5030）没有该字段，无购买即视为本次进店结束
                    var isClose = frame.CmdId == 5216
                        ? ReflectionValue.Bool(decodedForTimeline, "IsClose")
                        : buyIndices.Length == 0;

                    if (pendingShopVisits.TryGetValue(playerId, out var visit))
                    {
                        foreach (var index in buyIndices)
                        {
                            if (index >= 0 && !visit.BuyIndices.Contains(index)) visit.BuyIndices.Add(index);
                        }
                        if (isClose) visit.IsClosed = true;
                    }
                    else if (buyIndices.Length > 0)
                    {
                        report.Events.Add(new TimelineEvent
                        {
                            FrameIndex = frame.Index,
                            Round = currentRound,
                            PlayerId = playerId,
                            PlayerName = PlayerName(playerNames, playerId),
                            Type = "商店",
                            Title = frame.CmdId == 5216 ? "PVE 商店购买" : "PVP 商店购买",
                            Description = $"购买了 {buyIndices.Length} 张卡牌（缺少候选上下文）",
                            IconPath = EventIcon("shop")
                        });
                    }
                }
            }
            else if (frame.CmdId == 5324)
            {
                decodedForTimeline = _protocol.TryDecode(5324, frame.Payload);
                if (decodedForTimeline is not null)
                {
                    var playerId = ReflectionValue.Long(decodedForTimeline, "PlayerId");
                    var isBuy = ReflectionValue.Bool(decodedForTimeline, "IsBuy");
                    if (pendingShopVisits.TryGetValue(playerId, out var visit))
                    {
                        visit.IsClosed = true;
                        if (isBuy && visit.BuyIndices.Count == 0 && visit.Cards.Length > 0) visit.BuyIndices.Add(0);
                    }
                    report.Events.Add(new TimelineEvent
                    {
                        FrameIndex = frame.Index,
                        Round = currentRound,
                        PlayerId = playerId,
                        PlayerName = PlayerName(playerNames, playerId),
                        Type = "商店",
                        Title = isBuy ? "商人买卡" : "商人未买卡",
                        Description = $"{PlayerName(playerNames, playerId)}{(isBuy ? "从商人处购买了一张卡牌" : "没有从商人处买卡")}",
                        IconPath = EventIcon("shop")
                    });
                }
            }
            else if (frame.CmdId == 5214)
            {
                report.Events.Add(new TimelineEvent
                {
                    FrameIndex = frame.Index,
                    Round = currentRound,
                    PlayerId = currentPlayer,
                    PlayerName = PlayerName(playerNames, currentPlayer),
                    Type = "系统",
                    Title = "怪物追击结算",
                    Description = _protocol.MessageName(frame.CmdId),
                    IconPath = EventIcon("monster")
                });
            }

            if (frame.Index > runningFrame.Index)
            {
                timelineBuilder.OnFrame(frame, currentRound, currentPlayer, decodedForTimeline, frame.Index == lastSnapshotFrame);
            }
        }

        timelineBuilder.FinalizeTimeline(frames.Count);
        report.Timeline = timelineBuilder.Timeline;

        FinalizeMonsters(report, snapshots.Count > 0 ? snapshots[^1].Frame.Index : -1);
        report.BossName = FindBossName(finalRoom, snapshots, initialRoom, refreshedMonsters, report.Monsters);
        PopulatePerformancePoints(players, initialRoom, finalRoom, snapshots, frameMetrics, performanceByPlayer,
            playerDeathRounds, settlementDeaths.ByPlayer);

        // 结算帧缺少逐玩家数据时，退回阵亡广播的计数（快照 Cond.SelfDie 不可靠）。
        if (!settlementDeaths.HasData)
        {
            var eventDeaths = playerDeathRounds.Values.Sum(rounds => rounds.Count);
            if (eventDeaths > 0) report.PlayerDeaths = eventDeaths;
        }

        if (finishFrame is not null)
        {
            report.Events.Add(new TimelineEvent
            {
                FrameIndex = finishFrame.Index,
                Round = report.RoundCount,
                Type = "结算",
                Title = $"对局结束 · {report.ResultText}",
                Description = $"{report.WinnerText} · {report.AwardsText}",
                IconPath = EventIcon("finish")
            });
        }

        var finalPlayersById = ReflectionValue.Items(ReflectionValue.Get(finalRoom, "Players"))
            .ToDictionary(x => ReflectionValue.Long(x, "Id"));
        foreach (var player in players)
        {
            if (!selectedByPlayer.TryGetValue(player.Id, out var ids) || ids.Count == 0)
            {
                if (settlementStats.TryGetValue(player.Id, out var s) && s.Relics.Length > 0)
                {
                    ids = [.. s.Relics];
                }
                else if (finalPlayersById.TryGetValue(player.Id, out var fp))
                {
                    var heroRelics = ReflectionValue.Items(ReflectionValue.Get(ReflectionValue.Get(fp, "Hero"), "SelectRelics"))
                        .Where(x => ReflectionValue.Bool(x, "Value"))
                        .Select(x => ReflectionValue.Int(x, "Key"))
                        .Where(id => id > 0)
                        .ToList();
                    if (heroRelics.Count > 0) ids = heroRelics;
                }
            }
            if (ids is null || ids.Count == 0) continue;
            player.SelectedRelicCount = ids.Count;
            player.SelectedRelicsText = string.Join("、", ids.Select(_config.Relic));
            player.SelectedRelics = ids.Select(BuildRelicDisplay).ToArray();
        }

        // 收尾：把未关闭的商店进店记录也落进报告（重复广播已合并）
        foreach (var visit in pendingShopVisits.Values)
        {
            report.Shops.Add(BuildShopRecord(visit, playerNames, playerHeroes));
        }
        foreach (var pendingSelection in pendingEventSelections.Values)
        {
            var options = pendingSelection.CandidateIds.Select(id => BuildEventOption(id, false)).ToArray();
            var playerName = PlayerName(playerNames, pendingSelection.PlayerId);
            var heroName = playerHeroes.GetValueOrDefault(pendingSelection.PlayerId, "");
            var skillLabel = heroName.Length > 0 ? $"{heroName}主动技能" : "主动技能";
            report.Events.Add(new TimelineEvent
            {
                FrameIndex = pendingSelection.FrameIndex,
                Round = pendingSelection.Round,
                PlayerId = pendingSelection.PlayerId,
                PlayerName = playerName,
                Type = "技能",
                Title = $"{skillLabel} · 事件二选一",
                Description = $"{playerName}发动{skillLabel}，候选事件：{string.Join(" / ", options.Select(o => $"「{o.Name}」"))}（未记录最终选择）",
                IconPath = _assets.Skill(10202) is { Length: > 0 } skillIcon ? skillIcon : EventIcon("event"),
                EventSelection = new EventSelectionRecord
                {
                    SkillName = skillLabel,
                    SelectedId = 0,
                    SelectedName = "",
                    Options = options
                }
            });
        }

        FillStats(actionCounts, Math.Max(1, actionCounts.Values.Sum()), report.ActionStats);
        FillStats(qualityCounts, Math.Max(1, qualityCounts.Values.Sum()), report.RelicQualityStats);
        progress?.Report("回放解析完成");
        return report;
    }

    private EventSelectionOption BuildEventOption(int eventId, bool selected)
    {
        var (name, desc) = _config.EventDetail(eventId);
        var imagePath = _assets.Named(_config.CardAssets(eventId));
        if (imagePath.Length == 0) imagePath = _assets.Card(eventId);
        return new EventSelectionOption
        {
            Id = eventId,
            Name = name,
            Description = desc,
            ImagePath = imagePath,
            Selected = selected
        };
    }

    public string FormatFrame(ProtocolFrame frame) => _protocol.FormatFrame(frame);

    private static List<ProtocolFrame> ReadFrames(byte[] bytes)
    {
        var frames = new List<ProtocolFrame>();
        var offset = 0;
        while (offset < bytes.Length)
        {
            var frameOffset = offset;
            if (bytes.Length - offset < 6)
                throw new InvalidDataException($"帧头被截断：offset=0x{offset:X}，剩余 {bytes.Length - offset} 字节。");

            var cmdId = BinaryPrimitives.ReadInt16BigEndian(bytes.AsSpan(offset, 2));
            var payloadLength = BinaryPrimitives.ReadInt32BigEndian(bytes.AsSpan(offset + 2, 4));
            offset += 6;
            if (cmdId <= 0) throw new InvalidDataException($"无效命令号 {cmdId}：offset=0x{frameOffset:X}。");
            if (payloadLength < 0 || payloadLength > MaxPayloadSize)
                throw new InvalidDataException($"无效载荷长度 {payloadLength}：帧 {frames.Count}，offset=0x{frameOffset:X}。");
            if (payloadLength > bytes.Length - offset)
                throw new InvalidDataException($"帧载荷被截断：帧 {frames.Count}，需要 {payloadLength} 字节，只剩 {bytes.Length - offset} 字节。");

            var payload = bytes.AsSpan(offset, payloadLength).ToArray();
            frames.Add(new ProtocolFrame
            {
                Index = frames.Count,
                Offset = frameOffset,
                CmdId = cmdId,
                Payload = payload,
                MessageName = GameProtocolContext.MessageTypes.TryGetValue(cmdId, out var typeName)
                    ? typeName.Split('.').Last()
                    : $"CMD {cmdId}"
            });
            offset += payloadLength;
        }
        return frames;
    }

}
