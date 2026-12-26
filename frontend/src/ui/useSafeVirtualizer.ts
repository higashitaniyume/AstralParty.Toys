import {
  observeElementRect,
  useVirtualizer,
  type PartialKeys,
  type VirtualItem,
  type Virtualizer,
  type VirtualizerOptions,
} from '@tanstack/react-virtual';

const DEFAULT_FALLBACK_RECT = { width: 800, height: 600 };

export interface SafeVirtualizerResult<TScrollElement extends Element, TItemElement extends Element> {
  /** Underlying TanStack Virtualizer instance for imperative helpers such as scrollToIndex. */
  virtualizer: Virtualizer<TScrollElement, TItemElement>;
  /** Fresh snapshot of visible virtual items for the current render (safe under React Compiler). */
  virtualItems: VirtualItem[];
  /** Total scrollable extent in pixels. */
  totalSize: number;
  /** Safe ref callback that measures real DOM rows while ignoring 0px jsdom/hidden boxes. */
  measureRow: (node: TItemElement | null) => void;
}

/**
 * Wrapper around `@tanstack/react-virtual`'s `useVirtualizer` that:
 * 1. Opts out of React Compiler memoization inside the hook so mutable `Virtualizer` state
 *    updates always emit fresh `virtualItems` and `totalSize` snapshots to compiled callers.
 * 2. Preserves `initialRect` when the scroll container measures `0x0` (hidden tab panels or jsdom),
 *    then automatically switches to live `ResizeObserver` measurements once visible.
 */
export function useSafeVirtualizer<TScrollElement extends Element, TItemElement extends Element>(
  options: PartialKeys<
    VirtualizerOptions<TScrollElement, TItemElement>,
    'observeElementRect' | 'observeElementOffset' | 'scrollToFn'
  >,
): SafeVirtualizerResult<TScrollElement, TItemElement> {
  'use no memo';

  const fallbackRect = options.initialRect ?? DEFAULT_FALLBACK_RECT;
  const virtualizer = useVirtualizer({
    ...options,
    initialRect: fallbackRect,
    observeElementRect: (instance, cb) =>
      observeElementRect(instance, (rect) => {
        if (rect.width === 0 && rect.height === 0) {
          cb(fallbackRect);
        } else {
          cb(rect);
        }
      }),
  });

  const measureRow = (node: TItemElement | null) => {
    if (node && node.getBoundingClientRect().height > 0) {
      virtualizer.measureElement(node);
    }
  };

  return {
    virtualizer,
    virtualItems: virtualizer.getVirtualItems(),
    totalSize: virtualizer.getTotalSize(),
    measureRow,
  };
}
