import { Fragment, type ComponentType, type SVGProps } from 'react';
import { useI18n } from '@/i18n/context';
import type { PageId, SidebarPageId } from '@/bridge/protocol';
import { useReducedMotion } from '@/hooks/useMotion';
import { SIDEBAR_ITEMS, useAppStore } from '@/stores/appStore';
import { Tooltip } from '@/ui/Tooltip';
import {
  MoonIcon,
  NavAccountIcon,
  NavDevicesIcon,
  NavHomeIcon,
  NavHubIcon,
  NavModsIcon,
  NavProfilesIcon,
  NavReplaysIcon,
  NavSettingsIcon,
  NavSkinsIcon,
  NavSpeedhackIcon,
  NavWorkshopIcon,
  SunIcon,
} from '@/ui/icons';

type SvgIcon = ComponentType<SVGProps<SVGSVGElement>>;

interface NavGroupItem {
  page: SidebarPageId;
  i18nKey: string;
  fallback: string;
  Icon: SvgIcon;
}

const NAV_GROUPS: ReadonlyArray<ReadonlyArray<NavGroupItem>> = [
  [
    { page: 'home', i18nKey: 'nav.home', fallback: '概览', Icon: NavHomeIcon },
    { page: 'tools', i18nKey: 'nav.replays', fallback: '回放', Icon: NavReplaysIcon },
    { page: 'speedhack', i18nKey: 'nav.speedhack', fallback: '变速', Icon: NavSpeedhackIcon },
  ],
  [
    { page: 'mods', i18nKey: 'nav.mods', fallback: '模组', Icon: NavModsIcon },
    { page: 'workshop', i18nKey: 'nav.workshop', fallback: '市场', Icon: NavWorkshopIcon },
    { page: 'skins', i18nKey: 'nav.skins', fallback: '自定义', Icon: NavSkinsIcon },
  ],
  [
    { page: 'profiles', i18nKey: 'nav.profiles', fallback: '游戏多开', Icon: NavProfilesIcon },
    { page: 'account', i18nKey: 'nav.account', fallback: '我的账号', Icon: NavAccountIcon },
    { page: 'hub', i18nKey: 'nav.hub', fallback: '组队大厅', Icon: NavHubIcon },
    { page: 'devices', i18nKey: 'nav.devices', fallback: '移动设备', Icon: NavDevicesIcon },
  ],
];

const DESC_BY_PAGE = new Map(SIDEBAR_ITEMS.map((item) => [item.page, item.desc]));

export function Sidebar() {
  const { t, ts } = useI18n();
  const currentPage = useAppStore((s) => s.currentPage);
  const hiddenSidebarPages = useAppStore((s) => s.hiddenSidebarPages);
  const theme = useAppStore((s) => s.theme);
  const themeCooling = useAppStore((s) => s.themeCooling);
  const navigate = useAppStore((s) => s.navigate);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const reducedMotion = useReducedMotion();

  const hiddenSet = new Set(hiddenSidebarPages);
  const activePage: PageId =
    currentPage === 'workshopDetail' || currentPage === 'workshopAuthor' ? 'workshop' : currentPage;
  const isLight = theme === 'light';
  const nextThemeLabel = ts(isLight ? '深色' : '浅色');
  const themeTitle = ts(isLight ? '切换到深色模式' : '切换到浅色模式');
  const settingsLabel = t('nav.settings') !== 'nav.settings' ? t('nav.settings') : ts('系统设置');

  const visibleGroups = NAV_GROUPS.map((group) =>
    group.filter((item) => !hiddenSet.has(item.page)),
  ).filter((group) => group.length > 0);

  return (
    <nav className="nav-breadcrumbs" aria-label={ts('主导航')}>
      {visibleGroups.map((group, groupIdx) => (
        <Fragment key={`group-${groupIdx}`}>
          {groupIdx > 0 ? <div className="nav-sep" role="separator" /> : null}
          {group.map(({ page, i18nKey, fallback, Icon }) => {
            const label = t(i18nKey) !== i18nKey ? t(i18nKey) : ts(fallback);
            const desc = DESC_BY_PAGE.get(page);
            return (
              <Tooltip
                key={page}
                side="right"
                content={label}
                description={desc ? ts(desc) : undefined}
              >
                <button
                  type="button"
                  className={`nav-crumb-btn${activePage === page ? ' active' : ''}`}
                  data-page={page}
                  onClick={() => navigate(page)}
                >
                  <Icon className="nav-ico" />
                  <span>{label}</span>
                </button>
              </Tooltip>
            );
          })}
        </Fragment>
      ))}

      <Tooltip side="right" content={themeTitle}>
        <button
          id="v2ThemeBtn"
          type="button"
          className={`v2-theme-btn${themeCooling ? ' cooling' : ''}`}
          aria-label={themeTitle}
          onClick={() => toggleTheme(reducedMotion)}
        >
          {isLight ? <MoonIcon /> : <SunIcon />}
          <span>{nextThemeLabel}</span>
        </button>
      </Tooltip>

      <Tooltip
        side="right"
        content={settingsLabel}
        description={ts('游戏目录、界面动画、日志、存储清理与版本信息')}
      >
        <button
          type="button"
          className={`nav-crumb-btn${activePage === 'settings' ? ' active' : ''}`}
          data-page="settings"
          onClick={() => navigate('settings')}
        >
          <NavSettingsIcon className="nav-ico" />
          <span>{settingsLabel}</span>
        </button>
      </Tooltip>
    </nav>
  );
}
