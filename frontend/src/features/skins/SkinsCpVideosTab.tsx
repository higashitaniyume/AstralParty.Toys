import { useEffect, useMemo, useState } from 'react';
import { post } from '@/bridge/host';
import { FilmIcon, PlusIcon, RefreshIcon, SearchIcon, TrashIcon, UploadIcon } from '@/ui/icons';
import { fmtBytes, SkinsSkeletonGrid } from './skinsHelpers';
import { useSkinsStore } from './skinsStore';
import styles from './SkinsContentPatcher.module.css';
import sharedStyles from './SkinsLayout.module.css';

export function CpVideosPanel({ packId }: { packId: string }) {
  const loadedForPack = useSkinsStore((s) => s.cpVideosLoadedForPack);
  const items = useSkinsStore((s) => s.cpVideos);

  const [query, setQuery] = useState('');
  const [onlyCustom, setOnlyCustom] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [newW, setNewW] = useState('1280');
  const [newH, setNewH] = useState('720');

  useEffect(() => {
    if (packId && loadedForPack !== packId) {
      post({ type: 'cpGetVideos', packId });
    }
  }, [packId, loadedForPack]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (onlyCustom && !item.isCustomized) return false;
      if (!q) return true;
      return (
        item.videoKey.toLowerCase().includes(q) ||
        item.label.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [items, onlyCustom, query]);

  const customCount = useMemo(() => items.filter((x) => x.isCustomized).length, [items]);

  const handleAddCustomVideo = (e: React.FormEvent) => {
    e.preventDefault();
    const key = newKey.trim().replace(/^Video:/i, '');
    if (!key) return;
    post({
      type: 'cpPickVideo',
      packId,
      videoKey: key,
      label: key,
      recommendedWidth: Number(newW) || 1280,
      recommendedHeight: Number(newH) || 720,
    });
  };

  return (
    <div className={styles.cpPanelStack}>
      {/* 快速添加任意 Video:<Key> */}
      <form className={`v2-card ${styles.cpCustomAddCard}`} onSubmit={handleAddCustomVideo}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <div>
            <strong style={{ fontSize: 13.5 }}>替换游戏视频（Video:&lt;Key&gt;）</strong>
            <p className="v2-muted" style={{ fontSize: 12, margin: '2px 0 0' }}>
              输入游戏视频资源 Key（如 <code>VSkill_Hero124_03</code>、<code>VDice_72130</code>、
              <code>VKVLoop_...</code>），直接选择视频、GIF 裁剪转换或导入已有 <code>.usm</code>。
            </p>
          </div>
        </div>
        <div className={styles.cpVideoAddRow}>
          <input
            type="text"
            className="v2-input"
            style={{ flex: '2 1 240px' }}
            placeholder="视频 Key，例如 VSkill_Hero124_03 或 VMonthlyCard"
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            required
          />
          <input
            type="number"
            className="v2-input"
            style={{ width: 92 }}
            min={32}
            max={1920}
            title="建议输出宽度"
            placeholder="宽"
            value={newW}
            onChange={(e) => setNewW(e.target.value)}
          />
          <span className="v2-muted">×</span>
          <input
            type="number"
            className="v2-input"
            style={{ width: 92 }}
            min={32}
            max={1920}
            title="建议输出高度"
            placeholder="高"
            value={newH}
            onChange={(e) => setNewH(e.target.value)}
          />
          <button type="submit" className="v2-btn primary" disabled={!newKey.trim()}>
            <PlusIcon /> 选择视频 / GIF / .usm
          </button>
        </div>
      </form>

      <div className="v2-toolbar">
        <label className={sharedStyles.cpTogglePill}>
          <input
            type="checkbox"
            checked={onlyCustom}
            onChange={(e) => setOnlyCustom(e.target.checked)}
          />
          <span>仅已替换 ({customCount})</span>
        </label>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="v2-search" style={{ minWidth: 220 }}>
            <SearchIcon />
            <input
              type="search"
              placeholder="搜索视频 Key 或分类…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="v2-btn ghost"
            title="刷新"
            aria-label="刷新视频列表"
            onClick={() => post({ type: 'cpGetVideos', packId })}
          >
            <RefreshIcon />
          </button>
        </div>
      </div>

      {loadedForPack !== packId ? (
        <SkinsSkeletonGrid count={4} />
      ) : filtered.length === 0 ? (
        <div className="v2-card" style={{ padding: 24, textAlign: 'center' }}>
          <span className="v2-muted">没有匹配的视频项</span>
        </div>
      ) : (
        <div className={styles.cpVideosGrid}>
          {filtered.map((v) => (
            <article key={v.videoKey} className={`v2-card ${styles.cpVideoCard}${v.isCustomized ? ` ${styles.isCustom}` : ''}`}>
              <div className={`${sharedStyles.cpVideoThumb}${v.hasAlpha ? ` ${sharedStyles.isAlpha}` : ''}`}>
                {v.posterUrl ? (
                  <img src={v.posterUrl} alt={v.label} loading="lazy" />
                ) : (
                  <div className={styles.cpVideoPlaceholder}>
                    <FilmIcon size={24} />
                    <span>
                      {v.recommendedWidth} × {v.recommendedHeight}
                    </span>
                  </div>
                )}
                {v.isCustomized ? (
                  <span className="v2-badge blue">{v.hasAlpha ? '已替换 · 透明 .usm' : '已替换 .usm'}</span>
                ) : null}
              </div>

              <div className={styles.cpVideoBody}>
                <div className={styles.cpCardTitle} title={v.label}>
                  {v.label}
                </div>
                <div className="v2-muted" style={{ fontSize: 11.5, wordBreak: 'break-all' }}>
                  <code>Video:{v.videoKey}</code> · {v.category}
                </div>
                {v.isCustomized ? (
                  <div className="v2-muted" style={{ fontSize: 11.5 }}>
                    {v.customFromFile}
                    {v.fileSizeBytes > 0 ? ` · ${fmtBytes(v.fileSizeBytes)}` : ''}
                  </div>
                ) : (
                  <div className="v2-muted" style={{ fontSize: 11.5 }}>
                    推荐尺寸：{v.recommendedWidth} × {v.recommendedHeight}
                  </div>
                )}

                <div className={styles.cpCardActions} style={{ marginTop: 'auto', paddingTop: 6 }}>
                  <button
                    type="button"
                    className="v2-btn line"
                    onClick={() =>
                      post({
                        type: 'cpPickVideo',
                        packId,
                        videoKey: v.videoKey,
                        label: v.label,
                        recommendedWidth: v.recommendedWidth,
                        recommendedHeight: v.recommendedHeight,
                      })
                    }
                  >
                    <UploadIcon /> {v.isCustomized ? '重新替换' : '导入视频 / GIF'}
                  </button>
                  {v.isCustomized ? (
                    <button
                      type="button"
                      className="v2-btn ghost"
                      title="移除视频规则"
                      aria-label={`移除 ${v.videoKey}`}
                      onClick={() => post({ type: 'cpRemoveVideo', packId, videoKey: v.videoKey })}
                    >
                      <TrashIcon />
                    </button>
                  ) : null}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
