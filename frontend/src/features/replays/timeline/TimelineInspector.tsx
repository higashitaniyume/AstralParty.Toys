import { useEffect, useMemo, useRef, useState } from 'react';
import { useSafeVirtualizer } from '@/ui/useSafeVirtualizer';
import { frameWindow } from './timelineIndex';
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
import styles from '../ReplaysTimeline.module.css';
import sharedStyles from '../ReplaysReport.module.css';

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
  const eventsScrollRef = useRef<HTMLDivElement | null>(null);
  const framesScrollRef = useRef<HTMLDivElement | null>(null);

  const selectedFrame = useReplaysStore((s) => s.selectedFrame);
  const frameDetail = useReplaysStore((s) => s.frameDetail);
  const frameLoading = useReplaysStore((s) => s.frameLoading);
  const requestFrame = useReplaysStore((s) => s.requestFrame);

  // Switch automatically to Events when clicking a specific dot
  useEffect(() => {
    if (selectedEvent && activeTab !== 'events') {
      setActiveTab('events');
    }
  }, [selectedEvent]);

  const eventWindow = useMemo(() => frameWindow(allEvents, (ev) => ev.frameIndex), [allEvents]);
  const eventsInFocus = useMemo(
    () => eventWindow(focusStart, focusEnd, (ev) => showAllFrames || !ev.isRoutine || ev.id === selectedEvent?.id),
    [eventWindow, focusEnd, focusStart, selectedEvent?.id, showAllFrames],
  );

  const {
    virtualizer: eventVirtualizer,
    virtualItems: virtualEvents,
    totalSize: eventsTotalSize,
    measureRow: measureEventRow,
  } = useSafeVirtualizer({
    count: eventsInFocus.length,
    getScrollElement: () => eventsScrollRef.current,
    estimateSize: () => 88,
    overscan: 6,
    initialRect: { width: 800, height: 600 },
    getItemKey: (idx) => eventsInFocus[idx]?.id ?? idx,
  });

  // Scroll selected event row into view inside virtualized event stream
  useEffect(() => {
    if (!selectedEvent || activeTab !== 'events') return;
    const idx = eventsInFocus.findIndex((ev) => ev.id === selectedEvent.id);
    if (idx >= 0) {
      try {
        eventVirtualizer.scrollToIndex(idx, { align: 'auto' });
      } catch {
        // jsdom scroll element may omit scrollTo
      }
    }
  }, [activeTab, eventVirtualizer, eventsInFocus, selectedEvent]);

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

  const rawWindow = useMemo(() => frameWindow(rawFrames, (f) => f.index), [rawFrames]);
  const framesInFocus = useMemo(() => {
    const q = frameQuery.trim().toLowerCase();
    return rawWindow(
      focusStart,
      focusEnd,
      (f) =>
        f.index >= focusStart &&
        f.index <= focusEnd &&
        (!q || `${f.index} ${f.cmdId} ${f.messageName}`.toLowerCase().includes(q)),
    );
  }, [focusEnd, focusStart, frameQuery, rawWindow]);

  const {
    virtualItems: virtualFrames,
    totalSize: framesTotalSize,
  } = useSafeVirtualizer({
    count: framesInFocus.length,
    getScrollElement: () => framesScrollRef.current,
    estimateSize: () => 31,
    overscan: 8,
    initialRect: { width: 520, height: 420 },
    getItemKey: (idx) => framesInFocus[idx]?.index ?? idx,
  });

  const framePadTop = virtualFrames.length > 0 ? virtualFrames[0]!.start : 0;
  const framePadBottom =
    virtualFrames.length > 0
      ? Math.max(0, framesTotalSize - virtualFrames[virtualFrames.length - 1]!.end)
      : 0;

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
      className={`${styles.tlInspector}${collapsed ? ` ${styles.collapsed}` : ''}`}
      aria-label={ts('选中片段详情面板')}
    >
      <div className={styles.tlInspectorHead}>
        <div className={styles.tlInspectorContext}>
          {ownerPlayer?.avatar ? (
            <img
              src={ownerPlayer.avatar}
              alt=""
              loading="lazy"
              decoding="async"
              className={styles.tlInspectorAvatar}
              onError={(e) => {
                e.currentTarget.hidden = true;
              }}
            />
          ) : null}
          <div className={styles.tlInspectorTitleWrap}>
            <div className={styles.tlInspectorTitleRow}>
              <strong>{focusLabel}</strong>
              <span className={styles.tlFocusRangeBadge}>
                #{focusStart} ~ #{focusEnd} · {spanFrames.toLocaleString()} {ts('帧')}
              </span>
              {selectedSpan?.timerSeconds ? (
                <span className={styles.tlTimerBadge}>⏱ {selectedSpan.timerSeconds}s</span>
              ) : null}
            </div>
            {!collapsed && selectedSpan?.subtitle ? (
              <span className={styles.tlInspectorSub}>{selectedSpan.subtitle}</span>
            ) : null}
          </div>
        </div>

        <div className={styles.tlInspectorActions}>
          <button
            type="button"
            className={styles.tlMiniBtn}
            disabled={!canPrevSpan}
            onClick={onPrevSpan}
            title={ts('上一个行动片段')}
          >
            ‹ {ts('上一段')}
          </button>
          <button
            type="button"
            className={styles.tlMiniBtn}
            disabled={!canNextSpan}
            onClick={onNextSpan}
            title={ts('下一个行动片段')}
          >
            {ts('下一段')} ›
          </button>
          <button type="button" className={styles.tlMiniBtn} onClick={onZoomToFocus}>
            {ts('视野定位到此段')}
          </button>
          <button type="button" className={styles.tlMiniBtn} onClick={onClearFocus}>
            {ts('全盘整局')}
          </button>
          <button
            type="button"
            className={`${styles.tlMiniBtn} ${styles.tlCollapseBtn}`}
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
          <div className={styles.tlInspectorTabsBar} role="tablist" aria-label={ts('详情视图切换')}>
            {tabs.map((tab) => {
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`tl-tab-${tab.id}`}
                  aria-selected={isSelected}
                  className={styles.tlInspectorTab}
                  onClick={() => setActiveTab(tab.id)}
                >
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' ? (
                    <span className={styles.tlTabCount}>{tab.count}</span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Tab Panel 1: Chronological Game-Term Event Stream (Virtualized) */}
          <div
            role="tabpanel"
            aria-labelledby="tl-tab-events"
            hidden={activeTab !== 'events'}
            className={styles.tlInspectorPanel}
          >
            <div ref={eventsScrollRef} className={styles.tlInspectorScroll}>
              {eventsInFocus.length ? (
                <div
                  className={styles.tlEventStream}
                  style={{ height: eventsTotalSize, position: 'relative' }}
                >
                  {virtualEvents.map((vRow) => {
                    const ev = eventsInFocus[vRow.index]!;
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
                        key={vRow.key}
                        data-index={vRow.index}
                        ref={measureEventRow}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          transform: `translateY(${vRow.start}px)`,
                          paddingBottom: 7,
                          boxSizing: 'border-box',
                        }}
                      >
                        <div
                          className={`${sharedStyles.tlEventCard}${isSelected ? ` ${sharedStyles.selected}` : ''}${ev.isRoutine ? ` ${sharedStyles.routine}` : ''}`}
                          style={{ borderLeftColor: meta.color }}
                          onClick={() => onSelectEvent(ev)}
                        >
                          <div className={styles.tlEventMetaCol}>
                            <span className={styles.tlEventFrame}>#{ev.frameIndex}</span>
                            {ev.round > 0 ? <span className={styles.tlEventRound}>R{ev.round}</span> : null}
                            <span
                              className={styles.tlEventCatPill}
                              style={{ color: meta.color, background: meta.bg, borderColor: meta.border }}
                            >
                              {meta.label}
                            </span>
                          </div>

                          {actor?.avatar ? (
                            <img
                              src={actor.avatar}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              className={sharedStyles.tlEventActorAvatar}
                              onError={(e) => {
                                e.currentTarget.hidden = true;
                              }}
                            />
                          ) : (
                            <div className={`${sharedStyles.tlEventActorAvatar} ${sharedStyles.fallback}`}>
                              {(ev.playerName || '系').slice(0, 1)}
                            </div>
                          )}

                          <div className={styles.tlEventContent}>
                            <div className={styles.tlEventTitleLine}>
                              <strong className={styles.tlEventActor}>{ev.playerName || ts('系统')}</strong>
                              <span className={styles.tlEventTitle}>{ev.title}</span>

                              {(ev.damageDealt ?? 0) > 0 ? (
                                <span className={`${sharedStyles.tlDeltaPill} ${sharedStyles.dmg}`}>
                                  -{ev.damageDealt} 伤
                                  {(ev.effectiveDamageDealt ?? 0) > 0 &&
                                  ev.effectiveDamageDealt !== ev.damageDealt
                                    ? `（有效 ${ev.effectiveDamageDealt}）`
                                    : ''}
                                </span>
                              ) : null}
                              {(ev.healAmount ?? 0) > 0 ? (
                                <span className={`${sharedStyles.tlDeltaPill} ${sharedStyles.heal}`}>+{ev.healAmount} HP</span>
                              ) : null}
                              {(ev.transferAmount ?? 0) > 0 ? (
                                <span className={`${sharedStyles.tlDeltaPill} ${sharedStyles.gold}`}>收到转账 +{ev.transferAmount}</span>
                              ) : (ev.goldDelta ?? 0) !== 0 ? (
                                <span className={`${sharedStyles.tlDeltaPill} ${sharedStyles.gold}`}>
                                  {(ev.goldDelta ?? 0) > 0 ? `+${ev.goldDelta}` : ev.goldDelta} 星币
                                </span>
                              ) : null}
                              {ev.diceValues?.length ? (
                                <span className={`${sharedStyles.tlDeltaPill} ${sharedStyles.dice}`}>
                                  🎲 [{ev.diceValues.join(' + ')}]
                                </span>
                              ) : null}
                            </div>

                            <p className={styles.tlEventDetail}>{ev.detail}</p>

                            {ev.category === 'relic' && legacyRelics?.length ? (
                              <div className={styles.tlEventInlineRelics}>
                                <RelicList relics={legacyRelics} />
                              </div>
                            ) : null}

                            {legacyChoice?.options?.length ? (
                              <div className={styles.timelineEventChoiceGrid} style={{ marginTop: 8 }}>
                                {legacyChoice.options.map((opt, idx) => {
                                  const chosen =
                                    Boolean(opt.selected) ||
                                    (legacyChoice.selectedId > 0 && opt.id === legacyChoice.selectedId);
                                  return (
                                    <div
                                      key={`${opt.id}-${idx}`}
                                      className={`${sharedStyles.timelineEventChoiceCard}${chosen ? ` ${sharedStyles.selected}` : ''}`}
                                    >
                                      {opt.image ? (
                                        <img
                                          src={opt.image}
                                          alt=""
                                          className={styles.timelineEventChoiceImg}
                                          loading="lazy"
                                          decoding="async"
                                          onError={(e) => {
                                            e.currentTarget.hidden = true;
                                          }}
                                        />
                                      ) : null}
                                      <div className={styles.timelineEventChoiceInfo}>
                                        <div className={sharedStyles.timelineEventChoiceHead}>
                                          <strong>{opt.name}</strong>
                                          <span className={`${styles.timelineChoiceTag}${chosen ? ` ${styles.chosen}` : ''}`}>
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
                                          <p className={styles.timelineEventChoiceDesc}>{opt.description}</p>
                                        ) : null}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : null}
                          </div>

                          <div className={styles.tlEventAssetsCol}>
                            {targetPlayer?.avatar ? (
                              <img
                                src={targetPlayer.avatar}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                className={styles.tlEventTargetImg}
                                title={targetPlayer.heroName || targetPlayer.nickname}
                                onError={(e) => {
                                  e.currentTarget.hidden = true;
                                }}
                              />
                            ) : iconUrl ? (
                              <img
                                src={iconUrl}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                className={styles.tlEventTargetImg}
                                onError={(e) => {
                                  e.currentTarget.hidden = true;
                                }}
                              />
                            ) : null}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className={styles.tlEmptyHint}>{ts('该帧区间内暂无匹配事件（可勾选「显示系统同步帧」或放宽筛选）')}</div>
              )}
            </div>
          </div>

          {/* Tab Panel 2: Summary Breakdown & Match Deltas */}
          <div
            role="tabpanel"
            aria-labelledby="tl-tab-summary"
            hidden={activeTab !== 'summary'}
            className={styles.tlInspectorPanel}
          >
            <div className={styles.tlInspectorScroll}>
              <div className={styles.tlSummaryGrid}>
                <div className={styles.tlSummaryCard}>
                  <h4>{ts('片段行为占比分布')}</h4>
                  {summary.breakdown.length ? (
                    <>
                      <div className={styles.tlStackedBar}>
                        {summary.breakdown.map((b) => (
                          <span
                            key={b.category}
                            style={{ width: `${Math.max(2, b.pct)}%`, background: b.meta.color }}
                            title={`${b.meta.label}: ${b.count} 次 (${b.pct.toFixed(1)}%)`}
                          />
                        ))}
                      </div>
                      <div className={styles.tlBreakdownList}>
                        {summary.breakdown.map((b) => (
                          <div key={b.category} className={styles.tlBreakdownRow}>
                            <span className={styles.tlBreakdownDot} style={{ background: b.meta.color }} />
                            <span className={styles.tlBreakdownName}>{b.meta.label}</span>
                            <strong>{b.count} 次</strong>
                            <span className={styles.tlBreakdownPct}>{b.pct.toFixed(1)}%</span>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className={styles.tlEmptyInline}>{ts('当前区间无核心行为')}</p>
                  )}
                </div>

                <div className={styles.tlSummaryCard}>
                  <h4>{ts('片段战果与收支汇总')}</h4>
                  {summary.impacts.length ? (
                    <div className={styles.tlImpactList}>
                      {summary.impacts.map((imp) => (
                        <div key={String(imp.player.id)} className={styles.tlImpactRow}>
                          {imp.player.avatar ? (
                            <img
                              src={imp.player.avatar}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              className={styles.tlImpactAvatar}
                              onError={(e) => {
                                e.currentTarget.hidden = true;
                              }}
                            />
                          ) : null}
                          <div className={styles.tlImpactInfo}>
                            <strong>{imp.player.heroName || imp.player.nickname}</strong>
                            <div className={styles.tlImpactPills}>
                              {imp.damage > 0 ? (
                                <span className={`${sharedStyles.tlDeltaPill} ${sharedStyles.dmg}`}>
                                  输出 {imp.damage}（有效 {imp.effectiveDamage}）
                                </span>
                              ) : null}
                              {imp.taken > 0 ? (
                                <span className={`${sharedStyles.tlDeltaPill} ${sharedStyles.dmg}`}>承伤 {imp.taken}</span>
                              ) : null}
                              {imp.heal > 0 ? (
                                <span className={`${sharedStyles.tlDeltaPill} ${sharedStyles.heal}`}>治疗 +{imp.heal}</span>
                              ) : null}
                              {imp.transferIn > 0 ? (
                                <span className={`${sharedStyles.tlDeltaPill} ${sharedStyles.gold}`}>收转账 +{imp.transferIn}</span>
                              ) : null}
                              {imp.goldDelta !== 0 ? (
                                <span className={`${sharedStyles.tlDeltaPill} ${sharedStyles.gold}`}>
                                  星币 {imp.goldDelta > 0 ? `+${imp.goldDelta}` : imp.goldDelta}
                                </span>
                              ) : null}
                              {imp.kills > 0 ? (
                                <span className={`${sharedStyles.tlDeltaPill} ${sharedStyles.dmg}`}>击败 ×{imp.kills}</span>
                              ) : null}
                              {imp.deaths > 0 ? (
                                <span className={`${sharedStyles.tlDeltaPill} ${sharedStyles.dmg}`}>倒地 ×{imp.deaths}</span>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className={styles.tlEmptyInline}>{ts('本区间未产生直接伤害或经济变动')}</p>
                  )}
                </div>

                {(summary.involvedRelics.length > 0 || summary.involvedMonsters.length > 0) ? (
                  <div className={styles.tlSummaryCard}>
                    <h4>{ts('本片段出场素材（筹码 / 敌对单位）')}</h4>
                    {summary.involvedRelics.length ? (
                      <div style={{ marginBottom: 10 }}>
                        <RelicList relics={summary.involvedRelics} />
                      </div>
                    ) : null}
                    {summary.involvedMonsters.length ? (
                      <div className={styles.tlMonsterStrip}>
                        {summary.involvedMonsters.map((m) => (
                          <span key={m.heroId} className={styles.tlMonsterChip}>
                            {m.image ? (
                              <img
                                src={m.image}
                                alt=""
                                loading="lazy"
                                decoding="async"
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
            className={styles.tlInspectorPanel}
          >
            <div className={styles.tlInspectorScroll}>
              {snapshotDiff.rows.length ? (
                <div className="tl-snapshot-wrap">
                  <div className={styles.tlSnapshotBanner}>
                    <span>
                      {ts('对比快照')}：<strong>#{snapshotDiff.beforeFrame}</strong> →{' '}
                      <strong>#{snapshotDiff.afterFrame}</strong>
                    </span>
                  </div>
                  <table className={sharedStyles.lightTable}>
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
                                    loading="lazy"
                                    decoding="async"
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
                                <span className={`${styles.tlSnapDelta} ${hpDiff > 0 ? styles.pos : styles.neg}`}>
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
                                <span className={`${styles.tlSnapDelta} ${atkDiff > 0 ? styles.pos : styles.neg}`}>
                                  {atkDiff > 0 ? `+${atkDiff}` : atkDiff}
                                </span>
                              ) : null}
                            </td>
                            <td>{a?.defense ?? 0}</td>
                            <td>
                              {b?.gold ?? 0} → <strong>{a?.gold ?? 0}</strong>
                              {goldDiff !== 0 ? (
                                <span className={`${styles.tlSnapDelta} ${goldDiff > 0 ? styles.pos : styles.neg}`}>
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
                                <div className={styles.tlBuffPills}>
                                  {a.buffNames.slice(0, 4).map((name, i) => (
                                    <span key={`${name}-${i}`} className={styles.tlBuffPill}>
                                      {name}
                                    </span>
                                  ))}
                                  {a.buffNames.length > 4 ? (
                                    <span className={styles.tlBuffPill}>+{a.buffNames.length - 4}</span>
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
                <div className={styles.tlEmptyHint}>{ts('当前回放未包含回合快照状态数据')}</div>
              )}
            </div>
          </div>

          {/* Tab Panel 4: Raw Frames inside Selection (Virtualized Table) */}
          <div
            role="tabpanel"
            aria-labelledby="tl-tab-frames"
            hidden={activeTab !== 'frames'}
            className={styles.tlInspectorPanel}
          >
            <div className={styles.tlRawFramesSplit}>
              <div className={styles.tlRawListCol}>
                <div className={styles.tlRawSearch}>
                  <input
                    type="search"
                    className={`v2-input ${sharedStyles.tableSearchInput}`}
                    value={frameQuery}
                    onChange={(e) => setFrameQuery(e.target.value)}
                    placeholder={ts('筛选区间内 CMD / 消息名...')}
                  />
                </div>
                <div ref={framesScrollRef} className={styles.tlRawTableScroll}>
                  <table className={sharedStyles.lightTable}>
                    <thead>
                      <tr>
                        <th scope="col">{ts('帧')}</th>
                        <th scope="col">CMD</th>
                        <th scope="col">{ts('消息类型')}</th>
                        <th scope="col">{ts('大小')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {framePadTop > 0 ? (
                        <tr aria-hidden="true">
                          <td colSpan={4} style={{ height: framePadTop, padding: 0, border: 0 }} />
                        </tr>
                      ) : null}
                      {virtualFrames.map((vRow) => {
                        const f = framesInFocus[vRow.index]!;
                        return (
                          <tr
                            key={vRow.key}
                            className={`${sharedStyles.protoFrameRow}${selectedFrame === f.index ? ` ${sharedStyles.selected}` : ''}`}
                            onClick={() => requestFrame(f.index)}
                          >
                            <td>#{f.index}</td>
                            <td>{f.cmdId}</td>
                            <td>
                              <strong>{f.messageName}</strong>
                            </td>
                            <td>{fmtNum(f.payloadLength)} B</td>
                          </tr>
                        );
                      })}
                      {framePadBottom > 0 ? (
                        <tr aria-hidden="true">
                          <td colSpan={4} style={{ height: framePadBottom, padding: 0, border: 0 }} />
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className={styles.tlRawDetailCol}>
                <pre className={styles.protoDetailPre}>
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
