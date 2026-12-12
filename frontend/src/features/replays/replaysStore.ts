import { create } from 'zustand';
import { post } from '@/bridge/host';

export type ReplayDetailTab =
  | 'summary'
  | 'performance'
  | 'players'
  | 'timeline'
  | 'relics'
  | 'shops'
  | 'technical';

export type ReplayTechPane = 'stats' | 'proto';
export type ReplayCdnOption = 'CnProd' | 'CnDev' | 'JpProd' | 'JpDev';

export interface ReplayLibraryEntry {
  token: string;
  replayId: string;
  inGame?: boolean;
  inLibrary?: boolean;
  healthy?: boolean;
  error?: string;
  sizeText?: string;
  sizeBytes?: number;
  modifiedText?: string;
  sortTime?: number;
  finishText?: string;
  durationText?: string;
  mapName?: string;
  mapId?: number;
  roundCount?: number;
  frameCount?: number;
  gameVersion?: string;
  canUpgrade?: boolean;
  isCurrentVersion?: boolean;
  isNewerVersion?: boolean;
  winnerText?: string;
  playersText?: string;
  heroesText?: string;
}

export interface ReplayLibraryPayload {
  directory?: string;
  available?: boolean;
  libraryRoot?: string | null;
  libraryAvailable?: boolean;
  upgradeTargetVersion?: string;
  libraryCount?: number;
  librarySizeText?: string;
  gameCount?: number;
  capacity?: number;
  keepInGame?: number;
  autoMaintain?: boolean;
  gameFull?: boolean;
  gameOverKeep?: boolean;
  gameRunning?: boolean;
  sameFolder?: boolean;
  warnings?: string[];
  entries?: ReplayLibraryEntry[];
}

export interface ReplayRelicItem {
  relicId?: number;
  id?: number;
  playerId?: number | string;
  name?: string;
  relicName?: string;
  quality?: string;
  image?: string;
  frameIndex?: number;
  round?: number;
  playerName?: string;
  heroName?: string;
  source?: string;
  kind?: string;
  refreshText?: string;
  optionsText?: string;
  options?: ReplayRelicItem[];
}

export interface ReplayDamageSources {
  battle?: number;
  skill?: number;
  card?: number;
  landEvent?: number;
  other?: number;
}

export interface ReplayAttackBonusItem {
  relicId?: number;
  name?: string;
  value?: number;
}

export interface ReplayPlayer {
  id: string | number;
  nickname: string;
  heroName: string;
  accountLevel?: number;
  avatar?: string;
  finalStatus?: string;
  finalBossKill?: boolean;
  hpText?: string;
  gold?: number;
  transferGold?: number;
  receivedTransferGold?: number;
  attack?: number;
  defense?: number;
  damage?: number;
  effectiveDamage?: number;
  injured?: number;
  damageTakenSources?: ReplayDamageSources;
  healing?: number;
  kills?: number;
  deaths?: number;
  movePoints?: number;
  usedCards?: number;
  usedSkills?: number;
  selectedRelicCount?: number;
  selectedRelics?: ReplayRelicItem[];
}

export interface ReplayPerformancePoint {
  round: number;
  damage?: number;
  damageDelta?: number;
  effectiveDamage?: number;
  effectiveDamageDelta?: number;
  transfer?: number;
  transferDelta?: number;
  receivedTransfer?: number;
  receivedTransferDelta?: number;
  cards?: number;
  cardsDelta?: number;
  earnedGold?: number;
  earnedGoldDelta?: number;
  currentGold?: number;
  attack?: number;
  baseAttack?: number;
  relicAttackBonus?: number;
  attackBonusItems?: ReplayAttackBonusItem[];
  damageTaken?: number;
  damageTakenDelta?: number;
  damageTakenSources?: ReplayDamageSources;
  damageTakenDeltaSources?: ReplayDamageSources;
  deaths?: number;
  deathsDelta?: number;
  kills?: number;
  killsDelta?: number;
}

export type ReplayDiceKind = 'move' | 'battle_attack' | 'battle_defense' | 'event' | string;

export interface ReplayDiceRoll {
  round?: number;
  kind?: ReplayDiceKind;
  controlled?: boolean;
  values?: number[];
}

export interface ReplayPerformancePlayer {
  playerId: string | number;
  points?: ReplayPerformancePoint[];
  dice?: ReplayDiceRoll[];
}

export interface ReplayMonster {
  id?: string | number;
  heroId?: string | number;
  monsterName?: string;
  image?: string;
  statusKey?: string;
  spawnedByMonsterTile?: boolean;
  spawnedOnMonsterTile?: boolean;
}

export interface ReplayMonsterTileStep {
  round: number;
  playerId: string | number;
  playerName?: string;
  nodeId: string | number;
  monsterIds?: Array<string | number>;
  monsterNames?: string[];
}

export interface ReplayEventOption {
  id: number;
  name: string;
  description?: string;
  image?: string;
  selected?: boolean;
}

export interface ReplayEventSelection {
  skillName?: string;
  selectedId: number;
  selectedName: string;
  options: ReplayEventOption[];
}

export interface ReplayEvent {
  frameIndex: number;
  round: number;
  roundText?: string;
  playerName?: string;
  type: string;
  title?: string;
  description?: string;
  icon?: string;
  eventSelection?: ReplayEventSelection | null;
}

export interface ReplayShopVisit {
  round?: number;
  playerId: string | number;
  playerName: string;
  heroName?: string;
  shopType: string;
  optionsText?: string;
  priceText?: string;
  boughtText?: string;
  purchaseText?: string;
  hasPurchase?: boolean;
  soldOutText?: string;
}

export interface ReplayFrameSummary {
  index: number;
  offsetText: string;
  cmdId: number;
  messageName: string;
  payloadLength: number;
}

export interface ReplayFrameDetail extends ReplayFrameSummary {
  detail: string;
}

export interface ReplayStatItem {
  name: string;
  count: number;
  percent: number;
}

export interface ReplayTimelineRound {
  round: number;
  startFrame: number;
  endFrame: number;
  turnCount: number;
  eventCount: number;
  battleCount: number;
  killCount: number;
  damageTotal: number;
}

export interface ReplayTimelineSpan {
  id: string;
  level: number;
  lane: 'system' | 'player' | 'monster' | string;
  playerId: number | string;
  round: number;
  startFrame: number;
  endFrame: number;
  category: string;
  title: string;
  subtitle?: string;
  timerSeconds?: number | null;
  targetId?: number | string;
  targetHeroId?: number;
  targetAvatar?: string;
  icon?: string;
  iconKey?: string;
}

export interface ReplayTimelineEvent {
  id: number;
  frameIndex: number;
  cmdId: number;
  messageName: string;
  round: number;
  lane: 'system' | 'player' | 'monster' | string;
  playerId: number | string;
  playerName?: string;
  targetId?: number | string;
  targetName?: string;
  targetHeroId?: number;
  targetAvatar?: string;
  category: string;
  isRoutine?: boolean;
  title: string;
  detail: string;
  icon?: string;
  iconKey?: string;
  spanId?: string | null;
  damageDealt?: number;
  effectiveDamageDealt?: number;
  damageTaken?: number;
  healAmount?: number;
  goldDelta?: number;
  transferAmount?: number;
  diceValues?: number[];
  cardId?: number;
  skillId?: number;
  relicId?: number;
  buffId?: number;
  landType?: number;
}

export interface ReplayTimelinePlayerState {
  playerId: number | string;
  hp: number;
  maxHp: number;
  gold: number;
  attack: number;
  baseAttack: number;
  relicAttackBonus: number;
  defense: number;
  nodeId: number;
  landType: number;
  landName?: string;
  handCardCount: number;
  relicCount: number;
  kills: number;
  deaths: number;
  buffIds?: number[];
  buffNames?: string[];
}

export interface ReplayTimelineSnapshot {
  frameIndex: number;
  round: number;
  activePlayerId: number | string;
  aliveMonsters: number;
  players: ReplayTimelinePlayerState[];
}

export interface ReplayTimelinePayload {
  frameCount?: number;
  matchStartUnix?: number;
  matchFinishUnix?: number;
  rounds?: ReplayTimelineRound[];
  spans?: ReplayTimelineSpan[];
  events?: ReplayTimelineEvent[];
  snapshots?: ReplayTimelineSnapshot[];
}

export interface ReplayReportPayload {
  file?: {
    fileName?: string;
    fileSizeText?: string;
  };
  assets?: Record<string, string>;
  match?: {
    frameCount?: number;
    mapImage?: string;
    mapName?: string;
    difficulty?: string | number;
    bossName?: string;
    resultText?: string;
    winnerText?: string;
    awardsText?: string;
    durationText?: string;
    roundCount?: number;
    progressText?: string;
    playerDeaths?: number;
  };
  players?: ReplayPlayer[];
  monsters?: ReplayMonster[];
  monsterSummary?: {
    total: number;
    defeated: number;
    alive: number;
    spawnTile: number;
    tileSpawned: number;
    tileDefeated: number;
    steps: number;
    tileSteps: number;
  };
  monsterTileSteps?: ReplayMonsterTileStep[];
  performance?: ReplayPerformancePlayer[];
  events?: ReplayEvent[];
  relics?: ReplayRelicItem[];
  shops?: ReplayShopVisit[];
  timeline?: ReplayTimelinePayload;
  frames?: ReplayFrameSummary[];
  statistics?: {
    commands?: ReplayStatItem[];
    actions?: ReplayStatItem[];
    relicQualities?: ReplayStatItem[];
  };
}

export interface ReplayDownloadStatePayload {
  replayId?: string;
  state: 'running' | 'done' | 'failed' | 'canceled';
  summary?: string;
  messages?: string[];
  receivedBytes?: number;
  totalBytes?: number | null;
  percent?: number | null;
}

export interface LibraryResultPayload {
  ok?: boolean;
  summary?: string;
  messages?: string[];
  needsConfirmation?: boolean;
  pendingIds?: string[];
}

export interface ReplayDownloadPreset {
  replayId?: string;
  cdn?: ReplayCdnOption;
  autoStart?: boolean;
}

interface ReplaysState {
  library: ReplayLibraryPayload | null;
  report: ReplayReportPayload | null;
  activeTab: ReplayDetailTab;
  techPane: ReplayTechPane;
  selectedFrame: number;
  frameDetail: ReplayFrameDetail | null;
  frameLoading: boolean;
  frameRequestAt: number;
  busyRowToken: string | null;
  downloadDialogOpen: boolean;
  downloadPreset: ReplayDownloadPreset | null;
  downloadNonce: number;
  activeDownloadId: string | null;
  downloadProgress: ReplayDownloadStatePayload | null;
  downloadResultMessages: string[] | null;
  libraryResultModal: LibraryResultPayload | null;
  setLibrary: (library: ReplayLibraryPayload | null) => void;
  setReport: (report: ReplayReportPayload | null) => void;
  closeReport: () => void;
  setActiveTab: (tab: ReplayDetailTab) => void;
  setTechPane: (pane: ReplayTechPane) => void;
  setSelectedFrame: (index: number) => void;
  requestFrame: (index: number) => void;
  setFrameDetail: (detail: ReplayFrameDetail | null) => void;
  setBusyRowToken: (token: string | null) => void;
  openDownloadDialog: (preset?: ReplayDownloadPreset) => void;
  closeDownloadDialog: () => void;
  setActiveDownloadId: (id: string | null) => void;
  handleDownloadState: (payload: ReplayDownloadStatePayload) => void;
  closeDownloadResultMessages: () => void;
  setLibraryResult: (payload: LibraryResultPayload | null) => void;
}

export const useReplaysStore = create<ReplaysState>((set, get) => ({
  library: null,
  report: null,
  activeTab: 'summary',
  techPane: 'stats',
  selectedFrame: -1,
  frameDetail: null,
  frameLoading: false,
  frameRequestAt: 0,
  busyRowToken: null,
  downloadDialogOpen: false,
  downloadPreset: null,
  downloadNonce: 0,
  activeDownloadId: null,
  downloadProgress: null,
  downloadResultMessages: null,
  libraryResultModal: null,
  setLibrary: (library) => set({ library, busyRowToken: null }),
  setReport: (report) =>
    set({
      report,
      selectedFrame: -1,
      frameDetail: null,
      frameLoading: false,
      techPane: 'stats',
    }),
  closeReport: () =>
    set({
      report: null,
      selectedFrame: -1,
      frameDetail: null,
      frameLoading: false,
    }),
  setActiveTab: (activeTab) => set({ activeTab }),
  setTechPane: (techPane) => set({ techPane }),
  setSelectedFrame: (selectedFrame) =>
    set({
      selectedFrame,
      frameDetail: null,
      frameLoading: selectedFrame >= 0,
      frameRequestAt: performance.now(),
    }),
  requestFrame: (index) => {
    const state = get();
    // 只合并短时间内同一在途请求。宿主没有返回结果时，允许再次点击重试。
    if (state.frameLoading && state.selectedFrame === index && performance.now() - state.frameRequestAt < 1000) return;
    state.setSelectedFrame(index);
    post({ type: 'getFrame', index });
  },
  setFrameDetail: (frameDetail) => {
    // 快速切换时旧响应不能覆盖新选择，也不能提前关闭新帧的加载提示。
    if (frameDetail && frameDetail.index !== get().selectedFrame) return;
    set({ frameDetail, frameLoading: false });
  },
  setBusyRowToken: (busyRowToken) => set({ busyRowToken }),
  openDownloadDialog: (preset) =>
    set((s) => ({
      downloadDialogOpen: true,
      downloadPreset: preset ?? null,
      downloadNonce: s.downloadNonce + 1,
      downloadProgress: null,
      activeDownloadId: null,
    })),
  closeDownloadDialog: () =>
    set({
      downloadDialogOpen: false,
      activeDownloadId: null,
      downloadProgress: null,
    }),
  setActiveDownloadId: (activeDownloadId) => set({ activeDownloadId }),
  handleDownloadState: (payload) => {
    const state = get();
    if (!state.downloadDialogOpen) return;
    if (state.activeDownloadId && payload.replayId && payload.replayId !== state.activeDownloadId) {
      return;
    }
    if (payload.state === 'running') {
      set({ downloadProgress: payload });
      return;
    }
    if (payload.state === 'done') {
      const messages = (payload.messages ?? []).filter(Boolean);
      set({
        downloadDialogOpen: false,
        activeDownloadId: null,
        downloadProgress: null,
        downloadResultMessages: messages.length > 1 ? messages : null,
      });
      return;
    }
    set({
      activeDownloadId: null,
      downloadProgress: payload,
    });
  },
  closeDownloadResultMessages: () => set({ downloadResultMessages: null }),
  setLibraryResult: (libraryResultModal) => set({ libraryResultModal }),
}));
