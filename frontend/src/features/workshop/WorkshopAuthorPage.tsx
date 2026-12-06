import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { MarkdownView } from '@/ui/MarkdownView';
import { ArrowLeftIcon, RefreshIcon } from '@/ui/icons';
import { StickerBar } from './StickerBar';
import {
  actionForItem,
  authorUrl,
  formatBytes,
  formatDate,
} from './workshopHelpers';
import {
  type WorkshopAuthorTab,
  type WorkshopItem,
  useWorkshopStore,
} from './workshopStore';
import './workshop.css';

export function WorkshopAuthorPage() {
  const { t, ts, formatNumber } = useI18n();
  const librarySettings = useAppStore((s) => s.librarySettings);
  const navigate = useAppStore((s) => s.navigate);
  const showToast = useAppStore((s) => s.showToast);

  const authorSlug = useWorkshopStore((s) => s.authorSlug);
  const authorLoading = useWorkshopStore((s) => s.authorLoading);
  const authorError = useWorkshopStore((s) => s.authorError);
  const authorProfile = useWorkshopStore((s) => s.authorProfile);
  const authorTab = useWorkshopStore((s) => s.authorTab);
  const authorReturnPage = useWorkshopStore((s) => s.authorReturnPage);
  const detailId = useWorkshopStore((s) => s.detailId);
  const baseUrl = useWorkshopStore((s) => s.baseUrl);
  const consent = useWorkshopStore((s) => s.consent);
  const installingId = useWorkshopStore((s) => s.installingId);

  const openAuthorState = useWorkshopStore((s) => s.openAuthorState);
  const setAuthorTab = useWorkshopStore((s) => s.setAuthorTab);
  const openDetailState = useWorkshopStore((s) => s.openDetailState);
  const openConsentModal = useWorkshopStore((s) => s.openConsentModal);
  const startInstall = useWorkshopStore((s) => s.startInstall);

  const handleBack = () => {
    if (authorReturnPage === 'workshopDetail' && detailId) {
      navigate('workshopDetail');
    } else {
      navigate('workshop');
    }
  };

  const backLabel =
    authorReturnPage === 'workshopDetail' && detailId
      ? t('workshop.author_back_detail')
      : ts('返回市场');

  const requestRefresh = () => {
    if (!authorSlug) return;
    openAuthorState(authorSlug, authorReturnPage);
    post({ type: 'workshopAuthor', slug: authorSlug });
  };

  const handleOpenItem = (item: WorkshopItem, kind: 'mod' | 'resource') => {
    openDetailState(item.id, kind);
    navigate('workshopDetail');
    post({
      type: kind === 'resource' ? 'workshopResourceDetail' : 'workshopDetail',
      id: item.id,
    });
  };

  const handleInstallItem = (item: WorkshopItem, kind: 'mod' | 'resource', version?: string) => {
    if (consent !== 'granted') {
      openConsentModal();
      return;
    }
    if (installingId) {
      showToast(t('workshop.busy'));
      return;
    }
    startInstall(item.id, version || item.latestVersion || '', kind, item.name || item.id);
    if (kind === 'resource') {
      post({ type: 'workshopResourceInstall', id: item.id, version: version || '' });
    } else {
      post({ type: 'workshopInstall', id: item.id, version: version || '' });
    }
  };

  const renderChip = (item: WorkshopItem, kind: 'mod' | 'resource') => {
    if (kind === 'mod' && item.builtIn) {
      return <span className="workshop-chip is-builtin">{t('workshop.builtin')}</span>;
    }
    if (item.installedVersion) {
      if (kind === 'mod' && item.enabled === false) {
        return <span className="workshop-chip is-off">{t('workshop.chip_disabled')}</span>;
      }
      return (
        <span className="workshop-chip is-installed">
          {t('workshop.chip_installed', { version: item.installedVersion })}
        </span>
      );
    }
    return null;
  };

  const webLink = authorUrl(baseUrl, authorSlug, librarySettings?.workshopUrl);

  if (authorError) {
    return (
      <div className="workshop-page">
        <header className="workshop-header">
          <div className="workshop-header-left">
            <button type="button" className="v2-btn line" onClick={handleBack}>
              <ArrowLeftIcon style={{ width: 15, height: 15 }} />
              {backLabel}
            </button>
          </div>
        </header>
        <div className="workshop-scroll">
          <div className="workshop-notice is-error">
            <p style={{ margin: 0 }}>{authorError}</p>
            <button type="button" className="v2-btn line" onClick={requestRefresh}>
              {t('workshop.retry')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!authorProfile) {
    return (
      <div className="workshop-page">
        <header className="workshop-header">
          <div className="workshop-header-left">
            <button type="button" className="v2-btn line" onClick={handleBack}>
              <ArrowLeftIcon style={{ width: 15, height: 15 }} />
              {backLabel}
            </button>
            <h2>{authorSlug}</h2>
          </div>
        </header>
        <div className="workshop-scroll">
          <p className="v2-muted">{t('workshop.author_loading')}</p>
        </div>
      </div>
    );
  }

  const mods = authorProfile.mods ?? [];
  const resources = authorProfile.resources ?? [];
  const totalCount = mods.length + resources.length;
  const displayName = authorProfile.displayName || authorSlug;
  const initial = displayName.trim().slice(0, 1).toUpperCase() || '?';
  const joinedText = authorProfile.joinedAt ? formatDate(authorProfile.joinedAt).slice(0, 10) : '';

  const visibleEntries: Array<{ kind: 'mod' | 'resource'; item: WorkshopItem }> =
    authorTab === 'mods'
      ? mods.map((item) => ({ kind: 'mod' as const, item }))
      : authorTab === 'resources'
        ? resources.map((item) => ({ kind: 'resource' as const, item }))
        : [
            ...mods.map((item) => ({ kind: 'mod' as const, item })),
            ...resources.map((item) => ({ kind: 'resource' as const, item })),
          ];

  return (
    <div className="workshop-page">
      <header className="workshop-header">
        <div className="workshop-header-left">
          <button type="button" className="v2-btn line" onClick={handleBack}>
            <ArrowLeftIcon style={{ width: 15, height: 15 }} />
            {backLabel}
          </button>
          <h2 style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {displayName}
          </h2>
        </div>
        <div className="workshop-header-actions">
          {webLink ? (
            <a
              className="v2-btn line"
              style={{ textDecoration: 'none' }}
              href={webLink}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('workshop.author_open_web')}
            </a>
          ) : null}
          <button
            type="button"
            className="v2-btn line"
            disabled={authorLoading}
            onClick={requestRefresh}
          >
            <RefreshIcon style={{ width: 15, height: 15 }} />
            {ts('刷新')}
          </button>
        </div>
      </header>

      <div className="workshop-scroll">
        <div className="workshop-detail-content">
          {/* Author Hero */}
          <section className="workshop-author-hero">
            <div className="workshop-avatar workshop-avatar-lg" aria-hidden="true">
              {authorProfile.avatarUrl ? (
                <img src={authorProfile.avatarUrl} alt={displayName} />
              ) : (
                <span>{initial}</span>
              )}
            </div>

            <div className="workshop-author-hero-main">
              <div className="workshop-author-hero-title">
                <h3>{displayName}</h3>
                {authorProfile.handle ? (
                  <span className="workshop-mini-badge is-mono">@{authorProfile.handle}</span>
                ) : null}
                {authorProfile.publicUid > 0 ? (
                  <span className="workshop-mini-badge is-mono">UID {authorProfile.publicUid}</span>
                ) : null}
                {joinedText ? (
                  <span className="workshop-author-joined">
                    {t('workshop.author_joined', { date: joinedText })}
                  </span>
                ) : null}
              </div>

              {authorProfile.bio?.trim() ? (
                <div className="workshop-author-bio">
                  <MarkdownView markdown={authorProfile.bio} />
                </div>
              ) : (
                <p className="workshop-author-bio-empty">{t('workshop.author_no_bio')}</p>
              )}

              <div className="workshop-author-stats">
                <div className="workshop-author-stat">
                  <strong>{formatNumber(authorProfile.stats?.modCount ?? mods.length)}</strong>
                  <span>{t('workshop.author_stat_mods')}</span>
                </div>
                <div className="workshop-author-stat">
                  <strong>{formatNumber(authorProfile.stats?.resourceCount ?? resources.length)}</strong>
                  <span>{t('workshop.author_stat_resources')}</span>
                </div>
                <div className="workshop-author-stat">
                  <strong>{formatNumber(authorProfile.stats?.totalDownloads ?? 0)}</strong>
                  <span>{t('workshop.author_stat_downloads')}</span>
                </div>
              </div>
            </div>
          </section>

          {/* Works Tabs */}
          <div className="workshop-tabs" role="tablist" aria-label={t('workshop.author_works_label')}>
            {(
              [
                ['all', t('workshop.author_tab_all', { count: totalCount })],
                ['mods', t('workshop.author_tab_mods', { count: mods.length })],
                ['resources', t('workshop.author_tab_resources', { count: resources.length })],
              ] as Array<[WorkshopAuthorTab, string]>
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={authorTab === tabId}
                className={`workshop-tab${authorTab === tabId ? ' is-active' : ''}`}
                onClick={() => setAuthorTab(tabId)}
              >
                {label}
              </button>
            ))}
          </div>

          {visibleEntries.length === 0 ? (
            <div className="workshop-empty">
              <p style={{ margin: 0 }}>{t('workshop.author_no_works')}</p>
            </div>
          ) : (
            <div className="workshop-grid">
              {visibleEntries.map(({ kind, item }) => {
                const catalogKind = kind === 'resource' ? 'resources' : 'mods';
                const act = actionForItem(item, catalogKind, t);
                const isBusyItem = installingId === item.id;
                return (
                  <article
                    key={`${kind}:${item.id}`}
                    className={`workshop-card${isBusyItem ? ' is-installing' : ''}`}
                  >
                    <button
                      type="button"
                      className="workshop-cover"
                      onClick={() => handleOpenItem(item, kind)}
                      aria-label={item.name || item.id}
                    >
                      {item.coverUrl ? (
                        <img src={item.coverUrl} alt="" loading="lazy" />
                      ) : (
                        <span className="workshop-cover-fallback">
                          {String(item.name || item.id).trim().slice(0, 2)}
                        </span>
                      )}
                      {item.featured ? (
                        <span className="workshop-featured">{t('workshop.featured')}</span>
                      ) : null}
                      <span className="workshop-type-badge">
                        {kind === 'resource'
                          ? item.typeName || item.type || t('workshop.catalog_resources')
                          : t('workshop.catalog_mods')}
                      </span>
                    </button>
                    <div className="workshop-card-body">
                      <div className="workshop-card-head">
                        <h3 title={item.name} onClick={() => handleOpenItem(item, kind)}>
                          {item.name || item.id}
                        </h3>
                        <span className="workshop-version">v{item.latestVersion}</span>
                      </div>
                      <p className="workshop-card-summary">
                        {item.summary || t('workshop.no_summary')}
                      </p>
                      {item.tags?.length ? (
                        <div className="workshop-tags">
                          {item.tags.slice(0, 3).map((tg) => (
                            <span key={tg}>{tg}</span>
                          ))}
                        </div>
                      ) : null}
                      <div className="workshop-card-meta">
                        <span>{formatBytes(item.sizeBytes)}</span>
                        <span>·</span>
                        <span>
                          {t('workshop.downloads_short', {
                            count: formatNumber(item.downloads ?? 0),
                          })}
                        </span>
                      </div>
                      <StickerBar kind={kind} modId={item.id} />
                      <div className="workshop-card-foot">
                        <span>{renderChip(item, kind)}</span>
                        <button
                          type="button"
                          className="v2-btn line"
                          style={{ height: 30, fontSize: 12 }}
                          disabled={isBusyItem || act.disabled}
                          onClick={() => handleInstallItem(item, kind, act.version)}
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
        </div>
      </div>
    </div>
  );
}
