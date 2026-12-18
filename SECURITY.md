# 安全策略 / Security Policy

> **English Note:** If you discover a security vulnerability in **AstralParty.Toys**, please report it privately via [GitHub Private Vulnerability Reporting](https://github.com/higashitaniyume/AstralParty.Toys/security/advisories/new) rather than opening a public issue.

感谢您关注 **AstralParty.Toys** 的安全性。我们非常重视用户的数据安全与本地运行环境安全，欢迎通过负责任的方式向我们报告安全漏洞。

---

## 受支持的版本

本项目采用滚动发布模式，仅对**当前最新正式版本**提供安全修复。建议所有用户及时更新至最新正式版。

| 版本 | 是否提供安全更新 |
| --- | --- |
| 最新正式版（当前 `3.x` 最新 Release） | ✅ 支持 |
| 早期 `3.x` / `2.x` 及更早版本 | ❌ 不支持（请升级至最新版） |
| 预发行版 / 未合并分支 / 第三方修改构建 | ❌ 不支持 |

---

## 如何报告安全漏洞

**请勿通过公开渠道披露漏洞细节**，包括但不限于 GitHub Issues、Pull Requests、QQ 群、QQ 频道、Discord、Telegram 或任何公开社区。

### 上报渠道

请通过 GitHub 官方私密漏洞上报通道提交报告：

- **GitHub Private Vulnerability Reporting**：<https://github.com/higashitaniyume/AstralParty.Toys/security/advisories/new>（或在仓库顶部进入 **Security → Advisories → Report a vulnerability**）

### 报告建议包含的信息

为帮助我们尽快定位与复现问题，请在报告中尽量提供：

- 受影响的 **AstralParty.Toys** 版本、分发形态（安装包 / 便携版 / 单文件版）及 Windows 版本；
- 漏洞类型、受影响模块或文件路径（如自定义协议、WebView2 桥接、压缩包解析、市场下载、移动端通道等）；
- 清晰的最小复现步骤、触发载荷或概念验证（PoC）；
- 潜在安全影响评估，以及可选的修复建议。

### 响应与披露流程

- **初步确认**：我们通常会在收到报告后 **3–7 天内**进行初步回复并确认受理；
- **评估与修复**：确认问题后，我们会评估严重程度、制定修复方案，并在新版本中发布补丁；
- **协调披露**：在修复版本发布或与报告者协商一致前，请对漏洞细节保持保密。发布安全公告时，经报告者同意可标注致谢；
- **说明**：本项目为社区维护的开源项目，目前不设漏洞赏金计划（Bug Bounty）。

---

## 安全范围（In-Scope）

以下问题属于本仓库的安全漏洞范围，欢迎优先报告：

- **自定义协议与外部唤起**：`aspatoys://` 协议的参数注入、路径穿越，或绕过用户明确确认直接触发安装、修改配置与执行任意命令；
- **WebView2 宿主桥接与本地虚拟主机**：前端与 WPF 宿主通信（含 `*.aspatoys.hiynet.localhost` 虚拟主机及消息桥接）中的 XSS、跨源越权、任意文件读写或路径遍历；
- **压缩包与本地文件解析**：模组 ZIP、资源包（RML / AstralPack）、`.mp` 模组方案包、回放文件或皮肤内容包解析时的目录穿越（Zip Slip）、符号链接越权写入或异常解压耗尽资源；
- **下载、自更新与清理操作**：软件自更新、市场包下载、FFmpeg 下载及镜像回退流程中的 SHA-256 完整性校验绕过或非预期代码执行；存储清理与目录联接（NTFS Junction）功能误删或越权操作受保护路径；
- **账号与凭据保护**：组队大厅账号/会话令牌/TOTP 或本地游戏会话凭据在运行日志、诊断导出包（`diagnostics.json` 等）、缓存或非预期文件中的明文泄露；
- **移动设备连接通道**：通过 USB（ADB / iOS AFC `house_arrest`）或离线目录通道读写设备文件时的命令注入、参数注入或目录越权。

---

## 不在安全范围内（Out-of-Scope）

以下情况通常不构成本项目的安全漏洞：

- **第三方模组与资源包本身的恶意行为**：用户主动导入或从市场安装的第三方社区模组运行在游戏进程内，不具备沙箱隔离；其代码安全性由对应作者负责。如发现市场中存在恶意模组，请联系维护者或通过社区渠道举报下架；
- **安全软件误报**：Windows Defender、SmartScreen 或第三方杀毒软件对未签名二进制、打包器或随附加载器 DLL 的启发式误报；
- **已知设计特性**：游戏多开档案重定向、绕过 Steam 启动、变速调节等文档已明确说明的功能本身；
- **游戏本体与官方服务问题**：《Astral Party》游戏客户端、服务端或官方 CDN 本身的问题；
- **已获得高权限后的本地攻击**：需要攻击者预先拥有本机管理员权限或已完全控制用户本地目录才能实施的篡改。

---

## 用户安全使用建议

- **认准官方分发渠道**：仅通过 [GitHub Releases](https://github.com/higashitaniyume/AstralParty.Toys/releases)、WinGet（`Hiynet.AstralParty.Toys`）或官方 CNB 镜像获取程序；
- **谨慎安装第三方内容**：请仅安装可信来源的模组与资源包，并在确认安装前留意市场展示的模组说明与权限提示；
- **分享日志前注意隐私**：虽然「导出日志」已内置凭据排除与脱敏选项，公开发送诊断包或截图前仍建议复核是否包含个人隐私信息；
- **保持版本更新**：及时升级至最新正式版以获取最新的安全与稳定性修复。

---

## 关联仓库安全策略

如果您发现的问题位于加载器本身或 Android 客户端，请前往对应仓库报告：

- **CesiumLoader（加载器与 SDK）**：[higashitaniyume/CesiumLoader — SECURITY.md](https://github.com/higashitaniyume/CesiumLoader/blob/master/SECURITY.md)
- **AstralParty.Toys.Android（Android 客户端）**：[aspatoys/AstralParty.Toys.Android — SECURITY.md](https://github.com/aspatoys/AstralParty.Toys.Android/blob/main/SECURITY.md)
