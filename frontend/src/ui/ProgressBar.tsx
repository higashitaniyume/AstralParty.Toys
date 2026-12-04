export type ProgressBarTone = 'accent' | 'success' | 'error' | 'warning';
export type ProgressBarSize = 'sm' | 'md';

export interface ProgressBarProps {
  value?: number | null;
  max?: number;
  tone?: ProgressBarTone;
  size?: ProgressBarSize;
  label?: string;
  className?: string;
}

export function ProgressBar({
  value,
  max = 100,
  tone = 'accent',
  size = 'md',
  label,
  className,
}: ProgressBarProps) {
  const safeMax = max > 0 ? max : 100;
  const isDeterminate = typeof value === 'number' && Number.isFinite(value);
  const clamped = isDeterminate ? Math.max(0, Math.min(safeMax, value)) : undefined;

  const classes = [
    'ui-progress',
    tone !== 'accent' ? `is-${tone}` : '',
    size === 'sm' ? 'is-sm' : '',
    className || '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <progress
      className={classes}
      max={safeMax}
      {...(clamped !== undefined ? { value: clamped } : {})}
      aria-label={label}
    />
  );
}
