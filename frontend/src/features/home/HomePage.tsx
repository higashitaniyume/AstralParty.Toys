import { useEffect, useMemo, useRef, useState } from 'react';
import { post } from '@/bridge/host';
import type { LaunchMode } from '@/bridge/protocol';
import { countUpdatableMods, normalizeWorkshopSource } from '@/features/mods/modUpdateHelpers';
import { getNonAstralGameWarning, isKnownAstralExe } from '@/features/mods/modsHelpers';
import { useModsStore } from '@/features/mods/modsStore';
import { useTargetGuard } from '@/hooks/useTargetGuard';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { TargetGuardNotice } from '@/ui/TargetGuardNotice';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  FolderIcon,
  InfoIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  SlidersIcon,
  UpgradeIcon,
} from '@/ui/icons';
import styles from './HomePage.module.css';

const GUIDE_SKIP_KEY = 'v2GuideSkipLoader';

const LAUNCH_MODES: ReadonlyArray<[LaunchMode, string, string]> = [
  ['steam', '从 Steam 启动', '已切到从 Steam 启动'],
  ['bypassSteam', '绕过 Steam 启动', '已切到绕过 Steam：不能用 Steam 大厅与邀请'],
  ['taptap', '从 TapTap 启动', '已切到从 TapTap 启动：要装好 TapTap PC 版'],
  ['bypassTapTap', '绕过 TapTap 启动', '已切到绕过 TapTap：直接启动游戏主程序'],
];

const SCAN_SOURCES: Record<string, string> = {
  steam: 'Steam 库',
  registry: '注册表',
  common: '常见位置',
  deep: '深度扫描',
};



function readGuideSkipped(): boolean {
  try {
    return localStorage.getItem(GUIDE_SKIP_KEY) === '1';
  } catch {
    return false;
  }
}

export function HomePage() {
  const { t, ts } = useI18n();
  const gameProfiles = useAppStore((s) => s.gameProfiles);
  const modStatusPayload = useAppStore((s) => s.modStatus);
  const librarySettings = useAppStore((s) => s.librarySettings);
  const modProfiles = useAppStore((s) => s.modProfiles);
  const replayLibrary = useAppStore((s) => s.replayLibrary);
  const skinsProfiles = useAppStore((s) => s.skinsProfiles);
  const gameScan = useAppStore((s) => s.gameScan);
  const launchMode = useAppStore((s) => s.launchMode);
  const setLaunchModeState = useAppStore((s) => s.setLaunchMode);
  const showToast = useAppStore((s) => s.showToast);
  const navigate = useAppStore((s) => s.navigate);
  const openContextMenu = useAppStore((s) => s.openContextMenu);
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);
  const workshopSource = useModsStore((s) => s.workshopSource);
  const workshopVersions = useModsStore((s) => s.workshopVersions);
  const { isUnsupported } = useTargetGuard();

  const [launchBusy, setLaunchBusy] = useState(false);
  const [modeLocked, setModeLocked] = useState(false);
  const [guideSkipped, setGuideSkipped] = useState(() => readGuideSkipped());
  const [guideInstalling, setGuideInstalling] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);
  const [selectedDrive, setSelectedDrive] = useState('');

  const autoScannedRef = useRef(false);
  const lastModAskRef = useRef(0);
  const launchTimersRef = useRef<number[]>([]);
  const installTimerRef = useRef<number | undefined>(undefined);

  const profiles = gameProfiles?.profiles ?? [];
  const activeGame = profiles.find((p) => p.active);
  const modStatus = modStatusPayload?.status;
  const builtInIds = modStatusPayload?.builtInMods ?? [];
  const builtInCount = builtInIds.length;
  const launchDisabledByTarget = isUnsupported('launchGame');
  const currentWorkshopSource = normalizeWorkshopSource(librarySettings?.workshopUrl);

  const updatableModsCount = useMemo(() => {
    if (launchDisabledByTarget) return 0;
    return countUpdatableMods(
      modStatus?.mods ?? [],
      builtInIds,
      workshopVersions,
      workshopSource,
      currentWorkshopSource,
    );
  }, [
    launchDisabledByTarget,
    modStatus?.mods,
    builtInIds,
    workshopVersions,
    workshopSource,
    currentWorkshopSource,
  ]);

  useEffect(() => {
    const now = Date.now();
    if (now - lastModAskRef.current > 10000) {
      lastModAskRef.current = now;
      post({ type: 'modStatus' });
    }
    if (!modProfiles) {
      post({ type: 'modProfilesGet' });
    }
  }, [modProfiles]);

  useEffect(() => {
    if (!launchDisabledByTarget) {
      post({ type: 'workshopModVersions' });
    }
  }, [launchDisabledByTarget, currentWorkshopSource]);

  useEffect(() => {
    if (gameProfiles && !activeGame && !gameScan && !autoScannedRef.current) {
      autoScannedRef.current = true;
      post({ type: 'gameScanQuick' });
    }
  }, [gameProfiles, activeGame, gameScan]);

  useEffect(() => {
    if (!selectedDrive && gameProfiles?.drives?.length) {
      setSelectedDrive(gameProfiles.drives[0] ?? '');
    }
  }, [gameProfiles?.drives, selectedDrive]);

  useEffect(() => {
    if (guideInstalling && modStatus?.installed && modStatus?.loaderManaged) {
      setGuideInstalling(false);
      setJustInstalled(true);
      window.clearTimeout(installTimerRef.current);
    }
  }, [guideInstalling, modStatus?.installed, modStatus?.loaderManaged]);

  useEffect(() => {
    return () => {
      launchTimersRef.current.forEach((id) => window.clearTimeout(id));
      window.clearTimeout(installTimerRef.current);
    };
  }, []);

  const startGuideInstall = () => {
    setGuideInstalling(true);
    window.clearTimeout(installTimerRef.current);
    installTimerRef.current = window.setTimeout(() => setGuideInstalling(false), 120000);
    post({ type: 'modInstall', overwriteDll: false, allowDowngrade: false });
  };

  const proceedGuideInstall = () => {
    if (!activeGame) return;
    const warning = getNonAstralGameWarning(modStatus, activeGame);
    if (!warning) {
      startGuideInstall();
      return;
    }
    openConfirmDelete({
      title: ts('这个目录看起来不是吉星派对，还要安装吗？'),
      lines: [
        warning.reason,
        `加载器会写进：${warning.directory}`,
        ts(warning.detail),
      ],
      okLabel: ts('仍然安装'),
      onConfirm: startGuideInstall,
    });
  };

  const handleGuideInstall = () => {
    if (guideInstalling || !activeGame) return;
    if (modStatus?.gameRunning) {
      useModsStore.getState().setGameRunningWarning({
        actionLabel: ts('安装加载器'),
        onRetry: proceedGuideInstall,
      });
      return;
    }
    proceedGuideInstall();
  };

  const handleLaunch = () => {
    if (launchBusy || launchDisabledByTarget) return;
    setLaunchBusy(true);
    setModeLocked(true);
    post({ type: 'launchGame', mode: launchMode });
    launchTimersRef.current.forEach((id) => window.clearTimeout(id));
    launchTimersRef.current = [
      window.setTimeout(() => setLaunchBusy(false), 5000),
      window.setTimeout(() => setModeLocked(false), 6000),
    ];
  };

  const selectLaunchMode = (mode: LaunchMode) => {
    if (modeLocked || launchMode === mode) return;
    setLaunchModeState(mode);
    post({ type: 'setLaunchMode', mode });
    const desc = LAUNCH_MODES.find((m) => m[0] === mode)?.[2];
    if (desc) showToast(desc);
  };

  const handleCopyPath = async () => {
    if (!activeGame?.directory) return;
    try {
      await navigator.clipboard.writeText(activeGame.directory);
      showToast('已复制路径');
    } catch {
      showToast(`复制失败：${activeGame.directory}`);
    }
  };

  // First-run step 1: No active game directory yet
  if (gameProfiles && !activeGame) {
    const candidates = gameScan?.candidates ?? [];
    const mainCandidates = candidates.filter((c) => Boolean(c.valid) && (Boolean(c.isKnownAstralGame) || isKnownAstralExe(c.exeName)));
    const otherCandidates = candidates.filter((c) => !(Boolean(c.valid) && (Boolean(c.isKnownAstralGame) || isKnownAstralExe(c.exeName))));
    const drives = gameProfiles.drives ?? [];

    return (
      <div className="v2-page">
        <div className="v2-head">
          <h1>{ts('开始使用')}</h1>
        </div>
        <div className={`v2-card ${styles.v2Guide}`}>
          <div className={styles.v2GuideSteps}>
            <span className={`${styles.v2GuideStep} on`}>
              <i>1</i>
              {ts('找到游戏')}
            </span>
            <span className={styles.v2GuideSep} />
            <span className={styles.v2GuideStep}>
              <i>2</i>
              {ts('安装模组')}
            </span>
          </div>

          {!gameScan || gameScan.running ? (
            <div className={styles.v2GuideBody}>
              <b>{ts(gameScan?.mode === 'deep' ? '正在深度扫描' : '正在查找吉星派对')}…</b>
              <p className="v2-muted">
                {ts(gameScan?.message || '正在读取游戏目录…')}
                {gameScan?.current ? (
                  <>
                    <br />
                    <span className="mono">{gameScan.current}</span>
                  </>
                ) : null}
              </p>
              <div className={styles.v2GuideProgress}>
                <i />
              </div>
              {gameScan?.mode === 'deep' ? (
                <div className={styles.v2GuideActions}>
                  <button
                    type="button"
                    className="v2-btn ghost"
                    onClick={() => post({ type: 'gameScanCancel' })}
                  >
                    {ts('取消')}
                  </button>
                </div>
              ) : null}
            </div>
          ) : mainCandidates.length > 0 ? (
            <>
              <div className={styles.v2GuideBody}>
                <b>
                  {mainCandidates.length === 1
                    ? ts('找到了吉星派对，确认一下目录对不对')
                    : ts(`找到 ${mainCandidates.length} 个吉星派对，选一个作为当前游戏`)}
                </b>
                {mainCandidates.length > 1 ? (
                  <p className="v2-muted">{ts('另一个以后可以在「设置 → 游戏目录」里添加。')}</p>
                ) : null}
              </div>
              {mainCandidates.map((c, idx) => (
                <div key={c.directory} className="v2-row">
                  <span className="k">
                    <span className="v2-tag">{c.editionLabel || ''}</span>
                  </span>
                  <span className={`v ${styles.v2GuideCand}`}>
                    {c.exeName || ''}{' '}
                    {!c.valid ? (
                      <span className="v2-badge warn" title={ts('没检测到标准 Unity 结构')}>
                        {ts('结构可疑')}
                      </span>
                    ) : null}
                    <span className="v2-muted">· {ts(SCAN_SOURCES[c.source ?? ''] || '')}</span>
                    <br />
                    <span className="v2-muted mono">{c.directory}</span>
                  </span>
                  <button
                    type="button"
                    className={`v2-btn ${idx === 0 ? 'primary' : 'line'}`}
                    onClick={() =>
                      post({ type: 'gameProfileAddPath', directory: c.directory, activate: true })
                    }
                  >
                    {ts('用这个')}
                  </button>
                </div>
              ))}
              {otherCandidates.length > 0 ? (
                <details className={`v2-mini ${styles.v2GuideOthers}`}>
                  <summary>{ts(`还找到 ${otherCandidates.length} 个别的游戏（多半不是吉星派对）`)}</summary>
                  {otherCandidates.map((c) => (
                    <div key={c.directory} className="v2-row">
                      <span className="k">
                        <span className="v2-tag">{c.editionLabel || ''}</span>
                      </span>
                      <span className={`v ${styles.v2GuideCand}`}>
                        {c.exeName || ''}
                        <br />
                        <span className="v2-muted mono">{c.directory}</span>
                      </span>
                      <button
                        type="button"
                        className="v2-btn line"
                        onClick={() =>
                          post({ type: 'gameProfileAddPath', directory: c.directory, activate: true })
                        }
                      >
                        {ts('用这个')}
                      </button>
                    </div>
                  ))}
                </details>
              ) : null}
              <div className={`v2-row ${styles.v2GuideFoot}`}>
                <span className="v v2-muted">{ts('都不对？')}</span>
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={() => post({ type: 'gameProfileBrowse' })}
                >
                  <FolderIcon />
                  {ts('手动选择…')}
                </button>
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={() => post({ type: 'gameScanQuick' })}
                >
                  <RefreshIcon />
                  {ts('重新查找')}
                </button>
              </div>
            </>
          ) : (
            <div className={styles.v2GuideBody}>
              <b>
                {gameScan.message
                  ? ts(gameScan.message)
                  : ts(gameScan.mode === 'deep' ? '这个盘上没找到吉星派对' : '常见位置没找到吉星派对')}
              </b>
              <p className="v2-muted">
                {ts('请先确认游戏已经安装。然后可以直接选择游戏文件夹，或者对某个盘做深度扫描（会慢一些）。')}
              </p>
              <div className={styles.v2GuideActions}>
                <select
                  className="v2-select"
                  style={{ minWidth: '90px' }}
                  value={selectedDrive}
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
                  onClick={() => selectedDrive && post({ type: 'gameScanDeep', drive: selectedDrive })}
                >
                  <SearchIcon />
                  {ts('深度扫描')}
                </button>
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={() => post({ type: 'gameScanQuick' })}
                >
                  <RefreshIcon />
                  {ts('重新查找')}
                </button>
                <span className="v2-top-spacer" />
                <button
                  type="button"
                  className="v2-btn primary"
                  onClick={() => post({ type: 'gameProfileBrowse' })}
                >
                  <FolderIcon />
                  {ts('手动选择文件夹…')}
                </button>
              </div>
            </div>
          )}
        </div>
        <p className={styles.v2GuideHint}>
          {ts('要找的是')} <span className="mono">AstralParty</span> {ts('开头的 exe 所在的文件夹。Steam 版通常在')}{' '}
          <span className="mono">steamapps\common\Astral Party</span> {ts('下面的子文件夹里。')}
        </p>
      </div>
    );
  }

  // Loader status summary
  const loaderSummary = (() => {
    if (!modStatus) return ts('正在读取加载器状态…');
    const state = modStatus.installState || '';
    if (state === 'error') return ts('加载器状态读取异常');
    if (state === 'no_bundle' || (modStatus.bundleLoaderPresent === false && !modStatus.loaderPresent && !modStatus.loaderRootExists)) {
      return ts('加载器：缺少内置文件');
    }
    if (state === 'disabled') return ts('加载器已停用');
    if (state === 'dll_missing' || modStatus.loaderMissing) {
      return ts(modStatus.loaderDisabled ? '加载器已停用' : '加载器 DLL 缺失');
    }
    if (state === 'mismatch' || (modStatus.coreMissing && !modStatus.loaderManaged)) {
      return ts('加载器文件与版本清单不一致，请退出游戏后重新更新');
    }
    if (state === 'foreign') {
      return modStatus.foreignDllDescription
        ? `检测到其他 version.dll（${modStatus.foreignDllDescription}）`
        : ts('检测到其他 version.dll（非本工具安装）');
    }
    if (state === 'core_missing' || modStatus.coreMissing) {
      return ts('加载器核心缺失，模组不会加载');
    }
    if (state === 'incomplete') return ts('加载器未安装完整，请前往模组页修复');
    if (state === 'not_installed' || !modStatus.installed) return ts('加载器未安装');
    if (!modStatus.loaderManaged) return ts('检测到其他 version.dll（非本工具安装）');
    const mods = modStatus.mods ?? [];
    const enabledCount = mods.filter((m) => m.enabled !== false).length;
    const ver = modStatus.installedVersion ? `v${modStatus.installedVersion} ` : '';
    return `CesiumLoader ${ver}· ${enabledCount} ${ts('个模组已启用')}`;
  })();

  const loaderGuideState = (() => {
    if (!activeGame || !modStatus || !modStatus.gameDirectory || activeGame.directoryExists === false || modStatus.loaderMissing) {
      return null;
    }
    const state = modStatus.installState || '';
    if (state === 'foreign') return 'foreign';
    if (state === 'mismatch') return 'mismatch';
    if (state === 'incomplete') return 'incomplete';
    if (state === 'ready') return null;
    if (state === 'disabled' || state === 'dll_missing' || state === 'core_missing' || state === 'error') {
      return null;
    }
    if (state === 'not_installed') return modStatus.bundleLoaderPresent === false ? 'bundle' : 'install';
    if (modStatus.installed) return modStatus.loaderManaged ? null : 'foreign';
    return modStatus.bundleLoaderPresent === false ? 'bundle' : 'install';
  })();

  const showGuideCard = justInstalled || (loaderGuideState !== null && !guideSkipped);
  const launchBtnStyle =
    showGuideCard && !justInstalled && loaderGuideState !== 'bundle' ? 'line' : 'primary';

  const running = Boolean(modStatus?.gameRunning ?? replayLibrary?.gameRunning);
  const currentModeLabel = LAUNCH_MODES.find((m) => m[0] === launchMode)?.[1] ?? LAUNCH_MODES[0]![1];

  const replayEntries = Array.isArray(replayLibrary?.entries)
    ? (replayLibrary.entries as Array<Record<string, unknown>>)
        .slice()
        .sort((a, b) => Number(b.sortTime ?? 0) - Number(a.sortTime ?? 0))
    : [];
  const latestReplay = replayEntries[0];

  const modsList = modStatus?.mods ?? [];
  const enabledModsCount = modsList.filter((m) => m.enabled !== false).length;

  const skinList = Array.isArray(skinsProfiles?.profiles)
    ? (skinsProfiles.profiles as Array<Record<string, unknown>>)
    : [];
  const activeSkinKey = String(skinsProfiles?.activeSkin ?? '');
  const activeSkinObj = skinList.find(
    (p) => String(p.name ?? '').toLowerCase() === activeSkinKey.toLowerCase(),
  );
  const activeSkinName = activeSkinObj
    ? String(activeSkinObj.displayName || activeSkinObj.name || '')
    : activeSkinKey === '__game_default__'
      ? ts('游戏默认')
      : activeSkinKey;

  const modProfileList = modProfiles?.profiles ?? [];
  const activeModProfile = modProfileList.find((p) => p.active);

  return (
    <div className="v2-page">
      <div className="v2-head">
        <h1>{ts('概览')}</h1>
      </div>

      <TargetGuardNotice />

      {showGuideCard ? (
        <div className={`v2-card ${styles.v2Guide}`}>
          <div className={styles.v2GuideSteps}>
            <span className={`${styles.v2GuideStep} ${justInstalled ? 'done' : 'done'}`}>
              <i>
                <CheckIcon />
              </i>
              {ts('找到游戏')}
            </span>
            <span className={styles.v2GuideSep} />
            <span className={`${styles.v2GuideStep} ${justInstalled ? 'done' : 'on'}`}>
              <i>{justInstalled ? <CheckIcon /> : 2}</i>
              {ts('安装模组')}
            </span>
          </div>

          {justInstalled ? (
            <div className={styles.v2GuideBody}>
              <b>{ts('模组装好了')}</b>
              <p className="v2-muted">
                {enabledModsCount} / {modsList.length} {ts('个模组已启用')}，
                {ts(modStatus?.gameRunning ? '游戏正在运行，重启游戏后生效' : '启动游戏后生效')}。
                {ts('想开关或配置模组，去「模组」页。')}
              </p>
              <div className={styles.v2GuideActions}>
                <span className="v2-top-spacer" />
                <button type="button" className="v2-btn ghost" onClick={() => navigate('mods')}>
                  {ts('去模组页')}
                </button>
                <button type="button" className="v2-btn ghost" onClick={() => setJustInstalled(false)}>
                  {ts('知道了')}
                </button>
              </div>
            </div>
          ) : loaderGuideState === 'foreign' ? (
            <div className={styles.v2GuideBody}>
              <b>{ts('游戏目录里已经有别的 version.dll')}</b>
              <p className="v2-muted">
                {modStatus?.foreignDllDescription
                  ? `检测到：${modStatus.foreignDllDescription}。它不是本工具安装的 CesiumLoader，所以不能直接安装，请去模组页确认并处理。`
                  : ts('它不是本工具装的（可能是旧版变速器或第三方文件），所以不能直接安装。去模组页看处理办法。')}
              </p>
              <div className={styles.v2GuideActions}>
                <span className="v2-top-spacer" />
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={() => {
                    try {
                      localStorage.setItem(GUIDE_SKIP_KEY, '1');
                    } catch {
                      // Ignore
                    }
                    setGuideSkipped(true);
                    showToast('以后想装模组，去「模组」页点「安装加载器」');
                  }}
                >
                  {ts('以后再说')}
                </button>
                <button type="button" className="v2-btn primary" onClick={() => navigate('mods')}>
                  {ts('去模组页处理')}
                </button>
              </div>
            </div>
          ) : loaderGuideState === 'mismatch' || loaderGuideState === 'incomplete' ? (
            <div className={styles.v2GuideBody}>
              <b>
                {ts(
                  loaderGuideState === 'mismatch'
                    ? '加载器文件与版本清单不一致'
                    : '加载器尚未安装完整',
                )}
              </b>
              <p className="v2-muted">
                {modStatus?.message ||
                  ts(
                    loaderGuideState === 'mismatch'
                      ? '可能是更新被中断或手动替换了文件，部分模组可能无法加载。去模组页覆盖更新或重装即可修复。'
                      : '部分必需文件缺失或已损坏，去模组页修复安装即可。',
                  )}
              </p>
              <div className={styles.v2GuideActions}>
                <span className="v2-top-spacer" />
                <button type="button" className="v2-btn primary" onClick={() => navigate('mods')}>
                  {ts('去模组页修复')}
                </button>
              </div>
            </div>
          ) : loaderGuideState === 'bundle' ? (
            <div className={styles.v2GuideBody}>
              <b>{ts('现在没法安装模组')}</b>
              <p className="v2-muted">{ts('这个程序缺少内置的加载器文件，请换用完整发布包。')}</p>
            </div>
          ) : (
            <div className={styles.v2GuideBody}>
              <b>{ts('安装模组')}</b>
              <p className="v2-muted">
                {ts('模组要靠加载器 CesiumLoader 才能运行。点一下，就会把加载器')}
                {modStatus?.embeddedVersion ? ` v${modStatus.embeddedVersion}` : ''}
                {builtInCount ? ` ${ts('和')} ${builtInCount} ${ts('个')}` : ''}
                {ts('内置模组一起装进游戏目录。不需要联网，以后可以在「模组」页开关或卸载。')}
              </p>
              <p className="v2-muted">{ts('模组不是游戏官方提供的，在线使用可能违反游戏规则，风险自负。')}</p>
              {modStatus?.gameRunning ? (
                <div className="v2-notice">
                  <InfoIcon />
                  <span>{ts('游戏正在运行：可以安装，但要重启游戏才生效')}</span>
                </div>
              ) : null}
              {activeGame?.directory ? (
                <div className={styles.v2GuideTarget}>
                  <span className="v2-muted">{ts('装到')}</span>
                  <span className="mono" title={activeGame.directory}>
                    {activeGame.directory}
                  </span>
                </div>
              ) : null}
              <div className={styles.v2GuideActions}>
                <span className="v2-top-spacer" />
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={() => {
                    try {
                      localStorage.setItem(GUIDE_SKIP_KEY, '1');
                    } catch {
                      // Ignore
                    }
                    setGuideSkipped(true);
                    showToast('以后想装模组，去「模组」页点「安装加载器」');
                  }}
                >
                  {ts('以后再说')}
                </button>
                <button
                  type="button"
                  className="v2-btn primary big"
                  disabled={guideInstalling}
                  onClick={handleGuideInstall}
                >
                  <DownloadIcon />
                  {ts(guideInstalling ? '正在安装…' : '安装模组')}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}

      <div className="v2-card">
        <div className="v2-hero">
          <div className="v2-hero-art game-icon">
            <img src="images/astralparty-game-icon.webp" alt={ts('吉星派对')} decoding="async" />
          </div>
          <div className="v2-hero-text">
            <div className="v2-hero-title">
              <span>{ts('吉星派对')}</span>
              {activeGame?.editionLabel ? (
                <span className="v2-tag">{activeGame.editionLabel}</span>
              ) : null}
              {running ? (
                <span className="v2-badge pink">{ts('运行中')}</span>
              ) : activeGame?.directoryExists === false ? (
                <span className="v2-badge warn">{ts('目录不存在')}</span>
              ) : (
                <span className="v2-badge">{ts('就绪')}</span>
              )}
            </div>
            <div className="v2-hero-sub">{loaderSummary}</div>
          </div>
          <div className="v2-hero-actions">
            {updatableModsCount > 0 ? (
              <button
                type="button"
                className={`v2-btn ${styles.v2HomeModUpdates}`}
                onClick={() => navigate('mods')}
              >
                <UpgradeIcon />
                <span>{t('home.mods_updatable_hint', { count: updatableModsCount })}</span>
              </button>
            ) : null}
            <div className={styles.v2Split}>
              <button
                type="button"
                className={`v2-btn ${launchBtnStyle} big`}
                disabled={launchBusy || launchDisabledByTarget}
                title={launchDisabledByTarget ? ts('移动设备不支持启动本机游戏') : undefined}
                onClick={handleLaunch}
              >
                <PlayIcon />
                {ts(launchBusy ? '正在启动…' : '启动游戏')}
              </button>
              <button
                type="button"
                data-v2menu=""
                className={`v2-btn ${launchBtnStyle} big`}
                title={ts('启动方式')}
                disabled={launchDisabledByTarget}
                onClick={(e) => {
                  openContextMenu(e.currentTarget, [
                    ...LAUNCH_MODES.map(([mode, label]) => ({
                      label: ts(label),
                      icon: launchMode === mode ? <CheckIcon /> : undefined,
                      disabled: modeLocked,
                      onSelect: () => selectLaunchMode(mode),
                    })),
                    ...(modeLocked
                      ? [{ type: 'separator' as const }, { label: ts('游戏启动中，稍后再切换'), disabled: true }]
                      : []),
                  ]);
                }}
              >
                <ChevronDownIcon />
              </button>
            </div>
          </div>
        </div>

        <div className="v2-row">
          <span className="k">{ts('游戏目录')}</span>
          <span className="v mono" title={activeGame?.directory || ''}>
            {activeGame?.directory || '—'}
          </span>
          <button
            type="button"
            className="v2-icon-btn"
            title={ts('复制路径')}
            aria-label={ts('复制路径')}
            onClick={handleCopyPath}
          >
            <CopyIcon />
          </button>
          <button
            type="button"
            data-v2menu=""
            className="v2-btn ghost"
            onClick={(e) => {
              openContextMenu(e.currentTarget, [
                ...profiles.map((p) => ({
                  label: `[${p.editionLabel || ''}] ${p.label}${p.directoryExists === false ? `（${ts('目录不存在')}）` : ''}`,
                  icon: p.active ? <CheckIcon /> : undefined,
                  onSelect: () => {
                    if (!p.active) post({ type: 'gameProfileSetActive', id: p.id });
                  },
                })),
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
              ]);
            }}
          >
            <FolderIcon />
            <span>{activeGame?.label || activeGame?.editionLabel || ts('切换')}</span>
            <ChevronDownIcon />
          </button>
        </div>

        <div className="v2-row">
          <span className="k">{ts('启动方式')}</span>
          <span className="v">
            {ts(currentModeLabel)}
            {modeLocked ? (
              <span className="v2-muted" style={{ marginLeft: '12px' }}>
                {ts('游戏启动中，稍后可切换')}
              </span>
            ) : null}
          </span>
        </div>

        <div className={styles.v2LaunchModeGrid} role="radiogroup" aria-label={ts('启动方式')}>
          {LAUNCH_MODES.map(([mode, label, desc]) => {
            const selected = launchMode === mode;
            return (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={modeLocked || launchDisabledByTarget}
                className={`${styles.v2LaunchMode}${selected ? ' on' : ''}`}
                title={ts(desc)}
                onClick={() => selectLaunchMode(mode)}
              >
                <span className={styles.v2LaunchModeName}>{ts(label)}</span>
                <span className={styles.v2LaunchModeDesc}>{ts(desc)}</span>
              </button>
            );
          })}
        </div>

        <div className={`v2-notice ${styles.v2LaunchNotice}`}>
          <InfoIcon />
          <span>{ts('声明：非 Steam 和 TapTap 渠道不得使用 Toys 启动，请自行从对应平台启动。')}</span>
        </div>
      </div>

      <div className="v2-card">
        <button
          type="button"
          className="v2-row link"
          onClick={() => {
            if (!latestReplay) {
              navigate('tools');
              return;
            }
            if (latestReplay.healthy === false) {
              showToast(`这局无法解析：${String(latestReplay.error ?? '')}`);
              navigate('tools');
              return;
            }
            post({ type: 'openRecentReplay', token: String(latestReplay.token ?? '') });
          }}
        >
          <span className="k">{ts('最近对局')}</span>
          <span className="v">
            {latestReplay ? (
              [
                latestReplay.finishText,
                latestReplay.mapName,
                latestReplay.roundCount ? `${latestReplay.roundCount} ${ts('回合')}` : '',
              ]
                .filter((v) => v && v !== '—')
                .join(' · ') || `#${String(latestReplay.replayId ?? '')}`
            ) : (
              <span className="v2-muted">{ts('还没有回放')}</span>
            )}
          </span>
          <ChevronRightIcon className="chev" />
        </button>

        <div className="v2-row">
          <span className="k">{ts('模组方案')}</span>
          <select
            id="v2HomeProfile"
            className="v2-select"
            aria-label={ts('选择模组方案')}
            disabled={!modProfileList.length || isUnsupported('modProfiles')}
            value={activeModProfile?.name ?? ''}
            onChange={(e) => {
              if (e.target.value) {
                post({ type: 'modProfilePlan', name: e.target.value });
                navigate('mods');
              }
            }}
          >
            {!modProfileList.length ? (
              <option value="">{ts('还没有保存方案')}</option>
            ) : (
              <>
                {!activeModProfile ? (
                  <option value="" disabled>
                    {ts('选择方案…')}
                  </option>
                ) : null}
                {modProfileList.map((p) => (
                  <option key={p.id || p.name} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </>
            )}
          </select>
          <span className="v2-muted" style={{ flex: 1 }}>
            {!modProfiles
              ? ts('读取中…')
              : activeModProfile
                ? ts('已应用')
                : ts('选中即套用')}
          </span>
          <button type="button" className="v2-btn ghost" onClick={() => navigate('mods')}>
            {ts('管理')}
          </button>
        </div>

        <button type="button" className="v2-row link" onClick={() => navigate('mods')}>
          <span className="k">{ts('模组')}</span>
          <span className="v">
            {modStatus ? (
              `${enabledModsCount} / ${modsList.length} ${ts('已启用')}`
            ) : (
              <span className="v2-muted">{ts('查看与配置模组')}</span>
            )}
          </span>
          <ChevronRightIcon className="chev" />
        </button>

        <button type="button" className="v2-row link" onClick={() => navigate('skins')}>
          <span className="k">{ts('自定义')}</span>
          <span className="v">
            {skinsProfiles && activeSkinName
              ? `${ts('卡牌')}「${activeSkinName}」`
              : ts('卡牌、音效、资源包')}
          </span>
          <ChevronRightIcon className="chev" />
        </button>
      </div>

      <details className="v2-card">
        <summary>
          <div className="t">
            <b>{ts('高级操作')}</b>
            <small>{ts('扫描游戏目录、管理多个游戏版本')}</small>
          </div>
          <ChevronDownIcon />
        </summary>
        <div className="v2-adv">
          <div className="v2-row">
            <span className="n">{ts('快速扫描')}</span>
            <span className="d">{ts('在 Steam 库和常见位置查找游戏')}</span>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => {
                navigate('settings', { settingsTab: 'game' });
                post({ type: 'gameScanQuick' });
              }}
            >
              {ts('扫描')}
            </button>
          </div>
          <div className="v2-row">
            <span className="n">{ts('管理游戏目录')}</span>
            <span className="d">{ts('添加、改名、移除、深度扫描')}</span>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => navigate('settings', { settingsTab: 'game' })}
            >
              {ts('打开')}
            </button>
          </div>
        </div>
      </details>
    </div>
  );
}
