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

export interface LogEntryItem extends ToysLogEntry {
  time?: string;
  area?: string;
}

const logKey = (e: LogEntryItem) => `${e.time ?? ''}\u0000${e.area ?? ''}\u0000${e.message ?? ''}`;

interface SettingsStoreState {
  logs: LogEntryItem[];
  logsAsked: boolean;
  logsLoaded: boolean;

  cleanup: CleanupStatus | null;
  cleanupLoading: boolean;
  cleanupSelected: Record<string, boolean>;
  cleanupRecycle: boolean;

  migration: MigrationStatus | null;
  migrationLoading: boolean;
  migrationBusy: boolean;
  migrationPicked: MigrationPickedPreview | null;
  migrationProgress: MigrationProgress | null;
  migrationDone: { ok: boolean; message?: string; warning?: string } | null;

  uninstallState:
    | { kind: 'closed' }
    | { kind: 'confirm'; info: UninstallInfo }
    | { kind: 'running' }
    | { kind: 'result'; result: UninstallResult };

  appendLog: (entry: LogEntryItem) => void;
  mergeLogHistory: (lines: LogEntryItem[]) => void;
  clearLogs: () => void;
  markLogsAsked: () => void;

  requestStorageStatus: () => void;
  setCleanupStatus: (status: CleanupStatus | null) => void;
  setCleanupSelected: (id: string, checked: boolean) => void;
  setCleanupRecycle: (recycle: boolean) => void;
  setCleanupDone: (payload: { ok?: boolean; message?: string; warning?: string; status?: CleanupStatus }) => void;

  setMigrationStatus: (status: MigrationStatus | null) => void;
  setMigrationPicked: (preview: MigrationPickedPreview | null) => void;
  setMigrationBusy: (busy: boolean, progress?: MigrationProgress | null) => void;
  setMigrationDone: (payload: { ok?: boolean; message?: string; warning?: string; status?: MigrationStatus }) => void;
  clearMigrationResult: () => void;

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

  migration: null,
  migrationLoading: false,
  migrationBusy: false,
  migrationPicked: null,
  migrationProgress: null,
  migrationDone: null,

  uninstallState: { kind: 'closed' },

  appendLog: (entry) => {
    if (!entry?.message) return;
    set((state) => {
      const next = [...state.logs, entry];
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
    set({ migrationLoading: true, cleanupLoading: true });
    post({ type: 'gameDataCleanupStatus' });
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
    set({
      migrationBusy: false,
      migrationProgress: null,
      migrationDone: {
        ok: Boolean(payload.ok),
        message: payload.message,
        warning: payload.warning,
      },
    });
  },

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

  openUninstallInfo: (info) => set({ uninstallState: { kind: 'confirm', info } }),
  setUninstallRunning: () => set({ uninstallState: { kind: 'running' } }),
  setUninstallResult: (result) => set({ uninstallState: { kind: 'result', result } }),
  closeUninstall: () => set({ uninstallState: { kind: 'closed' } }),
}));
