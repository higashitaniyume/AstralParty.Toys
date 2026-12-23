namespace AstralParty.Toys;

public partial class HybridWindow
{
    private bool _loaderRecoveryBusy;
    private async Task HandleLoaderRecoveryAsync(bool restore, string? mirrorType = null, string? customMirrorUrl = null)
    {
        if (_loaderRecoveryBusy) return;
        if (restore && SpeedhackManager.IsGameRunning())
        {
            Post(new { type = "modRecoveryDone" });
            NotifyGameRunningBeforeLoaderUpdate("恢复加载器", new { type = "modRestoreLoader", mirrorType, customMirrorUrl });
            return;
        }
        _loaderRecoveryBusy = true;
        try
        {
            var directory = RequireModGameDirectory();
            var settings = _libraryService.Settings;
            var mirror = !string.IsNullOrEmpty(mirrorType) ? mirrorType : settings.GitHubMirrorType;
            var custom = customMirrorUrl ?? settings.CustomGitHubMirrorUrl;
            _modLogger.LogInformation("开始{Action}加载器：gameDir={GameDir}", restore ? "恢复" : "停用", directory);
            if (restore) Post(new { type = "modLoaderProgress", payload = new { phase = "verify", percent = -1, message = "正在恢复加载器…", active = true } });
            var message = restore
                ? await _modManager.RestoreLoaderAsync(directory, mirror, custom)
                : await Task.Run(() => _modManager.DisableLoader(directory));
            if (restore) Post(new { type = "modLoaderProgress", payload = new { phase = "done", percent = 100, message = "加载器已恢复", active = false } });
            _modLogger.LogInformation("加载器{Action}完成：{Message}", restore ? "恢复" : "停用", message);
            Post(new { type = "toast", message });
        }
        catch (Exception ex)
        {
            _modLogger.LogError(ex, "加载器{Action}失败：{Message}", restore ? "恢复" : "停用", ex.Message);
            if (restore) Post(new { type = "modLoaderProgress", payload = new { phase = "error", percent = -1, message = ex.Message, active = false } });
            Post(new { type = "error", message = ex.Message });
        }
        finally
        {
            _loaderRecoveryBusy = false;
            Post(new { type = "modRecoveryDone" });
            await PushModStatusAsync();
            _ = PushSpeedhackStatusAsync();
        }
    }
}
