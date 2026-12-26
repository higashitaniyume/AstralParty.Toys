import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Compass,
  FilePlus2,
  KeyRound,
  LayoutDashboard,
  LogIn,
  LogOut,
  Megaphone,
  Send,
  Trophy,
  User,
} from 'lucide-react';
import { post } from '@/bridge/host';
import { useForgeStore } from './forgeStore';
import type { ForgeWorkshopSection } from './forgeTypes';
import { useWorkshopStore } from './workshopStore';
import styles from './Forge.module.css';

interface SectionDef {
  id: ForgeWorkshopSection;
  label: string;
  Icon: typeof Compass;
  requiresAuth?: boolean;
}

const SECTIONS: SectionDef[] = [
  { id: 'browse', label: '发现', Icon: Compass },
  { id: 'rankings', label: '排行榜', Icon: Trophy },
  { id: 'announcements', label: '公告', Icon: Megaphone },
  { id: 'submit', label: '投稿', Icon: Send },
  { id: 'console', label: '作者工作台', Icon: LayoutDashboard, requiresAuth: true },
];

export function ForgeTopBar() {
  const consent = useWorkshopStore((s) => s.consent);
  const openConsentModal = useWorkshopStore((s) => s.openConsentModal);

  const section = useForgeStore((s) => s.section);
  const setSection = useForgeStore((s) => s.setSection);
  const setConsoleTab = useForgeStore((s) => s.setConsoleTab);
  const authenticated = useForgeStore((s) => s.authenticated);
  const user = useForgeStore((s) => s.user);
  const tokenInfo = useForgeStore((s) => s.tokenInfo);
  const unreadCount = useForgeStore((s) => s.unreadCount);
  const openAuthDialog = useForgeStore((s) => s.openAuthDialog);

  const [menuOpen, setMenuOpen] = useState(false);
  const menuWrapRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const selectSection = (next: ForgeWorkshopSection, index?: number) => {
    if (consent !== 'granted' && next !== 'browse') {
      openConsentModal();
      return;
    }
    setSection(next);
    if (typeof index === 'number') {
      tabRefs.current[index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let targetIdx: number | null = null;
    if (e.key === 'ArrowRight') targetIdx = (idx + 1) % SECTIONS.length;
    else if (e.key === 'ArrowLeft') targetIdx = (idx - 1 + SECTIONS.length) % SECTIONS.length;
    else if (e.key === 'Home') targetIdx = 0;
    else if (e.key === 'End') targetIdx = SECTIONS.length - 1;

    if (targetIdx !== null) {
      e.preventDefault();
      // Selection by activation because switching sections fetches remote data
      tabRefs.current[targetIdx]?.focus();
    }
  };

  const openNotifications = () => {
    if (consent !== 'granted') {
      openConsentModal();
      return;
    }
    if (!authenticated) {
      openAuthDialog();
      return;
    }
    setConsoleTab('notifications');
    setSection('console');
  };

  const initials = (user?.displayName || user?.handle || 'U').trim().slice(0, 1).toUpperCase();

  return (
    <div className={styles.forgeTopbar}>
      <div
        className={styles.forgeTablist}
        role="tablist"
        aria-label="Forge 市场视图"
      >
        {SECTIONS.map(({ id, label, Icon }, idx) => {
          const selected = section === id;
          return (
            <button
              key={id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              id={`forge-section-tab-${id}`}
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              className={styles.forgeTab}
              onClick={() => selectSection(id, idx)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
            >
              <Icon size={14} strokeWidth={2} aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      <div className={styles.forgeTopbarRight}>
        {authenticated ? (
          <button
            type="button"
            className={styles.forgeBellBtn}
            aria-label={unreadCount > 0 ? `站内通知，${unreadCount} 条未读` : '站内通知'}
            title="站内通知"
            onClick={openNotifications}
          >
            <Bell size={15} strokeWidth={2} aria-hidden="true" />
            {unreadCount > 0 ? (
              <span className={styles.forgeBadgeDot}>
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            ) : null}
          </button>
        ) : null}

        {authenticated && user ? (
          <div className={styles.forgeAccountWrap} ref={menuWrapRef}>
            <button
              type="button"
              className={styles.forgeAccountPill}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              {user.avatarUrl ? (
                <img src={user.avatarUrl} alt="" className={styles.forgeAvatar} />
              ) : (
                <span className={styles.forgeAvatar} aria-hidden="true">
                  {initials}
                </span>
              )}
              <span>{user.displayName || user.handle || `UID ${user.publicUid}`}</span>
              {tokenInfo?.scope ? (
                <span className={styles.forgeScopePill}>{tokenInfo.scope}</span>
              ) : null}
            </button>

            {menuOpen ? (
              <div className={styles.forgeAccountMenu} role="menu" aria-label="Forge 账号菜单">
                <div className={styles.forgeAccountMenuHead}>
                  <div style={{ fontWeight: 700, fontSize: 13 }}>{user.displayName}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--gp-text-muted)' }}>
                    {user.handle ? `@${user.handle} · ` : ''}UID #{user.publicUid}
                  </div>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  className={styles.forgeAccountMenuItem}
                  onClick={() => {
                    setMenuOpen(false);
                    setConsoleTab('overview');
                    setSection('console');
                  }}
                >
                  <LayoutDashboard size={14} aria-hidden="true" />
                  作者工作台
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={styles.forgeAccountMenuItem}
                  onClick={() => {
                    setMenuOpen(false);
                    setConsoleTab('submissions');
                    setSection('console');
                  }}
                >
                  <FilePlus2 size={14} aria-hidden="true" />
                  我的投稿记录
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={styles.forgeAccountMenuItem}
                  onClick={() => {
                    setMenuOpen(false);
                    setConsoleTab('developer');
                    setSection('console');
                  }}
                >
                  <KeyRound size={14} aria-hidden="true" />
                  Webhook 与 PAT 令牌
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={styles.forgeAccountMenuItem}
                  onClick={() => {
                    setMenuOpen(false);
                    setConsoleTab('account');
                    setSection('console');
                  }}
                >
                  <User size={14} aria-hidden="true" />
                  个人资料与头像
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={`${styles.forgeAccountMenuItem} ${styles.isDanger}`}
                  onClick={() => {
                    setMenuOpen(false);
                    post({ type: 'forgeAuthLogout' });
                  }}
                >
                  <LogOut size={14} aria-hidden="true" />
                  退出登录
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <button
            type="button"
            className="v2-btn primary"
            style={{ height: 32, padding: '0 12px', fontSize: 12.5 }}
            onClick={() => {
              if (consent !== 'granted') {
                openConsentModal();
                return;
              }
              openAuthDialog();
            }}
          >
            <LogIn size={14} aria-hidden="true" />
            登录 Forge
          </button>
        )}
      </div>
    </div>
  );
}
