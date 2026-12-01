// v2-settings.js — 新界面：设置页（界面、游戏目录、回放库、关于）
// 数据仍由原版保存：语言 / 动画（i18n、localStorage）、游戏目录（GameLibModule）、回放库设置（AppState.librarySettings）、版本（VersionModule）。
// 版本详情、更新日志两个弹窗沿用原版。
(function () {
  const G = {
    scan: null,
    tab: 'credits',
    logs: [],
    logsAsked: false,
    logsLoaded: false,
    migration: null,
    migrationLoading: false,
    migrationBusy: false,
    migrationProgress: null,
    cleanup: null,
    cleanupLoading: false,
    cleanupSelected: {},
    cleanupRecycle: false,
  };   // 扫描状态：{ mode, running, message, current, candidates }
  const U = () => window.V2UI;
  const I = () => window.V2UI.ICON;
  const GL = () => window.GameLibModule;
  const LS = () => AppState.librarySettings || {};
  const profiles = () => AppState.gameProfiles?.profiles || GL()?.data?.profiles || [];
  const drives = () => GL()?.data?.drives || AppState.gameProfiles?.drives || [];
  const EDITIONS = [['cn', '国服'], ['global', '国际服'], ['taptap', 'TapTap'], ['custom', '自定义']];
  // 界面语言：跟随系统 / 简体 / 繁体 / 英语 / 日语。宿主用同一个值生成回放报告里的文字。
  const UI_LANGS = [
    ['auto', '跟随系统', 'Auto'],
    ['zh-Hans', '简体中文', '简体中文'],
    ['zh-Hant', '繁體中文', '繁體中文'],
    ['en', 'English', 'English'],
    ['ja', '日本語', '日本語'],
  ];
  const langPref = () => { try { return localStorage.getItem('appLanguage') || 'auto'; } catch { return 'auto'; } };
  const langLabel = v => (UI_LANGS.find(l => l[0] === v) || UI_LANGS[0])[1];
  function setUiLanguage(value) {
    // 跟随系统时**不要**把解析出来的具体语言写进 localStorage，否则下次启动就不再跟随系统了；
    // i18n.init 读到 "auto" 不在 LANGUAGES 里，会自动退回 detectSystemLanguage。
    try { localStorage.setItem('appLanguage', value); } catch { /* 存不了也不影响本次 */ }
    const target = value === 'auto' ? (window.i18n?.detectSystemLanguage?.() || 'zh-Hans') : value;
    window.i18n?.setLanguage(target, false);
    post({ type: 'setLanguage', language: target });
  }
  const SOURCES = { steam: 'Steam 库', registry: '注册表', common: '常见位置', deep: '深度扫描' };

  /// 启动时把界面语言落到用户选择上：跟随系统交给 i18n 自己决定，固定语言则设成该语言。
  function enforceStartupLanguage() {
    const pref = langPref();
    if (pref === 'auto') return;
    if ((window.i18n?.lang || 'zh-Hans') === pref) return;
    window.i18n?.setLanguage(pref, true);
    post({ type: 'setLanguage', language: pref });   // 宿主也用它生成回放报告里的文字
  }  const motionOn = () => { try { return localStorage.getItem('motionEnabled') !== 'false'; } catch { return true; } };

  // ---------- 运行日志：宿主写日志时实时推过来；打开日志页时补一次本次运行的历史 ----------
  const MAX_LOGS = 400;
  const ALL_LOG_LEVELS = [
    ['trace', 'Trace', '追踪'],
    ['debug', 'Debug', '调试'],
    ['info', 'Info', '信息'],
    ['warn', 'Warn', '警告'],
    ['error', 'Error', '错误'],
    ['critical', 'Critical', '致命'],
  ];
  const DEFAULT_MODULES = [
    { key: 'AppUpdate', label: '软件更新与版本' },
    { key: 'Modding', label: '加载器与模组' },
    { key: 'Workshop', label: '工坊市场' },
    { key: 'Skins', label: '皮肤与资源包' },
    { key: 'Replay', label: '回放库与分析' },
    { key: 'Game', label: '游戏目录与数据' },
    { key: 'Account', label: '我的账号与档案' },
    { key: 'Hub', label: '组队大厅' },
    { key: 'Mobile', label: '移动设备' },
    { key: 'System', label: '系统与调度' },
  ];
  const LOG_LEVELS = { trace: '追踪', debug: '调试', info: '信息', warn: '警告', error: '错误', critical: '致命' };
  const LOG_EMPTY = '<div class="v2-livelog-empty">还没有日志。启动环境、自动更新、市场下载、皮肤修改、加载器与模组操作都会显示在这里。</div>';
  const logKey = entry => entry.time + '\u0000' + entry.area + '\u0000' + entry.message;
  const logLineHtml = p => {
    const lv = String(p?.level || 'info').toLowerCase();
    return `<div class="v2-livelog-line lv-${esc(lv)}"><span class="t">${esc(p?.time || '')}</span><span class="lv">${esc(LOG_LEVELS[lv] || lv)}</span><span class="a">${esc(p?.area || 'app')}</span><span class="m">${esc(p?.message || '')}</span></div>`;
  };
  const matchesLogViewFilter = p => {
    const f = G.logViewFilter || 'all';
    const lv = String(p?.level || 'info').toLowerCase();
    if (f === 'warn+' && !['warn', 'error', 'critical'].includes(lv)) return false;
    if (f === 'error+' && !['error', 'critical'].includes(lv)) return false;
    const kw = (G.logViewQuery || '').trim().toLowerCase();
    if (kw && !`${p?.area || ''} ${p?.message || ''}`.toLowerCase().includes(kw)) return false;
    return true;
  };
  const filteredLogs = () => G.logs.filter(matchesLogViewFilter);
  const logBodyHtml = () => {
    const list = filteredLogs();
    return list.length ? list.map(logLineHtml).join('') : LOG_EMPTY;
  };

  function updateLogBadge() {
    const badge = $('v2gLogCount');
    if (!badge) return;
    badge.textContent = String(G.logs.length);
    badge.hidden = G.logs.length === 0;
  }

  function appendLog(payload) {
    const body = $('v2gLogBody');
    if (!body || !matchesLogViewFilter(payload)) return;
    body.querySelector('.v2-livelog-empty')?.remove();
    const nearBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 48;
    const tpl = document.createElement('template');
    tpl.innerHTML = logLineHtml(payload);
    body.appendChild(tpl.content.firstElementChild);
    while (body.childElementCount > MAX_LOGS) body.firstElementChild?.remove();
    if (nearBottom) body.scrollTop = body.scrollHeight;
  }

  /** 宿主推来的实时日志。不在日志页时只存着，进页面时直接渲染。 */
  function log(payload) {
    if (!payload?.message) return;
    G.logs.push(payload);
    if (G.logs.length > MAX_LOGS) G.logs.splice(0, G.logs.length - MAX_LOGS);
    if ($('v2gLogBody')) appendLog(payload);
    updateLogBadge();
  }

  /** 本次运行里、页面打开之前写的日志（比如启动环境那几条）。只补一次。 */
  function history(lines) {
    if (G.logsLoaded) return;
    G.logsLoaded = true;
    if (!Array.isArray(lines) || lines.length === 0) return;
    const known = new Set(G.logs.map(logKey));
    const fresh = lines.filter(entry => entry && entry.message && !known.has(logKey(entry)));
    if (fresh.length === 0) return;
    G.logs = [...fresh, ...G.logs].slice(-MAX_LOGS);
    const body = $('v2gLogBody');
    if (body) { body.innerHTML = logBodyHtml(); body.scrollTop = body.scrollHeight; }
    updateLogBadge();
  }

  const enabledLevelsSet = () => {
    const arr = Array.isArray(LS().loggingEnabledLevels)
      ? LS().loggingEnabledLevels
      : ['info', 'warn', 'error', 'critical'];
    return new Set(arr.map(x => String(x).toLowerCase()));
  };

  function postLoggingSettings(patch) {
    const currentSet = enabledLevelsSet();
    const enabledLevels = patch.enabledLevels !== undefined
      ? patch.enabledLevels
      : ALL_LOG_LEVELS.map(x => x[0]).filter(k => currentSet.has(k));
    const categoryLevels = patch.categoryLevels !== undefined
      ? patch.categoryLevels
      : { ...(LS().loggingCategoryLevels || {}) };
    post({
      type: 'setLoggingSettings',
      enabledLevels,
      categoryLevels,
      retentionDays: patch.retentionDays ?? Number(LS().loggingRetentionDays || 7),
      maxFileMb: patch.maxFileMb ?? Number(LS().loggingMaxFileMb || 10),
    });
  }

  const REPO_URL = 'https://github.com/higashitaniyume/AstralParty.Toys';
  // 关于页的加载器安装信息：显示逻辑与「版本详情」弹窗共用（js/version.js）
  const installedLoader = info => window.VersionModule?.installedLoaderText?.(info) || '未读取到';
  const installedSdk = info => window.VersionModule?.installedSdkText?.(info) || '未读取到';
  // 软件更新：状态和消息都是原版的（AppState.appUpdateState、SettingsModule.renderUpdateState）
  const updateState = () => window.AppState?.appUpdateState || {};
  const updateStatus = () => String(updateState().status || 'idle').toLowerCase();
  // 发布形态（宿主 AppRuntimeDetector 判断）和这次的更新方式：先讲清楚点了会发生什么
  const FORMS = { installer: '安装版', 'single-file': '单文件版', portable: '便携版', development: '调试版' };
  function updateFormRow(u, busy) {
    const form = String(u.packageForm || ''), mode = String(u.updateMode || ''), where = esc(u.targetLocation || '');
    if (!FORMS[form]) return '';
    const portableLike = form === 'single-file' || form === 'portable';
    let text;
    if (form === 'installer') text = '更新会运行安装程序，原地升级，快捷方式不用变';
    else if (form === 'development') text = '调试版或编译输出，不会自动更新';
    else if (u.superseded) text = '已经改装成安装版，新版本在「本机应用」目录里。以后从开始菜单或桌面快捷方式打开新版本，这份旧程序可以删掉了';
    else if (u.switchToInstaller) text = '已选择改用安装版：会装到「本机应用」目录（%LocalAppData%\\Programs），并在桌面放一个新的快捷方式。以后点更新就能原地升级；原来的文件不会自动删掉，确认新版能用后可以自己删';
    else if (mode === 'replace-exe') text = `更新时程序会先关闭，替换 <code>${where}</code>，再自动重新打开。替换失败会还原旧文件`;
    else if (mode === 'replace-folder') text = `更新时程序会先关闭，把新文件覆盖进 <code>${where}</code>（文件夹里你自己放的文件不动），再自动重新打开。失败会还原`;
    const manual = mode === 'manual' && u.manualReason && st2avail(u);
    if (!text) text = manual ? '这次不能原地替换，原因见下一行' : `检查到新版本后，会告诉你能不能原地替换这个${FORMS[form]}`;
    const actions = !portableLike || busy || u.superseded ? ''
      : u.switchToInstaller ? `<button class="v2-btn ghost" data-v2g="updateSwitch" data-on="0">不改了</button>`
      : `<button class="v2-btn ghost" data-v2g="updateSwitch" data-on="1">改用安装版</button>`;
    return `
      <div class="v2-row"><span class="k">你的版本</span><span class="v v2-muted" style="white-space:normal">${FORMS[form]}：${text}</span>${actions}</div>
      ${manual ? `<div class="v2-row"><span class="k">不能自动更新</span><span class="v v2-muted" style="white-space:normal">${esc(u.manualReason)}可以点「改用安装版」，或者到发布页手动下载新的${FORMS[form]}替换。</span>
        <button class="v2-btn ghost" data-v2g="copyUrl" data-url="${esc(u.releaseUrl || REPO_URL + '/releases/latest')}">${I().copy}复制下载页地址</button></div>` : ''}`;
  }
  const st2avail = u => ['updateavailable', 'readytoinstall'].includes(String(u.status || '').toLowerCase());
  function updateSteps() {
    const st = updateStatus(), u = updateState(), v = esc(u.latestVersion || '');
    const checking = st === 'checking', downloading = st === 'downloading', installing = st === 'installing';
    const busy = checking || downloading || installing;
    const mode = String(u.updateMode || ''), canAuto = mode !== 'manual';
    const replace = mode === 'replace-exe' || mode === 'replace-folder';
    const avail = st === 'updateavailable', ready = st === 'readytoinstall';
    const superseded = !!u.superseded;
    const applyLabel = replace ? '替换并重启' : '安装更新';
    const checkState = superseded ? '这份程序已经被安装版取代，不用再更新'
      : checking ? '正在查询 GitHub 最新发布…' : avail ? (canAuto ? `发现可更新到 v${v}，点「下载更新」手动下载` : `发现新版本 v${v}`) : ready ? `v${v} 已下载，点「${applyLabel}」` : st === 'uptodate' ? '已是最新，无需下载或安装' : st === 'error' ? `出错：${esc(u.error || '网络连接失败')}` : '点「检查更新」手动查询一次';
    const downloadState = downloading ? `正在下载 v${v}… ${u.percent ?? 0}%`
      : ready ? `v${v} 已下载就绪`
      : u.needsRedownload ? '换了更新方式，之前的包不能用了，请重新下载'
      : avail ? (canAuto ? `可下载 v${v}` : '现在不能自动下载，见上面')
      : '检查到新版本后手动选择下载';
    return `
      ${updateFormRow(u, busy)}
      <div class="v2-row"><span class="k">1 · 检查</span><span class="v v2-muted" style="white-space:normal">${checkState}</span>
        <button class="v2-btn line" data-v2g="checkUpdate" ${busy || superseded ? 'disabled' : ''}>${checking ? '检查中…' : '检查更新'}</button></div>
      <div class="v2-row"><span class="k">2 · 下载</span><span class="v v2-muted" style="white-space:normal">${downloadState}</span>
        ${downloading ? `<button class="v2-btn ghost" data-v2g="updateCancel">取消</button>` : `<button class="v2-btn line" data-v2g="updateDownload" ${avail && canAuto && !superseded ? '' : 'disabled'}>下载更新</button>`}</div>
      <div class="v2-row"><span class="k">3 · ${replace ? '替换' : '安装'}</span><span class="v v2-muted" style="white-space:normal">${installing ? (replace ? '程序即将关闭，替换完成后会自动重新打开…' : '正在启动安装器…') : ready ? `点「${applyLabel}」${replace ? '，程序会关闭，替换完成后自动重新打开' : `手动安装 v${v}`}` : `下载完成后手动选择${replace ? '替换' : '安装'}`}</span>
        <button class="v2-btn line" data-v2g="updateApply" ${ready ? '' : 'disabled'}>${installing ? (replace ? '替换中…' : '安装中…') : applyLabel}</button></div>`;
  }
  const MIRRORS = [['direct', '直连 GitHub'], ['gh-proxy', 'GH-Proxy 镜像'], ['ghfast', 'GHFast 镜像'], ['custom', '自定义镜像']];

  // 回放库设置：宿主收到缺字段会当成「默认 / 关闭」，所以每次都把四个字段一起送
  function saveLibrary(patch) {
    const s = { libraryRoot: LS().libraryRoot || null, autoMaintain: !!LS().autoMaintain, keepInGame: LS().keepInGame || LS().capacity || 10,
      workshopUrl: LS().workshopUrl || null, workshopDownloadThreads: Number(LS().workshopDownloadThreads || 8), ...patch };
    s.keepInGame = Math.min(Math.max(parseInt(s.keepInGame, 10) || 10, 1), LS().capacity || 10);
    post({ type: 'librarySaveSettings', ...s });
  }

  function scanHtml() {
    const sc = G.scan;
    if (!sc) return '';
    if (sc.running) return `<div class="v2-row"><span class="v"><b style="font-weight:500">${sc.mode === 'deep' ? '正在深度扫描' : '正在查找'}…</b>
      <br><span class="v2-muted">${esc(sc.message || '')}${sc.current ? `　<span style="font-family:var(--v2-mono);font-size:12px">${esc(sc.current)}</span>` : ''}</span></span>
      ${sc.mode === 'deep' ? '<button class="v2-btn ghost" data-v2g="scanCancel">取消</button>' : ''}</div>`;
    // 实测：快速扫描会把 Steam 库里别的 Unity 游戏也列出来（Malody、缺氧、RimWorld…），容易误加。
    // 吉星派对的主程序都叫 AstralParty*.exe，其余的折叠起来
    const all = sc.candidates || [];
    const isAP = c => /^AstralParty/i.test(c.exeName || '');
    const row = (c, i) => `<div class="v2-row">
        <span class="k"><span class="v2-tag">${esc(c.editionLabel || '')}</span></span>
        <span class="v" style="white-space:normal">${esc(c.exeName || '')} ${c.valid ? '' : '<span class="v2-badge warn" title="没检测到标准 Unity 结构">结构可疑</span>'}
          <span class="v2-muted">· ${SOURCES[c.source] || ''}</span><br><span class="v2-muted" style="font-family:var(--v2-mono);font-size:12px">${esc(c.directory)}</span></span>
        ${c.alreadyAdded ? '<span class="v2-muted">已添加</span>' : `<button class="v2-btn line" data-v2g-add="${i}">添加</button>`}</div>`;
    const main = all.map((c, i) => [c, i]).filter(([c]) => isAP(c)), others = all.map((c, i) => [c, i]).filter(([c]) => !isAP(c));
    return `<div class="v2-row"><span class="v"><b style="font-weight:500">${main.length ? `找到 ${main.length} 个吉星派对` : sc.message ? esc(sc.message) : sc.mode === 'deep' ? '这个盘上没找到 AstralParty*.exe' : '快速扫描没找到吉星派对，可以对某个盘做深度扫描'}</b></span>
        <button class="v2-btn ghost" data-v2g="scanClose" title="关闭">${I().x}</button></div>
      ${main.map(([c, i]) => row(c, i)).join('')}
      ${others.length ? `<details class="v2-mini" style="margin:0 18px 10px"><summary>还找到 ${others.length} 个别的游戏（多半不是吉星派对）</summary>
        ${others.map(([c, i]) => row(c, i)).join('')}</details>` : ''}
      <div class="v2-row"><span class="v v2-muted">深度扫描会遍历整个盘，比较慢</span>
        <select id="v2gDrive" class="v2-select" style="min-width:90px">${drives().map(d => `<option>${esc(d)}</option>`).join('')}</select>
        <button class="v2-btn line" data-v2g="scanDeep" ${drives().length ? '' : 'disabled'}>深度扫描</button></div>`;
  }

  const TABS = [
    ['credits', '感谢', 'favorite'],
    ['ui', '界面', 'settings'],
    ['game', '游戏目录', 'sports_esports'],
    ['storage', '存储与清理', 'folder_open'],
    ['lib', '回放库', 'inventory_2'],
    ['net', '网络', 'refresh'],
    ['logs', '日志', 'description'],
    ['update', '软件更新', 'upgrade'],
    ['about', '关于', 'info'],
    ['uninstall', '卸载', 'delete'],
  ];

  function fmtBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let v = n;
    let i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return `${v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)} ${units[i]}`;
  }

  function requestMigrationStatus() {
    G.migrationLoading = true;
    G.cleanupLoading = true;
    post({ type: 'gameDataCleanupStatus' });
    post({ type: 'gameDataMigrationStatus' });
  }

  function selectedCleanupItems() {
    const items = G.cleanup?.items || [];
    return items.filter(it => it.safeToClean && G.cleanupSelected[it.id]);
  }

  function cleanupCardHtml() {
    const cl = G.cleanup;
    if (!cl) {
      return `<div class="v2-card"><div class="v2-card-title"><span>C 盘旧缓存一键清理（推荐）</span>
          <button class="v2-btn ghost" data-v2g="migRefresh" ${G.cleanupLoading ? 'disabled' : ''}>${I().refresh}重新检测</button></div>
        <div class="v2-row"><span class="v v2-muted">${G.cleanupLoading ? '正在扫描 C 盘旧版热更缓存与游戏目录状态…' : '点击右上角「重新检测」开始扫描。'}</span></div>
      </div>`;
    }
    if (!cl.available) {
      return `<div class="v2-card"><div class="v2-card-title"><span>C 盘旧缓存一键清理（推荐）</span>
          <button class="v2-btn ghost" data-v2g="migRefresh" ${G.cleanupLoading ? 'disabled' : ''}>${I().refresh}重新检测</button></div>
        <div class="v2-notice" style="margin:12px 18px">${I().info}<span>${esc(cl.error || '未能检测到游戏数据目录。')}</span></div>
        <div class="v2-row"><span class="k">游戏目录</span><span class="v v2-muted">添加游戏目录后可识别当前游戏版本并扫描旧缓存</span>
          <button class="v2-btn line" data-v2g="migGoGame">前往游戏目录</button></div>
      </div>`;
    }

    const items = cl.items || [];
    const sel = selectedCleanupItems();
    const selBytes = sel.reduce((sum, it) => sum + (Number(it.bytes) || 0), 0);

    let badge;
    let summary;
    if (cl.totalReclaimableBytes > 0) {
      badge = `<span class="v2-badge pink">可释放 ${esc(fmtBytes(cl.totalReclaimableBytes))}</span>`;
      summary = cl.cacheRedirectedToGameDir
        ? '当前游戏已将热更新资源迁至游戏安装目录，以下旧版本残留可安全一键清理'
        : '检测到可清理的旧版本残留索引 / 过期资源';
    } else if (cl.cacheRedirectedToGameDir) {
      badge = '<span class="v2-badge" style="background:rgba(163,230,53,.15);color:var(--gp-green)">已很干净</span>';
      summary = 'C 盘未检测到可清理的旧版本热更缓存';
    } else {
      badge = '<span class="v2-badge">待确认</span>';
      summary = '未检测到新版游戏目录重定向配置（如尚未在「游戏目录」添加最新版游戏，请先添加）';
    }

    const itemRows = items.length ? items.map(it => {
      const checked = !!(it.safeToClean && G.cleanupSelected[it.id]);
      const meta = [fmtBytes(it.bytes), `${it.fileCount || 0} 个文件`, it.latestWriteTime ? `最后写入 ${it.latestWriteTime}` : ''].filter(Boolean).join(' · ');
      return `<div class="v2-row" style="align-items:flex-start">
        <span class="k" style="padding-top:2px">
          <label style="display:inline-flex;align-items:center;gap:8px;cursor:${it.safeToClean ? 'pointer' : 'not-allowed'}">
            <input type="checkbox" data-v2g-cleanup-id="${esc(it.id)}" ${checked ? 'checked' : ''} ${it.safeToClean && !G.migrationBusy ? '' : 'disabled'}>
            <span>${esc(it.title)}</span>
          </label>
        </span>
        <span class="v" style="white-space:normal">
          <div><b>${esc(meta)}</b></div>
          <div class="v2-muted" style="font-size:12px;margin-top:2px">${esc(it.description || '')}</div>
          ${it.blockedReason ? `<div style="color:var(--gp-gold);font-size:12px;margin-top:4px">${esc(it.blockedReason)}</div>` : ''}
        </span>
      </div>`;
    }).join('') : `<div class="v2-row"><span class="v v2-muted">没有发现需要清理的旧版本缓存或索引文件。</span></div>`;

    return `<div class="v2-card"><div class="v2-card-title"><span>C 盘旧缓存一键清理（推荐）</span>
        <button class="v2-btn ghost" data-v2g="migRefresh" ${G.cleanupLoading || G.migrationBusy ? 'disabled' : ''}>${I().refresh}重新检测</button></div>
      <div class="v2-row"><span class="k">检测结论</span><span class="v" style="white-space:normal">${badge} <span style="margin-left:6px">${esc(summary)}</span></span></div>
      ${cl.activeCatalogVersion ? `<div class="v2-row"><span class="k">受保护数据</span>
        <span class="v v2-muted" style="white-space:normal">自动保留当前版本 <code>catalog_${esc(cl.activeCatalogVersion)}.*</code>、游戏存档、BnSdk、回放与多开档案</span></div>` : ''}
      ${cl.gameAddressablesBundlesPath ? `<div class="v2-row"><span class="k">游戏目录缓存</span>
        <span class="v v2-muted" style="white-space:normal"><span style="font-family:var(--v2-mono);font-size:12px">${esc(cl.gameAddressablesBundlesPath)}</span>（${esc(fmtBytes(cl.gameAddressablesBundlesBytes))}）</span>
        <button class="v2-btn ghost" data-v2g="cleanupOpenGameBundles">打开</button></div>` : ''}
      ${itemRows}
      ${cl.gameRunning ? `<div class="v2-notice" style="margin:10px 18px">${I().info}<span>检测到游戏正在运行，请先完全退出游戏后再执行清理。</span></div>` : ''}
      ${items.some(i => i.safeToClean) ? `<div class="v2-row">
        <span class="k">删除方式</span>
        <span class="v v2-muted"><label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer">
          <input type="checkbox" id="v2gCleanupRecycle" ${G.cleanupRecycle ? 'checked' : ''} ${G.migrationBusy ? 'disabled' : ''}>
          <span>放入回收站（勾选后不会立即释放 C 盘空间）</span></label></span>
        <button class="v2-btn primary" data-v2g="cleanupConfirm" ${!sel.length || cl.gameRunning || G.migrationBusy ? 'disabled' : ''}>
          ${I().trash}一键清理已选项${sel.length ? `（释放 ${esc(fmtBytes(selBytes))}）` : ''}</button>
      </div>` : ''}
    </div>`;
  }

  function storageHtml() {
    const st = G.migration;
    let migrationHtml = '';
    if (!st) {
      migrationHtml = `<div class="v2-card"><div class="v2-card-title"><span>整目录迁移（NTFS 目录联接 · 进阶）</span>
          <button class="v2-btn ghost" data-v2g="migRefresh" ${G.migrationLoading ? 'disabled' : ''}>${I().refresh}重新检测</button></div>
        <div class="v2-row"><span class="v v2-muted">${G.migrationLoading ? '正在检测目录联接状态与可用磁盘…' : '点击「重新检测」读取当前状态。'}</span></div>
      </div>`;
    } else if (!st.available) {
      migrationHtml = `<div class="v2-card"><div class="v2-card-title"><span>整目录迁移（NTFS 目录联接 · 进阶）</span></div>
        <div class="v2-notice" style="margin:12px 18px">${I().info}<span>${esc(st.error || '未能检测到游戏数据目录。')}</span></div>
      </div>`;
    } else {
      let badge;
      let summary;
      if (st.isMigrated && st.targetExists) {
        badge = '<span class="v2-badge" style="background:rgba(163,230,53,.15);color:var(--gp-green)">已迁移</span>';
        summary = `已释放 C 盘 <b>${esc(fmtBytes(st.totalBytes))}</b>（共 ${st.fileCount || 0} 个文件）`;
      } else if (st.isMigrated && !st.targetExists) {
        badge = '<span class="v2-badge warn">联接失效</span>';
        summary = '原 C 盘入口指向的目标目录已不存在，请检查目标磁盘是否已断开';
      } else if (!st.sourceExists) {
        badge = '<span class="v2-badge">未生成</span>';
        summary = '尚未检测到本地数据目录';
      } else {
        badge = '<span class="v2-badge">未迁移</span>';
        summary = `当前 C 盘 <code>${esc(st.company)}</code> 目录占用 <b>${esc(fmtBytes(st.totalBytes))}</b>（共 ${st.fileCount || 0} 个文件）`;
      }

      const drivesList = st.drives || [];
      let actionCard = '';
      if (!st.isMigrated && st.sourceExists) {
        actionCard = `<div class="v2-card" style="margin-top:12px"><div class="v2-card-title"><span>一键迁移到其他盘</span></div>
          ${drivesList.map(d => `<div class="v2-row">
            <span class="k">${esc(d.label)}</span>
            <span class="v v2-muted" style="white-space:normal">可用 ${esc(fmtBytes(d.freeBytes))} · 将存放在 <span style="font-family:var(--v2-mono);font-size:12px">${esc(d.suggestedTarget)}</span></span>
            <button class="v2-btn line" data-v2g-mig-target="${esc(d.suggestedTarget)}" ${st.gameRunning || G.migrationBusy ? 'disabled' : ''}>迁移到 ${esc(String(d.root || '').replace(/\\+$/, ''))}</button>
          </div>`).join('')}
          ${!drivesList.length ? '<div class="v2-row"><span class="v v2-muted">没有检测到可用的其他本地 NTFS 分区，可点击下方手动选择文件夹。</span></div>' : ''}
          <div class="v2-row"><span class="k">自定义目录</span><span class="v v2-muted">手动挑选任意本地 NTFS 盘中的空文件夹</span>
            <button class="v2-btn line" data-v2g="migBrowse" ${st.gameRunning || G.migrationBusy ? 'disabled' : ''}>${I().folder}选择文件夹…</button></div>
        </div>`;
      } else if (st.isMigrated && st.targetExists) {
        actionCard = `<div class="v2-card" style="margin-top:12px"><div class="v2-card-title"><span>迁移管理</span></div>
          <div class="v2-row"><span class="k">更换存放位置</span><span class="v v2-muted" style="white-space:normal">将数据搬到其他盘或新目录，并自动更新 C 盘目录联接</span>
            <button class="v2-btn line" data-v2g="migBrowse" ${st.gameRunning || G.migrationBusy ? 'disabled' : ''}>${I().folder}更换位置…</button></div>
          <div class="v2-row"><span class="k">迁回 C 盘</span><span class="v v2-muted" style="white-space:normal">完整搬回 C 盘原位置并移除目录联接（C 盘当前剩余 ${esc(fmtBytes(st.localLowFreeBytes))}）</span>
            <button class="v2-btn ghost" data-v2g="migRestoreConfirm" ${st.gameRunning || G.migrationBusy ? 'disabled' : ''}>一键迁回 C 盘</button></div>
        </div>`;
      }

      const body = `<div class="v2-card"><div class="v2-card-title"><span>整目录迁移（NTFS 目录联接 · 进阶）</span></div>
        <div class="v2-row"><span class="k">联接状态</span><span class="v" style="white-space:normal">${badge} <span style="margin-left:6px">${summary}</span></span></div>
        <div class="v2-row"><span class="k">原 C 盘入口</span>
          <span class="v v2-muted" style="font-family:var(--v2-mono);font-size:12px;white-space:normal">${esc(st.sourcePath)}</span>
          <button class="v2-btn ghost" data-v2g="migOpenSource" ${st.sourceExists ? '' : 'disabled'}>打开</button></div>
        ${st.isMigrated && st.targetPath ? `<div class="v2-row"><span class="k">实际存放位置</span>
          <span class="v" style="font-family:var(--v2-mono);font-size:12px;white-space:normal">${esc(st.targetPath)}</span>
          <button class="v2-btn ghost" data-v2g="migOpenTarget" ${st.targetExists ? '' : 'disabled'}>打开</button></div>` : ''}
        <div class="v2-row"><span class="k">适用说明</span><span class="v v2-muted" style="white-space:normal">新版游戏资源已迁入游戏安装目录；仅当您希望把回放、存档与多开档案也整体移出 C 盘时，才需要使用目录联接迁移。</span></div>
        ${st.isMigrated ? `<div class="v2-notice" style="margin:10px 18px 14px">${I().info}<span>迁移完成后<b>请勿手动删除</b> C 盘原位置的 <code>${esc(st.company)}</code> 文件夹（它是系统目录联接入口）；游戏后续热更新与多开会自动写入新磁盘。</span></div>` : ''}
      </div>
      ${actionCard}`;

      migrationHtml = st.isMigrated
        ? `<div style="margin-top:14px">${body}</div>`
        : `<details class="v2-mini" style="margin-top:14px"><summary>进阶：整目录迁移到其他盘（NTFS 目录联接）—— 3.3.0+ 通常只需上方清理即可</summary><div style="margin-top:10px">${body}</div></details>`;
    }

    return `${cleanupCardHtml()}${migrationHtml}`;
  }
  const QQ_JOIN_URL = 'https://qm.qq.com/cgi-bin/qm/qr?k=tYrqev4U2Xr2PPAA4EkILA0NKmP3zgeU&jump_from=webapi&authKey=jHiIqsg0jEV53dBtQ9V3qXohKKHwLDGmfWprcrg7gueM9pU9iz+ST/QHR6d1j3wa';
  const DISCORD_URL = 'https://discord.gg/SZaYSwGX94';

  function sidebarCardHtml() {
    const sb = window.V2Sidebar;
    const items = sb?.items || [];
    const hiddenSet = new Set(sb?.getHidden?.() || ['hub']);
    const shownCount = items.filter(item => !hiddenSet.has(item.page)).length;
    const allShown = items.length > 0 && shownCount === items.length;
    const isDefault = sb ? sb.isDefault() : true;
    return `
      <div class="v2-card" style="margin-top:14px">
        <div class="v2-card-title">
          <span>左侧边栏按钮 <span class="v2-muted" style="font-weight:400">已显示 ${shownCount} / ${items.length}</span></span>
          <span>
            <button type="button" class="v2-btn ghost" data-v2g="sidebarShowAll" ${allShown ? 'disabled' : ''}>全部显示</button>
            <button type="button" class="v2-btn ghost" data-v2g="sidebarReset" ${isDefault ? 'disabled' : ''}>恢复默认</button>
          </span>
        </div>
        <p class="v2-muted v2-sidebar-hint">勾选要在左侧边栏保留的入口（从「概览」到「移动设备」）；「系统设置」与深浅色切换按钮始终显示。</p>
        <fieldset class="v2-sidebar-fieldset">
          <legend class="v2-sr-only">左侧边栏显示按钮</legend>
          <div class="v2-sidebar-grid">
            ${items.map(item => {
              const checked = !hiddenSet.has(item.page);
              const inputId = `v2gSidebar_${item.page}`;
              return `<label class="v2-sidebar-check" for="${inputId}">
                <input type="checkbox" class="v2-sidebar-checkbox" id="${inputId}" name="sidebar_${esc(item.page)}" data-v2g-sidebar-page="${esc(item.page)}" ${checked ? 'checked' : ''}>
                <span class="v2-sidebar-check-text">
                  <span class="v2-sidebar-check-title">${esc(item.label)}${item.defaultHidden ? '<span class="v2-tag">默认隐藏</span>' : ''}</span>
                  <small class="v2-muted">${esc(item.desc)}</small>
                </span>
              </label>`;
            }).join('')}
          </div>
        </fieldset>
      </div>`;
  }

  function resolvedTargets() {
    const rawTargets = AppState.gameProfiles?.targets;
    if (Array.isArray(rawTargets) && rawTargets.length > 0) return rawTargets;
    return profiles().map(p => ({
      id: `local:${p.id}`,
      kind: 'local',
      label: p.label,
      subtitle: p.directory,
      editionLabel: p.editionLabel,
      active: !!p.active,
      online: p.directoryExists !== false,
    }));
  }

  function targetSwitchState() {
    const targets = resolvedTargets();
    const activeTargetId = AppState.gameProfiles?.activeTargetId || targets.find(t => t.active)?.id || '';
    const curTarget = targets.find(t => t.id === activeTargetId) || targets.find(t => t.active) || null;
    const isMobileTarget = curTarget?.kind === 'mobile' || !!window.TargetGuard?.isMobile?.();
    return { targets, activeTargetId, curTarget, isMobileTarget };
  }

  function activeTargetCardHtml() {
    const { targets, activeTargetId, curTarget, isMobileTarget } = targetSwitchState();
    const localTargets = targets.filter(t => t.kind !== 'mobile');
    const mobileTargets = targets.filter(t => t.kind === 'mobile');
    const guard = window.TargetGuard?.get?.();
    const mobileName = curTarget?.kind === 'mobile' ? curTarget.label : (guard?.label || '移动设备');
    const mobileOffline = curTarget?.kind === 'mobile' ? curTarget.online === false : !guard?.online;
    const badge = isMobileTarget
      ? `<span class="v2-badge pink">移动设备${mobileOffline ? ' · 离线' : ''}</span>`
      : curTarget
        ? '<span class="v2-badge">本机</span>'
        : '<span class="v2-badge off">未选择</span>';
    const localOptions = localTargets.map(t => {
      const text = `[${t.editionLabel || ''}] ${t.label}${t.online === false ? '（目录不存在）' : ''}`;
      return `<option value="${esc(t.id)}" ${t.id === activeTargetId ? 'selected' : ''}>${esc(text)}</option>`;
    }).join('');
    const mobileOptions = mobileTargets.map(t => {
      const text = `[${t.editionLabel || '设备'}] ${t.label}${t.online === false ? '（离线）' : ''}`;
      return `<option value="${esc(t.id)}" ${t.id === activeTargetId ? 'selected' : ''}>${esc(text)}</option>`;
    }).join('');
    const optionsHtml = targets.length
      ? `${localTargets.length ? `<optgroup label="本机游戏">${localOptions}</optgroup>` : ''}${mobileTargets.length ? `<optgroup label="移动设备">${mobileOptions}</optgroup>` : ''}`
      : '<option value="" disabled selected>未添加游戏目录</option>';
    return `
      <div class="v2-card" style="margin-bottom:14px">
        <div class="v2-card-title">
          <span>当前操作目标 ${badge}</span>
          ${isMobileTarget ? `<span style="display:inline-flex;gap:8px;align-items:center">
            <button type="button" class="v2-btn ghost" data-v2g="goDevicesPage">前往移动设备</button>
            <button type="button" class="v2-btn primary" data-v2g="switchToLocal">切回本机</button>
          </span>` : ''}
        </div>
        <div class="v2-row">
          <span class="k">目标切换</span>
          <span class="v v2-muted" style="white-space:normal">切换当前正在操作的本机游戏或移动设备（标题栏下拉框打不开时可在这里切换）</span>
          <select id="v2gActiveTarget" class="v2-select" aria-label="切换当前操作目标" ${targets.length ? '' : 'disabled'}>
            ${optionsHtml}
          </select>
        </div>
        ${isMobileTarget ? `<div class="v2-row"><span class="k">设备状态</span><span class="v v2-muted" style="white-space:normal">当前正在操作移动设备「${esc(mobileName)}」${mobileOffline ? '（已离线）' : ''}，部分仅限桌面端的功能会暂时禁用。点击右侧「切回本机」或在上方重新选择本机游戏即可恢复。</span></div>` : ''}
      </div>`;
  }

  function html() {
    const cap = LS().capacity || 10, keep = LS().keepInGame || cap;
    const info = window.VersionModule?.info;
    const mirror = LS().githubMirrorType || 'gh-proxy';
    const tab = TABS.some(([k]) => k === G.tab) ? G.tab : 'credits';
    const { isMobileTarget } = targetSwitchState();
    const side = TABS.map(([k, label, icon]) => {
      const on = k === tab ? ' on' : '';
      const danger = k === 'uninstall' ? ' danger' : '';
      const dot = k === 'update' && (updateStatus() === 'updateavailable' || updateStatus() === 'readytoinstall') ? '<span class="v2-tab-dot"></span>' : '';
      return `<button class="v2-side-tab${on}${danger}" data-v2g-tab="${k}" role="tab" aria-selected="${k === tab}">${window.Icons?.svg(icon) || ''}<span>${esc(label)}</span>${dot}</button>`;
    }).join('');
    let main = '';
    if (tab === 'credits') main = window.V2Credits?.render?.() || '';
    else if (tab === 'ui') main = `
      <div class="v2-card"><div class="v2-card-title"><span>界面</span></div>
        <div class="v2-row"><span class="k">界面语言</span><span class="v v2-muted">工具界面与回放报告的语言；跟随系统时按 Windows 显示语言决定</span>
          <select id="v2gLanguage" class="v2-select">${UI_LANGS.map(([v, l]) => `<option value="${v}" ${langPref() === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
        <div class="v2-row"><span class="k">界面动画</span><span class="v v2-muted">关掉后切页、弹窗都没有过渡动画</span>
          <label class="v2-switch"><input type="checkbox" id="v2gMotion" ${motionOn() ? 'checked' : ''}><span></span></label></div>
      </div>${sidebarCardHtml()}`;
    else if (tab === 'game') main = `${activeTargetCardHtml()}
      <div class="v2-card"><div class="v2-card-title"><span>游戏目录 <span class="v2-muted" style="font-weight:400">${profiles().length} 个</span></span>
          <span><button class="v2-btn ghost" data-v2g="scanQuick" ${G.scan?.running ? 'disabled' : ''}>${I().search}扫描</button>
          <button class="v2-btn ghost" data-v2g="browse">${I().plus}添加</button></span></div>
        ${profiles().map(g => {
          const isCurrentLocal = !isMobileTarget && g.active;
          return `<div class="v2-row">
          <span class="k"><span class="v2-tag">${esc(g.editionLabel || '')}</span> ${esc(g.label || '')}</span>
          <span class="v" style="white-space:normal"><span style="font-family:var(--v2-mono);font-size:13px">${esc(g.directory)}</span>
            ${g.directoryExists === false ? '<br><span style="color:var(--gp-gold);font-size:12px">目录不存在</span>' : g.valid === false ? '<br><span style="color:var(--gp-gold);font-size:12px">没找到游戏主程序</span>' : ''}</span>
          ${isCurrentLocal ? '<span class="v2-badge pink">当前</span>' : `<button class="v2-btn ghost" data-v2g-active="${esc(g.id)}">${isMobileTarget ? '切回此目录' : '设为当前'}</button>`}
          <button class="v2-icon-btn" data-v2g-menu="${esc(g.id)}" data-v2menu title="更多">${I().more}</button></div>`;
        }).join('')
          || '<div class="v2-empty">还没有添加游戏目录。用「扫描」自动找，或者「添加」手动选。</div>'}
        ${scanHtml()}
      </div>`;
    else if (tab === 'storage') main = storageHtml();
    else if (tab === 'lib') main = `
      <div class="v2-card"><div class="v2-card-title"><span>回放库</span></div>
        <div class="v2-row"><span class="k">数据文件夹</span>
          <span class="v" style="font-family:var(--v2-mono);font-size:13px" title="${esc(LS().libraryRoot || LS().defaultLibraryRoot || '')}">${esc(LS().libraryRoot || LS().defaultLibraryRoot || '默认：文档\\AstralParty.Toys')}</span>
          <button class="v2-btn ghost" data-v2g="libBrowse">${I().folder}更改…</button>
          <button class="v2-btn ghost" data-v2g="libDataOpen">打开</button></div>
        <div class="v2-row"><span class="k">回放归档</span>
          <span class="v v2-muted" style="font-family:var(--v2-mono);font-size:12px;white-space:normal">${esc(LS().replaysRoot || '数据文件夹\\replays')}</span>
          <button class="v2-btn ghost" data-v2g="libOpen">打开</button></div>
        <div class="v2-row"><span class="k">自动托管</span><span class="v v2-muted">每次打开 / 刷新时，把游戏内超出保留数的旧回放归档进库</span>
          <label class="v2-switch"><input type="checkbox" id="v2gAuto" ${LS().autoMaintain ? 'checked' : ''}><span></span></label></div>
        <div class="v2-row"><span class="k">游戏内保留</span><span class="v v2-muted">最近几局留在游戏里（1～${cap}）</span>
          <input id="v2gKeep" class="v2-num" type="number" min="1" max="${cap}" value="${keep}"></div>
        <div class="v2-row"><span class="k">立即整理</span><span class="v v2-muted">现在就按上面的保留局数归档一次</span>
          <button class="v2-btn line" data-v2g="maintainNow">整理</button></div>
        <div class="v2-row"><span class="k">游戏热更缓存</span><span class="v v2-muted">清理 C 盘旧版本资源残留，或按需整体迁移到其他盘</span>
          <button class="v2-btn ghost" data-v2g="goStorageTab">前往存储与清理</button></div>
      </div>`;
    else if (tab === 'logs') {
      const enabledSet = enabledLevelsSet();
      const catLevels = LS().loggingCategoryLevels || {};
      const modules = Array.isArray(LS().loggingModules) && LS().loggingModules.length ? LS().loggingModules : DEFAULT_MODULES;
      const retentionDays = Number(LS().loggingRetentionDays || 7);
      const maxFileMb = Number(LS().loggingMaxFileMb || 10);
      const curFile = LS().currentLogFile || '';
      const modCount = Object.keys(catLevels).length;
      main = `
      <div class="v2-card"><div class="v2-card-title"><span>日志配置 <span class="v2-muted" style="font-weight:400">MEL + Serilog</span></span></div>
        <div class="v2-notice" style="margin:12px 18px 4px">${I().info}<span>这里是 <b>AstralParty.Toys</b> 自身的日志目录，不是游戏 / 模组日志目录；每次启动生成一个独立日志文件，立即热生效。</span></div>
        <div class="v2-row"><span class="k">日志文件夹</span>
          <span class="v v2-muted" style="font-family:var(--v2-mono);font-size:12px;white-space:normal">${esc(LS().logsRoot || '数据文件夹\\logs')}</span>
          <button class="v2-btn ghost" data-v2g="openLogs">打开</button></div>
        ${curFile ? `<div class="v2-row"><span class="k">本次日志文件</span>
          <span class="v v2-muted" style="font-family:var(--v2-mono);font-size:12px;white-space:normal">${esc(curFile)}</span></div>` : ''}
        <div class="v2-row" style="align-items:flex-start"><span class="k" style="padding-top:4px">记录级别</span>
          <div class="v" style="flex:1">
            <div class="v2-log-levels">
              ${ALL_LOG_LEVELS.map(([k, en, zh]) => {
                const on = enabledSet.has(k);
                return `<label class="v2-log-chip ${on ? 'on' : ''}"><input type="checkbox" data-v2g-log-level="${k}" ${on ? 'checked' : ''}><span>${en} · ${zh}</span></label>`;
              }).join('')}
            </div>
            <div class="v2-log-presets">
              <button class="v2-btn ghost" data-v2g="logPreset" data-level="trace">全部记录</button>
              <button class="v2-btn ghost" data-v2g="logPreset" data-level="debug">Debug 及以上</button>
              <button class="v2-btn ghost" data-v2g="logPreset" data-level="info">默认（Info 及以上）</button>
              <button class="v2-btn ghost" data-v2g="logPreset" data-level="warn">仅警告与错误</button>
              <button class="v2-btn ghost" data-v2g="logPreset" data-level="none">全部关闭</button>
            </div>
          </div>
          <select id="v2gLogLevel" class="v2-select" title="快速预设">${[['trace', 'Trace+'], ['debug', 'Debug+'], ['info', 'Info+'], ['warn', 'Warn+'], ['error', 'Error+'], ['critical', 'Critical'], ['none', '关闭']].map(([v, l]) => `<option value="${v}" ${(LS().loggingLevel || 'info') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        </div>
        <div class="v2-row"><span class="k">保留天数</span><span class="v v2-muted">自动清理超过该天数的历史日志文件（1～365 天）</span>
          <input id="v2gLogRetention" class="v2-num" type="number" min="1" max="365" value="${retentionDays}"></div>
        <div class="v2-row"><span class="k">单卷上限</span><span class="v v2-muted">单次启动日志超过该大小时自动分卷（1～256 MB）</span>
          <input id="v2gLogMaxMb" class="v2-num" type="number" min="1" max="256" value="${maxFileMb}"></div>
        <details class="v2-log-modules" ${G.logModulesOpen ? 'open' : ''}>
          <summary id="v2gLogModulesSummary">按功能模块独立覆盖级别${modCount ? `（已覆盖 ${modCount} 项）` : '（可选，默认跟随上面勾选）'}</summary>
          <div class="v2-log-module-grid">
            ${modules.map(m => {
              const cur = String(catLevels[m.key] || 'inherit').toLowerCase();
              return `<div class="v2-log-module-item"><span>${esc(m.label)}</span>
                <select class="v2-select" data-v2g-log-mod="${esc(m.key)}">
                  ${[['inherit', '跟随全局'], ['trace', 'Trace+'], ['debug', 'Debug+'], ['info', 'Info+'], ['warn', 'Warn+'], ['error', 'Error+'], ['critical', 'Critical'], ['none', '关闭']].map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`).join('')}
                </select></div>`;
            }).join('')}
          </div>
        </details>
      </div>
      <div class="v2-card">
        <div class="v2-card-title"><span>运行日志 <span class="v2-muted" style="font-weight:400">本次运行</span></span>
          <span><span class="v2-badge" id="v2gLogCount" ${G.logs.length ? '' : 'hidden'}>${G.logs.length}</span>
          <button class="v2-btn ghost" data-v2g="copyLogs" ${G.logs.length ? '' : 'disabled'}>${I().copy}复制</button>
          <button class="v2-btn ghost" data-v2g="clearLogs" ${G.logs.length ? '' : 'disabled'}>清空</button>
          <button class="v2-btn ghost" data-v2g="openLogs">${I().folder}打开日志文件夹</button></span></div>
        <div class="v2-log-filterbar">
          <select id="v2gLogViewFilter" class="v2-select">
            <option value="all" ${(G.logViewFilter || 'all') === 'all' ? 'selected' : ''}>显示全部已记录</option>
            <option value="warn+" ${G.logViewFilter === 'warn+' ? 'selected' : ''}>仅 Warn 及以上</option>
            <option value="error+" ${G.logViewFilter === 'error+' ? 'selected' : ''}>仅 Error / Critical</option>
          </select>
          <input id="v2gLogSearch" class="v2-select" style="flex:1;min-width:180px" placeholder="按来源或内容过滤…" value="${esc(G.logViewQuery || '')}">
        </div>
        <div class="v2-livelog" id="v2gLogBody" role="log" aria-live="polite">${logBodyHtml()}</div>
      </div>`;
    }
    else if (tab === 'net') main = `
      <div class="v2-card"><div class="v2-card-title"><span>网络</span></div>
        <div class="v2-row"><span class="k">下载镜像</span><span class="v v2-muted" style="white-space:normal">从 GitHub 下载加载器时走哪条线路。镜像是第三方服务器，能直连 GitHub 就选直连</span>
          <select id="v2gMirror" class="v2-select">${MIRRORS.map(([k, l]) => `<option value="${k}" ${mirror === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        ${mirror === 'custom' ? `<div class="v2-row"><span class="k">镜像地址</span><span class="v v2-muted">留空就是直连</span>
          <input id="v2gMirrorUrl" class="v2-select" style="min-width:260px" placeholder="https://example.com/" value="${esc(LS().customGitHubMirrorUrl || '')}"></div>` : ''}
        <div class="v2-row"><span class="k">市场地址</span><span class="v v2-muted" style="white-space:normal">模组市场（Forge）的 API 根地址。留空或格式不正确会回退到默认值</span>
          <input id="v2gWorkshopUrl" class="v2-select" style="min-width:260px" placeholder="${esc(LS().defaultWorkshopUrl || 'https://forge.hiynet.com')}" value="${esc(LS().workshopUrl || '')}"></div>
        <div class="v2-row"><span class="k">市场下载线程</span><span class="v v2-muted" style="white-space:normal">多线程分段并发下载并支持断点续传，推荐保持 8～16 线程提升大包速度</span>
          <select id="v2gWorkshopThreads" class="v2-select">${[1, 4, 8, 12, 16].map(n => `<option value="${n}" ${(Number(LS().workshopDownloadThreads || 8) === n) ? 'selected' : ''}>${n === 1 ? '1 线程（单连接）' : `${n} 线程${n === 8 ? '（推荐）' : ''}`}</option>`).join('')}</select></div>
      </div>`;
    else if (tab === 'update') main = `
      <div class="v2-card"><div class="v2-card-title"><span>软件更新</span></div>
        ${updateSteps()}
        <div class="v2-row"><span class="k">自动检查更新</span><span class="v v2-muted">每次打开时在后台检查</span>
          <label class="v2-switch"><input type="checkbox" id="v2gAutoCheck" ${LS().autoCheckUpdates !== false ? 'checked' : ''}><span></span></label></div>
        <div class="v2-row"><span class="k">自动下载更新</span><span class="v v2-muted">发现新版本时在后台下载</span>
          <label class="v2-switch"><input type="checkbox" id="v2gAutoDownload" ${LS().autoDownloadUpdates ? 'checked' : ''}><span></span></label></div>
        <div class="v2-row"><span class="k">自动安装更新</span><span class="v v2-muted">下载完成后自动安装</span>
          <label class="v2-switch"><input type="checkbox" id="v2gAutoInstall" ${LS().autoInstallUpdates ? 'checked' : ''}><span></span></label></div>
        <div class="v2-row"><span class="k">自动弹出更新日志</span><span class="v v2-muted">发现新版本、更新完成或首次安装时弹出完整更新日志</span>
          <label class="v2-switch"><input type="checkbox" id="v2gAutoChangelogPopup" ${LS().autoChangelogPopup !== false ? 'checked' : ''}><span></span></label></div>
        <div class="v2-row"><span class="k">更新日志</span><span class="v v2-muted">查看工具箱与加载器的完整新增与修复记录</span>
          <button class="v2-btn ghost" data-v2g="changelog">更新日志</button></div>
      </div>`;
    else if (tab === 'about') main = `
      <div class="v2-card"><div class="v2-card-title"><span>关于</span></div>
        <div class="v2-row"><span class="k">版本</span>
          <span class="v">${info?.version ? `v${esc(info.version)}${info.isLocalBuild ? ' <span class="v2-tag">本地构建</span>' : ''}` : '<span class="v2-muted">读取中…</span>'}
            ${info?.commitFull ? `<span class="v2-tag" title="${esc(info.commitFull)}">${esc(String(info.commitFull).slice(0, 7))}</span>` : ''}</span>
          <button class="v2-btn ghost" data-v2g="versionDetail">详细信息</button>
          <button class="v2-btn ghost" data-v2g="changelog">更新日志</button></div>
        <div class="v2-row"><span class="k">运行环境</span><span class="v v2-muted">${esc([info?.runtime, info?.architecture].filter(Boolean).join(' · ') || '—')}</span></div>
        <div class="v2-row"><span class="k">内置加载器</span><span class="v v2-muted">${esc(info?.embeddedLoaderVersion ? 'CesiumLoader v' + String(info.embeddedLoaderVersion).replace(/^v/i, '') : '没有内嵌发布包')}</span></div>
        <div class="v2-row"><span class="k">已安装加载器</span><span class="v" style="white-space:normal">${esc(installedLoader(info))}</span></div>
        <div class="v2-row"><span class="k">加载器 SDK</span><span class="v v2-muted">${esc(installedSdk(info))}</span></div>
        <div class="v2-row"><span class="k">游戏目录</span><span class="v v2-muted" style="white-space:normal;font-family:var(--v2-mono);font-size:12px" title="${esc(info?.gameDirectory || '')}">${esc(info?.gameDirectory || (info?.loaderStatusKnown ? '未设置' : '读取中…'))}</span></div>
        <div class="v2-row"><span class="k">已装模组</span><span class="v v2-muted">${info?.loaderStatusKnown ? `${info.installedModCount || 0} 个` : '—'}</span></div>
        <div class="v2-row"><span class="k">游戏进程</span><span class="v v2-muted">${info?.loaderStatusKnown ? (info.gameRunning ? '运行中' : '未运行') : '—'}</span></div>
        <div class="v2-row"><span class="k">项目主页</span><span class="v" style="white-space:normal;font-family:var(--v2-mono);font-size:13px">${esc(REPO_URL)}</span>
          <button class="v2-btn ghost" data-v2g="copyUrl" data-url="${esc(REPO_URL)}">${I().copy}复制</button></div>
      </div>
      <div class="v2-card" style="margin-top:14px"><div class="v2-card-title"><span>反馈</span></div>
        <p class="v2-muted" style="margin:0;padding:0 18px 12px;line-height:1.6">${esc(window.i18n?.t('settings.feedback_thanks') || '感谢您的反馈、建议与意见～')}</p>
        <div class="v2-row"><span class="k">QQ 群</span><span class="v" style="white-space:normal"><a target="_blank" href="${QQ_JOIN_URL}"><img border="0" src="//pub.idqqimg.com/wpa/images/group.png" alt="Astral Party Toys" title="Astral Party Toys"></a></span>
          <a class="v2-btn line" target="_blank" href="${QQ_JOIN_URL}">加入 QQ 群</a></div>
        <div class="v2-row"><span class="k">Discord</span><span class="v" style="white-space:normal;font-family:var(--v2-mono);font-size:13px">${DISCORD_URL}</span>
          <a class="v2-btn line" target="_blank" href="${DISCORD_URL}">打开 Discord</a></div>
      </div>`;
    else main = `
      <div class="v2-card"><div class="v2-card-title"><span>卸载</span></div>
        <div class="v2-row"><span class="k">卸载本程序</span><span class="v v2-muted" style="white-space:normal">删除这个程序。游戏里的加载器和模组、设置要不要一起删，下一步再选</span>
          <button class="v2-btn danger" data-v2g="uninstall">${I().trash}卸载…</button></div>
      </div>`;
    return `<div class="v2-page">
      <div class="v2-head"><h1>设置</h1></div>
      <div class="v2-settings-layout">
        <nav class="v2-settings-side" role="tablist" aria-orientation="vertical">${side}</nav>
        <div class="v2-settings-main" role="tabpanel">${main}</div>
      </div>
    </div>`;
  }

  /* ---------- 卸载本程序 ----------
     默认只删程序：加载器里有用户的皮肤和配置，删了找不回，必须自己勾。 */
  function uninstallLocked(html, cls) {
    const m = U().openModal(html, cls);
    U().setModalCancel(() => {});   // 正在卸载时不能用 Esc 或点背景关掉
    return m;
  }

  function openUninstall(info) {
    if (info.blockedReason) {
      U().openModal(`<div class="v2-modal-head"><b>现在不能卸载</b><button class="v2-icon-btn" data-v2modal="close">${I().x}</button></div>
        <div style="padding:16px 18px">${esc(info.blockedReason)}</div>
        <div class="v2-modal-foot"><span class="v2-top-spacer"></span><button class="v2-btn ghost" data-v2modal="close">知道了</button></div>`, 'narrow');
      return;
    }
    const games = (info.games || []).filter(g => g.hasLoader);
    const managed = games.filter(g => g.managed), foreign = games.filter(g => !g.managed);
    U().modalActions.v2gUninstallGo = () => {
      const gameIds = [...document.querySelectorAll('[data-v2g-un-game]:checked')].map(c => c.dataset.v2gUnGame);
      const removeSettings = !!$('v2gUnSettings')?.checked;
      uninstallLocked(`<div style="padding:22px 18px"><b>正在卸载…</b><p class="v2-muted" style="margin:6px 0 0">请不要关闭程序。</p></div>`, 'narrow');
      post({ type: 'appUninstall', gameIds, removeSettings });
    };
    const m = U().openModal(`
      <div class="v2-confirm"><div class="v2-confirm-icon">${I().trash}</div>
        <div><b class="v2-confirm-title">卸载 AstralParty.Toys？</b>
          <ul class="v2-confirm-lines">
            <li>会删除程序 <span class="v2-un-path">${esc(info.exePath || '')}</span> 和它运行时解压的临时文件，无法撤销</li>
            <li><b>回放不会删除</b>，在 <span class="v2-un-path">${esc(info.libraryRoot || '')}</span>，游戏本体也不会动</li></ul></div></div>
      <div class="v2-un-opts">
        ${info.gameRunning && managed.length ? `<div class="v2-notice">${I().info}<span>游戏正在运行，要移除加载器请先退出游戏</span></div>` : ''}
        ${managed.length ? `<b class="v2-un-title">游戏里的加载器和模组</b>
          <p class="v2-muted">不勾选的目录，游戏下次启动<b>仍会加载模组</b>。勾选后连同里面的皮肤、配置和日志一起删除，无法撤销。</p>
          ${managed.map(g => `<label class="v2-un-opt"><input type="checkbox" data-v2g-un-game="${esc(g.id)}" ${info.gameRunning ? 'disabled' : ''}>
            <span><span class="v2-tag">${esc(g.editionLabel || '')}</span> ${g.version ? `v${esc(g.version)}` : ''}<br><span class="v2-un-path">${esc(g.directory)}</span></span></label>`).join('')}` : ''}
        ${foreign.map(g => `<p class="v2-muted"><span class="v2-tag">${esc(g.editionLabel || '')}</span> 目录里的 version.dll 不是本工具装的，不会动：<span class="v2-un-path">${esc(g.directory)}</span></p>`).join('')}
        <b class="v2-un-title">设置和缓存</b>
        <label class="v2-un-opt"><input type="checkbox" id="v2gUnSettings">
          <span>一起删除<br><span class="v2-muted">游戏目录列表、回放库设置、下载的工具和网页缓存</span></span></label>
      </div>
      <div class="v2-modal-foot"><span class="v2-top-spacer"></span>
        <button class="v2-btn ghost" data-v2modal="close" id="v2ConfirmNo">取消</button>
        <button class="v2-btn danger-fill" data-v2modal="v2gUninstallGo">${I().trash}卸载</button></div>`, 'narrow');
    U().armDanger(m);
    $('v2ConfirmNo')?.focus();
  }

  function showUninstallResult(r) {
    const removed = (r.removedLoaders || []).map(d => `<li>已移除加载器：<span class="v2-un-path">${esc(d)}</span></li>`).join('');
    if (r.ok) {
      uninstallLocked(`<div style="padding:22px 18px"><b>卸载完成，程序马上关闭</b>
        <ul class="v2-confirm-lines">${removed}<li>关闭后几秒内会删除程序文件。如果它还在，直接手动删除就行：<span class="v2-un-path">${esc(r.exePath || '')}</span></li></ul></div>`, 'narrow');
      return;
    }
    U().openModal(`<div class="v2-modal-head"><b>卸载没有完成</b><button class="v2-icon-btn" data-v2modal="close">${I().x}</button></div>
      <div style="padding:16px 18px">${esc(r.message || '')}${removed ? `<ul class="v2-confirm-lines">${removed}</ul>` : ''}</div>
      <div class="v2-modal-foot"><span class="v2-top-spacer"></span><button class="v2-btn ghost" data-v2modal="close">知道了</button></div>`, 'narrow');
  }

  function openMigrationProgressModal(title) {
    U().modalActions.v2gMigCancel = () => {
      const btn = $('v2gMigCancel');
      if (btn) { btn.disabled = true; btn.textContent = '正在取消…'; }
      post({ type: 'gameDataMigrationCancel' });
    };
    U().openModal(`
      <div class="v2-modal-head"><b>${esc(title)}</b></div>
      <div style="padding:18px">
        <div class="v2-modp" style="padding:0">
          <div class="v2-modp-head">
            <span class="msg" id="v2gMigStage">正在准备…</span>
            <span class="pct" id="v2gMigPct">0%</span>
          </div>
          <div class="v2-modp-bar"><i id="v2gMigBar" style="width:0%"></i></div>
        </div>
        <p class="v2-muted" id="v2gMigDetail" style="margin:10px 0 0;font-size:12px">请不要关闭程序或启动游戏…</p>
      </div>
      <div class="v2-modal-foot"><span class="v2-top-spacer"></span>
        <button class="v2-btn ghost" id="v2gMigCancel" data-v2modal="v2gMigCancel">取消</button></div>`, 'narrow');
    U().setModalCancel(() => {});
  }

  function updateMigrationProgressModal(p) {
    if (!p) return;
    const pct = Math.max(0, Math.min(100, Number(p.percent) || 0));
    const stageEl = $('v2gMigStage');
    const pctEl = $('v2gMigPct');
    const barEl = $('v2gMigBar');
    const detailEl = $('v2gMigDetail');
    const cancelEl = $('v2gMigCancel');
    if (stageEl) stageEl.textContent = p.message || '处理中…';
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (barEl) barEl.style.width = `${pct}%`;
    if (detailEl && (p.totalBytes > 0 || p.totalFiles > 0)) {
      detailEl.textContent = `${fmtBytes(p.copiedBytes || 0)} / ${fmtBytes(p.totalBytes || 0)} · ${p.copiedFiles || 0}/${p.totalFiles || 0} 个文件`;
    }
    if (cancelEl) {
      const nonCancellable = ['switching', 'cleaning', 'rolling_back', 'done'].includes(String(p.stage || ''));
      if (nonCancellable) cancelEl.disabled = true;
    }
  }

  function openMigrationConfirm(preview) {
    if (!preview?.ok) {
      U().openModal(`<div class="v2-modal-head"><b>无法迁移到该位置</b><button class="v2-icon-btn" data-v2modal="close">${I().x}</button></div>
        <div style="padding:16px 18px;line-height:1.6">${esc(preview?.message || '目标目录校验未通过。')}</div>
        <div class="v2-modal-foot"><span class="v2-top-spacer"></span><button class="v2-btn ghost" data-v2modal="close">知道了</button></div>`, 'narrow');
      return;
    }
    const st = G.migration || {};
    const title = st.isMigrated ? '确认更换存放位置？' : '确认一键迁移游戏数据？';
    const currentPos = st.isMigrated ? st.targetPath : st.sourcePath;
    U().modalActions.v2gMigStart = () => {
      G.migrationBusy = true;
      openMigrationProgressModal(st.isMigrated ? '正在更换游戏数据位置…' : '正在迁移游戏数据…');
      post({ type: 'gameDataMigrationStart', targetFolder: preview.finalTarget });
    };
    U().openModal(`
      <div class="v2-modal-head"><b>${title}</b><button class="v2-icon-btn" data-v2modal="close">${I().x}</button></div>
      <div style="padding:16px 18px;font-size:13px;line-height:1.7">
        <p class="v2-muted" style="margin:0 0 10px">操作流程：完整复制 → SHA-256 校验 → 原位建立 NTFS 目录联接 → 清理旧数据。过程中可随时取消，失败会自动无损回滚。</p>
        <div><b>当前位置：</b><span style="font-family:var(--v2-mono);font-size:12px">${esc(currentPos || '')}</span></div>
        <div><b>目标位置：</b><span style="font-family:var(--v2-mono);font-size:12px">${esc(preview.finalTarget)}</span></div>
        <div><b>数据大小：</b>${esc(fmtBytes(st.totalBytes || 0))}（${st.fileCount || 0} 个文件）</div>
        <div><b>目标盘可用：</b>${esc(fmtBytes(preview.freeBytes || 0))}</div>
      </div>
      <div class="v2-modal-foot"><span class="v2-top-spacer"></span>
        <button class="v2-btn ghost" data-v2modal="close">取消</button>
        <button class="v2-btn primary" data-v2modal="v2gMigStart">开始迁移</button></div>`, 'narrow');
  }

  function openRestoreConfirm() {
    const st = G.migration || {};
    U().modalActions.v2gMigRestoreGo = () => {
      G.migrationBusy = true;
      openMigrationProgressModal('正在将游戏数据迁回 C 盘…');
      post({ type: 'gameDataMigrationRestore' });
    };
    U().openModal(`
      <div class="v2-modal-head"><b>确认迁回 C 盘原位置？</b><button class="v2-icon-btn" data-v2modal="close">${I().x}</button></div>
      <div style="padding:16px 18px;font-size:13px;line-height:1.7">
        <p class="v2-muted" style="margin:0 0 10px">会将目标盘数据复制并校验回 C 盘原位置，然后移除目录联接并清理目标盘旧数据。</p>
        <div><b>当前位置：</b><span style="font-family:var(--v2-mono);font-size:12px">${esc(st.targetPath || '')}</span></div>
        <div><b>迁回位置：</b><span style="font-family:var(--v2-mono);font-size:12px">${esc(st.sourcePath || '')}</span></div>
        <div><b>需要空间：</b>${esc(fmtBytes(st.totalBytes || 0))}（C 盘当前可用 ${esc(fmtBytes(st.localLowFreeBytes || 0))}）</div>
      </div>
      <div class="v2-modal-foot"><span class="v2-top-spacer"></span>
        <button class="v2-btn ghost" data-v2modal="close">取消</button>
        <button class="v2-btn primary" data-v2modal="v2gMigRestoreGo">开始迁回</button></div>`, 'narrow');
  }

  function openCleanupConfirm() {
    const sel = selectedCleanupItems();
    if (!sel.length) return;
    const totalBytes = sel.reduce((sum, it) => sum + (Number(it.bytes) || 0), 0);
    const totalFiles = sel.reduce((sum, it) => sum + (Number(it.fileCount) || 0), 0);
    const recycle = !!G.cleanupRecycle;
    U().modalActions.v2gCleanupGo = () => {
      G.migrationBusy = true;
      U().openModal(`
        <div class="v2-modal-head"><b>正在清理旧缓存…</b></div>
        <div style="padding:18px;font-size:13px;line-height:1.6">
          <p style="margin:0">正在${recycle ? '移入回收站' : '删除'}选中的 ${sel.length} 项旧版本缓存（共 ${totalFiles} 个文件），请不要关闭程序或启动游戏…</p>
        </div>`, 'narrow');
      U().setModalCancel(() => {});
      post({ type: 'gameDataCleanupRun', itemIds: sel.map(i => i.id), toRecycleBin: recycle });
    };
    U().openModal(`
      <div class="v2-modal-head"><b>确认清理旧版本缓存？</b><button class="v2-icon-btn" data-v2modal="close">${I().x}</button></div>
      <div style="padding:16px 18px;font-size:13px;line-height:1.7">
        <p class="v2-muted" style="margin:0 0 10px">本次将${recycle ? '移入回收站' : '永久删除'}以下旧版残留，<b>不会影响</b>当前版本资源、存档、BnSdk、回放与多开档案：</p>
        <ul class="v2-confirm-lines" style="margin-top:0">
          ${sel.map(it => `<li><b>${esc(it.title)}</b>（${esc(fmtBytes(it.bytes))} · ${it.fileCount || 0} 个文件）</li>`).join('')}
        </ul>
        <div style="margin-top:10px"><b>预计释放：</b>${esc(fmtBytes(totalBytes))}</div>
      </div>
      <div class="v2-modal-foot"><span class="v2-top-spacer"></span>
        <button class="v2-btn ghost" data-v2modal="close">取消</button>
        <button class="v2-btn primary" data-v2modal="v2gCleanupGo">${I().trash}立即清理</button></div>`, 'narrow');
  }

  function onGameDataMigration(type, payload) {
    if (type === 'gameDataCleanupStatus') {
      G.cleanup = payload || null;
      G.cleanupLoading = false;
      if (payload?.items) {
        const nextSel = {};
        payload.items.forEach(it => {
          if (!it.safeToClean) return;
          nextSel[it.id] = G.cleanupSelected[it.id] !== undefined ? !!G.cleanupSelected[it.id] : !!it.defaultSelected;
        });
        G.cleanupSelected = nextSel;
      }
      render();
      return;
    }
    if (type === 'gameDataCleanupDone') {
      G.migrationBusy = false;
      if (payload?.status) G.cleanup = payload.status;
      else post({ type: 'gameDataCleanupStatus' });
      render();
      const ok = !!payload?.ok;
      const warn = payload?.warning ? `<div class="v2-notice" style="margin-top:12px">${I().info}<span>${esc(payload.warning)}</span></div>` : '';
      U().openModal(`
        <div class="v2-modal-head"><b>${ok ? '清理完成' : '清理未完成'}</b><button class="v2-icon-btn" data-v2modal="close">${I().x}</button></div>
        <div style="padding:16px 18px;font-size:13px;line-height:1.6">${esc(payload?.message || '')}${warn}</div>
        <div class="v2-modal-foot"><span class="v2-top-spacer"></span><button class="v2-btn primary" data-v2modal="close">知道了</button></div>`, 'narrow');
      return;
    }
    if (type === 'gameDataMigrationStatus') {
      G.migration = payload || null;
      G.migrationLoading = false;
      render();
      return;
    }
    if (type === 'gameDataMigrationPicked') {
      openMigrationConfirm(payload);
      return;
    }
    if (type === 'gameDataMigrationProgress') {
      updateMigrationProgressModal(payload);
      return;
    }
    if (type === 'gameDataMigrationDone') {
      G.migrationBusy = false;
      if (payload?.status) G.migration = payload.status;
      else requestMigrationStatus();
      render();
      const ok = !!payload?.ok;
      const warn = payload?.warning ? `<div class="v2-notice" style="margin-top:12px">${I().info}<span>${esc(payload.warning)}</span></div>` : '';
      U().openModal(`
        <div class="v2-modal-head"><b>${ok ? '操作完成' : '操作未完成'}</b><button class="v2-icon-btn" data-v2modal="close">${I().x}</button></div>
        <div style="padding:16px 18px;font-size:13px;line-height:1.6">${esc(payload?.message || '')}${warn}</div>
        <div class="v2-modal-foot"><span class="v2-top-spacer"></span><button class="v2-btn primary" data-v2modal="close">知道了</button></div>`, 'narrow');
    }
  }

  function render() {
    const root = $('v2Settings'); if (!root) return;
    root.innerHTML = html();
    window.Motion?.content(root, G.tab, '.v2-settings-main');
    if (G.tab === 'storage' && !G.migration && !G.migrationLoading) requestMigrationStatus();
    if (G.tab === 'logs') {
      // 本次运行的历史只问一次；之后再进日志页直接用已经攒下来的记录
      if (!G.logsAsked) { G.logsAsked = true; post({ type: 'toysLogsRequest' }); }
      const body = $('v2gLogBody');
      if (body) body.scrollTop = body.scrollHeight;
    }
  }

  function editProfile(g) {
    U().modalActions.v2gEditOk = () => {
      const label = ($('v2gLabel')?.value || '').trim();
      if (!label) { $('v2gEditErr').textContent = '请填写名称'; return; }
      U().closeModal();
      post({ type: 'gameProfileUpdate', id: g.id, label, edition: $('v2gEdition').value });
    };
    U().openModal(`
      <div class="v2-modal-head"><b>修改游戏目录</b><button class="v2-icon-btn" data-v2modal="close">${I().x}</button></div>
      <div style="padding:16px 18px">
        <p class="v2-muted" style="margin:0 0 12px;font-family:var(--v2-mono);font-size:12px">${esc(g.directory)}</p>
        <div class="v2-field"><label for="v2gLabel">名称</label><small>只用来区分多个游戏目录</small><input id="v2gLabel" value="${esc(g.label || '')}"></div>
        <div class="v2-field"><label for="v2gEdition">区服</label><small>决定按 ID 下载回放时默认用哪个服务器</small>
          <select id="v2gEdition" class="v2-select" style="width:100%">${EDITIONS.map(([v, l]) => `<option value="${v}" ${g.edition === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <p class="v2-err" id="v2gEditErr"></p></div>
      <div class="v2-modal-foot"><span class="v2-top-spacer"></span><button class="v2-btn ghost" data-v2modal="close">取消</button>
        <button class="v2-btn primary" data-v2modal="v2gEditOk">保存</button></div>`, 'narrow');
    $('v2gLabel')?.focus();
  }

  const actions = {
    scanQuick: () => { G.scan = { mode: 'quick', running: true, message: '正在查找…', candidates: [] }; post({ type: 'gameScanQuick' }); render(); },
    scanDeep: () => { const d = $('v2gDrive')?.value; if (!d) return; G.scan = { mode: 'deep', running: true, message: `正在扫描 ${d}`, candidates: [] }; post({ type: 'gameScanDeep', drive: d }); render(); },
    scanCancel: () => post({ type: 'gameScanCancel' }),
    scanClose: () => { G.scan = null; render(); },
    browse: () => post({ type: 'gameProfileBrowse' }),
    migRefresh: () => { requestMigrationStatus(); render(); },
    migGoGame: () => { G.tab = 'game'; render(); },
    goStorageTab: () => { G.tab = 'storage'; requestMigrationStatus(); render(); },
    migBrowse: () => post({ type: 'gameDataMigrationBrowse' }),
    migOpenSource: () => post({ type: 'gameDataMigrationOpenSource' }),
    migOpenTarget: () => post({ type: 'gameDataMigrationOpenTarget' }),
    migRestoreConfirm: () => openRestoreConfirm(),
    cleanupConfirm: () => openCleanupConfirm(),
    cleanupOpenGameBundles: () => post({ type: 'gameDataOpenGameBundles' }),
    libBrowse: () => post({ type: 'libraryBrowseRoot' }),
    libOpen: () => post({ type: 'libraryOpenFolder' }),
    libDataOpen: () => post({ type: 'openDataRoot' }),
    openLogs: () => post({ type: 'openLogsFolder' }),
    logPreset: el => {
      const lv = el.dataset.level || 'info';
      post({ type: 'setLoggingLevel', level: lv });
    },
    copyLogs: () => {
      const text = filteredLogs().map(p => `${p.time || ''} [${String(p.level || 'info').toUpperCase()}] [${p.area || 'app'}] ${p.message || ''}`).join('\n');
      Promise.resolve(navigator.clipboard?.writeText(text)).then(() => toast('已复制当前日志'), () => toast('复制失败'));
    },
    clearLogs: () => {
      G.logs.length = 0;
      const body = $('v2gLogBody');
      if (body) body.innerHTML = LOG_EMPTY;
      updateLogBadge();
    },
    maintainNow: () => post({ type: 'libraryMaintain' }),
    checkUpdate: () => post({ type: 'checkAppUpdate' }),
    updateDownload: () => post({ type: 'startAppUpdateDownload' }),
    updateCancel: () => post({ type: 'cancelAppUpdateDownload' }),
    updateApply: () => post({ type: 'applyAppUpdate' }),
    updateSwitch: el => post({ type: 'setAppUpdateSwitchToInstaller', enabled: el.dataset.on === '1' }),
    versionDetail: () => window.VersionModule?.showDetails(),
    changelog: () => window.VersionModule?.requestChangelog('app'),
    uninstall: () => post({ type: 'appUninstallInfo' }),
    sidebarShowAll: () => { window.V2Sidebar?.showAll?.(); render(); toast('已显示全部侧边栏入口'); },
    sidebarReset: () => { window.V2Sidebar?.resetDefault?.(); render(); toast('已恢复默认侧边栏设置'); },
    switchToLocal: () => {
      if (window.TargetGuard?.switchToLocal) window.TargetGuard.switchToLocal();
      else post({ type: 'targetSetActive', id: 'local:' });
    },
    goDevicesPage: () => window.showPage?.('devices'),
    copyUrl: el => Promise.resolve(navigator.clipboard?.writeText(el.dataset.url)).then(() => toast('已复制地址'), () => toast('复制失败：' + el.dataset.url)),
  };

  document.addEventListener('click', ev => {
    const t = ev.target;
    if (!t.closest?.('#v2Settings')) return;
    let el;
    if ((el = t.closest('[data-v2g-tab]'))) {
      G.tab = el.dataset.v2gTab;
      if (G.tab === 'storage') requestMigrationStatus();
      render();
      return;
    }
    if ((el = t.closest('[data-v2g-mig-target]'))) {
      if (!el.disabled) post({ type: 'gameDataMigrationPreview', targetFolder: el.dataset.v2gMigTarget });
      return;
    }
    if ((el = t.closest('#v2gLogModulesSummary'))) {
      G.logModulesOpen = !el.closest('details')?.open;
      return;
    }
    if ((el = t.closest('[data-v2g]'))) { if (!el.disabled) actions[el.dataset.v2g]?.(el); return; }
    if ((el = t.closest('[data-v2g-active]'))) return post({ type: 'targetSetActive', id: `local:${el.dataset.v2gActive}` });
    if ((el = t.closest('[data-v2g-add]'))) {
      const c = G.scan?.candidates?.[Number(el.dataset.v2gAdd)];
      if (c) post({ type: 'gameProfileAddPath', directory: c.directory, activate: !profiles().some(p => p.active) });
      return;
    }
    if ((el = t.closest('[data-v2g-menu]'))) {
      const g = profiles().find(p => p.id === el.dataset.v2gMenu); if (!g) return;
      U().openMenu(el, [
        { label: '在资源管理器中打开', icon: I().folder, fn: () => post({ type: 'gameProfileOpen', id: g.id }) },
        { label: '修改名称和区服…', icon: I().sliders, fn: () => editProfile(g) },
        '-',
        { label: '从列表移除…', icon: I().trash, disabled: g.active, fn: () => U().confirmDelete({
          title: `从列表移除「[${esc(g.editionLabel || '')}] ${esc(g.label || '')}」？`, ok: '移除',
          lines: ['只是从本工具的列表里去掉，<b>不会删除游戏文件</b>', '以后可以用「添加」或「扫描」重新加回来'],
          onOk: () => post({ type: 'gameProfileRemove', id: g.id }) }) },
      ]);
    }
  });
  document.addEventListener('change', ev => {
    const t = ev.target;
    if (!t.closest?.('#v2Settings')) return;
    if (t.id === 'v2gLanguage') {
      setUiLanguage(t.value);
      render();
      return toast(`界面语言：${langLabel(t.value)}`);
    }
    if (t.id === 'v2gMotion') {
      document.body.classList.toggle('reduce-motion', !t.checked);
      try { localStorage.setItem('motionEnabled', String(t.checked)); } catch { /* 存不了也不影响本次 */ }
      const old = $('animToggle'); if (old) old.checked = t.checked;
      return toast(`界面动画已${t.checked ? '开启' : '关闭'}`);
    }
    if (t.id === 'v2gAuto') return saveLibrary({ autoMaintain: t.checked });
    if (t.id === 'v2gKeep') return saveLibrary({ keepInGame: t.value });
    if (t.id === 'v2gAutoCheck') return saveLibrary({ autoCheckUpdates: t.checked });
    if (t.id === 'v2gAutoDownload') return saveLibrary({ autoDownloadUpdates: t.checked });
    if (t.id === 'v2gAutoInstall') return saveLibrary({ autoInstallUpdates: t.checked });
    if (t.id === 'v2gAutoChangelogPopup') return saveLibrary({ autoChangelogPopup: t.checked });
    if (t.id === 'v2gMirror') return saveLibrary({ githubMirrorType: t.value });
    if (t.id === 'v2gMirrorUrl') return saveLibrary({ customGitHubMirrorUrl: t.value.trim() });
    if (t.id === 'v2gWorkshopUrl') return saveLibrary({ workshopUrl: t.value.trim() || null });
    if (t.id === 'v2gWorkshopThreads') return saveLibrary({ workshopDownloadThreads: parseInt(t.value, 10) || 8 });
    if (t.id === 'v2gActiveTarget' && t.value) return post({ type: 'targetSetActive', id: t.value });
    if (t.id === 'v2gLogLevel') return post({ type: 'setLoggingLevel', level: t.value });
    if (t.dataset?.v2gLogLevel) {
      const checked = Array.from(document.querySelectorAll('#v2Settings input[data-v2g-log-level]:checked'))
        .map(el => el.dataset.v2gLogLevel);
      return postLoggingSettings({ enabledLevels: checked });
    }
    if (t.dataset?.v2gLogMod) {
      G.logModulesOpen = true;
      const modKey = t.dataset.v2gLogMod;
      const nextCats = { ...(LS().loggingCategoryLevels || {}) };
      if (t.value === 'inherit') delete nextCats[modKey];
      else nextCats[modKey] = t.value;
      return postLoggingSettings({ categoryLevels: nextCats });
    }
    if (t.id === 'v2gLogRetention') return postLoggingSettings({ retentionDays: Math.max(1, Math.min(365, parseInt(t.value, 10) || 7)) });
    if (t.id === 'v2gLogMaxMb') return postLoggingSettings({ maxFileMb: Math.max(1, Math.min(256, parseInt(t.value, 10) || 10)) });
    if (t.id === 'v2gLogViewFilter') {
      G.logViewFilter = t.value;
      const body = $('v2gLogBody');
      if (body) { body.innerHTML = logBodyHtml(); body.scrollTop = body.scrollHeight; }
      return;
    }
    if (t.id === 'v2gCleanupRecycle') { G.cleanupRecycle = !!t.checked; return; }
    if (t.dataset?.v2gCleanupId) {
      G.cleanupSelected[t.dataset.v2gCleanupId] = !!t.checked;
      render();
      return;
    }
    if (t.dataset?.v2gSidebarPage) {
      const page = t.dataset.v2gSidebarPage;
      const inputId = t.id;
      window.V2Sidebar?.setVisible?.(page, !!t.checked);
      render();
      $(inputId)?.focus();
      return;
    }
  });

  document.addEventListener('input', ev => {
    const t = ev.target;
    if (t.id !== 'v2gLogSearch') return;
    G.logViewQuery = t.value || '';
    const body = $('v2gLogBody');
    if (body) { body.innerHTML = logBodyHtml(); body.scrollTop = body.scrollHeight; }
  });

  // 原版这些数据回来时重画
  document.addEventListener('DOMContentLoaded', () => {
    const gl = GL();
    if (gl) {
      ['renderProfiles'].forEach(n => { const o = gl[n]; if (typeof o === 'function') gl[n] = function (...a) { const r = o.apply(this, a); render(); return r; }; });
      const op = gl.renderScanProgress, or = gl.renderScanResult;
      if (op) gl.renderScanProgress = function (p) { const r = op.call(this, p);
        G.scan = { ...(G.scan || {}), mode: p?.mode || G.scan?.mode, running: !!p?.running, message: p?.message, current: p?.current, candidates: G.scan?.candidates || [] };
        render(); return r; };
      if (or) gl.renderScanResult = function (p) { const r = or.call(this, p); G.scan = { mode: p?.mode, running: false, candidates: p?.candidates || [] }; render(); return r; };
    }
    const sm = window.SettingsModule;
    if (sm?.applyLibrarySettings) { const o = sm.applyLibrarySettings; sm.applyLibrarySettings = function (...a) { const r = o.apply(this, a); render(); return r; }; }
    if (sm?.renderUpdateState) { const o = sm.renderUpdateState; sm.renderUpdateState = function (...a) { const r = o.apply(this, a); if (!U().isComposing?.()) render(); return r; }; }
    const vm = window.VersionModule;
    if (vm?.render) { const o = vm.render; vm.render = function (...a) { const r = o.apply(this, a); render(); return r; }; }
    // 加了游戏目录后，扫描结果里的「已添加」要跟着变
    window.chrome?.webview?.addEventListener('message', e => {
      if (e.data?.type === 'appUninstallInfo') return openUninstall(e.data.payload || {});
      if (e.data?.type === 'appUninstallResult') return showUninstallResult(e.data.payload || {});
      if (e.data?.type === 'targetChanged') { setTimeout(render); return; }
      if (e.data?.type === 'gameProfiles') {
        if (G.tab === 'storage' && !G.migrationBusy) requestMigrationStatus();
        if (G.scan?.candidates) {
          const dirs = new Set((e.data.payload?.profiles || []).map(p => String(p.directory).toLowerCase()));
          G.scan.candidates.forEach(c => { if (dirs.has(String(c.directory).toLowerCase())) c.alreadyAdded = true; });
          setTimeout(render);
        }
      }
    });
    enforceStartupLanguage();
    render();
  });

  function openTab(tab) {
    if (TABS.some(([k]) => k === tab)) { G.tab = tab; render(); }
  }

  // 宿主消息（dispatcher）用：实时日志 / 历史日志；render 供内部重画
  window.V2SettingsModule = { render, openTab, log, history, onGameDataMigration, get state() { return G; } };
})();
