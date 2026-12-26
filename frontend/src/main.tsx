import { StrictMode, useEffect, useState, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/layers.css';
import '@/styles/tokens.css';
import '@/styles/base.css';
import '@/styles/layout.css';
import '@/styles/primitives.css';
import '@/styles/overlays.css';
import '@/styles/forms.css';
import { post } from '@/bridge/host';
import type { AppLanguage } from '@/bridge/protocol';
import { loadLanguageCatalog, resolveLanguage } from '@/i18n/engine';

interface BootProgressState {
  percent: number;
  detail: string;
  error?: string;
}

function readInitialLanguagePref(): AppLanguage {
  try {
    const stored = localStorage.getItem('appLanguage');
    if (
      stored === 'zh-Hans' ||
      stored === 'zh-Hant' ||
      stored === 'en' ||
      stored === 'ja' ||
      stored === 'auto'
    ) {
      return stored;
    }
  } catch {
    // ignore storage access failure
  }
  return 'auto';
}

function reportBootProgress(
  setProgress: (next: BootProgressState) => void,
  percent: number,
  detail: string,
): void {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  setProgress({ percent: clamped, detail });
  post({ type: 'bootProgress', percent: clamped, detail });
}

/**
 * Startup entry that eagerly preloads the active i18n catalog and ALL application pages,
 * sub-tabs, modals, charts, and Markdown engines upfront behind a determinate progress bar,
 * so subsequent in-app navigation is 100% synchronous with zero lazy-loading latency.
 */
function StartupBootstrapper() {
  const [AppComponent, setAppComponent] = useState<ComponentType | null>(null);
  const [progress, setProgress] = useState<BootProgressState>({
    percent: 15,
    detail: '正在加载界面与语言资源…',
  });

  useEffect(() => {
    let cancelled = false;

    async function boot() {
      try {
        const lang = resolveLanguage(readInitialLanguagePref());
        reportBootProgress(setProgress, 20, '正在加载多语言词典…');
        const langPromise = loadLanguageCatalog(lang);

        reportBootProgress(setProgress, 45, '正在加载全部页面与组件模块…');
        const appPromise = import('./App');

        await langPromise;
        if (cancelled) return;
        reportBootProgress(setProgress, 72, '正在初始化工作台与图表面板…');

        const { App } = await appPromise;
        if (cancelled) return;
        reportBootProgress(setProgress, 92, '正在启动主界面…');

        setAppComponent(() => App);
      } catch (err) {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : String(err);
        console.error('[boot] Failed to preload application modules:', err);
        setProgress({
          percent: 100,
          detail: '启动加载失败，请重试或重启程序。',
          error: message,
        });
      }
    }

    void boot();
    return () => {
      cancelled = true;
    };
  }, []);

  if (AppComponent) {
    return <AppComponent />;
  }

  return (
    <div className="v2-boot-screen" role="status" aria-live="polite" aria-busy={!progress.error}>
      <div className="v2-boot-card">
        <img
          className="v2-boot-logo"
          src="./images/UT_AccountHeadShot_70902.webp"
          alt="AstralParty.Toys"
          width={56}
          height={56}
        />
        <div className="v2-boot-title">AstralParty.Toys</div>
        <div
          className="v2-boot-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress.percent}
          aria-label="启动加载进度"
        >
          <div className="v2-boot-fill" style={{ width: `${progress.percent}%` }} />
        </div>
        <div className="v2-boot-meta">
          <span>{progress.detail}</span>
          <span className="v2-boot-pct">{progress.percent}%</span>
        </div>
        {progress.error ? (
          <div className="v2-boot-err">
            <span>{progress.error}</span>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => window.location.reload()}
            >
              重新加载
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StartupBootstrapper />
  </StrictMode>,
);
