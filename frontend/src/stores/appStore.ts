import { create } from 'zustand';
import { shallow } from 'zustand/vanilla/shallow';
import type { ReactNode } from 'react';
import { post, rewriteHostToast } from '@/bridge/host';
import type {
  AppUpdateStatePayload,
  AppVersionPayload,
  ChangelogModalPayload,
  ChangelogModalRefreshPayload,
  GameProfilesPayload,
  HomeDataPayload,
  LaunchMode,
  LibrarySettingsPayload,
  ModProfilesPayload,
  ModStatusPayload,
  PageId,
  SidebarPageId,
  TargetChangedPayload,
} from '@/bridge/protocol';

const THEME_KEY = 'v2Theme';
const SIDEBAR_STORAGE_KEY = 'v2HiddenSidebarPages';
const SIDEBAR_DEFAULT_HIDDEN: SidebarPageId[] = ['hub'];

export const SIDEBAR_ITEMS: ReadonlyArray<{
  page: SidebarPageId;
  label: string;
  desc: string;
  defaultHidden?: boolean;
}> = [
  { page: 'home', label: '概览', desc: '启动游戏、状态总览与快捷入口' },
  { page: 'tools', label: '回放', desc: '本地回放库与对局复盘分析' },
  { page: 'speedhack', label: '变速', desc: '游戏倍速与变速模式控制' },
  { page: 'mods', label: '模组', desc: '加载器安装、模组开关与配置' },
  { page: 'workshop', label: '市场', desc: '社区模组与资源包浏览安装' },
  { page: 'skins', label: '自定义', desc: '角色皮肤、卡牌皮肤、音效、字体与主页背景' },
  { page: 'profiles', label: '游戏多开', desc: '独立账号档案与多开启动管理' },
  { page: 'account', label: '我的账号', desc: '本机凭据直连、角色使用、好友状态与最近对局' },
  { page: 'hub', label: '组队大厅', desc: '联机找车、组队房间与个人名片', defaultHidden: true },
  { page: 'devices', label: '移动设备', desc: 'USB 连接 iOS / 安卓设备管理' },
];

const SIDEBAR_PAGE_SET = new Set<string>(SIDEBAR_ITEMS.map((item) => item.page));

export function normalizeHiddenSidebarPages(pages?: unknown): SidebarPageId[] {
  if (pages == null) return [...SIDEBAR_DEFAULT_HIDDEN];
  const set = new Set((Array.isArray(pages) ? pages : []).map((p) => String(p ?? '').trim()));
  return SIDEBAR_ITEMS.filter((item) => set.has(item.page)).map((item) => item.page);
}

function readInitialHiddenSidebarPages(): SidebarPageId[] {
  try {
    const raw = localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (raw == null) return [...SIDEBAR_DEFAULT_HIDDEN];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? normalizeHiddenSidebarPages(parsed) : [...SIDEBAR_DEFAULT_HIDDEN];
  } catch {
    return [...SIDEBAR_DEFAULT_HIDDEN];
  }
}

function readInitialTheme(): 'dark' | 'light' {
  try {
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export interface ContextMenuItem {
  type?: 'item' | 'separator';
  label?: string;
  icon?: ReactNode;
  disabled?: boolean;
  onSelect?: () => void;
}

export interface ContextMenuState {
  open: boolean;
  x: number;
  y: number;
  alignRight?: boolean;
  items: ContextMenuItem[];
  restoreEl: HTMLElement | null;
}

export interface ConfirmDeleteState {
  open: boolean;
  title: string;
  lines: string[];
  okLabel: string;
  onConfirm?: () => void;
  onCancel?: () => void;
}

interface AppStoreState {
  currentPage: PageId;
  settingsTab: string;
  userNavigated: boolean;
  theme: 'dark' | 'light';
  themeCooling: boolean;
  maximized: boolean;
  hiddenSidebarPages: SidebarPageId[];

  appVersion: AppVersionPayload | null;
  homeData: HomeDataPayload | null;
  launchMode: LaunchMode;
  steamBypass: boolean;
  librarySettings: LibrarySettingsPayload | null;
  gameProfiles: GameProfilesPayload | null;
  targetChanged: TargetChangedPayload | null;
  modStatus: ModStatusPayload | null;
  modProfiles: ModProfilesPayload | null;
  replayLibrary: Record<string, unknown> | null;
  skinsProfiles: Record<string, unknown> | null;
  gameScan: {
    mode: string;
    running: boolean;
    message?: string;
    current?: string;
    candidates: Array<{
      directory: string;
      exeName?: string;
      editionLabel?: string;
      valid?: boolean;
      isKnownAstralGame?: boolean;
      appCompany?: string | null;
      appProduct?: string | null;
      source?: string;
    }>;
  } | null;
  appUpdateState: AppUpdateStatePayload | null;

  toast: { visible: boolean; message: string; id: number };
  loading: { active: boolean; message: string };
  changelogModal: {
    open: boolean;
    payload: ChangelogModalPayload | null;
    activeTab: 'app' | 'loader';
  };
  contextMenu: ContextMenuState;
  confirmDelete: ConfirmDeleteState;

  navigate: (page: PageId, options?: { settingsTab?: string; fromUser?: boolean }) => void;
  setSettingsTab: (tab: string) => void;
  setTheme: (theme: 'dark' | 'light') => void;
  toggleTheme: (reducedMotion: boolean) => void;
  setMaximized: (maximized: boolean) => void;
  setSidebarPageVisible: (page: SidebarPageId, visible: boolean) => void;
  showAllSidebarPages: () => void;
  resetSidebarPages: () => void;
  syncHiddenSidebarPagesFromHost: (pages?: SidebarPageId[]) => void;

  setAppVersion: (payload: AppVersionPayload) => void;
  setHomeData: (payload: HomeDataPayload) => void;
  setLaunchMode: (mode: LaunchMode) => void;
  setSteamBypass: (enabled: boolean) => void;
  setLibrarySettings: (payload: LibrarySettingsPayload) => void;
  setGameProfiles: (payload: GameProfilesPayload) => void;
  setTargetChanged: (payload: TargetChangedPayload) => void;
  setModStatus: (payload: ModStatusPayload) => void;
  setModProfiles: (payload: ModProfilesPayload) => void;
  setReplayLibrary: (payload: Record<string, unknown>) => void;
  setSkinsProfiles: (payload: Record<string, unknown>) => void;
  setGameScan: (scan: AppStoreState['gameScan']) => void;
  setAppUpdateState: (payload: AppUpdateStatePayload) => void;

  showToast: (rawMessage: string) => void;
  hideToast: () => void;
  setLoading: (active: boolean, message?: string) => void;

  openChangelogModal: (payload: ChangelogModalPayload) => void;
  refreshChangelogModal: (payload: Partial<ChangelogModalRefreshPayload>) => void;
  setChangelogTab: (tab: 'app' | 'loader') => void;
  closeChangelogModal: () => void;

  openContextMenu: (anchor: HTMLElement, items: ContextMenuItem[]) => void;
  closeContextMenu: (restoreFocus?: boolean) => void;

  openConfirmDelete: (opts: {
    title: string;
    lines: string[];
    okLabel?: string;
    onConfirm: () => void;
    onCancel?: () => void;
  }) => void;
  closeConfirmDelete: (cancelled?: boolean) => void;
}

let toastTimer: number | undefined;
let toastSeq = 0;

function applyDocumentTheme(theme: 'dark' | 'light'): void {
  if (theme === 'light') {
    document.documentElement.dataset.theme = 'light';
  } else {
    delete document.documentElement.dataset.theme;
  }
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = theme === 'light' ? 'light' : 'dark light';
  }
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore storage errors
  }
  post({ type: 'uiThemeChanged', light: theme === 'light' });
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  currentPage: 'home',
  settingsTab: 'credits',
  userNavigated: false,
  theme: readInitialTheme(),
  themeCooling: false,
  maximized: false,
  hiddenSidebarPages: readInitialHiddenSidebarPages(),

  appVersion: null,
  homeData: null,
  launchMode: 'steam',
  steamBypass: false,
  librarySettings: null,
  gameProfiles: null,
  targetChanged: null,
  modStatus: null,
  modProfiles: null,
  replayLibrary: null,
  skinsProfiles: null,
  gameScan: null,
  appUpdateState: null,

  toast: { visible: false, message: '', id: 0 },
  loading: { active: false, message: '' },
  changelogModal: { open: false, payload: null, activeTab: 'app' },
  contextMenu: { open: false, x: 0, y: 0, items: [], restoreEl: null },
  confirmDelete: { open: false, title: '', lines: [], okLabel: '删除' },

  navigate: (page, options) => {
    set((state) => ({
      currentPage: page,
      settingsTab: options?.settingsTab ?? state.settingsTab,
      userNavigated: options?.fromUser === false ? state.userNavigated : true,
    }));
  },

  setSettingsTab: (tab) => set({ settingsTab: tab }),

  setTheme: (theme) => {
    applyDocumentTheme(theme);
    set({ theme });
  },

  toggleTheme: (reducedMotion) => {
    const state = get();
    if (state.themeCooling) return;
    const nextTheme = state.theme === 'light' ? 'dark' : 'light';
    set({ themeCooling: true });

    const run = () => {
      applyDocumentTheme(nextTheme);
      set({ theme: nextTheme });
    };

    const docWithTransition = document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> };
    };

    const finished =
      !reducedMotion && typeof docWithTransition.startViewTransition === 'function'
        ? docWithTransition.startViewTransition(run).finished
        : (run(), Promise.resolve());

    finished
      .catch(() => {})
      .finally(() => {
        window.setTimeout(() => set({ themeCooling: false }), 500);
      });
  },

  setMaximized: (maximized) => {
    document.body.classList.toggle('v2-maximized', maximized);
    if (get().maximized !== maximized) set({ maximized });
  },

  setSidebarPageVisible: (page, visible) => {
    if (!SIDEBAR_PAGE_SET.has(page)) return;
    const next = new Set(get().hiddenSidebarPages);
    if (visible) next.delete(page);
    else next.add(page);
    const normalized = normalizeHiddenSidebarPages([...next]);
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage errors
    }
    set({ hiddenSidebarPages: normalized });
    post({ type: 'setSidebarHiddenPages', hiddenPages: normalized });
  },

  showAllSidebarPages: () => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, '[]');
    } catch {
      // Ignore storage errors
    }
    set({ hiddenSidebarPages: [] });
    post({ type: 'setSidebarHiddenPages', hiddenPages: [] });
  },

  resetSidebarPages: () => {
    const normalized = [...SIDEBAR_DEFAULT_HIDDEN];
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage errors
    }
    set({ hiddenSidebarPages: normalized });
    post({ type: 'setSidebarHiddenPages', hiddenPages: normalized });
  },

  syncHiddenSidebarPagesFromHost: (pages) => {
    if (!Array.isArray(pages)) return;
    const normalized = normalizeHiddenSidebarPages(pages);
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage errors
    }
    const { userNavigated, currentPage } = get();
    const hiddenSet = new Set(normalized);
    let nextPage = currentPage;
    if (!userNavigated && currentPage === 'home' && hiddenSet.has('home')) {
      nextPage = SIDEBAR_ITEMS.find((item) => !hiddenSet.has(item.page))?.page ?? 'settings';
    }
    set({ hiddenSidebarPages: normalized, currentPage: nextPage });
  },

  setAppVersion: (appVersion) => set({ appVersion }),
  setHomeData: (homeData) =>
    set((state) => ({
      homeData,
      launchMode: homeData.launchMode ?? state.launchMode,
      steamBypass: typeof homeData.steamBypass === 'boolean' ? homeData.steamBypass : state.steamBypass,
    })),
  setLaunchMode: (launchMode) => set({ launchMode }),
  setSteamBypass: (steamBypass) => set({ steamBypass }),
  setLibrarySettings: (librarySettings) => {
    set({ librarySettings });
    get().syncHiddenSidebarPagesFromHost(librarySettings.hiddenSidebarPages);
  },
  setGameProfiles: (gameProfiles) => set({ gameProfiles }),
  setTargetChanged: (targetChanged) => set({ targetChanged }),
  setModStatus: (modStatus) => set({ modStatus }),
  setModProfiles: (modProfiles) => set({ modProfiles }),
  setReplayLibrary: (replayLibrary) => set({ replayLibrary }),
  setSkinsProfiles: (skinsProfiles) => set({ skinsProfiles }),
  setGameScan: (gameScan) => set({ gameScan }),
  setAppUpdateState: (appUpdateState) => {
    const previous = get().appUpdateState;
    if (previous?.percent === appUpdateState?.percent &&
        previous?.progress === appUpdateState?.progress &&
        shallow(previous, appUpdateState)) return;
    set({ appUpdateState });
  },

  showToast: (rawMessage) => {
    const text = rewriteHostToast(rawMessage);
    const id = ++toastSeq;
    window.clearTimeout(toastTimer);
    set({ toast: { visible: true, message: text, id } });
    const duration = Math.min(10000, Math.max(3800, text.length * 90));
    toastTimer = window.setTimeout(() => {
      if (get().toast.id === id) {
        set((s) => ({ toast: { ...s.toast, visible: false } }));
      }
    }, duration);
  },

  hideToast: () => {
    window.clearTimeout(toastTimer);
    set((s) => ({ toast: { ...s.toast, visible: false } }));
  },

  setLoading: (active, message = '') => {
    const current = get().loading;
    if (current.active === active && current.message === message) return;
    set({ loading: { active, message } });
  },

  openChangelogModal: (payload) =>
    set({
      changelogModal: {
        open: true,
        payload,
        activeTab: payload.defaultTab === 'loader' ? 'loader' : 'app',
      },
    }),

  refreshChangelogModal: (refresh) =>
    set((state) => {
      if (!state.changelogModal.payload) return state;
      return {
        changelogModal: {
          ...state.changelogModal,
          payload: {
            ...state.changelogModal.payload,
            appMarkdown: refresh.appMarkdown ?? state.changelogModal.payload.appMarkdown,
            appSource: refresh.appSource ?? state.changelogModal.payload.appSource,
            loaderMarkdown: refresh.loaderMarkdown ?? state.changelogModal.payload.loaderMarkdown,
            loaderSource: refresh.loaderSource ?? state.changelogModal.payload.loaderSource,
          },
        },
      };
    }),

  setChangelogTab: (activeTab) =>
    set((state) => ({
      changelogModal: { ...state.changelogModal, activeTab },
    })),

  closeChangelogModal: () => {
    const wasAuto = get().changelogModal.payload?.isAutoPopup;
    set((state) => ({
      changelogModal: { ...state.changelogModal, open: false },
    }));
    if (wasAuto) {
      post({ type: 'markChangelogSeen' });
    }
  },

  openContextMenu: (anchor, items) => {
    const current = get().contextMenu;
    if (current.open && current.restoreEl === anchor) {
      get().closeContextMenu(true);
      return;
    }
    const rect = anchor.getBoundingClientRect();
    set({
      contextMenu: {
        open: true,
        x: rect.right,
        y: rect.bottom + 6,
        alignRight: true,
        items,
        restoreEl: anchor,
      },
    });
  },

  closeContextMenu: (restoreFocus = false) => {
    const restoreEl = get().contextMenu.restoreEl;
    set({ contextMenu: { open: false, x: 0, y: 0, items: [], restoreEl: null } });
    if (restoreFocus && restoreEl?.isConnected) {
      restoreEl.focus();
    }
  },

  openConfirmDelete: ({ title, lines, okLabel = '删除', onConfirm, onCancel }) =>
    set({
      confirmDelete: {
        open: true,
        title,
        lines,
        okLabel,
        onConfirm,
        onCancel,
      },
    }),

  closeConfirmDelete: (cancelled = false) => {
    const { onCancel } = get().confirmDelete;
    set({ confirmDelete: { open: false, title: '', lines: [], okLabel: '删除' } });
    if (cancelled) onCancel?.();
  },
}));
