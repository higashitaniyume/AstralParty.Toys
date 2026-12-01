import { useMemo, useState } from 'react';
import { useI18n } from '@/i18n/context';
import { RelicList } from './replayHelpers';
import type { ReplayEvent, ReplayReportPayload } from './replaysStore';

export function ReplaysTimelineTab({ report }: { report: ReplayReportPayload }) {
  const { ts } = useI18n();
  const [query, setQuery] = useState('');

  const relicsByFrame = useMemo(
    () => new Map((report.relics ?? []).map((r) => [r.frameIndex, r])),
    [report.relics],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const events = report.events ?? [];
    if (!q) return events;
    return events.filter((ev) =>
      `${ev.frameIndex} ${ev.roundText ?? ''} ${ev.playerName ?? ''} ${ev.type} ${ev.title ?? ''} ${ev.description ?? ''}`
        .toLowerCase()
        .includes(q),
    );
  }, [query, report.events]);

  const grouped = useMemo(() => {
    const map = new Map<number, ReplayEvent[]>();
    for (const ev of filtered) {
      const roundKey = ev.round > 0 ? ev.round : 0;
      const list = map.get(roundKey);
      if (list) list.push(ev);
      else map.set(roundKey, [ev]);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [filtered]);

  return (
    <div className="replay-view replay-view-flex">
      <div className="data-table-card">
        <div className="table-filter-bar">
          <span style={{ fontSize: 13, color: 'var(--gp-text-sub)' }}>
            共筛选出 {filtered.length.toLocaleString()} 条事件记录
          </span>
          <input
            type="search"
            className="table-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={ts('按玩家、回合、技能或动作搜索...')}
            aria-label={ts('按玩家、回合、技能或动作搜索...')}
          />
        </div>
        <div
          className="table-scroll-wrap"
          style={{ padding: 18 }}
          tabIndex={0}
          role="region"
          aria-label={ts('战局时间线')}
        >
          {grouped.length ? (
            grouped.map(([round, evList]) => (
              <div key={round} style={{ marginBottom: 18 }}>
                <h4 style={{ margin: '0 0 8px', fontSize: 14, color: 'var(--gp-pink)', fontWeight: 700 }}>
                  {round > 0 ? `第 ${round} 回合` : ts('开局 / 全局事件')} ({evList.length} 条)
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {evList.map((ev, idx) => {
                    const relic = relicsByFrame.get(ev.frameIndex);
                    const relicItems = relic
                      ? (relic.relicId ?? 0) > 0
                        ? [relic]
                        : relic.options
                      : undefined;
                    return (
                      <div
                        key={`${ev.frameIndex}-${idx}`}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          padding: '9px 14px',
                          background: 'rgba(255,255,255,0.04)',
                          border: '1px solid rgba(255,255,255,0.08)',
                          borderRadius: 'var(--gp-radius-sm)',
                          fontSize: 13,
                        }}
                      >
                        <span style={{ fontFamily: 'monospace', fontSize: 11, color: 'var(--gp-gold)', flex: '0 0 54px' }}>
                          #{ev.frameIndex}
                        </span>
                        <span className="replay-badge notice">{ev.type}</span>
                        <strong style={{ flex: '0 0 110px' }}>{ev.playerName || ts('系统')}</strong>
                        <span style={{ color: 'var(--gp-text-sub)', flex: 1 }}>
                          {ev.description || ev.title}
                          {ev.type === '筹码' && relicItems?.length ? (
                            <div style={{ marginTop: 6 }}>
                              <RelicList relics={relicItems} />
                            </div>
                          ) : null}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          ) : (
            <div style={{ textAlign: 'center', padding: 24, color: 'var(--gp-text-muted)' }}>
              {ts('无符合条件的事件记录')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
