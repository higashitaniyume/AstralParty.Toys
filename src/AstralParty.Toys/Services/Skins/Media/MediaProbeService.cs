#nullable enable
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace AstralParty.Toys.Services.Skins.Media;

public sealed record MediaProbeInfo(
    int Width,
    int Height,
    double DurationSec,
    double Fps,
    string CodecName,
    bool IsGif,
    bool BrowserPlayable,
    bool HasAlpha = false);

/// <summary>
/// 探测视频 / GIF / APNG 元数据（优先 ffprobe JSON，不可用时回退解析 ffmpeg -i 输出），
/// 判断是否含透明通道以及浏览器是否可直接预览播放或需要生成临时轻量预览流。
/// </summary>
public static class MediaProbeService
{
    private static readonly Regex DurationRegex = new(@"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", RegexOptions.Compiled);
    private static readonly Regex VideoStreamRegex = new(@"Stream\s+#\d+:\d+.*?Video:\s*([a-zA-Z0-9_]+).*?,\s*(\d{2,5})x(\d{2,5})(?:[^\r\n]*?(\d+(?:\.\d+)?)\s*(?:fps|tbr))?", RegexOptions.Compiled);

    public static bool IsSupportedSourceMedia(string path)
    {
        var ext = Path.GetExtension(path).ToLowerInvariant();
        return ext is ".mp4" or ".webm" or ".mov" or ".mkv" or ".avi" or ".m4v" or ".gif" or ".webp" or ".png" or ".apng";
    }

    public static async Task<MediaProbeInfo> ProbeAsync(
        string sourcePath,
        string ffmpegPath,
        string? ffprobePath,
        CancellationToken cancellationToken = default)
    {
        if (!File.Exists(sourcePath))
            throw new FileNotFoundException("找不到所选的视频或动图文件。", sourcePath);

        var ext = Path.GetExtension(sourcePath).ToLowerInvariant();
        bool isAnimatedImage = ext is ".gif" or ".webp" or ".png" or ".apng";

        if (!string.IsNullOrWhiteSpace(ffprobePath) && File.Exists(ffprobePath))
        {
            var probed = await TryProbeWithFfprobeAsync(ffprobePath, sourcePath, ext, isAnimatedImage, cancellationToken);
            if (probed != null) return probed;
        }

        return await ProbeWithFfmpegFallbackAsync(ffmpegPath, sourcePath, ext, isAnimatedImage, cancellationToken);
    }

    private static async Task<MediaProbeInfo?> TryProbeWithFfprobeAsync(
        string ffprobePath,
        string sourcePath,
        string ext,
        bool isGif,
        CancellationToken ct)
    {
        try
        {
            var psi = new ProcessStartInfo(ffprobePath)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            foreach (var arg in new[]
            {
                "-v", "error",
                "-select_streams", "v:0",
                "-show_entries", "stream=width,height,r_frame_rate,avg_frame_rate,duration,codec_name,pix_fmt:stream_tags=alpha_mode:format=duration",
                "-of", "json",
                Path.GetFullPath(sourcePath)
            })
                psi.ArgumentList.Add(arg);

            using var proc = Process.Start(psi);
            if (proc == null) return null;
            using var reg = ct.Register(() => { try { if (!proc.HasExited) proc.Kill(true); } catch { } });
            var stdoutTask = proc.StandardOutput.ReadToEndAsync(ct);
            await proc.WaitForExitAsync(ct);
            var stdout = await stdoutTask;
            if (proc.ExitCode != 0 || string.IsNullOrWhiteSpace(stdout)) return null;

            using var doc = JsonDocument.Parse(stdout);
            var root = doc.RootElement;
            int width = 0, height = 0;
            double fps = 0, duration = 0;
            string codec = "";
            string pixFmt = "";
            bool alphaTag = false;

            if (root.TryGetProperty("streams", out var streams) && streams.ValueKind == JsonValueKind.Array && streams.GetArrayLength() > 0)
            {
                var st = streams[0];
                if (st.TryGetProperty("width", out var w)) width = w.GetInt32();
                if (st.TryGetProperty("height", out var h)) height = h.GetInt32();
                if (st.TryGetProperty("codec_name", out var c) && c.ValueKind == JsonValueKind.String) codec = c.GetString() ?? "";
                if (st.TryGetProperty("pix_fmt", out var pf) && pf.ValueKind == JsonValueKind.String) pixFmt = pf.GetString() ?? "";
                if (st.TryGetProperty("tags", out var tags) && tags.ValueKind == JsonValueKind.Object
                    && tags.TryGetProperty("alpha_mode", out var am) && am.GetString() == "1")
                    alphaTag = true;
                if (st.TryGetProperty("avg_frame_rate", out var afr) && afr.ValueKind == JsonValueKind.String)
                    fps = ParseFraction(afr.GetString());
                if (fps <= 0 && st.TryGetProperty("r_frame_rate", out var rfr) && rfr.ValueKind == JsonValueKind.String)
                    fps = ParseFraction(rfr.GetString());
                if (st.TryGetProperty("duration", out var sd) && sd.ValueKind == JsonValueKind.String
                    && double.TryParse(sd.GetString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var d))
                    duration = d;
            }

            if (duration <= 0 && root.TryGetProperty("format", out var fmt)
                && fmt.TryGetProperty("duration", out var fd) && fd.ValueKind == JsonValueKind.String
                && double.TryParse(fd.GetString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var d2))
                duration = d2;

            if (width <= 0 || height <= 0) return null;
            if (fps is <= 0 or > 240) fps = isGif ? (ext is ".png" or ".apng" ? 30 : 15) : 30;
            if (duration <= 0 || double.IsNaN(duration) || double.IsInfinity(duration))
                duration = ext is ".png" or ".apng" ? await EstimateApngDurationAsync(sourcePath, fps) : 5.0;

            bool hasAlpha = alphaTag || PixFmtHasAlpha(pixFmt) || ext is ".png" or ".apng";

            return new MediaProbeInfo(
                width,
                height,
                duration,
                fps,
                codec,
                isGif,
                IsBrowserDirectlyPlayable(ext, codec),
                hasAlpha);
        }
        catch (OperationCanceledException)
        {
            throw;
        }
        catch
        {
            return null;
        }
    }

    private static async Task<MediaProbeInfo> ProbeWithFfmpegFallbackAsync(
        string ffmpegPath,
        string sourcePath,
        string ext,
        bool isGif,
        CancellationToken ct)
    {
        var psi = new ProcessStartInfo(ffmpegPath)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardError = true,
            RedirectStandardOutput = true
        };
        foreach (var arg in new[] { "-hide_banner", "-nostdin", "-i", Path.GetFullPath(sourcePath) })
            psi.ArgumentList.Add(arg);

        using var proc = Process.Start(psi) ?? throw new InvalidOperationException("无法启动 FFmpeg 探测视频信息。");
        using var reg = ct.Register(() => { try { if (!proc.HasExited) proc.Kill(true); } catch { } });
        var stderrTask = proc.StandardError.ReadToEndAsync(ct);
        await proc.WaitForExitAsync(ct);
        var stderr = await stderrTask;

        var sm = VideoStreamRegex.Match(stderr);
        if (!sm.Success)
            throw new InvalidOperationException("无法识别视频流信息，请确认文件未损坏。");

        string codec = sm.Groups[1].Value;
        int width = int.Parse(sm.Groups[2].Value, CultureInfo.InvariantCulture);
        int height = int.Parse(sm.Groups[3].Value, CultureInfo.InvariantCulture);
        double fps = sm.Groups[4].Success
            && double.TryParse(sm.Groups[4].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var parsedFps)
            ? parsedFps
            : (isGif ? 15 : 30);

        double duration = 5.0;
        var dm = DurationRegex.Match(stderr);
        if (dm.Success)
        {
            int hh = int.Parse(dm.Groups[1].Value, CultureInfo.InvariantCulture);
            int mm = int.Parse(dm.Groups[2].Value, CultureInfo.InvariantCulture);
            double ss = double.Parse(dm.Groups[3].Value, CultureInfo.InvariantCulture);
            duration = hh * 3600 + mm * 60 + ss;
        }

        if (fps is <= 0 or > 240) fps = isGif ? (ext is ".png" or ".apng" ? 30 : 15) : 30;
        if (duration <= 0)
            duration = ext is ".png" or ".apng" ? await EstimateApngDurationAsync(sourcePath, fps) : 5.0;

        bool hasAlpha = stderr.Contains("alpha_mode", StringComparison.OrdinalIgnoreCase)
            || stderr.Contains("rgba", StringComparison.OrdinalIgnoreCase)
            || stderr.Contains("bgra", StringComparison.OrdinalIgnoreCase)
            || stderr.Contains("yuva", StringComparison.OrdinalIgnoreCase)
            || ext is ".png" or ".apng";

        return new MediaProbeInfo(
            width,
            height,
            duration,
            fps,
            codec,
            isGif,
            IsBrowserDirectlyPlayable(ext, codec),
            hasAlpha);
    }

    private static bool PixFmtHasAlpha(string? pixFmt)
    {
        if (string.IsNullOrWhiteSpace(pixFmt)) return false;
        var p = pixFmt.ToLowerInvariant();
        return p.Contains("rgba") || p.Contains("bgra") || p.Contains("argb") || p.Contains("abgr")
            || p.Contains("yuva") || p.Contains("ya8") || p.Contains("ya16") || p == "pal8";
    }

    private static Task<double> EstimateApngDurationAsync(string path, double fallbackFps)
    {
        try
        {
            // 快速读取 APNG fcTL 块累加真实帧时长（毫秒级）
            var bytes = File.ReadAllBytes(path);
            int pos = 8; // skip PNG signature
            double totalSec = 0;
            int fctlCount = 0;
            while (pos + 12 <= bytes.Length)
            {
                int len = (bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3];
                if (len < 0 || pos + 12 + len > bytes.Length) break;
                if (bytes[pos + 4] == (byte)'f' && bytes[pos + 5] == (byte)'c'
                    && bytes[pos + 6] == (byte)'T' && bytes[pos + 7] == (byte)'L' && len >= 26)
                {
                    int dataPos = pos + 8;
                    ushort delayNum = (ushort)((bytes[dataPos + 20] << 8) | bytes[dataPos + 21]);
                    ushort delayDen = (ushort)((bytes[dataPos + 22] << 8) | bytes[dataPos + 23]);
                    if (delayDen == 0) delayDen = 100;
                    totalSec += (double)delayNum / delayDen;
                    fctlCount++;
                }
                pos += 12 + len;
            }
            if (fctlCount > 0 && totalSec > 0.05) return Task.FromResult(totalSec);
            if (fctlCount > 0) return Task.FromResult(fctlCount / Math.Max(1.0, fallbackFps));
        }
        catch { }
        return Task.FromResult(1.333);
    }

    private static bool IsBrowserDirectlyPlayable(string ext, string codec)
    {
        if (ext is ".gif" or ".webp" or ".png" or ".apng") return true;
        var c = (codec ?? "").ToLowerInvariant();
        if (ext is ".mp4" or ".m4v") return c is "" or "h264" or "avc1" or "vp9" or "av1";
        if (ext == ".webm") return c is "" or "vp8" or "vp9" or "av1";
        return false;
    }

    private static double ParseFraction(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return 0;
        var parts = raw.Split('/');
        if (parts.Length == 2
            && double.TryParse(parts[0], NumberStyles.Float, CultureInfo.InvariantCulture, out var num)
            && double.TryParse(parts[1], NumberStyles.Float, CultureInfo.InvariantCulture, out var den)
            && den > 0)
            return num / den;
        return double.TryParse(raw, NumberStyles.Float, CultureInfo.InvariantCulture, out var single) ? single : 0;
    }
}
