using System.Text.Json;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private bool HandleCharacterMessage(string? type, JsonElement root)
    {
        switch (type)
        {
            case "characterSchemesCreate":
            case "characterSchemesSave":
            case "characterSchemesUpdateMetadata":
            case "characterSchemesActive":
            case "characterSchemesDelete":
            case "characterSchemesRemoveRule":
            case "characterSchemesOpen":
            case "characterSchemesImportPackage":
            case "characterSchemesImport":
            case "characterSchemesExport":
                HandleCharacterSchemes(root);
                break;
            case "characterCropSave":
                SaveCharacterCrop(root);
                break;
            case "characterCropCancel":
            {
                string? cancelToken = root.TryGetProperty("token", out var cancelEl) ? cancelEl.GetString() : null;
                if (_characterCrop?.Token == cancelToken) _characterCrop = null;
                if (_pendingCpCharacterCrop?.Token == cancelToken) _pendingCpCharacterCrop = null;
                break;
            }
            case "characterExportsGet":
            case "characterExportCancel":
            case "characterExportDismiss":
            case "characterSkinsGif":
            case "characterSkinsGet":
            case "characterSkinsCreate":
            case "characterSkinsActive":
            case "characterSkinsDelete":
            case "characterSkinsSave":
            case "characterSkinsOpen":
            case "characterSkinsImport":
            case "characterSkinsImportLegacy":
            case "characterSkinsExport":
            case "characterSkinsImage":
            case "characterSkinsFrames":
            case "characterSkinsFrame":
            case "characterSkinsClearAction":
            case "characterSkinsInstall":
                HandleCharacterSkins(root);
                break;
            default:
                return false;
        }
        return true;
    }
}
