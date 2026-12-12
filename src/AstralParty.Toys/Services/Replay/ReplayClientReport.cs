using System.Text.Json;

namespace AstralParty.Toys.Services.Replay;

/// <summary>WebView2 的报告格式。原始载荷仅用于帧详情和文件导出。</summary>
internal sealed class ReplayClientReport(Func<string, string> assetUrl)
{
    // 缓存仅在这次序列化期间有效，换目录或更换素材后不会沿用旧路径。
    internal static string Serialize(ReplayReport report, Func<string, string> resolve, JsonSerializerOptions options)
    {
        var urls = new Dictionary<string, string>(StringComparer.Ordinal);
        string Map(string path)
        {
            if (string.IsNullOrEmpty(path)) return "";
            if (!urls.TryGetValue(path, out var url)) urls[path] = url = resolve(path);
            return url;
        }
        var payload = new ReplayClientReport(Map).Build(report);
        return JsonSerializer.Serialize(new { type = "report", payload }, options);
    }

    private object BuildClientRelic(RelicDisplay relic) => new
    {
        relic.Id, relic.Name, relic.Quality, image = assetUrl(relic.ImagePath)
    };

    internal object Build(ReplayReport report)
    {
        var names = new Dictionary<long, string>();
        if (report.MonsterTileSteps.Count > 0)
            foreach (var monster in report.Monsters)
                names.TryAdd(monster.Id, monster.MonsterName);

        return new
        {
            file = new { report.FileName, report.FilePath, report.FileSizeText, report.Sha256 },
            assets = report.UiAssets.ToDictionary(pair => pair.Key, pair => assetUrl(pair.Value)),
            match = new
            {
                report.ReplayId, report.GameVersion, report.RoomId, report.RoomServerId,
                report.MapId, report.MapName, mapImage = assetUrl(report.MapImagePath),
                report.MapType, report.Difficulty, report.RoundCount, report.TurnCount,
                report.FrameCount, report.CommandTypeCount, report.PlayerDeaths,
                report.GameProgress, report.GameMaxProgress, report.ProgressText,
                report.StartTimeText, report.FinishTimeText, report.DurationText,
                report.ResultText, report.WinnerText, report.BossName, report.AwardsText,
                report.WarningCount
            },
            players = report.Players.Select(x => new
            {
                x.Id, x.Nickname, x.Slot, x.AccountLevel, x.HeroId, x.HeroName,
                avatar = assetUrl(x.AvatarPath), x.FinalStatus, x.Hp, x.MaxHp, x.HpText,
                x.Gold, x.Attack, x.Defense, x.Damage, x.EffectiveDamage, x.Injured, x.DamageTakenSources, x.Kills, x.Deaths, x.Healing,
                x.MovePoints, x.UsedCards, x.UsedSkills, x.TransferGold, x.ReceivedTransferGold, x.BoughtRelics,
                x.FinalBossKill, x.SelectedRelicCount, x.SelectedRelicsText,
                selectedRelics = x.SelectedRelics.Select(BuildClientRelic)
            }),
            performance = report.Performance.Select(x => new
            {
                x.PlayerId,
                points = x.Points,
                dice = x.Dice
            }),
            monsters = report.Monsters.Select(x => new
            {
                x.Id, x.HeroId, x.MonsterName, image = assetUrl(x.ImagePath), x.MonsterIndex,
                x.SpawnFrameIndex, x.SpawnRound, x.SpawnNodeId, x.SpawnLandType, x.SpawnedOnMonsterTile,
                x.SpawnedByMonsterTile, x.Hp, x.MaxHp, x.Attack, x.Defense, x.LastFrameIndex, x.LastRound, x.LastNodeId,
                x.DeathFrameIndex, x.DeathRound, x.KillerId, x.KillerName, x.Status, x.StatusKey
            }),
            monsterTileSteps = report.MonsterTileSteps.Select(x => new
            {
                x.FrameIndex, x.Round, x.PlayerId, x.PlayerName, x.NodeId, x.MonsterIds, x.MonsterCount,
                monsterNames = x.MonsterIds.Select(id => names.GetValueOrDefault(id) ?? "").Where(name => name.Length > 0)
            }),
            monsterSummary = new
            {
                total = report.Monsters.Count,
                defeated = report.Monsters.Count(x => x.StatusKey == "defeated"),
                alive = report.Monsters.Count(x => x.StatusKey == "alive"),
                spawnTile = report.Monsters.Count(x => x.SpawnedOnMonsterTile),
                tileSpawned = report.Monsters.Count(x => x.SpawnedByMonsterTile),
                tileDefeated = report.Monsters.Count(x => x.SpawnedByMonsterTile && x.StatusKey == "defeated"),
                steps = report.MonsterTileSteps.Count,
                tileSteps = report.MonsterTileSteps.Count(x => x.MonsterIds.Count > 0)
            },
            events = report.Events.Select(x => new
            {
                x.FrameIndex, x.Round, x.RoundText, x.PlayerId, x.PlayerName, x.Type,
                x.Title, x.Description, icon = assetUrl(x.IconPath),
                eventSelection = x.EventSelection is null ? null : new
                {
                    skillName = x.EventSelection.SkillName,
                    selectedId = x.EventSelection.SelectedId,
                    selectedName = x.EventSelection.SelectedName,
                    options = x.EventSelection.Options.Select(opt => new
                    {
                        opt.Id,
                        opt.Name,
                        opt.Description,
                        image = assetUrl(opt.ImagePath),
                        opt.Selected
                    })
                }
            }),
            relics = report.Relics.Select(x => new
            {
                x.FrameIndex, x.Round, x.PlayerId, x.PlayerName, x.HeroName, x.Kind, x.Level, x.LevelText,
                x.RelicId, x.RelicName, x.Quality, x.OptionsText, x.Source, x.RefreshNumber, x.IsRefresh,
                x.RefreshText, image = assetUrl(x.ImagePath), sourceIcon = assetUrl(x.SourceIconPath),
                options = x.Options.Select(BuildClientRelic)
            }),
            timeline = new
            {
                frameCount = report.Timeline.FrameCount,
                matchStartUnix = report.Timeline.MatchStartUnix,
                matchFinishUnix = report.Timeline.MatchFinishUnix,
                rounds = report.Timeline.Rounds,
                spans = report.Timeline.Spans.Select(s => new
                {
                    s.Id, s.Level, s.Lane, s.PlayerId, s.Round, s.StartFrame, s.EndFrame,
                    s.Category, s.Title, s.Subtitle, s.TimerSeconds, s.TargetId, s.TargetHeroId,
                    targetAvatar = assetUrl(s.TargetAvatarPath),
                    icon = assetUrl(s.IconPath),
                    s.IconKey
                }),
                events = report.Timeline.Events.Select(ev => new
                {
                    ev.Id, ev.FrameIndex, ev.CmdId, ev.MessageName, ev.Round, ev.Lane,
                    ev.PlayerId, ev.PlayerName, ev.TargetId, ev.TargetName, ev.TargetHeroId,
                    targetAvatar = assetUrl(ev.TargetAvatarPath),
                    ev.Category, ev.IsRoutine, ev.Title, ev.Detail,
                    icon = assetUrl(ev.IconPath),
                    ev.IconKey, ev.SpanId,
                    ev.DamageDealt, ev.EffectiveDamageDealt, ev.DamageTaken,
                    ev.HealAmount, ev.GoldDelta, ev.TransferAmount, ev.DiceValues,
                    ev.CardId, ev.SkillId, ev.RelicId, ev.BuffId, ev.LandType
                }),
                snapshots = report.Timeline.Snapshots
            },
            shops = report.Shops.Select(x => new
            {
                x.FrameIndex, x.Round, x.PlayerId, x.PlayerName, x.HeroName, x.ShopType,
                x.OptionsText, x.Price, x.Discount, x.PriceText, x.FreeCard, x.FreeCardNum,
                x.Alreadys, x.BuyIndices, x.BoughtText, x.PurchaseText,
                x.IsClosed, x.HasPurchase, x.SoldOutText
            }),
            frames = report.Frames.Select(x => new { x.Index, x.Offset, x.OffsetText, x.CmdId, x.MessageName, x.PayloadLength }),
            statistics = new
            {
                commands = report.CommandStats,
                actions = report.ActionStats,
                relicQualities = report.RelicQualityStats
            },
            warnings = report.Warnings
        };
    }

}
