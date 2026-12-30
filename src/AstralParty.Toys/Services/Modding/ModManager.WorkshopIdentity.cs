using System.IO;
using System.Text;

namespace AstralParty.Toys.Services.Modding;

public sealed partial class ModManager
{
    // SDK 启动时会重写 <ModId>.json，固定标识独立存放，且只用于比较，绝不作为路径。
    private const string WorkshopIdFile = "workshop.id";

    private static string ParseWorkshopId(string raw)
    {
        var id = raw.TrimStart('\uFEFF').Trim();
        if (id.Length is 0 or > 128 || id is "." or ".." ||
            id.Any(c => !char.IsAsciiLetterOrDigit(c) && c is not ('-' or '_' or '.')))
            throw new InvalidDataException("workshop.id 必须是有效的市场标识。");
        return id;
    }

    private static string ReadInstalledWorkshopId(string folder)
    {
        var path = Path.Combine(folder, WorkshopIdFile);
        try
        {
            var info = new FileInfo(path);
            if (!info.Exists) return "";
            if (info.Length <= 512 && !info.Attributes.HasFlag(FileAttributes.ReparsePoint))
                return ParseWorkshopId(File.ReadAllText(path));
        }
        catch (Exception ex) when (ex is IOException or InvalidDataException or UnauthorizedAccessException) { }
        // 不可读的标识不能被视为旧包，否则可能接管错误的目录。
        return "";
    }

    private static void ResolveWorkshopInstall(PackageModPlan plan, string expectedId, string mods, string disabled)
    {
        var marker = plan.Files.FirstOrDefault(f =>
            plan.RelativePathOf(f).Equals(WorkshopIdFile, StringComparison.OrdinalIgnoreCase));
        if (marker?.Entry.Length > 512) throw new InvalidDataException("workshop.id 过大。");
        var id = marker is null ? plan.ModId : ParseWorkshopId(Encoding.UTF8.GetString(ReadEntryBytes(marker.Entry)));
        if (!id.Equals(expectedId, StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException($"模组包标识 {id} 与市场登记的 {expectedId} 不一致。");
        if (BuiltInModIds.Contains(plan.ModId, StringComparer.OrdinalIgnoreCase) ||
            BuiltInModIds.Contains(id, StringComparer.OrdinalIgnoreCase))
            throw new InvalidDataException("市场模组不能替换内置模组。");

        // 只有经市场校验的单模组包能触发迁移。本地 ZIP 内的声明没有指定旧目录的权限。
        bool matched = false;
        foreach (var root in new[] { mods, disabled })
        {
            if (!Directory.Exists(root)) continue;
            if (File.GetAttributes(root).HasFlag(FileAttributes.ReparsePoint))
                throw new IOException("模组根目录是链接，无法安全迁移。");
            foreach (var dir in Directory.EnumerateDirectories(root))
            {
                var name = Path.GetFileName(dir);
                bool target = name.Equals(plan.ModId, StringComparison.OrdinalIgnoreCase);
                bool legacy = name.Equals(id, StringComparison.OrdinalIgnoreCase);
                if (File.GetAttributes(dir).HasFlag(FileAttributes.ReparsePoint))
                {
                    if (target || legacy) throw new IOException($"无法迁移链接目录 {name}。");
                    continue;
                }
                if (!File.Exists(Path.Combine(dir, name + ".dll")))
                {
                    if (target) throw new IOException($"目标目录 {name} 已被占用。");
                    continue;
                }
                var saved = ReadInstalledWorkshopId(dir);
                bool same = saved.Length > 0 ? saved.Equals(id, StringComparison.OrdinalIgnoreCase)
                    : legacy && !File.Exists(Path.Combine(dir, WorkshopIdFile));
                if (!same)
                {
                    if (target) throw new IOException($"目标目录 {name} 属于其他模组。");
                    continue;
                }
                if (matched || BuiltInModIds.Contains(name, StringComparer.OrdinalIgnoreCase))
                    throw new IOException($"市场标识 {id} 对应多个安装或内置模组，已停止更新。");
                matched = true;
                if (!target)
                {
                    plan.PreviousName = name;
                    plan.ContainerRoot = root;
                }
            }
        }
    }

    private void InstallRenamedMod(string gameDirectory, PackageModPlan plan, string staged, string destination)
    {
        var oldName = plan.PreviousName!;
        var source = Path.Combine(plan.ContainerRoot, oldName);
        var owned = ReadModPackageManifest(gameDirectory, oldName);
        if (!File.Exists(Path.Combine(staged, plan.ModId + ".dll")))
            throw new InvalidDataException("暂存的新版缺少主 DLL。");

        // 不把旧程序集带到新版。保留玩家配置、数据与自行添加的文件，冲突的旧文件仍在完整备份里。
        var options = new EnumerationOptions
        {
            RecurseSubdirectories = true, AttributesToSkip = FileAttributes.ReparsePoint, IgnoreInaccessible = false
        };
        foreach (var file in Directory.EnumerateFiles(source, "*", options))
        {
            var relative = Path.GetRelativePath(source, file).Replace('\\', '/');
            var keep = relative.Equals(ModConfigFileName, StringComparison.OrdinalIgnoreCase) ||
                relative.StartsWith("data/", StringComparison.OrdinalIgnoreCase);
            if (!keep && (relative.Equals(WorkshopIdFile, StringComparison.OrdinalIgnoreCase) ||
                relative.Equals(oldName + ".json", StringComparison.OrdinalIgnoreCase) ||
                Path.GetExtension(relative).Equals(".dll", StringComparison.OrdinalIgnoreCase) ||
                Path.GetExtension(relative).Equals(".pdb", StringComparison.OrdinalIgnoreCase) ||
                owned?.Contains(relative) == true)) continue;
            var target = Path.Combine(staged, relative);
            if (!IsInside(staged, target)) throw new IOException("玩家文件路径超出模组目录。");
            if (!keep && File.Exists(target)) continue;
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            File.Copy(file, target, overwrite: keep);
        }

        // 备份与暂存均在加载器目录同卷。替换失败时将原目录直接搬回，不删除任何旧文件。
        var backupRoot = Path.Combine(gameDirectory, LoaderFolderName, ".mod-rename-backups");
        if (Directory.Exists(backupRoot) && File.GetAttributes(backupRoot).HasFlag(FileAttributes.ReparsePoint))
            throw new IOException("备份目录不能是链接。");
        var backup = Path.Combine(backupRoot, Guid.NewGuid().ToString("N"), oldName);
        Directory.CreateDirectory(Path.GetDirectoryName(backup)!);
        Directory.Move(source, backup);
        try { Directory.Move(staged, destination); }
        catch
        {
            Directory.Move(backup, source);
            throw;
        }
    }
}
