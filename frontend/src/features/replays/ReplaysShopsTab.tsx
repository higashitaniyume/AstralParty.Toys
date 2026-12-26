import { useMemo, useState } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { fmtNum } from './replayHelpers';
import type { ReplayReportPayload } from './replaysStore';
import styles from './ReplaysReport.module.css';

export function ReplaysShopsTab({ report }: { report: ReplayReportPayload }) {
  const { t, ts } = useI18n();
  const [query, setQuery] = useState('');
  const allShops = report.shops ?? [];
  const performance = report.performance ?? [];

  const transferFor = (playerId: string | number, round?: number) => {
    const item = performance.find((p) => String(p.playerId) === String(playerId));
    const point = (item?.points ?? []).find((v) => v.round === round);
    return point ? (point.transferDelta ?? null) : null;
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allShops;
    return allShops.filter((s) =>
      `${s.playerName} ${s.heroName ?? ''} ${s.shopType} ${s.optionsText ?? ''} ${s.boughtText ?? ''} ${s.purchaseText ?? ''}`
        .toLowerCase()
        .includes(q),
    );
  }, [allShops, query]);

  return (
    <div className={`${styles.replayView} ${styles.replayViewFlex}`}>
      <div className={styles.dataTableCard}>
        <div className={styles.tableFilterBar}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, color: 'var(--gp-text-sub)', fontWeight: 700 }}>
              显示 {filtered.length} / {allShops.length} 次商店进店
            </span>
            <input
              type="search"
              className={`v2-input ${styles.tableSearchInput}`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={ts('筛选商店类型、玩家、卡牌、购买结果...')}
              aria-label={ts('筛选商店类型、玩家、卡牌、购买结果...')}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => post({ type: 'exportShops', format: 'csv' })}
            >
              {ts('导出表格 (CSV)')}
            </button>
          </div>
        </div>
        <div
          className={styles.tableScrollWrap}
          tabIndex={0}
          role="region"
          aria-label={ts('商店记录')}
        >
          <table className={styles.lightTable}>
            <thead>
              <tr>
                <th scope="col">{t('replay.th_round') || '回合'}</th>
                <th scope="col">{t('replay.th_player') || '玩家'}</th>
                <th scope="col">{t('replay.th_hero') || '角色'}</th>
                <th scope="col">{t('replay.th_shop_type') || '商店'}</th>
                <th scope="col">{t('replay.th_shop_cards') || '候选卡牌'}</th>
                <th scope="col">{t('replay.th_price') || '售价'}</th>
                <th scope="col">{t('replay.th_purchase_result') || '购买结果'}</th>
                <th scope="col">{t('replay.col_actions') || '已售出'}</th>
                <th scope="col">{ts('本回合转账')}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length ? (
                filtered.map((s, idx) => {
                  const transfer = transferFor(s.playerId, s.round);
                  return (
                    <tr key={`${s.playerId}-${s.round ?? idx}-${idx}`}>
                      <td>{s.round || '—'}</td>
                      <td>
                        <strong>{s.playerName}</strong>
                      </td>
                      <td>
                        <span style={{ color: 'var(--gp-text-sub)', fontSize: 12 }}>
                          {s.heroName || '—'}
                        </span>
                      </td>
                      <td>
                        <span className={`${styles.replayBadge} ${s.shopType === 'PVE商店' ? styles.event : styles.update}`}>
                          {s.shopType}
                        </span>
                      </td>
                      <td style={{ color: 'var(--gp-text-muted)', fontSize: 12, maxWidth: 340 }}>
                        {s.optionsText || '—'}
                      </td>
                      <td>{s.priceText || '—'}</td>
                      <td>
                        <span className={`${styles.replayBadge} ${s.hasPurchase ? styles.event : styles.muted}`}>
                          {s.purchaseText || '—'}
                        </span>
                      </td>
                      <td>
                        {s.soldOutText ? <span className={`${styles.replayBadge} ${styles.muted}`}>{s.soldOutText}</span> : null}
                      </td>
                      <td title="该玩家本回合快照区间内的转账增量；同回合多次进店显示相同值，不重复累计。">
                        {transfer === null ? (
                          <span style={{ color: 'var(--gp-text-muted)' }}>{ts('未记录')}</span>
                        ) : (
                          <strong style={{ color: 'var(--gp-gold)' }}>{fmtNum(transfer)} {ts('星币')}</strong>
                        )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: 24, color: 'var(--gp-text-muted)' }}>
                    {ts('本局没有商店进店记录')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
