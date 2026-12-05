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
import { SkinsBackgroundTab } from './SkinsBackgroundTab';
import { SkinsCpAudioTab } from './SkinsCpAudioTab';
import { SkinsCpCardsTab } from './SkinsCpCardsTab';
import { SkinsCpCharactersTab } from './SkinsCpCharactersTab';
import { SkinsCpOverviewTab } from './SkinsCpOverviewTab';
import { SkinsCutinTab } from './SkinsCutinTab';
import { SkinsFontsTab } from './SkinsFontsTab';
import { SkinsHomeBgTab } from './SkinsHomeBgTab';
import { SkinsResourceTab } from './SkinsResourceTab';
import { SkinsSkinChanceTab } from './SkinsSkinChanceTab';
import { useSkinsStore, type SkinsTabId } from './skinsStore';
import './skins.css';

const CONTENT_PATCHER_TABS: ReadonlyArray<readonly [SkinsTabId, string, () => ReactNode]> = [
  ['overview', '概览', () => <NavSkinsIcon />],
  ['cards', '卡面皮肤', () => <PlayingCardsIcon />],
  ['characters', '角色皮肤', () => <NavAccountIcon />],
  ['audio', '音效', () => <GraphicEqIcon />],
];

const OTHER_RESOURCE_TABS: ReadonlyArray<readonly [SkinsTabId, string, () => ReactNode]> = [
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
          <div className="v2-side-label">Content Patcher</div>
          {CONTENT_PATCHER_TABS.map(renderTabButton)}
          <div className="v2-side-label">其他游戏资源</div>
          {OTHER_RESOURCE_TABS.map(renderTabButton)}
          <div className="v2-side-label">游戏外观设置</div>
          {APPEARANCE_TABS.map(renderTabButton)}
          <div className="v2-side-label">Toys 自定义</div>
          {TOYS_TABS.map(renderTabButton)}
          <div className="v2-side-label">制作工具</div>
          {TOOLS_TABS.map(renderTabButton)}
        </nav>

        <div className="v2-settings-main" key={tab}>
          {tab === 'overview' ? (
            <SkinsCpOverviewTab onManageGames={onManageGames} />
          ) : tab === 'cards' ? (
            <SkinsCpCardsTab onManageGames={onManageGames} />
          ) : tab === 'characters' ? (
            <SkinsCpCharactersTab onManageGames={onManageGames} />
          ) : tab === 'audio' ? (
            <SkinsCpAudioTab onManageGames={onManageGames} />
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
