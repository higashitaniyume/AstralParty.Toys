import { useEffect, type ReactNode } from 'react';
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
import { SkinsCutinTab } from './SkinsCutinTab';
import { SkinsFontsTab } from './SkinsFontsTab';
import { SkinsHomeBgTab } from './SkinsHomeBgTab';
import { SkinsOverviewTab } from './SkinsOverviewTab';
import { SkinsResourceTab } from './SkinsResourceTab';
import { SkinsSkinChanceTab } from './SkinsSkinChanceTab';
import { useSkinsStore, type SkinsTabId } from './skinsStore';
import './skins.css';

const OVERVIEW_TABS: ReadonlyArray<readonly [SkinsTabId, string, () => ReactNode]> = [
  ['overview', '概览', () => <NavSkinsIcon />],
];

const MARKET_TABS: ReadonlyArray<readonly [SkinsTabId, string, () => ReactNode]> = [
  ['cards', '卡面', () => <PlayingCardsIcon />],
  ['audio', '音效皮肤', () => <GraphicEqIcon />],
  ['characters', '角色皮肤', () => <NavAccountIcon />],
  ['homebg', '主页背景', () => <NavHomeIcon />],
  ['resource', 'Bundle 包', () => <FolderZipIcon />],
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

export function SkinsPage() {
  const navigate = useAppStore((s) => s.navigate);
  const tab = useSkinsStore((s) => s.tab);
  const setTab = useSkinsStore((s) => s.setTab);

  useEffect(() => {
    setTab(useSkinsStore.getState().tab);
  }, [setTab]);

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
        <span>{label}</span>
      </button>
    );
  };

  return (
    <div className="v2-page v2-page-wide v2-skins-page">
      <div className="v2-settings-layout">
        <nav className="v2-settings-side" role="tablist" aria-orientation="vertical" aria-label="自定义分类">
          {OVERVIEW_TABS.map(renderTabButton)}
          <div className="v2-side-label">资源与皮肤</div>
          {MARKET_TABS.map(renderTabButton)}
          <div className="v2-side-label">游戏外观设置</div>
          {APPEARANCE_TABS.map(renderTabButton)}
          <div className="v2-side-label">Toys 自定义</div>
          {TOYS_TABS.map(renderTabButton)}
          <div className="v2-side-label">制作工具</div>
          {TOOLS_TABS.map(renderTabButton)}
        </nav>

        <div className="v2-settings-main" key={tab}>
          {tab === 'overview' ? (
            <SkinsOverviewTab onManageGames={onManageGames} />
          ) : tab === 'cards' ? (
            <SkinsCardsTab onManageGames={onManageGames} />
          ) : tab === 'audio' ? (
            <SkinsAudioTab onManageGames={onManageGames} />
          ) : tab === 'resource' ? (
            <SkinsResourceTab onManageGames={onManageGames} />
          ) : tab === 'fonts' ? (
            <SkinsFontsTab onManageGames={onManageGames} />
          ) : tab === 'homebg' ? (
            <SkinsHomeBgTab onManageGames={onManageGames} />
          ) : tab === 'skinchance' ? (
            <SkinsSkinChanceTab onManageGames={onManageGames} />
          ) : tab === 'characters' ? (
            <SkinsCharactersTab onManageGames={onManageGames} />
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
