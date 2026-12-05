#nullable enable
using System.Diagnostics;
using System.IO;
using System.Text.Json;
using AstralParty.Toys.Services.Skins.Media;
using Microsoft.Win32;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private CancellationTokenSource? _ffmpegDownloadCts;

    private async Task<bool> HandleMediaToolsMessageAsync(string? type, JsonElement root)
    {
        if (string.IsNullOrEmpty(type) || !type.StartsWith("mediaTools", StringComparison.Ordinal))
            return false;

        try
        {
            switch (type)
            {
                case "mediaToolsGetStatus":
                {
                    await PushMediaToolsStatusAsync();
                    return true;
                }
                case "mediaToolsPickExe":
                {
                    var kind = GetStr(root, "kind", "ffmpeg").ToLowerInvariant();
                    var isProbe = kind == "ffprobe";
                    var exeName = isProbe ? "ffprobe.exe" : "ffmpeg.exe";
                    var dialog = new OpenFileDialog
                    {
                        Title = isProbe ? "选择 ffprobe.exe" : "选择 ffmpeg.exe",
                        Filter = $"{exeName}|{exeName}|可执行文件 (*.exe)|*.exe|所有文件 (*.*)|*.*",
                        CheckFileExists = true
                    };
                    if (dialog.ShowDialog(this) != true) return true;

                    AppConfigStore.Update(cfg =>
                    {
                        if (isProbe)
                            cfg.MediaTools.FfprobePath = dialog.FileName;
                        else
                            cfg.MediaTools.FfmpegPath = dialog.FileName;
                    });
                    await PushMediaToolsStatusAsync();
                    Post(new { type = "toast", message = $"已设置 {(isProbe ? "FFprobe" : "FFmpeg")} 路径。" });
                    return true;
                }
                case "mediaToolsSavePaths":
                {
                    var ffmpegPath = GetStr(root, "ffmpegPath");
                    var ffprobePath = GetStr(root, "ffprobePath");
                    AppConfigStore.Update(cfg =>
                    {
                        cfg.MediaTools.FfmpegPath = ffmpegPath;
                        cfg.MediaTools.FfprobePath = ffprobePath;
                    });
                    await PushMediaToolsStatusAsync();
                    Post(new { type = "toast", message = "已保存 FFmpeg 工具路径并重新检测。" });
                    return true;
                }
                case "mediaToolsClearPaths":
                {
                    AppConfigStore.Update(cfg =>
                    {
                        cfg.MediaTools.FfmpegPath = "";
                        cfg.MediaTools.FfprobePath = "";
                    });
                    await PushMediaToolsStatusAsync();
                    Post(new { type = "toast", message = "已清除自定义路径，恢复自动检测。" });
                    return true;
                }
                case "mediaToolsDownloadFfmpeg":
                {
                    if (_ffmpegDownloadCts != null)
                    {
                        Post(new { type = "toast", message = "FFmpeg 正在下载中，请稍候。" });
                        return true;
                    }

                    using var cts = new CancellationTokenSource();
                    _ffmpegDownloadCts = cts;
                    Post(new
                    {
                        type = "mediaToolsDownloadProgress",
                        payload = new
                        {
                            active = true,
                            phase = "downloading",
                            percent = (int?)0,
                            downloadedBytes = 0L,
                            totalBytes = 0L,
                            bytesPerSecond = 0.0,
                            message = "正在准备下载 FFmpeg…"
                        }
                    });

                    try
                    {
                        var progress = new InlineProgress<MediaToolsDownloadProgress>(p =>
                        {
                            Post(new
                            {
                                type = "mediaToolsDownloadProgress",
                                payload = new
                                {
                                    active = true,
                                    phase = p.Phase,
                                    percent = p.Percent,
                                    downloadedBytes = p.DownloadedBytes,
                                    totalBytes = p.TotalBytes,
                                    bytesPerSecond = p.BytesPerSecond,
                                    message = p.Message
                                }
                            });
                        });

                        await MediaToolsService.DownloadFfmpegAsync(progress, cts.Token);
                        await PushMediaToolsStatusAsync();
                        Post(new { type = "toast", message = "FFmpeg 下载并配置完成。" });
                    }
                    catch (OperationCanceledException)
                    {
                        Post(new { type = "toast", message = "已取消 FFmpeg 下载。" });
                    }
                    catch (Exception ex)
                    {
                        _skinsLogger.LogError(ex, "下载 FFmpeg 失败");
                        Post(new { type = "toast", message = "下载 FFmpeg 失败：" + ex.Message });
                    }
                    finally
                    {
                        _ffmpegDownloadCts = null;
                        Post(new
                        {
                            type = "mediaToolsDownloadProgress",
                            payload = new
                            {
                                active = false,
                                phase = "idle",
                                percent = (int?)null,
                                downloadedBytes = 0L,
                                totalBytes = 0L,
                                bytesPerSecond = 0.0,
                                message = ""
                            }
                        });
                    }
                    return true;
                }
                case "mediaToolsCancelDownload":
                {
                    try { _ffmpegDownloadCts?.Cancel(); } catch { }
                    return true;
                }
                case "mediaToolsOpenFolder":
                {
                    var (resolved, _) = MediaToolsService.ResolveFfmpeg();
                    var folder = !string.IsNullOrWhiteSpace(resolved)
                        ? Path.GetDirectoryName(resolved) ?? ToysPaths.ToolsDirectory
                        : ToysPaths.ToolsDirectory;
                    Directory.CreateDirectory(folder);
                    Process.Start(new ProcessStartInfo("explorer.exe", $"\"{folder}\"") { UseShellExecute = true });
                    return true;
                }
            }
        }
        catch (Exception ex)
        {
            _skinsLogger.LogError(ex, "媒体工具操作失败 ({Type}): {Message}", type, ex.Message);
            Post(new { type = "toast", message = ex.Message });
            return true;
        }

        return false;
    }

    private async Task PushMediaToolsStatusAsync()
    {
        var status = await Task.Run(() => MediaToolsService.ProbeStatusAsync());
        Post(new { type = "mediaToolsStatus", payload = status });
    }
}
