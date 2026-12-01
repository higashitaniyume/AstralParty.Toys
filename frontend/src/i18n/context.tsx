import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AppLanguage, ConcreteLanguage } from '@/bridge/protocol';
import {
  getLocaleForLanguage,
  resolveLanguage,
  SUPPORTED_LANGUAGES,
  translateKey,
  translateSource,
} from './engine';

interface I18nContextValue {
  lang: ConcreteLanguage;
  locale: string;
  setLanguage: (next: AppLanguage, persist?: boolean) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
  ts: (chineseText: string) => string;
  formatNumber: (value: number) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<ConcreteLanguage>(() => resolveLanguage());

  const locale = getLocaleForLanguage(lang);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLanguage = useCallback((next: AppLanguage, persist = true) => {
    const resolved = resolveLanguage(next);
    setLang(resolved);
    if (persist) {
      try {
        localStorage.setItem('appLanguage', resolved);
      } catch {
        // Ignore storage access errors
      }
    }
  }, []);

  const t = useCallback(
    (key: string, params?: Record<string, string | number>) => translateKey(lang, key, params),
    [lang],
  );

  const ts = useCallback((chineseText: string) => translateSource(lang, chineseText), [lang]);

  const formatNumber = useCallback(
    (value: number) => Number(value ?? 0).toLocaleString(locale),
    [locale],
  );

  const value = useMemo<I18nContextValue>(
    () => ({ lang, locale, setLanguage, t, ts, formatNumber }),
    [lang, locale, setLanguage, t, ts, formatNumber],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within I18nProvider');
  }
  return ctx;
}

export { SUPPORTED_LANGUAGES };
