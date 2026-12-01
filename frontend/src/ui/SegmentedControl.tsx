import type { ReactNode } from 'react';

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: ReactNode;
  badge?: string;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string | number> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  labelledBy?: string;
  className?: string;
  disabled?: boolean;
}

export function SegmentedControl<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
  labelledBy,
  className,
  disabled = false,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      aria-labelledby={labelledBy}
      className={`ui-segmented${className ? ` ${className}` : ''}`}
    >
      {options.map((opt) => {
        const checked = opt.value === value;
        const isDisabled = disabled || Boolean(opt.disabled);
        return (
          <button
            key={String(opt.value)}
            type="button"
            role="radio"
            aria-checked={checked}
            disabled={isDisabled}
            className="ui-segmented-item"
            onClick={() => {
              if (!isDisabled && !checked) {
                onChange(opt.value);
              }
            }}
          >
            <span>{opt.label}</span>
            {opt.badge ? <span className="ui-segmented-badge">{opt.badge}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
