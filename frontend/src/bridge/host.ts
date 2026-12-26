import type { ClientMessage, HostMessage } from './protocol';

/** Event dispatched by WebView2 when the host posts a CoreWebView2SharedBuffer to script. */
export interface WebViewSharedBufferEvent {
  getBuffer(): ArrayBuffer;
  additionalData?: unknown;
}

interface WebViewBridge {
  postMessage(message: unknown): void;
  postMessageWithAdditionalObjects?(message: unknown, additionalObjects: unknown[]): void;
  releaseBuffer?(buffer: ArrayBuffer): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<HostMessage>) => void): void;
  addEventListener(
    type: 'sharedbufferreceived',
    listener: (event: WebViewSharedBufferEvent) => void,
  ): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent<HostMessage>) => void): void;
  removeEventListener(
    type: 'sharedbufferreceived',
    listener: (event: WebViewSharedBufferEvent) => void,
  ): void;
}

declare global {
  interface Window {
    chrome?: {
      webview?: WebViewBridge;
    };
  }
}

export type HostMessageListener = (msg: HostMessage) => void;
export type SharedBufferListener = (buffer: ArrayBuffer, additionalData: Record<string, unknown>) => void;

const listeners = new Set<HostMessageListener>();
const sharedBufferListeners = new Set<SharedBufferListener>();
let initialized = false;
let boundSharedBufferBridge: WebViewBridge | null = null;

const TOAST_REWRITES: ReadonlyArray<[RegExp, string]> = [
  [/^加载器已安装到游戏目录[\s\S]*/, '加载器和内置模组装好了，启动游戏后生效。'],
  [/^加载器文件已写入游戏目录[\s\S]*/, '加载器和内置模组装好了，重启游戏后生效。'],
  [/这个目录里没有检测到游戏主程序[\s\S]*/, '这个文件夹里没找到游戏。请选择游戏 exe 所在的那个文件夹。'],
  [/这个目录已经不在了，或里面没有 AstralParty\*\.exe。/, '这个文件夹已经不在了，或者里面没有游戏。'],
  [/尚未选择有效的游戏目录，请先(在「模组管理」里选择|自动检测或手动选择)。/, '还没有可用的游戏目录，请先到「设置 → 游戏目录」里添加。'],
  [/未能识别游戏目录，请先在「模组管理」里选择游戏目录。/, '还没有可用的游戏目录，请先到「设置 → 游戏目录」里添加。'],
  [/自动检测未找到游戏目录，请点「选择…」手动指定。/, '自动检测没找到游戏目录，请到「设置 → 游戏目录」里添加。'],
  [/如确定要覆盖，请勾选「允许覆盖其它 version\.dll」。/, '如确定要覆盖，请用模组页「高级操作 → 覆盖安装」。'],
  [/如确定要降级，请勾选「允许降级安装较旧的加载器」；/, '如确定要降级，请到模组页「高级操作」里操作；'],
  [/如确认要删除请勾选「[^」]*」。?/, '如确认要删除，请用模组页「高级操作 → 强制卸载」。'],
];

export function rewriteHostToast(raw: unknown): string {
  return TOAST_REWRITES.reduce((s, [from, to]) => s.replace(from, to), String(raw ?? ''));
}

export function isWebViewHost(): boolean {
  return Boolean(window.chrome?.webview);
}

/**
 * Returns true when running inside a WebView2 host that supports `CoreWebView2SharedBuffer`
 * zero-copy binary transfers (`sharedbufferreceived` + `releaseBuffer`).
 */
export function supportsSharedBufferTransfer(): boolean {
  const webview = window.chrome?.webview;
  return Boolean(
    webview &&
      typeof webview.addEventListener === 'function' &&
      typeof webview.releaseBuffer === 'function',
  );
}

function parseAdditionalData(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

const handleSharedBufferEvent = (event: WebViewSharedBufferEvent): void => {
  const buffer = event.getBuffer();
  const meta = parseAdditionalData(event.additionalData);
  for (const listener of sharedBufferListeners) {
    listener(buffer, meta);
  }
};

function ensureSharedBufferBridgeBound(): void {
  const webview = window.chrome?.webview;
  if (!webview || webview === boundSharedBufferBridge) return;
  if (typeof webview.addEventListener !== 'function') return;
  boundSharedBufferBridge = webview;
  webview.addEventListener('sharedbufferreceived', handleSharedBufferEvent);
}

export function dispatchHostMessage(msg: HostMessage): void {
  for (const listener of listeners) {
    listener(msg);
  }
}

export function subscribeHostMessage(listener: HostMessageListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Subscribes to `CoreWebView2SharedBuffer` buffers delivered from the WPF host.
 */
export function subscribeSharedBuffer(listener: SharedBufferListener): () => void {
  ensureSharedBufferBridgeBound();
  sharedBufferListeners.add(listener);
  return () => {
    sharedBufferListeners.delete(listener);
  };
}

/**
 * Releases the script-side mapping of a WebView2 shared memory buffer once writing is complete.
 */
export function releaseSharedBuffer(buffer: ArrayBuffer): void {
  window.chrome?.webview?.releaseBuffer?.(buffer);
}

export function initializeHostBridge(): void {
  if (initialized) return;
  initialized = true;

  const webview = window.chrome?.webview;
  if (webview) {
    webview.addEventListener('message', (event) => {
      const msg = event.data;
      if (msg && typeof msg.type === 'string') {
        dispatchHostMessage(msg);
      }
    });
    ensureSharedBufferBridgeBound();
  }
}

export function post(message: ClientMessage): void {
  const webview = window.chrome?.webview;
  if (webview) {
    webview.postMessage(message);
    return;
  }
  if (import.meta.env.DEV && import.meta.env.MODE !== 'test') {
    void import('./mockHost').then(({ handleMockMessage }) => {
      if (typeof window !== 'undefined') {
        handleMockMessage(message, dispatchHostMessage);
      }
    });
  }
}

export function postWithFiles(message: ClientMessage, files: File[]): void {
  const webview = window.chrome?.webview;
  if (webview && typeof webview.postMessageWithAdditionalObjects === 'function' && files.length > 0) {
    webview.postMessageWithAdditionalObjects(message, files);
    return;
  }
  post(message);
}
