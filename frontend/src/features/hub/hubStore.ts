import { create } from 'zustand';

export type HubTabId = 'lobby' | 'room' | 'profile' | 'settlement';
export type HubProfileSubTabId = 'overview' | 'chars' | 'matches' | 'friends' | 'lookup';
export type HubAuthMode = 'login' | 'register' | 'twofactor';

export interface HubPrivacySettings {
  showLinkedAccounts: boolean;
  showProfileMeta: boolean;
  showCreditAndPraise: boolean;
  showSummaryStats: boolean;
  showAchievements: boolean;
  showWinMaps: boolean;
  showCharacters: boolean;
  showRecentMatches: boolean;
  showMatchDetails: boolean;
  showLobbyPresence: boolean;
}

export interface HubServerConfig {
  protocol: number;
  passwordAuthEnabled: boolean;
  microsoftAuthEnabled: boolean;
  microsoftClientId?: string;
  googleAuthEnabled: boolean;
  githubAuthEnabled: boolean;
  regions: string[];
  pollWaitSeconds?: number;
  maxRoomCapacity?: number;
  serverTime?: number;
}

export interface HubAuthState {
  signedIn: boolean;
  hasStoredToken?: boolean;
  signingIn: boolean;
  restoring?: boolean;
  userId?: string;
  displayName?: string;
  expiresAt?: number;
  error?: string;
}

export interface HubDecoratedSnapshot {
  nick: string;
  headIcon: number;
  headImage: string;
  level: number;
  exp: number;
  expNeed: number;
  winCount: number;
  fightCount: number;
  roleCardCount: number;
  useHero: number;
  useHeroName: string;
  useHeroImage: string;
  adornCount: number;
  skinCount: number;
  creditScore: number;
  praiseNum: number;
  createdAtGame: number;
  lastLoginAtGame: number;
  gameShowData: boolean;
  gameShowFight: boolean;
  capturedAt: number;
  achievements: Array<{ id: number; name: string }>;
  characters: Array<{
    id: number;
    name: string;
    fightCount: number | null;
    level: number;
    breakthrough: boolean;
    image: string;
  }>;
  winMaps: Array<{ mapId: number; name: string; wins: number; image: string }>;
  recentMatches: Array<{
    index: number;
    rank: number;
    heroId: number;
    character: string;
    heroImage: string;
    mapType: number;
    mapName: string;
    mapImage: string;
    replayId: string;
    version: string;
    playedAt: number;
    canDownload: boolean;
    players?: Array<{
      playerId: string;
      name: string;
      level: number;
      gold: number;
      heroId: number;
      character: string;
      heroImage: string;
      image: string;
      isSelf: boolean;
      slot: number;
      rank: number;
      gaveUp: boolean;
      playerLevel: number;
    }>;
  }>;
}

export interface HubDecoratedBinding {
  region: string;
  uid: string;
  nick: string;
  headIcon: number;
  headImage: string;
  level: number;
  isPrimary: boolean;
  updatedAt: number;
  snapshot: HubDecoratedSnapshot | null;
}

export interface HubDecoratedProfile {
  userId: string;
  username?: string;
  displayName: string;
  avatarUrl: string;
  primaryRegion: string;
  primaryUid: string;
  isSelf: boolean;
  profileHidden: boolean;
  hasPassword: boolean;
  twoFactorEnabled: boolean;
  privacy: HubPrivacySettings | null;
  bindings: HubDecoratedBinding[];
  createdAt: number;
  lastSeenAt: number;
}

export interface HubRoomSummary {
  roomId: string;
  region: string;
  title: string;
  note: string;
  hasPassword: boolean;
  capacity: number;
  memberCount: number;
  onlineCount: number;
  status: string;
  hostUserId: string;
  hostDisplayName: string;
  hostAvatarUrl: string;
  hostActiveUid: string;
  members: Array<{
    userId: string;
    displayName: string;
    avatarUrl: string;
    activeUid: string;
    activeLevel: number;
    isHost: boolean;
  }>;
  createdAt: number;
  lastActivityAt: number;
}

export interface HubRoomMember {
  userId: string;
  displayName: string;
  avatarUrl: string;
  activeUid: string;
  activeNick: string;
  activeHeadIcon: number;
  activeLevel: number;
  isHost: boolean;
  online: boolean;
  self: boolean;
  gameState: string;
  joinError: string;
  joinedAt: number;
  lastSeenAt: number;
}

export interface HubRoomDetail {
  roomId: string;
  region: string;
  title: string;
  note: string;
  hasPassword: boolean;
  capacity: number;
  onlineCount: number;
  status: string;
  hostUserId: string;
  epoch: number;
  cursor: number;
  createdAt: number;
  lastActivityAt: number;
  gameRoom?: {
    gameRoomId: number;
    gamePwd: string;
    roomServerId: number;
    mapId: number;
    mapType: number;
    publishedAt: number;
  } | null;
  latestMatch?: Record<string, unknown> | null;
  serverTime?: number;
  members: HubRoomMember[];
}

export interface HubRoomEvent {
  seq: number;
  id: string;
  kind: string;
  userId?: string | null;
  displayName: string;
  text: string;
  clientMsgId?: string | null;
  at: number;
}

export interface HubBridgeStatus {
  running: boolean;
  port: number;
  gameFound: boolean;
  gameDirectory: string;
  modInstalled: boolean;
  modEnabled: boolean;
  sessions: Array<{
    sessionId: string;
    isLoggedIn: boolean;
    uid: string;
    region: string;
    scene: string;
    gameRoomId: number;
    gamePwd: string;
    roomServerId: number;
    mapId: number;
    mapType: number;
    isMaster: boolean;
    roomState: string;
    playerCount: number;
  }>;
}

export interface HubSecurityStatus {
  username: string;
  hasPassword: boolean;
  twoFactorEnabled: boolean;
  recoveryCodesLeft: number;
  sessionAuthMethod: string;
  canResetPasswordWithoutCurrent: boolean;
  activeSessionsCount: number;
  linkedProviders: Array<{ provider: string; displayName: string }>;
}

export interface HubSettlementStage1 {
  hubRoomId: string;
  region: string;
  replayId: string;
  gameRoomId: number;
  winnerId: string;
  finishTime: number;
  mapId: number;
  mapName: string;
  mapImage: string;
  mapType: number;
  round: number;
  gameVersion: string;
  canPollReplay: boolean;
  stage2Status: string;
  stage2Message: string;
  players: Array<{
    playerId: string;
    name: string;
    slot: number;
    rank: number;
    heroId: number;
    heroName: string;
    heroImage: string;
    level: number;
    gold: number;
    hp: number;
    maxHp: number;
    isBot: boolean;
    playerLevel: number;
    killCount: number;
    totalDamage: number;
    totalInjured: number;
    totalDie: number;
    treatmentScore: number;
    movePoint: number;
    totalGold: number;
    pveTransferGold: number;
  }>;
}

export interface HubSettlementStage2Report {
  replayId: string;
  filePath: string;
  gameVersion: string;
  mapId: number;
  mapName: string;
  mapImage: string;
  mapType: number;
  roundCount: number;
  turnCount: number;
  durationText: string;
  resultText: string;
  winnerText: string;
  bossName: string;
  awardsText: string;
  players: Array<{
    playerId: string;
    nickname: string;
    slot: number;
    accountLevel: number;
    heroId: number;
    heroName: string;
    heroImage: string;
    finalStatus: string;
    hp: number;
    maxHp: number;
    gold: number;
    attack: number;
    defense: number;
    damage: number;
    injured: number;
    kills: number;
    healing: number;
    movePoints: number;
    usedCards: number;
    usedSkills: number;
    transferGold: number;
    boughtRelics: number;
    finalBossKill: boolean;
    selectedRelicCount: number;
    selectedRelicsText: string;
    diceCount: number;
    avgDice: number;
    selectedRelics: Array<{ relicId: number; name: string; qualityName: string; icon: string }>;
  }>;
  commandStats: Array<{ name: string; count: number; ratioText: string }>;
  actionStats: Array<{ name: string; count: number; ratioText: string }>;
}

interface HubStoreState {
  initialized: boolean;
  initRequested: boolean;
  tab: HubTabId;
  profileSubTab: HubProfileSubTabId;

  serverUrl: string;
  region: string;
  autoJoinEnabled: boolean;
  serverConfig: HubServerConfig | null;
  auth: HubAuthState;
  me: HubDecoratedProfile | null;
  viewedProfile: HubDecoratedProfile | null;
  selectedBindingKey: string;
  localAccounts: Array<{ uid: string; region: string }>;
  bridge: HubBridgeStatus | null;

  roomsLoading: boolean;
  rooms: HubRoomSummary[];
  roomsError: string | null;
  filterQuery: string;
  filterStatus: string;

  activeRoom: HubRoomDetail | null;
  roomEvents: HubRoomEvent[];
  seenEventIds: Record<string, boolean>;

  liveState: { uid: string; loading: boolean; gameRunning?: boolean } | null;
  liveFriends: Array<Record<string, unknown>>;
  liveCapturedAt: number;

  settlementStage1: HubSettlementStage1 | null;
  settlementStage2Status: { status: string; message: string; region?: string; replayId?: string } | null;
  settlementStage2Report: HubSettlementStage2Report | null;

  // Dialogs
  createRoomOpen: boolean;
  joinPrompt: { open: boolean; roomId: string; title: string; error?: string } | null;
  authDialog: {
    open: boolean;
    mode: HubAuthMode;
    twoFactorTicket: string;
    twoFactorUsername: string;
    error: string;
    busy: boolean;
  };
  oauthOverlay: { active: boolean; title: string; description: string; cancelText: string } | null;
  securityDialog: {
    open: boolean;
    loading: boolean;
    status: HubSecurityStatus | null;
    error: string;
    totpSetup: {
      sharedKey: string;
      formattedKey: string;
      otpAuthUri: string;
      qrSvg: string;
    } | null;
    recoveryCodes: string[] | null;
  };
  privacyOpen: boolean;
  serverDialogOpen: boolean;
  disbandOpen: boolean;
  inspectDialog: {
    open: boolean;
    loading: boolean;
    userId: string;
    displayName: string;
    avatarUrl: string;
    activeUid: string;
    profile: HubDecoratedProfile | null;
    error: string;
  } | null;

  setTab: (tab: HubTabId) => void;
  setProfileSubTab: (sub: HubProfileSubTabId) => void;
  setFilterQuery: (q: string) => void;
  setFilterStatus: (s: string) => void;
  setRoomsLoading: (loading: boolean) => void;
  setSelectedBindingKey: (key: string) => void;
  clearViewedProfile: () => void;

  openCreateRoom: () => void;
  closeCreateRoom: () => void;
  openJoinPrompt: (roomId: string, title: string) => void;
  closeJoinPrompt: () => void;
  openAuthDialog: (mode?: 'login' | 'register') => void;
  setAuthDialogMode: (mode: HubAuthMode) => void;
  setAuthDialogBusy: (busy: boolean, error?: string) => void;
  closeAuthDialog: () => void;
  openSecurityDialog: () => void;
  closeSecurityDialog: () => void;
  openPrivacyDialog: () => void;
  closePrivacyDialog: () => void;
  openServerDialog: () => void;
  closeServerDialog: () => void;
  openDisbandDialog: () => void;
  closeDisbandDialog: () => void;
  startInspectProfile: (info: { userId: string; displayName: string; avatarUrl?: string; activeUid?: string }) => void;
  closeInspectDialog: () => void;

  markInitRequested: () => void;
  handleHostMessage: (type: string, payload: Record<string, unknown>) => { autoOpenRoom?: boolean } | void;
}

export const useHubStore = create<HubStoreState>((set) => ({
  initialized: false,
  initRequested: false,
  tab: 'lobby',
  profileSubTab: 'overview',

  serverUrl: 'https://hub.hiynet.com',
  region: 'cn',
  autoJoinEnabled: true,
  serverConfig: null,
  auth: { signedIn: false, signingIn: false, restoring: false },
  me: null,
  viewedProfile: null,
  selectedBindingKey: '',
  localAccounts: [],
  bridge: null,

  roomsLoading: false,
  rooms: [],
  roomsError: null,
  filterQuery: '',
  filterStatus: '',

  activeRoom: null,
  roomEvents: [],
  seenEventIds: {},

  liveState: null,
  liveFriends: [],
  liveCapturedAt: 0,

  settlementStage1: null,
  settlementStage2Status: null,
  settlementStage2Report: null,

  createRoomOpen: false,
  joinPrompt: null,
  authDialog: {
    open: false,
    mode: 'login',
    twoFactorTicket: '',
    twoFactorUsername: '',
    error: '',
    busy: false,
  },
  oauthOverlay: null,
  securityDialog: {
    open: false,
    loading: false,
    status: null,
    error: '',
    totpSetup: null,
    recoveryCodes: null,
  },
  privacyOpen: false,
  serverDialogOpen: false,
  disbandOpen: false,
  inspectDialog: null,

  setTab: (tab) => set({ tab }),
  setProfileSubTab: (profileSubTab) => set({ profileSubTab }),
  setFilterQuery: (filterQuery) => set({ filterQuery }),
  setFilterStatus: (filterStatus) => set({ filterStatus }),
  setRoomsLoading: (roomsLoading) => set({ roomsLoading }),
  setSelectedBindingKey: (selectedBindingKey) => set({ selectedBindingKey }),
  clearViewedProfile: () => set({ viewedProfile: null, selectedBindingKey: '' }),

  openCreateRoom: () => set({ createRoomOpen: true }),
  closeCreateRoom: () => set({ createRoomOpen: false }),
  openJoinPrompt: (roomId, title) => set({ joinPrompt: { open: true, roomId, title } }),
  closeJoinPrompt: () => set({ joinPrompt: null }),
  openAuthDialog: (mode = 'login') =>
    set((s) => ({
      authDialog: { ...s.authDialog, open: true, mode, error: '', busy: false },
    })),
  setAuthDialogMode: (mode) =>
    set((s) => ({ authDialog: { ...s.authDialog, mode, error: '' } })),
  setAuthDialogBusy: (busy, error = '') =>
    set((s) => ({ authDialog: { ...s.authDialog, busy, error } })),
  closeAuthDialog: () =>
    set((s) => ({ authDialog: { ...s.authDialog, open: false, busy: false, error: '' } })),
  openSecurityDialog: () =>
    set({
      securityDialog: {
        open: true,
        loading: true,
        status: null,
        error: '',
        totpSetup: null,
        recoveryCodes: null,
      },
    }),
  closeSecurityDialog: () =>
    set((s) => ({ securityDialog: { ...s.securityDialog, open: false } })),
  openPrivacyDialog: () => set({ privacyOpen: true }),
  closePrivacyDialog: () => set({ privacyOpen: false }),
  openServerDialog: () => set({ serverDialogOpen: true }),
  closeServerDialog: () => set({ serverDialogOpen: false }),
  openDisbandDialog: () => set({ disbandOpen: true }),
  closeDisbandDialog: () => set({ disbandOpen: false }),
  startInspectProfile: (info) =>
    set({
      inspectDialog: {
        open: true,
        loading: true,
        userId: info.userId,
        displayName: info.displayName,
        avatarUrl: info.avatarUrl || '',
        activeUid: info.activeUid || '',
        profile: null,
        error: '',
      },
    }),
  closeInspectDialog: () => set({ inspectDialog: null }),

  markInitRequested: () => set({ initRequested: true }),

  handleHostMessage: (type, payload) => {
    switch (type) {
      case 'hubInitState':
        set((s) => ({
          initialized: true,
          serverUrl: String(payload.serverUrl ?? s.serverUrl),
          region: String(payload.activeRegion ?? s.region),
          autoJoinEnabled:
            payload.autoJoinEnabled !== undefined ? Boolean(payload.autoJoinEnabled) : s.autoJoinEnabled,
          serverConfig: (payload.serverConfig as HubServerConfig | undefined) ?? s.serverConfig,
          auth: (payload.auth as HubAuthState | undefined) ?? s.auth,
          me: (payload.me as HubDecoratedProfile | null | undefined) ?? null,
          localAccounts: (payload.localAccounts as Array<{ uid: string; region: string }> | undefined) ?? s.localAccounts,
          bridge: (payload.bridge as HubBridgeStatus | undefined) ?? s.bridge,
        }));
        break;

      case 'hubAuthState':
        set({ auth: payload as unknown as HubAuthState });
        break;

      case 'hubAuthSuccess':
        set((s) => ({
          authDialog: { ...s.authDialog, open: false, busy: false, error: '' },
          oauthOverlay: null,
        }));
        break;

      case 'hubAuthDialogError':
        set((s) => ({
          authDialog: {
            ...s.authDialog,
            busy: false,
            error: String(payload.message ?? payload.error ?? '验证失败'),
          },
        }));
        break;

      case 'hubTwoFactorRequired':
        set((s) => ({
          authDialog: {
            ...s.authDialog,
            open: true,
            mode: 'twofactor',
            twoFactorTicket: String(payload.twoFactorTicket ?? ''),
            twoFactorUsername: String(payload.username ?? ''),
            error: '',
            busy: false,
          },
        }));
        break;

      case 'hubOAuthOverlay':
        set({
          oauthOverlay: payload.active
            ? {
                active: true,
                title: String(payload.title ?? '正在登录…'),
                description: String(payload.description ?? ''),
                cancelText: String(payload.cancelText ?? '取消'),
              }
            : null,
        });
        break;

      case 'hubSecurityState':
        set((s) => ({
          securityDialog: {
            ...s.securityDialog,
            loading: false,
            status: payload as unknown as HubSecurityStatus,
            error: '',
          },
        }));
        break;

      case 'hubSecurityError':
        set((s) => ({
          securityDialog: {
            ...s.securityDialog,
            loading: false,
            error: String(payload.message ?? payload.error ?? '操作失败'),
          },
        }));
        break;

      case 'hubTotpSetupState':
        set((s) => ({
          securityDialog: {
            ...s.securityDialog,
            totpSetup: payload as unknown as HubStoreState['securityDialog']['totpSetup'],
          },
        }));
        break;

      case 'hubTotpEnabled':
      case 'hubTotpRecoveryCodes':
        set((s) => ({
          securityDialog: {
            ...s.securityDialog,
            recoveryCodes: (payload.recoveryCodes as string[] | undefined) ?? [],
            totpSetup: null,
          },
        }));
        break;

      case 'hubMe':
        set((s) => ({
          me: (payload.me as HubDecoratedProfile | undefined) ?? s.me,
          localAccounts: (payload.localAccounts as Array<{ uid: string; region: string }> | undefined) ?? s.localAccounts,
        }));
        break;

      case 'hubViewedProfile':
        set({
          viewedProfile: payload as unknown as HubDecoratedProfile,
          selectedBindingKey: '',
          tab: 'profile',
          profileSubTab: 'overview',
        });
        break;

      case 'hubInspectProfileResult':
        set((s) => {
          if (!s.inspectDialog || (payload.userId && s.inspectDialog.userId !== payload.userId)) {
            return s;
          }
          return {
            inspectDialog: {
              ...s.inspectDialog,
              loading: false,
              profile: payload.ok ? (payload.profile as HubDecoratedProfile) : null,
              error: payload.ok ? '' : String(payload.error ?? '加载失败'),
            },
          };
        });
        break;

      case 'hubAccountLiveState':
        set({
          liveState: {
            uid: String(payload.uid ?? ''),
            loading: Boolean(payload.loading),
            gameRunning: Boolean(payload.gameRunning),
          },
        });
        break;

      case 'hubAccountLiveData':
        set({
          liveState: { uid: String(payload.uid ?? ''), loading: false },
          liveFriends: (payload.friends as Array<Record<string, unknown>> | undefined) ?? [],
          liveCapturedAt: Number(payload.capturedAt ?? 0),
        });
        break;

      case 'hubBridgeSessions':
        set({ bridge: payload as unknown as HubBridgeStatus });
        break;

      case 'hubAutoJoinChanged':
        set({ autoJoinEnabled: Boolean(payload.enabled) });
        break;

      case 'hubRoomsList':
        set((s) => ({
          region: String(payload.region ?? s.region),
          roomsLoading: false,
          rooms: (payload.rooms as HubRoomSummary[] | undefined) ?? [],
          roomsError: payload.error ? String(payload.error) : null,
        }));
        break;

      case 'hubRoomState': {
        const room = payload as unknown as HubRoomDetail;
        let isFirstEnter = false;
        set((s) => {
          isFirstEnter = !s.activeRoom || s.activeRoom.roomId !== room.roomId;
          return {
            activeRoom: room,
            tab: isFirstEnter ? 'room' : s.tab,
          };
        });
        break;
      }

      case 'hubRoomReset':
        set({ roomEvents: [], seenEventIds: {} });
        break;

      case 'hubRoomEvents': {
        const events = (payload.events as HubRoomEvent[] | undefined) ?? [];
        set((s) => {
          if (events.length === 0) return s;
          const nextSeen = { ...s.seenEventIds };
          const appended: HubRoomEvent[] = [];
          for (const ev of events) {
            const key = ev.id || `${ev.seq}_${ev.at}_${ev.kind}`;
            if (!nextSeen[key]) {
              nextSeen[key] = true;
              appended.push(ev);
            }
          }
          if (appended.length === 0) return s;
          return {
            roomEvents: [...s.roomEvents, ...appended].slice(-200),
            seenEventIds: nextSeen,
          };
        });
        break;
      }

      case 'hubRoomLeft':
        set((s) => ({
          activeRoom: null,
          roomEvents: [],
          seenEventIds: {},
          tab: s.tab === 'room' ? 'lobby' : s.tab,
        }));
        break;

      case 'hubSettlementStage1': {
        const stage1 = payload as unknown as HubSettlementStage1;
        set({
          settlementStage1: stage1,
          settlementStage2Status: stage1.stage2Status
            ? {
                status: stage1.stage2Status,
                message: stage1.stage2Message || '',
                region: stage1.region,
                replayId: stage1.replayId,
              }
            : null,
          settlementStage2Report: null,
          tab: 'settlement',
        });
        break;
      }

      case 'hubSettlementStage2Status':
        set({
          settlementStage2Status: payload as unknown as HubStoreState['settlementStage2Status'],
        });
        break;

      case 'hubSettlementStage2':
        set({
          settlementStage2Status: {
            status: 'ready',
            message: String(payload.message ?? '完整回放战报已就绪'),
            region: String(payload.region ?? ''),
            replayId: String(payload.replayId ?? ''),
          },
          settlementStage2Report: (payload.report as HubSettlementStage2Report | undefined) ?? null,
          tab: 'settlement',
        });
        break;

      case 'hubError':
        set((s) => ({
          roomsLoading: false,
          authDialog: { ...s.authDialog, busy: false },
          joinPrompt: s.joinPrompt
            ? { ...s.joinPrompt, error: String(payload.message ?? payload.error ?? '操作失败') }
            : null,
        }));
        break;

      default:
        break;
    }
  },
}));
