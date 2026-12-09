#nullable enable
using System.Text.Json;
using AstralParty.Toys.Mobile.Models;
using AstralParty.Toys.Mobile.Services;
using AstralParty.Toys.Services.Mobile;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private MobileContentPackService? _mobileContentPacks;
    private MobileContentPackCoordinator? _mobileContentPackCoordinator;

    private MobileContentPackService MobileContentPacks =>
        _mobileContentPacks ??= new MobileContentPackService(MobileChannels, MobileLog);

    private MobileContentPackCoordinator MobileCpCoordinator =>
        _mobileContentPackCoordinator ??= new MobileContentPackCoordinator(
            _contentPacks,
            ResourceInstaller,
            MobileContentPacks);

    private bool HandleDeviceContentPatcherMessage(string? type, JsonElement root)
    {
        switch (type)
        {
            case "deviceContentPacks":
            {
                var target = ResolveDeviceTargetArg(root);
                if (target is null || DeviceBusyGate()) return true;
                _deviceBusy = true;
                _ = PushDeviceContentPacksAsync(target);
                return true;
            }

            case "deviceCpSaveSettings":
            {
                var target = ResolveOnlineDeviceTarget(root, "保存 ContentPatcher 设置");
                if (target is null || DeviceBusyGate()) return true;
                bool? enabled = ReadOptionalDeviceBool(root, "enabled");
                bool? fixCharacterFlicker = ReadOptionalDeviceBool(root, "fixCharacterFlicker");
                bool? enableUsmCardVideos = ReadOptionalDeviceBool(root, "enableUsmCardVideos");
                bool? debugLogging = ReadOptionalDeviceBool(root, "debugLogging");
                _deviceBusy = true;
                _ = WriteAsync(
                    () => MobileContentPacks.SaveSettingsAsync(
                        target, enabled, fixCharacterFlicker, enableUsmCardVideos, debugLogging),
                    target.Id,
                    refresh: "contentPacks");
                return true;
            }

            case "deviceCpSetPackEnabled":
            {
                var target = ResolveOnlineDeviceTarget(root, "切换内容包开关");
                var packId = ReadDeviceString(root, "packId");
                if (target is null || string.IsNullOrEmpty(packId) || DeviceBusyGate()) return true;
                var enabled = ReadDeviceBool(root, "enabled");
                _deviceBusy = true;
                _ = WriteAsync(
                    () => MobileContentPacks.SetPackEnabledAsync(target, packId!, enabled),
                    target.Id,
                    refresh: "contentPacks");
                return true;
            }

            case "deviceCpSetPackOption":
            {
                var target = ResolveOnlineDeviceTarget(root, "修改内容包选项");
                var packId = ReadDeviceString(root, "packId");
                var optionKey = ReadDeviceString(root, "optionKey");
                if (target is null || string.IsNullOrEmpty(packId) || string.IsNullOrEmpty(optionKey) || DeviceBusyGate())
                    return true;
                var value = ReadDeviceString(root, "value") ?? "";
                _deviceBusy = true;
                _ = WriteAsync(
                    () => MobileContentPacks.SetPackOptionAsync(target, packId!, optionKey!, value),
                    target.Id,
                    refresh: "contentPacks");
                return true;
            }

            case "deviceCpDeletePack":
            {
                var target = ResolveOnlineDeviceTarget(root, "删除内容包");
                var packId = ReadDeviceString(root, "packId");
                if (target is null || string.IsNullOrEmpty(packId) || DeviceBusyGate()) return true;
                _deviceBusy = true;
                _ = WriteAsync(
                    () => MobileContentPacks.DeletePackAsync(target, packId!),
                    target.Id,
                    refresh: "contentPacks");
                return true;
            }

            case "deviceCpImportZip":
            {
                var target = ResolveOnlineDeviceTarget(root, "导入内容包 / 旧版皮肤");
                if (target is null || DeviceBusyGate()) return true;
                RunWithDeviceDialog("选择内容包 / 皮肤压缩包失败", () =>
                {
                    var picker = new Microsoft.Win32.OpenFileDialog
                    {
                        Title = "选择 Content Patcher 内容包或旧版皮肤包 (.zip)",
                        Filter = "内容包 / 皮肤压缩包 (*.zip)|*.zip|所有文件 (*.*)|*.*",
                        CheckFileExists = true,
                    };
                    if (!ShowOwnedDialog(picker))
                        return false;
                    _deviceBusy = true;
                    _ = WriteAsync(async () =>
                    {
                        var deploy = await MobileCpCoordinator.ImportZipToDeviceAsync(
                            target, picker.FileName, DeviceProgress);
                        return deploy.ToOperationResult();
                    }, target.Id, refresh: "contentPacks");
                    return true;
                });
                return true;
            }

            case "deviceCpMigrateLegacy":
            {
                var target = ResolveOnlineDeviceTarget(root, "迁移设备旧版皮肤");
                var kind = ReadDeviceString(root, "kind");
                var sourceId = ReadDeviceString(root, "sourceId");
                if (target is null || string.IsNullOrEmpty(kind) || string.IsNullOrEmpty(sourceId) || DeviceBusyGate())
                    return true;
                var targetPackId = ReadDeviceString(root, "targetPackId");
                _deviceBusy = true;
                _ = WriteAsync(async () =>
                {
                    var deploy = await MobileCpCoordinator.MigrateDeviceLegacySkinAsync(
                        target, kind!, sourceId!, targetPackId, DeviceProgress);
                    return deploy.ToOperationResult();
                }, target.Id, refresh: "contentPacks");
                return true;
            }

            case "deviceCpTransitionLegacyMods":
            {
                var target = ResolveOnlineDeviceTarget(root, "切换至 ContentPatcherMod");
                if (target is null || DeviceBusyGate()) return true;
                _deviceBusy = true;
                _ = WriteAsync(async () =>
                {
                    var (result, _) = await MobileContentPacks.TransitionLegacyModsAsync(target, enableContentPatcher: true);
                    return result;
                }, target.Id, refresh: "contentPacks");
                return true;
            }

            default:
                return false;
        }
    }

    private Task PushDeviceContentPacksAsync(MobileTarget target) =>
        RunBusyDeviceOpAsync("读取设备 Content Patcher 状态失败", async () =>
        {
            DeviceFileProgress("正在读取设备内容包与旧皮肤状态…", 25, true);
            var state = await Task.Run(() => MobileContentPacks.GetStateAsync(target));
            Post(new { type = "deviceContentPacks", payload = state });
        });

    private static bool? ReadOptionalDeviceBool(JsonElement root, string name)
    {
        if (!root.TryGetProperty(name, out var value))
            return null;
        return value.ValueKind switch
        {
            JsonValueKind.True => true,
            JsonValueKind.False => false,
            _ => null,
        };
    }
}
