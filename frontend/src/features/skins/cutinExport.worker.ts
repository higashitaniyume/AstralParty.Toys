/**
 * Dedicated module Web Worker for offloading 40-frame 1504×1080 Cut-in animation rendering
 * and WebM/APNG/raw-RGBA frame generation onto OffscreenCanvas without blocking the UI thread.
 */

import {
  CUTIN_META,
  closeDecodedImage,
  decodeImageBlob,
  encodeTransparentApng,
  encodeTransparentWebm,
  getEffectSliceBlob,
  refreshSlotCanvases,
  renderCutinFrame,
  type Cutin2DContext,
  type CutinTransform,
  type CutinWebmChoice,
} from './cutinEngine';

export type CutinWorkerRequest =
  | {
      kind: 'export_webm';
      jobId: string;
      archiveBlob: Blob;
      portraitBitmap: ImageBitmap;
      transform: CutinTransform;
      echoColor: string;
      webmChoice: CutinWebmChoice;
    }
  | {
      kind: 'export_apng';
      jobId: string;
      archiveBlob: Blob;
      portraitBitmap: ImageBitmap;
      transform: CutinTransform;
      echoColor: string;
    }
  | {
      kind: 'stream_raw_rgba';
      jobId: string;
      archiveBlob: Blob;
      portraitBitmap: ImageBitmap;
      transform: CutinTransform;
      echoColor: string;
    }
  | {
      kind: 'next_frame';
      jobId: string;
    }
  | {
      kind: 'abort';
      jobId: string;
    };

export type CutinWorkerResponse =
  | {
      kind: 'progress';
      jobId: string;
      frameIndex: number;
      total: number;
    }
  | {
      kind: 'done_blob';
      jobId: string;
      format: 'webm' | 'apng';
      buffer: ArrayBuffer;
    }
  | {
      kind: 'raw_frame';
      jobId: string;
      frameIndex: number;
      total: number;
      rgbaBuffer: ArrayBuffer;
    }
  | {
      kind: 'raw_done';
      jobId: string;
    }
  | {
      kind: 'error';
      jobId: string;
      message: string;
    };

interface RawStreamWaiter {
  resolve: (proceed: boolean) => void;
}

const rawWaiters = new Map<string, RawStreamWaiter>();
const abortedJobs = new Set<string>();

function postWorkerMessage(msg: CutinWorkerResponse, transfer: Transferable[] = []): void {
  (self as unknown as { postMessage(message: unknown, transfer?: Transferable[]): void }).postMessage(
    msg,
    transfer,
  );
}

function waitForNextFrameSignal(jobId: string): Promise<boolean> {
  if (abortedJobs.has(jobId)) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    rawWaiters.set(jobId, { resolve });
  });
}

function createWorkerSurface(width: number, height: number): OffscreenCanvas {
  return new OffscreenCanvas(width, height);
}

function buildSlotPair(
  portraitBitmap: ImageBitmap,
  transform: CutinTransform,
  echoColor: string,
): { slotCanvas: OffscreenCanvas; tintCanvas: OffscreenCanvas } {
  const [slotW, slotH] = CUTIN_META.slot;
  const slotCanvas = new OffscreenCanvas(slotW, slotH);
  const tintCanvas = new OffscreenCanvas(slotW, slotH);
  const slotCtx = slotCanvas.getContext('2d');
  const tintCtx = tintCanvas.getContext('2d');
  if (!slotCtx || !tintCtx) {
    throw new Error('Worker 无法创建 2D 离屏合成上下文。');
  }
  refreshSlotCanvases(slotCtx, tintCtx, portraitBitmap, transform, echoColor);
  return { slotCanvas, tintCanvas };
}

async function drawWorkerFrame(
  targetCtx: Cutin2DContext,
  frameIndex: number,
  archiveBlob: Blob,
  slotCanvas: OffscreenCanvas,
  tintCanvas: OffscreenCanvas,
): Promise<void> {
  const box = CUTIN_META.effects[frameIndex];
  const effect = box ? await decodeImageBlob(getEffectSliceBlob(archiveBlob, box)) : null;
  try {
    renderCutinFrame(targetCtx, frameIndex, slotCanvas, tintCanvas, effect, { showGuides: false });
  } finally {
    closeDecodedImage(effect);
  }
}

async function handleJob(msg: Exclude<CutinWorkerRequest, { kind: 'next_frame' | 'abort' }>): Promise<void> {
  const { jobId, archiveBlob, portraitBitmap, transform, echoColor } = msg;
  let slotCanvas: OffscreenCanvas | null = null;
  let tintCanvas: OffscreenCanvas | null = null;

  try {
    const built = buildSlotPair(portraitBitmap, transform, echoColor);
    slotCanvas = built.slotCanvas;
    tintCanvas = built.tintCanvas;

    const drawFrame = (ctx: Cutin2DContext, frameIndex: number) =>
      drawWorkerFrame(ctx, frameIndex, archiveBlob, slotCanvas!, tintCanvas!);

    if (msg.kind === 'export_webm') {
      const blob = await encodeTransparentWebm(
        msg.webmChoice,
        drawFrame,
        (frameIndex) => {
          postWorkerMessage({ kind: 'progress', jobId, frameIndex, total: CUTIN_META.frameCount });
        },
        createWorkerSurface,
      );
      const buffer = await blob.arrayBuffer();
      postWorkerMessage({ kind: 'done_blob', jobId, format: 'webm', buffer }, [buffer]);
      return;
    }

    if (msg.kind === 'export_apng') {
      const blob = await encodeTransparentApng(
        drawFrame,
        (frameIndex) => {
          postWorkerMessage({ kind: 'progress', jobId, frameIndex, total: CUTIN_META.frameCount });
        },
        createWorkerSurface,
      );
      const buffer = await blob.arrayBuffer();
      postWorkerMessage({ kind: 'done_blob', jobId, format: 'apng', buffer }, [buffer]);
      return;
    }

    // Streaming raw RGBA mode with per-frame backpressure so only one 6.5 MB frame is in flight
    const surface = new OffscreenCanvas(CUTIN_META.width, CUTIN_META.height);
    const ctx = surface.getContext('2d', { alpha: true, willReadFrequently: true });
    if (!ctx) {
      throw new Error('Worker 无法创建 Raw RGBA 渲染画布。');
    }

    try {
      for (let n = 0; n < CUTIN_META.frameCount; n++) {
        if (abortedJobs.has(jobId)) return;
        await drawFrame(ctx, n);
        const rgba = ctx.getImageData(0, 0, CUTIN_META.width, CUTIN_META.height).data;
        const rgbaBuffer = rgba.buffer;
        postWorkerMessage(
          {
            kind: 'raw_frame',
            jobId,
            frameIndex: n,
            total: CUTIN_META.frameCount,
            rgbaBuffer,
          },
          [rgbaBuffer],
        );

        const shouldContinue = await waitForNextFrameSignal(jobId);
        if (!shouldContinue) return;
      }
      postWorkerMessage({ kind: 'raw_done', jobId });
    } finally {
      surface.width = 1;
      surface.height = 1;
    }
  } catch (err) {
    postWorkerMessage({
      kind: 'error',
      jobId,
      message: err instanceof Error ? err.message : String(err),
    });
  } finally {
    rawWaiters.delete(jobId);
    abortedJobs.delete(jobId);
    closeDecodedImage(portraitBitmap);
    if (slotCanvas) {
      slotCanvas.width = 1;
      slotCanvas.height = 1;
    }
    if (tintCanvas) {
      tintCanvas.width = 1;
      tintCanvas.height = 1;
    }
  }
}

self.addEventListener('message', (event: MessageEvent<CutinWorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.kind === 'next_frame') {
    const waiter = rawWaiters.get(msg.jobId);
    if (waiter) {
      rawWaiters.delete(msg.jobId);
      waiter.resolve(true);
    }
    return;
  }

  if (msg.kind === 'abort') {
    abortedJobs.add(msg.jobId);
    const waiter = rawWaiters.get(msg.jobId);
    if (waiter) {
      rawWaiters.delete(msg.jobId);
      waiter.resolve(false);
    }
    return;
  }

  void handleJob(msg);
});
