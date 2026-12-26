import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearI18nCaches,
  loadLanguageCatalog,
  registerLanguageCatalog,
  translateKey,
  translateSource,
  type LanguageCatalogData,
} from '@/i18n/engine';
import { dispatchHostMessage, rewriteHostToast } from '@/bridge/host';
import { registerCoreHostHandlers } from '@/stores/hostRouter';
import { useSettingsStore } from '@/features/settings/settingsStore';
import { useAppStore } from '@/stores/appStore';
import { App } from '@/App';
import { RelicBadge } from '@/features/replays/replayHelpers';
import { SettingsMediaTab } from '@/features/settings/SettingsMediaTab';
import { SkinsPage } from '@/features/skins/SkinsPage';
import { I18nProvider } from '@/i18n/context';
import { Tooltip, TooltipProvider } from '@/ui/Tooltip';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const publicI18nDir = path.resolve(testDir, '../../public/i18n');
const readCatalog = (lang: string): LanguageCatalogData =>
  JSON.parse(readFileSync(path.join(publicI18nDir, `${lang}.json`), 'utf8')) as LanguageCatalogData;
const baseCss = readFileSync(path.resolve(testDir, '../styles/base.css'), 'utf8').replace(/\r\n/g, '\n');
const formsCss = readFileSync(path.resolve(testDir, '../styles/forms.css'), 'utf8').replace(/\r\n/g, '\n');

describe('i18n catalogs and engine', () => {
  it('keeps identical key sets across all 4 externalized language JSON files', () => {
    const zhHans = readCatalog('zh-Hans');
    const baseKeys = Object.keys(zhHans.dicts).sort();
    expect(baseKeys.length).toBeGreaterThan(800);
    expect(zhHans.sources).toBeUndefined();
    expect(zhHans.templates).toBeUndefined();
    for (const lang of ['zh-Hant', 'en', 'ja'] as const) {
      const cat = readCatalog(lang);
      expect(Object.keys(cat.dicts).sort()).toEqual(baseKeys);
    }
  });

  it('keeps identical key sets across source catalogs and translates templates with LRU caching', () => {
    const en = readCatalog('en');
    const zhHant = readCatalog('zh-Hant');
    const ja = readCatalog('ja');
    const enKeys = Object.keys(en.sources ?? {}).sort();
    expect(enKeys.length).toBeGreaterThan(1500);
    expect(Object.keys(zhHant.sources ?? {}).sort()).toEqual(enKeys);
    expect(Object.keys(ja.sources ?? {}).sort()).toEqual(enKeys);
    expect((en.templates ?? []).length).toBeGreaterThan(500);

    expect(translateKey('en', 'nav.mods')).not.toBe('nav.mods');
    expect(translateKey('en', 'workshop.reinstall_version', { version: '$&$$1.0' })).toContain(
      'v$&$$1.0',
    );
    expect(translateSource('en', '战损立绘')).toBeTruthy();
    const first = translateSource('en', '市场最新版本：1.2.3');
    expect(first).toContain('1.2.3');
    // Second call hits bounded LRU cache and returns identical result
    expect(translateSource('en', '市场最新版本：1.2.3')).toBe(first);
    clearI18nCaches();
    expect(translateSource('en', '市场最新版本：1.2.3')).toBe(first);
  });

  it('loads externalized JSON catalog via fetch when forced and deduplicates in-flight requests', async () => {
    const originalEn = readCatalog('en');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ dicts: { 'nav.mods': 'Custom Mods' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    try {
      const loaded = await loadLanguageCatalog('en', { force: true });
      expect(fetchSpy).toHaveBeenCalledWith('./i18n/en.json', { cache: 'no-cache' });
      expect(loaded.dicts['nav.mods']).toBe('Custom Mods');
      expect(translateKey('en', 'nav.mods')).toBe('Custom Mods');
    } finally {
      fetchSpy.mockRestore();
      registerLanguageCatalog('en', originalEn);
    }
  });

  it('batches toysLogsBatch host messages into settingsStore in a single update', () => {
    useSettingsStore.getState().clearLogs();
    const unsubRouter = registerCoreHostHandlers(() => {});
    const sub = vi.fn();
    const unsub = useSettingsStore.subscribe(sub);
    try {
      act(() => {
        dispatchHostMessage({
          type: 'toysLogsBatch',
          payload: {
            lines: [
              { level: 'info', message: 'batch line 1' },
              { level: 'warn', message: 'batch line 2' },
            ],
          },
        });
      });
      expect(sub).toHaveBeenCalledTimes(1);
      expect(useSettingsStore.getState().logs.map((l) => l.message)).toEqual([
        'batch line 1',
        'batch line 2',
      ]);
    } finally {
      unsub();
      unsubRouter();
      useSettingsStore.getState().clearLogs();
    }
  });

  it('renders localized copy in SettingsMediaTab, RelicBadge, and SkinsPage', () => {
    try {
      localStorage.setItem('appLanguage', 'en');
      const { unmount } = render(
        <I18nProvider>
          <SettingsMediaTab />
          <RelicBadge relic={{}} />
          <SkinsPage />
        </I18nProvider>,
      );

      expect(screen.getByText('FFmpeg Media Tools')).toBeInTheDocument();
      expect(screen.getByText('Unknown Relic')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Overview' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Home Background' })).toBeInTheDocument();
      unmount();

      localStorage.setItem('appLanguage', 'zh-Hant');
      render(
        <I18nProvider>
          <SettingsMediaTab />
          <SkinsPage />
        </I18nProvider>,
      );

      expect(screen.getByText('FFmpeg 媒體轉檔工具')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: '主頁背景' })).toBeInTheDocument();
    } finally {
      localStorage.clear();
    }
  });
});

describe('host toast rewrites', () => {
  it('rewrites legacy loader install and directory messages for v2 users', () => {
    expect(rewriteHostToast('加载器已安装到游戏目录 D:/Game')).toBe(
      '加载器和内置模组装好了，启动游戏后生效。',
    );
    expect(rewriteHostToast('尚未选择有效的游戏目录，请先在「模组管理」里选择。')).toBe(
      '还没有可用的游戏目录，请先到「设置 → 游戏目录」里添加。',
    );
    expect(rewriteHostToast('普通提示')).toBe('普通提示');
  });
});

describe('AppShell, Sidebar, TargetGuard and ConfirmDeleteDialog', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('appLanguage', 'zh-Hans');
    useAppStore.setState({
      currentPage: 'home',
      hiddenSidebarPages: ['hub'],
      targetChanged: null,
      confirmDelete: { open: false, title: '', lines: [], okLabel: '删除' },
    });
  });

  it('hides hub by default in sidebar and toggles theme cleanly', () => {
    render(<App />);
    expect(document.querySelector('[data-page="home"]')).toBeInTheDocument();
    expect(document.querySelector('[data-page="hub"]')).not.toBeInTheDocument();

    const themeBtn = document.getElementById('v2ThemeBtn')!;
    expect(themeBtn).toBeInTheDocument();
    act(() => {
      themeBtn.click();
    });
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('shows TargetGuardNotice when active target is mobile', () => {
    useAppStore.setState({
      targetChanged: {
        kind: 'mobile',
        targetId: 'android:abc123',
        deviceLabel: 'Pixel 8',
        deviceKind: 'android',
        serial: 'abc123',
        appId: 'com.feimo.astralparty',
        online: true,
        unsupported: ['launchGame', 'modProfiles'],
      },
    });
    render(<App />);
    expect(document.getElementById('targetNotice')).toHaveTextContent('Pixel 8');
    expect(screen.getByRole('button', { name: '切回本机' })).toBeInTheDocument();
  });

  it('keeps destructive confirmation button locked for 500ms', () => {
    vi.useFakeTimers();
    try {
      render(<App />);
      const onConfirm = vi.fn();
      act(() => {
        useAppStore.getState().openConfirmDelete({
          title: '删除测试项目？',
          lines: ['将移至回收站'],
          onConfirm,
        });
      });

      const deleteBtn = screen.getByRole('button', { name: '删除' });
      expect(deleteBtn).toBeDisabled();

      act(() => {
        vi.advanceTimersByTime(550);
      });
      expect(deleteBtn).not.toBeDisabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears animation-name under reduced motion so Radix tooltips unmount on close', () => {
    // Regression guard: setting only animation-duration: 0s without animation-name: none
    // leaves Radix Presence stuck in unmountSuspended waiting for animationend forever.
    const bodyReduceBlock = baseCss.match(/body\.reduce-motion \*,[\s\S]*?\}/)?.[0] ?? '';
    expect(bodyReduceBlock).toContain('animation-name: none !important;');

    const mediaReduceBlock =
      baseCss.match(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n\}/)?.[0] ?? '';
    expect(mediaReduceBlock).toContain('animation-name: none !important;');

    const baseTooltipBlock = formsCss.match(/\.ui-tooltip-content \{[\s\S]*?\}/)?.[0] ?? '';
    expect(baseTooltipBlock).not.toContain('animation:');
    expect(formsCss).toContain(
      'body:not(.reduce-motion) .ui-tooltip-content[data-state="delayed-open"]',
    );

    const styleEl = document.createElement('style');
    styleEl.textContent = `.ui-tooltip-content { animation-name: ui-tooltip-in; }\n${bodyReduceBlock}`;
    document.head.appendChild(styleEl);
    document.body.classList.add('reduce-motion');

    try {
      render(
        <TooltipProvider delayDuration={0}>
          <Tooltip content="概览" description="启动游戏与快捷入口">
            <button type="button">概览按钮</button>
          </Tooltip>
        </TooltipProvider>,
      );

      const trigger = screen.getByRole('button', { name: '概览按钮' });
      fireEvent.focus(trigger);

      const tooltip = document.querySelector('.ui-tooltip-content');
      expect(tooltip).toBeInTheDocument();
      expect(getComputedStyle(tooltip!).animationName).toBe('none');

      fireEvent.blur(trigger);
      expect(document.querySelector('.ui-tooltip-content')).not.toBeInTheDocument();
    } finally {
      document.body.classList.remove('reduce-motion');
      styleEl.remove();
    }
  });

  it('shows non-dismissible restart notice overlay when delta update enters installing state', () => {
    useAppStore.setState({
      appUpdateState: {
        status: 'installing',
        latestVersion: '3.0.1',
        updateMode: 'replace-folder',
        isDelta: true,
      },
    });

    try {
      render(<App />);
      const overlay = document.getElementById('appUpdateRestartOverlay');
      expect(overlay).toBeInTheDocument();
      expect(overlay).toHaveTextContent('即将重启自动增量更新');
      expect(overlay).toHaveTextContent('请不要重复打开');
    } finally {
      useAppStore.setState({ appUpdateState: null });
    }
  });
});
