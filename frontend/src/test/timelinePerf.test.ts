import { describe, expect, it } from 'vitest';
import type { ReplayTimelineEvent } from '../features/replays/replaysStore';
import { getCategoryMeta } from '../features/replays/timeline/timelineModel';
import { frameWindow, intervalIndex, laneEventIndex } from '../features/replays/timeline/timelineIndex';

function dot(frameIndex: number, category: string, id = frameIndex): ReplayTimelineEvent {
  return { id, frameIndex, cmdId: 0, messageName: '', round: 0, lane: 'system', playerId: 0,
    category, title: '', detail: '' };
}

function linear(events: ReplayTimelineEvent[], frame: number, tolerance: number) {
  let best: ReplayTimelineEvent | undefined;
  let bestScore = Infinity;
  for (const ev of events) {
    const dist = Math.abs(ev.frameIndex - frame);
    if (dist > tolerance) continue;
    const score = dist * 20 - getCategoryMeta(ev.category).priority;
    if (score < bestScore) { best = ev; bestScore = score; }
  }
  return best;
}

describe('timeline windowing', () => {
  it('retains the first event at equal score, including ties on opposite sides and shuffled frames', () => {
    const events = [dot(14, 'kill', 11), dot(10, 'kill', 2), dot(14, 'kill', 1), dot(14, 'skill')];
    const index = laneEventIndex(events);
    expect(index.nearest(12, 2, 10, 14)).toBe(events[0]);
    expect(index.nearest(12, 2, 10, 13)).toBe(events[1]);
    expect(index.nearest(12, 1, 10, 14)).toBeUndefined();
    expect(index.nearest(14, 1, 14, 14)).toBe(events[0]);
    expect(index.nearest(15, 1, 14, 14)).toBe(events[0]);
    expect(index.nearest(10, 100, 12, 12)).toBeUndefined();
    expect(index.paint(10, 14)).toEqual([events[3], events[0], events[1], events[2]]);
    expect(laneEventIndex([]).nearest(1, 1, 0, 3)).toBeUndefined();
  });

  it('preserves original hits and stable paint order across pan, zoom and duplicate IDs', () => {
    const categories = ['death', 'system', 'unknown', 'battle', 'event', 'kill'];
    const unsorted = Array.from({ length: 480 }, (_, i) =>
      dot((i * 131) % 101, categories[i % categories.length]!, i % 13));
    const sorted = [...unsorted].sort((a, b) => a.frameIndex - b.frameIndex);
    for (const source of [unsorted, sorted]) {
      const index = laneEventIndex(source);
      for (const [a, b] of [[0, 100], [45, 45], [7, 30], [99, 106], [104, 108]] as const) {
        const visible = source.filter((ev) => ev.frameIndex >= a && ev.frameIndex <= b);
        const paint = [...visible].sort((x, y) =>
          getCategoryMeta(x.category).priority - getCategoryMeta(y.category).priority);
        expect(index.paint(a, b)).toEqual(paint);
        for (let frame = a - 2; frame <= b + 2; frame++) {
          for (const tol of [0, 2, 10, 100])
            expect(index.nearest(frame, tol, a, b)).toBe(linear(visible, frame, tol));
        }
      }
    }
  });

  it('retains nested parents, inclusive endpoints and original precedence on overlapping rounds', () => {
    const spans = [
      { startFrame: 1, endFrame: 90 }, { startFrame: 3, endFrame: 7 },
      { startFrame: 7, endFrame: 10 }, { startFrame: 66, endFrame: 90 },
    ];
    for (const items of [spans, [...spans].reverse()]) {
      const index = intervalIndex(items);
      for (const frame of [0, 1, 6, 7, 11, 65, 66, 90, 91]) {
        const expected = items.filter((item) => item.startFrame <= frame && item.endFrame >= frame);
        expect(index.at(frame)).toBe(expected[0]);
        expect(index.at(frame, (item) => item !== spans[0])).toBe(expected.find((item) => item !== spans[0]));
        expect(index.between(frame, frame)).toEqual(expected);
      }
    }
  });

  it('first applies the filter and then the 500-row inspector cap on sorted or legacy input', () => {
    const frames = Array.from({ length: 2000 }, (_, i) => i);
    for (const source of [frames, [...frames].reverse()]) {
      const select = frameWindow(source, (frame) => frame);
      const hits = select(110, 1800, (frame) => frame % 2 === 0, 500);
      expect(hits).toEqual(source.filter((f) => f >= 110 && f <= 1800 && f % 2 === 0).slice(0, 500));
    }
  });

  it('bounded hover work even when the tolerance includes every event', () => {
    let reads = 0;
    const many = Array.from({ length: 10_000 }, (_, i) => ({
      ...dot(i, 'gold'), get frameIndex() { reads++; return i; },
    }));
    const index = laneEventIndex(many);
    reads = 0;
    expect(index.nearest(7654, 10_000, 0, 9999)).toBe(many[7654]);
    expect(reads).toBeLessThan(32);
  });

  it('ignores non-finite frameIndex values without breaking nearest lookup', () => {
    const events = [dot(5, 'skill', 1), dot(Number.NaN, 'kill', 2), dot(10, 'kill', 3)];
    const index = laneEventIndex(events);
    expect(index.nearest(10, 2, 0, 20)).toBe(events[2]);
    expect(index.nearest(5, 2, 0, 20)).toBe(events[0]);
  });
});
