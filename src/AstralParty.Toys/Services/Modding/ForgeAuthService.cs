using System.Security.Cryptography;
using System.Text;

namespace AstralParty.Toys.Services.Modding;

/// <summary>
/// 管理 Windows Toys 侧的 Forge Hiynet 个人访问令牌（PAT）持久化存储。
/// 使用当前 Windows 用户的 DPAPI（<see cref="ProtectedData"/>）加密落盘，
/// 并按规范化的 Forge 站点地址隔离会话，绝不输出明文令牌到日志。
/// </summary>
public sealed class ForgeAuthService
{
    private readonly ToysConfigStore _configStore;
    private readonly ILogger<ForgeAuthService> _logger;

    public ForgeAuthService(ToysConfigStore configStore, ILogger<ForgeAuthService>? logger = null)
    {
        _configStore = configStore;
        _logger = logger ?? ToysLog.CreateLogger<ForgeAuthService>();
    }

    public (string Token, ForgeStoredSession Session)? LoadSession(string baseUrl)
    {
        var key = WorkshopService.NormalizeBaseUrl(baseUrl);
        var cfg = _configStore.Load();
        if (cfg.Workshop.ForgeSessions is null || !cfg.Workshop.ForgeSessions.TryGetValue(key, out var stored))
            return null;

        if (string.IsNullOrWhiteSpace(stored.ProtectedTokenBase64))
            return null;

        try
        {
            var cipher = Convert.FromBase64String(stored.ProtectedTokenBase64);
            var plain = ProtectedData.Unprotect(cipher, optionalEntropy: null, DataProtectionScope.CurrentUser);
            var token = Encoding.UTF8.GetString(plain).Trim();
            if (string.IsNullOrEmpty(token)) return null;
            return (token, stored);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "解密 Forge 会话令牌失败（host={Host}），将视作未登录", key);
            return null;
        }
    }

    public string? TryGetActiveToken(string baseUrl)
        => LoadSession(baseUrl)?.Token;

    public void SaveSession(
        string baseUrl,
        string plaintextToken,
        string scope,
        long tokenId,
        string tokenName,
        DateTimeOffset? expiresAt,
        long userId,
        long publicUid,
        string displayName,
        string handle,
        string avatarUrl,
        string role)
    {
        var key = WorkshopService.NormalizeBaseUrl(baseUrl);
        var plain = Encoding.UTF8.GetBytes(plaintextToken.Trim());
        var cipher = ProtectedData.Protect(plain, optionalEntropy: null, DataProtectionScope.CurrentUser);
        var encoded = Convert.ToBase64String(cipher);

        _configStore.Update(cfg =>
        {
            cfg.Workshop.ForgeSessions ??= new Dictionary<string, ForgeStoredSession>(StringComparer.OrdinalIgnoreCase);
            cfg.Workshop.ForgeSessions[key] = new ForgeStoredSession
            {
                ProtectedTokenBase64 = encoded,
                TokenId = tokenId,
                TokenName = tokenName ?? "",
                Scope = string.IsNullOrWhiteSpace(scope) ? "full" : scope.Trim().ToLowerInvariant(),
                ExpiresAtUtc = expiresAt,
                UserId = userId,
                PublicUid = publicUid,
                DisplayName = displayName ?? "",
                Handle = handle ?? "",
                AvatarUrl = avatarUrl ?? "",
                Role = string.IsNullOrWhiteSpace(role) ? "user" : role.Trim(),
                SavedAtUtc = DateTimeOffset.UtcNow
            };
        });

        _logger.LogInformation("已保存 Forge 登录会话：host={Host}, uid={PublicUid}, scope={Scope}", key, publicUid, scope);
    }

    public void UpdateCachedProfile(string baseUrl, ForgeAuthMe me, ForgeAuthorToken? tokenInfo)
    {
        var key = WorkshopService.NormalizeBaseUrl(baseUrl);
        _configStore.Update(cfg =>
        {
            if (cfg.Workshop.ForgeSessions is null || !cfg.Workshop.ForgeSessions.TryGetValue(key, out var existing))
                return;

            existing.UserId = me.UserId;
            existing.PublicUid = me.PublicUid;
            existing.DisplayName = me.DisplayName;
            existing.Handle = me.Handle;
            existing.AvatarUrl = me.AvatarUrl;
            existing.Role = me.Role;
            if (tokenInfo is not null)
            {
                existing.TokenId = tokenInfo.Id;
                existing.TokenName = tokenInfo.Name;
                existing.Scope = tokenInfo.Scope;
                existing.ExpiresAtUtc = tokenInfo.ExpiresAt;
            }
            else if (!string.IsNullOrWhiteSpace(me.TokenScope))
            {
                existing.Scope = me.TokenScope!;
            }
        });
    }

    public void ClearSession(string baseUrl)
    {
        var key = WorkshopService.NormalizeBaseUrl(baseUrl);
        _configStore.Update(cfg =>
        {
            cfg.Workshop.ForgeSessions?.Remove(key);
        });
        _logger.LogInformation("已清除本地 Forge 登录会话：host={Host}", key);
    }
}
