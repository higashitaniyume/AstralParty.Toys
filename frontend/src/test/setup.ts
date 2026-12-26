import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';
import type { ConcreteLanguage } from '@/bridge/protocol';
import { registerLanguageCatalog, type LanguageCatalogData } from '@/i18n/engine';

configure({ asyncUtilTimeout: 15000 });

// Preload externalized public/i18n/<lang>.json catalogs synchronously so unit tests
// read the exact same runtime JSON files without async fetch flakiness.
const setupDir = path.dirname(fileURLToPath(import.meta.url));
const publicI18nDir = path.resolve(setupDir, '../../public/i18n');
for (const lang of ['zh-Hans', 'zh-Hant', 'en', 'ja'] as const satisfies readonly ConcreteLanguage[]) {
  const raw = readFileSync(path.join(publicI18nDir, `${lang}.json`), 'utf8');
  registerLanguageCatalog(lang, JSON.parse(raw) as LanguageCatalogData);
}

// Node 26 exposes an experimental global localStorage without --localstorage-file;
// provide a clean in-memory Storage implementation for jsdom unit tests.
const storageData = new Map<string, string>();
const memoryStorage: Storage = {
  get length() {
    return storageData.size;
  },
  clear() {
    storageData.clear();
  },
  getItem(key: string) {
    return storageData.get(String(key)) ?? null;
  },
  key(index: number) {
    return Array.from(storageData.keys())[index] ?? null;
  },
  removeItem(key: string) {
    storageData.delete(String(key));
  },
  setItem(key: string, value: string) {
    storageData.set(String(key), String(value));
  },
};

Object.defineProperty(globalThis, 'localStorage', {
  value: memoryStorage,
  configurable: true,
});

if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'localStorage', {
    value: memoryStorage,
    configurable: true,
  });

  if (typeof window.ResizeObserver === 'undefined') {
    window.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }

  if (typeof window.matchMedia !== 'function') {
    window.matchMedia = (query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList;
  }

  if (typeof HTMLDialogElement !== 'undefined') {
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function showModal() {
        this.setAttribute('open', '');
      };
    }
    if (!HTMLDialogElement.prototype.close) {
      HTMLDialogElement.prototype.close = function close(returnValue?: string) {
        if (returnValue !== undefined) this.returnValue = returnValue;
        this.removeAttribute('open');
        this.dispatchEvent(new Event('close'));
      };
    }
  }
}
