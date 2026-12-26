import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '@/i18n/context';
import type { ReplayTimelineEvent, ReplayTimelineRound } from '../replaysStore';
import { intervalIndex } from './timelineIndex';
import { getCategoryMeta } from './timelineModel';
import styles from '../ReplaysTimeline.module.css';
import sharedStyles from '../ReplaysReport.module.css';

interface TimelineOverviewStripProps {
  frameCount: number;
  rounds: ReplayTimelineRound[];
  events: ReplayTimelineEvent[];
  viewStart: number;
  viewEnd: number;
  selectionStart: number;
  selectionEnd: number;
  onViewportChange: (start: number, end: number) => void;
  onSelectRange: (start: number, end: number, label?: string) => void;
  onResetZoom: () => void;
}

type DragMode = 'new' | 'move' | 'left' | 'right';

export function TimelineOverviewStrip({
  frameCount,
  rounds,
  events,
  viewStart,
  viewEnd,
  selectionStart,
  selectionEnd,
  onViewportChange,
  onSelectRange,
  onResetZoom,
}: TimelineOverviewStripProps) {
  const { ts } = useI18n();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [widthPx, setWidthPx] = useState(800);
  const [hoverInfo, setHoverInfo] = useState<{ pct: number; frame: number; round: number } | null>(null);
  const [newSelection, setNewSelection] = useState<{ start: number; end: number } | null>(null);
  const dragRef = useRef<{
    mode: DragMode;
    anchorFrame: number;
    origStart: number;
    origEnd: number;
    rectLeft: number;
    rectWidth: number;
    moved: boolean;
  } | null>(null);

  const safeTotal = Math.max(1, frameCount);
  const roundIndex = useMemo(() => intervalIndex(rounds), [rounds]);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const measure = () => {
      const next = Math.max(240, Math.round(el.clientWidth || 800));
      setWidthPx(next);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Pre-bucket density columns for ultra-fast minimap redraw
  const bucketData = useMemo(() => {
    const cols = Math.max(120, Math.min(480, Math.floor(widthPx / 2)));
    const combat = new Uint16Array(cols);
    const skill = new Uint16Array(cols);
    const gold = new Uint16Array(cols);
    const misc = new Uint16Array(cols);
    const killCols = new Uint8Array(cols);
    const maxIdx = Math.max(1, safeTotal - 1);

    for (const ev of events) {
      if (ev.isRoutine) continue;
      const col = Math.min(cols - 1, Math.max(0, Math.floor((ev.frameIndex / maxIdx) * (cols - 1))));
      if (ev.category === 'kill') {
        killCols[col] = 1;
        combat[col] = (combat[col] ?? 0) + 1;
      } else if (ev.category === 'battle' || ev.category === 'damage' || ev.category === 'heal') {
        combat[col] = (combat[col] ?? 0) + 1;
      } else if (ev.category === 'skill' || ev.category === 'card' || ev.category === 'buff') {
        skill[col] = (skill[col] ?? 0) + 1;
      } else if (ev.category === 'gold' || ev.category === 'transfer' || ev.category === 'shop') {
        gold[col] = (gold[col] ?? 0) + 1;
      } else {
        misc[col] = (misc[col] ?? 0) + 1;
      }
    }

    let maxHeight = 1;
    for (let i = 0; i < cols; i++) {
      const sum = (combat[i] ?? 0) + (skill[i] ?? 0) + (gold[i] ?? 0) + (misc[i] ?? 0);
      if (sum > maxHeight) maxHeight = sum;
    }

    return { cols, combat, skill, gold, misc, killCols, maxHeight };
  }, [events, safeTotal, widthPx]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const h = 58;
    const w = widthPx;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Ruler band (top 18px)
    ctx.fillStyle = 'rgba(11, 14, 22, 0.72)';
    ctx.fillRect(0, 0, w, 18);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.beginPath();
    ctx.moveTo(0, 18.5);
    ctx.lineTo(w, 18.5);
    ctx.stroke();

    const maxIdx = Math.max(1, safeTotal - 1);
    const frameToX = (f: number) => (f / maxIdx) * w;

    // Frame tick lines every ~120px
    const stepTarget = Math.max(1, Math.round((safeTotal / Math.max(3, w / 110)) / 50) * 50 || 10);
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'top';
    for (let f = 0; f <= maxIdx; f += stepTarget) {
      const x = frameToX(f);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.beginPath();
      ctx.moveTo(x, 12);
      ctx.lineTo(x, h);
      ctx.stroke();
      ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
      if (x + 28 < w) ctx.fillText(`#${f}`, x + 3, 3);
    }

    // Round markers R1, R2...
    let lastLabelX = -100;
    ctx.font = '700 10px system-ui, sans-serif';
    for (const r of rounds) {
      if (r.round <= 0) continue;
      const x = frameToX(r.startFrame);
      ctx.strokeStyle = 'rgba(245, 185, 66, 0.35)';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();

      if (x - lastLabelX >= 26) {
        ctx.fillStyle = '#f5b942';
        ctx.fillText(`R${r.round}`, Math.min(w - 20, x + 3), 3);
        lastLabelX = x;
      }
    }

    // Stacked activity density bars in bottom 38px
    const { cols, combat, skill, gold, misc, killCols, maxHeight } = bucketData;
    const barW = Math.max(1.5, w / cols);
    const chartBottom = h - 2;
    const maxBarH = 34;

    for (let i = 0; i < cols; i++) {
      const x = (i / cols) * w;
      const parts: Array<[number, string]> = [
        [combat[i] ?? 0, getCategoryMeta('battle').color],
        [skill[i] ?? 0, getCategoryMeta('skill').color],
        [gold[i] ?? 0, getCategoryMeta('gold').color],
        [misc[i] ?? 0, getCategoryMeta('relic').color],
      ];
      let y = chartBottom;
      for (const [val, color] of parts) {
        if (val <= 0) continue;
        const barH = Math.max(2, (val / maxHeight) * maxBarH);
        ctx.fillStyle = color;
        ctx.fillRect(x, y - barH, Math.max(1, barW - 0.5), barH);
        y -= barH;
      }
      if (killCols[i]) {
        ctx.fillStyle = '#ff5c7c';
        ctx.fillRect(x, 19, Math.max(2, barW), 3);
      }
    }

    // Selection range highlight strip along bottom
    if (selectionEnd >= selectionStart) {
      const sx1 = frameToX(selectionStart);
      const sx2 = Math.max(sx1 + 3, frameToX(selectionEnd));
      ctx.fillStyle = 'rgba(56, 189, 248, 0.9)';
      ctx.fillRect(sx1, h - 3, sx2 - sx1, 3);
    }
  }, [bucketData, rounds, safeTotal, selectionEnd, selectionStart, widthPx]);

  const clientXToFrame = useCallback(
    (clientX: number, rectLeft: number, rectWidth: number) => {
      const ratio = Math.min(1, Math.max(0, (clientX - rectLeft) / Math.max(1, rectWidth)));
      return Math.round(ratio * Math.max(0, safeTotal - 1));
    },
    [safeTotal],
  );

  const beginDrag = (e: React.PointerEvent, mode: DragMode) => {
    const el = trackRef.current;
    if (!el) return;
    e.stopPropagation();
    el.setPointerCapture?.(e.pointerId);
    const rect = el.getBoundingClientRect();
    dragRef.current = {
      mode,
      anchorFrame: clientXToFrame(e.clientX, rect.left, rect.width),
      origStart: viewStart,
      origEnd: viewEnd,
      rectLeft: rect.left,
      rectWidth: rect.width,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const el = trackRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const frame = Math.round(ratio * Math.max(0, safeTotal - 1));
      const rObj = roundIndex.at(frame);
      setHoverInfo({ pct: ratio * 100, frame, round: rObj?.round ?? 0 });
    }

    const d = dragRef.current;
    if (!d) return;
    d.moved = true;
    const curFrame = clientXToFrame(e.clientX, d.rectLeft, d.rectWidth);
    const maxIdx = Math.max(0, safeTotal - 1);
    const minSpan = Math.min(maxIdx, 4);

    if (d.mode === 'new') {
      const a = Math.min(d.anchorFrame, curFrame);
      const b = Math.max(d.anchorFrame, curFrame);
      setNewSelection({ start: a, end: b });
      if (b - a >= minSpan) {
        onViewportChange(a, b);
      }
    } else if (d.mode === 'move') {
      const span = d.origEnd - d.origStart;
      const delta = curFrame - d.anchorFrame;
      const nextStart = Math.max(0, Math.min(maxIdx - span, d.origStart + delta));
      onViewportChange(nextStart, nextStart + span);
    } else if (d.mode === 'left') {
      const nextStart = Math.min(d.origEnd - minSpan, Math.max(0, curFrame));
      onViewportChange(nextStart, d.origEnd);
    } else if (d.mode === 'right') {
      const nextEnd = Math.max(d.origStart + minSpan, Math.min(maxIdx, curFrame));
      onViewportChange(d.origStart, nextEnd);
    }
  };

  const endDrag = (e: React.PointerEvent) => {
    const d = dragRef.current;
    setNewSelection(null);
    if (!d) return;
    dragRef.current = null;
    if (d.mode === 'new' && !d.moved) {
      // Single click on overview: if zoomed in, re-center window at clicked frame; otherwise select that round
      const curSpan = d.origEnd - d.origStart;
      const maxIdx = Math.max(0, safeTotal - 1);
      if (curSpan < maxIdx - 2) {
        const nextStart = Math.max(0, Math.min(maxIdx - curSpan, Math.round(d.anchorFrame - curSpan / 2)));
        onViewportChange(nextStart, nextStart + curSpan);
        return;
      }
      const clickedRound = roundIndex.at(d.anchorFrame);
      if (clickedRound) {
        onSelectRange(
          clickedRound.startFrame,
          clickedRound.endFrame,
          clickedRound.round > 0 ? `第 ${clickedRound.round} 回合` : '开局阶段',
        );
      }
      return;
    }
    if (d.mode === 'new' && d.moved) {
      const curFrame = clientXToFrame(e.clientX, d.rectLeft, d.rectWidth);
      const a = Math.min(d.anchorFrame, curFrame);
      const b = Math.max(d.anchorFrame, curFrame);
      if (b - a >= 4) {
        onViewportChange(a, b);
        onSelectRange(a, b, `视野区间 #${a} ~ #${b}`);
      }
    }
  };

  const maxIdx = Math.max(1, safeTotal - 1);
  const wheelStateRef = useRef({ viewStart, viewEnd, maxIdx, onViewportChange });
  wheelStateRef.current = { viewStart, viewEnd, maxIdx, onViewportChange };

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) < 1 && Math.abs(e.deltaX) < 1) return;
      e.preventDefault();
      const { viewStart: vs, viewEnd: ve, maxIdx: mx, onViewportChange: setVp } = wheelStateRef.current;
      const curSpan = Math.max(1, ve - vs);

      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        const rect = el.getBoundingClientRect();
        const shift = Math.round((e.deltaX / Math.max(1, rect.width)) * curSpan);
        const nextStart = Math.max(0, Math.min(mx - curSpan, vs + shift));
        setVp(nextStart, nextStart + curSpan);
        return;
      }

      const rect = el.getBoundingClientRect();
      const hoverRatio = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const hoverFrame = Math.round(hoverRatio * mx);
      const factor = e.deltaY < 0 ? 0.72 : 1.38;
      const nextSpan = Math.min(mx, Math.max(8, Math.round(curSpan * factor)));
      // Keep the frame under the cursor anchored if it's already inside the brush; otherwise center around it
      const anchorInView =
        hoverFrame >= vs && hoverFrame <= ve
          ? (hoverFrame - vs) / curSpan
          : 0.5;
      const nextStart = Math.max(0, Math.min(mx - nextSpan, Math.round(hoverFrame - anchorInView * nextSpan)));
      setVp(nextStart, nextStart + nextSpan);
    };
    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', onNativeWheel);
  }, []);

  const leftPct = (viewStart / maxIdx) * 100;
  const rightPct = (viewEnd / maxIdx) * 100;

  return (
    <div className={styles.tlOverviewShell}>
      <div className={styles.tlOverviewRounds} aria-label={ts('回合快速定位')}>
        <button
          type="button"
          className={`${styles.tlRoundPill}${viewStart === 0 && viewEnd >= safeTotal - 1 ? ' active' : ''}`}
          onClick={onResetZoom}
          title={ts('查看整局全览')}
        >
          {ts('全览')} · {safeTotal.toLocaleString()} {ts('帧')}
        </button>
        {rounds
          .filter((r) => r.round > 0)
          .map((r) => {
            const isActive = selectionStart === r.startFrame && selectionEnd === r.endFrame;
            return (
              <button
                key={r.round}
                type="button"
                className={`${styles.tlRoundPill}${isActive ? ' active' : ''}`}
                onClick={() => {
                  onViewportChange(r.startFrame, Math.max(r.startFrame + 1, r.endFrame));
                  onSelectRange(r.startFrame, r.endFrame, `第 ${r.round} 回合`);
                }}
                title={`R${r.round}: #${r.startFrame} ~ #${r.endFrame} (${r.endFrame - r.startFrame + 1} 帧)`}
              >
                <span>R{r.round}</span>
                {r.battleCount > 0 ? <em className={styles.tlRoundPillDot} /> : null}
              </button>
            );
          })}
      </div>

      <div
        ref={trackRef}
        className={styles.tlOverviewTrack}
        onPointerDown={(e) => beginDrag(e, 'new')}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerLeave={() => setHoverInfo(null)}
        onDoubleClick={onResetZoom}
        role="region"
        aria-label={ts('全局帧时间轴总览')}
      >
        <canvas ref={canvasRef} className={styles.tlOverviewCanvas} />
        {hoverInfo ? (
          <>
            <div className={styles.tlOverviewHoverLine} style={{ left: `${hoverInfo.pct}%` }} />
            <div
              className={styles.tlOverviewHoverBadge}
              style={{ left: `${Math.min(88, Math.max(2, hoverInfo.pct))}%` }}
            >
              {hoverInfo.round > 0 ? `R${hoverInfo.round} · ` : ''}#{hoverInfo.frame}
            </div>
          </>
        ) : null}
        <div className={styles.tlOverviewCurtainLeft} style={{ width: `${leftPct}%` }} />
        <div
          className={styles.tlOverviewCurtainRight}
          style={{ left: `${rightPct}%`, width: `${Math.max(0, 100 - rightPct)}%` }}
        />
        <div
          className={styles.tlOverviewBrush}
          style={{ left: `${leftPct}%`, width: `${Math.max(0.8, rightPct - leftPct)}%` }}
        >
          {rightPct - leftPct < 99.5 ? (
            <div
              className={styles.tlOverviewBrushMover}
              onPointerDown={(e) => beginDrag(e, 'move')}
              title={ts('拖动顶部条平移视野；在曲线主体长按拖拽可重新框选视野范围')}
            />
          ) : null}
          <div
            className={`${sharedStyles.tlOverviewHandle} ${sharedStyles.left}`}
            onPointerDown={(e) => beginDrag(e, 'left')}
            title={ts('拖动调整起始帧')}
          />
          <div
            className={`${sharedStyles.tlOverviewHandle} ${sharedStyles.right}`}
            onPointerDown={(e) => beginDrag(e, 'right')}
            title={ts('拖动调整结束帧')}
          />
        </div>
        {newSelection && newSelection.end > newSelection.start ? (
          <div
            className={styles.tlOverviewNewBadge}
            style={{
              left: `${Math.min(82, Math.max(2, (((newSelection.start + newSelection.end) / 2) / maxIdx) * 100))}%`,
            }}
          >
            #{newSelection.start} ~ #{newSelection.end} ({newSelection.end - newSelection.start + 1} 帧)
          </div>
        ) : null}
      </div>
    </div>
  );
}
