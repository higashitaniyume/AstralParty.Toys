import { useEffect, useMemo, useRef, useState } from 'react';
import { post } from '@/bridge/host';
import { PlayIcon, RefreshIcon, SearchIcon, StopIcon, TrashIcon, UploadIcon } from '@/ui/icons';
import { CpPackToolbar } from './CpPackToolbar';
import { SkinsFrameHead, SkinsSkeletonGrid } from './skinsHelpers';
import { useSkinsStore } from './skinsStore';

const AUDIO_CATS: ReadonlyArray<readonly [string, string]> = [
  ['UI', '界面交互'],
  ['Dice', '掷骰与地图'],
  ['Combat', '战斗对拍'],
  ['Card', '卡牌与技能'],
  ['Voice', '角色语音'],
  ['BGM', '背景音乐'],
  ['Misc', '其它特效'],
];

export function SkinsCpAudioTab({ onManageGames }: { onManageGames: () => void }) {
  const cpLoaded = useSkinsStore((s) => s.cpLoaded);
  const packs = useSkinsStore((s) => s.cpPacks);
  const packId = useSkinsStore((s) => s.cpSelectedPackId);
  const loadedForPack = useSkinsStore((s) => s.cpAudioLoadedForPack);
  const items = useSkinsStore((s) => s.cpAudioItems);
  const indexReady = useSkinsStore((s) => s.cpAudioIndexReady);

  const [cat, setCat] = useState('all');
  const [status, setStatus] = useState<'all' | 'custom' | 'default'>('all');
  const [charFilter, setCharFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(150);
  const [playingKey, setPlayingKey] = useState('');

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activePackId = packId || packs[0]?.id || '';

  useEffect(() => {
    if (!cpLoaded) {
      post({ type: 'cpGetOverview' });
      return;
    }
    if (activePackId && loadedForPack !== activePackId) {
      post({ type: 'cpGetAudio', packId: activePackId });
    }
  }, [cpLoaded, activePackId, loadedForPack]);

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

  const visible = filtered.slice(0, limit);

  return (
    <>
      <SkinsFrameHead onManageGames={onManageGames} />
      <div className="v2-subhead">
        <h2>Content Patcher · 音效与 BGM</h2>
        <p className="v2-muted">为内容包添加 UI 音效、角色语音、战斗特效与 BGM 替换（支持 .wav 文件与静音控制）</p>
      </div>

      <CpPackToolbar
        extraActions={
          activePackId ? (
            <>
              {!indexReady ? (
                <button
                  type="button"
                  className="v2-btn line"
                  onClick={() => post({ type: 'audioSkinsExtractGameAudio' })}
                >
                  建立原版试听索引
                </button>
              ) : null}
              <button
                type="button"
                className="v2-btn ghost"
                onClick={() => post({ type: 'cpGetAudio', packId: activePackId })}
              >
                <RefreshIcon /> 刷新
              </button>
            </>
          ) : null
        }
      />

      {!activePackId ? (
        <div className="v2-card" style={{ padding: 24, textAlign: 'center' }}>
          <span className="v2-muted">请先在上方点击「新建包」或「导入 ZIP」，再编辑音效规则。</span>
        </div>
      ) : (
        <>
          <div className="v2-toolbar">
            <div className="v2-chips" role="tablist" aria-label="音频分类">
              <button
                type="button"
                role="tab"
                aria-selected={cat === 'all'}
                className={`v2-chip ${cat === 'all' ? 'on' : ''}`}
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
                  className={`v2-chip ${cat === id ? 'on' : ''}`}
                  onClick={() => {
                    setCat(id);
                    setLimit(150);
                  }}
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
                <option value="all">全部状态</option>
                <option value="custom">包内已改 ({items.filter((x) => x.action !== 'default').length})</option>
                <option value="default">原版未改</option>
              </select>

              <select
                className="v2-select"
                aria-label="角色语音筛选"
                value={charFilter}
                onChange={(e) => setCharFilter(e.target.value)}
              >
                <option value="all">全部角色</option>
                {characters.map(([cid, cname]) => (
                  <option key={cid} value={String(cid)}>
                    {cname} (#{cid})
                  </option>
                ))}
              </select>

              <div className="v2-search" style={{ minWidth: 220 }}>
                <SearchIcon />
                <input
                  type="search"
                  placeholder="搜索事件名 / ID / 描述…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            </div>
          </div>

          {loadedForPack !== activePackId ? (
            <SkinsSkeletonGrid count={6} />
          ) : visible.length === 0 ? (
            <div className="v2-card" style={{ padding: 24, textAlign: 'center' }}>
              <span className="v2-muted">没有匹配的音频事件。</span>
            </div>
          ) : (
            <div className="cp-audio-list">
              {visible.map((item) => {
                const customKey = `custom:${item.id}:${item.eventName}`;
                const origKey = `orig:${item.id}`;
                return (
                  <article
                    key={`${item.id}:${item.eventName}`}
                    className={`v2-card cp-audio-row ${item.action !== 'default' ? 'is-custom' : ''}`}
                  >
                    <div className="cp-audio-info">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong>{item.label || item.eventName}</strong>
                        <span className="v2-tag">#{item.id}</span>
                        <span className="v2-tag">{item.category}</span>
                        {item.action === 'replace' ? (
                          <span className="v2-tag pink">已替换：{item.customFromFile}</span>
                        ) : item.action === 'mute' ? (
                          <span className="v2-tag warn">已静音</span>
                        ) : null}
                      </div>
                      <div className="v2-muted" style={{ fontSize: 12, marginTop: 2 }}>
                        事件名：{item.eventName}
                        {item.characterName ? ` · ${item.characterName}` : ''}
                        {item.skinName ? ` (${item.skinName})` : ''}
                      </div>
                    </div>

                    <div className="cp-audio-controls">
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
                                packId: activePackId,
                                configId: item.id,
                                eventName: item.eventName,
                                channel: e.target.value,
                                volume: item.volume,
                                loop: item.loop,
                              })
                            }
                          >
                            <option value="Sfx">Sfx 音效</option>
                            <option value="Voice">Voice 语音</option>
                            <option value="Bgm">Bgm 音乐</option>
                          </select>
                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
                            <span className="v2-muted">音量</span>
                            <input
                              type="number"
                              className="v2-input"
                              style={{ width: 64, height: 30, fontSize: 12 }}
                              min={0}
                              max={2}
                              step={0.1}
                              value={item.volume}
                              onChange={(e) =>
                                post({
                                  type: 'cpUpdateAudioMeta',
                                  packId: activePackId,
                                  configId: item.id,
                                  eventName: item.eventName,
                                  channel: item.channel,
                                  volume: Number(e.target.value) || 1,
                                  loop: item.loop,
                                })
                              }
                            />
                          </label>
                          {item.channel === 'Bgm' ? (
                            <label className="cp-toggle-pill" style={{ height: 30 }}>
                              <input
                                type="checkbox"
                                checked={item.loop}
                                onChange={(e) =>
                                  post({
                                    type: 'cpUpdateAudioMeta',
                                    packId: activePackId,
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
                            packId: activePackId,
                            configId: item.id,
                            eventName: item.eventName,
                            channel: item.channel,
                            volume: item.volume,
                            loop: item.loop,
                          })
                        }
                      >
                        <UploadIcon /> 选 WAV
                      </button>
                      <button
                        type="button"
                        className="v2-btn ghost"
                        onClick={() =>
                          post({
                            type: 'cpMuteAudio',
                            packId: activePackId,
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
                          title="还原默认"
                          onClick={() =>
                            post({
                              type: 'cpRemoveAudio',
                              packId: activePackId,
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
                );
              })}
            </div>
          )}

          {filtered.length > visible.length ? (
            <div style={{ textAlign: 'center', marginTop: 8 }}>
              <button type="button" className="v2-btn line" onClick={() => setLimit((n) => n + 150)}>
                加载更多（还有 {filtered.length - visible.length} 条）
              </button>
            </div>
          ) : null}
        </>
      )}
    </>
  );
}
