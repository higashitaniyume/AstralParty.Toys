import { useEffect, useState, type ReactNode } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import {
  FilmIcon,
  FontDownloadIcon,
  FolderZipIcon,
  GraphicEqIcon,
  NavAccountIcon,
  NavHomeIcon,
  NavSkinsIcon,
  NavWorkshopIcon,
  PlayingCardsIcon,
  WallpaperIcon,
} from '@/ui/icons';
import { SkinsAudioTab } from './SkinsAudioTab';
import { SkinsBackgroundTab } from './SkinsBackgroundTab';
import { SkinsCardsTab } from './SkinsCardsTab';
import { SkinsCharactersTab } from './SkinsCharactersTab';
import { SkinsContentPatcherTab } from './SkinsContentPatcherTab';
import { SkinsCutinTab } from './SkinsCutinTab';
import { SkinsFontsTab } from './SkinsFontsTab';
import { SkinsHomeBgTab } from './SkinsHomeBgTab';
import { SkinsOverviewTab } from './SkinsOverviewTab';
import { SkinsResourceTab } from './SkinsResourceTab';
import { SkinsSkinChanceTab } from './SkinsSkinChanceTab';
import { useSkinsStore, type SkinsTabId } from './skinsStore';
import styles from './SkinsLayout.module.css';

const OVERVIEW_TABS: ReadonlyArray<readonly [SkinsTabId, string, () => ReactNode]> = [
  ['overview', '概览', () => <NavSkinsIcon />],
];

const RESOURCE_TABS: ReadonlyArray<readonly [SkinsTabId, string, () => ReactNode]> = [
  ['contentPatcher', 'Content Patcher', () => <PlayingCardsIcon />],
  ['homebg', '主页背景', () => <NavHomeIcon />],
  ['resource', 'Bundle 包', () => <FolderZipIcon />],
];

const LEGACY_TABS: ReadonlyArray<readonly [SkinsTabId, string, () => ReactNode]> = [
  ['cards', '旧版卡面', () => <PlayingCardsIcon />],
  ['characters', '旧版角色皮肤', () => <NavAccountIcon />],
  ['audio', '旧版音效', () => <GraphicEqIcon />],
];

const APPEARANCE_TABS: ReadonlyArray<readonly [SkinsTabId, string, () => ReactNode]> = [
  ['fonts', '字体', () => <FontDownloadIcon />],
  ['skinchance', '战损立绘', () => <NavWorkshopIcon />],
];

const TOYS_TABS: ReadonlyArray<readonly [SkinsTabId, string, () => ReactNode]> = [
  ['background', '窗口背景', () => <WallpaperIcon />],
];

const TOOLS_TABS: ReadonlyArray<readonly [SkinsTabId, string, () => ReactNode]> = [
  ['cutin', '技能切入生成', () => <FilmIcon />],
];

const LEGACY_TAB_IDS = new Set<SkinsTabId>(['cards', 'characters', 'audio']);

export function SkinsPage() {
  const { ts } = useI18n();
  const navigate = useAppStore((s) => s.navigate);
  const tab = useSkinsStore((s) => s.tab);
  const selectTab = useSkinsStore((s) => s.setTab);
  const [legacyOpen, setLegacyOpen] = useState(() => LEGACY_TAB_IDS.has(tab));

  useEffect(() => {
    const initial = useSkinsStore.getState().tab;
    if (initial !== 'contentPatcher') selectTab(initial);
  }, [selectTab]);

  // 首次进入由内容包页携带 onPageOpen 请求，重复点击当前标签仍刷新列表。
  const setTab = (id: SkinsTabId) => {
    if (id === 'contentPatcher' && tab === id) post({ type: 'cpGetOverview' });
    else selectTab(id);
  };

  useEffect(() => {
    if (LEGACY_TAB_IDS.has(tab)) setLegacyOpen(true);
  }, [tab]);

  const onManageGames = () => navigate('settings');

  const renderTabButton = ([id, label, icon]: readonly [SkinsTabId, string, () => ReactNode]) => {
    const active = tab === id;
    return (
      <button
        key={id}
        type="button"
        role="tab"
        aria-selected={active}
        className={`v2-side-tab ${active ? 'on' : ''}`}
        onClick={() => setTab(id)}
      >
        {icon()}
        <span>{ts(label)}</span>
      </button>
    );
  };

  return (
    <div className={`v2-page v2-page-wide ${styles.v2SkinsPage}`}>
      <div className="v2-settings-layout">
        <nav className="v2-settings-side" role="tablist" aria-orientation="vertical" aria-label={ts('自定义分类')}>
          {OVERVIEW_TABS.map(renderTabButton)}
          <div className="v2-side-label">{ts('资源与皮肤')}</div>
          {RESOURCE_TABS.map(renderTabButton)}
          <details
            className={styles.v2SideDisclosure}
            open={legacyOpen}
            onToggle={(e) => setLegacyOpen((e.currentTarget as HTMLDetailsElement).open)}
          >
            <summary className={styles.v2SideSummary}>{ts('旧版皮肤（兼容）')}</summary>
            <div className={styles.v2SideDisclosureBody}>{LEGACY_TABS.map(renderTabButton)}</div>
          </details>
          <div className="v2-side-label">{ts('游戏外观设置')}</div>
          {APPEARANCE_TABS.map(renderTabButton)}
          <div className="v2-side-label">{ts('Toys 自定义')}</div>
          {TOYS_TABS.map(renderTabButton)}
          <div className="v2-side-label">{ts('制作工具')}</div>
          {TOOLS_TABS.map(renderTabButton)}
        </nav>

        <div className="v2-settings-main" key={tab}>
          {tab === 'overview' ? (
            <SkinsOverviewTab onManageGames={onManageGames} />
          ) : tab === 'contentPatcher' ? (
            <SkinsContentPatcherTab onManageGames={onManageGames} />
          ) : tab === 'cards' ? (
            <SkinsCardsTab onManageGames={onManageGames} />
          ) : tab === 'audio' ? (
            <SkinsAudioTab onManageGames={onManageGames} />
          ) : tab === 'characters' ? (
            <SkinsCharactersTab onManageGames={onManageGames} />
          ) : tab === 'resource' ? (
            <SkinsResourceTab onManageGames={onManageGames} />
          ) : tab === 'fonts' ? (
            <SkinsFontsTab onManageGames={onManageGames} />
          ) : tab === 'homebg' ? (
            <SkinsHomeBgTab onManageGames={onManageGames} />
          ) : tab === 'skinchance' ? (
            <SkinsSkinChanceTab onManageGames={onManageGames} />
          ) : tab === 'cutin' ? (
            <SkinsCutinTab onManageGames={onManageGames} />
          ) : (
            <SkinsBackgroundTab onManageGames={onManageGames} />
          )}
        </div>
      </div>
    </div>
  );
}
