import { useEffect, useMemo, useRef, useState } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { CheckIcon } from '@/ui/icons';
import { RelicList, fmtNum } from '../replayHelpers';
import {
  type ReplayFrameSummary,
  type ReplayPlayer,
  type ReplayRelicItem,
  type ReplayTimelineEvent,
  type ReplayTimelineSnapshot,
  type ReplayTimelineSpan,
  useReplaysStore,
} from '../replaysStore';
import {
  type TimelineAssetLookup,
  computeSnapshotDiff,
  getCategoryMeta,
  resolveEventIcon,
  resolveLegacyRelicsForEvent,
} from './timelineModel';

export type InspectorTabId = 'summary' | 'events' | 'snapshot' | 'frames';

interface TimelineInspectorProps {
  focusStart: number;
  focusEnd: number;
  focusLabel: string;
  selectedSpan: ReplayTimelineSpan | null;
  selectedEvent: ReplayTimelineEvent | null;
  allEvents: ReplayTimelineEvent[];
  snapshots: ReplayTimelineSnapshot[];
  players: ReplayPlayer[];
  rawFrames: ReplayFrameSummary[];
  assetLookup: TimelineAssetLookup;
  showAllFrames: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  canPrevSpan: boolean;
  canNextSpan: boolean;
  onPrevSpan: () => void;
  onNextSpan: () => void;
  onZoomToFocus: () => void;
  onClearFocus: () => void;
  onSelectEvent: (ev: ReplayTimelineEvent) => void;
}

export function TimelineInspector({
  focusStart,
  focusEnd,
  focusLabel,
  selectedSpan,
  selectedEvent,
  allEvents,
  snapshots,
  players,
  rawFrames,
  assetLookup,
  showAllFrames,
  collapsed,
  onToggleCollapse,
  canPrevSpan,
  canNextSpan,
  onPrevSpan,
  onNextSpan,
  onZoomToFocus,
  onClearFocus,
  onSelectEvent,
}: TimelineInspectorProps) {
  const { ts } = useI18n();
  const [activeTab, setActiveTab] = useState<InspectorTabId>('events');
  const [frameQuery, setFrameQuery] = useState('');
  const eventRowRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const selectedFrame = useReplaysStore((s) => s.selectedFrame);
  const frameDetail = useReplaysStore((s) => s.frameDetail);
  const frameLoading = useReplaysStore((s) => s.frameLoading);
  const setSelectedFrame = useReplaysStore((s) => s.setSelectedFrame);

  // Switch automatically to Events when clicking a specific dot
  useEffect(() => {
    if (selectedEvent && activeTab !== 'events') {
      setActiveTab('events');
    }
  }, [selectedEvent]);

  // Scroll selected event row into view smoothly inside drawer
  useEffect(() => {
    if (!selectedEvent || activeTab !== 'events') return;
    const node = eventRowRefs.current.get(selectedEvent.id);
    if (node && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ block: 'nearest', container: 'nearest' } as ScrollIntoViewOptions);
    }
  }, [activeTab, selectedEvent]);

  const eventsInFocus = useMemo(() => {
    const out: ReplayTimelineEvent[] = [];
    for (const ev of allEvents) {
      if (ev.frameIndex < focusStart || ev.frameIndex > focusEnd) continue;
      if (!showAllFrames && ev.isRoutine && ev.id !== selectedEvent?.id) continue;
      out.push(ev);
    }
    return out;
  }, [allEvents, focusEnd, focusStart, selectedEvent?.id, showAllFrames]);

  const summary = useMemo(() => {
    const counts = new Map<string, number>();
    const playerImpact = new Map<
      string,
      {
        player: ReplayPlayer;
        damage: number;
        effectiveDamage: number;
        taken: number;
        heal: number;
        goldDelta: number;
        transferIn: number;
        kills: number;
        deaths: number;
      }
    >();
    const ensureImpact = (pid: string | number) => {
      const key = String(pid);
      const p = assetLookup.playerById.get(key);
      if (!p) return null;
      let cur = playerImpact.get(key);
      if (!cur) {
        cur = {
          player: p,
          damage: 0,
          effectiveDamage: 0,
          taken: 0,
          heal: 0,
          goldDelta: 0,
          transferIn: 0,
          kills: 0,
          deaths: 0,
        };
        playerImpact.set(key, cur);
      }
      return cur;
    };

    const involvedRelics: ReplayRelicItem[] = [];
    const seenRelicIds = new Set<number>();
    const involvedMonsters: Array<{ heroId: number; name: string; image?: string }> = [];
    const seenMonsters = new Set<number>();

    for (const ev of eventsInFocus) {
      if (!ev.isRoutine) {
        counts.set(ev.category, (counts.get(ev.category) ?? 0) + 1);
      }
      const imp = ensureImpact(ev.playerId);
      if (imp) {
        imp.damage += ev.damageDealt ?? 0;
        imp.effectiveDamage += ev.effectiveDamageDealt ?? 0;
        imp.heal += ev.healAmount ?? 0;
        imp.goldDelta += ev.goldDelta ?? 0;
        imp.transferIn += ev.transferAmount ?? 0;
        if (ev.category === 'kill') imp.kills += 1;
        if (ev.category === 'death') imp.deaths += 1;
      }
      if ((ev.damageTaken ?? 0) > 0) {
        const victim =
          (ev.damageDealt ?? 0) > 0 && ev.targetId
            ? ensureImpact(ev.targetId)
            : ensureImpact(ev.playerId);
        if (victim) victim.taken += ev.damageTaken ?? 0;
      }
      if (ev.relicId && ev.relicId > 0 && !seenRelicIds.has(ev.relicId)) {
        seenRelicIds.add(ev.relicId);
        const r = assetLookup.relicById.get(ev.relicId);
        if (r) involvedRelics.push(r);
      }
      if (ev.targetHeroId && ev.targetHeroId > 0 && !seenMonsters.has(ev.targetHeroId)) {
        seenMonsters.add(ev.targetHeroId);
        const m = assetLookup.monsterByHeroId.get(ev.targetHeroId);
        if (m) involvedMonsters.push({ heroId: ev.targetHeroId, name: m.name, image: m.image });
      }
    }

    const totalCategorized = [...counts.values()].reduce((s, v) => s + v, 0);
    const breakdown = [...counts.entries()]
      .map(([cat, count]) => ({
        category: cat,
        count,
        pct: totalCategorized > 0 ? (count / totalCategorized) * 100 : 0,
        meta: getCategoryMeta(cat),
      }))
      .sort((a, b) => b.count - a.count);

    return {
      totalEvents: eventsInFocus.length,
      breakdown,
      impacts: [...playerImpact.values()].filter(
        (x) =>
          x.damage ||
          x.effectiveDamage ||
          x.taken ||
          x.heal ||
          x.goldDelta ||
          x.transferIn ||
          x.kills ||
          x.deaths,
      ),
      involvedRelics,
      involvedMonsters,
    };
  }, [assetLookup, eventsInFocus]);

  const snapshotDiff = useMemo(
    () => computeSnapshotDiff(snapshots, players, focusStart, focusEnd),
    [focusEnd, focusStart, players, snapshots],
  );

  const framesInFocus = useMemo(() => {
    const q = frameQuery.trim().toLowerCase();
    const list = rawFrames.filter((f) => f.index >= focusStart && f.index <= focusEnd);
    if (!q) return list.slice(0, 500);
    return list
      .filter((f) => `${f.index} ${f.cmdId} ${f.messageName}`.toLowerCase().includes(q))
      .slice(0, 500);
  }, [focusEnd, focusStart, frameQuery, rawFrames]);

  const spanFrames = Math.max(1, focusEnd - focusStart + 1);
  const ownerPlayer = selectedSpan
    ? assetLookup.playerById.get(String(selectedSpan.playerId))
    : selectedEvent
      ? assetLookup.playerById.get(String(selectedEvent.playerId))
      : undefined;

  const tabs: Array<{ id: InspectorTabId; label: string; count?: number }> = [
    { id: 'events', label: ts('战局事件流'), count: eventsInFocus.length },
    { id: 'summary', label: ts('片段摘要') },
    { id: 'snapshot', label: ts('快照状态对比') },
    { id: 'frames', label: ts('底层协议帧'), count: framesInFocus.length },
  ];

  return (
    <section
      className={`tl-inspector${collapsed ? ' collapsed' : ''}`}
      aria-label={ts('选中片段详情面板')}
    >
      <div className="tl-inspector-head">
        <div className="tl-inspector-context">
          {ownerPlayer?.avatar ? (
            <img
              src={ownerPlayer.avatar}
              alt=""
              className="tl-inspector-avatar"
              onError={(e) => {
                e.currentTarget.hidden = true;
              }}
            />
          ) : null}
          <div className="tl-inspector-title-wrap">
            <div className="tl-inspector-title-row">
              <strong>{focusLabel}</strong>
              <span className="tl-focus-range-badge">
                #{focusStart} ~ #{focusEnd} · {spanFrames.toLocaleString()} {ts('帧')}
              </span>
              {selectedSpan?.timerSeconds ? (
                <span className="tl-timer-badge">⏱ {selectedSpan.timerSeconds}s</span>
              ) : null}
            </div>
            {!collapsed && selectedSpan?.subtitle ? (
              <span className="tl-inspector-sub">{selectedSpan.subtitle}</span>
            ) : null}
          </div>
        </div>

        <div className="tl-inspector-actions">
          <button
            type="button"
            className="tl-mini-btn"
            disabled={!canPrevSpan}
            onClick={onPrevSpan}
            title={ts('上一个行动片段')}
          >
            ‹ {ts('上一段')}
          </button>
          <button
            type="button"
            className="tl-mini-btn"
            disabled={!canNextSpan}
            onClick={onNextSpan}
            title={ts('下一个行动片段')}
          >
            {ts('下一段')} ›
          </button>
          <button type="button" className="tl-mini-btn" onClick={onZoomToFocus}>
            {ts('视野定位到此段')}
          </button>
          <button type="button" className="tl-mini-btn" onClick={onClearFocus}>
            {ts('全盘整局')}
          </button>
          <button
            type="button"
            className="tl-mini-btn tl-collapse-btn"
            aria-expanded={!collapsed}
            onClick={onToggleCollapse}
            title={collapsed ? ts('展开底部详情面板') : ts('收起底部详情面板')}
          >
            {collapsed ? `▴ ${ts('展开详情')}` : `▾ ${ts('收起详情')}`}
          </button>
        </div>
      </div>

      {!collapsed ? (
        <>
          <div className="tl-inspector-tabs-bar" role="tablist" aria-label={ts('详情视图切换')}>
        {tabs.map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`tl-tab-${tab.id}`}
              aria-selected={isSelected}
              className="tl-inspector-tab"
              onClick={() => setActiveTab(tab.id)}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' ? (
                <span className="tl-tab-count">{tab.count}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Tab Panel 1: Chronological Game-Term Event Stream */}
      <div
        role="tabpanel"
        aria-labelledby="tl-tab-events"
        hidden={activeTab !== 'events'}
        className="tl-inspector-panel"
      >
        <div className="tl-inspector-scroll">
          {eventsInFocus.length ? (
            <div className="tl-event-stream">
              {eventsInFocus.map((ev) => {
                const meta = getCategoryMeta(ev.category);
                const actor = assetLookup.playerById.get(String(ev.playerId));
                const targetPlayer = ev.targetId
                  ? assetLookup.playerById.get(String(ev.targetId))
                  : undefined;
                const iconUrl = resolveEventIcon(ev, assetLookup);
                const isSelected = selectedEvent?.id === ev.id;
                const legacyChoice = assetLookup.legacyEventSelectionByFrame.get(ev.frameIndex)?.eventSelection;
                const legacyRelics = resolveLegacyRelicsForEvent(ev, assetLookup);

                return (
                  <div
                    key={ev.id}
                    ref={(node) => {
                      if (node) eventRowRefs.current.set(ev.id, node);
                      else eventRowRefs.current.delete(ev.id);
                    }}
                    className={`tl-event-card${isSelected ? ' selected' : ''}${ev.isRoutine ? ' routine' : ''}`}
                    style={{ borderLeftColor: meta.color }}
                    onClick={() => onSelectEvent(ev)}
                  >
                    <div className="tl-event-meta-col">
                      <span className="tl-event-frame">#{ev.frameIndex}</span>
                      {ev.round > 0 ? <span className="tl-event-round">R{ev.round}</span> : null}
                      <span
                        className="tl-event-cat-pill"
                        style={{ color: meta.color, background: meta.bg, borderColor: meta.border }}
                      >
                        {meta.label}
                      </span>
                    </div>

                    {actor?.avatar ? (
                      <img
                        src={actor.avatar}
                        alt=""
                        className="tl-event-actor-avatar"
                        onError={(e) => {
                          e.currentTarget.hidden = true;
                        }}
                      />
                    ) : (
                      <div className="tl-event-actor-avatar fallback">
                        {(ev.playerName || '系').slice(0, 1)}
                      </div>
                    )}

                    <div className="tl-event-content">
                      <div className="tl-event-title-line">
                        <strong className="tl-event-actor">{ev.playerName || ts('系统')}</strong>
                        <span className="tl-event-title">{ev.title}</span>

                        {(ev.damageDealt ?? 0) > 0 ? (
                          <span className="tl-delta-pill dmg">
                            -{ev.damageDealt} 伤
                            {(ev.effectiveDamageDealt ?? 0) > 0 &&
                            ev.effectiveDamageDealt !== ev.damageDealt
                              ? `（有效 ${ev.effectiveDamageDealt}）`
                              : ''}
                          </span>
                        ) : null}
                        {(ev.healAmount ?? 0) > 0 ? (
                          <span className="tl-delta-pill heal">+{ev.healAmount} HP</span>
                        ) : null}
                        {(ev.transferAmount ?? 0) > 0 ? (
                          <span className="tl-delta-pill gold">收到转账 +{ev.transferAmount}</span>
                        ) : (ev.goldDelta ?? 0) !== 0 ? (
                          <span className="tl-delta-pill gold">
                            {(ev.goldDelta ?? 0) > 0 ? `+${ev.goldDelta}` : ev.goldDelta} 星币
                          </span>
                        ) : null}
                        {ev.diceValues?.length ? (
                          <span className="tl-delta-pill dice">
                            🎲 [{ev.diceValues.join(' + ')}]
                          </span>
                        ) : null}
                      </div>

                      <p className="tl-event-detail">{ev.detail}</p>

                      {ev.category === 'relic' && legacyRelics?.length ? (
                        <div className="tl-event-inline-relics">
                          <RelicList relics={legacyRelics} />
                        </div>
                      ) : null}

                      {legacyChoice?.options?.length ? (
                        <div className="timeline-event-choice-grid" style={{ marginTop: 8 }}>
                          {legacyChoice.options.map((opt, idx) => {
                            const chosen =
                              Boolean(opt.selected) ||
                              (legacyChoice.selectedId > 0 && opt.id === legacyChoice.selectedId);
                            return (
                              <div
                                key={`${opt.id}-${idx}`}
                                className={`timeline-event-choice-card${chosen ? ' selected' : ''}`}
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
                                    <span className={`timeline-choice-tag${chosen ? ' chosen' : ''}`}>
                                      {chosen ? (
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

                    <div className="tl-event-assets-col">
                      {targetPlayer?.avatar ? (
                        <img
                          src={targetPlayer.avatar}
                          alt=""
                          className="tl-event-target-img"
                          title={targetPlayer.heroName || targetPlayer.nickname}
                          onError={(e) => {
                            e.currentTarget.hidden = true;
                          }}
                        />
                      ) : iconUrl ? (
                        <img
                          src={iconUrl}
                          alt=""
                          className="tl-event-target-img"
                          onError={(e) => {
                            e.currentTarget.hidden = true;
                          }}
                        />
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="tl-empty-hint">{ts('该帧区间内暂无匹配事件（可勾选「显示系统同步帧」或放宽筛选）')}</div>
          )}
        </div>
      </div>

      {/* Tab Panel 2: Summary Breakdown & Match Deltas */}
      <div
        role="tabpanel"
        aria-labelledby="tl-tab-summary"
        hidden={activeTab !== 'summary'}
        className="tl-inspector-panel"
      >
        <div className="tl-inspector-scroll">
          <div className="tl-summary-grid">
            <div className="tl-summary-card">
              <h4>{ts('片段行为占比分布')}</h4>
              {summary.breakdown.length ? (
                <>
                  <div className="tl-stacked-bar">
                    {summary.breakdown.map((b) => (
                      <span
                        key={b.category}
                        style={{ width: `${Math.max(2, b.pct)}%`, background: b.meta.color }}
                        title={`${b.meta.label}: ${b.count} 次 (${b.pct.toFixed(1)}%)`}
                      />
                    ))}
                  </div>
                  <div className="tl-breakdown-list">
                    {summary.breakdown.map((b) => (
                      <div key={b.category} className="tl-breakdown-row">
                        <span className="tl-breakdown-dot" style={{ background: b.meta.color }} />
                        <span className="tl-breakdown-name">{b.meta.label}</span>
                        <strong>{b.count} 次</strong>
                        <span className="tl-breakdown-pct">{b.pct.toFixed(1)}%</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <p className="tl-empty-inline">{ts('当前区间无核心行为')}</p>
              )}
            </div>

            <div className="tl-summary-card">
              <h4>{ts('片段战果与收支汇总')}</h4>
              {summary.impacts.length ? (
                <div className="tl-impact-list">
                  {summary.impacts.map((imp) => (
                    <div key={String(imp.player.id)} className="tl-impact-row">
                      {imp.player.avatar ? (
                        <img
                          src={imp.player.avatar}
                          alt=""
                          className="tl-impact-avatar"
                          onError={(e) => {
                            e.currentTarget.hidden = true;
                          }}
                        />
                      ) : null}
                      <div className="tl-impact-info">
                        <strong>{imp.player.heroName || imp.player.nickname}</strong>
                        <div className="tl-impact-pills">
                          {imp.damage > 0 ? (
                            <span className="tl-delta-pill dmg">
                              输出 {imp.damage}（有效 {imp.effectiveDamage}）
                            </span>
                          ) : null}
                          {imp.taken > 0 ? (
                            <span className="tl-delta-pill dmg">承伤 {imp.taken}</span>
                          ) : null}
                          {imp.heal > 0 ? (
                            <span className="tl-delta-pill heal">治疗 +{imp.heal}</span>
                          ) : null}
                          {imp.transferIn > 0 ? (
                            <span className="tl-delta-pill gold">收转账 +{imp.transferIn}</span>
                          ) : null}
                          {imp.goldDelta !== 0 ? (
                            <span className="tl-delta-pill gold">
                              星币 {imp.goldDelta > 0 ? `+${imp.goldDelta}` : imp.goldDelta}
                            </span>
                          ) : null}
                          {imp.kills > 0 ? (
                            <span className="tl-delta-pill dmg">击败 ×{imp.kills}</span>
                          ) : null}
                          {imp.deaths > 0 ? (
                            <span className="tl-delta-pill dmg">倒地 ×{imp.deaths}</span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="tl-empty-inline">{ts('本区间未产生直接伤害或经济变动')}</p>
              )}
            </div>

            {(summary.involvedRelics.length > 0 || summary.involvedMonsters.length > 0) ? (
              <div className="tl-summary-card">
                <h4>{ts('本片段出场素材（筹码 / 敌对单位）')}</h4>
                {summary.involvedRelics.length ? (
                  <div style={{ marginBottom: 10 }}>
                    <RelicList relics={summary.involvedRelics} />
                  </div>
                ) : null}
                {summary.involvedMonsters.length ? (
                  <div className="tl-monster-strip">
                    {summary.involvedMonsters.map((m) => (
                      <span key={m.heroId} className="tl-monster-chip">
                        {m.image ? (
                          <img
                            src={m.image}
                            alt=""
                            onError={(e) => {
                              e.currentTarget.hidden = true;
                            }}
                          />
                        ) : null}
                        <span>{m.name}</span>
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Tab Panel 3: Turn Snapshot State Diff */}
      <div
        role="tabpanel"
        aria-labelledby="tl-tab-snapshot"
        hidden={activeTab !== 'snapshot'}
        className="tl-inspector-panel"
      >
        <div className="tl-inspector-scroll">
          {snapshotDiff.rows.length ? (
            <div className="tl-snapshot-wrap">
              <div className="tl-snapshot-banner">
                <span>
                  {ts('对比快照')}：<strong>#{snapshotDiff.beforeFrame}</strong> →{' '}
                  <strong>#{snapshotDiff.afterFrame}</strong>
                </span>
              </div>
              <table className="light-table">
                <thead>
                  <tr>
                    <th scope="col">{ts('玩家 / 角色')}</th>
                    <th scope="col">{ts('生命值')}</th>
                    <th scope="col">{ts('攻击 (含筹码)')}</th>
                    <th scope="col">{ts('防御')}</th>
                    <th scope="col">{ts('星币')}</th>
                    <th scope="col">{ts('手牌 / 筹码')}</th>
                    <th scope="col">{ts('当前落点地块')}</th>
                    <th scope="col">{ts('携带状态')}</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshotDiff.rows.map(({ player, before, after }) => {
                    const b = before;
                    const a = after ?? before;
                    const hpDiff = (a?.hp ?? 0) - (b?.hp ?? 0);
                    const goldDiff = (a?.gold ?? 0) - (b?.gold ?? 0);
                    const atkDiff = (a?.attack ?? 0) - (b?.attack ?? 0);
                    return (
                      <tr key={String(player.id)}>
                        <td>
                          <div className="player-cell">
                            {player.avatar ? (
                              <img
                                src={player.avatar}
                                alt=""
                                className="player-avatar"
                                onError={(e) => {
                                  e.currentTarget.hidden = true;
                                }}
                              />
                            ) : null}
                            <div>
                              <strong>{player.heroName}</strong>
                              <span style={{ display: 'block', fontSize: 11, color: 'var(--gp-text-muted)' }}>
                                {player.nickname}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td>
                          {b?.hp ?? 0} → <strong>{a?.hp ?? 0}</strong>/{a?.maxHp ?? 0}
                          {hpDiff !== 0 ? (
                            <span className={`tl-snap-delta ${hpDiff > 0 ? 'pos' : 'neg'}`}>
                              {hpDiff > 0 ? `+${hpDiff}` : hpDiff}
                            </span>
                          ) : null}
                        </td>
                        <td>
                          <strong>{a?.attack ?? 0}</strong>
                          {(a?.relicAttackBonus ?? 0) > 0 ? (
                            <span style={{ fontSize: 11, color: 'var(--gp-gold)', marginLeft: 4 }}>
                              ({a?.baseAttack}+{a?.relicAttackBonus})
                            </span>
                          ) : null}
                          {atkDiff !== 0 ? (
                            <span className={`tl-snap-delta ${atkDiff > 0 ? 'pos' : 'neg'}`}>
                              {atkDiff > 0 ? `+${atkDiff}` : atkDiff}
                            </span>
                          ) : null}
                        </td>
                        <td>{a?.defense ?? 0}</td>
                        <td>
                          {b?.gold ?? 0} → <strong>{a?.gold ?? 0}</strong>
                          {goldDiff !== 0 ? (
                            <span className={`tl-snap-delta ${goldDiff > 0 ? 'pos' : 'neg'}`}>
                              {goldDiff > 0 ? `+${goldDiff}` : goldDiff}
                            </span>
                          ) : null}
                        </td>
                        <td>
                          {a?.handCardCount ?? 0} 张 · {a?.relicCount ?? 0} 筹码
                        </td>
                        <td>{a?.landName || (a?.nodeId ? `#${a.nodeId}` : '—')}</td>
                        <td>
                          {a?.buffNames?.length ? (
                            <div className="tl-buff-pills">
                              {a.buffNames.slice(0, 4).map((name, i) => (
                                <span key={`${name}-${i}`} className="tl-buff-pill">
                                  {name}
                                </span>
                              ))}
                              {a.buffNames.length > 4 ? (
                                <span className="tl-buff-pill">+{a.buffNames.length - 4}</span>
                              ) : null}
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="tl-empty-hint">{ts('当前回放未包含回合快照状态数据')}</div>
          )}
        </div>
      </div>

      {/* Tab Panel 4: Raw Frames inside Selection */}
      <div
        role="tabpanel"
        aria-labelledby="tl-tab-frames"
        hidden={activeTab !== 'frames'}
        className="tl-inspector-panel"
      >
        <div className="tl-raw-frames-split">
          <div className="tl-raw-list-col">
            <div className="tl-raw-search">
              <input
                type="search"
                className="table-search-input"
                value={frameQuery}
                onChange={(e) => setFrameQuery(e.target.value)}
                placeholder={ts('筛选区间内 CMD / 消息名...')}
              />
            </div>
            <div className="tl-raw-table-scroll">
              <table className="light-table">
                <thead>
                  <tr>
                    <th scope="col">{ts('帧')}</th>
                    <th scope="col">CMD</th>
                    <th scope="col">{ts('消息类型')}</th>
                    <th scope="col">{ts('大小')}</th>
                  </tr>
                </thead>
                <tbody>
                  {framesInFocus.map((f) => (
                    <tr
                      key={f.index}
                      className={`proto-frame-row${selectedFrame === f.index ? ' selected' : ''}`}
                      onClick={() => {
                        setSelectedFrame(f.index);
                        post({ type: 'getFrame', index: f.index });
                      }}
                    >
                      <td>#{f.index}</td>
                      <td>{f.cmdId}</td>
                      <td><strong>{f.messageName}</strong></td>
                      <td>{fmtNum(f.payloadLength)} B</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="tl-raw-detail-col">
            <pre className="proto-detail-pre">
              {frameLoading
                ? ts('正在解码 Protobuf 载荷…')
                : frameDetail
                  ? `#${frameDetail.index} · CMD ${frameDetail.cmdId} (${frameDetail.messageName})\n\n${frameDetail.detail}`
                  : ts('点击左侧任意帧查看完整协议解码内容')}
            </pre>
          </div>
        </div>
      </div>
        </>
      ) : null}
    </section>
  );
}
