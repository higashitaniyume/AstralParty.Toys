using System.Diagnostics;
using System.IO;
using System.Text.Json;
using Microsoft.Win32;
using AstralParty.Toys.Services;
using AstralParty.Toys.Services.Modding;

namespace AstralParty.Toys;

/// <summary>
/// Forge Hiynet 完整认证、排行榜、公告、站内信、个人资料、Webhook 与 PAT 令牌桥接。
/// </summary>
public partial class HybridWindow
{
    private ForgeAuthService? _forgeAuth;
    private CancellationTokenSource? _forgeDeviceAuthCts;
    private CancellationTokenSource? _forgeUploadCts;

    private ForgeAuthService ForgeAuth => _forgeAuth ??= new ForgeAuthService(
        ToysConfigStore.ForRoot(SpeedhackManager.ResolveProfileDirectory()),
        _loggerFactory.CreateLogger<ForgeAuthService>());

    private string? TryGetActiveForgeToken()
        => ForgeAuth.TryGetActiveToken(WorkshopBaseUrl);

    private string RequireActiveForgeToken()
        => TryGetActiveForgeToken()
           ?? throw new ForgeApiException(401, "请先登录 Forge Hiynet 账号。", "unauthorized");

    private void DisposeForge()
    {
        try { _forgeDeviceAuthCts?.Cancel(); _forgeDeviceAuthCts?.Dispose(); } catch { }
        try { _forgeUploadCts?.Cancel(); _forgeUploadCts?.Dispose(); } catch { }
    }

    private async Task<bool> HandleForgeMessageAsync(string? type, JsonElement root)
    {
        if (type is null || !type.StartsWith("forge", StringComparison.Ordinal))
            return false;

        if (!RequireWorkshopConsent())
            return true;

        var requestId = GetForgeString(root, "requestId");
        var baseUrl = WorkshopBaseUrl;

        try
        {
            // 子模块路由：投稿与工作台
            if (await HandleForgeSubmitMessageAsync(type, root, baseUrl, requestId)) return true;
            if (await HandleForgeConsoleMessageAsync(type, root, baseUrl, requestId)) return true;

            switch (type)
            {
                case "forgeAuthInit":
                    await HandleForgeAuthInitAsync(baseUrl, requestId);
                    return true;

                case "forgeAuthStartDevice":
                {
                    var scope = GetForgeString(root, "scope", "full");
                    ObserveTask(HandleForgeStartDeviceAuthAsync(baseUrl, scope), _workshopLogger, "Forge 设备码登录");
                    return true;
                }

                case "forgeAuthCancelDevice":
                    _forgeDeviceAuthCts?.Cancel();
                    Post(new { type = "forgeDeviceAuthState", payload = new { phase = "cancelled", message = "已取消登录。" } });
                    return true;

                case "forgeAuthLoginWithToken":
                {
                    var rawToken = GetForgeString(root, "token");
                    await HandleForgeLoginWithTokenAsync(baseUrl, rawToken, requestId);
                    return true;
                }

                case "forgeAuthLogout":
                    await HandleForgeLogoutAsync(baseUrl, requestId);
                    return true;

                // ---------------- 排行榜与公告 ----------------

                case "forgeRankings":
                {
                    var kind = GetForgeString(root, "kind", "mods");
                    var period = GetForgeString(root, "period", "total");
                    var sort = GetForgeString(root, "sort", "downloads");
                    var resourceType = GetForgeString(root, "resourceType");
                    var page = GetForgeInt(root, "page", 1);
                    var pageSize = GetForgeInt(root, "pageSize", 20);
                    var lang = _libraryService.Settings.Language;

                    JsonElement data = kind switch
                    {
                        "resources" => await _forgeApi.GetResourceRankingsAsync(baseUrl, period, resourceType, page, pageSize, lang),
                        "authors" => await _forgeApi.GetAuthorRankingsAsync(baseUrl, sort, page, pageSize, lang),
                        _ => await _forgeApi.GetModRankingsAsync(baseUrl, period, page, pageSize, lang)
                    };
                    var mediaCache = BuildAndQueueRankingsMediaCache(baseUrl, kind, data);
                    Post(new { type = "forgeRankings", payload = new { requestId, kind, baseUrl, data, mediaCache } });
                    return true;
                }

                case "forgeAnnouncements":
                {
                    var data = await _forgeApi.GetAnnouncementsAsync(baseUrl);
                    Post(new { type = "forgeAnnouncements", payload = new { requestId, baseUrl, data } });
                    return true;
                }

                // ---------------- 站内信通知 ----------------

                case "forgeNotificationsUnread":
                {
                    var token = TryGetActiveForgeToken();
                    if (string.IsNullOrEmpty(token))
                    {
                        Post(new { type = "forgeNotificationsUnread", payload = new { unreadCount = 0, latestId = 0 } });
                        return true;
                    }
                    var data = await _forgeApi.GetUnreadNotificationCountAsync(baseUrl, token);
                    Post(new { type = "forgeNotificationsUnread", payload = data });
                    return true;
                }

                case "forgeNotificationsList":
                {
                    var token = RequireActiveForgeToken();
                    var category = GetForgeString(root, "category");
                    var unreadOnly = GetForgeBool(root, "unreadOnly");
                    var page = GetForgeInt(root, "page", 1);
                    var pageSize = GetForgeInt(root, "pageSize", 20);
                    var data = await _forgeApi.ListNotificationsAsync(baseUrl, token, category, unreadOnly, page, pageSize);
                    Post(new { type = "forgeNotificationsList", payload = new { requestId, data } });
                    return true;
                }

                case "forgeNotificationRead":
                {
                    var token = RequireActiveForgeToken();
                    var id = GetForgeLong(root, "id");
                    await _forgeApi.MarkNotificationReadAsync(baseUrl, token, id);
                    var unread = await _forgeApi.GetUnreadNotificationCountAsync(baseUrl, token);
                    Post(new { type = "forgeNotificationsUnread", payload = unread });
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, id } });
                    return true;
                }

                case "forgeNotificationsReadAll":
                {
                    var token = RequireActiveForgeToken();
                    var category = GetForgeString(root, "category");
                    var data = await _forgeApi.MarkAllNotificationsReadAsync(baseUrl, token, string.IsNullOrWhiteSpace(category) ? null : category);
                    var unread = await _forgeApi.GetUnreadNotificationCountAsync(baseUrl, token);
                    Post(new { type = "forgeNotificationsUnread", payload = unread });
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, data } });
                    return true;
                }

                case "forgeNotificationDelete":
                {
                    var token = RequireActiveForgeToken();
                    var id = GetForgeLong(root, "id");
                    await _forgeApi.DeleteNotificationAsync(baseUrl, token, id);
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, id } });
                    return true;
                }

                case "forgeNotificationsDeleteRead":
                {
                    var token = RequireActiveForgeToken();
                    var data = await _forgeApi.DeleteReadNotificationsAsync(baseUrl, token);
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, data } });
                    return true;
                }

                // ---------------- 账号资料与头像 ----------------

                case "forgeAccountProfileGet":
                {
                    var token = RequireActiveForgeToken();
                    var profileTask = _forgeApi.GetAccountProfileAsync(baseUrl, token);
                    var idTask = _forgeApi.ListAccountIdentitiesAsync(baseUrl, token);
                    await Task.WhenAll(profileTask, idTask);
                    var profileJson = profileTask.Result;
                    var profileUid = GetForgeLong(profileJson, "publicUid");
                    var rawAvatar = GetForgeString(profileJson, "avatarUrl");
                    var cachedAvatar = await TryCacheForgeAvatarAsync(baseUrl, rawAvatar);
                    var avatars = new Dictionary<string, string>();
                    if (profileUid > 0 && !string.IsNullOrEmpty(cachedAvatar))
                        avatars[profileUid.ToString()] = cachedAvatar;
                    Post(new
                    {
                        type = "forgeAccountProfile",
                        payload = new
                        {
                            requestId,
                            baseUrl,
                            profile = profileJson,
                            identities = idTask.Result,
                            cachedAvatarUrl = cachedAvatar,
                            mediaCache = new { avatars }
                        }
                    });
                    return true;
                }

                case "forgeAccountProfileUpdate":
                {
                    var token = RequireActiveForgeToken();
                    var displayName = GetForgeString(root, "displayName");
                    var handle = GetForgeString(root, "handle");
                    var bio = GetForgeString(root, "bio");
                    var data = await _forgeApi.UpdateAccountProfileAsync(baseUrl, token, displayName, handle, bio);
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, data } });
                    Post(new { type = "toast", message = "资料修改已提交审核。" });
                    return true;
                }

                case "forgeAccountAvatarPickAndUpload":
                {
                    var token = RequireActiveForgeToken();
                    var picked = PickSingleFile("选择个人头像图片", "图片文件 (*.png;*.jpg;*.jpeg;*.webp)|*.png;*.jpg;*.jpeg;*.webp");
                    if (string.IsNullOrEmpty(picked))
                    {
                        Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = false, cancelled = true } });
                        return true;
                    }
                    var data = await _forgeApi.UploadAccountAvatarAsync(baseUrl, token, picked);
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, data } });
                    Post(new { type = "toast", message = "个人头像已更新。" });
                    await HandleForgeAuthInitAsync(baseUrl, "");
                    return true;
                }

                case "forgeAccountAvatarDelete":
                {
                    var token = RequireActiveForgeToken();
                    var data = await _forgeApi.DeleteAccountAvatarAsync(baseUrl, token);
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, data } });
                    Post(new { type = "toast", message = "已清除自定义头像。" });
                    await HandleForgeAuthInitAsync(baseUrl, "");
                    return true;
                }

                // ---------------- Webhook 管理 ----------------

                case "forgeWebhooksList":
                {
                    var token = RequireActiveForgeToken();
                    var data = await _forgeApi.ListWebhooksAsync(baseUrl, token);
                    Post(new { type = "forgeWebhooksList", payload = new { requestId, data } });
                    return true;
                }

                case "forgeWebhookCreate":
                {
                    var token = RequireActiveForgeToken();
                    var body = root.GetProperty("payload");
                    var data = await _forgeApi.CreateWebhookAsync(baseUrl, token, body);
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, data } });
                    return true;
                }

                case "forgeWebhookUpdate":
                {
                    var token = RequireActiveForgeToken();
                    var id = GetForgeString(root, "id");
                    var body = root.GetProperty("payload");
                    var data = await _forgeApi.UpdateWebhookAsync(baseUrl, token, id, body);
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, data } });
                    return true;
                }

                case "forgeWebhookRotateSecret":
                {
                    var token = RequireActiveForgeToken();
                    var id = GetForgeString(root, "id");
                    var data = await _forgeApi.RotateWebhookSecretAsync(baseUrl, token, id);
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, data } });
                    return true;
                }

                case "forgeWebhookDelete":
                {
                    var token = RequireActiveForgeToken();
                    var id = GetForgeString(root, "id");
                    await _forgeApi.DeleteWebhookAsync(baseUrl, token, id);
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, id } });
                    return true;
                }

                case "forgeWebhookTest":
                {
                    var token = RequireActiveForgeToken();
                    var id = GetForgeString(root, "id");
                    var data = await _forgeApi.TestWebhookAsync(baseUrl, token, id);
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, data } });
                    return true;
                }

                case "forgeWebhookDeliveries":
                {
                    var token = RequireActiveForgeToken();
                    var id = GetForgeString(root, "id");
                    var limit = GetForgeInt(root, "limit", 25);
                    var data = await _forgeApi.ListWebhookDeliveriesAsync(baseUrl, token, id, limit);
                    Post(new { type = "forgeWebhookDeliveries", payload = new { requestId, id, data } });
                    return true;
                }

                case "forgeWebhookRedeliver":
                {
                    var token = RequireActiveForgeToken();
                    var id = GetForgeString(root, "id");
                    var deliveryId = GetForgeString(root, "deliveryId");
                    var data = await _forgeApi.RedeliverWebhookAsync(baseUrl, token, id, deliveryId);
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, data } });
                    return true;
                }

                // ---------------- PAT 个人访问令牌管理 ----------------

                case "forgeTokensList":
                {
                    var token = RequireActiveForgeToken();
                    var items = await _forgeApi.ListAuthorTokensAsync(baseUrl, token);
                    Post(new { type = "forgeTokensList", payload = new { requestId, items } });
                    return true;
                }

                case "forgeTokenCreate":
                {
                    var token = RequireActiveForgeToken();
                    var name = GetForgeString(root, "name");
                    var scope = GetForgeString(root, "scope", "publish");
                    int? expireDays = root.TryGetProperty("expireDays", out var expEl) && expEl.TryGetInt32(out var expVal) && expVal > 0
                        ? expVal
                        : null;
                    var created = await _forgeApi.CreateAuthorTokenAsync(baseUrl, token, name, expireDays, scope);
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, data = created } });
                    return true;
                }

                case "forgeTokenRevoke":
                {
                    var token = RequireActiveForgeToken();
                    var tokenId = GetForgeLong(root, "tokenId");
                    await _forgeApi.RevokeAuthorTokenAsync(baseUrl, token, tokenId);
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, tokenId } });
                    return true;
                }
            }
        }
        catch (ForgeApiException ex)
        {
            if (ex.StatusCode == 401 && type is not ("forgeAuthLoginWithToken" or "forgeAuthStartDevice"))
            {
                ForgeAuth.ClearSession(baseUrl);
                Post(new
                {
                    type = "forgeAuthState",
                    payload = new
                    {
                        baseUrl,
                        authenticated = false,
                        error = "Forge 登录已失效或令牌已被吊销，请重新登录。"
                    }
                });
            }

            Post(new
            {
                type = "forgeActionResult",
                payload = new
                {
                    requestId,
                    action = type,
                    ok = false,
                    status = ex.StatusCode,
                    code = ex.ErrorCode,
                    requiredScope = ex.RequiredScope,
                    grantedScope = ex.GrantedScope,
                    error = ex.Message
                }
            });
            return true;
        }
        catch (OperationCanceledException)
        {
            Post(new
            {
                type = "forgeActionResult",
                payload = new { requestId, action = type, ok = false, cancelled = true, error = "操作已取消。" }
            });
            return true;
        }
        catch (Exception ex)
        {
            _workshopLogger.LogError(ex, "Forge 消息处理失败：type={Type}", type);
            Post(new
            {
                type = "forgeActionResult",
                payload = new { requestId, action = type, ok = false, error = ex.Message }
            });
            return true;
        }

        return false;
    }

    private async Task HandleForgeAuthInitAsync(string baseUrl, string requestId)
    {
        var loaded = ForgeAuth.LoadSession(baseUrl);
        if (loaded is null)
        {
            Post(new
            {
                type = "forgeAuthState",
                payload = new { requestId, baseUrl, authenticated = false }
            });
            return;
        }

        var (token, cached) = loaded.Value;
        // 先推本地缓存快照避免页面闪烁，再异步向服务端核验
        var cachedAvatar = await TryCacheForgeAvatarAsync(baseUrl, cached.AvatarUrl);
        Post(new
        {
            type = "forgeAuthState",
            payload = new
            {
                requestId,
                baseUrl,
                authenticated = true,
                verifying = true,
                user = new
                {
                    userId = cached.UserId,
                    publicUid = cached.PublicUid,
                    displayName = cached.DisplayName,
                    handle = cached.Handle,
                    avatarUrl = cachedAvatar,
                    role = cached.Role
                },
                token = new
                {
                    id = cached.TokenId,
                    name = cached.TokenName,
                    scope = cached.Scope,
                    expiresAt = cached.ExpiresAtUtc
                }
            }
        });

        try
        {
            var me = await _forgeApi.GetMeAsync(baseUrl, token);
            if (!me.Authenticated)
            {
                ForgeAuth.ClearSession(baseUrl);
                Post(new { type = "forgeAuthState", payload = new { requestId, baseUrl, authenticated = false, error = "登录会话已过期，请重新登录。" } });
                return;
            }

            ForgeAuthorToken? tokenInfo = null;
            try { tokenInfo = await _forgeApi.GetCurrentTokenAsync(baseUrl, token); } catch { }

            ForgeAuth.UpdateCachedProfile(baseUrl, me, tokenInfo);
            var avatar = await TryCacheForgeAvatarAsync(baseUrl, me.AvatarUrl);

            Post(new
            {
                type = "forgeAuthState",
                payload = new
                {
                    requestId,
                    baseUrl,
                    authenticated = true,
                    verifying = false,
                    user = new
                    {
                        userId = me.UserId,
                        publicUid = me.PublicUid,
                        displayName = me.DisplayName,
                        handle = me.Handle,
                        bio = me.Bio,
                        provider = me.Provider,
                        providerLogin = me.ProviderLogin,
                        avatarUrl = avatar,
                        role = me.Role
                    },
                    token = new
                    {
                        id = tokenInfo?.Id ?? me.TokenId ?? cached.TokenId,
                        name = tokenInfo?.Name ?? cached.TokenName,
                        prefix = tokenInfo?.Prefix ?? "",
                        scope = tokenInfo?.Scope ?? me.TokenScope ?? cached.Scope,
                        expiresAt = tokenInfo?.ExpiresAt ?? cached.ExpiresAtUtc
                    }
                }
            });

            // 顺便刷新未读站内信角标
            try
            {
                var unread = await _forgeApi.GetUnreadNotificationCountAsync(baseUrl, token);
                Post(new { type = "forgeNotificationsUnread", payload = unread });
            }
            catch { }
        }
        catch (ForgeApiException ex) when (ex.StatusCode == 401)
        {
            ForgeAuth.ClearSession(baseUrl);
            Post(new { type = "forgeAuthState", payload = new { requestId, baseUrl, authenticated = false, error = "令牌已过期或被吊销。" } });
        }
        catch (Exception ex)
        {
            _workshopLogger.LogWarning(ex, "核验 Forge 登录态失败（网络不可达时保留本地缓存）");
        }
    }

    private async Task HandleForgeStartDeviceAuthAsync(string baseUrl, string scope)
    {
        _forgeDeviceAuthCts?.Cancel();
        _forgeDeviceAuthCts?.Dispose();
        _forgeDeviceAuthCts = new CancellationTokenSource(TimeSpan.FromMinutes(15));
        var ct = _forgeDeviceAuthCts.Token;

        Post(new { type = "forgeDeviceAuthState", payload = new { phase = "starting", message = "正在向 Forge 申请设备验证码…" } });

        try
        {
            var started = await _forgeApi.StartDeviceAuthAsync(baseUrl, scope, Environment.MachineName, ct);
            var openUrl = !string.IsNullOrWhiteSpace(started.VerificationUriComplete)
                ? started.VerificationUriComplete
                : started.VerificationUri;

            Post(new
            {
                type = "forgeDeviceAuthState",
                payload = new
                {
                    phase = "waiting",
                    userCode = started.UserCode,
                    verificationUri = started.VerificationUri,
                    verificationUriComplete = openUrl,
                    requestedScope = started.RequestedScope,
                    expiresAt = DateTimeOffset.UtcNow.AddSeconds(started.ExpiresIn),
                    message = "请在打开的浏览器页面核对验证码并点击「确认批准授权」。"
                }
            });

            TryOpenExternal(openUrl);

            var intervalSec = Math.Max(2, started.Interval);
            var deadline = DateTimeOffset.UtcNow.AddSeconds(Math.Max(60, started.ExpiresIn));
            while (DateTimeOffset.UtcNow < deadline && !ct.IsCancellationRequested)
            {
                await Task.Delay(TimeSpan.FromSeconds(intervalSec), ct);
                try
                {
                    var minted = await _forgeApi.PollDeviceTokenAsync(baseUrl, started.DeviceCode, ct);
                    ForgeAuth.SaveSession(
                        baseUrl,
                        minted.AccessToken,
                        minted.Scope,
                        minted.TokenId,
                        minted.TokenName,
                        minted.ExpiresAt,
                        minted.User.UserId,
                        minted.User.PublicUid,
                        minted.User.DisplayName,
                        minted.User.Handle,
                        minted.User.AvatarUrl,
                        minted.User.Role);

                    Post(new
                    {
                        type = "forgeDeviceAuthState",
                        payload = new
                        {
                            phase = "approved",
                            message = $"欢迎回来，{minted.User.DisplayName}！",
                            scope = minted.Scope
                        }
                    });
                    Post(new { type = "toast", message = $"已登录 Forge：{minted.User.DisplayName}" });
                    await HandleForgeAuthInitAsync(baseUrl, "");
                    return;
                }
                catch (ForgeApiException ex) when (ex.ErrorCode == "authorization_pending")
                {
                    continue;
                }
                catch (ForgeApiException ex) when (ex.ErrorCode == "slow_down")
                {
                    intervalSec = Math.Max(intervalSec + 2, ex.IntervalSeconds ?? intervalSec + 2);
                    continue;
                }
                catch (ForgeApiException ex) when (ex.ErrorCode is "access_denied" or "expired_token")
                {
                    Post(new { type = "forgeDeviceAuthState", payload = new { phase = "error", error = ex.Message } });
                    return;
                }
            }

            if (!ct.IsCancellationRequested)
            {
                Post(new { type = "forgeDeviceAuthState", payload = new { phase = "error", error = "设备验证码已过期，请重新发起登录。" } });
            }
        }
        catch (OperationCanceledException)
        {
            // 用户主动取消
        }
        catch (Exception ex)
        {
            _workshopLogger.LogWarning(ex, "Forge 设备码登录失败");
            Post(new { type = "forgeDeviceAuthState", payload = new { phase = "error", error = ex.Message } });
        }
    }

    private async Task HandleForgeLoginWithTokenAsync(string baseUrl, string rawToken, string requestId)
    {
        var token = rawToken.Trim();
        if (string.IsNullOrWhiteSpace(token))
            throw new ForgeApiException(400, "请输入个人访问令牌（以 fhy_ 开头）。");

        var me = await _forgeApi.GetMeAsync(baseUrl, token);
        if (!me.Authenticated)
            throw new ForgeApiException(401, "令牌无效或已过期。");

        ForgeAuthorToken? tokenInfo = null;
        try { tokenInfo = await _forgeApi.GetCurrentTokenAsync(baseUrl, token); } catch { }

        ForgeAuth.SaveSession(
            baseUrl,
            token,
            tokenInfo?.Scope ?? me.TokenScope ?? "full",
            tokenInfo?.Id ?? me.TokenId ?? 0,
            tokenInfo?.Name ?? "手动粘贴令牌",
            tokenInfo?.ExpiresAt,
            me.UserId,
            me.PublicUid,
            me.DisplayName,
            me.Handle,
            me.AvatarUrl,
            me.Role);

        Post(new { type = "forgeActionResult", payload = new { requestId, action = "forgeAuthLoginWithToken", ok = true } });
        Post(new { type = "toast", message = $"已通过 PAT 登录 Forge：{me.DisplayName}" });
        await HandleForgeAuthInitAsync(baseUrl, "");
    }

    private async Task HandleForgeLogoutAsync(string baseUrl, string requestId)
    {
        var token = TryGetActiveForgeToken();
        if (!string.IsNullOrEmpty(token))
        {
            try
            {
                await _forgeApi.RevokeCurrentTokenAsync(baseUrl, token);
            }
            catch (Exception ex)
            {
                _workshopLogger.LogWarning(ex, "远端吊销 Forge PAT 失败，将继续清除本地会话");
            }
        }

        ForgeAuth.ClearSession(baseUrl);
        Post(new { type = "forgeAuthState", payload = new { baseUrl, authenticated = false } });
        Post(new { type = "forgeNotificationsUnread", payload = new { unreadCount = 0, latestId = 0 } });
        Post(new { type = "forgeActionResult", payload = new { requestId, action = "forgeAuthLogout", ok = true } });
        Post(new { type = "toast", message = "已退出 Forge 账号登录。" });
    }

    private async Task<string> TryCacheForgeAvatarAsync(string baseUrl, string? avatarUrl)
    {
        if (string.IsNullOrWhiteSpace(avatarUrl)) return "";
        try
        {
            return await _workshopService.CacheAvatarAsync(baseUrl, avatarUrl) ?? "";
        }
        catch
        {
            return "";
        }
    }

    private string? PickSingleFile(string title, string filter)
    {
        string? picked = null;
        Dispatcher.Invoke(() =>
        {
            var dlg = new OpenFileDialog
            {
                Title = title,
                Filter = filter,
                Multiselect = false,
                CheckFileExists = true
            };
            if (dlg.ShowDialog(this) == true)
                picked = dlg.FileName;
        });
        return picked;
    }

    private static string GetForgeString(JsonElement root, string name, string fallback = "")
        => root.TryGetProperty(name, out var el) && el.ValueKind == JsonValueKind.String
            ? el.GetString() ?? fallback
            : fallback;

    private static int GetForgeInt(JsonElement root, string name, int fallback = 0)
        => root.TryGetProperty(name, out var el) && el.TryGetInt32(out var v) ? v : fallback;

    private static long GetForgeLong(JsonElement root, string name, long fallback = 0)
        => root.TryGetProperty(name, out var el) && el.TryGetInt64(out var v) ? v : fallback;

    private static bool GetForgeBool(JsonElement root, string name, bool fallback = false)
        => root.TryGetProperty(name, out var el) && el.ValueKind is JsonValueKind.True or JsonValueKind.False
            ? el.GetBoolean()
            : fallback;

    /// <summary>
    /// 收集当前已命中本地虚拟域名缓存的封面/头像/预览图，并对未命中的资源异步排队缓存
    /// （下载完成后会通过 <c>workshopMediaCached</c> 推送到前端）。
    /// </summary>
    private object BuildAndQueueForgeMediaCache(
        string baseUrl,
        IEnumerable<(string Id, string? CoverUrl)>? modCovers = null,
        IEnumerable<(string Id, string? CoverUrl)>? resourceCovers = null,
        IEnumerable<WorkshopAuthorRef?>? owners = null,
        IEnumerable<(string ResourceId, string Sha256, string? Url)>? resourcePreviews = null)
    {
        var modList = (modCovers ?? []).ToList();
        var resList = (resourceCovers ?? []).ToList();
        var ownerList = (owners ?? []).Where(o => o is not null && o.PublicUid > 0 && !string.IsNullOrWhiteSpace(o.AvatarUrl)).ToList();
        var previewList = (resourcePreviews ?? []).ToList();

        var cachedMods = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var (id, cover) in modList)
        {
            if (string.IsNullOrWhiteSpace(id) || string.IsNullOrWhiteSpace(cover)) continue;
            var local = _workshopService.TryGetCachedCoverUrl(id, cover);
            if (!string.IsNullOrEmpty(local)) cachedMods[id] = local;
        }

        var cachedResources = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var (id, cover) in resList)
        {
            if (string.IsNullOrWhiteSpace(id) || string.IsNullOrWhiteSpace(cover)) continue;
            var local = _workshopService.TryGetCachedResourceCoverUrl(id, cover);
            if (!string.IsNullOrEmpty(local)) cachedResources[id] = local;
        }

        var cachedAvatars = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var owner in ownerList)
        {
            var local = _workshopService.TryGetCachedAvatarUrl(baseUrl, owner!.AvatarUrl);
            if (!string.IsNullOrEmpty(local)) cachedAvatars[owner.PublicUid.ToString()] = local;
        }

        var cachedPreviews = new Dictionary<string, Dictionary<string, string>>(StringComparer.OrdinalIgnoreCase);
        foreach (var (resId, sha, url) in previewList)
        {
            if (string.IsNullOrWhiteSpace(resId) || string.IsNullOrWhiteSpace(sha) || string.IsNullOrWhiteSpace(url)) continue;
            var local = _workshopService.TryGetCachedResourcePreviewUrl(resId, sha, url);
            if (string.IsNullOrEmpty(local)) continue;
            if (!cachedPreviews.TryGetValue(resId, out var map))
            {
                map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                cachedPreviews[resId] = map;
            }
            map[sha] = local;
        }

        QueueWorkshopMediaCaching(baseUrl, modList, resList, ownerList, previewList);

        return new
        {
            modCovers = cachedMods,
            resourceCovers = cachedResources,
            avatars = cachedAvatars,
            resourcePreviews = cachedPreviews
        };
    }

    private object BuildAndQueueRankingsMediaCache(string baseUrl, string kind, JsonElement data)
    {
        var modCovers = new List<(string Id, string? CoverUrl)>();
        var resCovers = new List<(string Id, string? CoverUrl)>();
        var owners = new List<WorkshopAuthorRef?>();

        if (data.ValueKind == JsonValueKind.Object
            && data.TryGetProperty("items", out var itemsEl)
            && itemsEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in itemsEl.EnumerateArray())
            {
                if (item.ValueKind != JsonValueKind.Object) continue;

                if (kind == "mods" && item.TryGetProperty("mod", out var modEl) && modEl.ValueKind == JsonValueKind.Object)
                {
                    var id = GetForgeString(modEl, "id");
                    var cover = GetForgeString(modEl, "coverUrl");
                    if (!string.IsNullOrEmpty(id) && !string.IsNullOrEmpty(cover))
                        modCovers.Add((id, cover));
                    owners.Add(TryParseForgeOwner(modEl));
                }
                else if (kind == "resources" && item.TryGetProperty("resource", out var resEl) && resEl.ValueKind == JsonValueKind.Object)
                {
                    var id = GetForgeString(resEl, "id");
                    var cover = GetForgeString(resEl, "coverUrl");
                    if (!string.IsNullOrEmpty(id) && !string.IsNullOrEmpty(cover))
                        resCovers.Add((id, cover));
                    owners.Add(TryParseForgeOwner(resEl));
                }
                else if (kind == "authors")
                {
                    var uid = GetForgeLong(item, "publicUid");
                    var avatar = GetForgeString(item, "avatarUrl");
                    if (uid > 0 && !string.IsNullOrEmpty(avatar))
                    {
                        owners.Add(new WorkshopAuthorRef
                        {
                            PublicUid = uid,
                            DisplayName = GetForgeString(item, "displayName"),
                            Handle = GetForgeString(item, "handle"),
                            AvatarUrl = avatar
                        });
                    }
                }
            }
        }

        return BuildAndQueueForgeMediaCache(baseUrl, modCovers, resCovers, owners);
    }

    private static WorkshopAuthorRef? TryParseForgeOwner(JsonElement container)
    {
        if (!container.TryGetProperty("owner", out var ownerEl) || ownerEl.ValueKind != JsonValueKind.Object)
            return null;
        var uid = GetForgeLong(ownerEl, "publicUid");
        var avatar = GetForgeString(ownerEl, "avatarUrl");
        if (uid <= 0 || string.IsNullOrEmpty(avatar)) return null;
        return new WorkshopAuthorRef
        {
            PublicUid = uid,
            DisplayName = GetForgeString(ownerEl, "displayName"),
            Handle = GetForgeString(ownerEl, "handle"),
            AvatarUrl = avatar
        };
    }

    private static List<(string Id, string? CoverUrl)> ExtractForgeItemCovers(JsonElement listJson)
    {
        var result = new List<(string Id, string? CoverUrl)>();
        if (listJson.ValueKind == JsonValueKind.Object
            && listJson.TryGetProperty("items", out var itemsEl)
            && itemsEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in itemsEl.EnumerateArray())
            {
                if (item.ValueKind != JsonValueKind.Object) continue;
                var id = GetForgeString(item, "id");
                var cover = GetForgeString(item, "coverUrl");
                if (!string.IsNullOrEmpty(id) && !string.IsNullOrEmpty(cover))
                    result.Add((id, cover));
            }
        }
        return result;
    }

    private static List<(string ResourceId, string Sha256, string? Url)> ExtractForgeResourcePreviews(JsonElement resDetailJson)
    {
        var result = new List<(string ResourceId, string Sha256, string? Url)>();
        if (resDetailJson.ValueKind != JsonValueKind.Object) return result;
        var resId = GetForgeString(resDetailJson, "id");
        if (string.IsNullOrEmpty(resId)) return result;

        if (resDetailJson.TryGetProperty("previews", out var previewsEl) && previewsEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var p in previewsEl.EnumerateArray())
            {
                if (p.ValueKind != JsonValueKind.Object) continue;
                var sha = GetForgeString(p, "sha256");
                var url = GetForgeString(p, "url");
                if (!string.IsNullOrEmpty(sha) && !string.IsNullOrEmpty(url))
                    result.Add((resId, sha, url));
            }
        }
        return result;
    }
}
