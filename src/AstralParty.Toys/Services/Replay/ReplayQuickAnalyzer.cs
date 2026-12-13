using System.Buffers;
using System.Globalization;
using System.Net;
using System.Net.Http;

namespace AstralParty.Toys.Services.Replay;

public sealed record LookupRelicSummary(
    int Id,
    string Name,
    string Quality,
    string ImagePath);

public sealed record LookupMatchPlayerSummary(
    string PlayerId,
    string Nickname,
    int HeroId,
    string HeroName,
    string AvatarPath,
    int Damage,
    int EffectiveDamage,
    int EarnedGold,
    int FinalGold,
    int Kills,
    int Deaths,
    bool IsTarget,
    bool FinalBossKill,
    IReadOnlyList<LookupRelicSummary> Relics);

public sealed record LookupMatchSummary(
    string ReplayId,
    int MapId,
    string MapName,
    string MapImagePath,
    int MapType,
    bool IsPve,
    int Difficulty,
    string DifficultyLabel,
    string Outcome,
    string OutcomeText,
    string WinnerText,
    int RoundCount,
    string DurationText,
    string BossName,
    LookupMatchPlayerSummary? TargetPlayer,
    IReadOnlyList<LookupMatchPlayerSummary> OtherPlayers);

/// <summary>
/// 玩家查询专用的并发轻量回放下载与核心指标提取器。
/// 下载仅落私有临时文件并在解析结束后立即删除，不写入用户的个人回放库。
/// </summary>
public static class ReplayQuickAnalyzer
{
    public const long MaxReplayBytes = 64L * 1024 * 1024;
    private static readonly HttpClient SharedClient = new(new HttpClientHandler { AllowAutoRedirect = false })
    {
        Timeout = Timeout.InfiniteTimeSpan
    };

    public static bool IsPveMapType(int mapType) => mapType is 4 or 5 or 6 or 8 or 12 or 13 or 14;

    public static string FormatDifficulty(int difficulty, bool isPve, string language = AppLanguage.SimplifiedChinese)
    {
        if (!isPve) return "";
        var lang = AppLanguage.Normalize(language);
        return (difficulty, lang) switch
        {
            (0, AppLanguage.English) => "Normal",
            (0, AppLanguage.Japanese) => "普通",
            (0, _) => "普通",
            (1, AppLanguage.English) => "Hard",
            (1, AppLanguage.Japanese) => "困難",
            (1, AppLanguage.TraditionalChinese) => "困難",
            (1, _) => "困难",
            (2, AppLanguage.English) => "Nightmare",
            (2, AppLanguage.Japanese) => "悪夢",
            (2, AppLanguage.TraditionalChinese) => "噩夢",
            (2, _) => "噩梦",
            (3, AppLanguage.English) => "Crazy",
            (3, AppLanguage.Japanese) => "狂気",
            (3, AppLanguage.TraditionalChinese) => "瘋狂",
            (3, _) => "疯狂",
            (4, AppLanguage.English) => "Extreme",
            (4, AppLanguage.Japanese) => "極限",
            (4, AppLanguage.TraditionalChinese) => "極限",
            (4, _) => "极限",
            _ => difficulty >= 0 ? $"Lv.{difficulty}" : ""
        };
    }

    public static LookupMatchSummary ExtractSummary(
        ReplayReport report,
        long targetPlayerId,
        int? fallbackRank = null,
        string language = AppLanguage.SimplifiedChinese)
    {
        var earnedByPlayer = new Dictionary<long, int>();
        foreach (var perf in report.Performance)
        {
            if (perf.Points.Count > 0)
                earnedByPlayer[perf.PlayerId] = perf.Points[^1].EarnedGold;
        }

        var players = new List<LookupMatchPlayerSummary>(report.Players.Count);
        LookupMatchPlayerSummary? target = null;
        foreach (var p in report.Players)
        {
            var earnedGold = earnedByPlayer.TryGetValue(p.Id, out var earned) ? earned : p.Gold;
            var damage = p.Damage > 0 ? p.Damage : p.EffectiveDamage;
            var isTarget = targetPlayerId > 0 && p.Id == targetPlayerId;
            var relics = (p.SelectedRelics ?? [])
                .Where(r => r != null && (r.Id > 0 || !string.IsNullOrWhiteSpace(r.Name)))
                .Select(r => new LookupRelicSummary(r.Id, r.Name, r.Quality, r.ImagePath))
                .ToArray();
            var summary = new LookupMatchPlayerSummary(
                PlayerId: p.Id.ToString(CultureInfo.InvariantCulture),
                Nickname: string.IsNullOrWhiteSpace(p.Nickname) ? p.Id.ToString(CultureInfo.InvariantCulture) : p.Nickname,
                HeroId: p.HeroId,
                HeroName: p.HeroName,
                AvatarPath: p.AvatarPath,
                Damage: damage,
                EffectiveDamage: p.EffectiveDamage,
                EarnedGold: earnedGold,
                FinalGold: p.Gold,
                Kills: p.Kills,
                Deaths: p.Deaths,
                IsTarget: isTarget,
                FinalBossKill: p.FinalBossKill,
                Relics: relics);
            if (isTarget) target = summary;
            else players.Add(summary);
        }

        var isPve = IsPveMapType(report.MapType);
        var (outcome, outcomeText) = ResolvePlayerOutcome(report, targetPlayerId, isPve, fallbackRank, language);
        var difficultyLabel = FormatDifficulty(report.Difficulty, isPve, language);

        return new LookupMatchSummary(
            ReplayId: report.ReplayId,
            MapId: report.MapId,
            MapName: report.MapName,
            MapImagePath: report.MapImagePath,
            MapType: report.MapType,
            IsPve: isPve,
            Difficulty: report.Difficulty,
            DifficultyLabel: difficultyLabel,
            Outcome: outcome,
            OutcomeText: outcomeText,
            WinnerText: report.WinnerText,
            RoundCount: report.RoundCount,
            DurationText: report.DurationText,
            BossName: report.BossName,
            TargetPlayer: target,
            OtherPlayers: players);
    }

    private static (string Outcome, string Text) ResolvePlayerOutcome(
        ReplayReport report,
        long targetPlayerId,
        bool isPve,
        int? fallbackRank,
        string language)
    {
        var lang = AppLanguage.Normalize(language);
        string WinLabel() => lang switch
        {
            AppLanguage.English => "Victory",
            AppLanguage.Japanese => "勝利",
            AppLanguage.TraditionalChinese => "勝利",
            _ => "胜利"
        };
        string LossLabel() => lang switch
        {
            AppLanguage.English => "Defeat",
            AppLanguage.Japanese => "敗北",
            AppLanguage.TraditionalChinese => "失敗",
            _ => "失败"
        };
        string UnknownLabel() => lang switch
        {
            AppLanguage.English => "Unknown",
            AppLanguage.Japanese => "不明",
            _ => "未知"
        };

        var resultText = report.ResultText ?? "";
        bool reportSaysWin = resultText.Contains("胜", StringComparison.Ordinal) ||
                             resultText.Contains("勝", StringComparison.Ordinal) ||
                             resultText.Contains("Victory", StringComparison.OrdinalIgnoreCase);
        bool reportSaysLoss = resultText.Contains("败", StringComparison.Ordinal) ||
                              resultText.Contains("敗", StringComparison.Ordinal) ||
                              resultText.Contains("失", StringComparison.Ordinal) ||
                              resultText.Contains("Defeat", StringComparison.OrdinalIgnoreCase);

        if (isPve)
        {
            if (reportSaysWin) return ("win", WinLabel());
            if (reportSaysLoss) return ("loss", LossLabel());
            return ("unknown", string.IsNullOrWhiteSpace(resultText) ? UnknownLabel() : resultText);
        }

        // PVP：优先以名次 / 获胜者标识精确判定目标玩家自身胜负。
        if (fallbackRank is > 0)
        {
            return fallbackRank == 1 ? ("win", WinLabel()) : ("loss", LossLabel());
        }

        if (targetPlayerId > 0 && !string.IsNullOrWhiteSpace(report.WinnerText))
        {
            var idText = targetPlayerId.ToString(CultureInfo.InvariantCulture);
            if (report.WinnerText.Contains(idText, StringComparison.Ordinal))
                return ("win", WinLabel());
            if (reportSaysWin)
                return ("loss", LossLabel());
        }

        return ("unknown", string.IsNullOrWhiteSpace(resultText) ? UnknownLabel() : resultText);
    }

    public static async Task<LookupMatchSummary> DownloadAndAnalyzeAsync(
        string replayId,
        long targetPlayerId,
        ReplayCdnEndpoint primaryCdn,
        Func<string, ReplayReport> analyzeFile,
        Func<string, string?>? findLocalReplay,
        int? fallbackRank,
        string language,
        Action<string>? onStage,
        CancellationToken ct,
        HttpClient? client = null)
    {
        if (!ReplayCdn.IsValidReplayId(replayId, out var idError))
            throw new InvalidDataException(idError);

        replayId = replayId.Trim();
        var localPath = findLocalReplay?.Invoke(replayId);
        if (!string.IsNullOrWhiteSpace(localPath) && File.Exists(localPath))
        {
            onStage?.Invoke("analyzing");
            return await Task.Run(() =>
            {
                ct.ThrowIfCancellationRequested();
                using var report = analyzeFile(localPath);
                return ExtractSummary(report, targetPlayerId, fallbackRank, language);
            }, ct).ConfigureAwait(false);
        }

        onStage?.Invoke("downloading");
        var tempFile = Path.Combine(Path.GetTempPath(), $"aspatoys-lookup-{replayId}-{Guid.NewGuid():N}.replay");
        try
        {
            await DownloadReplayTempAsync(replayId, tempFile, primaryCdn, ct, client ?? SharedClient).ConfigureAwait(false);
            onStage?.Invoke("analyzing");
            return await Task.Run(() =>
            {
                ct.ThrowIfCancellationRequested();
                using var report = analyzeFile(tempFile);
                return ExtractSummary(report, targetPlayerId, fallbackRank, language);
            }, ct).ConfigureAwait(false);
        }
        finally
        {
            try { if (File.Exists(tempFile)) File.Delete(tempFile); } catch { /* 清理临时文件失败不影响主流程 */ }
        }
    }

    private static async Task DownloadReplayTempAsync(
        string replayId,
        string tempFile,
        ReplayCdnEndpoint primaryCdn,
        CancellationToken ct,
        HttpClient client)
    {
        var secondary = primaryCdn == ReplayCdnEndpoint.JpProd ? ReplayCdnEndpoint.CnProd : ReplayCdnEndpoint.JpProd;
        ReplayCdnEndpoint[] endpoints = [primaryCdn, secondary];
        Exception? lastError = null;

        foreach (var endpoint in endpoints)
        {
            ct.ThrowIfCancellationRequested();
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(25));
            try
            {
                using var request = new HttpRequestMessage(HttpMethod.Get, ReplayCdn.Url(endpoint, replayId));
                using var response = await client
                    .SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token)
                    .ConfigureAwait(false);

                if (response.StatusCode == HttpStatusCode.NotFound)
                {
                    lastError = new HttpRequestException("回放已过期或 CDN 暂未收录（HTTP 404）", null, HttpStatusCode.NotFound);
                    continue;
                }
                if (!response.IsSuccessStatusCode)
                {
                    lastError = new HttpRequestException($"回放下载失败（HTTP {(int)response.StatusCode}）", null, response.StatusCode);
                    continue;
                }

                var total = response.Content.Headers.ContentLength;
                if (total is > MaxReplayBytes)
                    throw new InvalidDataException($"回放文件过大（{total.Value / 1024d / 1024d:0.0} MB）。");

                await using var source = await response.Content.ReadAsStreamAsync(timeout.Token).ConfigureAwait(false);
                await using var destination = new FileStream(tempFile, FileMode.Create, FileAccess.Write, FileShare.None, 65536, useAsync: true);
                var buffer = ArrayPool<byte>.Shared.Rent(65536);
                try
                {
                    long received = 0;
                    int read;
                    while ((read = await source.ReadAsync(buffer.AsMemory(0, buffer.Length), timeout.Token).ConfigureAwait(false)) > 0)
                    {
                        received += read;
                        if (received > MaxReplayBytes)
                            throw new InvalidDataException("回放下载超过安全大小限制。");
                        await destination.WriteAsync(buffer.AsMemory(0, read), timeout.Token).ConfigureAwait(false);
                    }
                    if (received == 0)
                    {
                        lastError = new InvalidDataException("回放内容为空。");
                        continue;
                    }
                    return;
                }
                finally
                {
                    ArrayPool<byte>.Shared.Return(buffer);
                }
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (OperationCanceledException)
            {
                lastError = new TimeoutException("回放下载超时。");
            }
            catch (Exception ex) when (ex is HttpRequestException or IOException)
            {
                lastError = ex;
            }
        }

        throw lastError ?? new IOException("回放下载失败。");
    }
}
