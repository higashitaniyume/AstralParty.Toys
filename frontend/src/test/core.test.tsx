import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import dictsJson from '@/i18n/catalogs/dicts.json';
import sourcesJson from '@/i18n/catalogs/sources.json';
import templatesJson from '@/i18n/catalogs/templates.json';
import { translateKey, translateSource } from '@/i18n/engine';
import { rewriteHostToast } from '@/bridge/host';
import { useAppStore } from '@/stores/appStore';
import { App } from '@/App';
import { RelicBadge } from '@/features/replays/replayHelpers';
import { SettingsMediaTab } from '@/features/settings/SettingsMediaTab';
import { SkinsPage } from '@/features/skins/SkinsPage';
import { I18nProvider } from '@/i18n/context';
import { Tooltip, TooltipProvider } from '@/ui/Tooltip';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const baseCss = readFileSync(path.resolve(testDir, '../styles/base.css'), 'utf8').replace(/\r\n/g, '\n');
const formsCss = readFileSync(path.resolve(testDir, '../styles/forms.css'), 'utf8').replace(/\r\n/g, '\n');

describe('i18n catalogs and engine', () => {
  it('keeps identical key sets across all 4 dict languages', () => {
    const baseKeys = Object.keys(dictsJson['zh-Hans']).sort();
    expect(baseKeys.length).toBeGreaterThan(800);
    for (const lang of ['zh-Hant', 'en', 'ja'] as const) {
      expect(Object.keys(dictsJson[lang]).sort()).toEqual(baseKeys);
    }
  });

  it('keeps identical key sets across source catalogs and translates templates', () => {
    const enKeys = Object.keys(sourcesJson.en).sort();
    expect(enKeys.length).toBeGreaterThan(1500);
    expect(Object.keys(sourcesJson['zh-Hant']).sort()).toEqual(enKeys);
    expect(Object.keys(sourcesJson.ja).sort()).toEqual(enKeys);
    expect(templatesJson.en.length).toBeGreaterThan(500);

    expect(translateKey('en', 'nav.mods')).not.toBe('nav.mods');
    expect(translateKey('en', 'workshop.reinstall_version', { version: '$&$$1.0' })).toContain(
      'v$&$$1.0',
    );
    expect(translateSource('en', '战损立绘')).toBeTruthy();
    expect(translateSource('en', '市场最新版本：1.2.3')).toContain('1.2.3');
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
