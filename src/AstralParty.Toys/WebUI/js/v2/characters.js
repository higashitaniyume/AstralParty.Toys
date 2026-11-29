// v2-characters.js — 新界面：自定义 → 角色（全宽工作台）
// 两层：方案（哪个人物用哪套皮肤，CharacterSchemesModule）和人物皮肤包（图片 / 动画 / 文案 / 布局，CharacterSkinsModule）。
// 注意：清单（manifest）的键名可能是大写开头（Images / images），读写都走 field()，保存时整份按原样送回。
(function () {
  const C = {
    scheme: null,
    pkg: null,
    pkgTab: 'images',
    slot: null,
    imgFilter: 'all',
    sfwOpen: false,
    backdrop: 'check',
    pixelAnim: false,
    action: 'Idle',
    frame: 0,
    timer: null,
    wiz: null,
    pendingScheme: null,
  };

  const U = () => window.V2UI;
  const I = () => window.V2UI.ICON;
  const VS = () => window.V2Skins;
  const CSM = () => window.CharacterSchemesModule;
  const CSK = () => window.CharacterSkinsModule;
  const field = (o, k) => o?.[k] ?? o?.[k[0].toUpperCase() + k.slice(1)];

  // 取对象里的子对象；没有就按清单现有的大小写风格建一个挂上去（否则改了也存不回去）
  function ensure(o, k) {
    const cur = field(o, k);
    if (cur && typeof cur === 'object') return cur;
    const pascal = Object.keys(o).some(x => /^[A-Z]/.test(x));
    return (o[pascal ? k[0].toUpperCase() + k.slice(1) : k] = {});
  }

  const data = () => CSM()?.data || CSK()?.data || null;
  const heroes = () => data()?.heroes || [];
  const heroName = id => heroes().find(h => h.id === id)?.name || `角色 ${id}`;
  const targetsOf = hero => (data()?.targets || []).filter(t => field(t, 'heroId') === hero);
  const skinName = (hero, item) => field(targetsOf(hero).find(t => field(t, 'itemId') === item), 'name') || '未识别的皮肤';
  const packages = () => data()?.profiles || [];
  const pkgOf = id => packages().find(p => field(p, 'id') === id);
  const pkgName = p => field(field(p, 'manifest'), 'name') || field(p, 'id') || '自定义皮肤包';
  const schemes = () => data()?.schemeProfiles || [];
  const schemeOf = id => schemes().find(p => field(p, 'id') === id);
  const rulesOf = p => field(field(p, 'scheme'), 'rules') || [];
  const peopleCount = p => new Set(rulesOf(p).map(r => field(r, 'heroId'))).size;
  const imageUrl = (pkgId, path) => 'https://characters.aspatoys.hiynet.localhost/' + encodeURIComponent(pkgId) + '/' + String(path).split(/[\\/]/).map(encodeURIComponent).join('/');
  const sendPkg = (type, extra = {}) => { if (CSK()) CSK().selected = C.pkg; post({ type, id: C.pkg, ...extra }); };
  const slotSizeOf = (pkgId, slot) => data()?.slotSizes?.[pkgId]?.[slot] || null;

  function pkgThumbPath(p) {
    const m = field(p, 'manifest') || {};
    const images = field(m, 'images') || {};
    const prefer = ['ProfilePhoto', 'RolePhoto', 'Character', 'CharacterReady', 'LandIcon'];
    for (const k of prefer) if (images[k]) return images[k];
    const firstImg = Object.values(images).find(Boolean);
    if (firstImg) return firstImg;
    const anims = field(m, 'animations') || {};
    const idleFrames = field(anims.Idle, 'frames');
    if (idleFrames?.length) return idleFrames[0];
    for (const a of Object.values(anims)) {
      const f = field(a, 'frames');
      if (f?.length) return f[0];
    }
    return '';
  }

  /* ---------- 槽位与动作字典 ---------- */
  const LABELS = {
    Character: '完整立绘',
    SfwCharacter: 'SFW 立绘',
    ProfilePhoto: '角色头像',
    CharacterMap: '倒计时 / 地图像素头像',
    InGameCharacter: 'HUD 角色图',
    InGameCharacterSFW: 'SFW HUD',
    RolePhoto: '角色缩略图',
    SfwRolePhoto: 'SFW 缩略图',
    CharacterReady: '准备界面',
    SfwCharacterReady: 'SFW 准备图',
    CharacterThin: '窄幅角色图',
    SfwCharacterThin: 'SFW 窄幅图',
    LandIcon: '地块标志',
    Bust0: '战斗半身图 1',
    Bust1: '战斗半身图 2',
    SfwBust0: 'SFW 半身图 1',
    SfwBust1: 'SFW 半身图 2',
    Name: '角色名字',
    Nick: '称号',
    Biography: '角色简介',
    Lines: '台词',
    SkinLong: '皮肤故事',
    SkinShort: '皮肤短描述',
  };

  const SLOT_DESC = {
    Character: '图鉴、主界面与结算等场景展示的全身立绘。',
    SfwCharacter: '开启 SFW（和谐模式）时替代完整立绘使用。',
    ProfilePhoto: '选人与玩家信息栏使用的正方形头像。',
    CharacterMap: '地图行动条与倒计时提示使用的像素小头像。',
    InGameCharacter: '对局内左下角 / 阵营 HUD 展示的角色立绘。',
    InGameCharacterSFW: '开启 SFW 时替代 HUD 角色图使用。',
    RolePhoto: '选人列表与卡片槽位使用的竖向缩略图。',
    SfwRolePhoto: '开启 SFW 时替代角色缩略图使用。',
    CharacterReady: '准备大厅与匹配确认界面展示的竖幅角色图。',
    SfwCharacterReady: '开启 SFW 时替代准备界面图使用。',
    CharacterThin: '房间右侧或紧凑列表使用的窄幅竖条图。',
    SfwCharacterThin: '开启 SFW 时替代窄幅角色图使用。',
    LandIcon: '角色专属地块或地图标记使用的圆形/方形徽章。',
    Bust0: '战斗对拍与技能特写使用的半身图 1。',
    Bust1: '战斗受击或第二阶段特写使用的半身图 2。',
    SfwBust0: '开启 SFW 时替代战斗半身图 1 使用。',
    SfwBust1: '开启 SFW 时替代战斗半身图 2 使用。',
  };

  function slotLabel(slot) {
    if (LABELS[slot]) return LABELS[slot];
    const a = slot.startsWith('asset:') ? slot.slice(6) : slot;
    if (a.startsWith('UT_AccountBackground_')) return '账号背景';
    if (a.startsWith('UT_Item_AccountBackground_')) return '背景物品图标';
    if (a.startsWith('UT_Item_StandingPainting_')) return '立绘物品图标';
    if (a.startsWith('UT_Hero_LevelUp_')) return '升级立绘';
    if (a.startsWith('UT_Hero_Story_')) return '剧情立绘';
    return a;
  }

  function slotDesc(slot) {
    if (SLOT_DESC[slot]) return SLOT_DESC[slot];
    if (slot.startsWith('asset:')) {
      const a = slot.slice(6);
      if (a.startsWith('UT_Hero_LevelUp_')) return '来自清单扩展映射（asset:），用于角色升级 / 突破展示。';
      return '来自清单自定义资源映射（asset:），需通过完整清单 JSON 维护。';
    }
    return '角色皮肤图片槽位，留空则沿用游戏原版素材。';
  }

  const ACTIONS = [
    ['Idle', '待机'],
    ['Walk', '正面行走'],
    ['Walk-back', '背面行走'],
    ['Show', '登场展示'],
    ['Talent', '技能释放'],
    ['Hit', '受击'],
    ['Hit-01', '受击 1'],
    ['Hit-02', '受击 2'],
    ['Cheer', '欢呼'],
    ['Cry', '哭泣'],
    ['Die', '倒下'],
    ['Eat', '进食'],
    ['Hospitalized', '住院'],
    ['Vomit', '呕吐'],
    ['Lose', '失败'],
    ['Electricshock', '触电'],
  ];

  const stopAnim = () => { clearTimeout(C.timer); C.timer = null; };
  const backdropBtns = () => [['check', '棋盘'], ['dark', '深底'], ['light', '浅底']]
    .map(([k, l]) => `<button type="button" class="${C.backdrop === k ? 'on' : ''}" data-v2c-backdrop="${k}">${l}</button>`).join('');

  /* ---------- 方案列表 ---------- */
  function listHtml() {
    const d = data();
    const head = VS().frameHead(`<button class="v2-btn ${d && (!d.installed || d.updateRequired) ? 'line' : 'primary'}" data-v2c="addMenu" data-v2menu>${I().plus}新建方案${I().down}</button>`);
    if (!d) return head + '<div class="v2-card v2-empty">正在读取角色皮肤…</div>';
    const rt = d.runtimeStatus;
    const pkgs = packages();
    return head + `
      ${!d.installed || d.updateRequired ? `<div class="v2-card"><div class="v2-hero" style="padding:14px 18px"><div class="v2-hero-text">
          <div class="v2-hero-title" style="font-size:15px">角色皮肤模组 <span class="v2-badge ${d.installed ? 'warn' : 'off'}">${d.installed ? '需要更新' : '未安装'}</span></div>
          <div class="v2-hero-sub">${d.installed ? `游戏里是 ${esc(d.installedVersion || '未知版本')}，请更新到 ${esc(d.bundledVersion || '')} 并重启游戏` : '先安装角色皮肤模组，方案才能在游戏里生效'}</div></div>
          <button class="v2-btn primary" data-v2c="install">${d.installed ? '更新' : '安装'}</button></div></div>` : ''}
      ${field(rt, 'state') === 'Failed' ? `<div class="v2-notice">${I().info}<span>上次进游戏时方案没能应用：${esc(field(rt, 'error') || '原因未知')}</span></div>` : ''}
      <div class="v2-grid">${schemes().map(p => {
        const id = field(p, 'id'), s = field(p, 'scheme'), on = !!field(p, 'active'), err = field(p, 'error');
        return `<button class="v2-scheme ${on ? 'active' : ''}" data-v2c-scheme="${esc(id)}">
          <div class="thumb" style="background:${err ? 'linear-gradient(135deg,#3a2f1a,#1f2438)' : VS().thumbBg(id)}">${err ? '!' : esc(String(field(s, 'name') || '?').slice(0, 1))}${on ? '<span class="v2-badge pink">已启用</span>' : ''}</div>
          <div class="info"><b title="${esc(field(s, 'name') || '未命名方案')}">${esc(field(s, 'name') || '未命名方案')}</b><small>${err ? '<span style="color:var(--gp-gold)">需要修复</span>' : `${peopleCount(p)} 个人物`}</small></div></button>`;
      }).join('') || '<div class="v2-card v2-empty" style="grid-column:1/-1">还没有方案。新建一个，把喜欢的人物皮肤放进去，之后可以一键切换整套搭配。</div>'}</div>
      <p class="v2-muted" style="margin-top:12px">同一时间只能启用一个角色方案</p>
      <details class="v2-card" style="margin-top:14px"><summary><div class="t"><b>人物皮肤包</b><small>${pkgs.length} 个 · 导入、直接编辑素材、打开目录</small></div>${I().down}</summary>
        ${pkgs.length ? `<div class="v2c-pkg-grid">${pkgs.map(p => {
          const id = field(p, 'id'), m = field(p, 'manifest') || {}, err = field(p, 'error');
          const thumb = !err ? pkgThumbPath(p) : '';
          const imgCount = Object.keys(field(m, 'images') || {}).length;
          const animCount = Object.keys(field(m, 'animations') || {}).length;
          return `<button type="button" class="v2c-pkg-card" data-v2c-pkg="${esc(id)}">
            <div class="v2c-rule-thumb">${thumb ? `<img src="${esc(imageUrl(id, thumb))}" alt="" loading="lazy">` : esc(pkgName(p).slice(0, 1))}</div>
            <div class="v2c-pkg-card-info">
              <b title="${esc(pkgName(p))}">${esc(pkgName(p))}</b>
              <small>${err ? `<span style="color:var(--gp-gold)">${esc(err)}</span>` : `${esc(heroName(field(m, 'heroId')))} · ${imgCount} 图 / ${animCount} 动作`}</small>
            </div>${I().right}</button>`;
        }).join('')}</div>` : ''}
        <div class="v2-adv">
          <div class="v2-row"><span class="n">导入皮肤包</span><span class="d">ZIP 或旧式皮肤包</span><button class="v2-btn line" data-v2c="pkgImportMenu" data-v2menu>导入…</button></div>
          <div class="v2-row"><span class="n">打开目录</span><span class="d">方案 / 皮肤包存放的位置</span><button class="v2-btn line" data-v2c="folderMenu" data-v2menu>选择…</button></div>
          ${d.installed && !d.updateRequired ? '<div class="v2-row"><span class="n">重装角色皮肤模组</span><span class="d">把游戏里的角色皮肤模组装回程序附带的版本</span><button class="v2-btn line" data-v2c="install">重装</button></div>' : ''}
        </div></details>`;
  }

  /* ---------- 方案页 ---------- */
  function schemeHtml() {
    const p = schemeOf(C.scheme);
    if (!p) { C.scheme = null; return listHtml(); }
    const s = field(p, 'scheme'), on = !!field(p, 'active'), err = field(p, 'error');
    const meta = [`${peopleCount(p)} 个人物`, field(s, 'author') && '作者 ' + field(s, 'author'), field(s, 'description')].filter(Boolean).map(esc).join(' · ');
    const crumb = `<div class="v2-crumb"><button data-v2c="v2cBack">自定义</button>${I().right}<span class="cur">${esc(field(s, 'name') || '未命名方案')}</span></div>`;
    const rules = rulesOf(p);
    return `<div class="v2-head">${crumb}<span class="v2-top-spacer"></span>
        ${on ? '<span class="v2-badge pink">已启用 · 重启游戏生效</span><button class="v2-btn line" data-v2c="toggleActive">停用</button>'
          : `<button class="v2-btn primary" data-v2c="toggleActive" ${err ? 'disabled' : ''}>${I().check}应用此方案</button>`}
        <button class="v2-icon-btn" data-v2c="schemeMenu" data-v2menu title="更多">${I().more}</button></div>
      <p class="v2-muted" style="margin:-10px 0 14px">${meta}${on ? '　添加或修改人物后，完全退出并重启游戏才会生效' : ''}</p>
      ${err ? `<div class="v2-notice">${I().info}<span style="flex:1">${esc(err)}</span><button class="v2-btn line" data-v2c="openSchemeFolder">打开目录修复</button></div>` : `
      <div class="v2-card">
        <div class="v2-card-title"><span>方案中的人物</span><button class="v2-btn ghost" data-v2c="addHero">${I().plus}添加人物</button></div>
        ${rules.length ? `<div class="v2c-rule-grid">${rules.map(r => {
          const hero = field(r, 'heroId'), off = field(r, 'officialSourceSkinItemId'), cp = field(r, 'customPackageId'), tgt = field(r, 'targetSkinItemId');
          const pk = cp && pkgOf(cp);
          const thumb = pk && !field(pk, 'error') ? pkgThumbPath(pk) : '';
          const source = cp ? (off ? '自定义 + 官方基础' : '自定义皮肤') : '官方皮肤';
          const summary = cp ? `${pk ? pkgName(pk) : '找不到皮肤包'}${off ? ' + ' + skinName(hero, off) : ''}` : skinName(hero, off);
          const hName = heroName(hero);
          return `<article class="v2c-rule-card">
            <div class="v2c-rule-head">
              <div class="v2c-rule-thumb">${thumb ? `<img src="${esc(imageUrl(cp, thumb))}" alt="" loading="lazy">` : esc(hName.slice(0, 1))}</div>
              <div class="v2c-rule-title">
                <div class="v2c-rule-title-row"><b>${esc(hName)}</b><span class="v2-tag">${source}</span></div>
              </div>
            </div>
            <div class="v2c-rule-body">
              <div class="v2c-rule-source">${esc(summary)}</div>
              <div class="v2c-rule-target">${tgt ? '只替换「' + esc(skinName(hero, tgt)) + '」' : '替换这个人物的全部原皮肤'}</div>
            </div>
            <footer class="v2c-rule-actions">
              ${cp ? `<button type="button" class="v2-btn line" data-v2c-pkg="${esc(cp)}">编辑素材</button>` : ''}
              <button type="button" class="v2-btn ghost" data-v2c-rule="${esc(field(r, 'id'))}">${I().sliders}修改规则</button>
            </footer>
          </article>`;
        }).join('')}</div>`
        : '<div class="v2-empty">还没有人物。点「添加人物」开始搭配：可以用官方皮肤、已有的皮肤包，或者自己做一个。</div>'}
      </div>`}`;
  }

  /* ---------- 三步向导：添加 / 编辑人物 ---------- */
  function openWizard(ruleId) {
    const r = ruleId && rulesOf(schemeOf(C.scheme)).find(x => field(x, 'id') === ruleId);
    C.wiz = r ? { step: 2, ruleId, heroId: field(r, 'heroId'), mode: field(r, 'customPackageId') ? 'package' : 'official',
      official: field(r, 'officialSourceSkinItemId') || 0, pkg: field(r, 'customPackageId') || '', target: field(r, 'targetSkinItemId') || 0, error: '' }
      : { step: 1, ruleId: null, heroId: null, mode: null, official: 0, pkg: '', target: 0, error: '' };
    drawWizard();
  }

  function drawWizard() {
    const W = C.wiz, rules = rulesOf(schemeOf(C.scheme));
    const steps = ['选人物', '选外观', '替换范围'];
    const bar = steps.map((s, i) => `<span class="v2-wz-step ${W.step === i + 1 ? 'on' : W.step > i + 1 ? 'done' : ''}">${W.step > i + 1 ? I().check : i + 1} ${s}</span>`).join('<span class="v2-wz-line"></span>');
    let body = '';
    if (W.step === 1) {
      body = `<p class="v2-muted" style="margin:0 0 12px">给哪个人物换皮肤？</p><div class="v2-choices">${heroes().map(h => {
        const n = rules.filter(r => field(r, 'heroId') === h.id).length;
        return `<button class="v2-choice ${W.heroId === h.id ? 'on' : ''}" data-v2c-wz="hero" data-v="${h.id}"><b>${esc(h.name)}</b><small>${n ? `方案里已有 ${n} 条` : '还没配置'}</small></button>`;
      }).join('')}</div>`;
    } else if (W.step === 2) {
      const pk = packages().filter(p => !field(p, 'error') && field(field(p, 'manifest'), 'heroId') === W.heroId), tg = targetsOf(W.heroId);
      const opt = (k, t, d) => `<button class="v2-choice row ${W.mode === k ? 'on' : ''}" data-v2c-wz="mode" data-v="${k}"><b>${t}</b><small>${d}</small></button>`;
      body = `<p class="v2-muted" style="margin:0 0 12px">「${esc(heroName(W.heroId))}」用什么外观？</p>
        ${opt('official', '官方皮肤', '直接换成游戏里已有的另一款皮肤')}
        ${W.mode === 'official' ? `<div class="v2-subpick">${tg.map(t => `<button class="v2-chip ${W.official === field(t, 'itemId') ? 'on' : ''}" data-v2c-wz="official" data-v="${field(t, 'itemId')}">${esc(field(t, 'name'))}</button>`).join('') || '<span class="v2-muted">没有可选的官方皮肤</span>'}</div>` : ''}
        ${opt('package', '已有的皮肤包', pk.length ? `这个人物有 ${pk.length} 个自定义皮肤包` : '这个人物还没有皮肤包，可以从 ZIP 导入')}
        ${W.mode === 'package' ? `<div class="v2-subpick">${pk.map(p => `<button class="v2-chip ${W.pkg === field(p, 'id') ? 'on' : ''}" data-v2c-wz="pkg" data-v="${esc(field(p, 'id'))}">${esc(pkgName(p))}</button>`).join('')}
          <button class="v2-chip ghost" data-v2c-wz="importPkg">${I().upload}从 ZIP 导入…</button></div>` : ''}
        ${W.ruleId ? '' : opt('create', '自己做一个', '新建皮肤包：下一步之后会打开创建表单，可以从游戏复制原皮肤当模板')}`;
    } else {
      const tg = targetsOf(W.heroId), custom = W.mode !== 'official';
      body = `<p class="v2-muted" style="margin:0 0 12px">替换「${esc(heroName(W.heroId))}」的哪些原皮肤？</p>
        <div class="v2-radios">
          <label><input type="radio" name="v2wzt" value="0" ${W.target === 0 ? 'checked' : ''}> 全部原皮肤 <span class="v2-muted">（推荐）</span></label>
          ${tg.map(t => `<label><input type="radio" name="v2wzt" value="${field(t, 'itemId')}" ${W.target === field(t, 'itemId') ? 'checked' : ''}> 只替换「${esc(field(t, 'name'))}」</label>`).join('')}
        </div>
        ${custom ? `<details class="v2-mini" ${W.official ? 'open' : ''}><summary>混合搭配（可选）</summary>
          <p class="v2-muted" style="margin:6px 0">自定义素材优先，没改的部分沿用：</p>
          <select id="v2wzBase" class="v2-select"><option value="0">原皮肤</option>${tg.map(t => `<option value="${field(t, 'itemId')}" ${W.official === field(t, 'itemId') ? 'selected' : ''}>官方「${esc(field(t, 'name'))}」</option>`).join('')}</select></details>` : ''}
        <div class="v2-wz-summary">${esc(heroName(W.heroId))} → ${W.mode === 'official' ? `官方「${esc(skinName(W.heroId, W.official))}」` : W.mode === 'create' ? '新的自定义皮肤包' : esc(pkgName(pkgOf(W.pkg)))}</div>`;
    }
    const canNext = W.step === 1 ? !!W.heroId : W.step === 2 ? (W.mode === 'official' ? W.official > 0 : W.mode === 'package' ? !!W.pkg : W.mode === 'create') : true;
    const finish = W.mode === 'create' ? '下一步：创建皮肤包' : W.ruleId ? '保存' : '添加到方案';
    U().openModal(`
      <div class="v2-modal-head"><b>${W.ruleId ? '编辑人物皮肤' : '添加人物皮肤'}</b><button class="v2-icon-btn" data-v2modal="close">${I().x}</button></div>
      <div class="v2-wz-bar">${bar}</div>
      <div class="v2-wz-body">${body}${W.error ? `<p class="v2-err" style="margin-top:12px">${esc(W.error)}</p>` : ''}</div>
      <div class="v2-modal-foot">
        ${W.step > 1 && !(W.ruleId && W.step === 2) ? '<button class="v2-btn ghost" data-v2c-wz="back">上一步</button>' : ''}
        ${W.ruleId ? '<button class="v2-btn danger" data-v2c-wz="remove">从方案移除</button>' : ''}
        <span class="v2-top-spacer"></span>
        ${W.step < 3 ? `<button class="v2-btn primary" data-v2c-wz="next" ${canNext ? '' : 'disabled'}>下一步</button>`
          : `<button class="v2-btn primary" data-v2c-wz="finish">${finish}</button>`}
      </div>`, 'wide');
    window.Motion?.content($('v2Modal'), JSON.stringify([W.ruleId, W.step, W.mode]), '.v2-wz-body');
  }

  function wizardFinish() {
    const W = C.wiz, csm = CSM();
    W.target = Number(document.querySelector('input[name="v2wzt"]:checked')?.value || 0);
    const base = $('v2wzBase'); if (base) W.official = Number(base.value);
    if (W.mode === 'official') W.pkg = '';
    csm.selected = C.scheme;
    const copy = csm.copyScheme();
    if (copy.Rules.some(r => r.Id !== W.ruleId && r.HeroId === W.heroId && r.TargetSkinItemId === W.target)) {
      W.error = '这个人物的同一款原皮肤已经配置过了，请编辑原来那一条。'; return drawWizard();
    }
    if (W.mode === 'create') {
      U().closeModal();
      csm.bindingSchemeId = C.scheme; csm.editing = null;
      $('characterBindingHero').innerHTML = heroes().map(h => `<option value="${h.id}">${esc(h.name)}</option>`).join('');
      $('characterBindingHero').value = String(W.heroId); csm.bindingOptions();
      $('characterBindingTarget').value = String(W.target);
      $('characterBindingOfficial').value = String(W.official || 0);
      $('characterBindingPackage').value = '';
      csm.createPackageFromBinding();
      if (!$('characterTemplateCache').value) $('characterTemplateCache').value = data()?.templateCache || '';
      C.wiz = null; return;
    }
    const rule = { Id: W.ruleId || 'rule-' + crypto.randomUUID(), HeroId: W.heroId, TargetSkinItemId: W.target,
      OfficialSourceSkinItemId: W.mode === 'official' ? W.official : (W.official || 0), CustomPackageId: W.mode === 'official' ? '' : W.pkg };
    copy.Rules = copy.Rules.filter(r => r.Id !== rule.Id).concat(rule);
    C.wiz.saving = true;
    post({ type: 'characterSchemesSave', id: C.scheme, scheme: copy });
  }

  const wizActs = {
    hero: v => Object.assign(C.wiz, { heroId: Number(v), mode: null, official: 0, pkg: '', target: 0, error: '' }),
    mode: v => { if (C.wiz.mode !== v) Object.assign(C.wiz, { mode: v, official: 0, pkg: '' }); },
    official: v => { C.wiz.official = Number(v); },
    pkg: v => { C.wiz.pkg = v; },
    next: () => { C.wiz.step++; C.wiz.error = ''; },
    back: () => { C.wiz.step--; C.wiz.error = ''; },
    finish: () => { wizardFinish(); return 'stop'; },
    importPkg: () => {
      U().closeModal();
      post({ type: 'characterSchemesImportPackage', id: C.scheme, gameDirectory: data()?.gameDirectory,
        binding: { Id: 'rule-' + crypto.randomUUID(), HeroId: C.wiz.heroId, TargetSkinItemId: 0, OfficialSourceSkinItemId: 0, CustomPackageId: '' } });
      C.wiz = null; return 'stop';
    },
    remove: () => {
      const W = C.wiz, r = rulesOf(schemeOf(C.scheme)).find(x => field(x, 'id') === W.ruleId);
      U().confirmDelete({
        title: `把「${esc(heroName(W.heroId))}」从方案移除？`, ok: '移除',
        lines: ['只删掉方案里的这一条配置', field(r, 'customPackageId') && '用到的人物皮肤包不会被删除，以后还能再加回来',
          field(schemeOf(C.scheme), 'active') && '这个方案正在启用，完全退出并重启游戏后生效'],
        onOk: () => { post({ type: 'characterSchemesRemoveRule', id: C.scheme, ruleId: W.ruleId }); C.wiz = null; },
        onCancel: () => drawWizard(),
      });
      return 'stop';
    },
  };

  /* ---------- 皮肤包编辑器 ---------- */
  function inspectorHtml(pkgId, m, slot) {
    const images = field(m, 'images') || {};
    if (!slot) {
      return '<div class="v2-empty">点选左侧任意图片槽位查看高清预览与参数</div>';
    }
    const label = slotLabel(slot);
    const relPath = images[slot] || '';
    const sz = slotSizeOf(pkgId, slot);
    const isAsset = slot.startsWith('asset:');
    const isPixel = slot === 'CharacterMap';
    const dimText = sz ? `${sz.width} × ${sz.height} px（${sz.verified ? '原版尺寸' : '预设'}）` : '未知';
    return `
      <div class="v2c-inspector-head">
        <div>
          <h3>${esc(label)}</h3>
          <div class="v2c-inspector-key">${esc(slot)}</div>
        </div>
        ${relPath ? '<span class="v2-badge">已自定义</span>' : '<span class="v2-badge off">使用原版</span>'}
      </div>
      <div class="v2c-inspector-stage v2c-stage-bg bg-${C.backdrop}">
        ${relPath
          ? `<img id="v2cInspectImg" class="${isPixel ? 'is-pixel' : ''}" src="${esc(imageUrl(pkgId, relPath))}" alt="${esc(label)}">`
          : `<span>未替换，游戏内沿用原版「${esc(label)}」</span>`}
      </div>
      <div class="v2c-stage-controls">
        <span class="v2-muted" style="font-size:12px">预览底色</span>
        <div class="v2-seg">${backdropBtns()}</div>
      </div>
      <dl class="v2c-meta-dl">
        <dt>推荐尺寸</dt><dd class="mono">${esc(dimText)}</dd>
        <dt>实图尺寸</dt><dd id="v2cInspectActual" class="mono">${relPath ? '读取中…' : '—'}</dd>
        <dt>包内路径</dt><dd class="mono">${relPath ? esc(relPath) : '—'}</dd>
      </dl>
      <p class="v2c-inspector-desc">${esc(slotDesc(slot))}</p>
      <div class="v2c-inspector-actions">
        <button type="button" class="v2-btn primary" data-v2c="slotPick" ${isAsset ? 'disabled title="扩展 asset: 槽位请在「布局 → 完整清单」编辑"' : ''}>${I().upload}${relPath ? '更换图片（裁切）…' : '选择图片（裁切）…'}</button>
        <button type="button" class="v2-btn line" data-v2c="slotClear" ${relPath ? '' : 'disabled'}>${I().refresh}恢复原版</button>
      </div>`;
  }

  function imagesWorkbenchHtml(p, m) {
    const images = field(m, 'images') || {};
    const slots = [...(data()?.imageSlots || []), ...Object.keys(images).filter(s => s.startsWith('asset:'))];
    const filterFn = s => C.imgFilter === 'all' ? true : C.imgFilter === 'custom' ? !!images[s] : !images[s];
    const mainAll = slots.filter(s => !/sfw/i.test(s));
    const sfwAll = slots.filter(s => /sfw/i.test(s));
    const main = mainAll.filter(filterFn);
    const sfw = sfwAll.filter(filterFn);
    const visibleAll = main.concat(sfw);
    if (!C.slot || !visibleAll.includes(C.slot)) C.slot = visibleAll[0] || slots[0] || null;

    const customCount = slots.filter(s => images[s]).length;
    const defaultCount = slots.length - customCount;

    const tile = s => {
      const sz = slotSizeOf(C.pkg, s);
      const label = slotLabel(s);
      const set = !!images[s];
      const selected = C.slot === s;
      const isPixel = s === 'CharacterMap';
      return `<button type="button" class="v2c-slot ${set ? 'set' : ''} ${selected ? 'is-selected' : ''}" data-v2c-slot="${esc(s)}" aria-pressed="${selected}">
        <div class="v2c-slot-media">
          ${set ? `<img class="${isPixel ? 'is-pixel' : ''}" src="${esc(imageUrl(C.pkg, images[s]))}" alt="" loading="lazy"><span class="v2c-slot-badge">已改</span>` : I().plus}
        </div>
        <span class="v2c-slot-name" title="${esc(label + ' · ' + s)}">${esc(label)}</span>
        <span class="v2c-slot-foot">
          <span class="v2c-slot-status">${set ? '已自定义' : '使用原版'}</span>
          ${sz ? `<span class="v2c-slot-dim">${sz.width}×${sz.height}</span>` : ''}
        </span>
      </button>`;
    };

    const filterBtn = (k, l, n) => `<button type="button" class="${C.imgFilter === k ? 'on' : ''}" data-v2c-img-filter="${k}">${l} <span class="v2-muted">${n}</span></button>`;

    return `<div class="v2c-images-wb">
      <div class="v2-toolbar" style="margin-bottom:12px">
        <div class="v2-seg">${filterBtn('all', '全部', slots.length)}${filterBtn('custom', '已自定义', customCount)}${filterBtn('default', '未修改', defaultCount)}</div>
        <span class="v2-top-spacer"></span>
        <span class="v2-muted" style="font-size:12.5px">单击选中预览，双击直接选图替换</span>
      </div>
      <div class="v2c-images-split">
        <div class="v2c-images-main">
          <div class="v2c-slots">${main.map(tile).join('') || '<div class="v2-card v2-empty" style="grid-column:1/-1">当前筛选下没有常规图片槽位</div>'}</div>
          ${sfwAll.length ? `<details id="v2cSfwDetails" class="v2-card" ${C.sfwOpen ? 'open' : ''}>
            <summary><div class="t"><b>SFW 替代图</b><small>${sfwAll.filter(s => images[s]).length} / ${sfwAll.length} 已自定义 · 游戏开启 SFW 时使用</small></div>${I().down}</summary>
            <div class="v2c-slots" style="padding:0 16px 16px">${sfw.map(tile).join('') || '<div class="v2-empty" style="grid-column:1/-1">当前筛选下没有 SFW 槽位</div>'}</div>
          </details>` : ''}
        </div>
        <aside id="v2cInspector" class="v2-card v2c-inspector" aria-label="图片槽位详情">
          ${inspectorHtml(C.pkg, m, C.slot)}
        </aside>
      </div>
    </div>`;
  }

  function animWorkbenchHtml(m) {
    const anims = field(m, 'animations') || {};
    const list = ACTIONS.concat(Object.keys(anims).filter(k => !ACTIONS.some(a => a[0] === k)).map(k => [k, '']));
    const a = anims[C.action], frames = field(a, 'frames') || [];
    if (C.frame >= frames.length) C.frame = 0;
    const ms = frames.length ? ((field(a, 'durationsMs') || [])[C.frame] || 1000 / (Number(field(a, 'fps')) || 15)) : 0;

    return `<div class="v2c-anim-wb">
      <div class="v2c-anim-grid">
        <div class="v2-card v2c-anim-list" role="listbox" aria-label="角色动作列表">${list.map(([k, zh]) => {
          const fc = (field(anims[k], 'frames') || []).length;
          return `<button type="button" class="${C.action === k ? 'on' : ''}" data-v2c-action="${esc(k)}">
            <span class="v2-dot-s ${fc ? '' : 'off'}"></span>
            <span class="act-label">${esc(k)}${zh ? ` <span class="v2-muted">${esc(zh)}</span>` : ''}</span>
            <span class="act-count">${fc ? `${fc} 帧` : '原版'}</span>
          </button>`;
        }).join('')}</div>
        <div class="v2c-anim-main">
          <div class="v2c-anim-stage v2c-stage-bg bg-${C.backdrop}">
            <span id="v2cFrameInfo" class="v2c-stage-chip">${frames.length ? `${esc(C.action)} · 第 ${C.frame + 1} / ${frames.length} 帧 · ${Math.round(ms)} ms` : `${esc(C.action)} · 使用原版动作`}</span>
            ${frames.length
              ? `<img id="v2cFrame" class="${C.pixelAnim ? 'is-pixel' : ''}" src="${esc(imageUrl(C.pkg, frames[C.frame]))}" alt="${esc(C.action)} 第 ${C.frame + 1} 帧">`
              : `<div class="v2-empty">「${esc(C.action)}」还没有自定义帧，游戏里沿用原版动作</div>`}
          </div>
          <div class="v2-card v2c-anim-bar">
            <button type="button" class="v2-btn line" data-v2c="animPrev" ${frames.length ? '' : 'disabled'}>上一帧</button>
            <button type="button" class="v2-btn line" data-v2c="animPlay" ${frames.length ? '' : 'disabled'}>${I().play}<span id="v2cPlayText">${C.timer ? '停止' : '播放'}</span></button>
            <button type="button" class="v2-btn line" data-v2c="animNext" ${frames.length ? '' : 'disabled'}>下一帧</button>
            <input id="v2cFrameSeek" class="v2c-seek" type="range" min="0" max="${Math.max(0, frames.length - 1)}" value="${C.frame}" ${frames.length ? '' : 'disabled'} aria-label="跳转动画帧">
            <span class="v2-muted" style="font-size:12px">FPS</span>
            <input id="v2cFps" class="v2-num" type="number" min="1" max="120" value="${Number(field(a, 'fps')) || 15}" ${frames.length ? '' : 'disabled'}>
            <label class="v2-muted" style="display:inline-flex;align-items:center;gap:6px;font-size:12px">循环 <label class="v2-switch"><input type="checkbox" id="v2cLoop" ${field(a, 'loop') !== false ? 'checked' : ''} ${frames.length ? '' : 'disabled'}><span></span></label></label>
            <div class="v2-seg">${backdropBtns()}</div>
            <button type="button" class="v2-btn ${C.pixelAnim ? 'primary' : 'line'}" data-v2c="animPixel">像素清晰</button>
            <button type="button" class="v2-btn ${frames.length ? 'line' : 'primary'}" data-v2c="animImport">${I().upload}导入帧序列…</button>
            ${frames.length ? `<button type="button" class="v2-btn line" data-v2c="animReplaceFrame">替换当前帧…</button>
              <button type="button" class="v2-icon-btn" data-v2c="animMenu" data-v2menu title="更多">${I().more}</button>` : ''}
          </div>
          ${frames.length ? `<div class="v2-card v2c-frame-grid" role="group" aria-label="动画帧序列">${frames.map((f, i) => `
            <button type="button" class="v2c-frame ${C.frame === i ? 'on' : ''}" data-v2c-frame="${i}" aria-pressed="${C.frame === i}" title="点击跳转，双击替换第 ${i + 1} 帧">
              <div class="v2c-frame-box"><img class="${C.pixelAnim ? 'is-pixel' : ''}" src="${esc(imageUrl(C.pkg, f))}" alt="" loading="lazy"></div>
              <span>第 ${i + 1} 帧</span>
            </button>`).join('')}</div>` : ''}
          <p class="v2-muted" style="margin:0;font-size:12.5px">PNG / JPG 帧按文件名排序。点击任意帧跳转预览，双击帧缩略图直接替换；FPS 与循环设置修改后自动保存。</p>
        </div>
      </div>
    </div>`;
  }

  function textWorkbenchHtml(m) {
    const texts = field(m, 'texts') || {};
    const allSlots = data()?.textSlots || ['Name', 'Nick', 'Biography', 'Lines', 'SkinLong', 'SkinShort'];
    const shortKeys = ['Name', 'Nick', 'SkinShort'];
    const shortSlots = allSlots.filter(s => shortKeys.includes(s));
    const longSlots = allSlots.filter(s => !shortKeys.includes(s));
    const renderField = s => {
      const val = texts[s] || '';
      const rows = /Biography|Lines|SkinLong/.test(s) ? 4 : 2;
      return `<div class="v2-field">
        <div class="v2c-field-head">
          <label>${esc(slotLabel(s))} <span class="v2-muted">${esc(s)}</span></label>
          <span class="v2c-char-count" data-v2c-tcount="${esc(s)}">${val.length} 字</span>
        </div>
        <textarea data-v2c-text="${esc(s)}" rows="${rows}" maxlength="32000" placeholder="留空使用原版">${esc(val)}</textarea>
        ${/^(Name|Biography)$/.test(s) ? '<small style="margin-top:4px">这是人物共用文案，可能也会影响这个人物的其他皮肤</small>' : ''}
      </div>`;
    };
    return `<div class="v2c-text-wb">
      <div class="v2c-text-grid">
        <div class="v2-card v2c-text-card"><h3>基础信息</h3>${shortSlots.map(renderField).join('')}</div>
        <div class="v2-card v2c-text-card"><h3>人物传记与台词</h3>${longSlots.map(renderField).join('')}</div>
      </div>
      <div class="v2-toolbar">
        <button type="button" class="v2-btn primary" data-v2c="saveTexts">${I().check}保存文案</button>
        <span class="v2-muted" style="font-size:12.5px">留空的字段会在游戏里沿用原版文案</span>
      </div>
    </div>`;
  }

  function layoutWorkbenchHtml(p, m) {
    const L = field(m, 'layout') || {};
    const px = Number(field(L, 'pivotX') ?? 0.5);
    const py = Number(field(L, 'pivotY') ?? 0.1);
    const ppu = Number(field(L, 'pixelsPerUnit') ?? 100);
    const sc = Number(field(L, 'scale') ?? 1);
    const anims = field(m, 'animations') || {};
    const images = field(m, 'images') || {};
    let spritePath = (field(anims.Idle, 'frames') || [])[0] || '';
    if (!spritePath) {
      for (const a of Object.values(anims)) {
        const f = field(a, 'frames');
        if (f?.length) { spritePath = f[0]; break; }
      }
    }
    if (!spritePath) spritePath = images.Character || images.RolePhoto || '';

    const slider = (k, label, hint, min, max, step, val) => `<div class="v2-field">
      <label>${label}</label><small>${hint}</small>
      <div class="v2c-slider-row">
        <input type="range" data-v2c-layout-range="${k}" min="${min}" max="${max}" step="${step}" value="${esc(val)}">
        <input type="number" data-v2c-layout="${k}" min="${min}" max="${max}" step="${step}" value="${esc(val)}">
      </div>
    </div>`;

    return `<div class="v2c-layout-wb">
      <div class="v2c-layout-grid">
        <div class="v2-card v2c-layout-form">
          <p class="v2-muted" style="margin:0 0 14px">控制人物在地图上的位置和大小，不影响碰撞与移动。拖动滑块可在右侧实时预览脚底锚点。</p>
          ${slider('PivotX', '脚底锚点 X', '0～1，0.5 是水平正中', 0, 1, 0.01, px)}
          ${slider('PivotY', '脚底锚点 Y', '0～1，从画布底部往上算', 0, 1, 0.01, py)}
          ${slider('PixelsPerUnit', '每单位像素 PPU', '数值越大，人物在地图上显得越小', 1, 10000, 1, ppu)}
          ${slider('Scale', '人物缩放', '乘在 PPU 上，1 = 原大小', 0.01, 20, 0.01, sc)}
          <div class="v2-toolbar" style="margin:6px 0 0">
            <button type="button" class="v2-btn primary" data-v2c="saveLayout">${I().check}保存布局</button>
            <button type="button" class="v2-btn line" data-v2c="layoutReset">恢复默认值</button>
          </div>
        </div>
        <div class="v2-card v2c-layout-preview-card">
          <div class="v2c-stage-controls">
            <b style="font-size:14px">脚底锚点与缩放预览</b>
            <div class="v2-seg">${backdropBtns()}</div>
          </div>
          <div class="v2c-layout-stage v2c-stage-bg bg-${C.backdrop}">
            <div class="v2c-layout-axis-x" title="地图地面参考线"></div>
            <div class="v2c-layout-axis-y" title="人物中心线"></div>
            ${spritePath
              ? `<img id="v2cLayoutSprite" class="v2c-layout-sprite" src="${esc(imageUrl(C.pkg, spritePath))}" alt="布局预览">`
              : '<div id="v2cLayoutSprite" class="v2c-layout-placeholder">无精灵图占位</div>'}
            <div class="v2c-layout-anchor" title="脚底锚点"></div>
          </div>
          <div id="v2cLayoutReadout" class="v2c-layout-readout"></div>
        </div>
      </div>
      <details class="v2-card"><summary><div class="t"><b>完整清单（高级）</b><small>直接编辑 JSON：原精灵名映射、自定义资源地址等</small></div>${I().down}</summary>
        <div style="padding:0 18px 16px"><textarea id="v2cManifest" class="v2-code" spellcheck="false">${esc(JSON.stringify(m, null, 2))}</textarea>
        <button type="button" class="v2-btn line" data-v2c="saveManifest" style="margin-top:8px">保存清单</button></div></details>
    </div>`;
  }

  function pkgHtml() {
    const p = pkgOf(C.pkg);
    if (!p) { C.pkg = null; return C.scheme ? schemeHtml() : listHtml(); }
    const m = field(p, 'manifest') || {}, back = C.scheme ? schemeOf(C.scheme) : null;
    const tabs = [['images', '图片'], ['anim', '动画'], ['text', '文案'], ['layout', '布局']]
      .map(([k, l]) => `<button type="button" class="${C.pkgTab === k ? 'on' : ''}" data-v2c-ptab="${k}">${l}</button>`).join('');
    const crumb = `<div class="v2-crumb"><button data-v2c="v2cBack">自定义</button>${I().right}${back ? `<button data-v2c="pkgBack">${esc(field(field(back, 'scheme'), 'name'))}</button>${I().right}` : ''}<span class="cur">${esc(pkgName(p))}</span></div>`;

    const images = field(m, 'images') || {};
    const allImgSlots = [...(data()?.imageSlots || []), ...Object.keys(images).filter(s => s.startsWith('asset:'))];
    const customImgCount = allImgSlots.filter(s => images[s]).length;
    const animCount = Object.values(field(m, 'animations') || {}).filter(a => (field(a, 'frames') || []).length > 0).length;
    const textCount = Object.values(field(m, 'texts') || {}).filter(Boolean).length;

    let body;
    if (field(p, 'error')) {
      body = `<div class="v2-notice">${I().info}<span style="flex:1">${esc(field(p, 'error'))}</span><button class="v2-btn line" data-v2c="pkgOpen">打开目录修复</button></div>`;
    } else if (C.pkgTab === 'images') {
      body = imagesWorkbenchHtml(p, m);
    } else if (C.pkgTab === 'anim') {
      body = animWorkbenchHtml(m);
    } else if (C.pkgTab === 'text') {
      body = textWorkbenchHtml(m);
    } else {
      body = layoutWorkbenchHtml(p, m);
    }

    return `<div class="v2-head">${crumb}<span class="v2-top-spacer"></span>
        <div class="v2c-head-actions">
          <button type="button" class="v2-btn line" data-v2c="pkgExport" ${field(p, 'error') ? 'disabled' : ''}>${I().download}导出 ZIP</button>
          <button type="button" class="v2-btn line" data-v2c="pkgOpen">${I().folder}打开目录</button>
          <button type="button" class="v2-icon-btn" data-v2c="pkgMenu" data-v2menu title="更多">${I().more}</button>
        </div>
      </div>
      <div class="v2c-pkg-meta">
        <span>${esc(heroName(field(m, 'heroId')))}${field(m, 'author') ? ' · 作者 ' + esc(field(m, 'author')) : ''} · 改完后完全退出并重启游戏生效</span>
        <span class="v2c-stat-pill">图片 <b>${customImgCount}</b> / ${allImgSlots.length}</span>
        <span class="v2c-stat-pill">动画 <b>${animCount}</b></span>
        <span class="v2c-stat-pill">文案 <b>${textCount}</b></span>
      </div>
      <div class="v2-tabs" style="margin-bottom:14px">${tabs}</div>${body}`;
  }

  /* ---------- 就地同步辅助（不整页重绘） ---------- */
  function bindInspectorImgMeasure() {
    const img = $('v2cInspectImg'), actual = $('v2cInspectActual');
    if (!img || !actual) return;
    const update = () => {
      if (img.naturalWidth > 0) actual.textContent = `${img.naturalWidth} × ${img.naturalHeight} px`;
    };
    if (img.complete) update();
    else img.addEventListener('load', update, { once: true });
    img.addEventListener('error', () => { actual.textContent = '加载失败'; }, { once: true });
  }

  function refreshInspectorInPlace() {
    const p = pkgOf(C.pkg); if (!p) return;
    const m = field(p, 'manifest') || {};
    document.querySelectorAll('#v2Skins [data-v2c-slot]').forEach(btn => {
      const on = btn.dataset.v2cSlot === C.slot;
      btn.classList.toggle('is-selected', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    const box = $('v2cInspector');
    if (box) {
      box.innerHTML = inspectorHtml(C.pkg, m, C.slot);
      bindInspectorImgMeasure();
    }
  }

  function syncAnimFrame() {
    const p = pkgOf(C.pkg); if (!p) return;
    const anims = field(field(p, 'manifest'), 'animations') || {};
    const an = anims[C.action], frames = field(an, 'frames') || [];
    if (!frames.length) return;
    C.frame = (C.frame + frames.length) % frames.length;
    const img = $('v2cFrame');
    if (img) {
      img.src = imageUrl(C.pkg, frames[C.frame]);
      img.alt = `${C.action} 第 ${C.frame + 1} 帧`;
      img.classList.toggle('is-pixel', C.pixelAnim);
    }
    const ms = (field(an, 'durationsMs') || [])[C.frame] || 1000 / (Number(field(an, 'fps')) || 15);
    const info = $('v2cFrameInfo');
    if (info) info.textContent = `${C.action} · 第 ${C.frame + 1} / ${frames.length} 帧 · ${Math.round(ms)} ms`;
    const seek = $('v2cFrameSeek');
    if (seek) seek.value = String(C.frame);
    document.querySelectorAll('#v2Skins [data-v2c-frame]').forEach(b => {
      const on = Number(b.dataset.v2cFrame) === C.frame;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
      if (on && !C.timer) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }

  function syncLayoutPreview() {
    const sprite = $('v2cLayoutSprite');
    const readout = $('v2cLayoutReadout');
    if (!sprite) return;
    const getVal = (k, def) => {
      const el = document.querySelector(`#v2Skins [data-v2c-layout="${k}"]`);
      const n = Number(el?.value);
      return Number.isFinite(n) ? n : def;
    };
    const px = Math.min(1, Math.max(0, getVal('PivotX', 0.5)));
    const py = Math.min(1, Math.max(0, getVal('PivotY', 0.1)));
    const ppu = Math.min(10000, Math.max(1, getVal('PixelsPerUnit', 100)));
    const sc = Math.min(20, Math.max(0.01, getVal('Scale', 1)));
    const ratio = sc * (100 / ppu);
    const visualScale = Math.min(3.5, Math.max(0.12, ratio));
    sprite.style.transformOrigin = `${(px * 100).toFixed(2)}% ${((1 - py) * 100).toFixed(2)}%`;
    sprite.style.transform = `translate(${(-px * 100).toFixed(2)}%, ${(py * 100).toFixed(2)}%) scale(${visualScale.toFixed(3)})`;
    if (readout) {
      const clampedNote = ratio !== visualScale ? '（预览比例已钳位）' : '';
      readout.innerHTML = `<span>锚点 (${px.toFixed(2)}, ${py.toFixed(2)})</span><span>等效倍率 ${ratio.toFixed(2)}×${clampedNote}</span>`;
    }
  }

  function applyBackdrop(next) {
    C.backdrop = next;
    document.querySelectorAll('#v2Skins .v2c-stage-bg').forEach(el => {
      el.classList.remove('bg-check', 'bg-dark', 'bg-light');
      el.classList.add('bg-' + next);
    });
    document.querySelectorAll('#v2Skins [data-v2c-backdrop]').forEach(btn => {
      btn.classList.toggle('on', btn.dataset.v2cBackdrop === next);
    });
  }

  function afterRender() {
    if (!C.pkg) return;
    if (C.pkgTab === 'images') {
      bindInspectorImgMeasure();
      const sfw = $('v2cSfwDetails');
      if (sfw) sfw.addEventListener('toggle', () => { C.sfwOpen = sfw.open; });
    } else if (C.pkgTab === 'layout') {
      syncLayoutPreview();
    }
  }

  function saveManifest(msg) {
    const p = pkgOf(C.pkg); if (!p) return;
    sendPkg('characterSkinsSave', { manifest: field(p, 'manifest') });
    if (msg) toast(msg);
  }

  // 按每帧时长（durationsMs，没有就按 FPS）逐帧换图；不循环的动作播到最后一帧停
  function playTick() {
    const anims = field(field(pkgOf(C.pkg), 'manifest'), 'animations') || {}, an = anims[C.action], frames = field(an, 'frames') || [];
    if (!frames.length) return stopAnim();
    const ms = (field(an, 'durationsMs') || [])[C.frame] || 1000 / (Number(field(an, 'fps')) || 15);
    C.timer = setTimeout(() => {
      if (C.frame === frames.length - 1 && field(an, 'loop') === false) { stopAnim(); return VS().render(); }
      C.frame = (C.frame + 1) % frames.length;
      syncAnimFrame();
      playTick();
    }, ms);
  }

  /* ---------- 操作 ---------- */
  function openPkg(id) {
    stopAnim();
    C.pkg = id; C.pkgTab = 'images'; C.slot = null; C.imgFilter = 'all'; C.action = 'Idle'; C.frame = 0;
    if (CSK()) CSK().selected = id;
    VS().render();
  }

  const actions = {
    addMenu: el => U().openMenu(el, [
      { label: '新建方案…', icon: I().plus, fn: () => VS().metaForm({ title: '新建角色方案', ok: '创建',
        fields: [{ key: 'name', label: '方案名称', required: true, hint: '先给搭配起个名字，之后再添加人物皮肤' }],
        onOk: v => { const id = 'scheme-' + crypto.randomUUID(); C.pendingScheme = id; if (CSM()) CSM().pending = id; post({ type: 'characterSchemesCreate', id, name: v.name }); } }) },
      { label: '导入方案 ZIP…', icon: I().upload, fn: () => post({ type: 'characterSchemesImport' }) },
    ]),
    install: () => post({ type: 'characterSkinsInstall' }),
    pkgImportMenu: el => U().openMenu(el, [
      { label: '导入皮肤包 ZIP…', icon: I().upload, fn: () => post({ type: 'characterSkinsImport', id: '' }) },
      { label: '导入旧式皮肤包…', icon: I().upload, fn: () => post({ type: 'characterSkinsImportLegacy', id: '' }) },
    ]),
    folderMenu: el => U().openMenu(el, [
      { label: '方案目录', icon: I().folder, fn: () => post({ type: 'characterSchemesOpen', id: '' }) },
      { label: '皮肤包目录', icon: I().folder, fn: () => post({ type: 'characterSkinsOpen', id: '' }) },
    ]),
    v2cBack: () => { stopAnim(); C.scheme = null; C.pkg = null; VS().render(); },
    pkgBack: () => { stopAnim(); C.pkg = null; VS().render(); },
    toggleActive: () => { const p = schemeOf(C.scheme); post({ type: 'characterSchemesActive', id: field(p, 'active') ? '' : C.scheme }); },
    openSchemeFolder: () => post({ type: 'characterSchemesOpen', id: C.scheme }),
    addHero: () => openWizard(null),
    schemeMenu: el => {
      const p = schemeOf(C.scheme), s = field(p, 'scheme'), err = field(p, 'error');
      U().openMenu(el, [
        { label: '编辑方案信息…', icon: I().sliders, disabled: !!err, fn: () => VS().metaForm({ title: '编辑方案信息', ok: '保存',
          fields: [{ key: 'name', label: '方案名称', required: true, value: field(s, 'name') }, { key: 'author', label: '作者', value: field(s, 'author') }, { key: 'description', label: '简介', multiline: true, value: field(s, 'description') }],
          onOk: v => post({ type: 'characterSchemesUpdateMetadata', id: C.scheme, name: v.name, author: v.author, description: v.description }) }) },
        { label: '导入人物包…', icon: I().upload, disabled: !!err, fn: () => post({ type: 'characterSchemesImportPackage', id: C.scheme }) },
        { label: '导出方案 ZIP', icon: I().download, disabled: !!err, fn: () => post({ type: 'characterSchemesExport', id: C.scheme }) },
        { label: '打开方案目录', icon: I().folder, fn: () => post({ type: 'characterSchemesOpen', id: C.scheme }) },
        '-',
        { label: '删除方案…', icon: I().trash, fn: () => U().confirmDelete({
          title: `删除角色方案「${esc(field(s, 'name') || C.scheme)}」？`,
          lines: [`方案和里面 <b>${peopleCount(p)} 个人物</b>的搭配会被移到方案目录的 <b>.deleted</b> 文件夹`, '方案用到的自定义皮肤包会保留',
            field(p, 'active') && '这是<b>已启用</b>的方案，删除后重启游戏生效'],
          onOk: () => { post({ type: 'characterSchemesDelete', id: C.scheme }); C.scheme = null; VS().render(); } }) },
      ]);
    },
    pkgOpen: () => sendPkg('characterSkinsOpen'),
    pkgExport: () => sendPkg('characterSkinsExport'),
    pkgMenu: el => {
      const p = pkgOf(C.pkg), users = schemes().filter(s => rulesOf(s).some(r => field(r, 'customPackageId') === C.pkg));
      U().openMenu(el, [
        { label: '导出皮肤包 ZIP', icon: I().download, disabled: !!field(p, 'error'), fn: () => sendPkg('characterSkinsExport') },
        { label: '打开目录', icon: I().folder, fn: () => sendPkg('characterSkinsOpen') },
        '-',
        { label: '删除皮肤包…', icon: I().trash, fn: () => U().confirmDelete({
          title: `删除人物皮肤包「${esc(pkgName(p))}」？`,
          lines: ['皮肤包会被停用，并移到皮肤目录的 <b>.deleted</b> 文件夹', '想留个备份，先在 ⋯ 里「导出皮肤包 ZIP」',
            users.length && `有 <b>${users.length} 个方案</b>用到它：${users.map(s => '「' + esc(field(field(s, 'scheme'), 'name')) + '」').join('')}，这些方案里的对应人物要重新配置`],
          onOk: () => { stopAnim(); post({ type: 'characterSkinsDelete', id: C.pkg }); C.pkg = null; VS().render(); } }) },
      ]);
    },
    slotPick: () => {
      if (!C.slot || C.slot.startsWith('asset:')) return;
      sendPkg('characterSkinsImage', { slot: C.slot });
    },
    slotClear: () => {
      if (!C.slot) return;
      const images = field(field(pkgOf(C.pkg), 'manifest'), 'images') || {};
      if (!images[C.slot]) return;
      delete images[C.slot];
      saveManifest(`「${slotLabel(C.slot)}」已恢复原版`);
    },
    animImport: () => {
      const a = (field(field(pkgOf(C.pkg), 'manifest'), 'animations') || {})[C.action];
      sendPkg('characterSkinsFrames', { action: C.action, fps: Number(field(a, 'fps')) || 15, loop: field(a, 'loop') !== false });
    },
    animPlay: () => {
      if (C.timer) stopAnim(); else playTick();
      const txt = $('v2cPlayText');
      if (txt) txt.textContent = C.timer ? '停止' : '播放';
      else VS().render();
    },
    animPrev: () => { stopAnim(); C.frame--; syncAnimFrame(); const txt = $('v2cPlayText'); if (txt) txt.textContent = '播放'; },
    animNext: () => { stopAnim(); C.frame++; syncAnimFrame(); const txt = $('v2cPlayText'); if (txt) txt.textContent = '播放'; },
    animReplaceFrame: () => { stopAnim(); sendPkg('characterSkinsFrame', { action: C.action, index: C.frame }); },
    animPixel: el => {
      C.pixelAnim = !C.pixelAnim;
      el.classList.toggle('primary', C.pixelAnim);
      el.classList.toggle('line', !C.pixelAnim);
      $('v2cFrame')?.classList.toggle('is-pixel', C.pixelAnim);
      document.querySelectorAll('#v2Skins .v2c-frame-box img').forEach(img => img.classList.toggle('is-pixel', C.pixelAnim));
    },
    animMenu: el => {
      U().openMenu(el, [
        { label: `替换第 ${C.frame + 1} 帧…`, icon: I().upload, fn: () => { stopAnim(); sendPkg('characterSkinsFrame', { action: C.action, index: C.frame }); } },
        '-',
        { label: '恢复原版动作…', icon: I().refresh, fn: () => U().confirmDelete({ title: `恢复「${esc(C.action)}」原版动作？`, ok: '恢复',
          lines: ['会移除这个动作的自制帧和原精灵映射', '重启游戏后恢复原动作'], onOk: () => { stopAnim(); sendPkg('characterSkinsClearAction', { action: C.action }); } }) },
      ]);
    },
    saveTexts: () => {
      const m = field(pkgOf(C.pkg), 'manifest'), texts = ensure(m, 'texts');
      document.querySelectorAll('[data-v2c-text]').forEach(t => { const v = t.value; if (v) texts[t.dataset.v2cText] = v; else delete texts[t.dataset.v2cText]; });
      saveManifest('文案已保存');
    },
    layoutReset: () => {
      const defs = { PivotX: 0.5, PivotY: 0.1, PixelsPerUnit: 100, Scale: 1 };
      Object.entries(defs).forEach(([k, v]) => {
        const n = document.querySelector(`#v2Skins [data-v2c-layout="${k}"]`);
        const r = document.querySelector(`#v2Skins [data-v2c-layout-range="${k}"]`);
        if (n) n.value = String(v);
        if (r) r.value = String(v);
      });
      syncLayoutPreview();
    },
    saveLayout: () => {
      const inputs = [...document.querySelectorAll('[data-v2c-layout]')];
      const bad = inputs.find(i => !(Number(i.value) >= Number(i.min) && Number(i.value) <= Number(i.max)));
      if (bad) return toast(`${bad.closest('.v2-field').querySelector('label').textContent} 超出范围（${bad.min}～${bad.max}）`);
      const L = ensure(field(pkgOf(C.pkg), 'manifest'), 'layout');
      inputs.forEach(i => { const k = i.dataset.v2cLayout; L[Object.hasOwn(L, k) ? k : k[0].toLowerCase() + k.slice(1)] = Number(i.value); });
      saveManifest('布局已保存');
    },
    saveManifest: () => {
      try { sendPkg('characterSkinsSave', { manifest: JSON.parse($('v2cManifest').value) }); toast('清单已保存'); }
      catch (e) { toast('清单 JSON 无效：' + e.message); }
    },
  };

  document.addEventListener('click', ev => {
    const t = ev.target;
    const wz = t.closest?.('[data-v2c-wz]');
    if (wz && C.wiz) {
      if (wz.disabled) return;
      const r = wizActs[wz.dataset.v2cWz]?.(wz.dataset.v);
      if (r !== 'stop') drawWizard();
      return;
    }
    if (!t.closest?.('#v2Skins')) return;
    let el;
    if ((el = t.closest('[data-v2c]'))) { if (!el.disabled) actions[el.dataset.v2c]?.(el); return; }
    if ((el = t.closest('[data-v2c-rule]'))) { ev.stopPropagation(); return openWizard(el.dataset.v2cRule); }
    if ((el = t.closest('[data-v2c-scheme]'))) { C.scheme = el.dataset.v2cScheme; if (CSM()) CSM().selected = C.scheme; return VS().render(); }
    if ((el = t.closest('[data-v2c-pkg]'))) return openPkg(el.dataset.v2cPkg);
    if ((el = t.closest('[data-v2c-ptab]'))) { stopAnim(); C.pkgTab = el.dataset.v2cPtab; return VS().render(); }
    if ((el = t.closest('[data-v2c-img-filter]'))) { C.imgFilter = el.dataset.v2cImgFilter; return VS().render(); }
    if ((el = t.closest('[data-v2c-backdrop]'))) return applyBackdrop(el.dataset.v2cBackdrop);
    if ((el = t.closest('[data-v2c-action]'))) { stopAnim(); C.action = el.dataset.v2cAction; C.frame = 0; return VS().render(); }
    if ((el = t.closest('[data-v2c-frame]'))) { stopAnim(); C.frame = Number(el.dataset.v2cFrame); const txt = $('v2cPlayText'); if (txt) txt.textContent = '播放'; return syncAnimFrame(); }
    if ((el = t.closest('[data-v2c-slot]'))) { C.slot = el.dataset.v2cSlot; return refreshInspectorInPlace(); }
  });

  document.addEventListener('dblclick', ev => {
    const t = ev.target;
    if (!t.closest?.('#v2Skins') || !C.pkg) return;
    const slotBtn = t.closest('[data-v2c-slot]');
    if (slotBtn) {
      const slot = slotBtn.dataset.v2cSlot;
      C.slot = slot;
      if (!slot.startsWith('asset:')) sendPkg('characterSkinsImage', { slot });
      return;
    }
    const frameBtn = t.closest('[data-v2c-frame]');
    if (frameBtn) {
      stopAnim();
      C.frame = Number(frameBtn.dataset.v2cFrame);
      sendPkg('characterSkinsFrame', { action: C.action, index: C.frame });
    }
  });

  document.addEventListener('input', ev => {
    const t = ev.target;
    if (!t.closest?.('#v2Skins') || !C.pkg) return;
    if (t.id === 'v2cFrameSeek') {
      stopAnim();
      C.frame = Number(t.value);
      const txt = $('v2cPlayText'); if (txt) txt.textContent = '播放';
      return syncAnimFrame();
    }
    if (t.dataset?.v2cText) {
      const counter = document.querySelector(`#v2Skins [data-v2c-tcount="${CSS.escape(t.dataset.v2cText)}"]`);
      if (counter) counter.textContent = `${t.value.length} 字`;
      return;
    }
    if (t.dataset?.v2cLayoutRange) {
      const num = document.querySelector(`#v2Skins [data-v2c-layout="${t.dataset.v2cLayoutRange}"]`);
      if (num) num.value = t.value;
      return syncLayoutPreview();
    }
    if (t.dataset?.v2cLayout) {
      const rng = document.querySelector(`#v2Skins [data-v2c-layout-range="${t.dataset.v2cLayout}"]`);
      if (rng) rng.value = t.value;
      return syncLayoutPreview();
    }
  });

  document.addEventListener('change', ev => {
    const t = ev.target;
    if (!t.closest?.('#v2Skins') || !C.pkg) return;
    const anims = ensure(field(pkgOf(C.pkg), 'manifest') || {}, 'animations'), a = anims[C.action];
    if (!a) return;
    if (t.id === 'v2cFps') {
      const v = Number(t.value);
      if (!(v >= 1 && v <= 120)) { t.value = Number(field(a, 'fps')) || 15; return toast('FPS 要在 1～120 之间'); }
      a[Object.hasOwn(a, 'Fps') ? 'Fps' : 'fps'] = v; saveManifest(`FPS ${v} 已保存`);
    }
    if (t.id === 'v2cLoop') { a[Object.hasOwn(a, 'Loop') ? 'Loop' : 'loop'] = t.checked; saveManifest(t.checked ? '已设为循环播放' : '已设为单次播放'); }
  });

  // 接管原版：数据回来时重画；新建的皮肤包要打开编辑器时，打开新编辑器而不是原版的
  document.addEventListener('DOMContentLoaded', () => {
    const csm = CSM(), csk = CSK();
    if (!csm || !csk || !window.V2Skins) return;
    const dlg = $('characterCreateDialog'); if (dlg) document.body.appendChild(dlg);
    const origRender = csm.render;
    csm.render = function (payload) {
      const r = origRender.call(this, payload);
      if (C.pendingScheme && schemeOf(C.pendingScheme)) { C.scheme = C.pendingScheme; C.pendingScheme = null; }
      VS().render();
      return r;
    };
    const origSaved = csm.saved;
    csm.saved = function (payload) {
      const r = origSaved.call(this, payload);
      if (C.wiz?.saving) {
        if (payload?.success) { U().closeModal(); C.wiz = null; toast('已保存，完全退出并重启游戏后生效'); }
        else { C.wiz.saving = false; C.wiz.error = payload?.error || '保存失败'; drawWizard(); }
      }
      return r;
    };
    csm.editPackage = function (id) { this.selected = C.scheme || this.selected; openPkg(id); };
    window.V2Chars = {
      html: () => (C.pkg ? pkgHtml() : C.scheme ? schemeHtml() : listHtml()),
      motionKey: () => JSON.stringify([C.scheme, C.pkg, C.pkgTab]),
      afterRender,
    };
    VS().render();
  });
})();
