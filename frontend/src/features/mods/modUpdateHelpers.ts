import type { ModEntry } from '@/bridge/protocol';

export const DEFAULT_WORKSHOP_SOURCE = 'https://forge.hiynet.com';

export interface ModWorkshopUpdate {
  id: string;
  installed: string;
  latest: string;
}

export function normalizeWorkshopSource(url?: string | null): string {
  return String(url || DEFAULT_WORKSHOP_SOURCE)
    .trim()
    .replace(/\/+$/, '');
}

export function compareWorkshopVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

export function isBuiltInMod(mod: ModEntry, builtInIds: readonly string[]): boolean {
  const fileBase = String(mod.fileName || '').replace(/\.dll$/i, '');
  return builtInIds.some((id) => id === mod.name || id === fileBase);
}

export function getModWorkshopUpdate(
  mod: ModEntry,
  builtInIds: readonly string[],
  workshopVersions: Readonly<Record<string, { id: string; version: string }>>,
  workshopSource: string,
  currentWorkshopSource: string,
): ModWorkshopUpdate | null {
  if (
    !mod.version ||
    isBuiltInMod(mod, builtInIds) ||
    !workshopSource ||
    normalizeWorkshopSource(workshopSource) !== normalizeWorkshopSource(currentWorkshopSource)
  ) {
    return null;
  }
  const id = String(mod.id || mod.name || String(mod.fileName || '').replace(/\.dll$/i, ''))
    .trim()
    .toLowerCase();
  const available = workshopVersions[id];
  if (!available) return null;
  const inst = String(mod.version).trim().replace(/^v(?=\d)/i, '');
  const lat = available.version.trim().replace(/^v(?=\d)/i, '');
  if (!/^\d/.test(inst) || !/^\d/.test(lat)) return null;
  if (!(compareWorkshopVersions(inst, lat) < 0)) return null;
  return { id: available.id, installed: inst, latest: lat };
}

export function countUpdatableMods(
  mods: readonly ModEntry[],
  builtInIds: readonly string[],
  workshopVersions: Readonly<Record<string, { id: string; version: string }>>,
  workshopSource: string,
  currentWorkshopSource: string,
): number {
  let count = 0;
  for (const mod of mods) {
    if (
      getModWorkshopUpdate(mod, builtInIds, workshopVersions, workshopSource, currentWorkshopSource)
    ) {
      count++;
    }
  }
  return count;
}
