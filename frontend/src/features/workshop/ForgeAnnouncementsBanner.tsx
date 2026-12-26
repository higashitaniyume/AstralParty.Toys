import { useEffect, useState } from 'react';
import { Megaphone, Pin, X } from 'lucide-react';
import { post } from '@/bridge/host';
import { useAppStore } from '@/stores/appStore';
import { useForgeStore } from './forgeStore';
import type { ForgeAnnouncementItem } from './forgeTypes';
import { useWorkshopStore } from './workshopStore';
import styles from './Forge.module.css';

const DISMISSED_KEY = 'forge_dismissed_announcements_v1';

function readDismissed(): Set<string> {
  try {
    const raw = sessionStorage.getItem(DISMISSED_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

function saveDismissed(set: Set<string>): void {
  try {
    sessionStorage.setItem(DISMISSED_KEY, JSON.stringify([...set].slice(-50)));
  } catch {
    // ignore storage errors
  }
}

function dismissToken(item: ForgeAnnouncementItem): string {
  return `${item.id}:${item.updatedAt || item.createdAt || ''}`;
}

function levelInfo(level: string): { label: string; bannerCls: string; badgeCls: string } {
  switch (level) {
    case 'important':
    case 'danger':
      return {
        label: '重要',
        bannerCls: styles.isImportant ?? '',
        badgeCls: styles.isDanger ?? '',
      };
    case 'warning':
      return {
        label: '提醒',
        bannerCls: styles.isWarning ?? '',
        badgeCls: styles.isPending ?? '',
      };
    case 'success':
      return {
        label: '公告',
        bannerCls: styles.isSuccess ?? '',
        badgeCls: styles.isSuccess ?? '',
      };
    default:
      return {
        label: '公告',
        bannerCls: styles.isInfo ?? '',
        badgeCls: styles.isChanges ?? '',
      };
  }
}

export interface ForgeAnnouncementsBannerProps {
  /** Hide banner when already viewing the full Announcements tab inside WorkshopPage. */
  hideWhenInAnnouncementsTab?: boolean;
}

export function ForgeAnnouncementsBanner({
  hideWhenInAnnouncementsTab = false,
}: ForgeAnnouncementsBannerProps) {
  const navigate = useAppStore((s) => s.navigate);
  const consent = useWorkshopStore((s) => s.consent);

  const section = useForgeStore((s) => s.section);
  const setSection = useForgeStore((s) => s.setSection);
  const announcements = useForgeStore((s) => s.announcements);
  const announcementsLoaded = useForgeStore((s) => s.announcementsLoaded);
  const announcementsLoading = useForgeStore((s) => s.announcementsLoading);
  const setAnnouncementsLoading = useForgeStore((s) => s.setAnnouncementsLoading);

  const [dismissed, setDismissed] = useState<Set<string>>(() => readDismissed());

  useEffect(() => {
    if (consent !== 'granted' || announcementsLoaded || announcementsLoading) return;
    setAnnouncementsLoading(true);
    post({ type: 'forgeAnnouncements' });
  }, [consent, announcementsLoaded, announcementsLoading, setAnnouncementsLoading]);

  if (consent !== 'granted') return null;
  if (hideWhenInAnnouncementsTab && section === 'announcements') return null;

  const visible = announcements.filter((item) => !dismissed.has(dismissToken(item)));
  const current = visible[0];
  if (!current) return null;

  const meta = levelInfo(current.level);

  const openAnnouncements = () => {
    setSection('announcements');
    navigate('workshop');
  };

  const handleDismiss = () => {
    const next = new Set(dismissed);
    next.add(dismissToken(current));
    setDismissed(next);
    saveDismissed(next);
  };

  return (
    <div className={styles.forgeAnnBannerWrap}>
      <div className={`${styles.forgeAnnBanner} ${meta.bannerCls}`} role="region" aria-label="站点置顶公告">
        <div className={styles.forgeAnnBannerMain}>
          <Megaphone size={14} className={styles.forgeAnnBannerIcon} aria-hidden="true" />
          {current.pinned ? (
            <Pin size={12} className={styles.forgeAnnBannerPin} aria-hidden="true" />
          ) : null}
          <span className={`${styles.forgeStatusBadge} ${meta.badgeCls}`}>{meta.label}</span>
          <button
            type="button"
            className={styles.forgeAnnBannerTitle}
            title={current.title}
            onClick={openAnnouncements}
          >
            {current.title}
          </button>
        </div>

        <div className={styles.forgeAnnBannerActions}>
          <button
            type="button"
            className={styles.forgeAnnBannerLink}
            onClick={openAnnouncements}
          >
            {announcements.length > 1 ? `全部 ${announcements.length} 条公告 →` : '查看公告 →'}
          </button>
          <button
            type="button"
            className="v2-icon-btn"
            style={{ width: 24, height: 24 }}
            aria-label="关闭此公告"
            title="本次会话隐藏此公告"
            onClick={handleDismiss}
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
