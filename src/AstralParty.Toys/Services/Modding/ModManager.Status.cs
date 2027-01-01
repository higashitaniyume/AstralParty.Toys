using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using AstralParty.Toys.Models;
using AstralParty.Toys.Services.Common;
using AstralParty.Toys.Services.Game;
using AstralParty.Toys.Services.Speedhack;

namespace AstralParty.Toys.Services.Modding;

public sealed partial class ModManager
{
    // ============================== 状态 ==============================

    public ModStatus GetStatus()
    {
        var status = new ModStatus();
        PruneHistoryIfDue();   // 每 6 小时最多一次：install-history 不无限长
        try
        {
            status.BundleLoaderPresent = HasEmbeddedLoader;
            status.BundleConfigPresent = HasEmbeddedConfig;
            status.BundleSdkPresent = HasEmbeddedSdk;
            status.BundleSampleModPresent = HasEmbeddedSampleMod;
            status.EmbeddedVersion = EmbeddedVersion;
            status.EmbeddedSdkVersion = EmbeddedSdkVersion;
            status.BundleHash = EmbeddedLoaderHash ?? "";

            var directory = GetStoredGameDirectory();
            if (string.IsNullOrWhiteSpace(directory) || !Directory.Exists(directory))
            {
                directory = SpeedhackManager.DetectGameDirectory() ?? "";
                if (!string.IsNullOrWhiteSpace(directory)) status.AutoDetectedDirectory = directory;
            }
            status.GameDirectory = directory;
            var detectedExePath = !string.IsNullOrEmpty(directory) && Directory.Exists(directory)
                ? SpeedhackManager.ContainsGameExe(directory)
                : null;
            status.GameExeFound = detectedExePath is not null;
            status.GameExeName = detectedExePath is not null ? Path.GetFileName(detectedExePath) : "";
            status.UnityStructureValid = !string.IsNullOrEmpty(directory) && Directory.Exists(directory)
                && GameLibraryService.ValidateUnityStructure(directory);
            if (!string.IsNullOrEmpty(directory) && Directory.Exists(directory))
            {
                status.IsKnownAstralGame = GameLibraryService.IsKnownAstralGame(
                    directory,
                    status.GameExeName.Length > 0 ? status.GameExeName : null,
                    out var appCompany,
                    out var appProduct);
                status.AppCompany = appCompany ?? "";
                status.AppProduct = appProduct ?? "";
            }
            status.GameRunning = SpeedhackManager.IsGameRunning();

            var loaderRoot = string.IsNullOrEmpty(directory) ? "" : Path.Combine(directory, LoaderFolderName);
            status.LoaderRoot = loaderRoot;

            if (string.IsNullOrEmpty(directory) || !Directory.Exists(directory))
            {
                status.InstallState = HasEmbeddedLoader ? "no_game" : "no_bundle";
                status.Message = BuildStatusMessage(status);
                return status;
            }

            status.LoaderRootExists = HasLoaderCoreDirectory(directory);
            status.InstalledSdkVersion = ModManager.TryReadInstalledSdkVersion(directory, out var installedSdk)
                ? installedSdk
                : "";

            // 模组与 SDK 列表独立容错扫描，不因单个历史/清单文件损坏而丢失列表
            if (loaderRoot.Length > 0)
            {
                status.Mods = ScanMods(Path.Combine(loaderRoot, ModsFolderName), Path.Combine(loaderRoot, DisabledModsFolderName));
                status.Sdk = ScanMods(Path.Combine(loaderRoot, SdkFolderName));
            }

            var record = ReadRetainedInstallation(directory, out var historyCorrupt);
            if (historyCorrupt) AddIssue(status, "state_history_corrupt");

            var manifestValid = TryReadInstalledManifest(directory, out var manifest, out var manifestIssue);
            var dllPath = Path.Combine(directory, LoaderDllName);
            status.LoaderPath = dllPath;
            status.LoaderPresent = File.Exists(dllPath);

            if (!status.LoaderPresent)
            {
                if (!status.LoaderRootExists)
                {
                    status.InstallState = HasEmbeddedLoader ? "not_installed" : "no_bundle";
                }
                else
                {
                    if (manifestValid && manifest is not null)
                    {
                        status.InstalledVersion = manifest.Version;
                        status.VersionSource = "manifest";
                    }
                    else
                    {
                        if (manifestIssue.Length > 0) AddIssue(status, manifestIssue);
                        if (record is { Removed: false, Version.Length: > 0 })
                        {
                            status.InstalledVersion = record.Version;
                            status.VersionSource = "history";
                        }
                    }

                    ApplyRetainedStatus(status, record);
                    status.InstallState = status.LoaderDisabled ? "disabled" : "dll_missing";
                }
            }
            else
            {
                EvaluatePresentLoader(status, directory, loaderRoot, dllPath, record, manifest, manifestValid, manifestIssue);
                ApplyRetainedStatus(status, record);
            }

            status.Message = BuildStatusMessage(status) + (status.GameRunning
                ? " 游戏正在运行：安装、更新、停用或恢复要重启游戏才生效，version.dll 被占用时请完全退出游戏再操作。" : "");
            _logger.LogDebug(
                "加载器状态扫描：dir={Dir}, state={State}, installed={Installed}, managed={Managed}, coreMissing={CoreMissing}, issues={Issues}, mods={ModCount}",
                status.GameDirectory, status.InstallState, status.Installed, status.LoaderManaged, status.CoreMissing,
                status.Issues.Count == 0 ? "(none)" : string.Join(",", status.Issues), status.Mods.Count);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "读取加载器状态失败：{Dir}", status.GameDirectory);
            status.Installed = false;
            status.InstallState = "error";
            AddIssue(status, "read_error");
            status.Message = $"读取状态失败：{ex.Message}";
        }
        return status;
    }

    private void EvaluatePresentLoader(
        ModStatus status,
        string directory,
        string loaderRoot,
        string dllPath,
        InstallationRecord? record,
        LoaderPackageInfo? manifest,
        bool manifestValid,
        string manifestIssue)
    {
        var proxyProbe = ProbeSplitProxy(dllPath);
        if (proxyProbe.IsEmpty) AddIssue(status, "proxy_empty");
        if (proxyProbe.ReadFailed) AddIssue(status, "proxy_read_failed");

        status.LoaderMatchesBundle = !proxyProbe.IsEmpty && !proxyProbe.ReadFailed && MatchesEmbeddedLoader(dllPath);
        status.LoaderOrigin = !proxyProbe.IsEmpty && !proxyProbe.ReadFailed
            ? ClassifyLoaderOrigin(directory, dllPath)
            : "";
        status.LoaderManaged = status.LoaderOrigin.Length > 0;

        status.CorePath = Path.Combine(directory, CoreDllName);
        status.LoaderRequiresCore = proxyProbe.RequiresCore;
        status.CorePresent = File.Exists(status.CorePath);

        var manifestProxyMismatch = false;
        var coreHashMismatch = false;
        var manifestHasCoreHash = false;

        if (manifestValid && manifest is not null)
        {
            if (manifest.Files.TryGetValue(LoaderDllName, out var expectedProxy) && IsSha256Hex(expectedProxy))
            {
                if (proxyProbe.IsEmpty || proxyProbe.ReadFailed || !MatchesHash(dllPath, expectedProxy))
                {
                    manifestProxyMismatch = true;
                    AddIssue(status, "manifest_hash_mismatch");
                }
            }
            if (status.LoaderRequiresCore && status.CorePresent
                && manifest.Files.TryGetValue(CoreDllName, out var expectedCore) && IsSha256Hex(expectedCore))
            {
                manifestHasCoreHash = true;
                if (!MatchesHash(status.CorePath, expectedCore))
                {
                    coreHashMismatch = true;
                    AddIssue(status, "core_mismatch");
                }
            }
        }

        var coreMatchesBundle = status.LoaderRequiresCore && status.CorePresent && MatchesEmbeddedCore(status.CorePath);
        var coreMatchesHistory = status.LoaderRequiresCore
                                 && status.CorePresent
                                 && record is { Removed: false, LoaderHash.Length: > 0 }
                                 && !proxyProbe.IsEmpty && !proxyProbe.ReadFailed
                                 && MatchesHash(dllPath, record.LoaderHash)
                                 && record.Files.TryGetValue(CoreDllName, out var recordedCore)
                                 && IsSha256Hex(recordedCore)
                                 && MatchesHash(status.CorePath, recordedCore);

        if (status.LoaderRequiresCore)
        {
            if (!status.CorePresent)
            {
                status.CoreMissing = true;
                AddIssue(status, "core_missing");
            }
            else if (coreHashMismatch)
            {
                status.CoreMissing = true;
            }
            else if (!manifestHasCoreHash && !coreMatchesBundle && !coreMatchesHistory)
            {
                AddIssue(status, "core_unverified");
            }
        }

        // 未受管的 version.dll（既不匹配内置包哈希、也不匹配有效安装清单/历史哈希）：
        // 绝不标记为已安装，也不把旧清单版本冒充为当前版本；保留覆盖/卸载前的显式确认门禁。
        if (!status.LoaderManaged)
        {
            status.Installed = false;
            if (manifest is not null && !string.IsNullOrEmpty(manifest.Version))
                status.ManifestStaleVersion = manifest.Version;
            else if (manifestIssue.Length > 0)
                AddIssue(status, manifestIssue);

            status.InstalledVersion = "";
            status.VersionSource = "";
            status.CanRestoreLoader = false;

            if (proxyProbe.RequiresCore)
            {
                status.InstallState = "mismatch";
                status.ForeignDllDescription = "检测到 CesiumLoader 代理特征，但与安装清单或本工具记录不一致";
            }
            else
            {
                status.InstallState = "foreign";
                status.ForeignDllDescription = ReadForeignDllDescription(dllPath);
            }
            return;
        }

        // 受管加载器：仅从 SHA-256 验证一致的来源获取版本号
        if (manifestValid && manifest is not null && !manifestProxyMismatch)
        {
            status.InstalledVersion = manifest.Version;
            status.VersionSource = "manifest";
        }
        else
        {
            if (manifestProxyMismatch && manifest is not null && !string.IsNullOrEmpty(manifest.Version))
                status.ManifestStaleVersion = manifest.Version;
            else if (manifestIssue.Length > 0)
                AddIssue(status, manifestIssue);

            if (status.LoaderMatchesBundle
                && (!status.LoaderRequiresCore || (status.CorePresent && coreMatchesBundle))
                && !string.IsNullOrEmpty(EmbeddedVersion))
            {
                status.InstalledVersion = EmbeddedVersion;
                status.VersionSource = "bundle";
            }
            else if (record is { Removed: false, Version.Length: > 0 }
                     && record.LoaderHash.Length > 0
                     && MatchesHash(dllPath, record.LoaderHash)
                     && (!status.LoaderRequiresCore || (status.CorePresent && coreMatchesHistory)))
            {
                status.InstalledVersion = record.Version;
                status.VersionSource = "history";
            }
            else
            {
                status.InstalledVersion = "";
                status.VersionSource = "";
            }
        }

        // 校验其余必需的加载器组件（不把残缺安装显示成绿色「已安装」）
        var configPath = Path.Combine(loaderRoot, ConfigFileName);
        if (!File.Exists(configPath))
        {
            AddIssue(status, "config_missing");
        }
        else if (!IsValidJsonObjectFile(configPath))
        {
            AddIssue(status, "config_invalid");
        }

        if (!File.Exists(Path.Combine(loaderRoot, SdkFolderName, SdkDllName)))
            AddIssue(status, "sdk_missing");

        if (!Directory.Exists(Path.Combine(loaderRoot, ModsFolderName)))
            AddIssue(status, "mods_dir_missing");

        if (manifestProxyMismatch)
        {
            status.InstallState = "mismatch";
            status.Installed = false;
            status.CanRestoreLoader = false;
        }
        else if (status.CoreMissing)
        {
            status.InstallState = "core_missing";
            status.Installed = false;
        }
        else if (HasBlockingInstallIssue(status) || status.InstalledVersion.Length == 0)
        {
            status.InstallState = "incomplete";
            status.Installed = false;
            status.CanRestoreLoader = false;
        }
        else
        {
            status.InstallState = "ready";
            status.Installed = true;
        }
    }

    private static bool HasBlockingInstallIssue(ModStatus status)
        => status.Issues.Any(issue => issue is
            "manifest_missing"
            or "manifest_invalid"
            or "manifest_hash_mismatch"
            or "core_missing"
            or "core_mismatch"
            or "core_unverified"
            or "config_missing"
            or "config_invalid"
            or "sdk_missing"
            or "mods_dir_missing"
            or "proxy_empty"
            or "proxy_read_failed"
            or "read_error");

    private static void AddIssue(ModStatus status, string code)
    {
        if (!status.Issues.Contains(code, StringComparer.Ordinal))
            status.Issues.Add(code);
    }

    private static bool IsValidJsonObjectFile(string path)
    {
        try
        {
            var text = File.ReadAllText(path).TrimStart('\uFEFF');
            if (string.IsNullOrWhiteSpace(text)) return false;
            using var doc = JsonDocument.Parse(StripJsonComments(text));
            return doc.RootElement.ValueKind == JsonValueKind.Object;
        }
        catch
        {
            return false;
        }
    }

    private static string DescribeIssues(IReadOnlyList<string> issues)
    {
        var labels = new List<string>();
        foreach (var issue in issues)
        {
            var label = issue switch
            {
                "manifest_missing" => "缺少版本清单 cesium-loader.json",
                "manifest_invalid" => "版本清单 cesium-loader.json 已损坏",
                "manifest_hash_mismatch" => "version.dll 与版本清单不一致",
                "core_missing" => "缺少加载器核心 CesiumLoader.dll",
                "core_mismatch" => "核心 CesiumLoader.dll 哈希不一致",
                "core_unverified" => "无法校验核心 CesiumLoader.dll 完整性",
                "config_missing" => "缺少配置文件 doorstop_config.json",
                "config_invalid" => "配置文件 doorstop_config.json 已损坏",
                "sdk_missing" => "缺少 SDK（CesiumLoader.SDK.dll）",
                "mods_dir_missing" => "缺少 mods 目录",
                "proxy_empty" => "version.dll 为空文件（0 字节）",
                "proxy_read_failed" => "无法读取 version.dll",
                _ => ""
            };
            if (label.Length > 0 && !labels.Contains(label, StringComparer.Ordinal))
                labels.Add(label);
        }
        return string.Join("、", labels);
    }

    /// <summary>状态栏那一句话。只讲「现在是什么状态、下一步该做什么」，不再复述界面已经分栏显示的版本号。</summary>
    private string BuildStatusMessage(ModStatus status)
    {
        if (status.InstallState == "no_game")
            return "尚未找到游戏目录：点「自动检测」，或手动选择游戏 exe 所在的文件夹。";
        if (!HasEmbeddedLoader && status.InstallState is "no_bundle" or "not_installed")
            return "程序集缺少内置加载器资源（ModLoader.version.dll），请重新编译发布版本。";
        if (!Directory.Exists(status.GameDirectory))
            return $"游戏目录不存在：{status.GameDirectory}";

        switch (status.InstallState)
        {
            case "not_installed":
                return "尚未安装：点「安装加载器」，把加载器和内置模组装进游戏目录。";
            case "disabled":
            case "dll_missing":
                return status.CanRestoreLoader
                    ? "version.dll 已停用或缺失，模组与配置已保留；点击恢复，缺少本地备份时会下载当前版本的加载器包。"
                    : "version.dll 缺失且版本未知，请重新安装或更新完整加载器。";
            case "foreign":
                return $"检测到其他 version.dll（{status.ForeignDllDescription}）—— 不是本工具安装的 CesiumLoader，可能属于旧版独立变速器或其他工具，覆盖或卸载前请先确认。";
            case "mismatch":
                return status.ManifestStaleVersion.Length > 0
                    ? $"检测到加载器文件与版本清单不一致（清单记录为 v{status.ManifestStaleVersion}，可能是更新中断或手动/脚本替换），部分模组可能无法加载。请先完全退出游戏，再覆盖更新或覆盖安装。"
                    : "检测到加载器文件版本不一致（可能是游戏运行中更新被中断或手动替换），部分模组可能无法加载。请先完全退出游戏，再重新更新或覆盖安装加载器。";
            case "core_missing":
                return "加载器核心 CesiumLoader.dll 缺失或已损坏：游戏能启动，但不会加载任何模组。" +
                       "点「恢复加载器」把它补回来（会同时写回 version.dll），或重新安装完整加载器。" +
                       "进程里没加载起核心时，原因写在游戏的 AstralParty_ModLoader\\logs\\proxy-*.log。";
            case "incomplete":
                var detail = DescribeIssues(status.Issues);
                return detail.Length > 0
                    ? $"加载器未安装完整（{detail}），请重新安装或覆盖更新修复。"
                    : "加载器未安装完整且版本无法确认，请重新安装或覆盖更新修复。";
            case "error":
                return status.Message.Length > 0 ? status.Message : "读取加载器状态失败。";
        }

        var mods = status.Mods.Count(m => m.Enabled) is var enabledCount && enabledCount == status.Mods.Count
            ? $"已加载 {enabledCount} 个模组"
            : $"已加载 {enabledCount} 个模组（另有 {status.Mods.Count - enabledCount} 个停用）";
        return string.Equals(status.InstalledVersion, status.EmbeddedVersion, StringComparison.OrdinalIgnoreCase)
            ? $"加载器已就绪，与内置版本一致（{mods}）。"
            : $"加载器已就绪（{mods}）。";
    }

    /// <summary>扫描 mod 目录。给了 <paramref name="disabledDirectory"/> 时把停用的 mod 一起列出来：
    /// 启用的排在前面，停用的强制 <see cref="ModEntryInfo.Enabled"/> = false 并标记来源目录。</summary>
    private static List<ModEntryInfo> ScanMods(string directory, string? disabledDirectory = null)
    {
        var list = ScanModsIn(directory, disabled: false);
        if (string.IsNullOrEmpty(disabledDirectory)) return list;
        var names = list.Select(m => m.Name).ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var entry in ScanModsIn(disabledDirectory, disabled: true))
        {
            if (!names.Add(entry.Name)) continue;
            list.Add(entry);
        }
        return list;
    }

    private static List<ModEntryInfo> ScanModsIn(string directory, bool disabled)
    {
        var list = new List<ModEntryInfo>();
        try
        {
            if (!Directory.Exists(directory)) return list;
            // 新布局: {ModId}\{ModId}.dll (每 mod 一个文件夹, sidecar 在文件夹内)
            foreach (var sub in Directory.EnumerateDirectories(directory).OrderBy(d => d, StringComparer.OrdinalIgnoreCase))
            {
                var dirName = Path.GetFileName(sub);
                var dllPath = Path.Combine(sub, dirName + ".dll");
                if (!File.Exists(dllPath)) continue;   // 文件夹里没有同名 dll, 不是 mod 文件夹
                list.Add(ScanModEntry(dllPath, dirName, disabled));
            }
            // 子目录优先。文件名只解析一次，目录枚举时同步取得文件长度和时间戳。
            var names = list.Select(m => m.Name).ToHashSet(StringComparer.OrdinalIgnoreCase);
            foreach (var file in new DirectoryInfo(directory).EnumerateFiles("*.dll").OrderBy(f => f.Name, StringComparer.OrdinalIgnoreCase))
            {
                if (!names.Add(Path.GetFileNameWithoutExtension(file.Name)))
                    continue;
                list.Add(ScanModEntry(file, null, disabled));
            }
        }
        catch
        {
            // 扫描失败按空列表处理
        }
        return list;
    }

    internal static ModEntryInfo ScanModEntry(string file, string? directoryName, bool disabled = false)
    {
        return ScanModEntry(new FileInfo(file), directoryName, disabled);
    }

    private static ModEntryInfo ScanModEntry(FileInfo info, string? directoryName, bool disabled)
    {
        var file = info.FullName;
        var entry = new ModEntryInfo
        {
            Name = Path.GetFileNameWithoutExtension(file),
            FileName = Path.GetFileName(file),
            DirectoryName = directoryName,
            WorkshopId = directoryName is null ? "" : ReadInstalledWorkshopId(info.DirectoryName!),
            SizeBytes = info.Length,
            ModifiedUtc = info.LastWriteTimeUtc,
            DisabledFolder = disabled
        };
        // 同名 sidecar(新布局: mod 文件夹内 {Name}.json; 旧布局: 同目录 {Name}.json):
        // {id,name,version,author,description,permissions,sdkVersion,dependencies}
        var sidecar = Path.ChangeExtension(file, ".json");
        if (File.Exists(sidecar))
        {
            try
            {
                using var doc = JsonDocument.Parse(File.ReadAllText(sidecar));
                var root = doc.RootElement;
                entry.Id = root.TryGetProperty("id", out var i) ? i.GetString() ?? "" : "";
                entry.DisplayName = root.TryGetProperty("name", out var n) ? n.GetString() ?? "" : "";
                entry.Version = root.TryGetProperty("version", out var v) ? v.GetString() ?? "" : "";
                entry.Author = root.TryGetProperty("author", out var a) ? a.GetString() ?? "" : "";
                entry.Description = root.TryGetProperty("description", out var d) ? d.GetString() ?? "" : "";
                entry.SdkVersion = root.TryGetProperty("sdkVersion", out var s) ? s.GetString() ?? "" : "";
                if (root.TryGetProperty("platforms", out var plats) && plats.ValueKind == JsonValueKind.Array)
                {
                    var declared = new List<string>();
                    foreach (var item in plats.EnumerateArray())
                    {
                        if (item.ValueKind == JsonValueKind.String) declared.Add(item.GetString() ?? "");
                    }
                    entry.Platforms = ModPlatforms.Normalize(declared);
                }
                entry.Enabled = !root.TryGetProperty("enabled", out var en) || en.ValueKind != JsonValueKind.False;
                entry.Permissions = root.TryGetProperty("permissions", out var p) && p.ValueKind == JsonValueKind.Number
                    ? p.GetInt32() : 0;
                if (root.TryGetProperty("dependencies", out var deps) && deps.ValueKind == JsonValueKind.Array)
                {
                    foreach (var dep in deps.EnumerateArray())
                    {
                        var id = dep.TryGetProperty("id", out var dId) ? dId.GetString() ?? "" : "";
                        var minV = dep.TryGetProperty("minVersion", out var dMin) ? dMin.GetString() ?? "" : "";
                        if (!string.IsNullOrEmpty(id))
                            entry.Dependencies.Add(new ModDependencyInfo { Id = id, MinVersion = minV });
                    }
                }
            }
            catch
            {
                // sidecar 损坏按无 sidecar 处理
            }
        }
        return entry;
    }

}
