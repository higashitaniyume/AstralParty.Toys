#nullable enable
using System.Diagnostics;
using System.Globalization;
using System.IO;

namespace AstralParty.Toys.Services.Skins.Media;

public sealed record UsmCropRect(int X, int Y, int Width, int Height);

public sealed record UsmConvertRequest(
    string SourcePath,
    string OutputUsmPath,
    string? OutputPosterPngPath,
    string BaseName,
    UsmCropRect Crop,
    int OutputWidth,
    int OutputHeight,
    double StartSec,
    double EndSec,
    int TargetFps,
    string QualityPreset,
    bool PreserveAlpha = false,
    string? SourceCodec = null,
    double? PosterSeekSeconds = null);

public sealed record UsmConvertProgress(
    string Stage,
    int StageIndex,
    int StageCount,
    int Percent,
    int CurrentFrame,
    int EstimatedFrames,
    string SpeedText,
    string Message);

public sealed record UsmConvertResult(
    string OutputUsmPath,
    string? PosterPngPath,
    int CodedWidth,
    int CodedHeight,
    int DisplayWidth,
    int DisplayHeight,
    int FrameCount,
    long FileSizeBytes,
    bool HasAlpha = false);

/// <summary>
/// 完整的视频 / GIF → CRI USM 转换管线：
/// 1) 生成预览流（对浏览器不支持的容器）
/// 2) FFmpeg 精确时间截取 + 区域裁剪 + 16 像素边界对齐编码（mpeg1video）并实时解析 -progress
/// 3) 纯 C# CriUsmMuxer 封装 .usm 并提取首帧缩略图
/// </summary>
public static class UsmVideoConverter
{
    public const int MaxDurationSeconds = 60;

    public static int Align16(int value)
    {
        int clamped = Math.Clamp(value, 32, 1920);
        return ((clamped + 15) / 16) * 16;
    }

    public static async Task CreatePreviewProxyAsync(
        string ffmpegPath,
        string sourcePath,
        string outputMp4Path,
        IProgress<string>? progress = null,
        CancellationToken cancellationToken = default)
    {
        progress?.Report("当前视频封装浏览器无法直接播放，正在生成轻量预览流…");
        var psi = new ProcessStartInfo(ffmpegPath)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardError = true,
            RedirectStandardOutput = true
        };
        foreach (var arg in new[]
        {
            "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
            "-i", Path.GetFullPath(sourcePath),
            "-map", "0:v:0", "-an",
            "-vf", "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
            "-c:v", "libx264", "-preset", "ultrafast", "-crf", "26",
            "-pix_fmt", "yuv420p",
            "-movflags", "+faststart",
            outputMp4Path
        })
            psi.ArgumentList.Add(arg);

        using var proc = Process.Start(psi) ?? throw new InvalidOperationException("无法启动 FFmpeg 生成预览视频。");
        using var reg = cancellationToken.Register(() => { try { if (!proc.HasExited) proc.Kill(true); } catch { } });
        var errTask = proc.StandardError.ReadToEndAsync(cancellationToken);
        await proc.WaitForExitAsync(cancellationToken);
        var err = await errTask;
        cancellationToken.ThrowIfCancellationRequested();
        if (proc.ExitCode != 0 || !File.Exists(outputMp4Path))
            throw new InvalidOperationException("生成预览流失败：" + err[..Math.Min(err.Length, 1000)]);
    }

    public static async Task ExtractPosterPngAsync(
        string ffmpegPath,
        string sourcePath,
        string outputPngPath,
        double seekSeconds = 0,
        UsmCropRect? crop = null,
        int? outWidth = null,
        int? outHeight = null,
        CancellationToken cancellationToken = default)
    {
        var filters = new List<string>();
        if (crop != null && crop.Width > 0 && crop.Height > 0)
            filters.Add($"crop={crop.Width}:{crop.Height}:{crop.X}:{crop.Y}:exact=1");
        if (outWidth is > 0 && outHeight is > 0)
            filters.Add($"scale={outWidth}:{outHeight}:flags=lanczos,setsar=1");

        var psi = new ProcessStartInfo(ffmpegPath)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardError = true
        };
        psi.ArgumentList.Add("-hide_banner");
        psi.ArgumentList.Add("-loglevel");
        psi.ArgumentList.Add("error");
        psi.ArgumentList.Add("-nostdin");
        psi.ArgumentList.Add("-y");
        if (seekSeconds > 0.01)
        {
            psi.ArgumentList.Add("-ss");
            psi.ArgumentList.Add(seekSeconds.ToString("0.###", CultureInfo.InvariantCulture));
        }
        psi.ArgumentList.Add("-i");
        psi.ArgumentList.Add(Path.GetFullPath(sourcePath));
        psi.ArgumentList.Add("-map");
        psi.ArgumentList.Add("0:v:0");
        psi.ArgumentList.Add("-an");
        if (filters.Count > 0)
        {
            psi.ArgumentList.Add("-vf");
            psi.ArgumentList.Add(string.Join(",", filters));
        }
        psi.ArgumentList.Add("-frames:v");
        psi.ArgumentList.Add("1");
        psi.ArgumentList.Add(outputPngPath);

        using var proc = Process.Start(psi) ?? throw new InvalidOperationException("无法启动 FFmpeg 提取首帧。");
        using var reg = cancellationToken.Register(() => { try { if (!proc.HasExited) proc.Kill(true); } catch { } });
        var errTask = proc.StandardError.ReadToEndAsync(cancellationToken);
        await proc.WaitForExitAsync(cancellationToken);
        var err = await errTask;
        cancellationToken.ThrowIfCancellationRequested();
        if (proc.ExitCode != 0 || !File.Exists(outputPngPath))
            throw new InvalidOperationException("提取视频首帧失败：" + err[..Math.Min(err.Length, 1000)]);
    }

    public static async Task<UsmConvertResult> ConvertToUsmAsync(
        string ffmpegPath,
        UsmConvertRequest req,
        IProgress<UsmConvertProgress>? progress = null,
        CancellationToken cancellationToken = default)
    {
        if (!File.Exists(req.SourcePath))
            throw new FileNotFoundException("找不到源视频或 GIF 文件。", req.SourcePath);

        int fps = req.TargetFps is 24 or 25 or 30 ? req.TargetFps : 30;
        double startSec = Math.Max(0, req.StartSec);
        double durationSec = Math.Max(0.2, req.EndSec - startSec);
        if (durationSec > MaxDurationSeconds)
            throw new InvalidOperationException($"单次转换时长不能超过 {MaxDurationSeconds} 秒，请先缩短截取区间。");

        int dispW = Math.Clamp(req.OutputWidth, 32, 1920);
        int dispH = Math.Clamp(req.OutputHeight, 32, 1920);
        int codedW = Align16(dispW);
        int codedH = Align16(dispH);
        int estimatedFrames = Math.Max(1, (int)Math.Ceiling(durationSec * fps));

        int qscale = (req.QualityPreset ?? "standard").ToLowerInvariant() switch
        {
            "high" => 2,
            "compact" => 6,
            _ => 3
        };

        var staging = Path.Combine(Path.GetTempPath(), "ToysUsmConvert-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(staging);
        var m1vPath = Path.Combine(staging, "video.m1v");
        var alphaM1vPath = Path.Combine(staging, "alpha.m1v");
        bool withAlpha = req.PreserveAlpha;

        try
        {
            // 阶段 1：准备参数
            progress?.Report(new UsmConvertProgress(
                "prepare", 1, 4, 4, 0, estimatedFrames, "",
                withAlpha
                    ? $"准备双流透明转码（{dispW}×{dispH}，{fps} fps，约 {durationSec:0.0} 秒）…"
                    : $"准备转码（{dispW}×{dispH}，{fps} fps，约 {durationSec:0.0} 秒）…"));

            var baseFilters = new List<string>();
            if (req.Crop.Width > 0 && req.Crop.Height > 0)
                baseFilters.Add($"crop={req.Crop.Width}:{req.Crop.Height}:{req.Crop.X}:{req.Crop.Y}:exact=1");
            baseFilters.Add($"scale={dispW}:{dispH}:flags=lanczos");
            if (codedW != dispW || codedH != dispH)
                baseFilters.Add(withAlpha
                    ? $"pad={codedW}:{codedH}:0:0:color=black@0"
                    : $"pad={codedW}:{codedH}:0:0:black");
            baseFilters.Add($"fps={fps}");
            baseFilters.Add("setsar=1");

            var psi = new ProcessStartInfo(ffmpegPath)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };

            psi.ArgumentList.Add("-hide_banner");
            psi.ArgumentList.Add("-loglevel");
            psi.ArgumentList.Add("error");
            psi.ArgumentList.Add("-nostdin");
            psi.ArgumentList.Add("-y");

            // WebM VP8/VP9 带透明通道时，必须显式使用 libvpx 解码器才能解出 alpha 平面
            if (withAlpha && Path.GetExtension(req.SourcePath).Equals(".webm", StringComparison.OrdinalIgnoreCase))
            {
                var sc = (req.SourceCodec ?? "").ToLowerInvariant();
                if (sc == "vp8")
                {
                    psi.ArgumentList.Add("-c:v");
                    psi.ArgumentList.Add("libvpx");
                }
                else
                {
                    psi.ArgumentList.Add("-c:v");
                    psi.ArgumentList.Add("libvpx-vp9");
                }
            }

            if (startSec > 0.005)
            {
                psi.ArgumentList.Add("-ss");
                psi.ArgumentList.Add(startSec.ToString("0.###", CultureInfo.InvariantCulture));
            }
            psi.ArgumentList.Add("-i");
            psi.ArgumentList.Add(Path.GetFullPath(req.SourcePath));
            psi.ArgumentList.Add("-t");
            psi.ArgumentList.Add(durationSec.ToString("0.###", CultureInfo.InvariantCulture));

            int gop = withAlpha ? Math.Max(12, fps / 2) : Math.Max(12, fps);

            if (withAlpha)
            {
                // 单次解码同步输出色彩流 (@SFV, TV 范围 BT.601) 与全范围 0..255 透明蒙版流 (@ALP, full range yuvj420p)。
                // 注意：CRIWARE SofdecPrimeYuv 采样 @ALP 时直接读取原始 Y 字节 [0..255]，若不保持 full range，
                // 100% 不透明会被 FFmpeg 压成 235 (92%) 导致画面整体半透、透明底被抬到 16 (6%) 导致发灰。
                string filterGraph =
                    $"[0:v]{string.Join(",", baseFilters)},format=rgba,split=2[rgba_c][rgba_a];" +
                    "[rgba_c]format=yuv420p[vcolor];" +
                    "[rgba_a]alphaextract,scale=in_range=full:out_range=full,format=yuvj420p[valpha]";

                psi.ArgumentList.Add("-filter_complex");
                psi.ArgumentList.Add(filterGraph);

                // 输出 1：色彩流 @SFV
                psi.ArgumentList.Add("-map");
                psi.ArgumentList.Add("[vcolor]");
                psi.ArgumentList.Add("-an");
                psi.ArgumentList.Add("-c:v");
                psi.ArgumentList.Add("mpeg1video");
                psi.ArgumentList.Add("-pix_fmt");
                psi.ArgumentList.Add("yuv420p");
                psi.ArgumentList.Add("-bf");
                psi.ArgumentList.Add("0");
                psi.ArgumentList.Add("-g");
                psi.ArgumentList.Add(gop.ToString(CultureInfo.InvariantCulture));
                psi.ArgumentList.Add("-q:v");
                psi.ArgumentList.Add(qscale.ToString(CultureInfo.InvariantCulture));
                psi.ArgumentList.Add("-maxrate");
                psi.ArgumentList.Add("18M");
                psi.ArgumentList.Add("-bufsize");
                psi.ArgumentList.Add("6M");
                psi.ArgumentList.Add("-f");
                psi.ArgumentList.Add("mpeg1video");
                psi.ArgumentList.Add(m1vPath);

                // 输出 2：透明蒙版流 @ALP（全范围 0..255，需 -strict -1 允许 mpeg1video 编码 yuvj420p）
                psi.ArgumentList.Add("-map");
                psi.ArgumentList.Add("[valpha]");
                psi.ArgumentList.Add("-an");
                psi.ArgumentList.Add("-c:v");
                psi.ArgumentList.Add("mpeg1video");
                psi.ArgumentList.Add("-strict");
                psi.ArgumentList.Add("-1");
                psi.ArgumentList.Add("-color_range");
                psi.ArgumentList.Add("pc");
                psi.ArgumentList.Add("-pix_fmt");
                psi.ArgumentList.Add("yuvj420p");
                psi.ArgumentList.Add("-bf");
                psi.ArgumentList.Add("0");
                psi.ArgumentList.Add("-g");
                psi.ArgumentList.Add(gop.ToString(CultureInfo.InvariantCulture));
                psi.ArgumentList.Add("-q:v");
                psi.ArgumentList.Add(qscale.ToString(CultureInfo.InvariantCulture));
                psi.ArgumentList.Add("-maxrate");
                psi.ArgumentList.Add("12M");
                psi.ArgumentList.Add("-bufsize");
                psi.ArgumentList.Add("4M");
                psi.ArgumentList.Add("-f");
                psi.ArgumentList.Add("mpeg1video");
                psi.ArgumentList.Add("-progress");
                psi.ArgumentList.Add("pipe:1");
                psi.ArgumentList.Add(alphaM1vPath);
            }
            else
            {
                psi.ArgumentList.Add("-map");
                psi.ArgumentList.Add("0:v:0");
                psi.ArgumentList.Add("-an");
                psi.ArgumentList.Add("-vf");
                psi.ArgumentList.Add(string.Join(",", baseFilters));
                psi.ArgumentList.Add("-c:v");
                psi.ArgumentList.Add("mpeg1video");
                psi.ArgumentList.Add("-pix_fmt");
                psi.ArgumentList.Add("yuv420p");
                psi.ArgumentList.Add("-bf");
                psi.ArgumentList.Add("0");
                psi.ArgumentList.Add("-g");
                psi.ArgumentList.Add(gop.ToString(CultureInfo.InvariantCulture));
                psi.ArgumentList.Add("-q:v");
                psi.ArgumentList.Add(qscale.ToString(CultureInfo.InvariantCulture));
                psi.ArgumentList.Add("-maxrate");
                psi.ArgumentList.Add("18M");
                psi.ArgumentList.Add("-bufsize");
                psi.ArgumentList.Add("6M");
                psi.ArgumentList.Add("-f");
                psi.ArgumentList.Add("mpeg1video");
                psi.ArgumentList.Add("-progress");
                psi.ArgumentList.Add("pipe:1");
                psi.ArgumentList.Add(m1vPath);
            }

            // 阶段 2：FFmpeg 编码（占总进度 5% -> 72%）
            progress?.Report(new UsmConvertProgress(
                "encode", 2, 4, 6, 0, estimatedFrames, "",
                withAlpha ? "FFmpeg 正在同步编码色彩流与透明通道…" : "FFmpeg 正在裁剪并编码视频流…"));

            using (var proc = Process.Start(psi) ?? throw new InvalidOperationException("无法启动 FFmpeg 进行视频转码。"))
            using (var reg = cancellationToken.Register(() => { try { if (!proc.HasExited) proc.Kill(true); } catch { } }))
            {
                var errTask = proc.StandardError.ReadToEndAsync(cancellationToken);
                var readTask = ReadFfmpegProgressAsync(proc, durationSec, estimatedFrames, progress, cancellationToken);
                try
                {
                    await proc.WaitForExitAsync(cancellationToken);
                    await readTask;
                }
                catch (OperationCanceledException)
                {
                    try { if (!proc.HasExited) proc.Kill(true); } catch { }
                    try { await proc.WaitForExitAsync(); } catch { }
                    throw;
                }

                var err = await errTask;
                cancellationToken.ThrowIfCancellationRequested();
                if (proc.ExitCode != 0 || !File.Exists(m1vPath) || (withAlpha && !File.Exists(alphaM1vPath)))
                    throw new InvalidOperationException("FFmpeg 转码失败：" + err[..Math.Min(err.Length, 1500)]);
            }

            // 阶段 3：CRI USM 封装（占总进度 72% -> 92%）
            progress?.Report(new UsmConvertProgress(
                "mux", 3, 4, 74, 0, estimatedFrames, "",
                withAlpha ? "正在封装双流透明 CRI USM 容器…" : "正在封装 CRI USM 视频容器…"));

            var muxOpts = new CriUsmMuxOptions(
                BaseName: req.BaseName,
                CodedWidth: codedW,
                CodedHeight: codedH,
                DisplayWidth: dispW,
                DisplayHeight: dispH,
                FrameRateNum: fps * 1000,
                FrameRateDen: 1000,
                MpegCodec: 1,
                MpegDcPrec: 0);

            var muxResult = await Task.Run(() => withAlpha
                ? CriUsmMuxer.MuxMpeg1WithAlpha(
                    m1vPath,
                    alphaM1vPath,
                    req.OutputUsmPath,
                    muxOpts,
                    (done, total) =>
                    {
                        int pct = 74 + (int)Math.Round(done * 18.0 / Math.Max(1, total));
                        progress?.Report(new UsmConvertProgress(
                            "mux", 3, 4, Math.Clamp(pct, 74, 92), done, total, "",
                            $"正在封装透明 USM 数据块（{done} / {total} 帧）…"));
                    },
                    cancellationToken)
                : CriUsmMuxer.MuxMpeg1ElementaryStream(
                    m1vPath,
                    req.OutputUsmPath,
                    muxOpts,
                    (done, total) =>
                    {
                        int pct = 74 + (int)Math.Round(done * 18.0 / Math.Max(1, total));
                        progress?.Report(new UsmConvertProgress(
                            "mux", 3, 4, Math.Clamp(pct, 74, 92), done, total, "",
                            $"正在封装 USM 数据块（{done} / {total} 帧）…"));
                    },
                    cancellationToken), cancellationToken);

            // 阶段 4：校验并生成首帧预览图（占总进度 92% -> 100%）
            progress?.Report(new UsmConvertProgress(
                "finalize", 4, 4, 94, muxResult.FrameCount, muxResult.FrameCount, "",
                "正在校验 .usm 并生成预览缩略图…"));

            if (!CriUsmMuxer.IsValidUsmFile(req.OutputUsmPath, out var validErr))
                throw new InvalidOperationException(validErr ?? "生成的 .usm 文件校验失败。");

            string? savedPoster = null;
            if (!string.IsNullOrWhiteSpace(req.OutputPosterPngPath))
            {
                try
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(req.OutputPosterPngPath))!);
                    double posterSeek = req.PosterSeekSeconds
                        ?? (withAlpha ? startSec + durationSec * 0.65 : startSec);
                    await ExtractPosterPngAsync(
                        ffmpegPath,
                        req.SourcePath,
                        req.OutputPosterPngPath,
                        seekSeconds: posterSeek,
                        crop: req.Crop,
                        outWidth: Math.Min(dispW, 440),
                        outHeight: Math.Max(1, (int)Math.Round(Math.Min(dispW, 440) * (double)dispH / dispW)),
                        cancellationToken: cancellationToken);
                    savedPoster = req.OutputPosterPngPath;
                }
                catch
                {
                    // 首帧预览图提取失败不影响主 .usm 产物
                }
            }

            progress?.Report(new UsmConvertProgress(
                "done", 4, 4, 100, muxResult.FrameCount, muxResult.FrameCount, "",
                "转换完成，已写入目标位置。"));

            return new UsmConvertResult(
                req.OutputUsmPath,
                savedPoster,
                codedW,
                codedH,
                dispW,
                dispH,
                muxResult.FrameCount,
                muxResult.TotalBytes,
                muxResult.HasAlpha);
        }
        finally
        {
            try { if (Directory.Exists(staging)) Directory.Delete(staging, recursive: true); } catch { }
        }
    }

    private static async Task ReadFfmpegProgressAsync(
        Process proc,
        double durationSec,
        int estimatedFrames,
        IProgress<UsmConvertProgress>? progress,
        CancellationToken ct)
    {
        int currentFrame = 0;
        long outTimeUs = 0;
        string speed = "";
        var sw = Stopwatch.StartNew();
        long lastReportMs = -500;

        while (await proc.StandardOutput.ReadLineAsync(ct) is { } line)
        {
            if (line.StartsWith("frame=", StringComparison.Ordinal))
            {
                int.TryParse(line[6..].Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out currentFrame);
            }
            else if (line.StartsWith("out_time_us=", StringComparison.Ordinal))
            {
                long.TryParse(line[12..].Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out outTimeUs);
            }
            else if (line.StartsWith("speed=", StringComparison.Ordinal))
            {
                speed = line[6..].Trim();
            }
            else if (line.StartsWith("progress=", StringComparison.Ordinal))
            {
                long nowMs = sw.ElapsedMilliseconds;
                bool isEnd = line.EndsWith("end", StringComparison.OrdinalIgnoreCase);
                if (isEnd || nowMs - lastReportMs >= 80)
                {
                    lastReportMs = nowMs;
                    double ratioByTime = durationSec > 0 ? (outTimeUs / 1_000_000.0) / durationSec : 0;
                    double ratioByFrame = estimatedFrames > 0 ? (double)currentFrame / estimatedFrames : 0;
                    double ratio = Math.Clamp(Math.Max(ratioByTime, ratioByFrame), 0, 1);
                    int pct = isEnd ? 72 : Math.Clamp(6 + (int)Math.Round(ratio * 66.0), 6, 71);
                    var speedSuffix = !string.IsNullOrEmpty(speed) && speed != "N/A" ? $" · {speed}" : "";
                    progress?.Report(new UsmConvertProgress(
                        "encode",
                        2,
                        4,
                        pct,
                        currentFrame,
                        estimatedFrames,
                        speed,
                        $"FFmpeg 转码中：{currentFrame} / ~{estimatedFrames} 帧{speedSuffix}"));
                }
            }
        }
    }
}
