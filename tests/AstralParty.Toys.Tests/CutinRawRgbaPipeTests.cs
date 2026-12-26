#nullable enable
using System.IO;
using AstralParty.Toys.Services.Skins.Media;
using Xunit;

namespace AstralParty.Toys.Tests;

/// <summary>
/// Verifies the streaming raw RGBA → dual-stream transparent CRI USM (<c>@SFV</c> + full-range <c>@ALP</c>)
/// FFmpeg argument builder, SharedBuffer bounds checks, and end-to-end raw RGBA pipe encoding when FFmpeg is available.
/// </summary>
public sealed class CutinRawRgbaPipeTests : IDisposable
{
    private readonly string _tempDir;

    public CutinRawRgbaPipeTests()
    {
        _tempDir = Path.Combine(Path.GetTempPath(), "ToysRawPipeTests-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(_tempDir);
    }

    public void Dispose()
    {
        try { if (Directory.Exists(_tempDir)) Directory.Delete(_tempDir, recursive: true); } catch { }
    }

    [Fact]
    public void BuildFfmpegArguments_PreservesFullRangeAlphaAndExactDimensions()
    {
        var req = new UsmRawRgbaRequest(
            OutputUsmPath: Path.Combine(_tempDir, "out.usm"),
            OutputPosterPngPath: Path.Combine(_tempDir, "poster.png"),
            BaseName: "VSkill_Test",
            SourceWidth: 1504,
            SourceHeight: 1080,
            Crop: new UsmCropRect(0, 0, 1500, 1080),
            OutputWidth: 1500,
            OutputHeight: 1080,
            TargetFps: 30,
            FrameCount: 40,
            QualityPreset: "high",
            PosterFrameIndex: 26);

        var args = UsmRawRgbaPipeSession.BuildFfmpegArguments(
            req,
            Path.Combine(_tempDir, "video.m1v"),
            Path.Combine(_tempDir, "alpha.m1v"),
            Path.Combine(_tempDir, "poster.png"),
            out int codedW,
            out int codedH,
            out int dispW,
            out int dispH,
            out int fps);

        Assert.Equal(1504, codedW);
        Assert.Equal(1088, codedH);
        Assert.Equal(1500, dispW);
        Assert.Equal(1080, dispH);
        Assert.Equal(30, fps);

        string joined = string.Join(" ", args);
        Assert.Contains("-f rawvideo -pix_fmt rgba -s 1504x1080 -r 30 -i pipe:0", joined);
        Assert.Contains("alphaextract,scale=in_range=full:out_range=full,format=yuvj420p[valpha]", joined);
        Assert.Contains("-strict -1 -color_range pc -pix_fmt yuvj420p", joined);
        Assert.Contains("select=eq(n\\,26)", joined);
        Assert.Contains("pad=1504:1088:0:0:color=black@0", joined);
        Assert.Contains("-q:v 2", joined);
    }

    [Theory]
    [InlineData(0, false)]
    [InlineData(-1, false)]
    [InlineData(1, true)]
    [InlineData(6_497_280, true)]
    [InlineData(HybridWindow.MaxCutinExportBytes, true)]
    [InlineData(HybridWindow.MaxCutinExportBytes + 1L, false)]
    public void IsValidCutinSharedBufferLength_EnforcesSizeBounds(long byteLength, bool expected)
    {
        Assert.Equal(expected, HybridWindow.IsValidCutinSharedBufferLength(byteLength));
    }

    [Fact]
    public void BuildFfmpegArguments_RejectsInvalidDimensionsAndFrameCounts()
    {
        var badWidth = new UsmRawRgbaRequest(
            Path.Combine(_tempDir, "o.usm"), null, "k",
            SourceWidth: 16, SourceHeight: 1080,
            new UsmCropRect(0, 0, 16, 1080), 16, 1080, 30, 40, "standard");

        Assert.Throws<ArgumentOutOfRangeException>(() =>
            UsmRawRgbaPipeSession.BuildFfmpegArguments(badWidth, "v.m1v", "a.m1v", null, out _, out _, out _, out _, out _));

        var badFrames = badWidth with { SourceWidth = 64, SourceHeight = 64, FrameCount = 0 };
        Assert.Throws<ArgumentOutOfRangeException>(() =>
            UsmRawRgbaPipeSession.BuildFfmpegArguments(badFrames, "v.m1v", "a.m1v", null, out _, out _, out _, out _, out _));
    }

    [Fact]
    public async Task RawRgbaPipeSession_ProducesValidDualStreamUsmAndPoster_WhenFfmpegIsAvailable()
    {
        var (ffmpegPath, _) = MediaToolsService.ResolveFfmpeg();
        if (string.IsNullOrWhiteSpace(ffmpegPath))
            return;

        const int width = 64;
        const int height = 64;
        const int frames = 4;
        var outUsm = Path.Combine(_tempDir, "piped.usm");
        var outPoster = Path.Combine(_tempDir, "poster.png");

        var req = new UsmRawRgbaRequest(
            OutputUsmPath: outUsm,
            OutputPosterPngPath: outPoster,
            BaseName: "VSkill_PipeTest",
            SourceWidth: width,
            SourceHeight: height,
            Crop: new UsmCropRect(0, 0, width, height),
            OutputWidth: width,
            OutputHeight: height,
            TargetFps: 30,
            FrameCount: frames,
            QualityPreset: "standard",
            PosterFrameIndex: 2);

        await using var session = UsmRawRgbaPipeSession.Start(ffmpegPath, req);
        var rgba = new byte[session.FrameByteLength];
        for (int f = 0; f < frames; f++)
        {
            for (int i = 0; i < rgba.Length; i += 4)
            {
                rgba[i] = (byte)(60 + f * 40);
                rgba[i + 1] = 120;
                rgba[i + 2] = 220;
                rgba[i + 3] = (i / 4) % width < width / 2 ? (byte)255 : (byte)0;
            }
            using var ms = new MemoryStream(rgba, writable: false);
            await session.WriteFrameAsync(ms, rgba.Length);
        }

        var result = await session.FinishAsync();
        Assert.True(result.HasAlpha);
        Assert.Equal(frames, result.FrameCount);
        Assert.True(File.Exists(outUsm));
        Assert.True(CriUsmMuxer.IsValidUsmFile(outUsm, out var err), err);
        Assert.NotNull(result.PosterPngPath);
        Assert.True(File.Exists(outPoster));
        Assert.True(new FileInfo(outPoster).Length > 0);
    }
}
