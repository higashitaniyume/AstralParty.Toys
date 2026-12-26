import type { AppLanguage, ConcreteLanguage } from '@/bridge/protocol';

export interface LanguageOption {
  code: ConcreteLanguage;
  name: string;
  locale: string;
}

export const SUPPORTED_LANGUAGES: readonly LanguageOption[] = [
  { code: 'zh-Hans', name: '简体中文', locale: 'zh-CN' },
  { code: 'en', name: 'English', locale: 'en-US' },
  { code: 'ja', name: '日本語', locale: 'ja-JP' },
  { code: 'zh-Hant', name: '繁體中文', locale: 'zh-TW' },
] as const;

export type DictKey = string;

export interface TemplateRule {
  s: string;
  t: string;
}

export interface LanguageCatalogData {
  dicts: Record<string, string>;
  sources?: Record<string, string>;
  templates?: TemplateRule[];
}

interface CompiledTemplate {
  re: RegExp;
  t: string;
  literalLength: number;
  order: number;
  anchors: string[];
}

interface CompiledTemplateIndex {
  prefixBuckets: Map<string, CompiledTemplate[]>;
  fallback: CompiledTemplate[];
}

const MAX_SOURCE_CACHE_ENTRIES = 4096;

const loadedCatalogs = new Map<ConcreteLanguage, LanguageCatalogData>();
const inFlightLoads = new Map<ConcreteLanguage, Promise<LanguageCatalogData>>();
const compiledTemplateIndexCache = new Map<ConcreteLanguage, CompiledTemplateIndex>();
const sourceTranslationCache = new Map<ConcreteLanguage, Map<string, string>>();

function normalizeSource(text: string): string {
  return text.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getOrCreateLru(lang: ConcreteLanguage): Map<string, string> {
  let cache = sourceTranslationCache.get(lang);
  if (!cache) {
    cache = new Map<string, string>();
    sourceTranslationCache.set(lang, cache);
  }
  return cache;
}

function writeLru(cache: Map<string, string>, key: string, value: string): void {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_SOURCE_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

/**
 * 注册已解析的语言包（由按需 fetch loader 与单元测试预载复用）。
 */
export function registerLanguageCatalog(
  lang: ConcreteLanguage,
  data: LanguageCatalogData,
): LanguageCatalogData {
  const normalized: LanguageCatalogData = {
    dicts: data.dicts && typeof data.dicts === 'object' ? data.dicts : {},
    sources: data.sources && typeof data.sources === 'object' ? data.sources : undefined,
    templates: Array.isArray(data.templates) ? data.templates : undefined,
  };
  loadedCatalogs.set(lang, normalized);
  compiledTemplateIndexCache.delete(lang);
  sourceTranslationCache.delete(lang);
  return normalized;
}

/** 清空翻译结果与已编译模板缓存（保留已加载语言包，供测试或重载调用）。 */
export function clearI18nCaches(): void {
  compiledTemplateIndexCache.clear();
  sourceTranslationCache.clear();
}

export function isLanguageLoaded(lang: ConcreteLanguage): boolean {
  return loadedCatalogs.has(lang);
}

export function getLoadedCatalog(lang: ConcreteLanguage): LanguageCatalogData | undefined {
  return loadedCatalogs.get(lang);
}

/**
 * 运行时按需从外部 JSON（`./i18n/<lang>.json`）加载语言包，支持并发去重。
 */
export function loadLanguageCatalog(
  lang: ConcreteLanguage,
  options?: { force?: boolean },
): Promise<LanguageCatalogData> {
  if (!options?.force) {
    const cached = loadedCatalogs.get(lang);
    if (cached) return Promise.resolve(cached);
    const pending = inFlightLoads.get(lang);
    if (pending) return pending;
  }

  const req = fetch(`./i18n/${lang}.json`, { cache: 'no-cache' })
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} loading i18n/${lang}.json`);
      }
      const parsed = (await res.json()) as LanguageCatalogData;
      return registerLanguageCatalog(lang, parsed);
    })
    .catch((err) => {
      console.warn(`[i18n] Failed to load i18n/${lang}.json:`, err);
      const existing = loadedCatalogs.get(lang);
      if (existing) return existing;
      return registerLanguageCatalog(lang, { dicts: {} });
    })
    .finally(() => {
      inFlightLoads.delete(lang);
    });

  inFlightLoads.set(lang, req);
  return req;
}

function getCompiledTemplateIndex(lang: ConcreteLanguage): CompiledTemplateIndex {
  const cached = compiledTemplateIndexCache.get(lang);
  if (cached) return cached;

  const raw = loadedCatalogs.get(lang)?.templates;
  const prefixBuckets = new Map<string, CompiledTemplate[]>();
  const fallback: CompiledTemplate[] = [];

  if (!Array.isArray(raw) || raw.length === 0) {
    const empty: CompiledTemplateIndex = { prefixBuckets, fallback };
    compiledTemplateIndexCache.set(lang, empty);
    return empty;
  }

  const compiled = raw
    .filter((item): item is TemplateRule => Boolean(item && typeof item.s === 'string' && typeof item.t === 'string'))
    .map((item, idx) => {
      const parts = item.s.split(/\{\d+\}/);
      const re = new RegExp(`^${parts.map(escapeRegExp).join('([\\s\\S]+?)')}$`);
      const literalLength = parts.join('').length;
      const anchors = parts.filter((part) => part.length > 0);
      return {
        re,
        t: item.t,
        literalLength,
        order: idx,
        prefix: parts[0] ?? '',
        anchors,
      };
    })
    .sort((a, b) => b.literalLength - a.literalLength || a.order - b.order);

  for (const item of compiled) {
    const entry: CompiledTemplate = {
      re: item.re,
      t: item.t,
      literalLength: item.literalLength,
      order: item.order,
      anchors: item.anchors,
    };
    if (item.prefix.length >= 2) {
      const key = item.prefix.slice(0, 2);
      const bucket = prefixBuckets.get(key);
      if (bucket) bucket.push(entry);
      else prefixBuckets.set(key, [entry]);
    } else {
      fallback.push(entry);
    }
  }

  const index: CompiledTemplateIndex = { prefixBuckets, fallback };
  compiledTemplateIndexCache.set(lang, index);
  return index;
}

function matchesTemplate(item: CompiledTemplate, source: string): RegExpExecArray | null {
  for (let i = 0; i < item.anchors.length; i++) {
    if (!source.includes(item.anchors[i]!)) return null;
  }
  return item.re.exec(source);
}

export function detectSystemLanguage(): ConcreteLanguage {
  const navLang = (typeof navigator !== 'undefined' ? navigator.language : '').toLowerCase();
  if (navLang.startsWith('ja')) return 'ja';
  if (
    navLang.includes('tw') ||
    navLang.includes('hk') ||
    navLang.includes('mo') ||
    navLang.includes('hant')
  ) {
    return 'zh-Hant';
  }
  if (navLang.startsWith('zh')) return 'zh-Hans';
  if (navLang.startsWith('en')) return 'en';
  return 'zh-Hans';
}

export function resolveLanguage(lang?: AppLanguage | string | null): ConcreteLanguage {
  if (lang === 'zh-Hans' || lang === 'zh-Hant' || lang === 'en' || lang === 'ja') {
    return lang;
  }
  if (lang === 'auto') {
    return detectSystemLanguage();
  }
  try {
    const stored = localStorage.getItem('appLanguage');
    if (stored === 'zh-Hans' || stored === 'zh-Hant' || stored === 'en' || stored === 'ja') {
      return stored;
    }
  } catch {
    // Ignore storage access errors
  }
  return detectSystemLanguage();
}

export function getLocaleForLanguage(lang: ConcreteLanguage): string {
  return SUPPORTED_LANGUAGES.find((item) => item.code === lang)?.locale ?? 'zh-CN';
}

export function translateKey(
  lang: ConcreteLanguage,
  key: string,
  params?: Record<string, string | number>,
): string {
  const dict = loadedCatalogs.get(lang)?.dicts;
  const fallbackDict = loadedCatalogs.get('zh-Hans')?.dicts;
  let text = dict?.[key] ?? fallbackDict?.[key] ?? key;
  if (params) {
    for (const [paramKey, paramValue] of Object.entries(params)) {
      const replacement = String(paramValue);
      text = text.replace(new RegExp(`\\{${escapeRegExp(paramKey)}\\}`, 'g'), () => replacement);
    }
  }
  return text;
}

function translateExact(lang: ConcreteLanguage, value: string): string {
  const source = normalizeSource(value);
  if (!source || lang === 'zh-Hans') return value;
  const dict = loadedCatalogs.get(lang)?.sources;
  const translated = dict && Object.prototype.hasOwnProperty.call(dict, source) ? dict[source] : '';
  return translated || value;
}

export function translateSource(lang: ConcreteLanguage, value: string): string {
  const text = String(value ?? '');
  if (!text || lang === 'zh-Hans') return text;

  const source = normalizeSource(text);
  if (!source) return text;

  const lru = getOrCreateLru(lang);
  const cached = lru.get(source);
  if (cached !== undefined) {
    // Refresh LRU recency
    lru.delete(source);
    lru.set(source, cached);
    return cached;
  }

  const dict = loadedCatalogs.get(lang)?.sources;
  if (dict && Object.prototype.hasOwnProperty.call(dict, source)) {
    const translated = dict[source];
    if (translated) {
      writeLru(lru, source, translated);
      return translated;
    }
  }

  const index = getCompiledTemplateIndex(lang);
  const bucket = source.length >= 2 ? index.prefixBuckets.get(source.slice(0, 2)) : undefined;

  let bestTemplate: CompiledTemplate | null = null;
  let bestMatch: RegExpExecArray | null = null;

  if (bucket) {
    for (let i = 0; i < bucket.length; i++) {
      const item = bucket[i]!;
      const match = matchesTemplate(item, source);
      if (match) {
        bestTemplate = item;
        bestMatch = match;
        break;
      }
    }
  }

  for (let i = 0; i < index.fallback.length; i++) {
    const item = index.fallback[i]!;
    if (
      bestTemplate &&
      (item.literalLength < bestTemplate.literalLength ||
        (item.literalLength === bestTemplate.literalLength && item.order > bestTemplate.order))
    ) {
      break;
    }
    const match = matchesTemplate(item, source);
    if (match) {
      bestTemplate = item;
      bestMatch = match;
      break;
    }
  }

  if (bestTemplate && bestMatch) {
    const rendered = bestTemplate.t.replace(/\{(\d+)\}/g, (_, n: string) =>
      translateExact(lang, bestMatch[Number(n) + 1] ?? ''),
    );
    writeLru(lru, source, rendered);
    return rendered;
  }

  writeLru(lru, source, text);
  return text;
}
