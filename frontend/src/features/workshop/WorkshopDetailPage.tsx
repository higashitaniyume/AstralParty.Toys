import { useRef, useState } from 'react';
import { post } from '@/bridge/host';
import { useTargetGuard } from '@/hooks/useTargetGuard';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import { MarkdownView } from '@/ui/MarkdownView';
import { ProgressBar } from '@/ui/ProgressBar';
import { TargetGuardNotice } from '@/ui/TargetGuardNotice';
import { ArrowLeftIcon, CloseIcon, RefreshIcon, ShieldIcon } from '@/ui/icons';
import { useDevicesStore } from '@/features/devices/devicesStore';
import { useSkinsStore, type SkinsTabId } from '@/features/skins/skinsStore';
import { AuthorByline } from './AuthorByline';
import { ForgeAnnouncementsBanner } from './ForgeAnnouncementsBanner';
import { StickerBar } from './StickerBar';
import { WorkshopCommentForm } from './WorkshopCommentForm';
import {
  actionForItem,
  commentUrl,
  describePermissions,
  describePlatforms,
  externalUrl,
  formatAttributes,
  formatBytes,
  formatDate,
  formatProgressDetail,
} from './workshopHelpers';
import { type WorkshopDetailTab, useWorkshopStore } from './workshopStore';
import styles from './WorkshopDetail.module.css';
import sharedStyles from './Workshop.module.css';

export function WorkshopDetailPage() {
  const { t, ts, formatNumber } = useI18n();
  const { isMobileTarget } = useTargetGuard();
  const librarySettings = useAppStore((s) => s.librarySettings);
  const navigate = useAppStore((s) => s.navigate);
  const showToast = useAppStore((s) => s.showToast);

  const detail = useWorkshopStore((s) => s.detail);
  const detailKind = useWorkshopStore((s) => s.detailKind);
  const detailId = useWorkshopStore((s) => s.detailId);
  const detailTab = useWorkshopStore((s) => s.detailTab);
  const detailError = useWorkshopStore((s) => s.detailError);
  const baseUrl = useWorkshopStore((s) => s.baseUrl);
  const consent = useWorkshopStore((s) => s.consent);
  const installingId = useWorkshopStore((s) => s.installingId);
  const progress = useWorkshopStore((s) => s.progress);
  const lastInstalledJump = useWorkshopStore((s) => s.lastInstalledJump);

  const setDetailTab = useWorkshopStore((s) => s.setDetailTab);
  const openConsentModal = useWorkshopStore((s) => s.openConsentModal);
  const startInstall = useWorkshopStore((s) => s.startInstall);

  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const tabsRef = useRef<HTMLDivElement>(null);

  const openCommentsTab = () => {
    setDetailTab('comments');
    window.requestAnimationFrame(() => {
      tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const requestRefresh = () => {
    if (!detailId) return;
    post({
      type: detailKind === 'resource' ? 'workshopResourceDetail' : 'workshopDetail',
      id: detailId,
    });
  };

  const handleInstall = (version?: string) => {
    if (!detail) return;
    if (consent !== 'granted') {
      openConsentModal();
      return;
    }
    if (installingId) {
      showToast(t('workshop.busy'));
      return;
    }
    startInstall(detail.id, version || detail.latestVersion || '', detailKind, detail.name || detail.id);
    if (detailKind === 'resource') {
      post({ type: 'workshopResourceInstall', id: detail.id, version: version || '' });
    } else {
      post({ type: 'workshopInstall', id: detail.id, version: version || '' });
    }
  };

  const jumpToManage = (jumpPage: string) => {
    if (jumpPage === 'devices') {
      useDevicesStore.getState().setTab('skins');
      navigate('devices');
      return;
    }
    const tabMap: Record<string, SkinsTabId> = {
      contentPatcher: 'contentPatcher',
      skins: 'cards',
      characterSkins: 'characters',
      audioSkins: 'audio',
      resourceMods: 'resource',
      homeBackground: 'homebg',
    };
    const nextTab = tabMap[jumpPage];
    if (nextTab) {
      if (nextTab === 'contentPatcher') {
        useSkinsStore.getState().openCpPack(null);
      }
      useSkinsStore.getState().setTab(nextTab);
    }
    navigate('skins');
  };

  if (detailError) {
    return (
      <div className={sharedStyles.workshopPage}>
        <header className={sharedStyles.workshopHeader}>
          <div className={sharedStyles.workshopHeaderLeft}>
            <button type="button" className="v2-btn line" onClick={() => navigate('workshop')}>
              <ArrowLeftIcon style={{ width: 15, height: 15 }} />
              {ts('返回市场')}
            </button>
          </div>
        </header>
        <div className={sharedStyles.workshopScroll}>
          <div className={`${sharedStyles.workshopNotice} is-error`}>
            <p style={{ margin: 0 }}>{detailError}</p>
            <button type="button" className="v2-btn line" onClick={requestRefresh}>
              {t('workshop.retry')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className={sharedStyles.workshopPage}>
        <header className={sharedStyles.workshopHeader}>
          <div className={sharedStyles.workshopHeaderLeft}>
            <button type="button" className="v2-btn line" onClick={() => navigate('workshop')}>
              <ArrowLeftIcon style={{ width: 15, height: 15 }} />
              {ts('返回市场')}
            </button>
            <h2>{detailId}</h2>
          </div>
        </header>
        <div className={sharedStyles.workshopScroll}>
          <p className="v2-muted">{ts('正在读取详情…')}</p>
        </div>
      </div>
    );
  }

  const isRes = detailKind === 'resource';
  const versions = detail.versions ?? [];
  const latestVer =
    versions.find((v) => v.version === detail.latestVersion) ?? versions[0];
  const act = actionForItem(detail, isRes ? 'resources' : 'mods', t, isMobileTarget);
  const isInstallingThis = installingId === detail.id;
  const commentsLink = commentUrl(baseUrl, detail.id, detailKind, librarySettings?.workshopUrl);
  const repoUrl = externalUrl(detail.repositoryUrl);
  const sourceUrl = externalUrl(latestVer?.sourceUrl);
  const permissions = describePermissions(latestVer?.permissions, t);
  const platforms = describePlatforms(latestVer?.platforms, t);
  const attrs = formatAttributes(detail.attributes);
  const previews = (detail.previews ?? []).filter((p) => Boolean(p));
  const readyPreviews = previews.filter((p) => Boolean(p.url));
  const showJump = lastInstalledJump?.id === detail.id && lastInstalledJump.jumpPage;

  const pct =
    isInstallingThis &&
    (progress?.phase === 'download' || progress?.phase === 'install' || progress?.phase === 'device') &&
    typeof progress.percent === 'number'
      ? progress.percent
      : null;

  return (
    <div className={sharedStyles.workshopPage}>
      <ForgeAnnouncementsBanner />
      <header className={sharedStyles.workshopHeader}>
        <div className={sharedStyles.workshopHeaderLeft}>
          <button type="button" className="v2-btn line" onClick={() => navigate('workshop')}>
            <ArrowLeftIcon style={{ width: 15, height: 15 }} />
            {ts('返回市场')}
          </button>
          <h2 style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {detail.name || detail.id}
          </h2>
        </div>
        <div className={sharedStyles.workshopHeaderActions}>
          <button type="button" className="v2-btn line" onClick={requestRefresh}>
            <RefreshIcon style={{ width: 15, height: 15 }} />
            {ts('刷新')}
          </button>
        </div>
      </header>

      <div className={sharedStyles.workshopScroll}>
        <div className={sharedStyles.workshopDetailContent}>
          <TargetGuardNotice />
          {/* Hero */}
          <div className={styles.workshopDetailHero}>
            <div className={sharedStyles.workshopDetailCover}>
              {detail.coverUrl ? (
                <img src={detail.coverUrl} alt="" />
              ) : (
                <span className={sharedStyles.workshopCoverFallback}>
                  {String(detail.name || detail.id).trim().slice(0, 2)}
                </span>
              )}
            </div>
            <div className={styles.workshopDetailMain}>
              <div className={styles.workshopDetailTitle}>
                <h3>{detail.name || detail.id}</h3>
                {detail.featured ? <span className={sharedStyles.workshopMiniBadge}>{t('workshop.featured')}</span> : null}
              </div>
              <p style={{ margin: 0, color: 'var(--gp-text-sub)', fontSize: 13 }}>
                {detail.summary || t('workshop.no_summary')}
              </p>
              {detail.tags?.length ? (
                <div className={sharedStyles.workshopTags}>
                  {detail.tags.map((tg) => (
                    <span key={tg}>{tg}</span>
                  ))}
                </div>
              ) : null}
              <div className={styles.workshopDetailMeta}>
                <span className={styles.workshopDetailAuthorSlot}>
                  {t('workshop.author')}{' '}
                  <AuthorByline
                    owner={detail.owner}
                    declaredAuthor={detail.author}
                    returnPage="workshopDetail"
                    showAvatar
                  />
                </span>
                <span>
                  {t('workshop.latest')} v{detail.latestVersion || '—'}
                </span>
                {latestVer ? <span>{formatBytes(latestVer.sizeBytes)}</span> : null}
                <span>{t('workshop.downloads_short', { count: formatNumber(detail.downloads ?? 0) })}</span>
                <span>
                  {t('workshop.updated')} {formatDate(detail.updatedAt)}
                </span>
              </div>
              <div className={styles.workshopDetailActions}>
                {!detail.builtIn ? (
                  <button
                    type="button"
                    className={styles.workshopLicenseTag}
                    style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                    onClick={() => setDetailTab('license')}
                    title={t('workshop.license')}
                  >
                    <ShieldIcon size={13} />
                    {detail.license || t('workshop.license_none')}
                  </button>
                ) : null}

                {detail.builtIn ? (
                  <span className={`${sharedStyles.workshopChip} ${sharedStyles.isBuiltin}`}>{t('workshop.builtin')}</span>
                ) : detail.installedVersion ? (
                  <span className={`${sharedStyles.workshopChip} ${detail.enabled === false ? sharedStyles.isOff : sharedStyles.isInstalled}`}>
                    {detail.enabled === false
                      ? t('workshop.chip_disabled')
                      : t('workshop.chip_installed', { version: detail.installedVersion })}
                  </span>
                ) : null}

                {isInstallingThis ? (
                  <button
                    type="button"
                    className="v2-btn line"
                    onClick={() => {
                      post({ type: 'workshopCancelDownload' });
                      showToast(t('workshop.cancelling'));
                    }}
                  >
                    {t('workshop.cancel')}
                  </button>
                ) : act.disabled ? (
                  <button type="button" className="v2-btn ghost" disabled>
                    {act.label}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="v2-btn primary"
                    onClick={() => handleInstall(detail.latestVersion)}
                  >
                    {act.label}
                  </button>
                )}

                {showJump ? (
                  <button
                    type="button"
                    className="v2-btn line"
                    onClick={() => jumpToManage(lastInstalledJump.jumpPage)}
                  >
                    {ts('前往管理')}
                  </button>
                ) : null}

                <button
                  type="button"
                  className="v2-btn line"
                  onClick={openCommentsTab}
                >
                  {t('workshop.comments')}
                </button>
              </div>

              <StickerBar kind={isRes ? 'resource' : 'mod'} modId={detail.id} />

              {isInstallingThis ? (
                <div style={{ marginTop: 8, display: 'grid', gap: 6 }}>
                  <ProgressBar value={pct} label={detail.name || detail.id} />
                  <div style={{ fontSize: 12, color: 'var(--gp-text-muted)' }}>
                    {formatProgressDetail(progress, t)}
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {/* Resource Previews */}
          {previews.length ? (
            <section className={styles.workshopPreviewGallery} aria-label={t('workshop.preview_gallery')}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 13 }}>{t('workshop.preview_gallery')}</strong>
                <span className="v2-muted" style={{ fontSize: 12 }}>
                  {t('workshop.preview_count', { count: previews.length })}
                </span>
              </div>
              <div className={styles.workshopPreviewStrip}>
                {previews.map((p, idx) => {
                  const readyIdx = p.url ? readyPreviews.indexOf(p) : -1;
                  return (
                    <button
                      key={p.sha256 || p.url || `preview-${idx}`}
                      type="button"
                      className={`${styles.workshopPreviewThumb}${p.url ? '' : ` ${styles.isLoading}`}`}
                      disabled={!p.url}
                      onClick={() => {
                        if (readyIdx >= 0) setLightboxIdx(readyIdx);
                      }}
                    >
                      {p.url ? (
                        <img src={p.url} alt={p.caption || detail.name || ''} loading="lazy" />
                      ) : (
                        <span className={styles.workshopPreviewPlaceholder} aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* Detail Tabs */}
          <div ref={tabsRef} className={sharedStyles.workshopTabs} role="tablist" aria-label={t('workshop.tablist_label')}>
            {(
              [
                ['details', t('workshop.tab_details')],
                ['versions', t('workshop.tab_versions', { count: versions.length })],
                ['readme', t('workshop.tab_readme')],
                ['license', t('workshop.tab_license')],
                ['comments', t('workshop.tab_comments')],
              ] as Array<[WorkshopDetailTab, string]>
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={detailTab === tabId}
                className={`${sharedStyles.workshopTab}${detailTab === tabId ? ' is-active' : ''}`}
                onClick={() => setDetailTab(tabId)}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Details TabPanel */}
          {detailTab === 'details' ? (
            <div role="tabpanel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <dl className={styles.workshopFacts}>
                <div className={sharedStyles.workshopFact}>
                  <dt>{t(isRes ? 'workshop.resource_id' : 'workshop.mod_id')}</dt>
                  <dd className={sharedStyles.isMono}>{detail.id}</dd>
                </div>
                {isRes ? (
                  <div className={sharedStyles.workshopFact}>
                    <dt>{t('workshop.resource_type')}</dt>
                    <dd>{detail.typeName || detail.type || '—'}</dd>
                  </div>
                ) : null}
                <div className={sharedStyles.workshopFact}>
                  <dt>{t('workshop.author')}</dt>
                  <dd>
                    <AuthorByline
                      owner={detail.owner}
                      declaredAuthor={detail.author}
                      returnPage="workshopDetail"
                      showAvatar
                    />
                  </dd>
                </div>
                <div className={sharedStyles.workshopFact}>
                  <dt>{t('workshop.latest')}</dt>
                  <dd className={sharedStyles.isMono}>{latestVer ? `v${latestVer.version}` : '—'}</dd>
                </div>
                <div className={sharedStyles.workshopFact}>
                  <dt>{t('workshop.package_size')}</dt>
                  <dd>{latestVer ? formatBytes(latestVer.sizeBytes) : '—'}</dd>
                </div>
                <div className={sharedStyles.workshopFact}>
                  <dt>{t('workshop.downloads')}</dt>
                  <dd>{formatNumber(detail.downloads ?? 0)}</dd>
                </div>
                <div className={sharedStyles.workshopFact}>
                  <dt>{t('workshop.created')}</dt>
                  <dd>{formatDate(detail.createdAt)}</dd>
                </div>
                <div className={sharedStyles.workshopFact}>
                  <dt>{t('workshop.updated')}</dt>
                  <dd>{formatDate(detail.updatedAt)}</dd>
                </div>
                <div className={sharedStyles.workshopFact}>
                  <dt>{t('workshop.repository')}</dt>
                  <dd>
                    {repoUrl ? (
                      <a href={repoUrl} target="_blank" rel="noopener noreferrer">
                        {repoUrl}
                      </a>
                    ) : (
                      t('workshop.not_provided')
                    )}
                  </dd>
                </div>
                <div className={sharedStyles.workshopFact}>
                  <dt>{t('workshop.license')}</dt>
                  <dd className={detail.license ? sharedStyles.isMono : undefined}>
                    {detail.license || t('workshop.license_none')}
                  </dd>
                </div>
                {!isRes && latestVer ? (
                  <div className={sharedStyles.workshopFact}>
                    <dt>{t('workshop.sdk')}</dt>
                    <dd>{latestVer.sdkVersion || t('workshop.undeclared')}</dd>
                  </div>
                ) : null}
                {platforms ? (
                  <div className={sharedStyles.workshopFact}>
                    <dt>{t('workshop.platforms')}</dt>
                    <dd>{platforms}</dd>
                  </div>
                ) : null}
                {permissions.length ? (
                  <div className={sharedStyles.workshopFact}>
                    <dt>{t('workshop.permissions')}</dt>
                    <dd>{permissions.join(' / ')}</dd>
                  </div>
                ) : null}
                <div className={sharedStyles.workshopFact}>
                  <dt>{t('workshop.hosting')}</dt>
                  <dd>
                    {latestVer?.hosted
                      ? t('workshop.hosted_by_market')
                      : t('workshop.hosted_by_author')}
                  </dd>
                </div>
              </dl>

              {attrs.length ? (
                <section className={styles.workshopDetailSection}>
                  <h4 style={{ margin: '0 0 8px' }}>{t('workshop.attributes')}</h4>
                  <div className={sharedStyles.workshopTags}>
                    {attrs.map((a) => (
                      <span key={a}>{a}</span>
                    ))}
                  </div>
                </section>
              ) : null}

              {latestVer ? (
                <section className={styles.workshopDetailSection}>
                  <h4 style={{ margin: '0 0 8px' }}>{t('workshop.download_address')}</h4>
                  {latestVer.hosted || !sourceUrl ? (
                    <span className="v2-muted" style={{ fontSize: 12 }}>
                      {t('workshop.hosted_by_market_hint')}
                    </span>
                  ) : (
                    <a
                      href={sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ fontSize: 12, wordBreak: 'break-all' }}
                    >
                      {sourceUrl}
                    </a>
                  )}
                  {latestVer.sha256 ? (
                    <code className={styles.workshopSha}>SHA-256 {latestVer.sha256}</code>
                  ) : null}
                </section>
              ) : null}

              <section
                className={styles.workshopDetailSection}
                style={{
                  padding: '14px 16px',
                  borderRadius: 10,
                  border: '1px solid var(--gp-border, rgba(148, 163, 184, 0.25))',
                  background: 'var(--gp-surface-2, rgba(148, 163, 184, 0.06))',
                }}
              >
                <div className={styles.workshopLicenseHead} style={{ marginBottom: 8 }}>
                  <h4 style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <ShieldIcon size={15} />
                    {t('workshop.license')}
                  </h4>
                  <span className={styles.workshopLicenseTag}>
                    {detail.license || t('workshop.license_none')}
                  </span>
                </div>
                {detail.licenseText || detail.licenseBody ? (
                  <pre
                    style={{
                      margin: 0,
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid var(--gp-border, rgba(148, 163, 184, 0.2))',
                      maxHeight: 240,
                      overflow: 'auto',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      fontSize: 12,
                      lineHeight: 1.6,
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                    }}
                  >
                    {detail.licenseText || detail.licenseBody || ''}
                  </pre>
                ) : (
                  <p className="v2-muted" style={{ margin: 0, fontSize: 12 }}>
                    {t('workshop.no_license')}
                  </p>
                )}
              </section>

              <section className={styles.workshopDetailSection}>
                <h4 style={{ margin: '0 0 8px' }}>{t('workshop.description')}</h4>
                <p style={{ margin: 0, whiteSpace: 'pre-line', lineHeight: 1.7 }}>
                  {detail.description || t('workshop.no_description')}
                </p>
              </section>
            </div>
          ) : null}

          {/* Versions TabPanel */}
          {detailTab === 'versions' ? (
            <div role="tabpanel">
              {versions.length ? (
                versions.map((v) => (
                  <div key={v.version} className={styles.workshopVersionRow}>
                    <div className={styles.workshopVersionHead}>
                      <strong>v{v.version}</strong>
                      {v.version === detail.latestVersion ? (
                        <span className={sharedStyles.workshopMiniBadge}>{t('workshop.latest')}</span>
                      ) : null}
                      <span className="v2-muted" style={{ fontSize: 12 }}>
                        {formatDate(v.publishedAt)} · {formatBytes(v.sizeBytes)} ·{' '}
                        {t('workshop.version_downloads', { count: formatNumber(v.downloads ?? 0) })}
                      </span>
                      <span className="v2-top-spacer" />
                      {!detail.builtIn ? (
                        <button
                          type="button"
                          className="v2-btn line"
                          style={{ height: 30, fontSize: 12 }}
                          onClick={() => handleInstall(v.version)}
                        >
                          {t('workshop.install')}
                        </button>
                      ) : null}
                    </div>
                    {v.changelog ? (
                      <div style={{ marginTop: 8 }}>
                        <MarkdownView markdown={v.changelog} />
                      </div>
                    ) : (
                      <p className="v2-muted" style={{ margin: '8px 0 0', fontSize: 12 }}>
                        {t('workshop.no_changelog')}
                      </p>
                    )}
                    {v.sha256 ? <code className={styles.workshopSha}>SHA-256 {v.sha256}</code> : null}
                  </div>
                ))
              ) : (
                <div className={sharedStyles.workshopEmpty}>{t('workshop.no_versions')}</div>
              )}
            </div>
          ) : null}

          {/* Readme TabPanel */}
          {detailTab === 'readme' ? (
            <div role="tabpanel" className={styles.workshopDetailSection}>
              {detail.readme ? (
                <MarkdownView markdown={detail.readme} />
              ) : (
                <div className="v2-muted">{t('workshop.no_readme')}</div>
              )}
            </div>
          ) : null}

          {/* License TabPanel */}
          {detailTab === 'license' ? (
            <div role="tabpanel" className={styles.workshopDetailSection}>
              <div className={styles.workshopLicenseHead}>
                <h4>{t('workshop.license')}</h4>
                <span className={styles.workshopLicenseTag}>
                  {detail.license || t('workshop.license_none')}
                </span>
              </div>
              {detail.licenseText || detail.licenseBody ? (
                <MarkdownView markdown={detail.licenseText || detail.licenseBody || ''} />
              ) : (
                <p className="v2-muted" style={{ margin: 0 }}>
                  {t('workshop.no_license')}
                </p>
              )}
            </div>
          ) : null}

          {/* Comments TabPanel */}
          {detailTab === 'comments' ? (
            <div role="tabpanel" className={styles.workshopDetailSection}>
              <WorkshopCommentForm kind={detailKind} targetId={detail.id} />
              {commentsLink ? (
                <div className={styles.workshopCommentWebHint}>
                  <a href={commentsLink} target="_blank" rel="noopener noreferrer">
                    {t('workshop.comment_open_web')}
                  </a>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* Preview Lightbox */}
      <Dialog
        open={lightboxIdx !== null && Boolean(readyPreviews[lightboxIdx ?? 0])}
        onClose={() => setLightboxIdx(null)}
        closedby="any"
        size="wide"
        label={detail.name || detail.id}
      >
        <div className="v2-modal-head">
          <b>{detail.name || detail.id}</b>
          <button type="button" className="v2-icon-btn" onClick={() => setLightboxIdx(null)}>
            <CloseIcon />
          </button>
        </div>
        {lightboxIdx !== null && readyPreviews[lightboxIdx] ? (
          <div style={{ padding: 16, display: 'grid', gap: 10 }}>
            <div style={{ display: 'grid', placeItems: 'center', maxHeight: '70vh', overflow: 'hidden', background: '#080a12', borderRadius: 10 }}>
              <img
                src={readyPreviews[lightboxIdx]!.url}
                alt={readyPreviews[lightboxIdx]!.caption || ''}
                style={{ maxWidth: '100%', maxHeight: '70vh', objectFit: 'contain' }}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="v2-muted" style={{ fontSize: 12 }}>
                {readyPreviews[lightboxIdx]!.caption || readyPreviews[lightboxIdx]!.sourcePath || ''}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="v2-btn line"
                  disabled={readyPreviews.length <= 1}
                  onClick={() =>
                    setLightboxIdx((lightboxIdx - 1 + readyPreviews.length) % readyPreviews.length)
                  }
                >
                  ‹
                </button>
                <span style={{ fontSize: 12 }}>
                  {lightboxIdx + 1} / {readyPreviews.length}
                </span>
                <button
                  type="button"
                  className="v2-btn line"
                  disabled={readyPreviews.length <= 1}
                  onClick={() => setLightboxIdx((lightboxIdx + 1) % readyPreviews.length)}
                >
                  ›
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
