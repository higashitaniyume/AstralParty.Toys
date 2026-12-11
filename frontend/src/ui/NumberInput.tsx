import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react';

export interface NumberInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'min' | 'max'> {
  value: number;
  onValueChange: (value: number) => void;
  min?: number;
  max?: number;
  integer?: boolean;
}

const parse = (raw: string) => (raw.trim() === '' ? NaN : Number(raw));

export function NumberInput({
  value,
  onValueChange,
  min,
  max,
  integer = false,
  onBlur,
  onKeyDown,
  ...rest
}: NumberInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const lastSentRef = useRef(value);
  const lo = min ?? -Infinity;
  const hi = max ?? Infinity;

  useEffect(() => {
    lastSentRef.current = value;
    setDraft((prev) => (prev !== null && parse(prev) === value ? prev : null));
  }, [value]);

  const emit = (next: number) => {
    if (next === lastSentRef.current) return;
    lastSentRef.current = next;
    onValueChange(next);
  };

  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    const n = parse(draft);
    if (!Number.isFinite(n)) {
      lastSentRef.current = value;
      return;
    }
    const normalized = integer ? Math.round(n) : n;
    const next = Math.min(hi, Math.max(lo, normalized));
    emit(next);
    lastSentRef.current = value;
  };

  return (
    <input
      {...rest}
      type="number"
      min={min}
      max={max}
      value={draft ?? value}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const n = parse(raw);
        if (!Number.isFinite(n)) return;
        if (integer && !Number.isInteger(n)) return;
        if (n >= lo && n <= hi) emit(n);
      }}
      onBlur={(e) => {
        commit();
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        onKeyDown?.(e);
      }}
    />
  );
}
