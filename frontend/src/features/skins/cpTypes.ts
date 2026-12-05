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
  customAnimCount: number;
}

export interface CpHeroScopeSummary {
  heroId: number;
  heroName: string;
  skins: CpHeroSkinScope[];
  customTextureCount: number;
  customAnimCount: number;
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
  frameUrls: string[];
  frameCount: number;
  atlasWidth: number;
  atlasHeight: number;
  fps: number;
  loop: boolean;
  pivotX: number;
  pivotY: number;
  pixelsPerUnit: number;
  scale: number;
}

export interface CpCharacterWorkspace {
  packId: string;
  heroId: number;
  heroName: string;
  skinItemId: number;
  skinName: string;
  textureSlots: CpHeroTextureSlot[];
  animations: CpHeroAnimEntry[];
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
