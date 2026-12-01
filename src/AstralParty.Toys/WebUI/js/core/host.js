// core/host.js - WebView host bridge
const host = window.chrome?.webview;

const post = message => host?.postMessage(message);

(() => {
  const MAX_CLIENT_ERROR_REPORTS = 50;
  const DEDUPE_WINDOW_MS = 10_000;
  const recentErrors = new Map();
  let totalReported = 0;

  function activePageName() {
    try {
      return document.querySelector('.page.active')?.id
        || document.querySelector('.nav-crumb-btn.active')?.dataset?.page
        || '';
    } catch {
      return '';
    }
  }

  function reportClientError(kind, payload) {
    try {
      if (!host || totalReported >= MAX_CLIENT_ERROR_REPORTS) return;
      const message = String(payload.message || 'Unknown error').slice(0, 500);
      const source = String(payload.source || '').slice(0, 260);
      const line = Number(payload.line) || 0;
      const column = Number(payload.column) || 0;
      const key = `${kind}|${message}|${source}|${line}|${column}`;
      const now = Date.now();
      const last = recentErrors.get(key);
      if (last && now - last < DEDUPE_WINDOW_MS) return;

      recentErrors.set(key, now);
      if (recentErrors.size > 100) {
        const oldestKey = recentErrors.keys().next().value;
        if (oldestKey !== undefined) recentErrors.delete(oldestKey);
      }
      totalReported += 1;

      post({
        type: 'clientError',
        kind,
        message,
        source,
        line,
        column,
        stack: String(payload.stack || '').slice(0, 2000),
        page: activePageName()
      });
    } catch {
      // 上报自身绝不能二次抛出异常
    }
  }

  window.addEventListener('error', event => {
    reportClientError('uncaughtError', {
      message: event.message || event.error?.message || 'Script error',
      source: event.filename || '',
      line: event.lineno || 0,
      column: event.colno || 0,
      stack: event.error?.stack || ''
    });
  });

  window.addEventListener('unhandledrejection', event => {
    const reason = event.reason;
    let message;
    let stack = '';
    if (reason instanceof Error) {
      message = reason.message || reason.name || 'Unhandled promise rejection';
      stack = reason.stack || '';
    } else if (typeof reason === 'string') {
      message = reason;
    } else {
      try {
        message = JSON.stringify(reason);
      } catch {
        message = String(reason);
      }
    }
    reportClientError('unhandledRejection', {
      message: message || 'Unhandled promise rejection',
      stack
    });
  });
})();
