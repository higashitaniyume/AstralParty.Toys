import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '@/i18n/context';
import type {
  ReplayPlayer,
  ReplayTimelineEvent,
  ReplayTimelineRound,
  ReplayTimelineSpan,
} from '../replaysStore';
import {
  type TimelineAssetLookup,
  getCategoryMeta,
  resolveEventIcon,
} from './timelineModel';

interface TimelineTracksViewportProps {
  frameCount: number;
  viewStart: number;
  viewEnd: number;
  rounds: ReplayTimelineRound[];
  spans: ReplayTimelineSpan[];
  events: ReplayTimelineEvent[];
  players: ReplayPlayer[];
  mapImage?: string;
  mapName?: string;
  assetLookup: TimelineAssetLookup;
  selectedSpanId: string | null;
  selectedEventId: number | null;
  selectionStart: number;
  selectionEnd: number;
  showAllFrames: boolean;
  dragTool: 'pan' | 'select';
  onViewportChange: (start: number, end: number) => void;
  onSelectSpan: (span: ReplayTimelineSpan) => void;
  onSelectEvent: (ev: ReplayTimelineEvent) => void;
  onSelectRange: (start: number, end: number, label?: string) => void;
  onHoverFrameChange?: (frame: number | null) => void;
}

interface SwimlaneSpec {
  key: string;
  kind: 'system' | 'player' | 'monster';
  playerId?: string;
  title: string;
  subtitle?: string;
  avatar?: string;
  badge?: string;
  hasSpans: boolean;
  spans: ReplayTimelineSpan[];
  events: ReplayTimelineEvent[];
}

interface HoverTipState {
  x: number;
  y: number;
  frameIndex: number;
  round: number;
  event?: ReplayTimelineEvent;
  span?: ReplayTimelineSpan;
}

export function TimelineTracksViewport({
  frameCount,
  viewStart,
  viewEnd,
  rounds,
  spans,
  events,
  players,
  mapImage,
  mapName,
  assetLookup,
  selectedSpanId,
  selectedEventId,
  selectionStart,
  selectionEnd,
  showAllFrames,
  dragTool,
  onViewportChange,
  onSelectSpan,
  onSelectEvent,
  onSelectRange,
  onHoverFrameChange,
}: TimelineTracksViewportProps) {
  const { ts } = useI18n();
  const plotRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const crosshairRef = useRef<HTMLDivElement | null>(null);
  const plotRectRef = useRef<{ left: number; width: number; top: number } | null>(null);
  const rafRef = useRef<number | null>(null);
  const latestMouseRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const [plotWidth, setPlotWidth] = useState(760);
  const [hoverTip, setHoverTip] = useState<HoverTipState | null>(null);
  const [isDraggingPan, setIsDraggingPan] = useState(false);
  const [liveBrush, setLiveBrush] = useState<{ start: number; end: number } | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const panDragRef = useRef<{
    mode: 'pan' | 'brush';
    startX: number;
    anchorFrame: number;
    origStart: number;
    origEnd: number;
    moved: boolean;
  } | null>(null);

  const visibleSpan = Math.max(1, viewEnd - viewStart);

  // Measure plot container width cleanly
  useEffect(() => {
    const el = plotRef.current;
    if (!el) return;
    const update = () => {
      const w = Math.max(280, Math.round(el.clientWidth || 760));
      setPlotWidth(w);
      plotRectRef.current = null;
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(update);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Build ordered swimlanes: System + each Player + Monster/Boss (if monster lane events exist)
  const lanes = useMemo<SwimlaneSpec[]>(() => {
    const list: SwimlaneSpec[] = [];
    const spansByPlayer = new Map<string, ReplayTimelineSpan[]>();
    const eventsByPlayer = new Map<string, ReplayTimelineEvent[]>();
    const systemEvents: ReplayTimelineEvent[] = [];

    for (const s of spans) {
      if (s.endFrame < viewStart || s.startFrame > viewEnd) continue;
      const pid = String(s.playerId ?? '');
      if (s.lane === 'player' && pid && pid !== '0') {
        const arr = spansByPlayer.get(pid);
        if (arr) arr.push(s);
        else spansByPlayer.set(pid, [s]);
      }
    }

    for (const ev of events) {
      if (ev.frameIndex < viewStart || ev.frameIndex > viewEnd) continue;
      if (!showAllFrames && ev.isRoutine) continue;
      const pid = String(ev.playerId ?? '');
      if (ev.lane === 'player' && pid && pid !== '0') {
        const arr = eventsByPlayer.get(pid);
        if (arr) arr.push(ev);
        else eventsByPlayer.set(pid, [ev]);
      } else {
        systemEvents.push(ev);
      }
    }

    list.push({
      key: 'system',
      kind: 'system',
      title: ts('战局与回合进程'),
      subtitle: mapName || ts('全局事件'),
      avatar: mapImage,
      hasSpans: false,
      spans: [],
      events: systemEvents,
    });

    for (const p of players) {
      const pid = String(p.id);
      list.push({
        key: `player-${pid}`,
        kind: 'player',
        playerId: pid,
        title: p.heroName || p.nickname,
        subtitle: p.nickname,
        avatar: p.avatar,
        badge: p.finalBossKill ? 'MVP' : undefined,
        hasSpans: true,
        spans: spansByPlayer.get(pid) ?? [],
        events: eventsByPlayer.get(pid) ?? [],
      });
    }

    return list;
  }, [events, mapImage, mapName, players, showAllFrames, spans, ts, viewEnd, viewStart]);

  const laneLayout = useMemo(() => {
    const rulerHeight = 28;
    let y = rulerHeight;
    const rows = lanes.map((lane) => {
      const isCollapsed = Boolean(collapsed[lane.key]);
      const height = isCollapsed ? 34 : lane.hasSpans ? 78 : 48;
      const top = y;
      const dotsY = isCollapsed ? top + 17 : lane.hasSpans ? top + 64 : top + 30;
      y += height;
      return { lane, isCollapsed, top, height, dotsY };
    });
    return { rulerHeight, totalHeight: y + 4, rows };
  }, [collapsed, lanes]);

  // Draw Canvas background: R1/R2 vertical grid lines, single-frame ticks when zoomed, and ALL visible event points!
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = plotWidth;
    const h = laneLayout.totalHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const frameToX = (f: number) => ((f - viewStart) / visibleSpan) * w;
    const pxPerFrame = w / visibleSpan;

    // 1. Alternating round background tint bands & R1/R2 vertical divider lines
    ctx.fillStyle = 'rgba(13, 17, 27, 0.9)';
    ctx.fillRect(0, 0, w, laneLayout.rulerHeight);

    for (const r of rounds) {
      if (r.round <= 0 || r.endFrame < viewStart || r.startFrame > viewEnd) continue;
      const x1 = Math.max(0, frameToX(r.startFrame));
      const x2 = Math.min(w, frameToX(r.endFrame + 1));
      if (r.round % 2 === 0) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
        ctx.fillRect(x1, laneLayout.rulerHeight, Math.max(0, x2 - x1), h - laneLayout.rulerHeight);
      }
      if (r.startFrame >= viewStart && r.startFrame <= viewEnd) {
        const bx = frameToX(r.startFrame);
        ctx.strokeStyle = 'rgba(245, 185, 66, 0.42)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(bx, 0);
        ctx.lineTo(bx, h);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#f5b942';
        ctx.font = '800 11px system-ui, sans-serif';
        ctx.textBaseline = 'middle';
        ctx.fillText(`R${r.round}`, bx + 4, 14);
      }
    }

    // 2. Fine frame ruler ticks (down to 1 frame unit when zoomed in!)
    const niceSteps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
    const minPxPerTick = 58;
    const step =
      niceSteps.find((s) => s * pxPerFrame >= minPxPerTick) ??
      Math.max(1000, Math.round(minPxPerTick / Math.max(0.001, pxPerFrame)));

    // Single-frame subgrid when zoomed deeply (>= 12px per frame)
    if (pxPerFrame >= 12) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.lineWidth = 1;
      for (let f = Math.ceil(viewStart); f <= Math.floor(viewEnd); f++) {
        const fx = frameToX(f);
        ctx.beginPath();
        ctx.moveTo(fx, laneLayout.rulerHeight);
        ctx.lineTo(fx, h);
        ctx.stroke();
      }
    }

    const firstTick = Math.ceil(viewStart / step) * step;
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';
    for (let f = firstTick; f <= viewEnd; f += step) {
      const fx = frameToX(f);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.beginPath();
      ctx.moveTo(fx, laneLayout.rulerHeight - 7);
      ctx.lineTo(fx, laneLayout.rulerHeight);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
      ctx.beginPath();
      ctx.moveTo(fx, laneLayout.rulerHeight);
      ctx.lineTo(fx, h);
      ctx.stroke();
      ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
      if (fx + 32 < w) ctx.fillText(`#${f}`, fx + 3, 14);
    }

    // Horizontal ruler border & lane dividers
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.beginPath();
    ctx.moveTo(0, laneLayout.rulerHeight + 0.5);
    ctx.lineTo(w, laneLayout.rulerHeight + 0.5);
    ctx.stroke();

    // Active inspector selection highlight tint
    if (selectionEnd >= selectionStart && selectionEnd >= viewStart && selectionStart <= viewEnd) {
      const sx1 = Math.max(0, frameToX(selectionStart));
      const sx2 = Math.min(w, frameToX(selectionEnd));
      ctx.fillStyle = 'rgba(56, 189, 248, 0.07)';
      ctx.fillRect(sx1, laneLayout.rulerHeight, Math.max(2, sx2 - sx1), h - laneLayout.rulerHeight);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sx1, laneLayout.rulerHeight);
      ctx.lineTo(sx1, h);
      ctx.moveTo(sx2, laneLayout.rulerHeight);
      ctx.lineTo(sx2, h);
      ctx.stroke();
    }

    // 3. Lane horizontal separator & event point baseline + ALL event dots!
    for (const row of laneLayout.rows) {
      const bottomY = row.top + row.height;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.beginPath();
      ctx.moveTo(0, bottomY + 0.5);
      ctx.lineTo(w, bottomY + 0.5);
      ctx.stroke();

      // Baseline rail for dots
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.beginPath();
      ctx.moveTo(0, row.dotsY);
      ctx.lineTo(w, row.dotsY);
      ctx.stroke();

      if (row.isCollapsed || row.lane.events.length === 0) continue;

      // Sort low priority first so kills/battles/skills/transfers render cleanly on top
      const sorted = [...row.lane.events].sort(
        (a, b) => getCategoryMeta(a.category).priority - getCategoryMeta(b.category).priority,
      );

      for (const ev of sorted) {
        const cx = frameToX(ev.frameIndex);
        if (cx < -6 || cx > w + 6) continue;
        const meta = getCategoryMeta(ev.category);
        const isSelected = ev.id === selectedEventId;
        const isHighImpact =
          ev.category === 'kill' ||
          ev.category === 'battle' ||
          ev.category === 'relic' ||
          ev.category === 'transfer' ||
          ev.category === 'skill';
        const r = isSelected ? 5.5 : ev.isRoutine ? 2.2 : isHighImpact ? 4.2 : 3.2;

        if (ev.category === 'kill' || isSelected) {
          ctx.fillStyle = isSelected ? 'rgba(56, 189, 248, 0.35)' : 'rgba(255, 92, 124, 0.32)';
          ctx.beginPath();
          ctx.arc(cx, row.dotsY, r + 3, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = ev.isRoutine ? 'rgba(148, 163, 184, 0.55)' : meta.color;
        ctx.beginPath();
        ctx.arc(cx, row.dotsY, r, 0, Math.PI * 2);
        ctx.fill();

        if (!ev.isRoutine) {
          ctx.strokeStyle = isSelected ? '#ffffff' : 'rgba(12, 16, 26, 0.85)';
          ctx.lineWidth = isSelected ? 1.5 : 1;
          ctx.stroke();
        }
      }
    }
  }, [laneLayout, plotWidth, rounds, selectedEventId, selectionEnd, selectionStart, viewEnd, viewStart, visibleSpan]);

  const xToFrame = useCallback(
    (localX: number) => {
      const ratio = Math.min(1, Math.max(0, localX / Math.max(1, plotWidth)));
      return Math.round(viewStart + ratio * visibleSpan);
    },
    [plotWidth, viewStart, visibleSpan],
  );

  const findNearestHoverTarget = useCallback(
    (localX: number, localY: number): HoverTipState => {
      const frameIndex = xToFrame(localX);
      const row = laneLayout.rows.find((r) => localY >= r.top && localY <= r.top + r.height);
      const roundObj =
        rounds.find((r) => frameIndex >= r.startFrame && frameIndex <= r.endFrame) ??
        rounds[rounds.length - 1];
      const round = roundObj?.round ?? 0;

      if (!row || row.isCollapsed) {
        return { x: localX, y: localY, frameIndex, round };
      }

      // Check closest event dot in this lane within 10px horizontally
      const toleranceFrames = Math.max(1, Math.round((10 / Math.max(1, plotWidth)) * visibleSpan));
      let bestEv: ReplayTimelineEvent | undefined;
      let bestScore = Infinity;
      for (const ev of row.lane.events) {
        const dist = Math.abs(ev.frameIndex - frameIndex);
        if (dist > toleranceFrames) continue;
        const score = dist * 20 - getCategoryMeta(ev.category).priority;
        if (score < bestScore) {
          bestScore = score;
          bestEv = ev;
        }
      }

      // Check span under pointer if in upper part of row
      let hitSpan: ReplayTimelineSpan | undefined;
      if (row.lane.hasSpans && localY < row.dotsY - 6) {
        hitSpan =
          row.lane.spans.find(
            (s) => s.level === 1 && frameIndex >= s.startFrame && frameIndex <= s.endFrame,
          ) ??
          row.lane.spans.find(
            (s) => s.level === 0 && frameIndex >= s.startFrame && frameIndex <= s.endFrame,
          );
      }

      return { x: localX, y: localY, frameIndex, round, event: bestEv, span: hitSpan };
    },
    [laneLayout.rows, plotWidth, rounds, visibleSpan, xToFrame],
  );

  const flushHover = useCallback(() => {
    rafRef.current = null;
    const mouse = latestMouseRef.current;
    const el = plotRef.current;
    if (!mouse || !el) return;
    const rect =
      plotRectRef.current ??
      (() => {
        const r = el.getBoundingClientRect();
        const cached = { left: r.left, width: r.width, top: r.top };
        plotRectRef.current = cached;
        return cached;
      })();
    const localX = Math.min(rect.width, Math.max(0, mouse.clientX - rect.left));
    const localY = mouse.clientY - rect.top;

    if (crosshairRef.current) {
      crosshairRef.current.style.opacity = '1';
      crosshairRef.current.style.transform = `translate3d(${Math.round(localX)}px, 0, 0)`;
    }
    const tip = findNearestHoverTarget(localX, localY);
    onHoverFrameChange?.(tip.frameIndex);
    setHoverTip(tip);
  }, [findNearestHoverTarget, onHoverFrameChange]);

  const handleMouseMove = (e: React.MouseEvent) => {
    latestMouseRef.current = { clientX: e.clientX, clientY: e.clientY };
    const pd = panDragRef.current;
    const rect = plotRectRef.current ?? plotRef.current?.getBoundingClientRect();
    if (pd && rect) {
      const localX = Math.min(rect.width, Math.max(0, e.clientX - rect.left));
      if (Math.abs(localX - pd.startX) > 3) pd.moved = true;
      const curFrame = xToFrame(localX);
      const maxIdx = Math.max(0, frameCount - 1);
      if (pd.mode === 'pan') {
        const deltaFrames = Math.round(((pd.startX - localX) / Math.max(1, plotWidth)) * (pd.origEnd - pd.origStart));
        const span = pd.origEnd - pd.origStart;
        const nextStart = Math.max(0, Math.min(maxIdx - span, pd.origStart + deltaFrames));
        onViewportChange(nextStart, nextStart + span);
      } else {
        const a = Math.min(pd.anchorFrame, curFrame);
        const b = Math.max(pd.anchorFrame, curFrame);
        setLiveBrush({ start: a, end: b });
        if (b - a >= 1) {
          onSelectRange(a, b, `框选区间 #${a} ~ #${b}`);
        }
      }
      return;
    }

    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(flushHover);
    }
  };

  const handleMouseLeave = () => {
    latestMouseRef.current = null;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (crosshairRef.current) crosshairRef.current.style.opacity = '0';
    onHoverFrameChange?.(null);
    setHoverTip(null);
    setIsDraggingPan(false);
    setLiveBrush(null);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    // Button 1 = Middle click always pans; Left click checks dragTool & Shift/Alt modifiers
    if (e.button !== 0 && e.button !== 1) return;
    const el = plotRef.current;
    if (!el) return;
    if (e.button === 1) e.preventDefault();
    const rect = el.getBoundingClientRect();
    plotRectRef.current = { left: rect.left, width: rect.width, top: rect.top };
    const localX = e.clientX - rect.left;
    const useBrush =
      e.button === 0 && (e.shiftKey || (dragTool === 'select' && !e.altKey));
    const anchor = xToFrame(localX);
    if (!useBrush) setIsDraggingPan(true);
    else setLiveBrush({ start: anchor, end: anchor });
    panDragRef.current = {
      mode: useBrush ? 'brush' : 'pan',
      startX: localX,
      anchorFrame: anchor,
      origStart: viewStart,
      origEnd: viewEnd,
      moved: false,
    };
  };

  const handleMouseUp = (e: React.MouseEvent) => {
    const pd = panDragRef.current;
    panDragRef.current = null;
    setIsDraggingPan(false);
    setLiveBrush(null);
    if (!pd || pd.moved) return;
    // Click on canvas without dragging picks nearest event dot if close
    const rect = plotRectRef.current ?? plotRef.current?.getBoundingClientRect();
    if (!rect) return;
    const hit = findNearestHoverTarget(e.clientX - rect.left, e.clientY - rect.top);
    if (hit.event) {
      onSelectEvent(hit.event);
      if (e.ctrlKey || e.metaKey || e.altKey) {
        const pad = 12;
        onViewportChange(
          Math.max(0, hit.event.frameIndex - pad),
          Math.min(Math.max(1, frameCount - 1), hit.event.frameIndex + pad),
        );
      }
    }
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    const rect = plotRectRef.current ?? plotRef.current?.getBoundingClientRect();
    if (!rect) return;
    const hit = findNearestHoverTarget(e.clientX - rect.left, e.clientY - rect.top);
    if (hit.event) {
      onSelectEvent(hit.event);
      const pad = 12;
      onViewportChange(
        Math.max(0, hit.event.frameIndex - pad),
        Math.min(Math.max(1, frameCount - 1), hit.event.frameIndex + pad),
      );
    } else if (hit.span) {
      const dur = hit.span.endFrame - hit.span.startFrame + 1;
      const pad = Math.max(4, Math.round(dur * 0.2));
      onSelectSpan(hit.span);
      onViewportChange(
        Math.max(0, hit.span.startFrame - pad),
        Math.min(Math.max(1, frameCount - 1), hit.span.endFrame + pad),
      );
    }
  };

  // Shift+Wheel or trackpad horizontal deltaX pans horizontally without changing zoom
  const hScrollRef = useRef({ viewStart, viewEnd, frameCount, plotWidth, onViewportChange });
  hScrollRef.current = { viewStart, viewEnd, frameCount, plotWidth, onViewportChange };
  useEffect(() => {
    const el = plotRef.current;
    if (!el) return;
    const onWheelPan = (e: WheelEvent) => {
      const { viewStart: vs, viewEnd: ve, frameCount: fc, plotWidth: pw, onViewportChange: setVp } =
        hScrollRef.current;
      const curSpan = Math.max(1, ve - vs);
      const maxIdx = Math.max(1, fc - 1);
      if (curSpan >= maxIdx) return;

      const horizontalDelta =
        Math.abs(e.deltaX) > Math.abs(e.deltaY)
          ? e.deltaX
          : e.shiftKey
            ? e.deltaY
            : 0;
      if (Math.abs(horizontalDelta) < 1) return;
      e.preventDefault();
      const rawStep = Math.round((horizontalDelta / Math.max(1, pw)) * curSpan * 1.1);
      const stepFrames = rawStep === 0 ? (horizontalDelta > 0 ? 1 : -1) : rawStep;
      const nextStart = Math.max(0, Math.min(maxIdx - curSpan, vs + stepFrames));
      setVp(nextStart, nextStart + curSpan);
    };
    el.addEventListener('wheel', onWheelPan, { passive: false });
    return () => el.removeEventListener('wheel', onWheelPan);
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const frameToPct = (f: number) => ((f - viewStart) / visibleSpan) * 100;

  return (
    <div className="tl-tracks-shell" role="region" aria-label={ts('多玩家帧级时间轴轨道')}>
      {/* Left sticky lane labels */}
      <div className="tl-lane-headers" style={{ height: laneLayout.totalHeight }}>
        <div className="tl-lane-ruler-stub" style={{ height: laneLayout.rulerHeight }}>
          <span>{ts('泳道 / 单位')}</span>
        </div>
        {laneLayout.rows.map(({ lane, isCollapsed, height }) => {
          const evCount = lane.events.length;
          return (
            <button
              key={lane.key}
              type="button"
              className={`tl-lane-header-row kind-${lane.kind}${isCollapsed ? ' collapsed' : ''}`}
              style={{ height }}
              onClick={() =>
                setCollapsed((prev) => ({ ...prev, [lane.key]: !prev[lane.key] }))
              }
              title={ts('点击折叠或展开该泳道')}
            >
              <span className="tl-lane-chevron">{isCollapsed ? '▸' : '▾'}</span>
              {lane.avatar ? (
                <img
                  src={lane.avatar}
                  alt=""
                  className="tl-lane-avatar"
                  onError={(e) => {
                    e.currentTarget.hidden = true;
                  }}
                />
              ) : (
                <span className="tl-lane-avatar-fallback">{lane.title.slice(0, 1)}</span>
              )}
              <div className="tl-lane-header-text">
                <div className="tl-lane-title-line">
                  <strong>{lane.title}</strong>
                  {lane.badge ? <span className="tl-lane-mvp">{lane.badge}</span> : null}
                </div>
                {!isCollapsed && lane.subtitle ? (
                  <span className="tl-lane-sub">{lane.subtitle} · {evCount}</span>
                ) : null}
              </div>
            </button>
          );
        })}
      </div>

      {/* Right synchronized trace plot */}
      <div
        ref={plotRef}
        className={`tl-tracks-plot mode-${dragTool}${isDraggingPan ? ' is-grabbing' : ''}`}
        style={{ height: laneLayout.totalHeight }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        onDoubleClick={handleDoubleClick}
      >
        <canvas
          ref={canvasRef}
          className="tl-tracks-canvas"
          style={{ height: laneLayout.totalHeight }}
        />

        {/* Visible Spans layer (Phase bars) */}
        <div className="tl-spans-layer" style={{ height: laneLayout.totalHeight }}>
          {laneLayout.rows.map(({ lane, isCollapsed, top }) => {
            if (isCollapsed || !lane.hasSpans) return null;
            return lane.spans.map((span) => {
              const clampedStart = Math.max(viewStart, span.startFrame);
              const clampedEnd = Math.min(viewEnd, span.endFrame);
              const left = Math.max(0, frameToPct(clampedStart));
              const right = Math.min(100, frameToPct(clampedEnd + 0.8));
              const wPct = Math.max(0.35, right - left);
              const approxPx = (wPct / 100) * plotWidth;
              const isSelected = span.id === selectedSpanId;
              const meta = getCategoryMeta(span.category);
              const rowY = span.level === 0 ? top + 4 : top + 27;
              const rowH = span.level === 0 ? 19 : 23;
              const durationFrames = span.endFrame - span.startFrame + 1;
              const timeTag = span.timerSeconds ? ` · ${span.timerSeconds}s` : '';

              return (
                <button
                  key={span.id}
                  type="button"
                  className={`tl-span-bar level-${span.level}${isSelected ? ' selected' : ''}`}
                  style={{
                    left: `${left}%`,
                    width: `${wPct}%`,
                    top: rowY,
                    height: rowH,
                    background: span.level === 0 ? 'rgba(148, 163, 184, 0.14)' : meta.bg,
                    borderColor: isSelected ? '#ffffff' : meta.border,
                    color: span.level === 0 ? '#cbd5e1' : '#f8fafc',
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectSpan(span);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    const pad = Math.max(4, Math.round(durationFrames * 0.2));
                    onViewportChange(
                      Math.max(0, span.startFrame - pad),
                      Math.min(Math.max(1, frameCount - 1), span.endFrame + pad),
                    );
                    onSelectSpan(span);
                  }}
                  title={`${span.title} (#${span.startFrame}~#${span.endFrame} · ${durationFrames}帧${timeTag})${span.subtitle ? ` | ${span.subtitle}` : ''}`}
                >
                  {approxPx >= 42 ? (
                    <span className="tl-span-inner">
                      {(span.targetAvatar || span.icon) && approxPx >= 86 ? (
                        <img
                          src={span.targetAvatar || span.icon}
                          alt=""
                          className="tl-span-mini-icon"
                          onError={(e) => {
                            e.currentTarget.hidden = true;
                          }}
                        />
                      ) : null}
                      <span className="tl-span-title">{span.title}</span>
                      {approxPx >= 115 ? (
                        <span className="tl-span-dur">
                          {durationFrames}帧{timeTag}
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                </button>
              );
            });
          })}
        </div>

        {/* Live brush overlay while sweeping range */}
        {liveBrush && liveBrush.end > liveBrush.start ? (
          <div
            className="tl-live-brush"
            style={{
              left: `${Math.max(0, frameToPct(liveBrush.start))}%`,
              width: `${Math.max(0.4, frameToPct(liveBrush.end) - Math.max(0, frameToPct(liveBrush.start)))}%`,
            }}
          >
            <span className="tl-live-brush-label">
              #{liveBrush.start} ~ #{liveBrush.end} ({liveBrush.end - liveBrush.start + 1} 帧)
            </span>
          </div>
        ) : null}

        {/* GPU vertical crosshair */}
        <div ref={crosshairRef} className="tl-crosshair" style={{ opacity: 0 }} />

        {/* Lightweight floating hover preview */}
        {hoverTip ? (
          <div
            className="tl-hover-tooltip"
            style={{
              left: Math.min(Math.max(8, hoverTip.x + 14), Math.max(8, plotWidth - 280)),
              top: Math.max(34, Math.min(hoverTip.y + 10, laneLayout.totalHeight - 108)),
            }}
          >
            <div className="tl-hover-head">
              <span className="tl-hover-frame">#{hoverTip.frameIndex}</span>
              {hoverTip.round > 0 ? <span className="tl-hover-round">R{hoverTip.round}</span> : null}
              {hoverTip.event ? (
                <span
                  className="tl-hover-cat"
                  style={{ color: getCategoryMeta(hoverTip.event.category).color }}
                >
                  {getCategoryMeta(hoverTip.event.category).label}
                </span>
              ) : hoverTip.span ? (
                <span
                  className="tl-hover-cat"
                  style={{ color: getCategoryMeta(hoverTip.span.category).color }}
                >
                  {hoverTip.span.title}
                </span>
              ) : null}
            </div>
            {hoverTip.event ? (
              <div className="tl-hover-body">
                <div className="tl-hover-title-row">
                  {resolveEventIcon(hoverTip.event, assetLookup) ? (
                    <img
                      src={resolveEventIcon(hoverTip.event, assetLookup)}
                      alt=""
                      className="tl-hover-icon"
                      onError={(e) => {
                        e.currentTarget.hidden = true;
                      }}
                    />
                  ) : null}
                  <strong>{hoverTip.event.title}</strong>
                </div>
                <p>{hoverTip.event.detail}</p>
              </div>
            ) : hoverTip.span ? (
              <div className="tl-hover-body">
                <strong>
                  #{hoverTip.span.startFrame} ~ #{hoverTip.span.endFrame}（
                  {hoverTip.span.endFrame - hoverTip.span.startFrame + 1} 帧
                  {hoverTip.span.timerSeconds ? ` · 限秒 ${hoverTip.span.timerSeconds}s` : ''}）
                </strong>
                {hoverTip.span.subtitle ? <p>{hoverTip.span.subtitle}</p> : null}
              </div>
            ) : (
              <div className="tl-hover-body">
                <p>{ts('Shift+拖拽可框选任意帧片段，在顶部总览曲线图内滚动鼠标滚轮可缩放')}</p>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
