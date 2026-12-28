import { create } from 'zustand';
import { post, postWithFiles } from '@/bridge/host';
import type {
  CpAudioItem,
  CpBundleImportModalState,
  CpBundleImportResult,
  CpBundleProgressPayload,
  CpBundleResourceModChoice,
  CpBundleScanPreview,
  CpCardItem,
  CpCharacterExportDonePayload,
  CpCharacterWorkspace,
  CpCustomRuleItem,
  CpHeroScopeSummary,
  CpLegacyCandidate,
  CpMigrateProgress,
  CpModSettings,
  CpPackSummary,
  CpTransitionNotice,
  CpVideoItem,
  CutinTargetContext,
  UsmConvertProgress,
  UsmCropOpenPayload,
  UsmPrepareProgress,
} from './cpTypes';

export type SkinsTabId =
  | 'overview'
  | 'contentPatcher'
  | 'cards'
  | 'audio'
  | 'resource'
  | 'fonts'
  | 'homebg'
  | 'skinchance'
  | 'characters'
  | 'cutin'
  | 'background';

export type CpSubTabId = 'cards' | 'characters' | 'audio' | 'videos' | 'custom';

/* ---------- Types ---------- */

export interface SkinProfile {
  name: string;
  displayName?: string;
  author?: string;
  description?: string;
  cardCount?: number;
  coverUrl?: string;
  lastModified?: string;
}

export interface SkinCardItem {
  fileName: string;
  cardId?: number;
  cardName?: string;
  assetKey?: string;
  category?: string;
  previewUrl?: string;
  fileSizeBytes?: number;
  isCustomized?: boolean;
  isSfw?: boolean;
  isAnimated?: boolean;
  canRestore?: boolean;
  animationBinding?: string;
  animationFps?: number;
  animationFrameCount?: number;
  animationFrameUrlPrefix?: string;
  lastModified?: string;
}

export interface DefaultPackInfo {
  version?: string;
  [key: string]: unknown;
}

export interface DefaultPackPlan {
  running?: boolean;
  local?: DefaultPackInfo | null;
  latest?: DefaultPackInfo | null;
  error?: string;
}

export interface CardPackDownloadState {
  running?: boolean;
  phase?: string;
  percent?: number;
}

export interface SkinCropSourcePayload {
  token: string;
  fileName: string;
  previewUrl: string;
  width: number;
  height: number;
  isAnimation?: boolean;
  busy?: boolean;
  error?: string;
}

export interface AudioSchemeProfile {
  id: string;
  name?: string;
  author?: string;
  description?: string;
  ruleCount?: number;
  isActive?: boolean;
  lastModified?: string;
}

export interface AudioSkinItem {
  id: number;
  name: string;
  label?: string;
  category?: string;
  characterId?: number;
  characterName?: string;
  skinName?: string;
  slotName?: string;
  action?: 'replace' | 'mute' | 'redirect' | string;
  customFile?: string;
  redirectId?: string | number;
  volume?: number;
  hasOriginal?: boolean;
  originalPreviewUrl?: string;
  previewUrl?: string;
}

export interface AudioBatchMatchItem {
  id: number;
  label: string;
  name: string;
  file: string;
}

export interface AudioBatchSkipItem {
  file: string;
  reason: string;
}

export interface AudioBatchPreviewPayload {
  token: string;
  schemeId: string;
  matches: AudioBatchMatchItem[];
  skipped: AudioBatchSkipItem[];
}

export interface ResourceModEntry {
  id: string;
  name: string;
  sourceFile?: string;
  enabled?: boolean;
  size?: number;
  bundleCount?: number;
  matchedBundles?: number;
  unmatchedBundles?: number;
  unmatchedNames?: string[];
  hasMojibakeNames?: boolean;
  hasResourceJson?: boolean;
  license?: string;
  hasLicenseText?: boolean;
  author?: string;
  version?: string;
  summary?: string;
}

export interface LicenseBadgeInfo {
  label: string;
  tone: string;
}

export interface LicensePresetInfo {
  id: string;
  title: string;
  summary: string;
  badges: LicenseBadgeInfo[];
  template: string;
}

export interface ResourcePackageCredit {
  role: string;
  name: string;
  url: string;
  note: string;
}

export interface ResourcePackageMetadata {
  id: string;
  type: string;
  version: string;
  name: string;
  summary: string;
  description: string;
  author: string;
  tags: string[];
  contentRating: string;
  license: string;
  licenseText: string;
  repositoryUrl: string;
  gameVersion: string;
  platforms: string[];
  credits: ResourcePackageCredit[];
  previews: string[];
  availableImages?: string[];
}

export interface SkinArchiveInspectionResult {
  filePath: string;
  fileName: string;
  fileSize: number;
  fileCount: number;
  detectedType: string;
  typeLabel: string;
  subKind: string;
  targetTab: string;
  canImport: boolean;
  reason: string;
  name: string;
  author: string;
  version: string;
  summary: string;
  hasResourceJson: boolean;
  license: string;
  licenseTitle: string;
  licenseSummary: string;
  licenseText: string;
  licenseBadges: LicenseBadgeInfo[];
  highlights: string[];
  warnings: string[];
}

export interface OverviewImportResult {
  ok: boolean;
  targetType?: string;
  targetTab?: string;
  packId?: string;
  message?: string;
  error?: string;
}

export interface ExportMetaModalState {
  open: boolean;
  mode: 'export' | 'edit_bundle' | 'edit_content_pack';
  kind: string;
  id: string;
  title: string;
  loading: boolean;
  saving?: boolean;
  error?: string;
  metadata?: ResourcePackageMetadata;
  licensePresets: LicensePresetInfo[];
}

export interface ResourceModsStatusPayload {
  catalogAvailable?: boolean;
  catalogVersion?: string;
  catalogError?: string;
  catalogNotice?: string;
  catalogNoticeSeverity?: 'info' | 'warn' | '' | string;
  appliedVersion?: string;
  appliedAt?: string;
  appliedRedirects?: number;
  appliedErrors?: number;
  appliedWarnings?: number;
  appliedMessages?: string[];
  needsApply?: boolean;
  gameRunning?: boolean;
  mods?: ResourceModEntry[];
}

export interface ResourceModsProgressPayload {
  phase?: string;
  percent?: number;
  task?: string;
  detail?: string;
  logMessage?: string;
  paused?: boolean;
  canPause?: boolean;
  canCancel?: boolean;
}

export interface ResourceModsOperationPayload {
  active?: boolean;
  title?: string;
  detail?: string;
  percent?: number | null;
  canCancel?: boolean;
}

export interface FontVariant {
  label?: string;
  family?: string;
  weight?: number;
  style?: string;
  available?: boolean;
}

export interface FontCard {
  family: string;
  display?: string;
  cjk?: boolean;
  variants?: FontVariant[];
}

export interface FontsState {
  loaded: boolean;
  installed: boolean;
  loaderEnabled: boolean;
  enabled: boolean;
  disabled: boolean;
  fontFamily: string;
  applyToAllFonts: boolean;
  fonts: FontCard[];
  error: string;
  busy: boolean;
}

export interface HomeBgStatus {
  gameDirectory?: string;
  loaderInstalled?: boolean;
  modInstalled?: boolean;
  installedVersion?: string;
  bundledVersion?: string;
  gameRunning?: boolean;
  mode?: 'image' | 'video' | 'off' | 'none' | string;
  imagePreview?: string;
  imageWidth?: number;
  imageHeight?: number;
  videoFile?: string;
  videoCodec?: string;
  videoSize?: number;
  videoProblem?: string;
  hideThemeVideo?: boolean;
}

export interface SkinChanceStage {
  index: number;
  hpPercent: number;
  isOriginal?: boolean;
  hasImage?: boolean;
  fileName?: string;
  preview?: string;
  width?: number;
  height?: number;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
}

export interface SkinChanceSkinSummary {
  folder: string;
  name: string;
  heroId?: number;
  heroName?: string;
  itemId?: number;
  folderExists?: boolean;
  configured?: number;
  error?: string;
  stages: SkinChanceStage[];
}

export interface SkinChanceDetail {
  folder: string;
  name: string;
  heroId?: number;
  heroName?: string;
  itemId?: number;
  modified?: string;
  error?: string;
  rawJson?: string;
  stages: SkinChanceStage[];
}

export interface SkinChanceState {
  gameDirectory?: string;
  loaderInstalled?: boolean;
  modInstalled?: boolean;
  compatible?: boolean;
  installedVersion?: string;
  modEnabled?: boolean;
  configuredCount?: number;
  skinCount?: number;
  gameRunning?: boolean;
  catalogError?: string;
  root?: {
    hideFightVideo?: boolean;
    reloadSeconds?: number;
    editKey?: string;
  };
  skins?: SkinChanceSkinSummary[];
}

export interface CharacterHero {
  id: number;
  name: string;
}

export interface CharacterTarget {
  heroId?: number;
  HeroId?: number;
  itemId?: number;
  ItemId?: number;
  name?: string;
  Name?: string;
  [key: string]: unknown;
}

export interface CharacterRule {
  id?: string;
  Id?: string;
  heroId?: number;
  HeroId?: number;
  targetSkinItemId?: number;
  TargetSkinItemId?: number;
  officialSourceSkinItemId?: number;
  OfficialSourceSkinItemId?: number;
  customPackageId?: string;
  CustomPackageId?: string;
  [key: string]: unknown;
}

export interface CharacterSchemeData {
  name?: string;
  Name?: string;
  author?: string;
  Author?: string;
  description?: string;
  Description?: string;
  rules?: CharacterRule[];
  Rules?: CharacterRule[];
  [key: string]: unknown;
}

export interface CharacterSchemeProfile {
  id?: string;
  Id?: string;
  active?: boolean;
  Active?: boolean;
  error?: string;
  Error?: string;
  scheme?: CharacterSchemeData;
  Scheme?: CharacterSchemeData;
  [key: string]: unknown;
}

export interface CharacterManifest {
  name?: string;
  Name?: string;
  heroId?: number;
  HeroId?: number;
  skinItemId?: number;
  SkinItemId?: number;
  author?: string;
  Author?: string;
  images?: Record<string, string>;
  Images?: Record<string, string>;
  animations?: Record<string, Record<string, unknown>>;
  Animations?: Record<string, Record<string, unknown>>;
  texts?: Record<string, string>;
  Texts?: Record<string, string>;
  layout?: Record<string, unknown>;
  Layout?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface CharacterPkgProfile {
  id?: string;
  Id?: string;
  active?: boolean;
  Active?: boolean;
  error?: string;
  Error?: string;
  manifest?: CharacterManifest;
  Manifest?: CharacterManifest;
  [key: string]: unknown;
}

export interface CharacterSlotSize {
  width: number;
  height: number;
  verified?: boolean;
}

export interface CharacterSkinsData {
  installed?: boolean;
  updateRequired?: boolean;
  installedVersion?: string;
  bundledVersion?: string;
  gameDirectory?: string;
  templateCache?: string;
  heroes?: CharacterHero[];
  targets?: CharacterTarget[];
  profiles?: CharacterPkgProfile[];
  schemeProfiles?: CharacterSchemeProfile[];
  slotSizes?: Record<string, Record<string, CharacterSlotSize>>;
  imageSlots?: string[];
  textSlots?: string[];
  runtimeStatus?: Record<string, unknown>;
}

export interface CharacterExportTask {
  taskId: string;
  packageId?: string;
  name: string;
  status: string;
  message: string;
  percent: number;
}

export interface CharacterCropOpenPayload {
  token: string;
  slot?: string;
  asset?: string;
  fileName?: string;
  action?: string;
  frameIndex?: number;
  previewUrl: string;
  width: number;
  height: number;
  targetWidth: number;
  targetHeight: number;
  verified?: boolean;
  allowFreeCrop?: boolean;
  error?: string;
  busy?: boolean;
}

export interface CharacterCreateContext {
  schemeId: string;
  binding: Record<string, unknown>;
  gameDirectory: string;
}

export interface BackgroundItem {
  file: string;
  name: string;
  bytes?: number;
}

export interface BackgroundFrameJob {
  file: string;
  name: string;
}

export interface SkinsStoreState {
  tab: SkinsTabId;
  setTab: (tab: SkinsTabId) => void;

  // Overview & Universal Export Metadata Modal
  overviewInspecting: boolean;
  overviewInspection: SkinArchiveInspectionResult | null;
  overviewInspectError: string | null;
  overviewImporting: boolean;
  overviewImportResult: OverviewImportResult | null;
  exportMetaModal: ExportMetaModalState | null;

  // Cards
  cardProfilesLoaded: boolean;
  cardProfiles: SkinProfile[];
  activeSkin: string;
  selectedSkin: string;
  loadedCardsForSkin: string;
  cardScheme: string | null;
  cards: SkinCardItem[];
  cardCat: string;
  cardQuery: string;
  pendingImportedSkin: string | null;
  defaultPack: DefaultPackInfo | null;
  cardPackDownload: CardPackDownloadState | null;
  defaultPackPlanModal: DefaultPackPlan | null;
  downloadConfirmOpen: boolean;
  exportConfirmModal: { fileName: string; token: string } | null;
  animBindingModalOpen: boolean;
  animationState: { running: boolean; message: string };
  cropModal: SkinCropSourcePayload | null;

  // Audio
  audioProfilesLoaded: boolean;
  audioProfiles: AudioSchemeProfile[];
  activeAudioScheme: string;
  selectedAudioScheme: string;
  audioScheme: string | null;
  loadedAudioForScheme: string;
  audioItems: AudioSkinItem[];
  audioCat: string;
  audioStatus: string;
  audioChar: string;
  audioQuery: string;
  audioLimit: number;
  audioExtractProgress: { progress?: number; message?: string } | null;
  audioExtractChecking: boolean;
  audioExtractEmpty: boolean;
  audioExtractProblem: string | null;
  audioBatchPreview: AudioBatchPreviewPayload | null;

  // Resource Mods
  resourceStatus: ResourceModsStatusPayload | null;
  resourceProgress: ResourceModsProgressPayload | null;
  resourceOp: ResourceModsOperationPayload | null;
  resourcePaused: boolean;
  resourceLogs: string[];
  rmlNoticeOpen: boolean;

  // Fonts
  fonts: FontsState;
  fontsQuery: string;
  fontsOnlyCjk: boolean;

  // HomeBg
  homeBgAsked: boolean;
  homeBgStatus: HomeBgStatus | null;
  homeBgBusy: boolean;
  homeBgBusyMsg: string;

  // SkinChance
  skinChanceAsked: boolean;
  skinChanceLoaded: boolean;
  skinChanceState: SkinChanceState | null;
  skinChanceDetail: SkinChanceDetail | null;
  skinChanceDetailLoading: boolean;
  skinChanceBusy: boolean;
  skinChanceBusyMsg: string;
  skinChanceQuery: string;
  skinChanceHero: string;
  skinChanceOnly: boolean;
  skinChanceMarket: { latestVersion?: string; error?: string } | null;
  skinChanceMarketBusy: boolean;
  skinChanceInstall: { phase?: string; percent?: number | null } | null;

  // Characters
  charData: CharacterSkinsData | null;
  charScheme: string | null;
  charPendingScheme: string | null;
  charPkg: string | null;
  charPendingPkgId: string | null;
  charPkgTab: 'images' | 'anim' | 'text' | 'layout';
  charSlot: string | null;
  charImgFilter: 'all' | 'custom' | 'default';
  charSfwOpen: boolean;
  charBackdrop: 'check' | 'dark' | 'light';
  charPixelAnim: boolean;
  charAction: string;
  charFrame: number;
  charExportTasks: CharacterExportTask[];
  charTemplateStatus: string;
  charCropModal: CharacterCropOpenPayload | null;
  charCreateModal: {
    open: boolean;
    heroId: number;
    skinItemId: number;
    officialSourceId: number;
    creatingContext: CharacterCreateContext | null;
  } | null;
  charWizSavedNonce: number;
  charWizSavedResult: { success: boolean; error?: string } | null;
  charAwaitingPackages: Record<string, CharacterCreateContext>;

  // Background
  bgFile: string | null;
  bgBlur: number;
  bgUi: number;
  bgItems: BackgroundItem[] | null;
  bgQueue: BackgroundFrameJob[];
  bgExtracting: boolean;

  // Mutators & Actions
  setCardCat: (cat: string) => void;
  setCardQuery: (q: string) => void;
  openCardScheme: (name: string | null) => void;
  setDefaultPackPlanModal: (plan: DefaultPackPlan | null) => void;
  setDownloadConfirmOpen: (open: boolean) => void;
  setExportConfirmModal: (modal: { fileName: string; token: string } | null) => void;
  setAnimBindingModalOpen: (open: boolean) => void;
  setCropModal: (modal: SkinCropSourcePayload | null) => void;
  cancelCrop: () => void;
  saveCrop: (params: Record<string, unknown>) => void;

  openAudioScheme: (id: string | null) => void;
  setAudioCat: (cat: string) => void;
  setAudioStatus: (status: string) => void;
  setAudioChar: (char: string) => void;
  setAudioQuery: (q: string) => void;
  showMoreAudio: () => void;

  dismissResourceLog: () => void;
  setRmlNoticeOpen: (open: boolean) => void;

  inspectOverviewFile: (files?: File[], filePath?: string) => void;
  pickOverviewFile: () => void;
  importOverviewPackage: (filePath: string, targetType?: string) => void;
  clearOverviewInspection: () => void;
  openExportMetaModal: (kind: string, id: string, title: string, mode?: 'export' | 'edit_bundle' | 'edit_content_pack') => void;
  closeExportMetaModal: () => void;
  submitExportMetaModal: (metadata: ResourcePackageMetadata) => void;

  setFontsQuery: (q: string) => void;
  setFontsOnlyCjk: (only: boolean) => void;
  chooseFontFamily: (family: string) => void;
  toggleFontsApplyAll: (apply: boolean) => void;

  resetHomeBgAsked: () => void;

  setSkinChanceHero: (hero: string) => void;
  setSkinChanceQuery: (q: string) => void;
  setSkinChanceOnly: (only: boolean) => void;
  closeSkinChanceDetail: () => void;
  openSkinChanceDetail: (folder: string) => void;
  startSkinChanceInstall: () => void;
  startSkinChanceMarketCheck: () => void;
  resetSkinChance: () => void;

  setCharScheme: (id: string | null) => void;
  setCharPendingScheme: (id: string | null) => void;
  openCharPkg: (id: string | null) => void;
  setCharPkgTab: (tab: 'images' | 'anim' | 'text' | 'layout') => void;
  setCharSlot: (slot: string | null) => void;
  setCharImgFilter: (filter: 'all' | 'custom' | 'default') => void;
  setCharSfwOpen: (open: boolean) => void;
  setCharBackdrop: (bd: 'check' | 'dark' | 'light') => void;
  setCharPixelAnim: (px: boolean) => void;
  setCharAction: (action: string) => void;
  setCharFrame: (frame: number) => void;
  openCharCreateModal: (opts: {
    heroId: number;
    skinItemId?: number;
    officialSourceId?: number;
    creatingContext?: CharacterCreateContext | null;
  }) => void;
  closeCharCreateModal: () => void;
  registerAwaitingPackage: (id: string, ctx: CharacterCreateContext) => void;
  consumeAwaitingPackage: (id: string) => CharacterCreateContext | null;
  setCharCropModal: (modal: CharacterCropOpenPayload | null) => void;
  cancelCharCrop: () => void;
  saveCharCrop: (params: Record<string, unknown>) => void;

  setBgFile: (file: string | null) => void;
  setBgBlur: (blur: number) => void;
  setBgUi: (ui: number) => void;
  resetBgSliders: () => void;
  saveBgToStorage: () => void;
  shiftBgQueue: () => BackgroundFrameJob | undefined;
  setBgExtracting: (v: boolean) => void;

  // Inbound host handlers
  receiveSkinsProfiles: (payload: Record<string, unknown>) => void;
  receiveSkinsCards: (payload: Record<string, unknown>) => void;
  receiveSkinsCardUpdated: (payload: Record<string, unknown>) => void;
  receiveSkinsLegacyImported: (payload: Record<string, unknown>) => void;
  receiveSkinsDownloadState: (payload: Record<string, unknown>) => void;
  receiveSkinsDefaultPackPlan: (payload: Record<string, unknown>) => void;
  receiveSkinsAnimationState: (payload: Record<string, unknown>) => void;
  receiveSkinsCropSource: (payload: Record<string, unknown>) => void;
  receiveSkinsCropSaved: (payload: Record<string, unknown>) => void;

  receiveAudioProfiles: (payload: Record<string, unknown>) => void;
  receiveAudioItems: (payload: Record<string, unknown>) => void;
  receiveAudioExtractProgress: (payload: Record<string, unknown>) => void;
  receiveAudioExtractDone: (payload?: Record<string, unknown>) => void;
  receiveAudioBatchPreview: (payload: Record<string, unknown>) => void;
  clearAudioBatchPreview: () => void;

  receiveResourceStatus: (payload: Record<string, unknown>) => void;
  receiveResourceProgress: (payload: Record<string, unknown>) => void;
  receiveResourcePaused: (paused: boolean) => void;
  receiveResourceOperation: (payload: Record<string, unknown>) => void;
  receiveResourceModMeta: (payload: Record<string, unknown>) => void;
  receiveResourceModMetaSaved: (payload: Record<string, unknown>) => void;
  receiveOverviewInspected: (payload: Record<string, unknown>) => void;
  receiveOverviewImported: (payload: Record<string, unknown>) => void;
  receiveExportDefaults: (payload: Record<string, unknown>) => void;

  receiveSystemFonts: (payload: Record<string, unknown>) => void;
  receiveFontModApplied: (payload: Record<string, unknown>) => void;

  receiveHomeBgStatus: (payload: Record<string, unknown>) => void;
  receiveHomeBgBusy: (payload: Record<string, unknown>) => void;

  receiveSkinChanceState: (payload: Record<string, unknown>) => void;
  receiveSkinChanceDetail: (payload: Record<string, unknown>) => void;
  receiveSkinChanceBusy: (payload: Record<string, unknown>) => void;
  receiveSkinChanceMarket: (payload: Record<string, unknown>) => void;
  receiveSkinChanceWorkshopEvent: (type: string, payload?: Record<string, unknown>) => void;

  receiveCharacterSkins: (payload: Record<string, unknown>) => void;
  receiveCharacterExportTasks: (payload: Record<string, unknown>) => void;
  receiveCharacterTemplateState: (payload: Record<string, unknown>) => void;
  receiveCharacterCropOpen: (payload: Record<string, unknown>) => void;
  receiveCharacterCropSaved: (payload: Record<string, unknown>) => void;
  receiveCharacterPackageAttached: (payload: Record<string, unknown>) => void;
  receiveCharacterSchemesSaved: (payload: Record<string, unknown>) => void;

  receiveBackgroundList: (payload: Record<string, unknown>) => void;
  receiveBackgroundFrameNeeded: (payload: Record<string, unknown>) => void;

  // Content Patcher
  cpLoaded: boolean;
  cpPacksRoot: string;
  cpSettings: CpModSettings | null;
  cpPacks: CpPackSummary[];
  cpLegacyCandidates: CpLegacyCandidate[];
  cpMigrateProgress: CpMigrateProgress | null;
  cpTransitionNotice: CpTransitionNotice | null;
  cpSelectedPackId: string;
  cpEditingPackId: string | null;
  cpSubTab: CpSubTabId;
  cpCardsLoadedForPack: string;
  cpCards: CpCardItem[];
  cpHeroesLoadedForPack: string;
  cpHeroes: CpHeroScopeSummary[];
  cpCharHeroId: number;
  cpCharSkinId: number;
  cpCharacterWorkspace: CpCharacterWorkspace | null;
  cpAudioLoadedForPack: string;
  cpAudioItems: CpAudioItem[];
  cpAudioIndexReady: boolean;
  cpAudioIndexEntries: number;
  cpVideosLoadedForPack: string;
  cpVideos: CpVideoItem[];
  cpCustomRulesLoadedForPack: string;
  cpCustomRules: CpCustomRuleItem[];
  usmPrepareProgress: UsmPrepareProgress | null;
  usmCropModal: UsmCropOpenPayload | null;
  usmConvertProgress: UsmConvertProgress | null;
  usmConvertError: string;
  usmFfmpegMissingMsg: string | null;
  cutinTarget: CutinTargetContext | null;
  cpCharacterExportResult: CpCharacterExportDonePayload | null;
  cpBundleModal: CpBundleImportModalState;
  openCpBundleModal: () => void;
  startCpBundleScanResourceMod: (modId: string, modName?: string) => void;
  backToCpBundleSource: () => void;
  closeCpBundleModal: () => void;
  receiveCpBundleResourceMods: (payload: Record<string, unknown>) => void;
  receiveCpBundleProgress: (payload: Record<string, unknown>) => void;
  receiveCpBundleScanned: (payload: Record<string, unknown>) => void;
  receiveCpBundleImported: (payload: Record<string, unknown>) => void;
  setCpSelectedPackId: (packId: string) => void;
  openCpPack: (packId: string | null, subTab?: CpSubTabId) => void;
  setCpSubTab: (subTab: CpSubTabId) => void;
  setCpCharacterTarget: (heroId: number, skinItemId: number) => void;
  openCutinForCharacterVideo: (target: CutinTargetContext) => void;
  clearCutinTarget: () => void;
  receiveCpCharacterExportDone: (payload: Record<string, unknown>) => void;
  dismissCpCharacterExportResult: () => void;
  receiveCpOverview: (payload: Record<string, unknown>) => void;
  receiveCpPackCreated: (payload: Record<string, unknown>) => void;
  receiveCpMigrateProgress: (payload: Record<string, unknown>) => void;
  receiveCpTransitionNotice: (payload: Record<string, unknown>) => void;
  dismissCpTransitionNotice: () => void;
  receiveCpCards: (payload: Record<string, unknown>) => void;
  receiveCpHeroes: (payload: Record<string, unknown>) => void;
  receiveCpCharacterWorkspace: (payload: Record<string, unknown>) => void;
  receiveCpAudio: (payload: Record<string, unknown>) => void;
  receiveCpVideos: (payload: Record<string, unknown>) => void;
  receiveCpCustomRules: (payload: Record<string, unknown>) => void;
  receiveUsmPrepareProgress: (payload: Record<string, unknown>) => void;
  receiveUsmCropOpen: (payload: Record<string, unknown>) => void;
  receiveUsmConvertProgress: (payload: Record<string, unknown>) => void;
  receiveUsmConvertDone: (payload: Record<string, unknown>) => void;
  receiveUsmFfmpegMissing: (payload: Record<string, unknown>) => void;
  closeUsmCropModal: () => void;
  dismissUsmFfmpegMissing: () => void;

  onHostError: () => void;
  onGameProfileChanged: () => void;
}

export const BG_STORAGE_KEY = 'v2Background';
export const BG_DEFAULTS = { blur: 50, ui: 80 };
export const BG_UI_MIN = 40;

function loadSavedBg(): { file: string | null; blur: number; ui: number } {
  try {
    const raw = window.localStorage.getItem(BG_STORAGE_KEY);
    if (!raw) return { file: null, blur: BG_DEFAULTS.blur, ui: BG_DEFAULTS.ui };
    const saved = JSON.parse(raw) as Record<string, unknown> | null;
    if (!saved) return { file: null, blur: BG_DEFAULTS.blur, ui: BG_DEFAULTS.ui };
    return {
      file: typeof saved.file === 'string' && saved.file ? saved.file : null,
      blur:
        typeof saved.blur === 'number' && Number.isFinite(saved.blur)
          ? Math.min(100, Math.max(0, saved.blur))
          : BG_DEFAULTS.blur,
      ui:
        typeof saved.ui === 'number' && Number.isFinite(saved.ui)
          ? Math.min(100, Math.max(BG_UI_MIN, saved.ui))
          : BG_DEFAULTS.ui,
    };
  } catch {
    return { file: null, blur: BG_DEFAULTS.blur, ui: BG_DEFAULTS.ui };
  }
}

const initialBg = loadSavedBg();

const field = <T = unknown>(obj: unknown, key: string): T | undefined => {
  if (!obj || typeof obj !== 'object') return undefined;
  const o = obj as Record<string, unknown>;
  const pascal = (key[0] ?? '').toUpperCase() + key.slice(1);
  return (o[key] ?? o[pascal]) as T | undefined;
};

const normalizeKeysLower = (val: unknown): unknown => {
  if (Array.isArray(val)) return val.map(normalizeKeysLower);
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[(k[0] ?? '').toLowerCase() + k.slice(1)] = normalizeKeysLower(v);
    }
    return out;
  }
  return val;
};

export const useSkinsStore = create<SkinsStoreState>((set, get) => ({
  tab: 'overview',
  setTab: (tab) => {
    const prev = get().tab;
    set({
      tab,
      ...(tab === 'homebg' && prev !== 'homebg' ? { homeBgAsked: false } : {}),
      ...(tab === 'skinchance' && prev !== 'skinchance'
        ? { skinChanceAsked: false, skinChanceDetail: null, skinChanceDetailLoading: false }
        : {}),
    });
    if (tab === 'overview') {
      post({ type: 'cpGetOverview' });
      post({ type: 'skinsGetProfiles' });
      post({ type: 'audioSkinsGetProfiles' });
      post({ type: 'characterSkinsGet' });
      post({ type: 'homeBgGetStatus' });
      post({ type: 'resourceModsStatus' });
    } else if (tab === 'cards') {
      post({ type: 'skinsGetProfiles' });
    } else if (tab === 'audio') {
      post({ type: 'audioSkinsGetProfiles' });
    } else if (tab === 'characters') {
      post({ type: 'characterSkinsGet' });
      post({ type: 'characterExportsGet' });
    } else if (tab === 'resource') {
      post({ type: 'resourceModsStatus' });
      try {
        if (window.localStorage.getItem('rmlInstallerNoticeSeen.v1') !== '1') {
          set({ rmlNoticeOpen: true });
        }
      } catch {
        set({ rmlNoticeOpen: true });
      }
    } else if (tab === 'fonts') post({ type: 'systemFonts' });
  },

  overviewInspecting: false,
  overviewInspection: null,
  overviewInspectError: null,
  overviewImporting: false,
  overviewImportResult: null,
  exportMetaModal: null,

  // Cards
  cardProfilesLoaded: false,
  cardProfiles: [],
  activeSkin: 'default',
  selectedSkin: 'default',
  loadedCardsForSkin: '',
  cardScheme: null,
  cards: [],
  cardCat: 'all',
  cardQuery: '',
  pendingImportedSkin: null,
  defaultPack: null,
  cardPackDownload: null,
  defaultPackPlanModal: null,
  downloadConfirmOpen: false,
  exportConfirmModal: null,
  animBindingModalOpen: false,
  animationState: { running: false, message: '' },
  cropModal: null,

  // Audio
  audioProfilesLoaded: false,
  audioProfiles: [],
  activeAudioScheme: 'default',
  selectedAudioScheme: 'default',
  audioScheme: null,
  loadedAudioForScheme: '',
  audioItems: [],
  audioCat: 'all',
  audioStatus: 'all',
  audioChar: 'all',
  audioQuery: '',
  audioLimit: 200,
  audioExtractProgress: null,
  audioExtractChecking: false,
  audioExtractEmpty: false,
  audioExtractProblem: null,
  audioBatchPreview: null,

  // Resource Mods
  resourceStatus: null,
  resourceProgress: null,
  resourceOp: null,
  resourcePaused: false,
  resourceLogs: [],
  rmlNoticeOpen: false,

  // Fonts
  fonts: {
    loaded: false,
    installed: false,
    loaderEnabled: false,
    enabled: false,
    disabled: false,
    fontFamily: '',
    applyToAllFonts: true,
    fonts: [],
    error: '',
    busy: false,
  },
  fontsQuery: '',
  fontsOnlyCjk: true,

  // HomeBg
  homeBgAsked: false,
  homeBgStatus: null,
  homeBgBusy: false,
  homeBgBusyMsg: '',

  // SkinChance
  skinChanceAsked: false,
  skinChanceLoaded: false,
  skinChanceState: null,
  skinChanceDetail: null,
  skinChanceDetailLoading: false,
  skinChanceBusy: false,
  skinChanceBusyMsg: '',
  skinChanceQuery: '',
  skinChanceHero: 'all',
  skinChanceOnly: false,
  skinChanceMarket: null,
  skinChanceMarketBusy: false,
  skinChanceInstall: null,

  // Characters
  charData: null,
  charScheme: null,
  charPendingScheme: null,
  charPkg: null,
  charPendingPkgId: null,
  charPkgTab: 'images',
  charSlot: null,
  charImgFilter: 'all',
  charSfwOpen: false,
  charBackdrop: 'check',
  charPixelAnim: false,
  charAction: 'Idle',
  charFrame: 0,
  charExportTasks: [],
  charTemplateStatus: '',
  charCropModal: null,
  charCreateModal: null,
  charWizSavedNonce: 0,
  charWizSavedResult: null,
  charAwaitingPackages: {},

  // Background
  bgFile: initialBg.file,
  bgBlur: initialBg.blur,
  bgUi: initialBg.ui,
  bgItems: null,
  bgQueue: [],
  bgExtracting: false,

  setCardCat: (cardCat) => set({ cardCat }),
  setCardQuery: (cardQuery) => set({ cardQuery }),
  openCardScheme: (name) => {
    set({
      cardScheme: name,
      selectedSkin: name ?? get().selectedSkin,
      cardCat: 'all',
      cardQuery: '',
    });
    if (name && name !== '__game_default__') {
      post({ type: 'skinsGetCards', name });
    }
  },
  setDefaultPackPlanModal: (defaultPackPlanModal) => set({ defaultPackPlanModal }),
  setDownloadConfirmOpen: (downloadConfirmOpen) => set({ downloadConfirmOpen }),
  setExportConfirmModal: (exportConfirmModal) => set({ exportConfirmModal }),
  setAnimBindingModalOpen: (animBindingModalOpen) => set({ animBindingModalOpen }),
  setCropModal: (cropModal) => set({ cropModal }),
  cancelCrop: () => {
    const c = get().cropModal;
    if (c) {
      post({
        type: c.isAnimation ? 'skinsAnimationCropCancel' : 'skinsCropCancel',
        token: c.token,
      });
    }
    set({ cropModal: null });
  },
  saveCrop: (params) => {
    const c = get().cropModal;
    if (!c) return;
    set({ cropModal: { ...c, busy: true, error: '' } });
    post({
      type: c.isAnimation ? 'skinsAnimationCropSave' : 'skinsCropSave',
      token: c.token,
      ...params,
    });
  },

  openAudioScheme: (id) => {
    set({
      audioScheme: id,
      selectedAudioScheme: id ?? get().selectedAudioScheme,
      audioCat: 'all',
      audioStatus: 'all',
      audioChar: 'all',
      audioQuery: '',
      audioLimit: 200,
    });
    if (id) post({ type: 'audioSkinsGetItems', schemeId: id });
  },
  setAudioCat: (audioCat) => set({ audioCat, audioChar: 'all', audioLimit: 200 }),
  setAudioStatus: (audioStatus) => set({ audioStatus, audioLimit: 200 }),
  setAudioChar: (audioChar) => set({ audioChar, audioLimit: 200 }),
  setAudioQuery: (audioQuery) => set({ audioQuery, audioLimit: 200 }),
  showMoreAudio: () => set((s) => ({ audioLimit: s.audioLimit + 200 })),

  dismissResourceLog: () => set({ resourceLogs: [], resourceProgress: null, resourceOp: null }),
  setRmlNoticeOpen: (rmlNoticeOpen) => set({ rmlNoticeOpen }),

  setFontsQuery: (fontsQuery) => set({ fontsQuery }),
  setFontsOnlyCjk: (fontsOnlyCjk) => set({ fontsOnlyCjk }),
  chooseFontFamily: (family) => {
    const { fonts } = get();
    if (fonts.busy) return;
    set({ fonts: { ...fonts, busy: true } });
    post({ type: 'setFontModFamily', fontFamily: family, applyToAllFonts: fonts.applyToAllFonts });
  },
  toggleFontsApplyAll: (apply) => {
    const { fonts } = get();
    set({ fonts: { ...fonts, applyToAllFonts: apply } });
    post({ type: 'setFontModFamily', fontFamily: fonts.fontFamily, applyToAllFonts: apply });
  },

  resetHomeBgAsked: () => set({ homeBgAsked: false }),

  setSkinChanceHero: (skinChanceHero) => set({ skinChanceHero }),
  setSkinChanceQuery: (skinChanceQuery) => set({ skinChanceQuery }),
  setSkinChanceOnly: (skinChanceOnly) => set({ skinChanceOnly }),
  closeSkinChanceDetail: () => set({ skinChanceDetail: null }),
  openSkinChanceDetail: (folder) => {
    set({ skinChanceDetail: null, skinChanceDetailLoading: true });
    post({ type: 'skinChanceDetail', folder });
  },
  startSkinChanceInstall: () => {
    set({ skinChanceInstall: { phase: 'prepare', percent: null } });
    post({ type: 'workshopInstall', id: 'SkinChanceMod' });
  },
  startSkinChanceMarketCheck: () => {
    set({ skinChanceMarketBusy: true });
    post({ type: 'skinChanceCheckUpdate' });
  },
  resetSkinChance: () =>
    set({
      skinChanceAsked: false,
      skinChanceLoaded: false,
      skinChanceState: null,
      skinChanceDetail: null,
      skinChanceDetailLoading: false,
      skinChanceQuery: '',
      skinChanceHero: 'all',
      skinChanceOnly: false,
      skinChanceMarket: null,
      skinChanceInstall: null,
      skinChanceBusy: false,
      skinChanceBusyMsg: '',
    }),

  setCharScheme: (charScheme) => set({ charScheme }),
  setCharPendingScheme: (charPendingScheme) => set({ charPendingScheme }),
  openCharPkg: (charPkg) =>
    set({
      charPkg,
      charPkgTab: 'images',
      charSlot: null,
      charImgFilter: 'all',
      charAction: 'Idle',
      charFrame: 0,
    }),
  setCharPkgTab: (charPkgTab) => set({ charPkgTab }),
  setCharSlot: (charSlot) => set({ charSlot }),
  setCharImgFilter: (charImgFilter) => set({ charImgFilter }),
  setCharSfwOpen: (charSfwOpen) => set({ charSfwOpen }),
  setCharBackdrop: (charBackdrop) => set({ charBackdrop }),
  setCharPixelAnim: (charPixelAnim) => set({ charPixelAnim }),
  setCharAction: (charAction) => set({ charAction, charFrame: 0 }),
  setCharFrame: (charFrame) => set({ charFrame }),
  openCharCreateModal: (opts) =>
    set({
      charCreateModal: {
        open: true,
        heroId: opts.heroId,
        skinItemId: opts.skinItemId ?? 0,
        officialSourceId: opts.officialSourceId ?? 0,
        creatingContext: opts.creatingContext ?? null,
      },
      charTemplateStatus: opts.creatingContext
        ? '创建成功后自动添加到当前方案，并进入此人物的图片、文案和动画编辑器。'
        : '任务加入后台队列后可继续新建；右下角查看进度或终止。',
    }),
  closeCharCreateModal: () => set({ charCreateModal: null }),
  registerAwaitingPackage: (id, ctx) =>
    set((s) => ({
      charAwaitingPackages: { ...s.charAwaitingPackages, [id]: ctx },
    })),
  consumeAwaitingPackage: (id) => {
    const map = get().charAwaitingPackages;
    const ctx = map[id] ?? null;
    if (ctx) {
      const next = { ...map };
      delete next[id];
      set({ charAwaitingPackages: next });
    }
    return ctx;
  },
  setCharCropModal: (charCropModal) => set({ charCropModal }),
  cancelCharCrop: () => {
    const c = get().charCropModal;
    if (c) post({ type: 'characterCropCancel', token: c.token });
    set({ charCropModal: null });
  },
  saveCharCrop: (params) => {
    const c = get().charCropModal;
    if (!c) return;
    set({ charCropModal: { ...c, busy: true, error: '' } });
    post({ type: 'characterCropSave', token: c.token, ...params });
  },

  setBgFile: (bgFile) => {
    set({ bgFile });
    get().saveBgToStorage();
  },
  setBgBlur: (bgBlur) => {
    set({ bgBlur: Math.min(100, Math.max(0, bgBlur)) });
  },
  setBgUi: (bgUi) => {
    set({ bgUi: Math.min(100, Math.max(BG_UI_MIN, bgUi)) });
  },
  resetBgSliders: () => {
    set({ bgBlur: BG_DEFAULTS.blur, bgUi: BG_DEFAULTS.ui });
    get().saveBgToStorage();
  },
  saveBgToStorage: () => {
    const { bgFile, bgBlur, bgUi } = get();
    try {
      window.localStorage.setItem(
        BG_STORAGE_KEY,
        JSON.stringify({ file: bgFile, blur: bgBlur, ui: bgUi }),
      );
    } catch {
      /* ignore quota errors */
    }
  },
  shiftBgQueue: () => {
    const q = get().bgQueue;
    if (!q.length) return undefined;
    const [head, ...rest] = q;
    set({ bgQueue: rest });
    return head;
  },
  setBgExtracting: (bgExtracting) => set({ bgExtracting }),

  /* ---------- Host Handlers ---------- */
  receiveSkinsProfiles: (payload) => {
    const profiles = (payload?.profiles as SkinProfile[]) || [];
    const activeSkin = String(payload?.activeSkin || 'default');
    const defaultPack = (payload?.defaultPack as DefaultPackInfo | null) ?? null;
    const st = get();
    let selectedSkin = st.selectedSkin;
    let pendingImportedSkin = st.pendingImportedSkin;
    if (pendingImportedSkin && profiles.some((p) => p.name === pendingImportedSkin)) {
      selectedSkin = pendingImportedSkin;
      pendingImportedSkin = null;
    } else if (!st.cardProfilesLoaded) {
      selectedSkin = activeSkin;
    }
    if (!profiles.some((p) => p.name.toLowerCase() === (selectedSkin || '').toLowerCase())) {
      selectedSkin = activeSkin;
    }
    set({
      cardProfilesLoaded: true,
      cardProfiles: profiles,
      activeSkin,
      selectedSkin,
      pendingImportedSkin,
      defaultPack,
    });
    const fetchName = st.cardScheme ?? selectedSkin;
    if (fetchName && fetchName !== '__game_default__') {
      post({ type: 'skinsGetCards', name: fetchName });
    }
  },

  receiveSkinsCards: (payload) => {
    const skinName = String(payload?.skinName || '');
    const st = get();
    if (!skinName) return;
    if (st.cardScheme && skinName !== st.cardScheme && skinName !== st.selectedSkin) return;
    set({
      loadedCardsForSkin: skinName,
      cards: (payload?.cards as SkinCardItem[]) || [],
    });
  },

  receiveSkinsCardUpdated: (payload) => {
    const skinName = String(payload?.skinName || '');
    const updated = payload?.card as SkinCardItem | undefined;
    const st = get();
    if (!updated || (skinName !== st.cardScheme && skinName !== st.selectedSkin)) return;
    const idx = st.cards.findIndex((c) => c.fileName === updated.fileName);
    const nextCards = idx >= 0
      ? st.cards.map((c, i) => (i === idx ? updated : c))
      : [...st.cards, updated];
    set({ cards: nextCards });
  },

  receiveSkinsLegacyImported: (payload) => {
    const name = String(payload?.name || '');
    if (!name) return;
    set({
      selectedSkin: name,
      cardScheme: name,
      pendingImportedSkin: name,
      cardCat: 'all',
      cardQuery: '',
    });
  },

  receiveSkinsDownloadState: (payload) => {
    const running = Boolean(payload?.running);
    set({
      cardPackDownload: running ? (payload as unknown as CardPackDownloadState) : null,
    });
  },

  receiveSkinsDefaultPackPlan: (payload) => {
    const st = get();
    const p = (payload || {}) as DefaultPackPlan;
    if (st.tab === 'cards' && !p.running && !st.cardPackDownload) {
      set({ defaultPackPlanModal: p });
    }
  },

  receiveSkinsAnimationState: (payload) => {
    const running = Boolean(payload?.running);
    const message = String(payload?.message || '');
    const st = get();
    set({
      animationState: { running, message },
      ...(running && st.cropModal?.isAnimation ? { cropModal: null } : {}),
    });
  },

  receiveSkinsCropSource: (payload) => {
    set({ cropModal: payload as unknown as SkinCropSourcePayload });
  },

  receiveSkinsCropSaved: (payload) => {
    const st = get();
    const token = String(payload?.token || '');
    if (!st.cropModal || st.cropModal.token !== token) return;
    if (payload?.success) {
      set({ cropModal: null });
    } else {
      set({
        cropModal: {
          ...st.cropModal,
          busy: false,
          error: String(payload?.error || '保存失败，请重试。'),
        },
      });
    }
  },

  receiveAudioProfiles: (payload) => {
    const profiles = (payload?.profiles as AudioSchemeProfile[]) || [];
    const active = String(payload?.activeScheme || 'default');
    const st = get();
    let selected = st.selectedAudioScheme;
    if (!profiles.some((p) => p.id === selected)) {
      selected = active;
    }
    set({
      audioProfilesLoaded: true,
      audioProfiles: profiles,
      activeAudioScheme: active,
      selectedAudioScheme: selected,
    });
    const toFetch = st.audioScheme ?? selected;
    if (toFetch) post({ type: 'audioSkinsGetItems', schemeId: toFetch });
  },

  receiveAudioItems: (payload) => {
    const items = (payload?.items as AudioSkinItem[]) || [];
    const schemeId = String(payload?.schemeId || get().audioScheme || get().selectedAudioScheme || '');
    const st = get();
    const extractChecking = st.audioExtractChecking;
    set({
      audioItems: items,
      loadedAudioForScheme: schemeId,
      ...(extractChecking
        ? { audioExtractChecking: false, audioExtractEmpty: !items.some((i) => i.hasOriginal) }
        : {}),
    });
  },

  receiveAudioExtractProgress: (payload) => {
    set({ audioExtractProgress: payload as { progress?: number; message?: string } });
  },

  receiveAudioExtractDone: (payload) => {
    const target = get().audioScheme ?? get().selectedAudioScheme;
    const problem = payload?.problem ? String(payload.problem) : null;
    set({ audioExtractProgress: null, audioExtractChecking: true, audioExtractProblem: problem });
    if (target) post({ type: 'audioSkinsGetItems', schemeId: target });
  },

  receiveAudioBatchPreview: (payload) => {
    set({
      audioBatchPreview: {
        token: String(payload?.token || ''),
        schemeId: String(payload?.schemeId || ''),
        matches: Array.isArray(payload?.matches) ? (payload.matches as AudioBatchMatchItem[]) : [],
        skipped: Array.isArray(payload?.skipped) ? (payload.skipped as AudioBatchSkipItem[]) : [],
      },
    });
  },

  clearAudioBatchPreview: () => set({ audioBatchPreview: null }),

  receiveResourceStatus: (payload) => {
    set({ resourceStatus: payload as unknown as ResourceModsStatusPayload });
  },

  receiveResourceProgress: (payload) => {
    const p = payload as unknown as ResourceModsProgressPayload;
    const st = get();
    const logs = [...st.resourceLogs];
    const bodyText =
      p?.logMessage?.trim() ||
      [p?.task, p?.detail].filter(Boolean).join(' · ').trim();
    if (bodyText && !(p?.phase === 'done' && bodyText === '已结束')) {
      const now = new Date();
      const ts = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
      const line = `[${ts}] [${p?.percent ?? 0}%] ${bodyText}`;
      const last = logs.length > 0 ? (logs[logs.length - 1] ?? '') : '';
      const lastContent = last.replace(/^\[\d{2}:\d{2}:\d{2}\]\s*\[\d+%\]\s*/, '');
      if (lastContent !== bodyText) {
        logs.push(line);
        if (logs.length > 1000) logs.shift();
      }
    }
    const isTerminal = p?.phase === 'done' || p?.phase === 'cancelled';
    const nextOp = isTerminal && st.resourceOp?.active
      ? { ...st.resourceOp, active: false }
      : st.resourceOp;
    set({ resourceProgress: p, resourceLogs: logs, resourceOp: nextOp });
  },

  receiveResourcePaused: (paused) => {
    set({ resourcePaused: Boolean(paused) });
  },

  receiveResourceOperation: (payload) => {
    const p = payload as unknown as ResourceModsOperationPayload;
    const st = get();
    const wasActive = Boolean(st.resourceOp?.active);
    let logs = st.resourceLogs;
    if (p?.active && !wasActive) {
      logs = [];
      const now = new Date();
      const ts = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
      const line = `${p.title || ''}${p.detail ? '：' + p.detail : ''}`.trim();
      if (line) logs.push(`[${ts}] ${line}`);
    }
    set({ resourceOp: p, resourceLogs: logs });
  },

  inspectOverviewFile: (files, filePath) => {
    set({
      overviewInspecting: true,
      overviewInspection: null,
      overviewInspectError: null,
      overviewImportResult: null,
    });
    if (files && files.length > 0) {
      postWithFiles({ type: 'skinsOverviewInspect' }, files);
      return;
    }
    if (filePath) {
      post({ type: 'skinsOverviewInspect', filePath });
      return;
    }
    post({ type: 'skinsOverviewInspect', pickFile: true });
  },

  pickOverviewFile: () => {
    set({
      overviewInspecting: false,
      overviewInspectError: null,
      overviewImportResult: null,
    });
    post({ type: 'skinsOverviewInspect', pickFile: true });
  },

  importOverviewPackage: (filePath, targetType) => {
    if (!filePath) return;
    set({
      overviewImporting: true,
      overviewImportResult: null,
    });
    post({ type: 'skinsOverviewImport', filePath, ...(targetType ? { targetType } : {}) });
  },

  clearOverviewInspection: () => {
    set({
      overviewInspecting: false,
      overviewInspection: null,
      overviewInspectError: null,
      overviewImporting: false,
      overviewImportResult: null,
    });
  },

  openExportMetaModal: (kind, id, title, mode = 'export') => {
    set({
      exportMetaModal: {
        open: true,
        mode,
        kind,
        id,
        title,
        loading: true,
        saving: false,
        licensePresets: [],
      },
    });
    post({ type: 'skinsExportDefaults', kind, id });
  },

  closeExportMetaModal: () => {
    set({ exportMetaModal: null });
  },

  submitExportMetaModal: (metadata) => {
    const modal = get().exportMetaModal;
    if (!modal) return;
    if (modal.mode === 'edit_bundle') {
      set({ exportMetaModal: { ...modal, saving: true, error: undefined } });
      post({
        type: 'resourceModsSaveMeta',
        id: modal.id,
        metadata: metadata as unknown as Record<string, unknown>,
      });
      return;
    }
    if (modal.mode === 'edit_content_pack') {
      set({ exportMetaModal: { ...modal, saving: true, error: undefined } });
      post({
        type: 'cpSavePackageMeta',
        packId: modal.id,
        metadata: metadata as unknown as Record<string, unknown>,
      });
      return;
    }
    const metaObj = metadata as unknown as Record<string, unknown>;
    switch (modal.kind) {
      case 'content_pack':
        post({ type: 'cpExportZip', packId: modal.id, metadata: metaObj });
        break;
      case 'card_skin':
        post({ type: 'skinsExportZip', name: modal.id, metadata: metaObj });
        break;
      case 'audio_skin':
        post({ type: 'audioSkinsExportZip', id: modal.id, metadata: metaObj });
        break;
      case 'character_skin':
        post({ type: 'characterSchemesExport', id: modal.id, metadata: metaObj });
        break;
      case 'home_background':
        post({ type: 'homeBgExport', metadata: metaObj });
        break;
      case 'rml_bundle':
        post({ type: 'resourceModsExport', id: modal.id, metadata: metaObj });
        break;
    }
    set({ exportMetaModal: null });
  },

  receiveOverviewInspected: (payload) => {
    const ok = Boolean(payload?.ok);
    if (!ok) {
      set({
        overviewInspecting: false,
        overviewInspection: null,
        overviewInspectError: String(payload?.error || '识别压缩包失败。'),
      });
      return;
    }
    set({
      overviewInspecting: false,
      overviewInspectError: null,
      overviewInspection: (payload?.inspection as SkinArchiveInspectionResult) || null,
    });
  },

  receiveOverviewImported: (payload) => {
    set({
      overviewImporting: false,
      overviewImportResult: {
        ok: Boolean(payload?.ok),
        targetType: typeof payload?.targetType === 'string' ? payload.targetType : undefined,
        targetTab: typeof payload?.targetTab === 'string' ? payload.targetTab : undefined,
        packId: typeof payload?.packId === 'string' ? payload.packId : undefined,
        message: typeof payload?.message === 'string' ? payload.message : undefined,
        error: typeof payload?.error === 'string' ? payload.error : undefined,
      },
    });
  },

  receiveExportDefaults: (payload) => {
    const modal = get().exportMetaModal;
    if (!modal || !modal.open) return;
    if (!payload?.ok) {
      set({
        exportMetaModal: {
          ...modal,
          loading: false,
          error: String(payload?.error || '读取包信息失败。'),
        },
      });
      return;
    }
    set({
      exportMetaModal: {
        ...modal,
        loading: false,
        error: undefined,
        metadata: payload.metadata as ResourcePackageMetadata,
        licensePresets: Array.isArray(payload.licensePresets)
          ? (payload.licensePresets as LicensePresetInfo[])
          : [],
      },
    });
  },

  receiveResourceModMeta: (payload) => {
    const modal = get().exportMetaModal;
    if (!modal || !modal.open || modal.kind !== 'rml_bundle' || modal.id !== payload?.id) return;
    if (!payload?.ok) {
      set({
        exportMetaModal: {
          ...modal,
          loading: false,
          error: String(payload?.error || '读取 Bundle 包信息失败。'),
        },
      });
      return;
    }
    set({
      exportMetaModal: {
        ...modal,
        loading: false,
        metadata: payload.metadata as ResourcePackageMetadata,
      },
    });
  },

  receiveResourceModMetaSaved: (payload) => {
    const modal = get().exportMetaModal;
    if (!payload?.ok) {
      if (modal) {
        set({
          exportMetaModal: {
            ...modal,
            saving: false,
            error: String(payload?.error || '保存包信息失败。'),
          },
        });
      }
      return;
    }
    set({ exportMetaModal: null });
  },

  receiveSystemFonts: (payload) => {
    const st = get();
    set({
      fonts: {
        loaded: true,
        installed: Boolean(payload?.installed),
        loaderEnabled: payload?.loaderEnabled !== false,
        enabled: Boolean(payload?.enabled),
        disabled: Boolean(payload?.disabled),
        fontFamily: String(payload?.fontFamily || ''),
        applyToAllFonts: payload?.applyToAllFonts !== false,
        fonts: Array.isArray(payload?.fonts) ? (payload.fonts as FontCard[]) : st.fonts.fonts,
        error: String(payload?.error || ''),
        busy: false,
      },
    });
  },

  receiveFontModApplied: (payload) => {
    const st = get();
    if (payload?.ok) {
      set({
        fonts: {
          ...st.fonts,
          busy: false,
          fontFamily: String(payload.fontFamily || ''),
          applyToAllFonts: payload.applyToAllFonts !== false,
        },
      });
    } else {
      set({ fonts: { ...st.fonts, busy: false } });
    }
  },

  receiveHomeBgStatus: (payload) => {
    set({ homeBgAsked: true, homeBgStatus: (payload as unknown as HomeBgStatus) || null });
  },

  receiveHomeBgBusy: (payload) => {
    set({
      homeBgBusy: Boolean(payload?.busy),
      homeBgBusyMsg: String(payload?.message || ''),
    });
  },

  receiveSkinChanceState: (payload) => {
    const data = (payload as unknown as SkinChanceState) || null;
    const st = get();
    let detail = st.skinChanceDetail;
    if (detail && data?.skins && !data.skins.some((s) => s.folder === detail!.folder)) {
      detail = null;
    }
    set({
      skinChanceLoaded: true,
      skinChanceState: data,
      skinChanceDetail: detail,
    });
  },

  receiveSkinChanceDetail: (payload) => {
    set({
      skinChanceDetail: payload as unknown as SkinChanceDetail,
      skinChanceDetailLoading: false,
    });
  },

  receiveSkinChanceBusy: (payload) => {
    set({
      skinChanceBusy: Boolean(payload?.busy),
      skinChanceBusyMsg: String(payload?.message || ''),
    });
  },

  receiveSkinChanceMarket: (payload) => {
    set({
      skinChanceMarket: payload as { latestVersion?: string; error?: string },
      skinChanceMarketBusy: false,
    });
  },

  receiveSkinChanceWorkshopEvent: (type, payload) => {
    const st = get();
    if (type === 'workshopResult' && payload?.id === 'SkinChanceMod') {
      if (st.tab === 'skinchance') {
        set({ skinChanceInstall: null });
        post({ type: 'skinChanceGet' });
      } else if (st.skinChanceAsked || st.skinChanceInstall) {
        set({ skinChanceInstall: null, skinChanceAsked: false });
      }
      return;
    }
    if (st.tab !== 'skinchance') return;
    if (type === 'workshopProgress' && payload?.id === 'SkinChanceMod') {
      set({
        skinChanceInstall: {
          phase: String(payload.phase || ''),
          percent: typeof payload.percent === 'number' ? payload.percent : null,
        },
      });
    } else if (type === 'workshopConsentRequired') {
      set({ skinChanceInstall: null });
    }
  },

  receiveCharacterSkins: (payload) => {
    const raw = (payload || {}) as CharacterSkinsData;
    const st = get();
    const rawProfiles = (raw.profiles || []) as CharacterPkgProfile[];
    const profiles = rawProfiles.map((p) => ({
      id: field<string>(p, 'id') || '',
      manifest: field<CharacterManifest>(p, 'manifest'),
      active: field<boolean>(p, 'active'),
      error: field<string>(p, 'error'),
    }));
    const rawSchemes = (raw.schemeProfiles || []) as CharacterSchemeProfile[];

    const data: CharacterSkinsData = {
      ...raw,
      profiles,
      schemeProfiles: rawSchemes,
    };

    let charScheme = st.charScheme;
    let charPendingScheme = st.charPendingScheme;
    if (charPendingScheme && rawSchemes.some((s) => field<string>(s, 'id') === charPendingScheme)) {
      charScheme = charPendingScheme;
      charPendingScheme = null;
    }

    let charPkg = st.charPkg;
    let charPendingPkgId = st.charPendingPkgId;
    if (charPendingPkgId && profiles.some((p) => p.id === charPendingPkgId)) {
      charPkg = charPendingPkgId;
      charPendingPkgId = null;
    }

    // Check awaiting packages from scheme creation wizard
    let charAwaitingPackages = st.charAwaitingPackages;
    let charPkgTab = st.charPkgTab;
    for (const [pkgId, ctx] of Object.entries(st.charAwaitingPackages)) {
      if (ctx.gameDirectory === raw.gameDirectory && profiles.some((p) => p.id === pkgId && !p.error)) {
        const nextMap = { ...charAwaitingPackages };
        delete nextMap[pkgId];
        charAwaitingPackages = nextMap;
        if (ctx.binding) {
          const schemeObj = rawSchemes.find((s) => field<string>(s, 'id') === ctx.schemeId);
          if (schemeObj) {
            const inner = field<CharacterSchemeData>(schemeObj, 'scheme');
            const copy = {
              Id: field<string>(inner, 'id') || ctx.schemeId,
              Name: field<string>(inner, 'name') || '',
              Author: field<string>(inner, 'author') || '',
              Description: field<string>(inner, 'description') || '',
              Rules: (field<CharacterRule[]>(inner, 'rules') || []).map((r) => ({
                Id: field<string>(r, 'id'),
                HeroId: field<number>(r, 'heroId'),
                TargetSkinItemId: field<number>(r, 'targetSkinItemId'),
                OfficialSourceSkinItemId: field<number>(r, 'officialSourceSkinItemId'),
                CustomPackageId: field<string>(r, 'customPackageId') || '',
              })),
            };
            const binding = ctx.binding as {
              Id?: string;
              HeroId?: number;
              TargetSkinItemId?: number;
              OfficialSourceSkinItemId?: number;
            };
            if (
              !copy.Rules.some(
                (r) =>
                  r.Id !== binding.Id &&
                  r.HeroId === binding.HeroId &&
                  r.TargetSkinItemId === binding.TargetSkinItemId,
              )
            ) {
              copy.Rules = copy.Rules.filter((r) => r.Id !== binding.Id).concat({
                Id: binding.Id,
                HeroId: binding.HeroId,
                TargetSkinItemId: binding.TargetSkinItemId,
                OfficialSourceSkinItemId: binding.OfficialSourceSkinItemId,
                CustomPackageId: pkgId,
              });
              post({ type: 'characterSchemesSave', id: ctx.schemeId, scheme: copy });
            }
          }
        }
        charScheme = ctx.schemeId;
        charPkg = pkgId;
        charPkgTab = 'images';
        break;
      }
    }

    set({
      charData: data,
      charScheme,
      charPendingScheme,
      charPkg,
      charPendingPkgId,
      charPkgTab,
      charAwaitingPackages,
    });
  },

  receiveCharacterExportTasks: (payload) => {
    const tasks = ((payload?.tasks as unknown[]) || []).map((t) =>
      normalizeKeysLower(t) as CharacterExportTask,
    );
    set({ charExportTasks: tasks });
  },

  receiveCharacterTemplateState: (payload) => {
    const msg = String(payload?.message || '');
    const st = get();
    set({
      charTemplateStatus: msg,
      ...(payload?.queued ? { charCreateModal: null } : {}),
      ...(payload?.success
        ? {
            charCreateModal: null,
            charPendingPkgId: String(payload?.id || st.charPendingPkgId || ''),
          }
        : {}),
    });
  },

  receiveCharacterCropOpen: (payload) => {
    set({ charCropModal: payload as unknown as CharacterCropOpenPayload });
  },

  receiveCharacterCropSaved: (payload) => {
    const st = get();
    const token = String(payload?.token || '');
    if (!st.charCropModal || st.charCropModal.token !== token) return;
    if (payload?.success) {
      set({ charCropModal: null });
    } else {
      set({
        charCropModal: {
          ...st.charCropModal,
          busy: false,
          error: String(payload?.error || '保存失败'),
        },
      });
    }
  },

  receiveCharacterPackageAttached: (payload) => {
    const st = get();
    const gameDir = String(payload?.gameDirectory || '');
    if (gameDir !== (st.charData?.gameDirectory || '')) return;
    const pkgId = String(payload?.packageId || '');
    const schemeId = String(payload?.schemeId || '');
    if (pkgId && schemeId) {
      set({
        charAwaitingPackages: {
          ...st.charAwaitingPackages,
          [pkgId]: { schemeId, binding: {}, gameDirectory: gameDir },
        },
      });
    }
  },

  receiveCharacterSchemesSaved: (payload) => {
    set((s) => ({
      charWizSavedNonce: s.charWizSavedNonce + 1,
      charWizSavedResult: {
        success: Boolean(payload?.success),
        error: typeof payload?.error === 'string' ? payload.error : undefined,
      },
    }));
  },

  cpLoaded: false,
  cpPacksRoot: '',
  cpSettings: null,
  cpPacks: [],
  cpLegacyCandidates: [],
  cpMigrateProgress: null,
  cpTransitionNotice: null,
  cpSelectedPackId: '',
  cpEditingPackId: null,
  cpSubTab: 'cards',
  cpCardsLoadedForPack: '',
  cpCards: [],
  cpHeroesLoadedForPack: '',
  cpHeroes: [],
  cpCharHeroId: 0,
  cpCharSkinId: 0,
  cpCharacterWorkspace: null,
  cpAudioLoadedForPack: '',
  cpAudioItems: [],
  cpAudioIndexReady: false,
  cpAudioIndexEntries: 0,
  cpVideosLoadedForPack: '',
  cpVideos: [],
  cpCustomRulesLoadedForPack: '',
  cpCustomRules: [],
  usmPrepareProgress: null,
  usmCropModal: null,
  usmConvertProgress: null,
  usmConvertError: '',
  usmFfmpegMissingMsg: null,
  cutinTarget: null,
  cpCharacterExportResult: null,
  cpBundleModal: {
    open: false,
    step: 'source',
    resourceMods: [],
    resourceModsLoading: false,
    progress: null,
    preview: null,
    result: null,
    error: '',
  },

  openCpBundleModal: () => {
    set((s) => ({
      cpBundleModal: {
        ...s.cpBundleModal,
        open: true,
        step: 'source',
        resourceModsLoading: true,
        progress: null,
        preview: null,
        result: null,
        error: '',
      },
    }));
    post({ type: 'cpBundleListResourceMods' });
    if (!get().cpLoaded) {
      post({ type: 'cpGetOverview' });
    }
  },

  startCpBundleScanResourceMod: (modId, modName) => {
    set((s) => ({
      cpBundleModal: {
        ...s.cpBundleModal,
        open: true,
        step: 'scanning',
        progress: {
          token: '',
          phase: 'scanning',
          percent: 2,
          current: 0,
          total: 1,
          stage: `正在准备扫描「${modName || modId}」…`,
          sourceLabel: modName || modId,
          sourceKind: 'resource_mod',
        },
        preview: null,
        result: null,
        error: '',
      },
    }));
    if (!get().cpLoaded) {
      post({ type: 'cpGetOverview' });
    }
    post({ type: 'cpBundleScanResourceMod', modId });
  },

  backToCpBundleSource: () => {
    post({ type: 'cpBundleCancel', keepSession: false });
    set((s) => ({
      cpBundleModal: {
        ...s.cpBundleModal,
        open: true,
        step: 'source',
        resourceModsLoading: true,
        progress: null,
        preview: null,
        result: null,
        error: '',
      },
    }));
    post({ type: 'cpBundleListResourceMods' });
  },

  closeCpBundleModal: () => {
    const cur = get().cpBundleModal;
    if (cur.step === 'scanning' || cur.step === 'importing') return;
    if (cur.preview) {
      post({ type: 'cpBundleCancel', keepSession: false });
    }
    set((s) => ({
      cpBundleModal: {
        ...s.cpBundleModal,
        open: false,
        step: 'source',
        progress: null,
        preview: null,
        result: null,
        error: '',
      },
    }));
  },

  receiveCpBundleResourceMods: (payload) => {
    const raw = (payload?.mods as CpBundleResourceModChoice[]) || [];
    set((s) => ({
      cpBundleModal: {
        ...s.cpBundleModal,
        resourceMods: Array.isArray(raw) ? raw : [],
        resourceModsLoading: false,
      },
    }));
  },

  receiveCpBundleProgress: (payload) => {
    const phase = String(payload?.phase || 'scanning');
    const nextProgress: CpBundleProgressPayload = {
      token: String(payload?.token || ''),
      phase,
      percent: Number(payload?.percent || 0),
      current: Number(payload?.current || 0),
      total: Number(payload?.total || 1),
      stage: String(payload?.stage || ''),
      sourceLabel: payload?.sourceLabel ? String(payload.sourceLabel) : undefined,
      sourceKind: payload?.sourceKind ? String(payload.sourceKind) : undefined,
    };
    set((s) => ({
      cpBundleModal: {
        ...s.cpBundleModal,
        open: true,
        step: phase === 'importing' ? 'importing' : 'scanning',
        progress: nextProgress,
        error: '',
      },
    }));
  },

  receiveCpBundleScanned: (payload) => {
    if (payload?.ok && payload?.preview) {
      const normalized = normalizeKeysLower(payload.preview) as CpBundleScanPreview;
      set((s) => ({
        cpBundleModal: {
          ...s.cpBundleModal,
          open: true,
          step: 'preview',
          progress: null,
          preview: normalized,
          result: null,
          error: '',
        },
      }));
      return;
    }
    if (payload?.cancelled) {
      set((s) => ({
        cpBundleModal: {
          ...s.cpBundleModal,
          step: 'source',
          progress: null,
          preview: null,
          error: '',
        },
      }));
      return;
    }
    set((s) => ({
      cpBundleModal: {
        ...s.cpBundleModal,
        open: true,
        step: 'error',
        progress: null,
        preview: null,
        error: String(payload?.error || '扫描 Bundle 包失败。'),
      },
    }));
  },

  receiveCpBundleImported: (payload) => {
    if (payload?.ok && payload?.result) {
      const normalized = normalizeKeysLower(payload.result) as CpBundleImportResult;
      set((s) => ({
        cpBundleModal: {
          ...s.cpBundleModal,
          open: true,
          step: 'done',
          progress: null,
          preview: null,
          result: normalized,
          error: '',
        },
      }));
      return;
    }
    if (payload?.cancelled) {
      set((s) => ({
        cpBundleModal: {
          ...s.cpBundleModal,
          step: s.cpBundleModal.preview ? 'preview' : 'source',
          progress: null,
          error: '',
        },
      }));
      return;
    }
    set((s) => ({
      cpBundleModal: {
        ...s.cpBundleModal,
        open: true,
        step: s.cpBundleModal.preview ? 'preview' : 'error',
        progress: null,
        error: String(payload?.error || '转换内容包失败。'),
      },
    }));
  },

  setCpSelectedPackId: (packId) => {
    set((s) => ({
      cpSelectedPackId: packId,
      cpEditingPackId: s.cpEditingPackId ? packId || null : null,
      cpCharacterWorkspace: null,
    }));
  },

  openCpPack: (packId, subTab) => {
    set((s) => ({
      cpEditingPackId: packId,
      ...(packId ? { cpSelectedPackId: packId } : {}),
      ...(subTab ? { cpSubTab: subTab } : {}),
      ...(packId && packId !== s.cpSelectedPackId ? { cpCharacterWorkspace: null } : {}),
    }));
  },

  setCpSubTab: (subTab) => {
    set({ cpSubTab: subTab });
  },

  setCpCharacterTarget: (heroId, skinItemId) => {
    set({ cpCharHeroId: heroId, cpCharSkinId: skinItemId });
    const packId = get().cpEditingPackId || get().cpSelectedPackId;
    if (packId && heroId > 0) {
      post({ type: 'cpGetCharacterWorkspace', packId, heroId, skinItemId });
    }
  },

  openCutinForCharacterVideo: (target) => {
    set({ cutinTarget: target, tab: 'cutin' });
  },

  clearCutinTarget: () => {
    set({ cutinTarget: null });
  },

  receiveCpCharacterExportDone: (payload) => {
    if (!payload?.ok) return;
    set({ cpCharacterExportResult: payload as unknown as CpCharacterExportDonePayload });
  },

  dismissCpCharacterExportResult: () => {
    set({ cpCharacterExportResult: null });
  },

  receiveCpOverview: (payload) => {
    const packs = (payload?.packs as CpPackSummary[]) || [];
    const st = get();
    const stillValid = st.cpSelectedPackId && packs.some((p) => p.id === st.cpSelectedPackId);
    const nextId = stillValid ? st.cpSelectedPackId : packs[0]?.id || '';
    const editingValid = st.cpEditingPackId && packs.some((p) => p.id === st.cpEditingPackId);
    set({
      cpLoaded: true,
      cpPacksRoot: String(payload?.packsRoot || ''),
      cpSettings: (payload?.settings as CpModSettings) || null,
      cpPacks: packs,
      cpLegacyCandidates: (payload?.legacyCandidates as CpLegacyCandidate[]) || [],
      cpSelectedPackId: nextId,
      cpEditingPackId: editingValid ? st.cpEditingPackId : null,
    });
  },

  receiveCpPackCreated: (payload) => {
    const id = String(payload?.packId || '');
    if (id) set({ cpSelectedPackId: id, cpEditingPackId: id });
  },

  receiveCpMigrateProgress: (payload) => {
    const active = Boolean(payload?.active);
    if (!active) {
      set({ cpMigrateProgress: null });
      return;
    }
    set({
      cpMigrateProgress: {
        active: true,
        kind: String(payload?.kind || ''),
        sourceId: String(payload?.sourceId || ''),
        name: String(payload?.name || ''),
        current: Number(payload?.current || 0),
        total: Number(payload?.total || 0),
        percent: typeof payload?.percent === 'number' ? payload.percent : null,
        stage: String(payload?.stage || ''),
      },
    });
  },

  receiveCpTransitionNotice: (payload) => {
    const message = String(payload?.message || '').trim();
    if (!message) return;
    set({
      cpTransitionNotice: {
        message,
        disabledMods: Array.isArray(payload?.disabledMods) ? payload.disabledMods.map(String) : [],
        enabledContentPatcher: Boolean(payload?.enabledContentPatcher),
        contentPatcherInstalled: Boolean(payload?.contentPatcherInstalled),
        failedMods: Array.isArray(payload?.failedMods) ? payload.failedMods.map(String) : [],
        severity: payload?.severity === 'warn' ? 'warn' : 'info',
      },
    });
  },

  dismissCpTransitionNotice: () => {
    set({ cpTransitionNotice: null });
  },

  receiveCpCards: (payload) => {
    set({
      cpCardsLoadedForPack: String(payload?.packId || ''),
      cpCards: (payload?.cards as CpCardItem[]) || [],
    });
  },

  receiveCpHeroes: (payload) => {
    const heroes = (payload?.heroes as CpHeroScopeSummary[]) || [];
    const curHero = get().cpCharHeroId;
    const nextHero = heroes.some((h) => h.heroId === curHero) ? curHero : heroes[0]?.heroId || 0;
    set({
      cpHeroesLoadedForPack: String(payload?.packId || ''),
      cpHeroes: heroes,
      cpCharHeroId: nextHero,
    });
  },

  receiveCpCharacterWorkspace: (payload) => {
    set({ cpCharacterWorkspace: payload as unknown as CpCharacterWorkspace });
  },

  receiveCpAudio: (payload) => {
    set({
      cpAudioLoadedForPack: String(payload?.packId || ''),
      cpAudioItems: (payload?.items as CpAudioItem[]) || [],
      cpAudioIndexReady: Boolean(payload?.indexReady),
      cpAudioIndexEntries: Number(payload?.indexEntries || 0),
    });
  },

  receiveCpVideos: (payload) => {
    set({
      cpVideosLoadedForPack: String(payload?.packId || ''),
      cpVideos: (payload?.items as CpVideoItem[]) || [],
    });
  },

  receiveCpCustomRules: (payload) => {
    set({
      cpCustomRulesLoadedForPack: String(payload?.packId || ''),
      cpCustomRules: (payload?.items as CpCustomRuleItem[]) || [],
    });
  },

  receiveUsmPrepareProgress: (payload) => {
    if (!payload?.active) {
      set({ usmPrepareProgress: null });
      return;
    }
    set({
      usmPrepareProgress: {
        active: true,
        percent: typeof payload.percent === 'number' ? payload.percent : null,
        message: String(payload.message || '正在准备视频预览…'),
      },
    });
  },

  receiveUsmCropOpen: (payload) => {
    set({
      usmPrepareProgress: null,
      usmConvertProgress: null,
      usmConvertError: '',
      usmCropModal: payload as unknown as UsmCropOpenPayload,
    });
  },

  receiveUsmConvertProgress: (payload) => {
    if (!payload?.active) {
      set({ usmConvertProgress: null });
      return;
    }
    set({
      usmConvertError: '',
      usmConvertProgress: {
        active: true,
        token: String(payload.token || ''),
        stage: String(payload.stage || 'encode'),
        stageIndex: Number(payload.stageIndex || 1),
        stageCount: Number(payload.stageCount || 4),
        percent: Number(payload.percent || 0),
        currentFrame: Number(payload.currentFrame || 0),
        estimatedFrames: Number(payload.estimatedFrames || 0),
        speedText: String(payload.speedText || ''),
        message: String(payload.message || ''),
      },
    });
  },

  receiveUsmConvertDone: (payload) => {
    if (payload?.success) {
      set({ usmCropModal: null, usmConvertProgress: null, usmConvertError: '' });
      return;
    }
    set({
      usmConvertProgress: null,
      usmConvertError: payload?.cancelled ? '' : String(payload?.error || '转换失败'),
    });
  },

  receiveUsmFfmpegMissing: (payload) => {
    set({
      usmPrepareProgress: null,
      usmFfmpegMissingMsg: String(
        payload?.message || '转换视频或 GIF 为 .usm 需要 FFmpeg，请前往设置页下载或配置路径。',
      ),
    });
  },

  closeUsmCropModal: () => {
    if (get().usmConvertProgress?.active) return;
    post({ type: 'usmCropCancel' });
    set({ usmCropModal: null, usmConvertError: '' });
  },

  dismissUsmFfmpegMissing: () => {
    set({ usmFfmpegMissingMsg: null });
  },

  receiveBackgroundList: (payload) => {
    set({ bgItems: (payload?.items as BackgroundItem[]) || [] });
  },

  receiveBackgroundFrameNeeded: (payload) => {
    const job: BackgroundFrameJob = {
      file: String(payload?.file || ''),
      name: String(payload?.name || ''),
    };
    if (!job.file) return;
    set((s) => ({ bgQueue: [...s.bgQueue, job] }));
  },

  onHostError: () => {
    set((s) => ({
      fonts: { ...s.fonts, busy: false },
      skinChanceDetailLoading: false,
      overviewInspecting: false,
      overviewImporting: false,
      exportMetaModal: s.exportMetaModal
        ? { ...s.exportMetaModal, loading: false, saving: false }
        : null,
      cpBundleModal:
        s.cpBundleModal.step === 'scanning' || s.cpBundleModal.step === 'importing'
          ? {
              ...s.cpBundleModal,
              step: s.cpBundleModal.preview ? 'preview' : 'error',
              progress: null,
            }
          : s.cpBundleModal,
    }));
  },

  onGameProfileChanged: () => {
    const t = get().tab;
    if (t === 'overview') {
      post({ type: 'cpGetOverview' });
      post({ type: 'skinsGetProfiles' });
      post({ type: 'audioSkinsGetProfiles' });
      post({ type: 'characterSkinsGet' });
      post({ type: 'homeBgGetStatus' });
      post({ type: 'resourceModsStatus' });
    } else if (t === 'contentPatcher') {
      set({
        cpEditingPackId: null,
        cpCardsLoadedForPack: '',
        cpHeroesLoadedForPack: '',
        cpCharacterWorkspace: null,
        cpAudioLoadedForPack: '',
        cpVideosLoadedForPack: '',
        cpCustomRulesLoadedForPack: '',
      });
      post({ type: 'cpGetOverview' });
    } else if (t === 'cards') {
      set({ cardScheme: null, loadedCardsForSkin: '' });
      post({ type: 'skinsGetProfiles' });
    } else if (t === 'audio') {
      set({ audioScheme: null, loadedAudioForScheme: '' });
      post({ type: 'audioSkinsGetProfiles' });
    } else if (t === 'characters') {
      set({ charScheme: null, charPkg: null });
      post({ type: 'characterSkinsGet' });
    } else if (t === 'resource') post({ type: 'resourceModsStatus' });
    else if (t === 'fonts') post({ type: 'systemFonts' });
    else if (t === 'homebg') {
      set({ homeBgStatus: null, homeBgAsked: false });
    } else if (t === 'skinchance') {
      get().resetSkinChance();
    }
  },
}));
