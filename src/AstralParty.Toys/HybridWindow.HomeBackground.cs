using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using AstralParty.Toys.Services.Skins;
using AstralParty.Toys.Services.Speedhack;
using Microsoft.Win32;

namespace AstralParty.Toys;

/// <summary>「自定义 → 主页背景」：第三方模组 HomeBackgroundMod（TenkinMori）的设置页。</summary>
public partial class HybridWindow
{
    private HomeBackgroundService? _homeBackground;
    private HomeBackgroundService HomeBackground => _homeBackground ??= new HomeBackgroundService(_modManager);
    private bool _homeBgBusy;
    private (string Token, string Game, string FilePath)? _pendingHomeBgImage;

    private string? ResolveHomeBgGameDirectory()
    {
        try
        {
            var dir = _modManager.GetStatus().GameDirectory;
            if (!string.IsNullOrWhiteSpace(dir) && Directory.Exists(dir)) return dir;
        }
        catch { }
        return null;
    }

    private void ApplyHomeBgImage(string game, string sourcePath)
    {
        RunHomeBg(game, "正在转换图片…", () =>
        {
            HomeBackground.SetImage(game, sourcePath);
            return SpeedhackManager.IsGameRunning()
                ? "已换成这张图片：回到游戏主页就能看到（第一次启用要重启游戏）"
                : "已换成这张图片，下次启动游戏生效";
        });
    }

    private void ApplyHomeBgVideo(string game, string sourcePath)
    {
        RunHomeBg(game, "正在复制视频…", () =>
        {
            HomeBackground.SetVideo(game, sourcePath);
            return "已换成这段视频，重启游戏后生效";
        });
    }

    private void HandleHomeBackgroundMessage(string type, JsonElement root)
    {
        var game = ResolveHomeBgGameDirectory();
        if (game == null)
        {
            if (type == "homeBgGetStatus") Post(new { type = "homeBgStatus", payload = new { gameDirectory = "" } });
            else Post(new { type = "error", message = "还没有选择游戏目录" });
            return;
        }

        switch (type)
        {
            case "homeBgGetStatus":
                PushHomeBgStatus(game);
                break;

            case "homeBgPickMedia":
                {
                    var imgExts = string.Join(";", HomeBackgroundService.ImageExtensions.Select(e => "*" + e));
                    var vidExts = string.Join(";", HomeBackgroundService.VideoExtensions.Select(e => "*" + e));
                    var allExts = $"{imgExts};{vidExts}";
                    var dialog = new OpenFileDialog
                    {
                        Title = "选择主页背景图片或视频",
                        Filter = $"图片与视频 ({allExts})|{allExts}|图片 ({imgExts})|{imgExts}|视频 ({vidExts})|{vidExts}|所有文件 (*.*)|*.*",
                        CheckFileExists = true
                    };
                    if (dialog.ShowDialog(this) != true) break;
                    var selectedPath = dialog.FileName;
                    var ext = Path.GetExtension(selectedPath).ToLowerInvariant();
                    if (HomeBackgroundService.VideoExtensions.Contains(ext))
                    {
                        ApplyHomeBgVideo(game, selectedPath);
                    }
                    else if (HomeBackgroundService.ImageExtensions.Contains(ext))
                    {
                        var current = HomeBackground.GetStatus(game);
                        if (current.Mode == "video")
                        {
                            var token = Guid.NewGuid().ToString("N");
                            _pendingHomeBgImage = (token, game, selectedPath);
                            Post(new
                            {
                                type = "homeBgConfirmImageReplace",
                                payload = new
                                {
                                    token,
                                    fileName = Path.GetFileName(selectedPath),
                                    videoFile = current.VideoFile,
                                    gameRunning = current.GameRunning
                                }
                            });
                        }
                        else
                        {
                            ApplyHomeBgImage(game, selectedPath);
                        }
                    }
                    else
                    {
                        Post(new { type = "error", message = "不支持的文件格式，请选择常见图片或 mp4 / webm 视频" });
                    }
                }
                break;

            case "homeBgConfirmImageReplace":
                {
                    var token = root.TryGetProperty("token", out var tokEl) ? tokEl.GetString() : null;
                    if (_pendingHomeBgImage is not { } pending || string.IsNullOrEmpty(token) || pending.Token != token)
                    {
                        Post(new { type = "error", message = "替换确认已过期，请重新选择图片" });
                        break;
                    }
                    _pendingHomeBgImage = null;
                    if (!string.Equals(pending.Game, game, StringComparison.OrdinalIgnoreCase))
                    {
                        Post(new { type = "error", message = "当前游戏目录已切换，请重新选择图片" });
                        break;
                    }
                    ApplyHomeBgImage(game, pending.FilePath);
                }
                break;

            case "homeBgPickImage":
                {
                    var exts = string.Join(";", HomeBackgroundService.ImageExtensions.Select(e => "*" + e));
                    var dialog = new OpenFileDialog { Title = "选择主页背景图片", Filter = $"图片 ({exts})|{exts}|所有文件 (*.*)|*.*" };
                    if (dialog.ShowDialog(this) != true) break;
                    ApplyHomeBgImage(game, dialog.FileName);
                }
                break;

            case "homeBgPickVideo":
                {
                    var exts = string.Join(";", HomeBackgroundService.VideoExtensions.Select(e => "*" + e));
                    var dialog = new OpenFileDialog { Title = "选择主页背景视频", Filter = $"视频 ({exts})|{exts}|所有文件 (*.*)|*.*" };
                    if (dialog.ShowDialog(this) != true) break;
                    ApplyHomeBgVideo(game, dialog.FileName);
                }
                break;

            case "homeBgSetHideTheme":
                {
                    var hide = root.TryGetProperty("hide", out var h) && h.GetBoolean();
                    RunHomeBg(game, null, () =>
                    {
                        HomeBackground.SetHideThemeVideo(game, hide);
                        return hide ? "已设置：隐藏主题自带的背景动画" : "已设置：保留主题自带的背景动画";
                    });
                }
                break;

            case "homeBgRestore":
                RunHomeBg(game, null, () =>
                {
                    HomeBackground.RestoreDefault(game);
                    return "已恢复游戏默认背景，重启游戏后生效（你设置的背景文件还留着）";
                });
                break;

            case "homeBgOpenFolder":
                {
                    var dir = HomeBackgroundService.ModDirectory(game);
                    if (Directory.Exists(dir)) Process.Start(new ProcessStartInfo { FileName = dir, UseShellExecute = true });
                    else Post(new { type = "error", message = "还没有装过主页背景模组" });
                }
                break;

            case "homeBgExport":
                {
                    ResourcePackageMetadata? meta = null;
                    if (root.TryGetProperty("metadata", out var metaEl) && metaEl.ValueKind == JsonValueKind.Object)
                    {
                        meta = JsonSerializer.Deserialize<ResourcePackageMetadata>(
                            metaEl.GetRawText(), ResourcePackageManifestWriter.JsonOptions);
                    }
                    var fileName = string.IsNullOrWhiteSpace(meta?.Id) ? "home-background" : meta!.Id;
                    var dialog = new SaveFileDialog
                    {
                        Title = "导出主页背景资源包（含 resource.json）",
                        Filter = "主页背景资源包 ZIP (*.zip)|*.zip",
                        DefaultExt = ".zip",
                        AddExtension = true,
                        FileName = $"{fileName}-{ResourcePackageManifestWriter.NormalizeVersion(meta?.Version)}.zip"
                    };
                    if (dialog.ShowDialog(this) != true) break;
                    var dest = dialog.FileName;
                    RunHomeBg(game, "正在打包主页背景…", () =>
                    {
                        HomeBackground.ExportPackageZip(game, dest, meta);
                        return "主页背景资源包已导出（含 resource.json 与许可证），可直接上传市场";
                    });
                }
                break;
        }
    }

    /// <summary>改文件的操作放到后台：转换大图、复制视频可能要一两秒。一次只做一件。</summary>
    private void RunHomeBg(string game, string? busyMessage, Func<string> work)
    {
        if (_homeBgBusy) { Post(new { type = "error", message = "上一个操作还没完成" }); return; }
        _homeBgBusy = true;
        if (busyMessage != null) Post(new { type = "homeBgBusy", payload = new { busy = true, message = busyMessage } });
        _ = Task.Run(() =>
        {
            try
            {
                var message = work();
                _skinsLogger.LogInformation("主页背景操作完成：{Message}", message);
                Post(new { type = "toast", message });
            }
            catch (Exception ex)
            {
                _skinsLogger.LogError(ex, "主页背景操作失败：{Message}", ex.Message);
                Post(new { type = "error", message = "主页背景：" + ex.Message });
            }
            finally
            {
                _homeBgBusy = false;
                Post(new { type = "homeBgBusy", payload = new { busy = false, message = "" } });
                PushHomeBgStatus(game);
            }
        });
    }

    private void PushHomeBgStatus(string game)
    {
        try
        {
            Post(new { type = "homeBgStatus", payload = HomeBackground.GetStatus(game) });
        }
        catch (Exception ex)
        {
            Post(new { type = "error", message = "读取主页背景状态失败：" + ex.Message });
        }
    }
}
