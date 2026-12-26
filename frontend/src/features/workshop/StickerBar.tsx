import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clock, Plus, Search, Sparkles, Star, X } from 'lucide-react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { ensureVoterId } from './workshopHelpers';
import { type StickerCatalogItem, type StickerCountItem, useWorkshopStore } from './workshopStore';
import styles from './StickerBar.module.css';

const RECENT_KEY = 'forge.sticker.recent.v1';
const FAVORITES_KEY = 'forge.sticker.favorites.v1';

function loadList(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveList(key: string, list: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // ignore
  }
}

const EMPTY_STICKER_COUNTS: StickerCountItem[] = [];

export function StickerBar({
  modId,
  kind = 'mod',
}: {
  modId: string;
  kind?: 'mod' | 'resource';
}) {
  const { t, ts } = useI18n();
  const rawCounts = useWorkshopStore((s) =>
    kind === 'resource' ? s.stickerCountsByResource[modId] : s.stickerCountsByMod[modId],
  );
  const counts = rawCounts ?? EMPTY_STICKER_COUNTS;
  const catalogReady = useWorkshopStore((s) => s.stickerCatalogReady);
  const catalogLoading = useWorkshopStore((s) => s.stickerCatalogLoading);
  const catalogItems = useWorkshopStore((s) => s.stickerCatalogItems);
  const catalogProgress = useWorkshopStore((s) => s.stickerCatalogProgress);
  const setStickerCatalogLoading = useWorkshopStore((s) => s.setStickerCatalogLoading);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [activePack, setActivePack] = useState<string>('all');
  const [recentIds, setRecentIds] = useState<string[]>(() => loadList(RECENT_KEY));
  const [favIds, setFavIds] = useState<string[]>(() => loadList(FAVORITES_KEY));
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [poppedId, setPoppedId] = useState<string | null>(null);
  const [coords, setCoords] = useState({ left: 16, top: 16 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  const byId = useMemo(() => {
    const map = new Map<string, StickerCatalogItem>();
    for (const item of catalogItems) map.set(item.stickerId, item);
    return map;
  }, [catalogItems]);

  const groups = useMemo(() => {
    const map = new Map<string, { id: string; name: string; thumb?: string }>();
    for (const s of catalogItems) {
      const gid = s.groupId || 'default';
      if (!map.has(gid)) {
        map.set(gid, { id: gid, name: s.groupName || gid, thumb: s.imageUrl });
      }
    }
    return [...map.values()];
  }, [catalogItems]);

  const filteredStickers = useMemo(() => {
    const q = search.trim().toLowerCase();
    let pool = catalogItems;
    if (!q) {
      if (activePack === 'recent') {
        pool = recentIds.map((id) => byId.get(id)).filter(Boolean) as StickerCatalogItem[];
      } else if (activePack === 'favorites') {
        pool = favIds.map((id) => byId.get(id)).filter(Boolean) as StickerCatalogItem[];
      } else if (activePack !== 'all') {
        pool = catalogItems.filter((s) => (s.groupId || 'default') === activePack);
      }
      return pool;
    }
    const tokens = q.split(/\s+/).filter(Boolean);
    return pool.filter((s) => {
      const kindWord = s.kind === 'animated' ? '动图 动画 animated' : '静态 static';
      const hay = `${s.stickerId} ${s.stickerId.replace(/[_-]+/g, ' ')} ${s.groupId ?? ''} ${s.groupName ?? ''} ${s.kind ?? ''} ${kindWord}`.toLowerCase();
      return tokens.every((tk) => hay.includes(tk));
    });
  }, [activePack, byId, catalogItems, favIds, recentIds, search]);

  useEffect(() => {
    if (!pickerOpen) return;
    if (!catalogReady && !catalogLoading) {
      setStickerCatalogLoading(true);
      post({ type: 'workshopStickerCatalog' });
    }
    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const width = Math.min(388, window.innerWidth - 16);
      const height = Math.min(460, window.innerHeight - 64);
      const minTop = window.innerHeight > height + 56 ? 52 : 8;
      const maxTop = Math.max(minTop, window.innerHeight - height - 8);
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
      const preferredTop =
        rect.bottom + height + 8 <= window.innerHeight
          ? rect.bottom + 6
          : rect.top - height - 6;
      const top = Math.max(minTop, Math.min(preferredTop, maxTop));
      setCoords({ left, top });
    };
    updatePosition();
    const onScroll = (e: Event) => {
      const target = e.target;
      if (target instanceof Node && pickerRef.current?.contains(target)) {
        return;
      }
      if (triggerRef.current) {
        const r = triggerRef.current.getBoundingClientRect();
        if ((r.width > 0 || r.height > 0) && (r.bottom < 44 || r.top > window.innerHeight)) {
          setPickerOpen(false);
          return;
        }
      }
      updatePosition();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (
        pickerRef.current &&
        !pickerRef.current.contains(e.target as Node) &&
        !triggerRef.current?.contains(e.target as Node)
      ) {
        setPickerOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPickerOpen(false);
    };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', onScroll, true);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [catalogLoading, catalogReady, pickerOpen, setStickerCatalogLoading]);

  const toggleReaction = (stickerId: string) => {
    const nextRecent = [stickerId, ...recentIds.filter((id) => id !== stickerId)].slice(0, 24);
    setRecentIds(nextRecent);
    saveList(RECENT_KEY, nextRecent);
    setPoppedId(stickerId);
    window.setTimeout(() => {
      setPoppedId((cur) => (cur === stickerId ? null : cur));
    }, 650);
    if (kind === 'resource') {
      post({
        type: 'workshopResourceStickerToggle',
        resourceId: modId,
        stickerId,
        voterId: ensureVoterId(),
      });
    } else {
      post({
        type: 'workshopStickerToggle',
        modId,
        stickerId,
        voterId: ensureVoterId(),
      });
    }
  };

  const toggleFav = (stickerId: string) => {
    const next = favIds.includes(stickerId)
      ? favIds.filter((id) => id !== stickerId)
      : [stickerId, ...favIds].slice(0, 200);
    setFavIds(next);
    saveList(FAVORITES_KEY, next);
  };

  const totalCount = counts.reduce((sum, item) => sum + (Number(item.count) || 0), 0);
  const isSearching = Boolean(search.trim());
  const hovered = hoveredId ? byId.get(hoveredId) ?? null : null;
  const activeGroup = groups.find((g) => g.id === activePack);
  const sectionTitle = isSearching
    ? t('workshop.sticker_search_results', { count: filteredStickers.length })
    : activePack === 'recent'
      ? t('workshop.sticker_recent')
      : activePack === 'favorites'
        ? t('workshop.sticker_favorites')
        : activePack === 'all'
          ? ts('全部贴纸')
          : activeGroup?.name || activePack;

  const isLoadingCatalog = catalogLoading && !catalogReady;
  const indeterminate = isLoadingCatalog && catalogProgress.total === 0;

  const pickerNode = pickerOpen ? (
    <div
      ref={pickerRef}
      className={styles.forgeStickerPicker}
      role="dialog"
      aria-label={t('workshop.sticker_picker_label')}
      aria-modal="false"
      style={{ left: coords.left, top: coords.top }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className={styles.forgeStickerSearchrow}>
        <div className={styles.forgeStickerSearchbox}>
          <span className={styles.forgeStickerSearchIco} aria-hidden="true">
            <Search size={15} strokeWidth={2} />
          </span>
          <input
            type="search"
            className={styles.forgeStickerSearch}
            autoFocus
            placeholder={t('workshop.sticker_search_placeholder')}
            aria-label={t('workshop.sticker_search_label')}
            value={search}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search ? (
            <button
              type="button"
              className={styles.forgeStickerX}
              onClick={() => setSearch('')}
              aria-label={t('workshop.sticker_clear_search')}
            >
              <X size={13} strokeWidth={2} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <button
          type="button"
          className={styles.forgeStickerX}
          onClick={() => setPickerOpen(false)}
          aria-label={t('workshop.sticker_close')}
        >
          <X size={14} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>

      {isLoadingCatalog ? (
        <div className={styles.forgeStickerProgress}>
          <div className={styles.forgeStickerProgressText}>
            {t('workshop.sticker_downloading', {
              downloaded: catalogProgress.downloaded,
              total: catalogProgress.total,
              percent: catalogProgress.percent,
            })}
          </div>
          <div
            className={`${styles.forgeStickerProgressBar}${indeterminate ? ' is-indeterminate' : ''}`}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={catalogProgress.percent}
          >
            <span
              className={styles.forgeStickerProgressFill}
              style={{ width: indeterminate ? '40%' : `${Math.max(0, Math.min(100, catalogProgress.percent))}%` }}
            />
          </div>
        </div>
      ) : null}

      <div
        className={styles.forgeStickerNav}
        role="tablist"
        aria-label={t('workshop.sticker_categories')}
        onWheel={(e) => {
          const el = e.currentTarget;
          if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            el.scrollLeft += e.deltaY;
          }
        }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={activePack === 'recent'}
          className={`${styles.forgeStickerTab}${activePack === 'recent' ? ' is-active' : ''}`}
          title={t('workshop.sticker_recent')}
          onClick={() => setActivePack('recent')}
        >
          <Clock size={16} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activePack === 'favorites'}
          className={`${styles.forgeStickerTab}${activePack === 'favorites' ? ' is-active' : ''}`}
          title={t('workshop.sticker_favorites')}
          onClick={() => setActivePack('favorites')}
        >
          <Star size={16} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activePack === 'all'}
          className={`${styles.forgeStickerTab}${activePack === 'all' ? ' is-active' : ''}`}
          title={ts('全部')}
          onClick={() => setActivePack('all')}
        >
          <Sparkles size={16} strokeWidth={1.8} aria-hidden="true" />
        </button>
        {groups.length ? <span className={styles.forgeStickerDivider} aria-hidden="true" /> : null}
        {groups.map((g) => (
          <button
            key={g.id}
            type="button"
            role="tab"
            aria-selected={activePack === g.id}
            className={`${styles.forgeStickerTab}${activePack === g.id ? ' is-active' : ''}`}
            title={g.name}
            onClick={() => setActivePack(g.id)}
          >
            {g.thumb ? (
              <img className={styles.forgeStickerTabImg} src={g.thumb} alt="" draggable={false} />
            ) : (
              <span className={styles.forgeStickerTabChar}>{g.name.slice(0, 2)}</span>
            )}
          </button>
        ))}
      </div>

      <div className={styles.forgeStickerSection}>
        <span>{sectionTitle}</span>
        {isSearching ? (
          <button type="button" className={styles.forgeStickerClearlink} onClick={() => setSearch('')}>
            {t('workshop.sticker_clear_search')}
          </button>
        ) : null}
      </div>

      <div className={styles.forgeStickerGrid}>
        {isLoadingCatalog && !catalogItems.length ? (
          <div className={styles.forgeStickerLoading}>
            <span>{ts('正在加载贴纸目录…')}</span>
          </div>
        ) : filteredStickers.length ? (
          <div className={styles.forgeStickerGridInner}>
            {filteredStickers.map((st) => {
              const isMine = counts.some((c) => c.stickerId === st.stickerId && (c.reacted ?? c.reactedByMe));
              const isFav = favIds.includes(st.stickerId);
              return (
                <div key={st.stickerId} className={styles.forgeStickerCell}>
                  <button
                    type="button"
                    className={`${styles.forgeStickerCellBtn}${isMine ? ` ${styles.isMine}` : ''}${hoveredId === st.stickerId ? ` ${styles.isHover}` : ''}`}
                    title={st.stickerId}
                    onMouseEnter={() => setHoveredId(st.stickerId)}
                    onFocus={() => setHoveredId(st.stickerId)}
                    onClick={() => {
                      toggleReaction(st.stickerId);
                      setPickerOpen(false);
                    }}
                  >
                    {st.imageUrl ? (
                      <img
                        className={styles.forgeStickerCellImg}
                        src={st.imageUrl}
                        alt={st.stickerId}
                        width={64}
                        height={64}
                        loading="lazy"
                        draggable={false}
                      />
                    ) : (
                      st.stickerId.slice(0, 4)
                    )}
                  </button>
                  <button
                    type="button"
                    className={`${styles.forgeStickerFav}${isFav ? ` ${styles.isFav}` : ''}`}
                    title={t(isFav ? 'workshop.sticker_fav_cancel' : 'workshop.sticker_fav_add')}
                    aria-label={t(isFav ? 'workshop.sticker_fav_cancel' : 'workshop.sticker_fav_add')}
                    aria-pressed={isFav}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFav(st.stickerId);
                    }}
                  >
                    <span aria-hidden="true">{isFav ? '★' : '☆'}</span>
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className={styles.forgeStickerEmpty}>
            <span className={styles.forgeStickerEmptyIco} aria-hidden="true">
              <Search size={18} strokeWidth={1.8} />
            </span>
            <p className={styles.forgeStickerEmptyTitle}>
              {t(
                isSearching
                  ? 'workshop.sticker_empty_search_title'
                  : activePack === 'recent'
                    ? 'workshop.sticker_empty_recent_title'
                    : activePack === 'favorites'
                      ? 'workshop.sticker_empty_fav_title'
                      : 'workshop.sticker_empty_pack',
              )}
            </p>
            <p className={styles.forgeStickerEmptyHint}>
              {t(
                isSearching
                  ? 'workshop.sticker_empty_search_hint'
                  : activePack === 'recent'
                    ? 'workshop.sticker_empty_recent_hint'
                    : activePack === 'favorites'
                      ? 'workshop.sticker_empty_fav_hint'
                      : 'workshop.sticker_empty_search_hint',
              )}
            </p>
            {isSearching ? (
              <button
                type="button"
                className={styles.forgeStickerEmptyClear}
                onClick={() => setSearch('')}
              >
                {t('workshop.sticker_clear_search')}
              </button>
            ) : null}
          </div>
        )}
      </div>

      <div className={styles.forgeStickerPreview}>
        {hovered ? (
          <>
            {hovered.imageUrl ? (
              <img
                className={styles.forgeStickerPreviewImg}
                src={hovered.imageUrl}
                alt=""
                width={56}
                height={56}
                draggable={false}
              />
            ) : null}
            <div className={styles.forgeStickerPreviewText}>
              <p className={styles.forgeStickerPreviewId} title={hovered.stickerId}>
                {hovered.stickerId}
              </p>
              <p className={styles.forgeStickerPreviewMeta}>
                {hovered.groupName || hovered.groupId || ''} ·{' '}
                {t(hovered.kind === 'animated' ? 'workshop.sticker_animated' : 'workshop.sticker_static')}
              </p>
            </div>
            <button
              type="button"
              className={`${styles.forgeStickerPreviewFav}${favIds.includes(hovered.stickerId) ? ` ${styles.isFav}` : ''}`}
              aria-label={t(
                favIds.includes(hovered.stickerId)
                  ? 'workshop.sticker_fav_cancel'
                  : 'workshop.sticker_fav_add',
              )}
              aria-pressed={favIds.includes(hovered.stickerId)}
              onClick={() => toggleFav(hovered.stickerId)}
            >
              <span className={styles.forgeStickerPreviewStar} aria-hidden="true">
                {favIds.includes(hovered.stickerId) ? '★' : '☆'}
              </span>
            </button>
          </>
        ) : (
          <p className={styles.forgeStickerHint}>
            {t('workshop.sticker_preview_hint')}{' '}
            <span className={styles.forgeStickerHintDim}>· {t('workshop.sticker_kbd_hint')}</span>
          </p>
        )}
      </div>
    </div>
  ) : null;

  return (
    <div className={styles.workshopStickers} onClick={(e) => e.stopPropagation()}>
      <div className={styles.forgeStickerStrip}>
        {counts.map((item) => {
          const info = byId.get(item.stickerId);
          const imgUrl = info?.imageUrl || item.imageUrl;
          const mine = Boolean(item.reacted ?? item.reactedByMe);
          const isPopping = poppedId === item.stickerId;
          return (
            <button
              key={item.stickerId}
              type="button"
              className={`${styles.forgeStickerPill}${mine ? ` ${styles.isMine}` : ''}`}
              title={item.stickerId}
              onClick={() => toggleReaction(item.stickerId)}
            >
              <span className={`${styles.forgeStickerPillIco}${isPopping ? ` ${styles.forgeTelegramPop}` : ''}`}>
                {imgUrl ? (
                  <img className={styles.forgeStickerPillImg} src={imgUrl} alt="" loading="lazy" />
                ) : (
                  <span className={styles.forgeStickerPillFallback}>{item.stickerId.slice(0, 2)}</span>
                )}
                <span className={`${styles.forgeTelegramParticle} ${styles.p1}`} aria-hidden="true">✦</span>
                <span className={`${styles.forgeTelegramParticle} ${styles.p2}`} aria-hidden="true">♥</span>
                <span className={`${styles.forgeTelegramParticle} ${styles.p3}`} aria-hidden="true">★</span>
              </span>
              <span className={styles.forgeStickerPillCount}>{item.count}</span>
            </button>
          );
        })}
        <button
          ref={triggerRef}
          type="button"
          className={styles.forgeStickerTrigger}
          aria-expanded={pickerOpen}
          onClick={() => setPickerOpen((o) => !o)}
        >
          <Plus size={12} strokeWidth={2} aria-hidden="true" />
          <span>{t('workshop.sticker_add')}</span>
        </button>
        {totalCount > 0 ? (
          <span className={styles.forgeStickerTotal}>
            {t('workshop.sticker_total', { count: totalCount })}
          </span>
        ) : null}
      </div>

      {pickerNode ? createPortal(pickerNode, document.body) : null}
    </div>
  );
}
