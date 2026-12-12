using System.Text.Json;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private bool HandleModProfileMessage(string? type, JsonElement root)
    {
        switch (type)
        {
            case "modProfilesGet":
                ObserveTask(PushModProfilesAsync(), _modLogger, "刷新模组方案");
                break;
            case "modProfileCapture":
                HandleModProfileCapture(root);
                break;
            case "modProfileUpdate":
                HandleModProfileUpdate(root);
                break;
            case "modProfileRename":
                HandleModProfileRename(root);
                break;
            case "modProfileDelete":
                HandleModProfileDelete(root);
                break;
            case "modProfileSetNote":
                HandleModProfileSetNote(root);
                break;
            case "modProfileClearActive":
                HandleModProfileClearActive();
                break;
            case "modProfilePlan":
                HandleModProfilePlan(root);
                break;
            case "modProfileApply":
                HandleModProfileApply(root);
                break;
            case "modProfileExportPackage":
                HandleModProfileExportPackage(root);
                break;
            case "modProfilePickPackage":
                HandleModProfilePickPackage();
                break;
            case "modProfileImportPackage":
                HandleModProfileImportPackage(root);
                break;
            case "modHistoryList":
                HandleModHistoryList();
                break;
            case "modHistoryRollback":
                HandleModHistoryRollback(root);
                break;
            default:
                return false;
        }
        return true;
    }
}
