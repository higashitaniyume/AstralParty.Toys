import { useI18n } from '@/i18n/context';
import { fmtNum, RelicList } from './replayHelpers';
import type { ReplayReportPayload } from './replaysStore';
import styles from './ReplaysReport.module.css';

export function ReplaysPlayersTab({ report }: { report: ReplayReportPayload }) {
  const { ts } = useI18n();
  const players = report.players ?? [];

  return (
    <div className={styles.replayView}>
      <div style={{ marginBottom: 16, color: 'var(--gp-text-muted)', fontSize: 13 }}>
        {ts('结算快照中的完整属性与行动统计，记录本局关键数据指标。')}
      </div>
      <div style={{ display: 'grid', gap: 18 }}>
        {players.map((p) => (
          <article key={p.id} className={styles.playerCard}>
            <div className={styles.playerHead}>
              <div className={styles.playerAvatarBox}>
                {p.avatar ? <img src={p.avatar} alt="" loading="lazy" decoding="async" /> : null}
              </div>
              <div className={styles.playerTitles}>
                <h4>
                  {p.nickname}{' '}
                  <span className={`${styles.replayBadge} ${styles.update}`}>{p.finalStatus || '—'}</span>
                </h4>
                <small>
                  {p.heroName} · ID: {p.id}
                </small>
              </div>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))',
                gap: 10,
                background: 'rgba(255,255,255,0.05)',
                border: '1px solid rgba(255,255,255,0.1)',
                padding: 14,
                borderRadius: 'var(--gp-radius-md)',
                marginBottom: 12,
              }}
            >
              <div>
                <small style={{ color: 'var(--gp-text-muted)', fontSize: 11 }}>{ts('生命')}</small>
                <div style={{ fontWeight: 700 }}>{p.hpText || '—'}</div>
              </div>
              <div>
                <small style={{ color: 'var(--gp-text-muted)', fontSize: 11 }}>{ts('星币')}</small>
                <div style={{ fontWeight: 700, color: 'var(--gp-gold)' }}>{fmtNum(p.gold)}</div>
              </div>
              <div>
                <small style={{ color: 'var(--gp-text-muted)', fontSize: 11 }}>{ts('转出 / 收到星币')}</small>
                <div style={{ fontWeight: 700, color: 'var(--gp-gold)' }}>
                  {fmtNum(p.transferGold ?? 0)} / {fmtNum(p.receivedTransferGold ?? 0)}
                </div>
              </div>
              <div>
                <small style={{ color: 'var(--gp-text-muted)', fontSize: 11 }}>{ts('攻击 / 防御')}</small>
                <div style={{ fontWeight: 700 }}>
                  {p.attack ?? 0} / {p.defense ?? 0}
                </div>
              </div>
              <div>
                <small style={{ color: 'var(--gp-text-muted)', fontSize: 11 }}>{ts('输出 / 有效伤害')}</small>
                <div style={{ fontWeight: 700, color: '#f87171' }}>
                  {fmtNum(p.damage)} / {fmtNum(p.effectiveDamage ?? 0)}
                </div>
              </div>
              <div>
                <small style={{ color: 'var(--gp-text-muted)', fontSize: 11 }}>{ts('承受伤害')}</small>
                <div style={{ fontWeight: 700 }}>{fmtNum(p.injured)}</div>
              </div>
              <div>
                <small style={{ color: 'var(--gp-text-muted)', fontSize: 11 }}>{ts('击杀 / 倒地')}</small>
                <div style={{ fontWeight: 700 }}>
                  {fmtNum(p.kills ?? 0)} / {fmtNum(p.deaths ?? 0)}
                </div>
              </div>
              <div>
                <small style={{ color: 'var(--gp-text-muted)', fontSize: 11 }}>{ts('治疗量')}</small>
                <div style={{ fontWeight: 700, color: '#34d399' }}>{fmtNum(p.healing ?? 0)}</div>
              </div>
              <div>
                <small style={{ color: 'var(--gp-text-muted)', fontSize: 11 }}>{ts('移动点数')}</small>
                <div style={{ fontWeight: 700 }}>{fmtNum(p.movePoints)}</div>
              </div>
              <div>
                <small style={{ color: 'var(--gp-text-muted)', fontSize: 11 }}>{ts('卡牌使用')}</small>
                <div style={{ fontWeight: 700 }}>{fmtNum(p.usedCards)}</div>
              </div>
              <div>
                <small style={{ color: 'var(--gp-text-muted)', fontSize: 11 }}>{ts('技能使用')}</small>
                <div style={{ fontWeight: 700 }}>{fmtNum(p.usedSkills)}</div>
              </div>
            </div>
            <div style={{ fontSize: 12, color: 'var(--gp-text-sub)' }}>
              <b>已持有 {p.selectedRelicCount ?? 0} 个筹码：</b>
              <RelicList relics={p.selectedRelics} fallback={ts('无')} iconOnly />
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
