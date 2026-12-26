import { create } from 'zustand';
import { forgeLogger } from './forgeLogger';
import type {
  ForgeAccountIdentity,
  ForgeAccountProfile,
  ForgeActionResultPayload,
  ForgeAnnouncementItem,
  ForgeAuthorCommentItem,
  ForgeAuthorModDetail,
  ForgeAuthorModSummary,
  ForgeAuthorOverviewStats,
  ForgeAuthorRankingItem,
  ForgeAuthorResourceDetail,
  ForgeAuthorResourceSummary,
  ForgeAuthorStorageQuota,
  ForgeAuthorToken,
  ForgeAuthorWorkStats,
  ForgeConsoleTab,
  ForgeCpStagedPackage,
  ForgeCreatedAuthorToken,
  ForgeDeviceAuthStatePayload,
  ForgeModRankingItem,
  ForgeModSubmissionDraft,
  ForgeNotificationListData,
  ForgeRankingPage,
  ForgeResourceRankingItem,
  ForgeResourceSubmissionDraft,
  ForgeResourceTypeOption,
  ForgeResourceUploadProgress,
  ForgeSubmitTab,
  ForgeWebhookDelivery,
  ForgeWebhookListData,
  ForgeWorkshopSection,
  ForgeAuthTokenInfo,
  ForgeAuthUser,
  ForgeAuthStatePayload,
} from './forgeTypes';

export interface ForgeState {
  // Navigation inside WorkshopPage
  section: ForgeWorkshopSection;
  submitTab: ForgeSubmitTab;
  consoleTab: ForgeConsoleTab;

  // Auth & Device Flow
  authInitialized: boolean;
  authenticated: boolean;
  verifying: boolean;
  authBaseUrl: string;
  authError: string;
  user: ForgeAuthUser | null;
  tokenInfo: ForgeAuthTokenInfo | null;
  authDialogOpen: boolean;
  deviceAuth: ForgeDeviceAuthStatePayload;

  // Notifications
  unreadCount: number;
  notificationsLoading: boolean;
  notifications: ForgeNotificationListData | null;

  // Rankings & Announcements
  rankingsLoading: boolean;
  modRankings: ForgeRankingPage<ForgeModRankingItem> | null;
  resourceRankings: ForgeRankingPage<ForgeResourceRankingItem> | null;
  authorRankings: ForgeRankingPage<ForgeAuthorRankingItem> | null;
  announcementsLoading: boolean;
  announcementsLoaded: boolean;
  announcements: ForgeAnnouncementItem[];

  // Submissions Workbench
  modSubmitConfig: Record<string, unknown> | null;
  modDraft: ForgeModSubmissionDraft | null;
  modSubmitBusy: boolean;
  resSubmitConfig: {
    resourceTypes?: ForgeResourceTypeOption[];
    maxPackageBytes?: number;
    chunkBytes?: number;
    [key: string]: unknown;
  } | null;
  resDraft: ForgeResourceSubmissionDraft | null;
  resUploadProgress: ForgeResourceUploadProgress | null;
  resSubmitBusy: boolean;
  stagedCpPackage: ForgeCpStagedPackage | null;
  submitPrefillTarget: { kind: 'mod' | 'resource'; id: string; resourceType?: string } | null;

  // My Submissions list
  submissionsLoading: boolean;
  modSubmissions: ForgeModSubmissionDraft[];
  resourceSubmissions: ForgeResourceSubmissionDraft[];

  // Author Console
  consoleLoading: boolean;
  consoleDays: number;
  authorMods: ForgeAuthorModSummary[];
  authorResources: ForgeAuthorResourceSummary[];
  overviewStats: ForgeAuthorOverviewStats | null;
  storageQuota: ForgeAuthorStorageQuota | null;
  editingMod: ForgeAuthorModDetail | null;
  editingResource: ForgeAuthorResourceDetail | null;
  editingWorkLoading: boolean;
  workStats: ForgeAuthorWorkStats | null;
  workComments: { kind: 'mod' | 'resource'; id: string; items: ForgeAuthorCommentItem[] } | null;

  // Developer: Webhooks & PATs
  webhooksLoading: boolean;
  webhooksData: ForgeWebhookListData | null;
  webhookDeliveriesById: Record<string, ForgeWebhookDelivery[]>;
  lastRevealedWebhookSecret: { endpointName: string; secret: string } | null;
  lastWebhookTestResult: {
    endpointId: string;
    success: boolean;
    statusCode?: number | null;
    durationMs: number;
    error?: string;
    responseSnippet?: string;
  } | null;

  tokensLoading: boolean;
  tokens: ForgeAuthorToken[];
  lastCreatedToken: ForgeCreatedAuthorToken | null;

  // Account Profile
  profileLoading: boolean;
  accountProfile: ForgeAccountProfile | null;
  accountIdentities: ForgeAccountIdentity[];

  // Last action feedback
  lastActionError: string;
  lastActionResult: ForgeActionResultPayload | null;

  // Local virtual-host media cache (synced via mediaCache payloads & workshopMediaCached events)
  cachedModCovers: Record<string, string>;
  cachedResourceCovers: Record<string, string>;
  cachedAvatars: Record<string, string>;
  cachedResourcePreviews: Record<string, Record<string, string>>;

  // Actions
  setSection: (section: ForgeWorkshopSection) => void;
  setSubmitTab: (tab: ForgeSubmitTab) => void;
  setConsoleTab: (tab: ForgeConsoleTab) => void;
  openAuthDialog: () => void;
  closeAuthDialog: () => void;
  resetDeviceAuth: () => void;
  clearModDraft: () => void;
  clearResDraft: () => void;
  clearStagedCpPackage: () => void;
  setSubmitPrefillTarget: (target: { kind: 'mod' | 'resource'; id: string; resourceType?: string } | null) => void;
  setModSubmitBusy: (busy: boolean) => void;
  setResSubmitBusy: (busy: boolean) => void;
  setRankingsLoading: (loading: boolean) => void;
  setAnnouncementsLoading: (loading: boolean) => void;
  setConsoleLoading: (loading: boolean) => void;
  setConsoleDays: (days: number) => void;
  setEditingWorkLoading: (loading: boolean) => void;
  clearEditingWork: () => void;
  setSubmissionsLoading: (loading: boolean) => void;
  setWebhooksLoading: (loading: boolean) => void;
  setTokensLoading: (loading: boolean) => void;
  setNotificationsLoading: (loading: boolean) => void;
  setProfileLoading: (loading: boolean) => void;
  dismissCreatedToken: () => void;
  dismissWebhookSecret: () => void;
  clearLastActionError: () => void;

  // Host receivers
  receiveAuthState: (payload: ForgeAuthStatePayload) => void;
  receiveDeviceAuthState: (payload: ForgeDeviceAuthStatePayload) => void;
  receiveUnreadCount: (payload: { unreadCount?: number }) => void;
  receiveNotificationsList: (payload: { data?: ForgeNotificationListData }) => void;
  receiveRankings: (payload: { kind: string; data?: unknown; mediaCache?: Record<string, unknown> }) => void;
  receiveAnnouncements: (payload: { data?: { items?: ForgeAnnouncementItem[] } }) => void;
  applyMediaCached: (payload: Record<string, unknown>) => void;
  receiveModSubmitConfig: (payload: { data?: Record<string, unknown> }) => void;
  receiveModSubmitDraft: (payload: { data?: ForgeModSubmissionDraft }) => void;
  receiveResSubmitConfig: (payload: { data?: Record<string, unknown> }) => void;
  receiveResUploadProgress: (payload: ForgeResourceUploadProgress) => void;
  receiveResSubmitDraft: (payload: { data?: ForgeResourceSubmissionDraft }) => void;
  receiveSubmissionsList: (payload: {
    mods?: { items?: ForgeModSubmissionDraft[] };
    resources?: { items?: ForgeResourceSubmissionDraft[] };
  }) => void;
  receiveSubmissionDetail: (payload: { kind: string; data?: unknown }) => void;
  receiveCpStagedForSubmit: (payload: ForgeCpStagedPackage) => void;
  receiveConsoleOverview: (payload: {
    mods?: { items?: ForgeAuthorModSummary[] };
    resources?: { items?: ForgeAuthorResourceSummary[] };
    stats?: ForgeAuthorOverviewStats;
    storage?: ForgeAuthorStorageQuota;
    modSubmissions?: { items?: ForgeModSubmissionDraft[] };
    resourceSubmissions?: { items?: ForgeResourceSubmissionDraft[] };
    mediaCache?: Record<string, unknown>;
  }) => void;
  receiveConsoleOverviewStats: (payload: { days?: number; data?: ForgeAuthorOverviewStats }) => void;
  receiveConsoleModDetail: (payload: { data?: ForgeAuthorModDetail; mediaCache?: Record<string, unknown> }) => void;
  receiveConsoleResDetail: (payload: { data?: ForgeAuthorResourceDetail; mediaCache?: Record<string, unknown> }) => void;
  receiveConsoleWorkStats: (payload: { kind: 'mod' | 'resource'; id: string; days: number; data?: unknown }) => void;
  receiveConsoleWorkComments: (payload: { kind: 'mod' | 'resource'; id: string; data?: { items?: ForgeAuthorCommentItem[] } }) => void;
  receiveWebhooksList: (payload: { data?: ForgeWebhookListData }) => void;
  receiveWebhookDeliveries: (payload: { id: string; data?: ForgeWebhookDelivery[] }) => void;
  receiveTokensList: (payload: { items?: ForgeAuthorToken[] }) => void;
  receiveAccountProfile: (payload: {
    profile?: ForgeAccountProfile;
    identities?: ForgeAccountIdentity[];
    cachedAvatarUrl?: string;
    mediaCache?: Record<string, unknown>;
  }) => void;
  receiveActionResult: (payload: ForgeActionResultPayload) => void;
}

function mergeMediaCacheState(
  state: Pick<
    ForgeState,
    'cachedModCovers' | 'cachedResourceCovers' | 'cachedAvatars' | 'cachedResourcePreviews'
  >,
  raw?: Record<string, unknown> | null,
): Partial<
  Pick<
    ForgeState,
    'cachedModCovers' | 'cachedResourceCovers' | 'cachedAvatars' | 'cachedResourcePreviews'
  >
> {
  if (!raw || typeof raw !== 'object') return {};
  const modCovers = raw.modCovers as Record<string, string> | undefined;
  const resourceCovers = raw.resourceCovers as Record<string, string> | undefined;
  const avatars = raw.avatars as Record<string, string> | undefined;
  const resourcePreviews = raw.resourcePreviews as Record<string, Record<string, string>> | undefined;

  const patch: Partial<
    Pick<
      ForgeState,
      'cachedModCovers' | 'cachedResourceCovers' | 'cachedAvatars' | 'cachedResourcePreviews'
    >
  > = {};

  if (modCovers && Object.keys(modCovers).length > 0) {
    patch.cachedModCovers = { ...state.cachedModCovers, ...modCovers };
  }
  if (resourceCovers && Object.keys(resourceCovers).length > 0) {
    patch.cachedResourceCovers = { ...state.cachedResourceCovers, ...resourceCovers };
  }
  if (avatars && Object.keys(avatars).length > 0) {
    patch.cachedAvatars = { ...state.cachedAvatars, ...avatars };
  }
  if (resourcePreviews && Object.keys(resourcePreviews).length > 0) {
    const merged: Record<string, Record<string, string>> = { ...state.cachedResourcePreviews };
    for (const [resId, map] of Object.entries(resourcePreviews)) {
      if (map && typeof map === 'object') {
        merged[resId] = { ...(merged[resId] ?? {}), ...map };
      }
    }
    patch.cachedResourcePreviews = merged;
  }
  return patch;
}

export const useForgeStore = create<ForgeState>((set) => ({
  section: 'browse',
  submitTab: 'mod',
  consoleTab: 'overview',

  authInitialized: false,
  authenticated: false,
  verifying: false,
  authBaseUrl: '',
  authError: '',
  user: null,
  tokenInfo: null,
  authDialogOpen: false,
  deviceAuth: { phase: 'idle' },

  unreadCount: 0,
  notificationsLoading: false,
  notifications: null,

  rankingsLoading: false,
  modRankings: null,
  resourceRankings: null,
  authorRankings: null,
  announcementsLoading: false,
  announcementsLoaded: false,
  announcements: [],

  modSubmitConfig: null,
  modDraft: null,
  modSubmitBusy: false,
  resSubmitConfig: null,
  resDraft: null,
  resUploadProgress: null,
  resSubmitBusy: false,
  stagedCpPackage: null,
  submitPrefillTarget: null,

  submissionsLoading: false,
  modSubmissions: [],
  resourceSubmissions: [],

  consoleLoading: false,
  consoleDays: 30,
  authorMods: [],
  authorResources: [],
  overviewStats: null,
  storageQuota: null,
  editingMod: null,
  editingResource: null,
  editingWorkLoading: false,
  workStats: null,
  workComments: null,

  webhooksLoading: false,
  webhooksData: null,
  webhookDeliveriesById: {},
  lastRevealedWebhookSecret: null,
  lastWebhookTestResult: null,

  tokensLoading: false,
  tokens: [],
  lastCreatedToken: null,

  profileLoading: false,
  accountProfile: null,
  accountIdentities: [],

  lastActionError: '',
  lastActionResult: null,

  cachedModCovers: {},
  cachedResourceCovers: {},
  cachedAvatars: {},
  cachedResourcePreviews: {},

  setSection: (section) => {
    forgeLogger.debug('section.change', { section });
    set({ section, lastActionError: '' });
  },
  setSubmitTab: (submitTab) => set({ submitTab, lastActionError: '' }),
  setConsoleTab: (consoleTab) => set({ consoleTab, lastActionError: '' }),
  openAuthDialog: () => {
    forgeLogger.info('auth.dialog.open');
    set({ authDialogOpen: true, lastActionError: '', deviceAuth: { phase: 'idle' } });
  },
  closeAuthDialog: () => set({ authDialogOpen: false }),
  resetDeviceAuth: () => set({ deviceAuth: { phase: 'idle' } }),
  clearModDraft: () => set({ modDraft: null, modSubmitBusy: false }),
  clearResDraft: () => set({ resDraft: null, resSubmitBusy: false, resUploadProgress: null }),
  clearStagedCpPackage: () => set({ stagedCpPackage: null }),
  setSubmitPrefillTarget: (submitPrefillTarget) => set({ submitPrefillTarget }),
  setModSubmitBusy: (modSubmitBusy) => set({ modSubmitBusy }),
  setResSubmitBusy: (resSubmitBusy) => set({ resSubmitBusy }),
  setRankingsLoading: (rankingsLoading) => set({ rankingsLoading }),
  setAnnouncementsLoading: (announcementsLoading) => set({ announcementsLoading }),
  setConsoleLoading: (consoleLoading) => set({ consoleLoading }),
  setConsoleDays: (consoleDays) => set({ consoleDays }),
  setEditingWorkLoading: (editingWorkLoading) => set({ editingWorkLoading }),
  clearEditingWork: () => set({ editingMod: null, editingResource: null, workStats: null }),
  setSubmissionsLoading: (submissionsLoading) => set({ submissionsLoading }),
  setWebhooksLoading: (webhooksLoading) => set({ webhooksLoading }),
  setTokensLoading: (tokensLoading) => set({ tokensLoading }),
  setNotificationsLoading: (notificationsLoading) => set({ notificationsLoading }),
  setProfileLoading: (profileLoading) => set({ profileLoading }),
  dismissCreatedToken: () => set({ lastCreatedToken: null }),
  dismissWebhookSecret: () => set({ lastRevealedWebhookSecret: null }),
  clearLastActionError: () => set({ lastActionError: '' }),

  receiveAuthState: (payload) => {
    forgeLogger.info('auth.state', {
      authenticated: payload.authenticated,
      verifying: Boolean(payload.verifying),
      scope: payload.token?.scope ?? '',
      uid: payload.user?.publicUid ?? 0,
    });
    set((s) => ({
      authInitialized: true,
      authenticated: Boolean(payload.authenticated),
      verifying: Boolean(payload.verifying),
      authBaseUrl: payload.baseUrl || s.authBaseUrl,
      authError: payload.error || '',
      user: payload.authenticated ? (payload.user ?? s.user) : null,
      tokenInfo: payload.authenticated ? (payload.token ?? s.tokenInfo) : null,
      authDialogOpen: payload.authenticated ? false : s.authDialogOpen,
      ...(payload.authenticated
        ? {}
        : {
            unreadCount: 0,
            notifications: null,
            authorMods: [],
            authorResources: [],
            overviewStats: null,
            storageQuota: null,
            editingMod: null,
            editingResource: null,
            webhooksData: null,
            tokens: [],
            accountProfile: null,
            accountIdentities: [],
          }),
    }));
  },

  receiveDeviceAuthState: (payload) => {
    forgeLogger.info('auth.device.phase', {
      phase: payload.phase,
      requestedScope: payload.requestedScope ?? '',
    });
    set((s) => ({
      deviceAuth: payload,
      authDialogOpen: payload.phase === 'approved' ? false : s.authDialogOpen,
    }));
  },

  receiveUnreadCount: (payload) => {
    set({ unreadCount: Math.max(0, Number(payload?.unreadCount ?? 0)) });
  },

  receiveNotificationsList: (payload) => {
    set({
      notificationsLoading: false,
      notifications: payload.data ?? null,
      unreadCount: payload.data ? Math.max(0, payload.data.unreadCount) : 0,
    });
  },

  receiveRankings: (payload) => {
    set((s) => ({
      rankingsLoading: false,
      modRankings:
        payload.kind === 'mods'
          ? ((payload.data as ForgeRankingPage<ForgeModRankingItem>) ?? s.modRankings)
          : s.modRankings,
      resourceRankings:
        payload.kind === 'resources'
          ? ((payload.data as ForgeRankingPage<ForgeResourceRankingItem>) ?? s.resourceRankings)
          : s.resourceRankings,
      authorRankings:
        payload.kind === 'authors'
          ? ((payload.data as ForgeRankingPage<ForgeAuthorRankingItem>) ?? s.authorRankings)
          : s.authorRankings,
      ...mergeMediaCacheState(s, payload.mediaCache),
    }));
  },

  applyMediaCached: (payload) => {
    set((s) => mergeMediaCacheState(s, payload));
  },

  receiveAnnouncements: (payload) => {
    set({
      announcementsLoading: false,
      announcementsLoaded: true,
      announcements: Array.isArray(payload.data?.items) ? payload.data.items : [],
    });
  },

  receiveModSubmitConfig: (payload) => {
    set({ modSubmitConfig: payload.data ?? null });
  },

  receiveModSubmitDraft: (payload) => {
    forgeLogger.info('submit.mod.draft', {
      id: payload.data?.id ?? '',
      modId: payload.data?.modId ?? '',
      version: payload.data?.version ?? '',
    });
    set({
      modSubmitBusy: false,
      modDraft: payload.data ?? null,
      lastActionError: '',
    });
  },

  receiveResSubmitConfig: (payload) => {
    set({
      resSubmitConfig: (payload.data as ForgeState['resSubmitConfig']) ?? null,
    });
  },

  receiveResUploadProgress: (payload) => {
    set({
      resUploadProgress: payload,
      resSubmitBusy: Boolean(payload.active),
    });
  },

  receiveResSubmitDraft: (payload) => {
    forgeLogger.info('submit.resource.draft', {
      id: payload.data?.id ?? '',
      resourceId: payload.data?.resourceId ?? '',
      version: payload.data?.version ?? '',
    });
    set({
      resSubmitBusy: false,
      resDraft: payload.data ?? null,
      lastActionError: '',
    });
  },

  receiveSubmissionsList: (payload) => {
    set({
      submissionsLoading: false,
      modSubmissions: Array.isArray(payload.mods?.items) ? payload.mods.items : [],
      resourceSubmissions: Array.isArray(payload.resources?.items) ? payload.resources.items : [],
    });
  },

  receiveSubmissionDetail: (payload) => {
    if (payload.kind === 'resource') {
      set({
        section: 'submit',
        submitTab: 'resource',
        resDraft: (payload.data as ForgeResourceSubmissionDraft) ?? null,
        resSubmitBusy: false,
      });
    } else {
      set({
        section: 'submit',
        submitTab: 'mod',
        modDraft: (payload.data as ForgeModSubmissionDraft) ?? null,
        modSubmitBusy: false,
      });
    }
  },

  receiveCpStagedForSubmit: (payload) => {
    forgeLogger.info('submit.cp.staged', {
      fileName: payload.fileName,
      fileSize: payload.fileSize,
      resourceId: payload.metadata?.id ?? '',
    });
    set({
      stagedCpPackage: payload,
      section: 'submit',
      submitTab: 'resource',
      resDraft: null,
      resUploadProgress: null,
      lastActionError: '',
    });
  },

  receiveConsoleOverview: (payload) => {
    set((s) => ({
      consoleLoading: false,
      authorMods: Array.isArray(payload.mods?.items) ? payload.mods.items : [],
      authorResources: Array.isArray(payload.resources?.items) ? payload.resources.items : [],
      overviewStats: payload.stats ?? null,
      storageQuota: payload.storage ?? null,
      modSubmissions: Array.isArray(payload.modSubmissions?.items) ? payload.modSubmissions.items : [],
      resourceSubmissions: Array.isArray(payload.resourceSubmissions?.items)
        ? payload.resourceSubmissions.items
        : [],
      ...mergeMediaCacheState(s, payload.mediaCache),
    }));
  },

  receiveConsoleOverviewStats: (payload) => {
    set((s) => ({
      consoleDays: payload.days ?? s.consoleDays,
      overviewStats: payload.data ?? s.overviewStats,
    }));
  },

  receiveConsoleModDetail: (payload) => {
    set((s) => {
      const merged = mergeMediaCacheState(s, payload.mediaCache);
      // If cover was explicitly removed on server, clear cached entry for this mod
      if (payload.data && !payload.data.coverUrl && s.cachedModCovers[payload.data.id]) {
        const nextModCovers = { ...(merged.cachedModCovers ?? s.cachedModCovers) };
        delete nextModCovers[payload.data.id];
        merged.cachedModCovers = nextModCovers;
      }
      return {
        editingWorkLoading: false,
        editingResource: null,
        editingMod: payload.data ?? null,
        ...merged,
      };
    });
  },

  receiveConsoleResDetail: (payload) => {
    set((s) => ({
      editingWorkLoading: false,
      editingMod: null,
      editingResource: payload.data ?? null,
      ...mergeMediaCacheState(s, payload.mediaCache),
    }));
  },

  receiveConsoleWorkStats: (payload) => {
    const raw = (payload.data ?? {}) as Record<string, unknown>;
    set({
      workStats: {
        kind: payload.kind,
        id: payload.id,
        days: Number(raw.days ?? payload.days ?? 30),
        totalDownloads: Number(raw.totalDownloads ?? 0),
        downloads7Days: Number(raw.downloads7Days ?? 0),
        downloads30Days: Number(raw.downloads30Days ?? 0),
        series: Array.isArray(raw.series) ? (raw.series as ForgeAuthorWorkStats['series']) : [],
        versions: Array.isArray(raw.versions)
          ? (raw.versions as ForgeAuthorWorkStats['versions'])
          : [],
      },
    });
  },

  receiveConsoleWorkComments: (payload) => {
    set({
      workComments: {
        kind: payload.kind,
        id: payload.id,
        items: Array.isArray(payload.data?.items) ? payload.data.items : [],
      },
    });
  },

  receiveWebhooksList: (payload) => {
    set({
      webhooksLoading: false,
      webhooksData: payload.data ?? null,
    });
  },

  receiveWebhookDeliveries: (payload) => {
    set((s) => ({
      webhookDeliveriesById: {
        ...s.webhookDeliveriesById,
        [payload.id]: Array.isArray(payload.data) ? payload.data : [],
      },
    }));
  },

  receiveTokensList: (payload) => {
    set({
      tokensLoading: false,
      tokens: Array.isArray(payload.items) ? payload.items : [],
    });
  },

  receiveAccountProfile: (payload) => {
    set((s) => ({
      profileLoading: false,
      accountProfile: payload.profile
        ? {
            ...payload.profile,
            avatarUrl: payload.cachedAvatarUrl || payload.profile.avatarUrl,
          }
        : null,
      accountIdentities: Array.isArray(payload.identities) ? payload.identities : [],
      ...mergeMediaCacheState(s, payload.mediaCache),
    }));
  },

  receiveActionResult: (payload) => {
    if (!payload.ok && !payload.cancelled) {
      forgeLogger.warn('action.failed', {
        action: payload.action,
        status: payload.status ?? 0,
        code: payload.code ?? '',
      });
    } else {
      forgeLogger.debug('action.result', {
        action: payload.action,
        ok: payload.ok,
      });
    }

    set((s) => {
      const next: Partial<ForgeState> = {
        lastActionResult: payload,
        modSubmitBusy: false,
        resSubmitBusy: s.resUploadProgress?.active ? s.resSubmitBusy : false,
        editingWorkLoading: false,
        rankingsLoading: false,
        announcementsLoading: false,
        consoleLoading: false,
        submissionsLoading: false,
        webhooksLoading: false,
        tokensLoading: false,
        notificationsLoading: false,
        profileLoading: false,
        lastActionError: !payload.ok && !payload.cancelled ? (payload.error || '操作失败。') : '',
      };

      if (payload.ok && payload.action === 'forgeModSubmitConfirm') {
        next.modDraft = null;
        next.section = 'console';
        next.consoleTab = 'submissions';
      } else if (payload.ok && payload.action === 'forgeResSubmitConfirm') {
        next.resDraft = null;
        next.stagedCpPackage = null;
        next.resUploadProgress = null;
        next.section = 'console';
        next.consoleTab = 'submissions';
      } else if (payload.ok && payload.action === 'forgeTokenCreate' && payload.data) {
        next.lastCreatedToken = payload.data as ForgeCreatedAuthorToken;
      } else if (
        payload.ok &&
        (payload.action === 'forgeWebhookCreate' || payload.action === 'forgeWebhookRotateSecret') &&
        payload.data
      ) {
        const created = payload.data as { endpoint?: { name?: string }; secret?: string };
        if (created.secret) {
          next.lastRevealedWebhookSecret = {
            endpointName: created.endpoint?.name || 'Webhook',
            secret: created.secret,
          };
        }
      } else if (payload.ok && payload.action === 'forgeWebhookTest' && payload.data) {
        const res = payload.data as {
          success?: boolean;
          statusCode?: number | null;
          durationMs?: number;
          error?: string;
          responseSnippet?: string;
        };
        next.lastWebhookTestResult = {
          endpointId: String(payload.id ?? ''),
          success: Boolean(res.success),
          statusCode: res.statusCode,
          durationMs: Number(res.durationMs ?? 0),
          error: res.error,
          responseSnippet: res.responseSnippet,
        };
      }

      return next;
    });
  },
}));
