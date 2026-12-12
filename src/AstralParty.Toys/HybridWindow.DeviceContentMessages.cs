using System.Text.Json;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private bool HandleDeviceContentMessage(string? type, JsonElement root)
    {
        switch (type)
        {
            case "deviceMods":
            {
                var target = ResolveDeviceTargetArg(root);
                if (target is null || DeviceBusyGate()) return true;
                _deviceBusy = true;
                _ = PushModsAsync(target);
                return true;
            }

            case "deviceSetMod":
            {
                var target = ResolveDeviceTargetArg(root);
                var modId = ReadDeviceString(root, "modId");
                if (target is null || string.IsNullOrEmpty(modId) || DeviceBusyGate()) return true;
                var enabled = ReadDeviceBool(root, "enabled");
                _deviceBusy = true;
                _ = WriteAsync(() => MobileInstall.SetModEnabledAsync(target, modId, enabled, DeviceProgress),
                    target.Id, refresh: "mods");
                return true;
            }

            case "deviceDeleteMod":
            {
                var target = ResolveOnlineDeviceTarget(root, "删除模组");
                var modId = ReadDeviceString(root, "modId");
                if (target is null || string.IsNullOrEmpty(modId) || DeviceBusyGate()) return true;
                _deviceBusy = true;
                _ = WriteAsync(() => MobileInstall.DeleteModAsync(target, modId, DeviceProgress),
                    target.Id, refresh: "mods");
                return true;
            }

            case "deviceImportMod":
            {
                var target = ResolveDeviceTargetArg(root);
                if (target is null || DeviceBusyGate()) return true;
                var importEnabled = !ReadDeviceBool(root, "disabled");
                RunWithDeviceDialog("选择模组包失败", () =>
                {
                    var picker = new Microsoft.Win32.OpenFileDialog
                    {
                        Title = "选择模组包",
                        Filter = "模组包 (*.zip)|*.zip|所有文件 (*.*)|*.*",
                        CheckFileExists = true,
                    };
                    if (!ShowOwnedDialog(picker))
                        return false;
                    _deviceBusy = true;
                    _ = WriteAsync(() => MobileInstall.ImportModPackageAsync(target, picker.FileName, importEnabled, DeviceProgress),
                        target.Id, refresh: "mods");
                    return true;
                });
                return true;
            }

            case "deviceModConfig":
            {
                var target = ResolveDeviceTargetArg(root);
                var modId = ReadDeviceString(root, "modId");
                if (target is null || string.IsNullOrEmpty(modId) || DeviceBusyGate()) return true;
                var language = ReadDeviceString(root, "language") ?? "zh-Hans";
                _deviceBusy = true;
                _ = PushModConfigAsync(target, modId, language);
                return true;
            }

            case "deviceSetModConfig":
            {
                var target = ResolveDeviceTargetArg(root);
                var modId = ReadDeviceString(root, "modId");
                if (target is null || string.IsNullOrEmpty(modId) || _deviceBusy) return true;
                var changes = ReadModConfigChanges(root);
                if (changes.Count == 0)
                {
                    Post(new { type = "toast", message = "没有改动" });
                    return true;
                }
                _deviceBusy = true;
                _ = WriteAsync(() => MobileInstall.WriteModConfigValuesAsync(target, modId, changes), target.Id);
                return true;
            }

            case "deviceSkins":
            {
                var target = ResolveDeviceTargetArg(root);
                if (target is null || DeviceBusyGate()) return true;
                _deviceBusy = true;
                _ = PushSkinsAsync(target);
                return true;
            }

            case "deviceImportSkin":
            {
                var target = ResolveDeviceTargetArg(root);
                if (target is null || DeviceBusyGate()) return true;
                var activate = !ReadDeviceBool(root, "noActivate");
                RunWithDeviceDialog("选择卡面方案包失败", () =>
                {
                    var picker = new Microsoft.Win32.OpenFileDialog
                    {
                        Title = "选择卡面方案包",
                        Filter = "卡面方案包 (*.zip)|*.zip|所有文件 (*.*)|*.*",
                        CheckFileExists = true,
                    };
                    if (!ShowOwnedDialog(picker))
                        return false;
                    _deviceBusy = true;
                    _ = WriteAsync(() => MobileSkins.ImportAsync(target, picker.FileName, activate, DeviceProgress),
                        target.Id, refresh: "skins");
                    return true;
                });
                return true;
            }

            case "deviceSetSkin":
            {
                var target = ResolveDeviceTargetArg(root);
                var profile = ReadDeviceString(root, "profile");
                if (target is null || string.IsNullOrEmpty(profile) || DeviceBusyGate()) return true;
                _deviceBusy = true;
                _ = WriteAsync(() => MobileSkins.SetActiveAsync(target, profile!), target.Id, refresh: "skins");
                return true;
            }

            case "deviceDeleteSkin":
            {
                var target = ResolveDeviceTargetArg(root);
                var profile = ReadDeviceString(root, "profile");
                if (target is null || string.IsNullOrEmpty(profile) || DeviceBusyGate()) return true;
                _deviceBusy = true;
                _ = WriteAsync(() => MobileSkins.DeleteAsync(target, profile!), target.Id, refresh: "skins");
                return true;
            }

            case "deviceMarketInstall":
            {
                var target = ResolveDeviceTargetArg(root);
                var modId = ReadDeviceString(root, "id");
                if (target is null || string.IsNullOrEmpty(modId) || DeviceBusyGate()) return true;
                _workshopBusy = true;
                _deviceBusy = true;
                _ = InstallMarketModToDeviceAsync(target, modId!, ReadDeviceString(root, "version"));
                return true;
            }

            default:
                return false;
        }
    }
}
