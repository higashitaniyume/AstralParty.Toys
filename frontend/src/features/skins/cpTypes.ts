export interface CpModSettings {
  modInstalled: boolean;
  modEnabledInLoader: boolean;
  enabled: boolean;
  fixCharacterFlicker: boolean;
  enableUsmCardVideos: boolean;
  debugLogging: boolean;
  disabledPacks: string[];
  packOptions: Record<string, Record<string, string>>;
}

export interface CpConfigSchemaEntry {
  allowValues: string;
  default: string;
  allowMultiple: boolean;
  description: string;
}

export interface CpPackSummary {
  folderName: string;
  id: string;
  name: string;
  author: string;
  version: string;
  description: string;
  license?: string;
  hasLicenseText?: boolean;
  hasResourceJson?: boolean;
  enabled: boolean;
  totalRules: number;
  textureRules: number;
  videoRules?: number;
  characterAnimRules: number;
  audioRules: number;
  otherRules: number;
  totalBytes: number;
  lastModified: string;
  configSchema: Record<string, CpConfigSchemaEntry>;
  selectedOptions: Record<string, string>;
  parseError?: string | null;
}

export interface CpLegacyCandidate {
  kind: 'card_skin' | 'audio_skin' | 'character_package' | string;
  id: string;
  name: string;
  detail: string;
}

export interface CpMigrateProgress {
  active: boolean;
  kind: string;
  sourceId: string;
  name: string;
  current: number;
  total: number;
  percent: number | null;
  stage: string;
}

export interface CpTransitionNotice {
  message: string;
  disabledMods: string[];
  enabledContentPatcher: boolean;
  contentPatcherInstalled: boolean;
  failedMods: string[];
  severity: 'info' | 'warn';
}

export interface CpCardItem {
  assetKey: string;
  fileName: string;
  cardId: number;
  cardName: string;
  category: string;
  isSfw: boolean;
  isCustomized: boolean;
  isVideo: boolean;
  fullCard: boolean;
  customFromFile: string;
  previewUrl: string;
  defaultPreviewUrl: string;
}

export interface CpHeroSkinScope {
  skinItemId: number;
  skinName: string;
  characterLabel: string;
  skillVideoKey?: string;
  sfwSkillVideoKey?: string;
  customAnimCount: number;
  customVideoCount?: number;
}

export interface CpHeroScopeSummary {
  heroId: number;
  heroName: string;
  skins: CpHeroSkinScope[];
  customTextureCount: number;
  customAnimCount: number;
  customVideoCount?: number;
}

export interface CpHeroTextureSlot {
  slot: string;
  label: string;
  assetKey: string;
  isCustomized: boolean;
  customFromFile: string;
  previewUrl: string;
  recommendedWidth: number;
  recommendedHeight: number;
}

export interface CpHeroAnimEntry {
  actionName: string;
  target: string;
  isCustomized: boolean;
  mode: '' | 'atlas' | 'grid' | 'frames';
  atlasFile: string;
  atlasData: string;
  atlasPreviewUrl: string;
  atlasDataUrl: string;
  atlasPageUrls?: string[];
  frameUrls: string[];
  frameCount: number;
  cols?: number;
  rows?: number;
  atlasWidth: number;
  atlasHeight: number;
  fps: number;
  loop: boolean;
  pivotX: number;
  pivotY: number;
  pixelsPerUnit: number;
  scale: number;
}

export interface CpHeroVideoSlot {
  slot: string;
  label: string;
  videoKey: string;
  recommendedWidth: number;
  recommendedHeight: number;
  defaultPreserveAlpha: boolean;
  isCustomized: boolean;
  hasAlpha?: boolean;
  customFromFile: string;
  posterUrl: string;
  fileSizeBytes: number;
}

export interface CpCharacterWorkspace {
  packId: string;
  heroId: number;
  heroName: string;
  skinItemId: number;
  skinName: string;
  templateCacheDirectory?: string;
  textureSlots: CpHeroTextureSlot[];
  animations: CpHeroAnimEntry[];
  videoSlots?: CpHeroVideoSlot[];
}

export interface CpCharacterExportDonePayload {
  ok: boolean;
  mode: 'pack' | 'folder' | string;
  packId: string;
  heroId: number;
  skinItemId: number;
  sourceSkinItemId: number;
  images: number;
  actions: number;
  frames: number;
  skippedRules: number;
  missing: string[];
  outputDirectory: string;
}

export interface CutinTargetContext {
  packId: string;
  heroId: number;
  skinItemId: number;
  heroName: string;
  skinName: string;
  videoKey: string;
  label: string;
}

export interface CpAudioItem {
  id: number;
  eventName: string;
  label: string;
  category: string;
  characterId: number;
  characterName: string;
  skinName: string;
  slotName: string;
  action: 'default' | 'replace' | 'mute' | string;
  channel: 'Sfx' | 'Voice' | 'Bgm' | string;
  volume: number;
  loop: boolean;
  customFromFile: string;
  customAudioUrl: string;
  hasOriginal: boolean;
  originalAudioUrl: string;
}

export interface CpVideoItem {
  videoKey: string;
  label: string;
  category: string;
  recommendedWidth: number;
  recommendedHeight: number;
  isCustomized: boolean;
  isCustomKey: boolean;
  hasAlpha?: boolean;
  customFromFile: string;
  posterUrl: string;
  fileSizeBytes: number;
}

export interface CpCustomRuleItem {
  index: number;
  logName: string;
  action: string;
  target: string;
  targetType: string;
  targetKey: string;
  fromFile: string;
  enabled: boolean;
  fullCard: boolean;
  channel: string;
  volume?: number | null;
  loop?: boolean | null;
  previewUrl: string;
  mediaKind: 'image' | 'video' | 'audio' | 'anim' | 'data' | 'other' | string;
  fileSizeBytes: number;
}

export interface UsmCropOpenPayload {
  token: string;
  targetKind: 'card_video' | 'video' | 'custom_video' | string;
  targetLabel: string;
  packId: string;
  cardId: number;
  videoKey: string;
  customTargetType: string;
  fileName: string;
  fileSizeBytes: number;
  isDirectUsm: boolean;
  mediaUrl?: string;
  isGif?: boolean;
  hasAlpha?: boolean;
  defaultPreserveAlpha?: boolean;
  width?: number;
  height?: number;
  durationSec?: number;
  fps?: number;
  codecName?: string;
  defaultFullCard?: boolean;
  suggestedWidth: number;
  suggestedHeight: number;
}

export interface UsmPrepareProgress {
  active: boolean;
  percent: number | null;
  message: string;
}

export interface UsmConvertProgress {
  active: boolean;
  token: string;
  stage: 'prepare' | 'encode' | 'mux' | 'finalize' | 'done' | 'idle' | string;
  stageIndex: number;
  stageCount: number;
  percent: number;
  currentFrame: number;
  estimatedFrames: number;
  speedText: string;
  message: string;
}

export interface CpBundleResourceModChoice {
  id: string;
  name: string;
  enabled: boolean;
  size: number;
  bundleCount: number;
  author: string;
  version: string;
  summary: string;
  license: string;
}

export interface CpBundleScannedTexture {
  assetKey: string;
  width: number;
  height: number;
  isCard: boolean;
  isLooseImage: boolean;
  sourceFile: string;
  isUnchanged: boolean;
  vanillaStatus: 'modified' | 'unchanged' | 'unavailable' | string;
}

export interface CpBundleScannedAnimClip {
  actionName: string;
  frameCount: number;
  fps: number;
  loop: boolean;
  isUnchanged: boolean;
  vanillaStatus: 'modified' | 'unchanged' | 'unavailable' | string;
}

export interface CpBundleHeroSkinCandidate {
  heroId: number;
  heroName: string;
  skinItemId: number;
  skinName: string;
}

export interface CpBundleScannedAnimGroup {
  groupId: string;
  sourceLabel: string;
  inferredHeroId: number;
  inferredSkinItemId: number;
  inferredHeroName: string;
  inferredSkinName: string;
  matchStatus: 'matched' | 'ambiguous' | 'unmatched' | string;
  candidates: CpBundleHeroSkinCandidate[];
  clips: CpBundleScannedAnimClip[];
  totalFrames: number;
  unchangedClips: number;
  allClipsUnchanged: boolean;
}

export interface CpBundleScannedVideo {
  videoKey: string;
  sizeBytes: number;
  sourceFile: string;
  isUnchanged: boolean;
  vanillaStatus: 'modified' | 'unchanged' | 'unavailable' | string;
}

export interface CpBundleScannedAudio {
  itemId: string;
  bankName: string;
  language: string;
  eventName: string;
  configId: number;
  label: string;
  category: string;
  channel: string;
  wemId: number;
  sizeBytes: number;
  sourceFile: string;
  isPatchBnk: boolean;
  isUnchanged: boolean;
  vanillaStatus: 'modified' | 'unchanged' | 'unavailable' | string;
}

export interface CpBundleSkippedSummary {
  category: string;
  count: number;
  reason: string;
  examples: string[];
}

export interface CpBundleSkinCatalogOption {
  skinItemId: number;
  skinName: string;
}

export interface CpBundleHeroCatalogOption {
  heroId: number;
  heroName: string;
  skins: CpBundleSkinCatalogOption[];
}

export interface CpBundleInheritedMetadata {
  suggestedId: string;
  name: string;
  author: string;
  version: string;
  description: string;
  license: string;
  licenseText: string;
  tags: string[];
  contentRating: string;
  repositoryUrl: string;
}

export interface CpBundleScanPreview {
  token: string;
  sourceKind: 'files' | 'zip' | 'resource_mod' | string;
  sourceLabel: string;
  sourceModId: string;
  sourceModName: string;
  sourceModEnabled: boolean;
  bundleFileCount: number;
  vanillaCompareAvailable: boolean;
  metadata: CpBundleInheritedMetadata;
  textures: CpBundleScannedTexture[];
  animationGroups: CpBundleScannedAnimGroup[];
  videos: CpBundleScannedVideo[];
  audioItems: CpBundleScannedAudio[];
  audioLanguages: string[];
  multiLanguageConflictCount: number;
  skipped: CpBundleSkippedSummary[];
  notices: string[];
  heroCatalog: CpBundleHeroCatalogOption[];
}

export interface CpBundleProgressPayload {
  token: string;
  phase: 'scanning' | 'importing' | string;
  percent: number;
  current: number;
  total: number;
  stage: string;
  sourceLabel?: string;
  sourceKind?: string;
}

export interface CpBundleAnimTargetAssignment {
  enabled: boolean;
  heroId: number;
  skinItemId: number;
}

export interface CpBundleImportRequest {
  token: string;
  targetMode: 'new' | 'merge';
  targetPackId: string;
  packId: string;
  name: string;
  author: string;
  version: string;
  description: string;
  license: string;
  licenseText: string;
  overwriteExisting: boolean;
  includeUnchanged: boolean;
  includeTextures: boolean;
  includeAnimations: boolean;
  includeVideos: boolean;
  includeAudio: boolean;
  audioLanguageMode: string;
  animationTargets: Record<string, CpBundleAnimTargetAssignment>;
}

export interface CpBundleImportResult {
  packId: string;
  packName: string;
  isMerged: boolean;
  createdRules: number;
  textureRules: number;
  animationRules: number;
  videoRules: number;
  audioRules: number;
  skippedUnchanged: number;
  skippedExistingRules: number;
  skippedUnassignedAnimGroups: number;
  generatedVoiceLanguageOption: boolean;
  skippedUnsupported: CpBundleSkippedSummary[];
  warnings: string[];
  sourceModId: string;
  sourceModName: string;
  sourceModEnabled: boolean;
}

export interface CpBundleImportModalState {
  open: boolean;
  step: 'source' | 'scanning' | 'preview' | 'importing' | 'done' | 'error';
  resourceMods: CpBundleResourceModChoice[];
  resourceModsLoading: boolean;
  progress: CpBundleProgressPayload | null;
  preview: CpBundleScanPreview | null;
  result: CpBundleImportResult | null;
  error: string;
}
