namespace AstralParty.Toys.Models;

/// <summary>
/// 加载界面（全屏加载遮罩）的玩家配置，落盘在 &lt;加载器目录&gt;\boot-overlay.json。
///
/// 这是加载器 SDK 的界面参数，不是 doorstop_config.json 的一部分：门开关（enabled / 变速）属于原生层，
/// 界面外观属于托管层，混在一个文件里会让「保存加载器设置」整体重写时互相踩。
/// </summary>
public sealed class BootOverlayConfig
{
    /// <summary>是否显示全屏加载界面。</summary>
    public bool Enabled { get; set; } = true;

    /// <summary>加载完成后是否等待点击「进入游戏」；默认 false = 自动进入。</summary>
    public bool WaitForClick { get; set; } = false;

    /// <summary>自动进入前在完成画面停留的秒数（仅 WaitForClick=false 时生效）。</summary>
    public double AutoEnterHoldSeconds { get; set; } = 0.24;

    /// <summary>背景不透明度 0~1（只影响背景色块，不影响文字与时间轴）。</summary>
    public double BackgroundOpacity { get; set; } = 0.95;

    /// <summary>背景色（#RRGGBB 或 #RRGGBBAA，透明度以 BackgroundOpacity 为准）。</summary>
    public string BackgroundColor { get; set; } = "#FBB8D9";

    /// <summary>底部横幅底色。</summary>
    public string BannerColor { get; set; } = "#F5A8CF";

    /// <summary>进度条填充色。</summary>
    public string ProgressColor { get; set; } = "#F2579E";

    /// <summary>时间轴与边框强调色。</summary>
    public string AccentColor { get; set; } = "#F0478F";

    /// <summary>时间轴可见行数（3~14）。</summary>
    public int TimelineRows { get; set; } = 9;

    /// <summary>时间轴行距（像素）。</summary>
    public double RowSpacing { get; set; } = 78;

    /// <summary>底部横幅高度（像素，重启游戏生效）。</summary>
    public double BannerHeight { get; set; } = 96;

    /// <summary>退场淡出时长（秒）。</summary>
    public double ExitFadeSeconds { get; set; } = 0.32;

    /// <summary>进度条插值速度。</summary>
    public double ProgressLerpSpeed { get; set; } = 2.5;

    /// <summary>「进入游戏」按钮文案。</summary>
    public string EnterText { get; set; } = "进入游戏";

    /// <summary>「退出」按钮文案。</summary>
    public string QuitText { get; set; } = "退出";

    /// <summary>确认进入的快捷键（逗号分隔，支持 Enter / KeypadEnter / Space）。</summary>
    public string EnterKeys { get; set; } = "Enter,Space";

    /// <summary>是否显示进度条上的角色走路动画。</summary>
    public bool MascotEnabled { get; set; } = true;

    /// <summary>抽签模式：random / fixed / off。</summary>
    public string MascotMode { get; set; } = "random";

    /// <summary>fixed 模式使用的 Addressables 动画键（如 Hero107_04_Walk_PC）。</summary>
    public string MascotKey { get; set; } = "";

    /// <summary>小人显示高度（像素）。</summary>
    public double MascotHeightPx { get; set; } = 172;

    /// <summary>是否水平镜像（原生走路精灵默认朝左）。</summary>
    public bool MascotFlip { get; set; } = true;

    /// <summary>走路播放速度倍率（0.25~2）。</summary>
    public double MascotSpeed { get; set; } = 1;

    /// <summary>单个候选的加载超时（毫秒）。</summary>
    public int MascotLoadTimeoutMs { get; set; } = 3000;

    /// <summary>最多尝试几个候选。</summary>
    public int MascotMaxAttempts { get; set; } = 3;

    /// <summary>避开最近抽到过的角色数（0 = 不避重）。</summary>
    public int MascotAvoidRecentCount { get; set; } = 10;

    /// <summary>小人淡入时长（秒）。</summary>
    public double MascotFadeSeconds { get; set; } = 0.25;
}
