import { useEffect, useState } from 'react';
import { Award, Download, Package, RefreshCw, Trophy, Users } from 'lucide-react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { AuthorByline } from './AuthorByline';
import { useForgeStore } from './forgeStore';
import { formatBytes } from './workshopHelpers';
import { useWorkshopStore } from './workshopStore';
import styles from './Forge.module.css';

type RankingKind = 'mods' | 'resources' | 'authors';
type PeriodKey = 'total' | '7d' | '30d';
type AuthorSortKey = 'downloads' | '7d' | '30d' | 'works';

function resolveCoverUrl(baseUrl: string, path?: string | null): string {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  const base = (baseUrl || 'https://forge.hiynet.com').replace(/\/+$/, '');
  return `${base}${path.startsWith('/') ? '' : '/'}${path}`;
}

export function ForgeRankingsView() {
  const { formatNumber } = useI18n();
  const navigate = useAppStore((s) => s.navigate);
  const baseUrl = useWorkshopStore((s) => s.baseUrl);
  const resourceTypes = useWorkshopStore((s) => s.resourceTypes);
  const openDetailState = useWorkshopStore((s) => s.openDetailState);
  const openAuthorState = useWorkshopStore((s) => s.openAuthorState);

  const loading = useForgeStore((s) => s.rankingsLoading);
  const setLoading = useForgeStore((s) => s.setRankingsLoading);
  const modRankings = useForgeStore((s) => s.modRankings);
  const resourceRankings = useForgeStore((s) => s.resourceRankings);
  const authorRankings = useForgeStore((s) => s.authorRankings);
  const cachedModCovers = useForgeStore((s) => s.cachedModCovers);
  const cachedResourceCovers = useForgeStore((s) => s.cachedResourceCovers);
  const cachedAvatars = useForgeStore((s) => s.cachedAvatars);

  const [kind, setKind] = useState<RankingKind>('mods');
  const [period, setPeriod] = useState<PeriodKey>('total');
  const [authorSort, setAuthorSort] = useState<AuthorSortKey>('downloads');
  const [resourceType, setResourceType] = useState('');
  const [page, setPage] = useState(1);

  const fetchRankings = (
    targetKind: RankingKind,
    targetPeriod: PeriodKey,
    targetAuthorSort: AuthorSortKey,
    targetResType: string,
    targetPage: number,
  ) => {
    setLoading(true);
    post({
      type: 'forgeRankings',
      kind: targetKind,
      period: targetPeriod,
      sort: targetAuthorSort,
      resourceType: targetResType,
      page: targetPage,
      pageSize: 20,
    });
  };

  useEffect(() => {
    fetchRankings(kind, period, authorSort, resourceType, page);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, period, authorSort, resourceType, page]);

  const openWork = (workKind: 'mod' | 'resource', id: string) => {
    openDetailState(id, workKind);
    navigate('workshopDetail');
    post({ type: workKind === 'resource' ? 'workshopResourceDetail' : 'workshopDetail', id });
  };

  const openAuthor = (slug: string) => {
    if (!slug) return;
    openAuthorState(slug, 'workshop');
    navigate('workshopAuthor');
    post({ type: 'workshopAuthor', slug });
  };

  const activeTotal =
    kind === 'mods'
      ? (modRankings?.total ?? 0)
      : kind === 'resources'
        ? (resourceRankings?.total ?? 0)
        : (authorRankings?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(activeTotal / 20));

  return (
    <div className={styles.forgeView} role="tabpanel" aria-labelledby="forge-section-tab-rankings">
      <div className={styles.forgeCard}>
        <div className={styles.forgeFilterBar}>
          <div className={styles.forgePillRow} role="group" aria-label="榜单类别">
            <button
              type="button"
              className={styles.forgePillBtn}
              aria-pressed={kind === 'mods'}
              onClick={() => {
                setKind('mods');
                setPage(1);
              }}
            >
              <Trophy size={14} aria-hidden="true" />
              模组榜
            </button>
            <button
              type="button"
              className={styles.forgePillBtn}
              aria-pressed={kind === 'resources'}
              onClick={() => {
                setKind('resources');
                setPage(1);
              }}
            >
              <Package size={14} aria-hidden="true" />
              资源包榜
            </button>
            <button
              type="button"
              className={styles.forgePillBtn}
              aria-pressed={kind === 'authors'}
              onClick={() => {
                setKind('authors');
                setPage(1);
              }}
            >
              <Users size={14} aria-hidden="true" />
              作者榜
            </button>
          </div>

          <div className={styles.forgePillRow}>
            {kind === 'authors' ? (
              <>
                {(
                  [
                    ['downloads', '总下载'],
                    ['30d', '近 30 天'],
                    ['7d', '近 7 天'],
                    ['works', '作品数'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={styles.forgePillBtn}
                    aria-pressed={authorSort === key}
                    onClick={() => {
                      setAuthorSort(key);
                      setPage(1);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </>
            ) : (
              <>
                {(
                  [
                    ['total', '总下载'],
                    ['30d', '近 30 天'],
                    ['7d', '近 7 天'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={styles.forgePillBtn}
                    aria-pressed={period === key}
                    onClick={() => {
                      setPeriod(key);
                      setPage(1);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </>
            )}

            {kind === 'resources' && resourceTypes.length > 0 ? (
              <select
                className="v2-select"
                style={{ height: 30, fontSize: 12 }}
                aria-label="筛选资源类型"
                value={resourceType}
                onChange={(e) => {
                  setResourceType(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">全部资源类型</option>
                {resourceTypes
                  .filter((rt) => rt.enabled !== false)
                  .map((rt) => (
                    <option key={rt.type} value={rt.type}>
                      {rt.displayName || rt.name || rt.type}
                    </option>
                  ))}
              </select>
            ) : null}

            <button
              type="button"
              className="v2-btn line"
              style={{ height: 30, fontSize: 12 }}
              disabled={loading}
              onClick={() => fetchRankings(kind, period, authorSort, resourceType, page)}
            >
              <RefreshCw size={13} aria-hidden="true" />
              刷新
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className={styles.forgeRankList} aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className={styles.forgeCard} style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <div className="v2-skel" style={{ width: 36, height: 36, borderRadius: 10 }} />
              <div style={{ flex: 1, display: 'grid', gap: 6 }}>
                <div className="v2-skel v2-skel-block" style={{ width: '35%' }} />
                <div className="v2-skel v2-skel-block" style={{ width: '65%' }} />
              </div>
            </div>
          ))}
        </div>
      ) : kind === 'mods' ? (
        <div className={styles.forgeRankList}>
          {(modRankings?.items ?? []).length === 0 ? (
            <div className={styles.forgeEmpty}>暂无模组排行数据。</div>
          ) : (
            (modRankings?.items ?? []).map((entry) => {
              const rankClass =
                entry.rank === 1
                  ? styles.top1
                  : entry.rank === 2
                    ? styles.top2
                    : entry.rank === 3
                      ? styles.top3
                      : '';
              const coverSrc =
                cachedModCovers[entry.mod.id] ||
                (entry.mod.coverUrl ? resolveCoverUrl(baseUrl, entry.mod.coverUrl) : '');
              const ownerWithAvatar = entry.mod.owner
                ? {
                    ...entry.mod.owner,
                    avatarUrl:
                      cachedAvatars[String(entry.mod.owner.publicUid)] ||
                      entry.mod.owner.avatarUrl,
                  }
                : entry.mod.owner;
              return (
                <div
                  key={entry.mod.id}
                  className={`${styles.forgeRankRow} ${styles.hasCover}`}
                  onClick={() => openWork('mod', entry.mod.id)}
                >
                  <div className={`${styles.forgeRankNum} ${rankClass}`}>{entry.rank}</div>
                  <div className={styles.forgeRankThumb}>
                    {coverSrc ? (
                      <img src={coverSrc} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <span className={styles.forgeThumbFallback}>
                        {String(entry.mod.name || entry.mod.id).trim().slice(0, 2)}
                      </span>
                    )}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 14 }}>{entry.mod.name || entry.mod.id}</strong>
                      <span className={styles.forgeScopePill}>v{entry.mod.latestVersion}</span>
                      {entry.mod.featured ? (
                        <span className={`${styles.forgeStatusBadge} ${styles.isApproved}`}>精选</span>
                      ) : null}
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--gp-text-sub)', margin: '3px 0' }}>
                      {entry.mod.summary || '暂无简介'}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--gp-text-muted)' }}>
                      <span onClick={(e) => e.stopPropagation()}>
                        <AuthorByline
                          owner={ownerWithAvatar}
                          declaredAuthor={entry.mod.author}
                          returnPage="workshop"
                          showAvatar
                        />
                      </span>
                      <span>·</span>
                      <span>{formatBytes(entry.mod.sizeBytes)}</span>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontWeight: 800, fontSize: 16, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Download size={14} aria-hidden="true" />
                      {formatNumber(entry.metricDownloads)}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--gp-text-muted)' }}>
                      总计 {formatNumber(entry.mod.downloads)}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : kind === 'resources' ? (
        <div className={styles.forgeRankList}>
          {(resourceRankings?.items ?? []).length === 0 ? (
            <div className={styles.forgeEmpty}>暂无资源包排行数据。</div>
          ) : (
            (resourceRankings?.items ?? []).map((entry) => {
              const rankClass =
                entry.rank === 1
                  ? styles.top1
                  : entry.rank === 2
                    ? styles.top2
                    : entry.rank === 3
                      ? styles.top3
                      : '';
              const coverSrc =
                cachedResourceCovers[entry.resource.id] ||
                (entry.resource.coverUrl ? resolveCoverUrl(baseUrl, entry.resource.coverUrl) : '');
              const ownerWithAvatar = entry.resource.owner
                ? {
                    ...entry.resource.owner,
                    avatarUrl:
                      cachedAvatars[String(entry.resource.owner.publicUid)] ||
                      entry.resource.owner.avatarUrl,
                  }
                : entry.resource.owner;
              return (
                <div
                  key={entry.resource.id}
                  className={`${styles.forgeRankRow} ${styles.hasCover}`}
                  onClick={() => openWork('resource', entry.resource.id)}
                >
                  <div className={`${styles.forgeRankNum} ${rankClass}`}>{entry.rank}</div>
                  <div className={styles.forgeRankThumb}>
                    {coverSrc ? (
                      <img src={coverSrc} alt="" loading="lazy" decoding="async" />
                    ) : (
                      <span className={styles.forgeThumbFallback}>
                        {String(entry.resource.name || entry.resource.id).trim().slice(0, 2)}
                      </span>
                    )}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 14 }}>{entry.resource.name || entry.resource.id}</strong>
                      <span className={styles.forgeScopePill}>{entry.resource.typeName || entry.resource.type}</span>
                      <span className={styles.forgeScopePill}>v{entry.resource.latestVersion}</span>
                      {entry.resource.featured ? (
                        <span className={`${styles.forgeStatusBadge} ${styles.isApproved}`}>精选</span>
                      ) : null}
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--gp-text-sub)', margin: '3px 0' }}>
                      {entry.resource.summary || '暂无简介'}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--gp-text-muted)' }}>
                      <span onClick={(e) => e.stopPropagation()}>
                        <AuthorByline
                          owner={ownerWithAvatar}
                          declaredAuthor={entry.resource.author}
                          returnPage="workshop"
                          showAvatar
                        />
                      </span>
                      <span>·</span>
                      <span>{formatBytes(entry.resource.sizeBytes)}</span>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontWeight: 800, fontSize: 16, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Download size={14} aria-hidden="true" />
                      {formatNumber(entry.metricDownloads)}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--gp-text-muted)' }}>
                      总计 {formatNumber(entry.resource.downloads)}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className={styles.forgeRankList}>
          {(authorRankings?.items ?? []).length === 0 ? (
            <div className={styles.forgeEmpty}>暂无作者排行数据。</div>
          ) : (
            (authorRankings?.items ?? []).map((author) => {
              const rankClass =
                author.rank === 1
                  ? styles.top1
                  : author.rank === 2
                    ? styles.top2
                    : author.rank === 3
                      ? styles.top3
                      : '';
              const slug = author.handle || (author.publicUid ? String(author.publicUid) : '');
              const avatar =
                (author.publicUid ? cachedAvatars[String(author.publicUid)] : '') ||
                resolveCoverUrl(baseUrl, author.avatarUrl);
              return (
                <div
                  key={author.authorKey}
                  className={styles.forgeRankRow}
                  style={{ cursor: slug ? 'pointer' : 'default' }}
                  onClick={() => {
                    if (slug) openAuthor(slug);
                  }}
                >
                  <div className={`${styles.forgeRankNum} ${rankClass}`}>{author.rank}</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    {avatar ? (
                      <img src={avatar} alt="" className={styles.forgeAvatar} style={{ width: 36, height: 36 }} />
                    ) : (
                      <span className={styles.forgeAvatar} style={{ width: 36, height: 36, fontSize: 14 }}>
                        {(author.displayName || '?').slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 14 }}>{author.displayName}</strong>
                        {author.handle ? (
                          <span style={{ fontSize: 12, color: 'var(--gp-text-muted)' }}>@{author.handle}</span>
                        ) : null}
                        {author.featuredCount > 0 ? (
                          <span className={`${styles.forgeStatusBadge} ${styles.isApproved}`}>
                            <Award size={11} aria-hidden="true" /> {author.featuredCount} 精选
                          </span>
                        ) : null}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--gp-text-muted)', marginTop: 2 }}>
                        {author.modCount} 模组 · {author.resourceCount} 资源包
                        {author.topWorkName ? ` · 代表作：${author.topWorkName}` : ''}
                      </div>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontWeight: 800, fontSize: 16 }}>
                      {authorSort === 'works'
                        ? `${author.totalWorks} 作品`
                        : formatNumber(
                            authorSort === '7d'
                              ? author.downloads7Days
                              : authorSort === '30d'
                                ? author.downloads30Days
                                : author.totalDownloads,
                          )}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--gp-text-muted)' }}>
                      总下载 {formatNumber(author.totalDownloads)}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {totalPages > 1 ? (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10, paddingTop: 6 }}>
          <button
            type="button"
            className="v2-btn line"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            上一页
          </button>
          <span style={{ fontSize: 12.5, color: 'var(--gp-text-muted)' }}>
            第 {page} / {totalPages} 页（共 {formatNumber(activeTotal)} 项）
          </span>
          <button
            type="button"
            className="v2-btn line"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            下一页
          </button>
        </div>
      ) : null}
    </div>
  );
}
