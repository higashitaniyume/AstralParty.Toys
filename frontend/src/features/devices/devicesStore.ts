import { create } from 'zustand';

export const EXPERIMENTAL_NOTICE_STORAGE_KEY = 'devices.experimentalNoticeSeen.v1';

export type DeviceTabId = 'overview' | 'packages' | 'mods' | 'skins' | 'files' | 'logs';

export interface MobileTargetDto {
  id: string;
  kind: 'ios' | 'android' | 'android-offline' | string;
  serial: string;
  label: string;
  model: string;
  osVersion: string;
  state: string;
  paired: boolean;
  appId: string;
  online: boolean;
  installed: boolean;
  bundleOuter?: string;
  installedInner?: string;
  installedPatchedSha256?: string;
  originalSha256?: string;
  lastSeen?: string;
}

export interface MobileDetectReportDto {
  kind: string;
  targetId: string;
  label: string;
  bundleId: string;
  appVersion: string;
  catalog: string;
  catalogSha256: string;
  catalogBuildHash: string;
  codeBundleHash: string;
  bundleDir: string;
  bundleBytes: number;
  bundleSha256: string;
  assetCount: number;
  injected: boolean;
  legacyMarker: boolean;
  currentMarker: boolean;
  patchState: string;
  loaderPresent: boolean;
  loaderRoot: string;
  loaderVersion: string;
  sdkVersion: string;
  bootstrapAssembly: string;
  modCount: number;
  modsOk: number;
  modsFailed: number;
  bootstrapLog: string;
  bootstrapTail: string[];
  markers: string[];
  issues: string[];
  detectedAt: string;
}

export interface MobilePackageCandidateDto {
  appId: string;
  name: string;
  version: string;
  hasCache: boolean;
  containerAccessible: boolean;
  matchedBy: string;
}

export interface MobileModEntryDto {
  id: string;
  name: string;
  version: string;
  sdkVersion: string;
  description: string;
  enabled: boolean;
  directory: string;
  hasConfig: boolean;
}

export interface MobileConfigFieldDto {
  name: string;
  kind: 'bool' | 'number' | 'string' | 'other' | string;
  comment: string;
  boolValue: boolean;
  numberValue: number;
  stringValue: string;
}

export interface MobileSkinProfileDto {
  name: string;
  displayName: string;
  author: string;
  description: string;
  cardCount: number;
  active: boolean;
  isDefault: boolean;
  hasMetadata: boolean;
}

export interface MobileSkinStateDto {
  targetId: string;
  skinsRoot: string;
  profiles: MobileSkinProfileDto[];
  activeSkin: string;
  cardSkinModPresent: boolean;
  hasDefaultPool: boolean;
  issues: string[];
}

export interface MobileContentConfigSchemaEntryDto {
  allowValues: string;
  default: string;
  allowMultiple: boolean;
  description: string;
}

export interface MobileContentPackSettingsDto {
  modInstalled: boolean;
  modEnabledInLoader: boolean;
  enabled: boolean;
  fixCharacterFlicker: boolean;
  enableUsmCardVideos: boolean;
  debugLogging: boolean;
  disabledPacks: string[];
  packOptions: Record<string, Record<string, string>>;
  activeLegacyMods: string[];
}

export interface MobileContentPackSummaryDto {
  folderName: string;
  id: string;
  name: string;
  author: string;
  version: string;
  description: string;
  license: string;
  enabled: boolean;
  totalRules: number;
  textureRules: number;
  videoRules: number;
  characterAnimRules: number;
  audioRules: number;
  otherRules: number;
  configSchema: Record<string, MobileContentConfigSchemaEntryDto>;
  selectedOptions: Record<string, string>;
  parseError?: string | null;
}

export interface MobileLegacySkinCandidateDto {
  kind: 'card_skin' | 'audio_skin' | 'character_package' | string;
  id: string;
  name: string;
  detail: string;
}

export interface MobileContentPackStateDto {
  targetId: string;
  packsRoot: string;
  settings: MobileContentPackSettingsDto;
  packs: MobileContentPackSummaryDto[];
  legacyCandidates: MobileLegacySkinCandidateDto[];
  issues: string[];
}

export interface MobileEnvironmentReportDto {
  adb: {
    ok: boolean;
    source: string;
    resolvedPath: string;
    configuredPath: string;
    configInvalid: boolean;
    version: string;
    message: string;
    downloadUrl: string;
  };
  itunes: {
    ok: boolean;
    status: string;
    installed: boolean;
    serviceRunning: boolean;
    serviceName: string;
    executablePath: string;
    message: string;
    downloadUrl: string;
  };
  checkedAt: string;
}

export interface MobileLogEntryDto {
  time: string;
  level: string;
  message: string;
  line?: string;
}

export interface MobileOperationResultDto {
  ok: boolean;
  message: string;
  detail?: string;
}

export interface MobileFileEntryDto {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  modified: string;
}

export interface MobileFileListResultDto {
  targetId: string;
  kind: string;
  rootLabel: string;
  path: string;
  entries: MobileFileEntryDto[];
  error?: string | null;
}

export interface MobileFilePreviewResultDto {
  targetId: string;
  path: string;
  name: string;
  size: number;
  binary: boolean;
  truncated: boolean;
  text?: string | null;
  error?: string | null;
}

export interface LoaderCheckState {
  busy: boolean;
  ok?: boolean;
  version?: string;
  tag?: string;
  publishedAt?: string;
  htmlUrl?: string;
  message?: string;
}

export interface CornerToastState {
  id: number;
  ok: boolean;
  message: string;
  detail?: string;
}

interface DevicesStoreState {
  initialized: boolean;
  targets: MobileTargetDto[];
  active: { kind: string; profileId: string; targetId: string } | null;
  activeTargetId: string;
  selectedId: string;
  logPath: string;
  logs: MobileLogEntryDto[];
  payloadPath: string;
  payloadPresent: boolean;
  payloadVersion: string;
  payloadSdkVersion: string;
  payloadFileCount: number;
  defaultOfflineDir: string;
  pullState: {
    busy: boolean;
    ok?: boolean;
    tag?: string;
    version?: string;
    sdkVersion?: string;
    sha256?: string;
    message?: string;
  };
  env: MobileEnvironmentReportDto | null;
  envExpanded: boolean;
  adbScanResult: { found: boolean; path?: string; candidates?: string[]; message: string } | null;
  busy: { active: boolean; percent: number; message: string; indeterminate: boolean };
  busyLabel: string;
  tab: DeviceTabId;
  manualPkgOpen: boolean;
  detectByTarget: Record<string, MobileDetectReportDto>;
  packagesByTarget: Record<string, MobilePackageCandidateDto[]>;
  modsByTarget: Record<string, MobileModEntryDto[]>;
  skinsByTarget: Record<string, MobileSkinStateDto>;
  contentPacksByTarget: Record<string, MobileContentPackStateDto>;
  opResultByTarget: Record<string, MobileOperationResultDto>;
  loaderCheckByTarget: Record<string, LoaderCheckState>;

  filesTargetId: string;
  filesKind: string;
  filesRootLabel: string;
  filesPath: string;
  filesEntries: MobileFileEntryDto[];
  filesError: string | null;
  filesShowHidden: boolean;
  filesSortBy: 'name' | 'size' | 'modified';
  filesSortDir: 'asc' | 'desc';
  filesSelectedPath: string;
  filesRenamingPath: string | null;
  filesMkdirOpen: boolean;
  filesPreview: MobileFilePreviewResultDto | null;

  configModal: {
    open: boolean;
    targetId: string;
    modId: string;
    path: string;
    text: string;
    fields: MobileConfigFieldDto[];
  } | null;

  experimentalOpen: boolean;
  offlineGuideOpen: boolean;
  cornerToast: CornerToastState | null;

  setTab: (tab: DeviceTabId) => void;
  selectDevice: (targetId: string) => void;
  setEnvExpanded: (expanded: boolean | ((prev: boolean) => boolean)) => void;
  setManualPkgOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  setBusyLabel: (label: string) => void;
  openExperimentalNotice: () => void;
  closeExperimentalNotice: (markSeen?: boolean) => void;
  maybeOpenFirstExperimentalNotice: () => void;
  openOfflineGuide: () => void;
  closeOfflineGuide: () => void;

  setFilesShowHidden: (show: boolean) => void;
  setFilesSort: (by: 'name' | 'size' | 'modified') => void;
  setFilesSelectedPath: (path: string) => void;
  setFilesRenamingPath: (path: string | null) => void;
  setFilesMkdirOpen: (open: boolean) => void;
  closeFilesPreview: () => void;
  closeConfigModal: () => void;
  dismissCornerToast: () => void;
  showCornerToast: (ok: boolean, message: string, detail?: string) => void;
  onHostError: () => void;

  receiveDevices: (payload: Record<string, unknown>) => void;
  receiveOfflineAdded: (payload: { targetId?: string; note?: string }) => void;
  receiveDeviceActive: (payload: Record<string, unknown>) => void;
  receiveDetectProgress: (payload: Record<string, unknown>) => void;
  receiveDetectReport: (payload: MobileDetectReportDto) => void;
  receiveOperationResult: (payload: MobileOperationResultDto, targetId?: string) => void;
  receivePullResult: (payload: Record<string, unknown>) => void;
  receiveLoaderCheckResult: (payload: Record<string, unknown>) => void;
  setLoaderCheckBusy: (targetId: string, busy: boolean) => void;
  setPullBusy: (busy: boolean) => void;
  receivePackages: (payload: { targetId: string; packages: MobilePackageCandidateDto[] }) => void;
  receiveMods: (payload: { targetId: string; mods: MobileModEntryDto[] }) => void;
  receiveModConfig: (payload: {
    targetId: string;
    modId: string;
    path: string;
    text: string;
    fields: MobileConfigFieldDto[];
  }) => void;
  receiveSkins: (payload: MobileSkinStateDto) => void;
  receiveContentPacks: (payload: MobileContentPackStateDto) => void;
  receiveEnvReport: (payload: MobileEnvironmentReportDto) => void;
  receiveAdbScanResult: (payload: { found: boolean; path?: string; candidates?: string[]; message: string }) => void;
  receiveDeviceLog: (entry: MobileLogEntryDto) => void;
  receiveFilesListed: (payload: MobileFileListResultDto) => void;
  receiveFilePreview: (payload: MobileFilePreviewResultDto) => void;
  receiveFilesOpResult: (payload: MobileOperationResultDto) => void;
}

const MAX_LOG_LINES = 500;
let cornerToastSeq = 0;
let cornerToastTimer: number | undefined;

export const useDevicesStore = create<DevicesStoreState>((set, get) => ({
  initialized: false,
  targets: [],
  active: null,
  activeTargetId: '',
  selectedId: '',
  logPath: '',
  logs: [],
  payloadPath: '',
  payloadPresent: false,
  payloadVersion: '',
  payloadSdkVersion: '',
  payloadFileCount: 0,
  defaultOfflineDir: '',
  pullState: { busy: false },
  env: null,
  envExpanded: false,
  adbScanResult: null,
  busy: { active: false, percent: 0, message: '', indeterminate: false },
  busyLabel: '',
  tab: 'overview',
  manualPkgOpen: false,
  detectByTarget: {},
  packagesByTarget: {},
  modsByTarget: {},
  skinsByTarget: {},
  contentPacksByTarget: {},
  opResultByTarget: {},
  loaderCheckByTarget: {},

  filesTargetId: '',
  filesKind: '',
  filesRootLabel: '',
  filesPath: '',
  filesEntries: [],
  filesError: null,
  filesShowHidden: false,
  filesSortBy: 'name',
  filesSortDir: 'asc',
  filesSelectedPath: '',
  filesRenamingPath: null,
  filesMkdirOpen: false,
  filesPreview: null,

  configModal: null,
  experimentalOpen: false,
  offlineGuideOpen: false,
  cornerToast: null,

  setTab: (tab) => set({ tab }),

  selectDevice: (targetId) =>
    set((s) => {
      if (s.selectedId === targetId) return s;
      return {
        selectedId: targetId,
        filesPath: '',
        filesEntries: [],
        filesError: null,
        filesSelectedPath: '',
        filesRenamingPath: null,
      };
    }),

  setEnvExpanded: (expanded) =>
    set((s) => ({
      envExpanded: typeof expanded === 'function' ? expanded(s.envExpanded) : expanded,
    })),

  setManualPkgOpen: (open) =>
    set((s) => ({
      manualPkgOpen: typeof open === 'function' ? open(s.manualPkgOpen) : open,
    })),

  setBusyLabel: (busyLabel) => set({ busyLabel }),

  openExperimentalNotice: () => set({ experimentalOpen: true }),

  closeExperimentalNotice: (markSeen = true) => {
    if (markSeen) {
      try {
        localStorage.setItem(EXPERIMENTAL_NOTICE_STORAGE_KEY, '1');
      } catch {
        // Ignore storage failure
      }
    }
    set({ experimentalOpen: false });
  },

  maybeOpenFirstExperimentalNotice: () => {
    try {
      if (localStorage.getItem(EXPERIMENTAL_NOTICE_STORAGE_KEY) !== '1') {
        set({ experimentalOpen: true });
      }
    } catch {
      // Ignore storage failure
    }
  },

  openOfflineGuide: () => set({ offlineGuideOpen: true }),
  closeOfflineGuide: () => set({ offlineGuideOpen: false }),

  setFilesShowHidden: (filesShowHidden) => set({ filesShowHidden }),

  setFilesSort: (by) =>
    set((s) => {
      if (s.filesSortBy === by) {
        return { filesSortDir: s.filesSortDir === 'asc' ? 'desc' : 'asc' };
      }
      return { filesSortBy: by, filesSortDir: 'asc' };
    }),

  setFilesSelectedPath: (filesSelectedPath) => set({ filesSelectedPath }),
  setFilesRenamingPath: (filesRenamingPath) => set({ filesRenamingPath }),
  setFilesMkdirOpen: (filesMkdirOpen) => set({ filesMkdirOpen }),
  closeFilesPreview: () => set({ filesPreview: null }),
  closeConfigModal: () => set({ configModal: null }),

  dismissCornerToast: () => {
    if (cornerToastTimer !== undefined) {
      window.clearTimeout(cornerToastTimer);
      cornerToastTimer = undefined;
    }
    set({ cornerToast: null });
  },

  showCornerToast: (ok, message, detail) => {
    if (cornerToastTimer !== undefined) {
      window.clearTimeout(cornerToastTimer);
      cornerToastTimer = undefined;
    }
    const id = ++cornerToastSeq;
    set({ cornerToast: { id, ok, message, detail } });
    const duration = ok ? 4800 : 7200;
    cornerToastTimer = window.setTimeout(() => {
      if (get().cornerToast?.id === id) {
        set({ cornerToast: null });
      }
    }, duration);
  },

  onHostError: () =>
    set((s) => ({
      busy: { active: false, percent: 0, message: '', indeterminate: false },
      busyLabel: '',
      pullState: { ...s.pullState, busy: false },
    })),

  receiveDevices: (payload) =>
    set((s) => {
      const targets = (payload.targets as MobileTargetDto[] | undefined) ?? [];
      const active = (payload.active as DevicesStoreState['active']) ?? null;
      const activeTargetId = String(payload.activeTargetId ?? '');
      const logPath = String(payload.logPath ?? s.logPath);
      const incomingLogs = payload.logLines as MobileLogEntryDto[] | undefined;
      let nextLogs = s.logs;
      if (Array.isArray(incomingLogs)) {
        nextLogs = incomingLogs.slice(-MAX_LOG_LINES);
      }

      let nextSelected = s.selectedId;
      const exists = targets.some((t) => t.id === nextSelected);
      if (!nextSelected || !exists) {
        const activeMobile = active?.kind === 'mobile' ? targets.find((t) => t.id === active.targetId) : undefined;
        const firstOnline = targets.find((t) => t.online);
        nextSelected = activeMobile?.id ?? firstOnline?.id ?? targets[0]?.id ?? '';
      }

      return {
        initialized: true,
        targets,
        active,
        activeTargetId,
        selectedId: nextSelected,
        logPath,
        logs: nextLogs,
        payloadPath: String(payload.payloadPath ?? ''),
        payloadPresent: Boolean(payload.payloadPresent),
        payloadVersion: String(payload.payloadVersion ?? ''),
        payloadSdkVersion: String(payload.payloadSdkVersion ?? ''),
        payloadFileCount: Number(payload.payloadFileCount ?? 0),
        defaultOfflineDir: String(payload.defaultOfflineDir ?? s.defaultOfflineDir),
      };
    }),

  receiveOfflineAdded: (payload) => {
    const targetId = String(payload.targetId ?? '');
    if (targetId) {
      set({
        selectedId: targetId,
        filesPath: '',
        filesEntries: [],
        filesError: null,
        filesSelectedPath: '',
        filesRenamingPath: null,
      });
    }
    if (payload.note) {
      get().showCornerToast(true, payload.note);
    }
  },

  receiveDeviceActive: (payload) =>
    set({ activeTargetId: String(payload.targetId ?? '') }),

  receiveDetectProgress: (payload) =>
    set((s) => {
      const active = Boolean(payload.active);
      const next = {
        active,
        percent: Number(payload.percent ?? 0),
        message: String(payload.message ?? ''),
        indeterminate: Boolean(payload.indeterminate),
      };
      return {
        busy: next,
        busyLabel: active ? s.busyLabel : '',
      };
    }),

  receiveDetectReport: (report) =>
    set((s) => ({
      detectByTarget: {
        ...s.detectByTarget,
        [report.targetId]: report,
      },
    })),

  receiveOperationResult: (result, targetId) => {
    set((s) => {
      const tid = targetId || s.selectedId;
      return {
        opResultByTarget: tid
          ? { ...s.opResultByTarget, [tid]: result }
          : s.opResultByTarget,
        busy: { active: false, percent: 100, message: '', indeterminate: false },
        busyLabel: '',
      };
    });
    get().showCornerToast(Boolean(result.ok), result.message || (result.ok ? '操作完成' : '操作失败'), result.detail);
  },

  receivePullResult: (payload) => {
    const ok = Boolean(payload.ok);
    set({
      pullState: {
        busy: false,
        ok,
        tag: payload.tag ? String(payload.tag) : undefined,
        version: payload.version ? String(payload.version) : undefined,
        sdkVersion: payload.sdkVersion ? String(payload.sdkVersion) : undefined,
        sha256: payload.sha256 ? String(payload.sha256) : undefined,
        message: payload.message ? String(payload.message) : undefined,
      },
    });
    if (ok) {
      get().showCornerToast(true, `已拉取最新载荷 ${String(payload.tag ?? '')}`.trim());
    } else if (payload.message) {
      get().showCornerToast(false, '拉取最新载荷失败', String(payload.message));
    }
  },

  receiveLoaderCheckResult: (payload) =>
    set((s) => {
      const tid = String(payload.targetId ?? s.selectedId);
      return {
        loaderCheckByTarget: {
          ...s.loaderCheckByTarget,
          [tid]: {
            busy: false,
            ok: Boolean(payload.ok),
            version: payload.version ? String(payload.version) : '',
            tag: payload.tag ? String(payload.tag) : '',
            publishedAt: payload.publishedAt ? String(payload.publishedAt) : '',
            htmlUrl: payload.htmlUrl ? String(payload.htmlUrl) : '',
            message: payload.message ? String(payload.message) : '',
          },
        },
      };
    }),

  setLoaderCheckBusy: (targetId, busy) =>
    set((s) => ({
      loaderCheckByTarget: {
        ...s.loaderCheckByTarget,
        [targetId]: {
          ...(s.loaderCheckByTarget[targetId] ?? {}),
          busy,
        },
      },
    })),

  setPullBusy: (busy) =>
    set((s) => ({ pullState: { ...s.pullState, busy } })),

  receivePackages: ({ targetId, packages }) =>
    set((s) => ({
      packagesByTarget: { ...s.packagesByTarget, [targetId]: packages ?? [] },
    })),

  receiveMods: ({ targetId, mods }) =>
    set((s) => ({
      modsByTarget: { ...s.modsByTarget, [targetId]: mods ?? [] },
    })),

  receiveModConfig: (payload) =>
    set({
      configModal: {
        open: true,
        targetId: payload.targetId,
        modId: payload.modId,
        path: payload.path,
        text: payload.text,
        fields: payload.fields ?? [],
      },
    }),

  receiveSkins: (state) =>
    set((s) => ({
      skinsByTarget: { ...s.skinsByTarget, [state.targetId]: state },
    })),

  receiveContentPacks: (state) =>
    set((s) => ({
      contentPacksByTarget: { ...s.contentPacksByTarget, [state.targetId]: state },
    })),

  receiveEnvReport: (env) =>
    set((s) => {
      const hasIssue = !env.adb.ok || !env.itunes.ok;
      return {
        env,
        envExpanded: s.env === null ? hasIssue : s.envExpanded,
      };
    }),

  receiveAdbScanResult: (adbScanResult) => {
    set({ adbScanResult });
    get().showCornerToast(adbScanResult.found, adbScanResult.message);
  },

  receiveDeviceLog: (entry) =>
    set((s) => {
      const next = [...s.logs, entry];
      if (next.length > MAX_LOG_LINES) {
        return { logs: next.slice(-MAX_LOG_LINES) };
      }
      return { logs: next };
    }),

  receiveFilesListed: (payload) =>
    set({
      filesTargetId: payload.targetId,
      filesKind: payload.kind,
      filesRootLabel: payload.rootLabel || '根目录',
      filesPath: payload.path || '',
      filesEntries: payload.entries ?? [],
      filesError: payload.error ?? null,
      filesSelectedPath: '',
      filesRenamingPath: null,
    }),

  receiveFilePreview: (filesPreview) => set({ filesPreview }),

  receiveFilesOpResult: (res) => {
    get().showCornerToast(Boolean(res.ok), res.message || (res.ok ? '文件操作完成' : '文件操作失败'), res.detail);
  },
}));
