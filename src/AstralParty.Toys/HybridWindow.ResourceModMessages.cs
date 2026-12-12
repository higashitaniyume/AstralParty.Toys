using System.Text.Json;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private async ValueTask<bool> HandleResourceModMessageAsync(string? type, JsonElement root)
    {
        switch (type)
        {
            case "resourceModsStatus":
                await PushResourceModStatusAsync();
                break;
            case "resourceModsImport":
                HandleResourceModImport();
                break;
            case "resourceModsApply":
                HandleResourceModApply();
                break;
            case "resourceModsRestore":
                HandleResourceModRestore();
                break;
            case "resourceModsToggle":
                HandleResourceModToggle(root);
                break;
            case "resourceModsDelete":
                HandleResourceModDelete(root);
                break;
            case "resourceModsOpenFolder":
                HandleResourceModOpenFolder();
                break;
            case "resourceModsPause":
                HandleResourceModPause(root);
                break;
            case "resourceModsCancel":
                HandleResourceModCancel();
                break;
            case "resourceModsGetMeta":
                HandleResourceModGetMeta(root);
                break;
            case "resourceModsSaveMeta":
                HandleResourceModSaveMeta(root);
                break;
            case "resourceModsExport":
                HandleResourceModExport(root);
                break;
            default:
                return false;
        }
        return true;
    }
}
