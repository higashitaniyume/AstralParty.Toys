import { useEffect, useMemo, useState } from 'react';
import { post } from '@/bridge/host';
import { FilmIcon, RefreshIcon, SearchIcon, TrashIcon, UploadIcon } from '@/ui/icons';
import { SkinsSkeletonGrid } from './skinsHelpers';
import { useSkinsStore } from './skinsStore';
import styles from './SkinsContentPatcher.module.css';
import sharedStyles from './SkinsLayout.module.css';

const CARD_CATS = ['全部', '手牌卡', '命运卡', '事件卡', '地图事件', '异画道具', '其它卡面'] as const;

export function CpCardsPanel({ packId }: { packId: string }) {
  const loadedForPack = useSkinsStore((s) => s.cpCardsLoadedForPack);
  const cards = useSkinsStore((s) => s.cpCards);

  const [cat, setCat] = useState<string>('全部');
  const [onlyCustom, setOnlyCustom] = useState(false);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(120);

  useEffect(() => {
    if (packId && loadedForPack !== packId) {
      post({ type: 'cpGetCards', packId });
    }
  }, [packId, loadedForPack]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cards.filter((c) => {
      if (onlyCustom && !c.isCustomized) return false;
      if (cat !== '全部' && c.category !== cat) return false;
      if (!q) return true;
      return (
        c.cardName.toLowerCase().includes(q) ||
        c.assetKey.toLowerCase().includes(q) ||
        (c.cardId > 0 && String(c.cardId).includes(q))
      );
    });
  }, [cards, cat, onlyCustom, query]);

  const visible = filtered.slice(0, limit);

  return (
    <div className={styles.cpPanelStack}>
      <div className="v2-toolbar">
        <div className="v2-chips" role="tablist" aria-label="卡牌分类筛选">
          {CARD_CATS.map((c) => (
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={cat === c}
              className={`${sharedStyles.v2Chip} ${cat === c ? 'on' : ''}`}
              onClick={() => {
                setCat(c);
                setLimit(120);
              }}
            >
              {c}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <label className={sharedStyles.cpTogglePill}>
            <input
              type="checkbox"
              checked={onlyCustom}
              onChange={(e) => setOnlyCustom(e.target.checked)}
            />
            <span>仅已修改 ({cards.filter((x) => x.isCustomized).length})</span>
          </label>

          <div className="v2-search" style={{ minWidth: 200 }}>
            <SearchIcon />
            <input
              type="search"
              placeholder="搜索卡牌…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(120);
              }}
            />
          </div>

          <button
            type="button"
            className="v2-btn ghost"
            title="刷新"
            aria-label="刷新卡牌列表"
            onClick={() => post({ type: 'cpGetCards', packId })}
          >
            <RefreshIcon />
          </button>
        </div>
      </div>

      {loadedForPack !== packId ? (
        <SkinsSkeletonGrid count={8} />
      ) : visible.length === 0 ? (
        <div className="v2-card" style={{ padding: 24, textAlign: 'center' }}>
          <span className="v2-muted">没有匹配的卡牌</span>
        </div>
      ) : (
        <div className={styles.cpCardsGrid}>
          {visible.map((c) => {
            const imgSrc = c.isCustomized && c.previewUrl ? c.previewUrl : c.defaultPreviewUrl;
            return (
              <article key={c.assetKey} className={`v2-card ${styles.cpCardTile} ${c.isCustomized ? styles.isCustom : ''}`}>
                <div className={styles.cpCardThumb}>
                  {imgSrc ? (
                    <img src={imgSrc} alt={c.cardName} loading="lazy" decoding="async" />
                  ) : (
                    <span className="v2-muted" style={{ fontSize: 11 }}>
                      暂无预览
                    </span>
                  )}
                  {c.isCustomized ? (
                    <span className={`v2-badge ${c.isVideo ? 'blue' : 'pink'}`}>
                      {c.isVideo ? (c.fullCard ? '全图动态' : '动态') : '已替换'}
                    </span>
                  ) : null}
                  {c.isSfw ? <span className="v2-badge" style={{ top: 6, left: 6 }}>SFW</span> : null}
                </div>

                <div className={styles.cpCardBody}>
                  <div className={styles.cpCardTitle} title={c.cardName}>
                    {c.cardName}
                  </div>
                  <div className="v2-muted" style={{ fontSize: 11 }} title={c.assetKey}>
                    {c.category}
                    {c.cardId > 0 ? ` · #${c.cardId}` : ''}
                  </div>

                  <div className={styles.cpCardActions}>
                    <button
                      type="button"
                      className="v2-btn line"
                      onClick={() => post({ type: 'cpPickCardImage', packId, assetKey: c.assetKey })}
                    >
                      <UploadIcon /> 替换图片
                    </button>
                    {c.cardId > 0 ? (
                      <button
                        type="button"
                        className="v2-btn ghost"
                        title="动态卡面（导入视频 / GIF 裁剪转 .usm，或直接选 .usm）"
                        aria-label="绑定动态卡面"
                        onClick={() =>
                          post({
                            type: 'cpPickCardVideo',
                            packId,
                            cardId: c.cardId,
                            cardName: c.cardName,
                            fullCard: c.fullCard,
                          })
                        }
                      >
                        <FilmIcon />
                      </button>
                    ) : null}
                    {c.isVideo && c.cardId > 0 ? (
                      <button
                        type="button"
                        className="v2-btn ghost"
                        style={{ padding: '0 6px', fontSize: 11 }}
                        title={c.fullCard ? '当前为全图动态，点击切换为普通动态' : '当前为普通动态，点击切换为全图动态'}
                        onClick={() =>
                          post({
                            type: 'cpSetCardVideoMode',
                            packId,
                            cardId: c.cardId,
                            fullCard: !c.fullCard,
                          })
                        }
                      >
                        {c.fullCard ? '全图' : '普通'}
                      </button>
                    ) : null}
                    {c.isCustomized ? (
                      <button
                        type="button"
                        className="v2-btn ghost"
                        title="还原"
                        aria-label="还原此卡面"
                        onClick={() =>
                          post({
                            type: 'cpRemoveCard',
                            packId,
                            assetKey: c.assetKey,
                            cardId: c.cardId,
                          })
                        }
                      >
                        <TrashIcon />
                      </button>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {filtered.length > visible.length ? (
        <div style={{ textAlign: 'center', marginTop: 8 }}>
          <button type="button" className="v2-btn line" onClick={() => setLimit((n) => n + 120)}>
            加载更多（剩余 {filtered.length - visible.length}）
          </button>
        </div>
      ) : null}
    </div>
  );
}
