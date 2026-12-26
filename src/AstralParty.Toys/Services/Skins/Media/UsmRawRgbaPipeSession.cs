#nullable enable
using System.Buffers;
using System.Diagnostics;
using System.Globalization;
using System.IO;

namespace AstralParty.Toys.Services.Skins.Media;

/// <summary>
/// Parameters for streaming raw RGBA frames directly into FFmpeg to encode a dual-stream
/// transparent CRI USM (<c>@SFV</c> + full-range <c>@ALP</c>) video without intermediate APNG encoding.
/// </summary>
public sealed record UsmRawRgbaRequest(
    string OutputUsmPath,
    string? OutputPosterPngPath,
    string BaseName,
    int SourceWidth,
    int SourceHeight,
    UsmCropRect Crop,
    int OutputWidth,
    int OutputHeight,
    int TargetFps,
    int FrameCount,
    string QualityPreset,
    int PosterFrameIndex = 26);

/// <summary>
/// Manages a streaming FFmpeg subprocess that consumes raw RGBA frames over <c>pipe:0</c>
/// and encodes dual-stream <c>mpeg1video</c> (<c>@SFV</c> + full-range <c>yuvj420p</c> <c>@ALP</c>)
/// plus an optional preview poster PNG in a single FFmpeg pass, then muxes into a CRI USM file.
/// </summary>
public sealed class UsmRawRgbaPipeSession : IAsyncDisposable, IDisposable
{
    public const int MaxRawPipeFrames = 300;
    public const int MaxRawFrameBytes = 16 * 1024 * 1024;

    private readonly UsmRawRgbaRequest _request;
    private readonly string _stagingDir;
    private readonly string _m1vPath;
    private readonly string _alphaM1vPath;
    private readonly string? _posterStagingPath;
    private readonly int _codedW;
    private readonly int _codedH;
    private readonly int _dispW;
    private readonly int _dispH;
    private readonly int _fps;
    private readonly IProgress<UsmConvertProgress>? _progress;
    private readonly Process _process;
    private readonly Task<string> _stderrTask;
    private readonly Task _stdoutTask;
    private readonly CancellationTokenSource _lifetimeCts;
    private bool _stdinClosed;
    private bool _disposed;

    private UsmRawRgbaPipeSession(
        UsmRawRgbaRequest request,
        string stagingDir,
        string m1vPath,
        string alphaM1vPath,
        string? posterStagingPath,
        int codedW,
        int codedH,
        int dispW,
        int dispH,
        int fps,
        IProgress<UsmConvertProgress>? progress,
        Process process,
        CancellationTokenSource lifetimeCts)
    {
        _request = request;
        _stagingDir = stagingDir;
        _m1vPath = m1vPath;
        _alphaM1vPath = alphaM1vPath;
        _posterStagingPath = posterStagingPath;
        _codedW = codedW;
        _codedH = codedH;
        _dispW = dispW;
        _dispH = dispH;
        _fps = fps;
        _progress = progress;
        _process = process;
        _lifetimeCts = lifetimeCts;
        _stderrTask = process.StandardError.ReadToEndAsync();
        _stdoutTask = DrainStdoutAsync(process.StandardOutput);
    }

    /// <summary>Exact byte length expected for each raw RGBA frame (<c>width * height * 4</c>).</summary>
    public int FrameByteLength => checked(_request.SourceWidth * _request.SourceHeight * 4);

    /// <summary>Total frame count declared for this streaming session.</summary>
    public int ExpectedFrames => _request.FrameCount;

    /// <summary>Number of complete raw RGBA frames written to FFmpeg stdin so far.</summary>
    public int WrittenFrames { get; private set; }

    /// <summary>
    /// Validates request dimensions and builds the deterministic FFmpeg argument list for raw RGBA
    /// dual-stream transparent USM encoding (<c>@SFV</c> + full-range <c>yuvj420p</c> <c>@ALP</c>).
    /// </summary>
    internal static IReadOnlyList<string> BuildFfmpegArguments(
        UsmRawRgbaRequest req,
        string m1vPath,
        string alphaM1vPath,
        string? posterPngPath,
        out int codedW,
        out int codedH,
        out int dispW,
        out int dispH,
        out int fps)
    {
        if (req.SourceWidth < 32 || req.SourceWidth > 1920 || req.SourceHeight < 32 || req.SourceHeight > 1920)
            throw new ArgumentOutOfRangeException(nameof(req), "源帧分辨率超出允许范围（32..1920）。");
        if (req.FrameCount < 1 || req.FrameCount > MaxRawPipeFrames)
            throw new ArgumentOutOfRangeException(nameof(req), $"单次流式转码帧数必须在 1..{MaxRawPipeFrames} 之间。");

        long frameBytes = (long)req.SourceWidth * req.SourceHeight * 4;
        if (frameBytes <= 0 || frameBytes > MaxRawFrameBytes)
            throw new ArgumentOutOfRangeException(nameof(req), "单帧 RGBA 体积超出上限。");

        fps = req.TargetFps is 24 or 25 or 30 ? req.TargetFps : 30;
        dispW = Math.Clamp(req.OutputWidth, 32, 1920);
        dispH = Math.Clamp(req.OutputHeight, 32, 1920);
        codedW = UsmVideoConverter.Align16(dispW);
        codedH = UsmVideoConverter.Align16(dispH);

        int qscale = (req.QualityPreset ?? "standard").ToLowerInvariant() switch
        {
            "high" => 2,
            "compact" => 6,
            _ => 3
        };
        int gop = Math.Max(12, fps / 2);

        var baseFilters = new List<string>();
        if (req.Crop.Width > 0 && req.Crop.Height > 0)
            baseFilters.Add($"crop={req.Crop.Width}:{req.Crop.Height}:{req.Crop.X}:{req.Crop.Y}:exact=1");
        baseFilters.Add($"scale={dispW}:{dispH}:flags=lanczos");
        baseFilters.Add("setsar=1");
        baseFilters.Add("format=rgba");
        string baseChain = string.Join(",", baseFilters);

        bool needPad = codedW != dispW || codedH != dispH;
        bool wantPoster = !string.IsNullOrWhiteSpace(posterPngPath);
        int posterFrame = Math.Clamp(req.PosterFrameIndex, 0, Math.Max(0, req.FrameCount - 1));
        int posterW = Math.Min(dispW, 440);
        int posterH = Math.Max(1, (int)Math.Round(posterW * (double)dispH / dispW));

        string filterGraph;
        if (wantPoster)
        {
            if (needPad)
            {
                filterGraph =
                    $"[0:v]{baseChain},split=2[cropped_enc][cropped_p];" +
                    $"[cropped_enc]pad={codedW}:{codedH}:0:0:color=black@0,split=2[rgba_c][rgba_a];" +
                    "[rgba_c]format=yuv420p[vcolor];" +
                    "[rgba_a]alphaextract,scale=in_range=full:out_range=full,format=yuvj420p[valpha];" +
                    $"[cropped_p]select=eq(n\\,{posterFrame}),scale={posterW}:{posterH}:flags=lanczos[vposter]";
            }
            else
            {
                filterGraph =
                    $"[0:v]{baseChain},split=3[rgba_c][rgba_a][cropped_p];" +
                    "[rgba_c]format=yuv420p[vcolor];" +
                    "[rgba_a]alphaextract,scale=in_range=full:out_range=full,format=yuvj420p[valpha];" +
                    $"[cropped_p]select=eq(n\\,{posterFrame}),scale={posterW}:{posterH}:flags=lanczos[vposter]";
            }
        }
        else
        {
            string encChain = needPad
                ? $"{baseChain},pad={codedW}:{codedH}:0:0:color=black@0"
                : baseChain;
            filterGraph =
                $"[0:v]{encChain},split=2[rgba_c][rgba_a];" +
                "[rgba_c]format=yuv420p[vcolor];" +
                "[rgba_a]alphaextract,scale=in_range=full:out_range=full,format=yuvj420p[valpha]";
        }

        var args = new List<string>(48)
        {
            "-hide_banner",
            "-loglevel", "error",
            "-y",
            "-f", "rawvideo",
            "-pix_fmt", "rgba",
            "-s", $"{req.SourceWidth}x{req.SourceHeight}",
            "-r", fps.ToString(CultureInfo.InvariantCulture),
            "-i", "pipe:0",
            "-filter_complex", filterGraph,
            // Output 1: @SFV color stream (BT.601 TV range)
            "-map", "[vcolor]",
            "-an",
            "-c:v", "mpeg1video",
            "-pix_fmt", "yuv420p",
            "-bf", "0",
            "-g", gop.ToString(CultureInfo.InvariantCulture),
            "-q:v", qscale.ToString(CultureInfo.InvariantCulture),
            "-maxrate", "18M",
            "-bufsize", "6M",
            "-f", "mpeg1video",
            m1vPath,
            // Output 2: @ALP alpha mask stream (full range 0..255 yuvj420p, requires -strict -1 -color_range pc)
            "-map", "[valpha]",
            "-an",
            "-c:v", "mpeg1video",
            "-strict", "-1",
            "-color_range", "pc",
            "-pix_fmt", "yuvj420p",
            "-bf", "0",
            "-g", gop.ToString(CultureInfo.InvariantCulture),
            "-q:v", qscale.ToString(CultureInfo.InvariantCulture),
            "-maxrate", "12M",
            "-bufsize", "4M",
            "-f", "mpeg1video",
            "-progress", "pipe:1",
            alphaM1vPath
        };

        if (wantPoster)
        {
            args.Add("-map");
            args.Add("[vposter]");
            args.Add("-an");
            args.Add("-frames:v");
            args.Add("1");
            args.Add("-update");
            args.Add("1");
            args.Add(posterPngPath!);
        }

        return args;
    }

    /// <summary>
    /// Starts an FFmpeg raw RGBA pipe encoding session ready to receive frame buffers.
    /// </summary>
    public static UsmRawRgbaPipeSession Start(
        string ffmpegPath,
        UsmRawRgbaRequest req,
        IProgress<UsmConvertProgress>? progress = null,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(ffmpegPath))
            throw new ArgumentException("FFmpeg 路径为空。", nameof(ffmpegPath));

        var stagingDir = Path.Combine(Path.GetTempPath(), "ToysUsmRawPipe-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(stagingDir);

        var m1vPath = Path.Combine(stagingDir, "video.m1v");
        var alphaM1vPath = Path.Combine(stagingDir, "alpha.m1v");
        string? posterStagingPath = !string.IsNullOrWhiteSpace(req.OutputPosterPngPath)
            ? Path.Combine(stagingDir, "poster.png")
            : null;

        try
        {
            var args = BuildFfmpegArguments(
                req,
                m1vPath,
                alphaM1vPath,
                posterStagingPath,
                out int codedW,
                out int codedH,
                out int dispW,
                out int dispH,
                out int fps);

            progress?.Report(new UsmConvertProgress(
                "prepare", 1, 4, 4, 0, req.FrameCount, "",
                $"准备流式双流透明转码（{dispW}×{dispH}，{fps} fps，{req.FrameCount} 帧）…"));

            var psi = new ProcessStartInfo(ffmpegPath)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            foreach (var arg in args)
                psi.ArgumentList.Add(arg);

            var proc = Process.Start(psi) ?? throw new InvalidOperationException("无法启动 FFmpeg 流式编码进程。");
            var lifetimeCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            lifetimeCts.Token.Register(() =>
            {
                try { if (!proc.HasExited) proc.Kill(true); } catch { }
            });

            return new UsmRawRgbaPipeSession(
                req,
                stagingDir,
                m1vPath,
                alphaM1vPath,
                posterStagingPath,
                codedW,
                codedH,
                dispW,
                dispH,
                fps,
                progress,
                proc,
                lifetimeCts);
        }
        catch
        {
            try { if (Directory.Exists(stagingDir)) Directory.Delete(stagingDir, recursive: true); } catch { }
            throw;
        }
    }

    /// <summary>
    /// Streams one complete raw RGBA frame from <paramref name="sourceStream"/> into FFmpeg stdin.
    /// </summary>
    public async Task WriteFrameAsync(Stream sourceStream, int byteLength, CancellationToken ct = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        if (_stdinClosed)
            throw new InvalidOperationException("流式编码输入管道已关闭。");
        if (byteLength != FrameByteLength)
            throw new ArgumentException($"单帧字节数不匹配：期望 {FrameByteLength}，实际 {byteLength}。", nameof(byteLength));
        if (WrittenFrames >= _request.FrameCount)
            throw new InvalidOperationException($"写入帧数超出声明上限（{_request.FrameCount} 帧）。");
        if (_process.HasExited)
            throw new InvalidOperationException("FFmpeg 编码进程意外提前退出。");

        using var linked = CancellationTokenSource.CreateLinkedTokenSource(_lifetimeCts.Token, ct);
        var stdin = _process.StandardInput.BaseStream;
        byte[] buffer = ArrayPool<byte>.Shared.Rent(64 * 1024);
        try
        {
            int remaining = byteLength;
            while (remaining > 0)
            {
                int toRead = Math.Min(buffer.Length, remaining);
                int read = await sourceStream.ReadAsync(buffer.AsMemory(0, toRead), linked.Token);
                if (read <= 0)
                    throw new EndOfStreamException("读取共享内存帧数据时意外提前结束。");
                await stdin.WriteAsync(buffer.AsMemory(0, read), linked.Token);
                remaining -= read;
            }
            await stdin.FlushAsync(linked.Token);
        }
        finally
        {
            ArrayPool<byte>.Shared.Return(buffer);
        }

        WrittenFrames += 1;
        int pct = Math.Clamp(6 + (int)Math.Round(WrittenFrames * 62.0 / Math.Max(1, _request.FrameCount)), 6, 68);
        _progress?.Report(new UsmConvertProgress(
            "encode",
            2,
            4,
            pct,
            WrittenFrames,
            _request.FrameCount,
            "",
            $"FFmpeg 实时编码透明帧 {WrittenFrames} / {_request.FrameCount}…"));
    }

    /// <summary>
    /// Streams one complete raw RGBA frame from an in-memory buffer into FFmpeg stdin.
    /// </summary>
    public async Task WriteFrameAsync(ReadOnlyMemory<byte> frameBytes, CancellationToken ct = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        if (_stdinClosed)
            throw new InvalidOperationException("流式编码输入管道已关闭。");
        if (frameBytes.Length != FrameByteLength)
            throw new ArgumentException($"单帧字节数不匹配：期望 {FrameByteLength}，实际 {frameBytes.Length}。", nameof(frameBytes));
        if (WrittenFrames >= _request.FrameCount)
            throw new InvalidOperationException($"写入帧数超出声明上限（{_request.FrameCount} 帧）。");
        if (_process.HasExited)
            throw new InvalidOperationException("FFmpeg 编码进程意外提前退出。");

        using var linked = CancellationTokenSource.CreateLinkedTokenSource(_lifetimeCts.Token, ct);
        await _process.StandardInput.BaseStream.WriteAsync(frameBytes, linked.Token);
        await _process.StandardInput.BaseStream.FlushAsync(linked.Token);

        WrittenFrames += 1;
        int pct = Math.Clamp(6 + (int)Math.Round(WrittenFrames * 62.0 / Math.Max(1, _request.FrameCount)), 6, 68);
        _progress?.Report(new UsmConvertProgress(
            "encode",
            2,
            4,
            pct,
            WrittenFrames,
            _request.FrameCount,
            "",
            $"FFmpeg 实时编码透明帧 {WrittenFrames} / {_request.FrameCount}…"));
    }

    /// <summary>
    /// Closes FFmpeg stdin, awaits completion of dual-stream encoding, muxes the final <c>.usm</c>,
    /// validates the container, and persists the optional poster PNG.
    /// </summary>
    public async Task<UsmConvertResult> FinishAsync(CancellationToken ct = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        if (WrittenFrames <= 0)
            throw new InvalidOperationException("尚未写入任何动画帧，无法封装 .usm。");

        using var linked = CancellationTokenSource.CreateLinkedTokenSource(_lifetimeCts.Token, ct);

        if (!_stdinClosed)
        {
            _stdinClosed = true;
            try
            {
                await _process.StandardInput.BaseStream.FlushAsync(linked.Token);
            }
            catch { }
            try
            {
                _process.StandardInput.Close();
            }
            catch { }
        }

        _progress?.Report(new UsmConvertProgress(
            "encode", 2, 4, 70, WrittenFrames, _request.FrameCount, "",
            "等待 FFmpeg 刷出末尾帧…"));

        await _process.WaitForExitAsync(linked.Token);
        await _stdoutTask;
        var err = await _stderrTask;
        linked.Token.ThrowIfCancellationRequested();

        if (_process.ExitCode != 0 || !File.Exists(_m1vPath) || !File.Exists(_alphaM1vPath))
            throw new InvalidOperationException("FFmpeg 流式转码失败：" + err[..Math.Min(err.Length, 1500)]);

        _progress?.Report(new UsmConvertProgress(
            "mux", 3, 4, 74, 0, WrittenFrames, "",
            "正在封装双流透明 CRI USM 容器…"));

        var muxOpts = new CriUsmMuxOptions(
            BaseName: _request.BaseName,
            CodedWidth: _codedW,
            CodedHeight: _codedH,
            DisplayWidth: _dispW,
            DisplayHeight: _dispH,
            FrameRateNum: _fps * 1000,
            FrameRateDen: 1000,
            MpegCodec: 1,
            MpegDcPrec: 0);

        var outDir = Path.GetDirectoryName(Path.GetFullPath(_request.OutputUsmPath));
        if (!string.IsNullOrEmpty(outDir))
            Directory.CreateDirectory(outDir);

        var muxResult = await Task.Run(() => CriUsmMuxer.MuxMpeg1WithAlpha(
            _m1vPath,
            _alphaM1vPath,
            _request.OutputUsmPath,
            muxOpts,
            (done, total) =>
            {
                int pct = 74 + (int)Math.Round(done * 18.0 / Math.Max(1, total));
                _progress?.Report(new UsmConvertProgress(
                    "mux", 3, 4, Math.Clamp(pct, 74, 92), done, total, "",
                    $"正在封装透明 USM 数据块（{done} / {total} 帧）…"));
            },
            linked.Token), linked.Token);

        _progress?.Report(new UsmConvertProgress(
            "finalize", 4, 4, 94, muxResult.FrameCount, muxResult.FrameCount, "",
            "正在校验 .usm 并保存预览缩略图…"));

        if (!CriUsmMuxer.IsValidUsmFile(_request.OutputUsmPath, out var validErr))
            throw new InvalidOperationException(validErr ?? "生成的 .usm 文件校验失败。");

        string? savedPoster = null;
        if (!string.IsNullOrWhiteSpace(_request.OutputPosterPngPath)
            && !string.IsNullOrWhiteSpace(_posterStagingPath)
            && File.Exists(_posterStagingPath))
        {
            try
            {
                var posterTargetDir = Path.GetDirectoryName(Path.GetFullPath(_request.OutputPosterPngPath));
                if (!string.IsNullOrEmpty(posterTargetDir))
                    Directory.CreateDirectory(posterTargetDir);
                File.Copy(_posterStagingPath, _request.OutputPosterPngPath, overwrite: true);
                savedPoster = _request.OutputPosterPngPath;
            }
            catch
            {
                // 预览图复制失败不影响主 .usm 产物
            }
        }

        _progress?.Report(new UsmConvertProgress(
            "done", 4, 4, 100, muxResult.FrameCount, muxResult.FrameCount, "",
            "转换完成，已写入目标位置。"));

        return new UsmConvertResult(
            _request.OutputUsmPath,
            savedPoster,
            _codedW,
            _codedH,
            _dispW,
            _dispH,
            muxResult.FrameCount,
            muxResult.TotalBytes,
            muxResult.HasAlpha);
    }

    public ValueTask DisposeAsync()
    {
        Dispose();
        return ValueTask.CompletedTask;
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        try { _lifetimeCts.Cancel(); } catch { }
        try
        {
            if (!_process.HasExited)
                _process.Kill(true);
        }
        catch { }
        try { _process.Dispose(); } catch { }
        try { _lifetimeCts.Dispose(); } catch { }
        try
        {
            if (Directory.Exists(_stagingDir))
                Directory.Delete(_stagingDir, recursive: true);
        }
        catch { }
    }

    private static async Task DrainStdoutAsync(StreamReader reader)
    {
        try
        {
            while (await reader.ReadLineAsync() is not null)
            {
                // 持续排空 -progress pipe:1，避免子进程缓冲区阻塞
            }
        }
        catch
        {
            // 进程被取消或关闭时安全结束
        }
    }
}
