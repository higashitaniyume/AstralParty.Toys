#nullable enable
using System.IO;
using System.Text;
using System.Text.Json.Nodes;
using AstralParty.Toys.Mobile;
using AstralParty.Toys.Mobile.Models;
using AstralParty.Toys.Mobile.Services;
using AstralParty.Toys.Services.Modding;
using AstralParty.Toys.Services.Skins;
using AstralParty.Toys.Services.Skins.ContentPatcher;

namespace AstralParty.Toys.Services.Mobile;

/// <summary>
/// 桥接桌面端成熟的内容包/旧皮肤转换器（<see cref="ContentPackManager"/>、<see cref="WorkshopResourceInstaller"/>、
/// <see cref="SkinArchiveInspector"/>）与移动端推送服务（<see cref="MobileContentPackService"/>）：
/// 所有解压、旧皮肤格式转换、SpriteAtlas 打包与许可证整理均在本机临时沙盒目录完成，随后原子推送至设备。
/// </summary>
public sealed class MobileContentPackCoordinator
{
    public static readonly HashSet<string> SupportedWorkshopResourceTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        "content_pack",
        "card_skin",
        "character_skin",
        "audio_skin",
        "home_background",
    };

    private readonly ContentPackManager _contentPacks;
    private readonly WorkshopResourceInstaller _resourceInstaller;
    private readonly MobileContentPackService _mobilePacks;

    public MobileContentPackCoordinator(
        ContentPackManager contentPacks,
        WorkshopResourceInstaller resourceInstaller,
        MobileContentPackService mobilePacks)
    {
        _contentPacks = contentPacks;
        _resourceInstaller = resourceInstaller;
        _mobilePacks = mobilePacks;
    }

    public static bool IsWorkshopResourceTypeSupported(string? type) =>
        !string.IsNullOrWhiteSpace(type) && SupportedWorkshopResourceTypes.Contains(type.Trim());

    /// <summary>
    /// 从本机选择任意皮肤/内容包 ZIP 导入设备：
    /// 自动识别标准 Content Patcher 内容包，或旧版卡面 / 角色皮肤 / 音效皮肤包（自动转换），
    /// 也可识别主页背景包。
    /// </summary>
    public async Task<MobileContentPackDeployResult> ImportZipToDeviceAsync(
        MobileTarget target,
        string zipPath,
        Action<string, int>? progress = null,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(zipPath) || !File.Exists(zipPath))
            return new MobileContentPackDeployResult { Ok = false, Message = $"找不到指定的压缩包：{zipPath}" };

        progress?.Invoke("正在识别压缩包类型…", 3);
        var inspection = SkinArchiveInspector.Inspect(zipPath);
        var detectedType = inspection.DetectedType.Trim().ToLowerInvariant();

        if (detectedType == "home_background")
        {
            var tempMedia = WorkshopResourceInstaller.ExtractHomeBackgroundMedia(zipPath, null, cancellationToken);
            try
            {
                var bgResult = await _mobilePacks.InstallHomeBackgroundAsync(target, tempMedia, progress, cancellationToken);
                return new MobileContentPackDeployResult
                {
                    Ok = bgResult.Ok,
                    Message = bgResult.Message,
                    Detail = bgResult.Detail,
                    FolderName = bgResult.Detail,
                    PackId = MobilePaths.HomeBackgroundModId,
                    PackName = string.IsNullOrWhiteSpace(inspection.Name) ? "主页背景" : inspection.Name,
                };
            }
            finally
            {
                TryDeleteFile(tempMedia);
            }
        }

        if (detectedType == "rml_bundle")
        {
            // 兼容旧式 Unity .bundle 卡面皮肤包：先提取静态卡面 PNG，再转为标准 Content Patcher 内容包推送到设备
            var legacyResult = await TryConvertLegacyCardBundleAndDeployAsync(
                target, zipPath, inspection, progress, cancellationToken);
            if (legacyResult is not null)
                return legacyResult;
        }

        if (detectedType is not ("content_pack" or "card_skin" or "character_skin" or "audio_skin"))
        {
            return new MobileContentPackDeployResult
            {
                Ok = false,
                Message = $"无法将类型为「{inspection.TypeLabel}」的压缩包导入到移动设备 Content Patcher（仅支持标准内容包、旧版卡面/角色/音效皮肤、旧式卡面 bundle 包与主页背景）。",
            };
        }

        var syntheticId = SanitizeSyntheticId(Path.GetFileNameWithoutExtension(zipPath));
        var syntheticDetail = new WorkshopResourceDetail
        {
            Id = syntheticId,
            Type = detectedType,
            TypeName = inspection.TypeLabel,
            Name = string.IsNullOrWhiteSpace(inspection.Name) ? syntheticId : inspection.Name,
            Author = inspection.Author ?? "",
            Summary = inspection.Summary ?? "",
            License = inspection.License ?? "",
            LicenseText = inspection.LicenseText ?? "",
        };
        var syntheticVersion = new WorkshopResourceVersion
        {
            Version = string.IsNullOrWhiteSpace(inspection.Version) ? "1.0.0" : inspection.Version,
        };

        var result = await ConvertAndDeployPackZipAsync(
            target, syntheticDetail, syntheticVersion, zipPath, recordInWorkshopRegistry: false, progress, cancellationToken);

        if (result.Ok && detectedType != "content_pack")
        {
            result.Message = $"已自动将旧版{inspection.TypeLabel}转换为内容包并安装到设备：{result.Message}";
        }

        return result;
    }

    /// <summary>
    /// 从资源市场安装指定资源到移动设备：
    /// - <c>content_pack</c> / <c>card_skin</c> / <c>character_skin</c> / <c>audio_skin</c> → 本机转换/规范化 → 推送到设备 <c>content-packs/</c>
    /// - <c>home_background</c> → 写入设备 <c>HomeBackgroundMod</c>
    /// 并更新设备 <c>data/workshop-resources.json</c>。
    /// </summary>
    public async Task<MobileContentPackDeployResult> InstallWorkshopResourceToDeviceAsync(
        MobileTarget target,
        WorkshopResourceDetail detail,
        WorkshopResourceVersion version,
        string zipPath,
        Action<string, int>? progress = null,
        CancellationToken cancellationToken = default)
    {
        var type = detail.Type.Trim().ToLowerInvariant();
        if (!IsWorkshopResourceTypeSupported(type))
        {
            return new MobileContentPackDeployResult
            {
                Ok = false,
                Message = $"移动设备目标暂不支持安装「{detail.TypeName}」（{detail.Type}）；请切回本机或在安卓端使用 Android Toys 安装。",
            };
        }

        if (type == "home_background")
        {
            progress?.Invoke("正在提取主页背景素材…", 10);
            var tempMedia = WorkshopResourceInstaller.ExtractHomeBackgroundMedia(zipPath, version, cancellationToken);
            try
            {
                var bgResult = await _mobilePacks.InstallHomeBackgroundAsync(
                    target, tempMedia,
                    (msg, pct) => progress?.Invoke(msg, 15 + pct * 80 / 100),
                    cancellationToken);

                if (bgResult.Ok)
                {
                    await _mobilePacks.SaveWorkshopResourceAsync(target, new MobileWorkshopResourceRecord
                    {
                        Id = detail.Id,
                        Type = detail.Type,
                        Version = version.Version,
                        TargetId = bgResult.Detail,
                        Name = string.IsNullOrWhiteSpace(detail.Name) ? detail.Id : detail.Name,
                        Sha256 = version.Sha256 ?? "",
                        InstalledAt = DateTimeOffset.UtcNow.ToString("o"),
                    }, cancellationToken);
                }

                return new MobileContentPackDeployResult
                {
                    Ok = bgResult.Ok,
                    Message = bgResult.Ok
                        ? $"{(string.IsNullOrWhiteSpace(detail.Name) ? detail.Id : detail.Name)} v{version.Version} 已应用到 {target.Label} 的主页背景"
                        : bgResult.Message,
                    Detail = bgResult.Detail,
                    FolderName = bgResult.Detail,
                    PackId = MobilePaths.HomeBackgroundModId,
                    PackName = string.IsNullOrWhiteSpace(detail.Name) ? detail.Id : detail.Name,
                };
            }
            finally
            {
                TryDeleteFile(tempMedia);
            }
        }

        return await ConvertAndDeployPackZipAsync(
            target, detail, version, zipPath, recordInWorkshopRegistry: true, progress, cancellationToken);
    }

    /// <summary>
    /// 将设备上已有的旧版皮肤目录（<c>skins/</c>、<c>audio-schemes/</c>、<c>character-skins/</c>）
    /// 拉回本机临时目录，通过桌面 <see cref="ContentPackManager"/> 转换为标准内容包（含 SpriteAtlas 打包），再推送回设备。
    /// </summary>
    public async Task<MobileContentPackDeployResult> MigrateDeviceLegacySkinAsync(
        MobileTarget target,
        string kind,
        string sourceId,
        string? targetPackId = null,
        Action<string, int>? progress = null,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(sourceId) || sourceId.Contains('/') || sourceId.Contains('\\') || sourceId.Contains(".."))
            return new MobileContentPackDeployResult { Ok = false, Message = $"非法的旧版皮肤标识：{sourceId}" };

        var normalizedKind = kind.Trim().ToLowerInvariant();
        string remoteRelative = normalizedKind switch
        {
            "card_skin" => $"{MobilePaths.SkinsRelative}/{sourceId}",
            "audio_skin" => $"{MobilePaths.AudioSkinsRelative}/{sourceId}",
            "character_package" => $"{MobilePaths.CharacterSkinsRelative}/{sourceId}",
            _ => throw new ArgumentException($"不支持的旧版皮肤类型：{kind}"),
        };

        var workRoot = Path.Combine(Path.GetTempPath(), $"ap-mob-mig-{Guid.NewGuid():N}");
        var pulledDir = Path.Combine(workRoot, "pulled");
        var stageGameDir = Path.Combine(workRoot, "game");
        Directory.CreateDirectory(pulledDir);
        Directory.CreateDirectory(ContentPackManager.PacksRoot(stageGameDir));

        try
        {
            progress?.Invoke($"正在从设备拉取旧版皮肤 {sourceId}…", 5);
            var pulledCount = await _mobilePacks.PullRemoteLoaderSubdirAsync(
                target,
                remoteRelative,
                pulledDir,
                (msg, pct) => progress?.Invoke(msg, pct),
                cancellationToken);
            if (pulledCount == 0)
                return new MobileContentPackDeployResult { Ok = false, Message = $"设备上的旧皮肤目录 {remoteRelative} 为空" };

            progress?.Invoke("正在本机转换为 Content Patcher 内容包…", 52);
            ContentPackSummary converted = normalizedKind switch
            {
                "card_skin" => ConvertPulledCardSkin(stageGameDir, pulledDir, sourceId, targetPackId, progress, cancellationToken),
                "audio_skin" => _contentPacks.ConvertAudioSchemeDirectoryToPack(
                    stageGameDir,
                    pulledDir,
                    targetPackId ?? ("Audio." + sourceId),
                    "",
                    "",
                    "1.0.0",
                    "",
                    replaceExisting: true,
                    onProgress: (cur, tot, stage) => progress?.Invoke($"转换音效：{stage}", 52 + (tot > 0 ? cur * 18 / tot : 18)),
                    ct: cancellationToken),
                "character_package" => _contentPacks.ConvertCharacterPackagesToPack(
                    stageGameDir,
                    [(pulledDir, null)],
                    targetPackId ?? ("Char." + sourceId),
                    "",
                    "",
                    "1.0.0",
                    "从设备旧版角色皮肤迁移。",
                    replaceExisting: true,
                    onProgress: (cur, tot, stage) => progress?.Invoke($"转换角色：{stage}", 52 + (tot > 0 ? cur * 18 / tot : 18)),
                    ct: cancellationToken),
                _ => throw new ArgumentException($"不支持的类型：{kind}"),
            };

            var localPackDir = _contentPacks.ResolvePackDirectoryById(stageGameDir, converted.Id);
            return await _mobilePacks.DeployLocalPackDirectoryAsync(
                target,
                localPackDir,
                preferredFolderName: converted.FolderName,
                overwrite: true,
                progress: (msg, pct) => progress?.Invoke(msg, 70 + pct * 30 / 100),
                cancellationToken: cancellationToken);
        }
        finally
        {
            TryDeleteDirectory(workRoot);
        }
    }

    // ============================== 内部转换流程 ==============================

    private async Task<MobileContentPackDeployResult> ConvertAndDeployPackZipAsync(
        MobileTarget target,
        WorkshopResourceDetail detail,
        WorkshopResourceVersion version,
        string zipPath,
        bool recordInWorkshopRegistry,
        Action<string, int>? progress,
        CancellationToken cancellationToken)
    {
        var stageGameDir = Path.Combine(Path.GetTempPath(), $"ap-mob-stage-{Guid.NewGuid():N}");
        Directory.CreateDirectory(ContentPackManager.PacksRoot(stageGameDir));

        try
        {
            progress?.Invoke("正在整理并转换内容包…", 5);
            var localInstall = _resourceInstaller.Install(
                stageGameDir,
                detail,
                version,
                zipPath,
                cancellationToken,
                (cur, tot, stage) =>
                {
                    var pct = tot > 0 ? 5 + Math.Clamp(cur * 35 / tot, 0, 35) : 20;
                    progress?.Invoke(tot > 1 ? $"{stage} ({cur}/{tot})" : stage, pct);
                });

            var localPackDir = _contentPacks.ResolvePackDirectoryById(stageGameDir, localInstall.TargetId);
            var folderName = Path.GetFileName(localPackDir);

            var deploy = await _mobilePacks.DeployLocalPackDirectoryAsync(
                target,
                localPackDir,
                preferredFolderName: folderName,
                overwrite: true,
                progress: (msg, pct) => progress?.Invoke(msg, 40 + pct * 58 / 100),
                cancellationToken: cancellationToken);

            if (deploy.Ok && recordInWorkshopRegistry)
            {
                await _mobilePacks.SaveWorkshopResourceAsync(target, new MobileWorkshopResourceRecord
                {
                    Id = detail.Id,
                    Type = detail.Type,
                    Version = version.Version,
                    TargetId = deploy.FolderName,
                    Name = string.IsNullOrWhiteSpace(detail.Name) ? deploy.PackName : detail.Name,
                    Sha256 = version.Sha256 ?? "",
                    InstalledAt = DateTimeOffset.UtcNow.ToString("o"),
                }, cancellationToken);

                var displayName = string.IsNullOrWhiteSpace(detail.Name) ? deploy.PackName : detail.Name;
                var convertedHint = detail.Type.Equals("content_pack", StringComparison.OrdinalIgnoreCase)
                    ? ""
                    : "（已自动转换为 Content Patcher 内容包）";
                deploy.Message = $"{displayName} v{version.Version} 已装到 {target.Label}{convertedHint}（{deploy.TotalRules} 条规则）；重启游戏后生效";
            }

            return deploy;
        }
        finally
        {
            TryDeleteDirectory(stageGameDir);
        }
    }

    private ContentPackSummary ConvertPulledCardSkin(
        string stageGameDir,
        string pulledDir,
        string sourceId,
        string? targetPackId,
        Action<string, int>? progress,
        CancellationToken cancellationToken)
    {
        var displayName = sourceId;
        var author = "";
        var skinJson = Path.Combine(pulledDir, "skin.json");
        if (File.Exists(skinJson))
        {
            try
            {
                var node = JsonNode.Parse(File.ReadAllText(skinJson, Encoding.UTF8)) as JsonObject;
                displayName = node?["Name"]?.ToString() ?? node?["name"]?.ToString() ?? displayName;
                author = node?["Author"]?.ToString() ?? node?["author"]?.ToString() ?? "";
            }
            catch { }
        }

        return _contentPacks.ConvertCardSkinDirectoryToPack(
            stageGameDir,
            pulledDir,
            targetPackId ?? ("Cards." + sourceId),
            displayName,
            author,
            "1.0.0",
            "从设备旧版卡面方案迁移。",
            replaceExisting: true,
            onProgress: (cur, tot, stage) => progress?.Invoke($"转换卡面：{stage}", 52 + (tot > 0 ? cur * 18 / tot : 18)),
            ct: cancellationToken);
    }

    private async Task<MobileContentPackDeployResult?> TryConvertLegacyCardBundleAndDeployAsync(
        MobileTarget target,
        string zipPath,
        SkinArchiveInspectionResult inspection,
        Action<string, int>? progress,
        CancellationToken cancellationToken)
    {
        var workRoot = Path.Combine(Path.GetTempPath(), $"ap-mob-legacybundle-{Guid.NewGuid():N}");
        Directory.CreateDirectory(workRoot);
        try
        {
            LegacyCardSkinImportResult imported;
            try
            {
                imported = await LegacyCardSkinImporter.ImportAsync(
                    workRoot,
                    zipPath,
                    p => progress?.Invoke($"解包旧式卡面 bundle：{p.Message}", 5 + Math.Clamp(p.Percent * 35 / 100, 0, 35)),
                    cancellationToken);
            }
            catch
            {
                // 非旧式卡面 bundle（例如普通 RML 补丁包），回退到正常类型不支持提示
                return null;
            }

            if (imported.Images <= 0)
                return null;

            var skinDir = Path.Combine(new SkinManager().GetSkinsDirectory(workRoot), imported.Name);
            var packId = SanitizeSyntheticId("LegacyCards." + Path.GetFileNameWithoutExtension(zipPath));
            var displayName = string.IsNullOrWhiteSpace(inspection.Name)
                ? Path.GetFileNameWithoutExtension(zipPath)
                : inspection.Name;

            var converted = _contentPacks.ConvertCardSkinDirectoryToPack(
                workRoot,
                skinDir,
                packId,
                displayName,
                inspection.Author ?? "",
                string.IsNullOrWhiteSpace(inspection.Version) ? "1.0.0" : inspection.Version,
                string.IsNullOrWhiteSpace(inspection.Summary) ? "从旧式卡面 bundle 自动转换。" : inspection.Summary,
                replaceExisting: true,
                onProgress: (cur, tot, stage) => progress?.Invoke(
                    $"生成内容包：{stage}", 40 + (tot > 0 ? cur * 15 / tot : 15)),
                ct: cancellationToken);

            var localPackDir = _contentPacks.ResolvePackDirectoryById(workRoot, converted.Id);
            var deploy = await _mobilePacks.DeployLocalPackDirectoryAsync(
                target,
                localPackDir,
                preferredFolderName: converted.FolderName,
                overwrite: true,
                progress: (msg, pct) => progress?.Invoke(msg, 55 + pct * 45 / 100),
                cancellationToken: cancellationToken);

            if (deploy.Ok)
            {
                deploy.Message = $"已自动将旧式卡面 bundle（{imported.Images} 张）转换为 Content Patcher 内容包并安装到设备：{deploy.Message}";
            }

            return deploy;
        }
        finally
        {
            TryDeleteDirectory(workRoot);
        }
    }

    private static string SanitizeSyntheticId(string raw)
    {
        var sb = new StringBuilder(raw.Length);
        foreach (var ch in raw.Trim())
        {
            if (char.IsLetterOrDigit(ch) || ch is '.' or '_' or '-')
                sb.Append(ch);
            else
                sb.Append('_');
        }
        var cleaned = sb.ToString().Trim('.');
        return string.IsNullOrWhiteSpace(cleaned) ? "Imported_" + Guid.NewGuid().ToString("N")[..8] : cleaned;
    }

    private static void TryDeleteFile(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch { }
    }

    private static void TryDeleteDirectory(string path)
    {
        try { if (Directory.Exists(path)) Directory.Delete(path, true); } catch { }
    }
}
