using System.Diagnostics;
using System.IO;
using System.Text.Json;
using Microsoft.Win32;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private const int MaxCutinExportBytes = 64 * 1024 * 1024;

    private bool HandleCutinMessage(string? type, JsonElement root)
    {
        switch (type)
        {
            case "cutinSaveFile":
                SaveCutinExportFile(root);
                return true;
            case "cutinRevealFile":
                RevealCutinExportFile(root);
                return true;
            default:
                return false;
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
