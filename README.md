<div align="center">

# AstralParty.Toys — 吉星派对（Astral Party）工具箱

## 感谢您选择 AstralParty.Toys！

### 反馈问题与建议：企鹅群 **1071939984** ｜ [QQ 频道](https://pd.qq.com/s/0jt9c30c1p) ｜ [Discord](https://discord.gg/SZaYSwGX94) ｜ [Telegram](https://t.me/+w2DlSFq8qdg1NjRl)

<img width="128" height="128" alt="UT_AccountHeadShot_70902" src="https://github.com/user-attachments/assets/5033cec1-86a9-41ef-8bda-af56f36a3a0e" />


回放复盘 · 皮肤创作 · 模组与资源市场 · 移动端支持 · 游戏多开与变速

[![Release](https://img.shields.io/github/v/release/aspatoys/AstralParty.Toys?include_prereleases&style=flat-square&label=release)](https://github.com/aspatoys/AstralParty.Toys/releases)
[![Release CI](https://img.shields.io/github/actions/workflow/status/aspatoys/AstralParty.Toys/release.yml?style=flat-square&label=Release%20CI)](https://github.com/aspatoys/AstralParty.Toys/actions/workflows/release.yml)
[![Platform](https://img.shields.io/badge/platform-Windows%20x64-555?style=flat-square)](#安装)
[![License](https://img.shields.io/badge/license-AGPL--3.0-555?style=flat-square)](LICENSE)

![.NET 8](https://img.shields.io/badge/.NET-8-512BD4?style=flat-square&logo=dotnet&logoColor=white)
![WebView2](https://img.shields.io/badge/WebView2-555?style=flat-square)
![React](https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react&logoColor=white)

[下载最新版](https://github.com/aspatoys/AstralParty.Toys/releases/latest) · [国内高速下载（CNB）](https://cnb.cool/aspatoys/AstralParty.Toys/-/releases) · [更新记录](CHANGELOG.md) · [安全策略](SECURITY.md) · [CesiumLoader](https://github.com/aspatoys/CesiumLoader) · [Android](https://github.com/aspatoys/AstralParty.Toys.Android) · [iOS](https://github.com/aspatoys/AstralParty.Toys.iOS) · [Linux](https://github.com/ParticleG/AstralParty.Toys.Linux)

</div>

---

> **国内高速下载**：[CNB 官方镜像](https://cnb.cool/aspatoys/AstralParty.Toys/-/releases)

《吉星派对 / Astral Party》桌面工具箱，整合回放库、离线分析、角色与卡牌皮肤编辑，以及配套模组加载器 [CesiumLoader](https://github.com/aspatoys/CesiumLoader)。回放解析与素材转换在本机完成，下载回放、获取更新和部分模组功能需要联网。

<img width="1120" height="740" alt="image" src="https://github.com/user-attachments/assets/8af19711-ed3a-45c8-9d33-83789f196429" />

## 安装


```powershell
winget install Hiynet.AstralParty.Toys
```

更新已安装版本：

```powershell
winget upgrade Hiynet.AstralParty.Toys
```

> 通过 WinGet 安装会自动处理 `.NET 8 Desktop Runtime` 依赖；从旧版升级时，安装程序会自动清空安装目录内的旧程序文件以切换运行环境（游戏目录内的模组与 `Documents\AstralPartyReplays` 中的回放和皮肤均会保留）。

也可从 [Releases](https://github.com/aspatoys/AstralParty.Toys/releases/latest) 或 [CNB 国内高速下载](https://cnb.cool/aspatoys/AstralParty.Toys/-/releases) 手动下载（同时提供自包含与框架依赖版本），不确定选哪个时优先选择 **x64 自包含安装包**。

下载时看文件名：**`self-contained` = 自包含，自带 .NET 8**；**`framework-dependent` = 框架依赖，需要另行安装 .NET 8 Desktop Runtime**。不确定选哪个时，推荐 `win-x64-self-contained-installer.exe`。

所有文件名均以 `AstralParty.Toys-<版本>-` 开头，后缀对应如下：

| 版本 | 文件名后缀 | 适用场景 |
| --- | --- | --- |
| 自包含安装包 | `win-x64-self-contained-installer.exe` | 自带 .NET 8，支持选择安装目录与快捷方式 |
| 框架依赖安装包 | `win-x64-framework-dependent-installer.exe` | 体积更小，需要 .NET 8 Desktop Runtime |
| 自包含便携版 | `win-x64-self-contained-portable.zip` | 自带 .NET 8，解压运行 |
| 框架依赖便携版 | `win-x64-framework-dependent-portable.zip` | 解压运行，需要 .NET 8 Desktop Runtime |
| 自包含单文件版 | `win-x64-self-contained-single-file.exe` | 自带 .NET 8，单个 EXE 分发 |
| 框架依赖单文件版 | `win-x64-framework-dependent-single-file.exe` | 单个 EXE 分发，需要 .NET 8 Desktop Runtime |

运行环境：Windows 10/11 x64、Microsoft Edge WebView2 Evergreen Runtime。框架依赖版本还需 [.NET 8 Desktop Runtime](https://dotnet.microsoft.com/download/dotnet/8.0)。安装时所选目录必须为空（升级已有安装除外）。安装器说明见 [安装文档](installer/README.md)。

如果本机没有安装 Evergreen 运行时，或者想固定使用某个版本，可以把环境变量 `WEBVIEW2_BROWSER_EXECUTABLE_FOLDER` 指向固定版本运行时的目录（该目录里应有 `msedgewebview2.exe`，即微软固定版本分发包解压后的文件夹）。设置后工具箱优先使用它；变量指向的目录无效时回退到系统安装的运行时，并在运行日志里记一条警告。

软件更新按当前这份程序的形式来：安装版运行安装程序；单文件版替换手头的 EXE；便携版把新文件覆盖进程序文件夹（你自己放进去的文件不动）。后两种会先关闭程序、替换完成后自动重新打开，替换失败会还原成原来的版本。也可以选「改用安装版」，把程序装到「本机应用」目录并加一个桌面快捷方式，以后按安装版更新。没法原地替换时（例如程序所在目录没有写入权限），设置页会说明原因并给出下载页地址，不会另外装一份。

> **Linux / Proton（实验性）**：参见 [Linux 安装部署指南](docs/linux-proton.md)。
> 此方法通过 Proton 运行 Windows 版本，不提供原生 Linux 构建。

## 功能

| 模块 | 能力 |
| --- | --- |
| 回放库 | 扫描、归档、放回游戏、版本升级、搜索与整理；按回放 ID 从官方 CDN 下载，支持区服选择 |
| 对局复盘 | 对局摘要、踩中刷怪地块并触发刷新的统计、玩家表现（曲线与逐回合数据）、按回合事件，以及筹码候选、刷新、选择、品质与来源<img width="1920" height="1152" alt="image" src="https://github.com/user-attachments/assets/cb66a36c-7bea-4852-a6f8-46138d3e1279" /> |
| 专业分析 | protobuf 消息、原始帧、JSON 导出与 AI 摘要 |
| 角色皮肤 | Content Patcher 统一工作台：多人物方案、立绘与多页 Sprite 动作图集打包、从本机游戏资源导出原皮模板、透明 `.usm` 技能演出生成与旧式皮肤包自动迁移 <img width="1920" height="1152" alt="image" src="https://github.com/user-attachments/assets/c810664d-f0cf-4cbc-ad7e-7b211bf0f483" /> |
| 卡牌皮肤 | 基于 Content Patcher 内容包管理静态与动态卡面（普通/全图 `.usm` 动态卡面）、音效/BGM 与自定义 Key，支持多方案与跨端通用 ZIP 导入导出 |
| 主页背景 | 用图片或视频替换游戏主页背景；内置 TenkinMori 的 HomeBackgroundMod，图片自动裁成 16:9，视频只接受 H.264 / VP8 编码，放不出来时自动改用图片背景 |
| 战损立绘 | 使用市场版 SkinChanceMod（TenkinMori）按血量切换局内左下角立绘：按皮肤导入三档贴图，调整血量上限、缩放与偏移，改完游戏内热重载生效 |
| 模组管理 | 安装、更新、卸载 CesiumLoader；支持启动门就绪即启动机制；支持检查已装第三方模组更新与一键批量更新；导入模组包（ZIP）或单个 DLL、编辑多语言配置说明与绑定热键；升级保留配置与停用状态、旧版本残留移入回收站，降级需确认 |
| 模组方案 | 把当前启用状态、每个模组的配置与加载器设置保存成一套方案，随时一键切换；概览页选中即套用，方案全局共享；每次操作都能在「历史与回滚」里按原始内容还原 |
| 资源模组 | 内置 `AstralParty.Toys.AssetEngine` 引擎（工作区位于 `AstralParty_ModLoader/prism`），兼容 RML 格式 ZIP 与 AstralPack 资源包，解析 `.bundle`、`mod.json`、`replace.txt`、图片与 Patch 并改写 Addressables catalog；支持进度显示、操作日志、启停、删除与一键还原官方资源 |
| 市场 | 整合「模组市场」与「资源市场」：支持目录快照快速浏览、搜索、标签/类型/分级筛选、排序与页码跳转；独立详情页按「详情 / 版本 / README / 许可证」展示图文介绍与依赖检查；支持 1–16 线程并发分段下载、断点续传与哈希校验；支持 `aspatoys://` 协议从网页直接唤起安装 <img width="1920" height="1152" alt="image" src="https://github.com/user-attachments/assets/4acf080e-0807-4d00-a53e-4296d4e1a28f" /> |
| 移动设备 | 支持通过 USB 连接对安卓（ADB）与 iOS（AFC / `house_arrest`）设备检测环境、投放移动端 CesiumLoader 载荷与管理模组/内容包；同时提供「离线安卓目录」通道（面向华为鸿蒙等无 ADB 机型），支持一键导出手机覆盖包 `.zip` |
| 我的账号 | 查看本地账号角色参战与胜率、好友列表，以及按 UID 免登录快查玩家资料与近期对局表现 |
| 组队大厅 | 支持国服/国际服分区浏览与创建车队房间、队内实时聊天、多开按区服与账号路由自动开房/进房、全局悬浮车队状态栏、个人公开名片与战绩统计，以及邮箱/Microsoft 登录与 TOTP 二次验证 |
| 启动与变速 | 管理多个游戏版本，选择 Steam 或绕过 Steam 启动，设置基础倍率与游戏内变速热键，支持控制台 Debug Shell 开关 |
| 游戏多开 | 管理多套账号档案（profile）：新建、改名、删除（进回收站）、打开目录，页面上方可直接选择当前使用的档案；切换后由加载器把账号 / 存档 / 回放目录重定向过去，可直接用选中的档案启动游戏 <img width="1920" height="1152" alt="image" src="https://github.com/user-attachments/assets/857a2d9b-c1da-4db0-b1fe-47091b6a5aaa" /> |
| 存储与清理 | 可视化环形饼状图展示空间占用分布，全面覆盖游戏旧版本 Addressables 缓存/孤儿 bundle 及工具自身全部目录（WebView2 缓存、文档数据目录、多开外壳硬链接与目录联接等）；支持按风险勾选清理（过程可随时取消）以及整目录 NTFS 目录联接迁移与还原 |
| 数据与日志 | 配置、缓存、日志与回放集中在可自定义的数据文件夹；支持官方 CNB 国内下载镜像源与四语实时切换；支持结构化诊断日志导出（可自选采集类别并内置凭据脱敏） |

CesiumLoader 随附 29 个内置模组：行为日志、自由相机、变速热键、回合倒计时、战斗胜率助手、自动感谢、岔路标记、回合置前、隐藏 HUD、快捷短语、消息停留、主页底栏、帧率解锁、多语言支持、PVE 波次预告、星币商店一键购买、角色半透明、商店与筹码看板、选人地图预览、关键筹码置顶、PVE 面板、天使模式解锁、加载器更新提示、系统字体、工具箱玩家标识、组队大厅桥接、内容补丁引擎（ContentPatcherMod）、游戏卡死监测、玩家行为统计。功能与配置详见 [加载器文档](https://github.com/aspatoys/CesiumLoader#内置模组)。模组加载支持启动门机制，就绪后立刻启动；安装与模组配置变更通常需要重启游戏。

变速范围为 **1–100 倍**，建议不超过 3 倍；倍率会影响动画、演出、回合与网络超时。默认 `Delete` 切换正常速度与上次倍率，`Alt` + `=` / `Alt` + `-` 调整倍率。

「游戏多开」按档案管理账号数据：每个档案是一套独立的本地账号缓存、存档与回放，切换后由加载器在游戏进程内重定向目录，游戏文件不复制。页面顶部可以直接选择当前使用的档案。档案名只支持英文字母、数字和下划线（最多 32 个字符），输入时会实时提示是否合法或重名；每个档案可以写一条备注（保存在档案目录的 `.profile.json` 里）。启动方式上，**默认档案**可选「从 Steam 启动」或「绕过 Steam 启动」，其它档案固定用**绕过 Steam 启动**（换档案就是换账号，不再让 Steam 决定用哪个会话），启动时会同步加载器的 Steam 绕过开关。切换在下次启动游戏时生效；首次使用某个档案时会自动把下载缓存硬链接过去，不必重新下载。PlayerPrefs（分辨率、自动登录标记）与 `Player.log` 不随档案隔离；同时运行多个实例需要不同的 exe 路径，同一账号不能同时在线。

市场默认连接 `https://forge.hiynet.com`，可在「系统设置 → 市场」换成其它部署地址。首次进入会展示第三方模组说明，同意后才会连接市场服务；关闭说明只对本次生效，下次进入会再次询问。模组包可能由作者托管、也可能由市场直接保存，工具箱只负责下载、校验 SHA-256 并安装；随附的内置模组不能从市场安装或覆盖。安装时勾选注册 `aspatoys://` 协议后，网页可通过 `aspatoys://install-mod?id=<模组ID>&version=<版本>`（版本可省略）唤起工具箱打开对应模组详情，由用户确认后再安装；单文件版和便携版不注册该协议。工具箱对外打开的网页链接会带上 `?from=app.aspatoys.hiynet.localhost` 标识来源。

### 模组方案

「模组方案」把当前状态存成一套可切换的组合：哪些模组启用、每个模组的 `config.json` 内容、加载器设置（倍速、控制台、Steam / TapTap 绕过、日志与排查开关等；不含随加载器版本走的 `sdkVersion`，也不含加载器停用开关与多开档案）。方案保存在数据文件夹里、全局共享，可以套用到任意游戏目录；方案里没有装上的模组会被跳过，没记录在当前状态里的新模组不会被改动。

在模组页「保存当前为新方案」；「概览 → 模组方案」和模组页的下拉都能**选中即套用**，套用前会列出会启用 / 停用哪些模组、改写几份配置、加载器有哪些项会变，确认后才执行，重启游戏生效。方案不包含模组本体（DLL 与资源），换机或重装后需要先装好模组再套用。「游戏多开」页只切换账号档案，不提供模组方案入口——模组状态是所有账号共用的一份。

所有方案操作（保存、更新、改名、删除、套用）、多开页切换当前档案、保存加载器设置与变速，都会写一条「历史与回滚」记录。套用方案与加载器配置按操作前的原始字节还原（含注释与 BOM），会把模组目录位置、模组配置和加载器配置恢复到那一刻；保存、更新、改名、删除、备注这类只撤销这一条，不会影响之后新建的其它方案。套用方案的回滚不会改动多开档案选择，切档案的回滚也只还原加载器配置。操作之后被外部改过的文件会先提示冲突，确认后才覆盖；记录保留最近 20 条 / 30 天。

### 动态卡面与技能演出

在 Content Patcher 工作台中，导入视频/GIF 后可裁切预览并直接封装为游戏原生的 **CRI `.usm`** 视频：卡面支持普通卡框（`404 × 400`）与全图模式（`404 × 612`），角色技能演出支持 `@SFV + @ALP` 双流透明 `.usm`。内容包由内置的 `ContentPatcherMod` 加载生效，桌面端与移动端内容包 ZIP 通用；旧版独立皮肤包可在导入或首次进入时自动迁移。

转码依赖 FFmpeg / FFprobe，可在「设置 → 媒体工具」经镜像一键下载缓存，也可通过 `ASTRAL_FFMPEG_PATH` 或系统 `PATH` 指定，全部素材均在本机转换。

## 数据与配置

| 内容 | 默认位置 |
| --- | --- |
| 数据文件夹（配置、缓存、日志、回放） | `%USERPROFILE%\Documents\AstralParty.Toys` |
| 游戏回放缓存（国服） | `%USERPROFILE%\AppData\LocalLow\feimo\AstralParty_CN\Temp\Replay` |
| 账号档案（游戏多开） | `%USERPROFILE%\AppData\LocalLow\feimo\AstralParty_CN_profiles\<档案名>` |
| 多开实例外壳（硬链接/联接） | `%LOCALAPPDATA%\AstralParty.Toys\instances` |
| WebView2 数据 | `%LOCALAPPDATA%\AstralParty.Toys\WebView2` |
| 加载器、模组与日志 | 游戏目录下的 `version.dll`、`CesiumLoader.dll` 与 `AstralParty_ModLoader\` |
| 模组方案与回滚记录 | 数据文件夹下的 `state\mod-profiles.json` 与 `state\rollback\` |
| 资源模组与工作区 | 游戏目录下的 `AstralParty_ResourceMods\` 与 `AstralParty_ModLoader\prism\` |

数据文件夹里包含统一配置 `AstralParty.Toys.Config.json`、回放归档 `replays\`、可随时删除的缓存 `cache\`、运行日志 `logs\`（按天分文件，默认保留 7 天，单文件上限 10 MB）、内置工具 `tools\`、自定义背景 `backgrounds\` 以及安装历史 `install-history\`。在「设置 → 存储与清理」可查看全部目录占用饼状图并按需勾选清理，或通过目录联接将游戏本地数据目录迁移至其他磁盘；在设置页也可以把整个数据文件夹换到任意空目录，现有内容会先复制校验、再删除源目录，搬完立刻生效。

**归档会移动回放，放回游戏会复制并保留库内副本。** 自动整理需要在设置中开启；安装器卸载不会删除回放库或游戏目录中的模组。

数据文件夹不可写时会回退到 `%LOCALAPPDATA%\AstralParty.Toys\data`；首次运行会把旧的 `文档\AstralPartyReplays` 与 `%APPDATA%\AstralParty.Toys` 配置迁移进来，不覆盖已有设置。

## 开发

技术栈：**.NET 8 · WPF · WebView2 · React · TypeScript · Vite**。前端页面、配表与展示素材内嵌分发。

在本仓库根目录执行，需要 **.NET 8 SDK** 与 **Node.js + pnpm**：

```powershell
pnpm --dir frontend install
dotnet run --project src/AstralParty.Toys/AstralParty.Toys.csproj
dotnet test tests/AstralParty.Toys.Tests/AstralParty.Toys.Tests.csproj -c Release
pnpm --dir frontend test
dotnet publish src/AstralParty.Toys/AstralParty.Toys.csproj -c Release -r win-x64 --self-contained false
```

`dotnet build` 会自动构建前端资源并嵌入程序集；Debug 构建还支持加载输出目录下的 `WebUI/`（`pnpm --dir frontend build:debug`）以便本地热更新调试。内置单元套件包含合成回放；依赖真实回放或在线下载、移动真机的用例默认跳过，可通过相应环境变量按需启用。

- [回放格式与解析口径](docs/replay-format.md)
- [角色皮肤方案](docs/character-skin-schemes.md)
- [资源模组安装与恢复](docs/resource-mods.md)
- [加载器恢复与排障](docs/loader-recovery.md)
- [安装器构建](installer/README.md)

## 交流与许可

企鹅：**1071939984**（三群，主群） ／ **1132381330**（二群） ／ **1078464597**（一群） ／ QQ 频道：<https://pd.qq.com/s/0jt9c30c1p> ／ Discord：<https://discord.gg/SZaYSwGX94> ／ Telegram：<https://t.me/+w2DlSFq8qdg1NjRl>。反馈问题时可在程序「版本信息」中复制构建与环境信息；如需私密报告安全漏洞，请参阅 [安全策略（SECURITY.md）](SECURITY.md)。

原创代码以 [GNU AGPL-3.0](LICENSE) 发布。Copyright © 2026 Yume Higashitani。

内嵌的 Astral Party 协议程序集、配表与游戏素材归原权利人所有，不属于本项目的授权范围。CesiumLoader 各组件遵循其自身许可，详见 [加载器许可说明](https://github.com/aspatoys/CesiumLoader#许可)。


