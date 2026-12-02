import { useId, useMemo, useState } from 'react';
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
import { useI18n } from '@/i18n/context';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { fmtNum } from './replayHelpers';
import type {
  ReplayDiceRoll,
  ReplayPerformancePlayer,
  ReplayPerformancePoint,
  ReplayPlayer,
  ReplayReportPayload,
} from './replaysStore';

const COLOR_LIST = [
  '#38bdf8',
  '#f43f7e',
  '#f5b942',
  '#4ade80',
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

type PointNumericKey = keyof Omit<ReplayPerformancePoint, 'round'>;

interface MetricConfig {
  key: string;
  label: string;
  tag: string;
  total: PointNumericKey;
  delta: PointNumericKey;
  snapshotOnly?: boolean;
}

const METRICS: readonly MetricConfig[] = [
  { key: 'damage', label: '造成伤害', tag: '输出', total: 'damage', delta: 'damageDelta' },
  { key: 'transfer', label: '星币转账', tag: '支援', total: 'transfer', delta: 'transferDelta' },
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

function normalizeDiceKind(roll: ReplayDiceRoll): 'move' | 'battle_attack' | 'battle_defense' | 'event' {
  const k = roll.kind ?? 'move';
  if (k === 'battle_attack' || k === 'battle_defense' || k === 'event') return k;
  return 'move';
}

function buildDiceStats(dice: ReplayDiceRoll[], scope: DiceScope): DiceSummaryStats {
  const scopedRolls = dice.filter((roll) => {
    const kind = normalizeDiceKind(roll);
    if (scope === 'move') return kind === 'move';
    if (scope === 'battle') return kind === 'battle_attack' || kind === 'battle_defense';
    return true;
  });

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
  const controlledCount = scopedRolls.filter((r) => Boolean(r.controlled)).length;

  for (const roll of scopedRolls) {
    const kind = normalizeDiceKind(roll);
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
    rollCount: scopedRolls.length,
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

function MetricTrendCard({
  metric,
  cumulative,
  rounds,
  visible,
  players,
  colorOf,
  playerName,
  reduceMotion,
}: {
  metric: MetricConfig;
  cumulative: boolean;
  rounds: number[];
  visible: ReplayPerformancePlayer[];
  players: ReplayPlayer[];
  colorOf: (id: string | number) => string;
  playerName: (id: string | number) => string;
  reduceMotion: boolean;
}) {
  const { ts } = useI18n();
  const gradPrefix = useId().replace(/:/g, '');
  const isSnapshot = Boolean(metric.snapshotOnly);
  const field = (isSnapshot || cumulative ? metric.total : metric.delta) as PointNumericKey;
  const modeText = isSnapshot ? ts('回合末快照') : cumulative ? ts('累计') : ts('单回合增量');

  const chartData = useMemo(
    () =>
      rounds.map((r) => {
        const row: Record<string, number> = { round: r };
        for (const item of visible) {
          const pt = (item.points ?? []).find((p) => p.round === r);
          if (pt) row[String(item.playerId)] = Number(pt[field]) || 0;
        }
        return row;
      }),
    [field, rounds, visible],
  );

  const leaderSummary = useMemo(() => {
    if (!visible.length) return null;
    let bestId: string | number | null = null;
    let bestValue = -Infinity;
    for (const item of visible) {
      const pts = item.points ?? [];
      if (!pts.length) continue;
      const value =
        isSnapshot || cumulative
          ? Number(pts[pts.length - 1]?.[field]) || 0
          : Math.max(...pts.map((p) => Number(p[field]) || 0));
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
  }, [colorOf, cumulative, field, isSnapshot, playerName, players, visible]);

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
              {isSnapshot || cumulative ? ts('最高') : ts('单回合峰值')} {fmtNum(leaderSummary.value)}
            </span>
          </div>
        ) : null}
      </header>

      <div
        className="performance-chart"
        role="img"
        aria-label={`${ts(metric.label)} · ${modeText}`}
        style={{ width: '100%', height: 224 }}
      >
        <ResponsiveContainer
          width="100%"
          height={224}
          initialDimension={{ width: 380, height: 224 }}
        >
          <AreaChart data={chartData} margin={{ top: 10, right: 12, bottom: 4, left: 0 }}>
            <defs>
              {visible.map((item) => {
                const idStr = String(item.playerId);
                const color = colorOf(item.playerId);
                return (
                  <linearGradient
                    key={idStr}
                    id={`${gradPrefix}-${metric.key}-${idStr}`}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="5%" stopColor={color} stopOpacity={0.24} />
                    <stop offset="95%" stopColor={color} stopOpacity={0.01} />
                  </linearGradient>
                );
              })}
            </defs>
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
              stroke="var(--gp-text-muted)"
              tick={{ fill: 'var(--gp-text-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(val) => fmtNum(Number(val))}
            />
            <Tooltip
              content={({ active, label }) => {
                if (!active || label == null) return null;
                const r = Number(label);
                const entries = visible
                  .map((item) => {
                    const pt = (item.points ?? []).find((v) => v.round === r);
                    return {
                      id: String(item.playerId),
                      name: playerName(item.playerId),
                      color: colorOf(item.playerId),
                      val: pt ? Number(pt[field]) || 0 : null,
                    };
                  })
                  .sort((a, b) => (b.val ?? -Infinity) - (a.val ?? -Infinity));
                return (
                  <div className="performance-tooltip" style={{ marginTop: 0 }}>
                    <strong>
                      第 {r} 回合 · {ts(metric.label)}（{modeText}）
                    </strong>
                    {entries.map((entry) => (
                      <span
                        key={entry.id}
                        style={{ '--player-color': entry.color } as React.CSSProperties}
                      >
                        {entry.name}：{entry.val != null ? fmtNum(entry.val) : ts('未记录')}
                      </span>
                    ))}
                  </div>
                );
              }}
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
                  fill={`url(#${gradPrefix}-${metric.key}-${idStr})`}
                  fillOpacity={1}
                  dot={{ r: 2.5, fill: color, strokeWidth: 0 }}
                  activeDot={{ r: 4.5, fill: color, stroke: 'var(--v2-panel-solid)', strokeWidth: 2 }}
                  connectNulls
                  isAnimationActive={!reduceMotion}
                />
              );
            })}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </article>
  );
}

function PlayerDiceHistogramCard({
  playerId,
  name,
  heroName,
  color,
  dice,
  scope,
  reduceMotion,
}: {
  playerId: string | number;
  name: string;
  heroName?: string;
  color: string;
  dice: ReplayDiceRoll[];
  scope: DiceScope;
  reduceMotion: boolean;
}) {
  const { ts } = useI18n();
  const stats = useMemo(() => buildDiceStats(dice, scope), [dice, scope]);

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
}

export function ReplaysPerformanceTab({ report }: { report: ReplayReportPayload }) {
  const { ts } = useI18n();
  const data = report.performance ?? [];
  const players = report.players ?? [];

  const [cumulative, setCumulative] = useState(true);
  const [hiddenPlayers, setHiddenPlayers] = useState<Set<string>>(() => new Set());

  const playerIndex = (id: string | number) =>
    Math.max(0, players.findIndex((p) => String(p.id) === String(id)));
  const colorOf = (id: string | number): string =>
    COLOR_LIST[playerIndex(id) % COLOR_LIST.length] ?? '#38bdf8';
  const playerMeta = (id: string | number) => players.find((p) => String(p.id) === String(id));
  const playerName = (id: string | number) => playerMeta(id)?.nickname || `玩家 ${id}`;

  const rounds = useMemo(
    () =>
      [...new Set(data.flatMap((item) => (item.points ?? []).map((pt) => pt.round)))].sort(
        (a, b) => a - b,
      ),
    [data],
  );

  const visible = useMemo(
    () => data.filter((item) => !hiddenPlayers.has(String(item.playerId))),
    [data, hiddenPlayers],
  );

  const diceOverviewData = useMemo(
    () =>
      visible.map((item) => {
        const dice = item.dice ?? [];
        const allStats = buildDiceStats(dice, 'all');
        const moveStats = buildDiceStats(dice, 'move');
        const battleStats = buildDiceStats(dice, 'battle');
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
    [visible, players],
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
                '逐回合平铺展示输出、星币转账、手牌节奏、经济与击破走势；不同角色定位各异，不以单一数值评定表现。',
              )}
            </p>
          </div>
          <div className="performance-hero-stats">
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
          <p>{ts('所有战局指标已平铺展示，支持按窗口宽度自动排版与悬停查看各玩家回合数值。')}</p>
        </div>

        <div className="performance-charts-grid">
          {METRICS.map((metric) => (
            <MetricTrendCard
              key={metric.key}
              metric={metric}
              cumulative={cumulative}
              rounds={rounds}
              visible={visible}
              players={players}
              colorOf={colorOf}
              playerName={playerName}
              reduceMotion={reduceMotion}
            />
          ))}
        </div>

        <div className="performance-section-head">
          <h4>{ts('参战角色结算数据对照')}</h4>
          <p>{ts('结算快照中的总伤害、承伤、恢复、星币转账、击破数与行动统计。')}</p>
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
                <th scope="col">{ts('承受伤害')}</th>
                <th scope="col">{ts('恢复生命')}</th>
                <th scope="col">{ts('星币转账')}</th>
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
                  <td>{fmtNum(p.injured)}</td>
                  <td>{fmtNum(p.healing)}</td>
                  <td style={{ color: 'var(--gp-gold)', fontWeight: 800 }}>
                    {fmtNum(p.transferGold ?? 0)}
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
          {visible.map((item) => (
            <PlayerDiceHistogramCard
              key={`all-${item.playerId}`}
              playerId={item.playerId}
              name={playerName(item.playerId)}
              heroName={playerMeta(item.playerId)?.heroName}
              color={colorOf(item.playerId)}
              dice={item.dice ?? []}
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
          {visible.map((item) => (
            <PlayerDiceHistogramCard
              key={`move-${item.playerId}`}
              playerId={item.playerId}
              name={playerName(item.playerId)}
              heroName={playerMeta(item.playerId)?.heroName}
              color={colorOf(item.playerId)}
              dice={item.dice ?? []}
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
          {visible.map((item) => (
            <PlayerDiceHistogramCard
              key={`battle-${item.playerId}`}
              playerId={item.playerId}
              name={playerName(item.playerId)}
              heroName={playerMeta(item.playerId)?.heroName}
              color={colorOf(item.playerId)}
              dice={item.dice ?? []}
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
            <table className="light-table" style={{ minWidth: 820 }}>
              <thead>
                <tr>
                  <th scope="col">{ts('玩家')}</th>
                  <th scope="col">{ts('回合')}</th>
                  <th scope="col">{ts('新增伤害')}</th>
                  <th scope="col">{ts('累计伤害')}</th>
                  <th scope="col">{ts('新增转账')}</th>
                  <th scope="col">{ts('累计转账')}</th>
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
                      <td>{fmtNum(pt.transferDelta)}</td>
                      <td>{fmtNum(pt.transfer)}</td>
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
