// workshop/module.js - Mod market (community catalog) page logic
// workshop.js - Mod market (community catalog) page logic
(function () {
  'use strict';

  // 排序：默认「最近更新」，并记住用户选过的方式（只接受这三个值）
  const SORT_KEY = 'workshop_sort';
  const SORT_VALUES = ['updated', 'downloads', 'name'];
  const DEFAULT_SORT = 'updated';
  function savedSort() {
    try {
      const value = localStorage.getItem(SORT_KEY);
      return SORT_VALUES.includes(value) ? value : DEFAULT_SORT;
    } catch {
      return DEFAULT_SORT;
    }
  }
  function rememberSort(value) {
    try { localStorage.setItem(SORT_KEY, value); } catch { /* 存不了只影响下次 */ }
  }

  const state = {
    initialized: false,
    loaded: false,
    loading: false,
    baseUrl: '',
    items: [],
    total: 0,
    page: 1,
    pages: 1,
    tags: [],
    query: '',
    tag: '',
    sort: savedSort(),
    viewMode: localStorage.getItem('workshop_view_mode') || 'list',
    statusFilter: 'all',
    catalog: 'mods',
    resourceTypes: [],
    resourceType: '',
    rating: '',
    downloadThreads: 8,
    detail: null,
    detailKind: 'mod',
    detailId: '',
    detailTab: 'details',
    detailError: '',
    listScrollTop: 0,
    pendingListScroll: null,
    mdCache: new Map(),
    installingId: '',
    installingKind: 'mod',
    installName: '',
    installVersion: '',
    installStatus: '',
    installMessage: '',
    installPhase: '',
    progress: null,
    pendingPage: 0,
    consent: 'unknown',
    externalMod: null,
    externalResource: null,
    lastInstalledJump: null,
    details: new Map(),
    resourceDetails: new Map()
  };

  const t = (key, params) => (window.i18n ? window.i18n.t(key, params) : key);

  function formatBytes(bytes) {
    const value = Number(bytes || 0);
    if (value <= 0) return '—';
    if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
    if (value >= 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${value} B`;
  }

  function formatDate(value) {
    return fmtMinute(value);
  }

  function compareVersions(left, right) {
    const parts = value => {
      const result = [0, 0, 0];
      String(value || '').split('.').slice(0, 3).forEach((segment, index) => {
        const parsed = parseInt(segment, 10);
        result[index] = Number.isFinite(parsed) ? parsed : 0;
      });
      return result;
    };
    const a = parts(left);
    const b = parts(right);
    for (let index = 0; index < 3; index += 1) {
      if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1;
    }
    return 0;
  }

  const permissionLabels = [
    [1, 'workshop.perm_state'],
    [2, 'workshop.perm_action'],
    [4, 'workshop.perm_speed'],
    [8, 'workshop.perm_files'],
    [16, 'workshop.perm_modify'],
    [32, 'workshop.perm_camera'],
    [64, 'workshop.perm_input'],
    [128, 'workshop.perm_ui'],
    [256, 'workshop.perm_file_system'],
    [512, 'workshop.perm_network'],
    [1024, 'workshop.perm_debug']
  ];

  function describePermissions(mask) {
    if (!mask) return [];
    return permissionLabels.filter(([bit]) => (mask & bit) !== 0).map(([, key]) => t(key));
  }

  // 平台声明只做标注：单平台时给一句提示，双平台/未声明返回空（不刷屏）。
  function describePlatforms(platforms) {
    const declared = Array.isArray(platforms) ? platforms : [];
    const known = [];
    for (const raw of declared) {
      const value = String(raw || '').trim().toLowerCase();
      if ((value === 'windows' || value === 'android') && !known.includes(value)) known.push(value);
    }
    if (known.length !== 1) return '';
    return known[0] === 'windows' ? t('workshop.platform_windows_only') : t('workshop.platform_android_only');
  }

  function notice(text, kind) {
    const node = $('workshopNotice');
    if (!node) return;
    node.className = `workshop-notice${kind ? ` is-${kind}` : ''}`;
    node.innerHTML = text;
    node.classList.remove('hidden');
  }

  function hideNotice() {
    $('workshopNotice')?.classList.add('hidden');
  }

  function actionFor(item) {
    if (state.catalog === 'resources' && window.WorkshopResources) {
      return window.WorkshopResources.actionForResource(item, { t, compareVersions });
    }
    if (item.builtIn) {
      return { label: t('workshop.builtin'), disabled: true, chip: 'builtin' };
    }

    const installed = item.installedVersion || '';
    const latest = item.latestVersion || '';

    if (!installed) {
      return {
        label: t('workshop.install_version', { version: latest }),
        install: true,
        version: latest
      };
    }

    const comparison = compareVersions(installed, latest);
    if (comparison < 0) {
      return {
        label: t('workshop.update_version', { version: latest }),
        install: true,
        version: latest,
        upgrade: true
      };
    }

    return { label: t('workshop.installed_version', { version: installed }), disabled: true };
  }

  function chipFor(item) {
    if (item.builtIn) {
      return `<span class="workshop-chip is-builtin">${esc(t('workshop.builtin'))}</span>`;
    }
    if (!item.installedVersion) return '';
    if (item.enabled === false) {
      return `<span class="workshop-chip is-off">${esc(t('workshop.chip_disabled'))}</span>`;
    }
    return `<span class="workshop-chip is-installed">${esc(
      t('workshop.chip_installed', { version: item.installedVersion })
    )}</span>`;
  }

  function progressLabel(progress) {
    if (window.WorkshopResources?.formatProgressDetail) {
      return window.WorkshopResources.formatProgressDetail(progress, t, formatBytes);
    }
    if (!progress) return '';
    if (progress.phase === 'prepare') return t('workshop.preparing');
    if (progress.phase === 'verify') return t('workshop.verifying');
    if (progress.phase === 'install') return t('workshop.installing');
    if (progress.percent !== null && progress.percent !== undefined) {
      return t('workshop.downloading_percent', { percent: progress.percent });
    }
    return t('workshop.downloading');
  }

  function progressPercent(progress) {
    if (!progress) return null;
    if (progress.phase !== 'download') return null;
    return typeof progress.percent === 'number' ? progress.percent : null;
  }

  // ============================== 安装进度浮窗 ==============================

  function installDisplayName(id) {
    const fromList = state.items.find(item => item.id === id);
    if (fromList?.name) return fromList.name;
    if (state.detail?.id === id && state.detail.name) return state.detail.name;
    return id;
  }

  function installToastText(progress) {
    return progressLabel(progress);
  }

  function renderInstallToast() {
    const toast = $('workshopInstallToast');
    if (!toast) return;

    const status = state.installStatus;
    if (!status) {
      toast.classList.remove('show');
      toast.setAttribute('aria-hidden', 'true');
      return;
    }

    const running = status === 'running';
    const failed = status === 'failed';
    const done = status === 'success';
    const cancelled = status === 'cancelled';
    const phase = running ? state.progress?.phase || state.installPhase || 'prepare' : state.installPhase;
    const activeIndex = phase === 'install' ? 2 : phase === 'verify' ? 1 : 0;
    const percent = running ? progressPercent(state.progress) : done ? 100 : null;

    toast.classList.add('show');
    toast.removeAttribute('aria-hidden');
    toast.classList.toggle('is-done', done);
    toast.classList.toggle('is-error', failed);
    toast.classList.toggle('is-cancelled', cancelled);

    const title = $('workshopInstallTitle');
    if (title) title.textContent = t('workshop.install_toast_title', { name: state.installName || state.installingId });

    const subtitle = $('workshopInstallSubtitle');
    if (subtitle) {
      subtitle.textContent = state.installVersion ? `v${state.installVersion}` : '';
      subtitle.hidden = !state.installVersion;
    }

    const percentNode = $('workshopInstallPercent');
    if (percentNode) percentNode.textContent = done ? '100%' : percent !== null ? `${percent}%` : '';

    const steps = document.querySelectorAll('#workshopInstallSteps li');
    steps.forEach((li, index) => {
      li.classList.toggle('is-done', done || (running && index < activeIndex));
      li.classList.toggle('is-active', running && index === activeIndex);
      li.classList.toggle('is-error', failed && index === activeIndex);
      const label = li.querySelector('.wit-label');
      if (label) {
        label.textContent = t(
          index === 0
            ? 'workshop.install_step_download'
            : index === 1
              ? 'workshop.install_step_verify'
              : 'workshop.install_step_install'
        );
      }
    });

    const bar = $('workshopInstallBar');
    if (bar) {
      bar.style.width = done ? '100%' : percent !== null ? `${percent}%` : failed ? '100%' : '35%';
      bar.parentElement?.classList.toggle('is-indeterminate', running && percent === null);
    }

    const text = $('workshopInstallText');
    if (text) {
      text.textContent = running
        ? installToastText(state.progress)
        : done
          ? t('workshop.install_done')
          : cancelled
            ? t('workshop.cancelled')
            : state.installMessage || t('workshop.install_failed');
    }

    const cancelBtn = $('workshopInstallCancel');
    if (cancelBtn) {
      const canCancel = running && (phase === 'prepare' || phase === 'download');
      cancelBtn.classList.toggle('hidden', !canCancel);
    }

    window.Icons?.hydrate(toast);
  }

  function scheduleInstallToastHide(delay) {
    clearTimeout(scheduleInstallToastHide._timer);
    scheduleInstallToastHide._timer = window.setTimeout(() => {
      state.installStatus = '';
      renderInstallToast();
    }, delay);
  }

  function coverMarkup(item) {
    if (item.coverUrl) {
      return `<img src="${esc(item.coverUrl)}" alt="" loading="lazy" />`;
    }
    const initials = String(item.name || item.id || '?').slice(0, 2);
    return `<span class="workshop-cover-fallback">${esc(initials)}</span>`;
  }

  function rowMarkup(item) {
    return `
      <article class="workshop-row" data-mod-id="${esc(item.id)}">
        <div class="workshop-row-thumb">
          ${coverMarkup(item)}
        </div>
        <div class="workshop-row-main">
          <div class="workshop-row-header">
            <h3 class="workshop-row-title" title="${esc(item.name)}">${esc(item.name)}</h3>
            <span class="workshop-version">v${esc(item.latestVersion)}</span>
            ${chipFor(item)}
            ${item.featured ? `<span class="workshop-featured" style="position:static;padding:2px 8px;font-size:10.5px;">${esc(t('workshop.featured'))}</span>` : ''}
          </div>
          <p class="workshop-row-desc">${esc(item.summary || t('workshop.no_summary'))}</p>
          <div class="workshop-row-meta">
            <span>${esc(item.author || t('workshop.anonymous'))}</span>
            <span aria-hidden="true">·</span>
            <span>${formatBytes(item.sizeBytes)}</span>
            <span aria-hidden="true">·</span>
            <span>${t('workshop.downloads_short', { count: fmt(item.downloads) })}</span>
            ${
              item.tags && item.tags.length
                ? `<div class="workshop-row-tags">${item.tags.slice(0, 3).map(tag => `<span>${esc(tag)}</span>`).join('')}</div>`
                : ''
            }
          </div>
          ${window.StickerModule?.placeholder ? window.StickerModule.placeholder(item.id) : ''}
        </div>
        <div class="workshop-row-actions">
          <div class="workshop-row-progress" hidden><span></span></div>
          <button class="secondary-btn workshop-install-btn" data-role="action" type="button"></button>
        </div>
      </article>
    `;
  }

  function filterItems(items) {
    if (!Array.isArray(items)) return [];
    const status = state.statusFilter || 'all';
    if (status === 'all') return items;

    return items.filter(item => {
      const isBuiltIn = !!item.builtIn;
      const installed = item.installedVersion || '';
      const latest = item.latestVersion || '';
      const isInstalled = !!installed && !isBuiltIn;
      const isUpdatable = isInstalled && compareVersions(installed, latest) < 0;

      if (status === 'updatable') return isUpdatable;
      if (status === 'installed') return isInstalled;
      if (status === 'not_installed') return !installed && !isBuiltIn;
      if (status === 'builtin') return isBuiltIn;
      return true;
    });
  }

  function cardMarkup(item) {
    return `
      <article class="workshop-card" data-mod-id="${esc(item.id)}">
        <button class="workshop-cover" type="button" data-open="${esc(item.id)}" aria-label="${esc(item.name)}">
          ${coverMarkup(item)}
          ${item.featured ? `<span class="workshop-featured">${esc(t('workshop.featured'))}</span>` : ''}
        </button>
        <div class="workshop-card-body">
          <div class="workshop-card-head">
            <h3 title="${esc(item.name)}">${esc(item.name)}</h3>
            <span class="workshop-version">v${esc(item.latestVersion)}</span>
          </div>
          <p class="workshop-card-summary">${esc(item.summary || t('workshop.no_summary'))}</p>
          ${
            item.tags && item.tags.length
              ? `<div class="workshop-tags">${item.tags
                  .slice(0, 3)
                  .map(tag => `<span>${esc(tag)}</span>`)
                  .join('')}</div>`
              : ''
          }
          <div class="workshop-card-meta">
            <span>${esc(item.author || t('workshop.anonymous'))}</span>
            <span aria-hidden="true">·</span>
            <span>${formatBytes(item.sizeBytes)}</span>
            <span aria-hidden="true">·</span>
            <span>${t('workshop.downloads_short', { count: fmt(item.downloads) })}</span>
            ${
              item.downloads7Days > 0
                ? `<span aria-hidden="true">·</span><span class="workshop-recent-downloads">${esc(
                    t('workshop.downloads_7d', { count: fmt(item.downloads7Days) })
                  )}</span>`
                : ''
            }
          </div>
          ${window.StickerModule?.placeholder ? window.StickerModule.placeholder(item.id) : ''}
          <div class="workshop-card-foot">
            <span class="workshop-chip-row">${chipFor(item)}</span>
            <button class="secondary-btn workshop-install-btn" data-role="action" type="button"></button>
          </div>
          <div class="workshop-card-progress" hidden><span></span></div>
        </div>
      </article>
    `;
  }

  // 只改按钮与进度条，不重画整张卡：封面图不会跟着进度闪，
  // 键盘焦点也留在原来的按钮上。
  function applyActionState(card, item) {
    const installing = state.installingId === item.id;
    const action = actionFor(item);
    const button = card.querySelector('[data-role="action"]');
    const bar = card.querySelector('.workshop-card-progress, .workshop-row-progress');
    const percent = installing ? progressPercent(state.progress) : null;

    card.classList.toggle('is-installing', installing);

    if (button) {
      button.classList.remove('is-busy');
      if (installing) {
        button.className = 'secondary-btn workshop-install-btn is-busy';
        button.textContent = progressLabel(state.progress);
        button.disabled = true;
        button.removeAttribute('data-install');
        button.removeAttribute('data-version');
      } else if (action.disabled) {
        button.className = 'secondary-btn workshop-install-btn';

        button.textContent = action.label;
        button.disabled = true;
        button.removeAttribute('data-install');
        button.removeAttribute('data-version');
      } else {
        button.className = 'primary-btn workshop-install-btn';
        button.textContent = action.label;
        button.disabled = false;
        button.setAttribute('data-install', item.id);
        button.setAttribute('data-version', action.version);
      }
    }

    if (bar) {
      bar.hidden = percent === null;
      const fill = bar.firstElementChild;
      if (fill) fill.style.width = `${percent ?? 0}%`;
    }
  }

  function renderGrid() {
    const grid = $('workshopGrid');
    if (!grid) return;

    const isList = state.viewMode === 'list';
    grid.classList.toggle('is-list-view', isList);

    const filtered = filterItems(state.items);

    if (!filtered.length) {
      if (state.loading) {
        // 骨架占位：不等数据回来就先画骨架，UI 线程只做一次轻量 DOM 写入
        const skel = isList
          ? Array.from({ length: 6 }, () => `<div class="workshop-row" aria-hidden="true"><div class="v2-skel" style="width:56px;height:56px;border-radius:8px;flex:none"></div><div style="flex:1;display:grid;gap:6px"><div class="v2-skel v2-skel-block" style="width:40%"></div><div class="v2-skel v2-skel-block" style="width:70%"></div></div><div class="v2-skel" style="width:84px;height:30px;border-radius:8px"></div></div>`).join('')
          : Array.from({ length: 6 }, () => `<div class="v2-skel-card" aria-hidden="true"><div class="v2-skel v2-skel-thumb"></div><div class="v2-skel-body"><div class="v2-skel v2-skel-block" style="width:65%"></div><div class="v2-skel v2-skel-block" style="width:90%"></div></div></div>`).join('');
        grid.innerHTML = skel;
        return;
      }
      grid.innerHTML = `<div class="workshop-empty"><span class="mi" data-icon="extension"></span><p>${esc(
            t('workshop.empty')
          )}</p><button class="secondary-btn" data-retry="1">${esc(t('workshop.retry'))}</button></div>`;
      window.Icons?.hydrate(grid);
      return;
    }

    grid.innerHTML = isList
      ? filtered
          .map(item =>
            state.catalog === 'resources' && window.WorkshopResources
              ? window.WorkshopResources.renderRow(item, { t, formatBytes, coverMarkup, chipFor })
              : rowMarkup(item)
          )
          .join('')
      : filtered
          .map(item =>
            state.catalog === 'resources' && window.WorkshopResources
              ? window.WorkshopResources.renderCard(item, { t, formatBytes, coverMarkup, chipFor })
              : cardMarkup(item)
          )
          .join('');
    syncCards();
    window.Icons?.hydrate(grid);
    if (state.catalog === 'mods') {
      window.StickerModule?.syncAfterRender();
    }
    window.Motion?.content(grid, JSON.stringify([state.catalog, state.viewMode, filtered.map(item => item.id)]));
  }

  // 按当前安装状态刷新所有卡片的按钮/进度条（不重建节点）。
  function syncCards() {
    const grid = $('workshopGrid');
    if (!grid) return;
    grid.querySelectorAll('.workshop-card, .workshop-row').forEach(card => {
      const id = card.getAttribute('data-mod-id');
      const item = state.items.find(entry => entry.id === id);
      if (item) applyActionState(card, item);
    });
  }

  // 翻页条的节点在 view-workshop.html 里是静态的；这里保留一份同样的结构，
  // 万一被清空（旧代码 onShow / 刷新按钮会清）就重建，避免翻页静默失效。
  const PAGER_MARKUP = `<button class="secondary-btn" id="workshopPrevBtn" data-i18n="workshop.prev_page">上一页</button>
    <div id="workshopPageNumbers" class="workshop-page-numbers" role="group"></div>
    <button class="secondary-btn" id="workshopNextBtn" data-i18n="workshop.next_page">下一页</button>
    <span id="workshopPageInfo"></span>
    <label class="workshop-page-jump">
      <span data-i18n="workshop.jump_to_page">跳至</span>
      <select id="workshopPageSelect" class="workshop-select workshop-page-select" data-i18n-title="workshop.page_select_label" aria-label="选择页码"></select>
    </label>`;

  function buildPageNumbers(current, total) {
    if (total <= 7) {
      return Array.from({ length: total }, (_, index) => index + 1);
    }
    const items = [1];
    if (current > 3) items.push('...');
    const start = Math.max(2, current - 1);
    const end = Math.min(total - 1, current + 1);
    for (let i = start; i <= end; i += 1) items.push(i);
    if (current < total - 2) items.push('...');
    items.push(total);
    return items;
  }

  function renderPager() {
    const pager = $('workshopPager');
    if (!pager) return;
    if (
      !$('workshopPageInfo') ||
      !$('workshopPrevBtn') ||
      !$('workshopNextBtn') ||
      !$('workshopPageNumbers') ||
      !$('workshopPageSelect')
    ) {
      pager.innerHTML = PAGER_MARKUP;
      window.i18n?.applyDOM(pager);
    }
    const show = state.pages > 1;
    pager.classList.toggle('hidden', !show);
    if (!show) return;

    const info = $('workshopPageInfo');
    if (info) info.textContent = t('workshop.page_info', { page: state.page, pages: state.pages });
    const prev = $('workshopPrevBtn');
    const next = $('workshopNextBtn');
    if (prev) prev.disabled = state.page <= 1;
    if (next) next.disabled = state.page >= state.pages;

    const numbers = $('workshopPageNumbers');
    if (numbers) {
      numbers.innerHTML = buildPageNumbers(state.page, state.pages)
        .map(entry => {
          if (entry === '...') {
            return '<span class="workshop-page-ellipsis" aria-hidden="true">…</span>';
          }
          const active = entry === state.page;
          return `<button type="button" class="secondary-btn workshop-page-num${
            active ? ' is-active' : ''
          }" data-page="${entry}"${active ? ' aria-current="page"' : ''}>${entry}</button>`;
        })
        .join('');
    }

    const select = $('workshopPageSelect');
    if (select) {
      const label = t('workshop.page_select_label');
      select.setAttribute('aria-label', label);
      select.title = label;
      const options = [];
      for (let i = 1; i <= state.pages; i += 1) {
        options.push(`<option value="${i}">${esc(t('workshop.page_option', { page: i }))}</option>`);
      }
      select.innerHTML = options.join('');
      select.value = String(state.page);
    }
  }

  function syncTagOptions() {
    const select = $('workshopTagSelect');
    if (!select) return;
    const current = state.tag;
    select.innerHTML =
      `<option value="">${esc(t('workshop.tags_all'))}</option>` +
      state.tags.map(tag => `<option value="${esc(tag)}">${esc(tag)}</option>`).join('');
    select.value = current;
  }

  function syncSource() {
    const node = $('workshopSourceUrl');
    if (!node) return;
    const base = state.baseUrl || AppState.librarySettings?.workshopUrl || 'https://forge.hiynet.com';
    node.textContent = base;
    node.title = base;

    const threadsSelect = $('workshopThreadsSelect');
    if (threadsSelect) {
      const threads = Number(AppState.librarySettings?.workshopDownloadThreads || state.downloadThreads || 8);
      state.downloadThreads = threads;
      threadsSelect.value = String([1, 4, 8, 12, 16].includes(threads) ? threads : 8);
    }
  }

  function syncCatalogControls() {
    const isRes = state.catalog === 'resources';
    $('workshopCatalogModsBtn')?.classList.toggle('is-active', !isRes);
    $('workshopCatalogModsBtn')?.setAttribute('aria-selected', String(!isRes));
    $('workshopCatalogResourcesBtn')?.classList.toggle('is-active', isRes);
    $('workshopCatalogResourcesBtn')?.setAttribute('aria-selected', String(isRes));

    $('workshopRatingSelect')?.classList.toggle('hidden', !isRes);

    const statusSelect = $('workshopStatusSelect');
    if (statusSelect) {
      const builtinOpt = statusSelect.querySelector('option[value="builtin"]');
      if (builtinOpt) builtinOpt.hidden = isRes;
      if (isRes && statusSelect.value === 'builtin') {
        statusSelect.value = 'all';
        state.statusFilter = 'all';
      }
    }

    const sortSelect = $('workshopSortSelect');
    if (sortSelect) {
      const sizeOpt = sortSelect.querySelector('option[value="size"]');
      if (sizeOpt) sizeOpt.hidden = !isRes;
      if (!isRes && sortSelect.value === 'size') {
        state.sort = savedSort();
        sortSelect.value = state.sort;
      }
    }

    const searchInput = $('workshopSearchInput');
    if (searchInput) {
      searchInput.placeholder = t(isRes ? 'workshop.search_resources_placeholder' : 'workshop.search_placeholder');
    }

    renderResourceTypePills();
  }

  function renderResourceTypePills() {
    const bar = $('workshopResourceTypesBar');
    if (!bar) return;
    const isRes = state.catalog === 'resources';
    bar.classList.toggle('hidden', !isRes);
    if (!isRes) return;

    const types = Array.isArray(state.resourceTypes) ? state.resourceTypes.filter(x => x && x.enabled !== false) : [];
    const pills = [
      `<button type="button" class="workshop-type-pill${!state.resourceType ? ' is-active' : ''}" data-resource-type="">${esc(
        t('workshop.types_all')
      )}</button>`,
      ...types.map(
        item =>
          `<button type="button" class="workshop-type-pill${
            state.resourceType === item.type ? ' is-active' : ''
          }" data-resource-type="${esc(item.type)}" title="${esc(item.description || '')}">${esc(
            item.displayName || item.type
          )}</button>`
      )
    ];
    bar.innerHTML = pills.join('');
  }

  function setCatalog(catalog) {
    const next = catalog === 'resources' ? 'resources' : 'mods';
    if (state.catalog === next) return;
    state.catalog = next;
    state.loading = false;
    state.items = [];
    state.total = 0;
    state.page = 1;
    state.pages = 1;
    state.tag = '';
    if (next === 'mods' && state.sort === 'size') state.sort = savedSort();

    const tagSelect = $('workshopTagSelect');
    if (tagSelect) tagSelect.value = '';
    const sortSelect = $('workshopSortSelect');
    if (sortSelect) sortSelect.value = state.sort;

    $('workshopPager')?.classList.add('hidden');
    syncCatalogControls();
    load(1);
  }

  function load(page, options) {
    if (state.loading) {
      state.pendingPage = Math.max(1, page || 1);
      return;
    }
    state.loading = true;
    state.page = Math.max(1, page || 1);
    if (options?.scrollTop) {
      const scroller = document.querySelector('#workshopView .workshop-scroll');
      if (scroller) scroller.scrollTop = 0;
    }
    hideNotice();
    syncCatalogControls();
    renderGrid();
    syncSource();

    if (state.catalog === 'resources') {
      post({
        type: 'workshopResourceList',
        resourceType: state.resourceType,
        query: state.query,
        tag: state.tag,
        rating: state.rating,
        sort: state.sort,
        page: state.page
      });
      return;
    }

    post({
      type: 'workshopList',
      query: state.query,
      tag: state.tag,
      sort: state.sort,
      page: state.page,
      refresh: !!options?.refresh
    });
  }

  // ============================== 模组详情页 ==============================

  function skipMarkdown(markdown) {
    return String(markdown || '').trim();
  }

  /** README / 更新说明按模组缓存渲染结果，切 tab 时不重复解析。 */
  function markdownHtml(key, markdown) {
    if (!skipMarkdown(markdown)) return '';

    const cached = state.mdCache.get(key);
    if (cached !== undefined) return cached;

    let html = '';
    try {
      html = window.Markdown?.render(markdown) || '';
    } catch {
      html = `<pre class="workshop-md-fallback">${esc(markdown)}</pre>`;
    }

    state.mdCache.set(key, html);
    return html;
  }

  /** 市场数据不可全信：只有 http(s) 才允许变成可点击链接。 */
  function externalUrl(value) {
    const text = String(value || '').trim();
    return /^https?:\/\//i.test(text) ? text : '';
  }

  /** 市场网页的模组页；#comments 直达网页上的「给作者留言」页签。 */
  function commentUrl(modId) {
    const base = String(state.baseUrl || AppState.librarySettings?.workshopUrl || 'https://forge.hiynet.com').replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(base) || !modId) return '';
    return `${base}/mods/${encodeURIComponent(modId)}#comments`;
  }

  function openDetail(id, tab, kind) {
    if (state.consent !== 'granted') {
      openConsentModal();
      return;
    }
    if (!id) return;

    const targetKind = kind || state.catalog || 'mod';
    const isRes = targetKind === 'resources' || targetKind === 'resource';
    const cacheMap = isRes ? state.resourceDetails : state.details;

    const listScroll = document.querySelector('#workshopView .workshop-scroll');
    state.listScrollTop = listScroll ? listScroll.scrollTop : 0;
    state.detailKind = isRes ? 'resource' : 'mod';
    state.detailId = id;
    state.detailTab = tab || 'details';
    state.detailError = '';

    const cached = cacheMap.get(id);
    state.detail = cached || null;

    showPage('workshopDetail');
    renderDetailPage();

    if (!cached) post({ type: isRes ? 'workshopResourceDetail' : 'workshopDetail', id });
  }

  // 从外部链接或应用内入口打开指定市场详情，由用户在详情页确认安装。
  // 指定了版本时直接停在「版本」页签，方便找到那个版本的安装按钮；没指定就停在「详情」。
  function openExternalModRequest(payload) {
    const id = String(payload?.id || '').trim();
    const version = String(payload?.version || '').trim();
    if (!id) {
      toast('这个 aspatoys 链接里没有模组 ID，打不开模组详情。');
      return;
    }
    state.catalog = 'mods';
    state.externalMod = { id, version, refresh: payload?.refresh === true };

    if (state.consent === 'granted') {
      openExternalModNow();
      return;
    }
    if (state.consent === 'required') {
      openConsentModal();
      return;
    }
    // 还不知道同意状态：拉一次列表探一下，宿主会回列表（已同意）或同意要求（未同意），
    // 两种回复都会续跑下面的详情打开。
    load(1);
  }

  function openExternalModNow() {
    const pending = state.externalMod;
    if (!pending?.id || state.consent !== 'granted') return;
    state.externalMod = null;
    if (pending.refresh) state.details.delete(pending.id);
    openDetail(pending.id, pending.version ? 'versions' : 'details', 'mod');
  }

  function openExternalResourceRequest(payload) {
    const id = String(payload?.id || '').trim();
    const version = String(payload?.version || '').trim();
    if (!id) {
      toast('这个 aspatoys 链接里没有资源 ID，打不开资源详情。');
      return;
    }
    state.catalog = 'resources';
    syncCatalogControls();
    state.externalResource = { id, version };

    if (state.consent === 'granted') {
      openExternalResourceNow();
      return;
    }
    if (state.consent === 'required') {
      openConsentModal();
      return;
    }
    load(1);
  }

  function openExternalResourceNow() {
    const pending = state.externalResource;
    if (!pending?.id || state.consent !== 'granted') return;
    state.externalResource = null;
    openDetail(pending.id, pending.version ? 'versions' : 'details', 'resource');
  }

  function backToList() {
    showPage('workshop');
  }

  function requestDetail(id) {
    state.detailError = '';
    state.detailId = id;
    state.detail = null;
    renderDetailPage();
    post({ type: state.detailKind === 'resource' ? 'workshopResourceDetail' : 'workshopDetail', id });
  }

  function detailActionMarkup(mod) {
    const installing = state.installingId === mod.id;
    const action = actionFor(mod);
    const latest = mod.latestVersion || '';

    if (mod.builtIn) {
      return `<span class="workshop-chip is-builtin">${esc(t('workshop.builtin'))}</span>`;
    }
    if (installing) {
      return `<button class="secondary-btn is-busy" id="workshopDetailCancelBtn" type="button">${esc(
        t('workshop.cancel')
      )}</button>`;
    }
    if (action.disabled) {
      return `<button class="secondary-btn" type="button" disabled>${esc(action.label)}</button>`;
    }
    return `<button class="primary-btn" type="button" data-install="${esc(mod.id)}" data-version="${esc(
      latest
    )}">${esc(action.label)}</button>`;
  }

  function detailFacts(mod) {
    const latest = (mod.versions || []).find(version => version.version === mod.latestVersion);
    const dependencies = Array.isArray(latest?.dependencies) ? latest.dependencies : [];
    const permissions = describePermissions(latest?.permissions || 0);

    const fact = (label, value, extra) =>
      `<div class="workshop-fact"><dt>${esc(label)}</dt><dd${
        extra ? ` class="${extra}"` : ''
      }>${value}</dd></div>`;

    const repositoryUrl = externalUrl(mod.repositoryUrl);
    const repository = repositoryUrl
      ? `<a href="${esc(repositoryUrl)}" target="_blank" rel="noopener noreferrer" title="${esc(
          repositoryUrl
        )}">${esc(repositoryUrl)}</a>`
      : esc(t('workshop.not_provided'));

    return `
      <dl class="workshop-facts">
        ${fact(t('workshop.mod_id'), esc(mod.id), 'is-mono')}
        ${fact(t('workshop.author'), esc(mod.author || t('workshop.anonymous')))}
        ${fact(t('workshop.latest'), latest ? `v${esc(latest.version)}` : '—', 'is-mono')}
        ${fact(t('workshop.package_size'), latest ? formatBytes(latest.sizeBytes) : '—')}
        ${fact(t('workshop.downloads'), fmt(mod.downloads))}
        ${fact(t('workshop.created'), formatDate(mod.createdAt))}
        ${fact(t('workshop.updated'), formatDate(mod.updatedAt))}
        ${fact(t('workshop.repository'), repository)}
        ${fact(
          t('workshop.license'),
          esc(mod.license || t('workshop.license_none')),
          mod.license ? 'is-mono' : ''
        )}
        ${latest ? fact(t('workshop.sdk'), esc(latest.sdkVersion || t('workshop.undeclared'))) : ''}
        ${
          latest && describePlatforms(latest.platforms)
            ? fact(t('workshop.platforms'), esc(describePlatforms(latest.platforms)))
            : ''
        }
        ${
          permissions.length
            ? fact(t('workshop.permissions'), esc(permissions.join(' / ')))
            : ''
        }
        ${
          dependencies.length
            ? fact(
                t('workshop.dependencies'),
                esc(
                  dependencies
                    .map(dependency =>
                      dependency.minVersion
                        ? `${dependency.id} ≥ ${dependency.minVersion}`
                        : dependency.id
                    )
                    .join(' / ')
                )
              )
            : ''
        }
        ${fact(
          t('workshop.hosting'),
          esc(latest?.hosted ? t('workshop.hosted_by_market') : t('workshop.hosted_by_author'))
        )}
      </dl>
    `;
  }

  function detailDownloadBlock(mod) {
    const latest = (mod.versions || []).find(version => version.version === mod.latestVersion);
    if (!latest) return '';

    const sourceUrl = externalUrl(latest.sourceUrl);
    const source = latest.hosted || !sourceUrl
      ? `<span class="workshop-download-note">${esc(t('workshop.hosted_by_market_hint'))}</span>`
      : `<a class="workshop-download-link" href="${esc(sourceUrl)}" target="_blank" rel="noopener noreferrer" title="${esc(
          sourceUrl
        )}">${esc(sourceUrl)}</a>`;

    return `
      <section class="workshop-detail-section">
        <h4>${esc(t('workshop.download_address'))}</h4>
        <div class="workshop-download-row">${source}</div>
        <code class="workshop-sha" title="${esc(latest.sha256)}">SHA-256 ${esc(latest.sha256)}</code>
      </section>
    `;
  }

  function detailDescriptionBlock(mod) {
    return `
      <section class="workshop-detail-section">
        <h4>${esc(t('workshop.description'))}</h4>
        <p class="workshop-detail-text">${esc(mod.description || t('workshop.no_description'))}</p>
      </section>
    `;
  }

  function detailVersionNotes(version) {
    const html = markdownHtml(`${state.detailId}:${version.version}`, version.changelog);
    return html
      ? `<div class="workshop-version-notes markdown-body">${html}</div>`
      : `<p class="workshop-version-notes is-empty">${esc(t('workshop.no_changelog'))}</p>`;
  }

  function detailVersionsPanel(mod) {
    const versions = Array.isArray(mod.versions) ? mod.versions : [];
    const latest = mod.latestVersion || '';
    const canInstall = !mod.builtIn;

    if (!versions.length) {
      return `<p class="workshop-panel-empty">${esc(t('workshop.no_versions'))}</p>`;
    }

    return versions
      .map(version => {
        const permissions = describePermissions(version.permissions);
        const dependencies = Array.isArray(version.dependencies) ? version.dependencies : [];
        const isLatest = version.version === latest;

        return `
          <div class="workshop-version-row">
            <div class="workshop-version-head">
              <strong>v${esc(version.version)}</strong>
              ${isLatest ? `<span class="workshop-mini-badge">${esc(t('workshop.latest'))}</span>` : ''}
              <span class="workshop-version-date">${formatDate(version.publishedAt)}</span>
              <span class="workshop-version-size">${formatBytes(version.sizeBytes)}</span>
              <span class="workshop-version-size">${esc(
                t('workshop.version_downloads', { count: fmt(version.downloads) })
              )}</span>
              ${
                canInstall
                  ? `<button class="secondary-btn workshop-version-install" data-install="${esc(
                      mod.id
                    )}" data-version="${esc(version.version)}" type="button">${esc(
                      t('workshop.install')
                    )}</button>`
                  : ''
              }
            </div>
            ${detailVersionNotes(version)}
            <div class="workshop-version-meta">
              <span>${esc(t('workshop.sdk'))} ${esc(version.sdkVersion || t('workshop.undeclared'))}</span>
              ${
                describePlatforms(version.platforms)
                  ? `<span>${esc(describePlatforms(version.platforms))}</span>`
                  : ''
              }
              ${
                permissions.length
                  ? `<span>${esc(t('workshop.permissions'))} ${esc(permissions.join(' / '))}</span>`
                  : ''
              }
              <span>${esc(t('workshop.dependencies'))} ${
                dependencies.length
                  ? esc(
                      dependencies
                        .map(dependency =>
                          dependency.minVersion
                            ? `${dependency.id} ≥ ${dependency.minVersion}`
                            : dependency.id
                        )
                        .join(' / ')
                    )
                  : esc(t('workshop.no_dependencies'))
              }</span>
            </div>
            <code class="workshop-sha" title="${esc(version.sha256)}">SHA-256 ${esc(
              version.sha256
            )}</code>
          </div>
        `;
      })
      .join('');
  }

  function detailReadmePanel(mod) {
    const html = markdownHtml(`${state.detailId}:readme`, mod.readme);
    return html
      ? `<div class="workshop-readme markdown-body">${html}</div>`
      : `<p class="workshop-panel-empty">${esc(t('workshop.no_readme'))}</p>`;
  }

  function detailLicensePanel(mod) {
    return `
      <div class="workshop-detail-section">
        <div class="workshop-license-head">
          <h4>${esc(t('workshop.license'))}</h4>
          <span class="workshop-license-tag">${esc(mod.license || t('workshop.license_none'))}</span>
        </div>
        ${
          mod.licenseText
            ? `<pre class="workshop-license-text">${esc(mod.licenseText)}</pre>`
            : `<p class="workshop-panel-empty">${esc(t('workshop.no_license'))}</p>`
        }
      </div>
    `;
  }

  function detailTabsMarkup(mod) {
    const versions = Array.isArray(mod.versions) ? mod.versions.length : 0;
    const tabs = [
      ['details', t('workshop.tab_details')],
      ['versions', t('workshop.tab_versions', { count: versions })],
      ['readme', t('workshop.tab_readme')],
      ['license', t('workshop.tab_license')]
    ];

    const buttons = tabs
      .map(([id, label]) => {
        const active = state.detailTab === id;

        return `<button class="workshop-tab${active ? ' is-active' : ''}" role="tab"
            id="workshopTab-${id}" data-tab="${id}" aria-selected="${active}"
            aria-controls="workshopPanel-${id}" tabindex="${active ? '0' : '-1'}">${esc(label)}</button>`;
      })
      .join('');

    const panels = tabs
      .map(([id]) => {
        const active = state.detailTab === id;
        const isRes = state.detailKind === 'resource' && window.WorkshopResources;
        const resCtx = { t, formatBytes, formatDate, describePlatforms, externalUrl, markdownHtml };
        let body = '';
        if (id === 'details') {
          body = isRes
            ? window.WorkshopResources.renderDetailFacts(mod, resCtx) +
              detailDownloadBlock(mod) +
              detailDescriptionBlock(mod)
            : detailFacts(mod) + detailDownloadBlock(mod) + detailDescriptionBlock(mod);
        } else if (id === 'versions') {
          body = isRes
            ? window.WorkshopResources.renderDetailVersions(mod, resCtx)
            : detailVersionsPanel(mod);
        } else if (id === 'readme') body = detailReadmePanel(mod);
        else body = detailLicensePanel(mod);

        return `<section class="workshop-tab-panel" role="tabpanel" id="workshopPanel-${id}"
            aria-labelledby="workshopTab-${id}"${active ? '' : ' hidden'}>${body}</section>`;
      })
      .join('');

    return `
      <div class="workshop-tabs" role="tablist" aria-label="${esc(
        t('workshop.tablist_label')
      )}">${buttons}</div>
      <div class="workshop-tab-panels">${panels}</div>
    `;
  }

  function detailHeroMarkup(mod) {
    const comments = commentUrl(mod.id);
    return `
      <div class="workshop-detail-hero">
        <div class="workshop-detail-cover">${coverMarkup(mod)}</div>
        <div class="workshop-detail-main">
          <div class="workshop-detail-title">
            <h3>${esc(mod.name || mod.id)}</h3>
            ${mod.featured ? `<span class="workshop-mini-badge">${esc(t('workshop.featured'))}</span>` : ''}
          </div>
          <p class="workshop-detail-summary">${esc(mod.summary || t('workshop.no_summary'))}</p>
          ${
            mod.tags && mod.tags.length
              ? `<div class="workshop-tags">${mod.tags
                  .map(tag => `<span>${esc(tag)}</span>`)
                  .join('')}</div>`
              : ''
          }
          <div class="workshop-detail-meta">
            <span>${esc(t('workshop.author'))} ${esc(mod.author || t('workshop.anonymous'))}</span>
            <span>${esc(t('workshop.latest'))} v${esc(mod.latestVersion || '—')}</span>
            <span>${t('workshop.downloads_short', { count: fmt(mod.downloads) })}</span>
            <span>${esc(t('workshop.updated'))} ${formatDate(mod.updatedAt)}</span>
          </div>
          <div class="workshop-detail-actions">
            ${chipFor({
              installedVersion: mod.installedVersion,
              enabled: mod.enabled,
              builtIn: mod.builtIn
            })}
            <span id="workshopDetailAction">${detailActionMarkup(mod)}</span>
            ${
              comments
                ? `<a class="secondary-btn" style="text-decoration:none" href="${esc(
                    comments
                  )}" target="_blank" rel="noopener noreferrer">${esc(
                    t('workshop.comments')
                  )}</a>`
                : ''
            }
          </div>
          ${window.StickerModule?.placeholder ? window.StickerModule.placeholder(mod.id) : ''}
          <div class="workshop-progress hidden" id="workshopDetailProgress">
            <div class="workshop-progress-bar"><span id="workshopDetailProgressBar"></span></div>
            <span class="workshop-progress-text" id="workshopDetailProgressText"></span>
          </div>
        </div>
      </div>
    `;
  }

  function renderDetailPage() {
    const host = $('workshopDetailContent');
    if (!host) return;

    const source = $('workshopDetailSource');
    if (source) {
      source.textContent = state.baseUrl || AppState.librarySettings?.workshopUrl || '';
    }

    if (!state.detail) {
      const title = $('workshopDetailTitle');
      if (title) title.textContent = t('workshop.detail_title');
    }

    if (state.detailError) {
      host.innerHTML = `
        <div class="workshop-empty">
          <span class="mi" data-icon="warning"></span>
          <p>${esc(state.detailError)}</p>
          <button class="secondary-btn" data-detail-retry="1" type="button">${esc(
            t('workshop.retry')
          )}</button>
        </div>
      `;
      window.Icons?.hydrate(host);
      return;
    }

    if (!state.detail) {
      host.innerHTML = `<div aria-hidden="true" style="display:grid;gap:12px"><div class="v2-skel" style="height:96px;border-radius:10px"></div><div class="v2-skel v2-skel-block" style="width:45%"></div><div class="v2-skel v2-skel-block" style="width:85%"></div><div class="v2-skel v2-skel-block" style="width:70%"></div></div>`;
      return;
    }

    const hero =
      state.detailKind === 'resource' && window.WorkshopResources
        ? window.WorkshopResources.renderDetailHero(state.detail, {
            state,
            t,
            formatBytes,
            formatDate,
            coverMarkup,
            chipFor,
            compareVersions
          })
        : detailHeroMarkup(state.detail);

    host.innerHTML = `${hero}${detailTabsMarkup(state.detail)}`;
    window.Motion?.content(host, `${state.detailKind}:${state.detail.id}`);
    window.Icons?.hydrate(host);
    if (state.detailKind === 'mod') {
      window.StickerModule?.syncAfterRender();
      window.StickerModule?.requestCounts([state.detail.id]);
    }

    const title = $('workshopDetailTitle');
    if (title) title.textContent = state.detail.name || t('workshop.detail_title');

    updateDetailProgress();
  }

  /** 只切换 tab 的显示状态，不重画面板（滚动位置和图片都保持不变）。 */
  function selectDetailTab(tab) {
    if (!tab || tab === state.detailTab) return;
    state.detailTab = tab;

    document.querySelectorAll('#workshopDetailContent [data-tab]').forEach(button => {
      const active = button.getAttribute('data-tab') === tab;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
      button.setAttribute('tabindex', active ? '0' : '-1');
    });

    document.querySelectorAll('#workshopDetailContent .workshop-tab-panel').forEach(panel => {
      panel.hidden = panel.id !== `workshopPanel-${tab}`;
      if (!panel.hidden) window.Motion?.reveal(panel);
    });
  }

  /** 只刷新安装按钮和进度，避免整页重画抢走焦点。 */
  function syncDetailActions() {
    const mod = state.detail;
    if (!mod) return;

    const holder = $('workshopDetailAction');
    if (holder) {
      holder.innerHTML =
        state.detailKind === 'resource' && window.WorkshopResources
          ? window.WorkshopResources.renderDetailAction(mod, { state, t, compareVersions })
          : detailActionMarkup(mod);
    }

    updateDetailProgress();

    const title = $('workshopDetailTitle');
    if (title) title.textContent = mod.name || t('workshop.detail_title');
  }

  // ============================== 使用同意 ==============================

  function consentBody() {
    const base = state.baseUrl || AppState.librarySettings?.workshopUrl || 'https://forge.hiynet.com';
    return `
      <div class="workshop-consent">
        <p class="workshop-consent-warn">${esc(t('workshop.consent_warn'))}</p>
        <p class="workshop-consent-lead">${esc(t('workshop.consent_lead'))}</p>
        <ul class="workshop-consent-points">
          <li>${esc(t('workshop.consent_point_third_party'))}</li>
          <li>${esc(t('workshop.consent_point_risk'))}</li>
          <li>${esc(t('workshop.consent_point_network'))}</li>
        </ul>
        <p class="workshop-consent-url">${esc(t('workshop.consent_current_url', { url: base }))}</p>
        <p class="workshop-consent-url-note">${esc(t('workshop.consent_default_url_note'))}</p>
        <div class="workshop-consent-actions">
          <button class="secondary-btn" id="workshopConsentSkip">${esc(t('workshop.consent_skip'))}</button>
          <button class="primary-btn" id="workshopConsentAgree">${esc(t('workshop.consent_agree'))}</button>
        </div>
      </div>
    `;
  }

  function openConsentModal() {
    const modal = $('globalModal');
    if (modal?.classList.contains('open') && $('modalBody')?.querySelector('.workshop-consent')) return;

    openModal(t('workshop.consent_title'), consentBody(), 'warning', 'modal-wide');

    const current = $('globalModal');
    if (current) {
      // 右上角关闭 = 本次不用（不写任何记录，下次进入再问）。
      current._onClose = () => {
        state.consent = 'required';
        showConsentBlocked();
      };
    }

    $('workshopConsentSkip')?.addEventListener('click', () => closeModal());
    $('workshopConsentAgree')?.addEventListener('click', () => {
      const agree = $('workshopConsentAgree');
      if (agree) {
        agree.disabled = true;
        agree.textContent = t('workshop.consent_agreeing');
      }
      post({ type: 'workshopConsent', accept: true });
    });
  }

  function showConsentBlocked() {
    state.loading = false;
    const grid = $('workshopGrid');
    if (!grid) return;

    grid.innerHTML = `
      <div class="workshop-blocked">
        <span class="mi" data-icon="warning"></span>
        <h3>${esc(t('workshop.consent_blocked_title'))}</h3>
        <p>${esc(t('workshop.consent_blocked_body'))}</p>
        <button class="secondary-btn" data-consent-open="1">${esc(t('workshop.consent_open'))}</button>
      </div>
    `;
    window.Icons?.hydrate(grid);
    $('workshopPager')?.classList.add('hidden');
    hideNotice();
  }

  function updateDetailProgress() {
    const box = $('workshopDetailProgress');
    if (!box) return;

    const active = state.installingId && state.detail && state.installingId === state.detail.id;
    box.classList.toggle('hidden', !active);
    if (!active) return;

    const bar = $('workshopDetailProgressBar');
    const text = $('workshopDetailProgressText');
    const percent = progressPercent(state.progress);
    if (bar) bar.style.width = percent === null ? '35%' : `${percent}%`;
    if (bar) bar.parentElement?.classList.toggle('is-indeterminate', percent === null);
    if (text) text.textContent = progressLabel(state.progress);
  }


  function install(id, version, kind) {
    if (state.consent !== 'granted') {
      openConsentModal();
      return;
    }

    if (state.installingId) {
      toast(t('workshop.busy'));
      return;
    }

    const installKind = kind || (AppState.currentPage === 'workshopDetail' ? state.detailKind : state.catalog) || 'mod';
    const isRes = installKind === 'resource' || installKind === 'resources';

    state.installingId = id;
    state.installingKind = isRes ? 'resource' : 'mod';
    state.installName = installDisplayName(id);
    state.installVersion = version || '';
    state.installStatus = 'running';
    state.installMessage = '';
    state.installPhase = 'prepare';
    clearTimeout(scheduleInstallToastHide._timer);
    state.progress = { id, phase: 'prepare', percent: null };
    renderInstallToast();
    syncCards();
    if (state.detail?.id === id) syncDetailActions();
    updateDetailProgress();

    if (isRes) {
      post({ type: 'workshopResourceInstall', id, version: version || '' });
    } else {
      post({ type: 'workshopInstall', id, version: version || '' });
    }
  }

  function cancel() {
    if (!state.installingId) return;
    post({ type: 'workshopCancelDownload' });
    toast(t('workshop.cancelling'));
  }

  function jumpToManagePage(jumpPage) {
    if (!jumpPage) return;
    if (jumpPage === 'devices') {
      showPage('devices');
      return;
    }
    const tabMap = {
      skins: 'cards',
      characterSkins: 'characters',
      audioSkins: 'audio',
      resourceMods: 'resource',
      homeBackground: 'homebg'
    };
    const targetTab = tabMap[jumpPage] || 'cards';
    showPage('skins');
    window.setTimeout(() => {
      document.querySelector(`#skinsView [data-v2s-tab="${targetTab}"]`)?.click();
    }, 60);
  }

  const WorkshopModule = {
    compareVersions,

    syncConsent(granted) {
      if (typeof granted !== 'boolean') return;
      if (granted) state.consent = 'granted';
      else if (state.consent === 'unknown') state.consent = 'required';
    },

    openExternalMod(payload) {
      openExternalModRequest(payload);
    },

    openExternalResource(payload) {
      openExternalResourceRequest(payload);
    },

    init() {
      if (this.initialized) return;
      this.initialized = true;

      $('workshopBackHomeBtn')?.addEventListener('click', () => showPage('home'));
      $('workshopRefreshBtn')?.addEventListener('click', () => {
        state.items = [];
        state.loading = false;
        // 只先藏起来，不要清 DOM：翻页按钮和页码要留着给 renderPager 更新
        $('workshopPager')?.classList.add('hidden');
        load(1, { refresh: true });
      });

      $('workshopCatalogModsBtn')?.addEventListener('click', () => setCatalog('mods'));
      $('workshopCatalogResourcesBtn')?.addEventListener('click', () => setCatalog('resources'));

      $('workshopResourceTypesBar')?.addEventListener('click', event => {
        const pill = event.target.closest('[data-resource-type]');
        if (!pill) return;
        state.resourceType = pill.getAttribute('data-resource-type') || '';
        renderResourceTypePills();
        load(1);
      });

      $('workshopThreadsSelect')?.addEventListener('change', event => {
        const val = parseInt(event.target.value, 10);
        if (!Number.isFinite(val)) return;
        state.downloadThreads = val;
        post({ type: 'workshopSetDownloadThreads', threads: val });
        toast(t('workshop.threads_updated', { count: val }));
      });

      $('workshopRatingSelect')?.addEventListener('change', event => {
        state.rating = event.target.value || '';
        load(1);
      });

      $('workshopDetailBackBtn')?.addEventListener('click', () => backToList());
      $('workshopDetailRefreshBtn')?.addEventListener('click', () => {
        if (state.detailId) requestDetail(state.detailId);
      });

      let searchTimer = 0;
      $('workshopSearchInput')?.addEventListener('input', event => {
        const value = event.target.value || '';
        clearTimeout(searchTimer);
        searchTimer = window.setTimeout(() => {
          state.query = value.trim();
          load(1);
        }, 350);
      });

      $('workshopTagSelect')?.addEventListener('change', event => {
        state.tag = event.target.value || '';
        load(1);
      });

      $('workshopSortSelect')?.addEventListener('change', event => {
        state.sort = event.target.value || DEFAULT_SORT;
        rememberSort(state.sort);
        load(1);
      });

      $('workshopStatusSelect')?.addEventListener('change', event => {
        state.statusFilter = event.target.value || 'all';
        renderGrid();
      });

      const listBtn = $('workshopViewListBtn');
      const gridBtn = $('workshopViewGridBtn');

      function syncViewSwitchButtons() {
        const isList = state.viewMode === 'list';
        listBtn?.classList.toggle('active', isList);
        gridBtn?.classList.toggle('active', !isList);
      }

      listBtn?.addEventListener('click', () => {
        state.viewMode = 'list';
        localStorage.setItem('workshop_view_mode', 'list');
        syncViewSwitchButtons();
        renderGrid();
      });

      gridBtn?.addEventListener('click', () => {
        state.viewMode = 'grid';
        localStorage.setItem('workshop_view_mode', 'grid');
        syncViewSwitchButtons();
        renderGrid();
      });

      syncViewSwitchButtons();

      // 监听挂在容器上：renderPager 重建按钮后点击依然有效
      $('workshopPager')?.addEventListener('click', event => {
        if (event.target.closest('#workshopPrevBtn')) {
          if (state.page > 1) load(state.page - 1, { scrollTop: true });
        } else if (event.target.closest('#workshopNextBtn')) {
          if (state.page < state.pages) load(state.page + 1, { scrollTop: true });
        } else {
          const pageBtn = event.target.closest('[data-page]');
          if (!pageBtn) return;
          const target = parseInt(pageBtn.getAttribute('data-page'), 10);
          if (Number.isFinite(target) && target >= 1 && target <= state.pages && target !== state.page) {
            load(target, { scrollTop: true });
          }
        }
      });

      $('workshopPager')?.addEventListener('change', event => {
        const select = event.target.closest('#workshopPageSelect');
        if (!select) return;
        const target = parseInt(select.value, 10);
        if (Number.isFinite(target) && target >= 1 && target <= state.pages && target !== state.page) {
          load(target, { scrollTop: true });
        }
      });

      $('workshopInstallClose')?.addEventListener('click', () => {
        state.installStatus = '';
        renderInstallToast();
      });
      $('workshopInstallCancel')?.addEventListener('click', () => cancel());

      $('workshopGrid')?.addEventListener('click', event => {
        if (window.StickerModule?.handleClick(event)) return;

        const consentOpen = event.target.closest('[data-consent-open]');
        if (consentOpen) {
          openConsentModal();
          return;
        }

        const retry = event.target.closest('[data-retry]');
        if (retry) {
          load(1);
          return;
        }

        const installBtn = event.target.closest('[data-install]');
        if (installBtn) {
          event.preventDefault();
          event.stopPropagation();
          install(installBtn.getAttribute('data-install'), installBtn.getAttribute('data-version'));
          return;
        }

        const open = event.target.closest('[data-open], .workshop-card, .workshop-row');
        if (open) {
          const id = open.getAttribute('data-open') || open.closest('.workshop-card, .workshop-row')?.getAttribute('data-mod-id');
          if (id) openDetail(id);
        }
      });

      // 详情页：切 tab、安装、取消、重试都在这一层做委托。
      const detailHost = $('workshopDetailContent');

      detailHost?.addEventListener('click', event => {
        if (window.StickerModule?.handleClick(event)) return;

        const retry = event.target.closest('[data-detail-retry]');
        if (retry) {
          if (state.detailId) requestDetail(state.detailId);
          return;
        }

        if (event.target.closest('#workshopDetailCancelBtn')) {
          cancel();
          return;
        }

        const tab = event.target.closest('[data-tab]');
        if (tab) {
          selectDetailTab(tab.getAttribute('data-tab'));
          return;
        }

        const previewBtn = event.target.closest('[data-preview-index]');
        if (previewBtn && state.detail?.previews && window.WorkshopResources) {
          window.WorkshopResources.openPreviewLightbox(
            state.detail.previews,
            previewBtn.getAttribute('data-preview-index'),
            state.detail.name || state.detail.id
          );
          return;
        }

        const jumpBtn = event.target.closest('[data-jump-page]');
        if (jumpBtn) {
          jumpToManagePage(jumpBtn.getAttribute('data-jump-page'));
          return;
        }

        const installBtn = event.target.closest('[data-install]');
        if (installBtn) {
          event.preventDefault();
          install(installBtn.getAttribute('data-install'), installBtn.getAttribute('data-version'), state.detailKind);

        }
      });

      detailHost?.addEventListener('keydown', event => {
        if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;

        const tabs = [...document.querySelectorAll('#workshopDetailContent [data-tab]')];
        const current = tabs.indexOf(document.activeElement);
        if (current < 0) return;

        let next = current;
        if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
        else if (event.key === 'ArrowLeft') next = (current - 1 + tabs.length) % tabs.length;
        else if (event.key === 'Home') next = 0;
        else next = tabs.length - 1;

        event.preventDefault();
        selectDetailTab(tabs[next].getAttribute('data-tab'));
        $('workshopTab-' + tabs[next].getAttribute('data-tab'))?.focus();
      });

      window.addEventListener('appLanguageChanged', () => {
        // 名称/简介/更新说明都是服务端按语言返回的，必须重新取，不能只重画旧数据。
        state.details.clear();
        state.resourceDetails.clear();
        state.mdCache.clear();
        const detailId = state.detail?.id;
        state.detail = null;
        state.loaded = false;
        renderInstallToast();

        if (AppState.currentPage === 'workshopDetail') {
          if (detailId) requestDetail(detailId);
          return;
        }

        if (AppState.currentPage === 'workshop') {
          load(1);
        } else {
          syncTagOptions();
          renderGrid();
          renderPager();
        }
      });
    },

    clearDetailReturn() {
      state.pendingListScroll = null;
    },

    onShow() {
      this.init();
      syncSource();
      if (state.pendingListScroll !== null) {
        // 从详情页返回时回到原来的滚动位置。
        renderGrid();
        renderPager();
        const scroller = document.querySelector('#workshopView .workshop-scroll');
        if (scroller) scroller.scrollTop = state.pendingListScroll;
        state.pendingListScroll = null;
        return;
      }

      // 每次进入市场：清空老信息，重置筛选，拉取最新数据（排序沿用用户上次的选择）
      state.items = [];
      state.total = 0;
      state.page = 1;
      state.query = '';
      state.tag = '';
      state.resourceType = '';
      state.rating = '';
      state.sort = savedSort();
      state.statusFilter = 'all';
      state.loaded = false;
      state.details.clear();
      state.resourceDetails.clear();
      state.mdCache.clear();

      const searchInput = $('workshopSearchInput');
      if (searchInput) searchInput.value = '';
      const tagSelect = $('workshopTagSelect');
      if (tagSelect) tagSelect.value = '';
      const ratingSelect = $('workshopRatingSelect');
      if (ratingSelect) ratingSelect.value = '';
      const sortSelect = $('workshopSortSelect');
      if (sortSelect) sortSelect.value = state.sort;
      const statusSelect = $('workshopStatusSelect');
      if (statusSelect) statusSelect.value = 'all';

      syncCatalogControls();
      state.loading = false;
      // 重新进入市场：先藏翻页条，等新数据回来由 renderPager 决定是否显示
      $('workshopPager')?.classList.add('hidden');

      load(1);
    },

    onShowDetail() {
      this.init();
      // 无论是点「返回市场」还是面包屑，回到列表时都回到原来的位置。
      state.pendingListScroll = state.listScrollTop;
      renderDetailPage();
      const scroller = $('workshopDetailScroll');
      if (scroller) scroller.scrollTop = 0;
    },

    requireConsent() {
      state.loading = false;
      state.pendingPage = 0;
      state.consent = 'required';
      // 本次不用不写任何记录：离开再进入时要重新询问。
      state.loaded = false;
      showConsentBlocked();
      openConsentModal();
    },

    renderConsent(payload) {
      if (!payload?.granted) return;

      state.consent = 'granted';
      const modal = $('globalModal');
      if (modal?.classList.contains('open') && $('modalBody')?.querySelector('.workshop-consent')) {
        modal._onClose = null;
        closeModal();
      }

      toast(t('workshop.consent_granted'));
      load(1);
      // 网页唤起时还没同意的：同意完直接续跑到详情，不用用户再点一次
      openExternalModNow();
      openExternalResourceNow();
    },

    renderList(payload) {
      if (state.catalog !== 'mods') {
        state.loading = false;
        return;
      }
      state.loading = false;
      state.loaded = true;
      const pendingPage = state.pendingPage;
      state.pendingPage = 0;

      if (!payload) return;
      if (payload.baseUrl) state.baseUrl = payload.baseUrl;
      syncSource();

      if (payload.error) {
        state.items = [];
        state.total = 0;
        state.pages = 1;
        renderGrid();
        renderPager();
        notice(
          `<p>${esc(t('workshop.error'))}</p><p class="workshop-notice-detail">${esc(
            payload.error
          )}</p><button class="secondary-btn" data-retry="1">${esc(t('workshop.retry'))}</button>`,
          'error'
        );
        // 通知栏里的重试按钮也要能点（grid 的委托覆盖不到这里）。
        const retry = $('workshopNotice')?.querySelector('[data-retry]');
        if (retry) retry.addEventListener('click', () => load(1), { once: true });
        return;
      }

      state.items = Array.isArray(payload.items) ? payload.items : [];
      state.total = payload.total || 0;
      state.page = payload.page || 1;
      state.pageSize = payload.pageSize || 24;
      state.tags = Array.isArray(payload.tags) ? payload.tags : [];
      state.pages = Math.max(1, Math.ceil(state.total / Math.max(1, state.pageSize)));
      state.consent = 'granted';

      syncTagOptions();
      renderGrid();
      renderPager();
      window.StickerModule?.requestCounts(state.items.map(item => item.id));

      if (state.items.length) {
        notice(t('workshop.total', { total: fmt(state.total) }), 'muted');
      } else {
        hideNotice();
      }

      if (pendingPage) load(pendingPage);

      // 网页唤起探同意状态的：列表回来且已同意时，续跑到详情
      openExternalModNow();
      openExternalResourceNow();
    },

    renderResourceList(payload) {
      if (state.catalog !== 'resources') {
        state.loading = false;
        return;
      }
      state.loading = false;
      state.loaded = true;
      const pendingPage = state.pendingPage;
      state.pendingPage = 0;

      if (!payload) return;
      if (payload.baseUrl) state.baseUrl = payload.baseUrl;
      if (payload.downloadThreads) state.downloadThreads = payload.downloadThreads;
      syncSource();

      if (payload.error) {
        state.items = [];
        state.total = 0;
        state.pages = 1;
        renderGrid();
        renderPager();
        notice(
          `<p>${esc(t('workshop.error'))}</p><p class="workshop-notice-detail">${esc(
            payload.error
          )}</p><button class="secondary-btn" data-retry="1">${esc(t('workshop.retry'))}</button>`,
          'error'
        );
        const retry = $('workshopNotice')?.querySelector('[data-retry]');
        if (retry) retry.addEventListener('click', () => load(1), { once: true });
        return;
      }

      if (Array.isArray(payload.resourceTypes) && payload.resourceTypes.length) {
        state.resourceTypes = payload.resourceTypes;
      }
      state.items = Array.isArray(payload.items) ? payload.items : [];
      state.total = payload.total || 0;
      state.page = payload.page || 1;
      state.pageSize = payload.pageSize || 24;
      state.tags = Array.isArray(payload.tags) ? payload.tags : [];
      state.pages = Math.max(1, Math.ceil(state.total / Math.max(1, state.pageSize)));
      state.consent = 'granted';

      syncCatalogControls();
      syncTagOptions();
      renderGrid();
      renderPager();

      if (state.items.length) {
        notice(t('workshop.total_resources', { total: fmt(state.total) }), 'muted');
      } else {
        hideNotice();
      }

      if (pendingPage) load(pendingPage);
      openExternalResourceNow();
    },

    renderDetail(payload) {
      if (!payload || state.detailKind !== 'mod') return;

      const expectedId = payload.mod?.id || payload.id || '';
      if (expectedId && state.detailId && expectedId !== state.detailId) return;

      if (payload.error) {
        state.detailError = payload.error;
        renderDetailPage();
        return;
      }

      const mod = payload.mod;
      if (!mod) return;

      if (payload.baseUrl) state.baseUrl = payload.baseUrl;
      state.detailError = '';
      state.detail = mod;
      state.detailId = mod.id;
      state.details.set(mod.id, mod);
      state.mdCache.delete(`${mod.id}:readme`);

      renderDetailPage();
    },

    renderResourceDetail(payload) {
      if (!payload || state.detailKind !== 'resource') return;

      const expectedId = payload.resource?.id || payload.id || '';
      if (expectedId && state.detailId && expectedId !== state.detailId) return;

      if (payload.error) {
        state.detailError = payload.error;
        renderDetailPage();
        return;
      }

      const res = payload.resource;
      if (!res) return;

      if (payload.baseUrl) state.baseUrl = payload.baseUrl;
      if (payload.downloadThreads) state.downloadThreads = payload.downloadThreads;
      state.detailError = '';
      state.detail = res;
      state.detailId = res.id;
      state.resourceDetails.set(res.id, res);
      state.mdCache.delete(`${res.id}:readme`);

      renderDetailPage();
    },

    renderStickers(payload) {
      window.StickerModule?.applyBulk(payload);
    },

    renderStickerCatalog(payload) {
      window.StickerModule?.applyCatalog(payload);
    },

    renderStickerCatalogProgress(payload) {
      window.StickerModule?.applyCatalogProgress(payload);
    },

    renderStickerToggle(payload) {
      window.StickerModule?.applyToggle(payload);
    },

    renderProgress(payload) {
      if (!payload) return;
      if (!state.installingId) state.installingId = payload.id;
      if (payload.id && state.installingId !== payload.id) return;

      state.progress = {
        id: payload.id,
        phase: payload.phase || 'download',
        percent: typeof payload.percent === 'number' ? payload.percent : null,
        receivedBytes: payload.receivedBytes,
        totalBytes: payload.totalBytes,
        bytesPerSecond: payload.bytesPerSecond || 0,
        activeThreads: payload.activeThreads || 1,
        resumable: !!payload.resumable,
        resumed: !!payload.resumed,
        message: payload.message || ''
      };
      state.installPhase = state.progress.phase;

      syncCards();
      updateDetailProgress();
      if (state.installStatus === 'running') renderInstallToast();
    },

    renderResourceProgress(payload) {
      this.renderProgress(payload);
    },

    renderResult(payload) {
      if (!payload) return;
      const id = payload.id || '';

      state.installStatus = payload.success ? 'success' : payload.cancelled ? 'cancelled' : 'failed';
      state.installMessage = payload.message || '';
      renderInstallToast();
      scheduleInstallToastHide(payload.success || payload.cancelled ? 4500 : 10000);

      state.installingId = '';
      state.progress = null;

      if (payload.success) {
        state.details.delete(id);
        let text = t('workshop.install_success', { version: payload.version || '' });
        const preserved = Array.isArray(payload.preservedConfigs) ? payload.preservedConfigs : [];
        const disabled = Array.isArray(payload.preservedDisabled) ? payload.preservedDisabled : [];
        if (preserved.length) text += ' ' + t('workshop.preserved_config', { names: preserved.join(', ') });
        if (disabled.length) text += ' ' + t('workshop.preserved_disabled', { names: disabled.join(', ') });
        toast(text);
      } else if (payload.cancelled) {
        toast(t('workshop.cancelled'));
      } else {
        toast(payload.message || t('workshop.install_failed'));
      }

      load(state.page);
      if (state.detail && state.detail.id === id && state.detailKind === 'mod') {
        post({ type: 'workshopDetail', id });
      }
    },

    renderResourceResult(payload) {
      if (!payload) return;
      const id = payload.id || '';

      state.installStatus = payload.success ? 'success' : payload.cancelled ? 'cancelled' : 'failed';
      state.installMessage = payload.message || '';
      renderInstallToast();
      scheduleInstallToastHide(payload.success || payload.cancelled ? 5500 : 10000);

      state.installingId = '';
      state.progress = null;

      if (payload.success) {
        state.resourceDetails.delete(id);
        state.lastInstalledJump = {
          id,
          jumpPage: payload.device ? 'devices' : payload.jumpPage || '',
          device: payload.device || ''
        };
        toast(payload.message || t('workshop.install_success', { version: payload.version || '' }));
      } else if (payload.cancelled) {
        toast(payload.message || t('workshop.cancelled'));
      } else {
        toast(payload.message || t('workshop.install_failed'));
      }

      if (state.catalog === 'resources') load(state.page);
      if (state.detail && state.detail.id === id && state.detailKind === 'resource') {
        post({ type: 'workshopResourceDetail', id });
      }
    },

    openInstallConfirm(payload) {
      if (!payload) return;
      const packages = Array.isArray(payload.packages) ? payload.packages : [];

      const html = `
        <p class="workshop-confirm-lead">${esc(t('workshop.downgrade_message'))}</p>
        <ul class="workshop-confirm-list">
          ${packages
            .map(
              item =>
                `<li><strong>${esc(item.name)}</strong><span>v${esc(item.from)} → v${esc(item.to)}</span></li>`
            )
            .join('')}
        </ul>
        <div class="workshop-confirm-actions">
          <button class="secondary-btn" id="workshopConfirmNo">${esc(t('workshop.downgrade_reject'))}</button>
          <button class="primary-btn" id="workshopConfirmYes">${esc(t('workshop.downgrade_accept'))}</button>
        </div>
      `;

      openModal(t('workshop.downgrade_title'), html, 'warning');

      const modal = $('globalModal');
      if (modal) {
        // 点 X 关掉弹窗 = 拒绝：否则宿主会一直等一个永远不会来的回答。
        modal._onClose = () => post({ type: 'workshopInstallConfirmAnswer', accept: false });
      }

      $('workshopConfirmYes')?.addEventListener('click', () => {
        if (modal) modal._onClose = null;
        closeModal();
        post({ type: 'workshopInstallConfirmAnswer', accept: true });
      });

      $('workshopConfirmNo')?.addEventListener('click', () => closeModal());
    }
  };

  window.WorkshopModule = WorkshopModule;
})();

