import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import {
  filterMods,
  findBatchItems,
  groupMods,
  indexMods,
  searchText,
  selectedModFiles,
  sortMods,
  visibleSelection,
  type ExtendedMod,
} from '@/features/mods/modList';
import { useModsStore } from '@/features/mods/modsStore';
import { useAppStore } from '@/stores/appStore';
import { useWebViewTestHarness, waitForLazyReady } from './testHostHarness';

const source = 'https://forge.hiynet.com';
const versions = {
  update: { id: 'Update', version: 'v2.0' },
  builtin: { id: 'Builtin', version: '99.0' },
};
const mods: ExtendedMod[] = [
  { id: 'alpha', displayName: 'Alpha', fileName: 'a.dll', enabled: false, modifiedUtc: 'invalid' },
  { id: 'builtin', displayName: 'Beta', fileName: 'Builtin.DLL', enabled: true, version: '1.0' },
  { id: 'UPDATE', displayName: 'Zulu', fileName: 'z.dll', enabled: false, version: '1.0' },
  { displayName: 'Alpha', fileName: 'x.dll', enabled: true, author: 'Maker', directoryName: 'tools' },
];
const collator = new Intl.Collator('zh-Hans-CN', { sensitivity: 'base' });
const same = (value: string) => value;

describe('Indexed mod lists', () => {
  it('keeps update pinning, name ties, built-in identity and source changes independent of filtering', () => {
    const index = indexMods(mods, ['Builtin'], versions, source + '/', source);
    expect(index.enabledCount).toBe(2);
    const rows = sortMods(index.rows, 'name', collator);
    expect(rows.map((row) => row.mod.fileName)).toEqual(['z.dll', 'a.dll', 'x.dll', 'Builtin.DLL']);
    expect(rows[0]?.update).toEqual({ id: 'Update', installed: '1.0', latest: '2.0' });
    expect(groupMods(rows, 'kind', same, same).map((group) => [group.key, group.mods.length]))
      .toEqual([['updatable', 1], ['third', 2], ['builtin', 1]]);
    expect(sortMods(index.rows, 'status', collator).map((r) => r.mod.fileName))
      .toEqual(['z.dll', 'x.dll', 'Builtin.DLL', 'a.dll']);
    expect(indexMods(mods, [], versions, source, 'https://elsewhere.invalid').rows.every((r) => !r.update))
      .toBe(true);
    const search = rows.map((row) => searchText(row.mod));
    const visible = filterMods(rows, ' ALPHA ', search);
    expect(visible.toEnable).toEqual(['a.dll']);
    expect(visible.toDisable).toEqual(['x.dll']);
    expect(filterMods(rows, 'MAKER', search).filteredList).toEqual(filterMods(rows, 'tools', null).filteredList);
    expect(groupMods(rows, 'none', same, same)[0]?.mods).toEqual(rows);
    expect(mods[0]?.id).toBe('alpha');
  });

  it('preserves the first file match, duplicate visible rows, stale selections and speed guard identity', () => {
    const speed = { fileName: 'speedhackmod.DLL', enabled: true };
    const index = indexMods([...mods, { ...mods[0]!, displayName: 'Other' }, speed], [], {}, '', source);
    expect(index.speedMod).toBe(speed);
    const selection = new Set(['missing.dll', 'x.dll', 'a.dll']);
    const files = selectedModFiles(index.byFile, selection);
    expect(files).toEqual(['a.dll', 'x.dll']);
    expect(findBatchItems(index.byFile, [...files, 'stale.dll'])[0]?.mod).toBe(mods[0]);
    expect(visibleSelection(index.rows, selection)).toEqual({ allVisibleSelected: false, someVisibleSelected: true });
    const onlyDuplicates = filterMods(index.rows, 'a.dll', null).filteredList;
    expect(onlyDuplicates).toHaveLength(2);
    expect(visibleSelection(onlyDuplicates, selection)).toEqual({ allVisibleSelected: true, someVisibleSelected: false });
    expect(visibleSelection([], selection)).toEqual({ allVisibleSelected: false, someVisibleSelected: false });
  });

  it('keeps local time boundaries, update priority and invalid dates', () => {
    vi.useFakeTimers();
    try {
      const now = new Date(2026, 11, 12, 12).getTime();
      vi.setSystemTime(now);
      const hour = 3600000;
      const timed = [0, 1, 24, 6 * 24, 8 * 24].map((distance) => ({
        fileName: distance + '.dll', enabled: true, modifiedUtc: new Date(now - distance * hour).toISOString(),
      }));
      const { rows } = indexMods([...timed, mods[0]!, mods[2]!], [], versions, source, source);
      const grouped = groupMods(sortMods(rows, 'installed', collator), 'time', same, same);
      expect(grouped.map((g) => g.key)).toEqual(['updatable', 'now', 'today', 'yesterday', 'week', 'older', 'unknown']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Mods page selection and host messages', () => {
  const posted = useWebViewTestHarness();
  it('retains hidden selections during filtering and posts files in original order after a progress update', async () => {
    useAppStore.setState({
      currentPage: 'mods',
      modStatus: {
        builtInMods: ['Builtin'],
        status: {
          installed: true, gameDirectory: 'D:/Fixture', loaderPresent: true, loaderManaged: true,
          mods: [...mods, ...[1, 2, 3].map((n) => ({ fileName: 'extra-' + n + '.dll', enabled: true }))],
        },
      },
    });
    render(<App />);
    await waitForLazyReady();
    const search = screen.getByRole('searchbox', { name: '搜索模组' });
    const selectVisible = () => fireEvent.click(screen.getByRole('checkbox', { name: '全选' }));
    fireEvent.change(search, { target: { value: 'z.dll' } });
    selectVisible();
    fireEvent.change(search, { target: { value: 'a.dll' } });
    selectVisible();
    act(() => useModsStore.setState({ progress: { active: true, phase: 'download', percent: 34 } }));
    expect(screen.getByRole('checkbox', { name: '全选' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: '启用已选' }));
    expect(posted).toContainEqual({ type: 'modToggleBatch', fileNames: ['a.dll', 'z.dll'], enabled: true });
    act(() => useModsStore.setState({ progress: null }));
  });
});
