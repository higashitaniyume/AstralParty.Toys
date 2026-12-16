export function buildOfflineAndroidGuideMarkdown(
  rawAppId?: string,
  rawDefaultOfflineDir?: string,
): string {
  const appId = (rawAppId || '').trim() || 'com.feimo.astralparty';
  const defaultDir =
    (rawDefaultOfflineDir || '').trim() ||
    '<数据文件夹>\\mobile\\offline-android';

  return `> 适用于 **华为鸿蒙 7.0+（HarmonyOS Next / 卓易通）** 或其他无法开启 ADB / 无线调试的安卓机型。全程**无需 Root、无需 Shizuku、无需重签 APK**。

---

## 准备工作（先在手机上做一次）

1. 在手机上正常打开一次《吉星派对》，等待游戏内热更新全部下载完成并进入登录界面。
2. **彻底关闭游戏**（从后台划掉），确保热更缓存已落盘。

---

## 第 1 步：把热更目录弄到电脑上

工具箱默认会在数据文件夹内为你准备好离线工作目录（无需手动新建，也可以随时点击「指定其他目录」改成自定义位置）：

\`\`\`text
${defaultDir}
\`\`\`

先点击 **「添加离线目录」**（或下方 **「使用默认离线目录」**），若目录为空，工具箱会自动为你创建并在资源管理器中打开它。

然后从手机取出以下文件夹（渠道服请把 \`${appId}\` 换成对应包名）：

\`\`\`text
内部存储/Android/data/${appId}/files/com.unity.addressables
\`\`\`

任选下面一种方式将 \`com.unity.addressables\` 复制到上面的离线目录中：

- **方式 A：USB 数据线直连（MTP）**
  - 手机连电脑并选择「传输文件」，在电脑文件资源管理器里进入 \`Android/data/${appId}/files/\`，将 \`com.unity.addressables\` 整个复制到离线目录里。
- **方式 B：若电脑上看不到 \`Android/data\`（部分鸿蒙版本会隐藏）**
  - 先在手机**自带的「文件管理」**里进入上述路径，将 \`com.unity.addressables\` 复制（或压缩）一份到手机的 \`Download\` 目录；
  - 再通过 USB、华为分享、微信/QQ 文件传输助手传到电脑，放到离线目录里。

---

## 第 2 步：在 AstralParty.Toys 中注入并配置 Mod

1. 放好 \`com.unity.addressables\` 后，回到本页点击 **「检测状态」**（如果你是先拷到其他自定义文件夹，点 **「指定其他目录」** 选中它，工具箱会自动识别 \`files\`、\`${appId}\` 或 \`com.unity.addressables\` 布局）。
   - *如果你玩的是 4399 / 好游快爆等渠道服，请切到 **「游戏包选择」** 标签选择或手动填写对应包名。*
2. 点击 **「一键部署并注入」**，等待进度条走完并提示成功。
3. **（可选）安装 Mod / 内容包 / 调配置**：
   - 在 **「模组管理」** 中可直接启停内置 Mod、编辑 \`config.json\` 配置；
   - 点击右上角 **「设为当前操作目标」** 后，前往 **「资源市场」** 下载的 Mod 或内容包也会自动安装到这个离线目录中。

---

## 第 3 步：导出覆盖包并覆盖回手机

1. 回到本页，点击 **「导出手机覆盖包 (.zip)」**，选一个保存位置（如桌面）。
   - 导出的压缩包体积很小，**仅包含打好补丁的代码包与 \`CesiumLoader/\`**，不会把几百 MB 的游戏原版缓存重复塞进去。
2. 把生成的 \`.zip\` 传回手机的 \`Download\` 目录（USB、华为分享、微信/QQ 均可）。
3. 在手机**自带的「文件管理」**里解压这个 \`.zip\`，会得到一个名为 **\`files\`** 的文件夹。
4. 将解压出来的 **\`files\`** 文件夹复制或移动到：

\`\`\`text
内部存储/Android/data/${appId}/
\`\`\`

系统提示存在同名文件夹/文件时，选择 **「合并」并「全部覆盖」**。

---

## 第 4 步：启动游戏

重新打开《吉星派对》，进入游戏后即可看到 CesiumLoader 加载器与悬浮球生效。

---

## 日常维护与常见问题

- **游戏热更后加载器失效怎么办？**
  - 只需把手机中更新后的 \`com.unity.addressables\` 重新复制到电脑同一个离线目录覆盖旧文件，然后在 Toys 里再点一次 **「一键部署并注入」→「导出手机覆盖包 (.zip)」** 覆盖回手机即可；之前安装的 Mod 和配置都会保留。
- **以后想增删 Mod 或修改配置怎么办？**
  - 在电脑端 Toys 的这个离线目录里调整好后，重新点 **「导出手机覆盖包 (.zip)」** 传回手机覆盖即可。
- **手机解压后没有生效？**
  - 请确认覆盖后手机里同时存在以下两处文件：
    - \`Android/data/${appId}/files/CesiumLoader/bootstrap/CesiumLoader.Mobile.Bootstrap.dll\`
    - \`Android/data/${appId}/files/com.unity.addressables/AssetBundles/.../__data\`（已替换）
  - 注意不要误把 \`files\` 解压成 \`files/files/\` 两层嵌套。
`;
}
