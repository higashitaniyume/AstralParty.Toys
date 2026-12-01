import { useEffect, useRef, useState } from 'react';
import { Copy, Minus, Square, X } from 'lucide-react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore, type ContextMenuItem } from '@/stores/appStore';
import { Tooltip } from '@/ui/Tooltip';
import {
  BookIcon,
  CheckIcon,
  ChevronDownIcon,
  ExternalLinkIcon,
  FolderIcon,
  PhoneIcon,
  PlusIcon,
  SlidersIcon,
} from '@/ui/icons';

const JUMPS = {
  wiki: {
    name: 'BWiki',
    url: 'https://wiki.biligame.com/starengine/%E9%A6%96%E9%A1%B5',
  },
  github: {
    name: 'GitHub 仓库',
    url: 'https://github.com/higashitaniyume/AstralParty.Toys',
  },
} as const;

type JumpKey = keyof typeof JUMPS;

export function TitleBar() {
  const { ts } = useI18n();
  const appVersion = useAppStore((s) => s.appVersion);
  const gameProfiles = useAppStore((s) => s.gameProfiles);
  const maximized = useAppStore((s) => s.maximized);
  const openContextMenu = useAppStore((s) => s.openContextMenu);
  const navigate = useAppStore((s) => s.navigate);

  const [jumpTip, setJumpTip] = useState<{ key: JumpKey; visible: boolean }>({
    key: 'wiki',
    visible: false,
  });
  const jumpLastRef = useRef<Record<string, number>>({});
  const jumpTimerRef = useRef<number | undefined>(undefined);
  const dragClickRef = useRef({ lastDown: 0, lastX: 0, lastY: 0 });

  useEffect(() => {
    return () => window.clearTimeout(jumpTimerRef.current);
  }, []);

  const targets = (() => {
    if (gameProfiles?.targets?.length) return gameProfiles.targets;
    return (gameProfiles?.profiles ?? []).map((p) => ({
      id: `local:${p.id}`,
      kind: 'local' as const,
      label: p.label,
      subtitle: p.directory,
      editionLabel: p.editionLabel,
      active: Boolean(p.active),
      online: p.directoryExists !== false,
      valid: Boolean(p.valid),
    }));
  })();

  const activeTargetId = gameProfiles?.activeTargetId ?? '';
  const currentTarget = targets.find((t) => t.id === activeTargetId) ?? targets.find((t) => t.active);

  const handleOpenTargetMenu = (anchor: HTMLElement) => {
    if (!targets.length) {
      openContextMenu(anchor, [
        {
          label: ts('添加游戏目录…'),
          icon: <PlusIcon />,
          onSelect: () => post({ type: 'gameProfileBrowse' }),
        },
        {
          label: ts('管理游戏目录…'),
          icon: <SlidersIcon />,
          onSelect: () => navigate('settings', { settingsTab: 'game' }),
        },
      ]);
      return;
    }

    const items: ContextMenuItem[] = targets.map((target) => {
      const isDevice = target.kind === 'mobile';
      const offline = target.online === false;
      const prefix = isDevice ? (offline ? `[${ts('离线')}] ` : '') : `[${target.editionLabel || ''}] `;
      const suffix = !isDevice && offline ? `（${ts('目录不存在')}）` : '';
      return {
        label: `${prefix}${target.label}${suffix}`,
        icon: target.active ? <CheckIcon /> : isDevice ? <PhoneIcon /> : <FolderIcon />,
        onSelect: () => {
          if (!target.active) {
            post({ type: 'targetSetActive', id: target.id });
          }
        },
      };
    });

    const hasMobile = targets.some((t) => t.kind === 'mobile');
    items.push(
      { type: 'separator' },
      {
        label: ts('添加游戏目录…'),
        icon: <PlusIcon />,
        onSelect: () => post({ type: 'gameProfileBrowse' }),
      },
      {
        label: ts('管理游戏目录…'),
        icon: <SlidersIcon />,
        onSelect: () => navigate('settings', { settingsTab: 'game' }),
      },
    );
    if (!hasMobile) {
      items.push({
        label: ts('连接移动设备…'),
        icon: <PhoneIcon />,
        onSelect: () => navigate('devices'),
      });
    }

    openContextMenu(anchor, items);
  };

  const handleJumpClick = (key: JumpKey) => {
    const now = Date.now();
    if (now - (jumpLastRef.current[key] ?? 0) < 500) return;
    jumpLastRef.current[key] = now;
    post({ type: 'openBrowser', url: JUMPS[key].url });
    window.clearTimeout(jumpTimerRef.current);
    setJumpTip({ key, visible: true });
    jumpTimerRef.current = window.setTimeout(() => {
      setJumpTip((prev) => ({ ...prev, visible: false }));
    }, 1500);
  };

  const handleHeaderMouseDown = (e: React.MouseEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const target = e.target as Element | null;
    if (target?.closest('button, a, input, select, textarea, .v2-jump-tip, #brandLogoBtn')) {
      return;
    }
    const now = Date.now();
    const prev = dragClickRef.current;
    const isDbl =
      now - prev.lastDown < 400 &&
      Math.abs(e.screenX - prev.lastX) < 6 &&
      Math.abs(e.screenY - prev.lastY) < 6;
    dragClickRef.current = { lastDown: isDbl ? 0 : now, lastX: e.screenX, lastY: e.screenY };
    e.preventDefault();
    post({ type: isDbl ? 'windowToggleMaximize' : 'windowDrag' });
  };

  const versionText = appVersion?.version ? `v${appVersion.version}` : ts('版本读取中…');
  const commitText = appVersion
    ? appVersion.commit
      ? `· ${appVersion.commit}`
      : `· ${ts('本地构建')}`
    : '';

  const targetLabel = !targets.length
    ? ts('添加游戏目录…')
    : !currentTarget
      ? ts('请选择目标…')
      : currentTarget.kind === 'mobile'
        ? `${currentTarget.online === false ? `（${ts('离线')}）` : ''}${currentTarget.label}`
        : `[${currentTarget.editionLabel || ''}] ${currentTarget.label}`;

  const targetDotClass = !targets.length || currentTarget?.online === false
    ? 'is-offline'
    : currentTarget?.kind === 'mobile'
      ? 'is-mobile'
      : 'is-online';

  return (
    <header className="global-header" onMouseDown={handleHeaderMouseDown}>
      <div
        id="brandLogoBtn"
        className="brand-section"
        role="button"
        tabIndex={0}
        aria-label={ts('查看更新日志（工具箱与加载器）')}
        title={ts('查看更新日志（工具箱与加载器）')}
        onClick={() => post({ type: 'openChangelogModal', tab: 'app' })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            post({ type: 'openChangelogModal', tab: 'app' });
          }
        }}
      >
        <div className="brand-logo brand-logo-img">
          <img src="images/UT_AccountHeadShot_70902.webp" alt="AstralParty Toys" />
        </div>
        <div className="brand-text">
          <h1>ASTRAL PARTY TOYS</h1>
        </div>
      </div>

      <Tooltip side="bottom" content={ts('查看版本与更新日志')}>
        <button
          id="appVersionChip"
          type="button"
          className="app-version-chip"
          onClick={() => post({ type: 'openChangelogModal', tab: 'app' })}
        >
          <span className="app-version-chip-value">{versionText}</span>
          {commitText ? <span className="app-version-chip-commit">{commitText}</span> : null}
        </button>
      </Tooltip>

      <Tooltip
        side="bottom"
        content={currentTarget?.subtitle || ts('切换当前操作的游戏或移动设备')}
      >
        <button
          id="v2GlobalGameBtn"
          type="button"
          data-v2menu=""
          className={`v2-global-game${currentTarget?.kind === 'mobile' ? ' is-device' : ''}`}
          aria-label={ts('切换当前游戏目录（全局）')}
          onClick={(e) => handleOpenTargetMenu(e.currentTarget)}
        >
          <span className={`v2-target-dot ${targetDotClass}`} aria-hidden="true" />
          {!targets.length ? (
            <PlusIcon />
          ) : currentTarget?.kind === 'mobile' ? (
            <PhoneIcon />
          ) : (
            <FolderIcon />
          )}
          <span className="v2-global-game-text">{targetLabel}</span>
          <ChevronDownIcon />
        </button>
      </Tooltip>

      <div className="v2-top-spacer" />

      <div className="v2-top-links">
        {(['wiki', 'github'] as const).map((key) => {
          const item = JUMPS[key];
          const host = new URL(item.url).host;
          const showing = jumpTip.visible && jumpTip.key === key;
          return (
            <div key={key} className="v2-jump">
              <Tooltip side="bottom" content={`${ts('在浏览器打开')} ${item.name}`}>
                <button type="button" className="v2-tb-btn" onClick={() => handleJumpClick(key)}>
                  {key === 'wiki' ? <BookIcon /> : <ExternalLinkIcon />}
                  <span>{key === 'wiki' ? 'WIKI' : 'GitHub'}</span>
                </button>
              </Tooltip>
              <div
                className={`v2-jump-tip done${showing ? ' show' : ''}`}
                role="status"
                aria-live="polite"
              >
                {ts('已在浏览器打开')} {item.name}
                <span className="url">{host}</span>
              </div>
            </div>
          );
        })}
        <div className="v2-tb-sep" />
      </div>

      <div className="v2-winbtns">
        <button
          type="button"
          className="v2-win"
          title={ts('最小化')}
          aria-label={ts('最小化')}
          onClick={() => post({ type: 'windowMinimize' })}
        >
          <Minus size={13} strokeWidth={1.7} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="v2-win"
          title={ts(maximized ? '还原' : '最大化')}
          aria-label={ts(maximized ? '还原' : '最大化')}
          onClick={() => post({ type: 'windowToggleMaximize' })}
        >
          {maximized ? (
            <Copy size={11} strokeWidth={1.7} aria-hidden="true" />
          ) : (
            <Square size={11} strokeWidth={1.7} aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          className="v2-win close"
          title={ts('关闭')}
          aria-label={ts('关闭')}
          onClick={() => post({ type: 'windowClose' })}
        >
          <X size={13} strokeWidth={1.7} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
