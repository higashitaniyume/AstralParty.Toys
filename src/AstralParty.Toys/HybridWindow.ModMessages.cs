using System.Text.Json;
using AstralParty.Toys.Models;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private async ValueTask<bool> HandleModMessageAsync(string? type, JsonElement root)
    {
        switch (type)
        {
            case "modStatus":
                ObserveTask(PushModStatusAsync(), _modLogger, "刷新模组状态");
                break;
            case "modRollbackList":
                HandleModRollbackList();
                break;
            case "modRollbackApply":
                if (root.TryGetProperty("version", out var rollbackVersionElement)
                    && rollbackVersionElement.GetString() is { Length: > 0 } rollbackVersion)
                {
                    HandleModRollbackApply(rollbackVersion);
                }
                break;
            case "modInstall":
                var modOverwrite = root.TryGetProperty("overwriteDll", out var modOverwriteElement) &&
                                   modOverwriteElement.GetBoolean();
                var modAllowDowngrade = root.TryGetProperty("allowDowngrade", out var modDowngradeElement) &&
                                        modDowngradeElement.GetBoolean();
                HandleModInstall(modOverwrite, modAllowDowngrade);
                break;
            case "modDisableLoader":
                await HandleLoaderRecoveryAsync(false);
                break;
            case "modRestoreLoader":
                var restoreMirrorType = root.TryGetProperty("mirrorType", out var rmt) ? rmt.GetString() : null;
                var restoreCustomUrl = root.TryGetProperty("customMirrorUrl", out var rcu) ? rcu.GetString() : null;
                await HandleLoaderRecoveryAsync(true, restoreMirrorType, restoreCustomUrl);
                break;
            case "modUninstall":
                var modForce = root.TryGetProperty("force", out var modForceElement) && modForceElement.GetBoolean();
                HandleModUninstall(modForce);
                break;
            case "modDetect":
                HandleModDetect();
                break;
            case "modBrowse":
                HandleModBrowse();
                break;
            case "modOpenModsFolder":
                HandleModOpenFolder(ModManager.ModsFolderName);
                break;
            case "modOpenModFolder":
                if (root.TryGetProperty("fileName", out var openModFileElement) &&
                    openModFileElement.GetString() is { Length: > 0 } openModFileName)
                {
                    bool? openModDisabled = root.TryGetProperty("disabledFolder", out var openModDisabledElement) &&
                                            openModDisabledElement.ValueKind is JsonValueKind.True or JsonValueKind.False
                        ? openModDisabledElement.GetBoolean()
                        : null;
                    HandleModOpenModFolder(openModFileName, openModDisabled);
                }
                break;
            case "modOpenSdkFolder":
                HandleModOpenFolder(ModManager.SdkFolderName);
                break;
            case "modOpenLogsFolder":
                HandleModOpenFolder(ModManager.LogsFolderName);
                break;
            case "modLogExportPreview":
                ObserveTask(HandleModLogExportPreviewAsync(), _modLogger, "读取可导出日志信息");
                break;
            case "modLogExport":
                ObserveTask(HandleModLogExportAsync(root), _modLogger, "导出模组与游戏日志", notifyUser: true);
                break;
            case "modImport":
                if (root.TryGetProperty("path", out var modPathElement) &&
                    modPathElement.GetString() is { Length: > 0 } modPath)
                {
                    HandleModImport(modPath);
                }
                break;
            case "modPickPackageFile":
                HandleModPickPackageFile();
                break;
            case "modImportPackage":
                var importOverwrite = root.TryGetProperty("overwriteDll", out var importOverwriteElement) && importOverwriteElement.GetBoolean();
                var importDowngrade = root.TryGetProperty("allowDowngrade", out var importDowngradeElement) && importDowngradeElement.GetBoolean();
                var importPath = root.TryGetProperty("path", out var importPathElement) ? importPathElement.GetString() ?? "" : "";
                ObserveTask(HandleModImportPackageAsync(importPath, importOverwrite, importDowngrade), _modLogger, "导入加载器发布包", notifyUser: true);
                break;
            case "modPickImport":
                HandleModPickImport();
                break;
            case "modImportConfirmAnswer":
                // 降级确认弹窗的回答：只有用户点「仍然导入」才按 allowDowngrade 真正落盘
                HandleModImportConfirmAnswer(
                    root.TryGetProperty("allow", out var modImportAllowElement)
                    && modImportAllowElement.ValueKind == JsonValueKind.True);
                break;
            case "modDelete":
                if (root.TryGetProperty("fileName", out var modDeleteElement) &&
                    modDeleteElement.GetString() is { Length: > 0 } modFileName)
                {
                    HandleModDelete(modFileName);
                }
                break;
            case "modToggle":
                if (root.TryGetProperty("fileName", out var modToggleElement) &&
                    modToggleElement.GetString() is { Length: > 0 } modToggleName &&
                    root.TryGetProperty("enabled", out var modToggleEnabled))
                {
                    HandleModToggle(modToggleName, modToggleEnabled.GetBoolean());
                }
                break;
            case "modToggleBatch":
                if (root.TryGetProperty("fileNames", out var modToggleBatchElement) &&
                    modToggleBatchElement.ValueKind == JsonValueKind.Array &&
                    root.TryGetProperty("enabled", out var modToggleBatchEnabled))
                {
                    HandleModToggleBatch(
                        modToggleBatchElement.Deserialize<List<string>>(WebReadOptions) ?? new List<string>(),
                        modToggleBatchEnabled.GetBoolean());
                }
                break;
            case "modDeleteBatch":
                if (root.TryGetProperty("fileNames", out var modDeleteBatchElement) &&
                    modDeleteBatchElement.ValueKind == JsonValueKind.Array)
                {
                    HandleModDeleteBatch(
                        modDeleteBatchElement.Deserialize<List<string>>(WebReadOptions) ?? new List<string>());
                }
                break;
            case "modOpenConfig":
                if (root.TryGetProperty("fileName", out var modConfigElement) &&
                    modConfigElement.GetString() is { Length: > 0 } modConfigName)
                {
                    HandleModOpenConfig(modConfigName);
                }
                break;
            case "modOpenConfigRaw":
                if (root.TryGetProperty("fileName", out var modConfigRawElement) &&
                    modConfigRawElement.GetString() is { Length: > 0 } modConfigRawName)
                {
                    HandleModOpenConfigRaw(modConfigRawName);
                }
                break;
            case "modReadConfigFields":
                if (root.TryGetProperty("fileName", out var modCfgFieldsElement) &&
                    modCfgFieldsElement.GetString() is { Length: > 0 } modCfgFieldsName)
                {
                    Post(new { type = "modConfigFields", payload = new { fileName = modCfgFieldsName, fields = _modManager.ReadModConfigFields(RequireModGameDirectory(), modCfgFieldsName, _libraryService.Settings.Language) } });
                }
                break;
            case "modSaveConfigFields":
                if (root.TryGetProperty("fileName", out var modCfgSaveElement) &&
                    modCfgSaveElement.GetString() is { Length: > 0 } modCfgSaveName &&
                    root.TryGetProperty("fields", out var modCfgSaveFields) &&
                    modCfgSaveFields.ValueKind == System.Text.Json.JsonValueKind.Array)
                {
                    try
                    {
                        var fields = modCfgSaveFields.Deserialize<List<ModConfigField>>(WebReadOptions) ?? new();
                        _modManager.SaveModConfigFields(RequireModGameDirectory(), modCfgSaveName, fields);
                        _modLogger.LogInformation("保存模组配置：fileName={FileName}, fields={Count}", modCfgSaveName, fields.Count);
                        Post(new { type = "toast", message = $"已保存配置：{modCfgSaveName}" });
                    }
                    catch (Exception ex)
                    {
                        _modLogger.LogError(ex, "保存模组配置失败：fileName={FileName}", modCfgSaveName);
                        Post(new { type = "toast", message = $"保存配置失败：{ex.Message}" });
                    }
                }
                break;
            case "modReadLoaderConfig":
                Post(new
                {
                    type = "modLoaderConfig",
                    payload = new
                    {
                        config = _modManager.ReadLoaderConfig(RequireModGameDirectory()),
                        bootOverlay = _modManager.ReadBootOverlayConfig(RequireModGameDirectory()),
                        bootOverlayPath = _modManager.BootOverlayConfigPath(RequireModGameDirectory())
                    }
                });
                break;
            case "modSyncSpeedhack":
                PushGameSpeedSync(_modManager.GetStatus());
                break;
            case "speedModeRead":
            case "speedModeSave":
                await HandleSpeedModeMessageAsync(root, save: type == "speedModeSave");
                break;
            case "modSaveSpeedhack":
                HandleGameSpeedSave(root);
                break;
            case "modSaveLoaderConfig":
                if (root.TryGetProperty("config", out var modLoaderCfgElement))
                {
                    try
                    {
                        var loaderDirectory = RequireModGameDirectory();
                        var config = modLoaderCfgElement.Deserialize<LoaderConfig>(WebReadOptions) ?? new LoaderConfig();
                        // 加载界面配置与门开关是两份文件（boot-overlay.json / doorstop_config.json），
                        // 同一个「保存」按钮一起提交，但各写各的：界面参数不该混进原生层的白名单字典。
                        BootOverlayConfig? bootOverlay = null;
                        if (root.TryGetProperty("bootOverlay", out var bootOverlayElement) &&
                            bootOverlayElement.ValueKind == System.Text.Json.JsonValueKind.Object)
                        {
                            bootOverlay = bootOverlayElement.Deserialize<BootOverlayConfig>(WebReadOptions);
                        }

                        using var loaderOp = CreateRollbackJournal().Begin(
                            "loaderConfigSave", "保存加载器设置", loaderDirectory,
                            includeMods: false, includeLoader: true, includeProfiles: false,
                            preserveAccountFields: true);
                        _modManager.SaveLoaderConfig(loaderDirectory, config);
                        if (bootOverlay != null) _modManager.SaveBootOverlayConfig(loaderDirectory, bootOverlay);
                        loaderOp.Commit();
                        _modLogger.LogInformation("保存加载器设置完成：gameDir={GameDir}, bootOverlay={HasOverlay}",
                            loaderDirectory, bootOverlay != null);
                        Post(new { type = "toast", message = "已保存加载器设置（加载界面外观立即生效，其余重启游戏生效）" });
                        // 加载器设置里的「Steam 绕过」与首页的「绕过 Steam 启动」是同一个配置：改完回推给首页
                        Post(new { type = "steamBypassSync", payload = new { enabled = ModManager.IsSteamBypassActive(config) } });
                    }
                    catch (Exception ex)
                    {
                        _modLogger.LogError(ex, "保存加载器设置失败：{Message}", ex.Message);
                        Post(new { type = "toast", message = $"保存加载器设置失败：{ex.Message}" });
                    }
                }
                break;
            case "modCheckUpdate":
                var checkMirrorType = root.TryGetProperty("mirrorType", out var cmt) ? cmt.GetString() : null;
                var checkCustomUrl = root.TryGetProperty("customMirrorUrl", out var ccu) ? ccu.GetString() : null;
                ObserveTask(HandleModCheckUpdateAsync(checkMirrorType, checkCustomUrl), _modLogger, "检查加载器更新", notifyUser: true);
                break;
            case "modDownloadUpdate":
                var updateOverwrite = root.TryGetProperty("overwriteDll", out var updateOverwriteElement) &&
                                      updateOverwriteElement.GetBoolean();
                var updateAllowDowngrade = root.TryGetProperty("allowDowngrade", out var updateDowngradeElement) &&
                                           updateDowngradeElement.GetBoolean();
                var dlMirrorType = root.TryGetProperty("mirrorType", out var dmt) ? dmt.GetString() : null;
                var dlCustomUrl = root.TryGetProperty("customMirrorUrl", out var dcu) ? dcu.GetString() : null;
                ObserveTask(HandleModDownloadUpdateAsync(updateOverwrite, updateAllowDowngrade, dlMirrorType, dlCustomUrl), _modLogger, "更新加载器", notifyUser: true);
                break;
            default:
                return false;
        }
        return true;
    }
}
