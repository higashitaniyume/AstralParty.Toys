import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  isWebViewHost,
  post,
  subscribeHostMessage,
  supportsSharedBufferTransfer,
} from '@/bridge/host';
import { ProgressBar } from '@/ui/ProgressBar';
import { DownloadIcon, ExternalLinkIcon, FilmIcon, FolderIcon, PlayIcon, RestoreIcon, StopIcon, UploadIcon } from '@/ui/icons';
import { SkinsFrameHead } from './skinsHelpers';
import { useSkinsStore } from './skinsStore';
import {
  CUTIN_META,
  blobToBase64,
  chooseWebmConfig,
  closeDecodedImage,
  createOffscreenCanvas,
  decodeImageBlob,
  encodeTransparentApng,
  extractAccentColor,
  getEffectSliceBlob,
  loadValidatedPortrait,
  refreshSlotCanvases,
  renderCutinFrame,
  screenDeltaToSlotDelta,
  type Cutin2DContext,
  type CutinTransform,
  type CutinWebmChoice,
  type WebmCodecPreference,
} from './cutinEngine';
import {
  applyCutinViaRawRgbaPipe,
  exportCutinBlob,
  saveCutinBlobViaSharedBuffer,
} from './cutinWorkerClient';
import styles from './SkinsCutin.module.css';
import sharedStyles from './SkinsLayout.module.css';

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
  const mediaController = useRef<AbortController | null>(null);
  const encodingRef = useRef(false);
  const downloadUrlRef = useRef('');
  const frameRef = useRef<number>(CUTIN_META.defaultPreviewFrame);
  const playingRef = useRef(false);
  const rafRef = useRef(0);
  const dragRafRef = useRef(0);
  const pendingDragTransformRef = useRef<CutinTransform | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    scalePct: number;
  } | null>(null);

  const [ready, setReady] = useState(false);
  const [stageError, setStageError] = useState('');
  const [busyMode, setBusyMode] = useState<'webm' | 'apng' | 'apply_usm' | null>(null);
  const [applyQuality, setApplyQuality] = useState<'compact' | 'standard' | 'high'>('standard');
  const [applyProgress, setApplyProgress] = useState<{ percent: number; message: string } | null>(null);
  const [applyDoneInfo, setApplyDoneInfo] = useState<{ packId: string; heroId: number; skinItemId: number; videoKey: string } | null>(null);

  const cutinTarget = useSkinsStore((s) => s.cutinTarget);
  const clearCutinTarget = useSkinsStore((s) => s.clearCutinTarget);
  const cpLoaded = useSkinsStore((s) => s.cpLoaded);
  const cpPacks = useSkinsStore((s) => s.cpPacks);
  const cpHeroes = useSkinsStore((s) => s.cpHeroes);
  const cpHeroesLoadedForPack = useSkinsStore((s) => s.cpHeroesLoadedForPack);
  const openCpPack = useSkinsStore((s) => s.openCpPack);
  const setCpCharacterTarget = useSkinsStore((s) => s.setCpCharacterTarget);
  const setSkinsTab = useSkinsStore((s) => s.setTab);

  const [selPackId, setSelPackId] = useState(cutinTarget?.packId || '');
  const [selHeroId, setSelHeroId] = useState(cutinTarget?.heroId || 0);
  const [selSkinId, setSelSkinId] = useState(cutinTarget?.skinItemId || 0);
  const [selVideoKey, setSelVideoKey] = useState(cutinTarget?.videoKey || '');

  useEffect(() => {
    if (!cpLoaded) post({ type: 'cpGetOverview' });
  }, [cpLoaded]);

  useEffect(() => {
    if (cutinTarget) {
      setSelPackId(cutinTarget.packId);
      setSelHeroId(cutinTarget.heroId);
      setSelSkinId(cutinTarget.skinItemId);
      setSelVideoKey(cutinTarget.videoKey);
    } else if (!selPackId && cpPacks.length > 0) {
      setSelPackId(cpPacks[0]!.id);
    }
  }, [cutinTarget, cpPacks, selPackId]);

  useEffect(() => {
    if (selPackId && cpHeroesLoadedForPack !== selPackId) {
      post({ type: 'cpGetHeroes', packId: selPackId });
    }
  }, [selPackId, cpHeroesLoadedForPack]);

  const selectedHeroObj = useMemo(
    () => cpHeroes.find((h) => h.heroId === selHeroId) || cpHeroes[0] || null,
    [cpHeroes, selHeroId],
  );

  const availableSkillSkins = useMemo(() => {
    if (!selectedHeroObj) return [];
    return selectedHeroObj.skins.filter((s) => s.skinItemId > 0 && (s.skillVideoKey || s.sfwSkillVideoKey));
  }, [selectedHeroObj]);

  useEffect(() => {
    if (cutinTarget) return;
    if (!selectedHeroObj) return;
    if (selHeroId !== selectedHeroObj.heroId) {
      setSelHeroId(selectedHeroObj.heroId);
    }
    const curSkin = availableSkillSkins.find((s) => s.skinItemId === selSkinId) || availableSkillSkins[0];
    if (curSkin) {
      if (selSkinId !== curSkin.skinItemId) setSelSkinId(curSkin.skinItemId);
      const nextKey = curSkin.skillVideoKey || curSkin.sfwSkillVideoKey || '';
      if (nextKey && (!selVideoKey || (selVideoKey !== curSkin.skillVideoKey && selVideoKey !== curSkin.sfwSkillVideoKey))) {
        setSelVideoKey(nextKey);
      }
    }
  }, [cutinTarget, selectedHeroObj, availableSkillSkins, selHeroId, selSkinId, selVideoKey]);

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

  useEffect(() => {
    return subscribeHostMessage((msg) => {
      if (msg.type === 'cutinApplyProgress') {
        const p = (msg.payload || {}) as { percent?: number; message?: string };
        setApplyProgress({
          percent: typeof p.percent === 'number' ? p.percent : 0,
          message: String(p.message || '正在封装透明 .usm…'),
        });
      } else if (msg.type === 'cutinApplyResult') {
        const p = (msg.payload || {}) as {
          ok?: boolean;
          error?: string;
          packId?: string;
          heroId?: number;
          skinItemId?: number;
          videoKey?: string;
          frameCount?: number;
          fileSizeBytes?: number;
        };
        setBusyMode(null);
        setApplyProgress(null);
        if (p.ok && p.videoKey) {
          const mb = p.fileSizeBytes ? ` · ${(p.fileSizeBytes / 1_048_576).toFixed(1)} MB` : '';
          setStatus(`已成功应用到技能视频 Video:${p.videoKey}（${p.frameCount || 40} 帧，带透明通道${mb}）`);
          setApplyDoneInfo({
            packId: String(p.packId || selPackId),
            heroId: Number(p.heroId || selHeroId),
            skinItemId: Number(p.skinItemId || selSkinId),
            videoKey: String(p.videoKey),
          });
        } else {
          setStatus(String(p.error || '应用到角色技能视频失败。'), true);
        }
      }
    });
  }, [selPackId, selHeroId, selSkinId, setStatus]);

  const revokeDownload = useCallback(() => {
    if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current);
    downloadUrlRef.current = '';
  }, []);

  const clearDownloadFallback = useCallback(() => {
    revokeDownload();
    setDownloadFallback(null);
    setSavedPath('');
  }, [revokeDownload]);

  const releaseRenderInputs = useCallback(() => {
    // 已开始的导出仍需使用合成画布，等编码完成再释放，不中断保存和应用操作。
    if (mediaController.current || encodingRef.current) return;
    for (const canvas of [slotCanvasRef.current, tintCanvasRef.current]) {
      if (canvas) canvas.width = canvas.height = 1;
    }
    slotCanvasRef.current = tintCanvasRef.current = null;
    bundleRef.current = null;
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
    const controller = new AbortController();
    const { signal } = controller;
    mediaController.current = controller;
    // Promise.all 中任一帧失败时，既要关闭已完成的位图，也要回收稍后才完成的解码。
    const pending = new Set<ImageBitmap | HTMLImageElement>();
    const decode = async (blob: Blob, options?: ImageBitmapOptions) => {
      const image = await decodeImageBlob(blob, options);
      if (signal.aborted) closeDecodedImage(image);
      else pending.add(image);
      return image;
    };
    const cancelLoad = () => {
      controller.abort();
      pending.forEach(closeDecodedImage);
      pending.clear();
    };
    const [slotW, slotH] = CUTIN_META.slot;
    slotCanvasRef.current = createOffscreenCanvas(slotW, slotH);
    tintCanvasRef.current = createOffscreenCanvas(slotW, slotH);

    (async () => {
      try {
        const [archiveRes, portraitRes] = await Promise.all([
          fetch(CUTIN_META.archiveUrl, { signal }),
          fetch(CUTIN_META.portraitUrl, { signal }),
        ]);
        if (!archiveRes.ok) throw new Error('内置技能特效包无法读取。');
        if (!portraitRes.ok) throw new Error('内置示例立绘无法读取。');

        const archiveBlob = await archiveRes.blob();
        if (archiveBlob.size !== CUTIN_META.archiveBytes) {
          throw new Error('特效素材包大小校验不一致。');
        }
        if (signal.aborted) return;
        const portraitImg = await decode(await portraitRes.blob());
        if (signal.aborted) return;
        const decodedPreviews = await Promise.all(
          CUTIN_META.effects.map((box) => {
            if (!box) return null;
            return decode(getEffectSliceBlob(archiveBlob, box), {
              resizeWidth: Math.ceil(box[2] / 2),
              resizeHeight: Math.ceil(box[3] / 2),
              resizeQuality: 'high',
            });
          }),
        );

        if (signal.aborted) return;
        pending.clear();
        bundleRef.current = archiveBlob;
        artRef.current = portraitImg;
        previewsRef.current = decodedPreviews;

        setFileLabel(`默认测试立绘 · ${portraitImg.width} × ${portraitImg.height}`);
        setReady(true);
        setStageError('');
        setStatus('素材已就绪。可拖入透明 PNG / WebP，或在画布上直接拖拽构图。');
      } catch (err) {
        if (signal.aborted) return;
        cancelLoad();
        mediaController.current = null;
        releaseRenderInputs();
        const msg = err instanceof Error ? err.message : '技能动画素材加载失败。';
        setStageError(msg);
        setFileLabel('加载失败');
        setStatus(msg, true);
      }
    })();

    return () => {
      ++loadIdRef.current;
      cancelLoad();
      mediaController.current = null;
      stopPlayback();
      if (dragRafRef.current) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = 0;
      }
      pendingDragTransformRef.current = null;
      closeDecodedImage(artRef.current);
      artRef.current = null;
      previewsRef.current.forEach(closeDecodedImage);
      previewsRef.current = [];
      revokeDownload();
      releaseRenderInputs();
    };
  }, [revokeDownload, releaseRenderInputs, stopPlayback, setStatus]);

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
        setStatus('立绘已替换，可拖拽调整构图、自动取色或直接导出。');
      } catch (err) {
        if (id !== loadIdRef.current) return;
        setStatus(err instanceof Error ? err.message : '无法读取该立绘文件。', true);
      }
    },
    [ready, busyMode, setStatus, stopPlayback, clearDownloadFallback],
  );

  const restoreDefaultPortrait = useCallback(async () => {
    if (!ready || busyMode) return;
    const id = ++loadIdRef.current;
    setStatus('正在恢复示例立绘…');
    try {
      const res = await fetch(CUTIN_META.portraitUrl, { signal: mediaController.current?.signal });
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
      setStatus('已恢复默认示例立绘与配色。');
    } catch (err) {
      if (id === loadIdRef.current) setStatus(err instanceof Error ? err.message : '恢复失败。', true);
    }
  }, [ready, busyMode, setStatus, stopPlayback, clearDownloadFallback]);

  const handleAutoColor = useCallback(() => {
    if (!artRef.current || !ready || busyMode) return;
    const picked = extractAccentColor(artRef.current);
    clearDownloadFallback();
    setEchoColor(picked);
    setStatus(`已从立绘提取强调色 ${picked.toUpperCase()} 作为剪影配色。`);
  }, [ready, busyMode, clearDownloadFallback, setStatus]);

  const renderExportFrame = useCallback(async (targetCtx: Cutin2DContext, frameIndex: number) => {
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
      const archiveBlob = bundleRef.current;
      const art = artRef.current;
      if (!archiveBlob || !art) return;

      setBusyMode(format);
      encodingRef.current = true;
      ++loadIdRef.current;
      stopPlayback();
      clearDownloadFallback();

      try {
        const blob = await exportCutinBlob({
          format,
          archiveBlob,
          art,
          transform,
          echoColor,
          webmChoice,
          renderMainThreadFrame: renderExportFrame,
          onProgress: (n) =>
            setStatus(
              format === 'webm'
                ? `正在编码透明 WebM（${webmChoice!.codecLabel}） ${n + 1} / ${CUTIN_META.frameCount} 帧…`
                : `正在封装透明 APNG ${n + 1} / ${CUTIN_META.frameCount} 帧…`,
            ),
        });

        const ext = format === 'webm' ? 'webm' : 'png';
        const outputName = `${artName}-技能动画.${ext}`;
        const sizeMb = (blob.size / 1_048_576).toFixed(1);

        if (isWebViewHost()) {
          setStatus(`已完成编码（${sizeMb} MB），请在弹窗中选择保存位置…`);
          if (supportsSharedBufferTransfer()) {
            await saveCutinBlobViaSharedBuffer(blob, outputName, format);
          } else {
            const base64 = await blobToBase64(blob);
            post({
              type: 'cutinSaveFile',
              fileName: outputName,
              format,
              base64,
            });
          }
        } else {
          const url = URL.createObjectURL(blob);
          const summary = `已生成 40 帧透明 ${format.toUpperCase()} · ${sizeMb} MB`;
          if (mediaController.current) {
            downloadUrlRef.current = url;
            setDownloadFallback({ url, fileName: outputName, summary });
          } else {
            window.setTimeout(() => URL.revokeObjectURL(url), 10000);
          }
          setStatus(summary);
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = outputName;
          anchor.click();
        }
      } catch (err) {
        setStatus(err instanceof Error ? err.message : '导出失败，请重试。', true);
      } finally {
        encodingRef.current = false;
        releaseRenderInputs();
        setBusyMode(null);
      }
    },
    [
      ready,
      busyMode,
      webmChoice,
      transform,
      echoColor,
      stopPlayback,
      clearDownloadFallback,
      renderExportFrame,
      artName,
      setStatus,
      releaseRenderInputs,
    ],
  );

  const handleApplyToCharacterVideo = useCallback(async () => {
    if (!ready || busyMode) return;
    if (!selPackId || !selVideoKey) {
      setStatus('请先选择一个内容包以及包含技能视频的角色皮肤。', true);
      return;
    }
    const archiveBlob = bundleRef.current;
    const art = artRef.current;
    if (!archiveBlob || !art) return;

    setBusyMode('apply_usm');
    encodingRef.current = true;
    setApplyDoneInfo(null);
    setApplyProgress({ percent: 5, message: '正在准备无损透明帧管线…' });
    ++loadIdRef.current;
    stopPlayback();
    clearDownloadFallback();

    try {
      if (supportsSharedBufferTransfer()) {
        await applyCutinViaRawRgbaPipe({
          packId: selPackId,
          heroId: selHeroId,
          skinItemId: selSkinId,
          videoKey: selVideoKey,
          quality: applyQuality,
          archiveBlob,
          art,
          transform,
          echoColor,
          renderMainThreadFrame: renderExportFrame,
          onFrameSent: (frameIndex, total) => {
            const pct = Math.min(68, 6 + Math.round(((frameIndex + 1) / Math.max(1, total)) * 62));
            setApplyProgress({
              percent: pct,
              message: `正在零拷贝流式编码透明帧 ${frameIndex + 1} / ${total}…`,
            });
          },
        });
      } else {
        const blob = await encodeTransparentApng(renderExportFrame, (n) => {
          const pct = Math.min(45, 5 + Math.round(((n + 1) / CUTIN_META.frameCount) * 40));
          setApplyProgress({
            percent: pct,
            message: `正在渲染无损透明帧 ${n + 1} / ${CUTIN_META.frameCount}…`,
          });
        });

        setApplyProgress({ percent: 50, message: '正在交给 FFmpeg 编码双流透明 .usm…' });
        const base64 = await blobToBase64(blob);
        post({
          type: 'cutinApplyToCharacterVideo',
          packId: selPackId,
          heroId: selHeroId,
          skinItemId: selSkinId,
          videoKey: selVideoKey,
          format: 'apng',
          quality: applyQuality,
          base64,
        });
      }
    } catch (err) {
      setBusyMode(null);
      setApplyProgress(null);
      setStatus(err instanceof Error ? err.message : '生成透明动画失败。', true);
    } finally {
      encodingRef.current = false;
      releaseRenderInputs();
    }
  }, [
    ready,
    busyMode,
    selPackId,
    selVideoKey,
    selHeroId,
    selSkinId,
    applyQuality,
    transform,
    echoColor,
    stopPlayback,
    clearDownloadFallback,
    renderExportFrame,
    setStatus,
    releaseRenderInputs,
  ]);

  // Canvas pointer drag (rAF-coalesced) + wheel zoom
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
      scalePct: transform.scalePct,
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
    pendingDragTransformRef.current = {
      scalePct: drag.scalePct,
      x: clamp(Math.round(drag.startX + dx), -500, 500),
      y: clamp(Math.round(drag.startY + dy), -650, 650),
    };
    if (!dragRafRef.current) {
      dragRafRef.current = requestAnimationFrame(() => {
        dragRafRef.current = 0;
        const next = pendingDragTransformRef.current;
        if (!next) return;
        pendingDragTransformRef.current = null;
        setTransform(next);
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
      if (dragRafRef.current) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = 0;
      }
      if (pendingDragTransformRef.current) {
        const finalTransform = pendingDragTransformRef.current;
        pendingDragTransformRef.current = null;
        setTransform(finalTransform);
      }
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
          <div className={styles.cutinHeadActions}>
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

      <div className={`v2-card ${styles.cutinStudioCard}`}>
        <div className="v2-card-title">
          <div className={styles.cutinTitleBlock}>
            <span>技能切入动画生成器</span>
            <small className={styles.cutinSubtitle}>
              放入透明立绘即可本地合成漫画星板、金星波点与剪影入场动画，导出带透明通道的 WebM / APNG。
            </small>
          </div>
          <span className={styles.cutinSpecPill}>1504 × 1080 · 30 fps · 40 帧</span>
        </div>

        <div className={styles.cutinLayout}>
          <div className={styles.cutinPreviewCol}>
            <div className={`${styles.cutinStage} ${backdrop === 'dark' ? styles.isDark : backdrop === 'green' ? styles.isGreen : styles.isChecker}`}>
              <canvas
                ref={previewCanvasRef}
                width={752}
                height={540}
                className={`${styles.cutinCanvas}${ready && !busy ? ` ${styles.isInteractive}` : ''}`}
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
                <div className={styles.cutinStageOverlay}>{stageError || '正在加载动画特效…'}</div>
              ) : null}
            </div>

            <div className={styles.cutinTransport}>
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
                className={styles.cutinRange}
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
              <output className={styles.cutinFrameOut}>
                F{String(frame).padStart(2, '0')} / {CUTIN_META.frameCount - 1}
              </output>
            </div>

            <div className={styles.cutinStageToolbar}>
              <div className={sharedStyles.cutinBackdropSwitch} role="group" aria-label="预览底色">
                <button
                  type="button"
                  className={`v2-btn ghost${backdrop === 'checker' ? ` ${sharedStyles.isOn}` : ''}`}
                  onClick={() => setBackdrop('checker')}
                >
                  棋盘格
                </button>
                <button
                  type="button"
                  className={`v2-btn ghost${backdrop === 'dark' ? ` ${sharedStyles.isOn}` : ''}`}
                  onClick={() => setBackdrop('dark')}
                >
                  深色底
                </button>
                <button
                  type="button"
                  className={`v2-btn ghost${backdrop === 'green' ? ` ${sharedStyles.isOn}` : ''}`}
                  onClick={() => setBackdrop('green')}
                >
                  绿幕
                </button>
              </div>
              <label className={styles.cutinGuideToggle}>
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

          <div className={styles.cutinControlsCol}>
            <label
              className={`${styles.cutinDropzone}${dropHover ? ` ${styles.isHover}` : ''}`}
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
              <span className={styles.cutinDropTitle}>拖入或点击选择透明立绘</span>
              <small>支持 PNG / WebP（3200 万像素、48 MB 以内）</small>
              <span className={styles.cutinFileMeta}>{fileLabel}</span>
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

            <div className={styles.cutinPanelBox}>
              <div className={styles.cutinPanelHead}>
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

              <label className={styles.cutinSliderField}>
                <span>缩放</span>
                <output>{transform.scalePct}%</output>
                <input
                  type="range"
                  className={styles.cutinRange}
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

              <label className={styles.cutinSliderField}>
                <span>横向偏移</span>
                <output>{transform.x} px</output>
                <input
                  type="range"
                  className={styles.cutinRange}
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

              <label className={styles.cutinSliderField}>
                <span>纵向偏移</span>
                <output>{transform.y} px</output>
                <input
                  type="range"
                  className={styles.cutinRange}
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

            <div className={styles.cutinPanelBox}>
              <div className={styles.cutinPanelHead}>
                <span>剪影配色</span>
                <div className={styles.cutinColorActions}>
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
              <div className={styles.cutinColorRow}>
                <input
                  type="color"
                  className={styles.cutinColorPicker}
                  value={echoColor}
                  disabled={!ready || busy}
                  aria-label="选择剪影颜色"
                  onChange={(e) => {
                    clearDownloadFallback();
                    setEchoColor(e.target.value);
                  }}
                />
                <code className={styles.cutinColorCode}>{echoColor.toUpperCase()}</code>
                <span className="v2-muted">影响入场与退场同步剪影</span>
              </div>
            </div>

            <div className={styles.cutinPanelBox}>
              <div className={styles.cutinPanelHead}>
                <span>WebM 编码与导出</span>
                <select
                  className={styles.cutinCodecSelect}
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

              <div className={styles.cutinExportActions}>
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
                <p className={`${styles.cutinStatus} is-error`}>
                  当前内核不支持所选 WebM 编码器，可切换编码格式或导出透明 APNG。
                </p>
              ) : null}

              {statusText ? (
                <p className={`${styles.cutinStatus}${statusIsError ? ' is-error' : ''}`} role="status">
                  {statusText}
                </p>
              ) : null}

              {savedPath ? (
                <div className={styles.cutinSavedBar}>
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
                <div className={styles.cutinSavedBar}>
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

            <div className={styles.cutinPanelBox}>
              <div className={styles.cutinPanelHead}>
                <span>直接应用到角色技能视频 (.usm)</span>
                {cutinTarget ? (
                  <button
                    type="button"
                    className="v2-btn ghost"
                    disabled={busy}
                    onClick={clearCutinTarget}
                  >
                    切换目标
                  </button>
                ) : null}
              </div>

              {cutinTarget ? (
                <div className={styles.cutinTargetPill}>
                  <div>
                    <strong>
                      {cutinTarget.heroName} · {cutinTarget.skinName}
                    </strong>
                    <div className="v2-muted" style={{ fontSize: 11.5 }}>
                      <code>Video:{cutinTarget.videoKey}</code>（带透明通道 @SFV+@ALP）
                    </div>
                  </div>
                </div>
              ) : cpPacks.length === 0 ? (
                <p className="v2-muted" style={{ margin: 0, fontSize: 12 }}>
                  当前尚未创建 Content Patcher 内容包。请先前往「资源工坊」新建内容包，或先导出透明 WebM / APNG 备用。
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <label className={sharedStyles.cpField}>
                    <span>目标内容包</span>
                    <select
                      className="v2-select"
                      disabled={busy}
                      value={selPackId}
                      onChange={(e) => setSelPackId(e.target.value)}
                    >
                      {cpPacks.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.id})
                        </option>
                      ))}
                    </select>
                  </label>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <label className={sharedStyles.cpField}>
                      <span>角色</span>
                      <select
                        className="v2-select"
                        disabled={busy || cpHeroes.length === 0}
                        value={selectedHeroObj?.heroId || 0}
                        onChange={(e) => {
                          setSelHeroId(Number(e.target.value));
                          setSelSkinId(0);
                          setSelVideoKey('');
                        }}
                      >
                        {cpHeroes.map((h) => (
                          <option key={h.heroId} value={h.heroId}>
                            {h.heroName}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className={sharedStyles.cpField}>
                      <span>皮肤技能视频</span>
                      <select
                        className="v2-select"
                        disabled={busy || availableSkillSkins.length === 0}
                        value={selSkinId}
                        onChange={(e) => {
                          const id = Number(e.target.value);
                          setSelSkinId(id);
                          const sk = availableSkillSkins.find((s) => s.skinItemId === id);
                          setSelVideoKey(sk?.skillVideoKey || sk?.sfwSkillVideoKey || '');
                        }}
                      >
                        {availableSkillSkins.map((s) => (
                          <option key={s.skinItemId} value={s.skinItemId}>
                            {s.skinName} ({s.skillVideoKey || s.sfwSkillVideoKey})
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                <select
                  className="v2-select"
                  style={{ height: 34, fontSize: 12.5, minWidth: 112 }}
                  disabled={busy}
                  aria-label="USM 画质"
                  value={applyQuality}
                  onChange={(e) => setApplyQuality(e.target.value as 'compact' | 'standard' | 'high')}
                >
                  <option value="standard">标准画质</option>
                  <option value="high">高清画质</option>
                  <option value="compact">紧凑体积</option>
                </select>
                <button
                  type="button"
                  className="v2-btn primary"
                  style={{ flex: 1 }}
                  disabled={!ready || busy || !selPackId || !selVideoKey}
                  onClick={handleApplyToCharacterVideo}
                >
                  <FilmIcon />
                  {busyMode === 'apply_usm' ? '正在封装透明 .usm…' : '一键应用到角色技能视频 (.usm)'}
                </button>
              </div>

              {applyProgress ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }} role="status" aria-live="polite">
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span>{applyProgress.message}</span>
                    <strong>{applyProgress.percent}%</strong>
                  </div>
                  <ProgressBar value={applyProgress.percent} label="技能视频封装进度" />
                </div>
              ) : null}

              {applyDoneInfo ? (
                <div className={styles.cutinSavedBar} style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="v2-btn line"
                    onClick={() => {
                      openCpPack(applyDoneInfo.packId, 'characters');
                      setCpCharacterTarget(applyDoneInfo.heroId, applyDoneInfo.skinItemId);
                      setSkinsTab('contentPatcher');
                    }}
                  >
                    前往角色页查看 Video:{applyDoneInfo.videoKey}
                  </button>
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
        <div className={styles.cutinSourceList}>
          <div className={`v2-row ${styles.cutinSourceRow}`}>
            <div className={styles.cutinSourceInfo}>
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

          <div className={`v2-row ${styles.cutinSourceRow}`}>
            <div className={styles.cutinSourceAuthor}>
              <img src="images/credits/aperfish.webp" alt="Aperfish" loading="lazy" decoding="async" className={styles.cutinSourceAvatar} />
              <div className={styles.cutinSourceInfo}>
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
