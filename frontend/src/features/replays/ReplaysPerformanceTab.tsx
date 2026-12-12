import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { create } from 'zustand';
import { useI18n } from '@/i18n/context';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { fmtNum } from './replayHelpers';
import type {
  ReplayDamageSources,
  ReplayDiceRoll,
  ReplayPerformancePlayer,
  ReplayPerformancePoint,
  ReplayPlayer,
  ReplayReportPayload,
} from './replaysStore';

const COLOR_LIST = [
  '#ef4444', // 1号位 红
  '#4ade80', // 2号位 绿
  '#38bdf8', // 3号位 蓝
  '#f5b942', // 4号位 黄
  '#a855f7',
  '#fb923c',
  '#2dd4bf',
  '#f472b6',
  '#fbbf24',
  '#a3e635',
];

const DICE_KIND_COLORS = {
  move: '#38bdf8',
  battle_attack: '#f43f7e',
  battle_defense: '#f5b942',
  event: '#a855f7',
} as const;

const DAMAGE_SOURCE_COLORS = {
  battle: '#f43f7e',
  skill: '#a855f7',
  card: '#38bdf8',
  landEvent: '#f5b942',
  other: '#94a3b8',
} as const;

type DamageSourceFilter = 'all' | 'battle' | 'skill' | 'card' | 'landEvent' | 'other';

const DAMAGE_SOURCE_OPTIONS: ReadonlyArray<{
  key: DamageSourceFilter;
  label: string;
  color?: string;
}> = [
  { key: 'all', label: '全部来源' },
  { key: 'battle', label: '战斗', color: DAMAGE_SOURCE_COLORS.battle },
  { key: 'skill', label: '技能', color: DAMAGE_SOURCE_COLORS.skill },
  { key: 'card', label: '卡牌', color: DAMAGE_SOURCE_COLORS.card },
  { key: 'landEvent', label: '地块/事件', color: DAMAGE_SOURCE_COLORS.landEvent },
  { key: 'other', label: 'Buff/其他', color: DAMAGE_SOURCE_COLORS.other },
];

type PointNumericKey = keyof Pick<
  ReplayPerformancePoint,
  | 'damage'
  | 'damageDelta'
  | 'effectiveDamage'
  | 'effectiveDamageDelta'
  | 'transfer'
  | 'transferDelta'
  | 'receivedTransfer'
  | 'receivedTransferDelta'
  | 'cards'
  | 'cardsDelta'
  | 'earnedGold'
  | 'earnedGoldDelta'
  | 'currentGold'
  | 'attack'
  | 'damageTaken'
  | 'damageTakenDelta'
  | 'kills'
  | 'killsDelta'
  | 'deaths'
  | 'deathsDelta'
>;

interface MetricConfig {
  key: string;
  label: string;
  tag: string;
  total: PointNumericKey;
  delta: PointNumericKey;
  snapshotOnly?: boolean;
  snapshotLabel?: string;
}

const METRICS: readonly MetricConfig[] = [
  { key: 'damage', label: '造成伤害', tag: '输出', total: 'damage', delta: 'damageDelta' },
  {
    key: 'effectiveDamage',
    label: '有效伤害',
    tag: '有效输出',
    total: 'effectiveDamage',
    delta: 'effectiveDamageDelta',
  },
  {
    key: 'attack',
    label: '攻击成长',
    tag: '攻击',
    total: 'attack',
    delta: 'attack',
    snapshotOnly: true,
    snapshotLabel: '回合开始含筹码',
  },
  {
    key: 'damageTaken',
    label: '受到伤害',
    tag: '承伤',
    total: 'damageTaken',
    delta: 'damageTakenDelta',
  },
  { key: 'transfer', label: '星币转账', tag: '转出', total: 'transfer', delta: 'transferDelta' },
  {
    key: 'receivedTransfer',
    label: '收到转账',
    tag: '受援',
    total: 'receivedTransfer',
    delta: 'receivedTransferDelta',
  },
  { key: 'cards', label: '手牌使用数', tag: '手牌', total: 'cards', delta: 'cardsDelta' },
  { key: 'earnedGold', label: '累计获得星币', tag: '经济', total: 'earnedGold', delta: 'earnedGoldDelta' },
  {
    key: 'currentGold',
    label: '当前持有星币',
    tag: '持币',
    total: 'currentGold',
    delta: 'currentGold',
    snapshotOnly: true,
  },
  { key: 'kills', label: '击破怪物数', tag: '击破', total: 'kills', delta: 'killsDelta' },
  { key: 'deaths', label: '倒地次数', tag: '生存', total: 'deaths', delta: 'deathsDelta' },
];

// 独立微状态：鼠标横向移动仅通知轻量同步条与 CSS 准星线，不触发 11 张 Recharts SVG 重绘
interface PerfHoverState {
  round: number | null;
  sourceKey: string | null;
  setHover: (round: number | null, sourceKey: string | null) => void;
}

const usePerfHoverStore = create<PerfHoverState>((set, get) => ({
  round: null,
  sourceKey: null,
  setHover: (round, sourceKey) => {
    const cur = get();
    if (cur.round === round && cur.sourceKey === sourceKey) return;
    set({ round, sourceKey });
  },
}));

type DiceScope = 'all' | 'move' | 'battle';

interface DiceHistogramRow {
  face: number;
  label: string;
  total: number;
  move: number;
  battleAttack: number;
  battleDefense: number;
  event: number;
}

interface DiceSummaryStats {
  rollCount: number;
  dieCount: number;
  avgText: string;
  avgValue: number;
  sixCount: number;
  oneCount: number;
  controlledCount: number;
  hasEventDice: boolean;
  rows: DiceHistogramRow[];
}

function readDamageSource(sources: ReplayDamageSources | undefined, key: DamageSourceFilter): number {
  if (!sources) return 0;
  if (key === 'all') {
    return (
      (sources.battle ?? 0) +
      (sources.skill ?? 0) +
      (sources.card ?? 0) +
      (sources.landEvent ?? 0) +
      (sources.other ?? 0)
    );
  }
  return Number(sources[key] ?? 0) || 0;
}

function normalizeDiceKind(roll: ReplayDiceRoll): 'move' | 'battle_attack' | 'battle_defense' | 'event' {
  const k = roll.kind ?? 'move';
  if (k === 'battle_attack' || k === 'battle_defense' || k === 'event') return k;
  return 'move';
}

function buildDiceStats(dice: ReplayDiceRoll[], scope: DiceScope): DiceSummaryStats {
  const bucketMap = new Map<
    number,
    { move: number; battleAttack: number; battleDefense: number; event: number }
  >();
  for (let face = 1; face <= 6; face += 1) {
    bucketMap.set(face, { move: 0, battleAttack: 0, battleDefense: 0, event: 0 });
  }

  let dieCount = 0;
  let sum = 0;
  let sixCount = 0;
  let oneCount = 0;
  let hasEventDice = false;
  let controlledCount = 0;
  let rollCount = 0;
  for (const roll of dice) {
    const kind = normalizeDiceKind(roll);
    if (scope === 'move' && kind !== 'move') continue;
    if (scope === 'battle' && kind !== 'battle_attack' && kind !== 'battle_defense') continue;
    rollCount++;
    if (roll.controlled) controlledCount++;
    for (const raw of roll.values ?? []) {
      const val = Number(raw);
      if (!Number.isFinite(val) || val <= 0) continue;
      dieCount += 1;
      sum += val;
      if (val === 6) sixCount += 1;
      if (val === 1) oneCount += 1;
      const entry = bucketMap.get(val) ?? { move: 0, battleAttack: 0, battleDefense: 0, event: 0 };
      if (kind === 'move') entry.move += 1;
      else if (kind === 'battle_attack') entry.battleAttack += 1;
      else if (kind === 'battle_defense') entry.battleDefense += 1;
      else {
        entry.event += 1;
        hasEventDice = true;
      }
      bucketMap.set(val, entry);
    }
  }

  const rows: DiceHistogramRow[] = [...bucketMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([face, counts]) => ({
      face,
      label: `${face} 点`,
      total: counts.move + counts.battleAttack + counts.battleDefense + counts.event,
      move: counts.move,
      battleAttack: counts.battleAttack,
      battleDefense: counts.battleDefense,
      event: counts.event,
    }));

  const avgValue = dieCount > 0 ? sum / dieCount : 0;
  return {
    rollCount,
    dieCount,
    avgText: dieCount > 0 ? avgValue.toFixed(2) : '—',
    avgValue,
    sixCount,
    oneCount,
    controlledCount,
    hasEventDice,
    rows,
  };
}

const NICE_STEPS = [1, 2, 2.5, 3, 4, 5, 6, 8, 10] as const;

function calcNiceYScale(rawMax: number): { yMax: number; yTicks: number[] } {
  const safeMax = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : 1;
  const roughStep = safeMax / 4;
  const power = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const fraction = roughStep / power;
  const niceFraction = NICE_STEPS.find((candidate) => candidate >= fraction) ?? 10;
  const step = Math.max(1, niceFraction * power);
  const yMax = step * 4;
  return {
    yMax,
    yTicks: [0, step, step * 2, step * 3, yMax],
  };
}

interface SyncRoundPlayerEntry {
  id: string;
  name: string;
  color: string;
  val: number | null;
  pt: ReplayPerformancePoint | undefined;
}

const SyncSectionSubtitle = memo(function SyncSectionSubtitle() {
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
    <div className="performance-plot-overlay" aria-hidden="true">
      <div
        className="performance-crosshair-rail"
        style={{ transform: `translate3d(${ratio * 100}%, 0, 0)` }}
      >
        {entries.map((entry) => {
          if (entry.val == null) return null;
          const yRatio = Math.min(1, Math.max(0, 1 - entry.val / yMax));
          return (
            <span
              key={entry.id}
              className="performance-crosshair-dot"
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
          className={`performance-tooltip performance-floating-tip${tipFlipLeft ? ' is-left' : ''}`}
          style={{ left: `${ratio * 100}%` }}
        >
          <strong>
            第 {hoveredRound} 回合 · {ts(metric.label)}（{modeText}）
          </strong>
          {entries.map((entry) => (
            <span
              key={entry.id}
              style={{ '--player-color': entry.color } as React.CSSProperties}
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
      className={`performance-sync-strip${hoveredRound != null ? ' is-live' : ''}`}
      aria-live="off"
    >
      <span className="performance-sync-round">
        {hoveredRound != null
          ? `R${hoveredRound}`
          : activeRound != null
            ? `${ts('末')} R${activeRound}`
            : '—'}
      </span>
      <div className="performance-sync-values">
        {entries.map((entry) => (
          <span key={entry.id} className="performance-sync-chip">
            <i style={{ background: entry.color }} aria-hidden="true" />
            <span className="performance-sync-name">{entry.name}</span>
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
    <div className="performance-chart-svg-layer">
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

interface MetricPlayerIndex {
  id: string;
  name: string;
  color: string;
  ptsByRound: Map<number, ReplayPerformancePoint>;
}

const MetricTrendCard = memo(function MetricTrendCard({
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
          return <em className="performance-tip-sub">（{ts('面板')} {fmtNum(base)}）</em>;
        }
        return (
          <em className="performance-tip-sub">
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
            <em className="performance-tip-sub">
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
        return parts.length ? <em className="performance-tip-sub">（{parts.join(' · ')}）</em> : null;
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
    <article className="performance-chart-card performance-metric-card">
      <header className="performance-card-head">
        <div className="performance-card-title">
          <h4>{ts(metric.label)}</h4>
          <span className="performance-tag">{ts(metric.tag)}</span>
          <span className="performance-mode-pill">{modeText}</span>
        </div>
        {leaderSummary ? (
          <div
            className="performance-leader-pill"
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
        <div className="performance-source-filters" role="group" aria-label={ts('承伤来源筛选')}>
          {DAMAGE_SOURCE_OPTIONS.map((opt) => {
            const active = damageSource === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                className={`performance-source-pill${active ? ' is-active' : ''}`}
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
        className="performance-chart performance-chart-synced-wrap"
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

const PlayerDiceHistogramCard = memo(function PlayerDiceHistogramCard({
  playerId,
  name,
  heroName,
  color,
  stats,
  scope,
  reduceMotion,
}: {
  playerId: string | number;
  name: string;
  heroName?: string;
  color: string;
  stats: DiceSummaryStats;
  scope: DiceScope;
  reduceMotion: boolean;
}) {
  const { ts } = useI18n();

  return (
    <article
      className="performance-dice-card"
      style={{ '--player-color': color } as React.CSSProperties}
    >
      <header className="performance-dice-head">
        <div>
          <h4>{name}</h4>
          {heroName ? <small className="performance-dice-hero">{heroName}</small> : null}
        </div>
        <div className="performance-dice-avg">
          <small>{ts('均点')}</small>
          <strong>{stats.avgText}</strong>
        </div>
      </header>

      <div className="performance-dice-pills">
        <span>
          {fmtNum(stats.dieCount)} {ts('颗骰子')}
        </span>
        {scope === 'move' && stats.controlledCount > 0 ? (
          <span className="pill-accent">
            {ts('遥控')} {fmtNum(stats.controlledCount)} {ts('次')}
          </span>
        ) : null}
        {stats.dieCount > 0 ? (
          <>
            <span>6 点 ×{fmtNum(stats.sixCount)}</span>
            <span>1 点 ×{fmtNum(stats.oneCount)}</span>
          </>
        ) : null}
      </div>

      {stats.dieCount > 0 ? (
        <div
          className="performance-dice-chart"
          role="img"
          aria-label={`${name} ${scope} 骰子点数分布`}
          style={{ width: '100%', height: 196 }}
        >
          <ResponsiveContainer
            width="100%"
            height={196}
            debounce={120}
            initialDimension={{ width: 340, height: 196 }}
          >
            <BarChart
              data={stats.rows}
              margin={{ top: 10, right: 8, bottom: 2, left: -12 }}
              barCategoryGap="22%"
            >
              <CartesianGrid strokeDasharray="3 3" stroke="var(--v2-border)" vertical={false} />
              <XAxis
                dataKey="label"
                stroke="var(--gp-text-muted)"
                tick={{ fill: 'var(--gp-text-muted)', fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: 'var(--v2-border)' }}
              />
              <YAxis
                allowDecimals={false}
                width={38}
                stroke="var(--gp-text-muted)"
                tick={{ fill: 'var(--gp-text-muted)', fontSize: 11 }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                isAnimationActive={false}
                cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0]?.payload as DiceHistogramRow | undefined;
                  if (!row) return null;
                  return (
                    <div className="performance-tooltip" style={{ marginTop: 0 }}>
                      <strong>
                        {name} · {row.label}（{ts('共')} {row.total} {ts('次')}）
                      </strong>
                      {scope === 'all' ? (
                        <>
                          <span style={{ '--player-color': DICE_KIND_COLORS.move } as React.CSSProperties}>
                            {ts('移动掷骰')}：{row.move} 次
                          </span>
                          <span
                            style={{ '--player-color': DICE_KIND_COLORS.battle_attack } as React.CSSProperties}
                          >
                            {ts('战斗攻击')}：{row.battleAttack} 次
                          </span>
                          <span
                            style={{ '--player-color': DICE_KIND_COLORS.battle_defense } as React.CSSProperties}
                          >
                            {ts('防御 / 闪避')}：{row.battleDefense} 次
                          </span>
                          {stats.hasEventDice ? (
                            <span style={{ '--player-color': DICE_KIND_COLORS.event } as React.CSSProperties}>
                              {ts('事件 / 炸弹 / 赌场')}：{row.event} 次
                            </span>
                          ) : null}
                        </>
                      ) : scope === 'battle' ? (
                        <>
                          <span
                            style={{ '--player-color': DICE_KIND_COLORS.battle_attack } as React.CSSProperties}
                          >
                            {ts('战斗攻击')}：{row.battleAttack} 次
                          </span>
                          <span
                            style={{ '--player-color': DICE_KIND_COLORS.battle_defense } as React.CSSProperties}
                          >
                            {ts('防御 / 闪避')}：{row.battleDefense} 次
                          </span>
                        </>
                      ) : (
                        <span style={{ '--player-color': color } as React.CSSProperties}>
                          {ts('移动掷骰')}：{row.move} 次
                        </span>
                      )}
                    </div>
                  );
                }}
              />
              {scope === 'all' ? (
                <>
                  <Bar
                    dataKey="move"
                    name={ts('移动掷骰')}
                    stackId={`dice-${playerId}`}
                    fill={DICE_KIND_COLORS.move}
                    radius={[0, 0, 0, 0]}
                    isAnimationActive={!reduceMotion}
                  />
                  <Bar
                    dataKey="battleAttack"
                    name={ts('战斗攻击')}
                    stackId={`dice-${playerId}`}
                    fill={DICE_KIND_COLORS.battle_attack}
                    radius={[0, 0, 0, 0]}
                    isAnimationActive={!reduceMotion}
                  />
                  <Bar
                    dataKey="battleDefense"
                    name={ts('防御 / 闪避')}
                    stackId={`dice-${playerId}`}
                    fill={DICE_KIND_COLORS.battle_defense}
                    radius={stats.hasEventDice ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                    isAnimationActive={!reduceMotion}
                  />
                  {stats.hasEventDice ? (
                    <Bar
                      dataKey="event"
                      name={ts('事件 / 炸弹 / 赌场')}
                      stackId={`dice-${playerId}`}
                      fill={DICE_KIND_COLORS.event}
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={!reduceMotion}
                    />
                  ) : null}
                </>
              ) : scope === 'battle' ? (
                <>
                  <Bar
                    dataKey="battleAttack"
                    name={ts('战斗攻击')}
                    stackId={`battle-${playerId}`}
                    fill={DICE_KIND_COLORS.battle_attack}
                    radius={[0, 0, 0, 0]}
                    isAnimationActive={!reduceMotion}
                  />
                  <Bar
                    dataKey="battleDefense"
                    name={ts('防御 / 闪避')}
                    stackId={`battle-${playerId}`}
                    fill={DICE_KIND_COLORS.battle_defense}
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={!reduceMotion}
                  />
                </>
              ) : (
                <Bar
                  dataKey="move"
                  name={ts('移动掷骰')}
                  radius={[5, 5, 0, 0]}
                  isAnimationActive={!reduceMotion}
                >
                  {stats.rows.map((entry) => (
                    <Cell
                      key={entry.face}
                      fill={color}
                      fillOpacity={entry.face === 6 ? 1 : entry.face === 1 ? 0.55 : 0.82}
                    />
                  ))}
                </Bar>
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="performance-note">{ts('本局未记录该类型的掷骰数据')}</p>
      )}
    </article>
  );
});

export function ReplaysPerformanceTab({ report }: { report: ReplayReportPayload }) {
  const { ts } = useI18n();
  const data = report.performance ?? [];
  const players = report.players ?? [];

  const [cumulative, setCumulative] = useState(true);
  const [hiddenPlayers, setHiddenPlayers] = useState<Set<string>>(() => new Set());
  const [damageSource, setDamageSource] = useState<DamageSourceFilter>('all');

  const colorOf = useCallback(
    (id: string | number): string => {
      const idx = Math.max(0, players.findIndex((p) => String(p.id) === String(id)));
      return COLOR_LIST[idx % COLOR_LIST.length] ?? '#ef4444';
    },
    [players],
  );
  const playerMeta = useCallback(
    (id: string | number) => players.find((p) => String(p.id) === String(id)),
    [players],
  );
  const playerName = useCallback(
    (id: string | number) => playerMeta(id)?.nickname || `玩家 ${id}`,
    [playerMeta],
  );

  // All metric cards share the same point lookup. Duplicate rounds still take the last point.
  const { rounds, roundIndexMap, indexedPlayers } = useMemo(() => {
    const unique = new Set<number>();
    const indexedPlayers = data.map((item) => {
      const ptsByRound = new Map<number, ReplayPerformancePoint>();
      for (const pt of item.points ?? []) {
        unique.add(pt.round);
        ptsByRound.set(pt.round, pt);
      }
      return {
        id: String(item.playerId),
        name: playerName(item.playerId),
        color: colorOf(item.playerId),
        ptsByRound,
      };
    });
    const rounds = [...unique].sort((a, b) => a - b);
    const roundIndexMap = new Map<number, number>();
    rounds.forEach((round, i) => roundIndexMap.set(round, i));
    return { rounds, roundIndexMap, indexedPlayers };
  }, [data, colorOf, playerName]);

  const playerPointMaps = useMemo(
    () => indexedPlayers.filter((item) => !hiddenPlayers.has(item.id)),
    [indexedPlayers, hiddenPlayers],
  );

  const visible = useMemo(
    () => data.filter((item) => !hiddenPlayers.has(String(item.playerId))),
    [data, hiddenPlayers],
  );

  const damageTakenOverviewData = useMemo(
    () =>
      visible.map((item) => {
        const meta = playerMeta(item.playerId);
        const lastPt = item.points?.[item.points.length - 1];
        const src = meta?.damageTakenSources ?? lastPt?.damageTakenSources;
        return {
          playerId: String(item.playerId),
          name: playerName(item.playerId),
          heroName: meta?.heroName ?? '',
          battle: src?.battle ?? 0,
          skill: src?.skill ?? 0,
          card: src?.card ?? 0,
          landEvent: src?.landEvent ?? 0,
          other: src?.other ?? 0,
          total: readDamageSource(src, 'all'),
        };
      }),
    [playerMeta, playerName, visible],
  );

  const hasDamageTakenSources = useMemo(
    () => damageTakenOverviewData.some((row) => row.total > 0),
    [damageTakenOverviewData],
  );

  const diceStats = useMemo(() => visible.map((item) => {
    const dice = item.dice ?? [];
    return {
      all: buildDiceStats(dice, 'all'),
      move: buildDiceStats(dice, 'move'),
      battle: buildDiceStats(dice, 'battle'),
    };
  }), [visible]);

  const diceOverviewData = useMemo(
    () =>
      visible.map((item, index) => {
        const { all: allStats, move: moveStats, battle: battleStats } = diceStats[index]!;
        return {
          playerId: String(item.playerId),
          name: playerName(item.playerId),
          heroName: playerMeta(item.playerId)?.heroName ?? '',
          allAvg: Number(allStats.avgValue.toFixed(2)),
          moveAvg: Number(moveStats.avgValue.toFixed(2)),
          battleAvg: Number(battleStats.avgValue.toFixed(2)),
          allCount: allStats.dieCount,
          moveCount: moveStats.dieCount,
          battleCount: battleStats.dieCount,
        };
      }),
    [diceStats, playerMeta, playerName, visible],
  );

  const totalDiceCount = useMemo(
    () =>
      data.reduce(
        (sum, item) =>
          sum + (item.dice ?? []).reduce((inner, roll) => inner + (roll.values?.length ?? 0), 0),
        0,
      ),
    [data],
  );

  const hasBattleDice = useMemo(
    () =>
      data.some((item) =>
        (item.dice ?? []).some(
          (roll) => roll.kind === 'battle_attack' || roll.kind === 'battle_defense',
        ),
      ),
    [data],
  );

  if (!data.length) {
    return (
      <div className="replay-view">
        <div className="data-table-card performance-empty" style={{ padding: 30 }}>
          <h3>{ts('对局表现分析')}</h3>
          <p>{ts('当前报告没有逐回合数据，请重新打开原始回放。')}</p>
        </div>
      </div>
    );
  }

  const totalTransfer = players.reduce((sum, p) => sum + (p.transferGold ?? 0), 0);
  const totalEffectiveDamage = players.reduce((sum, p) => sum + (p.effectiveDamage ?? 0), 0);
  const reduceMotion =
    typeof document !== 'undefined' && document.body.classList.contains('reduce-motion');

  return (
    <div className="replay-view">
      <section className="performance-panel">
        <header className="performance-hero">
          <div>
            <p className="performance-eyebrow">{ts('战局复盘')}</p>
            <h3>{ts('对局表现与骰运分析')}</h3>
            <p>
              {ts(
                '逐回合平铺展示输出与有效伤害、行动回合含筹码攻击力成长、多来源承伤、转账往来、手牌与经济走势；鼠标移到任意图表上，所有回合图将同步高亮对应回合的数值。',
              )}
            </p>
          </div>
          <div className="performance-hero-stats">
            <div className="performance-total">
              <small>{ts('有效伤害')}</small>
              <strong>{fmtNum(totalEffectiveDamage)}</strong>
              <span>{ts('点')}</span>
            </div>
            <div className="performance-total">
              <small>{ts('全队转账')}</small>
              <strong>{fmtNum(totalTransfer)}</strong>
              <span>{ts('星币')}</span>
            </div>
            <div className="performance-total">
              <small>{ts('全队掷骰')}</small>
              <strong>{fmtNum(totalDiceCount)}</strong>
              <span>{ts('颗')}</span>
            </div>
          </div>
        </header>

        <div className="performance-controls">
          <div className="performance-control-group">
            <span className="performance-control-label">{ts('指标口径')}</span>
            <SegmentedControl
              ariaLabel={ts('指标口径')}
              value={cumulative ? 'cumulative' : 'delta'}
              onChange={(next) => setCumulative(next === 'cumulative')}
              options={[
                { value: 'cumulative', label: ts('累计数值') },
                { value: 'delta', label: ts('单回合增量') },
              ]}
            />
          </div>

          <div className="performance-players">
            {data.map((item) => {
              const idStr = String(item.playerId);
              const meta = playerMeta(item.playerId);
              const checked = !hiddenPlayers.has(idStr);
              return (
                <label
                  key={idStr}
                  className={`performance-player-toggle${checked ? '' : ' is-off'}`}
                  style={{ '--player-color': colorOf(item.playerId) } as React.CSSProperties}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      setHiddenPlayers((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.delete(idStr);
                        else next.add(idStr);
                        return next;
                      });
                    }}
                  />
                  <span>
                    {playerName(item.playerId)}
                    {meta?.heroName ? ` · ${meta.heroName}` : ''}
                  </span>
                </label>
              );
            })}
            {hiddenPlayers.size > 0 ? (
              <button
                type="button"
                className="v2-btn line"
                style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                onClick={() => setHiddenPlayers(new Set())}
              >
                {ts('全部显示')}
              </button>
            ) : null}
          </div>
        </div>

        <div className="performance-section-head">
          <h4>{ts('逐回合核心指标走势')}</h4>
          <SyncSectionSubtitle />
        </div>

        <div className="performance-charts-grid">
          {METRICS.map((metric) => (
            <MetricTrendCard
              key={metric.key}
              metric={metric}
              cumulative={cumulative}
              damageSource={metric.key === 'damageTaken' ? damageSource : 'all'}
              playerPointMaps={playerPointMaps}
              roundIndexMap={roundIndexMap}
              onDamageSourceChange={setDamageSource}
              rounds={rounds}
              visible={visible}
              players={players}
              colorOf={colorOf}
              playerName={playerName}
            />
          ))}
        </div>

        <div className="performance-section-head">
          <h4>{ts('玩家承受伤害来源构成')}</h4>
          <p>
            {hasDamageTakenSources
              ? ts('按战斗、技能、卡牌、地块/事件与 Buff/其他拆分每位玩家整局承受的实际伤害。')
              : ts('本局回放未记录到逐帧扣血来源数据。')}
          </p>
        </div>
        {hasDamageTakenSources ? (
          <div className="performance-chart-card">
            <div
              className="performance-chart"
              role="img"
              aria-label={ts('玩家承受伤害来源构成')}
              style={{ width: '100%', height: 240 }}
            >
              <ResponsiveContainer
                width="100%"
                height={240}
                initialDimension={{ width: 640, height: 240 }}
              >
                <BarChart
                  data={damageTakenOverviewData}
                  margin={{ top: 12, right: 20, bottom: 4, left: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--v2-border)" vertical={false} />
                  <XAxis
                    dataKey="name"
                    stroke="var(--gp-text-muted)"
                    tick={{ fill: 'var(--gp-text-sub)', fontSize: 12 }}
                    tickLine={false}
                    axisLine={{ stroke: 'var(--v2-border)' }}
                  />
                  <YAxis
                    allowDecimals={false}
                    width={42}
                    stroke="var(--gp-text-muted)"
                    tick={{ fill: 'var(--gp-text-muted)', fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Legend
                    wrapperStyle={{ fontSize: 12, color: 'var(--gp-text-sub)' }}
                    iconType="circle"
                  />
                  <Tooltip
                    isAnimationActive={false}
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0]?.payload as
                        | (typeof damageTakenOverviewData)[number]
                        | undefined;
                      if (!row) return null;
                      return (
                        <div className="performance-tooltip" style={{ marginTop: 0 }}>
                          <strong>
                            {row.name}
                            {row.heroName ? ` · ${row.heroName}` : ''}（{ts('总承伤')}{' '}
                            {fmtNum(row.total)}）
                          </strong>
                          <span style={{ '--player-color': DAMAGE_SOURCE_COLORS.battle } as React.CSSProperties}>
                            {ts('战斗伤害')}：{fmtNum(row.battle)}
                          </span>
                          <span style={{ '--player-color': DAMAGE_SOURCE_COLORS.skill } as React.CSSProperties}>
                            {ts('技能伤害')}：{fmtNum(row.skill)}
                          </span>
                          <span style={{ '--player-color': DAMAGE_SOURCE_COLORS.card } as React.CSSProperties}>
                            {ts('卡牌伤害')}：{fmtNum(row.card)}
                          </span>
                          <span style={{ '--player-color': DAMAGE_SOURCE_COLORS.landEvent } as React.CSSProperties}>
                            {ts('地块 / 事件')}：{fmtNum(row.landEvent)}
                          </span>
                          <span style={{ '--player-color': DAMAGE_SOURCE_COLORS.other } as React.CSSProperties}>
                            {ts('Buff / 其他')}：{fmtNum(row.other)}
                          </span>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="battle"
                    name={ts('战斗伤害')}
                    stackId="taken-src"
                    fill={DAMAGE_SOURCE_COLORS.battle}
                    maxBarSize={42}
                    isAnimationActive={!reduceMotion}
                  />
                  <Bar
                    dataKey="skill"
                    name={ts('技能伤害')}
                    stackId="taken-src"
                    fill={DAMAGE_SOURCE_COLORS.skill}
                    maxBarSize={42}
                    isAnimationActive={!reduceMotion}
                  />
                  <Bar
                    dataKey="card"
                    name={ts('卡牌伤害')}
                    stackId="taken-src"
                    fill={DAMAGE_SOURCE_COLORS.card}
                    maxBarSize={42}
                    isAnimationActive={!reduceMotion}
                  />
                  <Bar
                    dataKey="landEvent"
                    name={ts('地块 / 事件')}
                    stackId="taken-src"
                    fill={DAMAGE_SOURCE_COLORS.landEvent}
                    maxBarSize={42}
                    isAnimationActive={!reduceMotion}
                  />
                  <Bar
                    dataKey="other"
                    name={ts('Buff / 其他')}
                    stackId="taken-src"
                    fill={DAMAGE_SOURCE_COLORS.other}
                    radius={[5, 5, 0, 0]}
                    maxBarSize={42}
                    isAnimationActive={!reduceMotion}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : null}

        <div className="performance-section-head">
          <h4>{ts('参战角色结算数据对照')}</h4>
          <p>{ts('结算快照中的总伤害、有效伤害、承伤、恢复、转出/收到转账、击破数与行动统计。')}</p>
        </div>
        <div
          className="table-scroll-wrap performance-table-wrap"
          tabIndex={0}
          role="region"
          aria-label={ts('参战角色结算数据对照')}
        >
          <table className="light-table">
            <thead>
              <tr>
                <th scope="col">{ts('玩家 / 角色')}</th>
                <th scope="col">{ts('造成伤害')}</th>
                <th scope="col">{ts('有效伤害')}</th>
                <th scope="col">{ts('承受伤害')}</th>
                <th scope="col">{ts('恢复生命')}</th>
                <th scope="col">{ts('转出星币')}</th>
                <th scope="col">{ts('收到转账')}</th>
                <th scope="col">{ts('击破怪物')}</th>
                <th scope="col">{ts('累计步数')}</th>
                <th scope="col">{ts('手牌 / 技能')}</th>
              </tr>
            </thead>
            <tbody>
              {players.map((p) => (
                <tr key={p.id}>
                  <td>
                    <span className="performance-table-player">
                      <i style={{ background: colorOf(p.id) }} aria-hidden="true" />
                      <strong>{p.nickname}</strong>
                      {p.heroName ? <small>{p.heroName}</small> : null}
                    </span>
                  </td>
                  <td>{fmtNum(p.damage)}</td>
                  <td style={{ color: '#38bdf8', fontWeight: 700 }}>{fmtNum(p.effectiveDamage ?? 0)}</td>
                  <td>{fmtNum(p.injured)}</td>
                  <td>{fmtNum(p.healing)}</td>
                  <td style={{ color: 'var(--gp-gold)', fontWeight: 800 }}>
                    {fmtNum(p.transferGold ?? 0)}
                  </td>
                  <td style={{ color: '#4ade80', fontWeight: 800 }}>
                    {fmtNum(p.receivedTransferGold ?? 0)}
                  </td>
                  <td>{fmtNum(p.kills)}</td>
                  <td>{fmtNum(p.movePoints)}</td>
                  <td>
                    {fmtNum(p.usedCards)} / {fmtNum(p.usedSkills)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="performance-section-head">
          <h4>{ts('全队骰运均点对比')}</h4>
          <p>
            {ts('汇总移动掷骰、战斗攻防掷骰与事件掷骰；虚线为标准六面骰理论均值 3.50 点。')}
          </p>
        </div>
        <div className="performance-chart-card">
          <div
            className="performance-chart"
            role="img"
            aria-label={ts('全队骰运均点对比')}
            style={{ width: '100%', height: 240 }}
          >
            <ResponsiveContainer
              width="100%"
              height={240}
              initialDimension={{ width: 640, height: 240 }}
            >
              <BarChart
                data={diceOverviewData}
                margin={{ top: 12, right: 20, bottom: 4, left: 0 }}
                barGap={6}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--v2-border)" vertical={false} />
                <XAxis
                  dataKey="name"
                  stroke="var(--gp-text-muted)"
                  tick={{ fill: 'var(--gp-text-sub)', fontSize: 12 }}
                  tickLine={false}
                  axisLine={{ stroke: 'var(--v2-border)' }}
                />
                <YAxis
                  domain={[0, 6]}
                  ticks={[1, 2, 3, 4, 5, 6]}
                  width={36}
                  stroke="var(--gp-text-muted)"
                  tick={{ fill: 'var(--gp-text-muted)', fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <ReferenceLine
                  y={3.5}
                  stroke="var(--gp-gold)"
                  strokeDasharray="4 4"
                  strokeOpacity={0.7}
                />
                <Legend
                  wrapperStyle={{ fontSize: 12, color: 'var(--gp-text-sub)' }}
                  iconType="circle"
                />
                <Tooltip
                  isAnimationActive={false}
                  cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0]?.payload as (typeof diceOverviewData)[number] | undefined;
                    if (!row) return null;
                    return (
                      <div className="performance-tooltip" style={{ marginTop: 0 }}>
                        <strong>
                          {row.name}
                          {row.heroName ? ` · ${row.heroName}` : ''}
                        </strong>
                        <span style={{ '--player-color': '#f5b942' } as React.CSSProperties}>
                          {ts('全部掷骰')}：{row.allCount ? `${row.allAvg.toFixed(2)} 点（${row.allCount} 颗）` : ts('无记录')}
                        </span>
                        <span style={{ '--player-color': '#38bdf8' } as React.CSSProperties}>
                          {ts('移动掷骰')}：{row.moveCount ? `${row.moveAvg.toFixed(2)} 点（${row.moveCount} 颗）` : ts('无记录')}
                        </span>
                        <span style={{ '--player-color': '#f43f7e' } as React.CSSProperties}>
                          {ts('战斗掷骰')}：{row.battleCount ? `${row.battleAvg.toFixed(2)} 点（${row.battleCount} 颗）` : ts('无记录')}
                        </span>
                      </div>
                    );
                  }}
                />
                <Bar
                  dataKey="allAvg"
                  name={ts('全部均点')}
                  fill="#f5b942"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={28}
                  isAnimationActive={!reduceMotion}
                />
                <Bar
                  dataKey="moveAvg"
                  name={ts('移动均点')}
                  fill="#38bdf8"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={28}
                  isAnimationActive={!reduceMotion}
                />
                <Bar
                  dataKey="battleAvg"
                  name={ts('战斗均点')}
                  fill="#f43f7e"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={28}
                  isAnimationActive={!reduceMotion}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="performance-section-head">
          <h4>{ts('全类型掷骰点数分布（按玩家平铺）')}</h4>
          <p>
            {ts('堆叠展示每位玩家全部掷出的骰子点数，直观查看移动、战斗攻击、防御/闪避与事件骰构成。')}
          </p>
          <div className="performance-dice-legend">
            <span style={{ '--legend-color': DICE_KIND_COLORS.move } as React.CSSProperties}>
              {ts('移动掷骰')}
            </span>
            <span style={{ '--legend-color': DICE_KIND_COLORS.battle_attack } as React.CSSProperties}>
              {ts('战斗攻击')}
            </span>
            <span style={{ '--legend-color': DICE_KIND_COLORS.battle_defense } as React.CSSProperties}>
              {ts('防御 / 闪避')}
            </span>
            <span style={{ '--legend-color': DICE_KIND_COLORS.event } as React.CSSProperties}>
              {ts('事件 / 炸弹 / 赌场')}
            </span>
          </div>
        </div>
        <div className="performance-dice-grid">
          {visible.map((item, index) => (
            <PlayerDiceHistogramCard
              key={`all-${item.playerId}`}
              playerId={item.playerId}
              name={playerName(item.playerId)}
              heroName={playerMeta(item.playerId)?.heroName}
              color={colorOf(item.playerId)}
              stats={diceStats[index]!.all}
              scope="all"
              reduceMotion={reduceMotion}
            />
          ))}
        </div>

        <div className="performance-section-head">
          <h4>{ts('移动掷骰点数分布（按玩家平铺）')}</h4>
          <p>{ts('统计回放中实际收到的移动掷骰点数；多骰逐颗计数，使用遥控骰子卡会单独标注次数。')}</p>
        </div>
        <div className="performance-dice-grid">
          {visible.map((item, index) => (
            <PlayerDiceHistogramCard
              key={`move-${item.playerId}`}
              playerId={item.playerId}
              name={playerName(item.playerId)}
              heroName={playerMeta(item.playerId)?.heroName}
              color={colorOf(item.playerId)}
              stats={diceStats[index]!.move}
              scope="move"
              reduceMotion={reduceMotion}
            />
          ))}
        </div>

        <div className="performance-section-head">
          <h4>{ts('战斗掷骰点数分布（按玩家平铺）')}</h4>
          <p>
            {hasBattleDice
              ? ts('统计战斗阶段中的进攻掷骰与防御 / 闪避掷骰点数分布。')
              : ts('本局回放未记录到玩家的战斗掷骰数据（旧版或纯非战斗对局）。')}
          </p>
        </div>
        <div className="performance-dice-grid">
          {visible.map((item, index) => (
            <PlayerDiceHistogramCard
              key={`battle-${item.playerId}`}
              playerId={item.playerId}
              name={playerName(item.playerId)}
              heroName={playerMeta(item.playerId)?.heroName}
              color={colorOf(item.playerId)}
              stats={diceStats[index]!.battle}
              scope="battle"
              reduceMotion={reduceMotion}
            />
          ))}
        </div>

        <details className="performance-rounds">
          <summary>{ts('逐回合原始明细表')}</summary>
          <div
            className="table-scroll-wrap"
            tabIndex={0}
            role="region"
            aria-label={ts('逐回合原始明细表')}
          >
            <table className="light-table" style={{ minWidth: 1120 }}>
              <thead>
                <tr>
                  <th scope="col">{ts('玩家')}</th>
                  <th scope="col">{ts('回合')}</th>
                  <th scope="col">{ts('新增伤害')}</th>
                  <th scope="col">{ts('累计伤害')}</th>
                  <th scope="col">{ts('新增有效伤害')}</th>
                  <th scope="col">{ts('累计有效伤害')}</th>
                  <th scope="col">{ts('攻击力(含筹码)')}</th>
                  <th scope="col">{ts('新增承伤')}</th>
                  <th scope="col">{ts('累计承伤')}</th>
                  <th scope="col">{ts('新增转出')}</th>
                  <th scope="col">{ts('累计转出')}</th>
                  <th scope="col">{ts('新增收到转账')}</th>
                  <th scope="col">{ts('累计收到转账')}</th>
                  <th scope="col">{ts('当前星币')}</th>
                  <th scope="col">{ts('新增击破')}</th>
                  <th scope="col">{ts('累计倒地')}</th>
                </tr>
              </thead>
              <tbody>
                {data.flatMap((item) =>
                  (item.points ?? []).map((pt) => (
                    <tr key={`${item.playerId}-${pt.round}`}>
                      <td>{playerName(item.playerId)}</td>
                      <td>{pt.round}</td>
                      <td>{fmtNum(pt.damageDelta)}</td>
                      <td>{fmtNum(pt.damage)}</td>
                      <td>{fmtNum(pt.effectiveDamageDelta ?? 0)}</td>
                      <td>{fmtNum(pt.effectiveDamage ?? 0)}</td>
                      <td>
                        {fmtNum(pt.attack ?? 0)}
                        {(pt.relicAttackBonus ?? 0) > 0
                          ? ` (${fmtNum(pt.baseAttack ?? 0)}+${fmtNum(pt.relicAttackBonus ?? 0)})`
                          : ''}
                      </td>
                      <td>{fmtNum(pt.damageTakenDelta ?? 0)}</td>
                      <td>{fmtNum(pt.damageTaken ?? 0)}</td>
                      <td>{fmtNum(pt.transferDelta)}</td>
                      <td>{fmtNum(pt.transfer)}</td>
                      <td>{fmtNum(pt.receivedTransferDelta ?? 0)}</td>
                      <td>{fmtNum(pt.receivedTransfer ?? 0)}</td>
                      <td>{fmtNum(pt.currentGold)}</td>
                      <td>{fmtNum(pt.killsDelta)}</td>
                      <td>{fmtNum(pt.deaths)}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        </details>
      </section>
    </div>
  );
}
