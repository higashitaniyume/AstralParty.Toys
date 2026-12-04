import { useCallback, useEffect, useRef, useState } from 'react';
import { isWebViewHost, post, subscribeHostMessage } from '@/bridge/host';
import { DownloadIcon, ExternalLinkIcon, FolderIcon, PlayIcon, RestoreIcon, StopIcon, UploadIcon } from '@/ui/icons';
import { SkinsFrameHead } from './skinsHelpers';
import {
  CUTIN_META,
  blobToBase64,
  chooseWebmConfig,
  closeDecodedImage,
  createOffscreenCanvas,
  decodeImageBlob,
  encodeTransparentApng,
  encodeTransparentWebm,
  extractAccentColor,
  getEffectSliceBlob,
  loadValidatedPortrait,
  refreshSlotCanvases,
  renderCutinFrame,
  screenDeltaToSlotDelta,
  type CutinTransform,
  type CutinWebmChoice,
  type WebmCodecPreference,
} from './cutinEngine';

const SOURCE_SITE_URL = 'https://asatorina.top/archives/skill-cut-in-generator';
const AUTHOR_GITHUB_URL = 'https://github.com/Aperfish';

type StageBackdrop = 'checker' | 'dark' | 'green';

const DEFAULT_TRANSFORM: CutinTransform = { scalePct: 100, x: 0, y: 0 };

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function SkinsCutinTab({ onManageGames }: { onManageGames: () => void }) {
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const slotCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const tintCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bundleRef = useRef<Blob | null>(null);
  const previewsRef = useRef<Array<(ImageBitmap | HTMLImageElement) | null>>([]);
  const artRef = useRef<(ImageBitmap | HTMLImageElement) | null>(null);
  const loadIdRef = useRef(0);
  const frameRef = useRef<number>(CUTIN_META.defaultPreviewFrame);
  const playingRef = useRef(false);
  const rafRef = useRef(0);
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
  } | null>(null);

  const [ready, setReady] = useState(false);
  const [stageError, setStageError] = useState('');
  const [busyMode, setBusyMode] = useState<'webm' | 'apng' | null>(null);
  const [playing, setPlaying] = useState(false);
  const [frame, setFrame] = useState<number>(CUTIN_META.defaultPreviewFrame);
  const [transform, setTransform] = useState<CutinTransform>(DEFAULT_TRANSFORM);
  const [echoColor, setEchoColor] = useState<string>(CUTIN_META.defaultEchoColor);
  const [backdrop, setBackdrop] = useState<StageBackdrop>('checker');
  const [showGuides, setShowGuides] = useState(false);
  const [codecPref, setCodecPref] = useState<WebmCodecPreference>('auto');
  const [webmChoice, setWebmChoice] = useState<CutinWebmChoice | null>(null);
  const [fileLabel, setFileLabel] = useState('正在加载特效素材与默认立绘…');
  const [artName, setArtName] = useState('默认测试立绘');
  const [isCustomArt, setIsCustomArt] = useState(false);
  const [artVersion, setArtVersion] = useState(0);
  const [dropHover, setDropHover] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [statusIsError, setStatusIsError] = useState(false);
  const [savedPath, setSavedPath] = useState('');
  const [downloadFallback, setDownloadFallback] = useState<{ url: string; fileName: string; summary: string } | null>(
    null,
  );

  const setStatus = useCallback((msg: string, isError = false) => {
    setStatusText(msg);
    setStatusIsError(isError);
  }, []);

  const clearDownloadFallback = useCallback(() => {
    setDownloadFallback((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return null;
    });
    setSavedPath('');
  }, []);

  const drawCurrentPreview = useCallback(
    (targetFrame: number, guides = showGuides) => {
      const canvas = previewCanvasRef.current;
      const slot = slotCanvasRef.current;
      const tint = tintCanvasRef.current;
      if (!canvas || !slot || !tint) return;
      const ctx = canvas.getContext('2d', { alpha: true });
      if (!ctx) return;
      renderCutinFrame(ctx, targetFrame, slot, tint, previewsRef.current[targetFrame] ?? null, {
        showGuides: guides,
      });
    },
    [showGuides],
  );

  const syncSlotAndRedraw = useCallback(
    (nextTransform: CutinTransform, nextColor: string, targetFrame = frameRef.current, guides = showGuides) => {
      const art = artRef.current;
      const slot = slotCanvasRef.current;
      const tint = tintCanvasRef.current;
      if (!art || !slot || !tint) return;
      const slotCtx = slot.getContext('2d');
      const tintCtx = tint.getContext('2d');
      if (!slotCtx || !tintCtx) return;
      refreshSlotCanvases(slotCtx, tintCtx, art, nextTransform, nextColor);
      drawCurrentPreview(targetFrame, guides);
    },
    [drawCurrentPreview, showGuides],
  );

  const stopPlayback = useCallback(() => {
    playingRef.current = false;
    setPlaying(false);
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
  }, []);

  // Load effects archive & default portrait once on mount
  useEffect(() => {
    let cancelled = false;
    const [slotW, slotH] = CUTIN_META.slot;
    slotCanvasRef.current = createOffscreenCanvas(slotW, slotH);
    tintCanvasRef.current = createOffscreenCanvas(slotW, slotH);

    (async () => {
      try {
        const [archiveRes, portraitRes] = await Promise.all([
          fetch(CUTIN_META.archiveUrl),
          fetch(CUTIN_META.portraitUrl),
        ]);
        if (!archiveRes.ok) throw new Error('内置技能特效包无法读取。');
        if (!portraitRes.ok) throw new Error('内置示例立绘无法读取。');

        const archiveBlob = await archiveRes.blob();
        if (archiveBlob.size !== CUTIN_META.archiveBytes) {
          throw new Error('特效素材包大小校验不一致。');
        }
        const portraitImg = await decodeImageBlob(await portraitRes.blob());
        const decodedPreviews = await Promise.all(
          CUTIN_META.effects.map((box) => {
            if (!box) return null;
            return decodeImageBlob(getEffectSliceBlob(archiveBlob, box), {
              resizeWidth: Math.ceil(box[2] / 2),
              resizeHeight: Math.ceil(box[3] / 2),
              resizeQuality: 'high',
            });
          }),
        );

        if (cancelled) {
          closeDecodedImage(portraitImg);
          decodedPreviews.forEach(closeDecodedImage);
          return;
        }

        bundleRef.current = archiveBlob;
        artRef.current = portraitImg;
        previewsRef.current = decodedPreviews;

        setFileLabel(`默认测试立绘 · ${portraitImg.width} × ${portraitImg.height}`);
        setReady(true);
        setStageError('');
        setStatus('素材已就绪。可拖入透明 PNG / WebP，或在画布上直接拖拽构图。');
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '技能动画素材加载失败。';
        setStageError(msg);
        setFileLabel('加载失败');
        setStatus(msg, true);
      }
    })();

    return () => {
      cancelled = true;
      stopPlayback();
      closeDecodedImage(artRef.current);
      artRef.current = null;
      previewsRef.current.forEach(closeDecodedImage);
      previewsRef.current = [];
      clearDownloadFallback();
    };
  }, [clearDownloadFallback, stopPlayback, setStatus]);

  // Probe WebCodecs support whenever codec preference changes
  useEffect(() => {
    let active = true;
    chooseWebmConfig(codecPref).then((choice) => {
      if (active) setWebmChoice(choice);
    });
    return () => {
      active = false;
    };
  }, [codecPref]);

  // Redraw when ready / artVersion / transform / echoColor / showGuides change
  useEffect(() => {
    if (!ready) return;
    syncSlotAndRedraw(transform, echoColor, frameRef.current, showGuides);
  }, [ready, artVersion, transform, echoColor, showGuides, syncSlotAndRedraw]);

  // Pause animation when window becomes hidden
  useEffect(() => {
    const onVis = () => {
      if (document.hidden) stopPlayback();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [stopPlayback]);

  // Listen for C# host save results
  useEffect(() => {
    return subscribeHostMessage((msg) => {
      if (msg.type !== 'cutinSaveResult') return;
      if (msg.payload.saved && msg.payload.path) {
        setSavedPath(msg.payload.path);
        setStatus(`已保存到：${msg.payload.path}`);
      } else if (msg.payload.canceled) {
        setStatus('已取消保存。');
      } else if (msg.payload.error && msg.payload.error !== 'browser_preview') {
        setStatus(msg.payload.error, true);
      }
    });
  }, [setStatus]);

  const seekFrame = useCallback(
    (nextFrame: number) => {
      const clamped = clamp(Math.round(nextFrame), 0, CUTIN_META.frameCount - 1);
      frameRef.current = clamped;
      setFrame(clamped);
      drawCurrentPreview(clamped);
    },
    [drawCurrentPreview],
  );

  const togglePlayback = useCallback(() => {
    if (!ready || busyMode) return;
    if (playingRef.current) {
      stopPlayback();
      return;
    }
    playingRef.current = true;
    setPlaying(true);
    const start = performance.now();
    const initial =
      frameRef.current === CUTIN_META.defaultPreviewFrame || frameRef.current === CUTIN_META.frameCount - 1
        ? 0
        : frameRef.current;

    const tick = () => {
      if (!playingRef.current) return;
      const next =
        (initial + Math.floor((Math.max(0, performance.now() - start) * CUTIN_META.fps) / 1000)) %
        CUTIN_META.frameCount;
      if (next !== frameRef.current) {
        frameRef.current = next;
        setFrame(next);
        drawCurrentPreview(next);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [ready, busyMode, stopPlayback, drawCurrentPreview]);

  const applyPortraitFile = useCallback(
    async (file: File | null | undefined) => {
      if (!file || !ready || busyMode) return;
      const id = ++loadIdRef.current;
      setStatus('正在读取立绘…');
      try {
        const loaded = await loadValidatedPortrait(file);
        if (id !== loadIdRef.current || busyMode) {
          closeDecodedImage(loaded.image);
          return;
        }
        closeDecodedImage(artRef.current);
        artRef.current = loaded.image;
        setArtName(loaded.safeName);
        setIsCustomArt(true);
        setFileLabel(`${file.name} · ${loaded.width} × ${loaded.height}`);
        const nextTransform = { ...DEFAULT_TRANSFORM };
        stopPlayback();
        clearDownloadFallback();
        setTransform(nextTransform);
        frameRef.current = CUTIN_META.defaultPreviewFrame;
        setFrame(CUTIN_META.defaultPreviewFrame);
        setArtVersion((v) => v + 1);
        syncSlotAndRedraw(nextTransform, echoColor, CUTIN_META.defaultPreviewFrame, showGuides);
        setStatus('立绘已替换，可拖拽调整构图、自动取色或直接导出。');
      } catch (err) {
        if (id !== loadIdRef.current) return;
        setStatus(err instanceof Error ? err.message : '无法读取该立绘文件。', true);
      }
    },
    [ready, busyMode, echoColor, showGuides, setStatus, stopPlayback, clearDownloadFallback, syncSlotAndRedraw],
  );

  const restoreDefaultPortrait = useCallback(async () => {
    if (!ready || busyMode) return;
    const id = ++loadIdRef.current;
    setStatus('正在恢复示例立绘…');
    try {
      const res = await fetch(CUTIN_META.portraitUrl);
      if (!res.ok) throw new Error('无法加载默认示例立绘。');
      const img = await decodeImageBlob(await res.blob());
      if (id !== loadIdRef.current || busyMode) {
        closeDecodedImage(img);
        return;
      }
      closeDecodedImage(artRef.current);
      artRef.current = img;
      setArtName('默认测试立绘');
      setIsCustomArt(false);
      setFileLabel(`默认测试立绘 · ${img.width} × ${img.height}`);
      const nextTransform = { ...DEFAULT_TRANSFORM };
      stopPlayback();
      clearDownloadFallback();
      setTransform(nextTransform);
      setEchoColor(CUTIN_META.defaultEchoColor);
      frameRef.current = CUTIN_META.defaultPreviewFrame;
      setFrame(CUTIN_META.defaultPreviewFrame);
      setArtVersion((v) => v + 1);
      syncSlotAndRedraw(nextTransform, CUTIN_META.defaultEchoColor, CUTIN_META.defaultPreviewFrame, showGuides);
      setStatus('已恢复默认示例立绘与配色。');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : '恢复失败。', true);
    }
  }, [ready, busyMode, showGuides, setStatus, stopPlayback, clearDownloadFallback, syncSlotAndRedraw]);

  const handleAutoColor = useCallback(() => {
    if (!artRef.current || !ready || busyMode) return;
    const picked = extractAccentColor(artRef.current);
    clearDownloadFallback();
    setEchoColor(picked);
    setStatus(`已从立绘提取强调色 ${picked.toUpperCase()} 作为剪影配色。`);
  }, [ready, busyMode, clearDownloadFallback, setStatus]);

  const renderExportFrame = useCallback(async (targetCtx: CanvasRenderingContext2D, frameIndex: number) => {
    const bundle = bundleRef.current;
    const slot = slotCanvasRef.current;
    const tint = tintCanvasRef.current;
    if (!bundle || !slot || !tint) throw new Error('特效素材尚未准备就绪。');
    const box = CUTIN_META.effects[frameIndex];
    const effect = box ? await decodeImageBlob(getEffectSliceBlob(bundle, box)) : null;
    try {
      renderCutinFrame(targetCtx, frameIndex, slot, tint, effect, { showGuides: false });
    } finally {
      closeDecodedImage(effect);
    }
  }, []);

  const handleExport = useCallback(
    async (format: 'webm' | 'apng') => {
      if (!ready || busyMode) return;
      if (format === 'webm' && !webmChoice) return;

      setBusyMode(format);
      ++loadIdRef.current;
      stopPlayback();
      clearDownloadFallback();

      try {
        const blob =
          format === 'webm'
            ? await encodeTransparentWebm(webmChoice!, renderExportFrame, (n) =>
                setStatus(`正在编码透明 WebM（${webmChoice!.codecLabel}） ${n + 1} / ${CUTIN_META.frameCount} 帧…`),
              )
            : await encodeTransparentApng(renderExportFrame, (n) =>
                setStatus(`正在封装透明 APNG ${n + 1} / ${CUTIN_META.frameCount} 帧…`),
              );

        const ext = format === 'webm' ? 'webm' : 'png';
        const outputName = `${artName}-技能动画.${ext}`;
        const sizeMb = (blob.size / 1_048_576).toFixed(1);

        if (isWebViewHost()) {
          setStatus(`已完成编码（${sizeMb} MB），请在弹窗中选择保存位置…`);
          const base64 = await blobToBase64(blob);
          post({
            type: 'cutinSaveFile',
            fileName: outputName,
            format,
            base64,
          });
        } else {
          const url = URL.createObjectURL(blob);
          const summary = `已生成 40 帧透明 ${format.toUpperCase()} · ${sizeMb} MB`;
          setDownloadFallback({ url, fileName: outputName, summary });
          setStatus(summary);
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = outputName;
          anchor.click();
        }
      } catch (err) {
        setStatus(err instanceof Error ? err.message : '导出失败，请重试。', true);
      } finally {
        setBusyMode(null);
      }
    },
    [ready, busyMode, webmChoice, stopPlayback, clearDownloadFallback, renderExportFrame, artName, setStatus],
  );

  // Canvas pointer drag + wheel zoom
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!ready || busyMode || e.button !== 0) return;
    stopPlayback();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: transform.x,
      startY: transform.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const { dx, dy } = screenDeltaToSlotDelta(
      e.clientX - drag.startClientX,
      e.clientY - drag.startClientY,
      rect.width,
      rect.height,
      frameRef.current,
    );
    clearDownloadFallback();
    setTransform((prev) => ({
      ...prev,
      x: clamp(Math.round(drag.startX + dx), -500, 500),
      y: clamp(Math.round(drag.startY + dy), -650, 650),
    }));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (!ready || busyMode) return;
    e.preventDefault();
    stopPlayback();
    clearDownloadFallback();
    const step = e.deltaY < 0 ? 5 : -5;
    setTransform((prev) => ({
      ...prev,
      scalePct: clamp(prev.scalePct + step, 40, 190),
    }));
  };

  const busy = busyMode !== null;

  return (
    <>
      <SkinsFrameHead
        showGamePicker={false}
        onManageGames={onManageGames}
        action={
          <div className="cutin-head-actions">
            {isCustomArt ? (
              <button
                type="button"
                className="v2-btn line"
                disabled={!ready || busy}
                onClick={restoreDefaultPortrait}
              >
                <RestoreIcon />
                恢复示例立绘
              </button>
            ) : null}
            <button
              type="button"
              className="v2-btn primary"
              disabled={!ready || busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <UploadIcon />
              选择立绘 PNG
            </button>
          </div>
        }
      />

      <div className="v2-card cutin-studio-card">
        <div className="v2-card-title">
          <div className="cutin-title-block">
            <span>技能切入动画生成器</span>
            <small className="cutin-subtitle">
              放入透明立绘即可本地合成漫画星板、金星波点与剪影入场动画，导出带透明通道的 WebM / APNG。
            </small>
          </div>
          <span className="cutin-spec-pill">1504 × 1080 · 30 fps · 40 帧</span>
        </div>

        <div className="cutin-layout">
          <div className="cutin-preview-col">
            <div className={`cutin-stage is-${backdrop}`}>
              <canvas
                ref={previewCanvasRef}
                width={752}
                height={540}
                className={`cutin-canvas${ready && !busy ? ' is-interactive' : ''}`}
                aria-label="透明底技能动画预览，支持拖拽移动与滚轮缩放"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onWheel={handleCanvasWheel}
                onDoubleClick={() => {
                  if (!ready || busy) return;
                  clearDownloadFallback();
                  setTransform(DEFAULT_TRANSFORM);
                }}
              />
              {!ready ? (
                <div className="cutin-stage-overlay">{stageError || '正在加载动画特效…'}</div>
              ) : null}
            </div>

            <div className="cutin-transport">
              <button
                type="button"
                className="v2-btn line"
                disabled={!ready || busy}
                aria-pressed={playing}
                onClick={togglePlayback}
              >
                {playing ? <StopIcon /> : <PlayIcon />}
                {playing ? '暂停' : '播放预览'}
              </button>
              <input
                type="range"
                className="cutin-range"
                min={0}
                max={CUTIN_META.frameCount - 1}
                value={frame}
                aria-label="动画帧位置"
                disabled={!ready || busy}
                onChange={(e) => {
                  stopPlayback();
                  seekFrame(Number(e.target.value));
                }}
              />
              <output className="cutin-frame-out">
                F{String(frame).padStart(2, '0')} / {CUTIN_META.frameCount - 1}
              </output>
            </div>

            <div className="cutin-stage-toolbar">
              <div className="cutin-backdrop-switch" role="group" aria-label="预览底色">
                <button
                  type="button"
                  className={`v2-btn ghost${backdrop === 'checker' ? ' is-on' : ''}`}
                  onClick={() => setBackdrop('checker')}
                >
                  棋盘格
                </button>
                <button
                  type="button"
                  className={`v2-btn ghost${backdrop === 'dark' ? ' is-on' : ''}`}
                  onClick={() => setBackdrop('dark')}
                >
                  深色底
                </button>
                <button
                  type="button"
                  className={`v2-btn ghost${backdrop === 'green' ? ' is-on' : ''}`}
                  onClick={() => setBackdrop('green')}
                >
                  绿幕
                </button>
              </div>
              <label className="cutin-guide-toggle">
                <input
                  type="checkbox"
                  checked={showGuides}
                  disabled={!ready}
                  onChange={(e) => setShowGuides(e.target.checked)}
                />
                <span>显示槽位参考框</span>
              </label>
            </div>
          </div>

          <div className="cutin-controls-col">
            <label
              className={`cutin-dropzone${dropHover ? ' is-hover' : ''}`}
              onDragEnter={(e) => {
                if (!ready || busy) return;
                e.preventDefault();
                setDropHover(true);
              }}
              onDragOver={(e) => {
                if (!ready || busy) return;
                e.preventDefault();
                setDropHover(true);
              }}
              onDragLeave={() => setDropHover(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDropHover(false);
                applyPortraitFile(e.dataTransfer?.files?.[0]);
              }}
            >
              <span className="cutin-drop-title">拖入或点击选择透明立绘</span>
              <small>支持 PNG / WebP（3200 万像素、48 MB 以内）</small>
              <span className="cutin-file-meta">{fileLabel}</span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/webp,.png,.webp"
                disabled={!ready || busy}
                onChange={(e) => {
                  const picked = e.target.files?.[0];
                  e.target.value = '';
                  applyPortraitFile(picked);
                }}
              />
            </label>

            <div className="cutin-panel-box">
              <div className="cutin-panel-head">
                <span>构图微调（可直接拖拽预览图 / 滚轮缩放）</span>
                <button
                  type="button"
                  className="v2-btn ghost"
                  disabled={!ready || busy}
                  onClick={() => {
                    clearDownloadFallback();
                    setTransform(DEFAULT_TRANSFORM);
                  }}
                >
                  重置
                </button>
              </div>

              <label className="cutin-slider-field">
                <span>缩放</span>
                <output>{transform.scalePct}%</output>
                <input
                  type="range"
                  className="cutin-range"
                  min={40}
                  max={190}
                  step={1}
                  value={transform.scalePct}
                  disabled={!ready || busy}
                  onChange={(e) => {
                    clearDownloadFallback();
                    setTransform((prev) => ({ ...prev, scalePct: Number(e.target.value) }));
                  }}
                />
              </label>

              <label className="cutin-slider-field">
                <span>横向偏移</span>
                <output>{transform.x} px</output>
                <input
                  type="range"
                  className="cutin-range"
                  min={-500}
                  max={500}
                  step={1}
                  value={transform.x}
                  disabled={!ready || busy}
                  onChange={(e) => {
                    clearDownloadFallback();
                    setTransform((prev) => ({ ...prev, x: Number(e.target.value) }));
                  }}
                />
              </label>

              <label className="cutin-slider-field">
                <span>纵向偏移</span>
                <output>{transform.y} px</output>
                <input
                  type="range"
                  className="cutin-range"
                  min={-650}
                  max={650}
                  step={1}
                  value={transform.y}
                  disabled={!ready || busy}
                  onChange={(e) => {
                    clearDownloadFallback();
                    setTransform((prev) => ({ ...prev, y: Number(e.target.value) }));
                  }}
                />
              </label>
            </div>

            <div className="cutin-panel-box">
              <div className="cutin-panel-head">
                <span>剪影配色</span>
                <div className="cutin-color-actions">
                  <button
                    type="button"
                    className="v2-btn ghost"
                    disabled={!ready || busy}
                    onClick={handleAutoColor}
                  >
                    自动取色
                  </button>
                  <button
                    type="button"
                    className="v2-btn ghost"
                    disabled={!ready || busy || echoColor === CUTIN_META.defaultEchoColor}
                    onClick={() => {
                      clearDownloadFallback();
                      setEchoColor(CUTIN_META.defaultEchoColor);
                    }}
                  >
                    默认红
                  </button>
                </div>
              </div>
              <div className="cutin-color-row">
                <input
                  type="color"
                  className="cutin-color-picker"
                  value={echoColor}
                  disabled={!ready || busy}
                  aria-label="选择剪影颜色"
                  onChange={(e) => {
                    clearDownloadFallback();
                    setEchoColor(e.target.value);
                  }}
                />
                <code className="cutin-color-code">{echoColor.toUpperCase()}</code>
                <span className="v2-muted">影响入场与退场同步剪影</span>
              </div>
            </div>

            <div className="cutin-panel-box">
              <div className="cutin-panel-head">
                <span>WebM 编码与导出</span>
                <select
                  className="cutin-codec-select"
                  value={codecPref}
                  disabled={!ready || busy}
                  aria-label="WebM 编码格式"
                  onChange={(e) => setCodecPref(e.target.value as WebmCodecPreference)}
                >
                  <option value="auto">自动（优先 VP9）</option>
                  <option value="vp8">VP8（Unity 兼容）</option>
                  <option value="vp9">VP9（高精度 Alpha）</option>
                </select>
              </div>

              <div className="cutin-export-actions">
                <button
                  type="button"
                  className="v2-btn primary"
                  disabled={!ready || busy || !webmChoice}
                  onClick={() => handleExport('webm')}
                >
                  <DownloadIcon />
                  {busyMode === 'webm' ? '正在导出 WebM…' : '导出透明 WebM'}
                </button>
                <button
                  type="button"
                  className="v2-btn line"
                  disabled={!ready || busy}
                  onClick={() => handleExport('apng')}
                >
                  <DownloadIcon />
                  {busyMode === 'apng' ? '正在导出 APNG…' : '导出透明 APNG'}
                </button>
              </div>

              {ready && !webmChoice ? (
                <p className="cutin-status is-error">
                  当前内核不支持所选 WebM 编码器，可切换编码格式或导出透明 APNG。
                </p>
              ) : null}

              {statusText ? (
                <p className={`cutin-status${statusIsError ? ' is-error' : ''}`} role="status">
                  {statusText}
                </p>
              ) : null}

              {savedPath ? (
                <div className="cutin-saved-bar">
                  <button
                    type="button"
                    className="v2-btn line"
                    onClick={() => post({ type: 'cutinRevealFile', path: savedPath })}
                  >
                    <FolderIcon />
                    在资源管理器中显示
                  </button>
                </div>
              ) : null}

              {downloadFallback ? (
                <div className="cutin-saved-bar">
                  <a
                    className="v2-btn line"
                    href={downloadFallback.url}
                    download={downloadFallback.fileName}
                  >
                    <DownloadIcon />
                    重新下载 {downloadFallback.fileName}
                  </a>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      <div className="v2-card cutin-source-card">
        <div className="v2-card-title">
          <span>来源与鸣谢</span>
          <span className="v2-muted">原动画模板、特效序列与前端合成方案</span>
        </div>
        <div className="cutin-source-list">
          <div className="v2-row cutin-source-row">
            <div className="cutin-source-info">
              <span className="n">原网页工具 · 星趴技能动画生成器（鱼露岛）</span>
              <span className="d">{SOURCE_SITE_URL}</span>
            </div>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => post({ type: 'openBrowser', url: SOURCE_SITE_URL })}
            >
              <ExternalLinkIcon />
              访问原网页
            </button>
          </div>

          <div className="v2-row cutin-source-row">
            <div className="cutin-source-author">
              <img src="images/credits/aperfish.webp" alt="Aperfish" className="cutin-source-avatar" />
              <div className="cutin-source-info">
                <span className="n">原作者 GitHub · 囚魚玖（@Aperfish）</span>
                <span className="d">{AUTHOR_GITHUB_URL}</span>
              </div>
            </div>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => post({ type: 'openBrowser', url: AUTHOR_GITHUB_URL })}
            >
              <ExternalLinkIcon />
              打开 GitHub
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
