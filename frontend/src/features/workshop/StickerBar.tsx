import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clock, Plus, Search, Sparkles, Star, X } from 'lucide-react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { type StickerCatalogItem, type StickerCountItem, useWorkshopStore } from './workshopStore';

const RECENT_KEY = 'forge.sticker.recent.v1';
const FAVORITES_KEY = 'forge.sticker.favorites.v1';
const VOTER_KEY = 'forge.voter';

function ensureVoterId(): string {
  try {
    let val = localStorage.getItem(VOTER_KEY) || '';
    if (!val) {
      val =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(VOTER_KEY, val);
    }
    return val;
  } catch {
    return 'anon';
  }
}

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

export function StickerBar({ modId }: { modId: string }) {
  const { t, ts } = useI18n();
  const rawCounts = useWorkshopStore((s) => s.stickerCountsByMod[modId]);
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
    post({
      type: 'workshopStickerToggle',
      modId,
      stickerId,
      voterId: ensureVoterId(),
    });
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
      className="forge-sticker-picker"
      role="dialog"
      aria-label={t('workshop.sticker_picker_label')}
      aria-modal="false"
      style={{ left: coords.left, top: coords.top }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="forge-sticker-searchrow">
        <div className="forge-sticker-searchbox">
          <span className="forge-sticker-search-ico" aria-hidden="true">
            <Search size={15} strokeWidth={2} />
          </span>
          <input
            type="search"
            className="forge-sticker-search"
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
              className="forge-sticker-x"
              onClick={() => setSearch('')}
              aria-label={t('workshop.sticker_clear_search')}
            >
              <X size={13} strokeWidth={2} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <button
          type="button"
          className="forge-sticker-x"
          onClick={() => setPickerOpen(false)}
          aria-label={t('workshop.sticker_close')}
        >
          <X size={14} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>

      {isLoadingCatalog ? (
        <div className="forge-sticker-progress">
          <div className="forge-sticker-progress-text">
            {t('workshop.sticker_downloading', {
              downloaded: catalogProgress.downloaded,
              total: catalogProgress.total,
              percent: catalogProgress.percent,
            })}
          </div>
          <div
            className={`forge-sticker-progress-bar${indeterminate ? ' is-indeterminate' : ''}`}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={catalogProgress.percent}
          >
            <span
              className="forge-sticker-progress-fill"
              style={{ width: indeterminate ? '40%' : `${Math.max(0, Math.min(100, catalogProgress.percent))}%` }}
            />
          </div>
        </div>
      ) : null}

      <div
        className="forge-sticker-nav"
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
          className={`forge-sticker-tab${activePack === 'recent' ? ' is-active' : ''}`}
          title={t('workshop.sticker_recent')}
          onClick={() => setActivePack('recent')}
        >
          <Clock size={16} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activePack === 'favorites'}
          className={`forge-sticker-tab${activePack === 'favorites' ? ' is-active' : ''}`}
          title={t('workshop.sticker_favorites')}
          onClick={() => setActivePack('favorites')}
        >
          <Star size={16} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activePack === 'all'}
          className={`forge-sticker-tab${activePack === 'all' ? ' is-active' : ''}`}
          title={ts('全部')}
          onClick={() => setActivePack('all')}
        >
          <Sparkles size={16} strokeWidth={1.8} aria-hidden="true" />
        </button>
        {groups.length ? <span className="forge-sticker-divider" aria-hidden="true" /> : null}
        {groups.map((g) => (
          <button
            key={g.id}
            type="button"
            role="tab"
            aria-selected={activePack === g.id}
            className={`forge-sticker-tab${activePack === g.id ? ' is-active' : ''}`}
            title={g.name}
            onClick={() => setActivePack(g.id)}
          >
            {g.thumb ? (
              <img className="forge-sticker-tab-img" src={g.thumb} alt="" draggable={false} />
            ) : (
              <span className="forge-sticker-tab-char">{g.name.slice(0, 2)}</span>
            )}
          </button>
        ))}
      </div>

      <div className="forge-sticker-section">
        <span>{sectionTitle}</span>
        {isSearching ? (
          <button type="button" className="forge-sticker-clearlink" onClick={() => setSearch('')}>
            {t('workshop.sticker_clear_search')}
          </button>
        ) : null}
      </div>

      <div className="forge-sticker-grid">
        {isLoadingCatalog && !catalogItems.length ? (
          <div className="forge-sticker-loading">
            <span>{ts('正在加载贴纸目录…')}</span>
          </div>
        ) : filteredStickers.length ? (
          <div className="forge-sticker-grid-inner">
            {filteredStickers.map((st) => {
              const isMine = counts.some((c) => c.stickerId === st.stickerId && (c.reacted ?? c.reactedByMe));
              const isFav = favIds.includes(st.stickerId);
              return (
                <div key={st.stickerId} className="forge-sticker-cell">
                  <button
                    type="button"
                    className={`forge-sticker-cell-btn${isMine ? ' is-mine' : ''}${hoveredId === st.stickerId ? ' is-hover' : ''}`}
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
                        className="forge-sticker-cell-img"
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
                    className={`forge-sticker-fav${isFav ? ' is-fav' : ''}`}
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
          <div className="forge-sticker-empty">
            <span className="forge-sticker-empty-ico" aria-hidden="true">
              <Search size={18} strokeWidth={1.8} />
            </span>
            <p className="forge-sticker-empty-title">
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
            <p className="forge-sticker-empty-hint">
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
                className="forge-sticker-empty-clear"
                onClick={() => setSearch('')}
              >
                {t('workshop.sticker_clear_search')}
              </button>
            ) : null}
          </div>
        )}
      </div>

      <div className="forge-sticker-preview">
        {hovered ? (
          <>
            {hovered.imageUrl ? (
              <img
                className="forge-sticker-preview-img"
                src={hovered.imageUrl}
                alt=""
                width={56}
                height={56}
                draggable={false}
              />
            ) : null}
            <div className="forge-sticker-preview-text">
              <p className="forge-sticker-preview-id" title={hovered.stickerId}>
                {hovered.stickerId}
              </p>
              <p className="forge-sticker-preview-meta">
                {hovered.groupName || hovered.groupId || ''} ·{' '}
                {t(hovered.kind === 'animated' ? 'workshop.sticker_animated' : 'workshop.sticker_static')}
              </p>
            </div>
            <button
              type="button"
              className={`forge-sticker-preview-fav${favIds.includes(hovered.stickerId) ? ' is-fav' : ''}`}
              aria-label={t(
                favIds.includes(hovered.stickerId)
                  ? 'workshop.sticker_fav_cancel'
                  : 'workshop.sticker_fav_add',
              )}
              aria-pressed={favIds.includes(hovered.stickerId)}
              onClick={() => toggleFav(hovered.stickerId)}
            >
              <span className="forge-sticker-preview-star" aria-hidden="true">
                {favIds.includes(hovered.stickerId) ? '★' : '☆'}
              </span>
            </button>
          </>
        ) : (
          <p className="forge-sticker-hint">
            {t('workshop.sticker_preview_hint')}{' '}
            <span className="forge-sticker-hint-dim">· {t('workshop.sticker_kbd_hint')}</span>
          </p>
        )}
      </div>
    </div>
  ) : null;

  return (
    <div className="workshop-stickers" onClick={(e) => e.stopPropagation()}>
      <div className="forge-sticker-strip">
        {counts.map((item) => {
          const info = byId.get(item.stickerId);
          const imgUrl = info?.imageUrl || item.imageUrl;
          const mine = Boolean(item.reacted ?? item.reactedByMe);
          const isPopping = poppedId === item.stickerId;
          return (
            <button
              key={item.stickerId}
              type="button"
              className={`forge-sticker-pill${mine ? ' is-mine' : ''}`}
              title={item.stickerId}
              onClick={() => toggleReaction(item.stickerId)}
            >
              <span className={`forge-sticker-pill-ico${isPopping ? ' forge-telegram-pop' : ''}`}>
                {imgUrl ? (
                  <img className="forge-sticker-pill-img" src={imgUrl} alt="" loading="lazy" />
                ) : (
                  <span className="forge-sticker-pill-fallback">{item.stickerId.slice(0, 2)}</span>
                )}
                <span className="forge-telegram-particle p1" aria-hidden="true">✦</span>
                <span className="forge-telegram-particle p2" aria-hidden="true">♥</span>
                <span className="forge-telegram-particle p3" aria-hidden="true">★</span>
              </span>
              <span className="forge-sticker-pill-count">{item.count}</span>
            </button>
          );
        })}
        <button
          ref={triggerRef}
          type="button"
          className="forge-sticker-trigger"
          aria-expanded={pickerOpen}
          onClick={() => setPickerOpen((o) => !o)}
        >
          <Plus size={12} strokeWidth={2} aria-hidden="true" />
          <span>{t('workshop.sticker_add')}</span>
        </button>
        {totalCount > 0 ? (
          <span className="forge-sticker-total">
            {t('workshop.sticker_total', { count: totalCount })}
          </span>
        ) : null}
      </div>

      {pickerNode ? createPortal(pickerNode, document.body) : null}
    </div>
  );
}
