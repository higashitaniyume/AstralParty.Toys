import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import { GamePicker } from '@/ui/GamePicker';
import {
  ChevronDownIcon,
  CloseIcon,
  DownloadIcon,
  FolderIcon,
  FolderZipIcon,
  InfoIcon,
  RefreshIcon,
  SearchIcon,
  SlidersIcon,
  TrashIcon,
  UpgradeIcon,
} from '@/ui/icons';
import { ModProfilesCard } from './ModProfilesCard';
import { ModsModals } from './ModsModals';
import { normalizeWorkshopSource } from './modUpdateHelpers';
import {
  filterMods,
  findBatchItems,
  groupMods,
  indexMods,
  searchText,
  selectedModFiles,
  sortMods,
  visibleSelection,
  type ExtendedMod,
  type GroupMode,
  type SortMode,
} from './modList';
import { useModsStore } from './modsStore';
import { useWorkshopStore } from '@/features/workshop/workshopStore';
import './mods.css';

const PREF_SORT_KEY = 'v2ModsSort';
const PREF_GROUP_KEY = 'v2ModsGroup';

function readPref<T extends string>(key: string, fallback: T): T {
  try {
    return (localStorage.getItem(key) as T | null) || fallback;
  } catch {
    return fallback;
  }
}

function writePref(key: string, val: string) {
  try {
    localStorage.setItem(key, val);
  } catch {
    // Ignore storage errors
  }
}

function cmpVer(a: string, b: string): number {
  const pa = String(a)
    .replace(/^v/i, '')
    .split(/[.-]/)
    .map((n) => parseInt(n, 10) || 0);
  const pb = String(b)
    .replace(/^v/i, '')
    .split(/[.-]/)
    .map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

interface ExtendedModStatusInner {
  gameDirectory?: string;
  gameRunning?: boolean;
  installed?: boolean;
  loaderPresent?: boolean;
  loaderMissing?: boolean;
  loaderDisabled?: boolean;
  loaderManaged?: boolean;
  canRestoreLoader?: boolean;
  loaderRootExists?: boolean;
  bundleLoaderPresent?: boolean;
  coreMissing?: boolean;
  installedVersion?: string;
  installedSdkVersion?: string;
  embeddedVersion?: string;
  embeddedSdkVersion?: string;
  sdk?: Array<{ name?: string; fileName?: string; version?: string }>;
  mods?: ExtendedMod[];
}

export function ModsPage() {
  const { t, ts } = useI18n();
  const baseTooltipId = useId();
  const navigate = useAppStore((s) => s.navigate);
  const showToast = useAppStore((s) => s.showToast);
  const openContextMenu = useAppStore((s) => s.openContextMenu);
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);
  const modStatusPayload = useAppStore((s) => s.modStatus);
  const workshopUrl = useAppStore((s) => s.librarySettings?.workshopUrl);
  const mirrorType = useAppStore((s) => s.librarySettings?.githubMirrorType);
  const customMirrorUrl = useAppStore((s) => s.librarySettings?.customGitHubMirrorUrl);

  const updateInfo = useModsStore((s) => s.updateInfo);
  const progress = useModsStore((s) => s.progress);
  const workshopSource = useModsStore((s) => s.workshopSource);
  const workshopVersions = useModsStore((s) => s.workshopVersions);
  const workshopVersionsChecking = useModsStore((s) => s.workshopVersionsChecking);
  const workshopVersionsCheckedAt = useModsStore((s) => s.workshopVersionsCheckedAt);
  const workshopVersionsError = useModsStore((s) => s.workshopVersionsError);
  const batchUpdate = useModsStore((s) => s.batchUpdate);
  const batchUpdateResult = useModsStore((s) => s.batchUpdateResult);
  const speedSync = useModsStore((s) => s.speedSync);
  const speedPending = useModsStore((s) => s.speedPending);
  const busy = useModsStore((s) => s.busy);
  const recoveryBusy = useModsStore((s) => s.recoveryBusy);
  const packageImportPending = useModsStore((s) => s.packageImportPending);

  const setCheckingUpdate = useModsStore((s) => s.setCheckingUpdate);
  const startWorkshopVersionsCheck = useModsStore((s) => s.startWorkshopVersionsCheck);
  const startBatchUpdate = useModsStore((s) => s.startBatchUpdate);
  const setBatchUpdateResult = useModsStore((s) => s.setBatchUpdateResult);
  const setSpeedPending = useModsStore((s) => s.setSpeedPending);
  const setBusy = useModsStore((s) => s.setBusy);
  const setRecoveryBusy = useModsStore((s) => s.setRecoveryBusy);
  const openPackageImport = useModsStore((s) => s.openPackageImport);
  const openLogExport = useModsStore((s) => s.openLogExport);
  const setGameRunningWarning = useModsStore((s) => s.setGameRunningWarning);

  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortMode>(() => readPref(PREF_SORT_KEY, 'installed'));
  const [group, setGroup] = useState<GroupMode>(() => readPref(PREF_GROUP_KEY, 'kind'));
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(() => new Set());
  const [advOpen, setAdvOpen] = useState(false);

  // SpeedhackMod guard modals
  const [speedOffTarget, setSpeedOffTarget] = useState<ExtendedMod | null>(null);
  const [speedBatchDialog, setSpeedBatchDialog] = useState<{
    fileNames: string[];
    enabled: boolean;
    mode: 'toggle' | 'delete';
  } | null>(null);
  const [speedInput, setSpeedInput] = useState('');

  const selectAllRef = useRef<HTMLInputElement>(null);

  const s = (modStatusPayload?.status ?? modStatusPayload ?? null) as ExtendedModStatusInner | null;
  const builtInIds = useMemo(() => modStatusPayload?.builtInMods ?? [], [modStatusPayload?.builtInMods]);
  const allMods = useMemo(() => (s?.mods ?? []) as ExtendedMod[], [s?.mods]);

  const currentWorkshopSource = normalizeWorkshopSource(workshopUrl);

  useEffect(() => {
    post({ type: 'modStatus' });
    post({ type: 'modProfilesGet' });
    post({ type: 'modSyncSpeedhack' });
  }, []);

  useEffect(() => {
    post({ type: 'workshopModVersions' });
  }, [currentWorkshopSource]);

  const batchUpdateActive = Boolean(batchUpdate?.active);
  const isAnyBusy = busy || recoveryBusy || packageImportPending || batchUpdateActive;
  const isChecking = updateInfo.state === 'checking';
  const latestVer = updateInfo.latest;
  const checkedAtLabel = useMemo(() => {
    if (!updateInfo.checkedAt) return '';
    const d = new Date(updateInfo.checkedAt);
    return Number.isNaN(d.getTime())
      ? ''
      : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }, [updateInfo.checkedAt]);

  // Speedhack sync for current game directory
  const activeSpeedSync =
    speedSync?.gameDirectory?.toLowerCase() === s?.gameDirectory?.toLowerCase() ? speedSync : null;
  const baseSpeed = (() => {
    const raw = Number(activeSpeedSync?.config?.speedhackBaseSpeed ?? 1);
    return Number.isFinite(raw) && raw >= 1 ? raw : 1;
  })();
  const currentSpeed = Number(activeSpeedSync?.settings?.speed ?? baseSpeed);
  const speedMin = Number(
    activeSpeedSync?.settings?.mode === 'unity'
      ? (activeSpeedSync.settings.unityMinSpeed ?? 1)
      : (activeSpeedSync?.settings?.nativeMinSpeed ?? 1),
  );
  const speedMax = Number(
    activeSpeedSync?.settings?.mode === 'unity'
      ? (activeSpeedSync.settings.unityMaxSpeed ?? 10)
      : (activeSpeedSync?.settings?.nativeMaxSpeed ?? 100),
  );

  useEffect(() => {
    setSpeedInput(String(currentSpeed));
  }, [currentSpeed]);

  // Filter / Sort / Group
  const collator = useMemo(() => {
    try {
      return new Intl.Collator('zh-Hans-CN', { sensitivity: 'base' });
    } catch {
      return { compare: (a: string, b: string) => a.localeCompare(b) };
    }
  }, []);

  const { rows, byFile, enabledCount, speedMod } = useMemo(
    () => indexMods(allMods, builtInIds, workshopVersions, workshopSource, currentWorkshopSource),
    [allMods, builtInIds, workshopVersions, workshopSource, currentWorkshopSource],
  );
  const updatableRows = useMemo(() => rows.filter((row) => Boolean(row.update)), [rows]);
  const updatableSummaryTitle = useMemo(() => {
    if (!updatableRows.length) return '';
    const preview = updatableRows
      .slice(0, 8)
      .map((r) => `${r.name} v${r.update!.installed} → v${r.update!.latest}`)
      .join('、');
    const suffix = updatableRows.length > 8 ? ` 等 ${updatableRows.length} 个` : '';
    return `一键更新 ${updatableRows.length} 个模组：${preview}${suffix}`;
  }, [updatableRows]);
  const sorted = useMemo(() => sortMods(rows, sort, collator), [rows, sort, collator]);
  const searching = Boolean(query.trim());
  const search = useMemo(
    () => (searching ? sorted.map(({ mod }) => searchText(mod)) : null),
    [searching, sorted],
  );
  const { filteredList, toEnable, toDisable } = useMemo(
    () => filterMods(sorted, query, search),
    [sorted, query, search],
  );
  const groups = useMemo(() => groupMods(filteredList, group, t, ts), [filteredList, group, t, ts]);
  const selected = useMemo(() => selectedModFiles(byFile, selectedFiles), [byFile, selectedFiles]);
  const validSelectedCount = selected.length;
  const { allVisibleSelected, someVisibleSelected } = useMemo(
    () => visibleSelection(filteredList, selectedFiles),
    [filteredList, selectedFiles],
  );

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  const installedFlag = s?.installed === true || s?.loaderPresent === true;

  // Compute loader status verdict
  const loaderInfo = useMemo(() => {
    if (!s) {
      return { badge: '', cls: '', text: '', act: null as string | null, newer: '' };
    }
    const foreign = installedFlag && !s.loaderManaged;
    const newer =
      foreign && latestVer
        ? s.installedVersion
          ? cmpVer(latestVer, s.installedVersion) > 0
            ? latestVer
            : ''
          : latestVer
        : latestVer && s.installedVersion && cmpVer(latestVer, s.installedVersion) > 0
          ? latestVer
          : '';

    if (s.bundleLoaderPresent === false) {
      return {
        badge: ts('缺少内置文件'),
        cls: 'warn',
        text: ts('本程序缺少内置加载器文件，无法安装，请使用完整发布包'),
        act: null,
        newer,
      };
    }
    if (!s.gameDirectory) {
      return {
        badge: ts('未找到游戏'),
        cls: 'warn',
        text: ts('还没找到游戏目录，在下面「高级操作」里自动检测或手动选择'),
        act: 'adv',
        newer,
      };
    }
    if (s.coreMissing && !s.loaderManaged) {
      return {
        badge: ts('文件版本不一致'),
        cls: 'warn',
        text: s.gameRunning
          ? ts(
              '检测到加载器文件版本不一致（可能是游戏运行中更新被中断），部分模组可能无法加载。请先完全退出游戏，再覆盖更新或覆盖安装内置版本',
            )
          : newer
            ? ts(
                `检测到加载器文件版本不一致（可能是更新未完成），部分模组可能无法加载。点击下方按钮覆盖更新到 v${newer} 即可修复`,
              )
            : ts(
                '检测到加载器文件版本不一致（可能是更新未完成），部分模组可能无法加载。点击下方按钮覆盖更新或覆盖安装内置版本即可修复',
              ),
        act: 'repairMismatch',
        newer,
      };
    }
    if (s.coreMissing) {
      return {
        badge: ts('核心缺失'),
        cls: 'off',
        text: ts(
          'version.dll 在，但加载器核心 CesiumLoader.dll 缺失或损坏 —— 游戏能启动，只是不会加载任何模组。点「恢复加载器」把它补回来',
        ),
        act: 'restore',
        newer,
      };
    }
    if (s.loaderMissing) {
      return {
        badge: s.loaderDisabled ? ts('已停用') : ts('DLL 缺失'),
        cls: 'off',
        text: s.canRestoreLoader
          ? `模组与配置都还在，可以恢复加载器（保留版本 ${s.installedVersion ? `v${s.installedVersion}` : '未知'}）`
          : ts('保留的组件读不出加载器版本，请重新安装或更新'),
        act: 'restore',
        newer,
      };
    }
    if (!installedFlag) {
      return {
        badge: ts('未安装'),
        cls: 'off',
        text: ts('安装后加载器和内置模组会一起装进游戏目录'),
        act: 'install',
        newer,
      };
    }
    if (foreign && newer) {
      return {
        badge: ts('文件不属于本工具 · 可更新'),
        cls: 'warn',
        text: `GitHub 最新 v${newer}，更新会覆盖游戏目录里那个不属于本工具的 version.dll`,
        act: 'updateForeign',
        newer,
      };
    }
    if (!s.loaderManaged) {
      return {
        badge: ts('文件不属于本工具'),
        cls: 'warn',
        text: ts('游戏目录里的 version.dll 不是本工具装的（可能是旧版变速器或第三方文件），仍可检查更新或覆盖安装内置版本'),
        act: 'foreign',
        newer,
      };
    }
    if (newer) {
      return {
        badge: ts('可更新'),
        cls: 'warn',
        text: `已装 v${s.installedVersion}，最新 v${newer}`,
        act: 'update',
        newer,
      };
    }
    const note = latestVer
      ? cmpVer(latestVer, s.installedVersion || '') === 0
        ? ts('已是最新')
        : ts('比 GitHub 上的更新')
      : s.embeddedVersion && cmpVer(s.installedVersion || '', s.embeddedVersion) === 0
        ? ts('与内置版本一致')
        : s.embeddedVersion && cmpVer(s.installedVersion || '', s.embeddedVersion) > 0
          ? `比程序内置的 v${s.embeddedVersion} 新`
          : '';
    return {
      badge: ts('已安装'),
      cls: '',
      text: `v${s.installedVersion || '?'}${note ? ` · ${note}` : ''}`,
      act: 'check',
      newer,
    };
  }, [installedFlag, latestVer, s, ts]);

  const guardGameRunning = (actionLabel: string, run: () => void) => {
    if (s?.gameRunning) {
      setGameRunningWarning({
        actionLabel,
        onRetry: run,
      });
      return;
    }
    run();
  };

  const startDownloadUpdate = (overwriteDll: boolean, actionLabel = ts('更新加载器')) => {
    guardGameRunning(actionLabel, () => {
      setBusy(true);
      post({ type: 'modDownloadUpdate', overwriteDll, allowDowngrade: false });
    });
  };

  const startRecovery = (restore: boolean) => {
    if (isAnyBusy) {
      showToast(ts('请等待当前操作完成。'));
      return;
    }
    const exec = () => {
      setRecoveryBusy(true);
      setBusy(true);
      post({
        type: restore ? 'modRestoreLoader' : 'modDisableLoader',
        mirrorType: mirrorType ?? 'auto',
        customMirrorUrl: customMirrorUrl ?? '',
      });
    };
    if (restore) {
      guardGameRunning(ts('恢复加载器'), exec);
      return;
    }
    exec();
  };

  const openReinstallConfirm = () => {
    if (!s) return;
    const foreign = installedFlag && !s.loaderManaged;
    const downgrade =
      Boolean(s.installedVersion && s.embeddedVersion) &&
      cmpVer(s.installedVersion!, s.embeddedVersion!) > 0;
    const runInstall = () =>
      post({ type: 'modInstall', overwriteDll: foreign, allowDowngrade: downgrade });
    if (s.gameRunning) {
      setGameRunningWarning({
        actionLabel: foreign ? ts('覆盖安装加载器') : ts('重新安装加载器'),
        onRetry: runInstall,
      });
      return;
    }
    openConfirmDelete({
      title: `安装程序内置的 v${s.embeddedVersion || '?'}？`,
      lines: [
        downgrade ? `你现在装的是 v${s.installedVersion}，这样会降级` : '',
        foreign ? ts('会覆盖游戏目录里那个不属于本工具的 version.dll') : '',
        ts('内置模组会一起装上'),
        ts('重启游戏后生效'),
      ].filter(Boolean),
      okLabel: downgrade ? ts('降级安装') : foreign ? ts('覆盖安装') : ts('安装'),
      onConfirm: runInstall,
    });
  };

  const toggleMod = useCallback((m: ExtendedMod, enabled: boolean) => {
    if (!enabled && m === speedMod && baseSpeed > 1.0001) {
      setSpeedOffTarget(m);
      return;
    }
    post({ type: 'modToggle', fileName: m.fileName, enabled });
  }, [baseSpeed, speedMod]);

  const needsSpeedGuard = (files: string[]) =>
    Boolean(speedMod && baseSpeed > 1.0001 && files.includes(speedMod.fileName));

  const batchToggle = (files: string[], enabled: boolean) => {
    const unique = [...new Set(files.filter(Boolean))];
    if (!unique.length) {
      showToast(ts('没有可操作的模组'));
      return;
    }
    if (!enabled && needsSpeedGuard(unique)) {
      setSpeedBatchDialog({ fileNames: unique, enabled, mode: 'toggle' });
      return;
    }
    post({ type: 'modToggleBatch', fileNames: unique, enabled });
    setSelectedFiles(new Set());
  };

  const batchDelete = (files: string[]) => {
    const unique = [...new Set(files.filter(Boolean))];
    if (!unique.length) {
      showToast(ts('没有可操作的模组'));
      return;
    }
    if (needsSpeedGuard(unique)) {
      setSpeedBatchDialog({ fileNames: unique, enabled: false, mode: 'delete' });
      return;
    }
    const items = findBatchItems(byFile, unique);
    const shown = items
      .slice(0, 10)
      .map((row) => row.name)
      .join('、');
    const suffix = items.length > 10 ? ` 等 ${items.length} 个` : '';
    const hasBuiltIn = items.some((row) => row.builtIn);
    openConfirmDelete({
      title: `删除 ${unique.length} 个模组？`,
      lines: [
        `将从游戏目录删除这些模组：${shown}${suffix}`,
        hasBuiltIn
          ? ts('其中包含内置模组，以后重新安装加载器时可以装回来')
          : ts('只想暂时不用的话，关掉开关就行，不必删除'),
        s?.gameRunning ? ts('游戏正在运行，重启游戏后生效') : '',
      ].filter(Boolean),
      onConfirm: () => {
        post({ type: 'modDeleteBatch', fileNames: unique });
        setSelectedFiles(new Set());
      },
    });
  };

  const saveSpeed = (nextSpeed: number) => {
    if (!activeSpeedSync?.config || activeSpeedSync.error || speedPending) return;
    if (!(nextSpeed >= speedMin && nextSpeed <= speedMax)) {
      showToast(t('speedhack.out_of_range', { min: speedMin, max: speedMax }));
      setSpeedInput(String(currentSpeed));
      return;
    }
    setSpeedPending(true);
    post({
      type: 'modSaveSpeedhack',
      gameDirectory: activeSpeedSync.gameDirectory,
      speedhackBaseSpeed: nextSpeed,
    });
  };

  const headNode = (primaryImport: boolean) => {
    const canOpen = Boolean(s?.gameDirectory);
    const canReinstall = canOpen && !isAnyBusy && s?.bundleLoaderPresent !== false;
    const checkLabel = isChecking
      ? ts('检查中…')
      : latestVer
        ? `GitHub 最新 v${latestVer}`
        : ts('检查 GitHub 更新');
    return (
      <div className="v2-head v2-mods-head">
        <h1>{ts('模组')}</h1>
        <span className="v2-top-spacer" />
        <button
          type="button"
          className="v2-btn primary"
          disabled={!canReinstall}
          title={`安装本程序内置的 CesiumLoader${s?.embeddedVersion ? ` v${s.embeddedVersion}` : ''}（含内置模组）`}
          onClick={openReinstallConfirm}
        >
          <DownloadIcon style={{ width: 15, height: 15 }} />
          {ts('重新安装内置版本')}
        </button>
        <button
          type="button"
          className="v2-btn line"
          disabled={isAnyBusy || isChecking}
          onClick={() => {
            setCheckingUpdate();
            post({ type: 'modCheckUpdate' });
            post({ type: 'workshopModVersions' });
          }}
        >
          <RefreshIcon style={{ width: 15, height: 15 }} />
          {checkLabel}
        </button>
        <button
          type="button"
          className="v2-btn line"
          disabled={!canOpen}
          onClick={() => post({ type: 'modOpenModsFolder' })}
        >
          <FolderIcon style={{ width: 15, height: 15 }} />
          {ts('打开 Mod 文件夹')}
        </button>
        <button
          type="button"
          className="v2-btn line"
          disabled={!canOpen}
          onClick={() => post({ type: 'modOpenLogsFolder' })}
        >
          <FolderIcon style={{ width: 15, height: 15 }} />
          {ts('打开日志文件夹')}
        </button>
        <button
          type="button"
          className="v2-btn primary"
          disabled={!canOpen}
          title={ts('按日期或近几次启动打包加载器日志与 LocalLow 的 Player.log 为 ZIP')}
          onClick={() => {
            openLogExport();
            post({ type: 'modLogExportPreview' });
          }}
        >
          <FolderZipIcon style={{ width: 15, height: 15 }} />
          {ts('导出日志')}
        </button>
        <button
          type="button"
          className="v2-btn line"
          disabled={!canOpen}
          onClick={() => post({ type: 'speedhackOpenGameDir' })}
        >
          <FolderIcon style={{ width: 15, height: 15 }} />
          {ts('打开游戏文件夹')}
        </button>
        <button
          type="button"
          className="v2-btn line"
          disabled={!canOpen || isAnyBusy}
          onClick={openPackageImport}
        >
          {ts('导入发布包')}
        </button>
        <button
          type="button"
          className="v2-btn line"
          disabled={!canOpen || isAnyBusy}
          onClick={() => {
            const foreign = Boolean(installedFlag && !s?.loaderManaged);
            startDownloadUpdate(foreign, ts('更新加载器'));
          }}
        >
          <DownloadIcon style={{ width: 15, height: 15 }} />
          {ts('从 GitHub 更新')}
        </button>
        <button
          type="button"
          className={`v2-btn ${primaryImport ? 'primary' : 'line'}`}
          disabled={!s || !(installedFlag || s.loaderRootExists)}
          onClick={() => post({ type: 'modPickImport' })}
        >
          {ts('导入模组')}
        </button>
      </div>
    );
  };

  // 下载进度及其它表单状态改变时复用原列表节点，勾选、语言和游戏状态更新仍会重新渲染。
  const gameRunning = s?.gameRunning;
  const renderedGroups = useMemo(
    () => groups.map((grp) => (
      <section
        key={grp.key}
        className={`v2-mod-group${grp.key === 'updatable' ? ' is-updatable' : ''}`}
      >
        {grp.title ? (
          <div className="v2-mod-group-head">
            <span>{grp.title}</span>
            <span className="n">{grp.mods.length}</span>
          </div>
        ) : null}
        {grp.mods.map(({ mod: m, builtIn, update: wsUpdate }) => {
          const off = m.enabled === false;
          const checked = selectedFiles.has(m.fileName);
          const tipId = `${baseTooltipId}-${encodeURIComponent(m.fileName)}`;
          const deps = (m.dependencies ?? [])
            .map((d) => `${d.id}${d.minVersion ? ` ≥ ${d.minVersion}` : ''}`)
            .join('、');

          return (
            <div key={m.fileName} className={`v2-mod${off ? ' off' : ''}${checked ? ' sel' : ''}`}>
              <label className="v2-check" title={ts('选中此模组')}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={isAnyBusy}
                  onChange={(e) => {
                    const nextChecked = e.target.checked;
                    setSelectedFiles((prev) => {
                      const next = new Set(prev);
                      if (nextChecked) next.add(m.fileName);
                      else next.delete(m.fileName);
                      return next;
                    });
                  }}
                />
                <span />
              </label>

              <div className="body">
                <div className="name">
                  <span>{m.displayName || m.name || m.fileName}</span>
                  {m.version ? (
                    <span className="v2-mod-version">
                      <span className="v2-tag">v{m.version}</span>
                      {wsUpdate ? (
                        <span className="v2-mod-update">
                          <button
                            type="button"
                            className="v2-mod-update-btn"
                            aria-describedby={tipId}
                            aria-label={t('mods.workshop_update_detail', {
                              name: m.displayName || m.name || m.fileName,
                            })}
                            onClick={() => {
                              useWorkshopStore.getState().openDetailState(wsUpdate.id, 'mod');
                              navigate('workshopDetail');
                              post({ type: 'workshopDetail', id: wsUpdate.id });
                            }}
                          >
                            <UpgradeIcon />
                          </button>
                          <span className="v2-mod-update-tip" role="tooltip" id={tipId}>
                            <span>{t('workshop.installed_version', { version: wsUpdate.installed })}</span>
                            <span>
                              {t('workshop.latest')} v{wsUpdate.latest}
                            </span>
                          </span>
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                  {builtIn ? (
                    <span className="v2-tag blue" title={ts('随加载器一起安装的内置模组')}>
                      {ts('内置')}
                    </span>
                  ) : (
                    <span className="v2-tag" title={ts('不是随加载器内置的：来自市场或手动导入')}>
                      {ts('第三方')}
                    </span>
                  )}
                  {m.disabledFolder || off ? (
                    <span
                      className="v2-tag"
                      title={
                        m.disabledFolder
                          ? ts('模组文件夹在 disabled_mods 里，加载器不会扫描这个目录')
                          : ts('已禁用')
                      }
                    >
                      {ts('已禁用')}
                    </span>
                  ) : null}
                  {(Number(m.permissions ?? 0) & 2) !== 0 ? (
                    <span
                      className="v2-badge warn"
                      title={ts('此模组声明可以操作游戏（模拟出牌 / 掷骰 / 移动等），请确认来源可信')}
                    >
                      {ts('可操作游戏')}
                    </span>
                  ) : null}
                </div>

                <div className="desc" title={m.description || ''}>
                  {m.description || ''}
                  {deps ? <span className="v2-muted">　依赖：{deps}</span> : null}
                </div>
              </div>

              <button
                type="button"
                className="v2-icon-btn"
                title={ts('配置')}
                aria-label={ts('配置')}
                onClick={() => post({ type: 'modReadConfigFields', fileName: m.fileName })}
              >
                <SlidersIcon />
              </button>

              <button
                type="button"
                className="v2-icon-btn"
                title={ts('更多')}
                aria-label={ts('更多')}
                onClick={(e) =>
                  openContextMenu(e.currentTarget, [
                    {
                      label: ts('配置…'),
                      icon: <SlidersIcon />,
                      onSelect: () => post({ type: 'modReadConfigFields', fileName: m.fileName }),
                    },
                    {
                      label: ts('打开模组目录'),
                      icon: <FolderIcon />,
                      onSelect: () =>
                        post({
                          type: 'modOpenModFolder',
                          fileName: m.fileName,
                          disabledFolder: Boolean(m.disabledFolder),
                        }),
                    },
                    { type: 'separator' },
                    {
                      label: ts('删除…'),
                      icon: <TrashIcon />,
                      onSelect: () =>
                        openConfirmDelete({
                          title: `删除模组「${m.displayName || m.name || m.fileName}」？`,
                          lines: [
                            `会从游戏目录删除 ${m.directoryName ? `${m.disabledFolder ? 'disabled_mods\\' : 'mods\\'}${m.directoryName}\\` : m.fileName}`,
                            builtIn
                              ? ts('这是内置模组，以后重新安装加载器时可以装回来')
                              : ts('这不是内置模组，删除后只能重新导入 DLL 或 ZIP'),
                            ts('只想暂时不用的话，关掉开关就行，不必删除'),
                            gameRunning ? ts('游戏正在运行，重启游戏后生效') : '',
                          ].filter(Boolean),
                          onConfirm: () => post({ type: 'modDelete', fileName: m.fileName }),
                        }),
                    },
                  ])
                }
              >
                ···
              </button>

              <label
                className="v2-switch"
                title={
                  off
                    ? ts('已停用：模组文件夹在 disabled_mods 里，加载器不会加载。打开开关会搬回 mods')
                    : ts('启用 / 停用（停用会把模组文件夹搬到 disabled_mods，重启游戏后生效）')
                }
              >
                <input
                  type="checkbox"
                  checked={!off}
                  onChange={(e) => toggleMod(m, e.target.checked)}
                />
                <span />
              </label>
            </div>
          );
        })}
      </section>
    )),
    [groups, selectedFiles, isAnyBusy, gameRunning, baseTooltipId, t, ts, navigate, openContextMenu, openConfirmDelete, toggleMod],
  );

  if (!s) {
    return (
      <div className="v2-page-wrap v2-mods-wrap">
        <div className="v2-page v2-page-wide v2-mods-page">
          <div className="v2-mods-inner">
            {headNode(true)}
            <div className="v2-mods-layout">
              <div className="v2-mods-ops">
                <div className="v2-card" aria-hidden="true">
                  <div className="v2-skel-row" style={{ borderTop: 0 }}>
                    <div className="v2-skel" style={{ width: 40, height: 40, borderRadius: 10, flex: 'none' }} />
                    <div style={{ flex: 1, display: 'grid', gap: 6 }}>
                      <div className="v2-skel v2-skel-block" style={{ width: '30%' }} />
                      <div className="v2-skel v2-skel-block" style={{ width: '55%' }} />
                    </div>
                    <div className="v2-skel" style={{ width: 110, height: 34, borderRadius: 8 }} />
                  </div>
                </div>
              </div>
              <div className="v2-mods-list">
                <div className="v2-card">
                  <div className="v2-card-title">
                    <span>{ts('已安装')}</span>
                  </div>
                  {Array.from({ length: 6 }, (_, i) => (
                    <div key={i} className="v2-skel-row" aria-hidden="true">
                      <div className="v2-skel" style={{ width: 36, height: 36, borderRadius: 8, flex: 'none' }} />
                      <div style={{ flex: 1, display: 'grid', gap: 6 }}>
                        <div className="v2-skel v2-skel-block" style={{ width: '38%' }} />
                        <div className="v2-skel v2-skel-block" style={{ width: '72%' }} />
                      </div>
                      <div className="v2-skel" style={{ width: 36, height: 20, borderRadius: 999 }} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
        <ModsModals />
      </div>
    );
  }

  const usable = installedFlag || Boolean(s.loaderRootExists);
  const loaderVerText = s.installedVersion || ts('版本未知');
  const sdkVerText = s.installedSdkVersion || s.sdk?.find((x) => x.version)?.version || ts('版本未知');
  const speedAvailable =
    installedFlag && !s.loaderDisabled && !s.coreMissing && Boolean(activeSpeedSync?.settings?.mode) && !activeSpeedSync?.error;
  const speedDisabled = !speedAvailable || isAnyBusy || speedPending;
  const speedOn = currentSpeed > 1.0001;
  const speedKey = String(activeSpeedSync?.settings?.toggleKey || 'Delete');
  const speedUpKey = String(activeSpeedSync?.settings?.speedUpKey || 'Equals');
  const speedDownKey = String(activeSpeedSync?.settings?.speedDownKey || 'Minus');
  const nativeSpeed = activeSpeedSync?.settings?.mode === 'native';
  const hotkeyReady = Boolean(speedMod && speedMod.enabled !== false);
  const loaderIsPrimary = ['install', 'restore', 'update'].includes(loaderInfo.act ?? '');

  const showProgress =
    Boolean(progress) && (progress?.active !== false || progress?.phase === 'done' || progress?.phase === 'error');
  const progressPct =
    progress?.percent !== undefined && Number.isFinite(progress.percent) && progress.percent >= 0
      ? progress.percent
      : -1;

  return (
    <div className="v2-page-wrap v2-mods-wrap">
      <div className={`v2-page v2-page-wide v2-mods-page${validSelectedCount ? ' v2-has-float' : ''}`}>
        <div className="v2-mods-inner">
          {headNode(!loaderIsPrimary)}

          <GamePicker disabled={isAnyBusy} />

          {s.gameRunning ? (
            <div className="v2-notice">
              <InfoIcon />
              <span>{ts('游戏正在运行：改动会保存，重启游戏后生效')}</span>
            </div>
          ) : null}

          {/* Loader Progress */}
          {showProgress ? (
            <div
              className={`v2-card v2-modp${progress?.phase === 'error' ? ' is-error' : progress?.phase === 'done' ? ' is-done' : ''}${progressPct < 0 && progress?.active !== false && progress?.phase !== 'error' ? ' is-indeterminate' : ''}`}
            >
              <div className="v2-modp-head">
                <span className="msg">{progress?.message || ''}</span>
                <span className="pct">{progressPct >= 0 ? `${progressPct}%` : ''}</span>
              </div>
              <div className="v2-modp-bar">
                <i style={{ width: progressPct >= 0 ? `${progressPct}%` : '0%' }} />
              </div>
            </div>
          ) : null}

          <div className="v2-mods-layout">
            {/* Left / Top Operations Column */}
            <div className="v2-mods-ops">
              {/* Loader Card + Speedhack */}
              <div className="v2-card">
                <div className="v2-hero v2-mods-hero" style={{ padding: '14px 18px' }}>
                  <div className="v2-hero-art" style={{ width: 40, height: 40 }}>
                    <SlidersIcon />
                  </div>
                  <div className="v2-hero-text">
                    <div className="v2-hero-title" style={{ fontSize: 15 }}>
                      CesiumLoader <span className={`v2-badge ${loaderInfo.cls}`}>{loaderInfo.badge}</span>
                      {isAnyBusy ? (
                        <span className="v2-muted" style={{ fontSize: 12, fontWeight: 400, marginLeft: 6 }}>
                          {ts('处理中…')}
                        </span>
                      ) : null}
                    </div>
                    <div className="v2-hero-sub">{loaderInfo.text}</div>
                    <div className="v2-version-pills" aria-label={ts('当前安装的加载器与 SDK 版本')}>
                      <span className="v2-version-pill">
                        <span className="k">{ts('加载器')}</span>
                        <b>v{loaderVerText}</b>
                      </span>
                      <span className="v2-version-pill">
                        <span className="k">SDK</span>
                        <b>v{sdkVerText}</b>
                        {s.embeddedSdkVersion ? (
                          <span className="v2-muted"> · 内置 v{s.embeddedSdkVersion}</span>
                        ) : null}
                      </span>
                      <span className="v2-version-pill">
                        <span className="k">{ts('GitHub 最新')}</span>
                        <b>
                          {isChecking
                            ? ts('检查中…')
                            : latestVer
                              ? `v${latestVer}`
                              : updateInfo.error
                                ? ts('检查失败')
                                : ts('未检查')}
                        </b>
                        {latestVer && checkedAtLabel ? (
                          <span className="v2-muted">{checkedAtLabel} 检查</span>
                        ) : null}
                      </span>
                    </div>
                  </div>

                  <div className="v2-mods-hero-actions">
                    {loaderInfo.act === 'install' ? (
                      <button
                        type="button"
                        className="v2-btn primary"
                        disabled={isAnyBusy}
                        onClick={() =>
                          guardGameRunning(ts('安装加载器'), () =>
                            post({ type: 'modInstall', overwriteDll: false, allowDowngrade: false }),
                          )
                        }
                      >
                        <DownloadIcon style={{ width: 15, height: 15 }} />
                        {ts('安装加载器')}
                      </button>
                    ) : loaderInfo.act === 'restore' ? (
                      <button
                        type="button"
                        className="v2-btn primary"
                        disabled={isAnyBusy || !s.canRestoreLoader}
                        onClick={() => startRecovery(true)}
                      >
                        {ts('恢复加载器')}
                      </button>
                    ) : loaderInfo.act === 'repairMismatch' ? (
                      <button
                        type="button"
                        className="v2-btn primary"
                        disabled={isAnyBusy}
                        onClick={() => startDownloadUpdate(true, ts('覆盖更新加载器'))}
                      >
                        <DownloadIcon style={{ width: 15, height: 15 }} />
                        {loaderInfo.newer ? ts(`覆盖更新到 v${loaderInfo.newer}`) : ts('覆盖更新加载器')}
                      </button>
                    ) : loaderInfo.act === 'update' || loaderInfo.act === 'updateForeign' ? (
                      <button
                        type="button"
                        className="v2-btn primary"
                        disabled={isAnyBusy}
                        onClick={() => {
                          const foreign = installedFlag && !s.loaderManaged;
                          startDownloadUpdate(foreign, ts('更新加载器'));
                        }}
                      >
                        <DownloadIcon style={{ width: 15, height: 15 }} />
                        {loaderInfo.act === 'updateForeign'
                          ? `更新到 v${loaderInfo.newer}（覆盖）`
                          : `更新到 v${loaderInfo.newer}`}
                      </button>
                    ) : loaderInfo.act === 'adv' ? (
                      <button
                        type="button"
                        className="v2-btn line"
                        onClick={() => setAdvOpen(true)}
                      >
                        {ts('查看处理办法')}
                      </button>
                    ) : null}

                    {loaderInfo.act === 'check' || loaderInfo.act === 'foreign' || loaderInfo.act === 'updateForeign' ? (
                      <button
                        type="button"
                        className="v2-btn ghost"
                        disabled={isAnyBusy || isChecking}
                        onClick={() => {
                          setCheckingUpdate();
                          post({ type: 'modCheckUpdate' });
                          post({ type: 'workshopModVersions' });
                        }}
                      >
                        <RefreshIcon style={{ width: 15, height: 15 }} />
                        {isChecking ? ts('检查中…') : ts('检查更新')}
                      </button>
                    ) : null}

                    {loaderInfo.act === 'foreign' || loaderInfo.act === 'repairMismatch' ? (
                      <button
                        type="button"
                        className="v2-btn line"
                        disabled={isAnyBusy}
                        onClick={openReinstallConfirm}
                      >
                        <DownloadIcon style={{ width: 15, height: 15 }} />
                        {ts('覆盖安装内置版本')}
                      </button>
                    ) : null}

                    {installedFlag && s.loaderManaged ? (
                      <button
                        type="button"
                        className="v2-btn line"
                        disabled={isAnyBusy}
                        title={ts('备份后只删除 version.dll，保留所有模组与配置，之后能恢复')}
                        onClick={() =>
                          openConfirmDelete({
                            title: ts('停用加载器？'),
                            okLabel: ts('停用'),
                            lines: [
                              `只影响这个目录：${s.gameDirectory || ''}`,
                              ts('会备份并删除游戏目录里的 version.dll，游戏就不再加载模组'),
                              ts('模组、配置、日志都保留，之后点「恢复加载器」就回来了'),
                              s.gameRunning ? ts('游戏正在运行，重启游戏后生效') : '',
                            ].filter(Boolean),
                            onConfirm: () => startRecovery(false),
                          })
                        }
                      >
                        {ts('停用加载器')}
                      </button>
                    ) : null}

                    <button
                      type="button"
                      className="v2-icon-btn"
                      title={ts('加载器设置')}
                      disabled={!usable}
                      onClick={() => post({ type: 'modReadLoaderConfig' })}
                    >
                      <SlidersIcon />
                    </button>
                  </div>
                </div>

                <div className="v2-row">
                  <span className="k">{ts('游戏变速')}</span>
                  <span className="v">
                    {!speedAvailable ? (
                      <span className="v2-muted">
                        {activeSpeedSync?.error ||
                          (activeSpeedSync?.settings
                            ? ts('请先选择变速模式')
                            : installedFlag && !s.coreMissing
                              ? ts('正在读取变速设置…')
                              : ts('先安装可用的加载器'))}
                      </span>
                    ) : speedOn ? (
                      <>
                        {ts('启动时')}{' '}
                        <input
                          type="number"
                          className="v2-num"
                          min={speedMin}
                          max={speedMax}
                          step="any"
                          disabled={speedDisabled}
                          value={speedInput}
                          onChange={(e) => setSpeedInput(e.target.value)}
                          onBlur={() => saveSpeed(Number(speedInput))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') saveSpeed(Number(speedInput));
                          }}
                        />{' '}
                        {ts('倍速')} <span className="v2-muted">{ts('重启游戏生效')}</span>
                      </>
                    ) : (
                      <span className="v2-muted">{ts('关闭（1.0 = 正常速度，不支持减速）')}</span>
                    )}
                  </span>
                  {activeSpeedSync?.settings && !activeSpeedSync.settings.mode ? (
                    <button type="button" className="v2-btn line" onClick={() => navigate('speedhack')}>
                      {ts('选择模式')}
                    </button>
                  ) : null}
                  <label className="v2-switch">
                    <input
                      type="checkbox"
                      aria-label={ts('游戏变速')}
                      checked={speedAvailable && speedOn}
                      disabled={speedMax === 1 || speedDisabled}
                      onChange={(e) =>
                        saveSpeed(e.target.checked ? Math.max(speedMin, Math.min(speedMax, 2)) : 1)
                      }
                    />
                    <span />
                  </label>
                </div>

                <div className="v2-row">
                  <span className="k">{ts('变速热键')}</span>
                  <span className="v">
                    {nativeSpeed ? (
                      <span className="v2-muted">
                        {t('speedhack.native_hotkey', { key: speedKey })} · Alt+{speedUpKey} / Alt+{speedDownKey}
                      </span>
                    ) : hotkeyReady ? (
                      <span className="v2-muted">
                        {speedKey} 在 1.0x 和上次倍率间切换 · Alt+{speedUpKey} / Alt+{speedDownKey} 调倍率（由「变速」模组提供）
                      </span>
                    ) : speedMod ? (
                      <>
                        <span style={{ color: 'var(--gp-gold)' }}>{ts('需要开启「变速」模组')}</span>
                        {speedOn ? (
                          <span className="v2-muted">
                            　现在游戏会一直以 {currentSpeed}x 运行，没法切回 1.0x
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span className="v2-muted">{ts('没装「变速」模组，游戏里不能用热键变速')}</span>
                    )}
                  </span>
                  {nativeSpeed && activeSpeedSync?.settings?.canSelectUnity ? (
                    <button type="button" className="v2-btn line" onClick={() => navigate('speedhack')}>
                      {ts('切换 Unity')}
                    </button>
                  ) : speedMod && !hotkeyReady ? (
                    <button
                      type="button"
                      className="v2-btn line"
                      onClick={() => post({ type: 'modToggle', fileName: speedMod.fileName, enabled: true })}
                    >
                      {ts('开启模组')}
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Mod Profiles Card */}
              <ModProfilesCard />

              {/* Advanced Operations */}
              <details
                className="v2-card"
                open={advOpen}
                onToggle={(e) => setAdvOpen(e.currentTarget.open)}
              >
                <summary>
                  <div className="t">
                    <b>{ts('高级操作')}</b>
                    <small>{ts('版本、目录、发布包、停用与卸载')}</small>
                  </div>
                  <ChevronDownIcon />
                </summary>
                <div className="v2-adv">
                  {installedFlag && !s.loaderManaged ? (
                    <div className="v2-notice" style={{ margin: '0 18px 12px' }}>
                      <InfoIcon />
                      <span>
                        {ts('游戏目录里的 version.dll 不是本工具装的。要换成 CesiumLoader，用下面的「覆盖安装」；只想清掉就用「强制卸载」。')}
                      </span>
                    </div>
                  ) : null}

                  <div className="v2-row">
                    <span className="n">{ts('版本')}</span>
                    <span className="d">
                      已装 {s.installedVersion || '—'} · 程序内置 {s.embeddedVersion || '—'} · GitHub{' '}
                      <b>
                        {latestVer
                          ? `v${latestVer}`
                          : isChecking
                            ? ts('检查中…')
                            : updateInfo.error
                              ? ts('检查失败')
                              : ts('未检查')}
                      </b>
                      {latestVer && checkedAtLabel ? ` (${checkedAtLabel} 检查)` : ''}
                    </span>
                    <button
                      type="button"
                      className="v2-btn line"
                      disabled={isAnyBusy || isChecking}
                      onClick={() => {
                        setCheckingUpdate();
                        post({ type: 'modCheckUpdate' });
                      }}
                    >
                      {ts('检查 GitHub 更新')}
                    </button>
                    <button
                      type="button"
                      className="v2-btn line"
                      onClick={() => post({ type: 'openChangelogModal', tab: 'loader' })}
                    >
                      {ts('更新日志')}
                    </button>
                    <a
                      className="v2-btn line"
                      href={updateInfo.htmlUrl || 'https://github.com/higashitaniyume/CesiumLoader/releases/latest'}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ textDecoration: 'none' }}
                    >
                      GitHub ↗
                    </a>
                  </div>

                  <div className="v2-row">
                    <span className="n">{ts('回滚版本')}</span>
                    <span className="d">{ts('从安装历史恢复之前用过的加载器（整包回滚，保留最近 20 次 / 30 天）')}</span>
                    <button
                      type="button"
                      className="v2-btn line"
                      disabled={isAnyBusy || !installedFlag}
                      onClick={() => post({ type: 'modRollbackList' })}
                    >
                      {ts('选择…')}
                    </button>
                  </div>

                  <div className="v2-row">
                    <span className="n">{ts('游戏目录')}</span>
                    <span className="d mono" style={{ fontSize: 12 }}>
                      {s.gameDirectory || ts('未找到')}
                    </span>
                    <button
                      type="button"
                      className="v2-btn line"
                      onClick={(e) =>
                        openContextMenu(e.currentTarget, [
                          { label: ts('自动检测'), icon: <SearchIcon />, onSelect: () => post({ type: 'modDetect' }) },
                          { label: ts('手动选择游戏文件夹…'), icon: <FolderIcon />, onSelect: () => post({ type: 'modBrowse' }) },
                          {
                            label: ts('管理多个游戏目录…'),
                            icon: <SlidersIcon />,
                            onSelect: () => navigate('settings', { settingsTab: 'game' }),
                          },
                        ])
                      }
                    >
                      {ts('更改…')}
                    </button>
                  </div>

                  <div className="v2-row">
                    <span className="n">{ts('打开文件夹')}</span>
                    <span className="d">mods / SDK / 日志</span>
                    <button
                      type="button"
                      className="v2-btn line"
                      onClick={(e) =>
                        openContextMenu(e.currentTarget, [
                          { label: ts('mods 目录'), icon: <FolderIcon />, onSelect: () => post({ type: 'modOpenModsFolder' }) },
                          { label: ts('SDK 目录'), icon: <FolderIcon />, onSelect: () => post({ type: 'modOpenSdkFolder' }) },
                          { label: ts('日志目录'), icon: <FolderIcon />, onSelect: () => post({ type: 'modOpenLogsFolder' }) },
                        ])
                      }
                    >
                      {ts('选择…')}
                    </button>
                  </div>

                  {s.sdk?.length ? (
                    <div className="v2-row">
                      <span className="n">SDK</span>
                      <span className="d">
                        {s.sdk.map((x, idx) => (
                          <div key={idx}>{`${x.name || x.fileName}${x.version ? ` v${x.version}` : ''}`}</div>
                        ))}
                      </span>
                    </div>
                  ) : null}

                  <div className="v2-row">
                    <span className="n">
                      {installedFlag && !s.loaderManaged ? ts('覆盖安装') : ts('重新安装内置版本')}
                    </span>
                    <span className="d">
                      装回程序附带的 v{s.embeddedVersion || '?'}
                      {s.installedVersion &&
                      s.embeddedVersion &&
                      cmpVer(s.installedVersion, s.embeddedVersion) > 0 ? (
                        <>
                          ，<span style={{ color: 'var(--gp-gold)' }}>{ts('比你现在的旧，属于降级')}</span>
                        </>
                      ) : null}
                    </span>
                    <button
                      type="button"
                      className="v2-btn line"
                      disabled={isAnyBusy}
                      onClick={openReinstallConfirm}
                    >
                      {ts('安装…')}
                    </button>
                  </div>

                  <div className="v2-row">
                    <span className="n">{ts('导入发布包')}</span>
                    <span className="d">{ts('用本地的加载器发布 ZIP 安装或降级')}</span>
                    <button type="button" className="v2-btn line" disabled={isAnyBusy} onClick={openPackageImport}>
                      {ts('导入…')}
                    </button>
                  </div>

                  <div className="v2-row">
                    <span className="n">
                      {installedFlag && !s.loaderManaged ? ts('强制卸载') : ts('完整卸载')}
                    </span>
                    <span className="d">
                      删除加载器和整个 AstralParty_ModLoader 文件夹，
                      <b style={{ color: '#f43f5e' }}>{ts('模组、配置、日志都会删掉')}</b>
                    </span>
                    <button
                      type="button"
                      className="v2-btn danger"
                      disabled={isAnyBusy || !usable}
                      onClick={() => {
                        const foreign = installedFlag && !s.loaderManaged;
                        openConfirmDelete({
                          title: foreign
                            ? ts('强制卸载游戏目录里的 version.dll？')
                            : ts('完整卸载 CesiumLoader？'),
                          okLabel: ts('卸载'),
                          lines: [
                            `只影响这个目录：${s.gameDirectory || ''}`,
                            foreign ? ts('这个文件不是本工具装的，可能属于别的工具，删掉后那个工具也会失效') : '',
                            ts('会删除加载器和整个 AstralParty_ModLoader 文件夹，包括所有模组、配置和日志，无法撤销'),
                            installedFlag && s.loaderManaged ? ts('只是暂时不想用模组的话，用「停用加载器」更安全') : '',
                            s.gameRunning ? ts('游戏正在运行，重启游戏后生效') : '',
                          ].filter(Boolean),
                          onConfirm: () => post({ type: 'modUninstall', force: foreign }),
                        });
                      }}
                    >
                      {ts('卸载…')}
                    </button>
                  </div>
                </div>
              </details>
            </div>

            {/* Right / Bottom Installed Mods List Column */}
            <div className="v2-mods-list">
              {/* Installed Mods Card */}
              <div className="v2-card">
                <div className="v2-card-title v2-mods-list-head">
            <span className="v2-mods-list-title">
              {ts('已安装')}{' '}
              <span className="v2-muted" style={{ fontWeight: 400 }}>
                {enabledCount} / {allMods.length} {ts('已启用')}
              </span>
              {validSelectedCount ? (
                <>
                  {' · '}
                  <span className="v2-muted" style={{ fontWeight: 400 }}>
                    {ts('已选')} {validSelectedCount}
                  </span>
                </>
              ) : null}
            </span>
            <div className="v2-mod-update-bar">
              <button
                type="button"
                className="v2-btn line v2-mod-head-btn"
                disabled={isAnyBusy || workshopVersionsChecking}
                title={ts('从市场刷新最新版本号，检查已安装第三方模组是否有更新')}
                onClick={() => {
                  startWorkshopVersionsCheck();
                  post({ type: 'workshopModVersions', refresh: true, interactive: true });
                }}
              >
                <RefreshIcon
                  className={workshopVersionsChecking ? 'v2-mod-spin' : undefined}
                  style={{ width: 14, height: 14 }}
                />
                {workshopVersionsChecking ? ts('检查中…') : ts('检查 Mod 更新')}
              </button>
              {batchUpdateActive && batchUpdate ? (
                <>
                  <span className="v2-mod-batch-status" role="status" aria-live="polite">
                    {batchUpdate.currentName
                      ? `更新中 ${batchUpdate.currentIndex}/${batchUpdate.total} · ${batchUpdate.currentName}${typeof batchUpdate.percent === 'number' ? ` (${batchUpdate.percent}%)` : ''}`
                      : `正在更新模组 (${batchUpdate.currentIndex}/${batchUpdate.total})…`}
                  </span>
                  <button
                    type="button"
                    className="v2-btn ghost v2-mod-head-btn"
                    onClick={() => post({ type: 'workshopCancelDownload' })}
                  >
                    {ts('取消')}
                  </button>
                </>
              ) : updatableRows.length > 0 ? (
                <button
                  type="button"
                  className="v2-btn primary v2-mod-head-btn"
                  disabled={isAnyBusy || workshopVersionsChecking}
                  title={updatableSummaryTitle}
                  onClick={() => {
                    startBatchUpdate(updatableRows.length);
                    post({
                      type: 'workshopInstallBatch',
                      items: updatableRows.map((row) => ({
                        id: row.update!.id,
                        version: row.update!.latest,
                        name: row.name,
                      })),
                    });
                  }}
                >
                  <UpgradeIcon style={{ width: 14, height: 14 }} />
                  {`一键更新 (${updatableRows.length})`}
                </button>
              ) : workshopVersionsError ? (
                <span className="v2-mod-check-hint is-error" role="status" title={workshopVersionsError}>
                  {ts('检查失败')}
                </span>
              ) : workshopVersionsCheckedAt > 0 && !workshopVersionsChecking ? (
                <span className="v2-mod-check-hint is-ok" role="status">
                  {ts('均已最新')}
                </span>
              ) : null}
            </div>
            {allMods.length > 6 ? (
              <label className="v2-search" style={{ maxWidth: 240, height: 30 }}>
                <SearchIcon />
                <input
                  type="search"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={ts('搜索模组')}
                  aria-label={ts('搜索模组')}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
            ) : null}
          </div>

          {batchUpdateResult?.failed && batchUpdateResult.failed.length > 0 ? (
            <div className="v2-mod-batch-errors" role="status" aria-live="polite">
              <div className="v2-mod-batch-errors-body">
                <strong>
                  {`部分模组更新失败（${batchUpdateResult.failed.length} 个）：`}
                </strong>
                <span>
                  {batchUpdateResult.failed
                    .map((item) => `${item.name || item.id}（${item.error}）`)
                    .join('；')}
                </span>
              </div>
              <button
                type="button"
                className="v2-icon-btn"
                aria-label={ts('关闭')}
                onClick={() => setBatchUpdateResult(null)}
              >
                <CloseIcon style={{ width: 14, height: 14 }} />
              </button>
            </div>
          ) : null}

          <div className="v2-mod-tools v2-mod-view">
            <label className="v2-mod-view-label" title={ts('列表排序方式')}>
              {ts('排序')}
              <select
                className="v2-select v2-mod-select"
                value={sort}
                onChange={(e) => {
                  const val = e.target.value as SortMode;
                  setSort(val);
                  writePref(PREF_SORT_KEY, val);
                }}
              >
                <option value="installed">{ts('最近安装')}</option>
                <option value="name">{ts('名称')}</option>
                <option value="status">{ts('启用状态')}</option>
              </select>
            </label>
            <label className="v2-mod-view-label" title={ts('按来源或安装时间分组')}>
              {ts('分组')}
              <select
                className="v2-select v2-mod-select"
                value={group}
                onChange={(e) => {
                  const val = e.target.value as GroupMode;
                  setGroup(val);
                  writePref(PREF_GROUP_KEY, val);
                }}
              >
                <option value="kind">{ts('来源')}</option>
                <option value="time">{ts('安装时间')}</option>
                <option value="none">{ts('不分组')}</option>
              </select>
            </label>
            <span className="v2-top-spacer" />
            <span className="v2-muted" style={{ fontSize: 12 }}>
              {ts('停用的模组会搬进')} <span className="mono">disabled_mods</span>
            </span>
          </div>

          {filteredList.length ? (
            <div className="v2-mod-tools">
              <label className="v2-check" title={`勾选当前筛选列表（${filteredList.length} 个）`}>
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  checked={allVisibleSelected}
                  disabled={isAnyBusy}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setSelectedFiles((prev) => {
                      const next = new Set(prev);
                      filteredList.forEach(({ mod: m }) => {
                        if (checked) next.add(m.fileName);
                        else next.delete(m.fileName);
                      });
                      return next;
                    });
                  }}
                />
                <span />
                {ts('全选')}
              </label>
              <span className="v2-muted" style={{ fontSize: 12 }}>
                {query.trim() ? `当前筛选 ${filteredList.length} 个` : `全部 ${filteredList.length} 个`}
              </span>
              <span className="v2-top-spacer" />
              <button
                type="button"
                className="v2-btn line"
                disabled={isAnyBusy || toEnable.length === 0}
                onClick={() => batchToggle(toEnable, true)}
              >
                {ts('一键启用')}
              </button>
              <button
                type="button"
                className="v2-btn line"
                disabled={isAnyBusy || toDisable.length === 0}
                onClick={() => batchToggle(toDisable, false)}
              >
                {ts('一键禁用')}
              </button>
            </div>
          ) : null}

          {filteredList.length ? (
            <div>
              {renderedGroups}
            </div>
          ) : (
            <div className="v2-empty">
              {allMods.length
                ? ts('没有匹配的模组')
                : ts('还没有模组。点「导入模组」添加 DLL 或 ZIP，或者安装加载器时一起装上内置模组。')}
            </div>
          )}
        </div>
            </div>
          </div>
        </div>
      </div>

      {/* Floating batch action bar (portal to body so page-view transform doesn't trap position: fixed) */}
      {validSelectedCount && typeof document !== 'undefined'
        ? createPortal(
            <div className="v2-floatbar" role="toolbar" aria-label={ts('已选模组操作')}>
              <span className="v2-floatbar-count">
                {ts('已选')} {validSelectedCount}
              </span>
              <button
                type="button"
                className="v2-btn line"
                disabled={isAnyBusy}
                onClick={() => batchToggle(selected, true)}
              >
                {ts('启用已选')}
              </button>
              <button
                type="button"
                className="v2-btn line"
                disabled={isAnyBusy}
                onClick={() => batchToggle(selected, false)}
              >
                {ts('禁用已选')}
              </button>
              <button
                type="button"
                className="v2-btn danger"
                disabled={isAnyBusy}
                onClick={() => batchDelete(selected)}
              >
                {ts('删除已选')}
              </button>
              <button
                type="button"
                className="v2-btn ghost"
                title={ts('清空勾选')}
                aria-label={ts('清空勾选')}
                onClick={() => setSelectedFiles(new Set())}
              >
                <CloseIcon style={{ width: 14, height: 14 }} />
              </button>
            </div>,
            document.body,
          )
        : null}

      {/* SpeedhackMod disable confirmation dialog */}
      <Dialog
        open={Boolean(speedOffTarget)}
        onClose={() => setSpeedOffTarget(null)}
        closedby="any"
        size="narrow"
        label={ts('停用变速模组')}
      >
        <div className="v2-confirm">
          <div className="v2-confirm-icon" style={{ background: 'rgba(250,204,21,.12)', color: 'var(--gp-gold)' }}>
            <InfoIcon />
          </div>
          <div>
            <b className="v2-confirm-title">
              关掉「{speedOffTarget?.displayName || speedOffTarget?.name || 'SpeedHackMod'}」模组？
            </b>
            <ul className="v2-confirm-lines">
              <li>
                现在的启动倍速是 <b>{baseSpeed}x</b>
              </li>
              <li>
                Delete、Alt+= / Alt+- 这些热键都由这个模组提供，关掉后
                <b>游戏会一直以 {baseSpeed}x 运行，没法切回 1.0x</b>
              </li>
            </ul>
          </div>
        </div>
        <div className="v2-modal-foot">
          <button type="button" className="v2-btn ghost" onClick={() => setSpeedOffTarget(null)}>
            {ts('取消')}
          </button>
          <span className="v2-top-spacer" />
          <button
            type="button"
            className="v2-btn line"
            onClick={() => {
              const target = speedOffTarget;
              setSpeedOffTarget(null);
              if (target) post({ type: 'modToggle', fileName: target.fileName, enabled: false });
            }}
          >
            {ts('只关模组')}
          </button>
          <button
            type="button"
            className="v2-btn primary"
            onClick={() => {
              const target = speedOffTarget;
              setSpeedOffTarget(null);
              post({ type: 'modSaveSpeedhack', speedhackBaseSpeed: 1.0 });
              if (target) post({ type: 'modToggle', fileName: target.fileName, enabled: false });
            }}
          >
            {ts('关模组，并把倍速改回 1.0x')}
          </button>
        </div>
      </Dialog>

      {/* SpeedhackMod batch disable/delete guard */}
      <Dialog
        open={Boolean(speedBatchDialog)}
        onClose={() => setSpeedBatchDialog(null)}
        closedby="any"
        size="narrow"
        label={ts('确认批量操作')}
      >
        {speedBatchDialog ? (
          <>
            <div className="v2-confirm">
              <div className="v2-confirm-icon" style={{ background: 'rgba(250,204,21,.12)', color: 'var(--gp-gold)' }}>
                <InfoIcon />
              </div>
              <div>
                <b className="v2-confirm-title">
                  {speedBatchDialog.mode === 'delete' ? ts('删除') : ts('禁用')}{' '}
                  {speedBatchDialog.fileNames.length} 个模组？
                </b>
                <ul className="v2-confirm-lines">
                  <li>
                    {speedBatchDialog.fileNames
                      .slice(0, 8)
                      .map((f) => {
                        const mod = byFile.get(f)?.mod;
                        return mod?.displayName || mod?.name || f;
                      })
                      .join('、')}
                    {speedBatchDialog.fileNames.length > 8
                      ? ` 等 ${speedBatchDialog.fileNames.length} 个`
                      : ''}
                  </li>
                  <li>
                    现在的启动倍速是 <b>{baseSpeed}x</b>，
                    {speedMod?.displayName || speedMod?.name || 'SpeedHackMod'} 是切回 1.0x 的热键，
                    {speedBatchDialog.mode === 'delete' ? '删掉后' : '关掉后'}
                    <b>游戏会一直以 {baseSpeed}x 运行，没法切回 1.0x</b>
                  </li>
                </ul>
              </div>
            </div>
            <div className="v2-modal-foot">
              <button
                type="button"
                className="v2-btn ghost"
                onClick={() => setSpeedBatchDialog(null)}
              >
                {ts('取消')}
              </button>
              <span className="v2-top-spacer" />
              <button
                type="button"
                className="v2-btn line"
                onClick={() => {
                  const rest = speedBatchDialog.fileNames.filter((f) => f !== speedMod?.fileName);
                  const { mode, enabled } = speedBatchDialog;
                  setSpeedBatchDialog(null);
                  if (!rest.length) {
                    showToast(ts('已跳过「变速」模组，其余没有可操作的模组'));
                    return;
                  }
                  if (mode === 'delete') post({ type: 'modDeleteBatch', fileNames: rest });
                  else post({ type: 'modToggleBatch', fileNames: rest, enabled });
                  setSelectedFiles(new Set());
                }}
              >
                {ts('跳过变速模组，其他照常')}
              </button>
              <button
                type="button"
                className="v2-btn primary"
                onClick={() => {
                  const { fileNames, mode, enabled } = speedBatchDialog;
                  setSpeedBatchDialog(null);
                  post({ type: 'modSaveSpeedhack', speedhackBaseSpeed: 1.0 });
                  if (mode === 'delete') post({ type: 'modDeleteBatch', fileNames });
                  else post({ type: 'modToggleBatch', fileNames, enabled });
                  setSelectedFiles(new Set());
                }}
              >
                同时把倍速改回 1.0x 并全部{speedBatchDialog.mode === 'delete' ? ts('删除') : ts('禁用')}
              </button>
            </div>
          </>
        ) : null}
      </Dialog>

      <ModsModals />
    </div>
  );
}
