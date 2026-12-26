import type { CSSProperties } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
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
import { DAMAGE_SOURCE_COLORS, type DamageTakenOverviewRow } from './perfMetrics';

export function DamageSourcesSection({
  hasDamageTakenSources,
  damageTakenOverviewData,
  players,
  data,
  reduceMotion,
  colorOf,
  playerName,
}: {
  hasDamageTakenSources: boolean;
  damageTakenOverviewData: DamageTakenOverviewRow[];
  players: ReplayPlayer[];
  data: ReplayPerformancePlayer[];
  reduceMotion: boolean;
  colorOf: (id: string | number) => string;
  playerName: (id: string | number) => string;
}) {
  const { ts } = useI18n();

  return (
    <>
      <div className={sharedStyles.performanceSectionHead}>
        <h4>{ts('玩家承受伤害来源构成')}</h4>
        <p>
          {hasDamageTakenSources
            ? ts('按战斗、技能、卡牌、地块/事件与 Buff/其他拆分每位玩家整局承受的实际伤害。')
            : ts('本局回放未记录到逐帧扣血来源数据。')}
        </p>
      </div>
      {hasDamageTakenSources ? (
        <div className={styles.performanceChartCard}>
          <div
            className={styles.performanceChart}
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
                    const row = payload[0]?.payload as DamageTakenOverviewRow | undefined;
                    if (!row) return null;
                    return (
                      <div className={sharedStyles.performanceTooltip} style={{ marginTop: 0 }}>
                        <strong>
                          {row.name}
                          {row.heroName ? ` · ${row.heroName}` : ''}（{ts('总承伤')}{' '}
                          {fmtNum(row.total)}）
                        </strong>
                        <span style={{ '--player-color': DAMAGE_SOURCE_COLORS.battle } as CSSProperties}>
                          {ts('战斗伤害')}：{fmtNum(row.battle)}
                        </span>
                        <span style={{ '--player-color': DAMAGE_SOURCE_COLORS.skill } as CSSProperties}>
                          {ts('技能伤害')}：{fmtNum(row.skill)}
                        </span>
                        <span style={{ '--player-color': DAMAGE_SOURCE_COLORS.card } as CSSProperties}>
                          {ts('卡牌伤害')}：{fmtNum(row.card)}
                        </span>
                        <span style={{ '--player-color': DAMAGE_SOURCE_COLORS.landEvent } as CSSProperties}>
                          {ts('地块 / 事件')}：{fmtNum(row.landEvent)}
                        </span>
                        <span style={{ '--player-color': DAMAGE_SOURCE_COLORS.other } as CSSProperties}>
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

      <div className={sharedStyles.performanceSectionHead}>
        <h4>{ts('参战角色结算数据对照')}</h4>
        <p>{ts('结算快照中的总伤害、有效伤害、承伤、恢复、转出/收到转账、击破数与行动统计。')}</p>
      </div>
      <div
        className={`${sharedStyles.tableScrollWrap} ${styles.performanceTableWrap}`}
        tabIndex={0}
        role="region"
        aria-label={ts('参战角色结算数据对照')}
      >
        <table className={sharedStyles.lightTable}>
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
                  <span className={styles.performanceTablePlayer}>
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

      <details className={sharedStyles.performanceRounds}>
        <summary>{ts('逐回合原始明细表')}</summary>
        <div
          className={sharedStyles.tableScrollWrap}
          tabIndex={0}
          role="region"
          aria-label={ts('逐回合原始明细表')}
        >
          <table className={sharedStyles.lightTable} style={{ minWidth: 1120 }}>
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
    </>
  );
}
