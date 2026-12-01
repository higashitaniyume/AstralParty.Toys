import { useEffect, useState } from 'react';

const REDUCE_MOTION_KEY = 'reduceMotion';

export function readReduceMotionSetting(): boolean {
  try {
    return localStorage.getItem(REDUCE_MOTION_KEY) === '1';
  } catch {
    return false;
  }
}

export function setReduceMotionSetting(enabled: boolean): void {
  document.body.classList.toggle('reduce-motion', enabled);
  try {
    localStorage.setItem(REDUCE_MOTION_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    const osReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const bodyReduced =
      typeof document !== 'undefined' && document.body.classList.contains('reduce-motion');
    return osReduced || bodyReduced;
  });

  useEffect(() => {
    const saved = readReduceMotionSetting();
    document.body.classList.toggle('reduce-motion', saved);

    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const compute = () => media.matches || document.body.classList.contains('reduce-motion');
    setReduced(compute());

    const onMediaChange = () => setReduced(compute());
    media.addEventListener('change', onMediaChange);

    const observer = new MutationObserver(() => setReduced(compute()));
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });

    return () => {
      media.removeEventListener('change', onMediaChange);
      observer.disconnect();
    };
  }, []);

  return reduced;
}
