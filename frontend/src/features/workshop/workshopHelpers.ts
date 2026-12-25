import type { WorkshopAuthorRef, WorkshopItem, WorkshopProgress } from './workshopStore';

export const FORGE_HOME_URL = 'https://forge.hiynet.com';
export const FORGE_TERMS_URL = 'https://forge.hiynet.com/terms';
export const FORGE_PRIVACY_URL = 'https://forge.hiynet.com/privacy';

const VOTER_KEY = 'forge.voter';

export function ensureVoterId(): string {
  try {
    let val = localStorage.getItem(VOTER_KEY) || '';
    if (!val) {
      val =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(VOTER_KEY, val);
    }
    return val;
  } catch {
    return 'anon';
  }
}

export function authorSlugFor(owner?: WorkshopAuthorRef | null): string {
  if (!owner) return '';
  const handle = String(owner.handle || '').trim();
  if (handle) return handle;
  const uid = Number(owner.publicUid || 0);
  return uid > 0 ? String(uid) : '';
}

export function authorUrl(
  baseUrl: string,
  slug: string,
  fallbackUrl?: string,
): string {
  const base = String(baseUrl || fallbackUrl || 'https://forge.hiynet.com').replace(/\/+$/, '');
  const cleanSlug = String(slug || '').trim();
  if (!/^https?:\/\//i.test(base) || !cleanSlug) return '';
  return `${base}/authors/${encodeURIComponent(cleanSlug)}`;
}

export function formatAuthorByline(
  owner: WorkshopAuthorRef | null | undefined,
  declaredAuthor: string | undefined,
  anonymousFallback: string,
): { primary: string; secondary: string } {
  const accountName = String(owner?.displayName || '').trim();
  const declared = String(declaredAuthor || '').trim();
  if (accountName) {
    if (declared && declared.toLowerCase() !== accountName.toLowerCase()) {
      return { primary: accountName, secondary: declared };
    }
    return { primary: accountName, secondary: '' };
  }
  return { primary: declared || anonymousFallback, secondary: '' };
}

export function formatBytes(bytes?: number): string {
  const val = Number(bytes || 0);
  if (val <= 0) return '—';
  if (val >= 1024 * 1024) return `${(val / 1024 / 1024).toFixed(1)} MB`;
  if (val >= 1024) return `${(val / 1024).toFixed(1)} KB`;
  return `${val} B`;
}

export function formatSpeed(bytesPerSecond?: number): string {
  const val = Number(bytesPerSecond || 0);
  if (!Number.isFinite(val) || val <= 0) return '';
  if (val >= 1024 * 1024) return `${(val / 1024 / 1024).toFixed(1)} MB/s`;
  if (val >= 1024) return `${(val / 1024).toFixed(0)} KB/s`;
  return `${Math.round(val)} B/s`;
}

export function formatDate(value?: string): string {
  if (!value) return '—';
  const tsVal = Date.parse(value);
  if (Number.isNaN(tsVal)) return String(value);
  const d = new Date(tsVal);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function compareVersions(left?: string, right?: string): number {
  const parts = (val?: string) => {
    const out: [number, number, number] = [0, 0, 0];
    String(val || '')
      .split('.')
      .slice(0, 3)
      .forEach((seg, idx) => {
        const parsed = parseInt(seg, 10);
        if (idx < 3) out[idx] = Number.isFinite(parsed) ? parsed : 0;
      });
    return out;
  };
  const a = parts(left);
  const b = parts(right);
  for (let i = 0; i < 3; i++) {
    if (a[i]! !== b[i]!) return a[i]! > b[i]! ? 1 : -1;
  }
  return 0;
}

const PERMISSION_LABELS: ReadonlyArray<readonly [number, string]> = [
  [1, 'workshop.perm_state'],
  [2, 'workshop.perm_action'],
  [4, 'workshop.perm_speed'],
  [8, 'workshop.perm_files'],
  [16, 'workshop.perm_modify'],
  [32, 'workshop.perm_camera'],
  [64, 'workshop.perm_input'],
  [128, 'workshop.perm_ui'],
  [256, 'workshop.perm_file_system'],
  [512, 'workshop.perm_network'],
  [1024, 'workshop.perm_debug'],
];

export function describePermissions(
  mask: number | undefined,
  t: (k: string) => string,
): string[] {
  if (!mask) return [];
  return PERMISSION_LABELS.filter(([bit]) => (mask & bit) !== 0).map(([, key]) => t(key));
}

export function describePlatforms(
  platforms: string[] | undefined,
  t: (k: string) => string,
): string {
  const declared = Array.isArray(platforms) ? platforms : [];
  const known: string[] = [];
  for (const raw of declared) {
    const val = String(raw || '').trim().toLowerCase();
    if ((val === 'windows' || val === 'android') && !known.includes(val)) known.push(val);
  }
  if (known.length !== 1) return '';
  return known[0] === 'windows'
    ? t('workshop.platform_windows_only')
    : t('workshop.platform_android_only');
}

export function actionForItem(
  item: WorkshopItem,
  catalog: 'mods' | 'resources',
  t: (k: string, params?: Record<string, string | number>) => string,
  isMobileTarget = false,
): { label: string; disabled?: boolean; install?: boolean; version?: string; upgrade?: boolean } {
  const installed = item.installedVersion || '';
  const latest = item.latestVersion || '';

  if (catalog === 'resources') {
    if (isMobileTarget && item.isMobileSupported === false) {
      return {
        label: '暂不支持移动设备',
        disabled: true,
      };
    }
    if (!installed) {
      return {
        label: t('workshop.install_version', { version: latest }),
        install: true,
        version: latest,
      };
    }
    if (compareVersions(installed, latest) < 0) {
      return {
        label: t('workshop.update_version', { version: latest }),
        install: true,
        version: latest,
        upgrade: true,
      };
    }
    return {
      label: t('workshop.reinstall_version', { version: installed }),
      install: true,
      version: latest,
    };
  }

  if (item.builtIn) {
    return { label: t('workshop.builtin'), disabled: true };
  }
  if (!installed) {
    return {
      label: t('workshop.install_version', { version: latest }),
      install: true,
      version: latest,
    };
  }
  if (compareVersions(installed, latest) < 0) {
    return {
      label: t('workshop.update_version', { version: latest }),
      install: true,
      version: latest,
      upgrade: true,
    };
  }
  return { label: t('workshop.installed_version', { version: installed }), disabled: true };
}

export function formatProgressDetail(
  progress: WorkshopProgress | null,
  t: (k: string, params?: Record<string, string | number>) => string,
): string {
  if (!progress) return t('workshop.preparing');
  if (progress.phase === 'prepare') return t('workshop.preparing');
  if (progress.phase === 'verify') return t('workshop.verifying');
  if (progress.phase === 'install' || progress.phase === 'device') {
    return progress.message || t('workshop.installing');
  }
  const parts: string[] = [];
  if (typeof progress.percent === 'number') {
    parts.push(t('workshop.downloading_percent', { percent: progress.percent }));
  } else {
    parts.push(t('workshop.downloading'));
  }
  const received = Number(progress.receivedBytes || 0);
  const total = Number(progress.totalBytes || 0);
  if (received > 0 && total > 0) {
    parts.push(`${formatBytes(received)} / ${formatBytes(total)}`);
  } else if (received > 0) {
    parts.push(formatBytes(received));
  }
  const speed = formatSpeed(progress.bytesPerSecond);
  if (speed) parts.push(speed);
  if ((progress.activeThreads ?? 0) > 1) {
    parts.push(t('workshop.threads_badge', { count: progress.activeThreads! }));
  }
  if (progress.resumed) parts.push(t('workshop.resumed_badge'));
  return parts.join(' · ');
}

export function externalUrl(value?: string): string {
  const text = String(value || '').trim();
  return /^https?:\/\//i.test(text) ? text : '';
}

export function commentUrl(
  baseUrl: string,
  id: string,
  kind: 'mod' | 'resource',
  fallbackUrl?: string,
): string {
  const base = String(baseUrl || fallbackUrl || 'https://forge.hiynet.com').replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base) || !id) return '';
  return `${base}/${kind === 'resource' ? 'resources' : 'mods'}/${encodeURIComponent(id)}#comments`;
}

export function formatAttributes(attrs?: Record<string, unknown>): string[] {
  if (!attrs || typeof attrs !== 'object') return [];
  const pills: string[] = [];
  if (attrs.cardCount) pills.push(`${String(attrs.cardCount)} 张卡面`);
  if (attrs.hasAnimation) pills.push('含动态卡面');
  if (attrs.heroId) pills.push(`角色 #${String(attrs.heroId)}`);
  if (attrs.isScheme) pills.push('完整方案包');
  if (attrs.audioCount) pills.push(`${String(attrs.audioCount)} 条音效`);
  if (attrs.hasVideo) pills.push('动态视频');
  if (attrs.hasImage) pills.push('静态图片');
  if (attrs.width && attrs.height) pills.push(`${String(attrs.width)}×${String(attrs.height)}`);
  if (attrs.bundleCount) pills.push(`${String(attrs.bundleCount)} 个 Bundle`);
  return pills;
}
