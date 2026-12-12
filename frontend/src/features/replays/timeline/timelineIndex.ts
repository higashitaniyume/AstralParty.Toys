import type { ReplayTimelineEvent } from '../replaysStore';
import { getCategoryMeta } from './timelineModel';

function lowerBound(length: number, before: (index: number) => boolean) {
  let lo = 0;
  let hi = length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (before(mid)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Protocol frames and event lists usually arrive in order. Keep the incoming
// order for older reports too, including their "first 500 matching rows" rule.
export function frameWindow<T>(items: T[], frame: (item: T) => number) {
  const ordered = items.every((item, i) =>
    Number.isFinite(frame(item)) && (!i || frame(items[i - 1]!) <= frame(item)),
  );
  return (start: number, end: number, accept?: (item: T) => boolean, limit = Infinity): T[] => {
    const first = ordered ? lowerBound(items.length, (i) => frame(items[i]!) < start) : 0;
    const result: T[] = [];
    for (let i = first; i < items.length && result.length < limit; i++) {
      const item = items[i]!;
      const value = frame(item);
      if (ordered && value > end) break;
      if (value < start || value > end || (accept && !accept(item))) continue;
      result.push(item);
    }
    return result;
  };
}

// A turn may contain several shorter spans. Searching just by endFrame would
// lose the parent span, so binary search the running maximum of all ends.
export function intervalIndex<T extends { startFrame: number; endFrame: number }>(items: T[]) {
  const ends = new Float64Array(items.length);
  let ordered = true;
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    if (!Number.isFinite(item.startFrame) || !Number.isFinite(item.endFrame) ||
      (i > 0 && item.startFrame < items[i - 1]!.startFrame)) {
      ordered = false;
      break;
    }
    ends[i] = Math.max(i ? ends[i - 1]! : -Infinity, item.endFrame);
  }
  const first = (start: number) => ordered ? lowerBound(items.length, (i) => ends[i]! < start) : 0;
  return {
    between(start: number, end: number) {
      const result: T[] = [];
      for (let i = first(start); i < items.length; i++) {
        const item = items[i]!;
        if (ordered && item.startFrame > end) break;
        if (item.startFrame <= end && item.endFrame >= start) result.push(item);
      }
      return result;
    },
    at(frame: number, accept?: (item: T) => boolean): T | undefined {
      for (let i = first(frame); i < items.length; i++) {
        const item = items[i]!;
        if (ordered && item.startFrame > frame) break;
        if (item.startFrame <= frame && item.endFrame >= frame && (!accept || accept(item))) return item;
      }
      return undefined;
    },
  };
}

// Built once per filtered lane, never per mouse move. Drawing is stable by
// priority; hit testing separately preserves the original order for ties.
export function laneEventIndex(events: ReplayTimelineEvent[]) {
  const byPriority = new Map<number, ReplayTimelineEvent[]>();
  let maxPriority = 0;
  const indices = new Uint32Array(events.length);
  let validCount = 0;
  let prevFrame = -Infinity;
  let ordered = true;
  for (let i = 0; i < events.length; i++) {
    const event = events[i]!;
    const priority = getCategoryMeta(event.category).priority;
    maxPriority = Math.max(maxPriority, priority);
    const group = byPriority.get(priority);
    if (group) group.push(event);
    else byPriority.set(priority, [event]);
    const frameIndex = event.frameIndex;
    if (!Number.isFinite(frameIndex)) continue;
    if (validCount && prevFrame > frameIndex) ordered = false;
    prevFrame = frameIndex;
    indices[validCount++] = i;
  }
  const paintLayers = [...byPriority].sort(([a], [b]) => a - b)
    .map(([, group]) => frameWindow(group, (ev) => ev.frameIndex));
  const sortable = validCount === indices.length ? indices : indices.subarray(0, validCount);
  if (!ordered) sortable.sort((a, b) => events[a]!.frameIndex - events[b]!.frameIndex);
  // Only the first highest-priority event at a given frame can win.
  let count = 0;
  for (let i = 0; i < sortable.length; i++) {
    const idx = sortable[i]!;
    const current = events[idx]!;
    const previous = count ? events[sortable[count - 1]!] : undefined;
    if (previous && current.frameIndex === previous.frameIndex) {
      if (getCategoryMeta(current.category).priority > getCategoryMeta(previous.category).priority)
        sortable[count - 1] = idx;
    } else sortable[count++] = idx;
  }
  return {
    paint(start: number, end: number) {
      return ([] as ReplayTimelineEvent[]).concat(...paintLayers.map((select) => select(start, end)));
    },
    nearest(frame: number, tolerance: number, start: number, end: number): ReplayTimelineEvent | undefined {
      const anchor = Math.min(end, Math.max(start, frame));
      const split = lowerBound(count, (i) => events[indices[i]!]!.frameIndex < anchor);
      let best = Infinity;
      let bestScore = Infinity;
      // Stop as soon as even the highest possible priority cannot win.
      for (let dir = -1; dir <= 1; dir += 2) {
        for (let i = dir < 0 ? split - 1 : split; i >= 0 && i < count; i += dir) {
          const index = indices[i]!;
          const event = events[index]!;
          const value = event.frameIndex;
          if (value < start || value > end) break;
          const distance = Math.abs(value - frame);
          if (distance > tolerance || distance * 20 - maxPriority > bestScore) break;
          const score = distance * 20 - getCategoryMeta(event.category).priority;
          if (score < bestScore || (score === bestScore && index < best)) {
            bestScore = score;
            best = index;
          }
        }
      }
      return best === Infinity ? undefined : events[best];
    },
  };
}
