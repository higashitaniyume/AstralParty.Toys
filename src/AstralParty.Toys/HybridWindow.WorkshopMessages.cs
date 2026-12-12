using System.Text.Json;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private async ValueTask<bool> HandleWorkshopMessageAsync(string? type, JsonElement root)
    {
        switch (type)
        {
            case "workshopModVersions":
                ObserveTask(PushWorkshopModVersionsAsync(), _workshopLogger, "刷新工坊版本");
                break;
            case "workshopList":
                await HandleWorkshopListAsync(root);
                break;
            case "workshopConsent":
                HandleWorkshopConsent(root.TryGetProperty("accept", out var workshopConsentAccept)
                                      && workshopConsentAccept.GetBoolean());
                break;
            case "workshopDetail":
                if (root.TryGetProperty("id", out var workshopDetailId) &&
                    workshopDetailId.GetString() is { Length: > 0 } workshopDetailValue)
                    await HandleWorkshopDetailAsync(workshopDetailValue);
                break;
            case "workshopInstall":
                if (root.TryGetProperty("id", out var workshopInstallId) &&
                    workshopInstallId.GetString() is { Length: > 0 } workshopInstallValue)
                {
                    var workshopVersion = root.TryGetProperty("version", out var workshopVersionElement)
                        ? workshopVersionElement.GetString()
                        : null;
                    ObserveTask(HandleWorkshopInstallAsync(workshopInstallValue, workshopVersion), _workshopLogger, "安装工坊模组", notifyUser: true);
                }
                break;
            case "workshopCancelDownload":
                CancelWorkshopDownload();
                break;
            case "workshopStickers":
                await HandleWorkshopStickersAsync(root);
                break;
            case "workshopStickerCatalog":
                await HandleWorkshopStickerCatalogAsync();
                break;
            case "workshopStickerToggle":
                await HandleWorkshopStickerToggleAsync(root);
                break;
            case "workshopResourceStickers":
                await HandleWorkshopResourceStickersAsync(root);
                break;
            case "workshopResourceStickerToggle":
                await HandleWorkshopResourceStickerToggleAsync(root);
                break;
            case "workshopAuthor":
                if (root.TryGetProperty("slug", out var workshopAuthorSlug) &&
                    workshopAuthorSlug.GetString() is { Length: > 0 } authorSlugValue)
                    await HandleWorkshopAuthorAsync(authorSlugValue);
                break;
            case "workshopPostComment":
                await HandleWorkshopPostCommentAsync(root);
                break;
            case "workshopInstallConfirmAnswer":
                HandleWorkshopInstallConfirmAnswer(
                    root.TryGetProperty("accept", out var workshopAccept) && workshopAccept.GetBoolean());
                break;
            case "workshopResourceList":
                await HandleWorkshopResourceListAsync(root);
                break;
            case "workshopResourceDetail":
                if (root.TryGetProperty("id", out var resDetailId) &&
                    resDetailId.GetString() is { Length: > 0 } resDetailValue)
                    await HandleWorkshopResourceDetailAsync(resDetailValue);
                break;
            case "workshopResourceInstall":
                if (root.TryGetProperty("id", out var resInstallId) &&
                    resInstallId.GetString() is { Length: > 0 } resInstallValue)
                {
                    var resVersion = root.TryGetProperty("version", out var resVersionEl)
                        ? resVersionEl.GetString()
                        : null;
                    ObserveTask(HandleWorkshopResourceInstallAsync(resInstallValue, resVersion), _workshopLogger, "安装工坊资源", notifyUser: true);
                }
                break;
            case "workshopSetDownloadThreads":
                if (root.TryGetProperty("threads", out var threadsEl) && threadsEl.TryGetInt32(out var threadsVal))
                {
                    var cur = _libraryService.Settings;
                    _libraryService.SaveSettings(new Services.Replay.ReplayLibrarySettings
                    {
                        LibraryRoot = cur.LibraryRoot,
                        AutoMaintain = cur.AutoMaintain,
                        KeepInGame = cur.KeepInGame,
                        Language = cur.Language,
                        WorkshopUrl = cur.WorkshopUrl,
                        WorkshopConsentVersion = cur.WorkshopConsentVersion,
                        WorkshopConsentAt = cur.WorkshopConsentAt,
                        WorkshopDownloadThreads = Math.Clamp(threadsVal, 1, 16),
                        AutoCheckUpdates = cur.AutoCheckUpdates,
                        AutoDownloadUpdates = cur.AutoDownloadUpdates,
                        AutoInstallUpdates = cur.AutoInstallUpdates,
                        AutoChangelogPopup = cur.AutoChangelogPopup,
                        GitHubMirrorType = cur.GitHubMirrorType,
                        CustomGitHubMirrorUrl = cur.CustomGitHubMirrorUrl
                    });
                    Post(new { type = "librarySettings", payload = BuildLibrarySettingsPayload() });
                }
                break;
            default:
                return false;
        }
        return true;
    }
}
