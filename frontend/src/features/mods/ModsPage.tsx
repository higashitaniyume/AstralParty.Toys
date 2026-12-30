import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { GamePicker } from '@/ui/GamePicker';
import {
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
import { ModsAdvancedDetails } from './ModsAdvancedDetails';
import { ModsLoaderCard } from './ModsLoaderCard';
import { ModsModals } from './ModsModals';
import { ModsSpeedGuardDialogs, type SpeedBatchDialogState } from './ModsSpeedGuardDialogs';
import {
  cmpVer,
  computeLoaderVerdict,
  getNonAstralGameWarning,
  isLoaderReady,
  PREF_GROUP_KEY,
  PREF_SORT_KEY,
  readPref,
  writePref,
  type ExtendedModStatusInner,
} from './modsHelpers';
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
import styles from './ModsPage.module.css';

export function ModsPage() {
  const { t, ts } = useI18n();
  const baseTooltipId = useId();
  const navigate = useAppStore((s) => s.navigate);
  const showToast = useAppStore((s) => s.showToast);
  const openContextMenu = useAppStore((s) => s.openContextMenu);
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);
  const modStatusPayload = useAppStore((s) => s.modStatus);
  const gameProfiles = useAppStore((s) => s.gameProfiles);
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

  const [speedOffTarget, setSpeedOffTarget] = useState<ExtendedMod | null>(null);
  const [speedBatchDialog, setSpeedBatchDialog] = useState<SpeedBatchDialogState | null>(null);
  const [speedInput, setSpeedInput] = useState('');

  const selectAllRef = useRef<HTMLInputElement>(null);

  const s = (modStatusPayload?.status ?? modStatusPayload ?? null) as ExtendedModStatusInner | null;
  const activeGame = useMemo(() => {
    const list = gameProfiles?.profiles ?? [];
    if (!list.length) return null;
    if (s?.gameDirectory) {
      const target = s.gameDirectory.toLowerCase();
      const matched = list.find((p) => (p.directory || '').toLowerCase() === target);
      if (matched) return matched;
    }
    return list.find((p) => p.active || p.id === gameProfiles?.activeId) ?? null;
  }, [gameProfiles, s?.gameDirectory]);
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

  const installedFlag = s?.installState
    ? s.installState === 'ready' ||
      s.installState === 'incomplete' ||
      s.installState === 'mismatch' ||
      s.installState === 'foreign' ||
      s.installState === 'core_missing'
    : s?.installed === true || s?.loaderPresent === true;
  const loaderReady = isLoaderReady(s);
  const loaderInfo = useMemo(
    () => computeLoaderVerdict(s, installedFlag, latestVer, ts),
    [installedFlag, latestVer, s, ts],
  );

  const guardGameRunning = (actionLabel: string, run: () => void) => {
    if (s?.gameRunning) {
      setGameRunningWarning({ actionLabel, onRetry: run });
      return;
    }
    run();
  };

  const guardNonAstralGame = (run: () => void) => {
    const warning = getNonAstralGameWarning(s, activeGame);
    if (!warning) {
      run();
      return;
    }
    openConfirmDelete({
      title: ts('这个目录看起来不是吉星派对，还要继续吗？'),
      lines: [
        warning.reason,
        `加载器会写进：${warning.directory}`,
        ts(warning.detail),
      ],
      okLabel: ts('仍然继续'),
      onConfirm: run,
    });
  };

  const startInstall = () => {
    guardGameRunning(ts('安装加载器'), () =>
      guardNonAstralGame(() =>
        post({ type: 'modInstall', overwriteDll: false, allowDowngrade: false }),
      ),
    );
  };

  const startDownloadUpdate = (overwriteDll: boolean, actionLabel = ts('更新加载器')) => {
    guardGameRunning(actionLabel, () =>
      guardNonAstralGame(() => {
        setBusy(true);
        post({ type: 'modDownloadUpdate', overwriteDll, allowDowngrade: false });
      }),
    );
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
    const confirmAndRun = () => {
      const nonAstral = getNonAstralGameWarning(s, activeGame);
      openConfirmDelete({
        title: nonAstral
          ? ts('这个目录看起来不是吉星派对，还要安装吗？')
          : `安装程序内置的 v${s.embeddedVersion || '?'}？`,
        lines: [
          nonAstral ? nonAstral.reason : '',
          nonAstral ? `加载器会写进：${nonAstral.directory}` : '',
          nonAstral ? ts(nonAstral.detail) : '',
          downgrade ? `你现在装的是 v${s.installedVersion}，这样会降级` : '',
          foreign ? ts('会覆盖游戏目录里那个不属于本工具的 version.dll') : '',
          ts('内置模组会一起装上'),
          ts('重启游戏后生效'),
        ].filter(Boolean),
        okLabel: downgrade ? ts('降级安装') : foreign ? ts('覆盖安装') : nonAstral ? ts('仍然安装') : ts('安装'),
        onConfirm: runInstall,
      });
    };
    if (s.gameRunning) {
      setGameRunningWarning({
        actionLabel: foreign ? ts('覆盖安装加载器') : ts('重新安装加载器'),
        onRetry: confirmAndRun,
      });
      return;
    }
    confirmAndRun();
  };

  const toggleMod = useCallback(
    (m: ExtendedMod, enabled: boolean) => {
      if (!enabled && m === speedMod && baseSpeed > 1.0001) {
        setSpeedOffTarget(m);
        return;
      }
      post({ type: 'modToggle', fileName: m.fileName, enabled });
    },
    [baseSpeed, speedMod],
  );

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
      <div className={`v2-head ${styles.v2ModsHead}`}>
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

  const gameRunning = s?.gameRunning;
  const renderedGroups = useMemo(
    () =>
      groups.map((grp) => (
        <section
          key={grp.key}
          className={`${styles.v2ModGroup}${grp.key === 'updatable' ? ` ${styles.isUpdatable}` : ''}`}
        >
          {grp.title ? (
            <div className={styles.v2ModGroupHead}>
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
                      <span className={styles.v2ModVersion}>
                        <span className="v2-tag">v{m.version}</span>
                        {wsUpdate ? (
                          <span className={styles.v2ModUpdate}>
                            <button
                              type="button"
                              className={styles.v2ModUpdateBtn}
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
                            <span className={styles.v2ModUpdateTip} role="tooltip" id={tipId}>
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
      <div className={`v2-page-wrap ${styles.v2ModsWrap}`}>
        <div className={`v2-page v2-page-wide ${styles.v2ModsPage}`}>
          <div className={styles.v2ModsInner}>
            {headNode(true)}
            <div className={styles.v2ModsLayout}>
              <div className={styles.v2ModsOps}>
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
              <div className={styles.v2ModsList}>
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
  const loaderVerText = s.installedVersion
    ? `v${s.installedVersion}`
    : s.manifestStaleVersion
      ? ts(`未知（清单为 v${s.manifestStaleVersion}）`)
      : ts('版本未知');
  const sdkVerRaw = s.installedSdkVersion || s.sdk?.find((x) => x.version)?.version || '';
  const sdkVerText = sdkVerRaw ? `v${sdkVerRaw}` : ts('版本未知');
  const speedAvailable =
    loaderReady && !s.loaderDisabled && !s.coreMissing && Boolean(activeSpeedSync?.settings?.mode) && !activeSpeedSync?.error;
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
    <div className={`v2-page-wrap ${styles.v2ModsWrap}`}>
      <div className={`v2-page v2-page-wide ${styles.v2ModsPage}${validSelectedCount ? ` ${styles.v2HasFloat}` : ''}`}>
        <div className={styles.v2ModsInner}>
          {headNode(!loaderIsPrimary)}
          <GamePicker disabled={isAnyBusy} />

          {s.gameRunning ? (
            <div className="v2-notice">
              <InfoIcon />
              <span>{ts('游戏正在运行：改动会保存，重启游戏后生效')}</span>
            </div>
          ) : null}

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

          <div className={styles.v2ModsLayout}>
            <div className={styles.v2ModsOps}>
              <ModsLoaderCard
                status={s}
                installedFlag={installedFlag}
                usable={usable}
                loaderInfo={loaderInfo}
                loaderVerText={loaderVerText}
                sdkVerText={sdkVerText}
                updateInfo={updateInfo}
                latestVer={latestVer}
                checkedAtLabel={checkedAtLabel}
                isChecking={isChecking}
                isAnyBusy={isAnyBusy}
                onInstall={startInstall}
                onStartRecovery={startRecovery}
                onStartDownloadUpdate={startDownloadUpdate}
                onOpenAdv={() => setAdvOpen(true)}
                onCheckUpdate={() => {
                  setCheckingUpdate();
                  post({ type: 'modCheckUpdate' });
                  post({ type: 'workshopModVersions' });
                }}
                onOpenReinstallConfirm={openReinstallConfirm}
                activeSpeedSync={activeSpeedSync}
                speedAvailable={speedAvailable}
                speedDisabled={speedDisabled}
                speedOn={speedOn}
                speedMin={speedMin}
                speedMax={speedMax}
                speedInput={speedInput}
                onSpeedInputChange={setSpeedInput}
                onSaveSpeed={saveSpeed}
                currentSpeed={currentSpeed}
                speedKey={speedKey}
                speedUpKey={speedUpKey}
                speedDownKey={speedDownKey}
                nativeSpeed={nativeSpeed}
                hotkeyReady={hotkeyReady}
                speedMod={speedMod ?? null}
              />

              <ModProfilesCard />

              <ModsAdvancedDetails
                status={s}
                installedFlag={installedFlag}
                usable={usable}
                open={advOpen}
                onToggleOpen={setAdvOpen}
                latestVer={latestVer}
                isChecking={isChecking}
                isAnyBusy={isAnyBusy}
                checkedAtLabel={checkedAtLabel}
                updateInfo={updateInfo}
                onCheckUpdate={() => {
                  setCheckingUpdate();
                  post({ type: 'modCheckUpdate' });
                }}
                onOpenReinstallConfirm={openReinstallConfirm}
                onOpenPackageImport={openPackageImport}
              />
            </div>

            <div className={styles.v2ModsList}>
              <div className="v2-card">
                <div className={`v2-card-title ${styles.v2ModsListHead}`}>
                  <span className={styles.v2ModsListTitle}>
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
                  <div className={styles.v2ModUpdateBar}>
                    <button
                      type="button"
                      className={`v2-btn line ${styles.v2ModHeadBtn}`}
                      disabled={isAnyBusy || workshopVersionsChecking}
                      title={ts('从市场刷新最新版本号，检查已安装第三方模组是否有更新')}
                      onClick={() => {
                        startWorkshopVersionsCheck();
                        post({ type: 'workshopModVersions', refresh: true, interactive: true });
                      }}
                    >
                      <RefreshIcon
                        className={workshopVersionsChecking ? styles.v2ModSpin : undefined}
                        style={{ width: 14, height: 14 }}
                      />
                      {workshopVersionsChecking ? ts('检查中…') : ts('检查 Mod 更新')}
                    </button>
                    {batchUpdateActive && batchUpdate ? (
                      <>
                        <span className={styles.v2ModBatchStatus} role="status" aria-live="polite">
                          {batchUpdate.currentName
                            ? `更新中 ${batchUpdate.currentIndex}/${batchUpdate.total} · ${batchUpdate.currentName}${typeof batchUpdate.percent === 'number' ? ` (${batchUpdate.percent}%)` : ''}`
                            : `正在更新模组 (${batchUpdate.currentIndex}/${batchUpdate.total})…`}
                        </span>
                        <button
                          type="button"
                          className={`v2-btn ghost ${styles.v2ModHeadBtn}`}
                          onClick={() => post({ type: 'workshopCancelDownload' })}
                        >
                          {ts('取消')}
                        </button>
                      </>
                    ) : updatableRows.length > 0 ? (
                      <button
                        type="button"
                        className={`v2-btn primary ${styles.v2ModHeadBtn}`}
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
                      <span className={`${styles.v2ModCheckHint} is-error`} role="status" title={workshopVersionsError}>
                        {ts('检查失败')}
                      </span>
                    ) : workshopVersionsCheckedAt > 0 && !workshopVersionsChecking ? (
                      <span className={`${styles.v2ModCheckHint} ${styles.isOk}`} role="status">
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
                  <div className={styles.v2ModBatchErrors} role="status" aria-live="polite">
                    <div className={styles.v2ModBatchErrorsBody}>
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

                <div className={`${styles.v2ModTools} ${styles.v2ModView}`}>
                  <label className={styles.v2ModViewLabel} title={ts('列表排序方式')}>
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
                  <label className={styles.v2ModViewLabel} title={ts('按来源或安装时间分组')}>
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
                  <div className={styles.v2ModTools}>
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
                  <div>{renderedGroups}</div>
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

      {validSelectedCount && typeof document !== 'undefined'
        ? createPortal(
            <div className={styles.v2Floatbar} role="toolbar" aria-label={ts('已选模组操作')}>
              <span className={styles.v2FloatbarCount}>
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

      <ModsSpeedGuardDialogs
        baseSpeed={baseSpeed}
        speedMod={speedMod ?? null}
        byFile={byFile}
        speedOffTarget={speedOffTarget}
        onCloseSpeedOff={() => setSpeedOffTarget(null)}
        speedBatchDialog={speedBatchDialog}
        onCloseSpeedBatch={() => setSpeedBatchDialog(null)}
        onClearSelection={() => setSelectedFiles(new Set())}
      />

      <ModsModals />
    </div>
  );
}
