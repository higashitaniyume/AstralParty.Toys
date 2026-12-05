import type {
  ReplayEvent,
  ReplayPlayer,
  ReplayRelicItem,
  ReplayReportPayload,
  ReplayTimelineEvent,
  ReplayTimelinePlayerState,
  ReplayTimelineRound,
  ReplayTimelineSnapshot,
  ReplayTimelineSpan,
} from '../replaysStore';

export type TimelineCategoryFilter =
  | 'all'
  | 'combat'
  | 'card_skill'
  | 'economy'
  | 'move_dice'
  | 'relic_shop'
  | 'event_kill';

export interface TimelineCategoryMeta {
  label: string;
  color: string;
  bg: string;
  border: string;
  priority: number;
}

export const TIMELINE_CATEGORY_META: Record<string, TimelineCategoryMeta> = {
  kill: { label: '击败', color: '#ff5c7c', bg: 'rgba(255, 92, 124, 0.22)', border: 'rgba(255, 92, 124, 0.65)', priority: 10 },
  death: { label: '倒地', color: '#f97316', bg: 'rgba(249, 115, 22, 0.20)', border: 'rgba(249, 115, 22, 0.60)', priority: 9 },
  battle: { label: '战斗', color: '#f43f7e', bg: 'rgba(244, 63, 126, 0.20)', border: 'rgba(244, 63, 126, 0.60)', priority: 9 },
  damage: { label: '伤害', color: '#fb7185', bg: 'rgba(251, 113, 133, 0.18)', border: 'rgba(251, 113, 133, 0.55)', priority: 8 },
  skill: { label: '技能', color: '#a78bfa', bg: 'rgba(167, 139, 250, 0.20)', border: 'rgba(167, 139, 250, 0.60)', priority: 7 },
  relic: { label: '筹码', color: '#2dd4bf', bg: 'rgba(45, 212, 191, 0.18)', border: 'rgba(45, 212, 191, 0.58)', priority: 7 },
  transfer: { label: '转账', color: '#fbbf24', bg: 'rgba(251, 191, 36, 0.22)', border: 'rgba(251, 191, 36, 0.65)', priority: 7 },
  shop: { label: '商店', color: '#f5b942', bg: 'rgba(245, 185, 66, 0.18)', border: 'rgba(245, 185, 66, 0.58)', priority: 6 },
  card: { label: '卡牌', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.18)', border: 'rgba(56, 189, 248, 0.55)', priority: 5 },
  heal: { label: '治疗', color: '#34d399', bg: 'rgba(52, 211, 153, 0.18)', border: 'rgba(52, 211, 153, 0.55)', priority: 5 },
  gold: { label: '星币', color: '#eab308', bg: 'rgba(234, 179, 8, 0.16)', border: 'rgba(234, 179, 8, 0.50)', priority: 4 },
  move: { label: '移动', color: '#60a5fa', bg: 'rgba(96, 165, 250, 0.16)', border: 'rgba(96, 165, 250, 0.50)', priority: 4 },
  dice: { label: '掷骰', color: '#7dd3fc', bg: 'rgba(125, 211, 252, 0.16)', border: 'rgba(125, 211, 252, 0.50)', priority: 4 },
  buff: { label: '状态', color: '#c084fc', bg: 'rgba(192, 132, 252, 0.16)', border: 'rgba(192, 132, 252, 0.50)', priority: 4 },
  event: { label: '事件', color: '#e879f9', bg: 'rgba(232, 121, 249, 0.16)', border: 'rgba(232, 121, 249, 0.50)', priority: 5 },
  mission: { label: '任务', color: '#818cf8', bg: 'rgba(129, 140, 248, 0.16)', border: 'rgba(129, 140, 248, 0.50)', priority: 5 },
  chat: { label: '短语', color: '#f472b6', bg: 'rgba(244, 114, 182, 0.16)', border: 'rgba(244, 114, 182, 0.45)', priority: 3 },
  turn: { label: '回合', color: '#94a3b8', bg: 'rgba(148, 163, 184, 0.14)', border: 'rgba(148, 163, 184, 0.40)', priority: 3 },
  system: { label: '系统', color: '#64748b', bg: 'rgba(100, 116, 139, 0.14)', border: 'rgba(100, 116, 139, 0.35)', priority: 1 },
};

const SYSTEM_FALLBACK_META: TimelineCategoryMeta = {
  label: '系统',
  color: '#64748b',
  bg: 'rgba(100, 116, 139, 0.14)',
  border: 'rgba(100, 116, 139, 0.35)',
  priority: 1,
};

export function getCategoryMeta(category: string): TimelineCategoryMeta {
  return TIMELINE_CATEGORY_META[category] ?? SYSTEM_FALLBACK_META;
}

export const TIMELINE_FILTER_PILLS: Array<{ id: TimelineCategoryFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'combat', label: '战斗与伤害' },
  { id: 'card_skill', label: '技能与卡牌' },
  { id: 'economy', label: '经济与转账' },
  { id: 'move_dice', label: '移动与掷骰' },
  { id: 'relic_shop', label: '筹码与商店' },
  { id: 'event_kill', label: '击败与事件' },
];

export function matchesCategoryFilter(category: string, filter: TimelineCategoryFilter): boolean {
  if (filter === 'all') return true;
  switch (filter) {
    case 'combat':
      return category === 'battle' || category === 'damage' || category === 'heal' || category === 'kill' || category === 'death';
    case 'card_skill':
      return category === 'skill' || category === 'card' || category === 'buff';
    case 'economy':
      return category === 'gold' || category === 'transfer' || category === 'shop';
    case 'move_dice':
      return category === 'move' || category === 'dice';
    case 'relic_shop':
      return category === 'relic' || category === 'shop';
    case 'event_kill':
      return category === 'kill' || category === 'death' || category === 'event' || category === 'mission' || category === 'turn';
    default:
      return true;
  }
}

export interface NormalizedTimeline {
  frameCount: number;
  rounds: ReplayTimelineRound[];
  spans: ReplayTimelineSpan[];
  events: ReplayTimelineEvent[];
  snapshots: ReplayTimelineSnapshot[];
}

export function resolveNormalizedTimeline(report: ReplayReportPayload): NormalizedTimeline {
  const raw = report.timeline;
  const maxEventFrame = (report.events ?? []).reduce((m, e) => Math.max(m, e.frameIndex), 0);
  const frameCount = Math.max(
    1,
    raw?.frameCount ?? 0,
    report.match?.frameCount ?? 0,
    (report.frames?.length ?? 0),
    maxEventFrame + 1,
  );

  if (raw && ((raw.events?.length ?? 0) > 0 || (raw.rounds?.length ?? 0) > 0)) {
    return {
      frameCount,
      rounds: raw.rounds ?? [],
      spans: raw.spans ?? [],
      events: raw.events ?? [],
      snapshots: raw.snapshots ?? [],
    };
  }

  // Fallback for legacy / mock test reports that only supply report.events
  const playersByName = new Map((report.players ?? []).map((p) => [p.nickname, p]));
  const events: ReplayTimelineEvent[] = (report.events ?? []).map((ev, i) => {
    const matchedPlayer = ev.playerName ? playersByName.get(ev.playerName) : undefined;
    const category = mapLegacyTypeToCategory(ev.type);
    return {
      id: i,
      frameIndex: ev.frameIndex,
      cmdId: 0,
      messageName: ev.type,
      round: ev.round,
      lane: matchedPlayer ? 'player' : 'system',
      playerId: matchedPlayer?.id ?? 0,
      playerName: ev.playerName || '系统',
      category,
      isRoutine: false,
      title: ev.title || ev.type,
      detail: ev.description || ev.title || ev.type,
      icon: ev.icon,
    };
  });

  const roundMap = new Map<number, ReplayTimelineRound>();
  for (const ev of events) {
    const r = Math.max(0, ev.round);
    const existing = roundMap.get(r);
    if (!existing) {
      roundMap.set(r, {
        round: r,
        startFrame: ev.frameIndex,
        endFrame: ev.frameIndex,
        turnCount: ev.category === 'turn' ? 1 : 0,
        eventCount: 1,
        battleCount: ev.category === 'battle' ? 1 : 0,
        killCount: ev.category === 'kill' ? 1 : 0,
        damageTotal: 0,
      });
    } else {
      existing.startFrame = Math.min(existing.startFrame, ev.frameIndex);
      existing.endFrame = Math.max(existing.endFrame, ev.frameIndex);
      existing.eventCount += 1;
      if (ev.category === 'turn') existing.turnCount += 1;
    }
  }

  return {
    frameCount,
    rounds: [...roundMap.values()].sort((a, b) => a.round - b.round),
    spans: [],
    events,
    snapshots: [],
  };
}

function mapLegacyTypeToCategory(type: string): string {
  switch (type) {
    case '回合':
      return 'turn';
    case '击败':
      return 'kill';
    case '阵亡':
      return 'death';
    case '筹码':
      return 'relic';
    case '商店':
      return 'shop';
    case '技能':
      return 'skill';
    case '结算':
      return 'system';
    default:
      return 'event';
  }
}

export interface TimelineAssetLookup {
  playerById: Map<string, ReplayPlayer>;
  relicById: Map<number, ReplayRelicItem>;
  monsterByHeroId: Map<number, { name: string; image?: string }>;
  uiAssets: Record<string, string>;
  legacyEventSelectionByFrame: Map<number, ReplayEvent>;
  legacyRelicsByPlayerFrame: Map<string, ReplayRelicItem[]>;
  legacyRelicsByFrame: Map<number, ReplayRelicItem[]>;
}

export function buildTimelineAssetLookup(report: ReplayReportPayload): TimelineAssetLookup {
  const playerById = new Map<string, ReplayPlayer>();
  for (const p of report.players ?? []) {
    playerById.set(String(p.id), p);
  }

  const relicById = new Map<number, ReplayRelicItem>();
  const legacyRelicsByPlayerFrame = new Map<string, ReplayRelicItem[]>();
  const legacyRelicsByFrame = new Map<number, ReplayRelicItem[]>();
  const frameCollision = new Set<number>();
  for (const r of report.relics ?? []) {
    const rid = r.relicId ?? r.id ?? 0;
    if (rid > 0 && !relicById.has(rid)) {
      relicById.set(rid, r);
    }
    for (const opt of r.options ?? []) {
      const oid = opt.id ?? opt.relicId ?? 0;
      if (oid > 0 && !relicById.has(oid)) relicById.set(oid, opt);
    }
    if (r.frameIndex != null) {
      const items = (r.relicId ?? 0) > 0 ? [r] : (r.options ?? []);
      if (items.length > 0) {
        const ownerKey = r.playerId != null && String(r.playerId) !== '' ? String(r.playerId) : (r.playerName ?? '');
        if (ownerKey) {
          legacyRelicsByPlayerFrame.set(`${r.frameIndex}:${ownerKey}`, items);
        }
        if (legacyRelicsByFrame.has(r.frameIndex)) {
          frameCollision.add(r.frameIndex);
        } else {
          legacyRelicsByFrame.set(r.frameIndex, items);
        }
      }
    }
  }
  for (const collidedFrame of frameCollision) {
    legacyRelicsByFrame.delete(collidedFrame);
  }

  const monsterByHeroId = new Map<number, { name: string; image?: string }>();
  for (const m of report.monsters ?? []) {
    const hid = Number(m.heroId ?? 0);
    if (hid > 0 && !monsterByHeroId.has(hid)) {
      monsterByHeroId.set(hid, { name: m.monsterName || `怪物 ${hid}`, image: m.image });
    }
  }

  const legacyEventSelectionByFrame = new Map<number, ReplayEvent>();
  for (const ev of report.events ?? []) {
    if (ev.eventSelection?.options?.length) {
      legacyEventSelectionByFrame.set(ev.frameIndex, ev);
    }
  }

  return {
    playerById,
    relicById,
    monsterByHeroId,
    uiAssets: report.assets ?? {},
    legacyEventSelectionByFrame,
    legacyRelicsByPlayerFrame,
    legacyRelicsByFrame,
  };
}

export function resolveLegacyRelicsForEvent(
  ev: ReplayTimelineEvent,
  lookup: TimelineAssetLookup,
): ReplayRelicItem[] | undefined {
  const pidKey = ev.playerId != null && String(ev.playerId) !== '' && String(ev.playerId) !== '0'
    ? `${ev.frameIndex}:${ev.playerId}`
    : '';
  if (pidKey && lookup.legacyRelicsByPlayerFrame.has(pidKey)) {
    return lookup.legacyRelicsByPlayerFrame.get(pidKey);
  }
  const nameKey = ev.playerName ? `${ev.frameIndex}:${ev.playerName}` : '';
  if (nameKey && lookup.legacyRelicsByPlayerFrame.has(nameKey)) {
    return lookup.legacyRelicsByPlayerFrame.get(nameKey);
  }
  return lookup.legacyRelicsByFrame.get(ev.frameIndex);
}

export function resolveEventIcon(ev: ReplayTimelineEvent, lookup: TimelineAssetLookup): string {
  if (ev.icon) return ev.icon;
  if (ev.relicId && ev.relicId > 0) {
    const relicImg = lookup.relicById.get(ev.relicId)?.image;
    if (relicImg) return relicImg;
  }
  if (ev.targetAvatar) return ev.targetAvatar;
  if (ev.targetHeroId && ev.targetHeroId > 0) {
    const mImg = lookup.monsterByHeroId.get(ev.targetHeroId)?.image;
    if (mImg) return mImg;
  }
  const uiImg = ev.iconKey ? lookup.uiAssets[ev.iconKey] : undefined;
  if (uiImg) {
    return uiImg;
  }
  return '';
}

export interface SnapshotDiffRow {
  player: ReplayPlayer;
  before?: ReplayTimelinePlayerState;
  after?: ReplayTimelinePlayerState;
}

export function computeSnapshotDiff(
  snapshots: ReplayTimelineSnapshot[],
  players: ReplayPlayer[],
  startFrame: number,
  endFrame: number,
): {
  beforeFrame: number | null;
  afterFrame: number | null;
  rows: SnapshotDiffRow[];
} {
  let beforeSnap = snapshots[0];
  let afterSnap = snapshots[snapshots.length - 1];
  if (!beforeSnap || !afterSnap) return { beforeFrame: null, afterFrame: null, rows: [] };

  for (const s of snapshots) {
    if (s.frameIndex <= startFrame) {
      beforeSnap = s;
    }
  }
  for (let i = snapshots.length - 1; i >= 0; i--) {
    const snap = snapshots[i];
    if (snap && snap.frameIndex >= endFrame) {
      afterSnap = snap;
    }
  }
  if (afterSnap.frameIndex < beforeSnap.frameIndex) {
    afterSnap = snapshots[snapshots.length - 1] ?? afterSnap;
  }

  const beforeMap = new Map(beforeSnap.players.map((p) => [String(p.playerId), p]));
  const afterMap = new Map(afterSnap.players.map((p) => [String(p.playerId), p]));

  return {
    beforeFrame: beforeSnap.frameIndex,
    afterFrame: afterSnap.frameIndex,
    rows: players.map((player) => ({
      player,
      before: beforeMap.get(String(player.id)),
      after: afterMap.get(String(player.id)),
    })),
  };
}
