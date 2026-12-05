using System.Diagnostics;
using System.IO;
using System.Text.Json;
using AstralParty.Toys.Services.Skins.Media;
using Microsoft.Win32;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private const int MaxCutinExportBytes = 64 * 1024 * 1024;

    private async Task<bool> HandleCutinMessageAsync(string? type, JsonElement root)
    {
        switch (type)
        {
            case "cutinSaveFile":
                SaveCutinExportFile(root);
                return true;
            case "cutinRevealFile":
                RevealCutinExportFile(root);
                return true;
            case "cutinApplyToCharacterVideo":
                await ApplyCutinToCharacterVideoAsync(root);
                return true;
            default:
                return false;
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
            if (bytes.Length == 0 || bytes.Length > MaxCutinExportBytes)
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
            if (bytes.Length == 0 || bytes.Length > MaxCutinExportBytes)
                throw new InvalidOperationException("导出文件体积异常，已取消保存。");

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
        catch (Exception ex) when (ex is FormatException or InvalidOperationException or IOException or UnauthorizedAccessException)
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
