using System.Diagnostics;
using System.IO.Compression;
using System.Net.Http;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Win32;

namespace AstralParty.Toys.Services.Modding;

/// <summary>
/// 游戏 Mod 加载器（CesiumLoader：version.dll 薄代理 + CesiumLoader.dll 核心）与 mod 的安装 / 卸载 / 列表管理。
/// 加载器本体是两个原生 DLL：<c>version.dll</c>（Doorstop 式代理，UnityPlayer 导入它时被优先加载，
/// 只负责转发系统 version.dll 的导出）与 <c>CesiumLoader.dll</c>（配置 / 变速 / 日志 / 模组编排；
/// 由代理从**自身所在目录**加载）—— 两者必须在游戏 exe 目录里成对存在。
/// 加上内置 SDK（CesiumLoader.SDK.dll）、内置 mod（见 <see cref="BuiltInModIds"/>）、
/// 各 mod 的 sidecar 元数据（*.json）以及 doorstop_config.json，全部以「内嵌资源」编译进程序集
/// （AstralParty.Toys.ModLoader.*）。
/// 安装 = 按发布包布局把两个 DLL 落到游戏 exe 目录，并创建
/// AstralParty_ModLoader\{sdk,mods,logs} 目录结构 + 写入 doorstop_config.json；
/// 卸载前校验 DLL 哈希，避免误删他人文件。
/// </summary>
public sealed partial class ModManager
{
    public const string LoaderDllName = "version.dll";

    /// <summary>加载器核心（与 <see cref="LoaderDllName"/> 同目录，由代理在后台线程加载）。
    /// 两个文件必须成对安装/更新：只有代理时游戏照常启动但不加载任何模组，代理会在
    /// <c>AstralParty_ModLoader\logs\proxy-*.log</c> 里写清楚原因。</summary>
    public const string CoreDllName = "CesiumLoader.dll";

    public const string LoaderFolderName = "AstralParty_ModLoader";
    public const string ModsFolderName = "mods";
    /// <summary>停用的 mod 搬到这里：加载器只扫 mods，等于彻底不进游戏，DLL 也不会被游戏进程占用。</summary>
    public const string DisabledModsFolderName = "disabled_mods";
    public const string SdkFolderName = "sdk";
    public const string LogsFolderName = "logs";
    public const string ConfigFileName = "doorstop_config.json";
    public const string SdkDllName = "CesiumLoader.SDK.dll";
    public const string SampleModDllName = "ActivityLogMod.dll";

    /// <summary>加载器内置变速的倍率下限 = 1.0：加载器不支持减速，低于 1.0 的请求会被忽略。
    /// 与加载器 speedhack.h 的 kSpeedMin / SDK SpeedHack.MinSpeed 保持一致。</summary>
    public const double MinBaseSpeed = 1.0;

    /// <summary>加载器内置变速的倍率上限，与 speedhack.h 的 kSpeedMax 一致。</summary>
    public const double MaxBaseSpeed = 100.0;

    /// <summary>加载器各类超时（等待调试器 / 看门狗判定）的合法范围，与加载器 config.cpp 的
    /// <c>read_timeout_sec</c> 一致：越界会被加载器静默回退成默认值。</summary>
    public const int MinTimeoutSec = 1;
    public const int MaxTimeoutSec = 3600;

    /// <summary>更新检查单条请求超时的合法范围，与加载器 config.cpp 的对应裁剪一致（2–60 秒）。</summary>
    public const int MinUpdateCheckTimeoutSec = 2;
    public const int MaxUpdateCheckTimeoutSec = 60;

    /// <summary>
    /// 是否是发布包里的模组条目。安装以发布包内容为准：包内 mods\{ModId}\ 下的
    /// 文件全部安装，Toys 侧不再有另一份过滤清单（内置 mod 清单就是从这份包派生出来的）。
    /// </summary>
    private static bool IsPackageModEntry(string path)
    {
        if (!path.StartsWith(PackageModsPrefix, StringComparison.OrdinalIgnoreCase)) return false;
        var relative = path.Substring(PackageModsPrefix.Length);
        var separator = relative.IndexOf('/');
        return separator > 0 && separator < relative.Length - 1;
    }

    private readonly string? _profileDirectoryOverride;
    private readonly ILogger<ModManager> _logger;

    /// <param name="appDirectory">工具目录；只用于提示信息。</param>
    /// <param name="profileDirectory">配置根目录（游戏目录记忆等），显式指定供测试。</param>
    /// <param name="logger">日志器（可选；未传时使用全局门面）。</param>
    public ModManager(string appDirectory, string? profileDirectory = null, ILogger<ModManager>? logger = null)
    {
        _ = appDirectory;
        _profileDirectoryOverride = profileDirectory is { Length: > 0 } ? Path.GetFullPath(profileDirectory) : null;
        _logger = logger ?? ToysLog.CreateLogger<ModManager>();
    }

    /// <summary>
    /// 数据根目录。没显式指定时跟随 <see cref="ToysPaths.Root"/>：换了数据文件夹本次运行就跟着走。
    /// </summary>
    public string ProfileDirectory =>
        _profileDirectoryOverride ?? SpeedhackManager.ResolveProfileDirectory();

    private string StateFilePath => Path.Combine(ProfileDirectory, ToysPaths.StateFolderName, "modloader-state.json");

    // ============================== 游戏目录 ==============================

    public string? ResolveGameDirectory() => GetStoredGameDirectory() ?? SpeedhackManager.DetectGameDirectory();

    public string? GetStoredGameDirectory()
    {
        try
        {
            if (!File.Exists(StateFilePath)) return null;
            using var document = JsonDocument.Parse(File.ReadAllText(StateFilePath));
            var value = document.RootElement.TryGetProperty("gameDirectory", out var element)
                ? element.GetString() : null;
            var normalized = SpeedhackManager.NormalizeDirectoryPath(value);
            return normalized.Length == 0 ? null : normalized;
        }
        catch
        {
            return null;
        }
    }

    public void SaveStoredGameDirectory(string? directory)
    {
        var path = StateFilePath;
        var normalized = SpeedhackManager.NormalizeDirectoryPath(directory);
        AtomicWriteAllBytes(path, JsonSerializer.SerializeToUtf8Bytes(new
        {
            gameDirectory = normalized.Length == 0 ? null : normalized
        }));
    }

    // ============================== 工具 ==============================

    /// <summary>磁盘上那个 <c>version.dll</c> 到底是不是「本工具装的那一份」——决定界面该不该报冲突。
    ///
    ///   <c>"bundle"</c>    与随程序集内置的加载器逐字节一致（点「安装加载器」装的）
    ///   <c>"installed"</c> 与安装清单 <c>cesium-loader.json</c> 里记录的哈希一致（点「从 GitHub 更新」装的）
    ///   <c>""</c>          两者都不是：来源不明（旧版独立变速器 / 第三方文件 / 玩家手换的），
    ///                       覆盖或卸载前必须让用户确认
    ///
    /// ★ <c>"installed"</c> 这一条是**必需**的，也是"更新过加载器之后被一直误报成其它 version.dll"的根因：
    ///   点「从 GitHub 更新」装的是比本程序内置更新的发布包，磁盘上的文件当然和内置的不同 ——
    ///   只比内置哈希，就会把本工具自己刚装上去的加载器说成"别人的文件"，小白用户看不懂，
    ///   老用户还会因此以为更新失败了。判据换成「内置哈希 **或** 清单哈希」之后，两者都算自己人。</summary>
    internal string ClassifyLoaderOrigin(string gameDirectory, string dllPath)
    {
        if (MatchesEmbeddedLoader(dllPath)) return "bundle";
        var manifestHash = CurrentLoaderHash(gameDirectory, ReadRetainedInstallation(gameDirectory));
        return manifestHash.Length > 0 && MatchesHash(dllPath, manifestHash) ? "installed" : "";
    }

    private static bool MatchesEmbeddedLoader(string path)
        => EmbeddedLoaderHash is not null && MatchesHash(path, EmbeddedLoaderHash);

    private static bool MatchesEmbeddedCore(string path)
    {
        var files = EmbeddedPackageManifest?.Files;
        return files is not null
               && files.TryGetValue(CoreDllName, out var expectedHash)
               && IsSha256Hex(expectedHash)
               && MatchesHash(path, expectedHash);
    }

    /// <summary>只读探测外来 version.dll 的身份描述（绝不 LoadLibrary 执行 DllMain）。</summary>
    internal static string ReadForeignDllDescription(string dllPath)
    {
        try
        {
            var info = new FileInfo(dllPath);
            if (!info.Exists) return "文件不存在";
            if (info.Length == 0) return "空文件（0 字节，可能写入中断或已损坏）";
        }
        catch
        {
            return "无法读取 version.dll 文件信息";
        }

        if (SpeedhackManager.MatchesEmbeddedDll(dllPath))
            return "旧版独立变速器（speedhack-rs）";

        try
        {
            var vi = FileVersionInfo.GetVersionInfo(dllPath);
            var parts = new List<string>();
            if (!string.IsNullOrWhiteSpace(vi.ProductName)) parts.Add(vi.ProductName.Trim());
            if (!string.IsNullOrWhiteSpace(vi.CompanyName)
                && !parts.Contains(vi.CompanyName.Trim(), StringComparer.OrdinalIgnoreCase))
                parts.Add(vi.CompanyName.Trim());
            var ver = !string.IsNullOrWhiteSpace(vi.ProductVersion)
                ? vi.ProductVersion.Trim()
                : (vi.FileVersion ?? "").Trim();
            if (!string.IsNullOrWhiteSpace(ver)) parts.Add("v" + ver.TrimStart('v', 'V'));
            if (parts.Count == 0 && !string.IsNullOrWhiteSpace(vi.FileDescription))
                parts.Add(vi.FileDescription.Trim());
            if (parts.Count > 0) return string.Join(" · ", parts);
        }
        catch
        {
            // PE 无版本资源或文件异常时退回通用说明
        }

        return "来源不明的 version.dll";
    }

    /// <summary>拆分后的薄代理里一定带这个契约导出名（旧版单 DLL 加载器完全没有这个字符串）。
    /// 用它判断「盘上这个 version.dll 是否需要同目录的加载器核心」。
    ///
    /// 只**静态读文件字节**，绝不用 LoadLibrary + GetProcAddress 去探测：那会把加载器的 DllMain
    /// 跑进 Toys 自己的进程（装 inline hook、起引导线程、开控制台），后果严重。</summary>
    private const string SplitProxyMarker = "CesiumLoaderAbiVersion";

    private static readonly byte[] SplitProxyMarkerBytes = System.Text.Encoding.ASCII.GetBytes(SplitProxyMarker);

    private readonly record struct ProxyProbeResult(bool RequiresCore, bool IsEmpty, bool ReadFailed);

    private static ProxyProbeResult ProbeSplitProxy(string dllPath)
    {
        try
        {
            var length = new FileInfo(dllPath).Length;
            if (length == 0) return new ProxyProbeResult(RequiresCore: false, IsEmpty: true, ReadFailed: false);
            // 代理只有 ~40–200 KB，旧版单 DLL 也就 1 MB；再大就不可能是它，避免把超大文件读进内存。
            if (length > 8 * 1024 * 1024) return new ProxyProbeResult(RequiresCore: false, IsEmpty: false, ReadFailed: false);
            var bytes = File.ReadAllBytes(dllPath);
            if (bytes.Length == 0) return new ProxyProbeResult(RequiresCore: false, IsEmpty: true, ReadFailed: false);
            return new ProxyProbeResult(
                RequiresCore: bytes.AsSpan().IndexOf(SplitProxyMarkerBytes) >= 0,
                IsEmpty: false,
                ReadFailed: false);
        }
        catch
        {
            return new ProxyProbeResult(RequiresCore: false, IsEmpty: false, ReadFailed: true);
        }
    }

    /// <summary>盘上的 version.dll 是否"必须有核心"（= 拆分后的薄代理）。</summary>
    private static bool RequiresCoreDll(string dllPath) => ProbeSplitProxy(dllPath).RequiresCore;

    /// <summary>
    /// 游戏目录里是否还留着加载器本体（<c>version.dll</c> 或 <c>AstralParty_ModLoader\</c> 下的核心组件）。
    /// </summary>
    private static bool HasLoaderOnDisk(string gameDirectory)
        => File.Exists(Path.Combine(gameDirectory, LoaderDllName))
           || HasLoaderCoreDirectory(gameDirectory);

    /// <summary>
    /// <c>AstralParty_ModLoader\</c> 是否存在且包含加载器本体组件（配置文件、清单、SDK DLL、或非空的 mods/disabled_mods/bootstrap）。
    /// 排除 <c>prism\</c>、<c>hub-bridge\</c>、<c>skins\</c>、<c>content-packs\</c>、<c>logs\</c> 等独立数据残留，
    /// 避免未安装或已卸载加载器时被误判为「DLL 缺失 / 已停用」。
    /// </summary>
    internal static bool HasLoaderCoreDirectory(string gameDirectory)
    {
        var root = Path.Combine(gameDirectory, LoaderFolderName);
        if (!Directory.Exists(root)) return false;
        try
        {
            if (File.Exists(Path.Combine(root, ConfigFileName))) return true;
            if (File.Exists(Path.Combine(root, InstalledManifestFileName))) return true;
            if (File.Exists(Path.Combine(root, SdkFolderName, SdkDllName))) return true;
            foreach (var dirName in new[] { ModsFolderName, DisabledModsFolderName, "bootstrap" })
            {
                var sub = Path.Combine(root, dirName);
                if (Directory.Exists(sub) && Directory.EnumerateFileSystemEntries(sub).Any())
                    return true;
            }
            return false;
        }
        catch
        {
            return false;
        }
    }

    internal static bool HasLoaderDirectory(string gameDirectory) => HasLoaderCoreDirectory(gameDirectory);

    /// <summary>文件 SHA256 是否等于给定的十六进制哈希（读不到文件 / 哈希串非法 → false）。</summary>
    private static bool MatchesHash(string path, string expectedHex)
    {
        try
        {
            using var stream = File.OpenRead(path);
            return CryptographicOperations.FixedTimeEquals(
                SHA256.HashData(stream), Convert.FromHexString(expectedHex));
        }
        catch
        {
            return false;
        }
    }

    internal static void WriteAllBytesProtected(string path, byte[] bytes)
    {
        if (File.Exists(path)) File.SetAttributes(path, FileAttributes.Normal);
        File.WriteAllBytes(path, bytes);
    }

    /// <summary>原子写入文件（同目录临时文件 + 覆盖移动），避免进程中断留下 0 字节或半截清单。</summary>
    internal static void AtomicWriteAllBytes(string path, byte[] bytes)
    {
        var directory = Path.GetDirectoryName(path);
        if (!string.IsNullOrEmpty(directory)) Directory.CreateDirectory(directory);
        var temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.WriteAllBytes(temporary, bytes);
            if (File.Exists(path)) File.SetAttributes(path, FileAttributes.Normal);
            File.Move(temporary, path, overwrite: true);
        }
        finally
        {
            try
            {
                if (File.Exists(temporary)) File.Delete(temporary);
            }
            catch
            {
                // 清理临时文件失败不影响主错误传播
            }
        }
    }

    public static void OpenInExplorer(string path)
        => SpeedhackManager.OpenInExplorer(path);

    // ============================== mod 目录（启用 / 停用） ==============================

    /// <summary>启用的 mod 目录：<c>AstralParty_ModLoader\mods</c>。</summary>
    public static string ModsRoot(string gameDirectory) => Path.Combine(gameDirectory, LoaderFolderName, ModsFolderName);

    /// <summary>停用的 mod 目录：<c>AstralParty_ModLoader\disabled_mods</c>。</summary>
    public static string DisabledModsRoot(string gameDirectory) => Path.Combine(gameDirectory, LoaderFolderName, DisabledModsFolderName);
}

