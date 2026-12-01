import { useMemo, useState } from 'react';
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
  const [hoverRound, setHoverRound] = useState<number | null>(null);

  const playerIndex = (id: string | number) =>
    Math.max(0, players.findIndex((p) => String(p.id) === String(id)));
  const colorOf = (id: string | number) => COLOR_LIST[playerIndex(id) % COLOR_LIST.length];
  const playerName = (id: string | number) =>
    players.find((p) => String(p.id) === String(id))?.nickname || `玩家 ${id}`;

  const rounds = useMemo(
    () => [...new Set(data.flatMap((item) => (item.points ?? []).map((pt) => pt.round)))].sort((a, b) => a - b),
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
  const activeMetric = METRICS[metric];
  const field = (metric === 'currentGold' || cumulative
    ? activeMetric.total
    : activeMetric.delta) as PointNumericKey;
  const modeText = metric === 'currentGold' ? '当前' : cumulative ? '累计' : '每回合新增';

  const visible = data.filter((item) => !hiddenPlayers.has(String(item.playerId)));
  const values = visible.flatMap((item) =>
    (item.points ?? []).map((pt) => Number(pt[field]) || 0),
  );
  const minVal = Math.min(0, ...values);
  const maxVal = Math.max(1, ...values);
  const width = 900;
  const height = 300;
  const left = 64;
  const right = 28;
  const top = 20;
  const bottom = 38;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const maxRound = Math.max(1, ...rounds);
  const xPos = (round: number) => left + (round / maxRound) * plotWidth;
  const yPos = (val: number) => top + plotHeight - ((val - minVal) / (maxVal - minVal)) * plotHeight;
  const axisStep = Math.max(1, Math.ceil(rounds.length / 12));
  const roundCount = Math.max(1, report.match?.roundCount ?? 1);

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
          <svg
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={`${modeText}${activeMetric.label}曲线`}
            className="performance-chart"
            onMouseMove={(e) => {
              const firstRound = rounds[0];
              if (firstRound === undefined) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const pointer = ((e.clientX - rect.left) / rect.width) * width;
              const nearest = rounds.reduce(
                (best, value) =>
                  Math.abs(xPos(value) - pointer) < Math.abs(xPos(best) - pointer) ? value : best,
                firstRound,
              );
              setHoverRound(nearest);
            }}
            onMouseLeave={() => setHoverRound(null)}
          >
            {[0, 1, 2, 3, 4].map((tStep) => {
              const val = minVal + ((maxVal - minVal) * tStep) / 4;
              const y = yPos(val);
              return (
                <g key={tStep}>
                  <line className="performance-grid-line" x1={left} x2={left + plotWidth} y1={y} y2={y} />
                  <text className="performance-axis-text" x={left - 10} y={y + 4} textAnchor="end">
                    {Math.round(val)}
                  </text>
                </g>
              );
            })}
            {rounds.map((r, index) =>
              index % axisStep === 0 || index === rounds.length - 1 ? (
                <text
                  key={r}
                  className="performance-axis-text"
                  x={xPos(r)}
                  y={height - 14}
                  textAnchor="middle"
                >
                  {r}
                </text>
              ) : null,
            )}
            <text className="performance-axis-text" x={left + plotWidth} y={height - 1} textAnchor="end">
              {ts('回合')}
            </text>
            {visible.map((item) => {
              const color = colorOf(item.playerId);
              const points = item.points ?? [];
              const polyline = points
                .map((pt) => `${xPos(pt.round)},${yPos(Number(pt[field]) || 0)}`)
                .join(' ');
              return (
                <g key={String(item.playerId)}>
                  <polyline
                    fill="none"
                    stroke={color}
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    points={polyline}
                  />
                  {points.map((pt) => (
                    <circle
                      key={pt.round}
                      cx={xPos(pt.round)}
                      cy={yPos(Number(pt[field]) || 0)}
                      r="4"
                      fill={color}
                    >
                      <title>{`${playerName(item.playerId)} · 第${pt.round}回合：${fmtNum(pt[field])}`}</title>
                    </circle>
                  ))}
                </g>
              );
            })}
          </svg>
          {hoverRound !== null ? (
            <div className="performance-tooltip">
              <strong>
                第 {hoverRound} 回合 · {modeText}
              </strong>
              {visible.map((item) => {
                const pt = (item.points ?? []).find((v) => v.round === hoverRound);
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
          ) : null}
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
