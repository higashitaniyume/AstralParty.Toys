import { useEffect, useMemo, useState } from 'react';
import { post } from '@/bridge/host';
import { FilmIcon, RefreshIcon, SearchIcon, TrashIcon, UploadIcon } from '@/ui/icons';
import { CpPackToolbar } from './CpPackToolbar';
import { SkinsFrameHead, SkinsSkeletonGrid } from './skinsHelpers';
import { useSkinsStore } from './skinsStore';

const CARD_CATS = ['全部', '手牌卡', '命运卡', '事件卡', '地图事件', '异画道具', '其它卡面'] as const;

export function SkinsCpCardsTab({ onManageGames }: { onManageGames: () => void }) {
  const cpLoaded = useSkinsStore((s) => s.cpLoaded);
  const packs = useSkinsStore((s) => s.cpPacks);
  const packId = useSkinsStore((s) => s.cpSelectedPackId);
  const loadedForPack = useSkinsStore((s) => s.cpCardsLoadedForPack);
  const cards = useSkinsStore((s) => s.cpCards);

  const [cat, setCat] = useState<string>('全部');
  const [onlyCustom, setOnlyCustom] = useState(false);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(120);

  const activePackId = packId || packs[0]?.id || '';

  useEffect(() => {
    if (!cpLoaded) {
      post({ type: 'cpGetOverview' });
      return;
    }
    if (activePackId && loadedForPack !== activePackId) {
      post({ type: 'cpGetCards', packId: activePackId });
    }
  }, [cpLoaded, activePackId, loadedForPack]);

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
    <>
      <SkinsFrameHead onManageGames={onManageGames} />
      <div className="v2-subhead">
        <h2>Content Patcher · 卡面皮肤</h2>
        <p className="v2-muted">在选定内容包内直接制作、裁剪替换卡牌贴图或绑定 .usm 动态卡面，支持随时导出分享</p>
      </div>

      <CpPackToolbar
        extraActions={
          activePackId ? (
            <button
              type="button"
              className="v2-btn ghost"
              onClick={() => post({ type: 'cpGetCards', packId: activePackId })}
            >
              <RefreshIcon /> 刷新卡表
            </button>
          ) : null
        }
      />

      {!activePackId ? (
        <div className="v2-card" style={{ padding: 24, textAlign: 'center' }}>
          <span className="v2-muted">请先在上方点击「新建包」或「导入 ZIP」，再开始制作卡面皮肤。</span>
        </div>
      ) : (
        <>
          <div className="v2-toolbar">
            <div className="v2-chips" role="tablist" aria-label="卡牌分类筛选">
              {CARD_CATS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="tab"
                  aria-selected={cat === c}
                  className={`v2-chip ${cat === c ? 'on' : ''}`}
                  onClick={() => {
                    setCat(c);
                    setLimit(120);
                  }}
                >
                  {c}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <label className="cp-toggle-pill">
                <input
                  type="checkbox"
                  checked={onlyCustom}
                  onChange={(e) => setOnlyCustom(e.target.checked)}
                />
                <span>仅看包内已改 ({cards.filter((x) => x.isCustomized).length})</span>
              </label>

              <div className="v2-search" style={{ minWidth: 220 }}>
                <SearchIcon />
                <input
                  type="search"
                  placeholder="搜索卡名 / 编号 / AssetKey…"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setLimit(120);
                  }}
                />
              </div>
            </div>
          </div>

          {loadedForPack !== activePackId ? (
            <SkinsSkeletonGrid count={8} />
          ) : visible.length === 0 ? (
            <div className="v2-card" style={{ padding: 24, textAlign: 'center' }}>
              <span className="v2-muted">没有匹配的卡牌条目。</span>
            </div>
          ) : (
            <div className="cp-cards-grid">
              {visible.map((c) => {
                const imgSrc = c.isCustomized && c.previewUrl ? c.previewUrl : c.defaultPreviewUrl;
                return (
                  <article key={c.assetKey} className={`v2-card cp-card-tile ${c.isCustomized ? 'is-custom' : ''}`}>
                    <div className="cp-card-thumb">
                      {imgSrc ? (
                        <img src={imgSrc} alt={c.cardName} loading="lazy" />
                      ) : (
                        <span className="v2-muted" style={{ fontSize: 11 }}>
                          无原版预览
                        </span>
                      )}
                      {c.isCustomized ? (
                        <span className={`v2-badge ${c.isVideo ? 'blue' : 'pink'}`}>
                          {c.isVideo ? '动态 USM' : '已替换'}
                        </span>
                      ) : null}
                      {c.isSfw ? <span className="v2-badge" style={{ top: 6, left: 6 }}>SFW</span> : null}
                    </div>

                    <div className="cp-card-body">
                      <div className="cp-card-title" title={c.cardName}>
                        {c.cardName}
                      </div>
                      <div className="v2-muted" style={{ fontSize: 11 }} title={c.assetKey}>
                        {c.category}
                        {c.cardId > 0 ? ` · #${c.cardId}` : ''} · {c.assetKey}
                      </div>

                      <div className="cp-card-actions">
                        <button
                          type="button"
                          className="v2-btn line"
                          onClick={() =>
                            post({ type: 'cpPickCardImage', packId: activePackId, assetKey: c.assetKey })
                          }
                        >
                          <UploadIcon /> 选图裁剪
                        </button>
                        {c.cardId > 0 ? (
                          <button
                            type="button"
                            className="v2-btn ghost"
                            title="绑定 .usm 动态卡面"
                            onClick={() =>
                              post({
                                type: 'cpPickCardVideo',
                                packId: activePackId,
                                cardId: c.cardId,
                                fullCard: false,
                              })
                            }
                          >
                            <FilmIcon />
                          </button>
                        ) : null}
                        {c.isCustomized ? (
                          <button
                            type="button"
                            className="v2-btn ghost"
                            title="从内容包移除此卡替换"
                            onClick={() =>
                              post({
                                type: 'cpRemoveCard',
                                packId: activePackId,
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
                加载更多（还有 {filtered.length - visible.length} 张）
              </button>
            </div>
          ) : null}
        </>
      )}
    </>
  );
}
