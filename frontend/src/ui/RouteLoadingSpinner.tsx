import { useI18n } from '@/i18n/context';

export interface RouteLoadingSpinnerProps {
  /** Optional status caption shown below the rotating progress ring. */
  label?: string;
  /** Compact variant for in-page tab panels rather than full-page routes. */
  compact?: boolean;
}

/**
 * Centered rotating circular progress spinner used as Suspense fallback
 * when lazy-loaded pages or heavy sub-tabs are loading.
 */
export function RouteLoadingSpinner({ label, compact = false }: RouteLoadingSpinnerProps) {
  const { ts } = useI18n();
  const text = label ?? ts('正在加载页面…');

  return (
    <div
      className={`v2-route-loader${compact ? ' is-compact' : ''}`}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <svg
        className="v2-route-spinner"
        viewBox="0 0 40 40"
        aria-hidden="true"
      >
        <circle className="v2-route-spinner-track" cx="20" cy="20" r="16" />
        <circle className="v2-route-spinner-arc" cx="20" cy="20" r="16" />
      </svg>
      <span className="v2-route-loader-text">{text}</span>
    </div>
  );
}
