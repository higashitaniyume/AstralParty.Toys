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

        // 如果首次使用新引擎前，旧版 RML 在游戏目录留下了 .modded_bak，优先拿纯净原档而不是已被改写过的 catalog。
        if (layout.CatalogJsonExists)
        {
            if (!File.Exists(backupJson))
            {
                var rmlBak = layout.CatalogJsonPath + ".modded_bak";
                var source = File.Exists(rmlBak) && TryValidateJson(rmlBak)
                    ? rmlBak
                    : layout.CatalogJsonPath;
                File.Copy(source, backupJson, overwrite: false);
            }
            else if (!IsCatalogModifiedByTool(layout.CatalogJsonPath)
                && HasNewerCleanCatalog(layout.CatalogJsonPath, backupJson))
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
            var source = File.Exists(rmlBak) && TryValidateBundle(rmlBak)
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
            return text.Contains("AstralParty_ModLoader", StringComparison.OrdinalIgnoreCase)
                || text.Contains("AstralParty_ResourceMods", StringComparison.OrdinalIgnoreCase)
                || text.Contains("_generated", StringComparison.OrdinalIgnoreCase);
        }
        catch
        {
            return false;
        }
    }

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
            File.Copy(backupJson, temp, overwrite: true);
            _ = CatalogWorkspace.LoadJson(temp);
            File.Move(temp, layout.CatalogJsonPath, overwrite: true);
            onStep?.Invoke(58, "官方 catalog JSON 已写回", Path.GetFileName(layout.CatalogJsonPath));
        }

        if (File.Exists(backupBundle) && layout.CatalogBundleExists)
        {
            onStep?.Invoke(65, "还原官方 catalog.bundle", Path.GetFileName(layout.CatalogBundlePath));
            var temp = layout.CatalogBundlePath + ".prism-restore";
            File.Copy(backupBundle, temp, overwrite: true);
            _ = CatalogWorkspace.LoadBundle(temp);
            File.Move(temp, layout.CatalogBundlePath, overwrite: true);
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
            try { if (File.Exists(path)) File.Delete(path); } catch { }
        }

        var oldGenerated = Path.Combine(layout.GameDirectory, "_generated");
        try { if (Directory.Exists(oldGenerated)) Directory.Delete(oldGenerated, true); } catch { }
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
