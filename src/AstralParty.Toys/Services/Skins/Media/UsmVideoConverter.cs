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
    string QualityPreset);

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
    long FileSizeBytes);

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

        try
        {
            // 阶段 1：准备参数
            progress?.Report(new UsmConvertProgress(
                "prepare", 1, 4, 4, 0, estimatedFrames, "",
                $"准备转码（{dispW}×{dispH}，{fps} fps，约 {durationSec:0.0} 秒）…"));

            // 滤镜链：裁剪 -> 高质量缩放 -> 16 像素边界对齐（右上不变、右/下补黑并由 disp_width/disp_height 裁回显示区）
            var vfParts = new List<string>();
            if (req.Crop.Width > 0 && req.Crop.Height > 0)
                vfParts.Add($"crop={req.Crop.Width}:{req.Crop.Height}:{req.Crop.X}:{req.Crop.Y}:exact=1");
            vfParts.Add($"scale={dispW}:{dispH}:flags=lanczos");
            if (codedW != dispW || codedH != dispH)
                vfParts.Add($"pad={codedW}:{codedH}:0:0:black");
            vfParts.Add($"fps={fps}");
            vfParts.Add("setsar=1");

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
            if (startSec > 0.005)
            {
                psi.ArgumentList.Add("-ss");
                psi.ArgumentList.Add(startSec.ToString("0.###", CultureInfo.InvariantCulture));
            }
            psi.ArgumentList.Add("-i");
            psi.ArgumentList.Add(Path.GetFullPath(req.SourcePath));
            psi.ArgumentList.Add("-t");
            psi.ArgumentList.Add(durationSec.ToString("0.###", CultureInfo.InvariantCulture));
            psi.ArgumentList.Add("-map");
            psi.ArgumentList.Add("0:v:0");
            psi.ArgumentList.Add("-an");
            psi.ArgumentList.Add("-vf");
            psi.ArgumentList.Add(string.Join(",", vfParts));
            psi.ArgumentList.Add("-c:v");
            psi.ArgumentList.Add("mpeg1video");
            psi.ArgumentList.Add("-pix_fmt");
            psi.ArgumentList.Add("yuv420p");
            psi.ArgumentList.Add("-bf");
            psi.ArgumentList.Add("0");
            psi.ArgumentList.Add("-g");
            psi.ArgumentList.Add(Math.Max(12, fps).ToString(CultureInfo.InvariantCulture));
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

            // 阶段 2：FFmpeg 编码（占总进度 5% -> 72%）
            progress?.Report(new UsmConvertProgress(
                "encode", 2, 4, 6, 0, estimatedFrames, "",
                "FFmpeg 正在裁剪并编码视频流…"));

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
                if (proc.ExitCode != 0 || !File.Exists(m1vPath))
                    throw new InvalidOperationException("FFmpeg 转码失败：" + err[..Math.Min(err.Length, 1500)]);
            }

            // 阶段 3：CRI USM 封装（占总进度 72% -> 92%）
            progress?.Report(new UsmConvertProgress(
                "mux", 3, 4, 74, 0, estimatedFrames, "",
                "正在封装 CRI USM 视频容器…"));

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

            var muxResult = await Task.Run(() => CriUsmMuxer.MuxMpeg1ElementaryStream(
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
                    await ExtractPosterPngAsync(
                        ffmpegPath,
                        req.SourcePath,
                        req.OutputPosterPngPath,
                        seekSeconds: startSec,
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
                muxResult.TotalBytes);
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
