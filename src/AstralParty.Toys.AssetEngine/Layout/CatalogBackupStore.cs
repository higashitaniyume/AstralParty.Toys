using System.Text.Json;
using AddressablesTools;
using AstralParty.Toys.AssetEngine.Catalog;

namespace AstralParty.Toys.AssetEngine.Layout;

/// <summary>
/// 统一管理 <c>prism\backup\&lt;ver&gt;\</c> 下的官方纯净 Catalog 备份。
/// 不再在 LocalLow 或游戏安装目录散落 <c>.modded_bak</c> / <c>.modded_ref</c> / <c>.modded_hash</c>。
/// </summary>
public static class CatalogBackupStore
{
    public static (string BackupJsonPath, string BackupBundlePath) EnsureBackups(AstralGameLayout layout)
    {
        var backupDir = layout.Prism.BackupDirectory(layout.CatalogVersion);
        Directory.CreateDirectory(backupDir);

        var backupJson = Path.Combine(backupDir, $"catalog_{layout.CatalogVersion}.json");
        var backupBundle = Path.Combine(backupDir, "catalog.bundle");
        var liveJsonModified = layout.CatalogJsonExists && IsCatalogModifiedByTool(layout.CatalogJsonPath);

        // 仅当现行 catalog 已被工具改写时，才优先采用旧版 RML 遗留的纯净 .modded_bak；
        // 避免游戏热更后现行干净 catalog 被过期 .modded_bak 降级。
        if (layout.CatalogJsonExists)
        {
            if (!File.Exists(backupJson))
            {
                var rmlBak = layout.CatalogJsonPath + ".modded_bak";
                var source = liveJsonModified && File.Exists(rmlBak) && TryValidateJson(rmlBak) && !IsCatalogModifiedByTool(rmlBak)
                    ? rmlBak
                    : layout.CatalogJsonPath;
                File.Copy(source, backupJson, overwrite: false);
            }
            else if (!liveJsonModified
                && (HasNewerCleanCatalog(layout.CatalogJsonPath, backupJson) || IsCatalogModifiedByTool(backupJson)))
            {
                // 同主版本号（例如 3.3.0）下游戏在线热更后 LocalLow 中的 catalog 会刷新 m_BuildResultHash；
                // 若当前游戏 catalog 未经 Mod 改写，则同步刷新备份，避免后续应用把热更后的 catalog 降级回旧版本。
                File.Copy(layout.CatalogJsonPath, backupJson, overwrite: true);
                if (layout.CatalogBundleExists)
                    File.Copy(layout.CatalogBundlePath, backupBundle, overwrite: true);
            }
        }

        if (!File.Exists(backupBundle) && layout.CatalogBundleExists)
        {
            var rmlBak = layout.CatalogBundlePath + ".modded_bak";
            var source = liveJsonModified && File.Exists(rmlBak) && TryValidateBundle(rmlBak)
                ? rmlBak
                : layout.CatalogBundlePath;
            File.Copy(source, backupBundle, overwrite: false);
        }

        return (backupJson, backupBundle);
    }

    public static bool IsCatalogModifiedByTool(string jsonPath)
    {
        if (!File.Exists(jsonPath)) return false;
        try
        {
            var text = File.ReadAllText(jsonPath);
            return text.Contains(PrismStoreLayout.LoaderFolderName, StringComparison.OrdinalIgnoreCase)
                || ContainsLegacyPathMarker(text);
        }
        catch
        {
            return false;
        }
    }

    /// <summary>检测 catalog JSON 是否仍引用旧版资源引擎目录（<c>AstralParty_ResourceMods</c> 或 <c>_generated</c>）。</summary>
    public static bool HasLegacyCatalogReferences(string jsonPath)
    {
        if (string.IsNullOrEmpty(jsonPath) || !File.Exists(jsonPath)) return false;
        try
        {
            return ContainsLegacyPathMarker(File.ReadAllText(jsonPath));
        }
        catch
        {
            return false;
        }
    }

    /// <summary>
    /// 扫描现行 <c>catalog_&lt;ver&gt;.json</c> 的 <c>m_InternalIds</c>，找出指向旧版路径
    /// （<c>AstralParty_ResourceMods</c> 或 <c>_generated</c>）且磁盘文件已不存在的悬空路径。
    /// </summary>
    public static IReadOnlyList<string> FindDanglingLegacyCatalogPaths(AstralGameLayout layout, int maxResults = 50)
    {
        if (!layout.CatalogJsonExists) return [];
        string text;
        try
        {
            text = File.ReadAllText(layout.CatalogJsonPath);
        }
        catch
        {
            return [];
        }

        if (!ContainsLegacyPathMarker(text)) return [];

        var results = new List<string>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        try
        {
            using var doc = JsonDocument.Parse(text);
            if (!doc.RootElement.TryGetProperty("m_InternalIds", out var ids) || ids.ValueKind != JsonValueKind.Array)
                return [];

            foreach (var item in ids.EnumerateArray())
            {
                if (item.ValueKind != JsonValueKind.String) continue;
                var id = item.GetString();
                if (string.IsNullOrWhiteSpace(id) || !ContainsLegacyPathMarker(id)) continue;
                if (!Path.IsPathRooted(id) || File.Exists(id)) continue;
                if (!seen.Add(id)) continue;
                results.Add(id);
                if (results.Count >= maxResults) break;
            }
        }
        catch
        {
            return [];
        }

        return results;
    }

    /// <summary>判断文本是否包含旧版资源引擎目录路径标记（按目录分隔符匹配 <c>_generated</c>，避免误伤正常文件名）。</summary>
    public static bool ContainsLegacyPathMarker(string? text)
    {
        if (string.IsNullOrEmpty(text)) return false;
        return text.Contains(PrismStoreLayout.LegacyStoreFolderName, StringComparison.OrdinalIgnoreCase)
            || text.Contains("/_generated/", StringComparison.OrdinalIgnoreCase)
            || text.Contains("\\_generated\\", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>判断指定 backup catalog JSON 是否存在、格式有效且未被工具改写。</summary>
    public static bool IsCleanValidCatalogJson(string jsonPath) =>
        !string.IsNullOrEmpty(jsonPath) && File.Exists(jsonPath) && TryValidateJson(jsonPath) && !IsCatalogModifiedByTool(jsonPath);

    /// <summary>判断指定 backup catalog.bundle 是否存在且可被 AddressablesTools 正常解析。</summary>
    public static bool IsValidCatalogBundle(string bundlePath) =>
        !string.IsNullOrEmpty(bundlePath) && File.Exists(bundlePath) && TryValidateBundle(bundlePath);

    public static string? TryReadBuildResultHash(string jsonPath)
    {
        if (!File.Exists(jsonPath)) return null;
        try
        {
            using var fs = File.OpenRead(jsonPath);
            using var doc = JsonDocument.Parse(fs);
            return doc.RootElement.TryGetProperty("m_BuildResultHash", out var prop)
                ? prop.GetString()
                : null;
        }
        catch
        {
            return null;
        }
    }

    private static bool HasNewerCleanCatalog(string liveJsonPath, string backupJsonPath)
    {
        var liveHash = TryReadBuildResultHash(liveJsonPath);
        var backupHash = TryReadBuildResultHash(backupJsonPath);
        if (string.IsNullOrEmpty(liveHash) || string.IsNullOrEmpty(backupHash))
            return false;
        return !string.Equals(liveHash, backupHash, StringComparison.OrdinalIgnoreCase);
    }

    public static void RestoreFromBackup(AstralGameLayout layout, Action<int, string, string>? onStep = null)
    {
        var backupDir = layout.Prism.BackupDirectory(layout.CatalogVersion);
        var backupJson = Path.Combine(backupDir, $"catalog_{layout.CatalogVersion}.json");
        var backupBundle = Path.Combine(backupDir, "catalog.bundle");

        if (!File.Exists(backupJson))
            throw new InvalidOperationException("找不到 catalog 备份，无法还原。请让 Steam 校验游戏文件。");

        RestoreFiles(layout, backupJson, backupBundle, onStep);
    }

    public static void RestoreFiles(AstralGameLayout layout, string backupJson, string backupBundle, Action<int, string, string>? onStep = null)
    {
        if (File.Exists(backupJson))
        {
            onStep?.Invoke(30, "还原官方 catalog JSON", Path.GetFileName(layout.CatalogJsonPath));
            var temp = layout.CatalogJsonPath + ".prism-restore";
            try
            {
                File.Copy(backupJson, temp, overwrite: true);
                _ = CatalogWorkspace.LoadJson(temp);
                File.Move(temp, layout.CatalogJsonPath, overwrite: true);
            }
            finally
            {
                TryDeleteFile(temp);
            }
            onStep?.Invoke(58, "官方 catalog JSON 已写回", Path.GetFileName(layout.CatalogJsonPath));
        }

        if (File.Exists(backupBundle) && layout.CatalogBundleExists)
        {
            onStep?.Invoke(65, "还原官方 catalog.bundle", Path.GetFileName(layout.CatalogBundlePath));
            var temp = layout.CatalogBundlePath + ".prism-restore";
            try
            {
                File.Copy(backupBundle, temp, overwrite: true);
                _ = CatalogWorkspace.LoadBundle(temp);
                File.Move(temp, layout.CatalogBundlePath, overwrite: true);
            }
            finally
            {
                TryDeleteFile(temp);
            }
            onStep?.Invoke(88, "官方 catalog.bundle 已写回", Path.GetFileName(layout.CatalogBundlePath));
        }
    }

    /// <summary>清理旧版 RML 遗留的辅助标记文件（不删除任何用户包）。</summary>
    public static void CleanupLegacyRmlSidecars(AstralGameLayout layout)
    {
        var candidates = new[]
        {
            layout.CatalogJsonPath + ".modded_ref",
            layout.CatalogJsonPath + ".modded_bak",
            layout.CatalogJsonPath + ".modded_hash",
            layout.CatalogBundlePath + ".modded_ref",
            layout.CatalogBundlePath + ".modded_bak",
            layout.CatalogBundlePath + ".modded_hash",
            Path.Combine(layout.GameDirectory, "rml.data"),
            Path.Combine(layout.GameDirectory, "rml.info")
        };

        foreach (var path in candidates)
        {
            TryDeleteFile(path);
        }

        var oldGenerated = Path.Combine(layout.GameDirectory, "_generated");
        try { if (Directory.Exists(oldGenerated)) Directory.Delete(oldGenerated, true); } catch { }
    }

    private static void TryDeleteFile(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch { }
    }

    private static bool TryValidateJson(string path)
    {
        try
        {
            _ = AddressablesCatalogFileParser.FromJsonString(File.ReadAllText(path));
            return true;
        }
        catch { return false; }
    }

    private static bool TryValidateBundle(string path)
    {
        try
        {
            _ = AddressablesCatalogFileParser.FromBundle(path);
            return true;
        }
        catch { return false; }
    }
}
