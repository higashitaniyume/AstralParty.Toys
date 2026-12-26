import { create } from 'zustand';
import { post } from '@/bridge/host';
import type { ToysLogEntry } from '@/bridge/protocol';

const MAX_LOGS = 400;

export interface CleanupItem {
  id: string;
  title: string;
  description?: string;
  bytes: number;
  fileCount?: number;
  latestWriteTime?: string;
  safeToClean?: boolean;
  defaultSelected?: boolean;
  blockedReason?: string;
}

export interface CleanupStatus {
  available: boolean;
  error?: string;
  totalReclaimableBytes?: number;
  cacheRedirectedToGameDir?: boolean;
  activeCatalogVersion?: string;
  gameAddressablesBundlesPath?: string;
  gameAddressablesBundlesBytes?: number;
  gameRunning?: boolean;
  items?: CleanupItem[];
}

export interface ToysStorageItem {
  id: string;
  group: 'local' | 'documents' | 'legacy' | string;
  title: string;
  description?: string;
  path: string;
  bytes: number;
  apparentBytes?: number;
  fileCount: number;
  exists: boolean;
  safeToClean: boolean;
  defaultSelected: boolean;
  risk: 'safe' | 'caution' | 'warning' | 'protected' | string;
  blockedReason?: string | null;
  latestWriteTime?: string | null;
  isHardLinked?: boolean;
  hardLinkFileCount?: number;
  hardLinkBytes?: number;
  junctionCount?: number;
  notice?: string | null;
  directDeleteOnly?: boolean;
}

export interface ModLoaderStorageStatus {
  available: boolean;
  installed: boolean;
  error?: string | null;
  gameDirectory?: string | null;
  loaderRoot?: string | null;
  totalBytes: number;
  reclaimableBytes: number;
  items: ToysStorageItem[];
}

export interface ToysStorageStatus {
  available: boolean;
  error?: string | null;
  dataRoot: string;
  localRoot: string;
  totalBytes: number;
  reclaimableBytes: number;
  gameRunning: boolean;
  items: ToysStorageItem[];
  modLoader?: ModLoaderStorageStatus | null;
}

export interface MigrationDrive {
  label: string;
  root: string;
  freeBytes: number;
  suggestedTarget: string;
}

export interface MigrationStatus {
  available: boolean;
  error?: string;
  isMigrated?: boolean;
  targetExists?: boolean;
  sourceExists?: boolean;
  company?: string;
  sourcePath?: string;
  targetPath?: string;
  totalBytes?: number;
  fileCount?: number;
  localLowFreeBytes?: number;
  gameRunning?: boolean;
  drives?: MigrationDrive[];
}

export interface MigrationPickedPreview {
  ok: boolean;
  message?: string;
  finalTarget?: string;
  freeBytes?: number;
}

export interface MigrationProgress {
  percent?: number;
  message?: string;
  stage?: string;
  copiedBytes?: number;
  totalBytes?: number;
  copiedFiles?: number;
  totalFiles?: number;
}

export interface UninstallGameEntry {
  id: string;
  editionLabel?: string;
  version?: string;
  directory: string;
  hasLoader?: boolean;
  managed?: boolean;
}

export interface UninstallInfo {
  blockedReason?: string;
  exePath?: string;
  libraryRoot?: string;
  gameRunning?: boolean;
  games?: UninstallGameEntry[];
}

export interface UninstallResult {
  ok: boolean;
  message?: string;
  removedLoaders?: string[];
  exePath?: string;
}

export interface MediaToolsStatus {
  configuredFfmpegPath: string;
  configuredFfprobePath: string;
  resolvedFfmpegPath: string;
  ffmpegSource: 'custom' | 'env' | 'app_tools' | 'toys_tools' | 'path' | 'none' | string;
  ffmpegReady: boolean;
  ffmpegVersion: string;
  hasMpeg1Encoder: boolean;
  hasH264Encoder: boolean;
  ffmpegError: string;
  resolvedFfprobePath: string;
  ffprobeSource: 'custom' | 'sibling' | 'app_tools' | 'toys_tools' | 'path' | 'none' | string;
  ffprobeReady: boolean;
  ffprobeVersion: string;
  toolsDirectory: string;
  officialDownloadUrl: string;
  windowsBuildsUrl: string;
  gyanBuildsUrl: string;
}

export interface MediaToolsDownloadProgress {
  active: boolean;
  phase: 'idle' | 'downloading' | 'extracting' | 'done' | string;
  percent: number | null;
  downloadedBytes: number;
  totalBytes: number;
  bytesPerSecond: number;
  message: string;
}

export interface LogEntryItem extends ToysLogEntry {
  time?: string;
  area?: string;
}

const logKey = (e: LogEntryItem) => `${e.time ?? ''}\u0000${e.area ?? ''}\u0000${e.message ?? ''}`;

export interface MigrationDoneResult { ok: boolean; cancelled?: boolean; message?: string; warning?: string; }
interface SettingsStoreState {
  logs: LogEntryItem[];
  logsAsked: boolean;
  logsLoaded: boolean;

  cleanup: CleanupStatus | null;
  cleanupLoading: boolean;
  cleanupSelected: Record<string, boolean>;
  cleanupRecycle: boolean;

  toysStorage: ToysStorageStatus | null;
  toysStorageLoading: boolean;
  toysSelected: Record<string, boolean>;

  migration: MigrationStatus | null;
  migrationLoading: boolean;
  migrationBusy: boolean;
  migrationPicked: MigrationPickedPreview | null;
  migrationProgress: MigrationProgress | null;
  migrationDone: MigrationDoneResult | null;

  mediaTools: MediaToolsStatus | null;
  mediaToolsLoading: boolean;
  mediaToolsDownload: MediaToolsDownloadProgress | null;

  uninstallState:
    | { kind: 'closed' }
    | { kind: 'confirm'; info: UninstallInfo }
    | { kind: 'running' }
    | { kind: 'result'; result: UninstallResult };

  appendLog: (entry: LogEntryItem) => void;
  appendLogsBatch: (entries: LogEntryItem[]) => void;
  mergeLogHistory: (lines: LogEntryItem[]) => void;
  clearLogs: () => void;
  markLogsAsked: () => void;

  requestStorageStatus: () => void;
  setCleanupStatus: (status: CleanupStatus | null) => void;
  setCleanupSelected: (id: string, checked: boolean) => void;
  setCleanupRecycle: (recycle: boolean) => void;
  setCleanupDone: (payload: {
    ok?: boolean;
    cancelled?: boolean;
    message?: string;
    warning?: string;
    status?: CleanupStatus;
    toysStatus?: ToysStorageStatus;
  }) => void;

  setToysStorageStatus: (status: ToysStorageStatus | null) => void;
  setToysSelected: (id: string, checked: boolean) => void;
  selectSafeStorageDefaults: () => void;
  clearAllStorageSelection: () => void;
  onGameProfileChanged: () => void;

  setMigrationStatus: (status: MigrationStatus | null) => void;
  setMigrationPicked: (preview: MigrationPickedPreview | null) => void;
  setMigrationBusy: (busy: boolean, progress?: MigrationProgress | null) => void;
  setMigrationDone: (payload: { ok?: boolean; message?: string; warning?: string; status?: MigrationStatus }) => void;
  clearMigrationResult: () => void;

  requestMediaToolsStatus: () => void;
  setMediaToolsStatus: (status: MediaToolsStatus | null) => void;
  setMediaToolsDownloadProgress: (progress: MediaToolsDownloadProgress | null) => void;

  openUninstallInfo: (info: UninstallInfo) => void;
  setUninstallRunning: () => void;
  setUninstallResult: (result: UninstallResult) => void;
  closeUninstall: () => void;
}

export const useSettingsStore = create<SettingsStoreState>((set, get) => ({
  logs: [],
  logsAsked: false,
  logsLoaded: false,

  cleanup: null,
  cleanupLoading: false,
  cleanupSelected: {},
  cleanupRecycle: false,

  toysStorage: null,
  toysStorageLoading: false,
  toysSelected: {},

  migration: null,
  migrationLoading: false,
  migrationBusy: false,
  migrationPicked: null,
  migrationProgress: null,
  migrationDone: null,

  mediaTools: null,
  mediaToolsLoading: false,
  mediaToolsDownload: null,

  uninstallState: { kind: 'closed' },

  appendLog: (entry) => {
    if (!entry?.message) return;
    set((state) => {
      const next = [...state.logs, entry];
      return { logs: next.length > MAX_LOGS ? next.slice(-MAX_LOGS) : next };
    });
  },

  appendLogsBatch: (entries) => {
    if (!Array.isArray(entries) || !entries.length) return;
    const valid = entries.filter((entry) => Boolean(entry?.message));
    if (!valid.length) return;
    set((state) => {
      const next = [...state.logs, ...valid];
      return { logs: next.length > MAX_LOGS ? next.slice(-MAX_LOGS) : next };
    });
  },

  mergeLogHistory: (lines) => {
    if (get().logsLoaded) return;
    set((state) => {
      if (!Array.isArray(lines) || !lines.length) {
        return { logsLoaded: true };
      }
      const known = new Set(state.logs.map(logKey));
      const fresh = lines.filter((e) => e && e.message && !known.has(logKey(e)));
      return {
        logsLoaded: true,
        logs: [...fresh, ...state.logs].slice(-MAX_LOGS),
      };
    });
  },

  clearLogs: () => set({ logs: [] }),
  markLogsAsked: () => set({ logsAsked: true }),

  requestStorageStatus: () => {
    set({ migrationLoading: true, cleanupLoading: true, toysStorageLoading: true });
    post({ type: 'gameDataCleanupStatus' });
    post({ type: 'toysStorageStatus' });
    post({ type: 'gameDataMigrationStatus' });
  },

  setCleanupStatus: (cleanup) =>
    set((state) => {
      const nextSel: Record<string, boolean> = {};
      for (const item of cleanup?.items ?? []) {
        if (!item.safeToClean) continue;
        nextSel[item.id] =
          state.cleanupSelected[item.id] !== undefined
            ? Boolean(state.cleanupSelected[item.id])
            : Boolean(item.defaultSelected);
      }
      return { cleanup, cleanupLoading: false, cleanupSelected: nextSel };
    }),

  setCleanupSelected: (id, checked) =>
    set((state) => ({
      cleanupSelected: { ...state.cleanupSelected, [id]: checked },
    })),

  setCleanupRecycle: (cleanupRecycle) => set({ cleanupRecycle }),

  setCleanupDone: (payload) => {
    if (payload.status) {
      get().setCleanupStatus(payload.status);
    } else {
      post({ type: 'gameDataCleanupStatus' });
    }
    if (payload.toysStatus) {
      get().setToysStorageStatus(payload.toysStatus);
    } else {
      post({ type: 'toysStorageStatus' });
    }
    set({
      migrationBusy: false,
      migrationProgress: null,
      migrationDone: {
        ok: Boolean(payload.ok),
        cancelled: Boolean(payload.cancelled),
        message: payload.message,
        warning: payload.warning,
      },
    });
  },

  setToysStorageStatus: (toysStorage) =>
    set((state) => {
      const nextSel: Record<string, boolean> = {};
      const allItems = [
        ...(toysStorage?.items ?? []),
        ...(toysStorage?.modLoader?.items ?? []),
      ];
      for (const item of allItems) {
        if (!item.safeToClean || !item.exists) continue;
        nextSel[item.id] =
          state.toysSelected[item.id] !== undefined
            ? Boolean(state.toysSelected[item.id])
            : Boolean(item.defaultSelected);
      }
      return { toysStorage, toysStorageLoading: false, toysSelected: nextSel };
    }),

  setToysSelected: (id, checked) =>
    set((state) => ({
      toysSelected: { ...state.toysSelected, [id]: checked },
    })),

  selectSafeStorageDefaults: () =>
    set((state) => {
      const nextCleanup: Record<string, boolean> = {};
      for (const item of state.cleanup?.items ?? []) {
        if (item.safeToClean) nextCleanup[item.id] = Boolean(item.defaultSelected ?? true);
      }
      const nextToys: Record<string, boolean> = {};
      const allItems = [
        ...(state.toysStorage?.items ?? []),
        ...(state.toysStorage?.modLoader?.items ?? []),
      ];
      for (const item of allItems) {
        if (item.safeToClean && item.exists) {
          nextToys[item.id] = item.risk === 'safe' && (item.defaultSelected || item.id === 'toys_webview2' || item.id === 'toys_local_legacy' || item.id === 'toys_temp_extract');
        }
      }
      return { cleanupSelected: nextCleanup, toysSelected: nextToys };
    }),

  clearAllStorageSelection: () => set({ cleanupSelected: {}, toysSelected: {} }),

  onGameProfileChanged: () =>
    set({
      cleanup: null,
      cleanupLoading: false,
      cleanupSelected: {},
      toysStorage: null,
      toysStorageLoading: false,
      toysSelected: {},
      migration: null,
      migrationLoading: false,
    }),

  setMigrationStatus: (migration) => set({ migration, migrationLoading: false }),
  setMigrationPicked: (migrationPicked) => set({ migrationPicked }),
  setMigrationBusy: (migrationBusy, migrationProgress = null) =>
    set({ migrationBusy, migrationProgress }),

  setMigrationDone: (payload) => {
    if (payload.status) {
      set({ migration: payload.status, migrationLoading: false });
    } else {
      get().requestStorageStatus();
    }
    set({
      migrationBusy: false,
      migrationProgress: null,
      migrationPicked: null,
      migrationDone: {
        ok: Boolean(payload.ok),
        message: payload.message,
        warning: payload.warning,
      },
    });
  },

  clearMigrationResult: () => set({ migrationDone: null }),

  requestMediaToolsStatus: () => {
    set({ mediaToolsLoading: true });
    post({ type: 'mediaToolsGetStatus' });
  },
  setMediaToolsStatus: (mediaTools) => set({ mediaTools, mediaToolsLoading: false }),
  setMediaToolsDownloadProgress: (mediaToolsDownload) =>
    set({ mediaToolsDownload: mediaToolsDownload?.active ? mediaToolsDownload : null }),

  openUninstallInfo: (info) => set({ uninstallState: { kind: 'confirm', info } }),
  setUninstallRunning: () => set({ uninstallState: { kind: 'running' } }),
  setUninstallResult: (result) => set({ uninstallState: { kind: 'result', result } }),
  closeUninstall: () => set({ uninstallState: { kind: 'closed' } }),
}));
