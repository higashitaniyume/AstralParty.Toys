import type { ReplayFrameSummary, ReplayLibraryEntry } from './replaysStore';

export type LibraryFilter = 'all' | 'game' | 'lib';
export type LibrarySort = 'time' | 'size' | 'id';

// 排序与检索分离。同值保持原库的顺序，关键字只影响筛选。
export function orderReplays(entries: readonly ReplayLibraryEntry[], sort: LibrarySort) {
  const list = entries.slice();
  if (sort === 'size') list.sort((a, b) => (b.sizeBytes ?? 0) - (a.sizeBytes ?? 0));
  else if (sort === 'id') list.sort((a, b) => String(b.replayId).localeCompare(String(a.replayId)));
  else list.sort((a, b) => (b.sortTime ?? 0) - (a.sortTime ?? 0));
  return list;
}

export function makeLibrarySearch(entries: ReplayLibraryEntry[]) {
  // 每条记录只保留一个索引字符串，字段边界不能跨过。含分隔符的输入仍逐字段匹配。
  const fields = (e: ReplayLibraryEntry) =>
    [e.replayId, e.mapName, e.playersText, e.heroesText, e.finishText, e.gameVersion];
  let keys: string[] | undefined;
  return (filter: LibraryFilter, query: string) => {
    const q = query.trim().toLowerCase();
    if (!q && filter === 'all') return entries;
    const indexed = q && !q.includes('\0');
    if (indexed) keys ??= entries.map((e) => fields(e).join('\0').toLowerCase());
    return entries.filter((e, i) => {
      if (filter === 'game' && !e.inGame) return false;
      if (filter === 'lib' && !e.inLibrary) return false;
      if (!q) return true;
      if (indexed) return keys![i]!.includes(q);
      return fields(e).some((value) => String(value ?? '').toLowerCase().includes(q));
    });
  };
}

export function makeFrameSearch(frames: readonly ReplayFrameSummary[]) {
  const limit = 600;
  let keys: string[] | undefined;
  return (query: string) => {
    const q = query.trim().toLowerCase();
    if (!q) return { rows: frames.slice(0, limit), total: frames.length };
    keys ??= frames.map((f) =>
      (f.index + ' ' + f.offsetText + ' ' + f.cmdId + ' ' + f.messageName).toLowerCase(),
    );
    // 保留全部匹配计数，表格仍只展示按原顺序排在前面的 600 帧。
    const rows: ReplayFrameSummary[] = [];
    let total = 0;
    for (let index = 0; index < keys.length; index++) {
      if (!keys[index]!.includes(q)) continue;
      total++;
      if (rows.length < limit) rows.push(frames[index]!);
    }
    return { rows, total };
  };
}
