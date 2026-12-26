import { Cell, Pie, PieChart, ResponsiveContainer, Sector, Tooltip, type PieSectorShapeProps } from 'recharts';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { FolderIcon, RefreshIcon, TrashIcon } from '@/ui/icons';
import type { ModLoaderStorageStatus, ToysStorageStatus } from '../settingsStore';
import styles from '../SettingsStorage.module.css';
import { fmtBytes, type ChartSlice, type StorageScope } from './storageHelpers';

export function StorageOverviewCard({
  scope,
  onScopeChange,
  scanningAny,
  migrationBusy,
  onRescan,
  chartSlices,
  chartTotalBytes,
  hoveredSliceId,
  onHoverSlice,
  animatedChartTotal,
  animatedToysTotal,
  animatedModLoaderTotal,
  animatedCleanupReclaimable,
  toysStorage,
  toysStorageLoading,
  modLoader,
  cleanupLoading,
  totalSelectedCount,
  totalSelectedBytes,
  cleanupRecycle,
  onCleanupRecycleChange,
  onSelectSafeDefaults,
  onClearSelection,
  onConfirmCleanup,
  cleanupDisabled,
}: {
  scope: StorageScope;
  onScopeChange: (s: StorageScope) => void;
  scanningAny: boolean;
  migrationBusy: boolean;
  onRescan: () => void;
  chartSlices: ChartSlice[];
  chartTotalBytes: number;
  hoveredSliceId: string | null;
  onHoverSlice: (id: string | null) => void;
  animatedChartTotal: number;
  animatedToysTotal: number;
  animatedModLoaderTotal: number;
  animatedCleanupReclaimable: number;
  toysStorage: ToysStorageStatus | null;
  toysStorageLoading: boolean;
  modLoader: ModLoaderStorageStatus | null;
  cleanupLoading: boolean;
  totalSelectedCount: number;
  totalSelectedBytes: number;
  cleanupRecycle: boolean;
  onCleanupRecycleChange: (v: boolean) => void;
  onSelectSafeDefaults: () => void;
  onClearSelection: () => void;
  onConfirmCleanup: () => void;
  cleanupDisabled: boolean;
}) {
  const { ts } = useI18n();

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

  return (
    <div className={`v2-card ${styles.storageCard}${scanningAny ? ` ${styles.isScanning}` : ''}`}>
      <div className="v2-card-title">
        <span>{ts('存储空间分析与清理')}</span>
        <div className={styles.storageHeadActions}>
          <SegmentedControl<StorageScope>
            ariaLabel={ts('占用分析范围')}
            value={scope}
            onChange={onScopeChange}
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
            onClick={onRescan}
          >
            <span className={`${styles.storageRefreshIcon}${scanningAny ? ` ${styles.isSpinning}` : ''}`}>
              <RefreshIcon />
            </span>
            {ts(scanningAny ? '扫描中…' : '重新扫描')}
          </button>
        </div>
      </div>
      {scanningAny ? (
        <div className={styles.storageScanBarWrap}>
          <progress
            className={styles.storageScanProgress}
            aria-label={ts('正在扫描并计算文件夹占用大小')}
          />
        </div>
      ) : null}

      <div className={styles.storageOverview}>
        <div className={styles.storagePieBox} aria-label={ts('存储空间占用饼状图')}>
          {chartSlices.length > 0 && chartTotalBytes > 0 ? (
            <>
              {scanningAny ? <div className={styles.storagePieRescanRing} aria-hidden="true" /> : null}
              <div className={styles.storagePieCenter} aria-hidden="true">
                {activeSlice ? (
                  <>
                    <span className={styles.storagePieCenterLabel} title={activeSlice.name}>
                      {activeSlice.name}
                    </span>
                    <strong className={styles.storagePieCenterVal}>{fmtBytes(activeSlice.value)}</strong>
                    {activeSlicePercent ? (
                      <span className={styles.storagePieCenterSel}>{activeSlicePercent}</span>
                    ) : null}
                  </>
                ) : (
                  <>
                    <span className={styles.storagePieCenterLabel}>
                      {ts(scanningAny ? '正在计算…' : '实际占用')}
                    </span>
                    <strong className={styles.storagePieCenterVal}>{fmtBytes(animatedChartTotal)}</strong>
                    {totalSelectedBytes > 0 ? (
                      <span className={styles.storagePieCenterSel}>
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
                    onMouseEnter={(_, idx) => onHoverSlice(chartSlices[idx]?.id ?? null)}
                    onMouseLeave={() => onHoverSlice(null)}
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
            <div className={styles.storagePieScanning}>
              <div className={styles.storagePieScanRing} aria-hidden="true" />
              <div className={styles.storagePieCenter}>
                <span className={styles.storagePieCenterLabel}>{ts('扫描分析中')}</span>
                <strong className={styles.storagePieCenterVal}>{ts('计算目录…')}</strong>
              </div>
            </div>
          ) : (
            <div className={styles.storagePieEmpty}>
              <span>{ts('当前范围内暂无磁盘占用')}</span>
            </div>
          )}
        </div>

        <div className={styles.storageLegendCol}>
          <div className={styles.storageSummaryPills}>
            <div className={`${styles.storageStatPill}${toysStorageLoading ? ` ${styles.isScanning}` : ''}`}>
              <span className="k">{ts('工具数据总计')}</span>
              <b>{fmtBytes(animatedToysTotal)}</b>
            </div>
            <div className={`${styles.storageStatPill}${toysStorageLoading ? ` ${styles.isScanning}` : ''}`}>
              <span className="k">{ts('ModLoader 占用')}</span>
              <b>
                {modLoader && !modLoader.available
                  ? ts('未设置游戏')
                  : modLoader && !modLoader.installed
                    ? ts('未安装')
                    : fmtBytes(animatedModLoaderTotal)}
              </b>
            </div>
            <div className={`${styles.storageStatPill}${cleanupLoading ? ` ${styles.isScanning}` : ''}`}>
              <span className="k">{ts('游戏旧缓存可释放')}</span>
              <b>{fmtBytes(animatedCleanupReclaimable)}</b>
            </div>
            <div className={`${styles.storageStatPill} ${styles.isHighlight}`}>
              <span className="k">{ts('当前已勾选释放')}</span>
              <b>{fmtBytes(totalSelectedBytes)}</b>
            </div>
          </div>

          {chartSlices.length > 0 ? (
            <ul className={styles.storageLegendList}>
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
                    className={`${styles.storageLegendItem}${isActive ? ' is-active' : ''}${isDimmed ? ` ${styles.isDimmed}` : ''}`}
                    onMouseEnter={() => onHoverSlice(slice.id)}
                    onMouseLeave={() => onHoverSlice(hoveredSliceId === slice.id ? null : hoveredSliceId)}
                  >
                    <span className={styles.storageLegendDot} style={{ background: slice.color }} />
                    <span className={styles.storageLegendName} title={slice.name}>
                      {slice.name}
                    </span>
                    {slice.selected ? (
                      <span className="v2-badge pink">{ts('已选')}</span>
                    ) : null}
                    <span className={styles.storageLegendVal}>
                      {fmtBytes(slice.value)} · {percentText}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : null}

          <div className={styles.storageRootLinks}>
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
      <div className={`v2-row ${styles.storageActionBar}`}>
        <div className={styles.storageActionLeft}>
          <button
            type="button"
            className="v2-btn line"
            disabled={migrationBusy}
            onClick={onSelectSafeDefaults}
          >
            {ts('勾选推荐安全缓存')}
          </button>
          <button
            type="button"
            className="v2-btn ghost"
            disabled={migrationBusy || totalSelectedCount === 0}
            onClick={onClearSelection}
          >
            {ts('清空勾选')}
          </button>
          <label className={styles.storageRecycleOpt}>
            <input
              type="checkbox"
              checked={cleanupRecycle}
              disabled={migrationBusy}
              onChange={(e) => onCleanupRecycleChange(e.target.checked)}
            />
            <span>
              {ts('放入回收站（WebView2 缓存与多开硬链接外壳固定直接清理）')}
            </span>
          </label>
        </div>
        <button
          type="button"
          className="v2-btn primary"
          disabled={cleanupDisabled}
          onClick={onConfirmCleanup}
        >
          <TrashIcon />
          {ts('清理已选项')}
          {totalSelectedCount > 0 ? `（${totalSelectedCount} ${ts('项')} · ${fmtBytes(totalSelectedBytes)}）` : ''}
        </button>
      </div>
    </div>
  );
}
