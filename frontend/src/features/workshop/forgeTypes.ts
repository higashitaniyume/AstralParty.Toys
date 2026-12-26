import type { WorkshopAuthorRef } from './workshopStore';
import type { ResourcePackageMetadata } from '@/features/skins/skinsStore';

export type ForgePatScope = 'read' | 'publish' | 'full';

export type ForgeWorkshopSection =
  | 'browse'
  | 'rankings'
  | 'announcements'
  | 'submit'
  | 'console';

export type ForgeSubmitTab = 'mod' | 'resource';

export type ForgeConsoleTab =
  | 'overview'
  | 'works'
  | 'submissions'
  | 'comments'
  | 'developer'
  | 'notifications'
  | 'account';

export interface ForgeAuthUser {
  userId: number;
  publicUid: number;
  displayName: string;
  handle: string;
  bio?: string;
  provider?: string;
  providerLogin?: string;
  avatarUrl?: string;
  role?: string;
}

export interface ForgeAuthTokenInfo {
  id: number;
  name: string;
  prefix?: string;
  scope: ForgePatScope | string;
  expiresAt?: string | null;
}

export interface ForgeAuthStatePayload {
  requestId?: string;
  baseUrl?: string;
  authenticated: boolean;
  verifying?: boolean;
  error?: string;
  user?: ForgeAuthUser;
  token?: ForgeAuthTokenInfo;
}

export interface ForgeDeviceAuthStatePayload {
  phase: 'idle' | 'starting' | 'waiting' | 'approved' | 'cancelled' | 'error';
  userCode?: string;
  verificationUri?: string;
  verificationUriComplete?: string;
  requestedScope?: ForgePatScope | string;
  expiresAt?: string;
  scope?: string;
  message?: string;
  error?: string;
}

export interface ForgeActionResultPayload {
  requestId?: string;
  action: string;
  ok: boolean;
  cancelled?: boolean;
  status?: number;
  code?: string;
  requiredScope?: string;
  grantedScope?: string;
  error?: string;
  id?: string | number;
  tokenId?: number;
  kind?: string;
  data?: unknown;
}

// ---------------- Rankings & Announcements ----------------

export interface ForgeModRankingItem {
  rank: number;
  metricDownloads: number;
  mod: {
    id: string;
    name: string;
    summary: string;
    author: string;
    owner?: WorkshopAuthorRef | null;
    tags: string[];
    coverUrl?: string | null;
    latestVersion: string;
    sizeBytes: number;
    downloads: number;
    downloads7Days: number;
    downloads30Days: number;
    featured: boolean;
  };
}

export interface ForgeResourceRankingItem {
  rank: number;
  metricDownloads: number;
  resource: {
    id: string;
    type: string;
    typeName: string;
    name: string;
    summary: string;
    author: string;
    owner?: WorkshopAuthorRef | null;
    tags: string[];
    contentRating: string;
    coverUrl?: string | null;
    latestVersion: string;
    sizeBytes: number;
    downloads: number;
    downloads7Days: number;
    downloads30Days: number;
    featured: boolean;
  };
}

export interface ForgeAuthorRankingItem {
  rank: number;
  authorKey: string;
  publicUid?: number | null;
  displayName: string;
  handle: string;
  avatarUrl?: string | null;
  modCount: number;
  resourceCount: number;
  totalWorks: number;
  featuredCount: number;
  totalDownloads: number;
  downloads7Days: number;
  downloads30Days: number;
  topWorkKind?: string;
  topWorkId?: string;
  topWorkName?: string;
  topWorkDownloads?: number;
}

export interface ForgeRankingPage<T> {
  generatedAt?: string;
  period?: string;
  sort?: string;
  type?: string | null;
  total: number;
  page: number;
  pageSize: number;
  items: T[];
}

export interface ForgeAnnouncementItem {
  id: string;
  title: string;
  content: string;
  level: 'info' | 'warning' | 'success' | 'danger' | string;
  published: boolean;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

// ---------------- Notifications ----------------

export interface ForgeNotificationItem {
  id: number;
  category: string;
  eventType: string;
  severity: 'info' | 'success' | 'warning' | 'danger' | string;
  title: string;
  body: string;
  actionUrl: string;
  entityType: string;
  entityId: string;
  isRead: boolean;
  readAt?: string | null;
  createdAt: string;
}

export interface ForgeNotificationListData {
  total: number;
  unreadCount: number;
  categoryUnreadCounts: Record<string, number>;
  page: number;
  pageSize: number;
  items: ForgeNotificationItem[];
}

// ---------------- Submissions ----------------

export interface ForgeModSubmissionPayloadFields {
  name?: string;
  summary?: string;
  description?: string;
  tags?: string[];
  repositoryUrl?: string;
  license?: string;
  licenseText?: string;
  readme?: string;
  changelog?: string;
  author?: string;
  contact?: string;
  note?: string;
  host?: boolean;
  updateMetadata?: boolean;
  isDll?: boolean;
}

export interface ForgeModInspection {
  modId?: string;
  version?: string;
  sdkVersion?: string;
  permissions?: number;
  platforms?: string[];
  sha256?: string;
  sizeBytes?: number;
  license?: string;
  readme?: string;
}

export interface ForgeModSubmissionDraft {
  id: string;
  status: string;
  sourceKind?: string;
  sourceUrl?: string;
  modId: string;
  version: string;
  packageSize?: number;
  packageSha256?: string;
  isDll?: boolean;
  isUpdate?: boolean;
  isOwner?: boolean;
  versionValid?: boolean;
  versionMessage?: string;
  coverUrl?: string | null;
  warnings?: string[];
  riskFlags?: string[];
  reviewNote?: string;
  modName?: string;
  inspection?: ForgeModInspection;
  prefill?: ForgeModSubmissionPayloadFields;
  payload?: ForgeModSubmissionPayloadFields;
  existingMod?: {
    id: string;
    name?: string;
    summary?: string;
    description?: string;
    author?: string;
    tags?: string[];
    repositoryUrl?: string;
    license?: string;
    readme?: string;
    latestVersion?: string;
    coverUrl?: string | null;
    published?: boolean;
  } | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface ForgeResourcePreviewItem {
  sha256: string;
  url: string;
  width?: number;
  height?: number;
  caption?: string;
  sourcePath?: string;
}

export interface ForgeResourceSubmissionPayloadFields {
  name?: string;
  summary?: string;
  description?: string;
  tags?: string[];
  contentRating?: string;
  repositoryUrl?: string;
  license?: string;
  licenseText?: string;
  readme?: string;
  changelog?: string;
  author?: string;
  contact?: string;
  note?: string;
  gameVersion?: string;
  host?: boolean;
  updateMetadata?: boolean;
}

export interface ForgeResourceSubmissionDraft {
  id: string;
  status: string;
  inspectStatus?: string;
  inspectStage?: string;
  inspectError?: string;
  resourceId: string;
  resourceType: string;
  version: string;
  sourceKind?: string;
  sourceUrl?: string;
  hosted?: boolean;
  packageSize?: number;
  unpackedBytes?: number;
  fileCount?: number;
  packageSha256?: string;
  requiresManual?: boolean;
  machinePassed?: boolean;
  riskFlags?: string[];
  reviewNote?: string;
  resourceName?: string;
  coverUrl?: string | null;
  isUpdate?: boolean;
  versionValid?: boolean;
  previews?: ForgeResourcePreviewItem[];
  payload?: ForgeResourceSubmissionPayloadFields;
  createdAt?: string;
  updatedAt?: string;
}

export interface ForgeResourceUploadProgress {
  active: boolean;
  phase: 'idle' | 'hashing' | 'planning' | 'uploading' | 'completing' | 'inspecting' | 'done' | 'cancelled' | 'error' | string;
  message?: string;
  percent?: number;
  completedSteps?: number;
  totalSteps?: number;
  reusedBytes?: number;
  uploadBytes?: number;
  error?: string;
}

export interface ForgeCpStagedPackage {
  filePath: string;
  fileName: string;
  fileSize: number;
  resourceType: string;
  metadata?: ResourcePackageMetadata | null;
}

export interface ForgeResourceTypeOption {
  type: string;
  displayName?: string;
  description?: string;
  enabled?: boolean;
}

// ---------------- Author Console ----------------

export interface ForgeAnalyticsDayPoint {
  date: string;
  downloads: number;
}

export interface ForgeAuthorOverviewStats {
  generatedAt?: string;
  days: number;
  totalMods: number;
  totalDownloads: number;
  downloadsToday: number;
  downloads7Days: number;
  downloads30Days: number;
  series: ForgeAnalyticsDayPoint[];
}

export interface ForgeAuthorStorageItem {
  resourceId: string;
  name: string;
  type: string;
  hostedVersionCount: number;
  hostedBytes: number;
}

export interface ForgeAuthorStorageQuota {
  quotaBytes: number;
  hostedBytes: number;
  pendingBytes: number;
  totalUsedBytes: number;
  items: ForgeAuthorStorageItem[];
}

export interface ForgeAuthorModSummary {
  id: string;
  name: string;
  summary: string;
  description: string;
  author: string;
  tags: string[];
  repositoryUrl: string;
  license: string;
  published: boolean;
  featured: boolean;
  latestVersion: string;
  versionCount: number;
  downloads: number;
  downloads7Days: number;
  downloads30Days: number;
  commentCount: number;
  updatedAt: string;
  coverUrl?: string | null;
}

export interface ForgeAuthorModVersion {
  version: string;
  url: string;
  hosted: boolean;
  sha256: string;
  sizeBytes: number;
  sdkVersion: string;
  permissions: number;
  platforms: string[];
  changelog: string;
  yanked: boolean;
  publishedAt: string;
  downloads: number;
}

export interface ForgeLocalizedFields {
  name?: string;
  summary?: string;
  description?: string;
  readme?: string;
}

export interface ForgeAuthorModDetail {
  id: string;
  name: string;
  summary: string;
  description: string;
  author: string;
  tags: string[];
  repositoryUrl: string;
  license: string;
  licenseText: string;
  readme: string;
  locales?: Record<string, ForgeLocalizedFields>;
  coverUrl?: string | null;
  featured: boolean;
  published: boolean;
  createdAt: string;
  updatedAt: string;
  downloads: number;
  versions: ForgeAuthorModVersion[];
}

export interface ForgeAuthorResourceSummary {
  id: string;
  type: string;
  typeName: string;
  name: string;
  summary: string;
  description: string;
  author: string;
  tags: string[];
  contentRating: string;
  repositoryUrl: string;
  license: string;
  published: boolean;
  featured: boolean;
  latestVersion: string;
  latestSizeBytes: number;
  latestHosted: boolean;
  versionCount: number;
  downloads: number;
  downloads7Days: number;
  downloads30Days: number;
  commentCount: number;
  updatedAt: string;
  coverUrl?: string | null;
}

export interface ForgeAuthorResourceVersion {
  version: string;
  hosted: boolean;
  externalUrl: string;
  mirrorUrls: string[];
  sha256: string;
  sizeBytes: number;
  fileCount: number;
  gameVersion: string;
  platforms: string[];
  changelog: string;
  yanked: boolean;
  publishedAt: string;
  downloads: number;
}

export interface ForgeAuthorResourceDetail {
  id: string;
  type: string;
  typeName: string;
  name: string;
  summary: string;
  description: string;
  author: string;
  tags: string[];
  contentRating: string;
  repositoryUrl: string;
  license: string;
  licenseText: string;
  readme: string;
  locales?: Record<string, ForgeLocalizedFields>;
  coverUrl?: string | null;
  previews: ForgeResourcePreviewItem[];
  featured: boolean;
  published: boolean;
  createdAt: string;
  updatedAt: string;
  downloads: number;
  versions: ForgeAuthorResourceVersion[];
}

export interface ForgeAuthorWorkStats {
  kind: 'mod' | 'resource';
  id: string;
  days: number;
  totalDownloads: number;
  downloads7Days: number;
  downloads30Days: number;
  series: ForgeAnalyticsDayPoint[];
  versions: Array<{ version: string; publishedAt: string; downloads: number }>;
}

export interface ForgeAuthorCommentItem {
  id: number;
  authorName: string;
  content: string;
  createdAt: string;
}

// ---------------- Webhooks, PATs, Account Profile ----------------

export interface ForgeWebhookEventDef {
  event: string;
  scope: string;
  group: string;
  label: string;
  description: string;
}

export interface ForgeWebhookEndpoint {
  id: string;
  scope: string;
  name: string;
  url: string;
  payloadFormat: string;
  secretPreview: string;
  hasSecret: boolean;
  events: string[];
  enabled: boolean;
  consecutiveFailures: number;
  disabledReason: string;
  lastStatusCode?: number | null;
  lastError: string;
  lastTriggeredAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ForgeWebhookListData {
  maxEndpoints: number;
  items: ForgeWebhookEndpoint[];
  availableEvents: ForgeWebhookEventDef[];
  availableFormats?: string[];
}

export interface ForgeWebhookDelivery {
  id: string;
  endpointId: string;
  eventType: string;
  status: string;
  attemptCount: number;
  maxAttempts: number;
  responseStatus?: number | null;
  responseBodySnippet: string;
  durationMs: number;
  errorMessage: string;
  createdAt: string;
  completedAt?: string | null;
}

export interface ForgeAuthorToken {
  id: number;
  name: string;
  prefix: string;
  scope: ForgePatScope | string;
  clientName: string;
  createdAt: string;
  lastUsedAt?: string | null;
  expiresAt?: string | null;
  revokedAt?: string | null;
}

export interface ForgeCreatedAuthorToken extends ForgeAuthorToken {
  token: string;
}

export interface ForgeAccountProfile {
  publicUid: number;
  displayName: string;
  handle: string;
  bio: string;
  avatarUrl: string;
  hasCustomAvatar: boolean;
  provider: string;
  profileStatus: 'none' | 'approved' | 'pending' | 'rejected' | string;
  rejectReason: string;
  pendingDisplayName: string;
  pendingHandle: string;
  pendingBio: string;
}

export interface ForgeAccountIdentity {
  provider: string;
  login: string;
  displayName: string;
  createdAt: string;
}
