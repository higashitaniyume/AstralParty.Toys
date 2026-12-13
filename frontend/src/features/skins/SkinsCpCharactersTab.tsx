import { useEffect, useMemo, useRef, useState } from 'react';
import { post } from '@/bridge/host';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import { NumberInput } from '@/ui/NumberInput';
import { ProgressBar } from '@/ui/ProgressBar';
import {
  CloseIcon,
  DownloadIcon,
  FilmIcon,
  FolderIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  StopIcon,
  TrashIcon,
  UploadIcon,
} from '@/ui/icons';
import type { CpHeroAnimEntry, CpHeroScopeSummary } from './cpTypes';
import { fmtBytes, SkinsSkeletonGrid } from './skinsHelpers';
import { useSkinsStore } from './skinsStore';

interface ParsedAtlasRect {
  x: number;
  y: number;
  w: number;
  h: number;
  px?: number;
  py?: number;
  page?: number;
}

function AtlasFrameThumb({
  atlasImg,
  rect,
}: {
  atlasImg: HTMLImageElement;
  rect: ParsedAtlasRect;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cw = canvas.width;
    const ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    if (rect.w <= 0 || rect.h <= 0) return;
    const pad = 4;
    const scale = Math.min((cw - pad * 2) / rect.w, (ch - pad * 2) / rect.h, 1);
    const dw = rect.w * scale;
    const dh = rect.h * scale;
    const dx = (cw - dw) * 0.5;
    const dy = (ch - dh) * 0.5;
    ctx.drawImage(atlasImg, rect.x, rect.y, rect.w, rect.h, dx, dy, dw, dh);
  }, [atlasImg, rect]);

  return <canvas ref={ref} width={60} height={60} className="cp-frame-thumb-canvas" />;
}

function SpriteAtlasPlayer({
  anim,
  previewFps,
  previewLoop,
  fallbackPivotX,
  fallbackPivotY,
  onReplaceFrame,
  onInsertFrames,
  onDeleteFrame,
  onMoveFrame,
  onExportSingleFrame,
}: {
  anim: CpHeroAnimEntry;
  previewFps: number;
  previewLoop: boolean;
  fallbackPivotX: number;
  fallbackPivotY: number;
  onReplaceFrame: (frameIndex: number) => void;
  onInsertFrames: (insertIndex: number) => void;
  onDeleteFrame: (frameIndex: number) => void;
  onMoveFrame: (fromIndex: number, toIndex: number) => void;
  onExportSingleFrame: (frameIndex: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const prevTargetRef = useRef<string>(anim.target);
  const [playing, setPlaying] = useState(true);
  const [frameIdx, setFrameIdx] = useState(0);
  const [frames, setFrames] = useState<ParsedAtlasRect[]>([]);
  const [atlasImg, setAtlasImg] = useState<HTMLImageElement | null>(null);
  const [atlasPages, setAtlasPages] = useState<HTMLImageElement[]>([]);
  const [looseImgs, setLooseImgs] = useState<HTMLImageElement[]>([]);
  const [loadErr, setLoadErr] = useState('');

  useEffect(() => {
    if (prevTargetRef.current !== anim.target) {
      prevTargetRef.current = anim.target;
      setFrameIdx(0);
    }
  }, [anim.target]);

  useEffect(() => {
    let cancelled = false;
    setLoadErr('');
    setFrames([]);
    setAtlasImg(null);
    setAtlasPages([]);
    setLooseImgs([]);

    if (!anim.isCustomized) return;

    if ((anim.mode === 'atlas' || anim.mode === 'grid') && anim.atlasPreviewUrl) {
      const pageUrls =
        anim.atlasPageUrls && anim.atlasPageUrls.length > 0
          ? anim.atlasPageUrls
          : [anim.atlasPreviewUrl];
      const loadedPages: HTMLImageElement[] = [];
      pageUrls.forEach((url, idx) => {
        const im = new Image();
        im.onload = () => {
          if (cancelled) return;
          loadedPages[idx] = im;
          setAtlasPages([...loadedPages]);
          if (idx === 0) {
            setAtlasImg(im);
            if (anim.mode === 'grid' && !anim.atlasDataUrl) {
              const cols = Math.max(1, anim.cols || 1);
              const rows = Math.max(1, anim.rows || 1);
              const cellW = Math.floor(im.naturalWidth / cols);
              const cellH = Math.floor(im.naturalHeight / rows);
              const count = anim.frameCount > 0 ? Math.min(anim.frameCount, cols * rows) : cols * rows;
              const parsed: ParsedAtlasRect[] = [];
              for (let i = 0; i < count; i++) {
                if (cellW > 0 && cellH > 0) {
                  parsed.push({
                    x: (i % cols) * cellW,
                    y: Math.floor(i / cols) * cellH,
                    w: cellW,
                    h: cellH,
                    page: 0,
                  });
                }
              }
              setFrames(parsed);
            }
          }
        };
        im.onerror = () => {
          if (!cancelled && idx === 0) setLoadErr('图集图片加载失败');
        };
        im.src = url;
      });

      if (anim.atlasDataUrl) {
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
                    page: typeof item?.page === 'number' ? item.page : 0,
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
                    page: typeof item?.page === 'number' ? item.page : 0,
                  });
                }
              }
            }
            setFrames(parsed);
          })
          .catch(() => {
            if (!cancelled) setLoadErr('图集数据解析失败');
          });
      }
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
  }, [
    anim.isCustomized,
    anim.mode,
    anim.atlasPreviewUrl,
    anim.atlasDataUrl,
    anim.atlasPageUrls,
    anim.frameUrls,
    anim.cols,
    anim.rows,
    anim.frameCount,
  ]);

  const totalCount = anim.mode === 'frames' ? looseImgs.length : frames.length;
  const safeFrameIdx = totalCount > 0 ? Math.min(frameIdx, totalCount - 1) : 0;

  useEffect(() => {
    if (totalCount > 0 && frameIdx >= totalCount) {
      setFrameIdx(totalCount - 1);
    }
  }, [totalCount, frameIdx]);

  // 按整个动作全部帧相对锚点的最大包围范围计算恒定缩放比，避免逐帧裁边尺寸变化导致人物忽大忽小
  const constantScale = useMemo(() => {
    const cw = 360;
    const ch = 260;
    const anchorX = cw * 0.5;
    const anchorY = ch * 0.84;
    const availLeft = anchorX - 16;
    const availRight = cw - anchorX - 16;
    const availAbove = anchorY - 14;
    const availBelow = ch - anchorY - 10;

    let maxLeft = 1;
    let maxRight = 1;
    let maxAbove = 1;
    let maxBelow = 1;

    if (frames.length > 0) {
      for (const f of frames) {
        const px = typeof f.px === 'number' ? f.px : fallbackPivotX;
        const py = typeof f.py === 'number' ? f.py : fallbackPivotY;
        maxLeft = Math.max(maxLeft, px * f.w);
        maxRight = Math.max(maxRight, (1 - px) * f.w);
        maxAbove = Math.max(maxAbove, (1 - py) * f.h);
        maxBelow = Math.max(maxBelow, py * f.h);
      }
    } else if (looseImgs.length > 0) {
      for (const im of looseImgs) {
        maxLeft = Math.max(maxLeft, fallbackPivotX * im.width);
        maxRight = Math.max(maxRight, (1 - fallbackPivotX) * im.width);
        maxAbove = Math.max(maxAbove, (1 - fallbackPivotY) * im.height);
        maxBelow = Math.max(maxBelow, fallbackPivotY * im.height);
      }
    } else {
      return 1;
    }

    return Math.min(
      availLeft / maxLeft,
      availRight / maxRight,
      availAbove / maxAbove,
      availBelow / maxBelow,
      1,
    );
  }, [frames, looseImgs, fallbackPivotX, fallbackPivotY]);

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
      const f = frames[Math.min(safeFrameIdx, frames.length - 1)];
      if (f) {
        const pageImg = atlasPages[f.page ?? 0] ?? atlasImg;
        const px = typeof f.px === 'number' ? f.px : fallbackPivotX;
        const py = typeof f.py === 'number' ? f.py : fallbackPivotY;
        const dw = f.w * constantScale;
        const dh = f.h * constantScale;
        const dx = anchorX - px * dw;
        const dy = anchorY - (1 - py) * dh;
        ctx.drawImage(pageImg, f.x, f.y, f.w, f.h, dx, dy, dw, dh);
      }
    } else if (looseImgs.length > 0) {
      const im = looseImgs[Math.min(safeFrameIdx, looseImgs.length - 1)];
      if (im) {
        const dw = im.width * constantScale;
        const dh = im.height * constantScale;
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
  }, [atlasImg, atlasPages, frames, looseImgs, safeFrameIdx, fallbackPivotX, fallbackPivotY, constantScale]);

  if (!anim.isCustomized) {
    return <div className="cp-anim-empty">未替换，使用原版动作</div>;
  }

  const jumpTo = (nextIdx: number) => {
    setPlaying(false);
    setFrameIdx(nextIdx);
    frameBtnRefs.current[nextIdx]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };

  return (
    <div className="cp-anim-preview-wrap">
      <canvas ref={canvasRef} width={360} height={260} className="cp-anim-canvas" />
      {loadErr ? (
        <div className="v2-muted" style={{ fontSize: 12 }}>
          {loadErr}
        </div>
      ) : null}
      {totalCount > 0 ? (
        <>
          <div className="cp-anim-controls">
            <button
              type="button"
              className="v2-btn line"
              disabled={totalCount <= 1}
              onClick={() => jumpTo((safeFrameIdx - 1 + totalCount) % totalCount)}
            >
              上一帧
            </button>
            <button type="button" className="v2-btn line" onClick={() => setPlaying((p) => !p)}>
              {playing ? <StopIcon /> : <PlayIcon />}
              {playing ? '暂停' : '播放'}
            </button>
            <button
              type="button"
              className="v2-btn line"
              disabled={totalCount <= 1}
              onClick={() => jumpTo((safeFrameIdx + 1) % totalCount)}
            >
              下一帧
            </button>
            <input
              type="range"
              min={0}
              max={Math.max(0, totalCount - 1)}
              value={safeFrameIdx}
              aria-label="帧进度"
              onChange={(e) => {
                setPlaying(false);
                setFrameIdx(Number(e.target.value));
              }}
              style={{ flex: 1 }}
            />
            <span className="v2-muted" style={{ fontSize: 12, minWidth: 54, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
              {safeFrameIdx + 1} / {totalCount}
            </span>
          </div>

          <div className="cp-frame-toolbar">
            <span className="v2-tag pink">第 {safeFrameIdx + 1} 帧</span>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => {
                setPlaying(false);
                onReplaceFrame(safeFrameIdx);
              }}
            >
              <UploadIcon /> 替换当前帧
            </button>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => {
                setPlaying(false);
                onExportSingleFrame(safeFrameIdx);
              }}
              title="将当前帧导出为按动作锚点对齐的 PNG，方便修图后再替换回来"
            >
              <DownloadIcon /> 导出当前帧
            </button>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => {
                setPlaying(false);
                onInsertFrames(safeFrameIdx + 1);
              }}
              title="在当前帧后面插入一张或多张图片"
            >
              <PlusIcon /> 插入帧
            </button>
            <button
              type="button"
              className="v2-btn ghost"
              disabled={safeFrameIdx <= 0}
              onClick={() => {
                setPlaying(false);
                setFrameIdx(safeFrameIdx - 1);
                onMoveFrame(safeFrameIdx, safeFrameIdx - 1);
              }}
              title="将当前帧向前移动一位"
            >
              左移
            </button>
            <button
              type="button"
              className="v2-btn ghost"
              disabled={safeFrameIdx >= totalCount - 1}
              onClick={() => {
                setPlaying(false);
                setFrameIdx(safeFrameIdx + 1);
                onMoveFrame(safeFrameIdx, safeFrameIdx + 1);
              }}
              title="将当前帧向后移动一位"
            >
              右移
            </button>
            <button
              type="button"
              className="v2-btn ghost"
              disabled={totalCount <= 1}
              onClick={() => {
                setPlaying(false);
                onDeleteFrame(safeFrameIdx);
              }}
              title={totalCount <= 1 ? '动作至少保留 1 帧' : '删除当前帧'}
            >
              <TrashIcon /> 删除此帧
            </button>
          </div>

          <div className="cp-frame-grid" role="group" aria-label="动画帧序列">
            {anim.mode === 'frames'
              ? anim.frameUrls.map((url, idx) => (
                  <button
                    key={`${url}-${idx}`}
                    ref={(el) => {
                      frameBtnRefs.current[idx] = el;
                    }}
                    type="button"
                    className={`cp-frame-thumb${safeFrameIdx === idx ? ' on' : ''}`}
                    aria-pressed={safeFrameIdx === idx}
                    title={`点击预览，双击替换第 ${idx + 1} 帧`}
                    onClick={() => jumpTo(idx)}
                    onDoubleClick={() => {
                      jumpTo(idx);
                      onReplaceFrame(idx);
                    }}
                  >
                    <div className="cp-frame-thumb-box">
                      <img src={url} alt={`第 ${idx + 1} 帧`} loading="lazy" />
                    </div>
                    <span>#{idx + 1}</span>
                  </button>
                ))
              : atlasImg
                ? frames.map((rect, idx) => (
                    <button
                      key={`${idx}-${rect.x}-${rect.y}`}
                      ref={(el) => {
                        frameBtnRefs.current[idx] = el;
                      }}
                      type="button"
                      className={`cp-frame-thumb${safeFrameIdx === idx ? ' on' : ''}`}
                      aria-pressed={safeFrameIdx === idx}
                      title={`点击预览，双击替换第 ${idx + 1} 帧`}
                      onClick={() => jumpTo(idx)}
                      onDoubleClick={() => {
                        jumpTo(idx);
                        onReplaceFrame(idx);
                      }}
                    >
                      <div className="cp-frame-thumb-box">
                        <AtlasFrameThumb atlasImg={atlasPages[rect.page ?? 0] ?? atlasImg} rect={rect} />
                      </div>
                      <span>#{idx + 1}</span>
                    </button>
                  ))
                : null}
          </div>

          <div className="v2-muted" style={{ fontSize: 11.5, width: '100%' }}>
            点击任意帧跳转预览，双击缩略图直接替换该帧；修改单帧后会自动重新打包图集并保留其他帧锚点。
          </div>
        </>
      ) : null}
    </div>
  );
}

function GameSkinExportModal({
  open,
  onClose,
  packId,
  hero,
  selectedSkinItemId,
  defaultCacheDir,
}: {
  open: boolean;
  onClose: () => void;
  packId: string;
  hero: CpHeroScopeSummary;
  selectedSkinItemId: number;
  defaultCacheDir: string;
}) {
  const realSkins = useMemo(() => hero.skins.filter((s) => s.skinItemId > 0), [hero.skins]);
  const defaultSourceSkin = useMemo(() => {
    if (selectedSkinItemId > 0 && realSkins.some((s) => s.skinItemId === selectedSkinItemId)) {
      return selectedSkinItemId;
    }
    const baseId = 100000000 + hero.heroId * 1000 + 1;
    return realSkins.find((s) => s.skinItemId === baseId)?.skinItemId ?? realSkins[0]?.skinItemId ?? 0;
  }, [hero.heroId, realSkins, selectedSkinItemId]);

  const [sourceSkinItemId, setSourceSkinItemId] = useState<number>(defaultSourceSkin);
  const [mode, setMode] = useState<'pack' | 'folder'>('pack');
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [keepLooseFrames, setKeepLooseFrames] = useState(true);
  const [cacheDirectory, setCacheDirectory] = useState(defaultCacheDir);

  useEffect(() => {
    if (!open) return;
    setSourceSkinItemId(defaultSourceSkin);
    setCacheDirectory(defaultCacheDir);
  }, [open, defaultSourceSkin, defaultCacheDir]);

  const startExport = () => {
    post({
      type: 'cpExportGameCharacterSkin',
      packId,
      heroId: hero.heroId,
      skinItemId: selectedSkinItemId,
      sourceSkinItemId,
      mode,
      overwriteExisting,
      keepLooseFrames,
      cacheDirectory: cacheDirectory.trim(),
    });
    onClose();
  };

  return (
    <Dialog open={open} size="narrow" onClose={onClose} label="从游戏资源导出角色皮肤示例">
      <div className="v2-modal-head">
        <b>从游戏导出原版皮肤示例 · {hero.heroName}</b>
        <button type="button" className="v2-icon-btn" onClick={onClose} aria-label="关闭">
          <CloseIcon />
        </button>
      </div>

      <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label className="cp-field">
          <span>提取来源皮肤（从本地安装目录与热更缓存读取）</span>
          <select
            className="v2-select"
            value={sourceSkinItemId}
            onChange={(e) => setSourceSkinItemId(Number(e.target.value))}
          >
            {realSkins.map((s) => (
              <option key={s.skinItemId} value={s.skinItemId}>
                {s.skinName} ({s.skinItemId})
              </option>
            ))}
          </select>
        </label>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span style={{ fontSize: 12.5, fontWeight: 600 }}>导出方式</span>
          <label className={`usm-mode-option${mode === 'pack' ? ' on' : ''}`}>
            <input
              type="radio"
              name="cpCharExportMode"
              checked={mode === 'pack'}
              onChange={() => setMode('pack')}
            />
            <div>
              <strong>直接导入当前内容包作为示例并修改（推荐）</strong>
              <div className="v2-muted" style={{ fontSize: 12 }}>
                自动提取立绘与全部动作（保留原版锚点、PPU 与帧率）并打包进当前内容包，可立即预览与二次修改。
              </div>
            </div>
          </label>
          <label className={`usm-mode-option${mode === 'folder' ? ' on' : ''}`}>
            <input
              type="radio"
              name="cpCharExportMode"
              checked={mode === 'folder'}
              onChange={() => setMode('folder')}
            />
            <div>
              <strong>仅导出参考示例文件夹</strong>
              <div className="v2-muted" style={{ fontSize: 12 }}>
                把立绘 PNG 与动作散帧导出到你选择的文件夹作为绘画参考，不改动当前内容包。
              </div>
            </div>
          </label>
        </div>

        {mode === 'pack' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label className="cp-toggle-pill" style={{ justifyContent: 'space-between', width: '100%' }}>
              <span>同时保留散帧 PNG 到内容包 workspace/frames 目录</span>
              <input
                type="checkbox"
                checked={keepLooseFrames}
                onChange={(e) => setKeepLooseFrames(e.target.checked)}
              />
            </label>
            <label className="cp-toggle-pill" style={{ justifyContent: 'space-between', width: '100%' }}>
              <span>覆盖该角色已存在的自定义立绘与动作</span>
              <input
                type="checkbox"
                checked={overwriteExisting}
                onChange={(e) => setOverwriteExisting(e.target.checked)}
              />
            </label>
          </div>
        ) : null}

        <label className="cp-field">
          <span>热更新缓存目录（留空或保持默认即可）</span>
          <input
            type="text"
            className="v2-input"
            value={cacheDirectory}
            onChange={(e) => setCacheDirectory(e.target.value)}
            placeholder="默认自动检测 com.unity.addressables"
          />
        </label>

        <p className="v2-muted" style={{ margin: 0, fontSize: 12, lineHeight: 1.55 }}>
          如果提示未找到指定皮肤资源，请先在游戏内查看一次该角色皮肤触发热更新下载后再重试。
        </p>
      </div>

      <div className="v2-modal-foot">
        <span className="v2-top-spacer" />
        <button type="button" className="v2-btn ghost" onClick={onClose}>
          取消
        </button>
        <button type="button" className="v2-btn primary" onClick={startExport}>
          <DownloadIcon /> {mode === 'pack' ? '导出并导入内容包' : '选择文件夹并导出'}
        </button>
      </div>
    </Dialog>
  );
}

export function CpCharactersPanel({ packId }: { packId: string }) {
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);
  const heroesLoadedForPack = useSkinsStore((s) => s.cpHeroesLoadedForPack);
  const heroes = useSkinsStore((s) => s.cpHeroes);
  const heroId = useSkinsStore((s) => s.cpCharHeroId);
  const skinItemId = useSkinsStore((s) => s.cpCharSkinId);
  const workspace = useSkinsStore((s) => s.cpCharacterWorkspace);
  const exportTasks = useSkinsStore((s) => s.charExportTasks);
  const exportResult = useSkinsStore((s) => s.cpCharacterExportResult);
  const dismissExportResult = useSkinsStore((s) => s.dismissCpCharacterExportResult);
  const setCharTarget = useSkinsStore((s) => s.setCpCharacterTarget);
  const openCutin = useSkinsStore((s) => s.openCutinForCharacterVideo);

  const [heroQuery, setHeroQuery] = useState('');
  const [subMode, setSubMode] = useState<'animations' | 'textures' | 'videos'>('animations');
  const [selectedAction, setSelectedAction] = useState('Idle');
  const [customActionName, setCustomActionName] = useState('');
  const [exportModalOpen, setExportModalOpen] = useState(false);

  const [fps, setFps] = useState(30);
  const [loop, setLoop] = useState(true);
  const [pivotX, setPivotX] = useState(0.5);
  const [pivotY, setPivotY] = useState(0.1);
  const [ppu, setPpu] = useState(100);
  const [scale, setScale] = useState(1.0);

  const activeCpExportTask = useMemo(
    () =>
      exportTasks.find(
        (t) =>
          (t.status === 'queued' || t.status === 'running') &&
          typeof t.packageId === 'string' &&
          t.packageId.startsWith('cp-char-'),
      ) || null,
    [exportTasks],
  );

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
            const totalCustom = h.customTextureCount + h.customAnimCount + (h.customVideoCount || 0);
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
                {totalCustom > 0 ? <span className="v2-tag pink">{totalCustom}</span> : null}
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
                    {currentHero.skins.map((s) => {
                      const cnt = s.customAnimCount + (s.customVideoCount || 0);
                      return (
                        <option key={s.skinItemId} value={s.skinItemId}>
                          {s.skinItemId === 0 ? '全部皮肤' : `${s.skinName} (${s.skinItemId})`}
                          {cnt > 0 ? ` · ${cnt}` : ''}
                        </option>
                      );
                    })}
                  </select>
                </label>
                <button
                  type="button"
                  className="v2-btn line"
                  disabled={Boolean(activeCpExportTask)}
                  onClick={() => setExportModalOpen(true)}
                  title="从本地游戏资源提取当前角色当前皮肤的立绘与动作作为示例"
                >
                  <DownloadIcon /> 从游戏导出皮肤示例
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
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
                  <button
                    type="button"
                    role="tab"
                    aria-selected={subMode === 'videos'}
                    className="cp-subtab"
                    onClick={() => setSubMode('videos')}
                  >
                    技能视频 ({(workspace?.videoSlots || []).filter((v) => v.isCustomized).length})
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

            {activeCpExportTask ? (
              <div className="v2-card cp-char-export-banner" role="status" aria-live="polite">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontSize: 12.5 }}>
                    <strong>{activeCpExportTask.name || '正在导出游戏原版皮肤示例'}</strong>
                    {' · '}
                    {activeCpExportTask.message || '准备中…'}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: 12.5, fontVariantNumeric: 'tabular-nums' }}>
                      {activeCpExportTask.percent ?? 0}%
                    </strong>
                    <button
                      type="button"
                      className="v2-btn ghost"
                      onClick={() => post({ type: 'characterExportCancel', taskId: activeCpExportTask.taskId })}
                    >
                      取消
                    </button>
                  </div>
                </div>
                <ProgressBar value={activeCpExportTask.percent ?? 0} label="角色原皮导出进度" />
              </div>
            ) : null}

            {exportResult && exportResult.heroId === currentHero.heroId ? (
              <div className="v2-card cp-char-export-banner is-done">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12.5 }}>
                    {exportResult.mode === 'folder' ? '参考示例已导出' : '已导入当前内容包'}：
                    <strong>{exportResult.images}</strong> 张贴图、<strong>{exportResult.actions}</strong> 个动作（
                    <strong>{exportResult.frames}</strong> 帧）
                    {exportResult.skippedRules > 0 ? `，已跳过 ${exportResult.skippedRules} 项已有自定义` : ''}
                    {exportResult.missing.length > 0 ? `；缺失 ${exportResult.missing.length} 项` : ''}
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {exportResult.outputDirectory ? (
                      <button
                        type="button"
                        className="v2-btn line"
                        onClick={() => post({ type: 'cpRevealPackFile', packId, directory: exportResult.outputDirectory })}
                      >
                        <FolderIcon /> 打开目录
                      </button>
                    ) : null}
                    <button type="button" className="v2-btn ghost" onClick={dismissExportResult}>
                      知道了
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {subMode === 'videos' ? (
              <div className="cp-char-videos-panel">
                {(workspace?.videoSlots || []).length === 0 ? (
                  <div className="v2-card" style={{ padding: '28px 18px', textAlign: 'center' }}>
                    <span className="v2-muted">
                      该角色当前皮肤在游戏配表中未配置独立技能视频 Key。你也可以前往「游戏视频」页签手动指定自定义 Key。
                    </span>
                  </div>
                ) : (
                  <div className="cp-videos-grid">
                    {(workspace?.videoSlots || []).map((slot) => (
                      <article
                        key={slot.videoKey}
                        className={`v2-card cp-video-card${slot.isCustomized ? ' is-custom' : ''}`}
                      >
                        <div className={`cp-video-thumb${slot.defaultPreserveAlpha ? ' is-alpha' : ''}`}>
                          {slot.isCustomized && slot.posterUrl ? (
                            <img src={slot.posterUrl} alt={slot.label} loading="lazy" />
                          ) : (
                            <div className="cp-video-placeholder">
                              <FilmIcon size={24} />
                              <span>
                                {slot.isCustomized ? '已替换为自定义 .usm' : '使用游戏原版视频'}
                              </span>
                            </div>
                          )}
                          {slot.isCustomized ? (
                            <span className="v2-badge blue">
                              {slot.hasAlpha ? '已替换 · 透明 .usm' : '已替换 .usm'}
                            </span>
                          ) : null}
                        </div>

                        <div className="cp-video-body">
                          <div className="cp-card-title">{slot.label}</div>
                          <div className="v2-muted" style={{ fontSize: 11.5, wordBreak: 'break-all' }}>
                            <code>Video:{slot.videoKey}</code> · 推荐 {slot.recommendedWidth}×{slot.recommendedHeight}
                          </div>
                          {slot.isCustomized ? (
                            <div className="v2-muted" style={{ fontSize: 11.5 }}>
                              {slot.customFromFile}
                              {slot.fileSizeBytes > 0 ? ` · ${fmtBytes(slot.fileSizeBytes)}` : ''}
                            </div>
                          ) : (
                            <div className="v2-muted" style={{ fontSize: 11.5 }}>
                              {slot.defaultPreserveAlpha
                                ? '支持直接导入技能演出生成器导出的透明 WebM / APNG，或一键前往生成器制作。'
                                : '支持导入 MP4 / WebM / GIF 或已有 .usm 文件。'}
                            </div>
                          )}

                          <div className="cp-card-actions" style={{ marginTop: 'auto', paddingTop: 6, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="v2-btn line"
                              onClick={() =>
                                post({
                                  type: 'cpPickCharacterVideo',
                                  packId,
                                  heroId: currentHero.heroId,
                                  skinItemId,
                                  videoKey: slot.videoKey,
                                  label: `${currentHero.heroName} · ${slot.label}`,
                                  recommendedWidth: slot.recommendedWidth,
                                  recommendedHeight: slot.recommendedHeight,
                                  defaultPreserveAlpha: slot.defaultPreserveAlpha,
                                })
                              }
                            >
                              <UploadIcon /> 导入视频 / 动图
                            </button>
                            {slot.defaultPreserveAlpha ? (
                              <button
                                type="button"
                                className="v2-btn primary"
                                onClick={() =>
                                  openCutin({
                                    packId,
                                    heroId: currentHero.heroId,
                                    skinItemId,
                                    heroName: currentHero.heroName,
                                    skinName: workspace?.skinName || '当前皮肤',
                                    videoKey: slot.videoKey,
                                    label: slot.label,
                                  })
                                }
                              >
                                <FilmIcon /> 技能演出制作
                              </button>
                            ) : null}
                            {slot.isCustomized && slot.customFromFile ? (
                              <button
                                type="button"
                                className="v2-btn ghost"
                                title="在资源管理器中显示"
                                aria-label="打开文件所在位置"
                                onClick={() =>
                                  post({ type: 'cpRevealPackFile', packId, relativePath: slot.customFromFile })
                                }
                              >
                                <FolderIcon />
                              </button>
                            ) : null}
                            {slot.isCustomized ? (
                              <button
                                type="button"
                                className="v2-btn ghost"
                                title="还原原版视频"
                                aria-label="还原技能视频"
                                onClick={() =>
                                  post({
                                    type: 'cpRemoveCharacterVideo',
                                    packId,
                                    heroId: currentHero.heroId,
                                    skinItemId,
                                    videoKey: slot.videoKey,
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
                )}
              </div>
            ) : subMode === 'textures' ? (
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
                        {slot.isCustomized && slot.customFromFile ? (
                          <button
                            type="button"
                            className="v2-btn ghost"
                            title="打开文件所在位置"
                            aria-label="打开贴图文件"
                            onClick={() =>
                              post({ type: 'cpRevealPackFile', packId, relativePath: slot.customFromFile })
                            }
                          >
                            <FolderIcon />
                          </button>
                        ) : null}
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
                              type: 'cpPackCharacterFramesFromFolder',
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
                          <FolderIcon /> 从文件夹导入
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
                            className="v2-btn line"
                            title="将当前动作图集拆分为逐帧 PNG 到文件夹，方便外部绘图软件修改"
                            onClick={() =>
                              post({
                                type: 'cpExportCharacterAnimFrames',
                                packId,
                                heroId: currentHero.heroId,
                                skinItemId,
                                actionName: activeAnim.actionName,
                              })
                            }
                          >
                            <DownloadIcon /> 导出散帧
                          </button>
                        ) : null}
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
                      onReplaceFrame={(frameIndex) =>
                        post({
                          type: 'cpReplaceCharacterAnimFrame',
                          packId,
                          heroId: currentHero.heroId,
                          skinItemId,
                          actionName: activeAnim.actionName,
                          frameIndex,
                        })
                      }
                      onInsertFrames={(insertIndex) =>
                        post({
                          type: 'cpInsertCharacterAnimFrames',
                          packId,
                          heroId: currentHero.heroId,
                          skinItemId,
                          actionName: activeAnim.actionName,
                          insertIndex,
                        })
                      }
                      onDeleteFrame={(frameIndex) =>
                        openConfirmDelete({
                          title: `删除「${activeAnim.actionName}」第 ${frameIndex + 1} 帧？`,
                          lines: [
                            '删除后会自动重新打包图集并保留其他帧的画面与锚点。',
                            '若需留底，可先点击「导出当前帧」备份。',
                          ],
                          okLabel: '删除该帧',
                          onConfirm: () =>
                            post({
                              type: 'cpDeleteCharacterAnimFrame',
                              packId,
                              heroId: currentHero.heroId,
                              skinItemId,
                              actionName: activeAnim.actionName,
                              frameIndex,
                            }),
                        })
                      }
                      onMoveFrame={(fromIndex, toIndex) =>
                        post({
                          type: 'cpMoveCharacterAnimFrame',
                          packId,
                          heroId: currentHero.heroId,
                          skinItemId,
                          actionName: activeAnim.actionName,
                          fromIndex,
                          toIndex,
                        })
                      }
                      onExportSingleFrame={(frameIndex) =>
                        post({
                          type: 'cpExportCharacterAnimSingleFrame',
                          packId,
                          heroId: currentHero.heroId,
                          skinItemId,
                          actionName: activeAnim.actionName,
                          frameIndex,
                        })
                      }
                    />

                    <div className="cp-anim-params">
                      <label className="cp-field">
                        <span>FPS</span>
                        <NumberInput
                          className="v2-input"
                          min={1}
                          max={120}
                          step={1}
                          integer
                          value={fps}
                          onValueChange={setFps}
                        />
                      </label>
                      <label className="cp-field">
                        <span>锚点 X</span>
                        <NumberInput
                          className="v2-input"
                          step={0.01}
                          value={pivotX}
                          onValueChange={setPivotX}
                        />
                      </label>
                      <label className="cp-field">
                        <span>锚点 Y</span>
                        <NumberInput
                          className="v2-input"
                          step={0.01}
                          value={pivotY}
                          onValueChange={setPivotY}
                        />
                      </label>
                      <label className="cp-field">
                        <span>PPU</span>
                        <NumberInput
                          className="v2-input"
                          min={1}
                          step={10}
                          value={ppu}
                          onValueChange={setPpu}
                        />
                      </label>
                      <label className="cp-field">
                        <span>缩放</span>
                        <NumberInput
                          className="v2-input"
                          min={0.1}
                          max={10}
                          step={0.05}
                          value={scale}
                          onValueChange={setScale}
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
            <GameSkinExportModal
              open={exportModalOpen}
              onClose={() => setExportModalOpen(false)}
              packId={packId}
              hero={currentHero}
              selectedSkinItemId={skinItemId}
              defaultCacheDir={workspace?.templateCacheDirectory || ''}
            />
          </>
        ) : null}
      </section>
    </div>
  );
}
