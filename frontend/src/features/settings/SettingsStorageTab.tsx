import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Sector, Tooltip, type PieSectorShapeProps } from 'recharts';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { Dialog } from '@/ui/Dialog';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { CloseIcon, FolderIcon, InfoIcon, RefreshIcon, TrashIcon } from '@/ui/icons';
import { type ToysStorageItem, useSettingsStore } from './settingsStore';

type StorageScope = 'all' | 'toys' | 'modloader' | 'game';

function useAnimatedBytes(target: number, durationMs = 360): number {
  const safeTarget = Math.max(0, Number(target) || 0);
  const [display, setDisplay] = useState(safeTarget);
  const displayRef = useRef(safeTarget);

  useEffect(() => {
    const start = displayRef.current;
    if (start === safeTarget) return;

    const reduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion || typeof requestAnimationFrame !== 'function') {
      displayRef.current = safeTarget;
      setDisplay(safeTarget);
      return;
    }

    let rafId = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - t0) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(start + (safeTarget - start) * eased);
      displayRef.current = next;
      setDisplay(next);
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [safeTarget, durationMs]);

  return display;
}

interface ChartSlice {
  id: string;
  name: string;
  value: number;
  color: string;
  selected?: boolean;
  protectedItem?: boolean;
  groupLabel: string;
}

const SLICE_PALETTE = [
  '#f43f7e', // 莓红
  '#38bdf8', // 天蓝
  '#f5b942', // 琥珀金
  '#a855f7', // 紫
  '#4ade80', // 翠绿
  '#fb923c', // 橙
  '#2dd4bf', // 青绿
  '#818cf8', // 靛蓝
];

function fmtBytes(bytes = 0): string {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)} ${units[i]}`;
}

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

  // 汇总饼状图切片数据（仅统计实际磁盘占用 > 0 的条目）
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

    // 多个受保护分类同图时（如 ModLoader 拆分），使用调色板区分各扇区，避免全部显示同一种灰色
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

  const activeSlice = hoveredSliceId
    ? chartSlices.find((s) => s.id === hoveredSliceId) ?? null
    : null;
  const activeSlicePercent =
    activeSlice && chartTotalBytes > 0
      ? `${((activeSlice.value / chartTotalBytes) * 100).toFixed(1)}%`
      : null;

  const renderSliceShape = (props: PieSectorShapeProps) => {
    const slice = chartSlices[props.index];
    const sliceId = slice?.id;
    const isHovered =
      props.isActive || (hoveredSliceId !== null && hoveredSliceId === sliceId);
    const isDimmed = hoveredSliceId !== null && !isHovered;
    const cx = Number(props.cx) || 104;
    const cy = Number(props.cy) || 104;

    return (
      <Sector
        cx={props.cx}
        cy={props.cy}
        innerRadius={props.innerRadius}
        outerRadius={props.outerRadius}
        startAngle={props.startAngle}
        endAngle={props.endAngle}
        fill={props.fill}
        stroke="var(--v2-panel)"
        strokeWidth={isHovered ? 2.5 : 2}
        cornerRadius={isHovered ? 4 : 2}
        fillOpacity={isHovered ? 1 : isDimmed ? 0.38 : (props.fillOpacity ?? 0.85)}
        style={{
          transformBox: 'view-box',
          transformOrigin: `${cx}px ${cy}px`,
          transform: isHovered ? 'scale(1.09)' : 'scale(1)',
          transition:
            'transform 180ms cubic-bezier(0.22, 1, 0.36, 1), fill-opacity 160ms ease, filter 160ms ease',
          filter: isHovered ? 'drop-shadow(0 4px 10px rgba(0, 0, 0, 0.32))' : 'none',
          cursor: 'pointer',
        }}
      />
    );
  };

  const pct = Math.max(0, Math.min(100, Number(migrationProgress?.percent) || 0));
  const nonCancellable = ['switching', 'cleaning', 'rolling_back', 'done'].includes(
    String(migrationProgress?.stage ?? ''),
  );

  const renderRiskBadge = (it: ToysStorageItem) => {
    if (it.isHardLinked) {
      return <span className="v2-badge storage-badge-link">{ts('硬链接 / 联接')}</span>;
    }
    switch (it.risk) {
      case 'safe':
        return <span className="v2-badge storage-badge-safe">{ts('安全缓存')}</span>;
      case 'caution':
        return <span className="v2-badge warn">{ts('请确认保留')}</span>;
      case 'warning':
        return <span className="v2-badge storage-badge-danger">{ts('影响回滚/配置')}</span>;
      case 'protected':
        return <span className="v2-badge off">{ts('受保护')}</span>;
      default:
        return null;
    }
  };

  const renderToysRow = (it: ToysStorageItem) => {
    const bytes = Number(it.bytes) || 0;
    const checked = Boolean(it.safeToClean && it.exists && toysSelected[it.id]);
    const disabled = !it.safeToClean || !it.exists || migrationBusy;
    const primarySize = it.isHardLinked
      ? `${ts('实际占用')} ${fmtBytes(bytes)}`
      : fmtBytes(bytes);
    const metaDetails = [
      `${it.fileCount || 0} ${ts('个文件')}`,
      it.junctionCount ? `${it.junctionCount} ${ts('个目录联接')}` : '',
      it.latestWriteTime ? `${ts('最后写入')} ${it.latestWriteTime}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    return (
      <div key={it.id} className="v2-row storage-item-row">
        <div className="storage-item-head">
          <label
            className="storage-item-check"
            style={{ cursor: disabled ? 'not-allowed' : 'pointer' }}
          >
            <input
              type="checkbox"
              checked={checked}
              disabled={disabled}
              onChange={(e) => setToysSelected(it.id, e.target.checked)}
            />
            <span className="storage-item-title">{it.title}</span>
          </label>
          {renderRiskBadge(it) ? (
            <div className="storage-item-badges">{renderRiskBadge(it)}</div>
          ) : null}
        </div>
        <button
          type="button"
          className="v2-btn ghost storage-item-action"
          aria-label={`${ts('打开')} ${it.title}`}
          disabled={!it.path || (!it.exists && !it.isHardLinked && it.risk !== 'protected')}
          onClick={() => post({ type: 'toysStorageOpenPath', path: it.path })}
        >
          {ts('打开')}
        </button>
        <div className="storage-item-body">
          <div className="storage-item-meta">
            <span
              className={`storage-item-size${bytes === 0 ? ' is-zero' : ''}${checked ? ' is-selected' : ''}`}
            >
              {primarySize}
            </span>
            {it.isHardLinked ? (
              <span className="storage-item-apparent">
                {ts('表观')} {fmtBytes(it.apparentBytes)}
              </span>
            ) : null}
            {metaDetails ? <span className="storage-item-meta-rest">{metaDetails}</span> : null}
          </div>
          {it.description ? <div className="v2-muted storage-item-desc">{it.description}</div> : null}
          {it.notice ? (
            <div className="storage-item-notice">
              <InfoIcon />
              <span>{it.notice}</span>
            </div>
          ) : null}
          {it.blockedReason ? <div className="storage-item-warn">{it.blockedReason}</div> : null}
          {it.path ? <div className="mono storage-item-path">{it.path}</div> : null}
        </div>
      </div>
    );
  };

  const renderSkeletonRows = (count = 3) =>
    Array.from({ length: count }, (_, idx) => (
      <div
        key={`skel-${idx}`}
        className="v2-row storage-item-row storage-skeleton-row"
        aria-hidden="true"
      >
        <div className="storage-item-head">
          <span className="storage-skel-block storage-skel-title" />
          <span className="storage-skel-block storage-skel-badge" />
        </div>
        <span className="storage-skel-block storage-skel-btn storage-item-action" />
        <div className="storage-item-body">
          <span className="storage-skel-block storage-skel-meta" />
          <span className="storage-skel-block storage-skel-desc" />
        </div>
      </div>
    ));

  return (
    <div className="storage-tab-stack">
      {/* 存储空间占用饼状图总览卡片 */}
      <div className={`v2-card storage-card${scanningAny ? ' is-scanning' : ''}`}>
        <div className="v2-card-title">
          <span>{ts('存储空间分析与清理')}</span>
          <div className="storage-head-actions">
            <SegmentedControl<StorageScope>
              ariaLabel={ts('占用分析范围')}
              value={scope}
              onChange={setScope}
              options={[
                { value: 'all', label: ts('全部') },
                { value: 'toys', label: ts('工具目录') },
                { value: 'modloader', label: 'ModLoader' },
                { value: 'game', label: ts('游戏缓存') },
              ]}
            />
            <button
              type="button"
              className="v2-btn ghost"
              disabled={scanningAny || migrationBusy}
              onClick={requestStorageStatus}
            >
              <span className={`storage-refresh-icon${scanningAny ? ' is-spinning' : ''}`}>
                <RefreshIcon />
              </span>
              {ts(scanningAny ? '扫描中…' : '重新扫描')}
            </button>
          </div>
        </div>
        {scanningAny ? (
          <div className="storage-scan-bar-wrap">
            <progress
              className="storage-scan-progress"
              aria-label={ts('正在扫描并计算文件夹占用大小')}
            />
          </div>
        ) : null}

        <div className="storage-overview">
          <div className="storage-pie-box" aria-label={ts('存储空间占用饼状图')}>
            {chartSlices.length > 0 && chartTotalBytes > 0 ? (
              <>
                {scanningAny ? <div className="storage-pie-rescan-ring" aria-hidden="true" /> : null}
                <div className="storage-pie-center" aria-hidden="true">
                  {activeSlice ? (
                    <>
                      <span className="storage-pie-center-label" title={activeSlice.name}>
                        {activeSlice.name}
                      </span>
                      <strong className="storage-pie-center-val">{fmtBytes(activeSlice.value)}</strong>
                      {activeSlicePercent ? (
                        <span className="storage-pie-center-sel">{activeSlicePercent}</span>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <span className="storage-pie-center-label">
                        {ts(scanningAny ? '正在计算…' : '实际占用')}
                      </span>
                      <strong className="storage-pie-center-val">{fmtBytes(animatedChartTotal)}</strong>
                      {totalSelectedBytes > 0 ? (
                        <span className="storage-pie-center-sel">
                          {ts('已选')} {fmtBytes(totalSelectedBytes)}
                        </span>
                      ) : null}
                    </>
                  )}
                </div>
                <ResponsiveContainer width="100%" height={208}>
                  <PieChart>
                    <Pie
                      data={chartSlices}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={54}
                      outerRadius={80}
                      paddingAngle={2}
                      stroke="var(--v2-panel)"
                      strokeWidth={2}
                      shape={renderSliceShape}
                      onMouseEnter={(_, idx) => setHoveredSliceId(chartSlices[idx]?.id ?? null)}
                      onMouseLeave={() => setHoveredSliceId(null)}
                      isAnimationActive={false}
                    >
                      {chartSlices.map((entry) => (
                        <Cell
                          key={entry.id}
                          fill={entry.color}
                          fillOpacity={entry.selected ? 1 : entry.protectedItem ? 0.68 : 0.86}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val, name) => [
                        fmtBytes(Number(Array.isArray(val) ? val[0] : val) || 0),
                        String(name ?? ''),
                      ]}
                      wrapperStyle={{ zIndex: 30, pointerEvents: 'none' }}
                      contentStyle={{
                        background: 'var(--v2-float)',
                        border: '1px solid var(--v2-border-strong)',
                        borderRadius: '8px',
                        boxShadow: 'var(--ui-float-shadow)',
                        color: 'var(--v2-text)',
                        fontSize: '12px',
                      }}
                      itemStyle={{ color: 'var(--v2-text)' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </>
            ) : scanningAny ? (
              <div className="storage-pie-scanning">
                <div className="storage-pie-scan-ring" aria-hidden="true" />
                <div className="storage-pie-center">
                  <span className="storage-pie-center-label">{ts('扫描分析中')}</span>
                  <strong className="storage-pie-center-val">{ts('计算目录…')}</strong>
                </div>
              </div>
            ) : (
              <div className="storage-pie-empty">
                <span>{ts('当前范围内暂无磁盘占用')}</span>
              </div>
            )}
          </div>

          <div className="storage-legend-col">
            <div className="storage-summary-pills">
              <div className={`storage-stat-pill${toysStorageLoading ? ' is-scanning' : ''}`}>
                <span className="k">{ts('工具数据总计')}</span>
                <b>{fmtBytes(animatedToysTotal)}</b>
              </div>
              <div className={`storage-stat-pill${toysStorageLoading ? ' is-scanning' : ''}`}>
                <span className="k">{ts('ModLoader 占用')}</span>
                <b>
                  {modLoader && !modLoader.available
                    ? ts('未设置游戏')
                    : modLoader && !modLoader.installed
                      ? ts('未安装')
                      : fmtBytes(animatedModLoaderTotal)}
                </b>
              </div>
              <div className={`storage-stat-pill${cleanupLoading ? ' is-scanning' : ''}`}>
                <span className="k">{ts('游戏旧缓存可释放')}</span>
                <b>{fmtBytes(animatedCleanupReclaimable)}</b>
              </div>
              <div className="storage-stat-pill is-highlight">
                <span className="k">{ts('当前已勾选释放')}</span>
                <b>{fmtBytes(totalSelectedBytes)}</b>
              </div>
            </div>

            {chartSlices.length > 0 ? (
              <ul className="storage-legend-list">
                {chartSlices.map((slice) => {
                  const percentText =
                    chartTotalBytes > 0
                      ? `${((slice.value / chartTotalBytes) * 100).toFixed(1)}%`
                      : '0%';
                  const isActive = hoveredSliceId === slice.id;
                  const isDimmed = hoveredSliceId !== null && !isActive;
                  return (
                    <li
                      key={slice.id}
                      className={`storage-legend-item${isActive ? ' is-active' : ''}${isDimmed ? ' is-dimmed' : ''}`}
                      onMouseEnter={() => setHoveredSliceId(slice.id)}
                      onMouseLeave={() =>
                        setHoveredSliceId((cur) => (cur === slice.id ? null : cur))
                      }
                    >
                      <span className="storage-legend-dot" style={{ background: slice.color }} />
                      <span className="storage-legend-name" title={slice.name}>
                        {slice.name}
                      </span>
                      {slice.selected ? (
                        <span className="v2-badge pink">{ts('已选')}</span>
                      ) : null}
                      <span className="storage-legend-val">
                        {fmtBytes(slice.value)} · {percentText}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : null}

            <div className="storage-root-links">
              {toysStorage?.dataRoot ? (
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={() => post({ type: 'toysStorageOpenPath', path: toysStorage.dataRoot })}
                >
                  <FolderIcon />
                  {ts('打开文档数据目录')}
                </button>
              ) : null}
              {toysStorage?.localRoot ? (
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={() => post({ type: 'toysStorageOpenPath', path: toysStorage.localRoot })}
                >
                  <FolderIcon />
                  {ts('打开 LocalAppData 目录')}
                </button>
              ) : null}
              {modLoader?.installed && modLoader.loaderRoot ? (
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={() => post({ type: 'toysStorageOpenPath', path: modLoader.loaderRoot! })}
                >
                  <FolderIcon />
                  {ts('打开 ModLoader 目录')}
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {/* 统一清理操作栏 */}
        <div className="v2-row storage-action-bar">
          <div className="storage-action-left">
            <button
              type="button"
              className="v2-btn line"
              disabled={migrationBusy}
              onClick={selectSafeStorageDefaults}
            >
              {ts('勾选推荐安全缓存')}
            </button>
            <button
              type="button"
              className="v2-btn ghost"
              disabled={migrationBusy || totalSelectedCount === 0}
              onClick={clearAllStorageSelection}
            >
              {ts('清空勾选')}
            </button>
            <label className="storage-recycle-opt">
              <input
                type="checkbox"
                checked={cleanupRecycle}
                disabled={migrationBusy}
                onChange={(e) => setCleanupRecycle(e.target.checked)}
              />
              <span>
                {ts('放入回收站（WebView2 缓存与多开硬链接外壳固定直接清理）')}
              </span>
            </label>
          </div>
          <button
            type="button"
            className="v2-btn primary"
            disabled={
              totalSelectedCount === 0 ||
              migrationBusy ||
              Boolean(selectedGame.length > 0 && cleanup?.gameRunning) ||
              Boolean(hasInstancesSelected && toysStorage?.gameRunning)
            }
            onClick={() => setConfirmCleanupOpen(true)}
          >
            <TrashIcon />
            {ts('清理已选项')}
            {totalSelectedCount > 0 ? `（${totalSelectedCount} ${ts('项')} · ${fmtBytes(totalSelectedBytes)}）` : ''}
          </button>
        </div>
      </div>

      {/* 工具本地运行目录（WebView2、多开实例、LocalLegacy） */}
      <div className="v2-card storage-card">
        <div className="v2-card-title">
          <span>{ts('工具本地运行目录（LocalAppData & 临时文件）')}</span>
          <span className="v2-muted mono storage-card-path">
            {toysStorage?.localRoot || ''}
          </span>
        </div>
        {!toysStorage ? (
          renderSkeletonRows(2)
        ) : (
          <>
            {localToysItems.map(renderToysRow)}
            {legacyToysItems.map(renderToysRow)}
          </>
        )}
      </div>

      {/* 工具文档数据目录（cache / logs / replays / backgrounds / install-history / tools / mobile / speedhack / state） */}
      <div className="v2-card storage-card">
        <div className="v2-card-title">
          <span>{ts('工具文档数据目录（AstralParty.Toys）')}</span>
          <span className="v2-muted mono storage-card-path">
            {toysStorage?.dataRoot || ''}
          </span>
        </div>
        {!toysStorage ? (
          renderSkeletonRows(4)
        ) : docsToysItems.length ? (
          docsToysItems.map(renderToysRow)
        ) : (
          <div className="v2-row">
            <span className="v v2-muted">{ts('未发现文档数据子目录。')}</span>
          </div>
        )}
      </div>

      {/* 当前游戏目录 ModLoader 占用 */}
      <div className="v2-card storage-card">
        <div className="v2-card-title">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span>{ts('当前游戏 ModLoader 目录占用（AstralParty_ModLoader）')}</span>
            {modLoader?.installed ? (
              <span className="v2-badge">{fmtBytes(animatedModLoaderTotal)}</span>
            ) : null}
          </span>
          <span className="v2-muted mono storage-card-path">
            {modLoader?.loaderRoot || modLoader?.gameDirectory || ''}
          </span>
        </div>
        {!toysStorage ? (
          renderSkeletonRows(3)
        ) : !modLoader?.available ? (
          <>
            <div className="v2-notice" style={{ margin: '12px 18px' }}>
              <InfoIcon />
              <span>{modLoader?.error || ts('未能识别当前游戏目录。')}</span>
            </div>
            <div className="v2-row storage-kv-row">
              <span className="k">{ts('游戏目录')}</span>
              <span className="v v2-muted">{ts('添加游戏目录后可查看该游戏内 ModLoader 占用情况')}</span>
              <button type="button" className="v2-btn line" onClick={onGoGameTab}>
                {ts('前往游戏目录')}
              </button>
            </div>
          </>
        ) : !modLoader.installed ? (
          <div className="v2-row">
            <span className="v v2-muted">
              {ts('当前游戏目录尚未检测到 ModLoader 安装文件（未发现 AstralParty_ModLoader 目录）。')}
            </span>
          </div>
        ) : modLoaderItems.length ? (
          modLoaderItems.map(renderToysRow)
        ) : (
          <div className="v2-row">
            <span className="v v2-muted">{ts('ModLoader 目录为空（0 B）。')}</span>
          </div>
        )}
      </div>

      {/* 游戏 C 盘旧缓存一键清理 */}
      <div className="v2-card storage-card">
        <div className="v2-card-title">
          <span>{ts('游戏 C 盘旧版本缓存清理')}</span>
          <button
            type="button"
            className="v2-btn ghost"
            disabled={cleanupLoading || migrationBusy}
            onClick={requestStorageStatus}
          >
            <span className={`storage-refresh-icon${cleanupLoading ? ' is-spinning' : ''}`}>
              <RefreshIcon />
            </span>
            {ts('重新检测')}
          </button>
        </div>

        {!cleanup ? (
          cleanupLoading ? (
            renderSkeletonRows(2)
          ) : (
            <div className="v2-row">
              <span className="v v2-muted">{ts('点击右上角「重新检测」开始扫描。')}</span>
            </div>
          )
        ) : !cleanup.available ? (
          <>
            <div className="v2-notice" style={{ margin: '12px 18px' }}>
              <InfoIcon />
              <span>{cleanup.error || ts('未能检测到游戏数据目录。')}</span>
            </div>
            <div className="v2-row storage-kv-row">
              <span className="k">{ts('游戏目录')}</span>
              <span className="v v2-muted">{ts('添加游戏目录后可识别当前游戏版本并扫描旧缓存')}</span>
              <button type="button" className="v2-btn line" onClick={onGoGameTab}>
                {ts('前往游戏目录')}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="v2-row storage-kv-row">
              <span className="k">{ts('检测结论')}</span>
              <span className="v" style={{ whiteSpace: 'normal' }}>
                {(cleanup.totalReclaimableBytes ?? 0) > 0 ? (
                  <>
                    <span className="v2-badge pink">
                      {ts('可释放')} {fmtBytes(cleanup.totalReclaimableBytes)}
                    </span>{' '}
                    <span style={{ marginLeft: '6px' }}>
                      {ts(
                        cleanup.cacheRedirectedToGameDir
                          ? '当前游戏已将热更新资源迁至游戏安装目录，以下旧版本残留可安全一键清理'
                          : '检测到可清理的旧版本残留索引 / 过期资源',
                      )}
                    </span>
                  </>
                ) : cleanup.cacheRedirectedToGameDir ? (
                  <>
                    <span className="v2-badge">{ts('已很干净')}</span>{' '}
                    <span style={{ marginLeft: '6px' }}>{ts('C 盘未检测到可清理的旧版本热更缓存')}</span>
                  </>
                ) : (
                  <>
                    <span className="v2-badge warn">{ts('待确认')}</span>{' '}
                    <span style={{ marginLeft: '6px' }}>
                      {ts('未检测到新版游戏目录重定向配置（如尚未在「游戏目录」添加最新版游戏，请先添加）')}
                    </span>
                  </>
                )}
              </span>
            </div>

            {cleanup.activeCatalogVersion ? (
              <div className="v2-row storage-kv-row">
                <span className="k">{ts('受保护数据')}</span>
                <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                  {ts('自动保留当前版本')} <code>catalog_{cleanup.activeCatalogVersion}.*</code>、
                  {ts('游戏存档、BnSdk、回放与多开档案')}
                </span>
              </div>
            ) : null}

            {cleanup.gameAddressablesBundlesPath ? (
              <div className="v2-row storage-kv-row">
                <span className="k">{ts('游戏目录缓存')}</span>
                <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                  <span className="mono" style={{ fontSize: '12px' }}>
                    {cleanup.gameAddressablesBundlesPath}
                  </span>
                  （{fmtBytes(cleanup.gameAddressablesBundlesBytes)}）
                </span>
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={() => post({ type: 'gameDataOpenGameBundles' })}
                >
                  {ts('打开')}
                </button>
              </div>
            ) : null}

            {cleanupItems.length ? (
              cleanupItems.map((it) => {
                const bytes = Number(it.bytes) || 0;
                const checked = Boolean(it.safeToClean && cleanupSelected[it.id]);
                const metaDetails = [
                  `${it.fileCount || 0} ${ts('个文件')}`,
                  it.latestWriteTime ? `${ts('最后写入')} ${it.latestWriteTime}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <div key={it.id} className="v2-row storage-item-row">
                    <div className="storage-item-head">
                      <label
                        className="storage-item-check"
                        style={{ cursor: it.safeToClean ? 'pointer' : 'not-allowed' }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!it.safeToClean || migrationBusy}
                          onChange={(e) => setCleanupSelected(it.id, e.target.checked)}
                        />
                        <span className="storage-item-title">{it.title}</span>
                      </label>
                      {!it.safeToClean ? (
                        <div className="storage-item-badges">
                          <span className="v2-badge off">{ts('受保护')}</span>
                        </div>
                      ) : null}
                    </div>
                    <div className="storage-item-body">
                      <div className="storage-item-meta">
                        <span
                          className={`storage-item-size${bytes === 0 ? ' is-zero' : ''}${checked ? ' is-selected' : ''}`}
                        >
                          {fmtBytes(bytes)}
                        </span>
                        {metaDetails ? (
                          <span className="storage-item-meta-rest">{metaDetails}</span>
                        ) : null}
                      </div>
                      {it.description ? (
                        <div className="v2-muted storage-item-desc">{it.description}</div>
                      ) : null}
                      {it.blockedReason ? (
                        <div className="storage-item-warn">{it.blockedReason}</div>
                      ) : null}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="v2-row">
                <span className="v v2-muted">{ts('没有发现需要清理的旧版本缓存或索引文件。')}</span>
              </div>
            )}

            {cleanup.gameRunning ? (
              <div className="v2-notice" style={{ margin: '10px 18px' }}>
                <InfoIcon />
                <span>{ts('检测到游戏正在运行，请先完全退出游戏后再执行清理。')}</span>
              </div>
            ) : null}
          </>
        )}
      </div>

      {/* NTFS Junction Migration Card */}
      {!migration ? (
        <div className="v2-card storage-card">
          <div className="v2-card-title">
            <span>{ts('整目录迁移（NTFS 目录联接 · 进阶）')}</span>
            <button
              type="button"
              className="v2-btn ghost"
              disabled={migrationLoading}
              onClick={requestStorageStatus}
            >
              <RefreshIcon />
              {ts('重新检测')}
            </button>
          </div>
          <div className="v2-row">
            <span className="v v2-muted">
              {ts(migrationLoading ? '正在检测目录联接状态与可用磁盘…' : '点击「重新检测」读取当前状态。')}
            </span>
          </div>
        </div>
      ) : !migration.available ? (
        <div className="v2-card storage-card">
          <div className="v2-card-title">
            <span>{ts('整目录迁移（NTFS 目录联接 · 进阶）')}</span>
          </div>
          <div className="v2-notice" style={{ margin: '12px 18px' }}>
            <InfoIcon />
            <span>{migration.error || ts('未能检测到游戏数据目录。')}</span>
          </div>
        </div>
      ) : (
        <details className="v2-mini" open={Boolean(migration.isMigrated)}>
          <summary>
            {migration.isMigrated
              ? ts('整目录迁移（NTFS 目录联接 · 已迁移）')
              : ts('进阶：整目录迁移到其他盘（NTFS 目录联接）—— 3.3.0+ 通常只需上方清理即可')}
          </summary>
          <div className="v2-card storage-card" style={{ marginTop: '10px' }}>
            <div className="v2-card-title">
              <span>{ts('整目录迁移（NTFS 目录联接 · 进阶）')}</span>
            </div>
            <div className="v2-row storage-kv-row">
              <span className="k">{ts('联接状态')}</span>
              <span className="v" style={{ whiteSpace: 'normal' }}>
                {migration.isMigrated && migration.targetExists ? (
                  <>
                    <span className="v2-badge">{ts('已迁移')}</span>{' '}
                    <span>
                      {ts('已释放 C 盘')} <b>{fmtBytes(migration.totalBytes)}</b>（{migration.fileCount || 0} {ts('个文件')}）
                    </span>
                  </>
                ) : migration.isMigrated && !migration.targetExists ? (
                  <>
                    <span className="v2-badge warn">{ts('联接失效')}</span>{' '}
                    <span>{ts('原 C 盘入口指向的目标目录已不存在，请检查目标磁盘是否已断开')}</span>
                  </>
                ) : !migration.sourceExists ? (
                  <>
                    <span className="v2-badge off">{ts('未生成')}</span> <span>{ts('尚未检测到本地数据目录')}</span>
                  </>
                ) : (
                  <>
                    <span className="v2-badge off">{ts('未迁移')}</span>{' '}
                    <span>
                      {ts('当前 C 盘')} <code>{migration.company}</code> {ts('目录占用')}{' '}
                      <b>{fmtBytes(migration.totalBytes)}</b>（{migration.fileCount || 0} {ts('个文件')}）
                    </span>
                  </>
                )}
              </span>
            </div>

            <div className="v2-row storage-kv-row">
              <span className="k">{ts('原 C 盘入口')}</span>
              <span className="v v2-muted mono" style={{ fontSize: '12px', whiteSpace: 'normal' }}>
                {migration.sourcePath}
              </span>
              <button
                type="button"
                className="v2-btn ghost"
                disabled={!migration.sourceExists}
                onClick={() => post({ type: 'gameDataMigrationOpenSource' })}
              >
                {ts('打开')}
              </button>
            </div>

            {migration.isMigrated && migration.targetPath ? (
              <div className="v2-row storage-kv-row">
                <span className="k">{ts('实际存放位置')}</span>
                <span className="v mono" style={{ fontSize: '12px', whiteSpace: 'normal' }}>
                  {migration.targetPath}
                </span>
                <button
                  type="button"
                  className="v2-btn ghost"
                  disabled={!migration.targetExists}
                  onClick={() => post({ type: 'gameDataMigrationOpenTarget' })}
                >
                  {ts('打开')}
                </button>
              </div>
            ) : null}

            {!migration.isMigrated && migration.sourceExists ? (
              <>
                {(migration.drives ?? []).map((d) => (
                  <div key={d.root} className="v2-row storage-kv-row">
                    <span className="k">{d.label}</span>
                    <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                      {ts('可用')} {fmtBytes(d.freeBytes)} · <span className="mono">{d.suggestedTarget}</span>
                    </span>
                    <button
                      type="button"
                      className="v2-btn line"
                      disabled={migration.gameRunning || migrationBusy}
                      onClick={() =>
                        post({ type: 'gameDataMigrationPreview', targetFolder: d.suggestedTarget })
                      }
                    >
                      {ts('迁移到')} {d.root.replace(/\\+$/, '')}
                    </button>
                  </div>
                ))}
                <div className="v2-row storage-kv-row">
                  <span className="k">{ts('自定义目录')}</span>
                  <span className="v v2-muted">{ts('手动挑选任意本地 NTFS 盘中的空文件夹')}</span>
                  <button
                    type="button"
                    className="v2-btn line"
                    disabled={migration.gameRunning || migrationBusy}
                    onClick={() => post({ type: 'gameDataMigrationBrowse' })}
                  >
                    <FolderIcon />
                    {ts('选择文件夹…')}
                  </button>
                </div>
              </>
            ) : migration.isMigrated && migration.targetExists ? (
              <>
                <div className="v2-row storage-kv-row">
                  <span className="k">{ts('更换存放位置')}</span>
                  <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                    {ts('将数据搬到其他盘或新目录，并自动更新 C 盘目录联接')}
                  </span>
                  <button
                    type="button"
                    className="v2-btn line"
                    disabled={migration.gameRunning || migrationBusy}
                    onClick={() => post({ type: 'gameDataMigrationBrowse' })}
                  >
                    <FolderIcon />
                    {ts('更换位置…')}
                  </button>
                </div>
                <div className="v2-row storage-kv-row">
                  <span className="k">{ts('迁回 C 盘')}</span>
                  <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                    {ts('完整搬回 C 盘原位置并移除目录联接')}（C: {fmtBytes(migration.localLowFreeBytes)}）
                  </span>
                  <button
                    type="button"
                    className="v2-btn ghost"
                    disabled={migration.gameRunning || migrationBusy}
                    onClick={() => setConfirmRestoreOpen(true)}
                  >
                    {ts('一键迁回 C 盘')}
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </details>
      )}

      {/* Cleanup Confirm Dialog */}
      <Dialog
        open={confirmCleanupOpen}
        onClose={() => setConfirmCleanupOpen(false)}
        closedby="any"
        size="narrow"
        labelledBy={titleId}
      >
        <div className="v2-modal-head">
          <h1 id={titleId}>{ts('确认清理所选存储数据？')}</h1>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label={ts('关闭')}
            onClick={() => setConfirmCleanupOpen(false)}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body" style={{ fontSize: '13px', lineHeight: 1.7 }}>
          <p className="v2-muted" style={{ marginTop: 0 }}>
            {ts(
              cleanupRecycle && !hasDirectOnlySelected
                ? '本次将把以下选中的目录/文件移入回收站，不会影响游戏主程序与当前受保护配置：'
                : '本次将清理以下选中项目，清理过程中可随时点击「取消」中止后续删除：',
            )}
          </p>
          <ul className="v2-confirm-lines">
            {selectedGame.map((it) => (
              <li key={`g-${it.id}`}>
                <b>{it.title}</b>（{fmtBytes(it.bytes)} · {it.fileCount || 0} {ts('个文件')}）
              </li>
            ))}
            {[...selectedToys, ...selectedModLoader].map((it) => (
              <li key={`t-${it.id}`}>
                <b>{it.title}</b>（{fmtBytes(it.bytes)} · {it.fileCount || 0} {ts('个文件')}）
              </li>
            ))}
          </ul>
          {hasInstancesSelected ? (
            <div className="v2-notice" style={{ marginTop: '10px', marginBottom: 0 }}>
              <InfoIcon />
              <span>
                {ts('多开实例目录采用 NTFS 硬链接与目录联接：清理仅移除外壳入口本身，绝不会删除或损坏主游戏目录的文件。')}
              </span>
            </div>
          ) : null}
          {hasCautionSelected ? (
            <div className="v2-notice warn" style={{ marginTop: '10px', marginBottom: 0 }}>
              <InfoIcon />
              <span>
                {ts('已勾选含回放、壁纸、安装历史或变速配置的个人数据项，删除后无法由工具自动恢复（除非移入回收站），请再次确认。')}
              </span>
            </div>
          ) : null}
          <div style={{ marginTop: '10px' }}>
            <b>{ts('预计释放：')}</b>
            {fmtBytes(totalSelectedBytes)}（{totalSelectedFiles} {ts('个文件')}）
          </div>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={() => setConfirmCleanupOpen(false)}>
            {ts('取消')}
          </button>
          <button
            type="button"
            className="v2-btn primary"
            onClick={() => {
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
          >
            <TrashIcon />
            {ts('立即清理')}
          </button>
        </div>
      </Dialog>

      {/* Migration Picked Preview Dialog */}
      <Dialog
        open={Boolean(migrationPicked)}
        onClose={() => setMigrationPicked(null)}
        closedby="any"
        size="narrow"
        label={ts('迁移确认')}
      >
        <div className="v2-modal-head">
          <h1>
            {migrationPicked?.ok
              ? ts(migration?.isMigrated ? '确认更换存放位置？' : '确认一键迁移游戏数据？')
              : ts('无法迁移到该位置')}
          </h1>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label={ts('关闭')}
            onClick={() => setMigrationPicked(null)}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body" style={{ fontSize: '13px', lineHeight: 1.7 }}>
          {migrationPicked?.ok ? (
            <>
              <p className="v2-muted" style={{ marginTop: 0 }}>
                {ts('操作流程：完整复制 → SHA-256 校验 → 原位建立 NTFS 目录联接 → 清理旧数据。过程中可随时取消，失败会自动无损回滚。')}
              </p>
              <div>
                <b>{ts('目标位置：')}</b>
                <span className="mono" style={{ fontSize: '12px' }}>
                  {migrationPicked.finalTarget}
                </span>
              </div>
              <div>
                <b>{ts('数据大小：')}</b>
                {fmtBytes(migration?.totalBytes)}（{migration?.fileCount || 0} {ts('个文件')}）
              </div>
              <div>
                <b>{ts('目标盘可用：')}</b>
                {fmtBytes(migrationPicked.freeBytes)}
              </div>
            </>
          ) : (
            <p style={{ margin: 0 }}>{migrationPicked?.message || ts('目标目录校验未通过。')}</p>
          )}
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={() => setMigrationPicked(null)}>
            {ts(migrationPicked?.ok ? '取消' : '知道了')}
          </button>
          {migrationPicked?.ok ? (
            <button
              type="button"
              className="v2-btn primary"
              onClick={() => {
                const targetFolder = migrationPicked.finalTarget;
                setMigrationPicked(null);
                setCancellingMig(false);
                setMigrationBusy(true, { message: '正在准备…', percent: 0 });
                post({ type: 'gameDataMigrationStart', targetFolder });
              }}
            >
              {ts('开始迁移')}
            </button>
          ) : null}
        </div>
      </Dialog>

      {/* Restore Confirm Dialog */}
      <Dialog
        open={confirmRestoreOpen}
        onClose={() => setConfirmRestoreOpen(false)}
        closedby="any"
        size="narrow"
        label={ts('确认迁回 C 盘原位置？')}
      >
        <div className="v2-modal-head">
          <h1>{ts('确认迁回 C 盘原位置？')}</h1>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label={ts('关闭')}
            onClick={() => setConfirmRestoreOpen(false)}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body" style={{ fontSize: '13px', lineHeight: 1.7 }}>
          <p className="v2-muted" style={{ marginTop: 0 }}>
            {ts('会将目标盘数据复制并校验回 C 盘原位置，然后移除目录联接并清理目标盘旧数据。')}
          </p>
          <div>
            <b>{ts('需要空间：')}</b>
            {fmtBytes(migration?.totalBytes)}（C: {fmtBytes(migration?.localLowFreeBytes)}）
          </div>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={() => setConfirmRestoreOpen(false)}>
            {ts('取消')}
          </button>
          <button
            type="button"
            className="v2-btn primary"
            onClick={() => {
              setConfirmRestoreOpen(false);
              setCancellingMig(false);
              setMigrationBusy(true, { message: '正在将游戏数据迁回 C 盘…', percent: 0 });
              post({ type: 'gameDataMigrationRestore' });
            }}
          >
            {ts('开始迁回')}
          </button>
        </div>
      </Dialog>

      {/* Progress Dialog */}
      <Dialog open={migrationBusy} onClose={() => {}} closedby="none" size="narrow" label={ts('正在处理')}>
        <div className="v2-modal-head">
          <h1>{ts('正在处理数据…')}</h1>
        </div>
        <div className="v2-modal-body">
          <div className="v2-modp" style={{ padding: 0 }}>
            <div className="v2-modp-head">
              <span className="msg">{migrationProgress?.message || ts('处理中…')}</span>
              <span className="pct">{pct}%</span>
            </div>
            <div className="v2-modp-bar">
              <i style={{ width: `${pct}%` }} />
            </div>
          </div>
          <p className="v2-muted" style={{ margin: '10px 0 0', fontSize: '12px' }}>
            {migrationProgress && ((migrationProgress.totalBytes ?? 0) > 0 || (migrationProgress.totalFiles ?? 0) > 0)
              ? `${fmtBytes(migrationProgress.copiedBytes)} / ${fmtBytes(migrationProgress.totalBytes)} · ${migrationProgress.copiedFiles || 0}/${migrationProgress.totalFiles || 0} ${ts('个文件')}`
              : ts('请不要关闭程序或启动游戏…')}
          </p>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button
            type="button"
            className="v2-btn ghost"
            disabled={cancellingMig || nonCancellable}
            onClick={() => {
              setCancellingMig(true);
              post({ type: 'gameDataMigrationCancel' });
            }}
          >
            {ts(cancellingMig ? '正在取消…' : '取消')}
          </button>
        </div>
      </Dialog>

      {/* Completion Dialog */}
      <Dialog
        open={Boolean(migrationDone)}
        onClose={clearMigrationResult}
        closedby="any"
        size="narrow"
        label={ts('操作结果')}
      >
        <div className="v2-modal-head">
          <h1>
            {ts(
              migrationDone?.cancelled
                ? '已取消清理'
                : migrationDone?.ok
                  ? '操作完成'
                  : '操作未完成',
            )}
          </h1>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label={ts('关闭')}
            onClick={clearMigrationResult}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body" style={{ fontSize: '13px', lineHeight: 1.6 }}>
          <p style={{ margin: 0 }}>{migrationDone?.message || ''}</p>
          {migrationDone?.warning ? (
            <div className="v2-notice" style={{ marginTop: '12px', marginBottom: 0 }}>
              <InfoIcon />
              <span>{migrationDone.warning}</span>
            </div>
          ) : null}
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn primary" onClick={clearMigrationResult}>
            {ts('知道了')}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
