<div align="center">

# AstralParty.Toys

<img width="128" height="128" alt="UT_AccountHeadShot_70902" src="https://github.com/user-attachments/assets/5033cec1-86a9-41ef-8bda-af56f36a3a0e" />

吉星派对（Astral Party）多功能工具箱：回放复盘 · 皮肤创作 · 模组与资源市场 · 移动端支持 · 游戏多开与变速

[![Release](https://img.shields.io/github/v/release/higashitaniyume/AstralParty.Toys?include_prereleases&style=flat-square&label=release)](https://github.com/higashitaniyume/AstralParty.Toys/releases)
[![Release CI](https://img.shields.io/github/actions/workflow/status/higashitaniyume/AstralParty.Toys/release.yml?style=flat-square&label=Release%20CI)](https://github.com/higashitaniyume/AstralParty.Toys/actions/workflows/release.yml)
[![Platform](https://img.shields.io/badge/platform-Windows%20x64-555?style=flat-square)](#安装)
[![License](https://img.shields.io/badge/license-AGPL--3.0-555?style=flat-square)](LICENSE)

![.NET 8](https://img.shields.io/badge/.NET-8-512BD4?style=flat-square&logo=dotnet&logoColor=white)
![WebView2](https://img.shields.io/badge/WebView2-555?style=flat-square)
![React](https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react&logoColor=white)

[下载最新版](https://github.com/higashitaniyume/AstralParty.Toys/releases/latest) · [更新记录](CHANGELOG.md) · [CesiumLoader](https://github.com/higashitaniyume/CesiumLoader) · [Android](https://github.com/aspatoys/AstralParty.Toys.Android) · [iOS](https://github.com/aspatoys/AstralParty.Toys.iOS) · [Linux](https://github.com/ParticleG/AstralParty.Toys.Linux)

反馈与交流：企鹅群 **1132381330** ｜ [Discord](https://discord.gg/SZaYSwGX94)

</div>

---

本地完成回放解析与素材转换；下载回放、检查更新与访问市场需要联网。

## 安装

从 [Releases](https://github.com/higashitaniyume/AstralParty.Toys/releases/latest) 下载 `AstralParty.Toys-<版本>-win-x64-<类型>`，不确定选哪个时推荐 **`self-contained-installer.exe`**。

- **运行时区别**：`self-contained`（自包含，内置 .NET 8）；`framework-dependent`（框架依赖，体积更小，需另装 [.NET 8 Desktop Runtime](https://dotnet.microsoft.com/download/dotnet/8.0)）。
- **分发形态**：
  - `installer.exe` — 安装版（支持自选目录与快捷方式，安装目录需为空；详见 [安装文档](installer/README.md)）
  - `portable.zip` — 便携版（解压即用）
  - `single-file.exe` — 单文件版（单个可执行文件）

> **运行环境**：Windows 10/11 x64 + Microsoft Edge WebView2 Evergreen Runtime（也可用环境变量 `WEBVIEW2_BROWSER_EXECUTABLE_FOLDER` 指定固定版本 WebView2 运行时目录）。
> **Linux / Proton（实验性）**：参见 [Linux 安装部署指南](docs/linux-proton.md)（不提供原生 Linux 构建）。

## 功能概览

| 模块 | 主要功能 |
| --- | --- |
| **回放与复盘** | 回放扫描、归档、放回游戏、按 ID 下载与版本升级；帧级多泳道 Timeline、玩家表现图表、protobuf / 原始帧查看与 AI 摘要 |
| **皮肤与外观** | 角色皮肤（多方案、贴图裁切、精灵动画与战损立绘）、卡牌皮肤（静态 / 动态卡面）、主页背景（图片与 H.264 / VP8 视频） |
| **模组与方案** | CesiumLoader 安装更新与 29 个内置模组管理（详见 [加载器文档](https://github.com/higashitaniyume/CesiumLoader#内置模组)）；模组方案一键保存/切换与历史回滚 |
| **资源模组** | 内置 Prism 资源引擎（`AstralParty.Toys.AssetEngine`），兼容 RML ZIP 与 AstralPack 资源包，支持启停与一键还原官方资源 |
| **市场** | 整合模组与资源市场（默认 `https://forge.hiynet.com`），支持筛选搜索、多线程并发下载、SHA-256 校验与 `aspatoys://` 协议唤起 |
| **多开与变速** | 独立账号档案多开（不复制游戏本体，自动重定向存档与回放）、多版本启动、Steam / 绕过 Steam 启动与 1–100 倍变速 |
| **组队大厅** | 国服 / 国际服房间浏览与创建、队内聊天、多开按区服/账号路由自动进房、悬浮车队状态条与个人名片战绩 |
| **移动设备** | 通过 USB 管理安卓（ADB）与 iOS（AFC）设备上的移动端加载器、模组配置与卡面皮肤 |
| **存储与多语言** | 磁盘占用饼状图、旧缓存按风险清理、LocalLow 目录迁移；支持简中 / 繁中 / English / 日本語实时切换与分级日志 |

### 常用说明

- **变速**：范围 **1–100 倍**（建议不超过 3 倍）；默认 `Delete` 切换原速/上次倍率，`Alt` + `=` / `Alt` + `-` 调整倍率。
- **游戏多开**：档案名仅支持字母、数字与下划线（最长 32 位）；默认档案可选 Steam 或绕过 Steam 启动，其它档案固定绕过 Steam 启动。同时多开需使用不同 exe 路径，同一账号不能同时在线。
- **动态卡面**：视频 / GIF 经裁切后转为 **404 × 400、15 fps**、最长 20 秒的 PNG 序列帧，需搭配 `CardSkinMod` 1.2.0+；转换依赖 FFmpeg（支持 `ASTRAL_FFMPEG_PATH` 或 PATH，未找到时自动从 [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds) 下载）。
- **模组方案与回滚**：保存当前模组启用状态、模组配置与加载器设置（不含模组文件本体），支持跨游戏目录套用及最近 20 条 / 30 天操作回滚。

## 数据与目录

| 内容 | 默认位置 |
| --- | --- |
| 工具箱数据（配置、回放归档、缓存、日志） | `%USERPROFILE%\Documents\AstralParty.Toys` |
| 游戏回放缓存（国服） | `%USERPROFILE%\AppData\LocalLow\feimo\AstralParty_CN\Temp\Replay` |
| 多开账号档案 | `%USERPROFILE%\AppData\LocalLow\feimo\AstralParty_CN_profiles\<档案名>` |
| 多开实例外壳 / WebView2 数据 | `%LOCALAPPDATA%\AstralParty.Toys\instances` · `WebView2` |
| 加载器、模组与 Prism 工作区 | 游戏目录下的 `version.dll`、`CesiumLoader.dll` 与 `AstralParty_ModLoader\` |

- **回放归档**会移动文件，**放回游戏**会复制并保留库内副本；安装器卸载不会删除回放库与游戏内模组。
- 可在「系统设置 → 存储与清理」查看各目录占用、清理缓存或迁移数据目录；数据目录不可写时回退至 `%LOCALAPPDATA%\AstralParty.Toys\data`。

## 开发

技术栈：**.NET 8 · WPF · WebView2 · React · TypeScript · Vite**。

在 `replaytool` 根目录执行（需 **.NET 8 SDK** 与 **Node.js + pnpm**）：

```powershell
pnpm --dir frontend install
dotnet run --project src/AstralParty.Toys/AstralParty.Toys.csproj
dotnet test tests/AstralParty.Toys.Tests/AstralParty.Toys.Tests.csproj -c Release
pnpm --dir frontend test
dotnet publish src/AstralParty.Toys/AstralParty.Toys.csproj -c Release -r win-x64 --self-contained false
```

`dotnet build` 会自动构建并内嵌前端资源；Debug 构建支持读取输出目录下的 `WebUI/`（`pnpm --dir frontend build:debug`）。

相关文档：[回放格式](docs/replay-format.md) · [角色皮肤方案](docs/character-skin-schemes.md) · [资源模组](docs/resource-mods.md) · [加载器恢复](docs/loader-recovery.md) · [安装器构建](installer/README.md)

## 交流与许可

企鹅群：**1132381330** ｜ Discord：<https://discord.gg/SZaYSwGX94>（反馈时可在程序「版本信息」中复制环境信息）。

原创代码以 [GNU AGPL-3.0](LICENSE) 发布。Copyright © 2026 Yume Higashitani。

内嵌的 Astral Party 协议程序集、配表与游戏素材归原权利人所有，不属于本项目的授权范围。CesiumLoader 各组件遵循其自身许可，详见 [加载器许可说明](https://github.com/higashitaniyume/CesiumLoader#许可)。
