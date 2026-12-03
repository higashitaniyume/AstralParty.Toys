import { useI18n } from '@/i18n/context';
import { AwardIcon, UsersIcon } from '@/ui/icons';
import { fmtNum } from './replayHelpers';
import type { ReplayReportPayload } from './replaysStore';

export function ReplaysSummaryTab({ report }: { report: ReplayReportPayload }) {
  const { ts } = useI18n();
  const m = report.match ?? {};
  const players = report.players ?? [];
  const totalTransfer = players.reduce((sum, p) => sum + (p.transferGold ?? 0), 0);

  const monsters = report.monsters ?? [];
  const steps = report.monsterTileSteps ?? [];
  const tileMonsters = monsters.filter((item) => item.spawnedByMonsterTile);
  const monsterSummary = report.monsterSummary ?? {
    total: monsters.length,
    defeated: monsters.filter((item) => item.statusKey === 'defeated').length,
    alive: monsters.filter((item) => item.statusKey === 'alive').length,
    spawnTile: monsters.filter((item) => item.spawnedOnMonsterTile).length,
    tileSpawned: tileMonsters.length,
    tileDefeated: tileMonsters.filter((item) => item.statusKey === 'defeated').length,
    steps: steps.length,
    tileSteps: steps.filter((s) => (s.monsterIds?.length ?? 0) > 0).length,
  };

  const stepsByPlayer = new Map<string, { name: string; count: number }>();
  for (const step of steps) {
    const key = String(step.playerId);
    const prev = stepsByPlayer.get(key) ?? { name: step.playerName || `玩家 ${key}`, count: 0 };
    prev.count += 1;
    stepsByPlayer.set(key, prev);
  }

  const monsterGroups = new Map<string, { name: string; image: string; count: number; defeated: number }>();
  for (const mon of tileMonsters) {
    const key = String(mon.heroId ?? '');
    const prev = monsterGroups.get(key) ?? {
      name: mon.monsterName || `怪物 ${key}`,
      image: mon.image || '',
      count: 0,
      defeated: 0,
    };
    prev.count += 1;
    if (mon.statusKey === 'defeated') prev.defeated += 1;
    monsterGroups.set(key, prev);
  }

  const findMonsterName = (id: string | number) =>
    monsters.find((item) => String(item.id) === String(id))?.monsterName || `怪物 ${id}`;

  const stepRows = steps
    .map((step) => ({
      step,
      names: step.monsterNames?.length
        ? step.monsterNames
        : (step.monsterIds ?? []).map(findMonsterName),
    }))
    .filter((row) => row.names.length > 0);

  return (
    <div className="replay-view">
      <div className="summary-grid">
        <article className="map-banner-card">
          <div className="map-img-box">
            {m.mapImage ? <img src={m.mapImage} alt="" /> : null}
          </div>
          <div className="map-info">
            <small>{ts('本局地图')}</small>
            <h3>{m.mapName || '—'}</h3>
            <p>
              {ts('难度')} {m.difficulty ?? '—'} · {ts('最终首领')} {m.bossName || '—'}
            </p>
          </div>
        </article>

        <article className="result-banner-card">
          <div className="result-top-bar">
            <div>
              <small style={{ fontSize: 11, color: 'var(--gp-text-muted)', fontWeight: 600 }}>
                {ts('对局结果')}
              </small>
              <div className="result-outcome">{m.resultText || '—'}</div>
              <div className="result-winner">{m.winnerText || '—'}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <small style={{ fontSize: 11, color: 'var(--gp-text-muted)', fontWeight: 600 }}>
                {ts('结算奖励')}
              </small>
              <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--gp-gold)', fontWeight: 700 }}>
                {m.awardsText || '—'}
              </p>
            </div>
          </div>

          <div className="metrics-row">
            <div className="metric-cell">
              <small>{ts('时长')}</small>
              <strong>{m.durationText || '—'}</strong>
            </div>
            <div className="metric-cell">
              <small>{ts('回合')}</small>
              <strong>{m.roundCount ?? 0}</strong>
            </div>
            <div className="metric-cell">
              <small>{ts('关卡进度')}</small>
              <strong>{m.progressText || '—'}</strong>
            </div>
            <div className="metric-cell">
              <small>{ts('死亡计数')}</small>
              <strong>{m.playerDeaths ?? 0}</strong>
            </div>
          </div>
        </article>
      </div>

      {/* Transfer Summary */}
      <section className="transfer-summary">
        <header>
          <div>
            <h3>{ts('玩家转账贡献')}</h3>
            <p>{ts('同时统计回合快照中的累计转出与商店 ATM 帧记录到的实际收到转账。')}</p>
          </div>
          <span>
            {ts('合计')} <strong>{fmtNum(totalTransfer)}</strong> {ts('星币')}
          </span>
        </header>
        <div className="transfer-player-grid">
          {players.map((p) => (
            <article
              key={p.id}
              title={`${p.nickname} · 转出 ${fmtNum(p.transferGold ?? 0)} 星币 · 收到 ${fmtNum(p.receivedTransferGold ?? 0)} 星币`}
            >
              {p.avatar ? <img src={p.avatar} alt="" /> : null}
              <div>
                <strong>{p.nickname}</strong>
                <p>
                  {ts('转出')} <b>{fmtNum(p.transferGold ?? 0)}</b> · {ts('收到')}{' '}
                  <b>{fmtNum(p.receivedTransferGold ?? 0)}</b> {ts('星币')}
                </p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Monster Tile Summary */}
      {tileMonsters.length || steps.length ? (
        <section className="transfer-summary monster-summary">
          <header>
            <div>
              <h3>{ts('刷怪地块记录')}</h3>
              <p>{ts('只记录踩中后同一快照内确实刷出怪物的踩踏；经过不停下、或踩中但没有刷出怪物都不计入。')}</p>
            </div>
            <span>
              {ts('踩中并触发刷新')} <strong>{fmtNum(monsterSummary.steps)}</strong> {ts('次')}
            </span>
          </header>
          <div className="monster-summary-grid">
            <article className="monster-step-card">
              <small>{ts('触发刷新的踩中')}</small>
              <strong className="monster-step-total">{fmtNum(monsterSummary.steps)}</strong>
              <div className="monster-step-players">
                {stepsByPlayer.size ? (
                  [...stepsByPlayer.values()].map((item, idx) => (
                    <span key={idx}>
                      {item.name} ×{item.count}
                    </span>
                  ))
                ) : (
                  <span className="muted">{ts('本局未记录到踩中并触发刷新的情况')}</span>
                )}
              </div>
            </article>
            <article className="monster-spawn-card">
              <small>
                {ts('刷怪地块刷出')} {fmtNum(monsterSummary.tileSpawned)} {ts('只')} · {ts('已击败')}{' '}
                {fmtNum(monsterSummary.tileDefeated)}
              </small>
              <div className="monster-spawn-grid">
                {monsterGroups.size ? (
                  [...monsterGroups.values()].map((item, idx) => (
                    <div
                      key={idx}
                      className="monster-spawn-item"
                      title={`${item.name} · 刷出 ${item.count} 只 · 已击败 ${item.defeated} 只`}
                    >
                      {item.image ? (
                        <img src={item.image} alt="" />
                      ) : (
                        <span className="monster-spawn-placeholder">?</span>
                      )}
                      <div>
                        <strong>{item.name}</strong>
                        <span>
                          ×{item.count}
                          {item.defeated ? ` · 击败 ${item.defeated}` : ''}
                        </span>
                      </div>
                    </div>
                  ))
                ) : (
                  <span className="muted">{ts('本局未记录到刷怪地块刷出的怪物')}</span>
                )}
              </div>
            </article>
          </div>
          {stepRows.length ? (
            <div className="monster-step-list">
              {stepRows.map(({ step, names }, idx) => (
                <div key={idx} className="monster-step-row">
                  <span className="monster-step-meta">
                    第 {step.round} 回合 · {step.playerName} · 节点 {step.nodeId}
                  </span>
                  <span className="monster-step-result">{names.join('、')}</span>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <div style={{ marginBottom: 14, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h3 style={{ margin: 0, fontSize: 16 }}>
          {ts('参战玩家')} ({players.length} {ts('名')})
        </h3>
      </div>
      <div className="players-cards-grid">
        {players.map((p) => (
          <article key={p.id} className="player-card">
            <div className="player-head">
              <div className="player-avatar-box">
                {p.avatar ? (
                  <img src={p.avatar} alt="" />
                ) : (
                  <div style={{ display: 'grid', placeItems: 'center', height: '100%', color: 'var(--gp-pink)' }}>
                    <UsersIcon style={{ width: 22, height: 22 }} />
                  </div>
                )}
              </div>
              <div className="player-titles">
                <h4>
                  {p.nickname}
                  {p.finalBossKill ? (
                    <span style={{ color: 'var(--gp-gold)', marginLeft: 6, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <AwardIcon style={{ width: 14, height: 14 }} />
                      {ts('决胜')}
                    </span>
                  ) : null}
                </h4>
                <small>
                  {p.heroName} · {ts('等级')} {p.accountLevel ?? '—'}
                </small>
              </div>
            </div>
            <div className="player-stat-badges">
              <div className="stat-badge-item">
                <small>{ts('伤害')}</small>
                <b>{fmtNum(p.damage)}</b>
              </div>
              <div className="stat-badge-item">
                <small>{ts('有效伤害')}</small>
                <b>{fmtNum(p.effectiveDamage ?? 0)}</b>
              </div>
              <div className="stat-badge-item">
                <small>{ts('击杀')}</small>
                <b>{fmtNum(p.kills)}</b>
              </div>
              <div className="stat-badge-item">
                <small>{ts('筹码')}</small>
                <b>{fmtNum(p.selectedRelicCount)}</b>
              </div>
            </div>
            <p className="player-transfer-line">
              {ts('转出')} <b>{fmtNum(p.transferGold ?? 0)}</b> · {ts('收到')}{' '}
              <b>{fmtNum(p.receivedTransferGold ?? 0)}</b> {ts('星币')}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}
