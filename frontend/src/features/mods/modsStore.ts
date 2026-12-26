import { create } from 'zustand';
import type { SpeedhackStatusPayload } from '@/bridge/protocol';

export interface ModUpdateInfo {
  state: 'idle' | 'checking' | 'done' | 'error';
  latest: string;
  tag: string;
  publishedAt: string;
  htmlUrl: string;
  checkedAt: number;
  error: string;
}

export interface ModLoaderProgress {
  active?: boolean;
  phase?: string;
  message?: string;
  percent?: number;
}

export interface ModConfigField {
  name: string;
  kind: 'bool' | 'number' | 'string' | 'key' | 'other' | string;
  comment?: string;
  boolValue?: boolean;
  numberValue?: number;
  stringValue?: string;
}

export interface ModRollbackVersion {
  version: string;
  timeUtc?: string;
  packageAvailable?: boolean;
  current?: boolean;
}

export interface ModImportDowngradePackage {
  name: string;
  mods: Array<{ name: string; from: string; to: string }>;
}

export interface ModLogExportPreview {
  gameDirectory?: string;
  loaderLogsDirectory?: string;
  totalSessions?: number;
  totalLoaderFiles?: number;
  todaySessions?: number;
  todayLoaderFiles?: number;
  recentFileCounts?: Record<string, number>;
  totalCrashDumpCount?: number;
  totalCrashDumpBytes?: number;
  latest3CrashDumpCount?: number;
  latest3CrashDumpBytes?: number;
  todayCrashDumpCount?: number;
  todayCrashDumpBytes?: number;
  recentCrashDumpCounts?: Record<string, number>;
  recentCrashDumpBytes?: Record<string, number>;
  unityLogDirectory?: string | null;
  unityProductName?: string | null;
  hasPlayerLog?: boolean;
  hasPlayerPrevLog?: boolean;
  unityLogFiles?: string[];
  desktopDirectory?: string;
  defaultFileName?: string;
  toysLogFileCount?: number;
  error?: string;
}

export interface ModLogExportResult {
  ok?: boolean;
  canceled?: boolean;
  error?: string;
  zipPath?: string;
  fileName?: string;
  totalFiles?: number;
  loaderLogFiles?: number;
  crashTextFiles?: number;
  crashDumpFiles?: number;
  unityLogFiles?: number;
  toysLogFiles?: number;
  configFiles?: number;
  windowsEventFiles?: number;
  flightRecorderFiles?: number;
  crashJsonFiles?: number;
  zipBytes?: number;
  notes?: string[];
}

export interface ModProfilePlan {
  name: string;
  blocked?: boolean;
  blockReason?: string;
  hasChanges?: boolean;
  details?: string[];
}

export interface ModProfileApplyResult {
  ok?: boolean;
  message?: string;
  failed?: string[];
  skipped?: string[];
}

export interface ModProfilePackageInspectMod {
  modId: string;
  displayName?: string;
  packageVersion?: string;
  installedVersion?: string;
  sdkVersion?: string;
  targetEnabled?: boolean;
  installed?: boolean;
  installedEnabled?: boolean;
  action?: 'install' | 'upgrade' | 'same' | 'downgrade' | 'metadataOnly' | string;
  isUpgrade?: boolean;
  isDowngrade?: boolean;
  sdkIncompatible?: boolean;
  hasConfig?: boolean;
  configWillOverwrite?: boolean;
  isBuiltIn?: boolean;
  missingBinary?: boolean;
  totalBytes?: number;
}

export interface ModProfilePackageInspection {
  sourcePath: string;
  sourceName: string;
  profileName: string;
  note?: string;
  exportedAtUtc?: string;
  sourceLoaderVersion?: string;
  sourceSdkVersion?: string;
  targetSdkVersion?: string;
  includesLoader?: boolean;
  includesBootOverlay?: boolean;
  totalDeclaredBytes?: number;
  blocked?: boolean;
  blockReason?: string;
  needsLoaderInstall?: boolean;
  canInstallEmbeddedLoader?: boolean;
  embeddedLoaderVersion?: string;
  hasUnmanagedVersionDll?: boolean;
  loaderDisabledWarning?: boolean;
  hasDowngrade?: boolean;
  hasSdkIncompatible?: boolean;
  hasProfileNameConflict?: boolean;
  suggestedProfileName?: string;
  mods?: ModProfilePackageInspectMod[];
  extraLocalMods?: string[];
  warnings?: string[];
}

export interface ModProfilePackageImportResult {
  ok?: boolean;
  message?: string;
  savedProfileName?: string;
  installedLoader?: boolean;
  installedLoaderVersion?: string;
  applied?: string[];
  skipped?: string[];
  failed?: string[];
  warnings?: string[];
  removedFiles?: string[];
  keptFiles?: string[];
}

export interface ModHistoryEntry {
  id: string;
  title: string;
  createdAtUtc?: string;
  rolledBack?: boolean;
  completed?: boolean;
  hasMods?: boolean;
  modCount?: number;
  hasLoaderConfig?: boolean;
  hasProfiles?: boolean;
}

export interface ModHistoryRollbackResult {
  ok?: boolean;
  id?: string;
  needsForce?: boolean;
  conflicts?: string[];
  failed?: string[];
  message?: string;
}

export interface ModBatchUpdateProgress {
  active: boolean;
  currentIndex: number;
  total: number;
  currentId?: string;
  currentName?: string;
  currentVersion?: string;
  phase?: string;
  percent?: number | null;
  succeededCount?: number;
  failedCount?: number;
}

export interface ModBatchUpdateResult {
  ok: boolean;
  cancelled?: boolean;
  total: number;
  succeeded?: Array<{ id: string; name: string; version: string }>;
  failed?: Array<{ id: string; name: string; error: string }>;
  message?: string;
  error?: string;
}

export interface SpeedSyncPayload { gameDirectory?: string; config?: { speedhackBaseSpeed?: number; [key: string]: unknown }; settings?: SpeedhackStatusPayload; error?: string; }
interface ModsState {
  updateInfo: ModUpdateInfo;
  progress: ModLoaderProgress | null;
  workshopSource: string;
  workshopVersions: Record<string, { id: string; version: string }>;
  workshopVersionsChecking: boolean;
  workshopVersionsCheckedAt: number;
  workshopVersionsError: string;
  batchUpdate: ModBatchUpdateProgress | null;
  batchUpdateResult: ModBatchUpdateResult | null;
  speedSync: {
    gameDirectory?: string;
    config?: { speedhackBaseSpeed?: number; [key: string]: unknown };
    settings?: SpeedhackStatusPayload;
    error?: string;
  } | null;
  speedPending: boolean;
  busy: boolean;
  recoveryBusy: boolean;
  packageImportPending: boolean;

  // Modals
  loaderConfigModal: {
    config: Record<string, unknown>;
    bootOverlay: Record<string, unknown>;
    bootOverlayPath?: string;
  } | null;
  modConfigModal: {
    fileName: string;
    fields: ModConfigField[];
  } | null;
  rollbackVersionsModal: ModRollbackVersion[] | null;
  packageImportOpen: boolean;
  packagePickedPath: string;
  packageImportResult: { message?: string; success?: boolean } | null;
  downgradeConfirmPackages: ModImportDowngradePackage[] | null;
  gameRunningWarning: {
    actionLabel: string;
    message?: string;
    retryCommand?: Record<string, unknown>;
    onRetry?: () => void;
  } | null;

  logExportOpen: boolean;
  logExportLoading: boolean;
  logExportPending: boolean;
  logExportPreview: ModLogExportPreview | null;
  logExportResult: ModLogExportResult | null;

  // Profiles modals
  profileBusy: boolean;
  profilePlanModal: ModProfilePlan | null;
  profileApplyResultModal: ModProfileApplyResult | null;
  profilePackageInspectionModal: ModProfilePackageInspection | null;
  profilePackageImportResultModal: ModProfilePackageImportResult | null;
  historyModal: { entries: ModHistoryEntry[]; gameRunning?: boolean } | null;
  rollbackConflictModal: ModHistoryRollbackResult | null;

  setCheckingUpdate: () => void;
  setUpdateCheckResult: (payload: Record<string, unknown>) => void;
  setProgress: (payload: ModLoaderProgress | null) => void;
  startWorkshopVersionsCheck: () => void;
  setWorkshopVersions: (payload: {
    source?: string;
    versions?: Record<string, string>;
    manual?: boolean;
    error?: string;
    consentGranted?: boolean;
  }) => void;
  startBatchUpdate: (total: number) => void;
  setBatchUpdateProgress: (payload: ModBatchUpdateProgress | null) => void;
  setBatchUpdateResult: (payload: ModBatchUpdateResult | null) => void;
  setSpeedSync: (payload: ModsState['speedSync']) => void;
  setSpeedPending: (pending: boolean) => void;
  setBusy: (busy: boolean) => void;
  setRecoveryBusy: (busy: boolean) => void;
  setLoaderConfigModal: (data: ModsState['loaderConfigModal']) => void;
  setModConfigModal: (data: ModsState['modConfigModal']) => void;
  setRollbackVersionsModal: (versions: ModRollbackVersion[] | null) => void;
  openPackageImport: () => void;
  closePackageImport: () => void;
  setPackageImportPending: (pending: boolean) => void;
  setPackagePickedPath: (path: string) => void;
  setPackageImportResult: (res: ModsState['packageImportResult']) => void;
  setDowngradeConfirmPackages: (pkgs: ModImportDowngradePackage[] | null) => void;
  setGameRunningWarning: (warning: ModsState['gameRunningWarning']) => void;

  openLogExport: () => void;
  closeLogExport: () => void;
  setLogExportPreview: (preview: ModLogExportPreview) => void;
  setLogExportPending: (pending: boolean) => void;
  setLogExportResult: (result: ModLogExportResult) => void;

  setProfileBusy: (busy: boolean) => void;
  setProfilePlanModal: (plan: ModProfilePlan | null) => void;
  setProfileApplyResultModal: (res: ModProfileApplyResult | null) => void;
  setProfilePackageInspectionModal: (inspection: ModProfilePackageInspection | null) => void;
  setProfilePackageImportResultModal: (res: ModProfilePackageImportResult | null) => void;
  setHistoryModal: (data: ModsState['historyModal']) => void;
  setRollbackConflictModal: (res: ModHistoryRollbackResult | null) => void;
}

export const useModsStore = create<ModsState>((set) => ({
  updateInfo: {
    state: 'idle',
    latest: '',
    tag: '',
    publishedAt: '',
    htmlUrl: '',
    checkedAt: 0,
    error: '',
  },
  progress: null,
  workshopSource: '',
  workshopVersions: {},
  workshopVersionsChecking: false,
  workshopVersionsCheckedAt: 0,
  workshopVersionsError: '',
  batchUpdate: null,
  batchUpdateResult: null,
  speedSync: null,
  speedPending: false,
  busy: false,
  recoveryBusy: false,
  packageImportPending: false,

  loaderConfigModal: null,
  modConfigModal: null,
  rollbackVersionsModal: null,
  packageImportOpen: false,
  packagePickedPath: '',
  packageImportResult: null,
  downgradeConfirmPackages: null,
  gameRunningWarning: null,

  logExportOpen: false,
  logExportLoading: false,
  logExportPending: false,
  logExportPreview: null,
  logExportResult: null,

  profileBusy: false,
  profilePlanModal: null,
  profileApplyResultModal: null,
  profilePackageInspectionModal: null,
  profilePackageImportResultModal: null,
  historyModal: null,
  rollbackConflictModal: null,

  setCheckingUpdate: () =>
    set((s) => ({
      updateInfo: { ...s.updateInfo, state: 'checking', error: '' },
    })),
  setUpdateCheckResult: (payload) =>
    set((s) => {
      if (payload.error) {
        return {
          updateInfo: {
            ...s.updateInfo,
            state: 'error',
            checkedAt: Date.now(),
            error: String(payload.error),
          },
        };
      }
      return {
        updateInfo: {
          state: 'done',
          latest: String(payload.latest ?? ''),
          tag: String(payload.tag ?? ''),
          publishedAt: String(payload.publishedAt ?? ''),
          htmlUrl: String(payload.htmlUrl ?? ''),
          checkedAt: Date.now(),
          error: '',
        },
      };
    }),
  setProgress: (progress) => set({ progress }),
  startWorkshopVersionsCheck: () =>
    set({
      workshopVersionsChecking: true,
      workshopVersionsError: '',
    }),
  setWorkshopVersions: (payload) =>
    set((s) => {
      if (payload?.error) {
        return {
          workshopVersionsChecking: false,
          workshopVersionsError: String(payload.error),
        };
      }
      if (!payload?.source) {
        return { workshopVersionsChecking: false };
      }
      if (payload.consentGranted === false) {
        return {
          workshopSource: payload.source,
          workshopVersions: {},
          workshopVersionsChecking: false,
          workshopVersionsError: '',
        };
      }
      const mapped: Record<string, { id: string; version: string }> = {};
      for (const [id, version] of Object.entries(payload.versions ?? {})) {
        mapped[id.toLowerCase()] = { id, version };
      }
      return {
        workshopSource: payload.source,
        workshopVersions: mapped,
        workshopVersionsChecking: false,
        workshopVersionsError: '',
        workshopVersionsCheckedAt: payload.manual ? Date.now() : s.workshopVersionsCheckedAt,
      };
    }),
  startBatchUpdate: (total) =>
    set({
      batchUpdate: {
        active: true,
        currentIndex: 0,
        total,
        phase: 'prepare',
        percent: null,
        succeededCount: 0,
        failedCount: 0,
      },
      batchUpdateResult: null,
    }),
  setBatchUpdateProgress: (payload) =>
    set({
      batchUpdate: payload?.active ? payload : null,
    }),
  setBatchUpdateResult: (payload) =>
    set({
      batchUpdate: null,
      batchUpdateResult: payload,
    }),
  setSpeedSync: (speedSync) => set({ speedSync, speedPending: false }),
  setSpeedPending: (speedPending) => set({ speedPending }),
  setBusy: (busy) => set({ busy }),
  setRecoveryBusy: (recoveryBusy) => set({ recoveryBusy }),
  setLoaderConfigModal: (loaderConfigModal) => set({ loaderConfigModal }),
  setModConfigModal: (modConfigModal) => set({ modConfigModal }),
  setRollbackVersionsModal: (rollbackVersionsModal) => set({ rollbackVersionsModal }),
  openPackageImport: () =>
    set({ packageImportOpen: true, packagePickedPath: '', packageImportResult: null }),
  closePackageImport: () =>
    set({ packageImportOpen: false, packageImportPending: false, packageImportResult: null }),
  setPackageImportPending: (packageImportPending) => set({ packageImportPending }),
  setPackagePickedPath: (packagePickedPath) => set({ packagePickedPath }),
  setPackageImportResult: (packageImportResult) =>
    set({ packageImportPending: false, packageImportResult }),
  setDowngradeConfirmPackages: (downgradeConfirmPackages) => set({ downgradeConfirmPackages }),
  setGameRunningWarning: (gameRunningWarning) => set({ gameRunningWarning }),

  openLogExport: () =>
    set({
      logExportOpen: true,
      logExportLoading: true,
      logExportPending: false,
      logExportPreview: null,
      logExportResult: null,
    }),
  closeLogExport: () =>
    set({
      logExportOpen: false,
      logExportLoading: false,
      logExportPending: false,
    }),
  setLogExportPreview: (logExportPreview) =>
    set({ logExportPreview, logExportLoading: false }),
  setLogExportPending: (logExportPending) => set({ logExportPending }),
  setLogExportResult: (logExportResult) =>
    set((s) => ({
      logExportPending: false,
      logExportResult,
      logExportOpen: logExportResult.ok ? false : s.logExportOpen,
    })),

  setProfileBusy: (profileBusy) => set({ profileBusy }),
  setProfilePlanModal: (profilePlanModal) => set({ profilePlanModal }),
  setProfileApplyResultModal: (profileApplyResultModal) =>
    set({ profileBusy: false, profileApplyResultModal }),
  setProfilePackageInspectionModal: (profilePackageInspectionModal) =>
    set({ profilePackageInspectionModal }),
  setProfilePackageImportResultModal: (profilePackageImportResultModal) =>
    set({ profileBusy: false, profilePackageImportResultModal }),
  setHistoryModal: (historyModal) => set({ historyModal }),
  setRollbackConflictModal: (rollbackConflictModal) =>
    set({ profileBusy: false, rollbackConflictModal }),
}));
