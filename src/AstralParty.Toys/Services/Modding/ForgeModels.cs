using System.Text.Json;

namespace AstralParty.Toys.Services.Modding;

/// <summary>Forge API 调用异常（包含 RFC 7807 / RFC 8628 错误细节）。</summary>
public sealed class ForgeApiException : Exception
{
    public int StatusCode { get; }
    public string ErrorCode { get; }
    public string? RequiredScope { get; }
    public string? GrantedScope { get; }
    public int? IntervalSeconds { get; }

    public ForgeApiException(
        int statusCode,
        string message,
        string errorCode = "",
        string? requiredScope = null,
        string? grantedScope = null,
        int? intervalSeconds = null) : base(message)
    {
        StatusCode = statusCode;
        ErrorCode = errorCode;
        RequiredScope = requiredScope;
        GrantedScope = grantedScope;
        IntervalSeconds = intervalSeconds;
    }
}

public sealed record ForgeUploadProgress(
    string Phase,
    string Message,
    double Percent,
    int? CompletedSteps = null,
    int? TotalSteps = null,
    long? ReusedBytes = null,
    long? UploadBytes = null);

public sealed class ForgeDeviceCodeResponse
{
    public string DeviceCode { get; set; } = "";
    public string UserCode { get; set; } = "";
    public string VerificationUri { get; set; } = "";
    public string VerificationUriComplete { get; set; } = "";
    public int ExpiresIn { get; set; } = 900;
    public int Interval { get; set; } = 5;
    public string RequestedScope { get; set; } = "full";
}

public sealed class ForgeDeviceTokenUser
{
    public long UserId { get; set; }
    public long PublicUid { get; set; }
    public string DisplayName { get; set; } = "";
    public string Handle { get; set; } = "";
    public string AvatarUrl { get; set; } = "";
    public string Role { get; set; } = "user";
}

public sealed class ForgeDeviceTokenResponse
{
    public string AccessToken { get; set; } = "";
    public string TokenType { get; set; } = "Bearer";
    public string Scope { get; set; } = "full";
    public long TokenId { get; set; }
    public string TokenName { get; set; } = "";
    public string ClientName { get; set; } = "";
    public DateTimeOffset? ExpiresAt { get; set; }
    public ForgeDeviceTokenUser User { get; set; } = new();
}

public sealed class ForgeAuthMe
{
    public bool Authenticated { get; set; }
    public long UserId { get; set; }
    public long PublicUid { get; set; }
    public string Provider { get; set; } = "";
    public string ProviderLogin { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public string Handle { get; set; } = "";
    public string Bio { get; set; } = "";
    public string AvatarUrl { get; set; } = "";
    public string Role { get; set; } = "user";
    public string Status { get; set; } = "active";
    public string AuthType { get; set; } = "";
    public long? TokenId { get; set; }
    public string? TokenScope { get; set; }
    public string? TokenClient { get; set; }
}

public sealed class ForgeAuthorToken
{
    public long Id { get; set; }
    public string Name { get; set; } = "";
    public string Prefix { get; set; } = "";
    public string Scope { get; set; } = "full";
    public string ClientName { get; set; } = "web";
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset? LastUsedAt { get; set; }
    public DateTimeOffset? ExpiresAt { get; set; }
    public DateTimeOffset? RevokedAt { get; set; }
}

public sealed class ForgeCreatedToken
{
    public long Id { get; set; }
    public string Name { get; set; } = "";
    public string Prefix { get; set; } = "";
    public string Scope { get; set; } = "publish";
    public string ClientName { get; set; } = "toys";
    public string Token { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset? ExpiresAt { get; set; }
}

public sealed class ForgeDeltaFileEntry
{
    public string Path { get; set; } = "";
    public string Sha256 { get; set; } = "";
    public long Size { get; set; }
}

public sealed class ForgeDeltaUploadSession
{
    public string UploadId { get; set; } = "";
    public string ResourceType { get; set; } = "";
    public string FileName { get; set; } = "";
    public string Status { get; set; } = "";
    public bool InstantHit { get; set; }
    public string SubmissionId { get; set; } = "";
    public int TotalFiles { get; set; }
    public int ReusedFiles { get; set; }
    public long ReusedBytes { get; set; }
    public long MissingBytes { get; set; }
    public int FileChunkSize { get; set; } = 8 * 1024 * 1024;
    public List<string> MissingFileShas { get; set; } = [];
}

public sealed class ForgeResourceUploadSession
{
    public string UploadId { get; set; } = "";
    public string ResourceType { get; set; } = "";
    public string FileName { get; set; } = "";
    public long TotalSize { get; set; }
    public int ChunkSize { get; set; } = 8 * 1024 * 1024;
    public int TotalChunks { get; set; }
    public List<int> ReceivedChunks { get; set; } = [];
    public string Status { get; set; } = "";
    public bool InstantHit { get; set; }
    public string SubmissionId { get; set; } = "";
}

public sealed class ForgeResourceSubmissionSummary
{
    public string Id { get; set; } = "";
    public string Status { get; set; } = "";
    public string InspectStatus { get; set; } = "";
    public string InspectStage { get; set; } = "";
    public string InspectError { get; set; } = "";
    public string ResourceId { get; set; } = "";
    public string ResourceType { get; set; } = "";
    public string Version { get; set; } = "";
    public JsonElement RawJson { get; set; }
}
