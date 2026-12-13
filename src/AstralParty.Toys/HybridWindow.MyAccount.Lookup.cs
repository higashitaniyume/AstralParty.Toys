using System.Collections.Concurrent;
using System.Globalization;
using AstralParty.Toys.Services.Account;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private CancellationTokenSource? _myAccountLookupCts;
    private int _myAccountLookupGeneration;
    private ReplayCdnEndpoint _myAccountLookupPrimaryCdn = ReplayCdnEndpoint.CnProd;
    private readonly ConcurrentDictionary<(string ReplayId, string TargetUid, string Language), LookupMatchSummary> _myAccountLookupCache = new();
    private ReplayAnalyzer? _myAccountLookupAnalyzer;
    private readonly object _myAccountLookupAnalyzerGate = new();

    private void CancelMyAccountLookup()
    {
        Interlocked.Increment(ref _myAccountLookupGeneration);
        var previous = Interlocked.Exchange(ref _myAccountLookupCts, null);
        if (previous != null)
        {
            try { previous.Cancel(); } catch { }
            previous.Dispose();
        }
    }

    private ReplayAnalyzer GetOrCreateLookupAnalyzer(string language)
    {
        lock (_myAccountLookupAnalyzerGate)
        {
            if (_myAccountLookupAnalyzer is null)
            {
                _myAccountLookupAnalyzer = new ReplayAnalyzer(
                    _appDirectory,
                    _assetDirectory,
                    _materialDirectories,
                    useEmbeddedAssets: true,
                    language: language);
            }
            else
            {
                _myAccountLookupAnalyzer.Reload(language);
            }
            return _myAccountLookupAnalyzer;
        }
    }

    /// <summary>
    /// 按 UID 查询玩家：不需要用户预先手动连接「我的账号」。
    /// 优先级：
    /// 1. 已有连接中的 AccountSession → 直接复用联网查询；
    /// 2. 未连接但本机存在可用本地凭据且游戏未运行 → 自动建立一次性只读短会话拉完即断；
    /// 3. 游戏正在运行或暂无本地凭据 → 自动扫描本地回放库中该 UID 参与的对局并并发解析。
    /// </summary>
    private async Task LookupPlayerByUidAsync(string targetUid, int lookupId)
    {
        if (!_myAccountPageVisible || _replayLifetime.IsCancellationRequested) return;
        if (!AccountCredentials.ValidUid(targetUid) ||
            !long.TryParse(targetUid, NumberStyles.None, CultureInfo.InvariantCulture, out var targetPlayerId) ||
            targetPlayerId <= 0)
        {
            Post(new
            {
                type = "myAccountLookupState",
                payload = new { lookupId, uid = targetUid, loading = false, error = "invalid_uid" }
            });
            return;
        }

        CancelMyAccountLookup();
        int lookupGeneration = Interlocked.Increment(ref _myAccountLookupGeneration);
        var cts = CancellationTokenSource.CreateLinkedTokenSource(_replayLifetime.Token);
        _myAccountLookupCts = cts;
        var ct = cts.Token;

        Post(new
        {
            type = "myAccountLookupState",
            payload = new { lookupId, uid = targetUid, loading = true }
        });

        try
        {
            var language = _libraryService.Settings.Language;
            var (onlineResult, primaryCdn, fallbackNote) = await TryLookupOnlineAsync(targetUid, ct);
            if (lookupGeneration != _myAccountLookupGeneration || ct.IsCancellationRequested) return;

            _myAccountLookupPrimaryCdn = primaryCdn;
            var analyzer = await Task.Run(() => GetOrCreateLookupAnalyzer(language), ct);
            if (lookupGeneration != _myAccountLookupGeneration || ct.IsCancellationRequested) return;

            if (onlineResult != null)
            {
                var payload = await Task.Run(() => BuildLookupProfilePayload(onlineResult, analyzer.Config, language, lookupId, source: "online", note: null), ct);
                Post(new { type = "myAccountLookupProfile", payload });
                Post(new
                {
                    type = "myAccountLookupState",
                    payload = new { lookupId, uid = targetUid, loading = false }
                });

                var matches = onlineResult.Showcase?.Matches ?? [];
                await AnalyzeMatchesBatchAsync(analyzer, targetUid, targetPlayerId, matches, primaryCdn, language, lookupGeneration, lookupId, ct);
                return;
            }

            // 离线/本地回放库兜底：无需登录账号即可检索本机回放库中该 UID 参与的对局。
            var (localPayload, localMatches) = await Task.Run(
                () => BuildLocalFallbackLookup(targetUid, targetPlayerId, analyzer.Config, language, lookupId, fallbackNote), ct);
            if (lookupGeneration != _myAccountLookupGeneration || ct.IsCancellationRequested) return;

            if (localPayload is null)
            {
                Post(new
                {
                    type = "myAccountLookupState",
                    payload = new
                    {
                        lookupId,
                        uid = targetUid,
                        loading = false,
                        error = fallbackNote switch
                        {
                            "game_running" => "local_empty_game_running",
                            "no_credential" => "local_empty_no_credential",
                            "credential_expired" => "local_empty_credential_expired",
                            _ => "player_not_found"
                        }
                    }
                });
                return;
            }

            Post(new { type = "myAccountLookupProfile", payload = localPayload });
            Post(new
            {
                type = "myAccountLookupState",
                payload = new { lookupId, uid = targetUid, loading = false }
            });

            await AnalyzeMatchesBatchAsync(analyzer, targetUid, targetPlayerId, localMatches, primaryCdn, language, lookupGeneration, lookupId, ct);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { }
        catch (AccountQueryException ex)
        {
            if (lookupGeneration == _myAccountLookupGeneration)
            {
                Post(new
                {
                    type = "myAccountLookupState",
                    payload = new
                    {
                        lookupId,
                        uid = targetUid,
                        loading = false,
                        error = ex.Reason,
                        command = ex.Command,
                        serverError = ex.ServerError
                    }
                });
            }
        }
        catch (Exception ex)
        {
            _accountLogger.LogWarning(ex, "按 UID 查询玩家失败：uid={Uid}", targetUid);
            if (lookupGeneration == _myAccountLookupGeneration)
            {
                Post(new
                {
                    type = "myAccountLookupState",
                    payload = new { lookupId, uid = targetUid, loading = false, error = "lookup_failed" }
                });
            }
        }
    }

    private async Task<(AccountPlayerLookupResult? Result, ReplayCdnEndpoint PrimaryCdn, string? FallbackReason)> TryLookupOnlineAsync(
        string targetUid,
        CancellationToken ct)
    {
        // 1. 已有连接中的会话直接复用。
        var existing = _myAccountSession;
        if (existing is { Connected: true })
        {
            var cdn = string.Equals(existing.Region, "abroad", StringComparison.OrdinalIgnoreCase)
                ? ReplayCdnEndpoint.JpProd
                : ReplayCdnEndpoint.CnProd;
            var res = await existing.LookupPlayerAsync(targetUid, ct);
            return (res, cdn, null);
        }

        // 2. 自动发现本地凭据并建立一次性短连接（不要求用户手动连接我的账号）。
        var directory = ResolveLookupCredentialDirectory();
        if (string.IsNullOrWhiteSpace(directory))
            return (null, ReplayCdnEndpoint.CnProd, "no_credential");

        if (MyAccountGameRunning(directory))
            return (null, ReplayCdnEndpoint.CnProd, "game_running");

        var uids = AccountCredentials.Discover(directory);
        if (uids.Length == 0)
            return (null, ReplayCdnEndpoint.CnProd, "no_credential");

        var protocolDir = Path.Combine(_appDirectory, "Protocol");
        string? lastFailure = "no_credential";

        foreach (var credUid in uids)
        {
            ct.ThrowIfCancellationRequested();
            AccountCredentials credentials;
            try { credentials = AccountCredentials.Read(directory, credUid); }
            catch { lastFailure = "bad_credential"; continue; }

            await using var tempSession = new AccountSession(protocolDir, credentials);
            try
            {
                await tempSession.LoginAsync(credentials, credUid, ct);
                var cdn = string.Equals(tempSession.Region, "abroad", StringComparison.OrdinalIgnoreCase)
                    ? ReplayCdnEndpoint.JpProd
                    : ReplayCdnEndpoint.CnProd;
                var result = await tempSession.LookupPlayerAsync(targetUid, ct);
                return (result, cdn, null);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            catch (AccountQueryException ex) when (ex.Reason == "player_not_found")
            {
                // 登录成功但查无此人：直接上抛给用户提示。
                throw;
            }
            catch (AccountQueryException ex)
            {
                lastFailure = ex.Reason;
            }
            catch (Exception)
            {
                lastFailure = "connect_failed";
            }
        }

        return (null, ReplayCdnEndpoint.CnProd, lastFailure);
    }

    private string? ResolveLookupCredentialDirectory()
    {
        var primary = _modManager.ResolveGameDirectory();
        if (!string.IsNullOrWhiteSpace(primary) && AccountCredentials.Discover(primary).Length > 0)
            return primary;

        try
        {
            foreach (var inst in _gameLibrary.GetProfiles())
            {
                if (!string.IsNullOrWhiteSpace(inst.Directory) && AccountCredentials.Discover(inst.Directory).Length > 0)
                    return inst.Directory;
            }
        }
        catch { /* 忽略游戏库枚举异常 */ }

        return primary;
    }

    private (object? Payload, IReadOnlyList<AccountMatch> Matches) BuildLocalFallbackLookup(
        string targetUid,
        long targetPlayerId,
        ConfigCatalog config,
        string language,
        int lookupId,
        string? fallbackReason)
    {
        var snapshot = _libraryService.Snapshot();
        var matched = new List<(ReplayEntry Entry, ReplayPlayerBrief Player)>();
        foreach (var entry in snapshot.Entries)
        {
            var brief = entry.Meta?.Players?.FirstOrDefault(p => p.Id == targetPlayerId);
            if (brief != null) matched.Add((entry, brief));
        }

        if (matched.Count == 0) return (null, []);

        var assets = _myAccountAssets ??= new AssetLocator(_assetDirectory, _materialDirectories);
        var latestNick = matched
            .Select(x => x.Player.Nick)
            .FirstOrDefault(n => !string.IsNullOrWhiteSpace(n)) ?? $"UID {targetUid}";

        var accountMatches = new List<AccountMatch>(matched.Count);
        var matchPayloads = new List<object>(matched.Count);

        for (int i = 0; i < matched.Count; i++)
        {
            var (entry, brief) = matched[i];
            var meta = entry.Meta!;
            var replayId = entry.ReplayId;
            bool validReplay = ReplayCdn.IsValidReplayId(replayId, out _);
            var accountMatch = new AccountMatch(
                Time: entry.SortTime,
                Rank: 0,
                HeroId: brief.HeroId,
                Index: i,
                MapType: meta.MapType,
                ReplayId: replayId,
                Version: meta.GameVersion,
                IsReplay: true);
            accountMatches.Add(accountMatch);

            LookupMatchSummary? summary = null;
            bool cached = validReplay && _myAccountLookupCache.TryGetValue((replayId, targetUid, language), out summary);
            int mapId = summary?.MapId ?? meta.MapId;

            matchPayloads.Add(new
            {
                index = i,
                rank = 0,
                heroId = brief.HeroId,
                mapType = meta.MapType,
                replayId,
                version = meta.GameVersion,
                isReplay = true,
                playedAt = MyAccountUnixDate(entry.SortTime),
                character = brief.HeroId > 0 ? config.Character(brief.HeroId) : brief.HeroName,
                characterImage = brief.HeroId > 0 ? AssetUrl(assets.Character(brief.HeroId, config.CharacterAssets(brief.HeroId))) : "",
                mapName = mapId > 0 ? config.Map(mapId) : meta.MapName,
                mapImage = mapId > 0 ? AssetUrl(assets.Map(mapId, config.MapAssets(mapId))) : null,
                canDownload = validReplay,
                analysisState = !validReplay ? "unavailable" : (cached ? "done" : "pending"),
                analysisStage = !validReplay ? null : (cached ? null : "queued"),
                analysis = summary is null ? null : ProjectLookupAnalysis(summary)
            });
        }

        var payload = new
        {
            lookupId,
            uid = targetUid,
            name = latestNick,
            level = 0,
            status = "unknown",
            headImage = "",
            loginAt = (DateTimeOffset?)null,
            offlineAt = (DateTimeOffset?)null,
            roomId = (string?)null,
            roomPlayerCount = 0,
            signalScore = 0,
            praiseNum = 0,
            standingPainting = 0,
            source = "local",
            sourceNote = fallbackReason,
            privacy = new { stats = false, matches = true },
            achievements = Array.Empty<object>(),
            statistics = (object?)null,
            guild = (object?)null,
            matches = matchPayloads.ToArray(),
            capturedAt = DateTimeOffset.UtcNow
        };

        return (payload, accountMatches);
    }

    private async Task AnalyzeMatchesBatchAsync(
        ReplayAnalyzer analyzer,
        string targetUid,
        long targetPlayerId,
        IReadOnlyList<AccountMatch> matches,
        ReplayCdnEndpoint primaryCdn,
        string language,
        int lookupGeneration,
        int lookupId,
        CancellationToken ct)
    {
        if (matches.Count == 0) return;

        var toAnalyze = matches
            .Where(m => ReplayCdn.IsValidReplayId(m.ReplayId, out _))
            .DistinctBy(m => m.ReplayId)
            .Where(m => !_myAccountLookupCache.ContainsKey((m.ReplayId, targetUid, language)))
            .ToArray();

        if (toAnalyze.Length == 0) return;

        await Parallel.ForEachAsync(
            toAnalyze,
            new ParallelOptions { MaxDegreeOfParallelism = 4, CancellationToken = ct },
            async (match, token) =>
            {
                await AnalyzeSingleLookupMatchAsync(
                    analyzer, targetUid, targetPlayerId, match.ReplayId, match.Rank,
                    primaryCdn, language, lookupGeneration, lookupId, token);
            });
    }

    private async Task RetryLookupMatchAsync(
        string targetUid,
        string replayId,
        int rank,
        int lookupId)
    {
        if (!_myAccountPageVisible || _replayLifetime.IsCancellationRequested) return;
        if (!AccountCredentials.ValidUid(targetUid) || !ReplayCdn.IsValidReplayId(replayId, out _)) return;

        var cts = _myAccountLookupCts;
        if (cts is null || cts.IsCancellationRequested)
        {
            cts = CancellationTokenSource.CreateLinkedTokenSource(_replayLifetime.Token);
            _myAccountLookupCts = cts;
        }
        int lookupGeneration = _myAccountLookupGeneration;
        var language = _libraryService.Settings.Language;
        _myAccountLookupCache.TryRemove((replayId, targetUid, language), out _);

        long targetPlayerId = long.Parse(targetUid, CultureInfo.InvariantCulture);

        try
        {
            var analyzer = await Task.Run(() => GetOrCreateLookupAnalyzer(language), cts.Token);
            await AnalyzeSingleLookupMatchAsync(
                analyzer, targetUid, targetPlayerId, replayId, rank,
                _myAccountLookupPrimaryCdn, language, lookupGeneration, lookupId, cts.Token);
        }
        catch (OperationCanceledException) { }
    }

    private async Task AnalyzeSingleLookupMatchAsync(
        ReplayAnalyzer analyzer,
        string targetUid,
        long targetPlayerId,
        string replayId,
        int fallbackRank,
        ReplayCdnEndpoint primaryCdn,
        string language,
        int lookupGeneration,
        int lookupId,
        CancellationToken token)
    {
        bool StillCurrent() =>
            _myAccountPageVisible &&
            lookupGeneration == _myAccountLookupGeneration &&
            !token.IsCancellationRequested;

        void EmitStage(string stage)
        {
            if (!StillCurrent()) return;
            Post(new
            {
                type = "myAccountLookupMatchUpdate",
                payload = new { lookupId, uid = targetUid, replayId, status = "parsing", stage }
            });
        }

        EmitStage("downloading");

        try
        {
            var summary = await ReplayQuickAnalyzer.DownloadAndAnalyzeAsync(
                replayId: replayId,
                targetPlayerId: targetPlayerId,
                primaryCdn: primaryCdn,
                analyzeFile: path => analyzer.Analyze(path),
                findLocalReplay: _libraryService.FindLocalReplayPath,
                fallbackRank: fallbackRank > 0 ? fallbackRank : null,
                language: language,
                onStage: EmitStage,
                ct: token);

            _myAccountLookupCache[(replayId, targetUid, language)] = summary;
            if (summary.MapId > 0) _myAccountMapIds[replayId] = summary.MapId;
            if (!StillCurrent()) return;

            Post(new
            {
                type = "myAccountLookupMatchUpdate",
                payload = new
                {
                    lookupId,
                    uid = targetUid,
                    replayId,
                    status = "done",
                    analysis = ProjectLookupAnalysis(summary)
                }
            });
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested) { }
        catch (Exception ex)
        {
            if (!StillCurrent()) return;
            Post(new
            {
                type = "myAccountLookupMatchUpdate",
                payload = new
                {
                    lookupId,
                    uid = targetUid,
                    replayId,
                    status = "error",
                    error = ex.Message
                }
            });
        }
    }

    private object BuildLookupProfilePayload(
        AccountPlayerLookupResult result,
        ConfigCatalog config,
        string language,
        int lookupId,
        string source,
        string? note)
    {
        var assets = _myAccountAssets ??= new AssetLocator(_assetDirectory, _materialDirectories);
        var simple = result.Simple;
        var showcase = result.Showcase;
        var stats = showcase?.Statistics;

        object? statisticsPayload = stats == null ? null : new
        {
            fightCount = stats.FightCount,
            winCount = stats.WinCount,
            roleCardCount = stats.RoleCardCount,
            useHero = stats.UseHero,
            useHeroName = stats.UseHero > 0 ? config.Character(stats.UseHero) : null,
            useHeroImage = stats.UseHero > 0 ? AssetUrl(assets.Character(stats.UseHero, config.CharacterAssets(stats.UseHero))) : null,
            adornCount = stats.AdornCount,
            skinCount = stats.SkinCount
        };

        object? guildPayload = result.Guild == null ? null : new
        {
            id = result.Guild.Id.ToString(CultureInfo.InvariantCulture),
            name = result.Guild.Name,
            memberCount = result.Guild.MemberCount,
            lastWeekActiveCount = result.Guild.LastWeekActiveCount,
            announcement = result.Guild.Announcement,
            createdAt = MyAccountUnixDate(result.Guild.CreateTime)
        };

        var matches = (showcase?.Matches ?? []).Select(m =>
        {
            bool validReplay = ReplayCdn.IsValidReplayId(m.ReplayId, out _);
            LookupMatchSummary? summary = null;
            bool cached = validReplay && _myAccountLookupCache.TryGetValue((m.ReplayId, result.Uid, language), out summary);
            int knownMapId = summary?.MapId ?? (_myAccountMapIds.TryGetValue(m.ReplayId, out var id) ? id : 0);

            return (object)new
            {
                m.Index,
                m.Rank,
                m.HeroId,
                m.MapType,
                m.ReplayId,
                m.Version,
                isReplay = m.IsReplay,
                playedAt = MyAccountUnixDate(m.Time),
                character = m.HeroId > 0 ? config.Character(m.HeroId) : "",
                characterImage = m.HeroId > 0 ? AssetUrl(assets.Character(m.HeroId, config.CharacterAssets(m.HeroId))) : "",
                mapName = knownMapId > 0 ? config.Map(knownMapId) : null,
                mapImage = knownMapId > 0 ? AssetUrl(assets.Map(knownMapId, config.MapAssets(knownMapId))) : null,
                canDownload = validReplay,
                analysisState = !validReplay ? "unavailable" : (cached ? "done" : "pending"),
                analysisStage = !validReplay ? null : (cached ? null : "queued"),
                analysis = summary is null ? null : ProjectLookupAnalysis(summary)
            };
        }).ToArray();

        return new
        {
            lookupId,
            uid = result.Uid,
            name = simple?.Name is { Length: > 0 } name ? name : $"UID {result.Uid}",
            level = simple?.Level ?? 0,
            status = simple?.Status ?? "unknown",
            headImage = simple is { HeadIcon: > 0 } ? AssetUrl(MyAccountHeadShot(assets, simple.HeadIcon)) : "",
            loginAt = simple is { LoginTime: > 0 } ? MyAccountUnixDate(simple.LoginTime) : null,
            offlineAt = simple is { OfflineTime: > 0 } ? MyAccountUnixDate(simple.OfflineTime) : null,
            roomId = simple is { RoomId: > 0 } ? simple.RoomId.ToString(CultureInfo.InvariantCulture) : null,
            roomPlayerCount = simple?.PlayerCount ?? 0,
            signalScore = simple?.SignalScore ?? 0,
            praiseNum = showcase?.PraiseNum ?? 0,
            standingPainting = showcase?.StandingPainting ?? 0,
            source,
            sourceNote = note,
            privacy = new
            {
                stats = showcase?.IsShowData ?? false,
                matches = showcase?.IsShowFight ?? false
            },
            achievements = (showcase?.Achievements ?? []).Select(id => new { id, name = config.Achievement(id) }).ToArray(),
            statistics = statisticsPayload,
            guild = guildPayload,
            matches,
            capturedAt = DateTimeOffset.UtcNow
        };
    }

    private object ProjectLookupAnalysis(LookupMatchSummary summary) => new
    {
        replayId = summary.ReplayId,
        mapId = summary.MapId,
        mapName = summary.MapName,
        mapImage = AssetUrl(summary.MapImagePath),
        mapType = summary.MapType,
        isPve = summary.IsPve,
        difficulty = summary.Difficulty,
        difficultyLabel = summary.DifficultyLabel,
        outcome = summary.Outcome,
        outcomeText = summary.OutcomeText,
        winnerText = summary.WinnerText,
        roundCount = summary.RoundCount,
        durationText = summary.DurationText,
        bossName = summary.BossName,
        targetPlayer = summary.TargetPlayer is null ? null : ProjectLookupPlayer(summary.TargetPlayer),
        otherPlayers = summary.OtherPlayers.Select(ProjectLookupPlayer).ToArray()
    };

    private object ProjectLookupPlayer(LookupMatchPlayerSummary player) => new
    {
        playerId = player.PlayerId,
        nickname = player.Nickname,
        heroId = player.HeroId,
        heroName = player.HeroName,
        avatar = AssetUrl(player.AvatarPath),
        damage = player.Damage,
        effectiveDamage = player.EffectiveDamage,
        earnedGold = player.EarnedGold,
        finalGold = player.FinalGold,
        kills = player.Kills,
        deaths = player.Deaths,
        isTarget = player.IsTarget,
        finalBossKill = player.FinalBossKill,
        relics = player.Relics.Select(r => new
        {
            id = r.Id,
            name = r.Name,
            quality = r.Quality,
            image = AssetUrl(r.ImagePath)
        }).ToArray()
    };
}
