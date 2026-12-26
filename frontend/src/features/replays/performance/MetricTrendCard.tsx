import { memo, useCallback, useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from 'recharts';
import { useI18n } from '@/i18n/context';
import { fmtNum } from '../replayHelpers';
import type {
  ReplayPerformancePlayer,
  ReplayPerformancePoint,
  ReplayPlayer,
} from '../replaysStore';
import styles from '../ReplaysPerformance.module.css';
import sharedStyles from '../ReplaysReport.module.css';
import {
  calcNiceYScale,
  DAMAGE_SOURCE_OPTIONS,
  readDamageSource,
  usePerfHoverStore,
  type DamageSourceFilter,
  type MetricConfig,
  type MetricPlayerIndex,
  type PointNumericKey,
  type SyncRoundPlayerEntry,
} from './perfMetrics';

export const SyncSectionSubtitle = memo(function SyncSectionSubtitle() {
  const { ts } = useI18n();
  const hoveredRound = usePerfHoverStore((s) => s.round);
  return (
    <p>
      {hoveredRound != null
        ? ts(`当前正在同步对照第 ${hoveredRound} 回合的所有图表纵坐标数值。`)
        : ts('悬停任意图表即可联动高亮所有图表同回合的纵坐标数值；攻击成长取各玩家行动回合开始时的面板攻击力（含增益与星币锤/手电筒/美工刀）。')}
    </p>
  );
});

const SyncPlotOverlay = memo(function SyncPlotOverlay({
  metric,
  modeText,
  rounds,
  roundIndexMap,
  rowsByRound,
  yMax,
  renderTooltipRowDetail,
}: {
  metric: MetricConfig;
  modeText: string;
  rounds: number[];
  roundIndexMap: Map<number, number>;
  rowsByRound: Map<number, SyncRoundPlayerEntry[]>;
  yMax: number;
  renderTooltipRowDetail: (pt: ReplayPerformancePoint | undefined) => ReactNode;
}) {
  const { ts } = useI18n();
  const hoveredRound = usePerfHoverStore((s) => s.round);
  const sourceKey = usePerfHoverStore((s) => s.sourceKey);

  if (hoveredRound == null) return null;
  const idx = roundIndexMap.get(hoveredRound);
  if (idx == null) return null;

  const ratio = rounds.length > 1 ? idx / (rounds.length - 1) : 0.5;
  const entries = rowsByRound.get(hoveredRound) ?? [];
  const isSource = sourceKey === metric.key;
  const tipFlipLeft = ratio > 0.54;

  return (
    <div className={styles.performancePlotOverlay} aria-hidden="true">
      <div
        className={styles.performanceCrosshairRail}
        style={{ transform: `translate3d(${ratio * 100}%, 0, 0)` }}
      >
        {entries.map((entry) => {
          if (entry.val == null) return null;
          const yRatio = Math.min(1, Math.max(0, 1 - entry.val / yMax));
          return (
            <span
              key={entry.id}
              className={styles.performanceCrosshairDot}
              style={{
                top: `${yRatio * 100}%`,
                background: entry.color,
              }}
            />
          );
        })}
      </div>

      {isSource && entries.length > 0 ? (
        <div
          className={`${sharedStyles.performanceTooltip} ${styles.performanceFloatingTip}${tipFlipLeft ? ` ${styles.isLeft}` : ''}`}
          style={{ left: `${ratio * 100}%` }}
        >
          <strong>
            第 {hoveredRound} 回合 · {ts(metric.label)}（{modeText}）
          </strong>
          {entries.map((entry) => (
            <span
              key={entry.id}
              style={{ '--player-color': entry.color } as CSSProperties}
            >
              {entry.name}：{entry.val != null ? fmtNum(entry.val) : ts('未记录')}
              {renderTooltipRowDetail(entry.pt)}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
});

const SyncValueStrip = memo(function SyncValueStrip({
  metricKey,
  rounds,
  rowsByRound,
  fallbackEntries,
}: {
  metricKey: string;
  rounds: number[];
  rowsByRound: Map<number, SyncRoundPlayerEntry[]>;
  fallbackEntries: SyncRoundPlayerEntry[];
}) {
  const { ts } = useI18n();
  const hoveredRound = usePerfHoverStore((s) => s.round);
  const lastRound = rounds.length > 0 ? rounds[rounds.length - 1] : null;
  const activeRound = hoveredRound ?? lastRound;
  const entries = (activeRound != null ? rowsByRound.get(activeRound) : undefined) ?? fallbackEntries;

  return (
    <div
      className={`${styles.performanceSyncStrip}${hoveredRound != null ? ` ${styles.isLive}` : ''}`}
      aria-live="off"
    >
      <span className={styles.performanceSyncRound}>
        {hoveredRound != null
          ? `R${hoveredRound}`
          : activeRound != null
            ? `${ts('末')} R${activeRound}`
            : '—'}
      </span>
      <div className={styles.performanceSyncValues}>
        {entries.map((entry) => (
          <span key={entry.id} className={styles.performanceSyncChip}>
            <i style={{ background: entry.color }} aria-hidden="true" />
            <span className={styles.performanceSyncName}>{entry.name}</span>
            <strong>
              {entry.val != null ? fmtNum(entry.val) : '—'}
              {metricKey === 'attack' && entry.pt && (entry.pt.relicAttackBonus ?? 0) > 0
                ? ` (+${entry.pt.relicAttackBonus})`
                : ''}
            </strong>
          </span>
        ))}
      </div>
    </div>
  );
});

const PureMetricAreaChart = memo(function PureMetricAreaChart({
  chartData,
  visible,
  colorOf,
  playerName,
  yMax,
  yTicks,
}: {
  chartData: Array<Record<string, number>>;
  visible: ReplayPerformancePlayer[];
  colorOf: (id: string | number) => string;
  playerName: (id: string | number) => string;
  yMax: number;
  yTicks: number[];
}) {
  return (
    <div className={styles.performanceChartSvgLayer}>
      <ResponsiveContainer
        width="100%"
        height="100%"
        minHeight={214}
        debounce={120}
        initialDimension={{ width: 380, height: 214 }}
      >
        <AreaChart
          data={chartData}
          margin={{ top: 10, right: 12, bottom: 4, left: 0 }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="var(--v2-border)" vertical={false} />
          <XAxis
            dataKey="round"
            stroke="var(--gp-text-muted)"
            tick={{ fill: 'var(--gp-text-muted)', fontSize: 11 }}
            tickLine={false}
            axisLine={{ stroke: 'var(--v2-border)' }}
            tickFormatter={(val) => `R${val}`}
          />
          <YAxis
            width={44}
            domain={[0, yMax]}
            ticks={yTicks}
            stroke="var(--gp-text-muted)"
            tick={{ fill: 'var(--gp-text-muted)', fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(val) => fmtNum(Number(val))}
          />
          {visible.map((item) => {
            const idStr = String(item.playerId);
            const color = colorOf(item.playerId);
            return (
              <Area
                key={idStr}
                type="monotone"
                dataKey={idStr}
                name={playerName(item.playerId)}
                stroke={color}
                strokeWidth={2.2}
                fill={color}
                fillOpacity={0.07}
                dot={false}
                activeDot={false}
                connectNulls
                isAnimationActive={false}
              />
            );
          })}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
});

export const MetricTrendCard = memo(function MetricTrendCard({
  metric,
  cumulative,
  damageSource,
  onDamageSourceChange,
  roundIndexMap,
  playerPointMaps,
  rounds,
  visible,
  players,
  colorOf,
  playerName,
}: {
  metric: MetricConfig;
  cumulative: boolean;
  damageSource: DamageSourceFilter;
  onDamageSourceChange: (next: DamageSourceFilter) => void;
  roundIndexMap: Map<number, number>;
  playerPointMaps: MetricPlayerIndex[];
  rounds: number[];
  visible: ReplayPerformancePlayer[];
  players: ReplayPlayer[];
  colorOf: (id: string | number) => string;
  playerName: (id: string | number) => string;
}) {
  const { ts } = useI18n();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const rectRef = useRef<{ left: number; width: number } | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingRoundRef = useRef<number | null | undefined>(undefined);
  const setHover = usePerfHoverStore((s) => s.setHover);
  const isSnapshot = Boolean(metric.snapshotOnly);
  const field = (isSnapshot || cumulative ? metric.total : metric.delta) as PointNumericKey;
  const modeText = metric.snapshotLabel
    ? ts(metric.snapshotLabel)
    : isSnapshot
      ? ts('回合末快照')
      : cumulative
        ? ts('累计')
        : ts('单回合增量');

  const getValue = useCallback(
    (pt: ReplayPerformancePoint | undefined): number => {
      if (!pt) return 0;
      if (metric.key === 'damageTaken' && damageSource !== 'all') {
        const src = cumulative ? pt.damageTakenSources : pt.damageTakenDeltaSources;
        return readDamageSource(src, damageSource);
      }
      return Number(pt[field]) || 0;
    },
    [cumulative, damageSource, field, metric.key],
  );

  const { chartData, rowsByRound, fallbackEntries, yMax, yTicks } = useMemo(() => {
    const rows: Array<Record<string, number>> = [];
    const roundMap = new Map<number, SyncRoundPlayerEntry[]>();

    let maxVal = 0;
    for (const r of rounds) {
      const chartRow: Record<string, number> = { round: r };
      const syncEntries: SyncRoundPlayerEntry[] = [];
      for (const p of playerPointMaps) {
        const pt = p.ptsByRound.get(r);
        const val = pt ? getValue(pt) : null;
        if (val != null) {
          chartRow[p.id] = val;
          if (val > maxVal) maxVal = val;
        }
        syncEntries.push({
          id: p.id,
          name: p.name,
          color: p.color,
          val,
          pt,
        });
      }
      syncEntries.sort((a, b) => (b.val ?? -Infinity) - (a.val ?? -Infinity));
      rows.push(chartRow);
      roundMap.set(r, syncEntries);
    }

    const scale = calcNiceYScale(maxVal);
    return {
      chartData: rows,
      rowsByRound: roundMap,
      fallbackEntries: playerPointMaps.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        val: null,
        pt: undefined,
      })),
      yMax: scale.yMax,
      yTicks: scale.yTicks,
    };
  }, [getValue, playerPointMaps, rounds]);

  const leaderSummary = useMemo(() => {
    if (!visible.length) return null;
    let bestId: string | number | null = null;
    let bestValue = -Infinity;
    for (const item of visible) {
      const pts = item.points ?? [];
      if (!pts.length) continue;
      let value = -Infinity;
      if (metric.key !== 'attack' && (isSnapshot || cumulative)) {
        value = getValue(pts[pts.length - 1]);
      } else {
        for (const pt of pts) value = Math.max(value, getValue(pt));
      }
      if (value > bestValue) {
        bestValue = value;
        bestId = item.playerId;
      }
    }
    if (bestId == null || !Number.isFinite(bestValue)) return null;
    const heroName = players.find((p) => String(p.id) === String(bestId))?.heroName;
    return {
      playerId: bestId,
      name: playerName(bestId),
      heroName,
      value: bestValue,
      color: colorOf(bestId),
    };
  }, [colorOf, cumulative, getValue, isSnapshot, metric.key, playerName, players, visible]);

  const renderTooltipRowDetail = useCallback(
    (pt: ReplayPerformancePoint | undefined): ReactNode => {
      if (!pt) return null;
      if (metric.key === 'attack') {
        const bonusItems = pt.attackBonusItems ?? [];
        const base = pt.baseAttack ?? pt.attack ?? 0;
        if (!bonusItems.length) {
          return <em className={styles.performanceTipSub}>（{ts('面板')} {fmtNum(base)}）</em>;
        }
        return (
          <em className={styles.performanceTipSub}>
            （{ts('面板')} {fmtNum(base)}
            {bonusItems.map((b) => ` + ${b.name ?? ts('筹码')} ${fmtNum(b.value ?? 0)}`).join('')}）
          </em>
        );
      }
      if (metric.key === 'effectiveDamage') {
        const raw = Number(cumulative ? pt.damage : pt.damageDelta) || 0;
        const eff = getValue(pt);
        if (raw > 0) {
          const pct = Math.min(100, Math.round((eff / raw) * 100));
          return (
            <em className={styles.performanceTipSub}>
              （{ts('总伤害')} {fmtNum(raw)} · {pct}%）
            </em>
          );
        }
        return null;
      }
      if (metric.key === 'damageTaken') {
        const src = cumulative ? pt.damageTakenSources : pt.damageTakenDeltaSources;
        if (!src) return null;
        const parts = [
          src.battle ? `${ts('战斗')}${src.battle}` : '',
          src.skill ? `${ts('技能')}${src.skill}` : '',
          src.card ? `${ts('卡牌')}${src.card}` : '',
          src.landEvent ? `${ts('地块/事件')}${src.landEvent}` : '',
          src.other ? `${ts('其他')}${src.other}` : '',
        ].filter(Boolean);
        return parts.length ? <em className={styles.performanceTipSub}>（{parts.join(' · ')}）</em> : null;
      }
      return null;
    },
    [cumulative, getValue, metric.key, ts],
  );

  useEffect(() => {
    const invalidate = () => {
      rectRef.current = null;
    };
    window.addEventListener('resize', invalidate);
    return () => {
      window.removeEventListener('resize', invalidate);
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const scheduleHover = useCallback(
    (nextRound: number | null) => {
      if (pendingRoundRef.current === nextRound && rafRef.current != null) return;
      pendingRoundRef.current = nextRound;
      if (rafRef.current != null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const targetRound = pendingRoundRef.current;
        pendingRoundRef.current = undefined;
        if (targetRound === undefined) return;
        setHover(targetRound, targetRound == null ? null : metric.key);
      });
    },
    [metric.key, setHover],
  );

  const handleMouseEnter = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    rectRef.current = { left: rect.left, width: rect.width };
  }, []);

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!rounds.length || !Number.isFinite(e.clientX)) return;
      let box = rectRef.current;
      if (!box) {
        const el = wrapRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        box = { left: rect.left, width: rect.width };
        rectRef.current = box;
      }
      const plotWidth = Math.max(1, box.width - 56);
      const ratio = Math.min(1, Math.max(0, (e.clientX - box.left - 44) / plotWidth));
      const idx = rounds.length > 1 ? Math.round(ratio * (rounds.length - 1)) : 0;
      const round = rounds[idx];
      if (round != null) {
        const cur = usePerfHoverStore.getState();
        if (cur.round === round && cur.sourceKey === metric.key && pendingRoundRef.current === undefined) {
          return;
        }
        scheduleHover(round);
      }
    },
    [metric.key, rounds, scheduleHover],
  );

  const handleMouseLeave = useCallback(() => {
    rectRef.current = null;
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    pendingRoundRef.current = undefined;
    const cur = usePerfHoverStore.getState();
    if (cur.sourceKey === metric.key || cur.round != null) {
      setHover(null, null);
    }
  }, [metric.key, setHover]);

  return (
    <article className={`${styles.performanceChartCard} ${styles.performanceMetricCard}`}>
      <header className={styles.performanceCardHead}>
        <div className={sharedStyles.performanceCardTitle}>
          <h4>{ts(metric.label)}</h4>
          <span className={styles.performanceTag}>{ts(metric.tag)}</span>
          <span className={styles.performanceModePill}>{modeText}</span>
        </div>
        {leaderSummary ? (
          <div
            className={styles.performanceLeaderPill}
            title={
              leaderSummary.heroName
                ? `${leaderSummary.name}（${leaderSummary.heroName}）`
                : leaderSummary.name
            }
          >
            <i style={{ background: leaderSummary.color }} aria-hidden="true" />
            <span>
              {metric.key === 'attack' || (!isSnapshot && !cumulative)
                ? ts('峰值')
                : ts('最高')}{' '}
              {fmtNum(leaderSummary.value)}
            </span>
          </div>
        ) : null}
      </header>

      {metric.key === 'damageTaken' ? (
        <div className={styles.performanceSourceFilters} role="group" aria-label={ts('承伤来源筛选')}>
          {DAMAGE_SOURCE_OPTIONS.map((opt) => {
            const active = damageSource === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                className={`${styles.performanceSourcePill}${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => onDamageSourceChange(opt.key)}
              >
                {opt.color ? <i style={{ background: opt.color }} aria-hidden="true" /> : null}
                <span>{ts(opt.label)}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      <SyncValueStrip
        metricKey={metric.key}
        rounds={rounds}
        rowsByRound={rowsByRound}
        fallbackEntries={fallbackEntries}
      />

      <div
        ref={wrapRef}
        className={`${styles.performanceChart} ${styles.performanceChartSyncedWrap}`}
        role="img"
        aria-label={`${ts(metric.label)} · ${modeText}`}
        onMouseEnter={handleMouseEnter}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
      >
        <PureMetricAreaChart
          chartData={chartData}
          visible={visible}
          colorOf={colorOf}
          playerName={playerName}
          yMax={yMax}
          yTicks={yTicks}
        />
        <SyncPlotOverlay
          metric={metric}
          modeText={modeText}
          rounds={rounds}
          roundIndexMap={roundIndexMap}
          rowsByRound={rowsByRound}
          yMax={yMax}
          renderTooltipRowDetail={renderTooltipRowDetail}
        />
      </div>
    </article>
  );
});
