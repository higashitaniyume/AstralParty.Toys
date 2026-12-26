import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { AppLanguage, ConcreteLanguage } from '@/bridge/protocol';
import {
  getLocaleForLanguage,
  isLanguageLoaded,
  loadLanguageCatalog,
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
  const [ready, setReady] = useState<boolean>(() => isLanguageLoaded(resolveLanguage()));
  const [catalogVersion, setCatalogVersion] = useState(0);
  const requestIdRef = useRef(0);

  const locale = getLocaleForLanguage(lang);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    let active = true;
    const tasks: Promise<unknown>[] = [];
    if (!isLanguageLoaded(lang)) {
      tasks.push(loadLanguageCatalog(lang));
    }
    if (lang !== 'zh-Hans' && !isLanguageLoaded('zh-Hans')) {
      tasks.push(loadLanguageCatalog('zh-Hans'));
    }
    if (tasks.length === 0) {
      setReady(true);
      return;
    }
    Promise.all(tasks).then(() => {
      if (!active) return;
      setCatalogVersion((v) => v + 1);
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, [lang]);

  const setLanguage = useCallback((next: AppLanguage, persist = true) => {
    const resolved = resolveLanguage(next);
    if (persist) {
      try {
        localStorage.setItem('appLanguage', resolved);
      } catch {
        // Ignore storage access errors
      }
    }
    if (isLanguageLoaded(resolved)) {
      setLang(resolved);
      return;
    }
    const reqId = ++requestIdRef.current;
    const tasks: Promise<unknown>[] = [loadLanguageCatalog(resolved)];
    if (resolved !== 'zh-Hans' && !isLanguageLoaded('zh-Hans')) {
      tasks.push(loadLanguageCatalog('zh-Hans'));
    }
    Promise.all(tasks).then(() => {
      if (reqId !== requestIdRef.current) return;
      setLang(resolved);
      setCatalogVersion((v) => v + 1);
    });
  }, []);

  const t = useCallback(
    (key: string, params?: Record<string, string | number>) => translateKey(lang, key, params),
    // catalogVersion forces consumers to re-evaluate after async catalog load
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lang, catalogVersion],
  );

  const ts = useCallback(
    (chineseText: string) => translateSource(lang, chineseText),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lang, catalogVersion],
  );

  const formatNumber = useCallback(
    (value: number) => Number(value ?? 0).toLocaleString(locale),
    [locale],
  );

  const value = useMemo<I18nContextValue>(
    () => ({ lang, locale, setLanguage, t, ts, formatNumber }),
    [lang, locale, setLanguage, t, ts, formatNumber],
  );

  if (!ready) {
    return null;
  }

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
