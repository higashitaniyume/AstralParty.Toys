import { useEffect, useId, useMemo, useState } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useSettingsStore } from './settingsStore';
import styles from './SettingsStorage.module.css';
import { StorageCleanupCards } from './storage/StorageCleanupCards';
import { StorageDialogs } from './storage/StorageDialogs';
import { StorageMigrationCard } from './storage/StorageMigrationCard';
import { StorageOverviewCard } from './storage/StorageOverviewCard';
import {
  SLICE_PALETTE,
  useAnimatedBytes,
  type ChartSlice,
  type StorageScope,
} from './storage/storageHelpers';

export function SettingsStorageTab({ onGoGameTab }: { onGoGameTab: () => void }) {
  const { ts } = useI18n();
  const cleanup = useSettingsStore((s) => s.cleanup);
  const cleanupLoading = useSettingsStore((s) => s.cleanupLoading);
  const cleanupSelected = useSettingsStore((s) => s.cleanupSelected);
  const cleanupRecycle = useSettingsStore((s) => s.cleanupRecycle);

  const toysStorage = useSettingsStore((s) => s.toysStorage);
  const toysStorageLoading = useSettingsStore((s) => s.toysStorageLoading);
  const toysSelected = useSettingsStore((s) => s.toysSelected);

  const migration = useSettingsStore((s) => s.migration);
  const migrationLoading = useSettingsStore((s) => s.migrationLoading);
  const migrationBusy = useSettingsStore((s) => s.migrationBusy);
  const migrationPicked = useSettingsStore((s) => s.migrationPicked);
  const migrationProgress = useSettingsStore((s) => s.migrationProgress);
  const migrationDone = useSettingsStore((s) => s.migrationDone);

  const requestStorageStatus = useSettingsStore((s) => s.requestStorageStatus);
  const setCleanupSelected = useSettingsStore((s) => s.setCleanupSelected);
  const setCleanupRecycle = useSettingsStore((s) => s.setCleanupRecycle);
  const setToysSelected = useSettingsStore((s) => s.setToysSelected);
  const selectSafeStorageDefaults = useSettingsStore((s) => s.selectSafeStorageDefaults);
  const clearAllStorageSelection = useSettingsStore((s) => s.clearAllStorageSelection);
  const setMigrationPicked = useSettingsStore((s) => s.setMigrationPicked);
  const setMigrationBusy = useSettingsStore((s) => s.setMigrationBusy);
  const clearMigrationResult = useSettingsStore((s) => s.clearMigrationResult);

  const [scope, setScope] = useState<StorageScope>('all');
  const [hoveredSliceId, setHoveredSliceId] = useState<string | null>(null);
  const [confirmCleanupOpen, setConfirmCleanupOpen] = useState(false);
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState(false);
  const [cancellingMig, setCancellingMig] = useState(false);

  const titleId = useId();

  useEffect(() => {
    setHoveredSliceId(null);
  }, [scope]);

  useEffect(() => {
    if ((!migration && !migrationLoading) || (!toysStorage && !toysStorageLoading)) {
      requestStorageStatus();
    }
  }, [migration, migrationLoading, toysStorage, toysStorageLoading, requestStorageStatus]);

  useEffect(() => {
    if (!migrationBusy) {
      setCancellingMig(false);
    }
  }, [migrationBusy]);

  const cleanupItems = cleanup?.items ?? [];
  const toysItems = toysStorage?.items ?? [];
  const modLoader = toysStorage?.modLoader ?? null;
  const modLoaderItems = modLoader?.items ?? [];

  const localToysItems = useMemo(
    () => toysItems.filter((it) => it.group === 'local' || it.id === 'toys_temp_extract'),
    [toysItems],
  );
  const docsToysItems = useMemo(
    () => toysItems.filter((it) => it.group === 'documents'),
    [toysItems],
  );
  const legacyToysItems = useMemo(
    () => toysItems.filter((it) => it.group === 'legacy' && it.id !== 'toys_temp_extract'),
    [toysItems],
  );

  const selectedGame = useMemo(
    () => cleanupItems.filter((it) => it.safeToClean && cleanupSelected[it.id]),
    [cleanupItems, cleanupSelected],
  );
  const selectedToys = useMemo(
    () => toysItems.filter((it) => it.safeToClean && it.exists && toysSelected[it.id]),
    [toysItems, toysSelected],
  );
  const selectedModLoader = useMemo(
    () => modLoaderItems.filter((it) => it.safeToClean && it.exists && toysSelected[it.id]),
    [modLoaderItems, toysSelected],
  );

  const selectedGameBytes = selectedGame.reduce((sum, it) => sum + (Number(it.bytes) || 0), 0);
  const selectedGameFiles = selectedGame.reduce((sum, it) => sum + (Number(it.fileCount) || 0), 0);
  const selectedToysBytes = selectedToys.reduce((sum, it) => sum + (Number(it.bytes) || 0), 0);
  const selectedToysFiles = selectedToys.reduce((sum, it) => sum + (Number(it.fileCount) || 0), 0);
  const selectedModLoaderBytes = selectedModLoader.reduce(
    (sum, it) => sum + (Number(it.bytes) || 0),
    0,
  );
  const selectedModLoaderFiles = selectedModLoader.reduce(
    (sum, it) => sum + (Number(it.fileCount) || 0),
    0,
  );

  const totalSelectedCount =
    selectedGame.length + selectedToys.length + selectedModLoader.length;
  const totalSelectedBytes = selectedGameBytes + selectedToysBytes + selectedModLoaderBytes;
  const totalSelectedFiles = selectedGameFiles + selectedToysFiles + selectedModLoaderFiles;

  const hasCautionSelected = [...selectedToys, ...selectedModLoader].some(
    (it) => it.risk === 'caution' || it.risk === 'warning',
  );
  const hasDirectOnlySelected = selectedToys.some((it) => it.directDeleteOnly);
  const hasInstancesSelected = selectedToys.some((it) => it.id === 'toys_instances');

  const scanningAny = cleanupLoading || toysStorageLoading || migrationLoading;

  const { chartSlices, chartTotalBytes } = useMemo(() => {
    const raw: Array<Omit<ChartSlice, 'color'>> = [];

    if (scope === 'all' || scope === 'game') {
      for (const it of cleanupItems) {
        const b = Number(it.bytes) || 0;
        if (b <= 0) continue;
        raw.push({
          id: `game:${it.id}`,
          name: it.title,
          value: b,
          selected: Boolean(it.safeToClean && cleanupSelected[it.id]),
          protectedItem: !it.safeToClean,
          groupLabel: ts('游戏缓存'),
        });
      }
      const activeBundles = Number(cleanup?.gameAddressablesBundlesBytes) || 0;
      if (scope === 'game' && activeBundles > 0) {
        raw.push({
          id: 'game:active_bundles',
          name: ts('游戏目录当前热更资源'),
          value: activeBundles,
          selected: false,
          protectedItem: true,
          groupLabel: ts('受保护'),
        });
      }
    }

    if (scope === 'all' || scope === 'toys') {
      for (const it of toysItems) {
        const b = Number(it.bytes) || 0;
        if (b <= 0) continue;
        raw.push({
          id: `toys:${it.id}`,
          name: it.title,
          value: b,
          selected: Boolean(it.safeToClean && toysSelected[it.id]),
          protectedItem: it.risk === 'protected' || !it.safeToClean,
          groupLabel:
            it.group === 'local'
              ? ts('本地目录')
              : it.group === 'legacy'
                ? ts('旧版残留')
                : ts('文档目录'),
        });
      }
    }

    if (scope === 'all' || scope === 'modloader') {
      for (const it of modLoaderItems) {
        const b = Number(it.bytes) || 0;
        if (b <= 0) continue;
        raw.push({
          id: `modloader:${it.id}`,
          name: it.title,
          value: b,
          selected: Boolean(it.safeToClean && toysSelected[it.id]),
          protectedItem: it.risk === 'protected' || !it.safeToClean,
          groupLabel: 'ModLoader',
        });
      }
    }

    raw.sort((a, b) => b.value - a.value);
    const total = raw.reduce((sum, item) => sum + item.value, 0);

    let grouped = raw;
    if (raw.length > 7) {
      const top = raw.slice(0, 6);
      const rest = raw.slice(6);
      const restBytes = rest.reduce((sum, item) => sum + item.value, 0);
      if (restBytes > 0) {
        grouped = [
          ...top,
          {
            id: 'other_rest',
            name: `${ts('其他目录汇总')}（${rest.length} ${ts('项')}）`,
            value: restBytes,
            selected: rest.some((r) => r.selected),
            protectedItem: false,
            groupLabel: ts('其他'),
          },
        ];
      }
    }

    const protectedCount = grouped.filter((g) => g.protectedItem).length;
    const withColors: ChartSlice[] = grouped.map((item, idx) => ({
      ...item,
      color:
        item.protectedItem && protectedCount <= 1
          ? '#64748b'
          : (SLICE_PALETTE[idx % SLICE_PALETTE.length] ?? '#f43f7e'),
    }));

    return { chartSlices: withColors, chartTotalBytes: total };
  }, [
    cleanup?.gameAddressablesBundlesBytes,
    cleanupItems,
    cleanupSelected,
    modLoaderItems,
    scope,
    toysItems,
    toysSelected,
    ts,
  ]);

  const animatedToysTotal = useAnimatedBytes(toysStorage?.totalBytes ?? 0);
  const animatedModLoaderTotal = useAnimatedBytes(modLoader?.totalBytes ?? 0);
  const animatedCleanupReclaimable = useAnimatedBytes(cleanup?.totalReclaimableBytes ?? 0);
  const animatedChartTotal = useAnimatedBytes(chartTotalBytes);

  const cleanupDisabled =
    totalSelectedCount === 0 ||
    migrationBusy ||
    Boolean(selectedGame.length > 0 && cleanup?.gameRunning) ||
    Boolean(hasInstancesSelected && toysStorage?.gameRunning);

  return (
    <div className={styles.storageTabStack}>
      <StorageOverviewCard
        scope={scope}
        onScopeChange={setScope}
        scanningAny={scanningAny}
        migrationBusy={migrationBusy}
        onRescan={requestStorageStatus}
        chartSlices={chartSlices}
        chartTotalBytes={chartTotalBytes}
        hoveredSliceId={hoveredSliceId}
        onHoverSlice={setHoveredSliceId}
        animatedChartTotal={animatedChartTotal}
        animatedToysTotal={animatedToysTotal}
        animatedModLoaderTotal={animatedModLoaderTotal}
        animatedCleanupReclaimable={animatedCleanupReclaimable}
        toysStorage={toysStorage}
        toysStorageLoading={toysStorageLoading}
        modLoader={modLoader}
        cleanupLoading={cleanupLoading}
        totalSelectedCount={totalSelectedCount}
        totalSelectedBytes={totalSelectedBytes}
        cleanupRecycle={cleanupRecycle}
        onCleanupRecycleChange={setCleanupRecycle}
        onSelectSafeDefaults={selectSafeStorageDefaults}
        onClearSelection={clearAllStorageSelection}
        onConfirmCleanup={() => setConfirmCleanupOpen(true)}
        cleanupDisabled={cleanupDisabled}
      />

      <StorageCleanupCards
        toysStorage={toysStorage}
        localToysItems={localToysItems}
        legacyToysItems={legacyToysItems}
        docsToysItems={docsToysItems}
        modLoader={modLoader}
        modLoaderItems={modLoaderItems}
        animatedModLoaderTotal={animatedModLoaderTotal}
        toysSelected={toysSelected}
        onToggleToysItem={setToysSelected}
        cleanup={cleanup}
        cleanupLoading={cleanupLoading}
        cleanupSelected={cleanupSelected}
        onToggleCleanupItem={setCleanupSelected}
        migrationBusy={migrationBusy}
        onRescan={requestStorageStatus}
        onGoGameTab={onGoGameTab}
      />

      <StorageMigrationCard
        migration={migration}
        migrationLoading={migrationLoading}
        migrationBusy={migrationBusy}
        onRescan={requestStorageStatus}
        onOpenRestoreConfirm={() => setConfirmRestoreOpen(true)}
      />

      <StorageDialogs
        titleId={titleId}
        confirmCleanupOpen={confirmCleanupOpen}
        onCloseConfirmCleanup={() => setConfirmCleanupOpen(false)}
        cleanupRecycle={cleanupRecycle}
        hasDirectOnlySelected={hasDirectOnlySelected}
        hasInstancesSelected={hasInstancesSelected}
        hasCautionSelected={hasCautionSelected}
        selectedGame={selectedGame}
        selectedToys={selectedToys}
        selectedModLoader={selectedModLoader}
        totalSelectedBytes={totalSelectedBytes}
        totalSelectedFiles={totalSelectedFiles}
        onExecuteCleanup={() => {
          setConfirmCleanupOpen(false);
          setCancellingMig(false);
          setMigrationBusy(true, { stage: 'deleting', message: '正在准备清理…', percent: 0 });
          post({
            type: 'storageCleanupRun',
            gameItemIds: selectedGame.map((i) => i.id),
            toysItemIds: [...selectedToys, ...selectedModLoader].map((i) => i.id),
            toRecycleBin: cleanupRecycle,
          });
        }}
        migration={migration}
        migrationPicked={migrationPicked}
        onCloseMigrationPicked={() => setMigrationPicked(null)}
        onStartMigration={(targetFolder) => {
          setMigrationPicked(null);
          setCancellingMig(false);
          setMigrationBusy(true, { message: '正在准备…', percent: 0 });
          post({ type: 'gameDataMigrationStart', targetFolder });
        }}
        confirmRestoreOpen={confirmRestoreOpen}
        onCloseConfirmRestore={() => setConfirmRestoreOpen(false)}
        onStartRestore={() => {
          setConfirmRestoreOpen(false);
          setCancellingMig(false);
          setMigrationBusy(true, { message: '正在将游戏数据迁回 C 盘…', percent: 0 });
          post({ type: 'gameDataMigrationRestore' });
        }}
        migrationBusy={migrationBusy}
        migrationProgress={migrationProgress}
        cancellingMig={cancellingMig}
        onCancelOperation={() => setCancellingMig(true)}
        migrationDone={migrationDone}
        onClearMigrationResult={clearMigrationResult}
      />
    </div>
  );
}
