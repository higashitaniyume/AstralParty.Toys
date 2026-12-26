import { memo, type CSSProperties } from 'react';
import {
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
import { fmtNum } from '../replayHelpers';
import type { ReplayPerformancePlayer, ReplayPlayer } from '../replaysStore';
import styles from '../ReplaysPerformance.module.css';
import sharedStyles from '../ReplaysReport.module.css';
import {
  DICE_KIND_COLORS,
  type DiceHistogramRow,
  type DiceOverviewRow,
  type DiceScope,
  type DiceSummaryStats,
} from './perfMetrics';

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
      className={sharedStyles.performanceDiceCard}
      style={{ '--player-color': color } as CSSProperties}
    >
      <header className={styles.performanceDiceHead}>
        <div>
          <h4>{name}</h4>
          {heroName ? <small className={styles.performanceDiceHero}>{heroName}</small> : null}
        </div>
        <div className={styles.performanceDiceAvg}>
          <small>{ts('均点')}</small>
          <strong>{stats.avgText}</strong>
        </div>
      </header>

      <div className={styles.performanceDicePills}>
        <span>
          {fmtNum(stats.dieCount)} {ts('颗骰子')}
        </span>
        {scope === 'move' && stats.controlledCount > 0 ? (
          <span className={styles.pillAccent}>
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
                    <div className={sharedStyles.performanceTooltip} style={{ marginTop: 0 }}>
                      <strong>
                        {name} · {row.label}（{ts('共')} {row.total} {ts('次')}）
                      </strong>
                      {scope === 'all' ? (
                        <>
                          <span style={{ '--player-color': DICE_KIND_COLORS.move } as CSSProperties}>
                            {ts('移动掷骰')}：{row.move} 次
                          </span>
                          <span
                            style={{ '--player-color': DICE_KIND_COLORS.battle_attack } as CSSProperties}
                          >
                            {ts('战斗攻击')}：{row.battleAttack} 次
                          </span>
                          <span
                            style={{ '--player-color': DICE_KIND_COLORS.battle_defense } as CSSProperties}
                          >
                            {ts('防御 / 闪避')}：{row.battleDefense} 次
                          </span>
                          {stats.hasEventDice ? (
                            <span style={{ '--player-color': DICE_KIND_COLORS.event } as CSSProperties}>
                              {ts('事件 / 炸弹 / 赌场')}：{row.event} 次
                            </span>
                          ) : null}
                        </>
                      ) : scope === 'battle' ? (
                        <>
                          <span
                            style={{ '--player-color': DICE_KIND_COLORS.battle_attack } as CSSProperties}
                          >
                            {ts('战斗攻击')}：{row.battleAttack} 次
                          </span>
                          <span
                            style={{ '--player-color': DICE_KIND_COLORS.battle_defense } as CSSProperties}
                          >
                            {ts('防御 / 闪避')}：{row.battleDefense} 次
                          </span>
                        </>
                      ) : (
                        <span style={{ '--player-color': color } as CSSProperties}>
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
        <p className={styles.performanceNote}>{ts('本局未记录该类型的掷骰数据')}</p>
      )}
    </article>
  );
});

export function DiceDistributionSection({
  visible,
  diceStats,
  diceOverviewData,
  hasBattleDice,
  reduceMotion,
  colorOf,
  playerMeta,
  playerName,
}: {
  visible: ReplayPerformancePlayer[];
  diceStats: Array<{ all: DiceSummaryStats; move: DiceSummaryStats; battle: DiceSummaryStats }>;
  diceOverviewData: DiceOverviewRow[];
  hasBattleDice: boolean;
  reduceMotion: boolean;
  colorOf: (id: string | number) => string;
  playerMeta: (id: string | number) => ReplayPlayer | undefined;
  playerName: (id: string | number) => string;
}) {
  const { ts } = useI18n();

  return (
    <>
      <div className={sharedStyles.performanceSectionHead}>
        <h4>{ts('全队骰运均点对比')}</h4>
        <p>
          {ts('汇总移动掷骰、战斗攻防掷骰与事件掷骰；虚线为标准六面骰理论均值 3.50 点。')}
        </p>
      </div>
      <div className={styles.performanceChartCard}>
        <div
          className={styles.performanceChart}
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
                  const row = payload[0]?.payload as DiceOverviewRow | undefined;
                  if (!row) return null;
                  return (
                    <div className={sharedStyles.performanceTooltip} style={{ marginTop: 0 }}>
                      <strong>
                        {row.name}
                        {row.heroName ? ` · ${row.heroName}` : ''}
                      </strong>
                      <span style={{ '--player-color': '#f5b942' } as CSSProperties}>
                        {ts('全部掷骰')}：{row.allCount ? `${row.allAvg.toFixed(2)} 点（${row.allCount} 颗）` : ts('无记录')}
                      </span>
                      <span style={{ '--player-color': '#38bdf8' } as CSSProperties}>
                        {ts('移动掷骰')}：{row.moveCount ? `${row.moveAvg.toFixed(2)} 点（${row.moveCount} 颗）` : ts('无记录')}
                      </span>
                      <span style={{ '--player-color': '#f43f7e' } as CSSProperties}>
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

      <div className={sharedStyles.performanceSectionHead}>
        <h4>{ts('全类型掷骰点数分布（按玩家平铺）')}</h4>
        <p>
          {ts('堆叠展示每位玩家全部掷出的骰子点数，直观查看移动、战斗攻击、防御/闪避与事件骰构成。')}
        </p>
        <div className={styles.performanceDiceLegend}>
          <span style={{ '--legend-color': DICE_KIND_COLORS.move } as CSSProperties}>
            {ts('移动掷骰')}
          </span>
          <span style={{ '--legend-color': DICE_KIND_COLORS.battle_attack } as CSSProperties}>
            {ts('战斗攻击')}
          </span>
          <span style={{ '--legend-color': DICE_KIND_COLORS.battle_defense } as CSSProperties}>
            {ts('防御 / 闪避')}
          </span>
          <span style={{ '--legend-color': DICE_KIND_COLORS.event } as CSSProperties}>
            {ts('事件 / 炸弹 / 赌场')}
          </span>
        </div>
      </div>
      <div className={styles.performanceDiceGrid}>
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

      <div className={sharedStyles.performanceSectionHead}>
        <h4>{ts('移动掷骰点数分布（按玩家平铺）')}</h4>
        <p>{ts('统计回放中实际收到的移动掷骰点数；多骰逐颗计数，使用遥控骰子卡会单独标注次数。')}</p>
      </div>
      <div className={styles.performanceDiceGrid}>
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

      <div className={sharedStyles.performanceSectionHead}>
        <h4>{ts('战斗掷骰点数分布（按玩家平铺）')}</h4>
        <p>
          {hasBattleDice
            ? ts('统计战斗阶段中的进攻掷骰与防御 / 闪避掷骰点数分布。')
            : ts('本局回放未记录到玩家的战斗掷骰数据（旧版或纯非战斗对局）。')}
        </p>
      </div>
      <div className={styles.performanceDiceGrid}>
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
    </>
  );
}
