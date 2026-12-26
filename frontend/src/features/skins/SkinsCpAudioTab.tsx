import { useEffect, useMemo, useRef, useState } from 'react';
import { useSafeVirtualizer } from '@/ui/useSafeVirtualizer';
import { post } from '@/bridge/host';
import { NumberInput } from '@/ui/NumberInput';
import { PlayIcon, RefreshIcon, SearchIcon, StopIcon, TrashIcon, UploadIcon } from '@/ui/icons';
import { SkinsSkeletonGrid } from './skinsHelpers';
import { useSkinsStore } from './skinsStore';
import styles from './SkinsContentPatcher.module.css';
import sharedStyles from './SkinsLayout.module.css';

const AUDIO_CATS: ReadonlyArray<readonly [string, string]> = [
  ['UI', '界面'],
  ['Dice', '掷骰与地图'],
  ['Combat', '战斗'],
  ['Card', '卡牌与技能'],
  ['Voice', '角色语音'],
  ['BGM', '背景音乐'],
  ['Misc', '其它'],
];

export function CpAudioPanel({ packId }: { packId: string }) {
  const loadedForPack = useSkinsStore((s) => s.cpAudioLoadedForPack);
  const items = useSkinsStore((s) => s.cpAudioItems);
  const indexReady = useSkinsStore((s) => s.cpAudioIndexReady);

  const [cat, setCat] = useState('all');
  const [status, setStatus] = useState<'all' | 'custom' | 'default'>('all');
  const [charFilter, setCharFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [playingKey, setPlayingKey] = useState('');

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (packId && loadedForPack !== packId) {
      post({ type: 'cpGetAudio', packId });
    }
  }, [packId, loadedForPack]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const togglePreview = (key: string, url: string) => {
    if (!url) return;
    if (playingKey === key) {
      audioRef.current?.pause();
      setPlayingKey('');
      return;
    }
    if (!audioRef.current) {
      audioRef.current = new Audio();
      audioRef.current.onended = () => setPlayingKey('');
      audioRef.current.onerror = () => setPlayingKey('');
    }
    audioRef.current.src = url;
    audioRef.current.play().catch(() => setPlayingKey(''));
    setPlayingKey(key);
  };

  const characters = useMemo(() => {
    const map = new Map<number, string>();
    for (const item of items) {
      if (item.characterId > 0 && item.characterName)
        map.set(item.characterId, item.characterName);
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (cat !== 'all' && item.category !== cat) return false;
      if (status === 'custom' && item.action === 'default') return false;
      if (status === 'default' && item.action !== 'default') return false;
      if (charFilter !== 'all' && String(item.characterId) !== charFilter) return false;
      if (!q) return true;
      return (
        item.eventName.toLowerCase().includes(q) ||
        item.label.toLowerCase().includes(q) ||
        String(item.id).includes(q) ||
        item.characterName.toLowerCase().includes(q)
      );
    });
  }, [items, cat, status, charFilter, query]);

  const {
    virtualItems: virtualRows,
    totalSize,
    measureRow,
  } = useSafeVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 74,
    overscan: 6,
    initialRect: { width: 920, height: 600 },
    getItemKey: (idx) => {
      const it = filtered[idx];
      return it ? `${it.id}:${it.eventName}` : idx;
    },
  });

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [cat, status, charFilter, query]);

  return (
    <div className={styles.cpPanelStack}>
      <div className="v2-toolbar">
        <div className="v2-chips" role="tablist" aria-label="音频分类">
          <button
            type="button"
            role="tab"
            aria-selected={cat === 'all'}
            className={`${sharedStyles.v2Chip} ${cat === 'all' ? 'on' : ''}`}
            onClick={() => setCat('all')}
          >
            全部
          </button>
          {AUDIO_CATS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={cat === id}
              className={`${sharedStyles.v2Chip} ${cat === id ? 'on' : ''}`}
              onClick={() => setCat(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            className="v2-select"
            aria-label="修改状态筛选"
            value={status}
            onChange={(e) => setStatus(e.target.value as 'all' | 'custom' | 'default')}
          >
            <option value="all">全部</option>
            <option value="custom">已修改 ({items.filter((x) => x.action !== 'default').length})</option>
            <option value="default">未修改</option>
          </select>

          <select
            className="v2-select"
            aria-label="角色筛选"
            value={charFilter}
            onChange={(e) => setCharFilter(e.target.value)}
          >
            <option value="all">全部角色</option>
            {characters.map(([cid, cname]) => (
              <option key={cid} value={String(cid)}>
                {cname}
              </option>
            ))}
          </select>

          <div className="v2-search" style={{ minWidth: 200 }}>
            <SearchIcon />
            <input
              type="search"
              placeholder="搜索音效…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {!indexReady ? (
            <button
              type="button"
              className="v2-btn line"
              onClick={() => post({ type: 'audioSkinsExtractGameAudio' })}
            >
              提取原版音效
            </button>
          ) : null}

          <button
            type="button"
            className="v2-btn ghost"
            title="刷新"
            aria-label="刷新音效列表"
            onClick={() => post({ type: 'cpGetAudio', packId })}
          >
            <RefreshIcon />
          </button>
        </div>
      </div>

      {loadedForPack !== packId ? (
        <SkinsSkeletonGrid count={6} />
      ) : filtered.length === 0 ? (
        <div className="v2-card" style={{ padding: 24, textAlign: 'center' }}>
          <span className="v2-muted">没有匹配的音效</span>
        </div>
      ) : (
        <div ref={scrollRef} className={styles.cpAudioScroll} role="region" aria-label="音效列表">
          <div
            className={styles.cpAudioList}
            style={{ height: totalSize, position: 'relative' }}
          >
            {virtualRows.map((vRow) => {
              const item = filtered[vRow.index]!;
              const customKey = `custom:${item.id}:${item.eventName}`;
              const origKey = `orig:${item.id}`;
              return (
                <div
                  key={vRow.key}
                  data-index={vRow.index}
                  ref={measureRow}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${vRow.start}px)`,
                    paddingBottom: 8,
                    boxSizing: 'border-box',
                  }}
                >
                  <article
                    className={`v2-card ${styles.cpAudioRow} ${item.action !== 'default' ? styles.isCustom : ''}`}
                  >
                    <div className={styles.cpAudioInfo}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong>{item.label || item.eventName}</strong>
                        <span className="v2-tag">#{item.id}</span>
                        {item.action === 'replace' ? (
                          <span className="v2-tag pink">{item.customFromFile}</span>
                        ) : item.action === 'mute' ? (
                          <span className="v2-tag warn">已静音</span>
                        ) : null}
                      </div>
                      <div className="v2-muted" style={{ fontSize: 12, marginTop: 2 }}>
                        {item.eventName}
                        {item.characterName ? ` · ${item.characterName}` : ''}
                        {item.skinName ? ` (${item.skinName})` : ''}
                      </div>
                    </div>

                    <div className={styles.cpAudioControls}>
                      {item.hasOriginal && item.originalAudioUrl ? (
                        <button
                          type="button"
                          className="v2-btn ghost"
                          onClick={() => togglePreview(origKey, item.originalAudioUrl)}
                        >
                          {playingKey === origKey ? <StopIcon /> : <PlayIcon />} 原版
                        </button>
                      ) : null}
                      {item.action === 'replace' && item.customAudioUrl ? (
                        <button
                          type="button"
                          className="v2-btn line"
                          onClick={() => togglePreview(customKey, item.customAudioUrl)}
                        >
                          {playingKey === customKey ? <StopIcon /> : <PlayIcon />} 试听
                        </button>
                      ) : null}

                      {item.action !== 'default' ? (
                        <>
                          <select
                            className="v2-select"
                            style={{ height: 30, fontSize: 12 }}
                            value={item.channel}
                            aria-label="音频通道"
                            onChange={(e) =>
                              post({
                                type: 'cpUpdateAudioMeta',
                                packId,
                                configId: item.id,
                                eventName: item.eventName,
                                channel: e.target.value,
                                volume: item.volume,
                                loop: item.loop,
                              })
                            }
                          >
                            <option value="Sfx">音效</option>
                            <option value="Voice">语音</option>
                            <option value="Bgm">音乐</option>
                          </select>
                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
                            <span className="v2-muted">音量</span>
                            <NumberInput
                              className="v2-input"
                              style={{ width: 64, height: 30, fontSize: 12 }}
                              min={0}
                              max={2}
                              step={0.1}
                              value={item.volume}
                              onValueChange={(volume) =>
                                post({
                                  type: 'cpUpdateAudioMeta',
                                  packId,
                                  configId: item.id,
                                  eventName: item.eventName,
                                  channel: item.channel,
                                  volume,
                                  loop: item.loop,
                                })
                              }
                            />
                          </label>
                          {item.channel === 'Bgm' ? (
                            <label className={sharedStyles.cpTogglePill} style={{ height: 30 }}>
                              <input
                                type="checkbox"
                                checked={item.loop}
                                onChange={(e) =>
                                  post({
                                    type: 'cpUpdateAudioMeta',
                                    packId,
                                    configId: item.id,
                                    eventName: item.eventName,
                                    channel: item.channel,
                                    volume: item.volume,
                                    loop: e.target.checked,
                                  })
                                }
                              />
                              <span>循环</span>
                            </label>
                          ) : null}
                        </>
                      ) : null}

                      <button
                        type="button"
                        className="v2-btn line"
                        onClick={() =>
                          post({
                            type: 'cpPickAudioWav',
                            packId,
                            configId: item.id,
                            eventName: item.eventName,
                            channel: item.channel,
                            volume: item.volume,
                            loop: item.loop,
                          })
                        }
                      >
                        <UploadIcon /> 替换
                      </button>
                      <button
                        type="button"
                        className="v2-btn ghost"
                        onClick={() =>
                          post({
                            type: 'cpMuteAudio',
                            packId,
                            configId: item.id,
                            eventName: item.eventName,
                            channel: item.channel,
                          })
                        }
                      >
                        静音
                      </button>
                      {item.action !== 'default' ? (
                        <button
                          type="button"
                          className="v2-btn ghost"
                          title="还原"
                          aria-label="还原此音效"
                          onClick={() =>
                            post({
                              type: 'cpRemoveAudio',
                              packId,
                              configId: item.id,
                              eventName: item.eventName,
                            })
                          }
                        >
                          <TrashIcon />
                        </button>
                      ) : null}
                    </div>
                  </article>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
