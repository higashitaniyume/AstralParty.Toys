using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace AstralParty.Toys.Services.Modding;

/// <summary>
/// Windows Toys 侧完整的 Forge Hiynet 认证与业务 HTTP 客户端。
/// 覆盖：RFC 8628 设备码登录、令牌自查/自吊销、排行榜与公告、模组与资源投稿
/// （含文件级增量秒传、8 MB 分片上传与后台校验轮询）、作者工作台全量管理、
/// Webhook、站内信与账号资料/头像。
/// </summary>
public sealed class ForgeApiService : IDisposable
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true
    };

    private readonly ILogger<ForgeApiService> _logger;
    private HttpClient? _http;

    /// <summary>测试替换点（与 WorkshopService.ApiHandlerOverride 对齐）。</summary>
    internal HttpMessageHandler? ApiHandlerOverride { get; set; }

    public ForgeApiService(ILogger<ForgeApiService>? logger = null)
    {
        _logger = logger ?? ToysLog.CreateLogger<ForgeApiService>();
    }

    private HttpClient Http => _http ??= CreateClient(ApiHandlerOverride);

    private static HttpClient CreateClient(HttpMessageHandler? handlerOverride)
    {
        var client = handlerOverride is not null
            ? new HttpClient(handlerOverride, disposeHandler: false)
            : new HttpClient(new SocketsHttpHandler
            {
                AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate | DecompressionMethods.Brotli,
                PooledConnectionLifetime = TimeSpan.FromMinutes(10)
            });

        client.Timeout = TimeSpan.FromMinutes(15);
        client.DefaultRequestHeaders.UserAgent.Clear();
        client.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", WorkshopService.UserAgent);
        client.DefaultRequestHeaders.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        return client;
    }

    public void Dispose() => _http?.Dispose();

    // ============================== 认证与设备码 ==============================

    public Task<ForgeDeviceCodeResponse> StartDeviceAuthAsync(
        string baseUrl,
        string scope = "full",
        string? deviceLabel = null,
        CancellationToken ct = default)
        => SendJsonAsync<ForgeDeviceCodeResponse>(
            baseUrl,
            HttpMethod.Post,
            "/api/auth/device/code",
            token: null,
            body: new
            {
                clientId = "toys",
                clientName = "AstralParty Toys",
                deviceLabel = string.IsNullOrWhiteSpace(deviceLabel) ? Environment.MachineName : deviceLabel.Trim(),
                scope
            },
            ct);

    public Task<ForgeDeviceTokenResponse> PollDeviceTokenAsync(
        string baseUrl,
        string deviceCode,
        CancellationToken ct = default)
        => SendJsonAsync<ForgeDeviceTokenResponse>(
            baseUrl,
            HttpMethod.Post,
            "/api/auth/device/token",
            token: null,
            body: new { deviceCode },
            ct);

    public Task<ForgeAuthMe> GetMeAsync(string baseUrl, string token, CancellationToken ct = default)
        => SendJsonAsync<ForgeAuthMe>(baseUrl, HttpMethod.Get, "/api/auth/me", token, body: null, ct);

    public Task<ForgeAuthorToken> GetCurrentTokenAsync(string baseUrl, string token, CancellationToken ct = default)
        => SendJsonAsync<ForgeAuthorToken>(baseUrl, HttpMethod.Get, "/api/account/tokens/current", token, body: null, ct);

    public Task RevokeCurrentTokenAsync(string baseUrl, string token, CancellationToken ct = default)
        => SendNoContentAsync(baseUrl, HttpMethod.Delete, "/api/account/tokens/current", token, body: null, ct);

    // ============================== 排行榜与公告 ==============================

    public Task<JsonElement> GetModRankingsAsync(
        string baseUrl, string period, int page, int pageSize, string language, CancellationToken ct = default)
        => SendRawJsonAsync(
            baseUrl,
            HttpMethod.Get,
            $"/api/rankings/mods?period={Uri.EscapeDataString(period)}&page={Math.Max(1, page)}&pageSize={Math.Clamp(pageSize, 1, 60)}&lang={Uri.EscapeDataString(language)}",
            token: null,
            body: null,
            ct);

    public Task<JsonElement> GetResourceRankingsAsync(
        string baseUrl, string period, string? resourceType, int page, int pageSize, string language, CancellationToken ct = default)
    {
        var path = $"/api/rankings/resources?period={Uri.EscapeDataString(period)}&page={Math.Max(1, page)}&pageSize={Math.Clamp(pageSize, 1, 60)}&lang={Uri.EscapeDataString(language)}";
        if (!string.IsNullOrWhiteSpace(resourceType))
            path += $"&type={Uri.EscapeDataString(resourceType.Trim())}";
        return SendRawJsonAsync(baseUrl, HttpMethod.Get, path, token: null, body: null, ct);
    }

    public Task<JsonElement> GetAuthorRankingsAsync(
        string baseUrl, string sort, int page, int pageSize, string language, CancellationToken ct = default)
        => SendRawJsonAsync(
            baseUrl,
            HttpMethod.Get,
            $"/api/rankings/authors?sort={Uri.EscapeDataString(sort)}&page={Math.Max(1, page)}&pageSize={Math.Clamp(pageSize, 1, 60)}&lang={Uri.EscapeDataString(language)}",
            token: null,
            body: null,
            ct);

    public Task<JsonElement> GetAnnouncementsAsync(string baseUrl, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, "/api/site/announcements", token: null, body: null, ct);

    // ============================== 功能模组投稿 ==============================

    public Task<JsonElement> GetModSubmissionConfigAsync(string baseUrl, string? token, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, "/api/submissions/config", token, body: null, ct);

    public Task<JsonElement> InspectModUrlAsync(string baseUrl, string token, string url, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Post, "/api/submissions/inspect", token, new { url }, ct);

    public async Task<JsonElement> UploadModPackageAsync(
        string baseUrl, string token, string filePath, string? fallbackUrl, CancellationToken ct = default)
    {
        await using var fs = File.OpenRead(filePath);
        using var form = new MultipartFormDataContent();
        using var content = new StreamContent(fs);
        content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        form.Add(content, "file", Path.GetFileName(filePath));
        if (!string.IsNullOrWhiteSpace(fallbackUrl))
            form.Add(new StringContent(fallbackUrl.Trim()), "url");

        return await SendMultipartRawJsonAsync(baseUrl, HttpMethod.Post, "/api/submissions/inspect/upload", token, form, ct);
    }

    public async Task<JsonElement> ReplaceModSubmissionPackageAsync(
        string baseUrl, string token, string submissionId, string? filePath, string? url, CancellationToken ct = default)
    {
        using var form = new MultipartFormDataContent();
        FileStream? fs = null;
        try
        {
            if (!string.IsNullOrWhiteSpace(filePath))
            {
                fs = File.OpenRead(filePath);
                var content = new StreamContent(fs);
                content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
                form.Add(content, "file", Path.GetFileName(filePath));
            }
            if (!string.IsNullOrWhiteSpace(url))
                form.Add(new StringContent(url.Trim()), "url");

            return await SendMultipartRawJsonAsync(
                baseUrl,
                HttpMethod.Post,
                $"/api/submissions/{Uri.EscapeDataString(submissionId)}/package",
                token,
                form,
                ct);
        }
        finally
        {
            if (fs is not null) await fs.DisposeAsync();
        }
    }

    public async Task<JsonElement> UploadModSubmissionCoverAsync(
        string baseUrl, string token, string submissionId, string imagePath, CancellationToken ct = default)
    {
        await using var fs = File.OpenRead(imagePath);
        using var form = new MultipartFormDataContent();
        using var content = new StreamContent(fs);
        content.Headers.ContentType = new MediaTypeHeaderValue(GuessImageMime(imagePath));
        form.Add(content, "file", Path.GetFileName(imagePath));

        return await SendMultipartRawJsonAsync(
            baseUrl,
            HttpMethod.Post,
            $"/api/submissions/{Uri.EscapeDataString(submissionId)}/cover",
            token,
            form,
            ct);
    }

    public Task<JsonElement> DeleteModSubmissionCoverAsync(
        string baseUrl, string token, string submissionId, CancellationToken ct = default)
        => SendRawJsonAsync(
            baseUrl,
            HttpMethod.Delete,
            $"/api/submissions/{Uri.EscapeDataString(submissionId)}/cover",
            token,
            body: null,
            ct);

    public Task<JsonElement> UpdateModSubmissionAsync(
        string baseUrl, string token, string submissionId, JsonElement payload, CancellationToken ct = default)
        => SendRawJsonBodyAsync(
            baseUrl,
            HttpMethod.Patch,
            $"/api/submissions/{Uri.EscapeDataString(submissionId)}",
            token,
            payload.GetRawText(),
            ct);

    public Task<JsonElement> SubmitModSubmissionAsync(
        string baseUrl, string token, JsonElement payload, CancellationToken ct = default)
        => SendRawJsonBodyAsync(baseUrl, HttpMethod.Post, "/api/submissions", token, payload.GetRawText(), ct);

    public Task<JsonElement> ListMyModSubmissionsAsync(string baseUrl, string token, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, "/api/submissions/mine", token, body: null, ct);

    public Task<JsonElement> GetModSubmissionAsync(string baseUrl, string token, string id, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, $"/api/submissions/{Uri.EscapeDataString(id)}", token, body: null, ct);

    public Task WithdrawModSubmissionAsync(string baseUrl, string token, string id, CancellationToken ct = default)
        => SendNoContentAsync(baseUrl, HttpMethod.Delete, $"/api/submissions/{Uri.EscapeDataString(id)}", token, body: null, ct);

    // ============================== 资源包投稿与大文件增量/分片上传 ==============================

    public Task<JsonElement> GetResourceSubmissionConfigAsync(string baseUrl, string token, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, "/api/resource-submissions/config", token, body: null, ct);

    public Task<JsonElement> InspectResourceUrlAsync(
        string baseUrl, string token, string resourceType, string url, bool host, string? targetResourceId, CancellationToken ct = default)
        => SendRawJsonAsync(
            baseUrl,
            HttpMethod.Post,
            "/api/resource-submissions/inspect-url",
            token,
            new { resourceType, url, host, targetResourceId },
            ct);

    /// <summary>
    /// 上传本地资源 ZIP 包（优先走文件级增量秒传，自动回退 8 MB 分片上传），并持续轮询服务端校验直到通过或失败。
    /// </summary>
    public async Task<ForgeResourceSubmissionSummary> UploadResourcePackageAndInspectAsync(
        string baseUrl,
        string token,
        string zipPath,
        string resourceType,
        string? targetResourceId,
        bool useDelta,
        IProgress<ForgeUploadProgress>? progress,
        CancellationToken ct = default)
    {
        if (!File.Exists(zipPath))
            throw new FileNotFoundException("找不到指定的资源压缩包。", zipPath);

        string submissionId;
        if (useDelta)
        {
            try
            {
                submissionId = await UploadResourceDeltaAsync(baseUrl, token, zipPath, resourceType, targetResourceId, progress, ct);
            }
            catch (ForgeApiException ex) when (ex.StatusCode is 404 or 405 or 501)
            {
                _logger.LogWarning("服务端不支持资源增量上传（HTTP {Status}），回退到 8 MB 分片上传", ex.StatusCode);
                submissionId = await UploadResourceChunkedAsync(baseUrl, token, zipPath, resourceType, targetResourceId, progress, ct);
            }
        }
        else
        {
            submissionId = await UploadResourceChunkedAsync(baseUrl, token, zipPath, resourceType, targetResourceId, progress, ct);
        }

        return await WaitForResourceInspectionAsync(baseUrl, token, submissionId, progress, ct);
    }

    public async Task<ForgeResourceSubmissionSummary> WaitForResourceInspectionAsync(
        string baseUrl,
        string token,
        string submissionId,
        IProgress<ForgeUploadProgress>? progress,
        CancellationToken ct = default)
    {
        for (var i = 0; i < 300; i++)
        {
            var raw = await GetResourceSubmissionAsync(baseUrl, token, submissionId, ct);
            var summary = ParseResourceSubmissionSummary(raw);
            progress?.Report(new ForgeUploadProgress(
                "inspecting",
                string.IsNullOrWhiteSpace(summary.InspectStage) ? $"校验状态：{summary.InspectStatus}" : summary.InspectStage,
                summary.InspectStatus.Equals("passed", StringComparison.OrdinalIgnoreCase) ? 100 : 95));

            if (summary.InspectStatus.Equals("passed", StringComparison.OrdinalIgnoreCase))
                return summary;

            if (summary.InspectStatus.Equals("failed", StringComparison.OrdinalIgnoreCase))
                throw new ForgeApiException(422, $"资源包校验未通过：{summary.InspectError}", "inspect_failed");

            await Task.Delay(TimeSpan.FromSeconds(1.5), ct);
        }

        throw new TimeoutException("等待服务端校验资源包超时，请稍后在「我的投稿」查看。");
    }

    private async Task<string> UploadResourceDeltaAsync(
        string baseUrl,
        string token,
        string zipPath,
        string resourceType,
        string? targetResourceId,
        IProgress<ForgeUploadProgress>? progress,
        CancellationToken ct)
    {
        progress?.Report(new ForgeUploadProgress("hashing", "正在扫描资源包内文件哈希以启用增量秒传…", 5));
        var entries = new List<ForgeDeltaFileEntry>();
        var shaToEntry = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        using (var archive = ZipFile.OpenRead(zipPath))
        {
            var fileEntries = archive.Entries.Where(e => !(string.IsNullOrEmpty(e.Name) && e.FullName.EndsWith('/'))).ToList();
            var total = Math.Max(1, fileEntries.Count);
            var idx = 0;
            foreach (var entry in fileEntries)
            {
                ct.ThrowIfCancellationRequested();
                idx++;
                var normalized = entry.FullName.Replace('\\', '/').TrimStart('/');
                if (string.IsNullOrWhiteSpace(normalized)) continue;

                await using var stream = entry.Open();
                var sha = Convert.ToHexString(await SHA256.HashDataAsync(stream, ct)).ToLowerInvariant();
                entries.Add(new ForgeDeltaFileEntry { Path = normalized, Sha256 = sha, Size = entry.Length });
                shaToEntry.TryAdd(sha, entry.FullName);

                if (idx % 20 == 0 || idx == fileEntries.Count)
                {
                    progress?.Report(new ForgeUploadProgress(
                        "hashing",
                        $"正在计算文件哈希 ({idx}/{fileEntries.Count})…",
                        5 + 20.0 * idx / total,
                        idx,
                        fileEntries.Count));
                }
            }
        }

        var session = await SendJsonAsync<ForgeDeltaUploadSession>(
            baseUrl,
            HttpMethod.Post,
            "/api/resource-submissions/uploads/delta",
            token,
            new { resourceType, fileName = Path.GetFileName(zipPath), targetResourceId, files = entries },
            ct);

        if (session.InstantHit && !string.IsNullOrWhiteSpace(session.SubmissionId))
        {
            progress?.Report(new ForgeUploadProgress(
                "instant",
                $"增量秒传命中全部 {session.TotalFiles} 个文件！",
                90,
                session.TotalFiles,
                session.TotalFiles,
                session.ReusedBytes,
                0));
            return session.SubmissionId;
        }

        var missingTotal = Math.Max(1, session.MissingFileShas.Count);
        var chunkSize = Math.Clamp(session.FileChunkSize > 0 ? session.FileChunkSize : 8 * 1024 * 1024, 128 * 1024, 32 * 1024 * 1024);

        progress?.Report(new ForgeUploadProgress(
            "uploading",
            $"复用 {session.ReusedFiles}/{session.TotalFiles} 个文件，准备上传 {session.MissingFileShas.Count} 个变动文件…",
            25,
            0,
            session.MissingFileShas.Count,
            session.ReusedBytes,
            session.MissingBytes));

        using (var archive = ZipFile.OpenRead(zipPath))
        {
            var uploaded = 0;
            foreach (var missingSha in session.MissingFileShas)
            {
                ct.ThrowIfCancellationRequested();
                uploaded++;
                if (!shaToEntry.TryGetValue(missingSha, out var entryName))
                    throw new InvalidOperationException($"压缩包内找不到哈希 {missingSha} 对应的条目。");

                var entry = archive.GetEntry(entryName)
                            ?? throw new InvalidOperationException($"无法读取压缩包条目：{entryName}");

                if (entry.Length <= chunkSize)
                {
                    await using var ms = new MemoryStream((int)Math.Min(entry.Length, chunkSize));
                    await using (var es = entry.Open())
                        await es.CopyToAsync(ms, ct);
                    ms.Position = 0;
                    using var req = CreateRequest(
                        baseUrl,
                        HttpMethod.Put,
                        $"/api/resource-submissions/uploads/delta/{Uri.EscapeDataString(session.UploadId)}/files/{Uri.EscapeDataString(missingSha)}",
                        token);
                    req.Content = new StreamContent(ms);
                    req.Content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
                    req.Content.Headers.ContentLength = ms.Length;
                    await SendExpectSuccessAsync(req, ct);
                }
                else
                {
                    var totalChunks = (int)Math.Ceiling(entry.Length / (double)chunkSize);
                    var buffer = new byte[chunkSize];
                    await using var es = entry.Open();
                    for (var c = 0; c < totalChunks; c++)
                    {
                        var read = await ReadUpToAsync(es, buffer, chunkSize, ct);
                        var chunkSha = Convert.ToHexString(SHA256.HashData(buffer.AsSpan(0, read))).ToLowerInvariant();
                        using var req = CreateRequest(
                            baseUrl,
                            HttpMethod.Put,
                            $"/api/resource-submissions/uploads/delta/{Uri.EscapeDataString(session.UploadId)}/files/{Uri.EscapeDataString(missingSha)}/chunks/{c}",
                            token);
                        req.Headers.TryAddWithoutValidation("X-Chunk-Sha256", chunkSha);
                        req.Content = new ByteArrayContent(buffer, 0, read);
                        req.Content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
                        await SendExpectSuccessAsync(req, ct);
                    }
                    await SendNoContentAsync(
                        baseUrl,
                        HttpMethod.Post,
                        $"/api/resource-submissions/uploads/delta/{Uri.EscapeDataString(session.UploadId)}/files/{Uri.EscapeDataString(missingSha)}/commit",
                        token,
                        new { totalChunks },
                        ct);
                }

                progress?.Report(new ForgeUploadProgress(
                    "uploading",
                    $"正在上传变动文件 ({uploaded}/{session.MissingFileShas.Count})：{entry.Name}",
                    25 + 60.0 * uploaded / missingTotal,
                    uploaded,
                    session.MissingFileShas.Count,
                    session.ReusedBytes,
                    session.MissingBytes));
            }
        }

        progress?.Report(new ForgeUploadProgress("assembling", "正在服务端组装资源包并入队校验…", 88));
        var completePath = $"/api/resource-submissions/uploads/delta/{Uri.EscapeDataString(session.UploadId)}/complete";
        if (!string.IsNullOrWhiteSpace(targetResourceId))
            completePath += $"?targetResourceId={Uri.EscapeDataString(targetResourceId)}";

        var created = await SendRawJsonAsync(baseUrl, HttpMethod.Post, completePath, token, body: null, ct);
        return ParseResourceSubmissionSummary(created).Id;
    }

    private async Task<string> UploadResourceChunkedAsync(
        string baseUrl,
        string token,
        string zipPath,
        string resourceType,
        string? targetResourceId,
        IProgress<ForgeUploadProgress>? progress,
        CancellationToken ct)
    {
        var fi = new FileInfo(zipPath);
        progress?.Report(new ForgeUploadProgress("hashing", "正在计算整包 SHA-256…", 5));
        string zipSha;
        await using (var fs = File.OpenRead(zipPath))
        {
            zipSha = Convert.ToHexString(await SHA256.HashDataAsync(fs, ct)).ToLowerInvariant();
        }

        var session = await SendJsonAsync<ForgeResourceUploadSession>(
            baseUrl,
            HttpMethod.Post,
            "/api/resource-submissions/uploads",
            token,
            new
            {
                resourceType,
                fileName = fi.Name,
                totalSize = fi.Length,
                sha256 = zipSha,
                chunkSize = 8 * 1024 * 1024,
                targetResourceId
            },
            ct);

        if (session.InstantHit && !string.IsNullOrWhiteSpace(session.SubmissionId))
        {
            progress?.Report(new ForgeUploadProgress("instant", "整包秒传命中！", 90));
            return session.SubmissionId;
        }

        var received = new HashSet<int>(session.ReceivedChunks);
        var chunkSize = session.ChunkSize > 0 ? session.ChunkSize : 8 * 1024 * 1024;
        var buffer = new byte[chunkSize];
        var totalChunks = Math.Max(1, session.TotalChunks);

        await using (var fs = File.OpenRead(zipPath))
        {
            for (var idx = 0; idx < session.TotalChunks; idx++)
            {
                ct.ThrowIfCancellationRequested();
                if (received.Contains(idx)) continue;
                fs.Seek((long)idx * chunkSize, SeekOrigin.Begin);
                var read = await ReadUpToAsync(fs, buffer, chunkSize, ct);
                var chunkSha = Convert.ToHexString(SHA256.HashData(buffer.AsSpan(0, read))).ToLowerInvariant();

                using var req = CreateRequest(
                    baseUrl,
                    HttpMethod.Put,
                    $"/api/resource-submissions/uploads/{Uri.EscapeDataString(session.UploadId)}/chunks/{idx}",
                    token);
                req.Headers.TryAddWithoutValidation("X-Chunk-Sha256", chunkSha);
                req.Content = new ByteArrayContent(buffer, 0, read);
                req.Content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
                await SendExpectSuccessAsync(req, ct);

                progress?.Report(new ForgeUploadProgress(
                    "uploading",
                    $"正在分片上传 ({idx + 1}/{session.TotalChunks})…",
                    15 + 70.0 * (idx + 1) / totalChunks,
                    idx + 1,
                    session.TotalChunks,
                    0,
                    fi.Length));
            }
        }

        progress?.Report(new ForgeUploadProgress("assembling", "正在合并分片并入队校验…", 88));
        var completePath = $"/api/resource-submissions/uploads/{Uri.EscapeDataString(session.UploadId)}/complete";
        if (!string.IsNullOrWhiteSpace(targetResourceId))
            completePath += $"?targetResourceId={Uri.EscapeDataString(targetResourceId)}";

        var created = await SendRawJsonAsync(baseUrl, HttpMethod.Post, completePath, token, body: null, ct);
        return ParseResourceSubmissionSummary(created).Id;
    }

    public async Task<JsonElement> UploadResourceSubmissionPreviewAsync(
        string baseUrl, string token, string submissionId, string imagePath, string? caption, CancellationToken ct = default)
    {
        await using var fs = File.OpenRead(imagePath);
        using var form = new MultipartFormDataContent();
        using var content = new StreamContent(fs);
        content.Headers.ContentType = new MediaTypeHeaderValue(GuessImageMime(imagePath));
        form.Add(content, "file", Path.GetFileName(imagePath));
        if (!string.IsNullOrWhiteSpace(caption))
            form.Add(new StringContent(caption.Trim()), "caption");

        return await SendMultipartRawJsonAsync(
            baseUrl,
            HttpMethod.Post,
            $"/api/resource-submissions/{Uri.EscapeDataString(submissionId)}/previews",
            token,
            form,
            ct);
    }

    public Task<JsonElement> DeleteResourceSubmissionPreviewAsync(
        string baseUrl, string token, string submissionId, string sha, CancellationToken ct = default)
        => SendRawJsonAsync(
            baseUrl,
            HttpMethod.Delete,
            $"/api/resource-submissions/{Uri.EscapeDataString(submissionId)}/previews/{Uri.EscapeDataString(sha)}",
            token,
            body: null,
            ct);

    public Task<JsonElement> UpdateResourceSubmissionAsync(
        string baseUrl, string token, string submissionId, JsonElement payload, CancellationToken ct = default)
        => SendRawJsonBodyAsync(
            baseUrl,
            HttpMethod.Patch,
            $"/api/resource-submissions/{Uri.EscapeDataString(submissionId)}",
            token,
            payload.GetRawText(),
            ct);

    public Task<JsonElement> SubmitResourceSubmissionAsync(
        string baseUrl, string token, string submissionId, JsonElement payload, CancellationToken ct = default)
        => SendRawJsonBodyAsync(
            baseUrl,
            HttpMethod.Post,
            $"/api/resource-submissions/{Uri.EscapeDataString(submissionId)}/submit",
            token,
            payload.GetRawText(),
            ct);

    public Task<JsonElement> ListMyResourceSubmissionsAsync(string baseUrl, string token, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, "/api/resource-submissions/mine", token, body: null, ct);

    public Task<JsonElement> GetResourceSubmissionAsync(string baseUrl, string token, string id, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, $"/api/resource-submissions/{Uri.EscapeDataString(id)}", token, body: null, ct);

    public Task WithdrawResourceSubmissionAsync(string baseUrl, string token, string id, CancellationToken ct = default)
        => SendNoContentAsync(baseUrl, HttpMethod.Delete, $"/api/resource-submissions/{Uri.EscapeDataString(id)}", token, body: null, ct);

    // ============================== 作者工作台（模组） ==============================

    public Task<JsonElement> ListAuthorModsAsync(string baseUrl, string token, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, "/api/author/mods", token, body: null, ct);

    public Task<JsonElement> GetAuthorModAsync(string baseUrl, string token, string id, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, $"/api/author/mods/{Uri.EscapeDataString(id)}", token, body: null, ct);

    public Task<JsonElement> UpdateAuthorModAsync(string baseUrl, string token, string id, JsonElement payload, CancellationToken ct = default)
        => SendRawJsonBodyAsync(baseUrl, HttpMethod.Patch, $"/api/author/mods/{Uri.EscapeDataString(id)}", token, payload.GetRawText(), ct);

    public Task<JsonElement> UpdateAuthorModVersionAsync(
        string baseUrl, string token, string id, string version, JsonElement payload, CancellationToken ct = default)
        => SendRawJsonBodyAsync(
            baseUrl,
            HttpMethod.Patch,
            $"/api/author/mods/{Uri.EscapeDataString(id)}/versions/{Uri.EscapeDataString(version)}",
            token,
            payload.GetRawText(),
            ct);

    public Task<JsonElement> SyncAuthorModDocsAsync(
        string baseUrl, string token, string id, string? version, bool overwrite, CancellationToken ct = default)
        => SendRawJsonAsync(
            baseUrl,
            HttpMethod.Post,
            $"/api/author/mods/{Uri.EscapeDataString(id)}/docs",
            token,
            new { version = version ?? "", overwrite },
            ct);

    public async Task<JsonElement> UploadAuthorModCoverAsync(
        string baseUrl, string token, string id, string imagePath, CancellationToken ct = default)
    {
        await using var fs = File.OpenRead(imagePath);
        using var form = new MultipartFormDataContent();
        using var content = new StreamContent(fs);
        content.Headers.ContentType = new MediaTypeHeaderValue(GuessImageMime(imagePath));
        form.Add(content, "file", Path.GetFileName(imagePath));
        return await SendMultipartRawJsonAsync(baseUrl, HttpMethod.Post, $"/api/author/mods/{Uri.EscapeDataString(id)}/cover", token, form, ct);
    }

    public Task<JsonElement> DeleteAuthorModCoverAsync(string baseUrl, string token, string id, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Delete, $"/api/author/mods/{Uri.EscapeDataString(id)}/cover", token, body: null, ct);

    public Task<JsonElement> ListAuthorModCommentsAsync(string baseUrl, string token, string id, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, $"/api/author/mods/{Uri.EscapeDataString(id)}/comments", token, body: null, ct);

    public Task<JsonElement> GetAuthorOverviewStatsAsync(string baseUrl, string token, int days, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, $"/api/author/stats?days={Math.Clamp(days, 1, 365)}", token, body: null, ct);

    public Task<JsonElement> GetAuthorModStatsAsync(string baseUrl, string token, string id, int days, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, $"/api/author/mods/{Uri.EscapeDataString(id)}/stats?days={Math.Clamp(days, 1, 365)}", token, body: null, ct);

    // ============================== 作者工作台（资源） ==============================

    public Task<JsonElement> ListAuthorResourcesAsync(string baseUrl, string token, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, "/api/author/resources", token, body: null, ct);

    public Task<JsonElement> GetAuthorResourceAsync(string baseUrl, string token, string id, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, $"/api/author/resources/{Uri.EscapeDataString(id)}", token, body: null, ct);

    public Task<JsonElement> UpdateAuthorResourceAsync(string baseUrl, string token, string id, JsonElement payload, CancellationToken ct = default)
        => SendRawJsonBodyAsync(baseUrl, HttpMethod.Patch, $"/api/author/resources/{Uri.EscapeDataString(id)}", token, payload.GetRawText(), ct);

    public Task<JsonElement> UpdateAuthorResourceVersionAsync(
        string baseUrl, string token, string id, string version, JsonElement payload, CancellationToken ct = default)
        => SendRawJsonBodyAsync(
            baseUrl,
            HttpMethod.Patch,
            $"/api/author/resources/{Uri.EscapeDataString(id)}/versions/{Uri.EscapeDataString(version)}",
            token,
            payload.GetRawText(),
            ct);

    public async Task<JsonElement> UploadAuthorResourcePreviewAsync(
        string baseUrl, string token, string id, string imagePath, string? caption, bool setAsCover, CancellationToken ct = default)
    {
        await using var fs = File.OpenRead(imagePath);
        using var form = new MultipartFormDataContent();
        using var content = new StreamContent(fs);
        content.Headers.ContentType = new MediaTypeHeaderValue(GuessImageMime(imagePath));
        form.Add(content, "file", Path.GetFileName(imagePath));
        if (!string.IsNullOrWhiteSpace(caption))
            form.Add(new StringContent(caption.Trim()), "caption");
        form.Add(new StringContent(setAsCover ? "true" : "false"), "setAsCover");

        return await SendMultipartRawJsonAsync(
            baseUrl,
            HttpMethod.Post,
            $"/api/author/resources/{Uri.EscapeDataString(id)}/previews",
            token,
            form,
            ct);
    }

    public Task<JsonElement> SetAuthorResourceCoverAsync(string baseUrl, string token, string id, string sha, CancellationToken ct = default)
        => SendRawJsonAsync(
            baseUrl,
            HttpMethod.Post,
            $"/api/author/resources/{Uri.EscapeDataString(id)}/previews/{Uri.EscapeDataString(sha)}/cover",
            token,
            body: null,
            ct);

    public Task<JsonElement> DeleteAuthorResourcePreviewAsync(string baseUrl, string token, string id, string sha, CancellationToken ct = default)
        => SendRawJsonAsync(
            baseUrl,
            HttpMethod.Delete,
            $"/api/author/resources/{Uri.EscapeDataString(id)}/previews/{Uri.EscapeDataString(sha)}",
            token,
            body: null,
            ct);

    public Task<JsonElement> ListAuthorResourceCommentsAsync(string baseUrl, string token, string id, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, $"/api/author/resources/{Uri.EscapeDataString(id)}/comments", token, body: null, ct);

    public Task<JsonElement> GetAuthorStorageAsync(string baseUrl, string token, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, "/api/author/storage", token, body: null, ct);

    public Task<JsonElement> GetAuthorResourceStatsAsync(string baseUrl, string token, string id, int days, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, $"/api/author/resources/{Uri.EscapeDataString(id)}/stats?days={Math.Clamp(days, 1, 365)}", token, body: null, ct);

    // ============================== Webhook / 站内信 / 账号 / PAT ==============================

    public Task<JsonElement> ListWebhooksAsync(string baseUrl, string token, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, "/api/author/webhooks", token, body: null, ct);

    public Task<JsonElement> CreateWebhookAsync(string baseUrl, string token, JsonElement payload, CancellationToken ct = default)
        => SendRawJsonBodyAsync(baseUrl, HttpMethod.Post, "/api/author/webhooks", token, payload.GetRawText(), ct);

    public Task<JsonElement> UpdateWebhookAsync(string baseUrl, string token, string id, JsonElement payload, CancellationToken ct = default)
        => SendRawJsonBodyAsync(baseUrl, HttpMethod.Patch, $"/api/author/webhooks/{Uri.EscapeDataString(id)}", token, payload.GetRawText(), ct);

    public Task<JsonElement> RotateWebhookSecretAsync(string baseUrl, string token, string id, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Post, $"/api/author/webhooks/{Uri.EscapeDataString(id)}/rotate-secret", token, body: null, ct);

    public Task DeleteWebhookAsync(string baseUrl, string token, string id, CancellationToken ct = default)
        => SendNoContentAsync(baseUrl, HttpMethod.Delete, $"/api/author/webhooks/{Uri.EscapeDataString(id)}", token, body: null, ct);

    public Task<JsonElement> TestWebhookAsync(string baseUrl, string token, string id, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Post, $"/api/author/webhooks/{Uri.EscapeDataString(id)}/test", token, body: null, ct);

    public Task<JsonElement> ListWebhookDeliveriesAsync(string baseUrl, string token, string id, int limit = 25, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, $"/api/author/webhooks/{Uri.EscapeDataString(id)}/deliveries?limit={Math.Clamp(limit, 1, 100)}", token, body: null, ct);

    public Task<JsonElement> RedeliverWebhookAsync(string baseUrl, string token, string id, string deliveryId, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Post, $"/api/author/webhooks/{Uri.EscapeDataString(id)}/deliveries/{Uri.EscapeDataString(deliveryId)}/redeliver", token, body: null, ct);

    public Task<JsonElement> GetUnreadNotificationCountAsync(string baseUrl, string token, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, "/api/notifications/unread-count", token, body: null, ct);

    public Task<JsonElement> ListNotificationsAsync(string baseUrl, string token, string? category, bool unreadOnly, int page, int pageSize, CancellationToken ct = default)
    {
        var path = $"/api/notifications?unreadOnly={(unreadOnly ? "true" : "false")}&page={Math.Max(1, page)}&pageSize={Math.Clamp(pageSize, 1, 50)}";
        if (!string.IsNullOrWhiteSpace(category))
            path += $"&category={Uri.EscapeDataString(category.Trim())}";
        return SendRawJsonAsync(baseUrl, HttpMethod.Get, path, token, body: null, ct);
    }

    public Task<JsonElement> MarkNotificationReadAsync(string baseUrl, string token, long id, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Post, $"/api/notifications/{id}/read", token, body: null, ct);

    public Task<JsonElement> MarkAllNotificationsReadAsync(string baseUrl, string token, string? category, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Post, "/api/notifications/read-all", token, new { category }, ct);

    public Task DeleteNotificationAsync(string baseUrl, string token, long id, CancellationToken ct = default)
        => SendNoContentAsync(baseUrl, HttpMethod.Delete, $"/api/notifications/{id}", token, body: null, ct);

    public Task<JsonElement> DeleteReadNotificationsAsync(string baseUrl, string token, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Delete, "/api/notifications/read", token, body: null, ct);

    public Task<JsonElement> GetAccountProfileAsync(string baseUrl, string token, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, "/api/account/profile", token, body: null, ct);

    public Task<JsonElement> UpdateAccountProfileAsync(string baseUrl, string token, string displayName, string handle, string bio, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Put, "/api/account/profile", token, new { displayName, handle, bio }, ct);

    public async Task<JsonElement> UploadAccountAvatarAsync(string baseUrl, string token, string imagePath, CancellationToken ct = default)
    {
        await using var fs = File.OpenRead(imagePath);
        using var form = new MultipartFormDataContent();
        using var content = new StreamContent(fs);
        content.Headers.ContentType = new MediaTypeHeaderValue(GuessImageMime(imagePath));
        form.Add(content, "file", Path.GetFileName(imagePath));
        return await SendMultipartRawJsonAsync(baseUrl, HttpMethod.Post, "/api/account/avatar", token, form, ct);
    }

    public Task<JsonElement> DeleteAccountAvatarAsync(string baseUrl, string token, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Delete, "/api/account/avatar", token, body: null, ct);

    public Task<JsonElement> ListAccountIdentitiesAsync(string baseUrl, string token, CancellationToken ct = default)
        => SendRawJsonAsync(baseUrl, HttpMethod.Get, "/api/account/identities", token, body: null, ct);

    public Task<List<ForgeAuthorToken>> ListAuthorTokensAsync(string baseUrl, string token, CancellationToken ct = default)
        => SendJsonAsync<List<ForgeAuthorToken>>(baseUrl, HttpMethod.Get, "/api/account/tokens", token, body: null, ct);

    public Task<ForgeCreatedToken> CreateAuthorTokenAsync(
        string baseUrl, string token, string name, int? expireDays, string scope, CancellationToken ct = default)
        => SendJsonAsync<ForgeCreatedToken>(
            baseUrl,
            HttpMethod.Post,
            "/api/account/tokens",
            token,
            new { name, expireDays, scope, clientName = "toys" },
            ct);

    public Task RevokeAuthorTokenAsync(string baseUrl, string token, long tokenId, CancellationToken ct = default)
        => SendNoContentAsync(baseUrl, HttpMethod.Delete, $"/api/account/tokens/{tokenId}", token, body: null, ct);

    // ============================== HTTP 底层封装 ==============================

    private static HttpRequestMessage CreateRequest(string baseUrl, HttpMethod method, string relativePath, string? token)
    {
        var req = new HttpRequestMessage(method, WorkshopService.NormalizeBaseUrl(baseUrl) + relativePath);
        if (!string.IsNullOrWhiteSpace(token))
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token.Trim());
        return req;
    }

    private async Task<T> SendJsonAsync<T>(
        string baseUrl, HttpMethod method, string relativePath, string? token, object? body, CancellationToken ct)
    {
        using var req = CreateRequest(baseUrl, method, relativePath, token);
        if (body is not null)
            req.Content = new StringContent(JsonSerializer.Serialize(body, JsonOptions), Encoding.UTF8, "application/json");

        _logger.LogDebug("Forge HTTP {Method} {Path}", method.Method, relativePath);
        using var resp = await Http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false);
        if (!resp.IsSuccessStatusCode)
            throw await ParseExceptionAsync(resp, ct).ConfigureAwait(false);

        await using var stream = await resp.Content.ReadAsStreamAsync(ct).ConfigureAwait(false);
        return await JsonSerializer.DeserializeAsync<T>(stream, JsonOptions, ct).ConfigureAwait(false)
               ?? throw new ForgeApiException((int)resp.StatusCode, "Forge 返回了空响应。");
    }

    private async Task<JsonElement> SendRawJsonAsync(
        string baseUrl, HttpMethod method, string relativePath, string? token, object? body, CancellationToken ct)
    {
        var json = body is null ? null : JsonSerializer.Serialize(body, JsonOptions);
        return await SendRawJsonBodyAsync(baseUrl, method, relativePath, token, json, ct).ConfigureAwait(false);
    }

    private async Task<JsonElement> SendRawJsonBodyAsync(
        string baseUrl, HttpMethod method, string relativePath, string? token, string? rawJson, CancellationToken ct)
    {
        using var req = CreateRequest(baseUrl, method, relativePath, token);
        if (rawJson is not null)
            req.Content = new StringContent(rawJson, Encoding.UTF8, "application/json");

        _logger.LogDebug("Forge HTTP {Method} {Path}", method.Method, relativePath);
        using var resp = await Http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false);
        if (!resp.IsSuccessStatusCode)
            throw await ParseExceptionAsync(resp, ct).ConfigureAwait(false);

        await using var stream = await resp.Content.ReadAsStreamAsync(ct).ConfigureAwait(false);
        using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct).ConfigureAwait(false);
        return doc.RootElement.Clone();
    }

    private async Task<JsonElement> SendMultipartRawJsonAsync(
        string baseUrl, HttpMethod method, string relativePath, string token, MultipartFormDataContent form, CancellationToken ct)
    {
        using var req = CreateRequest(baseUrl, method, relativePath, token);
        req.Content = form;

        _logger.LogDebug("Forge Multipart {Method} {Path}", method.Method, relativePath);
        using var resp = await Http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false);
        if (!resp.IsSuccessStatusCode)
            throw await ParseExceptionAsync(resp, ct).ConfigureAwait(false);

        await using var stream = await resp.Content.ReadAsStreamAsync(ct).ConfigureAwait(false);
        using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct).ConfigureAwait(false);
        return doc.RootElement.Clone();
    }

    private async Task SendNoContentAsync(
        string baseUrl, HttpMethod method, string relativePath, string? token, object? body, CancellationToken ct)
    {
        using var req = CreateRequest(baseUrl, method, relativePath, token);
        if (body is not null)
            req.Content = new StringContent(JsonSerializer.Serialize(body, JsonOptions), Encoding.UTF8, "application/json");
        await SendExpectSuccessAsync(req, ct).ConfigureAwait(false);
    }

    private async Task SendExpectSuccessAsync(HttpRequestMessage req, CancellationToken ct)
    {
        _logger.LogDebug("Forge HTTP {Method} {Path}", req.Method.Method, req.RequestUri?.AbsolutePath);
        using var resp = await Http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false);
        if (!resp.IsSuccessStatusCode)
            throw await ParseExceptionAsync(resp, ct).ConfigureAwait(false);
    }

    private static async Task<ForgeApiException> ParseExceptionAsync(HttpResponseMessage resp, CancellationToken ct)
    {
        var status = (int)resp.StatusCode;
        var text = "";
        try { text = await resp.Content.ReadAsStringAsync(ct).ConfigureAwait(false); } catch { }

        string code = "";
        string message = $"请求失败（HTTP {status}）";
        string? requiredScope = null;
        string? grantedScope = null;
        int? interval = null;

        if (!string.IsNullOrWhiteSpace(text))
        {
            try
            {
                using var doc = JsonDocument.Parse(text);
                var root = doc.RootElement;
                if (root.ValueKind == JsonValueKind.Object)
                {
                    if (root.TryGetProperty("error", out var errEl) && errEl.ValueKind == JsonValueKind.String)
                        code = errEl.GetString() ?? "";
                    if (string.IsNullOrEmpty(code) && root.TryGetProperty("code", out var cEl) && cEl.ValueKind == JsonValueKind.String)
                        code = cEl.GetString() ?? "";

                    if (root.TryGetProperty("detail", out var dEl) && dEl.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(dEl.GetString()))
                        message = dEl.GetString()!;
                    else if (root.TryGetProperty("errorDescription", out var edEl) && edEl.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(edEl.GetString()))
                        message = edEl.GetString()!;
                    else if (root.TryGetProperty("title", out var tEl) && tEl.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(tEl.GetString()))
                        message = tEl.GetString()!;

                    if (root.TryGetProperty("requiredScope", out var rEl) && rEl.ValueKind == JsonValueKind.String)
                        requiredScope = rEl.GetString();
                    if (root.TryGetProperty("grantedScope", out var gEl) && gEl.ValueKind == JsonValueKind.String)
                        grantedScope = gEl.GetString();
                    if (root.TryGetProperty("interval", out var ivEl) && ivEl.TryGetInt32(out var iv))
                        interval = iv;
                }
            }
            catch { }
        }

        if (status == (int)HttpStatusCode.Unauthorized && string.IsNullOrEmpty(code))
            code = "unauthorized";

        return new ForgeApiException(status, message, code, requiredScope, grantedScope, interval);
    }

    private static ForgeResourceSubmissionSummary ParseResourceSubmissionSummary(JsonElement raw)
        => new()
        {
            Id = raw.TryGetProperty("id", out var idEl) ? idEl.GetString() ?? "" : "",
            Status = raw.TryGetProperty("status", out var stEl) ? stEl.GetString() ?? "" : "",
            InspectStatus = raw.TryGetProperty("inspectStatus", out var isEl) ? isEl.GetString() ?? "" : "",
            InspectStage = raw.TryGetProperty("inspectStage", out var sgEl) ? sgEl.GetString() ?? "" : "",
            InspectError = raw.TryGetProperty("inspectError", out var ieEl) ? ieEl.GetString() ?? "" : "",
            ResourceId = raw.TryGetProperty("resourceId", out var riEl) ? riEl.GetString() ?? "" : "",
            ResourceType = raw.TryGetProperty("resourceType", out var rtEl) ? rtEl.GetString() ?? "" : "",
            Version = raw.TryGetProperty("version", out var vEl) ? vEl.GetString() ?? "" : "",
            RawJson = raw
        };

    private static async Task<int> ReadUpToAsync(Stream stream, byte[] buffer, int maxCount, CancellationToken ct)
    {
        var offset = 0;
        while (offset < maxCount)
        {
            var n = await stream.ReadAsync(buffer.AsMemory(offset, maxCount - offset), ct).ConfigureAwait(false);
            if (n == 0) break;
            offset += n;
        }
        return offset;
    }

    private static string GuessImageMime(string path) => Path.GetExtension(path).ToLowerInvariant() switch
    {
        ".png" => "image/png",
        ".jpg" or ".jpeg" => "image/jpeg",
        ".webp" => "image/webp",
        _ => "application/octet-stream"
    };
}
