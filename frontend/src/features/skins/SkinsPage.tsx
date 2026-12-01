import { useEffect, type ReactNode } from 'react';
import { useAppStore } from '@/stores/appStore';
import {
  FontDownloadIcon,
  FolderZipIcon,
  GraphicEqIcon,
  NavAccountIcon,
  NavHomeIcon,
  NavWorkshopIcon,
  PlayingCardsIcon,
  WallpaperIcon,
} from '@/ui/icons';
import { SkinsAudioTab } from './SkinsAudioTab';
import { SkinsBackgroundTab } from './SkinsBackgroundTab';
import { SkinsCardsTab } from './SkinsCardsTab';
import { SkinsCharactersTab } from './SkinsCharactersTab';
import { SkinsFontsTab } from './SkinsFontsTab';
import { SkinsHomeBgTab } from './SkinsHomeBgTab';
import { SkinsResourceTab } from './SkinsResourceTab';
import { SkinsSkinChanceTab } from './SkinsSkinChanceTab';
import { useSkinsStore, type SkinsTabId } from './skinsStore';
import './skins.css';

const GAME_TABS: ReadonlyArray<readonly [SkinsTabId, string, () => ReactNode]> = [
  ['cards', '卡牌', () => <PlayingCardsIcon />],
  ['audio', '音效', () => <GraphicEqIcon />],
  ['resource', '资源包', () => <FolderZipIcon />],
  ['fonts', '字体', () => <FontDownloadIcon />],
  ['homebg', '主页背景', () => <NavHomeIcon />],
  ['skinchance', '战损立绘', () => <NavWorkshopIcon />],
  ['characters', '角色', () => <NavAccountIcon />],
];

const TOYS_TABS: ReadonlyArray<readonly [SkinsTabId, string, () => ReactNode]> = [
  ['background', '背景', () => <WallpaperIcon />],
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
    <div className={`v2-page ${tab === 'characters' ? 'v2-page-wide' : ''}`}>
      <div className="v2-settings-layout">
        <nav className="v2-settings-side" role="tablist" aria-orientation="vertical" aria-label="自定义分类">
          <div className="v2-side-label">游戏自定义</div>
          {GAME_TABS.map(renderTabButton)}
          <div className="v2-side-label">Toys 自定义</div>
          {TOYS_TABS.map(renderTabButton)}
        </nav>

        <div className="v2-settings-main" key={tab}>
          {tab === 'cards' ? (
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
          ) : (
            <SkinsBackgroundTab onManageGames={onManageGames} />
          )}
        </div>
      </div>
    </div>
  );
}
