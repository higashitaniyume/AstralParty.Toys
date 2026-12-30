using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using AstralParty.Toys.Models;

namespace AstralParty.Toys.Services.App;

/// <summary>
/// 本程序自己的版本信息 —— 界面上的版本胶囊（详情页顶部栏）与底部状态栏都取这里，
/// 点开还能看完整清单、一键复制。
///
/// 原则：**只报事实，不猜**。
///   * 版本号来自程序集属性（csproj 的 &lt;Version&gt;）；
///   * 提交号来自 .NET SDK 写进 InformationalVersion 的 SourceRevisionId，形如 "0.4.11+18962b1…"；
///   * 运行时 / 架构 / 操作系统直接问运行时。
/// 这样即使是自己 dotnet build 出来的（没有发布 tag、甚至改过源码），
/// 界面也能说清"这是哪一版、哪个提交、什么配置构建的"，而不是给一个脱离上下文的版本号。
/// </summary>
public static class AppInfo
{
    /// <summary>采集一次版本信息（都是只读的静态事实，可反复调用）。</summary>
    /// <param name="loaderStatus">当前游戏目录的加载器状态；传 null 时只报程序自身与内置版本。</param>
    public static AppVersionInfo Get(ModStatus? loaderStatus = null)
    {
        var assembly = typeof(AppInfo).Assembly;
        var informational = assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion ?? "";
        var fileVersion = assembly.GetCustomAttribute<AssemblyFileVersionAttribute>()?.Version ?? "";
        var (version, commit) = SplitInformationalVersion(informational);
        if (version.Length == 0)
        {
            // 极端兜底：InformationalVersion 被裁掉时，用程序集版本号（0.4.11.0 → 0.4.11）
            version = assembly.GetName().Version is { } v ? $"{v.Major}.{v.Minor}.{v.Build}" : "";
        }

        var configuration =
#if DEBUG
            "Debug";
#else
            "Release";
#endif

        // 提交信息缺失（例如从源码 zip 构建、或构建机没有 git）时，把它当"本地构建"如实说明
        var isLocalBuild = commit.Length == 0 || configuration == "Debug";

        var info = new AppVersionInfo
        {
            Version = version,
            FileVersion = fileVersion,
            Commit = commit.Length >= 7 ? commit[..7] : commit,
            CommitFull = commit,
            Configuration = configuration,
            IsLocalBuild = isLocalBuild,
            Runtime = RuntimeInformation.FrameworkDescription,
            Architecture = RuntimeInformation.ProcessArchitecture.ToString(),
            OperatingSystem = RuntimeInformation.OSDescription,
            EmbeddedLoaderVersion = ModManager.BundleLoaderVersion,
            EmbeddedSdkVersion = ModManager.BundleSdkVersion,
            AssemblyTime = GetAssemblyFileTime(assembly),
            AppDirectory = AppContext.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar)
        };
        if (loaderStatus is not null)
        {
            info.GameDirectory = loaderStatus.GameDirectory;
            info.GameRunning = loaderStatus.GameRunning;
            info.InstallState = loaderStatus.InstallState;
            info.Issues = loaderStatus.Issues.ToList();
            info.VersionSource = loaderStatus.VersionSource;
            info.ManifestStaleVersion = loaderStatus.ManifestStaleVersion;
            info.ForeignDllDescription = loaderStatus.ForeignDllDescription;
            info.LoaderPresent = loaderStatus.LoaderPresent;
            info.LoaderDisabled = loaderStatus.LoaderDisabled;
            info.LoaderManaged = loaderStatus.LoaderManaged;
            info.LoaderOrigin = loaderStatus.LoaderOrigin;
            info.InstalledLoaderVersion = loaderStatus.InstalledVersion;
            info.InstalledSdkVersion = loaderStatus.InstalledSdkVersion;
            info.InstalledModCount = loaderStatus.Mods.Count;
            info.LoaderStatusKnown = true;
        }
        info.ShortLabel = BuildShortLabel(info);
        info.DetailText = BuildDetailText(info);
        return info;
    }

    /// <summary>界面上直接显示的一行：`v0.4.11 · 18962b1`（没有提交信息就写"本地构建"）。</summary>
    private static string BuildShortLabel(AppVersionInfo info)
    {
        var label = info.Version.Length > 0 ? $"v{info.Version}" : "版本未知";
        label += info.Commit.Length > 0 ? $" · {info.Commit}" : " · 本地构建";
        return label;
    }

    /// <summary>一键复制用的完整文本（报 issue 时贴这一段就够了）。</summary>
    private static string BuildDetailText(AppVersionInfo info)
    {
        var text = new StringBuilder();
        text.Append("AstralParty.Toys ").Append(info.Version.Length > 0 ? "v" + info.Version : "（版本未知）").AppendLine();
        Append(text, "程序集版本", info.FileVersion);
        Append(text, "源码提交", info.CommitFull.Length > 0 ? info.CommitFull : "（无：不是从 git 仓库构建的）");
        Append(text, "构建配置", info.IsLocalBuild ? $"{info.Configuration}（本地构建）" : info.Configuration);
        Append(text, "内置加载器", info.EmbeddedLoaderVersion.Length > 0 ? info.EmbeddedLoaderVersion : "（未内嵌发布包）");
        Append(text, "内置 SDK", info.EmbeddedSdkVersion.Length > 0 ? info.EmbeddedSdkVersion : "（未内嵌发布包）");
        if (info.LoaderStatusKnown)
        {
            Append(text, "已安装加载器", DescribeInstalledLoader(info));
            Append(text, "加载器 SDK", info.InstalledSdkVersion.Length > 0 ? info.InstalledSdkVersion : "（未读取到）");
            Append(text, "游戏目录", info.GameDirectory);
            Append(text, "已装模组", $"{info.InstalledModCount} 个");
            Append(text, "游戏进程", info.GameRunning ? "运行中" : "未运行");
        }
        Append(text, "运行时", $"{info.Runtime} · {info.Architecture}");
        Append(text, "操作系统", info.OperatingSystem);
        Append(text, "程序集文件时间", info.AssemblyTime);
        Append(text, "程序目录", info.AppDirectory);
        return text.ToString().TrimEnd();

        static void Append(StringBuilder builder, string name, string value)
        {
            if (!string.IsNullOrWhiteSpace(value)) builder.Append(name).Append(": ").Append(value).AppendLine();
        }
    }

    /// <summary>「已安装加载器」这一行：优先反映结构化状态与来源；异常/外来/失配都如实说。</summary>
    private static string DescribeInstalledLoader(AppVersionInfo info)
    {
        if (info.InstallState == "foreign")
            return info.ForeignDllDescription.Length > 0
                ? $"检测到其他 version.dll（{info.ForeignDllDescription}）"
                : "检测到其他 version.dll（来源不明）";
        if (info.InstallState == "mismatch")
            return info.ManifestStaleVersion.Length > 0
                ? $"文件与清单不一致（清单 v{info.ManifestStaleVersion}）"
                : "文件与清单不一致（版本未知）";
        if (info.InstallState == "core_missing")
            return info.InstalledLoaderVersion.Length > 0
                ? $"v{info.InstalledLoaderVersion}（核心缺失或损坏）"
                : "核心缺失或损坏（版本未知）";
        if (info.InstallState == "incomplete")
        {
            var issuesText = info.Issues.Count > 0 ? $"：{string.Join(", ", info.Issues)}" : "";
            return info.InstalledLoaderVersion.Length > 0
                ? $"v{info.InstalledLoaderVersion}（安装不完整{issuesText}）"
                : $"安装不完整（版本未知{issuesText}）";
        }
        if (info.InstallState == "error")
            return "状态读取异常";

        if (info.InstalledLoaderVersion.Length == 0)
        {
            if (info.LoaderDisabled) return "已停用（版本未知）";
            if (info.InstallState == "dll_missing") return "version.dll 缺失（版本未知）";
            if (info.LoaderPresent) return "版本未知（安装清单缺失）";
            return info.GameDirectory.Length > 0 ? "未安装" : "未找到游戏目录";
        }

        var origin = info.LoaderOrigin switch
        {
            "bundle" => "随本程序安装",
            "installed" => "通过本程序更新",
            _ => "来源不明"
        };
        var state = info.LoaderDisabled ? "已停用" : info.LoaderPresent ? origin : "文件缺失";
        return $"v{info.InstalledLoaderVersion}（{state}）";
    }

    /// <summary>
    /// 把 `0.4.11+18962b107a9c…` 拆成 (0.4.11, 18962b107a9c…)。
    /// 只接受纯十六进制的提交号：别的注入内容（后缀、分支名等）一律当没有 —— 宁可显示"本地构建"，
    /// 也不要把一段看不懂的字符串当成提交号显示出去。
    /// </summary>
    private static (string Version, string Commit) SplitInformationalVersion(string informational)
    {
        if (string.IsNullOrWhiteSpace(informational)) return ("", "");

        var plus = informational.IndexOf('+');
        var version = (plus >= 0 ? informational[..plus] : informational).Trim();
        if (plus < 0) return (version, "");

        var hex = new string(informational[(plus + 1)..].TakeWhile(Uri.IsHexDigit).ToArray());
        return (version, hex.Length >= 7 ? hex : "");
    }

    /// <summary>程序集文件时间：本地构建时就是构建时间（发布包里则等于打包/解包时间，所以界面写"文件时间"）。</summary>
    private static string GetAssemblyFileTime(Assembly assembly)
    {
        try
        {
            var location = assembly.Location;
            if (!string.IsNullOrEmpty(location) && File.Exists(location))
            {
                return File.GetLastWriteTime(location).ToString("yyyy-MM-dd HH:mm");
            }
        }
        catch
        {
            // 单文件发布等取不到路径的情况：不显示这一行就好，不值得为它报错
        }
        return "";
    }
}

/// <summary>版本信息（字段名会以 camelCase 序列化给前端）。</summary>
public sealed class AppVersionInfo
{
    /// <summary>语义版本，如 0.4.11。</summary>
    public string Version { get; set; } = "";

    /// <summary>程序集文件版本，如 0.4.11.0。</summary>
    public string FileVersion { get; set; } = "";

    /// <summary>短提交号（7 位）；不是从 git 工作区构建的则为空串。</summary>
    public string Commit { get; set; } = "";

    /// <summary>完整提交号。</summary>
    public string CommitFull { get; set; } = "";

    /// <summary>构建配置：Release / Debug。</summary>
    public string Configuration { get; set; } = "";

    /// <summary>是否本地构建（Debug 构建、或没有提交信息）。</summary>
    public bool IsLocalBuild { get; set; }

    /// <summary>.NET 运行时描述，如 .NET 8.0.11。</summary>
    public string Runtime { get; set; } = "";

    /// <summary>进程架构，如 X64。</summary>
    public string Architecture { get; set; } = "";

    /// <summary>操作系统描述。</summary>
    public string OperatingSystem { get; set; } = "";

    /// <summary>随程序内置的加载器版本，如 2.2.1（本地开发构建可能是 dev-local）。</summary>
    public string EmbeddedLoaderVersion { get; set; } = "";

    /// <summary>随程序内置的 SDK 版本（doorstop_config 的 sdkVersion）。</summary>
    public string EmbeddedSdkVersion { get; set; } = "";

    /// <summary>是否成功读取了当前游戏目录的加载器状态；false 时下面的安装信息不可信。</summary>
    public bool LoaderStatusKnown { get; set; }

    /// <summary>结构化安装状态（ready / incomplete / mismatch / foreign / core_missing / disabled / dll_missing / not_installed / error）。</summary>
    public string InstallState { get; set; } = "";

    /// <summary>检测发现的具体问题代码列表。</summary>
    public List<string> Issues { get; set; } = new();

    /// <summary>版本号来源（manifest / bundle / history / ""）。</summary>
    public string VersionSource { get; set; } = "";

    /// <summary>清单失配时的旧清单版本号。</summary>
    public string ManifestStaleVersion { get; set; } = "";

    /// <summary>外来或失配 version.dll 的说明。</summary>
    public string ForeignDllDescription { get; set; } = "";

    /// <summary>当前游戏目录。</summary>
    public string GameDirectory { get; set; } = "";

    /// <summary>游戏进程是否正在运行。</summary>
    public bool GameRunning { get; set; }

    /// <summary>游戏目录里是否存在 version.dll。</summary>
    public bool LoaderPresent { get; set; }

    /// <summary>加载器是否已停用（version.dll 被移除但模组目录保留）。</summary>
    public bool LoaderDisabled { get; set; }

    /// <summary>加载器是否由本程序安装 / 更新（bundle 或 installed）。</summary>
    public bool LoaderManaged { get; set; }

    /// <summary>加载器来源："bundle"（随本程序安装）/ "installed"（通过本程序更新）/ ""（来源不明）。</summary>
    public string LoaderOrigin { get; set; } = "";

    /// <summary>当前游戏目录里已安装的加载器版本；读不到就是空串。</summary>
    public string InstalledLoaderVersion { get; set; } = "";

    /// <summary>当前游戏目录里已安装的 SDK 版本；读不到就是空串。</summary>
    public string InstalledSdkVersion { get; set; } = "";

    /// <summary>当前游戏目录里已安装的模组数量。</summary>
    public int InstalledModCount { get; set; }

    /// <summary>程序集文件时间（yyyy-MM-dd HH:mm）。</summary>
    public string AssemblyTime { get; set; } = "";

    /// <summary>程序所在目录。</summary>
    public string AppDirectory { get; set; } = "";

    /// <summary>一行短标签，如 `v0.4.11 · 18962b1`。</summary>
    public string ShortLabel { get; set; } = "";

    /// <summary>可复制的完整版本文本。</summary>
    public string DetailText { get; set; } = "";
}
