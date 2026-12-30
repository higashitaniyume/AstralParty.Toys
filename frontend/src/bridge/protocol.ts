// Typed IPC protocol between HybridWindow (WPF WebView2 host) and the React WebUI.
// Derived directly from HybridWindow.*.cs and HybridWindow.Dispatcher.cs.

export type PageId =
  | 'home'
  | 'tools'
  | 'speedhack'
  | 'mods'
  | 'workshop'
  | 'workshopDetail'
  | 'workshopAuthor'
  | 'skins'
  | 'profiles'
  | 'account'
  | 'hub'
  | 'devices'
  | 'wiki'
  | 'settings';

export type SidebarPageId =
  | 'home'
  | 'tools'
  | 'speedhack'
  | 'mods'
  | 'workshop'
  | 'skins'
  | 'profiles'
  | 'account'
  | 'hub'
  | 'devices';

export type AppLanguage = 'zh-Hans' | 'zh-Hant' | 'en' | 'ja' | 'auto';
export type ConcreteLanguage = 'zh-Hans' | 'zh-Hant' | 'en' | 'ja';
export type ResizeEdge =
  | 'left'
  | 'right'
  | 'top'
  | 'topLeft'
  | 'topRight'
  | 'bottom'
  | 'bottomLeft'
  | 'bottomRight';

export type LaunchMode = 'steam' | 'bypassSteam' | 'taptap' | string;

export interface AppVersionPayload {
  version: string;
  fileVersion: string;
  commit: string;
  commitFull: string;
  configuration: string;
  isLocalBuild: boolean;
  runtime: string;
  architecture: string;
  operatingSystem: string;
  embeddedLoaderVersion: string;
  embeddedSdkVersion: string;
  assemblyTime: string;
  appDirectory: string;
  shortLabel: string;
  detailText: string;
  loaderStatusKnown?: boolean;
  gameDirectory?: string;
  gameRunning?: boolean;
  loaderPresent?: boolean;
  loaderDisabled?: boolean;
  loaderManaged?: boolean;
  loaderOrigin?: string;
  installedLoaderVersion?: string;
  installedSdkVersion?: string;
  installedModCount?: number;
  installState?: string;
  issues?: string[];
  versionSource?: string;
  manifestStaleVersion?: string;
  foreignDllDescription?: string;
}

export interface PortraitItem {
  id?: number;
  name?: string;
  title?: string;
  imageUrl?: string;
  skinName?: string;
  [key: string]: unknown;
}

export interface HomeDataPayload {
  portraits?: PortraitItem[];
  maps?: unknown[];
  characters?: unknown[];
  cards?: unknown[];
  relics?: unknown[];
  items?: unknown[];
  events?: unknown[];
  destinies?: unknown[];
  monsters?: unknown[];
  launchMode?: LaunchMode;
  steamBypass?: boolean;
  [key: string]: unknown;
}

export interface LoggingModuleOption {
  key: string;
  label: string;
}

export interface LibrarySettingsPayload {
  libraryRoot: string;
  defaultLibraryRoot: string;
  replaysRoot: string;
  logsRoot: string;
  currentLogFile: string;
  loggingLevel: string;
  loggingEnabledLevels: string[];
  loggingCategoryLevels: Record<string, string>;
  loggingModules: LoggingModuleOption[];
  loggingRetentionDays: number;
  loggingMaxFileMb: number;
  autoMaintain: boolean;
  keepInGame: boolean;
  capacity: number;
  language: AppLanguage;
  hiddenSidebarPages: SidebarPageId[];
  workshopUrl: string;
  defaultWorkshopUrl: string;
  workshopDownloadThreads: number;
  workshopConsentVersion: number;
  workshopConsented: boolean;
  workshopConsentAt?: string;
  autoCheckUpdates: boolean;
  autoDownloadUpdates: boolean;
  autoInstallUpdates: boolean;
  autoChangelogPopup: boolean;
  githubMirrorType: string;
  customGitHubMirrorUrl: string;
}

export interface GameProfileView {
  id: string;
  label: string;
  directory: string;
  edition?: string;
  editionLabel?: string;
  active: boolean;
  directoryExists: boolean;
  valid: boolean;
  exeName?: string | null;
  isKnownAstralGame?: boolean;
  appCompany?: string | null;
  appProduct?: string | null;
  [key: string]: unknown;
}

export interface UnifiedTargetItem {
  id: string;
  kind: 'local' | 'mobile';
  label: string;
  subtitle: string;
  editionLabel?: string;
  active: boolean;
  online: boolean;
  valid: boolean;
}

export interface GameProfilesPayload {
  profiles: GameProfileView[];
  activeId?: string | null;
  drives: string[];
  targets: UnifiedTargetItem[];
  activeTargetId?: string;
}

export type TargetUnsupportedKey =
  | 'characterSkins'
  | 'audioSkins'
  | 'fonts'
  | 'resourceMods'
  | 'modProfiles'
  | 'historyRollback'
  | 'launchGame';

export interface TargetChangedPayload {
  kind: 'local' | 'mobile';
  targetId: string;
  deviceLabel: string;
  deviceKind: string;
  serial: string;
  appId: string;
  online: boolean;
  unsupported: TargetUnsupportedKey[] | string[];
}

export interface ChangelogModalPayload {
  trigger: string;
  defaultTab: 'app' | 'loader';
  isAutoPopup: boolean;
  autoChangelogPopup: boolean;
  appPrevVersion: string;
  appCurrentVersion: string;
  appTargetVersion: string;
  appSource: string;
  appMarkdown: string;
  loaderPrevVersion: string;
  loaderCurrentVersion: string;
  loaderEmbeddedVersion: string;
  loaderTargetVersion: string;
  loaderSource: string;
  loaderMarkdown: string;
}

export interface ChangelogModalRefreshPayload {
  appMarkdown: string;
  appSource: string;
  loaderMarkdown: string;
  loaderSource: string;
}

export interface AppUpdateStatePayload {
  status?: string;
  phase?: string;
  checking?: boolean;
  downloading?: boolean;
  downloaded?: boolean;
  hasUpdate?: boolean;
  latestVersion?: string;
  currentVersion?: string;
  releaseNotes?: string;
  releaseDate?: string;
  runtimeKind?: string;
  isInstaller?: boolean;
  packageForm?: string;
  updateMode?: string;
  isDelta?: boolean;
  fullSizeBytes?: number;
  deltaSizeBytes?: number;
  fellBackToFull?: boolean;
  manualReason?: string;
  progress?: number;
  percent?: number | null;
  bytesReceived?: number;
  receivedBytes?: number;
  totalBytes?: number;
  error?: string | null;
  packageKind?: string;
  switchToInstaller?: boolean;
  canSwitchToInstaller?: boolean;
  superseded?: boolean;
  [key: string]: unknown;
}

export interface ModEntry {
  id?: string;
  workshopId?: string;
  name?: string;
  fileName: string;
  version?: string;
  author?: string;
  description?: string;
  enabled: boolean;
  isBuiltIn?: boolean;
  hasConfig?: boolean;
  configPath?: string;
  workshopId?: string;
  platforms?: string[];
  [key: string]: unknown;
}

export interface ModStatusPayload {
  status?: {
    gameDirectory?: string;
    gameExeName?: string;
    unityStructureValid?: boolean;
    isKnownAstralGame?: boolean;
    appCompany?: string;
    appProduct?: string;
    gameRunning?: boolean;
    installed?: boolean;
    installState?: string;
    issues?: string[];
    loaderPresent?: boolean;
    loaderDisabled?: boolean;
    loaderMissing?: boolean;
    loaderManaged?: boolean;
    loaderOrigin?: string;
    canRestoreLoader?: boolean;
    loaderRootExists?: boolean;
    bundleLoaderPresent?: boolean;
    coreMissing?: boolean;
    installedVersion?: string;
    versionSource?: string;
    manifestStaleVersion?: string;
    foreignDllDescription?: string;
    installedSdkVersion?: string;
    embeddedVersion?: string;
    embeddedSdkVersion?: string;
    message?: string;
    latestVersion?: string;
    latestUrl?: string;
    mods?: ModEntry[];
    [key: string]: unknown;
  };
  builtInMods?: string[];
  [key: string]: unknown;
}

export interface ModProfileItem {
  id: string;
  name: string;
  note?: string;
  active?: boolean;
  dirty?: boolean;
  missingCount?: number;
  extraCount?: number;
  modCount?: number;
  enabledCount?: number;
  updatedAt?: string;
  updatedAtUtc?: string;
  [key: string]: unknown;
}

export interface ModProfilesPayload {
  profiles?: ModProfileItem[];
  activeId?: string | null;
  nameMaxLength?: number;
  namePattern?: string;
  maxNoteLength?: number;
  error?: string;
  [key: string]: unknown;
}

export interface SpeedhackStatusPayload {
  gameDirectory?: string;
  installed?: boolean;
  gameRunning?: boolean;
  mode?: string;
  speed?: number;
  unityMinSpeed?: number;
  unityMaxSpeed?: number;
  nativeMinSpeed?: number;
  nativeMaxSpeed?: number;
  toggleKey?: string;
  speedUpKey?: string;
  speedDownKey?: string;
  useNumpadKeys?: boolean;
  toggleRestoresSpeed?: boolean;
  speedStep?: number;
  canSelectUnity?: boolean;
  canSelectNative?: boolean;
  config?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface SpeedModeResultPayload {
  ok?: boolean;
  mode?: string;
  speed?: number;
  message?: string;
  [key: string]: unknown;
}

export interface ToysLogEntry {
  timestamp?: string;
  level?: string;
  category?: string;
  message?: string;
  raw?: string;
}

// Inbound messages sent from C# HybridWindow -> WebUI
export type HostMessage =
  | { type: 'windowState'; maximized: boolean }
  | { type: 'toast'; message: string }
  | { type: 'loading'; active: boolean; message?: string }
  | { type: 'error'; message: string }
  | { type: 'appVersion'; payload: AppVersionPayload }
  | { type: 'changelog'; payload: { markdown: string } }
  | { type: 'loaderChangelog'; payload: { markdown: string; source: string; error?: string } }
  | { type: 'changelogModal'; payload: ChangelogModalPayload }
  | { type: 'changelogModalRefresh'; payload: ChangelogModalRefreshPayload }
  | { type: 'appUpdateState'; payload: AppUpdateStatePayload }
  | { type: 'appUninstallInfo'; payload: Record<string, unknown> }
  | { type: 'appUninstallResult'; payload: { ok: boolean; message: string; removedLoaders?: unknown; exePath?: string } }
  | { type: 'homeData'; payload: HomeDataPayload }
  | { type: 'launchModeSync'; payload: { mode: LaunchMode } }
  | { type: 'steamBypassSync'; payload: { enabled: boolean } }
  | { type: 'librarySettings'; payload: LibrarySettingsPayload }
  | { type: 'gameProfiles'; payload: GameProfilesPayload }
  | { type: 'gameScanProgress'; payload: { mode: string; running: boolean; message: string; current?: string } }
  | { type: 'gameScanResult'; payload: { mode: string; candidates: unknown[] } }
  | { type: 'targetChanged'; payload: TargetChangedPayload }
  | { type: 'modStatus'; payload: ModStatusPayload }
  | { type: 'modRecoveryDone' }
  | {
      type: 'modLoaderGameRunningWarning';
      payload: {
        actionLabel?: string;
        message?: string;
        retry?: Record<string, unknown>;
      };
    }
  | { type: 'modLoaderProgress'; payload: Record<string, unknown> }
  | { type: 'modLoaderConfig'; payload: { config: Record<string, unknown>; bootOverlay?: Record<string, unknown>; bootOverlayPath?: string } }
  | { type: 'modSpeedhackSync'; payload: { config?: Record<string, unknown>; [key: string]: unknown } }
  | { type: 'modConfigFields'; payload: { fileName: string; fields: unknown[] } }
  | { type: 'modUpdateCheck'; payload: Record<string, unknown> }
  | { type: 'modPackageFileSelected'; payload: Record<string, unknown> }
  | { type: 'modPackageImportResult'; payload: Record<string, unknown> }
  | { type: 'modImportConfirm'; payload: Record<string, unknown> }
  | { type: 'modRollbackVersions'; payload: Record<string, unknown> }
  | { type: 'modLogExportPreview'; payload: Record<string, unknown> }
  | { type: 'modLogExportResult'; payload: Record<string, unknown> }
  | { type: 'modBatchUpdateProgress'; payload: Record<string, unknown> }
  | { type: 'modBatchUpdateResult'; payload: Record<string, unknown> }
  | { type: 'modProfiles'; payload: ModProfilesPayload }
  | { type: 'modProfilePlan'; payload: Record<string, unknown> }
  | { type: 'modProfileApplyResult'; payload: Record<string, unknown> }
  | { type: 'modProfilePackageExportResult'; payload: Record<string, unknown> }
  | { type: 'modProfilePackageInspection'; payload: Record<string, unknown> }
  | { type: 'modProfilePackageImportResult'; payload: Record<string, unknown> }
  | { type: 'modHistoryEntries'; payload: Record<string, unknown> }
  | { type: 'modHistoryRollbackResult'; payload: Record<string, unknown> }
  | { type: 'speedhackStatus'; payload: SpeedhackStatusPayload }
  | { type: 'speedModeResult'; payload: SpeedModeResultPayload }
  | { type: 'toysLog'; payload: ToysLogEntry }
  | { type: 'toysLogsBatch'; payload: { lines: ToysLogEntry[] } }
  | { type: 'toysLogHistory'; payload: { lines: ToysLogEntry[] } }
  | { type: 'replayLibrary'; payload: Record<string, unknown> }
  | { type: 'libraryResult'; payload: Record<string, unknown> }
  | { type: 'replayDownloadState'; payload: Record<string, unknown> }
  | { type: 'report'; payload: Record<string, unknown> }
  | { type: 'frameDetail'; payload: Record<string, unknown> }
  | { type: 'accountProfiles'; payload: Record<string, unknown> }
  | { type: 'workshopList'; payload: Record<string, unknown> }
  | { type: 'workshopDetail'; payload: Record<string, unknown> }
  | { type: 'workshopOpenMod'; payload: { id: string; version?: string } }
  | { type: 'workshopProgress'; payload: Record<string, unknown> }
  | { type: 'workshopResult'; payload: Record<string, unknown> }
  | { type: 'workshopInstallConfirm'; payload: Record<string, unknown> }
  | { type: 'workshopConsentRequired'; payload: Record<string, unknown> }
  | { type: 'workshopConsent'; payload: Record<string, unknown> }
  | { type: 'workshopModVersions'; payload: Record<string, unknown> }
  | { type: 'workshopResourceList'; payload: Record<string, unknown> }
  | { type: 'workshopResourceDetail'; payload: Record<string, unknown> }
  | { type: 'workshopOpenResource'; payload: { id: string; version?: string } }
  | { type: 'workshopResourceProgress'; payload: Record<string, unknown> }
  | { type: 'workshopResourceResult'; payload: Record<string, unknown> }
  | { type: 'workshopStickers'; payload: Record<string, unknown> }
  | { type: 'workshopStickerCatalog'; payload: Record<string, unknown> }
  | { type: 'workshopStickerCatalogProgress'; payload: Record<string, unknown> }
  | { type: 'workshopStickerToggle'; payload: Record<string, unknown> }
  | { type: 'workshopResourceStickers'; payload: Record<string, unknown> }
  | { type: 'workshopResourceStickerToggle'; payload: Record<string, unknown> }
  | { type: 'workshopAuthor'; payload: Record<string, unknown> }
  | { type: 'workshopPostCommentResult'; payload: Record<string, unknown> }
  | { type: 'workshopMediaCached'; payload: Record<string, unknown> }
  | { type: 'resourceModsStatus'; payload: Record<string, unknown> }
  | { type: 'resourceModsProgress'; payload: Record<string, unknown> }
  | { type: 'resourceModsPaused'; payload: { paused: boolean } }
  | { type: 'resourceModsOperation'; payload: Record<string, unknown> }
  | { type: 'resourceModMeta'; payload: Record<string, unknown> }
  | { type: 'resourceModMetaSaved'; payload: Record<string, unknown> }
  | { type: 'skinsOverviewInspected'; payload: Record<string, unknown> }
  | { type: 'skinsOverviewImported'; payload: Record<string, unknown> }
  | { type: 'skinsExportDefaults'; payload: Record<string, unknown> }
  | { type: 'skinsProfiles'; payload: Record<string, unknown> }
  | { type: 'skinsCards'; payload: Record<string, unknown> }
  | { type: 'skinsCardUpdated'; payload: Record<string, unknown> }
  | { type: 'skinsLegacyImported'; payload: Record<string, unknown> }
  | { type: 'skinsExportConfirm'; payload: { fileName: string; token: string } }
  | { type: 'skinsDownloadConfirm'; payload?: Record<string, unknown> }
  | { type: 'skinsDownloadState'; payload: { running?: boolean; phase?: string; percent?: number; [key: string]: unknown } }
  | { type: 'skinsDefaultPackPlan'; payload: Record<string, unknown> }
  | { type: 'skinsAnimationState'; payload: Record<string, unknown> }
  | { type: 'skinsAnimationCropSource'; payload: Record<string, unknown> }
  | { type: 'skinsCropSource'; payload: Record<string, unknown> }
  | { type: 'skinsCropSaved'; payload: Record<string, unknown> }
  | { type: 'characterSkins'; payload: Record<string, unknown> }
  | { type: 'characterExportTasks'; payload: Record<string, unknown> }
  | { type: 'characterTemplateState'; payload: Record<string, unknown> }
  | { type: 'characterCropOpen'; payload: Record<string, unknown> }
  | { type: 'characterCropSaved'; payload: Record<string, unknown> }
  | { type: 'characterSchemePackageAttached'; payload: Record<string, unknown> }
  | { type: 'characterSchemesSaved'; payload: Record<string, unknown> }
  | { type: 'audioSkinProfiles'; payload: Record<string, unknown> }
  | { type: 'audioSkinItems'; payload: Record<string, unknown> }
  | { type: 'audioSkinExtractProgress'; payload: Record<string, unknown> }
  | { type: 'audioSkinExtractDone'; payload?: Record<string, unknown> }
  | { type: 'audioSkinBatchPreview'; payload: Record<string, unknown> }
  | { type: 'skinChanceState'; payload: Record<string, unknown> }
  | { type: 'skinChanceDetailState'; payload: Record<string, unknown> }
  | { type: 'skinChanceBusy'; payload: Record<string, unknown> }
  | { type: 'skinChanceMarket'; payload: Record<string, unknown> }
  | { type: 'systemFonts'; payload: Record<string, unknown> }
  | { type: 'fontModApplied'; payload: Record<string, unknown> }
  | { type: 'backgroundList'; payload: Record<string, unknown> }
  | { type: 'backgroundFrameNeeded'; payload: Record<string, unknown> }
  | { type: 'backgroundFrameSaved'; payload: Record<string, unknown> }
  | { type: 'homeBgStatus'; payload: Record<string, unknown> }
  | { type: 'homeBgBusy'; payload: Record<string, unknown> }
  | { type: 'homeBgConfirmImageReplace'; payload: Record<string, unknown> }
  | { type: 'gameDataMigrationStatus'; payload: Record<string, unknown> }
  | { type: 'gameDataMigrationPicked'; payload: Record<string, unknown> }
  | { type: 'gameDataMigrationProgress'; payload: Record<string, unknown> }
  | { type: 'gameDataMigrationDone'; payload: Record<string, unknown> }
  | { type: 'gameDataCleanupStatus'; payload: Record<string, unknown> }
  | { type: 'gameDataCleanupDone'; payload: Record<string, unknown> }
  | { type: 'toysStorageStatus'; payload: Record<string, unknown> }
  | { type: 'devices'; payload: Record<string, unknown> }
  | { type: 'deviceOfflineAdded'; payload: Record<string, unknown> }
  | { type: 'deviceActive'; payload: Record<string, unknown> }
  | { type: 'deviceEnvReport'; payload: Record<string, unknown> }
  | { type: 'deviceDetectProgress'; payload: Record<string, unknown> }
  | { type: 'deviceDetectReport'; payload: Record<string, unknown> }
  | { type: 'deviceAdbScanResult'; payload: Record<string, unknown> }
  | { type: 'devicePackages'; payload: Record<string, unknown> }
  | { type: 'deviceMods'; payload: Record<string, unknown> }
  | { type: 'deviceModConfig'; payload: Record<string, unknown> }
  | { type: 'deviceSkins'; payload: Record<string, unknown> }
  | { type: 'deviceContentPacks'; payload: Record<string, unknown> }
  | { type: 'deviceOperationResult'; payload: Record<string, unknown> }
  | { type: 'devicePullResult'; payload: Record<string, unknown> }
  | { type: 'deviceLoaderCheckResult'; payload: Record<string, unknown> }
  | { type: 'deviceLog'; payload: Record<string, unknown> }
  | { type: 'deviceFilesListed'; payload: Record<string, unknown> }
  | { type: 'deviceFilePreview'; payload: Record<string, unknown> }
  | { type: 'deviceFilesOpResult'; payload: Record<string, unknown> }
  | {
      type: 'cutinSaveResult';
      payload: { saved: boolean; canceled?: boolean; path?: string; error?: string };
    }
  | {
      type: 'cutinSharedBufferError';
      payload: { transferId?: string; sessionId?: string; error: string };
    }
  | {
      type: 'cutinUsmPipeAck';
      payload: { sessionId: string; frameIndex: number; ok: boolean; error?: string };
    }
  | {
      type: 'cutinApplyProgress';
      payload: { stage?: string; percent?: number; message?: string };
    }
  | {
      type: 'cutinApplyResult';
      payload: {
        ok?: boolean;
        missingFfmpeg?: boolean;
        error?: string;
        packId?: string;
        heroId?: number;
        skinItemId?: number;
        videoKey?: string;
        frameCount?: number;
        fileSizeBytes?: number;
        hasAlpha?: boolean;
      };
    }
  | { type: `hub${string}`; [key: string]: unknown }
  | { type: `myAccount${string}`; [key: string]: unknown }
  | { type: `cp${string}`; payload: Record<string, unknown> }
  | { type: `usm${string}`; payload: Record<string, unknown> }
  | { type: `mediaTools${string}`; payload: Record<string, unknown> }
  | { type: `forge${string}`; payload: Record<string, unknown> };

// Outbound messages sent from WebUI -> C# HybridWindow
export type ClientMessage =
  | { type: 'ready' }
  | { type: 'windowDrag' }
  | { type: 'windowResize'; edge: ResizeEdge }
  | { type: 'windowMinimize' }
  | { type: 'windowToggleMaximize' }
  | { type: 'windowClose' }
  | { type: 'bootProgress'; percent: number; detail?: string }
  | { type: 'windowStateGet' }
  | { type: 'closeWindow' }
  | { type: 'uiThemeChanged'; light: boolean }
  | { type: 'setSidebarHiddenPages'; hiddenPages: SidebarPageId[] }
  | { type: 'openBrowser'; url: string }
  | { type: 'clientError'; message: string; source?: string; stack?: string }
  | { type: 'getHomeData' }
  | { type: 'getAppVersion' }
  | { type: 'copyVersionInfo' }
  | { type: 'changelogGet' }
  | { type: 'loaderChangelogGet'; fresh?: boolean }
  | { type: 'openChangelogModal'; tab?: 'app' | 'loader' }
  | { type: 'markChangelogSeen' }
  | { type: 'setAutoChangelogPopup'; enabled: boolean }
  | { type: 'getAppUpdateState' }
  | { type: 'checkAppUpdate' }
  | { type: 'startAppUpdateDownload' }
  | { type: 'cancelAppUpdateDownload' }
  | { type: 'applyAppUpdate' }
  | { type: 'setAppUpdateSwitchToInstaller'; enabled: boolean }
  | { type: 'appUninstallInfo' }
  | { type: 'appUninstall'; [key: string]: unknown }
  | { type: 'launchGame'; mode?: LaunchMode; bypassSteam?: boolean }
  | { type: 'setLaunchMode'; mode: LaunchMode }
  | { type: 'setSteamBypass'; enabled: boolean }
  | { type: 'setLanguage'; language: AppLanguage }
  | { type: 'libraryGetSettings' }
  | { type: 'librarySaveSettings'; [key: string]: unknown }
  | { type: 'libraryOpenFolder' }
  | { type: 'libraryBrowseRoot' }
  | { type: 'openDataRoot' }
  | { type: 'openLogsFolder' }
  | { type: 'toysLogsRequest' }
  | { type: 'setLoggingLevel'; [key: string]: unknown }
  | { type: 'setLoggingSettings'; [key: string]: unknown }
  | { type: 'gameProfilesGet' }
  | { type: 'gameProfileBrowse' }
  | { type: 'gameProfileAddPath'; directory: string; activate?: boolean }
  | { type: 'gameProfileSetActive'; id: string }
  | { type: 'gameProfileUpdate'; id: string; label?: string; edition?: string }
  | { type: 'gameProfileRemove'; id: string }
  | { type: 'gameProfileOpen'; id: string }
  | { type: 'gameScanQuick' }
  | { type: 'gameScanDeep'; drive: string }
  | { type: 'gameScanCancel' }
  | { type: 'targetSetActive'; id: string }
  | { type: 'modStatus' }
  | { type: 'modDetect' }
  | { type: 'modBrowse' }
  | { type: 'modInstall'; overwriteDll?: boolean; allowDowngrade?: boolean }
  | { type: 'modUninstall'; force?: boolean }
  | { type: 'modDisableLoader' }
  | { type: 'modRestoreLoader'; mirrorType?: string; customMirrorUrl?: string }
  | { type: 'modDownloadUpdate'; [key: string]: unknown }
  | { type: 'modPickPackageFile' }
  | { type: 'modImportPackage'; path: string; overwriteDll?: boolean; allowDowngrade?: boolean }
  | { type: 'modPickImport' }
  | { type: 'modImport'; path: string }
  | { type: 'modImportConfirmAnswer'; allow: boolean }
  | { type: 'modDelete'; fileName: string }
  | { type: 'modDeleteBatch'; fileNames: string[] }
  | { type: 'modToggle'; fileName: string; enabled: boolean }
  | { type: 'modToggleBatch'; fileNames: string[]; enabled: boolean }
  | { type: 'modOpenConfig'; fileName: string }
  | { type: 'modOpenConfigRaw'; fileName: string }
  | { type: 'modReadConfigFields'; fileName: string }
  | { type: 'modSaveConfigFields'; fileName: string; fields: unknown[] }
  | { type: 'modReadLoaderConfig' }
  | { type: 'modSaveLoaderConfig'; config: Record<string, unknown>; bootOverlay?: Record<string, unknown> }
  | { type: 'modOpenModsFolder' }
  | { type: 'modOpenModFolder'; fileName: string; disabledFolder?: boolean }
  | { type: 'modOpenSdkFolder' }
  | { type: 'modOpenLogsFolder' }
  | { type: 'modLogExportPreview' }
  | {
      type: 'modLogExport';
      scope: 'today' | 'recent' | 'all';
      recentCount?: number;
      includePlayerLog?: boolean;
      includeCrashDumps?: boolean;
      crashDumpScope?: 'follow' | 'latest3' | 'all';
      includeToysLogs?: boolean;
      includeSystemHardware?: boolean;
      includeGameAndHotUpdate?: boolean;
      includeModDetailsAndConfigs?: boolean;
      includeWindowsCrashEvents?: boolean;
      includeProcessModules?: boolean;
      destination?: 'desktop' | 'browse';
    }
  | { type: 'modRollbackList' }
  | { type: 'modRollbackApply'; version: string }
  | { type: 'modSyncSpeedhack' }
  | { type: 'modSaveSpeedhack'; [key: string]: unknown }
  | { type: 'modCheckUpdate'; [key: string]: unknown }
  | { type: 'modProfilesGet' }
  | { type: 'modProfileCapture'; [key: string]: unknown }
  | { type: 'modProfileUpdate'; [key: string]: unknown }
  | { type: 'modProfilePlan'; [key: string]: unknown }
  | { type: 'modProfileApply'; [key: string]: unknown }
  | { type: 'modProfileExportPackage'; [key: string]: unknown }
  | { type: 'modProfilePickPackage' }
  | { type: 'modProfileImportPackage'; [key: string]: unknown }
  | { type: 'modProfileRename'; [key: string]: unknown }
  | { type: 'modProfileDelete'; [key: string]: unknown }
  | { type: 'modProfileSetNote'; [key: string]: unknown }
  | { type: 'modProfileClearActive' }
  | { type: 'modHistoryList' }
  | { type: 'modHistoryRollback'; [key: string]: unknown }
  | { type: 'speedhackStatus' }
  | { type: 'speedhackDetect' }
  | { type: 'speedhackBrowse' }
  | { type: 'speedhackInstall'; overwriteDll?: boolean }
  | { type: 'speedhackUninstall'; force?: boolean }
  | { type: 'speedhackSaveConfig'; config: Record<string, unknown>; afterSave?: string; overwriteDll?: boolean }
  | { type: 'speedhackResetConfig' }
  | { type: 'speedhackPushConfig' }
  | { type: 'speedhackEditConfig' }
  | { type: 'speedhackOpenGameDir' }
  | { type: 'speedModeRead'; requestId?: number }
  | { type: 'speedModeSave'; requestId?: number; [key: string]: unknown }
  | { type: 'openReplay' }
  | { type: 'openRecentReplay'; token: string }
  | { type: 'refreshReplays' }
  | { type: 'getFrame'; index: number }
  | { type: 'export' }
  | { type: 'exportRelics'; format?: string }
  | { type: 'exportShops'; format?: string }
  | { type: 'libraryArchive'; ids: string[] }
  | { type: 'libraryArchiveOldest'; count: number }
  | { type: 'libraryRestore'; ids: string[]; allowUnparseable?: boolean }
  | { type: 'libraryUpgrade'; ids: string[] }
  | { type: 'libraryDelete'; ids: string[]; target?: 'library' | 'game' | 'both' }
  | { type: 'libraryMaintain' }
  | { type: 'libraryImport' }
  | { type: 'replayDownload'; [key: string]: unknown }
  | { type: 'replayDownloadCancel' }
  | { type: 'accountProfilesGet' }
  | { type: 'accountProfileCreate'; name: string }
  | { type: 'accountProfileRename'; name: string; newName: string }
  | { type: 'accountProfileDelete'; name: string }
  | { type: 'accountProfileActivate'; name: string | null }
  | { type: 'accountProfileOpen'; name: string | null }
  | { type: 'accountProfileLaunch'; name?: string | null; mode?: LaunchMode; bypassSteam?: boolean }
  | { type: 'accountProfileSetNote'; name: string; note: string | null }
  | { type: 'accountProfileSetWindowTitle'; enabled: boolean }
  | { type: 'workshopList'; [key: string]: unknown }
  | { type: 'workshopDetail'; [key: string]: unknown }
  | { type: 'workshopInstall'; [key: string]: unknown }
  | { type: 'workshopInstallBatch'; items: Array<{ id: string; version?: string; name?: string }> }
  | { type: 'workshopInstallConfirmAnswer'; accept: boolean }
  | { type: 'workshopCancelDownload'; [key: string]: unknown }
  | { type: 'workshopConsent'; [key: string]: unknown }
  | { type: 'workshopModVersions'; refresh?: boolean; interactive?: boolean }
  | { type: 'workshopSetDownloadThreads'; [key: string]: unknown }
  | { type: 'workshopResourceList'; [key: string]: unknown }
  | { type: 'workshopResourceDetail'; [key: string]: unknown }
  | { type: 'workshopResourceInstall'; [key: string]: unknown }
  | { type: 'workshopStickers'; [key: string]: unknown }
  | { type: 'workshopStickerCatalog'; [key: string]: unknown }
  | { type: 'workshopStickerToggle'; [key: string]: unknown }
  | { type: 'workshopResourceStickers'; [key: string]: unknown }
  | { type: 'workshopResourceStickerToggle'; [key: string]: unknown }
  | { type: 'workshopAuthor'; slug: string }
  | {
      type: 'workshopPostComment';
      requestId: string;
      kind: 'mod' | 'resource';
      id: string;
      authorName: string;
      content: string;
      voterId: string;
    }
  | { type: 'resourceModsStatus' }
  | { type: 'resourceModsImport'; [key: string]: unknown }
  | { type: 'resourceModsGetMeta'; id: string }
  | { type: 'resourceModsSaveMeta'; id: string; metadata: Record<string, unknown> }
  | { type: 'resourceModsExport'; id: string; metadata?: Record<string, unknown> }
  | { type: 'resourceModsApply'; [key: string]: unknown }
  | { type: 'resourceModsToggle'; [key: string]: unknown }
  | { type: 'resourceModsDelete'; [key: string]: unknown }
  | { type: 'resourceModsRestore' }
  | { type: 'resourceModsOpenFolder' }
  | { type: 'resourceModsPause'; [key: string]: unknown }
  | { type: 'resourceModsCancel' }
  | { type: 'skinsOverviewInspect'; pickFile?: boolean; filePath?: string }
  | { type: 'skinsOverviewImport'; filePath: string; targetType?: string }
  | { type: 'skinsExportDefaults'; kind: string; id: string }
  | { type: 'skinsGetProfiles' }
  | { type: 'skinsGetCards'; name: string }
  | { type: 'skinsSetActive'; [key: string]: unknown }
  | { type: 'skinsDuplicate'; [key: string]: unknown }
  | { type: 'skinsUpdateMeta'; [key: string]: unknown }
  | { type: 'skinsDelete'; name: string }
  | { type: 'skinsOpenFolder'; name?: string }
  | { type: 'skinsImportZip'; [key: string]: unknown }
  | { type: 'skinsImportLegacyZip'; [key: string]: unknown }
  | { type: 'skinsExportZip'; [key: string]: unknown }
  | { type: 'skinsExportConfirmed'; token: string }
  | { type: 'skinsDownloadDefault'; [key: string]: unknown }
  | { type: 'skinsCancelDefaultPack' }
  | { type: 'skinsDefaultPackInfo' }
  | { type: 'skinsPickAndReplaceCard'; [key: string]: unknown }
  | { type: 'skinsRevertCard'; [key: string]: unknown }
  | { type: 'skinsCropSave'; [key: string]: unknown }
  | { type: 'skinsCropCancel'; token: string }
  | { type: 'skinsPickCardAnimation'; [key: string]: unknown }
  | { type: 'skinsAnimationCropSave'; [key: string]: unknown }
  | { type: 'skinsAnimationCropCancel'; token: string }
  | { type: 'skinsAnimationCancel' }
  | { type: 'skinsRemoveCardAnimation'; [key: string]: unknown }
  | { type: 'characterSkinsGet'; [key: string]: unknown }
  | { type: 'characterSkinsActive'; [key: string]: unknown }
  | { type: 'characterSkinsCreate'; [key: string]: unknown }
  | { type: 'characterSkinsDelete'; [key: string]: unknown }
  | { type: 'characterSkinsSave'; [key: string]: unknown }
  | { type: 'characterSkinsOpen'; [key: string]: unknown }
  | { type: 'characterSkinsInstall'; [key: string]: unknown }
  | { type: 'characterSkinsImport'; [key: string]: unknown }
  | { type: 'characterSkinsImportLegacy'; [key: string]: unknown }
  | { type: 'characterSkinsExport'; [key: string]: unknown }
  | { type: 'characterSkinsImage'; [key: string]: unknown }
  | { type: 'characterSkinsGif'; [key: string]: unknown }
  | { type: 'characterSkinsFrames'; [key: string]: unknown }
  | { type: 'characterSkinsFrame'; [key: string]: unknown }
  | { type: 'characterSkinsClearAction'; [key: string]: unknown }
  | { type: 'characterCropSave'; [key: string]: unknown }
  | { type: 'characterCropCancel'; [key: string]: unknown }
  | { type: 'characterExportsGet' }
  | { type: 'characterExportCancel'; [key: string]: unknown }
  | { type: 'characterExportDismiss'; [key: string]: unknown }
  | { type: 'characterSchemesActive'; [key: string]: unknown }
  | { type: 'characterSchemesCreate'; [key: string]: unknown }
  | { type: 'characterSchemesDelete'; [key: string]: unknown }
  | { type: 'characterSchemesSave'; [key: string]: unknown }
  | { type: 'characterSchemesUpdateMetadata'; [key: string]: unknown }
  | { type: 'characterSchemesOpen'; [key: string]: unknown }
  | { type: 'characterSchemesImport'; [key: string]: unknown }
  | { type: 'characterSchemesImportPackage'; [key: string]: unknown }
  | { type: 'characterSchemesExport'; [key: string]: unknown }
  | { type: 'characterSchemesRemoveRule'; [key: string]: unknown }
  | { type: 'audioSkinsGetProfiles' }
  | { type: 'audioSkinsGetItems'; [key: string]: unknown }
  | { type: 'audioSkinsSetActive'; [key: string]: unknown }
  | { type: 'audioSkinsCreate'; [key: string]: unknown }
  | { type: 'audioSkinsDuplicate'; [key: string]: unknown }
  | { type: 'audioSkinsUpdateMeta'; [key: string]: unknown }
  | { type: 'audioSkinsDelete'; [key: string]: unknown }
  | { type: 'audioSkinsOpenFolder'; [key: string]: unknown }
  | { type: 'audioSkinsImportZip'; [key: string]: unknown }
  | { type: 'audioSkinsImportOriginalZip'; [key: string]: unknown }
  | { type: 'audioSkinsExportZip'; [key: string]: unknown }
  | { type: 'audioSkinsExportOriginalZip'; [key: string]: unknown }
  | { type: 'audioSkinsExportSingleOriginal'; [key: string]: unknown }
  | { type: 'audioSkinsExtractGameAudio'; [key: string]: unknown }
  | { type: 'audioSkinsPickAndReplace'; [key: string]: unknown }
  | { type: 'audioSkinsRevertAudio'; [key: string]: unknown }
  | { type: 'audioSkinsSetMute'; [key: string]: unknown }
  | { type: 'audioSkinsSetVolume'; [key: string]: unknown }
  | { type: 'audioSkinsBatchPick'; schemeId: string }
  | { type: 'audioSkinsBatchApply'; token: string }
  | { type: 'audioSkinsBatchCancel' }
  | { type: 'skinChanceGet' }
  | { type: 'skinChanceDetail'; [key: string]: unknown }
  | { type: 'skinChancePickImage'; [key: string]: unknown }
  | { type: 'skinChanceSetStage'; [key: string]: unknown }
  | { type: 'skinChanceResetStage'; [key: string]: unknown }
  | { type: 'skinChanceSaveRaw'; [key: string]: unknown }
  | { type: 'skinChanceSetRoot'; [key: string]: unknown }
  | { type: 'skinChanceToggle'; [key: string]: unknown }
  | { type: 'skinChanceOpenFolder'; [key: string]: unknown }
  | { type: 'skinChanceCheckUpdate' }
  | { type: 'systemFonts' }
  | { type: 'setFontModFamily'; [key: string]: unknown }
  | { type: 'backgroundList' }
  | { type: 'backgroundImport' }
  | { type: 'backgroundDelete'; [key: string]: unknown }
  | { type: 'backgroundSaveFrame'; [key: string]: unknown }
  | { type: 'backgroundFrameFailed'; [key: string]: unknown }
  | { type: 'homeBgGetStatus' }
  | { type: 'homeBgPickMedia' }
  | { type: 'homeBgConfirmImageReplace'; token: string }
  | { type: 'homeBgPickImage' }
  | { type: 'homeBgPickVideo' }
  | { type: 'homeBgSetHideTheme'; [key: string]: unknown }
  | { type: 'homeBgRestore' }
  | { type: 'homeBgOpenFolder' }
  | { type: 'homeBgExport'; [key: string]: unknown }
  | { type: 'cutinSaveFile'; fileName: string; format: 'webm' | 'apng'; base64: string }
  | { type: 'cutinSaveAlloc'; transferId: string; fileName: string; format: 'webm' | 'apng'; byteLength: number }
  | { type: 'cutinSaveCommit'; transferId: string }
  | { type: 'cutinSaveAbort'; transferId: string }
  | { type: 'cutinRevealFile'; path: string }
  | {
      type: 'cutinUsmPipeStart';
      sessionId: string;
      packId: string;
      heroId: number;
      skinItemId: number;
      videoKey: string;
      quality?: 'compact' | 'standard' | 'high';
      width: number;
      height: number;
      fps: number;
      frameCount: number;
      posterFrameIndex?: number;
    }
  | { type: 'cutinUsmPipeFrame'; sessionId: string; frameIndex: number }
  | { type: 'cutinUsmPipeFinish'; sessionId: string }
  | { type: 'cutinUsmPipeAbort'; sessionId: string }
  | {
      type: 'cutinApplyToCharacterVideo';
      packId: string;
      heroId: number;
      skinItemId: number;
      videoKey: string;
      format: 'webm' | 'apng';
      quality?: 'compact' | 'standard' | 'high';
      base64: string;
    }
  | { type: 'gameDataMigrationStatus' }
  | { type: 'gameDataMigrationBrowse' }
  | { type: 'gameDataMigrationPreview'; [key: string]: unknown }
  | { type: 'gameDataMigrationStart'; [key: string]: unknown }
  | { type: 'gameDataMigrationCancel' }
  | { type: 'gameDataMigrationRestore' }
  | { type: 'gameDataMigrationOpenSource' }
  | { type: 'gameDataMigrationOpenTarget' }
  | { type: 'gameDataCleanupStatus' }
  | { type: 'gameDataCleanupRun'; itemIds: string[]; toRecycleBin: boolean }
  | { type: 'toysStorageStatus' }
  | { type: 'toysStorageOpenPath'; path: string }
  | { type: 'storageCleanupRun'; gameItemIds: string[]; toysItemIds: string[]; toRecycleBin: boolean }
  | { type: 'gameDataOpenGameBundles' }
  | { type: 'devicesGet' }
  | { type: 'devicesRefresh' }
  | { type: 'deviceDetect'; [key: string]: unknown }
  | { type: 'deviceCheckEnv' }
  | { type: 'deviceScanAdb' }
  | { type: 'deviceBrowseAdb' }
  | { type: 'deviceSetAdbPath'; [key: string]: unknown }
  | { type: 'deviceClearAdbPath' }
  | { type: 'deviceSetActive'; [key: string]: unknown }
  | { type: 'deviceScanPackages'; [key: string]: unknown }
  | { type: 'deviceSetApp'; [key: string]: unknown }
  | { type: 'devicePatch'; [key: string]: unknown }
  | { type: 'deviceRestore'; [key: string]: unknown }
  | { type: 'deviceDeployPayload'; [key: string]: unknown }
  | { type: 'devicePullPayload'; [key: string]: unknown }
  | { type: 'deviceCheckLoaderUpdate'; [key: string]: unknown }
  | { type: 'deviceUpdateLoader'; [key: string]: unknown }
  | { type: 'deviceInstall'; [key: string]: unknown }
  | { type: 'deviceMods'; [key: string]: unknown }
  | { type: 'deviceSetMod'; [key: string]: unknown }
  | { type: 'deviceImportMod'; [key: string]: unknown }
  | { type: 'deviceDeleteMod'; [key: string]: unknown }
  | { type: 'deviceModConfig'; [key: string]: unknown }
  | { type: 'deviceSetModConfig'; [key: string]: unknown }
  | { type: 'deviceSkins'; [key: string]: unknown }
  | { type: 'deviceSetSkin'; [key: string]: unknown }
  | { type: 'deviceImportSkin'; [key: string]: unknown }
  | { type: 'deviceDeleteSkin'; [key: string]: unknown }
  | { type: 'deviceContentPacks'; [key: string]: unknown }
  | { type: 'deviceCpSaveSettings'; [key: string]: unknown }
  | { type: 'deviceCpSetPackEnabled'; [key: string]: unknown }
  | { type: 'deviceCpSetPackOption'; [key: string]: unknown }
  | { type: 'deviceCpDeletePack'; [key: string]: unknown }
  | { type: 'deviceCpImportZip'; [key: string]: unknown }
  | { type: 'deviceCpMigrateLegacy'; [key: string]: unknown }
  | { type: 'deviceCpTransitionLegacyMods'; [key: string]: unknown }
  | { type: 'deviceMarketInstall'; [key: string]: unknown }
  | { type: 'deviceFilesList'; [key: string]: unknown }
  | { type: 'deviceFilePreview'; [key: string]: unknown }
  | { type: 'deviceFileDownload'; [key: string]: unknown }
  | { type: 'deviceFileUpload'; [key: string]: unknown }
  | { type: 'deviceFileMkdir'; [key: string]: unknown }
  | { type: 'deviceFileRename'; [key: string]: unknown }
  | { type: 'deviceFileDelete'; [key: string]: unknown }
  | { type: 'deviceFileOpen'; [key: string]: unknown }
  | { type: 'deviceAddOfflineDir'; [key: string]: unknown }
  | { type: 'deviceRemoveTarget'; [key: string]: unknown }
  | { type: 'deviceOpenOfflineDir'; [key: string]: unknown }
  | { type: 'deviceExportOfflineZip'; [key: string]: unknown }
  | { type: `hub${string}`; [key: string]: unknown }
  | { type: `myAccount${string}`; [key: string]: unknown }
  | { type: `cp${string}`; [key: string]: unknown }
  | { type: `usm${string}`; [key: string]: unknown }
  | { type: `mediaTools${string}`; [key: string]: unknown }
  | { type: `forge${string}`; [key: string]: unknown };
