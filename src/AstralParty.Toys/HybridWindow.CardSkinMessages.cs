using System.Text.Json;
using Microsoft.Web.WebView2.Core;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private async ValueTask<bool> HandleCardSkinMessageAsync(string? type, JsonElement root, CoreWebView2WebMessageReceivedEventArgs e)
    {
        switch (type)
        {
            case "skinsGetProfiles":
                PushSkinProfiles();
                break;
            case "skinsSetActive":
                if (root.TryGetProperty("name", out var sActiveElem) && sActiveElem.GetString() is { Length: > 0 } targetSkin)
                {
                    try
                    {
                        var gDir = RequireModGameDirectory();
                        _skinManager.SetActiveSkin(gDir, targetSkin);
                        _skinsLogger.LogInformation("切换卡面皮肤方案：{Skin}", targetSkin);
                        Post(new { type = "toast", message = $"已选择卡面方案：{(targetSkin == SkinManager.GameDefault ? "游戏默认" : targetSkin)}，完全退出并重启游戏后生效。" });
                        PushSkinProfiles();
                    }
                    catch (Exception ex)
                    {
                        _skinsLogger.LogError(ex, "切换卡面皮肤方案失败：{Skin}", targetSkin);
                        Post(new { type = "toast", message = $"切换方案失败：{ex.Message}" });
                    }
                }
                break;
            case "skinsDownloadDefault":
                await DownloadDefaultSkinsAsync(root.TryGetProperty("overwrite", out var skinOverwrite) && skinOverwrite.GetBoolean());
                break;
            case "skinsDefaultPackInfo":
                await PushDefaultSkinPackPlanAsync();
                break;
            case "skinsCancelDefaultPack":
                // 取消随时可用（包括动态卡面转换进行中）：下载写的是临时文件，取消不会动游戏目录。
                _skinDownloadCancel?.Cancel();
                break;
            case "skinsExportZip":
                HandleExportSkin(root, false);
                break;
            case "skinsExportConfirmed":
                HandleExportSkin(root, true);
                break;
            case "skinsImportLegacyZip":
                HandleLegacyCardSkinImport();
                break;
            case "skinsImportZip":
                HandleSkinImportZip();
                break;
            case "skinsOverviewInspect":
                HandleSkinsOverviewInspect(root, e.AdditionalObjects);
                break;
            case "skinsOverviewImport":
                HandleSkinsOverviewImport(root);
                break;
            case "skinsExportDefaults":
                HandleSkinsExportDefaults(root);
                break;
            case "skinsDuplicate":
                HandleSkinDuplicate(root);
                break;
            case "skinsUpdateMeta":
                if (root.TryGetProperty("name", out var sMetaElem) && sMetaElem.GetString() is { Length: > 0 } metaSkin)
                {
                    try
                    {
                        _skinManager.UpdateProfileMetadata(
                            RequireModGameDirectory(),
                            metaSkin,
                            root.TryGetProperty("displayName", out var sMetaDisplay) ? sMetaDisplay.GetString() ?? "" : "",
                            root.TryGetProperty("author", out var sMetaAuthor) ? sMetaAuthor.GetString() ?? "" : "",
                            root.TryGetProperty("description", out var sMetaDesc) ? sMetaDesc.GetString() ?? "" : "");
                        _skinsLogger.LogInformation("更新卡面皮肤方案信息：{Skin}", metaSkin);
                        Post(new { type = "toast", message = "方案信息已保存。" });
                        PushSkinProfiles();
                    }
                    catch (Exception ex)
                    {
                        _skinsLogger.LogError(ex, "保存卡面皮肤方案信息失败：{Skin}", metaSkin);
                        Post(new { type = "toast", message = $"保存方案信息失败：{ex.Message}" });
                    }
                }
                break;
            case "skinsDelete":
                if (root.TryGetProperty("name", out var sDelElem) && sDelElem.GetString() is { Length: > 0 } delSkin)
                {
                    try
                    {
                        var gDir = RequireModGameDirectory();
                        _skinManager.DeleteProfile(gDir, delSkin);
                        _skinsLogger.LogInformation("删除卡面皮肤方案：{Skin}", delSkin);
                        Post(new { type = "toast", message = $"已删除方案: {delSkin}" });
                        PushSkinProfiles();
                    }
                    catch (Exception ex)
                    {
                        _skinsLogger.LogError(ex, "删除卡面皮肤方案失败：{Skin}", delSkin);
                        Post(new { type = "toast", message = $"删除方案失败：{ex.Message}" });
                    }
                }
                break;
            case "skinsOpenFolder":
                try
                {
                    var sOpenName = root.TryGetProperty("name", out var sOpenElem) ? sOpenElem.GetString() : null;
                    var gDir = RequireModGameDirectory();
                    _skinManager.OpenFolder(gDir, sOpenName);
                }
                catch (Exception ex)
                {
                    Post(new { type = "toast", message = $"打开目录失败：{ex.Message}" });
                }
                break;
            case "skinsGetCards":
                if (root.TryGetProperty("name", out var sQueryElem) && sQueryElem.GetString() is { Length: > 0 } querySkin)
                {
                    try
                    {
                        var gDir = RequireModGameDirectory();
                        var cards = _skinManager.GetCards(gDir, querySkin);
                        Post(new { type = "skinsCards", payload = new { skinName = querySkin, cards } });
                    }
                    catch (Exception ex)
                    {
                        Post(new { type = "toast", message = $"获取卡面失败：{ex.Message}" });
                    }
                }
                break;
            case "skinsCropSave":
                HandleSaveSkinCrop(root);
                break;
            case "skinsCropCancel":
                if (_pendingSkinCrop is { } pending && root.TryGetProperty("token", out var cropToken) && cropToken.GetString() == pending.Token) _pendingSkinCrop = null;
                break;
            case "skinsPickCardAnimation":
                HandlePickCardAnimation(root);
                break;
            case "skinsAnimationCropSave":
                HandleSaveCardAnimationCrop(root);
                break;
            case "skinsAnimationCropCancel":
                if (_pendingCardAnimation is { } animationPending && root.TryGetProperty("token", out var animationToken) && animationToken.GetString() == animationPending.Token) _pendingCardAnimation = null;
                break;
            case "skinsAnimationCancel":
                _cardAnimationConversion?.Cancel();
                break;
            case "skinsRemoveCardAnimation":
                HandleRemoveCardAnimation(root);
                break;
            case "skinsPickAndReplaceCard":
                HandlePickAndReplaceCard(root);
                break;
            case "skinsRevertCard":
                HandleRevertCard(root);
                break;
            default:
                return false;
        }
        return true;
    }
}
