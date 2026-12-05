#nullable enable
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net.Http;
using System.Text;
using System.Text.RegularExpressions;
using AstralParty.Toys.Services.Common;

namespace AstralParty.Toys.Services.Skins.Media;

public sealed class MediaToolsStatus
{
    public string ConfiguredFfmpegPath { get; set; } = "";
    public string ConfiguredFfprobePath { get; set; } = "";
    public string ResolvedFfmpegPath { get; set; } = "";
    public string FfmpegSource { get; set; } = "none";
    public bool FfmpegReady { get; set; }
    public string FfmpegVersion { get; set; } = "";
    public bool HasMpeg1Encoder { get; set; }
    public bool HasH264Encoder { get; set; }
    public string FfmpegError { get; set; } = "";

    public string ResolvedFfprobePath { get; set; } = "";
    public string FfprobeSource { get; set; } = "none";
    public bool FfprobeReady { get; set; }
    public string FfprobeVersion { get; set; } = "";

    public string ToolsDirectory { get; set; } = "";
    public string OfficialDownloadUrl { get; set; } = MediaToolsService.OfficialDownloadUrl;
    public string WindowsBuildsUrl { get; set; } = MediaToolsService.BtbnReleasesUrl;
    public string GyanBuildsUrl { get; set; } = MediaToolsService.GyanBuildsUrl;
}

public sealed record MediaToolsDownloadProgress(
    string Phase,
    int? Percent,
    long DownloadedBytes,
    long TotalBytes,
    double BytesPerSecond,
    string Message);

/// <summary>
/// 统一管理 FFmpeg / FFprobe 的路径解析、版本与编码器探测，以及带镜像回退与进度汇报的一键下载。
/// </summary>
public static class MediaToolsService
{
    public const string OfficialDownloadUrl = "https://ffmpeg.org/download.html";
    public const string BtbnReleasesUrl = "https://github.com/BtbN/FFmpeg-Builds/releases";
    public const string GyanBuildsUrl = "https://www.gyan.dev/ffmpeg/builds/";
    public const string BtbnWin64GplZipUrl =
        "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip";

    private const long MaxDownloadBytes = 320L * 1024 * 1024;
    private static readonly Regex VersionLineRegex = new(@"version\s+([^\s]+)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public static (string? Path, string Source) ResolveFfmpeg()
    {
        var cfg = SafeLoadMediaConfig();
        if (!string.IsNullOrWhiteSpace(cfg.FfmpegPath))
        {
            var custom = NormalizeExePath(cfg.FfmpegPath, "ffmpeg.exe");
            if (File.Exists(custom)) return (custom, "custom");
        }

        var env = Environment.GetEnvironmentVariable("ASTRAL_FFMPEG_PATH");
        if (!string.IsNullOrWhiteSpace(env))
        {
            var envPath = NormalizeExePath(env, "ffmpeg.exe");
            if (File.Exists(envPath)) return (envPath, "env");
        }

        var appTools = Path.Combine(AppContext.BaseDirectory, "tools", "ffmpeg.exe");
        if (File.Exists(appTools)) return (appTools, "app_tools");

        var toysTools = Path.Combine(ToysPaths.ToolsDirectory, "ffmpeg.exe");
        if (File.Exists(toysTools)) return (toysTools, "toys_tools");

        foreach (var dir in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator))
        {
            if (string.IsNullOrWhiteSpace(dir)) continue;
            try
            {
                var candidate = Path.Combine(dir.Trim().Trim('"'), "ffmpeg.exe");
                if (File.Exists(candidate)) return (candidate, "path");
            }
            catch { }
        }

        return (null, "none");
    }

    public static string? FindFfmpeg() => ResolveFfmpeg().Path;

    public static (string? Path, string Source) ResolveFfprobe(string? resolvedFfmpegPath = null)
    {
        var cfg = SafeLoadMediaConfig();
        if (!string.IsNullOrWhiteSpace(cfg.FfprobePath))
        {
            var custom = NormalizeExePath(cfg.FfprobePath, "ffprobe.exe");
            if (File.Exists(custom)) return (custom, "custom");
        }

        var ffmpegPath = resolvedFfmpegPath ?? ResolveFfmpeg().Path;
        if (!string.IsNullOrWhiteSpace(ffmpegPath))
        {
            var dir = Path.GetDirectoryName(ffmpegPath);
            if (!string.IsNullOrWhiteSpace(dir))
            {
                var sibling = Path.Combine(dir, "ffprobe.exe");
                if (File.Exists(sibling)) return (sibling, "sibling");
            }
        }

        var appTools = Path.Combine(AppContext.BaseDirectory, "tools", "ffprobe.exe");
        if (File.Exists(appTools)) return (appTools, "app_tools");

        var toysTools = Path.Combine(ToysPaths.ToolsDirectory, "ffprobe.exe");
        if (File.Exists(toysTools)) return (toysTools, "toys_tools");

        foreach (var dir in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator))
        {
            if (string.IsNullOrWhiteSpace(dir)) continue;
            try
            {
                var candidate = Path.Combine(dir.Trim().Trim('"'), "ffprobe.exe");
                if (File.Exists(candidate)) return (candidate, "path");
            }
            catch { }
        }

        return (null, "none");
    }

    public static string? FindFfprobe() => ResolveFfprobe().Path;

    public static async Task<MediaToolsStatus> ProbeStatusAsync(CancellationToken cancellationToken = default)
    {
        var cfg = SafeLoadMediaConfig();
        var (ffmpegPath, ffmpegSource) = ResolveFfmpeg();
        var (ffprobePath, ffprobeSource) = ResolveFfprobe(ffmpegPath);

        var status = new MediaToolsStatus
        {
            ConfiguredFfmpegPath = cfg.FfmpegPath,
            ConfiguredFfprobePath = cfg.FfprobePath,
            ResolvedFfmpegPath = ffmpegPath ?? "",
            FfmpegSource = ffmpegSource,
            ResolvedFfprobePath = ffprobePath ?? "",
            FfprobeSource = ffprobeSource,
            ToolsDirectory = ToysPaths.ToolsDirectory
        };

        if (!string.IsNullOrWhiteSpace(cfg.FfmpegPath) && !File.Exists(NormalizeExePath(cfg.FfmpegPath, "ffmpeg.exe")))
        {
            status.FfmpegError = "指定的 ffmpeg.exe 路径不存在，已尝试自动回退检测。";
        }

        if (!string.IsNullOrWhiteSpace(ffmpegPath))
        {
            var (ok, version, err) = await ProbeVersionAsync(ffmpegPath, cancellationToken);
            status.FfmpegReady = ok;
            status.FfmpegVersion = version;
            if (!ok)
            {
                status.FfmpegError = err;
            }
            else
            {
                var encoders = await ProbeEncodersAsync(ffmpegPath, cancellationToken);
                status.HasMpeg1Encoder = encoders.HasMpeg1;
                status.HasH264Encoder = encoders.HasH264;
            }
        }
        else if (string.IsNullOrEmpty(status.FfmpegError))
        {
            status.FfmpegError = "未检测到可用的 FFmpeg，可点击一键下载或手动指定路径。";
        }

        if (!string.IsNullOrWhiteSpace(ffprobePath))
        {
            var (ok, version, _) = await ProbeVersionAsync(ffprobePath, cancellationToken);
            status.FfprobeReady = ok;
            status.FfprobeVersion = version;
        }

        return status;
    }

    public static async Task<string> DownloadFfmpegAsync(
        IProgress<MediaToolsDownloadProgress>? progress = null,
        CancellationToken cancellationToken = default)
    {
        if (!Environment.Is64BitOperatingSystem)
            throw new InvalidOperationException("当前不是 64 位 Windows，请手动下载适合本机的 FFmpeg 并在设置中指定路径。");

        var toolsDir = ToysPaths.ToolsDirectory;
        Directory.CreateDirectory(toolsDir);

        var tempZip = Path.Combine(toolsDir, "ffmpeg-" + Guid.NewGuid().ToString("N") + ".zip.partial");
        var ffmpegTarget = Path.Combine(toolsDir, "ffmpeg.exe");
        var ffprobeTarget = Path.Combine(toolsDir, "ffprobe.exe");
        var ffmpegTmp = ffmpegTarget + ".partial";
        var ffprobeTmp = ffprobeTarget + ".partial";

        var urls = BuildDownloadCandidates();
        Exception? lastError = null;

        try
        {
            bool downloaded = false;
            for (int i = 0; i < urls.Count; i++)
            {
                var (url, label) = urls[i];
                try
                {
                    if (File.Exists(tempZip)) File.Delete(tempZip);
                    progress?.Report(new MediaToolsDownloadProgress(
                        "downloading", 0, 0, 0, 0, $"正在通过{label}连接 FFmpeg 下载源…"));

                    using var client = new HttpClient { Timeout = TimeSpan.FromMinutes(15) };
                    client.DefaultRequestHeaders.UserAgent.ParseAdd("AstralParty.Toys/2.6");
                    using var response = await client.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
                    response.EnsureSuccessStatusCode();

                    long total = response.Content.Headers.ContentLength ?? 0;
                    if (total > MaxDownloadBytes)
                        throw new InvalidOperationException("下载文件体积超出预期上限（320 MB）。");

                    await using (var input = await response.Content.ReadAsStreamAsync(cancellationToken))
                    await using (var output = File.Create(tempZip))
                    {
                        var buffer = new byte[81920];
                        long written = 0;
                        int count;
                        var sw = Stopwatch.StartNew();
                        long lastReportMs = -500;
                        long lastBytes = 0;

                        while ((count = await input.ReadAsync(buffer, cancellationToken)) > 0)
                        {
                            written += count;
                            if (written > MaxDownloadBytes)
                                throw new InvalidOperationException("FFmpeg 下载包超过 320 MB 限制。");
                            await output.WriteAsync(buffer.AsMemory(0, count), cancellationToken);

                            long nowMs = sw.ElapsedMilliseconds;
                            if (nowMs - lastReportMs >= 150 || (total > 0 && written >= total))
                            {
                                double elapsedSec = Math.Max(0.05, (nowMs - lastReportMs) / 1000.0);
                                double speed = lastReportMs < 0
                                    ? written / Math.Max(0.05, sw.Elapsed.TotalSeconds)
                                    : (written - lastBytes) / elapsedSec;
                                lastReportMs = nowMs;
                                lastBytes = written;

                                int? pct = total > 0 ? Math.Clamp((int)Math.Round(written * 85.0 / total), 1, 85) : null;
                                progress?.Report(new MediaToolsDownloadProgress(
                                    "downloading",
                                    pct,
                                    written,
                                    total,
                                    speed,
                                    $"正在下载 FFmpeg（{label}）…"));
                            }
                        }
                    }

                    downloaded = true;
                    break;
                }
                catch (OperationCanceledException)
                {
                    throw;
                }
                catch (Exception ex)
                {
                    lastError = ex;
                    if (i < urls.Count - 1)
                    {
                        progress?.Report(new MediaToolsDownloadProgress(
                            "downloading", null, 0, 0, 0, $"{label}下载失败，正在尝试备用直连源…"));
                    }
                }
            }

            if (!downloaded)
                throw new InvalidOperationException("无法下载 FFmpeg：" + (lastError?.Message ?? "未知网络错误"), lastError);

            cancellationToken.ThrowIfCancellationRequested();
            progress?.Report(new MediaToolsDownloadProgress(
                "extracting", 88, 0, 0, 0, "正在解压 ffmpeg.exe 与 ffprobe.exe…"));

            using (var archive = ZipFile.OpenRead(tempZip))
            {
                var ffmpegEntry = archive.Entries.FirstOrDefault(e =>
                    e.FullName.EndsWith("/bin/ffmpeg.exe", StringComparison.OrdinalIgnoreCase)
                    || e.FullName.Equals("ffmpeg.exe", StringComparison.OrdinalIgnoreCase))
                    ?? throw new InvalidOperationException("压缩包内未找到 bin/ffmpeg.exe。");

                if (ffmpegEntry.Length > MaxDownloadBytes)
                    throw new InvalidOperationException("ffmpeg.exe 体积异常。");

                ffmpegEntry.ExtractToFile(ffmpegTmp, overwrite: true);
                cancellationToken.ThrowIfCancellationRequested();

                progress?.Report(new MediaToolsDownloadProgress(
                    "extracting", 94, 0, 0, 0, "正在提取 ffprobe.exe…"));

                var ffprobeEntry = archive.Entries.FirstOrDefault(e =>
                    e.FullName.EndsWith("/bin/ffprobe.exe", StringComparison.OrdinalIgnoreCase)
                    || e.FullName.Equals("ffprobe.exe", StringComparison.OrdinalIgnoreCase));
                if (ffprobeEntry != null && ffprobeEntry.Length <= MaxDownloadBytes)
                    ffprobeEntry.ExtractToFile(ffprobeTmp, overwrite: true);
            }

            cancellationToken.ThrowIfCancellationRequested();
            File.Move(ffmpegTmp, ffmpegTarget, overwrite: true);
            if (File.Exists(ffprobeTmp))
                File.Move(ffprobeTmp, ffprobeTarget, overwrite: true);

            File.WriteAllText(
                Path.Combine(toolsDir, "ffmpeg-source.txt"),
                "FFmpeg GPL build by BtbN\nhttps://github.com/BtbN/FFmpeg-Builds\nhttps://ffmpeg.org/legal.html\n",
                new UTF8Encoding(false));

            // 若用户先前填写了一个失效的自定义路径，下载成功后自动切回刚下载好的路径
            try
            {
                var cfg = SafeLoadMediaConfig();
                bool needClearFfmpeg = !string.IsNullOrWhiteSpace(cfg.FfmpegPath)
                    && !File.Exists(NormalizeExePath(cfg.FfmpegPath, "ffmpeg.exe"));
                bool needClearFfprobe = !string.IsNullOrWhiteSpace(cfg.FfprobePath)
                    && !File.Exists(NormalizeExePath(cfg.FfprobePath, "ffprobe.exe"));
                if (needClearFfmpeg || needClearFfprobe)
                {
                    ToysConfigStore.ForRoot(ToysPaths.Root).Update(c =>
                    {
                        if (needClearFfmpeg) c.MediaTools.FfmpegPath = "";
                        if (needClearFfprobe) c.MediaTools.FfprobePath = "";
                    });
                }
            }
            catch { }

            progress?.Report(new MediaToolsDownloadProgress(
                "done", 100, 0, 0, 0, "FFmpeg 下载并安装完成。"));
            return ffmpegTarget;
        }
        finally
        {
            TryDelete(tempZip);
            TryDelete(ffmpegTmp);
            TryDelete(ffprobeTmp);
        }
    }

    private static List<(string Url, string Label)> BuildDownloadCandidates()
    {
        var list = new List<(string, string)>();
        try
        {
            var update = ToysConfigStore.ForRoot(ToysPaths.Root).Load().Update;
            var prefix = GitHubMirrorHelper.GetPrefix(update.GitHubMirrorType, update.CustomGitHubMirrorUrl);
            if (!string.IsNullOrEmpty(prefix))
                list.Add((prefix + BtbnWin64GplZipUrl, "镜像源"));
        }
        catch { }

        list.Add((BtbnWin64GplZipUrl, "GitHub 直连"));
        return list;
    }

    internal static string NormalizeExePath(string raw, string defaultExeName)
    {
        var trimmed = (raw ?? "").Trim().Trim('"');
        if (trimmed.Length == 0) return "";
        try
        {
            if (Directory.Exists(trimmed))
            {
                var direct = Path.Combine(trimmed, defaultExeName);
                if (File.Exists(direct)) return direct;
                var inBin = Path.Combine(trimmed, "bin", defaultExeName);
                if (File.Exists(inBin)) return inBin;
            }
        }
        catch { }
        return trimmed;
    }

    private static MediaToolsConfigSection SafeLoadMediaConfig()
    {
        try { return ToysConfigStore.ForRoot(ToysPaths.Root).Load().MediaTools ?? new MediaToolsConfigSection(); }
        catch { return new MediaToolsConfigSection(); }
    }

    private static async Task<(bool Ok, string Version, string Error)> ProbeVersionAsync(string exePath, CancellationToken ct)
    {
        try
        {
            var psi = new ProcessStartInfo(exePath)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            psi.ArgumentList.Add("-version");

            using var proc = Process.Start(psi) ?? throw new InvalidOperationException("无法启动可执行文件。");
            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeoutCts.CancelAfter(TimeSpan.FromSeconds(8));
            using var reg = timeoutCts.Token.Register(() => { try { if (!proc.HasExited) proc.Kill(true); } catch { } });

            var stdoutTask = proc.StandardOutput.ReadToEndAsync(timeoutCts.Token);
            var stderrTask = proc.StandardError.ReadToEndAsync(timeoutCts.Token);
            await proc.WaitForExitAsync(timeoutCts.Token);
            var stdout = await stdoutTask;
            var stderr = await stderrTask;

            if (proc.ExitCode != 0)
                return (false, "", $"进程退出码 {proc.ExitCode}：{(stderr.Length > 0 ? stderr : stdout).Trim()}");

            var firstLine = (stdout + "\n" + stderr)
                .Split(['\r', '\n'], StringSplitOptions.RemoveEmptyEntries)
                .FirstOrDefault() ?? "";
            var m = VersionLineRegex.Match(firstLine);
            var ver = m.Success ? m.Groups[1].Value : firstLine.Trim();
            return (true, ver, "");
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            return (false, "", "无法运行该程序：" + ex.Message);
        }
    }

    private static async Task<(bool HasMpeg1, bool HasH264)> ProbeEncodersAsync(string ffmpegPath, CancellationToken ct)
    {
        try
        {
            var psi = new ProcessStartInfo(ffmpegPath)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            psi.ArgumentList.Add("-hide_banner");
            psi.ArgumentList.Add("-encoders");

            using var proc = Process.Start(psi);
            if (proc == null) return (false, false);
            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeoutCts.CancelAfter(TimeSpan.FromSeconds(8));
            using var reg = timeoutCts.Token.Register(() => { try { if (!proc.HasExited) proc.Kill(true); } catch { } });

            var stdout = await proc.StandardOutput.ReadToEndAsync(timeoutCts.Token);
            await proc.WaitForExitAsync(timeoutCts.Token);
            bool mpeg1 = stdout.Contains(" mpeg1video ", StringComparison.OrdinalIgnoreCase);
            bool h264 = stdout.Contains(" libx264 ", StringComparison.OrdinalIgnoreCase)
                        || stdout.Contains(" h264_", StringComparison.OrdinalIgnoreCase);
            return (mpeg1, h264);
        }
        catch
        {
            return (false, false);
        }
    }

    private static void TryDelete(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch { }
    }
}
