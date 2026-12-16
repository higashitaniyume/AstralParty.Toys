using System.Collections;
using System.Text.Json;
using static AstralParty.Toys.Services.Account.AccountProtocol;

namespace AstralParty.Toys.Services.Account;

public sealed record AccountCharacter(
    int Id, long? FightCount, int Level, int Exp, bool Breakthrough, long Adorn,
    long? WinCount = null, long? DoneCount = null);
public sealed record AccountPlayer(
    string Uid, string Name, long Level, long Exp, long WinCount, long CreateTime, long LoginTime,
    int CreditScore, bool IsShowData, bool IsShowFight, long PraiseNum, int StandingPainting,
    IReadOnlyList<int> Achievements, IReadOnlyList<AccountCharacter> Characters, IReadOnlyDictionary<int, int> WinMaps);
public sealed record AccountStatistics(long FightCount, long WinCount, long RoleCardCount, int UseHero, long AdornCount, long SkinCount);
public sealed record AccountShowcase(
    string Uid, AccountStatistics? Statistics, long PraiseNum, bool IsShowData, bool IsShowFight,
    int StandingPainting, IReadOnlyList<int> Achievements, IReadOnlyList<AccountMatch> Matches);
public sealed record AccountMatchPlayer(
    string PlayerId, string Name, int Level, int Gold, int HeroId, int Slot, int Rank, int MapType,
    bool GaveUp, int HeadIcon, int PlayerLevel);
public sealed record AccountMatchDetail(int Index, IReadOnlyList<AccountMatchPlayer> Players);
public sealed record AccountFriend(string Uid, string Name, string Note, long Level, int HeadIcon, string Status, long OfflineTime);
public sealed record AccountMatch(long Time, int Rank, int HeroId, int Index, int MapType, string ReplayId, string Version, bool IsReplay = false);
public sealed record AccountPlayerSimple(
    string Uid, string Name, long Level, int HeadIcon, int Background, string Status,
    long LoginTime, long OfflineTime, long RoomId, int PlayerCount, int SignalScore, long GuildId);
public sealed record AccountGuildBrief(
    long Id, string Name, int MemberCount, int LastWeekActiveCount, string Announcement, long CreateTime);
public sealed record AccountPlayerLookupResult(
    string Uid, AccountPlayerSimple? Simple, AccountShowcase? Showcase, AccountGuildBrief? Guild);

public sealed class AccountSession : IAsyncDisposable
{
    private readonly AccountProtocol _protocol;
    private readonly AccountTransport _transport;
    private readonly CancellationTokenSource _lifetime = new();
    private readonly SemaphoreSlim _operations = new(1, 1);
    private Task _heartbeat = Task.CompletedTask;
    public bool Connected => _transport.Connected;
    public string Uid { get; private set; } = "";
    public string Region { get; private set; } = "";

    public AccountSession(string protocolDirectory, AccountCredentials credentials)
    {
        _protocol = new AccountProtocol(protocolDirectory);
        _transport = new AccountTransport(credentials);
    }

    public async Task<AccountPlayer> LoginAsync(AccountCredentials credentials, string expectedUid, CancellationToken ct)
    {
        var bytes = Convert.FromBase64String(credentials.ConnectRequestBase64);
        var login = _protocol.Parse("ConnectC2S", bytes);
        // CN signs in with China, the international client with Abroad (Steam channel through MaxSDK).
        var region = LoginRegion(login);
        if (region == null || (credentials.Region.Length > 0 && credentials.Region != region))
            throw new InvalidDataException("invalid_credentials");
        // The international client signs in with a MaxSDK JWT that lapses about an hour after login; the
        // server answers an expired one with AuthErr, which otherwise reads as a network failure.
        if (TokenExpiry(login) is { } expiry && expiry <= DateTimeOffset.UtcNow)
            throw new AccountQueryException("credential_expired");
        await _transport.ConnectAsync(ct).ConfigureAwait(false);
        var frame = await _transport.CallAsync(5001, bytes, ct).ConfigureAwait(false);
        var response = _protocol.Parse("ConnectS2C", frame.Payload);
        var player = Get(response, "Player");
        long session = Number(response, "SessionId");
        if (session == 0 || Number(player, "Id").ToString(System.Globalization.CultureInfo.InvariantCulture) != expectedUid)
            throw new InvalidDataException("account_mismatch");
        _transport.SessionId = session;
        Uid = expectedUid;
        Region = region;
        var result = ProjectPlayer(player!);
        _heartbeat = HeartbeatAsync();
        return result;
    }

    /// <summary>Login region of a credential's ConnectC2S message; null when it carries no usable auth.</summary>
    public static string? LoginRegion(object? login)
    {
        var auth = login == null ? "" : Text(login, "Auth");
        if (auth is not ("China" or "Abroad")) return null;
        if (Get(login, auth) == null || Get(login, "Dev") != null) return null;
        return auth == "China" ? "china" : "abroad";
    }

    /// <summary>Expiry the credential's session token declares, when it is a JWT that carries one.</summary>
    public static DateTimeOffset? TokenExpiry(object? login)
    {
        if (login == null) return null;
        foreach (var holder in new[] { Get(login, "Abroad"), Get(login, "China") })
        {
            if (holder == null) continue;
            if (JwtExpiry(Text(holder, "Sid")) is { } expiry) return expiry;
        }
        return null;
    }

    /// <summary>Expiry of a JWT ("exp"); null for the CN client's opaque session string or an unusable token.</summary>
    public static DateTimeOffset? JwtExpiry(string? session)
    {
        var parts = session?.Split('.');
        if (parts is not { Length: 3 } || parts[1].Length is 0 or > 4096) return null;
        try
        {
            using var payload = JsonDocument.Parse(Convert.FromBase64String(Pad(parts[1])));
            if (payload.RootElement.TryGetProperty("exp", out var value) && value.TryGetInt64(out var seconds) &&
                seconds is > 0 and <= 253402300799)
                return DateTimeOffset.FromUnixTimeSeconds(seconds);
        }
        catch
        {
            // Not a JWT, or not a payload this tool understands: the expiry stays unknown.
        }
        return null;
    }

    /// <summary>JWT segments are base64url and carry no padding.</summary>
    private static string Pad(string segment)
    {
        var text = segment.Replace('-', '+').Replace('_', '/');
        return text.PadRight(text.Length + (4 - text.Length % 4) % 4, '=');
    }

    private const int ConditionTotalCharacterDone = 17;
    private const int ConditionTotalCharacterWin = 18;

    public static AccountPlayer ProjectPlayer(object player)
    {
        var doneByHero = new Dictionary<int, long>();
        var winByHero = new Dictionary<int, long>();
        foreach (var entry in Items(Get(player, "Task"), "Condition1"))
        {
            var data = Get(entry, "Value");
            int condType = (int)Number(entry, "Key");
            if (condType == 0) condType = (int)Number(data, "CondType");
            var target = condType switch
            {
                ConditionTotalCharacterDone => doneByHero,
                ConditionTotalCharacterWin => winByHero,
                _ => null
            };
            if (target == null) continue;
            foreach (var item in Items(data, "Params"))
            {
                int heroId = (int)Number(item, "Param1");
                long count = Number(item, "Param");
                if (heroId > 0 && count >= 0) target[heroId] = count;
            }
        }
        bool hasCharacterTaskStats = doneByHero.Count > 0 || winByHero.Count > 0;

        var characters = Items(player, "RoleCard").Select(entry =>
        {
            var role = Get(entry, "Value");
            int id = (int)Number(role, "DefId");
            if (id == 0) id = (int)Number(entry, "Key");
            long? fightCount = Get(role, "FightCount") == null ? null : Number(role, "FightCount");
            long? doneCount = doneByHero.TryGetValue(id, out var done) ? done : null;
            long? winCount = winByHero.TryGetValue(id, out var wins)
                ? wins
                : (hasCharacterTaskStats && ((doneCount ?? 0) > 0 || (fightCount ?? 0) > 0) ? 0L : null);
            return new AccountCharacter(id, fightCount,
                (int)Number(role, "Lv"), (int)Number(role, "Exp"), Flag(role, "IsBreakThrough"), Number(role, "UseAdorn"),
                winCount, doneCount);
        }).Where(c => c.Id > 0)
            .OrderByDescending(c => c.FightCount)
            .ThenByDescending(c => c.DoneCount ?? 0)
            .ThenBy(c => c.Id)
            .ToArray();
        var show = Get(player, "ShowPlayer");
        int deduct = (int)Number(Get(player, "CreditInfo"), "DeductScore");
        var winMaps = IntMap(player, "WinMap").OrderByDescending(pair => pair.Value).ThenBy(pair => pair.Key)
            .ToDictionary(pair => pair.Key, pair => pair.Value);
        return new(Number(player, "Id").ToString(System.Globalization.CultureInfo.InvariantCulture), Text(player, "Nick"),
            Number(player, "Level"), Number(player, "Exp"), Number(player, "WinCount"),
            Number(player, "CreateTime"), Number(player, "LoginTime"), Math.Clamp(100 - deduct, 0, 100),
            Flag(show, "IsShowData"), Flag(show, "IsShowFight"), Number(show, "PraiseNum"),
            (int)Number(show, "StandingPainting"), Achievements(show), characters, winMaps);
    }

    public static AccountFriend ProjectFriend(object friend) => new(
        Number(friend, "PlayerId").ToString(System.Globalization.CultureInfo.InvariantCulture), Text(friend, "Name"), Text(friend, "Note"),
        Number(friend, "Lv"), (int)Number(friend, "HeadIcon"),
        FriendStatus(Flag(friend, "IsOnline"), Flag(friend, "IsBusy"), Number(friend, "RoomId"), Text(friend, "State")), Number(friend, "OfflineTime"));

    public static string FriendStatus(bool online, bool busy, long room, string state)
    {
        if (!online) return "offline";
        if (room > 0) return state switch { "Running" => "playing", "Wait" or "ChoiceHero" or "ChoiceSkin" or "Ready1" or "Finish" => "room", _ => "unknown" };
        return busy ? "busy" : "online";
    }

    // 5163 verified in current Core.Net.FriendListC2SRPC; 5164 is the response.
    public async Task<IReadOnlyList<AccountFriend>> FriendsAsync(CancellationToken ct)
    {
        await _operations.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            return await ReadFriendPagesAsync(async (page, token) =>
            {
                var response = await _transport.CallAsync(5163, _protocol.Create("FriendListC2S", ("Page", page), ("OnlyOnline", false)), token).ConfigureAwait(false);
                var data = _protocol.Parse("FriendListS2C", response.Payload);
                return (Items(data, "Friends").Select(ProjectFriend).ToArray(), Flag(data, "IsEnd"));
            }, ct).ConfigureAwait(false);
        }
        finally { _operations.Release(); }
    }

    public static async Task<IReadOnlyList<AccountFriend>> ReadFriendPagesAsync(
        Func<int, CancellationToken, Task<(AccountFriend[] Friends, bool IsEnd)>> fetch, CancellationToken ct)
    {
        var friends = new Dictionary<string, AccountFriend>(StringComparer.Ordinal);
        for (int page = 0; page < 100; page++)
        {
            ct.ThrowIfCancellationRequested();
            var (batch, isEnd) = await fetch(page, ct).ConfigureAwait(false);
            foreach (var friend in batch)
                if (!AccountCredentials.ValidUid(friend.Uid) || !friends.TryAdd(friend.Uid, friend)) throw new AccountQueryException("repeated_friend_page");
            if (isEnd) return friends.Values.OrderBy(f => f.Status == "offline").ThenBy(f => f.Name, StringComparer.Ordinal).ToArray();
            if (batch.Length == 0) throw new AccountQueryException("missing_friend_end");
        }
        throw new AccountQueryException("friend_page_limit"); // Never publish a partial snapshot as complete.
    }

    // 5153 returns both the profile statistics and the short recent-match records; 5155 is one match's detail.
    public async Task<AccountShowcase> ShowcaseAsync(CancellationToken ct)
    {
        await _operations.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            var response = await _transport.CallAsync(5153,
                _protocol.Create("GetShowPlayerC2S", ("PlayerId", long.Parse(Uid, System.Globalization.CultureInfo.InvariantCulture))), ct).ConfigureAwait(false);
            return ProjectShowcase(_protocol.Parse("GetShowPlayerS2C", response.Payload), Uid);
        }
        finally { _operations.Release(); }
    }

    public static AccountShowcase ProjectShowcase(object response, string expectedUid)
    {
        var data = Get(response, "ShowData");
        if (data == null || Number(data, "PlayerId").ToString(System.Globalization.CultureInfo.InvariantCulture) != expectedUid)
            throw new InvalidDataException("account_mismatch");
        var statistics = Get(data, "Statistics");
        return new(expectedUid, statistics == null ? null : new AccountStatistics(
                Number(statistics, "FightCount"), Number(statistics, "WinFightCount"), Number(statistics, "RoleCardCount"),
                (int)Number(statistics, "UseHero"), Number(statistics, "AdornCount"), Number(statistics, "SkinCount")),
            Number(data, "PraiseNum"), Flag(data, "IsShowData"), Flag(data, "IsShowFight"),
            (int)Number(data, "StandingPainting"), Achievements(data), ProjectRecentMatches(response, expectedUid));
    }

    public static IReadOnlyList<AccountMatch> ProjectRecentMatches(object response, string expectedUid)
    {
        var data = Get(response, "ShowData");
        if (data == null || Number(data, "PlayerId").ToString(System.Globalization.CultureInfo.InvariantCulture) != expectedUid)
            throw new InvalidDataException("account_mismatch");
        return RecordItems(data).OrderByDescending(record => record.Time).ToArray();
    }

    public async Task<AccountMatchDetail> MatchDetailAsync(int index, CancellationToken ct)
    {
        if (index is < 0 or > 10000) throw new AccountQueryException("invalid_match_index");
        await _operations.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            var response = await _transport.CallAsync(5155, _protocol.Create("GetPlayerFightRecordC2S",
                ("PlayerId", long.Parse(Uid, System.Globalization.CultureInfo.InvariantCulture)), ("Index", index)), ct).ConfigureAwait(false);
            return ProjectMatchDetail(_protocol.Parse("GetPlayerFightRecordS2C", response.Payload), index);
        }
        finally { _operations.Release(); }
    }

    public static AccountMatchDetail ProjectMatchDetail(object response, int index)
    {
        var players = Items(response, "RecordData").Take(16).Select(row => new AccountMatchPlayer(
            Number(row, "PlayerId").ToString(System.Globalization.CultureInfo.InvariantCulture), Text(row, "Name"),
            (int)Number(row, "Lv"), (int)Number(row, "Gold"), (int)Number(row, "HeroId"), (int)Number(row, "Slot"),
            (int)Number(row, "Rank"), (int)Number(row, "MapType"), Flag(row, "IsGiveUp"),
            (int)Number(row, "HeadIcon"), (int)Number(row, "PlayerLevel"))).ToArray();
        return new(index, players);
    }

    public async Task<AccountPlayerLookupResult> LookupPlayerAsync(string targetUid, CancellationToken ct)
    {
        if (!AccountCredentials.ValidUid(targetUid) ||
            !long.TryParse(targetUid, System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var playerId) ||
            playerId <= 0)
            throw new AccountQueryException("invalid_uid");

        await _operations.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            AccountPlayerSimple? simple = null;

            // 5263 GetPlayerSimpleC2S: 服务端冷缓存时会返回 errId 12013，对齐游戏客户端逻辑重试最多 3 次。
            for (int attempt = 0; attempt < 4; attempt++)
            {
                ct.ThrowIfCancellationRequested();
                try
                {
                    var response = await _transport.CallAsync(5263,
                        _protocol.Create("GetPlayerSimpleC2S", ("PlayerId", playerId)), ct).ConfigureAwait(false);
                    simple = ProjectPlayerSimple(_protocol.Parse("GetPlayerSimpleS2C", response.Payload));
                    if (simple != null) break;
                }
                catch (AccountQueryException ex) when (ex.ServerError == 12013 && attempt < 3)
                {
                    await Task.Delay(150, ct).ConfigureAwait(false);
                    continue;
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
                catch { break; }
            }

            // 5185 SearchPlayerC2S 作为兜底（若 5263 未命中或失败）。
            if (simple == null)
            {
                try
                {
                    var response = await _transport.CallAsync(5185,
                        _protocol.Create("SearchPlayerC2S", ("PlayerId", playerId)), ct).ConfigureAwait(false);
                    simple = ProjectSearchPlayer(_protocol.Parse("SearchPlayerS2C", response.Payload));
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
                catch { /* 继续尝试 5153 展示资料 */ }
            }

            // 5153 GetShowPlayerC2S：主页展示数据、生涯统计与公开战绩/回放列表。
            AccountShowcase? showcase = null;
            try
            {
                var response = await _transport.CallAsync(5153,
                    _protocol.Create("GetShowPlayerC2S", ("PlayerId", playerId)), ct).ConfigureAwait(false);
                showcase = ProjectShowcase(_protocol.Parse("GetShowPlayerS2C", response.Payload), targetUid);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            catch { /* 若连简档都没有则在下面统一报 player_not_found */ }

            if (simple == null && showcase == null)
                throw new AccountQueryException("player_not_found", command: 5263);

            // 9041 GetGuildsInfoC2S：若玩家加入公会则附带查公会摘要（失败不影响主结果）。
            AccountGuildBrief? guild = null;
            if (simple is { GuildId: > 0 })
            {
                try
                {
                    var response = await _transport.CallAsync(9041,
                        _protocol.Create("GetGuildsInfoC2S", ("GuildIds", new[] { simple.GuildId })), ct).ConfigureAwait(false);
                    guild = ProjectGuild(_protocol.Parse("GetGuildsInfoS2C", response.Payload), simple.GuildId);
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
                catch { /* 公会信息属于可选附加数据 */ }
            }

            return new AccountPlayerLookupResult(targetUid, simple, showcase, guild);
        }
        finally { _operations.Release(); }
    }

    public static AccountPlayerSimple? ProjectPlayerSimple(object response)
    {
        var info = Get(response, "PlayerInfo");
        if (info == null) return null;
        long id = Number(info, "PlayerId");
        if (id <= 0) return null;
        return new AccountPlayerSimple(
            id.ToString(System.Globalization.CultureInfo.InvariantCulture),
            Text(info, "Name"),
            Number(info, "Lv"),
            (int)Number(info, "HeadIcon"),
            (int)Number(info, "Background"),
            FriendStatus(Flag(info, "IsOnline"), Flag(info, "IsBusy"), Number(info, "RoomId"), Text(info, "State")),
            Number(info, "LoginTime"),
            Number(info, "OfflineTime"),
            Number(info, "RoomId"),
            (int)Number(info, "PlayerCount"),
            (int)Number(info, "SignalScore"),
            Number(info, "GuildId"));
    }

    public static AccountPlayerSimple? ProjectSearchPlayer(object response)
    {
        var info = Get(response, "Info");
        if (info == null) return null;
        long id = Number(info, "PlayerId");
        if (id <= 0) return null;
        return new AccountPlayerSimple(
            id.ToString(System.Globalization.CultureInfo.InvariantCulture),
            Text(info, "Name"),
            Number(info, "Lv"),
            (int)Number(info, "HeadIcon"),
            (int)Number(info, "Background"),
            FriendStatus(Flag(info, "IsOnline"), Flag(info, "IsBusy"), 0, ""),
            Number(info, "Time"),
            Number(info, "OfflineTime"),
            0,
            0,
            0,
            Number(info, "GuildId"));
    }

    public static AccountGuildBrief? ProjectGuild(object response, long guildId)
    {
        if (Get(response, "Guilds") is not IEnumerable entries) return null;
        foreach (var entry in entries)
        {
            long key = Number(entry, "Key");
            var value = Get(entry, "Value");
            if (value == null) continue;
            long id = Number(value, "Id");
            if (id <= 0) id = key;
            if (id != guildId && key != guildId) continue;
            return new AccountGuildBrief(
                id,
                Text(value, "Name"),
                (int)Number(value, "MemberCount"),
                (int)Number(value, "LastWeekActiveCount"),
                Text(value, "ExAnnouncement"),
                Number(value, "CreateTime"));
        }
        return null;
    }

    private static IEnumerable<AccountMatch> RecordItems(object data)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var (field, isReplay) in new[] { ("Record", false), ("ReplayRecord", true) })
        {
            foreach (var record in Items(data, field))
            {
                var replayId = Text(record, "ReplayId");
                var time = Number(record, "Time");
                var index = (int)Number(record, "Index");
                var key = !string.IsNullOrEmpty(replayId) ? "r:" + replayId : $"t:{time}:{index}";
                if (!seen.Add(key)) continue;
                yield return new AccountMatch(
                    time, (int)Number(record, "Rank"), (int)Number(record, "HeroId"),
                    index, (int)Number(record, "MapType"), replayId, Text(record, "Version"), isReplay);
            }
        }
    }

    private static int[] Achievements(object? holder) =>
        Items(holder, "AchieveId").Select(value => Convert.ToInt32(value, System.Globalization.CultureInfo.InvariantCulture))
            .Where(id => id > 0).Take(6).ToArray();

    private static IEnumerable<KeyValuePair<int, int>> IntMap(object? holder, string name)
    {
        if (Get(holder, name) is not IEnumerable entries) yield break;
        foreach (var entry in entries)
        {
            int key = (int)Number(entry, "Key");
            if (key > 0) yield return new KeyValuePair<int, int>(key, (int)Number(entry, "Value"));
        }
    }

    private async Task HeartbeatAsync()
    {
        try
        {
            while (true)
            {
                await Task.Delay(TimeSpan.FromSeconds(5), _lifetime.Token).ConfigureAwait(false);
                await _transport.CallAsync(5003, _protocol.Create("HeartbeatC2S", ("Client", Environment.TickCount64)), _lifetime.Token).ConfigureAwait(false);
            }
        }
        catch { _transport.Stop(); }
    }

    public void Stop() { _lifetime.Cancel(); _transport.Stop(); }
    public async ValueTask DisposeAsync()
    {
        Stop();
        await _transport.DisposeAsync().ConfigureAwait(false);
        await _heartbeat.ConfigureAwait(false);
        await _operations.WaitAsync().ConfigureAwait(false);
        try { _protocol.Dispose(); }
        finally { _operations.Release(); }
    }
}
