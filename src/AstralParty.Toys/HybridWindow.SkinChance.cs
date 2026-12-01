using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using AstralParty.Toys.Services.Modding;
using AstralParty.Toys.Services.Skins;
using Microsoft.Win32;

namespace AstralParty.Toys;

/// <summary>「自定义 → 战损立绘」：第三方模组 SkinChanceMod（TenkinMori，市场安装）的设置页。</summary>
public partial class HybridWindow
{
    private SkinChanceService? _skinChance;
    private bool _skinChanceBusy;

    private SkinChanceService SkinChance => _skinChance ??= new SkinChanceService(
        _modManager,
        CreateRollbackJournal(),
        Path.Combine(_appDirectory, "Protocol"),
        Path.Combine(_appDirectory, "GameData"));

    private string? ResolveSkinChanceGameDirectory()
    {
        try
        {
            var dir = _modManager.GetStatus().GameDirectory;
            if (!string.IsNullOrWhiteSpace(dir) && Directory.Exists(dir)) return dir;
        }
        catch
        {
        }
        return null;
    }

    private void HandleSkinChanceMessage(string type, JsonElement root)
    {
        if (ActiveMobileTarget() is not null)
        {
            Post(new { type = "error", message = "战损立绘目前只支持本机游戏目录（设备上的加载器目录要靠 Shizuku 写，且没有 F12）。" });
            return;
        }

        var game = ResolveSkinChanceGameDirectory();
        if (game is null)
        {
            if (type == "skinChanceGet")
                Post(new { type = "skinChanceState", payload = new SkinChanceState() });
            else
                Post(new { type = "error", message = "还没有选择游戏目录。" });
            return;
        }

        try
        {
            switch (type)
            {
                case "skinChanceGet":
                    PushSkinChanceState(game);
                    break;

                case "skinChanceDetail":
                    PushSkinChanceDetail(game, ReadScString(root, "folder"));
                    break;

                case "skinChancePickImage":
                    PickSkinChanceImage(game, ReadScString(root, "folder"), ReadScInt(root, "index"));
                    break;

                case "skinChanceSetStage":
                    RunSkinChanceDetail(game, "正在保存档位…", () => SkinChance.UpdateStage(
                        game,
                        RequiredScFolder(root),
                        RequiredScIndex(root),
                        ReadScNullableInt(root, "hpPercent"),
                        ReadScNullableDouble(root, "scale"),
                        ReadScNullableDouble(root, "offsetX"),
                        ReadScNullableDouble(root, "offsetY")),
                        "档位已保存，游戏里 2 秒内热重载生效。");
                    break;

                case "skinChanceResetStage":
                    RunSkinChanceDetail(game, null, () => SkinChance.ResetStage(
                        game, RequiredScFolder(root), RequiredScIndex(root)),
                        "已恢复这一档为游戏原图。");
                    break;

                case "skinChanceSaveRaw":
                    RunSkinChanceDetail(game, null, () => SkinChance.SaveRawConfig(
                        game, RequiredScFolder(root), ReadScString(root, "json")), "JSON 已保存，游戏里 2 秒内热重载生效。");
                    break;

                case "skinChanceSetRoot":
                    RunSkinChanceState(game, "正在保存设置…", () => SkinChance.SetRootOptions(
                        game,
                        ReadScNullableBool(root, "enabled"),
                        ReadScNullableBool(root, "hideFightVideo"),
                        ReadScNullableInt(root, "reloadSeconds"),
                        ReadScNullableString(root, "editKey")),
                        "设置已保存，游戏里 2 秒内热重载生效。");
                    break;

                case "skinChanceToggle":
                    RunSkinChanceState(game, null, () => SkinChance.SetEnabled(game, ReadScBool(root, "enabled")),
                        ReadScBool(root, "enabled") ? "已启用战损立绘（重启游戏后加载）。" : "已停用战损立绘（重启游戏后不再加载）。");
                    break;

                case "skinChanceOpenFolder":
                    OpenSkinChanceFolder(game, ReadScString(root, "folder"));
                    break;

                case "skinChanceCheckUpdate":
                    _ = CheckSkinChanceUpdateAsync();
                    break;
            }
        }
        catch (Exception ex)
        {
            _skinsLogger.LogError(ex, "战损立绘操作失败：{Message}", ex.Message);
            Post(new { type = "error", message = "战损立绘：" + ex.Message });
        }
    }

    private void PushSkinChanceState(string game)
    {
        try
        {
            Post(new { type = "skinChanceState", payload = SkinChance.GetState(game) });
        }
        catch (Exception ex)
        {
            Post(new { type = "error", message = "读取战损立绘状态失败：" + ex.Message });
        }
    }

    private void PushSkinChanceDetail(string game, string folder)
    {
        if (string.IsNullOrWhiteSpace(folder))
        {
            Post(new { type = "error", message = "缺少要查看的皮肤文件夹。" });
            return;
        }
        try
        {
            Post(new { type = "skinChanceDetailState", payload = SkinChance.GetSkin(game, folder) });
        }
        catch (Exception ex)
        {
            Post(new { type = "error", message = "读取皮肤配置失败：" + ex.Message });
        }
    }

    /// <summary>操作只动一张皮肤：成功后回推详情（缩略图）与整页状态（统计/列表）。</summary>
    private void RunSkinChanceDetail(string game, string? busyMessage, Func<SkinChanceSkinInfo> work, string successMessage)
    {
        if (_skinChanceBusy)
        {
            Post(new { type = "toast", message = "上一个操作还没完成" });
            return;
        }
        _skinChanceBusy = true;
        if (busyMessage is not null) Post(new { type = "skinChanceBusy", payload = new { busy = true, message = busyMessage } });
        _ = Task.Run(() =>
        {
            try
            {
                var detail = work();
                Post(new { type = "skinChanceDetailState", payload = detail });
                Post(new { type = "toast", message = successMessage });
            }
            catch (Exception ex)
            {
                Post(new { type = "error", message = "战损立绘：" + ex.Message });
            }
            finally
            {
                _skinChanceBusy = false;
                Post(new { type = "skinChanceBusy", payload = new { busy = false, message = "" } });
                PushSkinChanceState(game);
            }
        });
    }

    private void RunSkinChanceState(string game, string? busyMessage, Func<object> work, string successMessage)
    {
        if (_skinChanceBusy)
        {
            Post(new { type = "toast", message = "上一个操作还没完成" });
            return;
        }
        _skinChanceBusy = true;
        if (busyMessage is not null) Post(new { type = "skinChanceBusy", payload = new { busy = true, message = busyMessage } });
        _ = Task.Run(() =>
        {
            try
            {
                work();
                Post(new { type = "toast", message = successMessage });
            }
            catch (Exception ex)
            {
                Post(new { type = "error", message = "战损立绘：" + ex.Message });
            }
            finally
            {
                _skinChanceBusy = false;
                Post(new { type = "skinChanceBusy", payload = new { busy = false, message = "" } });
                PushSkinChanceState(game);
            }
        });
    }

    private void PickSkinChanceImage(string game, string? folder, int index)
    {
        if (string.IsNullOrWhiteSpace(folder))
        {
            Post(new { type = "error", message = "请先选择一张皮肤。" });
            return;
        }
        if (_skinChanceBusy)
        {
            Post(new { type = "toast", message = "上一个操作还没完成" });
            return;
        }

        var extensions = string.Join(";", SkinChanceService.SupportedImageExtensions.Select(ext => "*" + ext));
        var dialog = new OpenFileDialog
        {
            Title = "选择战损立绘贴图",
            Filter = $"图片 ({extensions})|{extensions}|所有文件 (*.*)|*.*"
        };
        if (dialog.ShowDialog(this) != true) return;

        RunSkinChanceDetail(game, "正在转换贴图…", () => SkinChance.SetStageImage(game, folder, index, dialog.FileName),
            "贴图已换好，游戏里 2 秒内热重载生效。");
    }

    private void OpenSkinChanceFolder(string game, string? folder)
    {
        try
        {
            var path = SkinChance.FolderPath(game, folder);
            if (!Directory.Exists(path))
            {
                Post(new { type = "error", message = "这个皮肤文件夹还没有建好：先导入一张贴图或调整一次档位，它会自动创建。" });
                return;
            }
            Process.Start(new ProcessStartInfo { FileName = path, UseShellExecute = true });
        }
        catch (Exception ex)
        {
            Post(new { type = "error", message = "打开皮肤文件夹失败：" + ex.Message });
        }
    }

    private async Task CheckSkinChanceUpdateAsync()
    {
        if (!RequireWorkshopConsent()) return;
        try
        {
            var detail = await _workshopService.GetDetailAsync(
                WorkshopBaseUrl, SkinChanceService.ModId, _libraryService.Settings.Language);
            Post(new
            {
                type = "skinChanceMarket",
                payload = new SkinChanceMarketInfo
                {
                    LatestVersion = detail.LatestVersion,
                    UpdatedAt = detail.UpdatedAt,
                    Author = detail.Author,
                    License = detail.License,
                    RepositoryUrl = detail.RepositoryUrl
                }
            });
        }
        catch (Exception ex)
        {
            Post(new
            {
                type = "skinChanceMarket",
                payload = new SkinChanceMarketInfo { Error = ex.Message }
            });
        }
    }

    // ------------------------------ JSON 读取 ------------------------------

    private static string ReadScString(JsonElement root, string name)
        => root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString() ?? ""
            : "";

    private static string? ReadScNullableString(JsonElement root, string name)
        => root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
            ? value.GetString()
            : null;

    private static bool ReadScBool(JsonElement root, string name)
        => root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.True;

    private static bool? ReadScNullableBool(JsonElement root, string name)
        => root.TryGetProperty(name, out var value) && value.ValueKind is JsonValueKind.True or JsonValueKind.False
            ? value.GetBoolean()
            : null;

    private static int ReadScInt(JsonElement root, string name)
        => root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out var number)
            ? number
            : -1;

    private static int? ReadScNullableInt(JsonElement root, string name)
        => root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out var number)
            ? number
            : null;

    private static double? ReadScNullableDouble(JsonElement root, string name)
        => root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Number && value.TryGetDouble(out var number)
            ? number
            : null;

    private static string RequiredScFolder(JsonElement root)
    {
        var folder = ReadScString(root, "folder");
        if (string.IsNullOrWhiteSpace(folder)) throw new InvalidOperationException("缺少皮肤文件夹。");
        return folder;
    }

    private static int RequiredScIndex(JsonElement root)
    {
        var index = ReadScInt(root, "index");
        if (index < 0) throw new InvalidOperationException("缺少档位下标。");
        return index;
    }
}
