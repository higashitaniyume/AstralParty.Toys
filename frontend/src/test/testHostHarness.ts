import { afterEach, beforeEach, vi } from 'vitest';
import type { ClientMessage } from '@/bridge/protocol';
import { EXPERIMENTAL_NOTICE_STORAGE_KEY } from '@/features/devices/devicesStore';
import { useModsStore } from '@/features/mods/modsStore';
import { useAppStore } from '@/stores/appStore';

export function useWebViewTestHarness() {
  const posted: ClientMessage[] = [];

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('appLanguage', 'zh-Hans');
    localStorage.setItem(EXPERIMENTAL_NOTICE_STORAGE_KEY, '1');
    posted.length = 0;
    (window as { chrome?: unknown }).chrome = {
      webview: {
        postMessage: (msg: ClientMessage) => {
          posted.push(msg);
        },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    };
    useModsStore.setState({
      workshopSource: '',
      workshopVersions: {},
    });
    useAppStore.setState({
      currentPage: 'home',
      hiddenSidebarPages: ['hub'],
      targetChanged: null,
      loading: { active: false, message: '' },
      toast: { visible: false, message: '', id: 0 },
    });
  });

  afterEach(() => {
    delete (window as { chrome?: unknown }).chrome;
  });

  return posted;
}
