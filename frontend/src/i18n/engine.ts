import type { AppLanguage, ConcreteLanguage } from '@/bridge/protocol';
import dictsJson from './catalogs/dicts.json';
import sourcesJson from './catalogs/sources.json';
import templatesJson from './catalogs/templates.json';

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

export type DictKey = keyof (typeof dictsJson)['zh-Hans'];

type DictMap = Record<ConcreteLanguage, Record<string, string>>;
type SourceMap = Partial<Record<ConcreteLanguage, Record<string, string>>>;
type TemplateRule = { s: string; t: string };
type TemplateMap = Partial<Record<ConcreteLanguage, TemplateRule[]>>;

const DICTS = dictsJson as DictMap;
const SOURCES = sourcesJson as SourceMap;
const TEMPLATES = templatesJson as TemplateMap;

interface CompiledTemplate {
  re: RegExp;
  t: string;
  literalLength: number;
}

const compiledTemplateCache = new Map<ConcreteLanguage, CompiledTemplate[]>();

function normalizeSource(text: string): string {
  return text.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getCompiledTemplates(lang: ConcreteLanguage): CompiledTemplate[] {
  const cached = compiledTemplateCache.get(lang);
  if (cached) return cached;

  const raw = TEMPLATES[lang];
  if (!Array.isArray(raw)) {
    compiledTemplateCache.set(lang, []);
    return [];
  }

  const compiled = raw
    .filter((item): item is TemplateRule => Boolean(item && typeof item.s === 'string' && typeof item.t === 'string'))
    .map((item) => {
      const parts = item.s.split(/\{\d+\}/);
      const re = new RegExp(`^${parts.map(escapeRegExp).join('([\\s\\S]+?)')}$`);
      const literalLength = parts.join('').length;
      return { re, t: item.t, literalLength };
    })
    .sort((a, b) => b.literalLength - a.literalLength);

  compiledTemplateCache.set(lang, compiled);
  return compiled;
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
  const dict = DICTS[lang] ?? DICTS['zh-Hans'];
  let text = dict[key] ?? DICTS['zh-Hans'][key] ?? key;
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
  const dict = SOURCES[lang];
  const translated = dict && Object.prototype.hasOwnProperty.call(dict, source) ? dict[source] : '';
  return translated || value;
}

export function translateSource(lang: ConcreteLanguage, value: string): string {
  const text = String(value ?? '');
  const source = normalizeSource(text);
  if (!source || lang === 'zh-Hans') return text;

  const dict = SOURCES[lang];
  if (dict && Object.prototype.hasOwnProperty.call(dict, source)) {
    const translated = dict[source];
    if (translated) return translated;
  }

  for (const item of getCompiledTemplates(lang)) {
    const match = item.re.exec(source);
    if (!match) continue;
    return item.t.replace(/\{(\d+)\}/g, (_, n: string) =>
      translateExact(lang, match[Number(n) + 1] ?? ''),
    );
  }

  return text;
}
