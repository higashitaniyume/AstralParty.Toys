import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  dispatchHostMessage,
  supportsSharedBufferTransfer,
  type WebViewSharedBufferEvent,
} from '@/bridge/host';
import type { ClientMessage } from '@/bridge/protocol';
import * as cutinEngine from '@/features/skins/cutinEngine';
import {
  applyCutinViaRawRgbaPipe,
  saveCutinBlobViaSharedBuffer,
} from '@/features/skins/cutinWorkerClient';
import { SkinsCutinTab } from '@/features/skins/SkinsCutinTab';
import { I18nProvider } from '@/i18n/context';

describe('Phase 7: Cut-in SharedBuffer transfers, raw RGBA pipe, and rAF-coalesced drag', () => {
  afterEach(() => {
    delete (window as { chrome?: unknown }).chrome;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function installSharedBufferWebViewMock() {
    const posted: ClientMessage[] = [];
    const released: ArrayBuffer[] = [];
    const sbListeners = new Set<(event: WebViewSharedBufferEvent) => void>();

    (window as { chrome?: unknown }).chrome = {
      webview: {
        postMessage: (msg: ClientMessage) => {
          posted.push(msg);
        },
        releaseBuffer: (buf: ArrayBuffer) => {
          released.push(buf);
        },
        addEventListener: (type: string, listener: (event: WebViewSharedBufferEvent) => void) => {
          if (type === 'sharedbufferreceived') {
            sbListeners.add(listener);
          }
        },
        removeEventListener: (type: string, listener: (event: WebViewSharedBufferEvent) => void) => {
          if (type === 'sharedbufferreceived') {
            sbListeners.delete(listener);
          }
        },
      },
    };

    const emitSharedBuffer = (buffer: ArrayBuffer, additionalData: Record<string, unknown>) => {
      const event: WebViewSharedBufferEvent = {
        getBuffer: () => buffer,
        additionalData,
      };
      for (const listener of sbListeners) {
        listener(event);
      }
    };

    return { posted, released, emitSharedBuffer };
  }

  it('transfers WebM/APNG bytes via CoreWebView2SharedBuffer without Base64 encoding', async () => {
    const { posted, released, emitSharedBuffer } = installSharedBufferWebViewMock();
    expect(supportsSharedBufferTransfer()).toBe(true);

    const payloadBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6]);
    const blob = new Blob([payloadBytes], { type: 'image/png' });
    // Polyfill Blob.arrayBuffer for jsdom if needed
    if (typeof blob.arrayBuffer !== 'function') {
      Object.defineProperty(blob, 'arrayBuffer', {
        value: async () => payloadBytes.buffer,
      });
    }

    const savePromise = saveCutinBlobViaSharedBuffer(blob, 'hero-技能动画.png', 'apng');

    await vi.waitFor(() => {
      expect(posted).toHaveLength(1);
    });
    const allocMsg = posted[0] as Extract<ClientMessage, { type: 'cutinSaveAlloc' }>;
    expect(allocMsg.type).toBe('cutinSaveAlloc');
    expect(allocMsg.byteLength).toBe(payloadBytes.byteLength);
    expect(allocMsg.format).toBe('apng');

    const sharedBuffer = new ArrayBuffer(allocMsg.byteLength);
    emitSharedBuffer(sharedBuffer, { kind: 'cutinSave', transferId: allocMsg.transferId });

    await savePromise;

    expect(Array.from(new Uint8Array(sharedBuffer))).toEqual(Array.from(payloadBytes));
    expect(released).toEqual([sharedBuffer]);
    expect(posted[1]).toEqual({ type: 'cutinSaveCommit', transferId: allocMsg.transferId });
  });

  it('aborts SharedBuffer save cleanly when host reports an allocation error', async () => {
    const { posted } = installSharedBufferWebViewMock();
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'video/webm' });

    const savePromise = saveCutinBlobViaSharedBuffer(blob, 'bad.webm', 'webm');
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    const allocMsg = posted[0] as Extract<ClientMessage, { type: 'cutinSaveAlloc' }>;

    dispatchHostMessage({
      type: 'cutinSharedBufferError',
      payload: { transferId: allocMsg.transferId, error: '体积超限' },
    });

    await expect(savePromise).rejects.toThrow('体积超限');
    expect(posted).toContainEqual({ type: 'cutinSaveAbort', transferId: allocMsg.transferId });
  });

  it('streams all 40 raw RGBA frames across one reusable SharedBuffer with per-frame acks', async () => {
    const { posted, released, emitSharedBuffer } = installSharedBufferWebViewMock();

    const frameByteLength = cutinEngine.CUTIN_META.width * cutinEngine.CUTIN_META.height * 4;
    const fakeFrame = new Uint8ClampedArray(frameByteLength);
    fakeFrame[0] = 0xaa;
    fakeFrame[3] = 0xff;

    const fakeCanvas = {
      width: cutinEngine.CUTIN_META.width,
      height: cutinEngine.CUTIN_META.height,
      getContext: () => ({
        getImageData: () => ({ data: fakeFrame }),
      }),
    } as unknown as HTMLCanvasElement;

    vi.spyOn(cutinEngine, 'createOffscreenCanvas').mockReturnValue(fakeCanvas);

    // Auto-ack each posted cutinUsmPipeFrame as soon as it arrives
    const originalPost = window.chrome!.webview!.postMessage;
    window.chrome!.webview!.postMessage = (rawMsg: unknown) => {
      const msg = rawMsg as ClientMessage;
      originalPost(msg);
      if (msg.type === 'cutinUsmPipeFrame') {
        queueMicrotask(() => {
          dispatchHostMessage({
            type: 'cutinUsmPipeAck',
            payload: { sessionId: msg.sessionId, frameIndex: msg.frameIndex, ok: true },
          });
        });
      }
    };

    const sentFrames: number[] = [];
    const pipePromise = applyCutinViaRawRgbaPipe({
      packId: 'Pack.One',
      heroId: 101,
      skinItemId: 100101001,
      videoKey: 'VSkill_101',
      quality: 'standard',
      archiveBlob: new Blob([]),
      art: { width: 100, height: 100 } as unknown as HTMLImageElement,
      transform: { scalePct: 100, x: 0, y: 0 },
      echoColor: '#cb315d',
      renderMainThreadFrame: async () => {},
      onFrameSent: (idx) => sentFrames.push(idx),
    });

    await vi.waitFor(() => expect(posted).toHaveLength(1));
    const startMsg = posted[0] as Extract<ClientMessage, { type: 'cutinUsmPipeStart' }>;
    expect(startMsg.type).toBe('cutinUsmPipeStart');
    expect(startMsg.frameCount).toBe(40);
    expect(startMsg.width).toBe(1504);
    expect(startMsg.height).toBe(1080);

    const sharedBuffer = new ArrayBuffer(frameByteLength);
    emitSharedBuffer(sharedBuffer, { kind: 'cutinUsmPipe', sessionId: startMsg.sessionId });

    await pipePromise;

    expect(sentFrames).toHaveLength(40);
    expect(new Uint8Array(sharedBuffer)[0]).toBe(0xaa);
    expect(released).toEqual([sharedBuffer]);
    expect(posted[posted.length - 1]).toEqual({
      type: 'cutinUsmPipeFinish',
      sessionId: startMsg.sessionId,
    });
  });

  it('coalesces rapid canvas pointermove events onto a single rAF frame during Cut-in drag', async () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: FrameRequestCallback) => {
        rafQueue.push(cb);
        return rafQueue.length;
      }),
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('effects.zip')) {
          return new Response(new Uint8Array(cutinEngine.CUTIN_META.archiveBytes), { status: 200 });
        }
        return new Response(new Uint8Array([0x52, 0x49, 0x46, 0x46]), { status: 200 });
      }),
    );
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({ width: 500, height: 700, close: vi.fn() })),
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      return {
        canvas: this,
        save: vi.fn(),
        restore: vi.fn(),
        resetTransform: vi.fn(),
        clearRect: vi.fn(),
        fillRect: vi.fn(),
        scale: vi.fn(),
        translate: vi.fn(),
        rotate: vi.fn(),
        drawImage: vi.fn(),
        globalCompositeOperation: 'source-over',
        globalAlpha: 1,
        fillStyle: '',
        imageSmoothingQuality: 'high',
      } as unknown as CanvasRenderingContext2D;
    });
    const refreshSpy = vi.spyOn(cutinEngine, 'refreshSlotCanvases');

    render(
      <I18nProvider>
        <SkinsCutinTab onManageGames={() => {}} />
      </I18nProvider>,
    );
    await screen.findByText(/默认测试立绘 · 500 × 700/);
    refreshSpy.mockClear();

    const canvas = screen.getByLabelText(/透明底技能动画预览/) as HTMLCanvasElement;
    canvas.setPointerCapture = vi.fn();
    canvas.hasPointerCapture = vi.fn(() => true);
    canvas.releasePointerCapture = vi.fn();
    Object.defineProperty(canvas, 'getBoundingClientRect', {
      value: () => ({ left: 0, top: 0, width: 752, height: 540, right: 752, bottom: 540 }),
    });

    const dispatchPointer = (
      type: 'pointerdown' | 'pointermove' | 'pointerup',
      coords: { clientX: number; clientY: number },
    ) => {
      const ev = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: coords.clientX,
        clientY: coords.clientY,
      });
      Object.defineProperty(ev, 'pointerId', { value: 1 });
      fireEvent(canvas, ev);
    };

    dispatchPointer('pointerdown', { clientX: 100, clientY: 100 });
    dispatchPointer('pointermove', { clientX: 120, clientY: 110 });
    dispatchPointer('pointermove', { clientX: 140, clientY: 120 });
    dispatchPointer('pointermove', { clientX: 180, clientY: 130 });

    // Before rAF fires, none of the 3 rapid pointermove events triggered synchronous 1400x1700 redraws
    expect(refreshSpy).toHaveBeenCalledTimes(0);
    expect(rafQueue).toHaveLength(1);

    act(() => {
      rafQueue[0]!(performance.now());
    });

    // Only ONE coalesced slot canvas redraw occurs for all 3 pointermove events
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    dispatchPointer('pointerup', { clientX: 180, clientY: 130 });
  });
});
