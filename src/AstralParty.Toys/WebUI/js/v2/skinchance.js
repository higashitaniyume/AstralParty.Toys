// v2/skinchance.js — 自定义 → 战损立绘：SkinChanceMod（TenkinMori，市场安装）的皮肤/贴图设置页。
// 页面只管理模组目录里的 skins\<ItemID>_<皮肤名>\config.json 与贴图；模组本体从市场安装，不内置、不改包。
(function () {
  'use strict';

  const MOD_ID = 'SkinChanceMod';
  const K = {
    asked: false, loaded: false, data: null, detail: null, detailLoading: false, detailFolder: '',
    busy: false, busyMsg: '', q: '', hero: 'all', only: false,
    market: null, marketBusy: false, install: null,
  };

  const U = () => window.V2UI;
  const I = () => window.V2UI.ICON;
  const frame = action => window.V2Skins?.frameHead?.(action) ?? '';
  const isTab = () => window.CharacterSkinsModule?.tab === 'skinchance';
  const state = () => K.data;
  const skins = () => state()?.skins || [];

  const chip = stage => {
    if (!stage) return '';
    const cls = stage.isOriginal ? '' : stage.hasImage ? ' ok' : ' miss';
    const label = stage.isOriginal ? '原图' : stage.hasImage ? '已换' : '缺图';
    return `<span class="v2sc-chip${cls}" title="${esc(stage.fileName || '游戏原图')}">≤${stage.hpPercent}% ${label}</span>`;
  };

  function heroes() {
    const map = new Map();
    for (const skin of skins()) {
      if (!skin.heroId) continue;
      const name = skin.heroName || `角色 ${skin.heroId}`;
      if (!map.has(String(skin.heroId))) map.set(String(skin.heroId), name);
    }
    return [...map.entries()].sort((a, b) => Number(a[0]) - Number(b[0]));
  }

  function filtered() {
    const q = K.q.trim().toLowerCase();
    return skins().filter(skin => {
      if (K.hero !== 'all' && String(skin.heroId) !== K.hero) return false;
      if (K.only && !(skin.configured > 0)) return false;
      if (!q) return true;
      return [skin.name, skin.folder, skin.heroName, String(skin.itemId)]
        .some(value => String(value || '').toLowerCase().includes(q));
    });
  }

  function skeleton() {
    return `<div class="v2-skel-grid" aria-hidden="true">${Array.from({ length: 8 }, () =>
      '<div class="v2-skel-card"><div class="v2-skel v2-skel-thumb"></div><div class="v2-skel-body"><div class="v2-skel v2-skel-block" style="width:65%"></div><div class="v2-skel v2-skel-block" style="width:40%"></div></div></div>').join('')}</div>`;
  }

  function installProgress() {
    const p = K.install;
    if (!p) return '';
    const percent = Number.isFinite(p.percent) ? p.percent : null;
    const label = p.phase === 'download' ? '正在下载模组…'
      : p.phase === 'verify' ? '正在校验安装包…'
      : p.phase === 'install' ? '正在写入模组目录…' : '正在准备安装…';
    return `<div class="v2-card" style="padding:14px 18px">
      <div style="display:flex;align-items:center;gap:10px"><b style="font-weight:500">${label}</b>
        <span class="v2-muted">${percent == null ? '' : percent + '%'}</span></div>
      <div class="v2-bar" style="max-width:none;margin-top:8px"><div style="width:${percent == null ? 15 : percent}%"></div></div></div>`;
  }

  function installView() {
    const s = state();
    return frame('') + installProgress() + `
      <div class="v2-card" style="padding:18px">
        <h3 style="margin:0 0 6px">还没有安装战损立绘</h3>
        <p class="v2-muted" style="margin:0 0 12px">这个页面由 TenkinMori 的 <b>SkinChanceMod</b>（MIT）实现：按血量把局内左下角自己的立绘换成配置里的贴图。
          工具箱不内置这个模组，直接从市场安装；装好后由模组自己建好 140 张皮肤的文件夹。</p>
        <div class="v2-toolbar" style="margin:0">
          <button class="v2-btn primary" data-v2sc="install" ${K.install ? 'disabled' : ''}>${I().download}从市场安装</button>
          <button class="v2-btn line" data-v2sc="market">${I().ext}去市场看详情</button>
          <button class="v2-btn ghost" data-v2sc="refresh">重新检测</button>
        </div>
      </div>
      ${s?.gameRunning ? '<div class="v2-notice">' + I().info + '<span style="flex:1">游戏正在运行：装模组不影响，但要重启游戏才会加载。</span></div>' : ''}
      <ul class="v2-confirm-lines" style="margin:0 0 14px">
        <li>安装走市场链路：下载 → SHA-256 校验 → 包预检 → 写入 <span style="font-family:var(--v2-mono)">mods\\SkinChanceMod</span></li>
        <li>第一次进游戏后模组会建好皮肤文件夹；也可以在这个页面直接给某张皮肤导入贴图，文件夹会自动创建</li>
        <li>市场里显示的是「根据角色状态自动切换立绘」，作者 TenkinMori；版本更新也在市场里完成</li>
      </ul>`;
  }

  function notice(html, cls = '') {
    return `<div class="v2-notice ${cls}">${I().info}<span style="flex:1">${html}</span></div>`;
  }

  const busyNotice = () => K.busy ? notice(esc(K.busyMsg || '正在处理…')) : '';

  function summary() {
    const s = state();
    const latest = K.market?.latestVersion || '';
    const newer = latest && latest !== s.installedVersion;
    return `
      <div class="v2-card">
        <div class="v2-row"><span class="k">模组版本</span><span class="v">v${esc(s.installedVersion || '未知')}
          ${newer ? `<span class="v2-badge warn">市场有 v${esc(latest)}</span>` : ''}</span>
          <button class="v2-btn line" data-v2sc="check" ${K.marketBusy ? 'disabled' : ''}>${K.marketBusy ? '检查中…' : '检查更新'}</button></div>
        <div class="v2-row"><span class="k">状态</span><span class="v">${s.modEnabled ? '已启用（重启游戏后加载）' : '已停用（在 disabled_mods 里）'}</span>
          <button class="v2-btn line" data-v2sc="toggle">${s.modEnabled ? '停用' : '启用'}</button></div>
        <div class="v2-row"><span class="k">已配置皮肤</span><span class="v">${s.configuredCount} / ${s.skinCount} 张</span>
          <button class="v2-btn line" data-v2sc="open">打开皮肤目录</button></div>
      </div>
      ${K.market?.error ? notice('检查更新失败：' + esc(K.market.error)) : ''}
      <details class="v2-card"><summary><div class="t"><b>模组设置</b><small>游戏内热重载与 F12 编辑器</small></div>${I().down}</summary>
        <div class="v2-adv">
          <div class="v2-row"><span class="n">隐藏战斗视频</span><span class="d">立绘是视频时也允许接管（模组默认开启）</span>
            <label class="v2-switch"><input type="checkbox" id="v2scHide" ${s.root?.hideFightVideo ? 'checked' : ''}><span></span></label></div>
          <div class="v2-row"><span class="n">热重载间隔</span><span class="d">模组按文件时间戳检查配置的间隔（秒，1 ~ 60）</span>
            <input type="number" id="v2scReload" min="1" max="60" step="1" value="${Number(s.root?.reloadSeconds) || 2}" style="width:90px"></div>
          <div class="v2-row"><span class="n">局内编辑键</span><span class="d">进对局后按这个键拖动立绘；写 None 停用</span>
            <input type="text" id="v2scKey" value="${esc(s.root?.editKey || 'F12')}" style="width:110px" spellcheck="false"></div>
          <div class="v2-row"><span class="n">保存设置</span><span class="d">改完游戏里 2 秒内生效</span>
            <button class="v2-btn primary" data-v2sc="rootsave">保存设置</button></div>
        </div></details>`;
  }

  function listView() {
    const list = filtered();
    const options = heroes().map(([id, name]) => `<option value="${esc(id)}" ${K.hero === id ? 'selected' : ''}>${esc(name)}</option>`).join('');
    const rows = list.map(skin => `
      <button class="v2sc-row" data-v2sc-skin="${esc(skin.folder)}">
        <span class="v2sc-hero">${esc(skin.heroName || (skin.heroId ? '角色 ' + skin.heroId : '未知角色'))}</span>
        <span class="v2sc-name"><b>${esc(skin.name)}</b><small>${skin.itemId ? '#' + skin.itemId + ' · ' : ''}${esc(skin.folder)}${skin.folderExists ? '' : ' · 未创建'}</small></span>
        <span class="v2sc-chips">${[...skin.stages].sort((a, b) => b.hpPercent - a.hpPercent).map(chip).join('')}</span>
        <span class="v2sc-state">${skin.error ? '<span class="v2-badge warn">配置损坏</span>' : skin.configured > 0 ? `${skin.configured} 档已配置` : '<span class="v2-muted">未配置</span>'}</span>
      </button>`).join('');
    return frame(`<button class="v2-btn ghost" data-v2sc="refresh">刷新</button>`) + busyNotice() +
      (state()?.catalogError ? notice(esc(state().catalogError), 'danger') : '') + summary() + `
      <div class="v2-toolbar" style="flex-wrap:wrap;gap:10px">
        <select id="v2scHero" class="v2-select"><option value="all">全部角色</option>${options}</select>
        <label class="v2-search">${I().search}<input id="v2scQ" placeholder="搜索角色 / 皮肤 / 编号" value="${esc(K.q)}" spellcheck="false"></label>
        <label style="display:inline-flex;align-items:center;gap:8px;font-size:13px;color:var(--v2-text-soft)">
          <span class="v2-switch" style="display:inline-block"><input type="checkbox" id="v2scOnly" ${K.only ? 'checked' : ''}><span></span></span>只看已配置</label>
        <span class="v2-top-spacer"></span>
        <span class="v2-muted">显示 ${list.length} / ${skins().length} 张</span>
      </div>
      <div class="v2-card v2sc-list">${rows || '<div class="v2-empty">没有找到匹配的皮肤</div>'}</div>`;
  }

  function stageCard(stage) {
    const preview = stage.preview
      ? `<img src="${esc(stage.preview)}" alt="" loading="lazy">`
      : `<span class="v2sc-placeholder">${stage.isOriginal ? '游戏原图' : stage.hasImage ? '无法预览' : '缺图'}</span>`;
    return `<div class="v2sc-stage" data-v2sc-stage="${stage.index}">
      <div class="v2sc-stage-head"><b>血量 ≤ ${stage.hpPercent}%</b>
        <span class="v2-muted">${stage.isOriginal ? '使用游戏原图' : stage.hasImage ? `${stage.width}×${stage.height} · ${esc(stage.fileName)}` : '配置指向的图片不存在'}</span>
        <span class="v2-top-spacer"></span>
        <button class="v2-btn line" data-v2sc-pick="${stage.index}">${I().upload}选择图片…</button>
        <button class="v2-btn ghost" data-v2sc-reset="${stage.index}" ${stage.isOriginal ? 'disabled' : ''}>恢复原图</button></div>
      <div class="v2sc-stage-body">
        <div class="v2sc-thumb">${preview}</div>
        <div class="v2sc-fields">
          <label>血量上限 <input type="number" min="1" max="100" step="1" data-v2sc-hp="${stage.index}" value="${stage.hpPercent}"></label>
          <label>缩放 <input type="number" min="0.05" max="5" step="0.05" data-v2sc-scale="${stage.index}" value="${Number(stage.scale ?? 1)}"></label>
          <label>水平偏移 <input type="number" step="1" data-v2sc-ox="${stage.index}" value="${Number(stage.offsetX ?? 0)}"></label>
          <label>垂直偏移 <input type="number" step="1" data-v2sc-oy="${stage.index}" value="${Number(stage.offsetY ?? 0)}"></label>
          <button class="v2-btn primary" data-v2sc="save-stage-${stage.index}">保存这一档</button>
        </div>
      </div>
    </div>`;
  }

  function detailView() {
    const d = K.detail;
    const stages = [...d.stages].sort((a, b) => b.hpPercent - a.hpPercent);
    return `<div class="v2-head">
        <div class="v2-crumb"><button data-v2sc="back">战损立绘</button>${I().right}<span class="cur">${esc(d.name)}</span></div>
        <span class="v2-top-spacer"></span>
        <button class="v2-btn line" data-v2sc="open-skin">${I().folder}打开文件夹</button>
      </div>
      <p class="v2-muted" style="margin:-8px 0 14px">${esc(d.heroName || (d.heroId ? '角色 ' + d.heroId : '未知角色'))} · #${d.itemId}
        <span style="font-family:var(--v2-mono)">${esc(d.folder)}</span>${d.modified ? ' · 更新于 ' + esc(d.modified) : ''}</p>
      ${busyNotice()}
      ${d.error ? notice(esc(d.error), 'danger') : ''}
      ${stages.map(stageCard).join('')}
      <div class="v2-notice">${I().info}<span style="flex:1">图片会转成 PNG 放进这张皮肤的文件夹；游戏里 2 秒内热重载。游戏内按 F12 也能拖动立绘调缩放和偏移。</span></div>
      <details class="v2-card"><summary><div class="t"><b>高级：编辑 JSON</b><small>原样编辑这张皮肤的 config.json</small></div>${I().down}</summary>
        <div style="padding:12px 18px">
          <textarea id="v2scRaw" class="v2-log-input" rows="12" spellcheck="false" ${d.rawJson ? '' : 'disabled'}>${esc(d.rawJson)}</textarea>
          <div class="v2-toolbar" style="margin:10px 0 0"><span class="v2-muted">保存前会校验 stages、血量上限和 image；坏 JSON 不会落盘。</span>
            <span class="v2-top-spacer"></span><button class="v2-btn primary" data-v2sc="rawsave" ${d.rawJson ? '' : 'disabled'}>保存 JSON</button></div>
        </div></details>`;
  }

  function html() {
    if (!K.asked) {
      K.asked = true;
      post({ type: 'skinChanceGet' });
    }
    const s = state();
    if (K.detail) return detailView();
    if (K.detailLoading) return frame('') + skeleton();
    if (!s) return frame('') + skeleton();
    if (!s.gameDirectory) return frame('') + '<div class="v2-empty">还没有选择游戏目录</div>';
    if (!s.loaderInstalled) {
      return frame('') + notice('战损立绘靠加载器里的模组实现，要先到「模组」页安装 CesiumLoader') +
        '<div class="v2-toolbar"><button class="v2-btn primary" data-v2sc="mods">去模组页</button></div>';
    }
    if (!s.modInstalled) return installView();
    if (!s.compatible) {
      return frame('') + notice('当前安装的战损立绘版本太旧（需要 1.2.0 以上才支持每张皮肤一份配置）。请到市场更新后再用这个页面。') +
        '<div class="v2-toolbar"><button class="v2-btn primary" data-v2sc="market">去市场更新</button><button class="v2-btn ghost" data-v2sc="refresh">重新检测</button></div>';
    }
    return listView();
  }

  function toast(message) { window.toast?.(message); }

  function rerender() {
    if (isTab()) window.V2Skins?.render?.();
  }

  function renderState(payload) {
    K.loaded = true;
    K.data = payload || null;
    if (K.detail) {
      const current = skins().find(skin => skin.folder === K.detail.folder);
      if (!current) K.detail = null;
    }
    rerender();
  }

  function renderDetail(payload) {
    if (!payload) return;
    K.detail = payload;
    K.detailFolder = payload.folder || '';
    K.detailLoading = false;
    rerender();
  }

  function buyBusy(payload) {
    K.busy = !!payload?.busy;
    K.busyMsg = payload?.message || '';
    rerender();
  }

  function renderMarket(payload) {
    K.market = payload || null;
    K.marketBusy = false;
    rerender();
    if (!payload?.error) toast(`市场最新版本：v${payload?.latestVersion || '未知'}`);
  }

  function reset() {
    K.asked = false;
    K.loaded = false;
    K.data = null;
    K.detail = null;
    K.detailLoading = false;
    K.q = '';
    K.hero = 'all';
    K.only = false;
    K.market = null;
    K.install = null;
    K.busy = false;
    K.busyMsg = '';
  }

  function reload() {
    reset();
    post({ type: 'skinChanceGet' });
    rerender();
  }

  function currentDetail() { return K.detail; }

  function readNumber(selector) {
    const el = document.querySelector(selector);
    return el ? Number(el.value) : 0;
  }

  document.addEventListener('click', ev => {
    const root = ev.target.closest?.('#v2Skins');
    if (!root) return;

    const action = ev.target.closest?.('[data-v2sc]');
    if (action && !action.disabled) {
      const name = action.dataset.v2sc;
      const d = currentDetail();
      if (name === 'refresh') { post({ type: 'skinChanceGet' }); if (d) post({ type: 'skinChanceDetail', folder: d.folder }); return; }
      if (name === 'install') {
        K.install = { phase: 'prepare', percent: null };
        post({ type: 'workshopInstall', id: MOD_ID });
        rerender();
        return;
      }
      if (name === 'market') { window.WorkshopModule?.openExternalMod?.({ id: MOD_ID, refresh: true }); return; }
      if (name === 'mods') { window.showPage?.('mods'); return; }
      if (name === 'check') { K.marketBusy = true; post({ type: 'skinChanceCheckUpdate' }); rerender(); return; }
      if (name === 'toggle') { post({ type: 'skinChanceToggle', enabled: !(K.data?.modEnabled) }); return; }
      if (name === 'open') { post({ type: 'skinChanceOpenFolder', folder: '' }); return; }
      if (name === 'open-skin' && d) { post({ type: 'skinChanceOpenFolder', folder: d.folder }); return; }
      if (name === 'back') { K.detail = null; rerender(); return; }
      if (name === 'rootsave') {
        post({
          type: 'skinChanceSetRoot',
          hideFightVideo: $('v2scHide')?.checked === true,
          reloadSeconds: readNumber('#v2scReload'),
          editKey: $('v2scKey')?.value || 'F12',
        });
        return;
      }
      if (name === 'rawsave') {
        post({ type: 'skinChanceSaveRaw', folder: d?.folder || '', json: $('v2scRaw')?.value || '' });
        return;
      }
      if (name.startsWith('save-stage-')) {
        const index = Number(name.slice('save-stage-'.length));
        post({
          type: 'skinChanceSetStage', folder: d?.folder || '', index,
          hpPercent: readNumber(`[data-v2sc-hp="${index}"]`),
          scale: readNumber(`[data-v2sc-scale="${index}"]`),
          offsetX: readNumber(`[data-v2sc-ox="${index}"]`),
          offsetY: readNumber(`[data-v2sc-oy="${index}"]`),
        });
        return;
      }
      return;
    }

    const pick = ev.target.closest?.('[data-v2sc-pick]');
    if (pick && !pick.disabled) {
      const d = currentDetail();
      if (d) post({ type: 'skinChancePickImage', folder: d.folder, index: Number(pick.dataset.v2scPick) });
      return;
    }

    const resetButton = ev.target.closest?.('[data-v2sc-reset]');
    if (resetButton && !resetButton.disabled) {
      const d = currentDetail();
      const index = Number(resetButton.dataset.v2scReset);
      const stage = d?.stages?.find(item => item.index === index);
      U().confirmDelete({
        title: `把「≤ ${stage?.hpPercent ?? '?'}%」恢复成游戏原图？`,
        ok: '恢复',
        lines: ['只会把这一档的 image 改回 "0"，并把缩放/偏移恢复默认', '之前导入的图片文件不会删除，想再用可以重新选择'],
        onOk: () => post({ type: 'skinChanceResetStage', folder: d?.folder || '', index }),
      });
      return;
    }

    const row = ev.target.closest?.('[data-v2sc-skin]');
    if (row && !row.disabled) {
      K.detail = null;
      K.detailLoading = true;
      post({ type: 'skinChanceDetail', folder: row.dataset.v2scSkin });
      rerender();
    }
  });

  document.addEventListener('change', ev => {
    const el = ev.target;
    if (!el) return;
    if (el.id === 'v2scHero') { K.hero = el.value; rerender(); }
    if (el.id === 'v2scOnly') { K.only = el.checked; rerender(); }
  });

  window.chrome?.webview?.addEventListener('message', event => {
    const msg = event.data;
    if (!msg || typeof msg.type !== 'string') return;
    switch (msg.type) {
      case 'workshopProgress':
        if (msg.payload?.id === MOD_ID && isTab()) {
          K.install = { phase: msg.payload.phase, percent: msg.payload.percent };
          rerender();
        }
        break;
      case 'workshopResult':
        if (msg.payload?.id === MOD_ID && isTab()) {
          K.install = null;
          post({ type: 'skinChanceGet' });
          rerender();
        }
        break;
      case 'workshopConsentRequired':
        if (isTab()) {
          K.install = null;
          toast('请先在弹窗里同意市场免责声明，再回来点一次「从市场安装」。');
          rerender();
        }
        break;
      case 'error':
        if (isTab() && K.detailLoading) {
          K.detailLoading = false;
          rerender();
        }
        break;
    }
  });

  function afterRender() {
    if (!isTab()) return;
    U().bindSearch?.('v2scQ', value => { K.q = value; rerender(); });
  }

  window.V2SkinChance = { html, renderState, renderDetail, renderBusy: buyBusy, reset, reload, renderMarket, afterRender };

  // 首次进入分区时 html() 会自己发 skinChanceGet；切换游戏由 skins.js 的现有处理触发 reload。
})();
