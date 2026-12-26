import { create } from 'zustand';
import type { ModEntry } from '@/bridge/protocol';

export type WorkshopCatalog = 'mods' | 'resources';
export type WorkshopViewMode = 'list' | 'grid';
export type WorkshopSortMode = 'updated' | 'downloads' | 'name' | 'size';
export type WorkshopStatusFilter = 'all' | 'updatable' | 'installed' | 'not_installed' | 'builtin';
export type WorkshopDetailTab = 'details' | 'versions' | 'readme' | 'license' | 'comments';
export type WorkshopAuthorTab = 'all' | 'mods' | 'resources';
export type WorkshopAuthorReturnPage = 'workshop' | 'workshopDetail';
export type WorkshopConsentState = 'unknown' | 'required' | 'granted';

const SORT_KEY = 'workshop_sort';
const VIEW_MODE_KEY = 'workshop_view_mode';

function readSavedSort(): WorkshopSortMode {
  try {
    const val = localStorage.getItem(SORT_KEY);
    if (val === 'updated' || val === 'downloads' || val === 'name') return val;
  } catch {
    // ignore
  }
  return 'updated';
}

function readSavedViewMode(): WorkshopViewMode {
  try {
    return localStorage.getItem(VIEW_MODE_KEY) === 'grid' ? 'grid' : 'list';
  } catch {
    return 'list';
  }
}

export interface WorkshopDependency {
  id: string;
  minVersion?: string;
  installed?: boolean;
}

export interface WorkshopVersion {
  version: string;
  publishedAt?: string;
  sizeBytes?: number;
  fileCount?: number;
  downloads?: number;
  sdkVersion?: string;
  platforms?: string[];
  permissions?: number;
  dependencies?: WorkshopDependency[];
  modDependencies?: WorkshopDependency[];
  resourceDependencies?: WorkshopDependency[];
  changelog?: string;
  sourceUrl?: string;
  hosted?: boolean;
  sha256?: string;
}

export interface WorkshopPreview {
  sha256?: string;
  url: string;
  caption?: string;
  sourcePath?: string;
}

export interface WorkshopCredit {
  role?: string;
  name?: string;
  url?: string;
  note?: string;
}

export interface WorkshopAuthorRef {
  publicUid: number;
  displayName: string;
  handle?: string;
  avatarUrl?: string;
}

export interface WorkshopAuthorStats {
  modCount: number;
  resourceCount: number;
  totalDownloads: number;
}

export interface WorkshopAuthorProfile {
  publicUid: number;
  displayName: string;
  handle?: string;
  bio?: string;
  avatarUrl?: string;
  joinedAt?: string;
  stats: WorkshopAuthorStats;
  mods: WorkshopItem[];
  resources: WorkshopItem[];
}

export interface WorkshopItem {
  id: string;
  name?: string;
  author?: string;
  owner?: WorkshopAuthorRef | null;
  summary?: string;
  description?: string;
  coverUrl?: string;
  featured?: boolean;
  builtIn?: boolean;
  enabled?: boolean;
  installedVersion?: string;
  latestVersion?: string;
  sizeBytes?: number;
  fileCount?: number;
  downloads?: number;
  downloads7Days?: number;
  tags?: string[];
  type?: string;
  typeName?: string;
  isMobileSupported?: boolean;
  contentRating?: string;
  createdAt?: string;
  updatedAt?: string;
  repositoryUrl?: string;
  license?: string;
  licenseText?: string;
  licenseBody?: string;
  readme?: string;
  versions?: WorkshopVersion[];
  previews?: WorkshopPreview[];
  attributes?: Record<string, unknown>;
  credits?: WorkshopCredit[];
}

export interface WorkshopProgress {
  id?: string;
  phase?: 'prepare' | 'download' | 'verify' | 'install' | 'device' | string;
  percent?: number | null;
  receivedBytes?: number;
  totalBytes?: number;
  bytesPerSecond?: number;
  activeThreads?: number;
  resumable?: boolean;
  resumed?: boolean;
  message?: string;
}

export interface StickerCatalogItem {
  stickerId: string;
  groupId?: string;
  groupName?: string;
  kind?: 'static' | 'animated' | string;
  imageUrl?: string;
}

export interface StickerCountItem {
  stickerId: string;
  count: number;
  imageUrl?: string;
  reacted?: boolean;
  reactedByMe?: boolean;
}

export interface WorkshopResourceType {
  type: string;
  displayName?: string;
  description?: string;
  enabled?: boolean;
  id?: string;
  name?: string;
}

interface WorkshopState {
  loaded: boolean;
  loading: boolean;
  listRequestId: number;
  baseUrl: string;
  catalog: WorkshopCatalog;
  items: WorkshopItem[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  tags: string[];
  resourceTypes: WorkshopResourceType[];
  query: string;
  tag: string;
  sort: WorkshopSortMode;
  viewMode: WorkshopViewMode;
  statusFilter: WorkshopStatusFilter;
  resourceType: string;
  rating: string;
  downloadThreads: number;
  listError: string;
  consent: WorkshopConsentState;
  consentModalOpen: boolean;

  detailKind: 'mod' | 'resource';
  detailId: string;
  detail: WorkshopItem | null;
  detailTab: WorkshopDetailTab;
  detailError: string;
  pendingExternalMod: { id: string; version?: string } | null;
  pendingExternalResource: { id: string; version?: string } | null;

  // Author public profile
  authorSlug: string;
  authorLoading: boolean;
  authorError: string;
  authorProfile: WorkshopAuthorProfile | null;
  authorTab: WorkshopAuthorTab;
  authorReturnPage: WorkshopAuthorReturnPage;

  // In-app private comment submission
  commentRequestId: string;
  commentPending: boolean;
  commentStatus: '' | 'success' | 'error';
  commentMessage: string;

  installingId: string;
  installingKind: 'mod' | 'resource';
  installName: string;
  installVersion: string;
  installStatus: '' | 'running' | 'success' | 'failed' | 'cancelled';
  installMessage: string;
  installPhase: string;
  progress: WorkshopProgress | null;
  lastInstalledJump: { id: string; jumpPage: string; device: string } | null;
  downgradeConfirmPackages: Array<{ name: string; from: string; to: string }> | null;

  // Stickers
  stickerCatalogReady: boolean;
  stickerCatalogLoading: boolean;
  stickerCatalogItems: StickerCatalogItem[];
  stickerCatalogProgress: { active: boolean; downloaded: number; total: number; percent: number };
  stickerCountsByMod: Record<string, StickerCountItem[]>;
  stickerCountsByResource: Record<string, StickerCountItem[]>;

  setCatalog: (catalog: WorkshopCatalog) => void;
  setQuery: (query: string) => void;
  setTag: (tag: string) => void;
  setSort: (sort: WorkshopSortMode) => void;
  setViewMode: (mode: WorkshopViewMode) => void;
  setStatusFilter: (status: WorkshopStatusFilter) => void;
  setResourceType: (rt: string) => void;
  setRating: (rating: string) => void;
  setDownloadThreads: (threads: number) => void;
  setLoading: (loading: boolean, page?: number) => void;
  beginListRequest: (page?: number) => number;
  setListResult: (kind: WorkshopCatalog, payload: Record<string, unknown>) => boolean;
  setConsent: (consent: WorkshopConsentState) => void;
  openConsentModal: () => void;
  closeConsentModal: (markRequiredIfUnknown?: boolean) => void;

  openDetailState: (id: string, kind: 'mod' | 'resource', tab?: WorkshopDetailTab) => void;
  setDetailTab: (tab: WorkshopDetailTab) => void;
  setDetailResult: (kind: 'mod' | 'resource', payload: Record<string, unknown>) => void;
  setPendingExternalMod: (payload: { id: string; version?: string } | null) => void;
  setPendingExternalResource: (payload: { id: string; version?: string } | null) => void;

  openAuthorState: (slug: string, returnPage?: WorkshopAuthorReturnPage) => void;
  setAuthorTab: (tab: WorkshopAuthorTab) => void;
  setAuthorResult: (payload: Record<string, unknown>) => void;

  startCommentPost: (requestId: string) => void;
  applyCommentResult: (payload: Record<string, unknown>) => void;
  resetCommentState: () => void;

  startInstall: (id: string, version: string, kind: 'mod' | 'resource', displayName: string) => void;
  setProgress: (payload: WorkshopProgress) => void;
  setInstallResult: (kind: 'mod' | 'resource', payload: Record<string, unknown>) => void;
  syncInstalledModsFromModStatus: (mods: ModEntry[]) => void;
  dismissInstallToast: () => void;
  setDowngradeConfirmPackages: (pkgs: Array<{ name: string; from: string; to: string }> | null) => void;

  setStickerCatalogLoading: (loading: boolean) => void;
  applyStickerCatalog: (payload: Record<string, unknown>) => void;
  applyStickerCatalogProgress: (payload: Record<string, unknown>) => void;
  applyStickersBulk: (payload: Record<string, unknown>) => void;
  applyStickerToggle: (payload: Record<string, unknown>) => void;
  applyResourceStickersBulk: (payload: Record<string, unknown>) => void;
  applyResourceStickerToggle: (payload: Record<string, unknown>) => void;
  applyMediaCached: (payload: Record<string, unknown>) => void;
}

export const useWorkshopStore = create<WorkshopState>((set, get) => ({
  loaded: false,
  loading: false,
  listRequestId: 0,
  baseUrl: '',
  catalog: 'mods',
  items: [],
  total: 0,
  page: 1,
  pageSize: 24,
  pages: 1,
  tags: [],
  resourceTypes: [],
  query: '',
  tag: '',
  sort: readSavedSort(),
  viewMode: readSavedViewMode(),
  statusFilter: 'all',
  resourceType: '',
  rating: '',
  downloadThreads: 8,
  listError: '',
  consent: 'unknown',
  consentModalOpen: false,

  detailKind: 'mod',
  detailId: '',
  detail: null,
  detailTab: 'details',
  detailError: '',
  pendingExternalMod: null,
  pendingExternalResource: null,

  authorSlug: '',
  authorLoading: false,
  authorError: '',
  authorProfile: null,
  authorTab: 'all',
  authorReturnPage: 'workshop',

  commentRequestId: '',
  commentPending: false,
  commentStatus: '',
  commentMessage: '',

  installingId: '',
  installingKind: 'mod',
  installName: '',
  installVersion: '',
  installStatus: '',
  installMessage: '',
  installPhase: '',
  progress: null,
  lastInstalledJump: null,
  downgradeConfirmPackages: null,

  stickerCatalogReady: false,
  stickerCatalogLoading: false,
  stickerCatalogItems: [],
  stickerCatalogProgress: { active: false, downloaded: 0, total: 0, percent: 0 },
  stickerCountsByMod: {},
  stickerCountsByResource: {},

  setCatalog: (catalog) =>
    set((s) => ({
      catalog,
      loading: false,
      items: [],
      total: 0,
      page: 1,
      pages: 1,
      tag: '',
      statusFilter: catalog === 'resources' && s.statusFilter === 'builtin' ? 'all' : s.statusFilter,
      listError: '',
      sort: catalog === 'mods' && s.sort === 'size' ? readSavedSort() : s.sort,
    })),
  setQuery: (query) => set({ query }),
  setTag: (tag) => set({ tag }),
  setSort: (sort) => {
    try {
      if (sort === 'updated' || sort === 'downloads' || sort === 'name') {
        localStorage.setItem(SORT_KEY, sort);
      }
    } catch {
      // ignore
    }
    set({ sort });
  },
  setViewMode: (viewMode) => {
    try {
      localStorage.setItem(VIEW_MODE_KEY, viewMode);
    } catch {
      // ignore
    }
    set({ viewMode });
  },
  setStatusFilter: (statusFilter) => set({ statusFilter }),
  setResourceType: (resourceType) => set({ resourceType }),
  setRating: (rating) => set({ rating }),
  setDownloadThreads: (downloadThreads) => set({ downloadThreads }),
  setLoading: (loading, page) =>
    set((s) => ({
      loading,
      listError: loading ? '' : s.listError,
      page: page ?? s.page,
    })),
  beginListRequest: (page) => {
    const nextId = get().listRequestId + 1;
    set((s) => ({
      loading: true,
      listRequestId: nextId,
      listError: '',
      page: page ?? s.page,
    }));
    return nextId;
  },
  setListResult: (kind, payload) => {
    const state = get();
    if (state.catalog !== kind) {
      set({ loading: false });
      return false;
    }
    if (
      typeof payload.requestId === 'number' &&
      state.listRequestId > 0 &&
      payload.requestId !== state.listRequestId
    ) {
      return false;
    }
    if (payload.error) {
      set((s) => ({
        loading: false,
        loaded: true,
        baseUrl: (payload.baseUrl as string) || s.baseUrl,
        items: [],
        total: 0,
        pages: 1,
        listError: String(payload.error),
      }));
      return true;
    }
    const items = Array.isArray(payload.items) ? (payload.items as WorkshopItem[]) : [];
    const total = Number(payload.total ?? 0);
    const page = Number(payload.page ?? 1);
    const pageSize = Number(payload.pageSize ?? 24);
    const tags = Array.isArray(payload.tags) ? (payload.tags as string[]) : state.tags;
    const resourceTypes = Array.isArray(payload.resourceTypes)
      ? (payload.resourceTypes as WorkshopResourceType[])
      : state.resourceTypes;
    set((s) => ({
      loading: false,
      loaded: true,
      baseUrl: (payload.baseUrl as string) || s.baseUrl,
      downloadThreads: Number(payload.downloadThreads || s.downloadThreads),
      items,
      total,
      page,
      pageSize,
      pages: Math.max(1, Math.ceil(total / Math.max(1, pageSize))),
      tags,
      resourceTypes,
      consent: 'granted',
      listError: '',
    }));
    return true;
  },
  setConsent: (consent) => set({ consent }),
  openConsentModal: () => set({ consentModalOpen: true }),
  closeConsentModal: (markRequired) =>
    set((s) => ({
      consentModalOpen: false,
      consent: markRequired && s.consent !== 'granted' ? 'required' : s.consent,
    })),

  openDetailState: (detailId, detailKind, tab) =>
    set({
      detailId,
      detailKind,
      detailTab: tab ?? 'details',
      detail: null,
      detailError: '',
      commentRequestId: '',
      commentPending: false,
      commentStatus: '',
      commentMessage: '',
    }),
  setDetailTab: (detailTab) => set({ detailTab }),
  setDetailResult: (kind, payload) =>
    set((s) => {
      if (s.detailKind !== kind) return s;
      const item = (kind === 'resource' ? payload.resource : payload.mod) as WorkshopItem | undefined;
      const expectedId = item?.id || (payload.id as string) || '';
      if (expectedId && s.detailId && expectedId !== s.detailId) return s;
      if (payload.error) {
        return { detailError: String(payload.error) };
      }
      if (!item) return s;
      return {
        baseUrl: (payload.baseUrl as string) || s.baseUrl,
        downloadThreads: Number(payload.downloadThreads || s.downloadThreads),
        detailError: '',
        detail: item,
        detailId: item.id,
      };
    }),
  setPendingExternalMod: (pendingExternalMod) => set({ pendingExternalMod }),
  setPendingExternalResource: (pendingExternalResource) => set({ pendingExternalResource }),

  openAuthorState: (authorSlug, returnPage) =>
    set((s) => ({
      authorSlug,
      authorLoading: true,
      authorError: '',
      authorProfile: s.authorSlug.toLowerCase() === authorSlug.toLowerCase() ? s.authorProfile : null,
      authorTab: 'all',
      authorReturnPage: returnPage ?? s.authorReturnPage,
    })),
  setAuthorTab: (authorTab) => set({ authorTab }),
  setAuthorResult: (payload) =>
    set((s) => {
      const slug = String(payload.slug ?? '').trim();
      if (slug && s.authorSlug && slug.toLowerCase() !== s.authorSlug.toLowerCase()) {
        return s;
      }
      if (payload.error) {
        return {
          authorLoading: false,
          authorError: String(payload.error),
          authorProfile: null,
        };
      }
      const author = payload.author as WorkshopAuthorProfile | undefined;
      if (!author) return { authorLoading: false };
      return {
        baseUrl: (payload.baseUrl as string) || s.baseUrl,
        downloadThreads: Number(payload.downloadThreads || s.downloadThreads),
        authorLoading: false,
        authorError: '',
        authorProfile: author,
      };
    }),

  startCommentPost: (commentRequestId) =>
    set({
      commentRequestId,
      commentPending: true,
      commentStatus: '',
      commentMessage: '',
    }),
  applyCommentResult: (payload) =>
    set((s) => {
      const reqId = String(payload.requestId ?? '');
      if (reqId && s.commentRequestId && reqId !== s.commentRequestId) return s;
      const ok = Boolean(payload.ok);
      return {
        commentPending: false,
        commentStatus: ok ? 'success' : 'error',
        commentMessage: ok ? '' : String(payload.error ?? ''),
      };
    }),
  resetCommentState: () =>
    set({
      commentRequestId: '',
      commentPending: false,
      commentStatus: '',
      commentMessage: '',
    }),

  startInstall: (installingId, installVersion, installingKind, installName) =>
    set({
      installingId,
      installingKind,
      installVersion,
      installName,
      installStatus: 'running',
      installMessage: '',
      installPhase: 'prepare',
      progress: { id: installingId, phase: 'prepare', percent: null },
    }),
  setProgress: (progress) =>
    set((s) => {
      if (s.installingId && progress.id && progress.id !== s.installingId) return s;
      return {
        installingId: s.installingId || progress.id || '',
        progress,
        installPhase: progress.phase || 'download',
      };
    }),
  setInstallResult: (kind, payload) =>
    set((s) => {
      const targetId = String(payload.id ?? '').trim();
      const targetVersion = String(payload.version ?? '').trim();
      const targetName = String(payload.name ?? '').trim();
      const preservedDisabledList = Array.isArray(payload.preservedDisabled)
        ? payload.preservedDisabled
            .map((x) => String(x ?? '').trim().toLowerCase())
            .filter(Boolean)
        : [];
      const isPreservedDisabled =
        (targetId !== '' && preservedDisabledList.includes(targetId.toLowerCase())) ||
        (targetName !== '' && preservedDisabledList.includes(targetName.toLowerCase()));
      const expectedCatalog: WorkshopCatalog = kind === 'resource' ? 'resources' : 'mods';
      const canPatchInstalled = Boolean(payload.success && targetId);

      const nextItems =
        canPatchInstalled && s.catalog === expectedCatalog
          ? s.items.map((item) => {
              if (item.id.toLowerCase() !== targetId.toLowerCase()) return item;
              return {
                ...item,
                installedVersion: targetVersion || item.installedVersion || '',
                ...(kind === 'mod' ? { enabled: !isPreservedDisabled } : {}),
              };
            })
          : s.items;

      const nextDetail =
        canPatchInstalled &&
        s.detail &&
        s.detailKind === kind &&
        s.detail.id.toLowerCase() === targetId.toLowerCase()
          ? {
              ...s.detail,
              installedVersion: targetVersion || s.detail.installedVersion || '',
              ...(kind === 'mod' ? { enabled: !isPreservedDisabled } : {}),
            }
          : s.detail;

      const nextAuthorProfile =
        canPatchInstalled && s.authorProfile
          ? {
              ...s.authorProfile,
              mods:
                kind === 'mod'
                  ? s.authorProfile.mods.map((item) =>
                      item.id.toLowerCase() === targetId.toLowerCase()
                        ? {
                            ...item,
                            installedVersion: targetVersion || item.installedVersion || '',
                            enabled: !isPreservedDisabled,
                          }
                        : item,
                    )
                  : s.authorProfile.mods,
              resources:
                kind === 'resource'
                  ? s.authorProfile.resources.map((item) =>
                      item.id.toLowerCase() === targetId.toLowerCase()
                        ? {
                            ...item,
                            installedVersion: targetVersion || item.installedVersion || '',
                          }
                        : item,
                    )
                  : s.authorProfile.resources,
            }
          : s.authorProfile;

      return {
        items: nextItems,
        detail: nextDetail,
        authorProfile: nextAuthorProfile,
        installStatus: payload.success ? 'success' : payload.cancelled ? 'cancelled' : 'failed',
        installMessage: String(payload.message ?? ''),
        installingId: '',
        progress: null,
        lastInstalledJump:
          kind === 'resource' && payload.success
            ? {
                id: targetId,
                jumpPage: payload.device ? 'devices' : String(payload.jumpPage ?? ''),
                device: String(payload.device ?? ''),
              }
            : s.lastInstalledJump,
      };
    }),
  syncInstalledModsFromModStatus: (mods) =>
    set((s) => {
      const map = new Map<string, ModEntry>();
      for (const entry of mods) {
        const idKey = String(entry.id ?? '').trim().toLowerCase();
        const nameKey = String(entry.name ?? '').trim().toLowerCase();
        if (idKey && !map.has(idKey)) map.set(idKey, entry);
        if (nameKey && !map.has(nameKey)) map.set(nameKey, entry);
      }

      let itemsChanged = false;
      const nextItems =
        s.catalog === 'mods' && s.items.length > 0
          ? s.items.map((item) => {
              const entry = map.get(item.id.toLowerCase());
              const nextInstalled = entry ? String(entry.version ?? '') : '';
              const nextEnabled = entry
                ? entry.enabled !== false && !entry.disabledFolder
                : true;
              if (
                (item.installedVersion || '') === nextInstalled &&
                (item.enabled ?? true) === nextEnabled
              ) {
                return item;
              }
              itemsChanged = true;
              return {
                ...item,
                installedVersion: nextInstalled,
                enabled: nextEnabled,
              };
            })
          : s.items;

      let detailChanged = false;
      let nextDetail = s.detail;
      if (s.detail && s.detailKind === 'mod') {
        const entry = map.get(s.detail.id.toLowerCase());
        const nextInstalled = entry ? String(entry.version ?? '') : '';
        const nextEnabled = entry
          ? entry.enabled !== false && !entry.disabledFolder
          : true;
        if (
          (s.detail.installedVersion || '') !== nextInstalled ||
          (s.detail.enabled ?? true) !== nextEnabled
        ) {
          detailChanged = true;
          nextDetail = {
            ...s.detail,
            installedVersion: nextInstalled,
            enabled: nextEnabled,
          };
        }
      }

      if (!itemsChanged && !detailChanged) return s;
      return {
        ...(itemsChanged ? { items: nextItems } : {}),
        ...(detailChanged ? { detail: nextDetail } : {}),
      };
    }),
  dismissInstallToast: () => set({ installStatus: '' }),
  setDowngradeConfirmPackages: (downgradeConfirmPackages) => set({ downgradeConfirmPackages }),

  setStickerCatalogLoading: (stickerCatalogLoading) => set({ stickerCatalogLoading }),
  applyStickerCatalog: (payload) => {
    const items = Array.isArray(payload.stickers)
      ? (payload.stickers as StickerCatalogItem[])
      : Array.isArray(payload.items)
        ? (payload.items as StickerCatalogItem[])
        : [];
    set({
      stickerCatalogReady: true,
      stickerCatalogLoading: false,
      stickerCatalogItems: items,
      stickerCatalogProgress: { active: false, downloaded: items.length, total: items.length, percent: 100 },
    });
  },
  applyStickerCatalogProgress: (payload) =>
    set({
      stickerCatalogProgress: {
        active: payload.active !== false,
        downloaded: Number(payload.downloaded ?? 0),
        total: Number(payload.total ?? 0),
        percent: Number(payload.percent ?? 0),
      },
    }),
  applyStickersBulk: (payload) => {
    const normalizeList = (raw: unknown): StickerCountItem[] =>
      Array.isArray(raw)
        ? (raw as StickerCountItem[]).map((s) => ({
            ...s,
            reacted: Boolean(s.reactedByMe ?? s.reacted),
          }))
        : [];

    if (Array.isArray(payload.items)) {
      const next: Record<string, StickerCountItem[]> = {};
      for (const entry of payload.items as Array<{
        modId?: string;
        stickers?: StickerCountItem[];
      }>) {
        if (!entry?.modId) continue;
        next[entry.modId] = normalizeList(entry.stickers);
      }
      set((s) => ({
        stickerCountsByMod: { ...s.stickerCountsByMod, ...next },
      }));
      return;
    }

    const map = (payload.counts ?? payload.mods ?? payload.stickers) as
      | Record<string, StickerCountItem[]>
      | undefined;
    if (!map || typeof map !== 'object') return;
    const next: Record<string, StickerCountItem[]> = {};
    for (const [id, list] of Object.entries(map)) {
      next[id] = normalizeList(list);
    }
    set((s) => ({
      stickerCountsByMod: { ...s.stickerCountsByMod, ...next },
    }));
  },
  applyStickerToggle: (payload) => {
    const modId = String(payload.modId ?? '');
    const rawItems = payload.stickers ?? payload.items ?? payload.counts;
    if (!modId || !Array.isArray(rawItems)) return;
    const items = (rawItems as StickerCountItem[]).map((s) => ({
      ...s,
      reacted: Boolean(s.reactedByMe ?? s.reacted),
    }));
    set((s) => ({
      stickerCountsByMod: { ...s.stickerCountsByMod, [modId]: items },
    }));
  },
  applyResourceStickersBulk: (payload) => {
    const normalizeList = (raw: unknown): StickerCountItem[] =>
      Array.isArray(raw)
        ? (raw as StickerCountItem[]).map((s) => ({
            ...s,
            reacted: Boolean(s.reactedByMe ?? s.reacted),
          }))
        : [];

    if (Array.isArray(payload.items)) {
      const next: Record<string, StickerCountItem[]> = {};
      for (const entry of payload.items as Array<{
        resourceId?: string;
        stickers?: StickerCountItem[];
      }>) {
        if (!entry?.resourceId) continue;
        next[entry.resourceId] = normalizeList(entry.stickers);
      }
      set((s) => ({
        stickerCountsByResource: { ...s.stickerCountsByResource, ...next },
      }));
    }
  },
  applyResourceStickerToggle: (payload) => {
    const resourceId = String(payload.resourceId ?? '');
    const rawItems = payload.stickers ?? payload.items ?? payload.counts;
    if (!resourceId || !Array.isArray(rawItems)) return;
    const items = (rawItems as StickerCountItem[]).map((s) => ({
      ...s,
      reacted: Boolean(s.reactedByMe ?? s.reacted),
    }));
    set((s) => ({
      stickerCountsByResource: { ...s.stickerCountsByResource, [resourceId]: items },
    }));
  },
  applyMediaCached: (payload) =>
    set((s) => {
      const modCovers = (payload.modCovers as Record<string, string> | undefined) ?? null;
      const resourceCovers = (payload.resourceCovers as Record<string, string> | undefined) ?? null;
      const avatars = (payload.avatars as Record<string, string> | undefined) ?? null;
      const resourcePreviews =
        (payload.resourcePreviews as Record<string, Record<string, string>> | undefined) ?? null;

      const patchOwner = (owner?: WorkshopAuthorRef | null): WorkshopAuthorRef | null | undefined => {
        if (!owner || !avatars) return owner;
        const nextUrl = avatars[String(owner.publicUid)];
        if (!nextUrl || owner.avatarUrl === nextUrl) return owner;
        return { ...owner, avatarUrl: nextUrl };
      };

      const patchItem = (item: WorkshopItem, kind: 'mod' | 'resource'): WorkshopItem => {
        const coverMap = kind === 'resource' ? resourceCovers : modCovers;
        const nextCover = coverMap?.[item.id];
        const nextOwner = patchOwner(item.owner);
        const previewMap = kind === 'resource' ? resourcePreviews?.[item.id] : undefined;

        let nextPreviews = item.previews;
        if (previewMap && item.previews?.length) {
          let previewChanged = false;
          const mapped = item.previews.map((p) => {
            if (!p.sha256) return p;
            const url = previewMap[p.sha256];
            if (!url || p.url === url) return p;
            previewChanged = true;
            return { ...p, url };
          });
          if (previewChanged) nextPreviews = mapped;
        }

        const coverChanged = Boolean(nextCover && item.coverUrl !== nextCover);
        const ownerChanged = nextOwner !== item.owner;
        const previewsChanged = nextPreviews !== item.previews;
        if (!coverChanged && !ownerChanged && !previewsChanged) return item;

        return {
          ...item,
          ...(coverChanged ? { coverUrl: nextCover } : {}),
          ...(ownerChanged ? { owner: nextOwner } : {}),
          ...(previewsChanged ? { previews: nextPreviews } : {}),
        };
      };

      const itemKind: 'mod' | 'resource' = s.catalog === 'resources' ? 'resource' : 'mod';
      let itemsChanged = false;
      const nextItems = s.items.map((item) => {
        const patched = patchItem(item, itemKind);
        if (patched !== item) itemsChanged = true;
        return patched;
      });

      const nextDetail = s.detail ? patchItem(s.detail, s.detailKind) : s.detail;
      const detailChanged = nextDetail !== s.detail;

      let nextAuthor = s.authorProfile;
      let authorChanged = false;
      if (s.authorProfile) {
        const nextAuthorAvatar = avatars?.[String(s.authorProfile.publicUid)];
        const avatarUpdated = Boolean(
          nextAuthorAvatar && s.authorProfile.avatarUrl !== nextAuthorAvatar,
        );
        let authorModsChanged = false;
        const nextAuthorMods = s.authorProfile.mods.map((m) => {
          const patched = patchItem(m, 'mod');
          if (patched !== m) authorModsChanged = true;
          return patched;
        });
        let authorResChanged = false;
        const nextAuthorRes = s.authorProfile.resources.map((r) => {
          const patched = patchItem(r, 'resource');
          if (patched !== r) authorResChanged = true;
          return patched;
        });
        if (avatarUpdated || authorModsChanged || authorResChanged) {
          authorChanged = true;
          nextAuthor = {
            ...s.authorProfile,
            ...(avatarUpdated ? { avatarUrl: nextAuthorAvatar } : {}),
            ...(authorModsChanged ? { mods: nextAuthorMods } : {}),
            ...(authorResChanged ? { resources: nextAuthorRes } : {}),
          };
        }
      }

      if (!itemsChanged && !detailChanged && !authorChanged) return s;
      return {
        ...(itemsChanged ? { items: nextItems } : {}),
        ...(detailChanged ? { detail: nextDetail } : {}),
        ...(authorChanged ? { authorProfile: nextAuthor } : {}),
      };
    }),
}));
