import { useEffect, useMemo, useRef, useState } from 'react';
import { post } from '@/bridge/host';
import { PlayIcon, PlusIcon, RefreshIcon, SearchIcon, StopIcon, TrashIcon, UploadIcon } from '@/ui/icons';
import type { CpHeroAnimEntry } from './cpTypes';
import { CpPackToolbar } from './CpPackToolbar';
import { SkinsFrameHead, SkinsSkeletonGrid } from './skinsHelpers';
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
          if (!cancelled) setLoadErr('图集 JSON 解析失败');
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
          if (!cancelled) setLoadErr('散帧图片加载失败');
        });
    }

    return () => {
      cancelled = true;
    };
  }, [anim.isCustomized, anim.mode, anim.atlasPreviewUrl, anim.atlasDataUrl, anim.frameUrls]);

  const totalCount = frames.length > 0 ? frames.length : looseImgs.length;

  useEffect(() => {
    if (!playing || totalCount <= 1) return;
    const intervalMs = 1000 / Math.max(1, previewFps || 30);
    let last = performance.now();
    let raf = 0;
    const step = (now: number) => {
      if (now - last >= intervalMs) {
        last = now;
        setFrameIdx((prev) => {
          if (prev + 1 >= totalCount) return previewLoop ? 0 : prev;
          return prev + 1;
        });
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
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
    const anchorY = ch * 0.82;

    if (frames.length > 0 && atlasImg) {
      const f = frames[Math.min(frameIdx, frames.length - 1)];
      if (!f) return;
      const scale = Math.min((cw * 0.78) / f.w, (ch * 0.72) / f.h, 1);
      const dw = f.w * scale;
      const dh = f.h * scale;
      const px = f.px ?? fallbackPivotX;
      const py = f.py ?? fallbackPivotY;
      // Unity pivot y=0 在图片底边
      const dx = anchorX - px * dw;
      const dy = anchorY - (1 - py) * dh;
      ctx.drawImage(atlasImg, f.x, f.y, f.w, f.h, dx, dy, dw, dh);
    } else if (looseImgs.length > 0) {
      const im = looseImgs[Math.min(frameIdx, looseImgs.length - 1)];
      if (!im) return;
      const scale = Math.min((cw * 0.78) / im.width, (ch * 0.72) / im.height, 1);
      const dw = im.width * scale;
      const dh = im.height * scale;
      const dx = anchorX - fallbackPivotX * dw;
      const dy = anchorY - (1 - fallbackPivotY) * dh;
      ctx.drawImage(im, dx, dy, dw, dh);
    }

    // 绘制脚底锚点十字线，方便直观检查站位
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
    return (
      <div className="cp-anim-empty">
        该动作尚未替换（使用游戏原版动作）。<br />
        你可以多选散帧 PNG 让 Toys <b>自动打包成雪碧图</b>，或直接导入已有图集。
      </div>
    );
  }

  return (
    <div className="cp-anim-preview-wrap">
      <canvas ref={canvasRef} width={360} height={260} className="cp-anim-canvas" />
      {loadErr ? <div className="v2-muted" style={{ fontSize: 12 }}>{loadErr}</div> : null}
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
            aria-label="动作帧预览进度"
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

export function SkinsCpCharactersTab({ onManageGames }: { onManageGames: () => void }) {
  const cpLoaded = useSkinsStore((s) => s.cpLoaded);
  const packs = useSkinsStore((s) => s.cpPacks);
  const packId = useSkinsStore((s) => s.cpSelectedPackId);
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

  // 动作参数表单受控状态
  const [fps, setFps] = useState(30);
  const [loop, setLoop] = useState(true);
  const [pivotX, setPivotX] = useState(0.5);
  const [pivotY, setPivotY] = useState(0.1);
  const [ppu, setPpu] = useState(100);
  const [scale, setScale] = useState(1.0);

  const activePackId = packId || packs[0]?.id || '';

  useEffect(() => {
    if (!cpLoaded) {
      post({ type: 'cpGetOverview' });
      return;
    }
    if (activePackId && heroesLoadedForPack !== activePackId) {
      post({ type: 'cpGetHeroes', packId: activePackId });
    }
  }, [cpLoaded, activePackId, heroesLoadedForPack]);

  useEffect(() => {
    if (!activePackId || heroId <= 0) return;
    if (
      workspace &&
      workspace.packId === activePackId &&
      workspace.heroId === heroId &&
      workspace.skinItemId === skinItemId
    ) {
      return;
    }
    post({ type: 'cpGetCharacterWorkspace', packId: activePackId, heroId, skinItemId });
  }, [activePackId, heroId, skinItemId, workspace]);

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
    if (!clean || !activePackId || !currentHero) return;
    setSelectedAction(clean);
    setCustomActionName('');
    post({
      type: 'cpPackCharacterFrames',
      packId: activePackId,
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

  return (
    <>
      <SkinsFrameHead onManageGames={onManageGames} />
      <div className="v2-subhead">
        <h2>Content Patcher · 角色皮肤（无方案直编）</h2>
        <p className="v2-muted">直接往内容包里添加角色静态立绘与雪碧图动作；散帧 PNG 可自动裁边合成单张紧凑图集并精确换算锚点</p>
      </div>

      <CpPackToolbar
        extraActions={
          activePackId ? (
            <button
              type="button"
              className="v2-btn ghost"
              onClick={() => post({ type: 'cpGetHeroes', packId: activePackId })}
            >
              <RefreshIcon /> 刷新角色
            </button>
          ) : null
        }
      />

      {!activePackId ? (
        <div className="v2-card" style={{ padding: 24, textAlign: 'center' }}>
          <span className="v2-muted">请先在上方点击「新建包」或「导入 ZIP」，再编辑角色皮肤。</span>
        </div>
      ) : heroesLoadedForPack !== activePackId ? (
        <SkinsSkeletonGrid count={4} />
      ) : (
        <div className="cp-char-layout">
          {/* 左栏：英雄与皮肤作用域 */}
          <aside className="v2-card cp-char-sidebar">
            <div className="v2-search" style={{ marginBottom: 8 }}>
              <SearchIcon />
              <input
                type="search"
                placeholder="筛选角色名 / ID…"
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
                      <span className="v2-tag pink">
                        {h.customTextureCount + h.customAnimCount}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </aside>

          {/* 右侧工作区 */}
          <section className="cp-char-main">
            {currentHero ? (
              <>
                <div className="v2-card cp-char-scope-bar">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 15 }}>
                      {currentHero.heroName} (#{currentHero.heroId})
                    </strong>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                      <span className="v2-muted">作用皮肤：</span>
                      <select
                        className="v2-select"
                        style={{ height: 30, fontSize: 12.5 }}
                        value={skinItemId}
                        onChange={(e) => setCharTarget(currentHero.heroId, Number(e.target.value))}
                      >
                        {currentHero.skins.map((s) => (
                          <option key={s.skinItemId} value={s.skinItemId}>
                            {s.skinItemId === 0 ? '全部皮肤通用' : `${s.skinName} (${s.skinItemId})`}
                            {s.customAnimCount > 0 ? ` · ${s.customAnimCount}动作` : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* 子视图切换：非仅靠颜色，带底部边框线指示 */}
                  <div className="cp-subtabs" role="tablist" aria-label="角色编辑分区">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={subMode === 'animations'}
                      className="cp-subtab"
                      onClick={() => setSubMode('animations')}
                    >
                      动作雪碧图 ({animations.filter((a) => a.isCustomized).length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={subMode === 'textures'}
                      className="cp-subtab"
                      onClick={() => setSubMode('textures')}
                    >
                      静态立绘与贴图 ({(workspace?.textureSlots || []).filter((t) => t.isCustomized).length})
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
                              使用原版贴图
                            </span>
                          )}
                          {slot.isCustomized ? <span className="v2-badge pink">已替换</span> : null}
                        </div>
                        <div className="cp-card-body">
                          <div className="cp-card-title">{slot.label}</div>
                          <div className="v2-muted" style={{ fontSize: 11 }}>
                            {slot.assetKey} · 建议 {slot.recommendedWidth}×{slot.recommendedHeight}
                          </div>
                          <div className="cp-card-actions">
                            <button
                              type="button"
                              className="v2-btn line"
                              onClick={() =>
                                post({
                                  type: 'cpPickCharacterTexture',
                                  packId: activePackId,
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
                                onClick={() =>
                                  post({
                                    type: 'cpRemoveCharacterTexture',
                                    packId: activePackId,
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
                          placeholder="新增自定义动作名…"
                          value={customActionName}
                          onChange={(e) => setCustomActionName(e.target.value)}
                        />
                        <button type="button" className="v2-btn line" onClick={addCustomAction}>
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
                              <span className="v2-tag pink">
                                {a.frameCount}f · {a.mode === 'atlas' ? '图集' : a.mode === 'grid' ? '网格' : '散帧'}
                              </span>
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
                          <div>
                            <strong style={{ fontSize: 14 }}>动作：{activeAnim.actionName}</strong>
                            <div className="v2-muted" style={{ fontSize: 11.5 }}>
                              目标规则：{activeAnim.target}
                              {activeAnim.atlasWidth > 0 ? ` · 图集 ${activeAnim.atlasWidth}×${activeAnim.atlasHeight}` : ''}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="v2-btn primary"
                              onClick={() =>
                                post({
                                  type: 'cpPackCharacterFrames',
                                  packId: activePackId,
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
                              <UploadIcon /> 散帧生成雪碧图
                            </button>
                            <button
                              type="button"
                              className="v2-btn line"
                              onClick={() =>
                                post({
                                  type: 'cpImportCharacterAtlas',
                                  packId: activePackId,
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
                              导入已有图集
                            </button>
                            {activeAnim.isCustomized ? (
                              <button
                                type="button"
                                className="v2-btn ghost"
                                onClick={() =>
                                  post({
                                    type: 'cpRemoveCharacterAnim',
                                    packId: activePackId,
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
                            <span>帧率 FPS</span>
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
                            <span>锚点 PivotX</span>
                            <input
                              type="number"
                              className="v2-input"
                              step={0.01}
                              value={pivotX}
                              onChange={(e) => setPivotX(Number(e.target.value))}
                            />
                          </label>
                          <label className="cp-field">
                            <span>锚点 PivotY</span>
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
                            <span>缩放 Scale</span>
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
                              <span>循环播放</span>
                            </label>
                            {activeAnim.isCustomized ? (
                              <button
                                type="button"
                                className="v2-btn line"
                                onClick={() =>
                                  post({
                                    type: 'cpUpdateCharacterAnim',
                                    packId: activePackId,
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
      )}
    </>
  );
}
