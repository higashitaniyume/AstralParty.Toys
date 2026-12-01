using System.Net;
using System.Text;
using System.Text.Json;

namespace AstralParty.Toys.Services.Hub;

public sealed record ActiveHubRoomMarker(string RoomId, bool IsHost, long UpdatedAtUnixMs);

public enum FinishedRoomAction
{
    None,
    DisbandAsHost,
    LeaveAsMember,
    ScheduleMemberFallback
}

/// <summary>
/// 组队房间生命周期自动清理与残余房间兜底：
/// 1. 在磁盘记录当前所在房间标记（用于 Toys 强杀或断网退出后的下次启动清理）；
/// 2. 对局结束时由房主自动解散房间（或房主离线时由成员自动退出，并保留成员延迟兜底）；
/// 3. 退出 Toys 或登出大厅账号时尽力解散/退出当前房间。
/// </summary>
public static class HubRoomAutoCleanup
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        WriteIndented = true,
    };

    public static void SaveMarker(string markerPath, string roomId, bool isHost)
    {
        if (string.IsNullOrWhiteSpace(markerPath) || string.IsNullOrWhiteSpace(roomId)) return;

        try
        {
            var dir = Path.GetDirectoryName(markerPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);

            var marker = new ActiveHubRoomMarker(
                roomId.Trim(),
                isHost,
                DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            var json = JsonSerializer.Serialize(marker, JsonOptions);
            var tmp = markerPath + ".tmp";
            File.WriteAllText(tmp, json, new UTF8Encoding(false));
            File.Move(tmp, markerPath, overwrite: true);
        }
        catch
        {
            // 写入标记失败不阻断房间主流程。
        }
    }

    public static ActiveHubRoomMarker? LoadMarker(string markerPath)
    {
        if (string.IsNullOrWhiteSpace(markerPath) || !File.Exists(markerPath)) return null;

        try
        {
            var raw = File.ReadAllText(markerPath, Encoding.UTF8);
            var marker = JsonSerializer.Deserialize<ActiveHubRoomMarker>(raw, JsonOptions);
            return marker is null || string.IsNullOrWhiteSpace(marker.RoomId) ? null : marker;
        }
        catch
        {
            return null;
        }
    }

    public static void ClearMarker(string markerPath)
    {
        if (string.IsNullOrWhiteSpace(markerPath)) return;

        try
        {
            if (File.Exists(markerPath)) File.Delete(markerPath);
        }
        catch
        {
            // 清理失败交由下次覆盖或启动恢复处理。
        }
    }

    /// <summary>
    /// 尽力在限定超时内关闭指定房间（房主解散，成员退出）。
    /// 返回 <c>true</c> 表示服务端已成功关闭或确认该房间已不存在，可安全移除本地残留标记；
    /// 返回 <c>false</c> 表示未授权、超时或瞬时网络失败。
    /// </summary>
    public static async Task<bool> CloseRoomBestEffortAsync(
        HubApiClient api,
        string roomId,
        bool isHost,
        TimeSpan timeout,
        CancellationToken ct = default)
    {
        if (api is null || string.IsNullOrWhiteSpace(roomId) || !api.HasToken) return false;

        using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        if (timeout > TimeSpan.Zero) linkedCts.CancelAfter(timeout);

        try
        {
            if (isHost)
            {
                await api.DisbandRoomAsync(roomId, linkedCts.Token).ConfigureAwait(false);
            }
            else
            {
                await api.LeaveRoomAsync(roomId, linkedCts.Token).ConfigureAwait(false);
            }

            return true;
        }
        catch (HubApiException ex) when (
            ex.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Forbidden ||
            ex.ErrorCode is "room_gone" or "not_in_room")
        {
            // 服务端已没有该房间或用户已不在其中，视为已完成清理。
            return true;
        }
        catch
        {
            return false;
        }
    }

    public static async Task<bool> RecoverOrphanedRoomAsync(
        HubApiClient api,
        string markerPath,
        TimeSpan timeout,
        CancellationToken ct = default)
    {
        var marker = LoadMarker(markerPath);
        if (marker is null || !api.HasToken) return false;

        var closed = await CloseRoomBestEffortAsync(api, marker.RoomId, marker.IsHost, timeout, ct)
            .ConfigureAwait(false);
        if (closed)
        {
            ClearMarker(markerPath);
        }

        return closed;
    }

    public static FinishedRoomAction DecideActionOnMatchFinished(
        HubRoomDetailDto? room,
        string? selfUserId,
        bool fallbackIsHost)
    {
        bool isHost = room is not null && !string.IsNullOrEmpty(selfUserId)
            ? string.Equals(room.HostUserId, selfUserId, StringComparison.Ordinal)
            : fallbackIsHost;

        if (isHost) return FinishedRoomAction.DisbandAsHost;
        if (room is not null && room.Members.Any(m => m.IsHost && !m.Online))
        {
            return FinishedRoomAction.LeaveAsMember;
        }

        return FinishedRoomAction.ScheduleMemberFallback;
    }
}
