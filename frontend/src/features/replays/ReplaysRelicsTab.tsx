import { useMemo, useState } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { qualityTone, RelicBadge, RelicList } from './replayHelpers';
import type { ReplayReportPayload } from './replaysStore';
import styles from './ReplaysReport.module.css';

export function ReplaysRelicsTab({ report }: { report: ReplayReportPayload }) {
  const { t, ts } = useI18n();
  const [query, setQuery] = useState('');
  const allRelics = report.relics ?? [];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allRelics;
    return allRelics.filter((r) =>
      `${r.playerName ?? ''} ${r.heroName ?? ''} ${r.relicName ?? r.name ?? ''} ${r.quality ?? ''} ${r.source ?? ''} ${r.kind ?? ''} ${r.optionsText ?? ''}`
        .toLowerCase()
        .includes(q),
    );
  }, [allRelics, query]);

  return (
    <div className={`${styles.replayView} ${styles.replayViewFlex}`}>
      <div className={styles.dataTableCard}>
        <div className={styles.tableFilterBar}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, color: 'var(--gp-text-sub)', fontWeight: 700 }}>
              显示 {filtered.length} / {allRelics.length} 条筹码流转
            </span>
            <input
              type="search"
              className={`v2-input ${styles.tableSearchInput}`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={ts('筛选筹码、玩家、品质、来源...')}
              aria-label={ts('筛选筹码、玩家、品质、来源...')}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="v2-btn line"
              style={{ color: 'var(--gp-gold)' }}
              onClick={() => post({ type: 'exportRelics', format: 'txt' })}
            >
              {ts('导出 AI 文本 (TXT)')}
            </button>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => post({ type: 'exportRelics', format: 'csv' })}
            >
              {ts('导出表格 (CSV)')}
            </button>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => post({ type: 'exportRelics', format: 'json' })}
            >
              {ts('导出 JSON')}
            </button>
          </div>
        </div>
        <div
          className={styles.tableScrollWrap}
          tabIndex={0}
          role="region"
          aria-label={ts('筹码详情')}
        >
          <table className={styles.lightTable}>
            <thead>
              <tr>
                <th scope="col">{t('replay.th_round') || '回合'}</th>
                <th scope="col">{t('replay.th_player') || '玩家'}</th>
                <th scope="col">{t('replay.th_hero') || '角色'}</th>
                <th scope="col">{t('replay.th_source') || '来源'}</th>
                <th scope="col">{t('replay.th_action') || '操作'}</th>
                <th scope="col">{t('replay.th_relic_name') || '筹码名称'}</th>
                <th scope="col">{t('replay.th_quality') || '品质'}</th>
                <th scope="col">{t('replay.th_rerolls') || '刷新记录'}</th>
                <th scope="col">{t('replay.th_options') || '候选选项'}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r, idx) => (
                <tr key={`${r.frameIndex ?? idx}-${idx}`}>
                  <td>{r.round || '—'}</td>
                  <td>
                    <strong>{r.playerName || '—'}</strong>
                  </td>
                  <td>
                    <span style={{ color: 'var(--gp-text-sub)', fontSize: 12 }}>
                      {r.heroName || '—'}
                    </span>
                  </td>
                  <td>
                    <span className={`${styles.replayBadge} ${styles.notice}`}>{r.source || '—'}</span>
                  </td>
                  <td>
                    <span className={`${styles.replayBadge} ${r.kind === '选择' ? styles.event : styles.update}`}>
                      {r.kind || '—'}
                    </span>
                  </td>
                  <td>{(r.relicId ?? 0) > 0 ? <RelicBadge relic={r} /> : '—'}</td>
                  <td className={
                    ({
                      blue: styles.qualityBlue,
                      purple: styles.qualityPurple,
                      epic: styles.qualityEpic,
                      gold: styles.qualityGold,
                      unknown: styles.qualityUnknown,
                    })[qualityTone(r.quality)] ?? ''
                  }>{r.quality || '—'}</td>
                  <td>{r.refreshText || '—'}</td>
                  <td style={{ color: 'var(--gp-text-muted)', fontSize: 12, minWidth: 220 }}>
                    <RelicList relics={r.options} fallback={r.optionsText || ''} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
