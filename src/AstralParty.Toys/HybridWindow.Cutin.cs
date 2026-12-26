using System.Diagnostics;
using System.IO;
using System.Text.Json;
using AstralParty.Toys.Services.Skins.Media;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    internal const int MaxCutinExportBytes = 64 * 1024 * 1024;

    private sealed class PendingCutinSave(
        string transferId,
        string format,
        string fileName,
        int byteLength,
        CoreWebView2SharedBuffer buffer) : IDisposable
    {
        public string TransferId { get; } = transferId;
        public string Format { get; } = format;
        public string FileName { get; } = fileName;
        public int ByteLength { get; } = byteLength;
        public CoreWebView2SharedBuffer Buffer { get; } = buffer;

        public void Dispose() => Buffer.Dispose();
    }

    private sealed class ActiveCutinUsmPipe(
        string sessionId,
        string gameDirectory,
        string packId,
        int heroId,
        int skinItemId,
        string videoKey,
        string stagingDir,
        UsmRawRgbaPipeSession session,
        CoreWebView2SharedBuffer sharedBuffer) : IDisposable
    {
        public string SessionId { get; } = sessionId;
        public string GameDirectory { get; } = gameDirectory;
        public string PackId { get; } = packId;
        public int HeroId { get; } = heroId;
        public int SkinItemId { get; } = skinItemId;
        public string VideoKey { get; } = videoKey;
        public string StagingDir { get; } = stagingDir;
        public UsmRawRgbaPipeSession Session { get; } = session;
        public CoreWebView2SharedBuffer SharedBuffer { get; } = sharedBuffer;

        public void Dispose()
        {
            try { Session.Dispose(); } catch { }
            try { SharedBuffer.Dispose(); } catch { }
            try
            {
                if (Directory.Exists(StagingDir))
                    Directory.Delete(StagingDir, recursive: true);
            }
            catch { }
        }
    }

    private readonly Dictionary<string, PendingCutinSave> _pendingCutinSaves = new(StringComparer.Ordinal);
    private ActiveCutinUsmPipe? _activeCutinUsmPipe;

    internal static bool IsValidCutinSharedBufferLength(long byteLength) =>
        byteLength is > 0 and <= MaxCutinExportBytes;

    private void DisposeCutinResources()
    {
        foreach (var entry in _pendingCutinSaves.Values)
        {
            try { entry.Dispose(); } catch { }
        }
        _pendingCutinSaves.Clear();

        if (_activeCutinUsmPipe is not null)
        {
            _activeCutinUsmPipe.Dispose();
            _activeCutinUsmPipe = null;
        }
    }

    private async Task<bool> HandleCutinMessageAsync(string? type, JsonElement root)
    {
        switch (type)
        {
            case "cutinSaveFile":
                SaveCutinExportFile(root);
                return true;
            case "cutinSaveAlloc":
                AllocateCutinSaveSharedBuffer(root);
                return true;
            case "cutinSaveCommit":
                CommitCutinSaveSharedBuffer(root);
                return true;
            case "cutinSaveAbort":
                AbortCutinSaveSharedBuffer(root);
                return true;
            case "cutinRevealFile":
                RevealCutinExportFile(root);
                return true;
            case "cutinApplyToCharacterVideo":
                await ApplyCutinToCharacterVideoAsync(root);
                return true;
            case "cutinUsmPipeStart":
                StartCutinUsmRawPipe(root);
                return true;
            case "cutinUsmPipeFrame":
                await WriteCutinUsmRawPipeFrameAsync(root);
                return true;
            case "cutinUsmPipeFinish":
                await FinishCutinUsmRawPipeAsync(root);
                return true;
            case "cutinUsmPipeAbort":
                AbortCutinUsmRawPipe(root);
                return true;
            default:
                return false;
        }
    }

    private void AllocateCutinSaveSharedBuffer(JsonElement root)
    {
        string transferId = GetStr(root, "transferId").Trim();
        string format = GetStr(root, "format").ToLowerInvariant();
        string rawFileName = GetStr(root, "fileName");
        long byteLength = root.TryGetProperty("byteLength", out var lenEl) && lenEl.TryGetInt64(out var parsedLen)
            ? parsedLen
            : 0;

        if (string.IsNullOrWhiteSpace(transferId))
        {
            Post(new { type = "cutinSaveResult", payload = new { saved = false, error = "传输会话标识无效。" } });
            return;
        }

        try
        {
            if (format is not ("webm" or "apng") || !IsValidCutinSharedBufferLength(byteLength))
                throw new InvalidOperationException("导出文件体积异常或格式不受支持，已取消保存。");
            if (_webEnvironment is null || WebView.CoreWebView2 is null)
                throw new InvalidOperationException("WebView2 尚未就绪，无法分配共享缓冲区。");

            if (_pendingCutinSaves.Remove(transferId, out var stale))
                stale.Dispose();

            var sharedBuffer = _webEnvironment.CreateSharedBuffer((ulong)byteLength);
            var pending = new PendingCutinSave(transferId, format, rawFileName, (int)byteLength, sharedBuffer);
            _pendingCutinSaves[transferId] = pending;

            var metaJson = JsonSerializer.Serialize(new { kind = "cutinSave", transferId, byteLength });
            WebView.CoreWebView2.PostSharedBufferToScript(
                sharedBuffer,
                CoreWebView2SharedBufferAccess.ReadWrite,
                metaJson);

            _skinsLogger.LogDebug("已分配技能动画保存 SharedBuffer：transferId={TransferId}, bytes={Bytes}, format={Format}",
                transferId, byteLength, format);
        }
        catch (Exception ex)
        {
            _skinsLogger.LogWarning(ex, "分配技能动画 SharedBuffer 失败：transferId={TransferId}", transferId);
            Post(new { type = "cutinSharedBufferError", payload = new { transferId, error = ex.Message } });
            Post(new { type = "cutinSaveResult", payload = new { saved = false, error = ex.Message } });
        }
    }

    private void CommitCutinSaveSharedBuffer(JsonElement root)
    {
        string transferId = GetStr(root, "transferId").Trim();
        if (!_pendingCutinSaves.Remove(transferId, out var pending))
        {
            Post(new { type = "cutinSaveResult", payload = new { saved = false, error = "导出共享缓冲区已失效，请重新导出。" } });
            return;
        }

        byte[] bytes;
        using (pending)
        {
            try
            {
                bytes = new byte[pending.ByteLength];
                using var stream = pending.Buffer.OpenStream();
                stream.ReadExactly(bytes, 0, pending.ByteLength);
            }
            catch (Exception ex)
            {
                _skinsLogger.LogWarning(ex, "从 SharedBuffer 读取导出动画失败：transferId={TransferId}", transferId);
                Post(new { type = "cutinSaveResult", payload = new { saved = false, error = ex.Message } });
                return;
            }
        }

        PromptAndSaveCutinBytes(pending.Format, pending.FileName, bytes);
    }

    private void AbortCutinSaveSharedBuffer(JsonElement root)
    {
        string transferId = GetStr(root, "transferId").Trim();
        if (_pendingCutinSaves.Remove(transferId, out var pending))
        {
            pending.Dispose();
            _skinsLogger.LogDebug("已释放取消的技能动画 SharedBuffer：transferId={TransferId}", transferId);
        }
    }

    private void StartCutinUsmRawPipe(JsonElement root)
    {
        string sessionId = GetStr(root, "sessionId").Trim();
        string packId = GetStr(root, "packId");
        string videoKey = GetStr(root, "videoKey").Trim();
        if (videoKey.StartsWith("Video:", StringComparison.OrdinalIgnoreCase))
            videoKey = videoKey["Video:".Length..].Trim();
        int heroId = GetInt(root, "heroId");
        int skinItemId = GetInt(root, "skinItemId");
        string quality = GetStr(root, "quality", "standard");
        int width = GetInt(root, "width", 1504);
        int height = GetInt(root, "height", 1080);
        int fps = GetInt(root, "fps", 30);
        int frameCount = GetInt(root, "frameCount", 40);
        int posterFrameIndex = GetInt(root, "posterFrameIndex", 26);

        void FailStart(string error, bool missingFfmpeg = false)
        {
            Post(new { type = "cutinSharedBufferError", payload = new { sessionId, error } });
            Post(new { type = "cutinApplyResult", payload = new { ok = false, missingFfmpeg, error } });
        }

        if (string.IsNullOrWhiteSpace(sessionId) || string.IsNullOrWhiteSpace(packId) || string.IsNullOrWhiteSpace(videoKey))
        {
            FailStart("请先选择目标内容包和角色技能视频槽位。");
            return;
        }

        var (ffmpegPath, _) = MediaToolsService.ResolveFfmpeg();
        if (string.IsNullOrWhiteSpace(ffmpegPath))
        {
            FailStart("生成 .usm 技能视频需要 FFmpeg。", missingFfmpeg: true);
            Post(new
            {
                type = "usmFfmpegMissing",
                payload = new
                {
                    message = "将技能演出动画封装为带透明通道的 .usm 视频需要 FFmpeg。你可以直接一键下载，或前往「设置 → 媒体工具」指定本机路径。"
                }
            });
            return;
        }

        string game;
        try
        {
            game = RequireModGameDirectory();
        }
        catch (Exception ex)
        {
            FailStart(ex.Message);
            return;
        }

        if (_webEnvironment is null || WebView.CoreWebView2 is null)
        {
            FailStart("WebView2 尚未就绪，无法建立共享内存流式管道。");
            return;
        }

        if (_activeCutinUsmPipe is not null)
        {
            _activeCutinUsmPipe.Dispose();
            _activeCutinUsmPipe = null;
        }

        var staging = Path.Combine(Path.GetTempPath(), "ToysCutinPipeApply-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(staging);
        UsmRawRgbaPipeSession? pipeSession = null;
        CoreWebView2SharedBuffer? sharedBuffer = null;

        try
        {
            string outUsm = Path.Combine(staging, "out.usm");
            string outPoster = Path.Combine(staging, "poster.png");
            int dispW = Math.Min(width, 1500);
            int dispH = height;

            var req = new UsmRawRgbaRequest(
                OutputUsmPath: outUsm,
                OutputPosterPngPath: outPoster,
                BaseName: videoKey,
                SourceWidth: width,
                SourceHeight: height,
                Crop: new UsmCropRect(0, 0, dispW, dispH),
                OutputWidth: dispW,
                OutputHeight: dispH,
                TargetFps: fps,
                FrameCount: frameCount,
                QualityPreset: quality,
                PosterFrameIndex: posterFrameIndex);

            var progress = new InlineProgress<UsmConvertProgress>(p =>
            {
                Post(new
                {
                    type = "cutinApplyProgress",
                    payload = new
                    {
                        stage = p.Stage,
                        percent = p.Percent,
                        message = p.Message
                    }
                });
            });

            pipeSession = UsmRawRgbaPipeSession.Start(ffmpegPath, req, progress);
            if (!IsValidCutinSharedBufferLength(pipeSession.FrameByteLength))
                throw new InvalidOperationException("单帧缓冲区体积超出上限。");

            sharedBuffer = _webEnvironment.CreateSharedBuffer((ulong)pipeSession.FrameByteLength);
            _activeCutinUsmPipe = new ActiveCutinUsmPipe(
                sessionId,
                game,
                packId,
                heroId,
                skinItemId,
                videoKey,
                staging,
                pipeSession,
                sharedBuffer);

            var metaJson = JsonSerializer.Serialize(new
            {
                kind = "cutinUsmPipe",
                sessionId,
                frameByteLength = pipeSession.FrameByteLength
            });
            WebView.CoreWebView2.PostSharedBufferToScript(
                sharedBuffer,
                CoreWebView2SharedBufferAccess.ReadWrite,
                metaJson);

            _skinsLogger.LogInformation(
                "已启动技能演出 Raw RGBA 流式 USM 管道：sessionId={SessionId}, pack={Pack}, key={Key}, size={W}x{H}, frames={Frames}",
                sessionId, packId, videoKey, width, height, frameCount);
        }
        catch (Exception ex)
        {
            pipeSession?.Dispose();
            sharedBuffer?.Dispose();
            try { if (Directory.Exists(staging)) Directory.Delete(staging, recursive: true); } catch { }
            _skinsLogger.LogError(ex, "启动技能演出 Raw RGBA 流式 USM 管道失败");
            FailStart(ex.Message);
        }
    }

    private async Task WriteCutinUsmRawPipeFrameAsync(JsonElement root)
    {
        string sessionId = GetStr(root, "sessionId").Trim();
        int frameIndex = GetInt(root, "frameIndex", -1);
        var active = _activeCutinUsmPipe;

        if (active is null || !string.Equals(active.SessionId, sessionId, StringComparison.Ordinal))
        {
            Post(new
            {
                type = "cutinUsmPipeAck",
                payload = new { sessionId, frameIndex, ok = false, error = "流式编码会话不存在或已中止。" }
            });
            return;
        }

        try
        {
            using var stream = active.SharedBuffer.OpenStream();
            await active.Session.WriteFrameAsync(stream, active.Session.FrameByteLength);
            Post(new
            {
                type = "cutinUsmPipeAck",
                payload = new { sessionId, frameIndex, ok = true }
            });
        }
        catch (Exception ex)
        {
            _skinsLogger.LogError(ex, "写入技能演出 Raw RGBA 帧失败：sessionId={SessionId}, frame={Frame}", sessionId, frameIndex);
            if (_activeCutinUsmPipe == active)
            {
                _activeCutinUsmPipe.Dispose();
                _activeCutinUsmPipe = null;
            }
            Post(new
            {
                type = "cutinUsmPipeAck",
                payload = new { sessionId, frameIndex, ok = false, error = ex.Message }
            });
            Post(new { type = "cutinApplyResult", payload = new { ok = false, error = ex.Message } });
        }
    }

    private async Task FinishCutinUsmRawPipeAsync(JsonElement root)
    {
        string sessionId = GetStr(root, "sessionId").Trim();
        var active = _activeCutinUsmPipe;
        if (active is null || !string.Equals(active.SessionId, sessionId, StringComparison.Ordinal))
        {
            Post(new { type = "cutinApplyResult", payload = new { ok = false, error = "流式编码会话不存在或已结束。" } });
            return;
        }
        _activeCutinUsmPipe = null;

        using (active)
        {
            try
            {
                var result = await active.Session.FinishAsync();
                _contentPacks.SetVideoFile(
                    active.GameDirectory,
                    active.PackId,
                    active.VideoKey,
                    result.OutputUsmPath,
                    result.PosterPngPath);
                PushCpVideosAndOverview(active.GameDirectory, active.PackId);
                if (active.HeroId > 0)
                    PushCpCharacterAndOverview(active.GameDirectory, active.PackId, active.HeroId, active.SkinItemId);

                _skinsLogger.LogInformation(
                    "已通过流式管道将技能演出直出为透明 USM：pack={Pack}, key={Key}, frames={Frames}, bytes={Bytes}",
                    active.PackId, active.VideoKey, result.FrameCount, result.FileSizeBytes);

                Post(new
                {
                    type = "cutinApplyResult",
                    payload = new
                    {
                        ok = true,
                        packId = active.PackId,
                        heroId = active.HeroId,
                        skinItemId = active.SkinItemId,
                        videoKey = active.VideoKey,
                        frameCount = result.FrameCount,
                        fileSizeBytes = result.FileSizeBytes,
                        hasAlpha = result.HasAlpha
                    }
                });
                Post(new { type = "toast", message = $"已应用到技能视频 Video:{active.VideoKey}（{result.FrameCount} 帧，带透明通道）。" });
            }
            catch (Exception ex)
            {
                _skinsLogger.LogError(ex, "流式管道直出透明 USM 失败：sessionId={SessionId}", sessionId);
                Post(new { type = "cutinApplyResult", payload = new { ok = false, error = ex.Message } });
                Post(new { type = "toast", message = "应用技能视频失败：" + ex.Message });
            }
        }
    }

    private void AbortCutinUsmRawPipe(JsonElement root)
    {
        string sessionId = GetStr(root, "sessionId").Trim();
        if (_activeCutinUsmPipe is not null
            && (string.IsNullOrEmpty(sessionId)
                || string.Equals(_activeCutinUsmPipe.SessionId, sessionId, StringComparison.Ordinal)))
        {
            _skinsLogger.LogInformation("已中止技能演出流式 USM 管道：sessionId={SessionId}", _activeCutinUsmPipe.SessionId);
            _activeCutinUsmPipe.Dispose();
            _activeCutinUsmPipe = null;
        }
    }

    private async Task ApplyCutinToCharacterVideoAsync(JsonElement root)
    {
        string packId = GetStr(root, "packId");
        string videoKey = GetStr(root, "videoKey").Trim();
        if (videoKey.StartsWith("Video:", StringComparison.OrdinalIgnoreCase))
            videoKey = videoKey["Video:".Length..].Trim();
        int heroId = GetInt(root, "heroId");
        int skinItemId = GetInt(root, "skinItemId");
        string format = GetStr(root, "format", "apng").ToLowerInvariant();
        string quality = GetStr(root, "quality", "standard");
        string base64 = GetStr(root, "base64");

        if (string.IsNullOrWhiteSpace(packId) || string.IsNullOrWhiteSpace(videoKey))
        {
            Post(new { type = "cutinApplyResult", payload = new { ok = false, error = "请先选择目标内容包和角色技能视频槽位。" } });
            return;
        }
        if (format is not ("apng" or "webm") || string.IsNullOrWhiteSpace(base64))
        {
            Post(new { type = "cutinApplyResult", payload = new { ok = false, error = "导出动画数据无效，请重试。" } });
            return;
        }

        var (ffmpegPath, _) = MediaToolsService.ResolveFfmpeg();
        if (string.IsNullOrWhiteSpace(ffmpegPath))
        {
            Post(new { type = "cutinApplyResult", payload = new { ok = false, missingFfmpeg = true, error = "生成 .usm 技能视频需要 FFmpeg。" } });
            Post(new
            {
                type = "usmFfmpegMissing",
                payload = new
                {
                    message = "将技能演出动画封装为带透明通道的 .usm 视频需要 FFmpeg。你可以直接一键下载，或前往「设置 → 媒体工具」指定本机路径。"
                }
            });
            return;
        }

        string game;
        try
        {
            game = RequireModGameDirectory();
        }
        catch (Exception ex)
        {
            Post(new { type = "cutinApplyResult", payload = new { ok = false, error = ex.Message } });
            return;
        }

        var staging = Path.Combine(Path.GetTempPath(), "ToysCutinApply-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(staging);
        try
        {
            var bytes = Convert.FromBase64String(base64);
            if (!IsValidCutinSharedBufferLength(bytes.Length))
                throw new InvalidOperationException("导出动画体积异常，已取消转换。");

            string srcExt = format == "webm" ? ".webm" : ".png";
            string srcPath = Path.Combine(staging, "cutin" + srcExt);
            string outUsm = Path.Combine(staging, "out.usm");
            string outPoster = Path.Combine(staging, "poster.png");
            await File.WriteAllBytesAsync(srcPath, bytes);

            var req = new UsmConvertRequest(
                SourcePath: srcPath,
                OutputUsmPath: outUsm,
                OutputPosterPngPath: outPoster,
                BaseName: videoKey,
                Crop: new UsmCropRect(0, 0, 1500, 1080),
                OutputWidth: 1500,
                OutputHeight: 1080,
                StartSec: 0,
                EndSec: 1.4,
                TargetFps: 30,
                QualityPreset: quality,
                PreserveAlpha: true,
                SourceCodec: format == "webm" ? "vp9" : "apng",
                PosterSeekSeconds: 0.87);

            var progress = new InlineProgress<UsmConvertProgress>(p =>
            {
                Post(new
                {
                    type = "cutinApplyProgress",
                    payload = new
                    {
                        stage = p.Stage,
                        percent = p.Percent,
                        message = p.Message
                    }
                });
            });

            var result = await UsmVideoConverter.ConvertToUsmAsync(ffmpegPath, req, progress);
            _contentPacks.SetVideoFile(game, packId, videoKey, result.OutputUsmPath, result.PosterPngPath);
            PushCpVideosAndOverview(game, packId);
            if (heroId > 0)
                PushCpCharacterAndOverview(game, packId, heroId, skinItemId);

            _skinsLogger.LogInformation("已将技能演出直出为透明 USM：pack={Pack}, key={Key}, frames={Frames}, bytes={Bytes}",
                packId, videoKey, result.FrameCount, result.FileSizeBytes);

            Post(new
            {
                type = "cutinApplyResult",
                payload = new
                {
                    ok = true,
                    packId,
                    heroId,
                    skinItemId,
                    videoKey,
                    frameCount = result.FrameCount,
                    fileSizeBytes = result.FileSizeBytes,
                    hasAlpha = result.HasAlpha
                }
            });
            Post(new { type = "toast", message = $"已应用到技能视频 Video:{videoKey}（{result.FrameCount} 帧，带透明通道）。" });
        }
        catch (Exception ex)
        {
            _skinsLogger.LogError(ex, "技能演出直出 USM 失败");
            Post(new { type = "cutinApplyResult", payload = new { ok = false, error = ex.Message } });
            Post(new { type = "toast", message = "应用技能视频失败：" + ex.Message });
        }
        finally
        {
            try { if (Directory.Exists(staging)) Directory.Delete(staging, recursive: true); } catch { }
        }
    }

    private void SaveCutinExportFile(JsonElement root)
    {
        try
        {
            var format = root.TryGetProperty("format", out var fmtEl) ? fmtEl.GetString() : null;
            var rawFileName = root.TryGetProperty("fileName", out var nameEl) ? nameEl.GetString() : null;
            var base64 = root.TryGetProperty("base64", out var dataEl) ? dataEl.GetString() : null;

            if (format is not ("webm" or "apng") || string.IsNullOrWhiteSpace(base64))
                throw new InvalidOperationException("导出数据无效，请重新生成。");

            var bytes = Convert.FromBase64String(base64);
            if (!IsValidCutinSharedBufferLength(bytes.Length))
                throw new InvalidOperationException("导出文件体积异常，已取消保存。");

            PromptAndSaveCutinBytes(format, rawFileName, bytes);
        }
        catch (Exception ex) when (ex is FormatException or InvalidOperationException or IOException or UnauthorizedAccessException)
        {
            _skinsLogger.LogWarning(ex, "保存技能切入动画失败");
            Post(new { type = "cutinSaveResult", payload = new { saved = false, error = ex.Message } });
        }
    }

    private void PromptAndSaveCutinBytes(string format, string? rawFileName, byte[] bytes)
    {
        try
        {
            var ext = format == "webm" ? ".webm" : ".png";
            var safeStem = SanitizeCutinFileName(rawFileName, ext);
            var dialog = new SaveFileDialog
            {
                Title = format == "webm" ? "保存透明 WebM 技能动画" : "保存透明 APNG 技能动画",
                Filter = format == "webm" ? "透明 WebM 视频 (*.webm)|*.webm" : "透明 APNG 动图 (*.png)|*.png",
                DefaultExt = ext,
                AddExtension = true,
                FileName = safeStem + ext,
            };

            if (dialog.ShowDialog(this) != true)
            {
                Post(new { type = "cutinSaveResult", payload = new { saved = false, canceled = true } });
                return;
            }

            var target = dialog.FileName;
            var dir = Path.GetDirectoryName(target);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.WriteAllBytes(target, bytes);
            _skinsLogger.LogInformation("已保存技能切入动画：{Path} ({Bytes} B)", target, bytes.Length);
            Post(new { type = "cutinSaveResult", payload = new { saved = true, path = target } });
        }
        catch (Exception ex) when (ex is InvalidOperationException or IOException or UnauthorizedAccessException)
        {
            _skinsLogger.LogWarning(ex, "保存技能切入动画失败");
            Post(new { type = "cutinSaveResult", payload = new { saved = false, error = ex.Message } });
        }
    }

    private void RevealCutinExportFile(JsonElement root)
    {
        var path = root.TryGetProperty("path", out var pathEl) ? pathEl.GetString() : null;
        if (string.IsNullOrWhiteSpace(path) || !File.Exists(path)) return;
        try
        {
            Process.Start(new ProcessStartInfo("explorer.exe", $"/select,\"{path}\"") { UseShellExecute = true });
        }
        catch (Exception ex)
        {
            _skinsLogger.LogWarning(ex, "打开导出文件位置失败：{Path}", path);
        }
    }

    private static string SanitizeCutinFileName(string? fileName, string expectedExt)
    {
        var stem = Path.GetFileNameWithoutExtension(fileName ?? "");
        if (string.IsNullOrWhiteSpace(stem)) stem = "技能动画";
        var chars = stem.Select(c => Path.GetInvalidFileNameChars().Contains(c) ? '_' : c).ToArray();
        var cleaned = new string(chars).Trim().Trim('.');
        if (cleaned.EndsWith(expectedExt, StringComparison.OrdinalIgnoreCase))
            cleaned = cleaned[..^expectedExt.Length];
        if (cleaned.Length > 100) cleaned = cleaned[..100].Trim();
        return string.IsNullOrWhiteSpace(cleaned) ? "技能动画" : cleaned;
    }
}
