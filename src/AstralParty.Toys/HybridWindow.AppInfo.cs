using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Windows;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;
using AstralParty.Toys.Models;
using AstralParty.Toys.Services;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    /// 自建构建也会带上提交号、构建配置、运行时等信息，不会只给一个孤零零的版本号。</summary>
    private void PostAppVersion(ModStatus? loaderStatus = null)
    {
        try
        {
            Post(new { type = "appVersion", payload = AppInfo.Get(loaderStatus) });
        }
        catch (Exception ex)
        {
            // 取版本信息失败不该影响任何功能，界面上就显示"版本未知"
            _appUpdateLogger.LogDebug(ex, "推送版本信息失败：{Message}", ex.Message);
        }
    }

    /// <summary>读取加载器安装状态后再推版本信息（文件 IO 放后台，避免阻塞界面启动）。</summary>
    private async Task PostAppVersionAsync()
    {
        ModStatus? status = null;
        try
        {
            status = await Task.Run(() => _modManager.GetStatus());
        }
        catch (Exception ex)
        {
            _appUpdateLogger.LogDebug(ex, "读取加载器版本状态失败：{Message}", ex.Message);
        }
        PostAppVersion(status);
    }

    private static readonly Lazy<string> CachedBundledAppChangelog = new(ReadBundledAppChangelog);
    private static readonly Lazy<string> CachedNormalizedAppChangelog = new(() =>
        UpdateChangelogService.NormalizeHeader(CachedBundledAppChangelog.Value, isLoader: false));
    private static readonly Lazy<string> CachedNormalizedLoaderChangelog = new(() =>
        UpdateChangelogService.NormalizeHeader(ModManager.BundledLoaderChangelog, isLoader: true));

    /// <summary>内嵌的工具箱 CHANGELOG.md（离线兜底；随程序集编译进来的版本，进程内只读取一次）。</summary>
    private static string BundledAppChangelog() => CachedBundledAppChangelog.Value;

    private static string ReadBundledAppChangelog()
    {
        try
        {
            var asm = typeof(HybridWindow).Assembly;
            using var stream = asm.GetManifestResourceStream("AstralParty.Toys.CHANGELOG.md");
            if (stream is null) return "";
            using var reader = new StreamReader(stream, System.Text.Encoding.UTF8);
            return reader.ReadToEnd();
        }
        catch (Exception ex)
        {
            ToysLog.Warn("changelog", $"读取内嵌更新日志失败：{ex.Message}");
            return "";
        }
    }

    /// <summary>把工具箱更新日志推给界面。策略：先经设置里的 GitHub 镜像去本仓库根拉
    /// CHANGELOG.md，拉不到退回内嵌版本。</summary>
    private async Task PostChangelogAsync()
    {
        string markdown;
        try
        {
            var settings = _libraryService.Settings;
            markdown = await ModManager.DownloadRepoChangelogAsync(
                ModManager.AppRepo, settings.GitHubMirrorType, settings.CustomGitHubMirrorUrl).ConfigureAwait(true);
            _appUpdateLogger.LogDebug("已拉取远端工具箱更新日志（{Length} 字符）", markdown.Length);
        }
        catch (Exception ex)
        {
            _appUpdateLogger.LogWarning("拉取远端工具箱更新日志失败，回退内嵌版本：{Message}", ex.Message);
            markdown = BundledAppChangelog();
        }
        markdown = UpdateChangelogService.NormalizeHeader(markdown, isLoader: false);
        Post(new { type = "changelog", payload = new { markdown } });
    }

    /// <summary>把加载器（CesiumLoader）的更新日志推给界面。策略：先经设置里的 GitHub 镜像去
    /// CesiumLoader 仓库根拉 CHANGELOG.md，拉不到退回内嵌的打包版本。</summary>
    private async Task PostLoaderChangelogAsync(bool fresh)
    {
        var embedded = UpdateChangelogService.NormalizeHeader(ModManager.BundledLoaderChangelog, isLoader: true);
        try
        {
            var settings = _libraryService.Settings;
            var text = await ModManager.DownloadRepoChangelogAsync(
                ModManager.LoaderRepo, settings.GitHubMirrorType, settings.CustomGitHubMirrorUrl).ConfigureAwait(true);
            text = UpdateChangelogService.NormalizeHeader(text, isLoader: true);
            _appUpdateLogger.LogDebug("已拉取远端加载器更新日志（{Length} 字符）", text.Length);
            Post(new { type = "loaderChangelog", payload = new { markdown = text, source = "github" } });
        }
        catch (Exception ex)
        {
            _appUpdateLogger.LogWarning("拉取远端加载器更新日志失败（hasEmbedded={HasEmbedded}）：{Message}",
                !string.IsNullOrWhiteSpace(embedded), ex.Message);
            // 联网失败：还有内嵌就退回内嵌，否则如实说读不到
            if (!string.IsNullOrWhiteSpace(embedded))
                Post(new { type = "loaderChangelog", payload = new { markdown = embedded, source = "bundled" } });
            else
                Post(new { type = "loaderChangelog", payload = new { markdown = "", source = "none", error = ex.Message } });
        }
    }

    /// <summary>复制版本信息到剪贴板（用 WPF 的剪贴板，比网页的 navigator.clipboard 在 file:// 下可靠）。</summary>
    private async Task CopyVersionInfoAsync()
    {
        try
        {
            ModStatus? status = null;
            try
            {
                status = await Task.Run(() => _modManager.GetStatus());
            }
            catch (Exception ex)
            {
                _appUpdateLogger.LogDebug(ex, "复制版本信息时读取加载器状态失败：{Message}", ex.Message);
            }
            Clipboard.SetText(AppInfo.Get(status).DetailText);
            _appUpdateLogger.LogInformation("已复制版本与环境信息到剪贴板");
            Post(new { type = "toast", message = "版本信息已复制到剪贴板" });
        }
        catch (Exception ex)
        {
            _appUpdateLogger.LogWarning(ex, "复制版本信息失败：{Message}", ex.Message);
            Post(new { type = "toast", message = $"复制失败：{ex.Message}" });
        }
    }

}
