import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import dictsJson from '@/i18n/catalogs/dicts.json';
import sourcesJson from '@/i18n/catalogs/sources.json';
import templatesJson from '@/i18n/catalogs/templates.json';
import { translateKey, translateSource } from '@/i18n/engine';
import { rewriteHostToast } from '@/bridge/host';
import { useAppStore } from '@/stores/appStore';
import { App } from '@/App';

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
    expect(translateSource('en', '战损立绘')).toBeTruthy();
    expect(translateSource('en', '市场最新版本：1.2.3')).toContain('1.2.3');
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
});
