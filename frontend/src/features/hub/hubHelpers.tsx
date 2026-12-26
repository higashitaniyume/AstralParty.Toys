import { post } from '@/bridge/host';
import { assetUrl, hubAvatarUrl } from '@/bridge/virtualUrl';
import { useAppStore } from '@/stores/appStore';
import { useHubStore } from './hubStore';
import styles from './Hub.module.css';

export function resolveSafeHubImage(raw: string | undefined | null): string {
  if (!raw) return '';
  if (raw.startsWith('https://hubavatars.aspatoys.hiynet.localhost/')) return raw;
  if (raw.startsWith('https://assets.aspatoys.hiynet.localhost/')) return raw;
  if (/^https:\/\/materials\d+\.aspatoys\.hiynet\.localhost\//.test(raw)) return raw;
  if (raw.startsWith('/api/hub/avatars/')) return hubAvatarUrl(raw);
  return assetUrl(raw);
}

export function formatHubTime(tsMsOrSec: number | undefined | null): string {
  if (!tsMsOrSec || !Number.isFinite(tsMsOrSec)) return '—';
  const ms = tsMsOrSec < 1_000_000_000_000 ? tsMsOrSec * 1000 : tsMsOrSec;
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return String(tsMsOrSec);
  }
}

export function formatShortClock(tsMsOrSec: number | undefined | null): string {
  if (!tsMsOrSec || !Number.isFinite(tsMsOrSec)) return '';
  const ms = tsMsOrSec < 1_000_000_000_000 ? tsMsOrSec * 1000 : tsMsOrSec;
  try {
    return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return '';
  }
}

export function regionDisplayLabel(region: string | undefined, ts: (s: string) => string): string {
  if (region === 'int' || region === 'abroad' || region === 'global') return ts('国际服');
  return ts('国服');
}

export function roomStatusBadge(status: string | undefined, ts: (s: string) => string) {
  switch (status) {
    case 'launching':
      return { cls: 'gold', label: ts('房主开房中') };
    case 'in_game':
    case 'playing':
      return { cls: 'pink', label: ts('对局中') };
    case 'finished':
      return { cls: '', label: ts('已结束') };
    default:
      return { cls: 'green', label: ts('招募中') };
  }
}

export function memberGameStateText(state: string | undefined, ts: (s: string) => string): string {
  switch (state) {
    case 'in_game':
      return ts('已在游戏房内');
    case 'joining':
      return ts('正在自动进房…');
    case 'join_failed':
      return ts('进房失败');
    default:
      return ts('待命');
  }
}

export function HubAvatar({
  src,
  name,
  className = styles.hubAvatar,
  onContextMenu,
  onClick,
  title,
}: {
  src?: string | null;
  name?: string | null;
  className?: string;
  onContextMenu?: (e: React.MouseEvent<HTMLElement>) => void;
  onClick?: (e: React.MouseEvent<HTMLElement>) => void;
  title?: string;
}) {
  const safe = resolveSafeHubImage(src);
  const initial = (name || '?').trim().slice(0, 1).toUpperCase() || '?';
  if (safe) {
    return (
      <img
        src={safe}
        alt={name || ''}
        className={className}
        title={title}
        onContextMenu={onContextMenu}
        onClick={onClick}
      />
    );
  }
  return (
    <span
      className={className}
      title={title}
      onContextMenu={onContextMenu}
      onClick={onClick}
    >
      {initial}
    </span>
  );
}

export function triggerInspectPlayer(info: {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  activeUid?: string;
  region?: string;
}) {
  const hub = useHubStore.getState();
  hub.startInspectProfile(info);
  post({
    type: 'hubInspectProfile',
    userId: info.userId,
    region: info.region || hub.region || 'cn',
    uid: info.activeUid || '',
  });
}

export function openMemberContextMenu(
  anchor: HTMLElement,
  member: {
    userId: string;
    displayName: string;
    avatarUrl?: string;
    activeUid?: string;
    region?: string;
  },
  ts: (s: string) => string,
) {
  useAppStore.getState().openContextMenu(anchor, [
    {
      label: `${ts('查成分')} · ${member.displayName || member.userId}`,
      onSelect: () => triggerInspectPlayer(member),
    },
    ...(member.userId
      ? [
          {
            label: ts('查看完整名片页'),
            onSelect: () => {
              useAppStore.getState().navigate('hub');
              useHubStore.getState().setTab('profile');
              post({ type: 'hubViewProfile', userId: member.userId });
            },
          },
        ]
      : []),
    ...(member.activeUid
      ? [
          {
            label: `${ts('复制 UID')} (${member.activeUid})`,
            onSelect: () => {
              navigator.clipboard?.writeText(member.activeUid || '');
              useAppStore.getState().showToast(ts('已复制游戏 UID'));
            },
          },
        ]
      : []),
  ]);
}
