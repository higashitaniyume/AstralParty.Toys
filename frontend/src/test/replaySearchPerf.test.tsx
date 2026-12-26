import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { dispatchHostMessage } from '@/bridge/host';
import { makeFrameSearch, makeLibrarySearch, orderReplays } from '@/features/replays/replaySearch';
import { useReplaysStore, type ReplayFrameSummary, type ReplayLibraryEntry } from '@/features/replays/replaysStore';
import { useAppStore } from '@/stores/appStore';
import { useWebViewTestHarness, waitForLazyReady } from './testHostHarness';

const entry = (id: string, time: number, size: number): ReplayLibraryEntry => ({
  token: id, replayId: id, healthy: true, sortTime: time, sizeBytes: size, inGame: true,
});
const frame = (index: number): ReplayFrameSummary => ({
  index, offsetText: '0x' + index.toString(16), messageName: 'ExampleS2C', cmdId: 5010, payloadLength: 32,
});

describe('Replay list and frame indexes', () => {
  it('preserves stable order, input arrays, cross-category matches and field boundaries', () => {
    const input = [
      { ...entry('5', 200, 400), mapName: 'Island', heroesText: '小町' },
      { ...entry('10', 200, 900), playersText: 'Lena', inGame: false, inLibrary: true },
      { ...entry('8', 199, 900), mapName: 'Island', inLibrary: true, playersText: 'LENA' },
    ];
    expect(orderReplays(input, 'size').map(x => x.replayId)).toEqual(['10', '8', '5']);
    expect(orderReplays(input, 'id').map(x => x.replayId)).toEqual(['8', '5', '10']);
    const search = makeLibrarySearch(orderReplays(input, 'time'));
    expect(search('all', '  ')).toEqual(input);
    expect(search('all', '  LeNA ')).toEqual(input.slice(1));
    expect(search('game', 'lena')).toEqual([input[2]]);
    expect(search('lib', 'island')).toEqual([input[2]]);
    expect(search('all', '5island')).toEqual([]);
    expect(search('all', '5\0island')).toEqual([]);
    expect(makeLibrarySearch([{ ...input[0]!, playersText: 'a\0b' }])('all', 'A\0B')).toHaveLength(1);
    expect(search('all', '小町')).toEqual([input[0]]);
    expect(input.map(x => x.replayId)).toEqual(['5','10','8']);
  });

  it('counts all matches but only keeps the first 600 rows, without assuming contiguous indices', () => {
    const list = Array.from({ length: 1201 }, (_, i) => frame(2 * i));
    const search = makeFrameSearch(list);
    for (const q of ['', ' S2C ', '5010 EXample', '  0x', 'missing', '0X960']) {
      const expected = list.filter(f =>
        (f.index + ' ' + f.offsetText + ' ' + f.cmdId + ' ' + f.messageName)
          .toLowerCase().includes(q.trim().toLowerCase()),
      );
      expect(search(q)).toEqual({ total: expected.length, rows: expected.slice(0, 600) });
    }
    expect(makeFrameSearch([])('')).toEqual({ total: 0, rows: [] });
  });
});

describe('Replay messages and page state', () => {
  const posted = useWebViewTestHarness();
  afterEach(() => {
    cleanup();
    useReplaysStore.setState(useReplaysStore.getInitialState(), true);
    useAppStore.setState(useAppStore.getInitialState(), true);
    vi.restoreAllMocks();
  });

  it('sends only one refresh on leaving the current report and keeps manual refresh available', async () => {
    useReplaysStore.getState().setReport({ file: { fileName: 'sample.replay' } });
    useAppStore.setState({ currentPage: 'tools' });
    render(<App />);
    await waitForLazyReady();
    const requests = () => posted.filter(m => m.type === 'refreshReplays');
    expect(requests()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', {name:/返回回放列表/}));
    expect(requests()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', {name:'添加回放'}));
    fireEvent.click(screen.getByText('刷新列表'));
    expect(requests()).toHaveLength(2);
  });

  it('merges a pending duplicate and ignores out-of-order replies after switching or closing', () => {
    const state = useReplaysStore.getState;
    const respond = (index: number) => state().setFrameDetail({ ...frame(index), detail: 'detail' + index });
    state().setReport({ frames: [frame(0), frame(1)] });
    state().requestFrame(0);
    state().requestFrame(0);
    state().requestFrame(1);
    expect(posted).toEqual([{type:'getFrame',index:0},{type:'getFrame',index:1}]);
    respond(0);
    expect(state().frameLoading).toBe(true);
    expect(state().frameDetail).toBeNull();
    respond(1);
    respond(0);
    expect(state().frameDetail?.detail).toBe('detail1');
    state().closeReport();
    respond(1);
    expect(state().frameDetail).toBeNull();
  });

  it('permits a retry if the host missed a request', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(10);
    const state = useReplaysStore.getState();
    state.requestFrame(3);
    now.mockReturnValue(1011);
    state.requestFrame(3);
    expect(posted).toHaveLength(2);
  });

  it('keeps both restart overlays and does not notify subscribers twice for identical progress', () => {
    render(<App />);
    const subscriber = vi.fn();
    const unsub = useAppStore.subscribe(subscriber);
    try {
      act(() => {
        for (let i = 0; i < 64; i++) dispatchHostMessage({ type: 'loading', active: true, message: '相同进度' });
      });
      expect(subscriber).toHaveBeenCalledTimes(1);
      expect(screen.getByText('相同进度')).toBeInTheDocument();
      act(() => useAppStore.getState().setAppUpdateState({status:'Installing', updateMode:'replace-exe', isDelta: true}));
      expect(screen.getByText('即将重启自动增量更新')).toBeInTheDocument();
      act(() => useAppStore.getState().setAppUpdateState({status:'installing', updateMode:'replace-folder'}));
      expect(screen.getByText('即将重启自动更新')).toBeInTheDocument();
      act(() => useAppStore.getState().setAppUpdateState({status:'ready'}));
      expect(screen.getByText('相同进度')).toBeInTheDocument();
      act(() => useAppStore.getState().setLoading(false));
      expect(screen.queryByText('相同进度')).toBeNull();
    } finally { unsub(); }
  });
});
