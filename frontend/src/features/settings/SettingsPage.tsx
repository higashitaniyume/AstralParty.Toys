import { useId, useState, type ReactNode } from 'react';
import { post } from '@/bridge/host';
import type { AppLanguage, GameProfileView } from '@/bridge/protocol';
import { FORGE_PRIVACY_URL, FORGE_TERMS_URL } from '@/features/workshop/workshopHelpers';
import { useWorkshopStore } from '@/features/workshop/workshopStore';
import { readReduceMotionSetting, setReduceMotionSetting } from '@/hooks/useMotion';
import { useTargetGuard } from '@/hooks/useTargetGuard';
import { useI18n } from '@/i18n/context';
import { detectSystemLanguage } from '@/i18n/engine';
import { SIDEBAR_ITEMS, useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import { CreditsPanel } from '@/features/credits/CreditsPanel';
import { SettingsLogsTab } from './SettingsLogsTab';
import { SettingsMediaTab } from './SettingsMediaTab';
import { SettingsStorageTab } from './SettingsStorageTab';
import {
  CloseIcon,
  CopyIcon,
  ExternalLinkIcon,
  FilmIcon,
  FolderIcon,
  HeartIcon,
  InfoIcon,
  NavDevicesIcon,
  NavSettingsIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  SlidersIcon,
  TrashIcon,
} from '@/ui/icons';
import { useSettingsStore } from './settingsStore';
import styles from './SettingsPage.module.css';

const TABS: ReadonlyArray<{ id: string; label: string; icon: ReactNode; danger?: boolean }> = [
  { id: 'credits', label: '感谢', icon: <HeartIcon /> },
  { id: 'ui', label: '界面', icon: <NavSettingsIcon /> },
  { id: 'game', label: '游戏目录', icon: <FolderIcon /> },
  { id: 'media', label: '媒体工具', icon: <FilmIcon /> },
  { id: 'storage', label: '存储与清理', icon: <TrashIcon /> },
  { id: 'lib', label: '回放库', icon: <FolderIcon /> },
  { id: 'net', label: '网络', icon: <RefreshIcon /> },
  { id: 'logs', label: '日志', icon: <InfoIcon /> },
  { id: 'update', label: '软件更新', icon: <RefreshIcon /> },
  { id: 'about', label: '关于', icon: <InfoIcon /> },
  { id: 'uninstall', label: '卸载', icon: <TrashIcon />, danger: true },
];

const UI_LANGS: ReadonlyArray<[AppLanguage, string]> = [
  ['auto', '跟随系统'],
  ['zh-Hans', '简体中文'],
  ['zh-Hant', '繁體中文'],
  ['en', 'English'],
  ['ja', '日本語'],
];

const EDITIONS: ReadonlyArray<[string, string]> = [
  ['cn', '国服'],
  ['global', '国际服'],
  ['taptap', 'TapTap'],
  ['custom', '自定义'],
];

const MIRRORS: ReadonlyArray<[string, string]> = [
  ['cnb', 'CNB 镜像（推荐）'],
  ['direct', '直连 GitHub'],
  ['gh-proxy', 'GH-Proxy 镜像'],
  ['ghfast', 'GHFast 镜像'],
  ['custom', '自定义镜像'],
];

const REPO_URL = 'https://github.com/higashitaniyume/AstralParty.Toys';
const QQ_JOIN_URL =
  'https://qm.qq.com/cgi-bin/qm/qr?k=tYrqev4U2Xr2PPAA4EkILA0NKmP3zgeU&jump_from=webapi&authKey=jHiIqsg0jEV53dBtQ9V3qXohKKHwLDGmfWprcrg7gueM9pU9iz+ST/QHR6d1j3wa';
const QQ_JOIN_URL_2 =
  'https://qm.qq.com/cgi-bin/qm/qr?k=hdNymhlWG6hpneJRaz_KQBWwhDUoDsTN&jump_from=webapi&authKey=Z0K81bVlJ0c0wN4pO2EKOmudeBnc+AC3aR1UiYY3UXObTHdfvrnJIxfE+KxDyfZX';
const QQ_CHANNEL_URL = 'https://pd.qq.com/s/0jt9c30c1p';
const DISCORD_URL = 'https://discord.gg/SZaYSwGX94';

function readStoredLangPref(): AppLanguage {
  try {
    const v = localStorage.getItem('appLanguage');
    if (v === 'auto' || v === 'zh-Hans' || v === 'zh-Hant' || v === 'en' || v === 'ja') {
      return v;
    }
  } catch {
    // Ignore
  }
  return 'auto';
}

export function SettingsPage() {
  const { t, ts, setLanguage } = useI18n();
  const tab = useAppStore((s) => s.settingsTab);
  const setTab = useAppStore((s) => s.setSettingsTab);
  const navigate = useAppStore((s) => s.navigate);
  const librarySettings = useAppStore((s) => s.librarySettings);
  const appVersion = useAppStore((s) => s.appVersion);
  const appUpdateState = useAppStore((s) => s.appUpdateState);
  const gameProfiles = useAppStore((s) => s.gameProfiles);
  const gameScan = useAppStore((s) => s.gameScan);
  const setGameScan = useAppStore((s) => s.setGameScan);
  const hiddenSidebarPages = useAppStore((s) => s.hiddenSidebarPages);
  const setSidebarPageVisible = useAppStore((s) => s.setSidebarPageVisible);
  const showAllSidebarPages = useAppStore((s) => s.showAllSidebarPages);
  const resetSidebarPages = useAppStore((s) => s.resetSidebarPages);
  const showToast = useAppStore((s) => s.showToast);
  const openContextMenu = useAppStore((s) => s.openContextMenu);
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);

  const { isMobileTarget, target, switchToLocal } = useTargetGuard();
  const uninstallState = useSettingsStore((s) => s.uninstallState);
  const setUninstallRunning = useSettingsStore((s) => s.setUninstallRunning);
  const closeUninstall = useSettingsStore((s) => s.closeUninstall);

  const [langPref, setLangPref] = useState<AppLanguage>(readStoredLangPref);
  const [motionOn, setMotionOn] = useState(() => !readReduceMotionSetting());
  const [selectedDrive, setSelectedDrive] = useState('');
  const [editingProfile, setEditingProfile] = useState<GameProfileView | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editEdition, setEditEdition] = useState('cn');
  const [editErr, setEditErr] = useState('');
  const [versionDetailOpen, setVersionDetailOpen] = useState(false);

  const [unGames, setUnGames] = useState<Record<string, boolean>>({});
  const [unSettings, setUnSettings] = useState(false);

  const editTitleId = useId();
  const versionTitleId = useId();

  const activeTab = TABS.some((item) => item.id === tab) ? tab : 'credits';
  const profiles = gameProfiles?.profiles ?? [];
  const drives = gameProfiles?.drives ?? [];
  const targets = gameProfiles?.targets ?? [];
  const activeTargetId =
    gameProfiles?.activeTargetId || targets.find((item) => item.active)?.id || '';

  const updateStatus = String(appUpdateState?.status ?? 'idle').toLowerCase();
  const hasUpdateDot = updateStatus === 'updateavailable' || updateStatus === 'readytoinstall';

  const saveLibrary = (patch: Record<string, unknown>) => {
    const cap = librarySettings?.capacity || 10;
    const rawKeep = Number(patch.keepInGame ?? librarySettings?.keepInGame ?? cap);
    const keepInGame = Math.min(Math.max(Number.isFinite(rawKeep) ? rawKeep : 10, 1), cap);
    post({
      type: 'librarySaveSettings',
      libraryRoot: librarySettings?.libraryRoot || null,
      autoMaintain: Boolean(librarySettings?.autoMaintain),
      keepInGame,
      workshopUrl: librarySettings?.workshopUrl || null,
      workshopDownloadThreads: Number(librarySettings?.workshopDownloadThreads || 8),
      ...patch,
    });
  };

  const copyText = async (text: string, okMsg = '已复制') => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(okMsg);
    } catch {
      showToast(`复制失败：${text}`);
    }
  };

  const hiddenSet = new Set(hiddenSidebarPages);
  const shownCount = SIDEBAR_ITEMS.filter((item) => !hiddenSet.has(item.page)).length;
  const allShown = shownCount === SIDEBAR_ITEMS.length;
  const isDefaultSidebar =
    hiddenSidebarPages.length === 1 && hiddenSidebarPages[0] === 'hub';

  return (
    <div id="v2Settings" className="v2-page v2-page-wide">
      <div className="v2-head">
        <h1>{ts('设置')}</h1>
      </div>

      <div className="v2-settings-layout">
        <nav className="v2-settings-side" role="tablist" aria-orientation="vertical">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={activeTab === item.id}
              className={`v2-side-tab${activeTab === item.id ? ' on' : ''}${item.danger ? ' danger' : ''}`}
              onClick={() => setTab(item.id)}
            >
              {item.icon}
              <span>{ts(item.label)}</span>
              {item.id === 'update' && hasUpdateDot ? <span className="v2-tab-dot" /> : null}
            </button>
          ))}
        </nav>

        <div className="v2-settings-main" role="tabpanel">
          {activeTab === 'credits' ? <CreditsPanel /> : null}
          {activeTab === 'media' ? <SettingsMediaTab /> : null}

          {activeTab === 'ui' ? (
            <>
              <div className="v2-card">
                <div className="v2-card-title">
                  <span>{ts('界面')}</span>
                </div>
                <div className="v2-row">
                  <span className="k">{ts('界面语言')}</span>
                  <span className="v v2-muted">
                    {ts('工具界面与回放报告的语言；跟随系统时按 Windows 显示语言决定')}
                  </span>
                  <select
                    id="v2gLanguage"
                    className="v2-select"
                    value={langPref}
                    onChange={(e) => {
                      const next = e.target.value as AppLanguage;
                      setLangPref(next);
                      try {
                        localStorage.setItem('appLanguage', next);
                      } catch {
                        // Ignore
                      }
                      const resolved = next === 'auto' ? detectSystemLanguage() : next;
                      setLanguage(resolved, false);
                      post({ type: 'setLanguage', language: resolved });
                      showToast(`界面语言：${UI_LANGS.find((l) => l[0] === next)?.[1] ?? next}`);
                    }}
                  >
                    {UI_LANGS.map(([val, label]) => (
                      <option key={val} value={val}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="v2-row">
                  <span className="k">{ts('界面动画')}</span>
                  <span className="v v2-muted">{ts('关掉后切页、弹窗都没有过渡动画')}</span>
                  <label className="v2-switch">
                    <input
                      type="checkbox"
                      checked={motionOn}
                      onChange={(e) => {
                        const on = e.target.checked;
                        setMotionOn(on);
                        setReduceMotionSetting(!on);
                        showToast(`界面动画已${on ? '开启' : '关闭'}`);
                      }}
                    />
                    <span aria-hidden="true" />
                  </label>
                </div>
              </div>

              <div className="v2-card" style={{ marginTop: '14px' }}>
                <div className="v2-card-title">
                  <span>
                    {ts('左侧边栏按钮')}{' '}
                    <span className="v2-muted" style={{ fontWeight: 400 }}>
                      {ts('已显示')} {shownCount} / {SIDEBAR_ITEMS.length}
                    </span>
                  </span>
                  <span style={{ display: 'inline-flex', gap: '4px' }}>
                    <button
                      type="button"
                      className="v2-btn ghost"
                      disabled={allShown}
                      onClick={() => {
                        showAllSidebarPages();
                        showToast('已显示全部侧边栏入口');
                      }}
                    >
                      {ts('全部显示')}
                    </button>
                    <button
                      type="button"
                      className="v2-btn ghost"
                      disabled={isDefaultSidebar}
                      onClick={() => {
                        resetSidebarPages();
                        showToast('已恢复默认侧边栏设置');
                      }}
                    >
                      {ts('恢复默认')}
                    </button>
                  </span>
                </div>
                <p className={`v2-muted ${styles.v2SidebarHint}`}>
                  {ts('勾选要在左侧边栏保留的入口（从「概览」到「移动设备」）；「系统设置」与深浅色切换按钮始终显示。')}
                </p>
                <fieldset className={styles.v2SidebarFieldset}>
                  <legend className="v2-sr-only">{ts('左侧边栏显示按钮')}</legend>
                  <div className={styles.v2SidebarGrid}>
                    {SIDEBAR_ITEMS.map((item) => {
                      const checked = !hiddenSet.has(item.page);
                      return (
                        <label key={item.page} className={styles.v2SidebarCheck}>
                          <input
                            type="checkbox"
                            className={styles.v2SidebarCheckbox}
                            checked={checked}
                            onChange={(e) => setSidebarPageVisible(item.page, e.target.checked)}
                          />
                          <span className={styles.v2SidebarCheckText}>
                            <span className={styles.v2SidebarCheckTitle}>
                              {ts(item.label)}
                              {item.defaultHidden ? (
                                <span className="v2-tag">{ts('默认隐藏')}</span>
                              ) : null}
                            </span>
                            <small className="v2-muted">{ts(item.desc)}</small>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              </div>
            </>
          ) : null}

          {activeTab === 'game' ? (
            <>
              <div className="v2-card" style={{ marginBottom: '14px' }}>
                <div className="v2-card-title">
                  <span>
                    {ts('当前操作目标')}{' '}
                    {isMobileTarget ? (
                      <span className="v2-badge pink">
                        {ts('移动设备')}
                        {target?.online === false ? ` · ${ts('离线')}` : ''}
                      </span>
                    ) : targets.length ? (
                      <span className="v2-badge">{ts('本机')}</span>
                    ) : (
                      <span className="v2-badge off">{ts('未选择')}</span>
                    )}
                  </span>
                  {isMobileTarget ? (
                    <span style={{ display: 'inline-flex', gap: '8px', alignItems: 'center' }}>
                      <button
                        type="button"
                        className="v2-btn ghost"
                        onClick={() => navigate('devices')}
                      >
                        <NavDevicesIcon style={{ width: 16, height: 16 }} />
                        {ts('前往移动设备')}
                      </button>
                      <button type="button" className="v2-btn primary" onClick={switchToLocal}>
                        {ts('切回本机')}
                      </button>
                    </span>
                  ) : null}
                </div>
                <div className="v2-row">
                  <span className="k">{ts('目标切换')}</span>
                  <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                    {ts('切换当前正在操作的本机游戏或移动设备（标题栏下拉框打不开时可在这里切换）')}
                  </span>
                  <select
                    id="v2gActiveTarget"
                    className="v2-select"
                    aria-label={ts('切换当前操作目标')}
                    disabled={!targets.length}
                    value={activeTargetId}
                    onChange={(e) => {
                      if (e.target.value) post({ type: 'targetSetActive', id: e.target.value });
                    }}
                  >
                    {!targets.length ? (
                      <option value="">{ts('未添加游戏目录')}</option>
                    ) : (
                      <>
                        {targets.some((x) => x.kind !== 'mobile') ? (
                          <optgroup label={ts('本机游戏')}>
                            {targets
                              .filter((x) => x.kind !== 'mobile')
                              .map((x) => (
                                <option key={x.id} value={x.id}>
                                  [{x.editionLabel || ''}] {x.label}
                                  {x.online === false ? `（${ts('目录不存在')}）` : ''}
                                </option>
                              ))}
                          </optgroup>
                        ) : null}
                        {targets.some((x) => x.kind === 'mobile') ? (
                          <optgroup label={ts('移动设备')}>
                            {targets
                              .filter((x) => x.kind === 'mobile')
                              .map((x) => (
                                <option key={x.id} value={x.id}>
                                  [{x.editionLabel || ts('设备')}] {x.label}
                                  {x.online === false ? `（${ts('离线')}）` : ''}
                                </option>
                              ))}
                          </optgroup>
                        ) : null}
                      </>
                    )}
                  </select>
                </div>
              </div>

              <div className="v2-card">
                <div className="v2-card-title">
                  <span>
                    {ts('游戏目录')}{' '}
                    <span className="v2-muted" style={{ fontWeight: 400 }}>
                      {profiles.length} {ts('个')}
                    </span>
                  </span>
                  <span style={{ display: 'inline-flex', gap: '4px' }}>
                    <button
                      type="button"
                      className="v2-btn ghost"
                      disabled={Boolean(gameScan?.running)}
                      onClick={() => {
                        setGameScan({
                          mode: 'quick',
                          running: true,
                          message: '正在查找…',
                          candidates: [],
                        });
                        post({ type: 'gameScanQuick' });
                      }}
                    >
                      <SearchIcon />
                      {ts('扫描')}
                    </button>
                    <button
                      type="button"
                      className="v2-btn ghost"
                      onClick={() => post({ type: 'gameProfileBrowse' })}
                    >
                      <PlusIcon />
                      {ts('添加')}
                    </button>
                  </span>
                </div>

                {profiles.length ? (
                  profiles.map((g) => {
                    const isCurrentLocal = !isMobileTarget && g.active;
                    return (
                      <div key={g.id} className="v2-row">
                        <span className="k">
                          <span className="v2-tag">{g.editionLabel || ''}</span> {g.label}
                        </span>
                        <span className="v" style={{ whiteSpace: 'normal' }}>
                          <span className="mono" style={{ fontSize: '13px' }}>
                            {g.directory}
                          </span>
                          {!g.directoryExists ? (
                            <div style={{ color: 'var(--gp-gold)', fontSize: '12px' }}>
                              {ts('目录不存在')}
                            </div>
                          ) : !g.valid ? (
                            <div style={{ color: 'var(--gp-gold)', fontSize: '12px' }}>
                              {g.exeName
                                ? ts('缺少 Unity 游戏结构（可能是启动器目录）')
                                : ts('没找到游戏主程序')}
                            </div>
                          ) : null}
                        </span>
                        {isCurrentLocal ? (
                          <span className="v2-badge pink">{ts('当前')}</span>
                        ) : (
                          <button
                            type="button"
                            className="v2-btn ghost"
                            onClick={() => post({ type: 'targetSetActive', id: `local:${g.id}` })}
                          >
                            {ts(isMobileTarget ? '切回此目录' : '设为当前')}
                          </button>
                        )}
                        <button
                          type="button"
                          data-v2menu=""
                          className="v2-icon-btn"
                          title={ts('更多')}
                          onClick={(e) => {
                            openContextMenu(e.currentTarget, [
                              {
                                label: ts('在资源管理器中打开'),
                                icon: <FolderIcon />,
                                onSelect: () => post({ type: 'gameProfileOpen', id: g.id }),
                              },
                              {
                                label: ts('修改名称和区服…'),
                                icon: <SlidersIcon />,
                                onSelect: () => {
                                  setEditingProfile(g);
                                  setEditLabel(g.label || '');
                                  setEditEdition(g.edition || 'cn');
                                  setEditErr('');
                                },
                              },
                              { type: 'separator' },
                              {
                                label: ts('从列表移除…'),
                                icon: <TrashIcon />,
                                disabled: Boolean(g.active),
                                onSelect: () =>
                                  openConfirmDelete({
                                    title: `从列表移除「[${g.editionLabel || ''}] ${g.label || ''}」？`,
                                    okLabel: '移除',
                                    lines: [
                                      '只是从本工具的列表里去掉，不会删除游戏文件',
                                      '以后可以用「添加」或「扫描」重新加回来',
                                    ],
                                    onConfirm: () => post({ type: 'gameProfileRemove', id: g.id }),
                                  }),
                              },
                            ]);
                          }}
                        >
                          <SlidersIcon />
                        </button>
                      </div>
                    );
                  })
                ) : (
                  <div className="v2-empty">
                    {ts('还没有添加游戏目录。用「扫描」自动找，或者「添加」手动选。')}
                  </div>
                )}

                {gameScan ? (
                  <>
                    {gameScan.running ? (
                      <div className="v2-row">
                        <span className="v" style={{ whiteSpace: 'normal' }}>
                          <b>{ts(gameScan.mode === 'deep' ? '正在深度扫描' : '正在查找')}…</b>
                          <div className="v2-muted">
                            {ts(gameScan.message || '')}
                            {gameScan.current ? (
                              <span className="mono" style={{ marginLeft: '8px', fontSize: '12px' }}>
                                {gameScan.current}
                              </span>
                            ) : null}
                          </div>
                        </span>
                        {gameScan.mode === 'deep' ? (
                          <button
                            type="button"
                            className="v2-btn ghost"
                            onClick={() => post({ type: 'gameScanCancel' })}
                          >
                            {ts('取消')}
                          </button>
                        ) : null}
                      </div>
                    ) : (
                      <>
                        <div className="v2-row">
                          <span className="v">
                            <b>
                              {gameScan.candidates.length
                                ? `${ts('找到')} ${gameScan.candidates.length} ${ts('个候选目录')}`
                                : ts(gameScan.message || '未找到吉星派对，可尝试深度扫描')}
                            </b>
                          </span>
                          <button
                            type="button"
                            className="v2-icon-btn"
                            aria-label={ts('关闭')}
                            onClick={() => setGameScan(null)}
                          >
                            <CloseIcon />
                          </button>
                        </div>
                        {gameScan.candidates.map((c) => {
                          const exists = profiles.some(
                            (p) => p.directory.toLowerCase() === c.directory.toLowerCase(),
                          );
                          return (
                            <div key={c.directory} className="v2-row">
                              <span className="k">
                                <span className="v2-tag">{c.editionLabel || ''}</span>
                              </span>
                              <span className="v" style={{ whiteSpace: 'normal' }}>
                                <div>
                                  {c.exeName || ''}{' '}
                                  {!c.valid ? (
                                    <span className="v2-badge warn" title={ts('没检测到标准 Unity 结构')}>
                                      {ts('结构可疑')}
                                    </span>
                                  ) : null}
                                </div>
                                <div className="v2-muted mono" style={{ fontSize: '12px' }}>
                                  {c.directory}
                                </div>
                              </span>
                              {exists ? (
                                <span className="v2-muted">{ts('已添加')}</span>
                              ) : (
                                <button
                                  type="button"
                                  className="v2-btn line"
                                  onClick={() =>
                                    post({
                                      type: 'gameProfileAddPath',
                                      directory: c.directory,
                                      activate: !profiles.some((p) => p.active),
                                    })
                                  }
                                >
                                  {ts('添加')}
                                </button>
                              )}
                            </div>
                          );
                        })}
                        <div className="v2-row">
                          <span className="v v2-muted">{ts('深度扫描会遍历整个盘，比较慢')}</span>
                          <select
                            className="v2-select"
                            style={{ minWidth: '90px' }}
                            value={selectedDrive || drives[0] || ''}
                            onChange={(e) => setSelectedDrive(e.target.value)}
                          >
                            {drives.map((d) => (
                              <option key={d} value={d}>
                                {d}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="v2-btn line"
                            disabled={!drives.length}
                            onClick={() => {
                              const drive = selectedDrive || drives[0];
                              if (!drive) return;
                              setGameScan({
                                mode: 'deep',
                                running: true,
                                message: `正在扫描 ${drive}`,
                                candidates: [],
                              });
                              post({ type: 'gameScanDeep', drive });
                            }}
                          >
                            {ts('深度扫描')}
                          </button>
                        </div>
                      </>
                    )}
                  </>
                ) : null}
              </div>
            </>
          ) : null}

          {activeTab === 'storage' ? (
            <SettingsStorageTab onGoGameTab={() => setTab('game')} />
          ) : null}

          {activeTab === 'lib' ? (
            <div className="v2-card">
              <div className="v2-card-title">
                <span>{ts('回放库')}</span>
              </div>
              <div className="v2-row">
                <span className="k">{ts('数据文件夹')}</span>
                <span className="v mono" style={{ fontSize: '13px' }}>
                  {librarySettings?.libraryRoot ||
                    librarySettings?.defaultLibraryRoot ||
                    '默认：文档\\AstralParty.Toys'}
                </span>
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={() => post({ type: 'libraryBrowseRoot' })}
                >
                  <FolderIcon />
                  {ts('更改…')}
                </button>
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={() => post({ type: 'openDataRoot' })}
                >
                  {ts('打开')}
                </button>
              </div>
              <div className="v2-row">
                <span className="k">{ts('回放归档')}</span>
                <span className="v v2-muted mono" style={{ fontSize: '12px', whiteSpace: 'normal' }}>
                  {librarySettings?.replaysRoot || '数据文件夹\\replays'}
                </span>
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={() => post({ type: 'libraryOpenFolder' })}
                >
                  {ts('打开')}
                </button>
              </div>
              <div className="v2-row">
                <span className="k">{ts('自动托管')}</span>
                <span className="v v2-muted">
                  {ts('每次打开 / 刷新时，把游戏内超出保留数的旧回放归档进库')}
                </span>
                <label className="v2-switch">
                  <input
                    type="checkbox"
                    checked={Boolean(librarySettings?.autoMaintain)}
                    onChange={(e) => saveLibrary({ autoMaintain: e.target.checked })}
                  />
                  <span aria-hidden="true" />
                </label>
              </div>
              <div className="v2-row">
                <span className="k">{ts('游戏内保留')}</span>
                <span className="v v2-muted">
                  {ts('最近几局留在游戏里')}（1～{librarySettings?.capacity || 10}）
                </span>
                <input
                  className="v2-num"
                  type="number"
                  min={1}
                  max={librarySettings?.capacity || 10}
                  value={
                    typeof librarySettings?.keepInGame === 'number'
                      ? librarySettings.keepInGame
                      : (librarySettings?.capacity ?? 10)
                  }
                  onChange={(e) => saveLibrary({ keepInGame: e.target.value })}
                />
              </div>
              <div className="v2-row">
                <span className="k">{ts('立即整理')}</span>
                <span className="v v2-muted">{ts('现在就按上面的保留局数归档一次')}</span>
                <button
                  type="button"
                  className="v2-btn line"
                  onClick={() => post({ type: 'libraryMaintain' })}
                >
                  {ts('整理')}
                </button>
              </div>
              <div className="v2-row">
                <span className="k">{ts('游戏热更缓存')}</span>
                <span className="v v2-muted">{ts('清理 C 盘旧版本资源残留，或按需整体迁移到其他盘')}</span>
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={() => setTab('storage')}
                >
                  {ts('前往存储与清理')}
                </button>
              </div>
            </div>
          ) : null}

          {activeTab === 'net' ? (
            <div className="v2-card">
              <div className="v2-card-title">
                <span>{ts('网络')}</span>
              </div>
              <div className="v2-row">
                <span className="k">{ts('下载镜像')}</span>
                <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                  {ts('从 GitHub 下载加载器时走哪条线路。镜像是第三方服务器，能直连 GitHub 就选直连')}
                </span>
                <select
                  className="v2-select"
                  value={librarySettings?.githubMirrorType || 'cnb'}
                  onChange={(e) => saveLibrary({ githubMirrorType: e.target.value })}
                >
                  {MIRRORS.map(([k, label]) => (
                    <option key={k} value={k}>
                      {ts(label)}
                    </option>
                  ))}
                </select>
              </div>

              {librarySettings?.githubMirrorType === 'custom' ? (
                <div className="v2-row">
                  <span className="k">{ts('镜像地址')}</span>
                  <span className="v v2-muted">{ts('留空就是直连')}</span>
                  <input
                    className="v2-input"
                    style={{ width: '260px', flex: '0 0 auto' }}
                    placeholder="https://example.com/"
                    defaultValue={librarySettings?.customGitHubMirrorUrl || ''}
                    onBlur={(e) => saveLibrary({ customGitHubMirrorUrl: e.target.value.trim() })}
                  />
                </div>
              ) : null}

              <div className="v2-row">
                <span className="k">{ts('市场地址')}</span>
                <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                  {ts('模组市场（Forge）的 API 根地址。留空或格式不正确会回退到默认值')}
                </span>
                <input
                  className="v2-input"
                  style={{ width: '260px', flex: '0 0 auto' }}
                  placeholder={librarySettings?.defaultWorkshopUrl || 'https://forge.hiynet.com'}
                  defaultValue={librarySettings?.workshopUrl || ''}
                  onBlur={(e) => saveLibrary({ workshopUrl: e.target.value.trim() || null })}
                />
              </div>

              <div className="v2-row">
                <span className="k">{ts('市场下载线程')}</span>
                <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                  {ts('多线程分段并发下载并支持断点续传，推荐保持 8～16 线程提升大包速度')}
                </span>
                <select
                  className="v2-select"
                  value={Number(librarySettings?.workshopDownloadThreads || 8)}
                  onChange={(e) =>
                    saveLibrary({ workshopDownloadThreads: parseInt(e.target.value, 10) || 8 })
                  }
                >
                  {[1, 4, 8, 12, 16].map((n) => (
                    <option key={n} value={n}>
                      {n === 1 ? ts('1 线程（单连接）') : `${n} ${ts('线程')}${n === 8 ? ts('（推荐）') : ''}`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="v2-row">
                <span className="k">{t('workshop.legal_section')}</span>
                <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                  forge.hiynet.com
                </span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <a
                    className="v2-btn line sm"
                    href={FORGE_TERMS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      e.preventDefault();
                      post({ type: 'openBrowser', url: FORGE_TERMS_URL });
                    }}
                  >
                    <ExternalLinkIcon style={{ width: 13, height: 13 }} />
                    {t('workshop.terms_short')}
                  </a>
                  <a
                    className="v2-btn line sm"
                    href={FORGE_PRIVACY_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      e.preventDefault();
                      post({ type: 'openBrowser', url: FORGE_PRIVACY_URL });
                    }}
                  >
                    <ExternalLinkIcon style={{ width: 13, height: 13 }} />
                    {t('workshop.privacy_short')}
                  </a>
                  <button
                    type="button"
                    className="v2-btn ghost sm"
                    onClick={() => useWorkshopStore.getState().openConsentModal()}
                  >
                    {t('workshop.disclaimer_short')}
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {activeTab === 'logs' ? <SettingsLogsTab settings={librarySettings} /> : null}

          {activeTab === 'update' ? (
            <div className="v2-card">
              <div className="v2-card-title">
                <span>{ts('软件更新')}</span>
              </div>
              {(() => {
                const st = updateStatus;
                const u = appUpdateState ?? {};
                const latestVer = String(u.latestVersion ?? '');
                const checking = st === 'checking';
                const downloading = st === 'downloading';
                const installing = st === 'installing';
                const busy = checking || downloading || installing;
                const mode = String(u.updateMode ?? '');
                const canAuto = mode !== 'manual';
                const replace = mode === 'replace-exe' || mode === 'replace-folder';
                const avail = st === 'updateavailable';
                const ready = st === 'readytoinstall';
                const superseded = Boolean(u.superseded);
                const applyLabel = replace ? ts('替换并重启') : ts('安装更新');
                const isDelta = Boolean(u.isDelta);
                const phase = String(u.phase ?? '').toLowerCase();
                const deltaBytes = Number(u.deltaSizeBytes ?? 0);
                const fullBytes = Number(u.fullSizeBytes ?? 0);
                const receivedBytes = Number(u.receivedBytes ?? 0);
                const totalBytes = Number(u.totalBytes ?? 0);
                const fmtSize = (bytes: number) =>
                  bytes >= 1048576
                    ? `${(bytes / 1048576).toFixed(1)} MB`
                    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
                const deltaSummary =
                  isDelta && deltaBytes > 0
                    ? fullBytes > deltaBytes
                      ? ` · ${ts('增量更新')} ${fmtSize(deltaBytes)} / ${ts('完整包')} ${fmtSize(fullBytes)}`
                      : ` · ${ts('增量更新')} ${fmtSize(deltaBytes)}`
                    : fullBytes > 0
                      ? ` · ${fmtSize(fullBytes)}`
                      : '';
                const progressDetail =
                  totalBytes > 0 ? ` (${fmtSize(receivedBytes)} / ${fmtSize(totalBytes)})` : '';

                return (
                  <>
                    <div className="v2-row">
                      <span className="k">1 · {ts('检查')}</span>
                      <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                        {superseded
                          ? ts('这份程序已经被安装版取代，不用再更新')
                          : checking
                            ? ts('正在查询 GitHub 最新发布…')
                            : avail
                              ? `${ts('发现新版本')} v${latestVer}${deltaSummary}`
                              : ready
                                ? `v${latestVer} ${ts(isDelta ? '增量更新已就绪' : '已下载')}`
                                : st === 'uptodate'
                                  ? ts('已是最新，无需下载或安装')
                                  : st === 'error'
                                    ? `${ts('出错：')}${u.error || ts('网络连接失败')}`
                                    : ts('点「检查更新」手动查询一次')}
                      </span>
                      <button
                        type="button"
                        className="v2-btn line"
                        disabled={busy || superseded}
                        onClick={() => post({ type: 'checkAppUpdate' })}
                      >
                        {ts(checking ? '检查中…' : '检查更新')}
                      </button>
                    </div>
                    <div className="v2-row">
                      <span className="k">2 · {ts('下载')}</span>
                      <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                        {downloading
                          ? phase === 'patching'
                            ? ts('正在应用增量补丁并校验文件…')
                            : phase === 'fallback-full'
                              ? `${ts('正在下载完整安装包')} v${latestVer}… ${Number(u.percent ?? 0)}%${progressDetail}`
                              : `${ts(isDelta ? '正在下载增量更新' : '正在下载')} v${latestVer}… ${Number(u.percent ?? 0)}%${progressDetail}`
                          : ready
                            ? `v${latestVer} ${ts(isDelta ? '增量更新已就绪' : '已下载就绪')}`
                            : ts('检查到新版本后手动选择下载')}
                      </span>
                      {downloading ? (
                        <button
                          type="button"
                          className="v2-btn ghost"
                          onClick={() => post({ type: 'cancelAppUpdateDownload' })}
                        >
                          {ts('取消')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="v2-btn line"
                          disabled={!avail || !canAuto || superseded}
                          onClick={() => post({ type: 'startAppUpdateDownload' })}
                        >
                          {ts('下载更新')}
                        </button>
                      )}
                    </div>
                    <div className="v2-row">
                      <span className="k">3 · {ts(replace ? '替换' : '安装')}</span>
                      <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                        {installing && replace
                          ? ts(
                              isDelta
                                ? '应用即将重启自动增量更新，请不要重复打开…'
                                : '应用即将重启自动更新，请不要重复打开…',
                            )
                          : ready
                            ? isDelta
                              ? ts('点击「替换并重启」后应用即将重启自动增量更新，请不要重复打开')
                              : `${ts('点击')}「${applyLabel}」`
                            : ts('下载完成后手动确认安装')}
                      </span>
                      <button
                        type="button"
                        className="v2-btn line"
                        disabled={!ready}
                        onClick={() => post({ type: 'applyAppUpdate' })}
                      >
                        {installing ? ts('处理中…') : applyLabel}
                      </button>
                    </div>
                  </>
                );
              })()}

              <div className="v2-row">
                <span className="k">{ts('自动检查更新')}</span>
                <span className="v v2-muted">{ts('每次打开时在后台检查')}</span>
                <label className="v2-switch">
                  <input
                    type="checkbox"
                    checked={librarySettings?.autoCheckUpdates !== false}
                    onChange={(e) => saveLibrary({ autoCheckUpdates: e.target.checked })}
                  />
                  <span aria-hidden="true" />
                </label>
              </div>
              <div className="v2-row">
                <span className="k">{ts('自动下载更新')}</span>
                <span className="v v2-muted">{ts('发现新版本时在后台下载')}</span>
                <label className="v2-switch">
                  <input
                    type="checkbox"
                    checked={Boolean(librarySettings?.autoDownloadUpdates)}
                    onChange={(e) => saveLibrary({ autoDownloadUpdates: e.target.checked })}
                  />
                  <span aria-hidden="true" />
                </label>
              </div>
              <div className="v2-row">
                <span className="k">{ts('自动安装更新')}</span>
                <span className="v v2-muted">{ts('下载完成后自动安装')}</span>
                <label className="v2-switch">
                  <input
                    type="checkbox"
                    checked={Boolean(librarySettings?.autoInstallUpdates)}
                    onChange={(e) => saveLibrary({ autoInstallUpdates: e.target.checked })}
                  />
                  <span aria-hidden="true" />
                </label>
              </div>
              <div className="v2-row">
                <span className="k">{ts('自动弹出更新日志')}</span>
                <span className="v v2-muted">{ts('发现新版本、更新完成或首次安装时弹出完整更新日志')}</span>
                <label className="v2-switch">
                  <input
                    type="checkbox"
                    checked={librarySettings?.autoChangelogPopup !== false}
                    onChange={(e) => saveLibrary({ autoChangelogPopup: e.target.checked })}
                  />
                  <span aria-hidden="true" />
                </label>
              </div>
              <div className="v2-row">
                <span className="k">{ts('更新日志')}</span>
                <span className="v v2-muted">{ts('查看工具箱与加载器的完整新增与修复记录')}</span>
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={() => post({ type: 'openChangelogModal', tab: 'app' })}
                >
                  {ts('更新日志')}
                </button>
              </div>
            </div>
          ) : null}

          {activeTab === 'about' ? (
            <>
              <div className="v2-card">
                <div className="v2-card-title">
                  <span>{ts('关于')}</span>
                </div>
                <div className="v2-row">
                  <span className="k">{ts('版本')}</span>
                  <span className="v">
                    {appVersion?.version ? (
                      <>
                        v{appVersion.version}{' '}
                        {appVersion.isLocalBuild ? (
                          <span className="v2-tag">{ts('本地构建')}</span>
                        ) : null}{' '}
                        {appVersion.commit ? (
                          <span className="v2-tag" title={appVersion.commitFull}>
                            {appVersion.commit}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span className="v2-muted">{ts('读取中…')}</span>
                    )}
                  </span>
                  <button
                    type="button"
                    className="v2-btn ghost"
                    onClick={() => setVersionDetailOpen(true)}
                  >
                    {ts('详细信息')}
                  </button>
                  <button
                    type="button"
                    className="v2-btn ghost"
                    onClick={() => post({ type: 'openChangelogModal', tab: 'app' })}
                  >
                    {ts('更新日志')}
                  </button>
                </div>
                <div className="v2-row">
                  <span className="k">{ts('运行环境')}</span>
                  <span className="v v2-muted">
                    {[appVersion?.runtime, appVersion?.architecture].filter(Boolean).join(' · ') || '—'}
                  </span>
                </div>
                <div className="v2-row">
                  <span className="k">{ts('内置加载器')}</span>
                  <span className="v v2-muted">
                    {appVersion?.embeddedLoaderVersion
                      ? `CesiumLoader v${appVersion.embeddedLoaderVersion.replace(/^v/i, '')}`
                      : ts('没有内嵌发布包')}
                  </span>
                </div>
                <div className="v2-row">
                  <span className="k">{ts('游戏目录')}</span>
                  <span className="v v2-muted mono" style={{ fontSize: '12px', whiteSpace: 'normal' }}>
                    {appVersion?.gameDirectory ||
                      (appVersion?.loaderStatusKnown ? ts('未设置') : ts('读取中…'))}
                  </span>
                </div>
                <div className="v2-row">
                  <span className="k">{ts('已装模组')}</span>
                  <span className="v v2-muted">
                    {appVersion?.loaderStatusKnown ? `${appVersion.installedModCount || 0} ${ts('个')}` : '—'}
                  </span>
                </div>
                <div className="v2-row">
                  <span className="k">{ts('项目主页')}</span>
                  <span className="v mono" style={{ fontSize: '13px', whiteSpace: 'normal' }}>
                    {REPO_URL}
                  </span>
                  <button
                    type="button"
                    className="v2-btn ghost"
                    onClick={() => copyText(REPO_URL, '已复制地址')}
                  >
                    <CopyIcon />
                    {ts('复制')}
                  </button>
                </div>
                <div className="v2-row">
                  <span className="k">{t('workshop.legal_section')}</span>
                  <span className="v v2-muted mono" style={{ fontSize: '12.5px', whiteSpace: 'normal' }}>
                    https://forge.hiynet.com
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <a
                      className="v2-btn line sm"
                      href={FORGE_TERMS_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => {
                        e.preventDefault();
                        post({ type: 'openBrowser', url: FORGE_TERMS_URL });
                      }}
                    >
                      <ExternalLinkIcon style={{ width: 13, height: 13 }} />
                      {t('workshop.terms_short')}
                    </a>
                    <a
                      className="v2-btn line sm"
                      href={FORGE_PRIVACY_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => {
                        e.preventDefault();
                        post({ type: 'openBrowser', url: FORGE_PRIVACY_URL });
                      }}
                    >
                      <ExternalLinkIcon style={{ width: 13, height: 13 }} />
                      {t('workshop.privacy_short')}
                    </a>
                  </div>
                </div>
              </div>

              <div className="v2-card" style={{ marginTop: '14px' }}>
                <div className="v2-card-title">
                  <span>{ts('反馈')}</span>
                </div>
                <p className="v2-muted" style={{ margin: 0, padding: '0 18px 12px', lineHeight: 1.6 }}>
                  {t('settings.feedback_thanks')}
                </p>
                <div className="v2-row">
                  <span className="k">{ts('QQ 三群（主群）')}</span>
                  <span
                    className="v"
                    style={{
                      whiteSpace: 'normal',
                      overflow: 'visible',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span className="mono" style={{ fontSize: '13px', userSelect: 'text' }}>
                      1071939984
                    </span>
                    <button
                      type="button"
                      className="v2-btn ghost sm"
                      onClick={() => copyText('1071939984', '已复制群号')}
                    >
                      <CopyIcon />
                      {ts('复制')}
                    </button>
                  </span>
                  <button
                    type="button"
                    className="v2-btn line"
                    onClick={() => copyText('1071939984', '已复制群号')}
                  >
                    {ts('复制三群群号')}
                  </button>
                </div>
                <div className="v2-row">
                  <span className="k">{ts('QQ 一群')}</span>
                  <span
                    className="v"
                    style={{
                      whiteSpace: 'normal',
                      overflow: 'visible',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <a
                      href={QQ_JOIN_URL}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => {
                        e.preventDefault();
                        post({ type: 'openBrowser', url: QQ_JOIN_URL });
                      }}
                    >
                      <img
                        src="https://pub.idqqimg.com/wpa/images/group.png"
                        alt="Astral Party Toys"
                        title="Astral Party Toys"
                        style={{ border: 0, display: 'inline-block', verticalAlign: 'middle' }}
                      />
                    </a>
                    <span className="mono" style={{ fontSize: '13px', userSelect: 'text' }}>
                      1078464597
                    </span>
                    <button
                      type="button"
                      className="v2-btn ghost sm"
                      onClick={() => copyText('1078464597', '已复制群号')}
                    >
                      <CopyIcon />
                      {ts('复制')}
                    </button>
                  </span>
                  <a
                    className="v2-btn line"
                    href={QQ_JOIN_URL}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => {
                      e.preventDefault();
                      post({ type: 'openBrowser', url: QQ_JOIN_URL });
                    }}
                  >
                    {ts('加入 QQ 一群')}
                  </a>
                </div>
                <div className="v2-row">
                  <span className="k">{ts('QQ 二群')}</span>
                  <span
                    className="v"
                    style={{
                      whiteSpace: 'normal',
                      overflow: 'visible',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <a
                      href={QQ_JOIN_URL_2}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => {
                        e.preventDefault();
                        post({ type: 'openBrowser', url: QQ_JOIN_URL_2 });
                      }}
                    >
                      <img
                        src="https://pub.idqqimg.com/wpa/images/group.png"
                        alt="Astral party toys 2"
                        title="Astral party toys 2"
                        style={{ border: 0, display: 'inline-block', verticalAlign: 'middle' }}
                      />
                    </a>
                    <span className="mono" style={{ fontSize: '13px', userSelect: 'text' }}>
                      1132381330
                    </span>
                    <button
                      type="button"
                      className="v2-btn ghost sm"
                      onClick={() => copyText('1132381330', '已复制群号')}
                    >
                      <CopyIcon />
                      {ts('复制')}
                    </button>
                  </span>
                  <a
                    className="v2-btn line"
                    href={QQ_JOIN_URL_2}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => {
                      e.preventDefault();
                      post({ type: 'openBrowser', url: QQ_JOIN_URL_2 });
                    }}
                  >
                    {ts('加入 QQ 二群')}
                  </a>
                </div>
                <div className="v2-row">
                  <span className="k">{ts('QQ 频道')}</span>
                  <span className="v mono" style={{ fontSize: '13px', whiteSpace: 'normal' }}>
                    {QQ_CHANNEL_URL}
                  </span>
                  <a
                    className="v2-btn line"
                    href={QQ_CHANNEL_URL}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => {
                      e.preventDefault();
                      post({ type: 'openBrowser', url: QQ_CHANNEL_URL });
                    }}
                  >
                    {ts('加入 QQ 频道')}
                  </a>
                </div>
                <div className="v2-row">
                  <span className="k">Discord</span>
                  <span className="v mono" style={{ fontSize: '13px', whiteSpace: 'normal' }}>
                    {DISCORD_URL}
                  </span>
                  <a
                    className="v2-btn line"
                    href={DISCORD_URL}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => {
                      e.preventDefault();
                      post({ type: 'openBrowser', url: DISCORD_URL });
                    }}
                  >
                    {ts('打开 Discord')}
                  </a>
                </div>
              </div>
            </>
          ) : null}

          {activeTab === 'uninstall' ? (
            <div className="v2-card">
              <div className="v2-card-title">
                <span>{ts('卸载')}</span>
              </div>
              <div className="v2-row">
                <span className="k">{ts('卸载本程序')}</span>
                <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                  {ts('删除这个程序。游戏里的加载器和模组、设置要不要一起删，下一步再选')}
                </span>
                <button
                  type="button"
                  className="v2-btn danger"
                  onClick={() => {
                    setUnGames({});
                    setUnSettings(false);
                    post({ type: 'appUninstallInfo' });
                  }}
                >
                  <TrashIcon />
                  {ts('卸载…')}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* Edit Game Profile Dialog */}
      <Dialog
        open={Boolean(editingProfile)}
        onClose={() => setEditingProfile(null)}
        closedby="any"
        size="narrow"
        labelledBy={editTitleId}
      >
        <div className="v2-modal-head">
          <h1 id={editTitleId}>{ts('修改游戏目录')}</h1>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label={ts('关闭')}
            onClick={() => setEditingProfile(null)}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body">
          <p className="v2-muted mono" style={{ margin: '0 0 12px', fontSize: '12px' }}>
            {editingProfile?.directory}
          </p>
          <div className="v2-field">
            <label htmlFor="v2gEditLabel">{ts('名称')}</label>
            <small>{ts('只用来区分多个游戏目录')}</small>
            <input
              id="v2gEditLabel"
              value={editLabel}
              onChange={(e) => setEditLabel(e.target.value)}
            />
          </div>
          <div className="v2-field">
            <label htmlFor="v2gEditEdition">{ts('区服')}</label>
            <small>{ts('决定按 ID 下载回放时默认用哪个服务器')}</small>
            <select
              id="v2gEditEdition"
              className="v2-select"
              style={{ width: '100%' }}
              value={editEdition}
              onChange={(e) => setEditEdition(e.target.value)}
            >
              {EDITIONS.map(([val, label]) => (
                <option key={val} value={val}>
                  {ts(label)}
                </option>
              ))}
            </select>
          </div>
          <p className="v2-err">{editErr}</p>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={() => setEditingProfile(null)}>
            {ts('取消')}
          </button>
          <button
            type="button"
            className="v2-btn primary"
            onClick={() => {
              const trimmed = editLabel.trim();
              if (!trimmed) {
                setEditErr(ts('请填写名称'));
                return;
              }
              if (editingProfile) {
                post({
                  type: 'gameProfileUpdate',
                  id: editingProfile.id,
                  label: trimmed,
                  edition: editEdition,
                });
              }
              setEditingProfile(null);
            }}
          >
            {ts('保存')}
          </button>
        </div>
      </Dialog>

      {/* Version Detail Dialog */}
      <Dialog
        open={versionDetailOpen}
        onClose={() => setVersionDetailOpen(false)}
        closedby="any"
        size="default"
        labelledBy={versionTitleId}
      >
        <div className="v2-modal-head">
          <h1 id={versionTitleId}>{ts('版本信息')}</h1>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label={ts('关闭')}
            onClick={() => setVersionDetailOpen(false)}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body">
          <div className={styles.versionInfoHero}>
            <div className={styles.versionInfoNumber}>
              {appVersion?.version ? `v${appVersion.version}` : ts('版本未知')}
            </div>
            <div className={styles.versionInfoSub}>
              {appVersion?.isLocalBuild ? ts('本地构建') : ''}
              {appVersion?.commit ? ` · ${appVersion.commit}` : ''}
            </div>
          </div>
          <dl className={styles.versionInfoRows}>
            {[
              ['程序集版本', appVersion?.fileVersion],
              ['源码提交', appVersion?.commitFull || ts('无 —— 不是从 git 仓库构建的')],
              ['构建配置', appVersion?.configuration],
              ['内置加载器', appVersion?.embeddedLoaderVersion || ts('没有内嵌发布包')],
              ['内置 SDK', appVersion?.embeddedSdkVersion],
              ['已安装加载器', appVersion?.installedLoaderVersion],
              ['游戏目录', appVersion?.gameDirectory],
              ['运行时', [appVersion?.runtime, appVersion?.architecture].filter(Boolean).join(' · ')],
              ['操作系统', appVersion?.operatingSystem],
              ['程序目录', appVersion?.appDirectory],
            ]
              .filter(([, val]) => Boolean(val))
              .map(([k, val]) => (
                <div key={String(k)} className={styles.versionInfoRow}>
                  <dt>{ts(String(k))}</dt>
                  <dd>{val}</dd>
                </div>
              ))}
          </dl>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button
            type="button"
            className="v2-btn ghost"
            onClick={() => setVersionDetailOpen(false)}
          >
            {ts('关闭')}
          </button>
          <button
            type="button"
            className="v2-btn primary"
            onClick={() => post({ type: 'copyVersionInfo' })}
          >
            {ts('复制版本信息')}
          </button>
        </div>
      </Dialog>

      {/* Uninstall Dialog */}
      <Dialog
        open={uninstallState.kind !== 'closed'}
        onClose={uninstallState.kind === 'running' ? () => {} : closeUninstall}
        closedby={uninstallState.kind === 'running' ? 'none' : 'any'}
        size="narrow"
        label={ts('卸载')}
      >
        {uninstallState.kind === 'confirm' ? (
          uninstallState.info.blockedReason ? (
            <>
              <div className="v2-modal-head">
                <h1>{ts('现在不能卸载')}</h1>
                <button type="button" className="v2-icon-btn" onClick={closeUninstall}>
                  <CloseIcon />
                </button>
              </div>
              <div className="v2-modal-body">{uninstallState.info.blockedReason}</div>
              <div className="v2-modal-foot">
                <span className="v2-top-spacer" />
                <button type="button" className="v2-btn ghost" onClick={closeUninstall}>
                  {ts('知道了')}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="v2-confirm">
                <div className="v2-confirm-icon">
                  <TrashIcon />
                </div>
                <div>
                  <b className="v2-confirm-title">{ts('卸载 AstralParty.Toys？')}</b>
                  <ul className="v2-confirm-lines">
                    <li>
                      {ts('会删除程序')}{' '}
                      <span className={styles.v2UnPath}>{uninstallState.info.exePath || ''}</span>
                    </li>
                    <li>
                      {ts('回放不会删除，在')}{' '}
                      <span className={styles.v2UnPath}>{uninstallState.info.libraryRoot || ''}</span>
                    </li>
                  </ul>
                </div>
              </div>
              <div className={styles.v2UnOpts}>
                {(uninstallState.info.games ?? [])
                  .filter((g) => g.hasLoader && g.managed)
                  .map((g) => (
                    <label key={g.id} className={styles.v2UnOpt}>
                      <input
                        type="checkbox"
                        disabled={Boolean(uninstallState.info.gameRunning)}
                        checked={Boolean(unGames[g.id])}
                        onChange={(e) =>
                          setUnGames((prev) => ({ ...prev, [g.id]: e.target.checked }))
                        }
                      />
                      <span>
                        <span className="v2-tag">{g.editionLabel || ''}</span>{' '}
                        {g.version ? `v${g.version}` : ''}
                        <br />
                        <span className={styles.v2UnPath}>{g.directory}</span>
                      </span>
                    </label>
                  ))}
                <label className={styles.v2UnOpt}>
                  <input
                    type="checkbox"
                    checked={unSettings}
                    onChange={(e) => setUnSettings(e.target.checked)}
                  />
                  <span>
                    {ts('一起删除设置和缓存')}
                  </span>
                </label>
              </div>
              <div className="v2-modal-foot">
                <span className="v2-top-spacer" />
                <button type="button" className="v2-btn ghost" onClick={closeUninstall}>
                  {ts('取消')}
                </button>
                <button
                  type="button"
                  className="v2-btn danger-fill"
                  onClick={() => {
                    const gameIds = Object.entries(unGames)
                      .filter(([, checked]) => checked)
                      .map(([id]) => id);
                    setUninstallRunning();
                    post({ type: 'appUninstall', gameIds, removeSettings: unSettings });
                  }}
                >
                  <TrashIcon />
                  {ts('卸载')}
                </button>
              </div>
            </>
          )
        ) : uninstallState.kind === 'running' ? (
          <div className="v2-modal-body" style={{ padding: '22px 18px' }}>
            <b>{ts('正在卸载…')}</b>
            <p className="v2-muted" style={{ margin: '6px 0 0' }}>
              {ts('请不要关闭程序。')}
            </p>
          </div>
        ) : uninstallState.kind === 'result' ? (
          <>
            <div className="v2-modal-head">
              <h1>{ts(uninstallState.result.ok ? '卸载完成，程序马上关闭' : '卸载没有完成')}</h1>
              {!uninstallState.result.ok ? (
                <button type="button" className="v2-icon-btn" onClick={closeUninstall}>
                  <CloseIcon />
                </button>
              ) : null}
            </div>
            <div className="v2-modal-body">
              <p style={{ marginTop: 0 }}>{uninstallState.result.message || ''}</p>
            </div>
            {!uninstallState.result.ok ? (
              <div className="v2-modal-foot">
                <span className="v2-top-spacer" />
                <button type="button" className="v2-btn ghost" onClick={closeUninstall}>
                  {ts('知道了')}
                </button>
              </div>
            ) : null}
          </>
        ) : null}
      </Dialog>
    </div>
  );
}
