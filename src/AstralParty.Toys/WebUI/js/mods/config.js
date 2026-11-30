// mods/config.js - Loader settings, mod config and key capture
(function () {
  'use strict';
  const UNITY_KEY_BY_CODE = {
    Backquote: 'BackQuote', Minus: 'Minus', Equal: 'Equals', Backspace: 'Backspace', Tab: 'Tab',
    CapsLock: 'CapsLock', Space: 'Space', Enter: 'Return', NumpadEnter: 'KeypadEnter',
    Escape: 'Escape', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End',
    PageUp: 'PageUp', PageDown: 'PageDown', PrintScreen: 'Print', ScrollLock: 'ScrollLock', Pause: 'Pause',
    ArrowUp: 'UpArrow', ArrowDown: 'DownArrow', ArrowLeft: 'LeftArrow', ArrowRight: 'RightArrow',
    ShiftLeft: 'LeftShift', ShiftRight: 'RightShift',
    ControlLeft: 'LeftControl', ControlRight: 'RightControl',
    AltLeft: 'LeftAlt', AltRight: 'RightAlt',
    MetaLeft: 'LeftWindows', MetaRight: 'RightWindows',
    BracketLeft: 'LeftBracket', BracketRight: 'RightBracket', Backslash: 'Backslash',
    Semicolon: 'Semicolon', Quote: 'Quote', Comma: 'Comma', Period: 'Period', Slash: 'Slash',
    NumpadAdd: 'KeypadPlus', NumpadSubtract: 'KeypadMinus', NumpadMultiply: 'KeypadMultiply',
    NumpadDivide: 'KeypadDivide', NumpadDecimal: 'KeypadPeriod', NumLock: 'Numlock', ContextMenu: 'Menu'
  };

  // 浏览器鼠标键号 → Unity Mouse0-4（注意中间/右键的编号不是直觉顺序：Unity 里 1 = 右键、2 = 中键）
  const UNITY_KEY_BY_MOUSE_BUTTON = { 0: 'Mouse0', 1: 'Mouse2', 2: 'Mouse1', 3: 'Mouse3', 4: 'Mouse4' };

  function unityKeyNameFromCode(code) {
    if (!code) return '';
    if (UNITY_KEY_BY_CODE[code]) return UNITY_KEY_BY_CODE[code];
    let m = /^Key([A-Z])$/.exec(code);        // KeyA…KeyZ → A…Z
    if (m) return m[1];
    m = /^Digit([0-9])$/.exec(code);          // Digit0…Digit9 → Alpha0…Alpha9
    if (m) return 'Alpha' + m[1];
    m = /^F([1-9]|1[0-2])$/.exec(code);       // F1…F12
    if (m) return code;
    m = /^Numpad([0-9])$/.exec(code);         // Numpad0…Numpad9 → Keypad0…Keypad9
    if (m) return 'Keypad' + m[1];
    return '';
  }

  let stopKeyCapture = null;   // 当前正在捕获的那一个（同一时刻只允许一个）

  function bindKeyCapture(modal) {
    if (!modal) return;

    modal.querySelectorAll('.key-btn').forEach(btn => {
      btn.addEventListener('click', () => startKeyCapture(btn));
    });

    // 清空 = 让 mod 用它的默认键（mod 读到空值会退回内置默认，例如变速的 Delete）
    modal.querySelectorAll('.key-clear').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = modal.querySelector(`[data-field="${btn.dataset.clear}"]`);
        if (target) setKeyButtonValue(target, '');
      });
    });
  }

  function setKeyButtonValue(btn, name) {
    btn.dataset.key = name;
    btn.textContent = name || '未设置（用 mod 默认）';
  }

  function startKeyCapture(btn) {
    if (stopKeyCapture) stopKeyCapture();   // 前一个还开着：直接取消

    const original = btn.textContent;
    btn.classList.add('capturing');
    btn.textContent = '按下按键…（Esc 取消）';

    const onKeyDown = e => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.key === 'Escape' || e.code === 'Escape') { done('', '取消'); return; }
      const name = unityKeyNameFromCode(e.code);
      if (!name) { toast('这个键不支持，请换一个'); return; }
      done(name, '已设为 ' + name);
    };

    const onMouseDown = e => {
      e.preventDefault();
      e.stopImmediatePropagation();
      const name = UNITY_KEY_BY_MOUSE_BUTTON[e.button];
      if (!name) { toast('这个鼠标键不支持，请换一个'); return; }

      done(name, '已设为 ' + name);
    };

    // 鼠标侧键按下去还会让浏览器"后退/前进"：捕获期间一并压掉（在 WebView 里按侧键不该跳页）
    const swallow = e => { e.preventDefault(); e.stopImmediatePropagation(); };

    function done(name, message) {
      stop();
      if (name) setKeyButtonValue(btn, name);
      else btn.textContent = original;
      btn.blur();
      if (message) toast(message);
    }

    function stop() {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('mousedown', onMouseDown, true);
      document.removeEventListener('mouseup', swallow, true);
      document.removeEventListener('auxclick', swallow, true);
      document.removeEventListener('click', swallow, true);
      document.removeEventListener('contextmenu', swallow, true);
      btn.classList.remove('capturing');
      stopKeyCapture = null;

      // 结束这一下自身的 click 还可能落到按钮上(用鼠标键绑定时必然如此), 吞掉它,
      // 否则按钮会立刻又开始捕获。没有后续 click 也没关系, 到点自动撤掉。
      const onceClick = e => { e.preventDefault(); e.stopImmediatePropagation(); removeOnce(); };
      const timer = setTimeout(removeOnce, 400);
      function removeOnce() {
        clearTimeout(timer);
        document.removeEventListener('click', onceClick, true);
      }
      document.addEventListener('click', onceClick, true);
    }

    stopKeyCapture = stop;
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('mousedown', onMouseDown, true);
    document.addEventListener('mouseup', swallow, true);
    document.addEventListener('auxclick', swallow, true);
    document.addEventListener('click', swallow, true);
    document.addEventListener('contextmenu', swallow, true);
  }
  Object.assign(window.ModsModule, {
    openLoaderSettings() {
      post({ type: 'modReadLoaderConfig' });
    },
    renderLoaderSettings(config, payload) {
      if (!config) return;
      // 同步变速栏（加载器设置里的基础倍速与页面变速开关一致）
      this.syncSpeedhackBar(config);

      // 加载界面配置（<加载器目录>\boot-overlay.json）与门开关分属两个文件，但同一个弹窗保存
      const boot = payload?.bootOverlay || {};
      const bootPaths = { path: payload?.bootOverlayPath || '' };
      this._bootOverlayDefaults = {
        enabled: true, waitForClick: true, autoEnterHoldSeconds: 0.24,
        backgroundOpacity: 0.75, backgroundColor: '#FBB8D9', bannerColor: '#F5A8CF',
        progressColor: '#F2579E', accentColor: '#F0478F',
        timelineRows: 9, rowSpacing: 78, bannerHeight: 96,
        exitFadeSeconds: 0.32, progressLerpSpeed: 2.5,
        enterText: '进入游戏', quitText: '退出', enterKeys: 'Enter,Space',
        mascotEnabled: true, mascotMode: 'random', mascotKey: '',
        mascotHeightPx: 172, mascotFlip: true, mascotSpeed: 1,
        mascotLoadTimeoutMs: 3000, mascotMaxAttempts: 3,
        mascotAvoidRecentCount: 10, mascotFadeSeconds: 0.25
      };
      const bootValue = key => {
        const v = boot[key];
        return v === undefined || v === null ? this._bootOverlayDefaults[key] : v;
      };

      const basicRows = [
        ['enabled', '启用加载器', 'bool', config.enabled],
        ['speedhackBaseSpeed', '启动时基础倍速（1.0 = 正常；2.0 = 全程 2 倍速；也可留 1.0 由游戏内热键变速。不支持减速，最小 1.0）', 'number', config.speedhackBaseSpeed, { min: 1, max: 100, step: 0.1 }],
        ['speedControlEnabled', '允许游戏内热键变速（Delete 在 1.0x 与刚才的倍率之间切换，Alt+= / Alt+- 调倍率）', 'bool', config.speedControlEnabled],
        ['consoleEnabled', '显示控制台窗口（模组日志）', 'bool', config.consoleEnabled],
        ['consoleTopmost', '控制台窗口置顶', 'bool', config.consoleTopmost],
        ['debugShell', '控制台命令输入（CesiumLoader Debug Shell，输入 help 查看命令）', 'bool', config.debugShell],
        ['forwardActivityLog', '把模组日志转发到控制台', 'bool', config.forwardActivityLog],
        // 更新检查：加载器每次启动都会在后台查一次（没有时间冷却）；关掉就完全不联网查。
        // 结果只用于「加载器更新提示」面板与调试 shell 的 update 命令，不影响游戏本身。
        ['updateCheckEnabled', '每次启动游戏时自动检查加载器更新（发现新版本会在游戏内提示；关掉就不联网检查）', 'bool', config.updateCheckEnabled],
        ['steamBypassEnabled', '不装 Steam 也能启动游戏（首页「启动方式」把这一套三个开关一起开 / 关）', 'bool', config.steamBypassEnabled],
        ['tapTapBypassEnabled', 'TapTap 自杀门绕过（首页「启动方式」绕过 TapTap 启动，TapTap 版专用）', 'bool', config.tapTapBypassEnabled],
        // 更新检查的细节字段：放在隐藏域里原样带回，否则保存一次「加载器设置」就会把它们重置成默认值。
        ['updateCheckUrl', '', 'hidden', config.updateCheckUrl || ''],
        ['updateCheckMirror', '', 'hidden', config.updateCheckMirror || 'auto'],
        ['updateCheckTimeoutSec', '', 'hidden', config.updateCheckTimeoutSec || 8],
        // 这两个是加载器原生通道 / 多开设置里管理的字段：这里放隐藏域只是为了保存时原样带回，
        // 否则保存一次「加载器设置」就会把它们重置成默认值。
        ['profile', '', 'hidden', config.profile || ''],
        ['profileWindowTitle', '', 'hidden', config.profileWindowTitle]
      ];
      const advancedRows = [
        ['__diag', '排查 · 崩溃转储与卡死看门狗 —— 平时保持默认，遇到崩溃 / 卡死再打开', 'header', ''],
        ['crashDumpEnabled', '崩溃转储（加载器目录 crash\\ 下生成 <会话>.dmp + 同名 .txt，可用 Visual Studio 打开看线程栈）', 'bool', config.crashDumpEnabled],
        ['crashDumpFullMemory', '⚠ 转储包含完整内存 —— 文件可达数 GB、写出时游戏停顿更久，只在需要看托管堆 / 局部变量时开', 'bool', config.crashDumpFullMemory],
        ['nativeWatchdogEnabled', '卡死看门狗（主线程长时间不响应时自动写 crash\\hang-<会话>.dmp；平时有轻微开销）', 'bool', config.nativeWatchdogEnabled],
        ['nativeWatchdogTimeoutSec', '卡死判定时间（秒，1 ~ 3600，建议 20 ~ 60）', 'number', config.nativeWatchdogTimeoutSec, { min: 1, max: 3600 }],
        ['logLevel', '日志级别（inherit = 跟随环境变量 / Debug / Info / Warn / Error / Fatal；Debug 会写出大量每帧日志）', 'text', config.logLevel],
        ['debugWaitForDebugger', '⚠ 启动时等待调试器接入（开发用：没接调试器会一直等到超时，普通玩家保持关闭）', 'bool', config.debugWaitForDebugger],
        ['debugWaitTimeoutSec', '等待调试器超时（秒，1 ~ 3600）', 'number', config.debugWaitTimeoutSec, { min: 1, max: 3600 }],
        ['__native', '原生通道（回合置前 / 自定义音效与 BGM，关掉只影响用到它们的 mod）', 'header', ''],
        ['windowControlEnabled', '窗口置前文件通道', 'bool', config.windowControlEnabled],
        ['audioControlEnabled', '原生音频控制通道（UDP + 加载器 audio 目录）', 'bool', config.audioControlEnabled],
        ['__steam', 'Steam 绕过细节 —— 要从 Steam 启动并使用真大厅，这三个开关必须全部关闭', 'header', ''],
        ['steamBypassRestartCheck', '附加保险：忽略 Steam 的“请从 Steam 启动”重启请求', 'bool', config.steamBypassRestartCheck],
        ['steamBypassMatchmaking', '修复点“创建 / 加入房间”没反应（大厅匹配改为直接返回空结果）', 'bool', config.steamBypassMatchmaking],
        ['steamBypassLobbyQuery', '修复退房 / 被踢时报错（房间列表查询返回空列表）', 'bool', config.steamBypassLobbyQuery],
        ['steamBypassLobbyHasValue', '阶段3 兜底（实测已作废、hook 从未命中；保持开启即可）', 'bool', config.steamBypassLobbyHasValue],
        ['steamBypassTaskCtorMode', 'Task 构造方式（auto / direct / invoke，一般保持 auto）', 'text', config.steamBypassTaskCtorMode],
        ['steamBypassLobbyMethods', '⚠ 方案B 备用安全网 —— 实测开启会导致游戏启动崩溃（0xC0000005），请保持关闭', 'bool', config.steamBypassLobbyMethods],
        ['__taptap', 'TapTap 绕过细节', 'header', ''],
        ['tapTapBypassRestartCheck', '附加保险：忽略 TapTap 重启请求（TapSDK_RestartAppIfNecessary 恒返回 0）', 'bool', config.tapTapBypassRestartCheck],
        ['tapTapBypassLogin', 'TapTap 登录 stub（预留开关）', 'bool', config.tapTapBypassLogin],
        ['__boot', '引导与超时（一般不用改）', 'header', ''],
        ['useManagedBootstrap', '使用托管引导（实验性，一般保持关闭）', 'bool', config.useManagedBootstrap],
        ['gameAssemblyTimeoutSec', '等待 GameAssembly.dll 秒数', 'number', config.gameAssemblyTimeoutSec, { min: 1, max: 600 }],
        ['domainTimeoutSec', '等待托管域初始化秒数', 'number', config.domainTimeoutSec, { min: 1, max: 600 }],
        ['hybridclrTimeoutSec', '等待 HybridCLR 热更秒数', 'number', config.hybridclrTimeoutSec, { min: 1, max: 600 }],
        ['bootstrapAssembly', '托管引导程序集', 'text', config.bootstrapAssembly],
        ['bootstrapType', '引导类型', 'text', config.bootstrapType],
        ['bootstrapMethod', '引导方法', 'text', config.bootstrapMethod],
        ['sdkVersion', 'SDK 版本（只读，随包更新）', 'readonly', config.sdkVersion]
      ];

      // 加载界面（全屏加载遮罩）：与门开关分属两个文件，读写在 <加载器目录>\boot-overlay.json。
      // 外观 / 不透明度 / 开关保存即生效；横幅高度与行距这类布局参数重启游戏生效。
      const overlayRows = [
        ['__overlay', '加载界面（全屏加载遮罩 · boot-overlay.json）', 'header', ''],
        ['__bo_enabled', '显示加载界面（关闭后不覆盖画面，模组照常加载；排障也可用环境变量 CESIUM_BOOT_OVERLAY=0）', 'bool', bootValue('enabled')],
        ['__bo_waitForClick', '加载完成后等待点击「进入游戏」（关闭 = 自动进入游戏）', 'bool', bootValue('waitForClick')],
        ['__bo_autoEnterHoldSeconds', '自动进入前在完成画面停留的秒数（仅关闭「等待点击」时生效，0 ~ 5）', 'number', bootValue('autoEnterHoldSeconds'), { min: 0, max: 5, step: 0.05 }],
        ['__bo_backgroundOpacity', '背景不透明度 0 ~ 1（只影响背景色块，不影响文字与时间轴；0 = 完全透出游戏画面）', 'number', bootValue('backgroundOpacity'), { min: 0, max: 1, step: 0.05 }],
        ['__bo_backgroundColor', '背景色（#RRGGBB；透明度以上面的「背景不透明度」为准）', 'text', bootValue('backgroundColor')],
        ['__bo_bannerColor', '底部横幅底色（#RRGGBB）', 'text', bootValue('bannerColor')],
        ['__bo_progressColor', '进度条填充色（#RRGGBB）', 'text', bootValue('progressColor')],
        ['__bo_accentColor', '时间轴与边框强调色（#RRGGBB）', 'text', bootValue('accentColor')],
        ['__bo_timelineRows', '时间轴同时显示的行数（3 ~ 14）', 'number', bootValue('timelineRows'), { min: 3, max: 14, step: 1 }],
        ['__bo_rowSpacing', '时间轴行距（像素，40 ~ 160）', 'number', bootValue('rowSpacing'), { min: 40, max: 160, step: 1 }],
        ['__bo_bannerHeight', '底部横幅高度（像素，40 ~ 240；重启游戏生效）', 'number', bootValue('bannerHeight'), { min: 40, max: 240, step: 1 }],
        ['__bo_enterText', '「进入游戏」按钮文案', 'text', bootValue('enterText')],
        ['__bo_quitText', '「退出」按钮文案', 'text', bootValue('quitText')],
        ['__bo_enterKeys', '确认进入的快捷键（逗号分隔：Enter / KeypadEnter / Space）', 'text', bootValue('enterKeys')],
        ['__bo_mascotEnabled', '显示进度条上的角色走路动画', 'bool', bootValue('mascotEnabled')],
        ['__bo_mascotMode', '角色抽取：random = 每次启动从所有角色皮肤随机一个；fixed = 固定下面的动画键；off = 不显示', 'text', bootValue('mascotMode')],
        ['__bo_mascotKey', 'fixed 模式使用的动画键（如 Hero107_04_Walk_PC，留空 = 官方默认角色）', 'text', bootValue('mascotKey')],
        ['__bo_mascotHeightPx', '角色显示高度（像素，64 ~ 640）', 'number', bootValue('mascotHeightPx'), { min: 64, max: 640, step: 1 }],
        ['__bo_mascotFlip', '水平镜像（原生走路精灵默认朝左，勾选后朝右行进）', 'bool', bootValue('mascotFlip')],
        ['__bo_mascotSpeed', '走路播放速度倍率（0.25 ~ 2）', 'number', bootValue('mascotSpeed'), { min: 0.25, max: 2, step: 0.05 }],
        ['__bo_mascotLoadTimeoutMs', '单个候选动画加载超时（毫秒，500 ~ 10000）', 'number', bootValue('mascotLoadTimeoutMs'), { min: 500, max: 10000, step: 100 }],
        ['__bo_mascotMaxAttempts', '最多尝试几个候选（1 ~ 6；全部失败回退官方默认角色）', 'number', bootValue('mascotMaxAttempts'), { min: 1, max: 6, step: 1 }],
        ['__bo_mascotAvoidRecentCount', '避开最近抽到过的角色数（0 ~ 50；0 = 不避重）', 'number', bootValue('mascotAvoidRecentCount'), { min: 0, max: 50, step: 1 }],
        ['__bo_mascotFadeSeconds', '角色淡入时长（秒，0 ~ 2）', 'number', bootValue('mascotFadeSeconds'), { min: 0, max: 2, step: 0.05 }],
        // 这两项界面上不暴露，但必须原样带回：否则保存一次「加载器设置」就会把用户手改的值重置成默认。
        ['__bo_exitFadeSeconds', '', 'hidden', bootValue('exitFadeSeconds')],
        ['__bo_progressLerpSpeed', '', 'hidden', bootValue('progressLerpSpeed')],
        ['__bo_path', '', 'readonly', bootPaths.path || '（尚未生成，首次启动游戏时创建）']
      ];

      const html = `
        <div class="cfg-form">
          ${basicRows.map(r => this.cfgRow(...r)).join('')}
          <details class="mods-help cfg-advanced" open>
            <summary>加载界面（加载动画 · 外观 · 角色走路小人）</summary>
            ${overlayRows.map(r => this.cfgRow(...r)).join('')}
          </details>
          <details class="mods-help cfg-advanced">
            <summary>高级选项（排查 · 转储与看门狗 · Steam 绕过细节 · 引导 · 超时）</summary>
            ${advancedRows.map(r => this.cfgRow(...r)).join('')}
          </details>
          <div class="cfg-actions">
            <button class="secondary-btn" data-cfg-cancel>取消</button>
            <button class="primary-btn" data-cfg-save>保存设置</button>
          </div>
          <div class="cfg-hint">加载界面外观与不透明度保存后立即生效，其余（横幅高度、行距等布局）重启游戏生效；日常只需要改「启用加载器」或「启动时基础倍速」。</div>
        </div>`;
      openModal('加载器设置', html, 'settings', 'modal-wide');
      $('globalModal')?.querySelector('[data-cfg-cancel]')?.addEventListener('click', closeModal);
      $('globalModal')?.querySelector('[data-cfg-save]')?.addEventListener('click', () => {
        const cfg = this.collectLoaderConfig();
        if (!cfg) return;
        const bootOverlay = this.collectBootOverlayConfig();
        if (!bootOverlay) return;
        post({ type: 'modSaveLoaderConfig', config: cfg, bootOverlay });
      });
    },
    cfgRow(id, label, kind, value, attrs) {
      const a = attrs || {};
      const attrStr = Object.entries(a).map(([k, v]) => `${k}="${esc(String(v))}"`).join(' ');
      // 标签里以「⚠ 」开头的，渲染成 warning 图标 + 文本（其余仍做 HTML 转义）。
      const lbl = s => String(s).startsWith('⚠ ')
        ? Icons.svg('warning') + ' ' + esc(String(s).slice(2))
        : esc(String(s));
      switch (kind) {
        case 'bool':
          return `<label class="cfg-row cfg-check"><input type="checkbox" data-cfg="${id}" ${value ? 'checked' : ''}> <span>${lbl(label)}</span></label>`;
        case 'header':
          // 分组标题：只是视觉分隔，不参与 collectLoaderConfig 取值
          return `<div class="cfg-hint cfg-section" data-cfg-header="${id}">${lbl(label)}</div>`;
        case 'number':
          return `<label class="cfg-row"><span class="cfg-label">${lbl(label)}</span><input type="number" data-cfg="${id}" value="${esc(String(value))}" ${attrStr}></label>`;
        case 'readonly':
          return `<label class="cfg-row"><span class="cfg-label">${lbl(label)}</span><input type="text" data-cfg="${id}" value="${esc(String(value))}" readonly></label>`;
        case 'hidden':
          // 只为了原样带回（加载器设置页不编辑、由别的页面管理的字段）
          return `<input type="hidden" data-cfg="${id}" value="${esc(String(value))}">`;
        default:
          return `<label class="cfg-row"><span class="cfg-label">${lbl(label)}</span><input type="text" data-cfg="${id}" value="${esc(String(value))}"></label>`;
      }
    },
    collectLoaderConfig() {
      const modal = $('globalModal');
      if (!modal) return null;
      const get = id => modal.querySelector(`[data-cfg="${id}"]`);
      const bool = id => get(id)?.checked === true;
      const num = id => {
        const el = get(id);
        return el ? Number(el.value) : 0;
      };
      const text = id => get(id)?.value ?? '';
      const speed = num('speedhackBaseSpeed');
      // 加载器硬性下限 1.0（加载器不接受减速）；这里必须拦住，否则会出现
      // 「界面写 0.5、实际按 1.0 跑」这种最难排查的不一致。
      if (!(speed >= 1 && speed <= 100)) {
        toast('启动时基础倍速必须在 1.0 ~ 100 之间（1.0 = 正常速度，不支持减速）');
        return null;
      }
      // 加载器侧超时一律 [1,3600]，越界会被静默回退成默认值
      for (const [id, label] of [['nativeWatchdogTimeoutSec', '卡死判定时间'], ['debugWaitTimeoutSec', '等待调试器超时']]) {
        const v = num(id);
        if (!(v >= 1 && v <= 3600)) {
          toast(`${label}必须在 1 ~ 3600 秒之间`);
          return null;
        }
      }
      // 更新检查超时由加载器裁在 [2,60] 秒（隐藏域里带回的是旧值，正常不会越界）
      {
        const v = num('updateCheckTimeoutSec');
        if (!(v >= 2 && v <= 60)) {
          toast('更新检查请求超时必须在 2 ~ 60 秒之间');
          return null;
        }
      }
      return {
        enabled: bool('enabled'),
        useManagedBootstrap: bool('useManagedBootstrap'),
        bootstrapAssembly: text('bootstrapAssembly'),
        bootstrapType: text('bootstrapType'),
        bootstrapMethod: text('bootstrapMethod'),
        gameAssemblyTimeoutSec: num('gameAssemblyTimeoutSec'),
        domainTimeoutSec: num('domainTimeoutSec'),
        hybridclrTimeoutSec: num('hybridclrTimeoutSec'),
        consoleEnabled: bool('consoleEnabled'),
        consoleTopmost: bool('consoleTopmost'),
        debugShell: bool('debugShell'),
        forwardActivityLog: bool('forwardActivityLog'),
        speedhackBaseSpeed: speed,
        speedControlEnabled: bool('speedControlEnabled'),
        windowControlEnabled: bool('windowControlEnabled'),
        audioControlEnabled: bool('audioControlEnabled'),
        // 排查类（加载器原生层）
        crashDumpEnabled: bool('crashDumpEnabled'),
        crashDumpFullMemory: bool('crashDumpFullMemory'),
        nativeWatchdogEnabled: bool('nativeWatchdogEnabled'),
        nativeWatchdogTimeoutSec: num('nativeWatchdogTimeoutSec'),
        logLevel: text('logLevel'),
        debugWaitForDebugger: bool('debugWaitForDebugger'),
        debugWaitTimeoutSec: num('debugWaitTimeoutSec'),
        // 更新检查（加载器每次启动都查；开关在基础区，其余三项由隐藏域原样带回）
        updateCheckEnabled: bool('updateCheckEnabled'),
        updateCheckUrl: text('updateCheckUrl'),
        updateCheckMirror: text('updateCheckMirror') || 'auto',
        updateCheckTimeoutSec: num('updateCheckTimeoutSec') || 8,
        // 由「游戏多开」页管理的字段，这里只原样带回（见 renderLoaderSettings 的隐藏域）
        profile: text('profile'),
        profileWindowTitle: text('profileWindowTitle') === 'true',
        steamBypassEnabled: bool('steamBypassEnabled'),
        steamBypassRestartCheck: bool('steamBypassRestartCheck'),
        steamBypassMatchmaking: bool('steamBypassMatchmaking'),
        steamBypassLobbyQuery: bool('steamBypassLobbyQuery'),
        steamBypassLobbyHasValue: bool('steamBypassLobbyHasValue'),
        steamBypassLobbyMethods: bool('steamBypassLobbyMethods'),
        steamBypassTaskCtorMode: text('steamBypassTaskCtorMode'),
        tapTapBypassEnabled: bool('tapTapBypassEnabled'),
        tapTapBypassRestartCheck: bool('tapTapBypassRestartCheck'),
        tapTapBypassLogin: bool('tapTapBypassLogin'),
        sdkVersion: text('sdkVersion')
      };
    },

    /// 收集「加载界面」分组（boot-overlay.json）。数值越界在这里就拦住，避免保存后
    /// 加载器又静默夹紧出「界面写 0.2、实际跑 0.35」这种最难排查的不一致。
    collectBootOverlayConfig() {
      const modal = $('globalModal');
      if (!modal) return null;
      const get = id => modal.querySelector(`[data-cfg="${id}"]`);
      const bool = id => get(id)?.checked === true;
      const num = id => {
        const el = get(id);
        return el ? Number(el.value) : 0;
      };
      const text = id => get(id)?.value ?? '';

      const ranges = [
        ['__bo_autoEnterHoldSeconds', '自动进入前的停留时间', 0, 5],
        ['__bo_backgroundOpacity', '背景不透明度', 0, 1],
        ['__bo_timelineRows', '时间轴行数', 3, 14],
        ['__bo_rowSpacing', '时间轴行距', 40, 160],
        ['__bo_bannerHeight', '底部横幅高度', 40, 240],
        ['__bo_mascotHeightPx', '角色显示高度', 64, 640],
        ['__bo_mascotSpeed', '走路播放速度', 0.25, 2],
        ['__bo_mascotLoadTimeoutMs', '候选动画加载超时', 500, 10000],
        ['__bo_mascotMaxAttempts', '最大尝试次数', 1, 6],
        ['__bo_mascotAvoidRecentCount', '避重角色数', 0, 50],
        ['__bo_mascotFadeSeconds', '角色淡入时长', 0, 2]
      ];
      for (const [id, label, min, max] of ranges) {
        const v = num(id);
        if (!(v >= min && v <= max)) {
          toast(`${label}必须在 ${min} ~ ${max} 之间`);
          return null;
        }
      }

      // 颜色必须是 #RRGGBB 或 #RRGGBBAA（加载器解析失败会静默回退默认色）
      for (const [id, label] of [['__bo_backgroundColor', '背景色'], ['__bo_bannerColor', '底部横幅底色'],
        ['__bo_progressColor', '进度条填充色'], ['__bo_accentColor', '强调色']]) {
        const v = text(id).trim();
        if (v && !/^#?[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(v)) {
          toast(`${label}必须是 #RRGGBB 或 #RRGGBBAA`);
          return null;
        }
      }

      const mode = text('__bo_mascotMode').trim().toLowerCase();
      return {
        enabled: bool('__bo_enabled'),
        waitForClick: bool('__bo_waitForClick'),
        autoEnterHoldSeconds: num('__bo_autoEnterHoldSeconds'),
        backgroundOpacity: num('__bo_backgroundOpacity'),
        backgroundColor: text('__bo_backgroundColor').trim(),
        bannerColor: text('__bo_bannerColor').trim(),
        progressColor: text('__bo_progressColor').trim(),
        accentColor: text('__bo_accentColor').trim(),
        timelineRows: Math.round(num('__bo_timelineRows')),
        rowSpacing: num('__bo_rowSpacing'),
        bannerHeight: num('__bo_bannerHeight'),
        exitFadeSeconds: num('__bo_exitFadeSeconds'),
        progressLerpSpeed: num('__bo_progressLerpSpeed'),
        enterText: text('__bo_enterText'),
        quitText: text('__bo_quitText'),
        enterKeys: text('__bo_enterKeys'),
        mascotEnabled: bool('__bo_mascotEnabled'),
        mascotMode: (mode === 'fixed' || mode === 'off') ? mode : 'random',
        mascotKey: text('__bo_mascotKey').trim(),
        mascotHeightPx: num('__bo_mascotHeightPx'),
        mascotFlip: bool('__bo_mascotFlip'),
        mascotSpeed: num('__bo_mascotSpeed'),
        mascotLoadTimeoutMs: Math.round(num('__bo_mascotLoadTimeoutMs')),
        mascotMaxAttempts: Math.round(num('__bo_mascotMaxAttempts')),
        mascotAvoidRecentCount: Math.round(num('__bo_mascotAvoidRecentCount')),
        mascotFadeSeconds: num('__bo_mascotFadeSeconds')
      };
    },

    // ---------- mod 配置弹窗（mods\{mod}\config.json 键值表单编辑） ----------
    openModConfig(fileName) {
      post({ type: 'modReadConfigFields', fileName });
    },
    renderConfigFields(data) {
      if (!data || !data.fields) return;
      const fileName = data.fileName;
      const fields = data.fields;
      const rows = fields.length === 0
        ? '<div class="cfg-hint">还没有配置文件（mods\\' + esc(fileName.replace(/\.dll$/i, '')) + '\\config.json）。保存后将创建。</div>'
        : fields.map((f, idx) => {
            const id = `cfgfield-${idx}`;
            const described = f.comment ? ' cfg-described' : '';
            // 有说明时显示「当前语言的说明（小灰色配置名）」；没有说明的旧配置保持原样。
            const label = (suffix = '') => f.comment
              ? `<span class="cfg-label" data-i18n-skip><span class="cfg-comment">${esc(f.comment)}</span><span class="cfg-field-key">（${esc(f.name)}${esc(suffix)}）</span></span>`
              : `<span class="cfg-label">${esc(f.name)}${esc(suffix)}</span>`;
            if (f.kind === 'bool') {
              return `<label class="cfg-row cfg-check${described}"><input type="checkbox" data-field="${id}" data-kind="bool" ${f.boolValue ? 'checked' : ''}> ${label()}</label>`;
            }
            if (f.kind === 'number') {
              return `<label class="cfg-row${described}">${label()}<input type="number" step="any" data-field="${id}" data-kind="number" value="${esc(String(f.numberValue))}"></label>`;
            }
            if (f.kind === 'other') {
              return `<label class="cfg-row${described}">${label(' · JSON')}<input type="text" data-field="${id}" data-kind="other" value="${esc(f.stringValue)}"></label>`;
            }
            if (f.kind === 'key') {
              const current = f.stringValue || '';
              return `<div class="cfg-row cfg-key${described}">
                ${label()}
                <button type="button" class="key-btn" data-field="${id}" data-kind="key" data-key="${esc(current)}" title="点一下，再按下要绑的键（支持鼠标左/右/中键与侧键；Esc 取消）">${esc(current || '未设置（用 mod 默认）')}</button>
                <button type="button" class="key-clear" data-clear="${id}" title="清空（让 mod 用它自己的默认键）">×</button>
              </div>`;
            }
            return `<label class="cfg-row${described}">${label()}<input type="text" data-field="${id}" data-kind="string" value="${esc(f.stringValue)}"></label>`;
          }).join('');
      const html = `
        <div class="cfg-form">
          <div class="cfg-hint">配置保存在 <b>mods\\${esc(fileName.replace(/\.dll$/i, ''))}\\config.json</b>（与 mod 的 dll 同目录，由 mod 的 SdkConfig 读写；重启游戏后生效）。勾选框 = 开关，数字框 = 数值，文本框 = 文字；<b>按键按钮</b> = 点一下再按要绑的键（键盘任意键或鼠标左/右/中键、侧键，Esc 取消）。</div>
          ${rows}
          <div class="cfg-actions">
            <button class="secondary-btn" data-cfg-field-cancel>取消</button>
            <button class="secondary-btn" data-cfg-field-raw title="高级：用系统默认编辑器直接改 JSON">高级编辑…</button>
            <button class="primary-btn" data-cfg-field-save>保存配置</button>
          </div>
        </div>`;
      openModal(`配置 · ${fileName}`, html, 'settings', 'modal-wide');
      const modal = $('globalModal');
      bindKeyCapture(modal);
      modal?.querySelector('[data-cfg-field-cancel]')?.addEventListener('click', closeModal);
      modal?.querySelector('[data-cfg-field-raw]')?.addEventListener('click', () => {
        closeModal();
        post({ type: 'modOpenConfigRaw', fileName });
      });
      modal?.querySelector('[data-cfg-field-save]')?.addEventListener('click', () => {
        const out = fields.map((f, idx) => {
          const el = modal.querySelector(`[data-field="cfgfield-${idx}"]`);
          const kind = el?.dataset.kind || f.kind;
          if (kind === 'bool') return { name: f.name, kind: 'bool', boolValue: el?.checked === true };
          if (kind === 'number') return { name: f.name, kind: 'number', numberValue: Number(el?.value ?? f.numberValue) };
          // 键位在后台就是普通字符串, 只是 UI 用"捕获"来采集
          if (kind === 'key') return { name: f.name, kind: 'string', stringValue: el?.dataset.key ?? f.stringValue ?? '' };
          // 嵌套对象/数组按原 JSON 回写，不能当字符串存（否则 _comments / 列表会被写坏）
          if (kind === 'other') return { name: f.name, kind: 'other', stringValue: el?.value ?? f.stringValue };
          return { name: f.name, kind: 'string', stringValue: el?.value ?? f.stringValue };
        });
        post({ type: 'modSaveConfigFields', fileName, fields: out });
      });
    }
  });
})();
