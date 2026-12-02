import { useMemo, useState } from 'react';
import { useI18n } from '@/i18n/context';
import { CheckIcon } from '@/ui/icons';
import { RelicList } from './replayHelpers';
import type { ReplayEvent, ReplayReportPayload } from './replaysStore';

export function ReplaysTimelineTab({ report }: { report: ReplayReportPayload }) {
  const { ts } = useI18n();
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');

  const relicsByFrame = useMemo(
    () => new Map((report.relics ?? []).map((r) => [r.frameIndex, r])),
    [report.relics],
  );

  const eventTypes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ev of report.events ?? []) {
      counts.set(ev.type, (counts.get(ev.type) ?? 0) + 1);
    }
    return [...counts.entries()];
  }, [report.events]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const events = report.events ?? [];
    return events.filter((ev) => {
      if (typeFilter !== 'all' && ev.type !== typeFilter) return false;
      if (!q) return true;
      const selectionText = ev.eventSelection
        ? `${ev.eventSelection.skillName ?? ''} ${ev.eventSelection.selectedName ?? ''} ${(ev.eventSelection.options ?? [])
            .map((o) => `${o.name} ${o.description ?? ''}`)
            .join(' ')}`
        : '';
      return `${ev.frameIndex} ${ev.roundText ?? ''} ${ev.playerName ?? ''} ${ev.type} ${ev.title ?? ''} ${ev.description ?? ''} ${selectionText}`
        .toLowerCase()
        .includes(q);
    });
  }, [query, report.events, typeFilter]);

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
          <div className="timeline-filter-left">
            <span style={{ fontSize: 13, color: 'var(--gp-text-sub)' }}>
              共筛选出 {filtered.length.toLocaleString()} 条事件记录
            </span>
            {eventTypes.length > 1 ? (
              <div className="timeline-type-pills" role="group" aria-label={ts('事件类型筛选')}>
                <button
                  type="button"
                  className={`timeline-type-pill${typeFilter === 'all' ? ' active' : ''}`}
                  onClick={() => setTypeFilter('all')}
                >
                  {ts('全部')} ({(report.events ?? []).length})
                </button>
                {eventTypes.map(([type, count]) => (
                  <button
                    key={type}
                    type="button"
                    className={`timeline-type-pill${typeFilter === type ? ' active' : ''}`}
                    onClick={() => setTypeFilter((prev) => (prev === type ? 'all' : type))}
                  >
                    {ts(type)} ({count})
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <input
            type="search"
            className="table-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={ts('按玩家、回合、技能或事件名搜索...')}
            aria-label={ts('按玩家、回合、技能或事件名搜索...')}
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
                    const eventSelection = ev.eventSelection;
                    return (
                      <div
                        key={`${ev.frameIndex}-${idx}`}
                        className={`timeline-event-row${eventSelection ? ' is-skill-choice' : ''}`}
                      >
                        <span className="timeline-frame-id">#{ev.frameIndex}</span>
                        <span
                          className={`replay-badge ${
                            eventSelection ? 'skill' : ev.type === '击败' ? 'update' : 'notice'
                          }`}
                        >
                          {ev.type}
                        </span>
                        <strong className="timeline-player-name">{ev.playerName || ts('系统')}</strong>
                        <div className="timeline-event-body">
                          <div className="timeline-event-text">{ev.description || ev.title}</div>
                          {ev.type === '筹码' && relicItems?.length ? (
                            <div style={{ marginTop: 6 }}>
                              <RelicList relics={relicItems} />
                            </div>
                          ) : null}
                          {eventSelection?.options?.length ? (
                            <div className="timeline-event-choice-grid">
                              {eventSelection.options.map((opt, optIdx) => {
                                const isSelected =
                                  Boolean(opt.selected) ||
                                  (eventSelection.selectedId > 0 && opt.id === eventSelection.selectedId);
                                return (
                                  <div
                                    key={`${opt.id}-${optIdx}`}
                                    className={`timeline-event-choice-card${isSelected ? ' selected' : ''}`}
                                  >
                                    {opt.image ? (
                                      <img
                                        src={opt.image}
                                        alt=""
                                        className="timeline-event-choice-img"
                                        loading="lazy"
                                        onError={(e) => {
                                          e.currentTarget.hidden = true;
                                        }}
                                      />
                                    ) : null}
                                    <div className="timeline-event-choice-info">
                                      <div className="timeline-event-choice-head">
                                        <strong>{opt.name}</strong>
                                        <span className={`timeline-choice-tag${isSelected ? ' chosen' : ''}`}>
                                          {isSelected ? (
                                            <>
                                              <CheckIcon style={{ width: 12, height: 12 }} />
                                              {ts('已选择触发')}
                                            </>
                                          ) : (
                                            ts('未选择')
                                          )}
                                        </span>
                                      </div>
                                      {opt.description ? (
                                        <p className="timeline-event-choice-desc">{opt.description}</p>
                                      ) : null}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : null}
                        </div>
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
