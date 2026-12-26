import { useEffect, useRef, useState } from 'react';

export type StorageScope = 'all' | 'toys' | 'modloader' | 'game';

export interface ChartSlice {
  id: string;
  name: string;
  value: number;
  color: string;
  selected?: boolean;
  protectedItem?: boolean;
  groupLabel: string;
}

export const SLICE_PALETTE = [
  '#f43f7e', // 莓红
  '#38bdf8', // 天蓝
  '#f5b942', // 琥珀金
  '#a855f7', // 紫
  '#4ade80', // 翠绿
  '#fb923c', // 橙
  '#2dd4bf', // 青绿
  '#818cf8', // 靛蓝
] as const;

export function fmtBytes(bytes = 0): string {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)} ${units[i]}`;
}

export function useAnimatedBytes(target: number, durationMs = 360): number {
  const safeTarget = Math.max(0, Number(target) || 0);
  const [display, setDisplay] = useState(safeTarget);
  const displayRef = useRef(safeTarget);

  useEffect(() => {
    const start = displayRef.current;
    if (start === safeTarget) return;

    const reduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion || typeof requestAnimationFrame !== 'function') {
      displayRef.current = safeTarget;
      setDisplay(safeTarget);
      return;
    }

    let rafId = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - t0) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(start + (safeTarget - start) * eased);
      displayRef.current = next;
      setDisplay(next);
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [safeTarget, durationMs]);

  return display;
}
