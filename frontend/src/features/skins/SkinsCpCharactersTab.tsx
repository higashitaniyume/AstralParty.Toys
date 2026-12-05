import { useEffect, useMemo, useRef, useState } from 'react';
import { post } from '@/bridge/host';
import { PlayIcon, PlusIcon, RefreshIcon, SearchIcon, StopIcon, TrashIcon, UploadIcon } from '@/ui/icons';
import type { CpHeroAnimEntry } from './cpTypes';
import { SkinsSkeletonGrid } from './skinsHelpers';
import { useSkinsStore } from './skinsStore';

interface ParsedAtlasRect {
  x: number;
  y: number;
  w: number;
  h: number;
  px?: number;
  py?: number;
}

function SpriteAtlasPlayer({
  anim,
  previewFps,
  previewLoop,
  fallbackPivotX,
  fallbackPivotY,
}: {
  anim: CpHeroAnimEntry;
  previewFps: number;
  previewLoop: boolean;
  fallbackPivotX: number;
  fallbackPivotY: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(true);
  const [frameIdx, setFrameIdx] = useState(0);
  const [frames, setFrames] = useState<ParsedAtlasRect[]>([]);
  const [atlasImg, setAtlasImg] = useState<HTMLImageElement | null>(null);
  const [looseImgs, setLooseImgs] = useState<HTMLImageElement[]>([]);
  const [loadErr, setLoadErr] = useState('');

  useEffect(() => {
    let cancelled = false;
    setFrameIdx(0);
    setLoadErr('');
    setFrames([]);
    setAtlasImg(null);
    setLooseImgs([]);

    if (!anim.isCustomized) return;

    if (anim.mode === 'atlas' && anim.atlasPreviewUrl && anim.atlasDataUrl) {
      const img = new Image();
      img.onload = () => {
        if (!cancelled) setAtlasImg(img);
      };
      img.onerror = () => {
        if (!cancelled) setLoadErr('图集图片加载失败');
      };
      img.src = anim.atlasPreviewUrl;

      fetch(anim.atlasDataUrl)
        .then((r) => r.json())
        .then((data) => {
          if (cancelled) return;
          const raw = data?.frames;
          const parsed: ParsedAtlasRect[] = [];
          if (Array.isArray(raw)) {
            for (const item of raw) {
              const r = item?.frame || item;
              if (r && r.w > 0 && r.h > 0) {
                parsed.push({
                  x: Number(r.x || 0),
                  y: Number(r.y || 0),
                  w: Number(r.w),
                  h: Number(r.h),
                  px: typeof item?.pivot?.x === 'number' ? item.pivot.x : undefined,
                  py: typeof item?.pivot?.y === 'number' ? item.pivot.y : undefined,
                });
              }
            }
          } else if (raw && typeof raw === 'object') {
            const keys = Object.keys(raw).sort();
            for (const k of keys) {
              const item = raw[k];
              const r = item?.frame || item;
              if (r && r.w > 0 && r.h > 0) {
                parsed.push({
                  x: Number(r.x || 0),
                  y: Number(r.y || 0),
                  w: Number(r.w),
                  h: Number(r.h),
                  px: typeof item?.pivot?.x === 'number' ? item.pivot.x : undefined,
                  py: typeof item?.pivot?.y === 'number' ? item.pivot.y : undefined,
                });
              }
            }
          }
          setFrames(parsed);
        })
        .catch(() => {
          if (!cancelled) setLoadErr('图集数据解析失败');
        });
    } else if (anim.mode === 'frames' && anim.frameUrls.length > 0) {
      Promise.all(
        anim.frameUrls.map(
          (url) =>
            new Promise<HTMLImageElement>((resolve, reject) => {
              const im = new Image();
              im.onload = () => resolve(im);
              im.onerror = reject;
              im.src = url;
            }),
        ),
      )
        .then((imgs) => {
          if (!cancelled) setLooseImgs(imgs);
        })
        .catch(() => {
          if (!cancelled) setLoadErr('图片加载失败');
        });
    }

    return () => {
      cancelled = true;
    };
  }, [anim.isCustomized, anim.mode, anim.atlasPreviewUrl, anim.atlasDataUrl, anim.frameUrls]);

  const totalCount = anim.mode === 'atlas' ? frames.length : looseImgs.length;

  useEffect(() => {
    if (!playing || totalCount <= 1) return;
    const intervalMs = Math.max(16, Math.round(1000 / Math.max(1, previewFps || 30)));
    const timer = window.setInterval(() => {
      setFrameIdx((idx) => {
        if (idx + 1 < totalCount) return idx + 1;
        return previewLoop ? 0 : idx;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [playing, totalCount, previewFps, previewLoop]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cw = canvas.width;
    const ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    const anchorX = cw * 0.5;
    const anchorY = ch * 0.84;

    if (atlasImg && frames.length > 0) {
      const f = frames[Math.min(frameIdx, frames.length - 1)];
      if (f) {
        const px = typeof f.px === 'number' ? f.px : fallbackPivotX;
        const py = typeof f.py === 'number' ? f.py : fallbackPivotY;
        const scale = Math.min((cw * 0.78) / f.w, (ch * 0.72) / f.h, 1);
        const dw = f.w * scale;
        const dh = f.h * scale;
        const dx = anchorX - px * dw;
        const dy = anchorY - (1 - py) * dh;
        ctx.drawImage(atlasImg, f.x, f.y, f.w, f.h, dx, dy, dw, dh);
      }
    } else if (looseImgs.length > 0) {
      const im = looseImgs[Math.min(frameIdx, looseImgs.length - 1)];
      if (im) {
        const scale = Math.min((cw * 0.78) / im.width, (ch * 0.72) / im.height, 1);
        const dw = im.width * scale;
        const dh = im.height * scale;
        const dx = anchorX - fallbackPivotX * dw;
        const dy = anchorY - (1 - fallbackPivotY) * dh;
        ctx.drawImage(im, dx, dy, dw, dh);
      }
    }

    ctx.strokeStyle = 'rgba(244, 63, 126, 0.75)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(anchorX - 16, anchorY);
    ctx.lineTo(anchorX + 16, anchorY);
    ctx.moveTo(anchorX, anchorY - 12);
    ctx.lineTo(anchorX, anchorY + 12);
    ctx.stroke();
  }, [atlasImg, frames, looseImgs, frameIdx, fallbackPivotX, fallbackPivotY]);

  if (!anim.isCustomized) {
    return <div className="cp-anim-empty">未替换，使用原版动作</div>;
  }

  return (
    <div className="cp-anim-preview-wrap">
      <canvas ref={canvasRef} width={360} height={260} className="cp-anim-canvas" />
      {loadErr ? (
        <div className="v2-muted" style={{ fontSize: 12 }}>
          {loadErr}
        </div>
      ) : null}
      {totalCount > 0 ? (
        <div className="cp-anim-controls">
          <button type="button" className="v2-btn line" onClick={() => setPlaying((p) => !p)}>
            {playing ? <StopIcon /> : <PlayIcon />}
            {playing ? '暂停' : '播放'}
          </button>
          <input
            type="range"
            min={0}
            max={Math.max(0, totalCount - 1)}
            value={Math.min(frameIdx, Math.max(0, totalCount - 1))}
            aria-label="帧进度"
            onChange={(e) => {
              setPlaying(false);
              setFrameIdx(Number(e.target.value));
            }}
            style={{ flex: 1 }}
          />
          <span className="v2-muted" style={{ fontSize: 12, minWidth: 54, textAlign: 'right' }}>
            {frameIdx + 1} / {totalCount}
          </span>
        </div>
      ) : null}
    </div>
  );
}

export function CpCharactersPanel({ packId }: { packId: string }) {
  const heroesLoadedForPack = useSkinsStore((s) => s.cpHeroesLoadedForPack);
  const heroes = useSkinsStore((s) => s.cpHeroes);
  const heroId = useSkinsStore((s) => s.cpCharHeroId);
  const skinItemId = useSkinsStore((s) => s.cpCharSkinId);
  const workspace = useSkinsStore((s) => s.cpCharacterWorkspace);
  const setCharTarget = useSkinsStore((s) => s.setCpCharacterTarget);

  const [heroQuery, setHeroQuery] = useState('');
  const [subMode, setSubMode] = useState<'textures' | 'animations'>('animations');
  const [selectedAction, setSelectedAction] = useState('Idle');
  const [customActionName, setCustomActionName] = useState('');

  const [fps, setFps] = useState(30);
  const [loop, setLoop] = useState(true);
  const [pivotX, setPivotX] = useState(0.5);
  const [pivotY, setPivotY] = useState(0.1);
  const [ppu, setPpu] = useState(100);
  const [scale, setScale] = useState(1.0);

  useEffect(() => {
    if (packId && heroesLoadedForPack !== packId) {
      post({ type: 'cpGetHeroes', packId });
    }
  }, [packId, heroesLoadedForPack]);

  useEffect(() => {
    if (!packId || heroId <= 0) return;
    if (
      workspace &&
      workspace.packId === packId &&
      workspace.heroId === heroId &&
      workspace.skinItemId === skinItemId
    ) {
      return;
    }
    post({ type: 'cpGetCharacterWorkspace', packId, heroId, skinItemId });
  }, [packId, heroId, skinItemId, workspace]);

  const currentHero = useMemo(
    () => heroes.find((h) => h.heroId === heroId) || heroes[0],
    [heroes, heroId],
  );

  const filteredHeroes = useMemo(() => {
    const q = heroQuery.trim().toLowerCase();
    if (!q) return heroes;
    return heroes.filter(
      (h) => h.heroName.toLowerCase().includes(q) || String(h.heroId).includes(q),
    );
  }, [heroes, heroQuery]);

  const animations = workspace?.animations || [];
  const activeAnim = useMemo(
    () => animations.find((a) => a.actionName === selectedAction) || animations[0],
    [animations, selectedAction],
  );

  useEffect(() => {
    if (!activeAnim) return;
    setFps(activeAnim.fps || 30);
    setLoop(activeAnim.loop ?? true);
    setPivotX(activeAnim.pivotX ?? 0.5);
    setPivotY(activeAnim.pivotY ?? 0.1);
    setPpu(activeAnim.pixelsPerUnit || 100);
    setScale(activeAnim.scale || 1.0);
  }, [activeAnim]);

  const addCustomAction = () => {
    const clean = customActionName.trim();
    if (!clean || !packId || !currentHero) return;
    setSelectedAction(clean);
    setCustomActionName('');
    post({
      type: 'cpPackCharacterFrames',
      packId,
      heroId: currentHero.heroId,
      skinItemId,
      actionName: clean,
      fps,
      loop,
      pivotX,
      pivotY,
      ppu,
      scale,
    });
  };

  if (heroesLoadedForPack !== packId) {
    return <SkinsSkeletonGrid count={4} />;
  }

  return (
    <div className="cp-char-layout">
      <aside className="v2-card cp-char-sidebar">
        <div className="v2-search" style={{ marginBottom: 8 }}>
          <SearchIcon />
          <input
            type="search"
            placeholder="搜索角色…"
            value={heroQuery}
            onChange={(e) => setHeroQuery(e.target.value)}
          />
        </div>

        <div className="cp-hero-list">
          {filteredHeroes.map((h) => {
            const isSelected = currentHero?.heroId === h.heroId;
            const customized = h.customTextureCount > 0 || h.customAnimCount > 0;
            return (
              <button
                key={h.heroId}
                type="button"
                className={`cp-hero-item ${isSelected ? 'on' : ''}`}
                onClick={() => setCharTarget(h.heroId, 0)}
              >
                <span>
                  <strong>{h.heroName}</strong>{' '}
                  <small className="v2-muted">#{h.heroId}</small>
                </span>
                {customized ? (
                  <span className="v2-tag pink">{h.customTextureCount + h.customAnimCount}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      </aside>

      <section className="cp-char-main">
        {currentHero ? (
          <>
            <div className="v2-card cp-char-scope-bar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 15 }}>
                  {currentHero.heroName}
                </strong>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                  <span className="v2-muted">皮肤：</span>
                  <select
                    className="v2-select"
                    style={{ height: 30, fontSize: 12.5 }}
                    value={skinItemId}
                    onChange={(e) => setCharTarget(currentHero.heroId, Number(e.target.value))}
                  >
                    {currentHero.skins.map((s) => (
                      <option key={s.skinItemId} value={s.skinItemId}>
                        {s.skinItemId === 0 ? '全部皮肤' : `${s.skinName} (${s.skinItemId})`}
                        {s.customAnimCount > 0 ? ` · ${s.customAnimCount}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <div className="cp-subtabs" role="tablist" aria-label="角色编辑分区">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={subMode === 'animations'}
                    className="cp-subtab"
                    onClick={() => setSubMode('animations')}
                  >
                    动作 ({animations.filter((a) => a.isCustomized).length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={subMode === 'textures'}
                    className="cp-subtab"
                    onClick={() => setSubMode('textures')}
                  >
                    立绘与贴图 ({(workspace?.textureSlots || []).filter((t) => t.isCustomized).length})
                  </button>
                </div>
                <button
                  type="button"
                  className="v2-btn ghost"
                  title="刷新"
                  aria-label="刷新角色数据"
                  onClick={() => post({ type: 'cpGetHeroes', packId })}
                >
                  <RefreshIcon />
                </button>
              </div>
            </div>

            {subMode === 'textures' ? (
              <div className="cp-tex-grid">
                {(workspace?.textureSlots || []).map((slot) => (
                  <article key={slot.assetKey} className={`v2-card cp-tex-card ${slot.isCustomized ? 'is-custom' : ''}`}>
                    <div className="cp-tex-thumb">
                      {slot.isCustomized && slot.previewUrl ? (
                        <img src={slot.previewUrl} alt={slot.label} loading="lazy" />
                      ) : (
                        <span className="v2-muted" style={{ fontSize: 11 }}>
                          原版
                        </span>
                      )}
                      {slot.isCustomized ? <span className="v2-badge pink">已替换</span> : null}
                    </div>
                    <div className="cp-card-body">
                      <div className="cp-card-title">{slot.label}</div>
                      <div className="v2-muted" style={{ fontSize: 11 }}>
                        {slot.recommendedWidth}×{slot.recommendedHeight}
                      </div>
                      <div className="cp-card-actions">
                        <button
                          type="button"
                          className="v2-btn line"
                          onClick={() =>
                            post({
                              type: 'cpPickCharacterTexture',
                              packId,
                              assetKey: slot.assetKey,
                              heroId: currentHero.heroId,
                              skinItemId,
                            })
                          }
                        >
                          <UploadIcon /> 选择图片
                        </button>
                        {slot.isCustomized ? (
                          <button
                            type="button"
                            className="v2-btn ghost"
                            title="还原"
                            aria-label="还原贴图"
                            onClick={() =>
                              post({
                                type: 'cpRemoveCharacterTexture',
                                packId,
                                assetKey: slot.assetKey,
                                heroId: currentHero.heroId,
                                skinItemId,
                              })
                            }
                          >
                            <TrashIcon />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="cp-anim-studio">
                <div className="v2-card cp-anim-list-panel">
                  <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                    <input
                      type="text"
                      className="v2-input"
                      style={{ height: 30, fontSize: 12 }}
                      placeholder="自定义动作名…"
                      value={customActionName}
                      onChange={(e) => setCustomActionName(e.target.value)}
                    />
                    <button
                      type="button"
                      className="v2-btn line"
                      title="添加动作"
                      aria-label="添加动作"
                      onClick={addCustomAction}
                    >
                      <PlusIcon />
                    </button>
                  </div>
                  <div className="cp-anim-list">
                    {animations.map((a) => (
                      <button
                        key={a.actionName}
                        type="button"
                        className={`cp-anim-item ${activeAnim?.actionName === a.actionName ? 'on' : ''}`}
                        onClick={() => setSelectedAction(a.actionName)}
                      >
                        <span>{a.actionName}</span>
                        {a.isCustomized ? (
                          <span className="v2-tag pink">{a.frameCount}f</span>
                        ) : (
                          <span className="v2-muted" style={{ fontSize: 11 }}>
                            原版
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>

                {activeAnim ? (
                  <div className="v2-card cp-anim-editor">
                    <div className="cp-anim-editor-head">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 14 }}>{activeAnim.actionName}</strong>
                        {activeAnim.atlasWidth > 0 ? (
                          <span className="v2-tag">
                            {activeAnim.atlasWidth}×{activeAnim.atlasHeight}
                          </span>
                        ) : null}
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="v2-btn primary"
                          onClick={() =>
                            post({
                              type: 'cpPackCharacterFrames',
                              packId,
                              heroId: currentHero.heroId,
                              skinItemId,
                              actionName: activeAnim.actionName,
                              fps,
                              loop,
                              pivotX,
                              pivotY,
                              ppu,
                              scale,
                            })
                          }
                        >
                          <UploadIcon /> 导入序列帧
                        </button>
                        <button
                          type="button"
                          className="v2-btn line"
                          onClick={() =>
                            post({
                              type: 'cpImportCharacterAtlas',
                              packId,
                              heroId: currentHero.heroId,
                              skinItemId,
                              actionName: activeAnim.actionName,
                              fps,
                              loop,
                              pivotX,
                              pivotY,
                              ppu,
                              scale,
                            })
                          }
                        >
                          导入图集
                        </button>
                        {activeAnim.isCustomized ? (
                          <button
                            type="button"
                            className="v2-btn ghost"
                            onClick={() =>
                              post({
                                type: 'cpRemoveCharacterAnim',
                                packId,
                                heroId: currentHero.heroId,
                                skinItemId,
                                actionName: activeAnim.actionName,
                              })
                            }
                          >
                            <TrashIcon /> 还原
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <SpriteAtlasPlayer
                      anim={activeAnim}
                      previewFps={fps}
                      previewLoop={loop}
                      fallbackPivotX={pivotX}
                      fallbackPivotY={pivotY}
                    />

                    <div className="cp-anim-params">
                      <label className="cp-field">
                        <span>FPS</span>
                        <input
                          type="number"
                          className="v2-input"
                          min={1}
                          max={120}
                          step={1}
                          value={fps}
                          onChange={(e) => setFps(Number(e.target.value) || 30)}
                        />
                      </label>
                      <label className="cp-field">
                        <span>锚点 X</span>
                        <input
                          type="number"
                          className="v2-input"
                          step={0.01}
                          value={pivotX}
                          onChange={(e) => setPivotX(Number(e.target.value))}
                        />
                      </label>
                      <label className="cp-field">
                        <span>锚点 Y</span>
                        <input
                          type="number"
                          className="v2-input"
                          step={0.01}
                          value={pivotY}
                          onChange={(e) => setPivotY(Number(e.target.value))}
                        />
                      </label>
                      <label className="cp-field">
                        <span>PPU</span>
                        <input
                          type="number"
                          className="v2-input"
                          min={1}
                          step={10}
                          value={ppu}
                          onChange={(e) => setPpu(Number(e.target.value) || 100)}
                        />
                      </label>
                      <label className="cp-field">
                        <span>缩放</span>
                        <input
                          type="number"
                          className="v2-input"
                          min={0.1}
                          max={10}
                          step={0.05}
                          value={scale}
                          onChange={(e) => setScale(Number(e.target.value) || 1)}
                        />
                      </label>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <label className="cp-toggle-pill" style={{ height: 34 }}>
                          <input
                            type="checkbox"
                            checked={loop}
                            onChange={(e) => setLoop(e.target.checked)}
                          />
                          <span>循环</span>
                        </label>
                        {activeAnim.isCustomized ? (
                          <button
                            type="button"
                            className="v2-btn line"
                            onClick={() =>
                              post({
                                type: 'cpUpdateCharacterAnim',
                                packId,
                                heroId: currentHero.heroId,
                                skinItemId,
                                actionName: activeAnim.actionName,
                                fps,
                                loop,
                                pivotX,
                                pivotY,
                                ppu,
                                scale,
                              })
                            }
                          >
                            保存参数
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </>
        ) : null}
      </section>
    </div>
  );
}
