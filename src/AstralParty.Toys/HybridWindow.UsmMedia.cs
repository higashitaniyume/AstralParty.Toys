#nullable enable
using System.IO;
using System.Text.Json;
using AstralParty.Toys.Services.Skins.Media;
using Microsoft.Win32;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private sealed record PendingUsmMedia(
        string Token,
        string TargetKind, // "card_video" | "video" | "character_video" | "custom_video"
        string GameDirectory,
        string PackId,
        int CardId,
        string VideoKey,
        string CustomTargetType,
        string CustomLogName,
        string SourcePath,
        string PreviewPath,
        bool IsPreviewTemp,
        bool IsDirectUsm,
        MediaProbeInfo? Probe,
        int HeroId = 0,
        int SkinItemId = 0,
        bool DefaultPreserveAlpha = false);

    private PendingUsmMedia? _pendingUsmMedia;
    private CancellationTokenSource? _usmConvertCts;
    private CancellationTokenSource? _usmPrepareCts;

    internal string? TryResolvePendingMediaPreviewPath(string token)
    {
        var cur = _pendingUsmMedia;
        if (cur == null || !string.Equals(cur.Token, token, StringComparison.Ordinal))
            return null;
        return cur.PreviewPath;
    }

    private void ClearPendingUsmMedia()
    {
        var prev = _pendingUsmMedia;
        _pendingUsmMedia = null;
        if (prev != null && prev.IsPreviewTemp && !string.IsNullOrWhiteSpace(prev.PreviewPath))
        {
            try { if (File.Exists(prev.PreviewPath)) File.Delete(prev.PreviewPath); } catch { }
        }
    }

    private async Task<bool> HandleUsmMediaMessageAsync(string? type, JsonElement root)
    {
        if (string.IsNullOrEmpty(type) || !type.StartsWith("usm", StringComparison.Ordinal))
            return false;

        try
        {
            switch (type)
            {
                case "usmConvertStart":
                {
                    await HandleUsmConvertStartAsync(root);
                    return true;
                }
                case "usmDirectCommit":
                {
                    HandleUsmDirectCommit(root);
                    return true;
                }
                case "usmConvertCancel":
                {
                    try { _usmConvertCts?.Cancel(); } catch { }
                    try { _usmPrepareCts?.Cancel(); } catch { }
                    return true;
                }
                case "usmCropCancel":
                {
                    try { _usmPrepareCts?.Cancel(); } catch { }
                    if (_usmConvertCts == null) ClearPendingUsmMedia();
                    return true;
                }
            }
        }
        catch (Exception ex)
        {
            _skinsLogger.LogError(ex, "USM 媒体处理失败 ({Type}): {Message}", type, ex.Message);
            Post(new { type = "toast", message = ex.Message });
            return true;
        }

        return false;
    }

    private async Task StartUsmMediaPickFlowAsync(
        string targetKind,
        string gameDirectory,
        string packId,
        int cardId,
        string videoKey,
        string customTargetType,
        string customLogName,
        string targetLabel,
        int suggestedWidth,
        int suggestedHeight,
        bool defaultFullCard,
        int heroId = 0,
        int skinItemId = 0,
        bool defaultPreserveAlpha = false)
    {
        if (_usmConvertCts != null || _usmPrepareCts != null)
        {
            Post(new { type = "toast", message = "当前已有视频正在处理，请等待完成或先取消。" });
            return;
        }

        var dialog = new OpenFileDialog
        {
            Title = $"选择视频、GIF / APNG 或已有 .usm ({targetLabel})",
            Filter = "视频 / 动图 / CRI USM|*.mp4;*.webm;*.mov;*.mkv;*.avi;*.m4v;*.gif;*.webp;*.png;*.apng;*.usm|视频与透明动图|*.mp4;*.webm;*.mov;*.mkv;*.avi;*.m4v;*.gif;*.webp;*.png;*.apng|CRI USM 视频 (*.usm)|*.usm|所有文件 (*.*)|*.*",
            CheckFileExists = true
        };
        if (dialog.ShowDialog(this) != true) return;

        string sourcePath = dialog.FileName;
        string ext = Path.GetExtension(sourcePath).ToLowerInvariant();

        // 1) 直接选择了 .usm 文件
        if (ext == ".usm")
        {
            if (!CriUsmMuxer.IsValidUsmFile(sourcePath, out var err))
                throw new InvalidOperationException(err ?? "所选 .usm 文件无效。");

            if (targetKind == "card_video")
            {
                // 动态卡面让用户在弹窗里快速确认「普通卡面 / 全图卡面」
                ClearPendingUsmMedia();
                var token = Guid.NewGuid().ToString("N");
                _pendingUsmMedia = new PendingUsmMedia(
                    token, targetKind, gameDirectory, packId, cardId, videoKey,
                    customTargetType, customLogName, sourcePath, "", false, IsDirectUsm: true, Probe: null);

                Post(new
                {
                    type = "usmCropOpen",
                    payload = new
                    {
                        token,
                        targetKind,
                        targetLabel,
                        packId,
                        cardId,
                        videoKey,
                        customTargetType,
                        fileName = Path.GetFileName(sourcePath),
                        fileSizeBytes = new FileInfo(sourcePath).Length,
                        isDirectUsm = true,
                        defaultFullCard,
                        suggestedWidth,
                        suggestedHeight
                    }
                });
                return;
            }

            if (targetKind is "video" or "character_video")
            {
                _contentPacks.SetVideoFile(gameDirectory, packId, videoKey, sourcePath);
                PushCpVideosAndOverview(gameDirectory, packId);
                if (heroId > 0) PushCpCharacterAndOverview(gameDirectory, packId, heroId, skinItemId);
                Post(new { type = "toast", message = $"已导入视频 Video:{videoKey}。" });
                return;
            }

            // custom_video
            _contentPacks.UpsertCustomKeyRule(
                gameDirectory, packId, customTargetType, videoKey, sourcePath,
                logName: customLogName,
                fullCard: customTargetType.Equals("CardVideoFull", StringComparison.OrdinalIgnoreCase));
            PushCpCustomRulesAndOverview(gameDirectory, packId);
            Post(new { type = "toast", message = $"已写入自定义规则 {customTargetType}:{videoKey}。" });
            return;
        }

        // 2) 选择了视频或 GIF：先检查 FFmpeg 是否可用
        if (!MediaProbeService.IsSupportedSourceMedia(sourcePath))
            throw new InvalidOperationException("暂不支持该文件格式，请选择 MP4 / WebM / MOV / MKV / AVI / GIF 或 .usm。");

        var (ffmpegPath, _) = MediaToolsService.ResolveFfmpeg();
        if (string.IsNullOrWhiteSpace(ffmpegPath))
        {
            Post(new
            {
                type = "usmFfmpegMissing",
                payload = new
                {
                    message = "转换视频或 GIF 为 .usm 需要 FFmpeg。请前往「设置 → FFmpeg / 媒体工具」一键下载或指定本地路径。"
                }
            });
            return;
        }

        var (ffprobePath, _) = MediaToolsService.ResolveFfprobe(ffmpegPath);
        using var prepareCts = new CancellationTokenSource();
        _usmPrepareCts = prepareCts;
        string? tempPreview = null;

        Post(new
        {
            type = "usmPrepareProgress",
            payload = new { active = true, percent = (int?)15, message = "正在读取视频信息…" }
        });

        try
        {
            var probe = await Task.Run(
                () => MediaProbeService.ProbeAsync(sourcePath, ffmpegPath, ffprobePath, prepareCts.Token),
                prepareCts.Token);

            string previewPath = sourcePath;
            bool isPreviewTemp = false;

            if (!probe.BrowserPlayable)
            {
                Post(new
                {
                    type = "usmPrepareProgress",
                    payload = new { active = true, percent = (int?)45, message = "正在生成浏览器可播放的预览流…" }
                });
                tempPreview = Path.Combine(Path.GetTempPath(), "ToysUsmPreview-" + Guid.NewGuid().ToString("N") + ".mp4");
                await Task.Run(
                    () => UsmVideoConverter.CreatePreviewProxyAsync(ffmpegPath, sourcePath, tempPreview, null, prepareCts.Token),
                    prepareCts.Token);
                previewPath = tempPreview;
                isPreviewTemp = true;
            }

            ClearPendingUsmMedia();
            var token = Guid.NewGuid().ToString("N");
            bool autoPreserveAlpha = (defaultPreserveAlpha || videoKey.StartsWith("VSkill_", StringComparison.OrdinalIgnoreCase))
                && probe.HasAlpha;
            _pendingUsmMedia = new PendingUsmMedia(
                token, targetKind, gameDirectory, packId, cardId, videoKey,
                customTargetType, customLogName, sourcePath, previewPath, isPreviewTemp, IsDirectUsm: false, Probe: probe,
                HeroId: heroId, SkinItemId: skinItemId, DefaultPreserveAlpha: autoPreserveAlpha);
            tempPreview = null; // 交由 _pendingUsmMedia 接管生命周期

            Post(new
            {
                type = "usmCropOpen",
                payload = new
                {
                    token,
                    targetKind,
                    targetLabel,
                    packId,
                    cardId,
                    videoKey,
                    customTargetType,
                    fileName = Path.GetFileName(sourcePath),
                    fileSizeBytes = new FileInfo(sourcePath).Length,
                    isDirectUsm = false,
                    mediaUrl = $"https://media-preview.aspatoys.hiynet.localhost/{token}",
                    isGif = probe.IsGif,
                    hasAlpha = probe.HasAlpha,
                    defaultPreserveAlpha = autoPreserveAlpha,
                    width = probe.Width,
                    height = probe.Height,
                    durationSec = probe.DurationSec,
                    fps = probe.Fps,
                    codecName = probe.CodecName,
                    defaultFullCard,
                    suggestedWidth,
                    suggestedHeight
                }
            });
        }
        catch (OperationCanceledException)
        {
            Post(new { type = "toast", message = "已取消打开视频。" });
        }
        finally
        {
            if (tempPreview != null)
            {
                try { if (File.Exists(tempPreview)) File.Delete(tempPreview); } catch { }
            }
            _usmPrepareCts = null;
            Post(new
            {
                type = "usmPrepareProgress",
                payload = new { active = false, percent = (int?)null, message = "" }
            });
        }
    }

    private void HandleUsmDirectCommit(JsonElement root)
    {
        var token = GetStr(root, "token");
        var pending = _pendingUsmMedia;
        if (pending == null || !string.Equals(pending.Token, token, StringComparison.Ordinal) || !pending.IsDirectUsm)
            throw new InvalidOperationException("导入会话已过期，请重新选择 .usm 文件。");

        bool fullCard = root.TryGetProperty("fullCard", out var fcEl) && fcEl.ValueKind == JsonValueKind.True;
        _contentPacks.SetCardVideoFile(pending.GameDirectory, pending.PackId, pending.CardId, pending.SourcePath, fullCard);
        ClearPendingUsmMedia();
        PushCpCardsAndOverview(pending.GameDirectory, pending.PackId);
        Post(new { type = "usmConvertDone", payload = new { token, success = true } });
        Post(new { type = "toast", message = $"已绑定{(fullCard ? "全图" : "普通")}动态卡面 (Card {pending.CardId})。" });
    }

    private async Task HandleUsmConvertStartAsync(JsonElement root)
    {
        var token = GetStr(root, "token");
        var pending = _pendingUsmMedia;
        if (pending == null || !string.Equals(pending.Token, token, StringComparison.Ordinal) || pending.IsDirectUsm)
        {
            Post(new { type = "usmConvertDone", payload = new { token, success = false, error = "裁剪会话已过期，请重新选择视频。" } });
            return;
        }
        if (_usmConvertCts != null)
        {
            Post(new { type = "usmConvertDone", payload = new { token, success = false, error = "已有视频正在转换，请稍候。" } });
            return;
        }

        var (ffmpegPath, _) = MediaToolsService.ResolveFfmpeg();
        if (string.IsNullOrWhiteSpace(ffmpegPath))
        {
            Post(new { type = "usmConvertDone", payload = new { token, success = false, error = "未找到 FFmpeg，请先在设置中配置。" } });
            return;
        }

        int x = GetInt(root, "x");
        int y = GetInt(root, "y");
        int w = GetInt(root, "width");
        int h = GetInt(root, "height");
        int outW = Math.Clamp(GetInt(root, "outputWidth", 404), 32, 1920);
        int outH = Math.Clamp(GetInt(root, "outputHeight", 400), 32, 1920);
        double startSec = root.TryGetProperty("startSec", out var sEl) && sEl.TryGetDouble(out var sv) ? sv : 0;
        double endSec = root.TryGetProperty("endSec", out var eEl) && eEl.TryGetDouble(out var ev) ? ev : (pending.Probe?.DurationSec ?? 5.0);
        int fps = GetInt(root, "fps", 30);
        string quality = GetStr(root, "quality", "standard");
        bool fullCard = root.TryGetProperty("fullCard", out var fcEl) && fcEl.ValueKind == JsonValueKind.True;
        bool preserveAlpha = root.TryGetProperty("preserveAlpha", out var paEl)
            ? paEl.ValueKind == JsonValueKind.True
            : pending.DefaultPreserveAlpha;
        string videoKey = GetStr(root, "videoKey", pending.VideoKey);

        var tempOutDir = Path.Combine(Path.GetTempPath(), "ToysUsmOut-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(tempOutDir);
        string baseName = pending.TargetKind == "card_video"
            ? $"VCard_{pending.CardId}"
            : string.IsNullOrWhiteSpace(videoKey) ? "video" : videoKey;
        string tempUsm = Path.Combine(tempOutDir, "out.usm");
        string tempPoster = Path.Combine(tempOutDir, "poster.png");

        using var cts = new CancellationTokenSource();
        _usmConvertCts = cts;

        Post(new
        {
            type = "usmConvertProgress",
            payload = new
            {
                active = true,
                token,
                stage = "prepare",
                stageIndex = 1,
                stageCount = 4,
                percent = 2,
                currentFrame = 0,
                estimatedFrames = 0,
                speedText = "",
                message = "准备启动转码任务…"
            }
        });

        try
        {
            var progress = new InlineProgress<UsmConvertProgress>(p =>
            {
                Post(new
                {
                    type = "usmConvertProgress",
                    payload = new
                    {
                        active = true,
                        token,
                        stage = p.Stage,
                        stageIndex = p.StageIndex,
                        stageCount = p.StageCount,
                        percent = p.Percent,
                        currentFrame = p.CurrentFrame,
                        estimatedFrames = p.EstimatedFrames,
                        speedText = p.SpeedText,
                        message = p.Message
                    }
                });
            });

            var req = new UsmConvertRequest(
                SourcePath: pending.SourcePath,
                OutputUsmPath: tempUsm,
                OutputPosterPngPath: tempPoster,
                BaseName: baseName,
                Crop: new UsmCropRect(x, y, w, h),
                OutputWidth: outW,
                OutputHeight: outH,
                StartSec: startSec,
                EndSec: endSec,
                TargetFps: fps,
                QualityPreset: quality,
                PreserveAlpha: preserveAlpha,
                SourceCodec: pending.Probe?.CodecName);

            var result = await UsmVideoConverter.ConvertToUsmAsync(ffmpegPath, req, progress, cts.Token);

            // 写入目标内容包
            if (pending.TargetKind == "card_video")
            {
                _contentPacks.SetCardVideoFile(
                    pending.GameDirectory, pending.PackId, pending.CardId, result.OutputUsmPath, fullCard, result.PosterPngPath);
                PushCpCardsAndOverview(pending.GameDirectory, pending.PackId);
                Post(new { type = "toast", message = $"动态卡面已转换为 .usm（{result.DisplayWidth}×{result.DisplayHeight}，{result.FrameCount} 帧）。" });
            }
            else if (pending.TargetKind is "video" or "character_video")
            {
                _contentPacks.SetVideoFile(
                    pending.GameDirectory, pending.PackId, videoKey, result.OutputUsmPath, result.PosterPngPath);
                PushCpVideosAndOverview(pending.GameDirectory, pending.PackId);
                if (pending.HeroId > 0)
                    PushCpCharacterAndOverview(pending.GameDirectory, pending.PackId, pending.HeroId, pending.SkinItemId);
                string alphaTag = result.HasAlpha ? "，带透明通道" : "";
                Post(new { type = "toast", message = $"已生成并绑定视频 Video:{videoKey}（{result.DisplayWidth}×{result.DisplayHeight}，{result.FrameCount} 帧{alphaTag}）。" });
            }
            else
            {
                string finalType = string.IsNullOrWhiteSpace(pending.CustomTargetType) ? "Video" : pending.CustomTargetType;
                _contentPacks.UpsertCustomKeyRule(
                    pending.GameDirectory, pending.PackId, finalType, videoKey, result.OutputUsmPath,
                    logName: pending.CustomLogName,
                    fullCard: finalType.Equals("CardVideoFull", StringComparison.OrdinalIgnoreCase) || fullCard,
                    posterPngPath: result.PosterPngPath);
                PushCpCustomRulesAndOverview(pending.GameDirectory, pending.PackId);
                Post(new { type = "toast", message = $"已生成并写入 {finalType}:{videoKey}（{result.FrameCount} 帧）。" });
            }

            ClearPendingUsmMedia();
            Post(new
            {
                type = "usmConvertDone",
                payload = new
                {
                    token,
                    success = true,
                    frameCount = result.FrameCount,
                    fileSizeBytes = result.FileSizeBytes,
                    displayWidth = result.DisplayWidth,
                    displayHeight = result.DisplayHeight
                }
            });
        }
        catch (OperationCanceledException)
        {
            Post(new { type = "usmConvertDone", payload = new { token, success = false, cancelled = true, error = "已取消转换。" } });
            Post(new { type = "toast", message = "已取消 .usm 视频转换。" });
        }
        catch (Exception ex)
        {
            _skinsLogger.LogError(ex, "转换 USM 失败");
            Post(new { type = "usmConvertDone", payload = new { token, success = false, error = ex.Message } });
            Post(new { type = "toast", message = "转换 .usm 失败：" + ex.Message });
        }
        finally
        {
            _usmConvertCts = null;
            Post(new
            {
                type = "usmConvertProgress",
                payload = new
                {
                    active = false,
                    token,
                    stage = "idle",
                    stageIndex = 0,
                    stageCount = 4,
                    percent = 0,
                    currentFrame = 0,
                    estimatedFrames = 0,
                    speedText = "",
                    message = ""
                }
            });
            try { if (Directory.Exists(tempOutDir)) Directory.Delete(tempOutDir, recursive: true); } catch { }
        }
    }
}
