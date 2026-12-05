#nullable enable
using System.Buffers.Binary;
using System.IO;
using System.Text;
using AstralParty.Toys.Services.Modding;
using AstralParty.Toys.Services.Skins;
using AstralParty.Toys.Services.Skins.ContentPatcher;
using AstralParty.Toys.Services.Skins.Media;
using Xunit;

namespace AstralParty.Toys.Tests;

public sealed class CriUsmMuxerTests : IDisposable
{
    private readonly string _tempDir;

    public CriUsmMuxerTests()
    {
        _tempDir = Path.Combine(Path.GetTempPath(), "ToysUsmTests-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(_tempDir);
    }

    public void Dispose()
    {
        try { if (Directory.Exists(_tempDir)) Directory.Delete(_tempDir, recursive: true); } catch { }
    }

    private static byte[] BuildSyntheticMpeg1Stream()
    {
        using var ms = new MemoryStream();
        // Frame 0: Sequence header (0xB3) + GOP (0xB8) + I-frame (0x00, pct=1 -> byte[5] bit5..3 = 001 -> 0x08)
        ms.Write([0x00, 0x00, 0x01, 0xB3, 0x1A, 0x01, 0x90, 0x15, 0xFF, 0xFF, 0xE0, 0x00]);
        ms.Write([0x00, 0x00, 0x01, 0xB8, 0x00, 0x08, 0x00, 0x00]);
        ms.Write([0x00, 0x00, 0x01, 0x00, 0x00, 0x0F, 0xFF, 0xF8, 0xAA, 0xBB, 0xCC, 0xDD]);
        // Frame 1: P-frame (0x00, pct=2 -> 0x10)
        ms.Write([0x00, 0x00, 0x01, 0x00, 0x00, 0x57, 0xFF, 0xF8, 0x11, 0x22, 0x33, 0x44]);
        // Frame 2: I-frame with sequence header
        ms.Write([0x00, 0x00, 0x01, 0xB3, 0x1A, 0x01, 0x90, 0x15, 0xFF, 0xFF, 0xE0, 0x00]);
        ms.Write([0x00, 0x00, 0x01, 0x00, 0x00, 0x0F, 0xFF, 0xF8, 0x55, 0x66, 0x77, 0x88]);
        // Sequence end code (0xB7)
        ms.Write([0x00, 0x00, 0x01, 0xB7]);
        return ms.ToArray();
    }

    [Fact]
    public void SplitMpeg1Frames_SplitsKeyFramesAndInterFrames()
    {
        var raw = BuildSyntheticMpeg1Stream();
        var frames = CriUsmMuxer.SplitMpeg1Frames(raw);

        Assert.Equal(3, frames.Count);
        Assert.True(frames[0].IsKeyFrame);
        Assert.False(frames[1].IsKeyFrame);
        Assert.True(frames[2].IsKeyFrame);
        Assert.Equal(raw.Length, frames.Sum(f => f.Length));
    }

    [Fact]
    public void MuxMpeg1ElementaryStream_ProducesValidAlignedCriUsm()
    {
        var m1vPath = Path.Combine(_tempDir, "sample.m1v");
        var usmPath = Path.Combine(_tempDir, "VCard_10001.usm");
        File.WriteAllBytes(m1vPath, BuildSyntheticMpeg1Stream());

        var opts = new CriUsmMuxOptions(
            BaseName: "VCard_10001",
            CodedWidth: 416,
            CodedHeight: 400,
            DisplayWidth: 404,
            DisplayHeight: 400,
            FrameRateNum: 30000,
            FrameRateDen: 1000);

        int lastReported = 0;
        var res = CriUsmMuxer.MuxMpeg1ElementaryStream(m1vPath, usmPath, opts, (done, _) => lastReported = done);

        Assert.Equal(3, res.FrameCount);
        Assert.Equal(2, res.KeyFrameCount);
        Assert.Equal(3, lastReported);
        Assert.True(CriUsmMuxer.IsValidUsmFile(usmPath, out var err), err);

        byte[] bytes = File.ReadAllBytes(usmPath);
        Assert.Equal(res.TotalBytes, bytes.Length);
        Assert.Equal("CRID", Encoding.ASCII.GetString(bytes, 0, 4));

        // 校验全部 chunk 链均 32 字节对齐并完整走到文件末尾
        int pos = 0;
        int sfvDataCount = 0;
        bool sawHeaderEnd = false;
        bool sawMetaEnd = false;
        bool sawContentsEnd = false;

        while (pos < bytes.Length)
        {
            Assert.True(pos % 32 == 0, $"Chunk at offset {pos} is not 32-byte aligned");
            string tag = Encoding.ASCII.GetString(bytes, pos, 4);
            uint chunkSize = BinaryPrimitives.ReadUInt32BigEndian(bytes.AsSpan(pos + 4, 4));
            byte dataOffset = bytes[pos + 9];
            ushort pad = BinaryPrimitives.ReadUInt16BigEndian(bytes.AsSpan(pos + 10, 2));
            byte dtype = bytes[pos + 15];

            Assert.Equal(0x18, dataOffset);
            int payloadLen = (int)chunkSize - dataOffset - pad;
            var payload = bytes.AsSpan(pos + 8 + dataOffset, payloadLen);

            if (tag == "@SFV" && dtype == 0) sfvDataCount++;
            if (tag == "@SFV" && dtype == 2)
            {
                string marker = Encoding.ASCII.GetString(payload).TrimEnd('\0');
                if (marker.StartsWith("#HEADER END", StringComparison.Ordinal)) sawHeaderEnd = true;
                if (marker.StartsWith("#METADATA END", StringComparison.Ordinal)) sawMetaEnd = true;
                if (marker.StartsWith("#CONTENTS END", StringComparison.Ordinal)) sawContentsEnd = true;
            }

            pos += 8 + (int)chunkSize;
        }

        Assert.Equal(bytes.Length, pos);
        Assert.Equal(3, sfvDataCount);
        Assert.True(sawHeaderEnd);
        Assert.True(sawMetaEnd);
        Assert.True(sawContentsEnd);
    }

    [Fact]
    public void IsValidUsmFile_RejectsNonCridData()
    {
        var bad = Path.Combine(_tempDir, "bad.usm");
        File.WriteAllBytes(bad, new byte[128]);
        Assert.False(CriUsmMuxer.IsValidUsmFile(bad, out var err));
        Assert.Contains("CRID", err);
    }

    [Fact]
    public void ContentPack_VideoAndCustomKeyRules_RoundTripCleanly()
    {
        var gameDir = Path.Combine(_tempDir, "Game");
        Directory.CreateDirectory(Path.Combine(gameDir, ModManager.LoaderFolderName, "mods", "ContentPatcherMod"));

        var m1vPath = Path.Combine(_tempDir, "clip.m1v");
        var usmPath = Path.Combine(_tempDir, "clip.usm");
        var posterPath = Path.Combine(_tempDir, "clip.png");
        File.WriteAllBytes(m1vPath, BuildSyntheticMpeg1Stream());
        CriUsmMuxer.MuxMpeg1ElementaryStream(
            m1vPath,
            usmPath,
            new CriUsmMuxOptions("clip", 416, 400, 404, 400, 30000));
        File.WriteAllBytes(posterPath, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);

        var mgr = new ContentPackManager(
            _tempDir,
            new SkinManager(),
            new CharacterSkinManager(),
            new AudioSkinSchemeManager());

        mgr.CreatePack(gameDir, "Test.VideoPack", "视频测试包", "Tester", "1.0.0", "desc");

        // 1) 动态卡面普通 <-> 全图切换
        mgr.SetCardVideoFile(gameDir, "Test.VideoPack", 10001, usmPath, fullCard: false, posterPngPath: posterPath);
        mgr.UpdateCardVideoMode(gameDir, "Test.VideoPack", 10001, fullCard: true);

        // 2) 游戏视频 Video:<Key>
        mgr.SetVideoFile(gameDir, "Test.VideoPack", "VSkill_Hero124_03", usmPath, posterPath);
        var videos = mgr.GetVideosWorkspace(gameDir, "Test.VideoPack");
        var hitVideo = Assert.Single(videos, v => v.VideoKey == "VSkill_Hero124_03");
        Assert.True(hitVideo.IsCustomized);
        Assert.False(string.IsNullOrEmpty(hitVideo.PosterUrl));

        // 3) 自定义 Key 规则（贴图 + 静音音频 + 启停 + 删除）
        mgr.UpsertCustomKeyRule(gameDir, "Test.VideoPack", "Texture", "UT_Custom_Banner", posterPath, logName: "横幅");
        mgr.UpsertCustomKeyRule(gameDir, "Test.VideoPack", "Audio", "bgm_lobby", null, channel: "Bgm", muteOnly: true);

        var rules = mgr.GetCustomRulesWorkspace(gameDir, "Test.VideoPack");
        Assert.Contains(rules, r => r.Target == "CardVideoFull:10001" && r.FullCard);
        Assert.Contains(rules, r => r.Target == "Video:VSkill_Hero124_03" && r.MediaKind == "video");
        Assert.Contains(rules, r => r.Target == "Texture:UT_Custom_Banner" && r.MediaKind == "image");
        Assert.Contains(rules, r => r.Target == "Audio:bgm_lobby" && r.MediaKind == "audio");

        mgr.ToggleCustomRuleEnabled(gameDir, "Test.VideoPack", "Texture:UT_Custom_Banner", enabled: false);
        Assert.Contains(mgr.GetCustomRulesWorkspace(gameDir, "Test.VideoPack"),
            r => r.Target == "Texture:UT_Custom_Banner" && !r.Enabled);

        mgr.RemoveCustomRule(gameDir, "Test.VideoPack", "Texture:UT_Custom_Banner");
        Assert.DoesNotContain(mgr.GetCustomRulesWorkspace(gameDir, "Test.VideoPack"),
            r => r.Target == "Texture:UT_Custom_Banner");

        mgr.RemoveVideoRule(gameDir, "Test.VideoPack", "VSkill_Hero124_03");
        var videosAfter = mgr.GetVideosWorkspace(gameDir, "Test.VideoPack");
        Assert.False(videosAfter.Single(v => v.VideoKey == "VSkill_Hero124_03").IsCustomized);
    }

    [Fact]
    public async Task ConvertToUsmAsync_WithLocalFfmpeg_ProducesDemuxableUsmAndPoster()
    {
        var ffmpeg = MediaToolsService.FindFfmpeg();
        if (string.IsNullOrWhiteSpace(ffmpeg)) return; // 无本地 ffmpeg 的 CI 跳过

        var srcMp4 = Path.Combine(_tempDir, "input.mp4");
        var outUsm = Path.Combine(_tempDir, "VCard_99999.usm");
        var outPoster = Path.Combine(_tempDir, "VCard_99999.poster.png");

        // 用 FFmpeg 生成 1 秒 640x480 测试源视频
        var genPsi = new System.Diagnostics.ProcessStartInfo(ffmpeg)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardError = true
        };
        foreach (var arg in new[] { "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=1:size=640x480:rate=30", "-pix_fmt", "yuv420p", srcMp4 })
            genPsi.ArgumentList.Add(arg);
        using (var p = System.Diagnostics.Process.Start(genPsi)!)
        {
            await p.WaitForExitAsync();
            Assert.Equal(0, p.ExitCode);
        }

        var stages = new List<string>();
        var progress = new Progress<UsmConvertProgress>(p => stages.Add(p.Stage));

        var result = await UsmVideoConverter.ConvertToUsmAsync(
            ffmpeg,
            new UsmConvertRequest(
                SourcePath: srcMp4,
                OutputUsmPath: outUsm,
                OutputPosterPngPath: outPoster,
                BaseName: "VCard_99999",
                Crop: new UsmCropRect(100, 40, 404, 400),
                OutputWidth: 404,
                OutputHeight: 400,
                StartSec: 0,
                EndSec: 1.0,
                TargetFps: 30,
                QualityPreset: "standard"),
            progress);

        Assert.True(File.Exists(outUsm));
        Assert.True(File.Exists(outPoster));
        Assert.Equal(416, result.CodedWidth);
        Assert.Equal(400, result.CodedHeight);
        Assert.Equal(404, result.DisplayWidth);
        Assert.Equal(400, result.DisplayHeight);
        Assert.InRange(result.FrameCount, 25, 32);

        // 用 FFmpeg 原生 usm 解封装器回读并完整解码全部帧，验证容器与流均有效
        var verifyPsi = new System.Diagnostics.ProcessStartInfo(ffmpeg)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardError = true
        };
        foreach (var arg in new[] { "-hide_banner", "-v", "error", "-i", outUsm, "-f", "null", "-" })
            verifyPsi.ArgumentList.Add(arg);
        using (var vp = System.Diagnostics.Process.Start(verifyPsi)!)
        {
            var err = await vp.StandardError.ReadToEndAsync();
            await vp.WaitForExitAsync();
            Assert.True(vp.ExitCode == 0, "FFmpeg failed to demux/decode generated .usm: " + err);
        }
    }
}
