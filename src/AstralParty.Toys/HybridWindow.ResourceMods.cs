using System.IO;
using System.Text.Json;
using AstralParty.Toys.Services;
using AstralParty.Toys.Services.Skins;
using Microsoft.Win32;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private int _resourceModStatusRequest;
    private int _resourceModOpSeq;
    private bool _resourceModBusy;
    private CancellationTokenSource? _resourceModCts;
    private bool _resourceModPaused;

    private string ResourceModGameDirectory() => _modManager.ResolveGameDirectory() ?? "";

    private void PostResourceModProgressFinished()
    {
        Interlocked.Increment(ref _resourceModOpSeq);
        Post(new { type = "resourceModsProgress", payload = new { phase = "done", percent = 100, task = "已结束", paused = false, canPause = false, canCancel = false } });
        PostResourceModOperation(false, "");
    }

    private void PostResourceModOperation(bool active, string title, string detail = "", bool canCancel = false, int? percent = null)
    {
        if (!active)
            Interlocked.Increment(ref _resourceModOpSeq);
        Post(new { type = "resourceModsOperation", payload = new { active, title, detail, percent, canCancel } });
    }

    private IProgress<ResourceModProgress> CreateResourceModProgress(string title, int opSeq) =>
        new Progress<ResourceModProgress>(value =>
        {
            if (opSeq != Volatile.Read(ref _resourceModOpSeq)) return;
            if (!string.IsNullOrWhiteSpace(value.LogMessage))
                _skinsLogger.LogInformation("[Bundle:{Phase} {Percent}%] {LogMessage}", value.Phase, value.Percent, value.LogMessage);
            Post(new { type = "resourceModsProgress", payload = value });
            Post(new
            {
                type = "resourceModsOperation",
                payload = new
                {
                    active = value.Phase is not ("done" or "cancelled"),
                    title,
                    detail = string.IsNullOrWhiteSpace(value.Detail) ? value.Task : $"{value.Task} · {value.Detail}",
                    percent = value.Percent,
                    canCancel = value.CanCancel
                }
            });
        });

    private void HandleResourceModPause(JsonElement root)
    {
        if (!_resourceModBusy) return;
        var paused = root.TryGetProperty("paused", out var value) && value.GetBoolean();
        _resourceModPaused = paused;
        _resourceModManager.SetPaused(paused);
        Post(new { type = "resourceModsPaused", paused });
    }

    private void HandleResourceModCancel()
    {
        if (!_resourceModBusy) return;
        _resourceModManager.SetPaused(false);
        _resourceModPaused = false;
        Post(new { type = "resourceModsPaused", paused = false });
        _resourceModCts?.Cancel();
    }

    private async Task PushResourceModStatusAsync()
    {
        var request = ++_resourceModStatusRequest;
        try
        {
            var directory = ResourceModGameDirectory();
            var status = await Task.Run(() => _resourceModManager.GetStatus(directory));
            if (request == _resourceModStatusRequest)
                Post(new { type = "resourceModsStatus", payload = status });
        }
        catch (Exception ex)
        {
            if (request == _resourceModStatusRequest)
                Post(new { type = "error", message = "读取资源模组状态失败：" + ex.Message });
        }
    }

    private async void HandleResourceModImport()
    {
        if (_resourceModBusy)
        {
            Post(new { type = "toast", message = "资源模组操作正在进行，请稍候。" });
            return;
        }

        var directory = ResourceModGameDirectory();
        if (directory.Length == 0)
        {
            Post(new { type = "toast", message = "尚未选择有效的游戏目录，请先在「模组管理」里选择。" });
            return;
        }

        var dialog = new OpenFileDialog
        {
            Title = "导入 Bundle 资源包 (ZIP)",
            Filter = "Bundle 资源包 (*.zip)|*.zip|所有文件 (*.*)|*.*",
            CheckFileExists = true
        };
        if (dialog.ShowDialog(this) != true) return;

        await ImportResourceModZipAsync(directory, dialog.FileName);
    }

    private async Task ImportResourceModZipAsync(string directory, string zipPath)
    {
        _resourceModBusy = true;
        _resourceModPaused = false;
        _resourceModCts = new CancellationTokenSource();
        var opSeq = Interlocked.Increment(ref _resourceModOpSeq);
        var progress = CreateResourceModProgress("正在导入 Bundle 资源包", opSeq);
        PostResourceModOperation(true, "正在导入 Bundle 资源包", Path.GetFileName(zipPath), canCancel: true);
        try
        {
            var result = await Task.Run(() => _resourceModManager.Import(directory, zipPath, progress, _resourceModCts.Token));
            var package = result.Package;
            var matched = result.Applied
                ? $"已应用 {result.Redirects} 处资源替换。"
                : result.ApplyError is { Length: > 0 }
                    ? "自动应用失败：" + result.ApplyError
                    : result.PendingReason ?? "安装完成，等待应用。";
            var unsupported = package.Unsupported.Count > 0 ? $" {package.Unsupported.Count} 项暂不支持。" : "";
            var issues = result.ApplyErrors > 0 ? $" {result.ApplyErrors} 条引擎错误未生效。" : result.ApplyWarnings > 0 ? $" {result.ApplyWarnings} 条警告。" : "";
            _skinsLogger.LogInformation("导入 Bundle 资源包完成：{Name}, files={Files}, applied={Applied}, redirects={Redirects}",
                package.Name, package.FileCount, result.Applied, result.Redirects);
            Post(new
            {
                type = "toast",
                message = $"已安装「{package.Name}」：{package.FileCount} 个文件。{matched}{issues}{unsupported}"
            });
        }
        catch (OperationCanceledException)
        {
            _skinsLogger.LogInformation("用户取消导入 Bundle 资源包");
            Post(new { type = "toast", message = "已取消导入，游戏资源已恢复原状。" });
        }
        catch (Exception ex)
        {
            _skinsLogger.LogError(ex, "导入 Bundle 资源包失败：{Message}", ex.Message);
            Post(new { type = "toast", message = "导入 Bundle 资源包失败：" + ex.Message });
        }
        finally
        {
            _resourceModBusy = false;
            _resourceModPaused = false;
            _resourceModCts?.Dispose();
            _resourceModCts = null;
            _resourceModManager.SetPaused(false);
            PostResourceModProgressFinished();
            await PushResourceModStatusAsync();
        }
    }

    private void HandleResourceModGetMeta(JsonElement root)
    {
        if (!root.TryGetProperty("id", out var idEl) || idEl.GetString() is not { Length: > 0 } id) return;
        var directory = ResourceModGameDirectory();
        if (directory.Length == 0) return;
        try
        {
            var meta = _resourceModManager.GetPackageMetadata(directory, id);
            Post(new { type = "resourceModMeta", payload = new { ok = true, id, metadata = meta } });
        }
        catch (Exception ex)
        {
            Post(new { type = "resourceModMeta", payload = new { ok = false, id, error = ex.Message } });
        }
    }

    private async void HandleResourceModSaveMeta(JsonElement root)
    {
        if (!root.TryGetProperty("id", out var idEl) || idEl.GetString() is not { Length: > 0 } id) return;
        var directory = ResourceModGameDirectory();
        if (directory.Length == 0) return;
        try
        {
            if (!root.TryGetProperty("metadata", out var metaEl))
                throw new InvalidOperationException("缺少包信息数据。");
            var meta = JsonSerializer.Deserialize<ResourcePackageMetadata>(metaEl.GetRawText(), ResourcePackageManifestWriter.JsonOptions)
                       ?? throw new InvalidOperationException("包信息格式无效。");
            var saved = _resourceModManager.SavePackageMetadata(directory, id, meta);
            Post(new { type = "resourceModMetaSaved", payload = new { ok = true, id, metadata = saved } });
            Post(new { type = "toast", message = "已更新 Bundle 包信息（含 resource.json 与许可证）。" });
            await PushResourceModStatusAsync();
        }
        catch (Exception ex)
        {
            Post(new { type = "resourceModMetaSaved", payload = new { ok = false, id, error = ex.Message } });
            Post(new { type = "toast", message = "保存包信息失败：" + ex.Message });
        }
    }

    private async void HandleResourceModExport(JsonElement root)
    {
        if (!root.TryGetProperty("id", out var idEl) || idEl.GetString() is not { Length: > 0 } id) return;
        var directory = ResourceModGameDirectory();
        if (directory.Length == 0) return;
        try
        {
            ResourcePackageMetadata? overrideMeta = null;
            if (root.TryGetProperty("metadata", out var metaEl) && metaEl.ValueKind == JsonValueKind.Object)
            {
                overrideMeta = JsonSerializer.Deserialize<ResourcePackageMetadata>(
                    metaEl.GetRawText(), ResourcePackageManifestWriter.JsonOptions);
            }

            var currentMeta = overrideMeta ?? _resourceModManager.GetPackageMetadata(directory, id);
            var suggestedName = string.IsNullOrWhiteSpace(currentMeta.Id) ? id : currentMeta.Id;
            var save = new SaveFileDialog
            {
                Title = "导出 Bundle 资源包（含 resource.json）",
                Filter = "Bundle 资源包 ZIP (*.zip)|*.zip",
                DefaultExt = ".zip",
                AddExtension = true,
                FileName = $"{suggestedName}-{ResourcePackageManifestWriter.NormalizeVersion(currentMeta.Version)}.zip"
            };
            if (save.ShowDialog(this) != true) return;

            var destPath = save.FileName;
            await Task.Run(() => _resourceModManager.ExportPackageZip(directory, id, destPath, overrideMeta));
            _skinsLogger.LogInformation("导出 Bundle 资源包：{Id} -> {Path}", id, destPath);
            Post(new { type = "toast", message = "Bundle 资源包已导出（已自动写入 resource.json 与许可证信息），可直接上传至市场。" });
            await PushResourceModStatusAsync();
        }
        catch (Exception ex)
        {
            _skinsLogger.LogError(ex, "导出 Bundle 资源包失败：{Message}", ex.Message);
            Post(new { type = "toast", message = "导出 Bundle 资源包失败：" + ex.Message });
        }
    }

    private async void HandleResourceModApply()
    {
        if (_resourceModBusy) return;
        var directory = ResourceModGameDirectory();
        if (directory.Length == 0)
        {
            Post(new { type = "toast", message = "尚未选择有效的游戏目录。" });
            return;
        }

        _resourceModBusy = true;
        _resourceModPaused = false;
        _resourceModCts = new CancellationTokenSource();
        var opSeq = Interlocked.Increment(ref _resourceModOpSeq);
        var progress = CreateResourceModProgress("正在应用 Bundle 资源包", opSeq);
        PostResourceModOperation(true, "正在应用 Bundle 资源包", "准备 catalog 备份", canCancel: true);
        try
        {
            _skinsLogger.LogInformation("用户触发应用 Bundle 资源包：{Dir}", directory);
            var result = await Task.Run(() => _resourceModManager.Apply(directory, progress, _resourceModCts.Token, "apply"));
            var issues = result.Errors > 0 ? $" {result.Errors} 条引擎错误未生效。" : result.Warnings > 0 ? $" {result.Warnings} 条警告。" : "";
            Post(new { type = "toast", message = $"已写入游戏资源：{result.Bundles} 个模组，{result.Redirects} 处资源替换（资源版本 {result.CatalogVersion}）。{issues}" });
        }
        catch (OperationCanceledException)
        {
            _skinsLogger.LogInformation("用户取消应用 Bundle 资源包");
            Post(new { type = "toast", message = "已取消应用，游戏资源已恢复原状。" });
        }
        catch (Exception ex)
        {
            _skinsLogger.LogError(ex, "应用 Bundle 资源包失败：{Message}", ex.Message);
            Post(new { type = "toast", message = "应用失败：" + ex.Message });
        }
        finally
        {
            _resourceModBusy = false;
            _resourceModPaused = false;
            _resourceModCts.Dispose();
            _resourceModCts = null;
            _resourceModManager.SetPaused(false);
            PostResourceModProgressFinished();
            await PushResourceModStatusAsync();
        }
    }

    private async void HandleResourceModRestore()
    {
        if (_resourceModBusy) return;
        var directory = ResourceModGameDirectory();
        if (directory.Length == 0) return;

        _resourceModBusy = true;
        _resourceModPaused = false;
        _resourceModCts = new CancellationTokenSource();
        var opSeq = Interlocked.Increment(ref _resourceModOpSeq);
        var progress = CreateResourceModProgress("正在还原官方资源", opSeq);
        PostResourceModOperation(true, "正在还原官方资源", "准备写回 catalog 备份", canCancel: false);
        try
        {
            _skinsLogger.LogInformation("用户触发还原官方资源：{GameDir}", directory);
            await Task.Run(() => _resourceModManager.Restore(directory, progress, _resourceModCts.Token));
            _skinsLogger.LogInformation("已还原官方游戏资源：{GameDir}", directory);
            Post(new { type = "toast", message = "已还原官方资源，重启游戏后生效。" });
        }
        catch (Exception ex)
        {
            _skinsLogger.LogError(ex, "还原官方游戏资源失败：{GameDir}", directory);
            Post(new { type = "toast", message = "恢复失败：" + ex.Message });
        }
        finally
        {
            _resourceModBusy = false;
            _resourceModPaused = false;
            _resourceModCts.Dispose();
            _resourceModCts = null;
            PostResourceModProgressFinished();
            await PushResourceModStatusAsync();
        }
    }

    private async void HandleResourceModToggle(JsonElement root)
    {
        if (_resourceModBusy) return;
        if (!root.TryGetProperty("id", out var idElement) || idElement.GetString() is not { Length: > 0 } id) return;
        var enabled = root.TryGetProperty("enabled", out var enabledElement) && enabledElement.GetBoolean();
        var name = root.TryGetProperty("name", out var nameElement) ? nameElement.GetString() ?? "" : "";
        var directory = ResourceModGameDirectory();
        if (directory.Length == 0) return;

        _resourceModBusy = true;
        _resourceModPaused = false;
        _resourceModCts = new CancellationTokenSource();
        var opSeq = Interlocked.Increment(ref _resourceModOpSeq);
        var title = enabled ? "正在启用 Bundle 资源包" : "正在停用 Bundle 资源包";
        var progress = CreateResourceModProgress(title, opSeq);
        PostResourceModOperation(true, title, name, canCancel: true);
        try
        {
            _skinsLogger.LogInformation("用户切换 Bundle 资源包：{Id} ({Name}), enabled={Enabled}", id, name, enabled);
            await Task.Run(() => _resourceModManager.SetEnabled(directory, id, enabled, progress, _resourceModCts.Token));
            Post(new { type = "toast", message = enabled ? "已启用该 Bundle 资源包。" : "已停用该 Bundle 资源包。" });
        }
        catch (OperationCanceledException)
        {
            _skinsLogger.LogInformation("用户取消切换 Bundle 资源包：{Id}", id);
            Post(new { type = "toast", message = "已取消，资源包保持原状态。" });
        }
        catch (Exception ex)
        {
            _skinsLogger.LogError(ex, "切换 Bundle 资源包失败：{Id}, enabled={Enabled}", id, enabled);
            Post(new { type = "toast", message = "切换失败：" + ex.Message });
        }
        finally
        {
            _resourceModBusy = false;
            _resourceModPaused = false;
            _resourceModCts.Dispose();
            _resourceModCts = null;
            _resourceModManager.SetPaused(false);
            PostResourceModProgressFinished();
            await PushResourceModStatusAsync();
        }
    }

    private async void HandleResourceModDelete(JsonElement root)
    {
        if (_resourceModBusy) return;
        if (!root.TryGetProperty("id", out var idElement) || idElement.GetString() is not { Length: > 0 } id) return;
        var name = root.TryGetProperty("name", out var nameElement) ? nameElement.GetString() ?? "" : "";
        var directory = ResourceModGameDirectory();
        if (directory.Length == 0) return;

        _resourceModBusy = true;
        _resourceModPaused = false;
        _resourceModCts = new CancellationTokenSource();
        var opSeq = Interlocked.Increment(ref _resourceModOpSeq);
        var progress = CreateResourceModProgress("正在删除 Bundle 资源包", opSeq);
        PostResourceModOperation(true, "正在删除 Bundle 资源包", name, canCancel: true);
        try
        {
            _skinsLogger.LogInformation("用户删除 Bundle 资源包：{Id} ({Name})", id, name);
            await Task.Run(() => _resourceModManager.Remove(directory, id, progress, _resourceModCts.Token));
            Post(new { type = "toast", message = "已删除该 Bundle 资源包。" });
        }
        catch (OperationCanceledException)
        {
            _skinsLogger.LogInformation("用户取消删除 Bundle 资源包：{Id}", id);
            Post(new { type = "toast", message = "已取消删除，资源包保持原状态。" });
        }
        catch (Exception ex)
        {
            _skinsLogger.LogError(ex, "删除 Bundle 资源包失败：{Id}", id);
            Post(new { type = "toast", message = "删除失败：" + ex.Message });
        }
        finally
        {
            _resourceModBusy = false;
            _resourceModPaused = false;
            _resourceModCts.Dispose();
            _resourceModCts = null;
            _resourceModManager.SetPaused(false);
            PostResourceModProgressFinished();
            await PushResourceModStatusAsync();
        }
    }

    private void HandleResourceModOpenFolder()
    {
        var directory = ResourceModGameDirectory();
        if (directory.Length == 0) return;
        try
        {
            var store = _resourceModManager.GetStoreDirectory(directory);
            Directory.CreateDirectory(store);
            ModManager.OpenInExplorer(store);
        }
        catch (Exception ex)
        {
            Post(new { type = "toast", message = "打开目录失败：" + ex.Message });
        }
    }
}
