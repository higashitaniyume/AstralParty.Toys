import { useEffect, useMemo } from 'react';
import { post } from '@/bridge/host';
import { useTargetGuard } from '@/hooks/useTargetGuard';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { TargetGuardNotice } from '@/ui/TargetGuardNotice';
import { CloseIcon, RefreshIcon, SearchIcon } from '@/ui/icons';
import { AuthorByline } from './AuthorByline';
import { StickerBar } from './StickerBar';
import { actionForItem, formatBytes } from './workshopHelpers';
import {
  type WorkshopCatalog,
  type WorkshopItem,
  type WorkshopSortMode,
  type WorkshopStatusFilter,
  useWorkshopStore,
} from './workshopStore';
import './workshop.css';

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
  const setLoading = useWorkshopStore((s) => s.setLoading);
  const openConsentModal = useWorkshopStore((s) => s.openConsentModal);
  const openDetailState = useWorkshopStore((s) => s.openDetailState);
  const startInstall = useWorkshopStore((s) => s.startInstall);

  const requestPage = (
    targetPage: number,
    options?: {
      refresh?: boolean;
      overrideCatalog?: WorkshopCatalog;
      overrideSort?: WorkshopSortMode;
      overrideTag?: string;
      overrideResourceType?: string;
      overrideRating?: string;
    },
  ) => {
    const cat = options?.overrideCatalog ?? catalog;
    setLoading(true, targetPage);
    if (cat === 'resources') {
      post({
        type: 'workshopResourceList',
        resourceType: options?.overrideResourceType ?? resourceType,
        query,
        tag: options?.overrideTag ?? tag,
        rating: options?.overrideRating ?? rating,
        sort: options?.overrideSort ?? sort,
        page: targetPage,
      });
    } else {
      post({
        type: 'workshopList',
        query,
        tag: options?.overrideTag ?? tag,
        sort: options?.overrideSort ?? sort,
        page: targetPage,
        refresh: Boolean(options?.refresh),
      });
    }
  };

  useEffect(() => {
    if (!loaded && !loading && consent !== 'required') {
      requestPage(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  const filteredItems = useMemo(() => {
    if (statusFilter === 'all') return items;
    return items.filter((item) => {
      const isBuiltIn = Boolean(item.builtIn);
      const inst = item.installedVersion || '';
      const lat = item.latestVersion || '';
      const isInstalled = Boolean(inst) && !isBuiltIn;
      const isUpdatable = isInstalled && Boolean(lat) && inst !== lat;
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
    setCatalog(next);
    requestPage(1, { overrideCatalog: next, overrideTag: '' });
  };

  const sourceUrl = baseUrl || librarySettings?.workshopUrl || '';
  const pageNumbers = useMemo(() => buildPageNumbers(page, pages), [page, pages]);

  const renderChip = (item: WorkshopItem) => {
    if (item.builtIn) return <span className="workshop-chip is-builtin">{t('workshop.builtin')}</span>;
    if (!item.installedVersion) return null;
    if (item.enabled === false) return <span className="workshop-chip is-off">{t('workshop.chip_disabled')}</span>;
    return (
      <span className="workshop-chip is-installed">
        {t('workshop.chip_installed', { version: item.installedVersion })}
      </span>
    );
  };

  return (
    <div className="workshop-page">
      <div style={{ padding: '16px var(--v2-ws-gutter) 0' }}>
        <TargetGuardNotice />
      </div>

      <header className="workshop-header">
        <div className="workshop-header-left">
          <h2>{t('nav.workshop') || ts('市场')}</h2>
          {sourceUrl ? (
            <span className="workshop-source" title={sourceUrl}>
              {sourceUrl}
            </span>
          ) : null}
        </div>
        <div className="workshop-header-actions">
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

      <div className="workshop-catalog-bar">
        <div className="workshop-catalog-switch" role="tablist" aria-label={ts('市场分类')}>
          <button
            type="button"
            role="tab"
            aria-selected={catalog === 'mods'}
            className={`workshop-catalog-tab${catalog === 'mods' ? ' is-active' : ''}`}
            onClick={() => handleSwitchCatalog('mods')}
          >
            {t('workshop.catalog_mods') || ts('模组')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={catalog === 'resources'}
            className={`workshop-catalog-tab${catalog === 'resources' ? ' is-active' : ''}`}
            onClick={() => handleSwitchCatalog('resources')}
          >
            {t('workshop.catalog_resources') || ts('资源包')}
          </button>
        </div>

        {catalog === 'resources' && resourceTypes.length ? (
          <div className="workshop-type-pills">
            <button
              type="button"
              className={`workshop-type-pill${resourceType === '' ? ' is-active' : ''}`}
              onClick={() => {
                setResourceType('');
                requestPage(1, { overrideResourceType: '' });
              }}
            >
              {t('workshop.types_all')}
            </button>
            {resourceTypes
              .filter((rt) => rt && rt.enabled !== false)
              .map((rt) => {
                const rtKey = rt.type || rt.id || '';
                const rtLabel = rt.displayName || rt.name || rtKey;
                return (
                  <button
                    key={rtKey}
                    type="button"
                    title={rt.description || undefined}
                    className={`workshop-type-pill${resourceType === rtKey ? ' is-active' : ''}`}
                    onClick={() => {
                      setResourceType(rtKey);
                      requestPage(1, { overrideResourceType: rtKey });
                    }}
                  >
                    {rtLabel}
                  </button>
                );
              })}
          </div>
        ) : null}

        <span className="v2-top-spacer" />

        {catalog === 'resources' ? (
          <label className="workshop-threads-picker" title={t('workshop.download_threads')}>
            <span style={{ fontSize: 12 }}>{t('workshop.threads_label') || ts('线程')}</span>
            <select
              className="workshop-select"
              style={{ height: 30, minWidth: 64 }}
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
        ) : null}
      </div>

      <div className="workshop-toolbar">
        <label className="workshop-search">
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
                window.setTimeout(() => requestPage(1), 0);
              }}
              aria-label={ts('清空搜索')}
            >
              <CloseIcon style={{ width: 14, height: 14 }} />
            </button>
          ) : null}
        </label>

        <select
          className="workshop-select"
          value={tag}
          aria-label={ts('标签筛选')}
          onChange={(e) => {
            const val = e.target.value;
            setTag(val);
            requestPage(1, { overrideTag: val });
          }}
        >
          <option value="">{ts('全部标签')}</option>
          {tags.map((tk) => (
            <option key={tk} value={tk}>
              {tk}
            </option>
          ))}
        </select>

        {catalog === 'resources' ? (
          <select
            className="workshop-select"
            value={rating}
            aria-label={ts('内容分级')}
            onChange={(e) => {
              const val = e.target.value;
              setRating(val);
              requestPage(1, { overrideRating: val });
            }}
          >
            <option value="">{ts('全部分级')}</option>
            <option value="general">{ts('普通')}</option>
            <option value="teen">{t('workshop.rating_teen') || ts('青少年')}</option>
            <option value="mature">{t('workshop.rating_mature') || ts('成人')}</option>
          </select>
        ) : null}

        <select
          className="workshop-select"
          value={statusFilter}
          aria-label={ts('安装状态')}
          onChange={(e) => setStatusFilter(e.target.value as WorkshopStatusFilter)}
        >
          <option value="all">{ts('全部状态')}</option>
          <option value="updatable">{ts('可更新')}</option>
          <option value="installed">{ts('已安装')}</option>
          <option value="not_installed">{ts('未安装')}</option>
          {catalog === 'mods' ? <option value="builtin">{ts('内置')}</option> : null}
        </select>

        <select
          className="workshop-select"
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

        <div className="workshop-view-switch" role="group" aria-label={ts('视图模式')}>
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

      <div className="workshop-scroll">
        {listError ? (
          <div className="workshop-notice is-error">
            <p style={{ margin: 0 }}>{t('workshop.error')}</p>
            <p style={{ margin: 0, fontSize: 12 }}>{listError}</p>
            <button type="button" className="v2-btn line" onClick={() => requestPage(1)}>
              {t('workshop.retry')}
            </button>
          </div>
        ) : null}

        {consent === 'required' ? (
          <div className="workshop-blocked">
            <h3>{t('workshop.consent_blocked_title')}</h3>
            <p>{t('workshop.consent_blocked_body')}</p>
            <button type="button" className="v2-btn line" onClick={openConsentModal}>
              {t('workshop.consent_open')}
            </button>
          </div>
        ) : loading ? (
          viewMode === 'list' ? (
            <div className="workshop-list" aria-hidden="true">
              {Array.from({ length: 6 }, (_, idx) => (
                <div key={idx} className="workshop-row">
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
            <div className="workshop-grid">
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
          <div className="workshop-empty">
            <p>{ts('当前筛选下没有找到内容')}</p>
          </div>
        ) : viewMode === 'list' ? (
          <div className="workshop-list">
            {filteredItems.map((item) => {
              const act = actionForItem(item, catalog, t, isMobileTarget);
              const isBusyItem = installingId === item.id;
              return (
                <article key={item.id} className="workshop-row">
                  <div className="workshop-row-thumb" onClick={() => handleOpenDetail(item)}>
                    {item.coverUrl ? (
                      <img src={item.coverUrl} alt="" loading="lazy" />
                    ) : (
                      <span className="workshop-cover-fallback">
                        {String(item.name || item.id).trim().slice(0, 2)}
                      </span>
                    )}
                  </div>
                  <div className="workshop-row-main">
                    <div className="workshop-row-header">
                      <h3
                        className="workshop-row-title"
                        title={item.name}
                        onClick={() => handleOpenDetail(item)}
                      >
                        {item.name || item.id}
                      </h3>
                      <span className="workshop-version">v{item.latestVersion}</span>
                      {renderChip(item)}
                      {item.featured ? (
                        <span className="workshop-featured" style={{ position: 'static' }}>
                          {t('workshop.featured')}
                        </span>
                      ) : null}
                    </div>
                    <p className="workshop-row-desc">{item.summary || t('workshop.no_summary')}</p>
                    <div className="workshop-row-meta">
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
                        <div className="workshop-row-tags">
                          {item.tags.slice(0, 3).map((tg) => (
                            <span key={tg}>{tg}</span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <StickerBar kind={catalog === 'resources' ? 'resource' : 'mod'} modId={item.id} />
                  </div>
                  <div className="workshop-row-actions">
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
          <div className="workshop-grid">
            {filteredItems.map((item) => {
              const act = actionForItem(item, catalog, t, isMobileTarget);
              const isBusyItem = installingId === item.id;
              return (
                <article
                  key={item.id}
                  className={`workshop-card${isBusyItem ? ' is-installing' : ''}`}
                >
                  <button
                    type="button"
                    className="workshop-cover"
                    onClick={() => handleOpenDetail(item)}
                    aria-label={item.name || item.id}
                  >
                    {item.coverUrl ? (
                      <img src={item.coverUrl} alt="" loading="lazy" />
                    ) : (
                      <span className="workshop-cover-fallback">
                        {String(item.name || item.id).trim().slice(0, 2)}
                      </span>
                    )}
                    {item.featured ? <span className="workshop-featured">{t('workshop.featured')}</span> : null}
                    {catalog === 'resources' && (item.typeName || item.type) ? (
                      <span className="workshop-type-badge">{item.typeName || item.type}</span>
                    ) : null}
                    {catalog === 'resources' && item.contentRating && item.contentRating !== 'general' ? (
                      <span className="workshop-rating-badge">
                        {item.contentRating === 'mature'
                          ? t('workshop.rating_mature')
                          : t('workshop.rating_teen')}
                      </span>
                    ) : null}
                  </button>
                  <div className="workshop-card-body">
                    <div className="workshop-card-head">
                      <h3 title={item.name} onClick={() => handleOpenDetail(item)}>
                        {item.name || item.id}
                      </h3>
                      <span className="workshop-version">v{item.latestVersion}</span>
                    </div>
                    <p className="workshop-card-summary">{item.summary || t('workshop.no_summary')}</p>
                    {item.tags?.length ? (
                      <div className="workshop-tags">
                        {item.tags.slice(0, 3).map((tg) => (
                          <span key={tg}>{tg}</span>
                        ))}
                      </div>
                    ) : null}
                    <div className="workshop-card-meta">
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
                    <div className="workshop-card-foot">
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
          <div className="workshop-pager">
            <button
              type="button"
              className="v2-btn line"
              disabled={page <= 1}
              onClick={() => requestPage(page - 1)}
            >
              {ts('上一页')}
            </button>
            <div className="workshop-page-numbers">
              {pageNumbers.map((num, idx) =>
                num === '...' ? (
                  <span key={`e-${idx}`} style={{ padding: '0 6px' }}>
                    …
                  </span>
                ) : (
                  <button
                    key={num}
                    type="button"
                    className={`v2-btn line workshop-page-num${num === page ? ' is-active' : ''}`}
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
          <div className="workshop-notice">
            {t(catalog === 'resources' ? 'workshop.total_resources' : 'workshop.total', {
              total: formatNumber(total),
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}
