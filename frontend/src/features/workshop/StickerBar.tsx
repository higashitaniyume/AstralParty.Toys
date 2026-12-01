import { useEffect, useMemo, useRef, useState } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { CloseIcon } from '@/ui/icons';
import { type StickerCountItem, useWorkshopStore } from './workshopStore';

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
  const [coords, setCoords] = useState({ left: 16, top: 16 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  const byId = useMemo(() => {
    const map = new Map<string, (typeof catalogItems)[number]>();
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
    if (activePack === 'recent') {
      pool = recentIds.map((id) => byId.get(id)).filter(Boolean) as typeof catalogItems;
    } else if (activePack === 'favorites') {
      pool = favIds.map((id) => byId.get(id)).filter(Boolean) as typeof catalogItems;
    } else if (activePack !== 'all') {
      pool = catalogItems.filter((s) => (s.groupId || 'default') === activePack);
    }
    if (!q) return pool;
    const tokens = q.split(/\s+/).filter(Boolean);
    return pool.filter((s) => {
      const hay = `${s.stickerId} ${s.groupName ?? ''} ${s.kind ?? ''}`.toLowerCase();
      return tokens.every((tk) => hay.includes(tk));
    });
  }, [activePack, byId, catalogItems, favIds, recentIds, search]);

  useEffect(() => {
    if (!pickerOpen) return;
    if (!catalogReady && !catalogLoading) {
      setStickerCatalogLoading(true);
      post({ type: 'workshopStickerCatalog' });
    }
    if (triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const width = Math.min(392, window.innerWidth - 16);
      const height = Math.min(410, window.innerHeight - 16);
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
      const top =
        rect.bottom + height + 8 <= window.innerHeight
          ? rect.bottom + 6
          : Math.max(8, rect.top - height - 6);
      setCoords({ left, top });
    }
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
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [catalogLoading, catalogReady, pickerOpen, setStickerCatalogLoading]);

  const toggleReaction = (stickerId: string) => {
    const nextRecent = [stickerId, ...recentIds.filter((id) => id !== stickerId)].slice(0, 24);
    setRecentIds(nextRecent);
    saveList(RECENT_KEY, nextRecent);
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

  return (
    <div className="workshop-stickers" onClick={(e) => e.stopPropagation()}>
      <div className="forge-sticker-strip">
        {counts.map((item) => {
          const info = byId.get(item.stickerId);
          return (
            <button
              key={item.stickerId}
              type="button"
              className={`forge-sticker-pill${item.reacted ? ' is-mine' : ''}`}
              title={item.stickerId}
              onClick={() => toggleReaction(item.stickerId)}
            >
              {info?.imageUrl ? (
                <img className="forge-sticker-pill-img" src={info.imageUrl} alt="" loading="lazy" />
              ) : (
                <span>+</span>
              )}
              <span>{item.count}</span>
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
          <span>+</span>
          <span>{ts('贴纸')}</span>
        </button>
      </div>

      {pickerOpen ? (
        <div
          ref={pickerRef}
          className="forge-sticker-picker"
          role="dialog"
          aria-label={t('workshop.sticker_picker') || ts('选择贴纸')}
          style={{ left: coords.left, top: coords.top }}
        >
          <div className="forge-sticker-searchrow">
            <input
              type="search"
              className="forge-sticker-search"
              autoFocus
              placeholder={ts('搜索贴纸…')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button
              type="button"
              className="v2-icon-btn"
              onClick={() => setPickerOpen(false)}
              aria-label={ts('关闭')}
            >
              <CloseIcon />
            </button>
          </div>

          <div className="forge-sticker-nav">
            <button
              type="button"
              className={`forge-sticker-tab${activePack === 'all' ? ' is-active' : ''}`}
              title={ts('全部')}
              onClick={() => setActivePack('all')}
            >
              {ts('全部')}
            </button>
            <button
              type="button"
              className={`forge-sticker-tab${activePack === 'recent' ? ' is-active' : ''}`}
              title={ts('最近')}
              onClick={() => setActivePack('recent')}
            >
              🕒
            </button>
            <button
              type="button"
              className={`forge-sticker-tab${activePack === 'favorites' ? ' is-active' : ''}`}
              title={ts('收藏')}
              onClick={() => setActivePack('favorites')}
            >
              ★
            </button>
            {groups.map((g) => (
              <button
                key={g.id}
                type="button"
                className={`forge-sticker-tab${activePack === g.id ? ' is-active' : ''}`}
                title={g.name}
                onClick={() => setActivePack(g.id)}
              >
                {g.thumb ? <img className="forge-sticker-tab-img" src={g.thumb} alt="" /> : g.name.slice(0, 2)}
              </button>
            ))}
          </div>

          <div className="forge-sticker-grid">
            {catalogLoading && !catalogReady ? (
              <div style={{ padding: 24, textAlign: 'center', fontSize: 12, color: 'var(--gp-text-muted)' }}>
                {catalogProgress.total > 0
                  ? `${catalogProgress.downloaded} / ${catalogProgress.total} (${catalogProgress.percent}%)`
                  : ts('正在加载贴纸目录…')}
              </div>
            ) : filteredStickers.length ? (
              <div className="forge-sticker-grid-inner">
                {filteredStickers.map((st) => {
                  const isMine = counts.some((c) => c.stickerId === st.stickerId && c.reacted);
                  const isFav = favIds.includes(st.stickerId);
                  return (
                    <button
                      key={st.stickerId}
                      type="button"
                      className={`forge-sticker-cell-btn${isMine ? ' is-mine' : ''}`}
                      title={`${st.stickerId} (右键收藏)`}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        toggleFav(st.stickerId);
                      }}
                      onClick={() => {
                        toggleReaction(st.stickerId);
                        setPickerOpen(false);
                      }}
                    >
                      {st.imageUrl ? <img src={st.imageUrl} alt={st.stickerId} loading="lazy" /> : st.stickerId}
                      {isFav ? <span style={{ position: 'absolute', fontSize: 10 }}>★</span> : null}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div style={{ padding: 24, textAlign: 'center', fontSize: 12, color: 'var(--gp-text-muted)' }}>
                {ts('没有匹配的贴纸')}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
