import { useEffect, useMemo } from 'react';
import { post } from '@/bridge/host';
import { useTargetGuard } from '@/hooks/useTargetGuard';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { TargetGuardNotice } from '@/ui/TargetGuardNotice';
import { CloseIcon, ExternalLinkIcon, RefreshIcon, SearchIcon } from '@/ui/icons';
import { AuthorByline } from './AuthorByline';
import { ForgeAnnouncementsBanner } from './ForgeAnnouncementsBanner';
import { ForgeAnnouncementsView } from './ForgeAnnouncementsView';
import { ForgeConsoleView } from './ForgeConsoleView';
import { ForgeRankingsView } from './ForgeRankingsView';
import { ForgeSubmitView } from './ForgeSubmitView';
import { ForgeTopBar } from './ForgeTopBar';
import { useForgeStore } from './forgeStore';
import { StickerBar } from './StickerBar';
import {
  FORGE_HOME_URL,
  FORGE_PRIVACY_URL,
  FORGE_TERMS_URL,
  actionForItem,
  compareVersions,
  externalUrl,
  formatBytes,
} from './workshopHelpers';
import {
  type WorkshopCatalog,
  type WorkshopItem,
  type WorkshopSortMode,
  type WorkshopStatusFilter,
  useWorkshopStore,
} from './workshopStore';
import styles from './Workshop.module.css';

function buildPageNumbers(current: number, total: number): Array<number | '...'> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const result: Array<number | '...'> = [1];
  if (current > 3) result.push('...');
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  for (let p = start; p <= end; p++) result.push(p);
  if (current < total - 2) result.push('...');
  result.push(total);
  return result;
}

export function WorkshopPage() {
  const { t, ts, formatNumber } = useI18n();
  const { isMobileTarget } = useTargetGuard();
  const librarySettings = useAppStore((s) => s.librarySettings);
  const navigate = useAppStore((s) => s.navigate);
  const showToast = useAppStore((s) => s.showToast);

  const catalog = useWorkshopStore((s) => s.catalog);
  const items = useWorkshopStore((s) => s.items);
  const total = useWorkshopStore((s) => s.total);
  const page = useWorkshopStore((s) => s.page);
  const pages = useWorkshopStore((s) => s.pages);
  const tags = useWorkshopStore((s) => s.tags);
  const resourceTypes = useWorkshopStore((s) => s.resourceTypes);
  const query = useWorkshopStore((s) => s.query);
  const tag = useWorkshopStore((s) => s.tag);
  const sort = useWorkshopStore((s) => s.sort);
  const viewMode = useWorkshopStore((s) => s.viewMode);
  const statusFilter = useWorkshopStore((s) => s.statusFilter);
  const resourceType = useWorkshopStore((s) => s.resourceType);
  const rating = useWorkshopStore((s) => s.rating);
  const downloadThreads = useWorkshopStore((s) => s.downloadThreads);
  const loading = useWorkshopStore((s) => s.loading);
  const loaded = useWorkshopStore((s) => s.loaded);
  const baseUrl = useWorkshopStore((s) => s.baseUrl);
  const listError = useWorkshopStore((s) => s.listError);
  const consent = useWorkshopStore((s) => s.consent);
  const installingId = useWorkshopStore((s) => s.installingId);

  const setCatalog = useWorkshopStore((s) => s.setCatalog);
  const setQuery = useWorkshopStore((s) => s.setQuery);
  const setTag = useWorkshopStore((s) => s.setTag);
  const setSort = useWorkshopStore((s) => s.setSort);
  const setViewMode = useWorkshopStore((s) => s.setViewMode);
  const setStatusFilter = useWorkshopStore((s) => s.setStatusFilter);
  const setResourceType = useWorkshopStore((s) => s.setResourceType);
  const setRating = useWorkshopStore((s) => s.setRating);
  const setDownloadThreads = useWorkshopStore((s) => s.setDownloadThreads);
  const beginListRequest = useWorkshopStore((s) => s.beginListRequest);
  const openConsentModal = useWorkshopStore((s) => s.openConsentModal);
  const openDetailState = useWorkshopStore((s) => s.openDetailState);
  const startInstall = useWorkshopStore((s) => s.startInstall);
  const forgeSection = useForgeStore((s) => s.section);
  const forgeAuthInitialized = useForgeStore((s) => s.authInitialized);

  const requestPage = (
    targetPage: number,
    options?: {
      refresh?: boolean;
      overrideCatalog?: WorkshopCatalog;
      overrideQuery?: string;
      overrideSort?: WorkshopSortMode;
      overrideTag?: string;
      overrideStatus?: WorkshopStatusFilter;
      overrideResourceType?: string;
      overrideRating?: string;
    },
  ) => {
    const cat = options?.overrideCatalog ?? catalog;
    const status = options?.overrideStatus ?? statusFilter;
    const requestId = beginListRequest(targetPage);
    if (cat === 'resources') {
      post({
        type: 'workshopResourceList',
        resourceType: options?.overrideResourceType ?? resourceType,
        query: options?.overrideQuery ?? query,
        tag: options?.overrideTag ?? tag,
        rating: options?.overrideRating ?? rating,
        sort: options?.overrideSort ?? sort,
        status,
        page: targetPage,
        refresh: Boolean(options?.refresh),
        requestId,
      });
    } else {
      post({
        type: 'workshopList',
        query: options?.overrideQuery ?? query,
        tag: options?.overrideTag ?? tag,
        sort: options?.overrideSort ?? sort,
        status,
        page: targetPage,
        refresh: Boolean(options?.refresh),
        requestId,
      });
    }
  };

  useEffect(() => {
    if (!loaded && !loading && consent !== 'required') {
      requestPage(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  useEffect(() => {
    if (consent === 'granted' && !forgeAuthInitialized) {
      post({ type: 'forgeAuthInit' });
    }
  }, [consent, forgeAuthInitialized]);

  const filteredItems = useMemo(() => {
    if (statusFilter === 'all') return items;
    return items.filter((item) => {
      const isBuiltIn = Boolean(item.builtIn);
      const inst = item.installedVersion || '';
      const lat = item.latestVersion || '';
      const isInstalled = Boolean(inst) && !isBuiltIn;
      const isUpdatable = isInstalled && Boolean(lat) && compareVersions(inst, lat) < 0;
      if (statusFilter === 'updatable') return isUpdatable;
      if (statusFilter === 'installed') return isInstalled;
      if (statusFilter === 'not_installed') return !inst && !isBuiltIn;
      if (statusFilter === 'builtin') return isBuiltIn;
      return true;
    });
  }, [items, statusFilter]);

  const handleOpenDetail = (item: WorkshopItem) => {
    const kind = catalog === 'resources' ? 'resource' : 'mod';
    openDetailState(item.id, kind);
    navigate('workshopDetail');
    post({
      type: kind === 'resource' ? 'workshopResourceDetail' : 'workshopDetail',
      id: item.id,
    });
  };

  const handleInstall = (item: WorkshopItem, version?: string) => {
    if (consent !== 'granted') {
      openConsentModal();
      return;
    }
    if (installingId) {
      showToast(t('workshop.busy'));
      return;
    }
    const kind = catalog === 'resources' ? 'resource' : 'mod';
    startInstall(item.id, version || item.latestVersion || '', kind, item.name || item.id);
    if (kind === 'resource') {
      post({ type: 'workshopResourceInstall', id: item.id, version: version || '' });
    } else {
      post({ type: 'workshopInstall', id: item.id, version: version || '' });
    }
  };

  const handleSwitchCatalog = (next: WorkshopCatalog) => {
    if (next === catalog) return;
    const nextStatus = next === 'resources' && statusFilter === 'builtin' ? 'all' : statusFilter;
    setCatalog(next);
    requestPage(1, { overrideCatalog: next, overrideTag: '', overrideStatus: nextStatus });
  };

  const openExternal = (url: string) => {
    post({ type: 'openBrowser', url });
  };

  const hasActiveFilters = Boolean(
    query.trim() ||
      tag ||
      statusFilter !== 'all' ||
      (catalog === 'resources' && (resourceType || rating)),
  );

  const handleResetFilters = () => {
    const needsFetch = Boolean(
      query.trim() ||
        tag ||
        statusFilter !== 'all' ||
        (catalog === 'resources' && (resourceType || rating)),
    );
    setQuery('');
    setTag('');
    setStatusFilter('all');
    if (catalog === 'resources') {
      setResourceType('');
      setRating('');
    }
    if (needsFetch) {
      requestPage(1, {
        overrideQuery: '',
        overrideTag: '',
        overrideStatus: 'all',
        overrideResourceType: '',
        overrideRating: '',
      });
    }
  };

  const sourceUrl = baseUrl || librarySettings?.workshopUrl || FORGE_HOME_URL;
  const clickableSourceUrl = externalUrl(sourceUrl);
  const pageNumbers = useMemo(() => buildPageNumbers(page, pages), [page, pages]);
  const enabledResourceTypes = useMemo(
    () => resourceTypes.filter((rt) => rt && rt.enabled !== false),
    [resourceTypes],
  );

  const statusOptions: Array<{ value: WorkshopStatusFilter; label: string }> = useMemo(
    () => [
      { value: 'all', label: ts('全部状态') },
      { value: 'updatable', label: ts('可更新') },
      { value: 'installed', label: ts('已安装') },
      { value: 'not_installed', label: ts('未安装') },
      ...(catalog === 'mods' ? [{ value: 'builtin' as const, label: ts('内置') }] : []),
    ],
    [catalog, ts],
  );

  const ratingOptions: Array<{ value: string; label: string }> = useMemo(
    () => [
      { value: '', label: ts('全部分级') },
      { value: 'general', label: ts('普通') },
      { value: 'teen', label: t('workshop.rating_teen') || ts('青少年') },
      { value: 'mature', label: t('workshop.rating_mature') || ts('成人') },
    ],
    [t, ts],
  );

  const renderChip = (item: WorkshopItem) => {
    if (item.builtIn) return <span className={`${styles.workshopChip} ${styles.isBuiltin}`}>{t('workshop.builtin')}</span>;
    if (!item.installedVersion) return null;
    if (item.enabled === false) return <span className={`${styles.workshopChip} ${styles.isOff}`}>{t('workshop.chip_disabled')}</span>;
    return (
      <span className={`${styles.workshopChip} ${styles.isInstalled}`}>
        {t('workshop.chip_installed', { version: item.installedVersion })}
      </span>
    );
  };

  return (
    <div className={`${styles.workshopPage} ${styles.workshopMarketPage}`}>
      <ForgeAnnouncementsBanner hideWhenInAnnouncementsTab />

      <div className={styles.workshopGuard}>
        <TargetGuardNotice />
      </div>

      <header className={styles.workshopHeader}>
        <div className={styles.workshopHeaderLeft}>
          <h2>{t('nav.workshop') || ts('市场')}</h2>
          {clickableSourceUrl ? (
            <a
              className={`${styles.workshopSource} ${styles.workshopSourceLink}`}
              href={clickableSourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={t('workshop.open_forge_web')}
              onClick={(e) => {
                e.preventDefault();
                openExternal(clickableSourceUrl);
              }}
            >
              <span>{sourceUrl}</span>
              <ExternalLinkIcon style={{ width: 12, height: 12 }} />
            </a>
          ) : sourceUrl ? (
            <span className={styles.workshopSource} title={sourceUrl}>
              {sourceUrl}
            </span>
          ) : null}
          {loaded && !loading && total > 0 ? (
            <span className={styles.workshopCountPill}>
              {t(catalog === 'resources' ? 'workshop.total_resources' : 'workshop.total', {
                total: formatNumber(total),
              })}
            </span>
          ) : null}
        </div>
        <div className={styles.workshopHeaderActions}>
          <nav className={styles.workshopLegalLinks} aria-label={t('workshop.legal_section')}>
            <a
              className={styles.workshopLegalLink}
              href={FORGE_TERMS_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.preventDefault();
                openExternal(FORGE_TERMS_URL);
              }}
            >
              {t('workshop.terms_short')}
            </a>
            <span className={styles.workshopLegalSep} aria-hidden="true">·</span>
            <a
              className={styles.workshopLegalLink}
              href={FORGE_PRIVACY_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.preventDefault();
                openExternal(FORGE_PRIVACY_URL);
              }}
            >
              {t('workshop.privacy_short')}
            </a>
            <span className={styles.workshopLegalSep} aria-hidden="true">·</span>
            <button
              type="button"
              className={styles.workshopLegalLink}
              onClick={openConsentModal}
            >
              {t('workshop.disclaimer_short')}
            </button>
          </nav>
          <button
            type="button"
            className="v2-btn line"
            disabled={loading}
            onClick={() => requestPage(1, { refresh: true })}
          >
            <RefreshIcon style={{ width: 15, height: 15 }} />
            {ts('刷新')}
          </button>
        </div>
      </header>

      <ForgeTopBar />

      {forgeSection === 'rankings' ? (
        <ForgeRankingsView />
      ) : forgeSection === 'announcements' ? (
        <ForgeAnnouncementsView />
      ) : forgeSection === 'submit' ? (
        <ForgeSubmitView />
      ) : forgeSection === 'console' ? (
        <ForgeConsoleView />
      ) : (
      <div className={styles.workshopWorkbench}>
        <aside className={styles.workshopSidebar} aria-label={t('workshop.filter_catalog')}>
          <div className={`${styles.workshopFilterGroup} workshop-filter-catalog`}>
            <div className={styles.workshopFilterHead}>
              <span className={styles.workshopFilterTitle}>{t('workshop.filter_catalog')}</span>
              {hasActiveFilters ? (
                <button
                  type="button"
                  className={styles.workshopFilterReset}
                  onClick={handleResetFilters}
                >
                  {t('workshop.filter_reset')}
                </button>
              ) : null}
            </div>
            <div className={styles.workshopCatalogSwitch} role="tablist" aria-label={ts('市场分类')}>
              <button
                type="button"
                role="tab"
                aria-selected={catalog === 'mods'}
                className={`${styles.workshopCatalogTab}${catalog === 'mods' ? ' is-active' : ''}`}
                onClick={() => handleSwitchCatalog('mods')}
              >
                {t('workshop.catalog_mods') || ts('模组')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={catalog === 'resources'}
                className={`${styles.workshopCatalogTab}${catalog === 'resources' ? ' is-active' : ''}`}
                onClick={() => handleSwitchCatalog('resources')}
              >
                {t('workshop.catalog_resources') || ts('资源包')}
              </button>
            </div>
          </div>

          {catalog === 'resources' && enabledResourceTypes.length ? (
            <div className={styles.workshopFilterGroup}>
              <span className={styles.workshopFilterTitle}>{t('workshop.filter_type')}</span>
              <div className={styles.workshopFilterPills} role="group" aria-label={t('workshop.filter_type')}>
                <button
                  type="button"
                  aria-pressed={resourceType === ''}
                  className={`${styles.workshopFilterPill}${resourceType === '' ? ` is-active ${styles.isAccentBlue}` : ''}`}
                  onClick={() => {
                    setResourceType('');
                    requestPage(1, { overrideResourceType: '' });
                  }}
                >
                  {t('workshop.types_all')}
                </button>
                {enabledResourceTypes.map((rt) => {
                  const rtKey = rt.type || rt.id || '';
                  const rtLabel = rt.displayName || rt.name || rtKey;
                  const active = resourceType === rtKey;
                  return (
                    <button
                      key={rtKey}
                      type="button"
                      aria-pressed={active}
                      title={rt.description || undefined}
                      className={`${styles.workshopFilterPill}${active ? ` is-active ${styles.isAccentBlue}` : ''}`}
                      onClick={() => {
                        const next = active ? '' : rtKey;
                        setResourceType(next);
                        requestPage(1, { overrideResourceType: next });
                      }}
                    >
                      {rtLabel}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className={styles.workshopFilterGroup}>
            <span className={styles.workshopFilterTitle}>{t('workshop.filter_status')}</span>
            <div
              className={`${styles.workshopFilterPills} ${styles.workshopFilterStatusList}`}
              role="group"
              aria-label={ts('安装状态')}
            >
              {statusOptions.map((opt) => {
                const active = statusFilter === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    className={`${styles.workshopFilterPill}${active ? ' is-active' : ''}`}
                    onClick={() => {
                      if (statusFilter === opt.value) return;
                      setStatusFilter(opt.value);
                      requestPage(1, { overrideStatus: opt.value });
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {catalog === 'resources' ? (
            <div className={styles.workshopFilterGroup}>
              <span className={styles.workshopFilterTitle}>{t('workshop.filter_rating')}</span>
              <div className={styles.workshopFilterPills} role="group" aria-label={ts('内容分级')}>
                {ratingOptions.map((opt) => {
                  const active = rating === opt.value;
                  return (
                    <button
                      key={opt.value || 'all'}
                      type="button"
                      aria-pressed={active}
                      className={`${styles.workshopFilterPill}${active ? ' is-active' : ''}`}
                      onClick={() => {
                        setRating(opt.value);
                        requestPage(1, { overrideRating: opt.value });
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {tags.length ? (
            <div className={`${styles.workshopFilterGroup} workshop-filter-tags-group`}>
              <span className={styles.workshopFilterTitle}>{t('workshop.filter_tags')}</span>
              <div
                className={`${styles.workshopFilterPills} workshop-filter-tags`}
                role="group"
                aria-label={ts('标签筛选')}
              >
                <button
                  type="button"
                  aria-pressed={tag === ''}
                  className={`${styles.workshopFilterPill}${tag === '' ? ' is-active' : ''}`}
                  onClick={() => {
                    setTag('');
                    requestPage(1, { overrideTag: '' });
                  }}
                >
                  {ts('全部标签')}
                </button>
                {tags.map((tk) => {
                  const active = tag === tk;
                  return (
                    <button
                      key={tk}
                      type="button"
                      aria-pressed={active}
                      className={`${styles.workshopFilterPill}${active ? ' is-active' : ''}`}
                      onClick={() => {
                        const next = active ? '' : tk;
                        setTag(next);
                        requestPage(1, { overrideTag: next });
                      }}
                    >
                      {tk}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {catalog === 'resources' ? (
            <div className={`${styles.workshopFilterGroup} workshop-filter-threads`}>
              <label className={styles.workshopThreadsPicker} title={t('workshop.download_threads')}>
                <span className={styles.workshopFilterTitle}>{t('workshop.threads_label') || ts('线程')}</span>
                <select
                  className={`v2-select ${styles.workshopSelect}`}
                  style={{ height: 30, minWidth: 68 }}
                  value={downloadThreads}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    if (!Number.isFinite(val)) return;
                    setDownloadThreads(val);
                    post({ type: 'workshopSetDownloadThreads', threads: val });
                    showToast(t('workshop.threads_updated', { count: val }));
                  }}
                >
                  {[1, 2, 4, 8, 12, 16].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : null}
        </aside>

        <section className={styles.workshopMain}>
          <div className={styles.workshopToolbar}>
            <label className={styles.workshopSearch}>
              <SearchIcon />
              <input
                type="search"
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) requestPage(1);
                }}
                placeholder={
                  catalog === 'resources'
                    ? t('workshop.search_resources_placeholder')
                    : ts('搜索模组、作者或说明…')
                }
                aria-label={
                  catalog === 'resources'
                    ? t('workshop.search_resources_placeholder')
                    : ts('搜索模组、作者或说明…')
                }
              />
              {query ? (
                <button
                  type="button"
                  className="v2-icon-btn"
                  onClick={() => {
                    setQuery('');
                    requestPage(1, { overrideQuery: '' });
                  }}
                  aria-label={ts('清空搜索')}
                >
                  <CloseIcon style={{ width: 14, height: 14 }} />
                </button>
              ) : null}
            </label>

            <select
              className={`v2-select ${styles.workshopSelect}`}
              value={sort}
              aria-label={ts('排序方式')}
              onChange={(e) => {
                const val = e.target.value as WorkshopSortMode;
                setSort(val);
                requestPage(1, { overrideSort: val });
              }}
            >
              <option value="updated">{ts('最近更新')}</option>
              <option value="downloads">{ts('下载最多')}</option>
              <option value="name">{ts('名称')}</option>
              {catalog === 'resources' ? <option value="size">{ts('包体大小')}</option> : null}
            </select>

            <div className={styles.workshopViewSwitch} role="group" aria-label={ts('视图模式')}>
              <button
                type="button"
                className={viewMode === 'list' ? 'on' : undefined}
                onClick={() => setViewMode('list')}
              >
                {ts('列表')}
              </button>
              <button
                type="button"
                className={viewMode === 'grid' ? 'on' : undefined}
                onClick={() => setViewMode('grid')}
              >
                {ts('卡片')}
              </button>
            </div>
          </div>

          <div className={styles.workshopScroll}>
            {listError ? (
              <div className={`${styles.workshopNotice} is-error`}>
                <p style={{ margin: 0 }}>{t('workshop.error')}</p>
                <p style={{ margin: 0, fontSize: 12 }}>{listError}</p>
                <button type="button" className="v2-btn line" onClick={() => requestPage(1)}>
                  {t('workshop.retry')}
                </button>
              </div>
            ) : null}

            {consent === 'required' ? (
              <div className={styles.workshopBlocked}>
                <h3>{t('workshop.consent_blocked_title')}</h3>
                <p>{t('workshop.consent_blocked_body')}</p>
                <div className={styles.workshopBlockedActions}>
                  <button type="button" className="v2-btn primary" onClick={openConsentModal}>
                    {t('workshop.consent_open')}
                  </button>
                </div>
                <div className={styles.workshopBlockedLinks}>
                  <a
                    className="workshop-consent-link"
                    href={FORGE_TERMS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      e.preventDefault();
                      openExternal(FORGE_TERMS_URL);
                    }}
                  >
                    {t('workshop.terms_link')}
                  </a>
                  <span className={styles.workshopLegalSep} aria-hidden="true">·</span>
                  <a
                    className="workshop-consent-link"
                    href={FORGE_PRIVACY_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      e.preventDefault();
                      openExternal(FORGE_PRIVACY_URL);
                    }}
                  >
                    {t('workshop.privacy_link')}
                  </a>
                </div>
              </div>
            ) : loading ? (
              viewMode === 'list' ? (
                <div className={styles.workshopList} aria-hidden="true">
                  {Array.from({ length: 6 }, (_, idx) => (
                    <div key={idx} className={styles.workshopRow}>
                      <div className="v2-skel" style={{ width: 56, height: 56, borderRadius: 8, flex: 'none' }} />
                      <div style={{ flex: 1, display: 'grid', gap: 6 }}>
                        <div className="v2-skel v2-skel-block" style={{ width: '40%' }} />
                        <div className="v2-skel v2-skel-block" style={{ width: '70%' }} />
                      </div>
                      <div className="v2-skel" style={{ width: 84, height: 30, borderRadius: 8 }} />
                    </div>
                  ))}
                </div>
              ) : (
                <div className={styles.workshopGrid}>
                  {Array.from({ length: 8 }, (_, idx) => (
                    <div key={idx} className="v2-skel-card" aria-hidden="true">
                      <div className="v2-skel v2-skel-thumb" />
                      <div className="v2-skel-body">
                        <div className="v2-skel v2-skel-block" style={{ width: '65%' }} />
                        <div className="v2-skel v2-skel-block" style={{ width: '90%' }} />
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : !filteredItems.length ? (
              <div className={styles.workshopEmpty}>
                <p style={{ margin: 0 }}>{ts('当前筛选下没有找到内容')}</p>
                {hasActiveFilters ? (
                  <button type="button" className="v2-btn line sm" onClick={handleResetFilters}>
                    {t('workshop.filter_reset')}
                  </button>
                ) : null}
              </div>
            ) : viewMode === 'list' ? (
              <div className={styles.workshopList}>
                {filteredItems.map((item) => {
                  const act = actionForItem(item, catalog, t, isMobileTarget);
                  const isBusyItem = installingId === item.id;
                  return (
                    <article key={item.id} className={styles.workshopRow}>
                      <div className={styles.workshopRowThumb} onClick={() => handleOpenDetail(item)}>
                        {item.coverUrl ? (
                          <img src={item.coverUrl} alt="" loading="lazy" decoding="async" />
                        ) : (
                          <span className={styles.workshopCoverFallback}>
                            {String(item.name || item.id).trim().slice(0, 2)}
                          </span>
                        )}
                      </div>
                      <div className={styles.workshopRowMain}>
                        <div className={styles.workshopRowHeader}>
                          <h3
                            className={styles.workshopRowTitle}
                            title={item.name}
                            onClick={() => handleOpenDetail(item)}
                          >
                            {item.name || item.id}
                          </h3>
                          <span className={styles.workshopVersion}>v{item.latestVersion}</span>
                          {renderChip(item)}
                          {item.featured ? (
                            <span className={styles.workshopFeatured} style={{ position: 'static' }}>
                              {t('workshop.featured')}
                            </span>
                          ) : null}
                        </div>
                        <p className={styles.workshopRowDesc}>{item.summary || t('workshop.no_summary')}</p>
                        <div className={styles.workshopRowMeta}>
                          <AuthorByline
                            owner={item.owner}
                            declaredAuthor={item.author}
                            returnPage="workshop"
                            showAvatar
                          />
                          <span>·</span>
                          <span>{formatBytes(item.sizeBytes)}</span>
                          <span>·</span>
                          <span>{t('workshop.downloads_short', { count: formatNumber(item.downloads ?? 0) })}</span>
                          {item.tags?.length ? (
                            <div className={styles.workshopRowTags}>
                              {item.tags.slice(0, 4).map((tg) => (
                                <span key={tg}>{tg}</span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                        <StickerBar kind={catalog === 'resources' ? 'resource' : 'mod'} modId={item.id} />
                      </div>
                      <div className={styles.workshopRowActions}>
                        <button
                          type="button"
                          className={`v2-btn ${isBusyItem ? 'line' : act.disabled ? 'ghost' : 'line'}`}
                          disabled={isBusyItem || act.disabled}
                          onClick={() => handleInstall(item, act.version)}
                        >
                          {isBusyItem ? t('workshop.installing') : act.label}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className={styles.workshopGrid}>
                {filteredItems.map((item) => {
                  const act = actionForItem(item, catalog, t, isMobileTarget);
                  const isBusyItem = installingId === item.id;
                  return (
                    <article
                      key={item.id}
                      className={`${styles.workshopCard}${isBusyItem ? ' is-installing' : ''}`}
                    >
                      <button
                        type="button"
                        className={styles.workshopCover}
                        onClick={() => handleOpenDetail(item)}
                        aria-label={item.name || item.id}
                      >
                        {item.coverUrl ? (
                          <img src={item.coverUrl} alt="" loading="lazy" decoding="async" />
                        ) : (
                          <span className={styles.workshopCoverFallback}>
                            {String(item.name || item.id).trim().slice(0, 2)}
                          </span>
                        )}
                        {item.featured ? <span className={styles.workshopFeatured}>{t('workshop.featured')}</span> : null}
                        {catalog === 'resources' && (item.typeName || item.type) ? (
                          <span className={styles.workshopTypeBadge}>{item.typeName || item.type}</span>
                        ) : null}
                        {catalog === 'resources' && item.contentRating && item.contentRating !== 'general' ? (
                          <span className={styles.workshopRatingBadge}>
                            {item.contentRating === 'mature'
                              ? t('workshop.rating_mature')
                              : t('workshop.rating_teen')}
                          </span>
                        ) : null}
                      </button>
                      <div className={styles.workshopCardBody}>
                        <div className={styles.workshopCardHead}>
                          <h3 title={item.name} onClick={() => handleOpenDetail(item)}>
                            {item.name || item.id}
                          </h3>
                          <span className={styles.workshopVersion}>v{item.latestVersion}</span>
                        </div>
                        <p className={styles.workshopCardSummary}>{item.summary || t('workshop.no_summary')}</p>
                        {item.tags?.length ? (
                          <div className={styles.workshopTags}>
                            {item.tags.slice(0, 3).map((tg) => (
                              <span key={tg}>{tg}</span>
                            ))}
                          </div>
                        ) : null}
                        <div className={styles.workshopCardMeta}>
                          <AuthorByline
                            owner={item.owner}
                            declaredAuthor={item.author}
                            returnPage="workshop"
                            showAvatar
                          />
                          <span>·</span>
                          <span>{formatBytes(item.sizeBytes)}</span>
                          <span>·</span>
                          <span>{t('workshop.downloads_short', { count: formatNumber(item.downloads ?? 0) })}</span>
                        </div>
                        <StickerBar kind={catalog === 'resources' ? 'resource' : 'mod'} modId={item.id} />
                        <div className={styles.workshopCardFoot}>
                          <span>{renderChip(item)}</span>
                          <button
                            type="button"
                            className="v2-btn line"
                            style={{ height: 30, fontSize: 12 }}
                            disabled={isBusyItem || act.disabled}
                            onClick={() => handleInstall(item, act.version)}
                          >
                            {isBusyItem ? ts('安装中…') : act.label}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {pages > 1 ? (
              <div className={styles.workshopPager}>
                <button
                  type="button"
                  className="v2-btn line"
                  disabled={page <= 1}
                  onClick={() => requestPage(page - 1)}
                >
                  {ts('上一页')}
                </button>
                <div className={styles.workshopPageNumbers}>
                  {pageNumbers.map((num, idx) =>
                    num === '...' ? (
                      <span key={`e-${idx}`} style={{ padding: '0 6px' }}>
                        …
                      </span>
                    ) : (
                      <button
                        key={num}
                        type="button"
                        className={`v2-btn line ${styles.workshopPageNum}${num === page ? ' is-active' : ''}`}
                        style={{ height: 30, padding: '0 10px' }}
                        onClick={() => requestPage(num)}
                      >
                        {num}
                      </button>
                    ),
                  )}
                </div>
                <button
                  type="button"
                  className="v2-btn line"
                  disabled={page >= pages}
                  onClick={() => requestPage(page + 1)}
                >
                  {ts('下一页')}
                </button>
                <span>
                  {t(catalog === 'resources' ? 'workshop.total_resources' : 'workshop.total', {
                    total: formatNumber(total),
                  })}
                </span>
              </div>
            ) : items.length ? (
              <div className={styles.workshopNotice}>
                {t(catalog === 'resources' ? 'workshop.total_resources' : 'workshop.total', {
                  total: formatNumber(total),
                })}
              </div>
            ) : null}
          </div>
        </section>
      </div>
      )}
    </div>
  );
}
