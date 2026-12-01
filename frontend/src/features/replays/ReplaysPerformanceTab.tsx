import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useI18n } from '@/i18n/context';
import { fmtNum } from './replayHelpers';
import type { ReplayPerformancePoint, ReplayReportPayload } from './replaysStore';

const COLOR_LIST = [
  '#73b8ff',
  '#ff91bb',
  '#e8c65e',
  '#83d8a1',
  '#ba9bff',
  '#ffac73',
  '#67e8f9',
  '#f472b6',
  '#fbbf24',
  '#a3e635',
];

const METRICS = {
  damage: { label: '伤害', total: 'damage', delta: 'damageDelta' },
  transfer: { label: '转账星币', total: 'transfer', delta: 'transferDelta' },
  cards: { label: '出牌次数', total: 'cards', delta: 'cardsDelta' },
  earnedGold: { label: '累计星币', total: 'earnedGold', delta: 'earnedGoldDelta' },
  currentGold: { label: '当前星币', total: 'currentGold', delta: 'currentGoldDelta' },
  deaths: { label: '累计死亡', total: 'deaths', delta: 'deathsDelta' },
  kills: { label: '击杀数量（怪物）', total: 'kills', delta: 'killsDelta' },
} as const;

type MetricKey = keyof typeof METRICS;
type PointNumericKey = keyof Omit<ReplayPerformancePoint, 'round'>;

export function ReplaysPerformanceTab({ report }: { report: ReplayReportPayload }) {
  const { ts } = useI18n();
  const data = report.performance ?? [];
  const players = report.players ?? [];

  const [metric, setMetric] = useState<MetricKey>('damage');
  const [cumulative, setCumulative] = useState(true);
  const [hiddenPlayers, setHiddenPlayers] = useState<Set<string>>(() => new Set());

  const playerIndex = (id: string | number) =>
    Math.max(0, players.findIndex((p) => String(p.id) === String(id)));
  const colorOf = (id: string | number) => COLOR_LIST[playerIndex(id) % COLOR_LIST.length];
  const playerName = (id: string | number) =>
    players.find((p) => String(p.id) === String(id))?.nickname || `玩家 ${id}`;

  const rounds = useMemo(
    () => [...new Set(data.flatMap((item) => (item.points ?? []).map((pt) => pt.round)))].sort((a, b) => a - b),
    [data],
  );

  const activeMetric = METRICS[metric];
  const field = (metric === 'currentGold' || cumulative
    ? activeMetric.total
    : activeMetric.delta) as PointNumericKey;

  const visible = useMemo(
    () => data.filter((item) => !hiddenPlayers.has(String(item.playerId))),
    [data, hiddenPlayers],
  );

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
  const modeText = metric === 'currentGold' ? '当前' : cumulative ? '累计' : '每回合新增';
  const roundCount = Math.max(1, report.match?.roundCount ?? 1);
  const reduceMotion =
    typeof document !== 'undefined' && document.body.classList.contains('reduce-motion');

  return (
    <div className="replay-view">
      <section className="performance-panel">
        <header className="performance-hero">
          <div>
            <p className="performance-eyebrow">{ts('回放复盘')}</p>
            <h3>{ts('对局表现分析')}</h3>
            <p>{ts('用输出、支援和行动数据对照对局过程；不同角色分工不同，不以单一总伤害评定玩家。')}</p>
          </div>
          <div className="performance-total">
            <small>{ts('全队转账')}</small>
            <strong>{fmtNum(totalTransfer)}</strong>
            <span>{ts('星币')}</span>
          </div>
        </header>

        <div className="performance-controls">
          <label>
            {ts('指标')}
            <select value={metric} onChange={(e) => setMetric(e.target.value as MetricKey)}>
              {Object.entries(METRICS).map(([k, v]) => (
                <option key={k} value={k}>
                  {ts(v.label)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {ts('口径')}
            <select
              disabled={metric === 'currentGold'}
              value={metric === 'currentGold' ? 'true' : String(cumulative)}
              onChange={(e) => setCumulative(e.target.value === 'true')}
            >
              <option value="true">{ts('累计')}</option>
              <option value="false">{ts('每回合新增')}</option>
            </select>
          </label>
          <div className="performance-players">
            {data.map((item) => {
              const idStr = String(item.playerId);
              const checked = !hiddenPlayers.has(idStr);
              return (
                <label
                  key={idStr}
                  className="performance-player-toggle"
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
                  <span>{playerName(item.playerId)}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="performance-chart-card">
          <div
            className="performance-chart"
            role="img"
            aria-label={`${modeText}${activeMetric.label}曲线`}
            style={{ width: '100%', height: 300 }}
          >
            <ResponsiveContainer width="100%" height={300} minWidth={300} minHeight={260}>
              <LineChart data={chartData} margin={{ top: 16, right: 24, bottom: 16, left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--v2-border)" />
                <XAxis
                  dataKey="round"
                  stroke="var(--gp-text-muted)"
                  tick={{ fill: 'var(--gp-text-muted)', fontSize: 12 }}
                  tickFormatter={(val) => `${val}`}
                />
                <YAxis
                  stroke="var(--gp-text-muted)"
                  tick={{ fill: 'var(--gp-text-muted)', fontSize: 12 }}
                  tickFormatter={(val) => fmtNum(Number(val))}
                />
                <Tooltip
                  content={({ active, label }) => {
                    if (!active || label == null) return null;
                    const r = Number(label);
                    return (
                      <div className="performance-tooltip" style={{ marginTop: 0 }}>
                        <strong>
                          第 {r} 回合 · {modeText}
                        </strong>
                        {visible.map((item) => {
                          const pt = (item.points ?? []).find((v) => v.round === r);
                          return (
                            <span
                              key={String(item.playerId)}
                              style={{ '--player-color': colorOf(item.playerId) } as React.CSSProperties}
                            >
                              {playerName(item.playerId)}：{pt ? fmtNum(pt[field]) : ts('未记录')}
                            </span>
                          );
                        })}
                      </div>
                    );
                  }}
                />
                {visible.map((item) => {
                  const idStr = String(item.playerId);
                  const color = colorOf(item.playerId);
                  return (
                    <Line
                      key={idStr}
                      type="monotone"
                      dataKey={idStr}
                      name={playerName(item.playerId)}
                      stroke={color}
                      strokeWidth={2.5}
                      dot={{ r: 3.5, fill: color }}
                      activeDot={{ r: 5.5, fill: color }}
                      connectNulls
                      isAnimationActive={!reduceMotion}
                    />
                  );
                })}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="performance-player-grid">
          {players.map((p) => {
            const avg = (p.usedCards ?? 0) / roundCount;
            return (
              <article
                key={p.id}
                className="performance-player-card"
                style={{ '--player-color': colorOf(p.id) } as React.CSSProperties}
              >
                <h4>{p.nickname}</h4>
                <p>
                  {ts('出牌')} <b>{fmtNum(p.usedCards)}</b> {ts('次')} · {ts('平均每回合')}{' '}
                  <b>{avg.toFixed(2)}</b> {ts('次')}
                </p>
                <p>
                  {ts('转账')} <b>{fmtNum(p.transferGold ?? 0)}</b> {ts('星币')} · {ts('击杀')}{' '}
                  <b>{fmtNum(p.kills)}</b>
                </p>
              </article>
            );
          })}
        </div>

        <div className="performance-section-head">
          <h4>{ts('玩家数据对照')}</h4>
          <p>{ts('结算快照中的总伤害、承伤、治疗、转账与行动次数。')}</p>
        </div>
        <div
          className="table-scroll-wrap performance-table-wrap"
          tabIndex={0}
          role="region"
          aria-label={ts('玩家数据对照')}
        >
          <table className="light-table">
            <thead>
              <tr>
                <th scope="col">{ts('玩家')}</th>
                <th scope="col">{ts('总伤害')}</th>
                <th scope="col">{ts('总承伤')}</th>
                <th scope="col">{ts('治疗')}</th>
                <th scope="col">{ts('转账星币')}</th>
                <th scope="col">{ts('击杀')}</th>
                <th scope="col">{ts('移动点数')}</th>
                <th scope="col">{ts('卡牌 / 技能')}</th>
              </tr>
            </thead>
            <tbody>
              {players.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{p.nickname}</strong>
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
          <h4>{ts('移动骰子统计')}</h4>
          <p>{ts('仅统计回放中实际收到的移动掷骰结果；保留多骰的每颗点数，受控移动单独标记，不混入战斗骰或检定骰。')}</p>
        </div>
        <div className="performance-dice-grid">
          {data.map((item) => {
            const dice = item.dice ?? [];
            const vals = dice.flatMap((roll) => roll.values ?? []);
            const counts = new Map<number, number>();
            vals.forEach((v) => counts.set(v, (counts.get(v) ?? 0) + 1));
            const peak = Math.max(1, ...counts.values());
            const avg = vals.length
              ? (vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(2)
              : '—';
            const controlled = dice.filter((r) => r.controlled).length;
            return (
              <article key={String(item.playerId)} className="performance-dice-card">
                <h4>{playerName(item.playerId)}</h4>
                <p>
                  {dice.length} 次掷骰 · {vals.length} 颗骰子 · 平均 {avg} 点 · 受控 {controlled} 次
                </p>
                {[...counts]
                  .sort((a, b) => a[0] - b[0])
                  .map(([pt, count]) => (
                    <div key={pt} className="performance-bar">
                      <span>{pt} 点</span>
                      <meter min={0} max={peak} value={count} />
                      <span>{count} 次</span>
                    </div>
                  ))}
                {!vals.length ? <p className="performance-note">{ts('未记录骰面点数')}</p> : null}
              </article>
            );
          })}
        </div>

        <details className="performance-rounds">
          <summary>{ts('逐回合数据表')}</summary>
          <div
            className="table-scroll-wrap"
            tabIndex={0}
            role="region"
            aria-label={ts('逐回合数据表')}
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
                  <th scope="col">{ts('新增击杀')}</th>
                  <th scope="col">{ts('累计死亡')}</th>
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
