import type { ModEntry } from '@/bridge/protocol';
import {
  isBuiltInMod,
  lookupWorkshopUpdate,
  matchingWorkshopVersions,
  type ModWorkshopUpdate,
} from './modUpdateHelpers';

export type SortMode = 'installed' | 'name' | 'status';
export type GroupMode = 'kind' | 'time' | 'none';

export interface ExtendedMod extends ModEntry {
  displayName?: string;
  directoryName?: string;
  modifiedUtc?: string;
  disabledFolder?: boolean;
  permissions?: number;
  dependencies?: Array<{ id: string; minVersion?: string }>;
}

export interface ModRow {
  mod: ExtendedMod;
  name: string;
  modified: number;
  builtIn: boolean;
  update: ModWorkshopUpdate | null;
}

interface ModGroup {
  key: string;
  title: string;
  mods: ModRow[];
}

export function indexMods(
  mods: readonly ExtendedMod[],
  builtInIds: readonly string[],
  workshopVersions: Readonly<Record<string, { id: string; version: string }>>,
  workshopSource: string,
  currentWorkshopSource: string,
) {
  const builtIns = new Set(builtInIds);
  const versions = matchingWorkshopVersions(workshopVersions, workshopSource, currentWorkshopSource);
  const byFile = new Map<string, ModRow>();
  let enabledCount = 0;
  let speedMod: ExtendedMod | undefined;
  const rows = mods.map((mod): ModRow => {
    const builtIn = isBuiltInMod(mod, builtIns);
    const row = {
      mod,
      name: String(mod.displayName || mod.name || mod.fileName || ''),
      modified: Date.parse(mod.modifiedUtc || '') || 0,
      builtIn,
      update: builtIn ? null : lookupWorkshopUpdate(mod, versions),
    };
    // 按文件名确认批量操作时沿用原先 find 的首个匹配；同名行仍全部展示。
    if (!byFile.has(mod.fileName)) byFile.set(mod.fileName, row);
    if (mod.enabled !== false) enabledCount++;
    if (!speedMod && (mod.name === 'SpeedHackMod' || /^SpeedHackMod\.dll$/i.test(mod.fileName || ''))) {
      speedMod = mod;
    }
    return row;
  });
  return { rows, byFile, enabledCount, speedMod };
}

export function sortMods(rows: readonly ModRow[], sort: SortMode, collator: Pick<Intl.Collator, 'compare'>) {
  return [...rows].sort((a, b) => {
    const rank = Number(!a.update) - Number(!b.update);
    if (rank) return rank;
    if (sort === 'status') {
      const status = Number(a.mod.enabled === false) - Number(b.mod.enabled === false);
      if (status) return status;
    } else if (sort !== 'name' && a.modified !== b.modified) {
      return b.modified - a.modified;
    }
    return collator.compare(a.name, b.name);
  });
}

export function searchText(m: ExtendedMod): string {
  return [m.displayName, m.name, m.fileName, m.description, m.author, m.directoryName, m.id]
    .map((v) => String(v ?? '').toLowerCase())
    .join('\n');
}

// 只在搜索时为当前排序的列表建立文本索引。筛选不改变排序相同的项之间的先后关系。
export function filterMods(rows: ModRow[], query: string, search: readonly string[] | null) {
  const q = query.trim().toLowerCase();
  const filteredList = q ? rows.filter((row, i) => (search?.[i] ?? searchText(row.mod)).includes(q)) : rows;
  const toEnable: string[] = [];
  const toDisable: string[] = [];
  for (const { mod } of filteredList) {
    (mod.enabled === false ? toEnable : toDisable).push(mod.fileName);
  }
  return { filteredList, toEnable, toDisable };
}

const DAY_MS = 86400000;
const TIME_GROUPS = [
  { key: 'now', title: '刚刚', order: 0 },
  { key: 'today', title: '今天内', order: 1 },
  { key: 'yesterday', title: '昨天', order: 2 },
  { key: 'week', title: '一周内', order: 3 },
  { key: 'older', title: '更早', order: 4 },
  { key: 'unknown', title: '时间未知', order: 9 },
] as const;

function timeGroupIndex(modified: number, now: number, dayStart: number) {
  if (modified <= 0) return 5;
  if (now - modified < 3600000) return 0;
  if (modified >= dayStart) return 1;
  if (modified >= dayStart - DAY_MS) return 2;
  if (modified >= dayStart - 6 * DAY_MS) return 3;
  return 4;
}

export function groupMods(
  rows: ModRow[],
  group: GroupMode,
  t: (key: string) => string,
  ts: (text: string) => string,
): ModGroup[] {
  if (group === 'none') return [{ key: 'all', title: '', mods: rows }];
  const out: ModGroup[] = [];
  // 排序已将所有可更新项置顶，筛选后仍是连续的前缀。
  let offset = 0;
  while (offset < rows.length && rows[offset]!.update) offset++;
  if (offset) out.push({ key: 'updatable', title: t('mods.group_updatable'), mods: rows.slice(0, offset) });
  if (group === 'time') {
    const now = Date.now();
    const dayStart = new Date(now).setHours(0, 0, 0, 0);
    const buckets = TIME_GROUPS.map((meta) => ({ ...meta, mods: [] as ModRow[] }));
    for (let i = offset; i < rows.length; i++) {
      const row = rows[i]!;
      buckets[timeGroupIndex(row.modified, now, dayStart)]!.mods.push(row);
    }
    for (const bucket of buckets) if (bucket.mods.length) out.push(bucket);
  } else {
    const third: ModRow[] = [];
    const built: ModRow[] = [];
    for (let i = offset; i < rows.length; i++) {
      const row = rows[i]!;
      (row.builtIn ? built : third).push(row);
    }
    if (third.length) out.push({ key: 'third', title: ts('第三方模组'), mods: third });
    if (built.length) out.push({ key: 'builtin', title: ts('内置模组'), mods: built });
  }
  return out;
}

export function selectedModFiles(byFile: ReadonlyMap<string, ModRow>, selected: ReadonlySet<string>) {
  const files: string[] = [];
  if (selected.size) {
    for (const file of byFile.keys()) if (selected.has(file)) files.push(file);
  }
  return files;
}

export function visibleSelection(rows: readonly ModRow[], selected: ReadonlySet<string>) {
  let count = 0;
  if (selected.size) {
    for (const { mod } of rows) if (selected.has(mod.fileName)) count++;
  }
  const allVisibleSelected = count > 0 && count === rows.length;
  return { allVisibleSelected, someVisibleSelected: !allVisibleSelected && count > 0 };
}

export function findBatchItems(byFile: ReadonlyMap<string, ModRow>, files: readonly string[]) {
  const items: ModRow[] = [];
  for (const file of files) {
    const item = byFile.get(file);
    if (item) items.push(item);
  }
  return items;
}
