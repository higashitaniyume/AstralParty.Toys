import { create } from 'zustand';
import type {
  ReplayDamageSources,
  ReplayDiceRoll,
  ReplayPerformancePoint,
} from '../replaysStore';

export const COLOR_LIST = [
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

export const DICE_KIND_COLORS = {
  move: '#38bdf8',
  battle_attack: '#f43f7e',
  battle_defense: '#f5b942',
  event: '#a855f7',
} as const;

export const DAMAGE_SOURCE_COLORS = {
  battle: '#f43f7e',
  skill: '#a855f7',
  card: '#38bdf8',
  landEvent: '#f5b942',
  other: '#94a3b8',
} as const;

export type DamageSourceFilter = 'all' | 'battle' | 'skill' | 'card' | 'landEvent' | 'other';

export const DAMAGE_SOURCE_OPTIONS: ReadonlyArray<{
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

export type PointNumericKey = keyof Pick<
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

export interface MetricConfig {
  key: string;
  label: string;
  tag: string;
  total: PointNumericKey;
  delta: PointNumericKey;
  snapshotOnly?: boolean;
  snapshotLabel?: string;
}

export const METRICS: readonly MetricConfig[] = [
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

export interface MetricPlayerIndex {
  id: string;
  name: string;
  color: string;
  ptsByRound: Map<number, ReplayPerformancePoint>;
}

export interface SyncRoundPlayerEntry {
  id: string;
  name: string;
  color: string;
  val: number | null;
  pt: ReplayPerformancePoint | undefined;
}

interface PerfHoverState {
  round: number | null;
  sourceKey: string | null;
  setHover: (round: number | null, sourceKey: string | null) => void;
}

/**
 * Isolated micro-store so synchronized crosshair hover updates only the lightweight
 * overlay strip without triggering re-renders across all 11 Recharts SVG charts.
 */
export const usePerfHoverStore = create<PerfHoverState>((set, get) => ({
  round: null,
  sourceKey: null,
  setHover: (round, sourceKey) => {
    const cur = get();
    if (cur.round === round && cur.sourceKey === sourceKey) return;
    set({ round, sourceKey });
  },
}));

export type DiceScope = 'all' | 'move' | 'battle';

export interface DiceHistogramRow {
  face: number;
  label: string;
  total: number;
  move: number;
  battleAttack: number;
  battleDefense: number;
  event: number;
}

export interface DiceSummaryStats {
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

export interface DamageTakenOverviewRow {
  playerId: string;
  name: string;
  heroName: string;
  battle: number;
  skill: number;
  card: number;
  landEvent: number;
  other: number;
  total: number;
}

export interface DiceOverviewRow {
  playerId: string;
  name: string;
  heroName: string;
  allAvg: number;
  moveAvg: number;
  battleAvg: number;
  allCount: number;
  moveCount: number;
  battleCount: number;
}

export function readDamageSource(sources: ReplayDamageSources | undefined, key: DamageSourceFilter): number {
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

export function normalizeDiceKind(roll: ReplayDiceRoll): 'move' | 'battle_attack' | 'battle_defense' | 'event' {
  const k = roll.kind ?? 'move';
  if (k === 'battle_attack' || k === 'battle_defense' || k === 'event') return k;
  return 'move';
}

export function buildDiceStats(dice: ReplayDiceRoll[], scope: DiceScope): DiceSummaryStats {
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

export function calcNiceYScale(rawMax: number): { yMax: number; yTicks: number[] } {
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
