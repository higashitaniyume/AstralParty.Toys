/**
 * Client-side orchestration for Cut-in Web Worker rendering and WebView2 CoreWebView2SharedBuffer
 * zero-Base64 binary transfers (file saves & raw RGBA streaming pipes to FFmpeg).
 */

import {
  post,
  releaseSharedBuffer,
  subscribeHostMessage,
  subscribeSharedBuffer,
} from '@/bridge/host';
import {
  CUTIN_META,
  createOffscreenCanvas,
  encodeTransparentApng,
  encodeTransparentWebm,
  readBlobArrayBuffer,
  type Cutin2DContext,
  type CutinTransform,
  type CutinWebmChoice,
} from './cutinEngine';
import type { CutinWorkerRequest, CutinWorkerResponse } from './cutinExport.worker';

const SHARED_BUFFER_TIMEOUT_MS = 30_000;
const PIPE_ACK_TIMEOUT_MS = 45_000;

let idSeq = 0;

function nextTransferId(prefix: string): string {
  idSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${idSeq}`;
}

/**
 * Returns true when the runtime supports dedicated module Workers, OffscreenCanvas,
 * and `createImageBitmap` for zero-jank background Cut-in rendering.
 */
export function canUseCutinWorker(): boolean {
  return (
    typeof globalThis.Worker === 'function' &&
    typeof globalThis.OffscreenCanvas === 'function' &&
    typeof globalThis.createImageBitmap === 'function'
  );
}

export interface CutinExportOptions {
  format: 'webm' | 'apng';
  archiveBlob: Blob;
  art: ImageBitmap | HTMLImageElement;
  transform: CutinTransform;
  echoColor: string;
  webmChoice?: CutinWebmChoice | null;
  renderMainThreadFrame: (ctx: Cutin2DContext, frameIndex: number) => Promise<void>;
  onProgress: (frameIndex: number) => void;
}

/**
 * Renders and encodes a 40-frame transparent WebM or APNG in a dedicated Web Worker
 * when supported, falling back cleanly to the main thread otherwise.
 */
export async function exportCutinBlob(options: CutinExportOptions): Promise<Blob> {
  const { format, archiveBlob, art, transform, echoColor, webmChoice, renderMainThreadFrame, onProgress } = options;

  if (canUseCutinWorker()) {
    try {
      const portraitBitmap = await createImageBitmap(art);
      const buffer = await runWorkerBlobJob(
        format === 'webm'
          ? {
              kind: 'export_webm',
              jobId: nextTransferId('cutin-webm'),
              archiveBlob,
              portraitBitmap,
              transform,
              echoColor,
              webmChoice: webmChoice!,
            }
          : {
              kind: 'export_apng',
              jobId: nextTransferId('cutin-apng'),
              archiveBlob,
              portraitBitmap,
              transform,
              echoColor,
            },
        onProgress,
      );
      return new Blob([buffer], { type: format === 'webm' ? 'video/webm' : 'image/png' });
    } catch {
      // Fallback transparently to main-thread encoder if Worker initialization is unavailable
    }
  }

  return format === 'webm'
    ? encodeTransparentWebm(webmChoice!, renderMainThreadFrame, onProgress)
    : encodeTransparentApng(renderMainThreadFrame, onProgress);
}

function runWorkerBlobJob(
  request: Extract<CutinWorkerRequest, { kind: 'export_webm' | 'export_apng' }>,
  onProgress: (frameIndex: number) => void,
): Promise<ArrayBuffer> {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./cutinExport.worker.ts', import.meta.url), { type: 'module' });
    } catch (err) {
      request.portraitBitmap.close();
      reject(err);
      return;
    }

    const cleanup = () => {
      worker.terminate();
    };

    worker.onmessage = (event: MessageEvent<CutinWorkerResponse>) => {
      const msg = event.data;
      if (!msg || msg.jobId !== request.jobId) return;
      if (msg.kind === 'progress') {
        onProgress(msg.frameIndex);
      } else if (msg.kind === 'done_blob') {
        cleanup();
        resolve(msg.buffer);
      } else if (msg.kind === 'error') {
        cleanup();
        reject(new Error(msg.message));
      }
    };

    worker.onerror = (event) => {
      cleanup();
      reject(new Error(event.message || '技能动画导出线程发生异常。'));
    };

    worker.postMessage(request, [request.portraitBitmap]);
  });
}

function waitForSharedBuffer(
  expectedKind: 'cutinSave' | 'cutinUsmPipe',
  expectedKey: 'transferId' | 'sessionId',
  expectedId: string,
): Promise<ArrayBuffer> {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      unsubBuf();
      unsubMsg();
      reject(new Error('等待共享内存缓冲区超时，请重试。'));
    }, SHARED_BUFFER_TIMEOUT_MS);

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      unsubBuf();
      unsubMsg();
      fn();
    };

    const unsubBuf = subscribeSharedBuffer((buffer, meta) => {
      if (meta.kind === expectedKind && meta[expectedKey] === expectedId) {
        finish(() => resolve(buffer));
      }
    });

    const unsubMsg = subscribeHostMessage((msg) => {
      if (msg.type === 'cutinSharedBufferError') {
        const matchId = expectedKey === 'transferId' ? msg.payload.transferId : msg.payload.sessionId;
        if (matchId === expectedId) {
          finish(() => reject(new Error(msg.payload.error || '共享内存分配失败。')));
        }
      }
    });
  });
}

/**
 * Transfers an exported WebM or APNG `Blob` to the WPF host via `CoreWebView2SharedBuffer`
 * without Base64 encoding or large JSON IPC payloads.
 */
export async function saveCutinBlobViaSharedBuffer(
  blob: Blob,
  fileName: string,
  format: 'webm' | 'apng',
): Promise<void> {
  const bytes = new Uint8Array(await readBlobArrayBuffer(blob));
  const transferId = nextTransferId('cutin-save');
  const waitBuffer = waitForSharedBuffer('cutinSave', 'transferId', transferId);

  post({
    type: 'cutinSaveAlloc',
    transferId,
    fileName,
    format,
    byteLength: bytes.byteLength,
  });

  let sharedBuf: ArrayBuffer | null = null;
  try {
    sharedBuf = await waitBuffer;
    if (sharedBuf.byteLength < bytes.byteLength) {
      throw new Error('宿主分配的共享缓冲区长度不足。');
    }
    new Uint8Array(sharedBuf, 0, bytes.byteLength).set(bytes);
    releaseSharedBuffer(sharedBuf);
    sharedBuf = null;
    post({ type: 'cutinSaveCommit', transferId });
  } catch (err) {
    if (sharedBuf) {
      releaseSharedBuffer(sharedBuf);
    }
    post({ type: 'cutinSaveAbort', transferId });
    throw err;
  }
}

export interface CutinRawPipeOptions {
  packId: string;
  heroId: number;
  skinItemId: number;
  videoKey: string;
  quality: 'compact' | 'standard' | 'high';
  archiveBlob: Blob;
  art: ImageBitmap | HTMLImageElement;
  transform: CutinTransform;
  echoColor: string;
  renderMainThreadFrame: (ctx: Cutin2DContext, frameIndex: number) => Promise<void>;
  onFrameSent: (frameIndex: number, total: number) => void;
}

function waitForPipeAck(sessionId: string, expectedFrame: number): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      unsub();
      reject(new Error(`第 ${expectedFrame + 1} 帧传输超时。`));
    }, PIPE_ACK_TIMEOUT_MS);

    const unsub = subscribeHostMessage((msg) => {
      if (msg.type !== 'cutinUsmPipeAck') return;
      if (msg.payload.sessionId !== sessionId || msg.payload.frameIndex !== expectedFrame) return;
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      unsub();
      if (msg.payload.ok) {
        resolve();
      } else {
        reject(new Error(msg.payload.error || '写入流式编码帧失败。'));
      }
    });
  });
}

async function streamFramesFromSource(
  options: CutinRawPipeOptions,
  onFrame: (frameIndex: number, total: number, rgba: Uint8Array) => Promise<void>,
): Promise<void> {
  if (canUseCutinWorker()) {
    const portraitBitmap = await createImageBitmap(options.art);
    const jobId = nextTransferId('cutin-raw');
    await new Promise<void>((resolve, reject) => {
      let worker: Worker;
      try {
        worker = new Worker(new URL('./cutinExport.worker.ts', import.meta.url), { type: 'module' });
      } catch (err) {
        portraitBitmap.close();
        reject(err);
        return;
      }

      let finished = false;
      const fail = (err: unknown) => {
        if (finished) return;
        finished = true;
        try {
          worker.postMessage({ kind: 'abort', jobId } satisfies CutinWorkerRequest);
        } catch {
          // ignore
        }
        worker.terminate();
        reject(err instanceof Error ? err : new Error(String(err)));
      };

      worker.onmessage = (event: MessageEvent<CutinWorkerResponse>) => {
        const msg = event.data;
        if (!msg || msg.jobId !== jobId) return;
        if (msg.kind === 'raw_frame') {
          void onFrame(msg.frameIndex, msg.total, new Uint8Array(msg.rgbaBuffer))
            .then(() => {
              if (!finished) {
                worker.postMessage({ kind: 'next_frame', jobId } satisfies CutinWorkerRequest);
              }
            })
            .catch(fail);
        } else if (msg.kind === 'raw_done') {
          if (finished) return;
          finished = true;
          worker.terminate();
          resolve();
        } else if (msg.kind === 'error') {
          fail(new Error(msg.message));
        }
      };

      worker.onerror = (event) => {
        fail(new Error(event.message || '技能动画渲染线程发生异常。'));
      };

      const startReq: CutinWorkerRequest = {
        kind: 'stream_raw_rgba',
        jobId,
        archiveBlob: options.archiveBlob,
        portraitBitmap,
        transform: options.transform,
        echoColor: options.echoColor,
      };
      worker.postMessage(startReq, [portraitBitmap]);
    });
    return;
  }

  // Main-thread fallback when Worker/OffscreenCanvas is not available
  const surface = createOffscreenCanvas(CUTIN_META.width, CUTIN_META.height);
  const ctx = surface.getContext('2d', { alpha: true, willReadFrequently: true });
  if (!ctx) throw new Error('无法创建 2D 渲染画布。');
  try {
    for (let n = 0; n < CUTIN_META.frameCount; n++) {
      await options.renderMainThreadFrame(ctx, n);
      const rgba = ctx.getImageData(0, 0, CUTIN_META.width, CUTIN_META.height).data;
      await onFrame(n, CUTIN_META.frameCount, new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength));
    }
  } finally {
    surface.width = 1;
    surface.height = 1;
  }
}

/**
 * Streams 40 raw 1504×1080 RGBA frames through ONE reusable `CoreWebView2SharedBuffer`
 * directly into C# FFmpeg `pipe:0` to produce a dual-stream transparent `.usm` without
 * intermediate APNG encoding or Base64 serialization.
 */
export async function applyCutinViaRawRgbaPipe(options: CutinRawPipeOptions): Promise<void> {
  const sessionId = nextTransferId('cutin-pipe');
  const waitBuffer = waitForSharedBuffer('cutinUsmPipe', 'sessionId', sessionId);

  post({
    type: 'cutinUsmPipeStart',
    sessionId,
    packId: options.packId,
    heroId: options.heroId,
    skinItemId: options.skinItemId,
    videoKey: options.videoKey,
    quality: options.quality,
    width: CUTIN_META.width,
    height: CUTIN_META.height,
    fps: CUTIN_META.fps,
    frameCount: CUTIN_META.frameCount,
    posterFrameIndex: CUTIN_META.defaultPreviewFrame,
  });

  let sharedBuf: ArrayBuffer | null = null;
  try {
    sharedBuf = await waitBuffer;
    const expectedBytes = CUTIN_META.width * CUTIN_META.height * 4;
    if (sharedBuf.byteLength < expectedBytes) {
      throw new Error('共享帧缓冲区尺寸不足。');
    }
    const sharedView = new Uint8Array(sharedBuf, 0, expectedBytes);

    await streamFramesFromSource(options, async (frameIndex, total, rgba) => {
      if (rgba.byteLength !== expectedBytes) {
        throw new Error(`第 ${frameIndex + 1} 帧像素大小异常。`);
      }
      sharedView.set(rgba);
      const ackPromise = waitForPipeAck(sessionId, frameIndex);
      post({ type: 'cutinUsmPipeFrame', sessionId, frameIndex });
      await ackPromise;
      options.onFrameSent(frameIndex, total);
    });

    releaseSharedBuffer(sharedBuf);
    sharedBuf = null;
    post({ type: 'cutinUsmPipeFinish', sessionId });
  } catch (err) {
    if (sharedBuf) {
      releaseSharedBuffer(sharedBuf);
    }
    post({ type: 'cutinUsmPipeAbort', sessionId });
    throw err;
  }
}
