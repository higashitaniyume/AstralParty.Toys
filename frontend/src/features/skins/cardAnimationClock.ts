/**
 * Shared requestAnimationFrame clock and viewport visibility gating for animated card previews.
 *
 * Replaces per-card `setTimeout` loops so visible animated cards advance on one shared
 * `requestAnimationFrame` loop while off-screen or hidden cards stop ticking immediately.
 */

export interface CardAnimationSubscriptionOptions {
  /** Target animation frames per second. */
  fps: number;
  /** Total number of frames in the sequence. */
  frameCount: number;
  /** Callback invoked only when the displayed frame index changes. */
  onFrame: (frameIndex: number) => void;
}

interface ActiveEntry {
  element: HTMLElement | null;
  fps: number;
  frameCount: number;
  onFrame: (frameIndex: number) => void;
  startTime: number;
  lastFrame: number;
  visible: boolean;
  skippedByContentVisibility: boolean;
  isActive: boolean;
}

class SharedCardAnimationClock {
  private readonly entries = new Set<ActiveEntry>();
  private rafId = 0;
  private visibilityBound = false;
  private io: IntersectionObserver | null = null;
  private readonly elementToEntry = new WeakMap<Element, ActiveEntry>();

  subscribe(element: HTMLElement | null, options: CardAnimationSubscriptionOptions): () => void {
    const fps = Number.isFinite(options.fps) && options.fps > 0 ? options.fps : 1;
    const frameCount = Number.isFinite(options.frameCount) && options.frameCount > 0 ? Math.floor(options.frameCount) : 1;

    const entry: ActiveEntry = {
      element,
      fps,
      frameCount,
      onFrame: options.onFrame,
      startTime: performance.now(),
      lastFrame: -1,
      visible: true,
      skippedByContentVisibility: false,
      isActive: true,
    };

    this.entries.add(entry);
    this.ensureDocumentVisibilityListener();

    let onContentVisChange: ((event: Event) => void) | null = null;

    if (element) {
      this.elementToEntry.set(element, entry);

      // Prefer native content-visibility lifecycle notification when supported, paired with
      // IntersectionObserver so off-screen cards in standard scroll containers also pause.
      if (typeof document !== 'undefined' && 'contentVisibility' in document.documentElement.style) {
        onContentVisChange = (event: Event) => {
          const skipped = Boolean((event as Event & { skipped?: boolean }).skipped);
          entry.skippedByContentVisibility = skipped;
          this.recomputeEntryState(entry);
        };
        element.addEventListener('contentvisibilityautostatechange', onContentVisChange);
      }

      const io = this.ensureIntersectionObserver();
      if (io) {
        io.observe(element);
      }
    }

    this.recomputeEntryState(entry);

    // Emit initial frame synchronously when visible so the UI updates without waiting for next rAF.
    if (entry.isActive) {
      entry.lastFrame = 0;
      entry.onFrame(0);
    }

    return () => {
      this.entries.delete(entry);
      if (element) {
        if (onContentVisChange) {
          element.removeEventListener('contentvisibilityautostatechange', onContentVisChange);
        }
        this.io?.unobserve(element);
        this.elementToEntry.delete(element);
      }
      this.syncLoopState();
    };
  }

  /** Exposed for unit tests to inspect active running state without leaking internal fields. */
  get activeCount(): number {
    let count = 0;
    for (const entry of this.entries) {
      if (entry.isActive) count += 1;
    }
    return count;
  }

  /** Exposed for unit tests to verify whether the shared rAF loop is currently scheduled. */
  get isLoopRunning(): boolean {
    return this.rafId !== 0;
  }

  private ensureDocumentVisibilityListener(): void {
    if (this.visibilityBound || typeof document === 'undefined') return;
    this.visibilityBound = true;
    document.addEventListener('visibilitychange', this.handleDocumentVisibilityChange);
  }

  private readonly handleDocumentVisibilityChange = (): void => {
    for (const entry of this.entries) {
      this.recomputeEntryState(entry);
    }
  };

  private ensureIntersectionObserver(): IntersectionObserver | null {
    if (this.io) return this.io;
    if (typeof globalThis.IntersectionObserver !== 'function') return null;
    this.io = new IntersectionObserver(
      (records) => {
        for (const rec of records) {
          const entry = this.elementToEntry.get(rec.target);
          if (!entry) continue;
          entry.visible = rec.isIntersecting;
          this.recomputeEntryState(entry);
        }
      },
      { rootMargin: '120px' },
    );
    return this.io;
  }

  private recomputeEntryState(entry: ActiveEntry): void {
    const docVisible = typeof document === 'undefined' || !document.hidden;
    const nextActive = docVisible && entry.visible && !entry.skippedByContentVisibility;
    if (nextActive && !entry.isActive) {
      // Resume smoothly from the last shown frame instead of jumping wildly after long pauses.
      const frameOffset = entry.lastFrame >= 0 ? entry.lastFrame : 0;
      entry.startTime = performance.now() - (frameOffset * 1000) / entry.fps;
    }
    entry.isActive = nextActive;
    this.syncLoopState();
  }

  private syncLoopState(): void {
    const hasActive = this.activeCount > 0;
    if (hasActive && this.rafId === 0) {
      this.rafId = requestAnimationFrame(this.tick);
    } else if (!hasActive && this.rafId !== 0) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private readonly tick = (now: number): void => {
    this.rafId = 0;
    let hasActive = false;

    for (const entry of this.entries) {
      if (!entry.isActive) continue;
      hasActive = true;
      const elapsed = Math.max(0, now - entry.startTime);
      const frame = Math.floor((elapsed * entry.fps) / 1000) % entry.frameCount;
      if (frame !== entry.lastFrame) {
        entry.lastFrame = frame;
        entry.onFrame(frame);
      }
    }

    if (hasActive) {
      this.rafId = requestAnimationFrame(this.tick);
    }
  };
}

/** Singleton shared clock used by animated card previews across the UI. */
export const cardAnimationClock = new SharedCardAnimationClock();

/**
 * Subscribe a card preview element to the shared rAF animation clock with visibility gating.
 */
export function subscribeCardAnimation(
  element: HTMLElement | null,
  options: CardAnimationSubscriptionOptions,
): () => void {
  return cardAnimationClock.subscribe(element, options);
}
