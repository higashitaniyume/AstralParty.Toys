import { useCallback, useEffect, useRef, useState } from 'react';
import { post } from '@/bridge/host';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import { NumberInput } from '@/ui/NumberInput';
import { CloseIcon } from '@/ui/icons';
import { ResourcePackageMetaModal } from './ResourcePackageMetaModal';
import { SkinsCpBundleImportModal } from './SkinsCpBundleImportModal';
import { UsmVideoModals } from './UsmVideoImportModal';
import { useSkinsStore, type CharacterCropOpenPayload, type SkinCropSourcePayload } from './skinsStore';
import styles from './SkinsLayout.module.css';

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const ANIM_RATIO = 404 / 400;

/* ---------- Card & Card-Animation Crop Modal ---------- */
function SkinCropModal({ payload }: { payload: SkinCropSourcePayload }) {
  const cancelCrop = useSkinsStore((s) => s.cancelCrop);
  const saveCrop = useSkinsStore((s) => s.saveCrop);

  const animated = Boolean(payload.isAnimation);
  const maxSizeFor = useCallback(
    (w = payload.width, h = payload.height) =>
      animated
        ? Math.max(1, Math.min(Math.floor(w), Math.ceil((h + 0.5) * ANIM_RATIO) - 1))
        : Math.min(w, h),
    [animated, payload.height, payload.width],
  );
  const cropHeightFor = useCallback(
    (size: number) => (animated ? Math.max(1, Math.round(size / ANIM_RATIO)) : size),
    [animated],
  );

  const maximum = maxSizeFor();
  const [crop, setCrop] = useState(() => ({
    size: maximum,
    x: Math.max(0, Math.round((payload.width - maximum) / 2)),
    y: Math.max(0, Math.round((payload.height - cropHeightFor(maximum)) / 2)),
  }));
  const [imgLoaded, setImgLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const viewRef = useRef<{ scale: number; ox: number; oy: number }>({ scale: 1, ox: 0, oy: 0 });
  const dragRef = useRef<
    | { mode: 'move'; dx: number; dy: number }
    | { mode: 'resize'; sx: number; sy: number; ax: number; ay: number }
    | null
  >(null);

  const boundRect = useCallback(
    (x: number, y: number, size: number) => {
      const clampedSize = clamp(Math.round(size), 1, maximum);
      const ch = cropHeightFor(clampedSize);
      return {
        size: clampedSize,
        x: clamp(Math.round(x), 0, Math.max(0, payload.width - clampedSize)),
        y: clamp(Math.round(y), 0, Math.max(0, payload.height - ch)),
      };
    },
    [cropHeightFor, maximum, payload.height, payload.width],
  );

  const resetCenter = useCallback(() => {
    const ch = cropHeightFor(maximum);
    setCrop(boundRect((payload.width - maximum) / 2, (payload.height - ch) / 2, maximum));
  }, [boundRect, cropHeightFor, maximum, payload.height, payload.width]);

  useEffect(() => {
    setImgLoaded(false);
    setLoadError('');
    resetCenter();
    const img = new Image();
    imageRef.current = img;
    img.onload = () => {
      setImgLoaded(true);
      canvasRef.current?.focus();
    };
    img.onerror = () => {
      setLoadError('无法加载图片，请取消后重新选择。');
    };
    img.src = payload.previewUrl;
    return () => {
      imageRef.current = null;
    };
  }, [payload.previewUrl, payload.token, resetCenter]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const preview = previewRef.current;
    const img = imageRef.current;
    if (!canvas || !preview || !img || !img.complete || !img.naturalWidth) return;

    const w = Math.max(1, canvas.clientWidth);
    const h = Math.max(1, canvas.clientHeight);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const scale = Math.min((w - 32) / payload.width, (h - 32) / payload.height);
    const ox = (w - payload.width * scale) / 2;
    const oy = (h - payload.height * scale) / 2;
    viewRef.current = { scale, ox, oy };

    ctx.drawImage(img, ox, oy, payload.width * scale, payload.height * scale);

    const ch = cropHeightFor(crop.size);
    const x = ox + crop.x * scale;
    const y = oy + crop.y * scale;
    const widthPx = crop.size * scale;
    const heightPx = ch * scale;

    ctx.fillStyle = 'rgba(0,0,0,.62)';
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.rect(x, y, widthPx, heightPx);
    ctx.fill('evenodd');

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, widthPx, heightPx);

    ctx.strokeStyle = 'rgba(255,255,255,.4)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(x + (widthPx * i) / 3, y);
      ctx.lineTo(x + (widthPx * i) / 3, y + heightPx);
      ctx.moveTo(x, y + (heightPx * i) / 3);
      ctx.lineTo(x + widthPx, y + (heightPx * i) / 3);
      ctx.stroke();
    }

    ctx.fillStyle = '#38bdf8';
    const corners: Array<[number, number]> = [
      [x, y],
      [x + widthPx, y],
      [x, y + heightPx],
      [x + widthPx, y + heightPx],
    ];
    for (const [hx, hy] of corners) {
      ctx.fillRect(hx - 5, hy - 5, 10, 10);
    }

    const pc = preview.getContext('2d');
    if (pc) {
      pc.clearRect(0, 0, preview.width, preview.height);
      const ratioX = img.naturalWidth / payload.width;
      const ratioY = img.naturalHeight / payload.height;
      pc.drawImage(
        img,
        crop.x * ratioX,
        crop.y * ratioY,
        crop.size * ratioX,
        ch * ratioY,
        0,
        0,
        preview.width,
        preview.height,
      );
    }
  }, [crop, cropHeightFor, payload.height, payload.width]);

  useEffect(() => {
    if (imgLoaded) draw();
  }, [imgLoaded, crop, draw]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const ob = new ResizeObserver(() => draw());
    ob.observe(canvas);
    return () => ob.disconnect();
  }, [draw]);

  const toImagePoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (e.clientX - r.left - v.ox) / v.scale, y: (e.clientY - r.top - v.oy) / v.scale };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (payload.busy || e.button !== 0) return;
    const p = toImagePoint(e);
    const tol = 14 / Math.max(0.01, viewRef.current.scale);
    const ch = cropHeightFor(crop.size);
    const corners: ReadonlyArray<readonly [number, number, number, number]> = [
      [-1, -1, crop.x, crop.y],
      [1, -1, crop.x + crop.size, crop.y],
      [-1, 1, crop.x, crop.y + ch],
      [1, 1, crop.x + crop.size, crop.y + ch],
    ];
    const corner = corners.find(
      (c) => Math.abs(p.x - c[2]) <= tol && Math.abs(p.y - c[3]) <= tol,
    );
    if (corner) {
      dragRef.current = {
        mode: 'resize',
        sx: corner[0],
        sy: corner[1],
        ax: corner[0] < 0 ? crop.x + crop.size : crop.x,
        ay: corner[1] < 0 ? crop.y + ch : crop.y,
      };
    } else if (
      p.x >= crop.x &&
      p.x <= crop.x + crop.size &&
      p.y >= crop.y &&
      p.y <= crop.y + ch
    ) {
      dragRef.current = { mode: 'move', dx: p.x - crop.x, dy: p.y - crop.y };
    } else {
      return;
    }
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d || payload.busy) return;
    const p = toImagePoint(e);
    if (d.mode === 'move') {
      setCrop((c) => boundRect(p.x - d.dx, p.y - d.dy, c.size));
    } else {
      const maxW = d.sx > 0 ? payload.width - d.ax : d.ax;
      const maxH = d.sy > 0 ? payload.height - d.ay : d.ay;
      const max = maxSizeFor(maxW, maxH);
      const proposed = Math.max(
        (p.x - d.ax) * d.sx,
        (p.y - d.ay) * d.sy * (animated ? ANIM_RATIO : 1),
      );
      const nextSize = clamp(animated ? Math.round(proposed) : proposed, 1, max);
      const nextH = cropHeightFor(nextSize);
      const nx = d.sx > 0 ? d.ax : d.ax - nextSize;
      const ny = d.sy > 0 ? d.ay : d.ay - nextH;
      setCrop(boundRect(nx, ny, nextSize));
    }
  };

  const setSizeCentered = (nextVal: number) => {
    if (payload.busy || !Number.isFinite(nextVal)) return;
    setCrop((c) => {
      const oldH = cropHeightFor(c.size);
      const nextSize = clamp(Math.round(nextVal), 1, maximum);
      const nextH = cropHeightFor(nextSize);
      return boundRect(c.x + (c.size - nextSize) / 2, c.y + (oldH - nextH) / 2, nextSize);
    });
  };

  const percent = Math.max(1, Math.round((crop.size / Math.max(1, maximum)) * 100));
  const curH = cropHeightFor(crop.size);

  return (
    <Dialog open size="wide" onClose={cancelCrop} label="裁剪卡面">
      <div className="v2-modal-head">
        <b>裁剪卡面</b>
        <button type="button" className="v2-icon-btn" onClick={cancelCrop} aria-label="关闭">
          <CloseIcon />
        </button>
      </div>
      <div style={{ padding: '16px 18px' }}>
        <div className={styles.skinCropIntro}>
          <div>
            <strong>选取你的卡面</strong>
            <p>
              拖动选区移动位置，拖动四角调整大小。
              {animated
                ? '选区保持普通卡面的 404 : 400 比例，所有视频帧使用同一裁剪范围。'
                : '选区始终为正方形。'}
            </p>
          </div>
          <span className={styles.skinCropRatio}>{animated ? '404 : 400' : '1 : 1'}</span>
        </div>

        <div className={styles.skinCropLayout}>
          <div className={styles.skinCropWorkspace}>
            <canvas
              ref={canvasRef}
              className={styles.skinCropCanvas}
              tabIndex={0}
              aria-label="裁剪选区：拖动移动，拖动四角调整大小，方向键微调位置"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={() => {
                dragRef.current = null;
              }}
              onPointerCancel={() => {
                dragRef.current = null;
              }}
              onLostPointerCapture={() => {
                dragRef.current = null;
              }}
              onKeyDown={(e) => {
                if (payload.busy) return;
                const step = e.shiftKey ? 10 : 1;
                const dirs: Record<string, [number, number]> = {
                  ArrowLeft: [-step, 0],
                  ArrowRight: [step, 0],
                  ArrowUp: [0, -step],
                  ArrowDown: [0, step],
                };
                const d = dirs[e.key];
                if (d) {
                  e.preventDefault();
                  setCrop((c) => boundRect(c.x + d[0], c.y + d[1], c.size));
                }
              }}
            />
            <span className={styles.skinCropSource}>
              {payload.fileName} · {payload.width} × {payload.height}
            </span>
          </div>

          <aside className={styles.skinCropControls}>
            <span className={styles.skinCropLabel}>裁剪预览</span>
            <canvas
              ref={previewRef}
              className={styles.skinCropPreview}
              width={animated ? 404 : 192}
              height={animated ? 400 : 192}
              style={animated ? { aspectRatio: '404 / 400' } : undefined}
              aria-label="裁剪结果预览"
            />
            <div className={styles.skinCropOutput}>
              <span>保存尺寸</span>
              <strong>{animated ? '404 × 400' : '512 × 512'}</strong>
            </div>
            <label htmlFor="skinCropRange">
              <span>选区大小</span>
              <span>
                {percent}%{animated ? ` · ${crop.size} × ${curH}` : ''}
              </span>
            </label>
            <input
              id="skinCropRange"
              className={styles.skinCropRange}
              type="range"
              min={1}
              max={100}
              step={1}
              value={percent}
              aria-valuetext={`${percent}%`}
              onChange={(e) => setSizeCentered(Math.round((maximum * Number(e.target.value)) / 100))}
            />
            <label htmlFor="skinCropSize">
              {animated ? '选区宽度（原图像素）' : '选区边长（原图像素）'}
            </label>
            <NumberInput
              id="skinCropSize"
              className="v2-input"
              min={1}
              max={maximum}
              integer
              value={crop.size}
              onValueChange={setSizeCentered}
            />
            <button type="button" className="v2-btn line" onClick={resetCenter}>
              居中重置
            </button>
            <p className={styles.skinCropHelp}>
              方向键微调位置，按住 Shift 每次移动 10 像素。原图不会被修改。
            </p>
          </aside>
        </div>

        {loadError || payload.error ? (
          <p className="v2-err" role="alert" style={{ marginTop: 10 }}>
            {loadError || payload.error}
          </p>
        ) : null}
      </div>
      <div className="v2-modal-foot">
        <span className="v2-top-spacer" />
        <button type="button" className="v2-btn ghost" onClick={cancelCrop}>
          取消
        </button>
        <button
          type="button"
          className="v2-btn primary"
          disabled={!imgLoaded || Boolean(payload.busy)}
          onClick={() => {
            if (animated) {
              saveCrop({ x: crop.x, y: crop.y, width: crop.size, height: curH });
            } else {
              saveCrop({ x: crop.x, y: crop.y, size: crop.size });
            }
          }}
        >
          {payload.busy ? '正在保存…' : '保存裁剪'}
        </button>
      </div>
    </Dialog>
  );
}

/* ---------- Character Asset Crop Modal ---------- */
type CharCropMode = 'crop' | 'free' | 'contain';

function CharacterCropModal({ payload }: { payload: CharacterCropOpenPayload }) {
  const cancelCharCrop = useSkinsStore((s) => s.cancelCharCrop);
  const saveCharCrop = useSkinsStore((s) => s.saveCharCrop);

  const ratio = payload.targetWidth / Math.max(1, payload.targetHeight);
  const maxW = Math.min(payload.width, payload.height * ratio);
  const minW = Math.min(maxW, Math.max(1, ratio));

  const [mode, setMode] = useState<CharCropMode>(
    payload.slot === 'frame' ? 'contain' : 'crop',
  );
  const [rect, setRect] = useState(() => ({
    w: maxW,
    h: maxW / ratio,
    x: (payload.width - maxW) / 2,
    y: (payload.height - maxW / ratio) / 2,
  }));
  const [imgLoaded, setImgLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [canvasCursor, setCanvasCursor] = useState<'default' | 'move' | 'nwse-resize' | 'nesw-resize'>('default');

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const viewRef = useRef<{ scale: number; ox: number; oy: number }>({ scale: 1, ox: 0, oy: 0 });
  const dragRef = useRef<
    | { kind: 'move'; dx: number; dy: number }
    | { kind: 'resize'; sx: -1 | 1; sy: -1 | 1; ax: number; ay: number }
    | null
  >(null);

  const boundMove = useCallback(
    (x: number, y: number, w: number, h: number) => ({
      w,
      h,
      x: clamp(x, 0, Math.max(0, payload.width - w)),
      y: clamp(y, 0, Math.max(0, payload.height - h)),
    }),
    [payload.height, payload.width],
  );

  const resetRectForMode = useCallback(
    (targetMode: CharCropMode) => {
      if (targetMode === 'free') {
        setRect({ x: 0, y: 0, w: payload.width, h: payload.height });
      } else {
        const h = maxW / ratio;
        setRect({
          w: maxW,
          h,
          x: (payload.width - maxW) / 2,
          y: (payload.height - h) / 2,
        });
      }
    },
    [maxW, payload.height, payload.width, ratio],
  );

  useEffect(() => {
    const initialMode: CharCropMode = payload.slot === 'frame' ? 'contain' : 'crop';
    setMode(initialMode);
    resetRectForMode(initialMode);
    setImgLoaded(false);
    setLoadError('');
    setCanvasCursor('default');

    const img = new Image();
    imageRef.current = img;
    img.onload = () => {
      setImgLoaded(true);
      canvasRef.current?.focus();
    };
    img.onerror = () => setLoadError('图片预览加载失败');
    img.src = payload.previewUrl;
    return () => {
      imageRef.current = null;
    };
  }, [payload.previewUrl, payload.slot, payload.token, resetRectForMode]);

  const computeDisplayRect = useCallback(() => {
    if (mode === 'contain') {
      return { x: 0, y: 0, width: payload.width, height: payload.height };
    }
    const rx = clamp(Math.floor(rect.x), 0, Math.max(0, payload.width - 1));
    const ry = clamp(Math.floor(rect.y), 0, Math.max(0, payload.height - 1));
    const rw = clamp(Math.round(rect.w), 1, Math.max(1, payload.width - rx));
    const rh = clamp(
      mode === 'free' ? Math.round(rect.h) : Math.round(rect.w / ratio),
      1,
      Math.max(1, payload.height - ry),
    );
    return { x: rx, y: ry, width: rw, height: rh };
  }, [mode, payload.height, payload.width, ratio, rect]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const preview = previewRef.current;
    const img = imageRef.current;
    if (!canvas || !preview || !img || !img.naturalWidth) return;

    const cw = Math.max(1, canvas.clientWidth);
    const ch = Math.max(1, canvas.clientHeight);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    const scale = Math.min((cw - 32) / payload.width, (ch - 32) / payload.height);
    const ox = (cw - payload.width * scale) / 2;
    const oy = (ch - payload.height * scale) / 2;
    viewRef.current = { scale, ox, oy };

    ctx.drawImage(img, ox, oy, payload.width * scale, payload.height * scale);

    const contain = mode === 'contain';
    const r = computeDisplayRect();

    if (!contain) {
      const rx = ox + r.x * scale;
      const ry = oy + r.y * scale;
      const rw = r.width * scale;
      const rh = r.height * scale;

      ctx.fillStyle = 'rgba(0,0,0,.6)';
      ctx.beginPath();
      ctx.rect(0, 0, cw, ch);
      ctx.rect(rx, ry, rw, rh);
      ctx.fill('evenodd');

      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.strokeRect(rx, ry, rw, rh);

      ctx.strokeStyle = 'rgba(255,255,255,.4)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(rx + (rw * i) / 3, ry);
        ctx.lineTo(rx + (rw * i) / 3, ry + rh);
        ctx.moveTo(rx, ry + (rh * i) / 3);
        ctx.lineTo(rx + rw, ry + (rh * i) / 3);
        ctx.stroke();
      }

      ctx.fillStyle = '#38bdf8';
      const corners: Array<[number, number]> = [
        [rx, ry],
        [rx + rw, ry],
        [rx, ry + rh],
        [rx + rw, ry + rh],
      ];
      for (const [hx, hy] of corners) {
        ctx.fillRect(hx - 5, hy - 5, 10, 10);
      }
    }

    const pc = preview.getContext('2d');
    if (pc) {
      pc.clearRect(0, 0, 192, 240);
      const activeRatio = mode === 'free' ? r.width / Math.max(1, r.height) : ratio;
      let pw = 192;
      let ph = 192 / activeRatio;
      if (ph > 240) {
        ph = 240;
        pw = ph * activeRatio;
      }
      let dw = pw;
      let dh = ph;
      if (contain) {
        const fit = Math.min(pw / r.width, ph / r.height);
        dw = r.width * fit;
        dh = r.height * fit;
      }
      pc.drawImage(
        img,
        (r.x * img.naturalWidth) / payload.width,
        (r.y * img.naturalHeight) / payload.height,
        (r.width * img.naturalWidth) / payload.width,
        (r.height * img.naturalHeight) / payload.height,
        (192 - dw) / 2,
        (240 - dh) / 2,
        dw,
        dh,
      );
    }
  }, [computeDisplayRect, mode, payload.height, payload.width, ratio]);

  useEffect(() => {
    if (imgLoaded) draw();
  }, [imgLoaded, draw]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const ob = new ResizeObserver(() => draw());
    ob.observe(canvas);
    return () => ob.disconnect();
  }, [draw]);

  const toPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (e.clientX - r.left - v.ox) / v.scale, y: (e.clientY - r.top - v.oy) / v.scale };
  };

  const hitTest = (pt: { x: number; y: number }) => {
    if (mode === 'contain') return null;
    const tol = 14 / Math.max(0.01, viewRef.current.scale);
    const curH = mode === 'free' ? rect.h : rect.w / ratio;
    const corners: ReadonlyArray<readonly [-1 | 1, -1 | 1, number, number]> = [
      [-1, -1, rect.x, rect.y],
      [1, -1, rect.x + rect.w, rect.y],
      [-1, 1, rect.x, rect.y + curH],
      [1, 1, rect.x + rect.w, rect.y + curH],
    ];
    const corner = corners.find((c) => Math.abs(pt.x - c[2]) <= tol && Math.abs(pt.y - c[3]) <= tol);
    if (corner) {
      return { kind: 'resize' as const, sx: corner[0], sy: corner[1], curH };
    }
    if (pt.x >= rect.x && pt.x <= rect.x + rect.w && pt.y >= rect.y && pt.y <= rect.y + curH) {
      return { kind: 'move' as const };
    }
    return null;
  };

  const handleModeChange = (nextMode: CharCropMode) => {
    setMode(nextMode);
    if (nextMode === 'crop') {
      const cx = rect.x + rect.w / 2;
      const cy = rect.y + rect.h / 2;
      const nw = clamp(Math.min(rect.w, rect.h * ratio, maxW), minW, maxW);
      const nh = nw / ratio;
      setRect(boundMove(cx - nw / 2, cy - nh / 2, nw, nh));
    } else if (nextMode === 'free') {
      const nw = clamp(Math.round(rect.w), 1, payload.width);
      const nh = clamp(Math.round(rect.h), 1, payload.height);
      setRect(boundMove(rect.x, rect.y, nw, nh));
    }
  };

  const displayRect = computeDisplayRect();
  const pct = Math.max(1, Math.round((rect.w / Math.max(1, maxW)) * 100));
  const title =
    payload.slot === 'frame'
      ? `替换 ${payload.action || ''} 第 ${(payload.frameIndex ?? 0) + 1} 帧`
      : '裁剪角色素材';

  return (
    <Dialog open size="wide" onClose={cancelCharCrop} label={title}>
      <div className="v2-modal-head">
        <b>{title}</b>
        <button type="button" className="v2-icon-btn" onClick={cancelCharCrop} aria-label="关闭">
          <CloseIcon />
        </button>
      </div>
      <div style={{ padding: '16px 18px' }}>
        <div className={styles.skinCropIntro}>
          <div>
            <strong>按资源比例裁剪，或保留完整图片</strong>
            <p>拖动选区移动位置，拖动四角或用滑块调整大小。透明背景会保留。</p>
          </div>
          <span className={styles.skinCropRatio}>
            {mode === 'free'
              ? `${displayRect.width} × ${displayRect.height}`
              : `${payload.targetWidth} × ${payload.targetHeight}`}
          </span>
        </div>

        <div className={styles.skinCropLayout}>
          <div className={styles.skinCropWorkspace}>
            <canvas
              ref={canvasRef}
              className={styles.skinCropCanvas}
              style={{ cursor: canvasCursor }}
              tabIndex={0}
              aria-label="裁剪选区：拖动移动，拖动四角调整大小，方向键微调位置"
              onPointerDown={(e) => {
                if (payload.busy || mode === 'contain' || e.button !== 0) return;
                const pt = toPt(e);
                const hit = hitTest(pt);
                if (!hit) return;
                if (hit.kind === 'resize') {
                  dragRef.current = {
                    kind: 'resize',
                    sx: hit.sx,
                    sy: hit.sy,
                    ax: hit.sx < 0 ? rect.x + rect.w : rect.x,
                    ay: hit.sy < 0 ? rect.y + hit.curH : rect.y,
                  };
                } else {
                  dragRef.current = { kind: 'move', dx: pt.x - rect.x, dy: pt.y - rect.y };
                }
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                e.currentTarget.focus();
              }}
              onPointerMove={(e) => {
                const pt = toPt(e);
                const d = dragRef.current;
                if (!d) {
                  if (payload.busy || mode === 'contain') {
                    if (canvasCursor !== 'default') setCanvasCursor('default');
                    return;
                  }
                  const hit = hitTest(pt);
                  const nextCursor = !hit
                    ? 'default'
                    : hit.kind === 'move'
                      ? 'move'
                      : hit.sx * hit.sy > 0
                        ? 'nwse-resize'
                        : 'nesw-resize';
                  if (nextCursor !== canvasCursor) setCanvasCursor(nextCursor);
                  return;
                }
                if (d.kind === 'move') {
                  setRect((prev) => boundMove(pt.x - d.dx, pt.y - d.dy, prev.w, prev.h));
                } else if (mode === 'free') {
                  const availW = d.sx > 0 ? payload.width - d.ax : d.ax;
                  const availH = d.sy > 0 ? payload.height - d.ay : d.ay;
                  const nextW = clamp(Math.round((pt.x - d.ax) * d.sx), 1, Math.max(1, availW));
                  const nextH = clamp(Math.round((pt.y - d.ay) * d.sy), 1, Math.max(1, availH));
                  const nx = d.sx > 0 ? d.ax : d.ax - nextW;
                  const ny = d.sy > 0 ? d.ay : d.ay - nextH;
                  setRect(boundMove(nx, ny, nextW, nextH));
                } else {
                  const availW = d.sx > 0 ? payload.width - d.ax : d.ax;
                  const availH = d.sy > 0 ? payload.height - d.ay : d.ay;
                  const maxCornerW = Math.min(availW, availH * ratio);
                  const proposedW = Math.max(
                    (pt.x - d.ax) * d.sx,
                    (pt.y - d.ay) * d.sy * ratio,
                  );
                  const nextW = clamp(proposedW, Math.min(minW, maxCornerW), maxCornerW);
                  const nextH = nextW / ratio;
                  const nx = d.sx > 0 ? d.ax : d.ax - nextW;
                  const ny = d.sy > 0 ? d.ay : d.ay - nextH;
                  setRect(boundMove(nx, ny, nextW, nextH));
                }
              }}
              onPointerUp={() => {
                dragRef.current = null;
              }}
              onPointerCancel={() => {
                dragRef.current = null;
              }}
              onLostPointerCapture={() => {
                dragRef.current = null;
              }}
              onKeyDown={(e) => {
                if (payload.busy || mode === 'contain') return;
                const step = e.shiftKey ? 10 : 1;
                const dirs: Record<string, [number, number]> = {
                  ArrowLeft: [-step, 0],
                  ArrowRight: [step, 0],
                  ArrowUp: [0, -step],
                  ArrowDown: [0, step],
                };
                const d = dirs[e.key];
                if (d) {
                  e.preventDefault();
                  setRect((prev) => boundMove(prev.x + d[0], prev.y + d[1], prev.w, prev.h));
                }
              }}
            />
            <span className={styles.skinCropSource}>
              {payload.fileName ? `${payload.fileName} · ` : ''}原图 {payload.width} × {payload.height}
            </span>
          </div>

          <aside className={styles.skinCropControls}>
            <span className={styles.skinCropLabel}>输出预览</span>
            <canvas ref={previewRef} className={styles.skinCropPreviewTall} width={192} height={240} />
            <p className={styles.skinCropHelp}>
              保存为透明 PNG，尺寸{' '}
              <strong>
                {mode === 'free'
                  ? `${displayRect.width} × ${displayRect.height}`
                  : `${payload.targetWidth} × ${payload.targetHeight}`}
              </strong>
              {mode === 'free' ? '（按选区原像素）' : ''}
            </p>
            <p className={styles.skinCropHelp}>
              {payload.slot === 'frame'
                ? '保持选中帧的画布尺寸；透明边缘和脚底位置会影响对齐。'
                : payload.verified
                  ? '尺寸来自游戏原资源'
                  : '未找到原资源尺寸，使用受限的预设尺寸'}
            </p>
            <label htmlFor="charCropMode">处理方式</label>
            <select
              id="charCropMode"
              className="v2-select"
              value={mode}
              onChange={(e) => handleModeChange(e.target.value as CharCropMode)}
            >
              <option value="crop">裁剪为目标比例</option>
              {payload.allowFreeCrop ? <option value="free">自由裁剪（保留选区像素）</option> : null}
              <option value="contain">不裁剪，等比缩放并透明补边</option>
            </select>
            {mode === 'free' ? (
              <>
                <label htmlFor="charCropFreeW">选区宽度（像素）</label>
                <NumberInput
                  id="charCropFreeW"
                  className="v2-input"
                  min={1}
                  max={payload.width}
                  integer
                  value={displayRect.width}
                  onValueChange={(nw) =>
                    setRect((prev) => boundMove(prev.x + (prev.w - nw) / 2, prev.y, nw, prev.h))
                  }
                />
                <label htmlFor="charCropFreeH">选区高度（像素）</label>
                <NumberInput
                  id="charCropFreeH"
                  className="v2-input"
                  min={1}
                  max={payload.height}
                  integer
                  value={displayRect.height}
                  onValueChange={(nh) =>
                    setRect((prev) => boundMove(prev.x, prev.y + (prev.h - nh) / 2, prev.w, nh))
                  }
                />
              </>
            ) : (
              <>
                <label htmlFor="charCropRange">
                  <span>选区大小</span>
                  {mode === 'crop' ? (
                    <span>
                      {pct}% · {displayRect.width} × {displayRect.height}
                    </span>
                  ) : null}
                </label>
                <input
                  id="charCropRange"
                  className={styles.skinCropRange}
                  type="range"
                  min={1}
                  max={100}
                  value={pct}
                  aria-valuetext={`${pct}%`}
                  disabled={mode === 'contain'}
                  onChange={(e) => {
                    const nw = clamp((maxW * Number(e.target.value)) / 100, minW, maxW);
                    const nh = nw / ratio;
                    setRect((prev) =>
                      boundMove(prev.x + (prev.w - nw) / 2, prev.y + (prev.h - nh) / 2, nw, nh),
                    );
                  }}
                />
              </>
            )}
            <button
              type="button"
              className="v2-btn line"
              disabled={mode === 'contain'}
              onClick={() => resetRectForMode(mode)}
            >
              {mode === 'free' ? '重置为全图' : '居中重置'}
            </button>
          </aside>
        </div>

        {loadError || payload.error ? (
          <p className="v2-err" role="alert" style={{ marginTop: 10 }}>
            {loadError || payload.error}
          </p>
        ) : null}
      </div>
      <div className="v2-modal-foot">
        <span className="v2-top-spacer" />
        <button type="button" className="v2-btn ghost" onClick={cancelCharCrop}>
          取消
        </button>
        <button
          type="button"
          className="v2-btn primary"
          disabled={!imgLoaded || Boolean(payload.busy)}
          onClick={() =>
            saveCharCrop({
              mode,
              contain: mode === 'contain',
              x: displayRect.x,
              y: displayRect.y,
              width: displayRect.width,
              height: displayRect.height,
            })
          }
        >
          {payload.busy ? '正在保存…' : '转换并保存'}
        </button>
      </div>
    </Dialog>
  );
}

/* ---------- Animation Binding Modal ---------- */
function AnimBindingModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const showToast = useAppStore((s) => s.showToast);
  const selectedSkin = useSkinsStore((s) => s.selectedSkin);
  const [binding, setBinding] = useState('');

  useEffect(() => {
    if (open) setBinding('');
  }, [open]);

  const handleChoose = (e: React.FormEvent) => {
    e.preventDefault();
    const val = binding.trim();
    if (!/^[1-9][0-9]{0,8}$/.test(val)) {
      showToast('请输入有效的数字编号');
      return;
    }
    post({ type: 'skinsPickCardAnimation', skinName: selectedSkin, fileName: `${val}.png` });
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} size="narrow" label="按编号导入动态卡面">
      <form onSubmit={handleChoose}>
        <div className="v2-modal-head">
          <b>按编号导入动态卡面</b>
          <button type="button" className="v2-icon-btn" onClick={onClose} aria-label="关闭">
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body v2-modal-form-body">
          <p className="v2-muted" style={{ margin: 0, fontSize: 13 }}>
            填写普通卡牌编号，或异画自己的编号。普通卡牌绑定只替换普通版；异画需要单独指定。
          </p>
          <div className="v2-field">
            <label htmlFor="skinAnimationBinding">卡牌 / 异画编号</label>
            <input
              id="skinAnimationBinding"
              className="v2-input"
              inputMode="numeric"
              placeholder="例如 10001"
              value={binding}
              onChange={(e) => setBinding(e.target.value)}
              autoFocus
            />
            <small>
              支持 MP4、WebM、MOV、AVI、MKV 和 GIF，最多 20 秒。先裁剪为 404 × 400，再在普通卡框中循环播放。
            </small>
          </div>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="v2-btn primary">
            选择视频 / GIF
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/* ---------- Floating Character Export Tasks Panel ---------- */
const EXPORT_STATES: Record<string, string> = {
  queued: '等待中',
  running: '正在处理',
  canceling: '正在终止',
  done: '已完成',
  failed: '处理失败',
  canceled: '已终止',
};

function FloatingCharacterExportPanel() {
  const tasks = useSkinsStore((s) => s.charExportTasks);
  if (!tasks.length) return null;

  const activeCount = tasks.filter((t) =>
    ['queued', 'running', 'canceling'].includes(t.status),
  ).length;

  return (
    <aside className={styles.characterExportPanel} aria-label="后台皮肤任务">
      <header>
        <strong>后台皮肤任务</strong>
        <span>{activeCount} 个进行中</span>
      </header>
      <div className={styles.characterExportList}>
        {tasks.map((t) => {
          const canCancel = ['queued', 'running'].includes(t.status);
          return (
            <article key={t.taskId} className={styles.characterExportTask}>
              <div className={styles.characterExportTitle}>
                <strong>{t.name}</strong>
                <span>{EXPORT_STATES[t.status] || t.status}</span>
              </div>
              <p role={t.status === 'failed' ? 'alert' : undefined}>{t.message}</p>
              <div className={styles.characterExportProgress}>
                <progress
                  max={100}
                  value={Number(t.percent) || 0}
                  aria-label={`${t.name}处理进度`}
                />
                <span>{Number(t.percent) || 0}%</span>
              </div>
              <button
                type="button"
                className="v2-btn line"
                disabled={t.status === 'canceling'}
                onClick={() =>
                  post({
                    type: canCancel ? 'characterExportCancel' : 'characterExportDismiss',
                    taskId: t.taskId,
                  })
                }
              >
                {t.status === 'queued'
                  ? '取消排队'
                  : t.status === 'running'
                    ? '终止任务'
                    : t.status === 'canceling'
                      ? '正在清理…'
                      : '关闭消息'}
              </button>
            </article>
          );
        })}
      </div>
    </aside>
  );
}

export function SkinsGlobalModals() {
  const cropModal = useSkinsStore((s) => s.cropModal);
  const charCropModal = useSkinsStore((s) => s.charCropModal);
  const animBindingOpen = useSkinsStore((s) => s.animBindingModalOpen);
  const setAnimBindingOpen = useSkinsStore((s) => s.setAnimBindingModalOpen);
  const animationState = useSkinsStore((s) => s.animationState);
  const exportConfirm = useSkinsStore((s) => s.exportConfirmModal);
  const setExportConfirm = useSkinsStore((s) => s.setExportConfirmModal);
  const downloadConfirmOpen = useSkinsStore((s) => s.downloadConfirmOpen);
  const setDownloadConfirmOpen = useSkinsStore((s) => s.setDownloadConfirmOpen);

  return (
    <>
      {cropModal ? <SkinCropModal payload={cropModal} /> : null}
      {charCropModal ? <CharacterCropModal payload={charCropModal} /> : null}
      <AnimBindingModal open={animBindingOpen} onClose={() => setAnimBindingOpen(false)} />

      <Dialog
        open={animationState.running}
        onClose={() => {}}
        closedby="none"
        size="narrow"
        label="转换动态卡面"
      >
        <div className="v2-modal-head">
          <b>转换动态卡面</b>
        </div>
        <div style={{ padding: '16px 18px' }}>
          <p role="status" aria-live="polite" style={{ margin: '0 0 8px', fontWeight: 500 }}>
            {animationState.message || '正在转换…'}
          </p>
          <p className="v2-muted" style={{ margin: 0, fontSize: 13 }}>
            视频 / GIF 按选定区域裁剪为普通卡面的 404 × 400，所有帧使用同一选区。首次使用可能下载 FFmpeg。
          </p>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button
            type="button"
            className="v2-btn line"
            onClick={() => post({ type: 'skinsAnimationCancel' })}
          >
            取消转换
          </button>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(exportConfirm)}
        onClose={() => setExportConfirm(null)}
        size="narrow"
        label="覆盖已有 ZIP"
      >
        <div className="v2-modal-head">
          <b>覆盖已有 ZIP？</b>
          <button
            type="button"
            className="v2-icon-btn"
            onClick={() => setExportConfirm(null)}
            aria-label="关闭"
          >
            <CloseIcon />
          </button>
        </div>
        <div style={{ padding: '16px 18px' }}>
          <p style={{ margin: 0 }}>
            文件 {exportConfirm?.fileName || ''} 已存在，继续将覆盖它。
          </p>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button
            type="button"
            className="v2-btn ghost"
            onClick={() => setExportConfirm(null)}
          >
            取消
          </button>
          <button
            type="button"
            className="v2-btn primary"
            onClick={() => {
              const token = exportConfirm?.token || '';
              setExportConfirm(null);
              post({ type: 'skinsExportConfirmed', token });
            }}
          >
            确认继续
          </button>
        </div>
      </Dialog>

      <Dialog
        open={downloadConfirmOpen}
        onClose={() => setDownloadConfirmOpen(false)}
        size="narrow"
        label="下载默认皮肤包"
      >
        <div className="v2-modal-head">
          <b>下载默认皮肤包</b>
          <button
            type="button"
            className="v2-icon-btn"
            onClick={() => setDownloadConfirmOpen(false)}
            aria-label="关闭"
          >
            <CloseIcon />
          </button>
        </div>
        <div style={{ padding: '16px 18px' }}>
          <p style={{ margin: 0 }}>
            将从最新 Release 下载默认包并安装到当前游戏，覆盖 default 中的同名图片。下载不会自动切换当前方案。
          </p>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button
            type="button"
            className="v2-btn ghost"
            onClick={() => setDownloadConfirmOpen(false)}
          >
            取消
          </button>
          <button
            type="button"
            className="v2-btn primary"
            onClick={() => {
              setDownloadConfirmOpen(false);
              post({ type: 'skinsDownloadDefault', overwrite: true });
            }}
          >
            确认继续
          </button>
        </div>
      </Dialog>

      <FloatingCharacterExportPanel />
      <SkinDialogs />
    </>
  );
}

function SkinDialogs() {
  const hasExportMeta = useSkinsStore((s) => Boolean(s.exportMetaModal));
  const hasBundleModal = useSkinsStore((s) => Boolean(s.cpBundleModal.open));
  const hasUsmModal = useSkinsStore((s) =>
    Boolean(s.usmCropModal || s.usmPrepareProgress?.active || s.usmFfmpegMissingMsg),
  );

  return (
    <>
      {hasExportMeta ? <ResourcePackageMetaModal /> : null}
      {hasBundleModal ? <SkinsCpBundleImportModal /> : null}
      {hasUsmModal ? <UsmVideoModals /> : null}
    </>
  );
}
