import { Profiler, StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cutin from '@/features/skins/cutinEngine';
import { SkinsCutinTab } from '@/features/skins/SkinsCutinTab';
import { SkinsOverviewTab } from '@/features/skins/SkinsOverviewTab';
import { SkinsPage } from '@/features/skins/SkinsPage';
import { useSkinsStore } from '@/features/skins/skinsStore';
import { I18nProvider } from '@/i18n/context';
import { useWebViewTestHarness, waitForLazyReady } from './testHostHarness';

function bitmap() {
  return { width: 100, height: 160, close: vi.fn() } as unknown as ImageBitmap;
}

function mockStudio() {
  const signals: AbortSignal[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
    if (options?.signal) signals.push(options.signal);
    return new Response(new Uint8Array(url === cutin.CUTIN_META.archiveUrl ? cutin.CUTIN_META.archiveBytes : 1));
  }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({} as CanvasRenderingContext2D));
  const slots = vi.spyOn(cutin, 'createOffscreenCanvas');
  const draw = vi.spyOn(cutin, 'renderCutinFrame').mockImplementation(() => {});
  const refresh = vi.spyOn(cutin, 'refreshSlotCanvases').mockImplementation(() => {});
  const decode = vi.spyOn(cutin, 'decodeImageBlob').mockImplementation(async () => bitmap());
  return { decode, signals, slots, draw, refresh };
}

function studio() {
  return render(<I18nProvider><SkinsCutinTab onManageGames={() => {}} /></I18nProvider>);
}

describe('Skin requests, subscriptions and media lifetime', () => {
  const posted = useWebViewTestHarness();
  const requests = () => posted.filter((m) => m.type === 'cpGetOverview');
  const open = { type: 'cpGetOverview', onPageOpen: true };
  const refresh = { type: 'cpGetOverview' };

  beforeEach(() => {
    useSkinsStore.setState(useSkinsStore.getInitialState(), true);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    useSkinsStore.setState(useSkinsStore.getInitialState(), true);
  });

  it('opens Content Patcher once and keeps repeated clicks, refresh and game switch separate', async () => {
    render(<I18nProvider><SkinsPage /></I18nProvider>);
    expect(requests()).toEqual([refresh]); // 概览加载
    posted.length = 0;
    const tab = screen.getByRole('tab', { name: 'Content Patcher' });
    fireEvent.click(tab);
    await waitForLazyReady();
    expect(requests()).toEqual([open]);
    act(() => {
      useSkinsStore.getState().receiveCpOverview({
        packs: [],
        settings: {
          enabled: true, modInstalled: true, modEnabledInLoader: true, fixCharacterFlicker: false,
          enableUsmCardVideos: false, debugLogging: false, packOptions: {}, disabledPacks: [],
        },
      });
    });
    expect(requests()).toEqual([open]);
    fireEvent.click(tab);
    fireEvent.click(screen.getByRole('button', { name: '刷新内容包' }));
    act(() => useSkinsStore.getState().onGameProfileChanged());
    expect(requests()).toEqual([open, refresh, refresh, refresh]);
    fireEvent.click(screen.getByRole('tab', { name: '概览' }));
    posted.length = 0;
    fireEvent.click(tab);
    expect(requests()).toEqual([open]);
  });

  it.each([true, false])('sends one page-open request on direct entry in StrictMode, loaded=%s', async (cpLoaded) => {
    useSkinsStore.setState({ tab: 'contentPatcher', cpLoaded });
    render(<StrictMode><I18nProvider><SkinsPage /></I18nProvider></StrictMode>);
    await waitForLazyReady();
    expect(requests()).toEqual([open]);
  });

  it('skips background progress renders while showing the latest logs during an import', () => {
    const onRender = vi.fn();
    render(
      <I18nProvider>
        <Profiler id="overview" onRender={onRender}>
          <SkinsOverviewTab onManageGames={() => {}} />
        </Profiler>
      </I18nProvider>,
    );
    onRender.mockClear();
    for (let i = 1; i <= 20; i++) {
      act(() => useSkinsStore.setState({ resourceLogs: ['log-' + i], resourceProgress: { percent: i } }));
    }
    expect(onRender).not.toHaveBeenCalled();
    act(() => useSkinsStore.setState({
      overviewImporting: true,
      overviewInspection: {
        filePath: 'example.zip', fileName: 'example.zip', fileSize: 12, fileCount: 1,
        detectedType: 'rml_bundle', typeLabel: 'Bundle', subKind: '', targetTab: 'resource',
        canImport: true, reason: '', name: 'Test', author: '', version: '', summary: '',
        hasResourceJson: false, license: '', licenseTitle: '', licenseSummary: '', licenseText: '',
        licenseBadges: [], highlights: [], warnings: [],
      },
    }));
    expect(screen.getByText('log-20')).toBeInTheDocument();
    act(() => useSkinsStore.setState({ resourceLogs: ['log-next'], resourceProgress: { percent: 99 } }));
    expect(screen.getByText('log-next')).toBeInTheDocument();
    expect(screen.getByText('99%')).toBeInTheDocument();
  });

  it('aborts both pending requests and closes a portrait decoded after unmount', async () => {
    const { signals, decode, slots } = mockStudio();
    let resolve!: (image: ImageBitmap) => void;
    const late = bitmap();
    decode.mockReturnValueOnce(new Promise<ImageBitmap>((done) => { resolve = done; }));
    const { unmount } = studio();
    await waitFor(() => expect(decode).toHaveBeenCalledOnce());
    unmount();
    expect(signals).toHaveLength(2);
    expect(signals.every((s) => s.aborted)).toBe(true);
    await act(async () => { resolve(late); });
    expect(late.close).toHaveBeenCalledOnce();
    expect(decode).toHaveBeenCalledOnce();
    expect(slots.mock.results.map((r) => [r.value.width, r.value.height])).toEqual([[1, 1], [1, 1]]);
  });

  it('reclaims decoded and late previews when one effect fails to decode', async () => {
    const { decode } = mockStudio();
    const early = bitmap(), portrait = bitmap(), late = bitmap();
    let resolve!: (image: ImageBitmap) => void;
    decode.mockResolvedValueOnce(portrait)
      .mockResolvedValueOnce(early)
      .mockReturnValueOnce(new Promise<ImageBitmap>((done) => { resolve = done; }))
      .mockRejectedValueOnce(new Error('broken-effect'));
    const { unmount } = studio();
    await waitFor(() => expect(early.close).toHaveBeenCalledOnce());
    await act(async () => { resolve(late); });
    unmount();
    for (const image of [portrait, early, late]) expect(image.close).toHaveBeenCalledOnce();
  });

  it('redraws only once for a replacement portrait and releases its bitmap on unmount', async () => {
    const { refresh: redrawSlot, draw } = mockStudio();
    const image = bitmap();
    vi.spyOn(cutin, 'loadValidatedPortrait').mockResolvedValue({ image, width: 100, height: 160, safeName: 'new' });
    const { container, unmount } = studio();
    await screen.findByText('默认测试立绘 · 100 × 160');
    redrawSlot.mockClear();
    draw.mockClear();
    const file = new File(['mock'], 'new.png', { type: 'image/png' });
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
    await screen.findByText('new.png · 100 × 160');
    expect(redrawSlot).toHaveBeenCalledOnce();
    expect(draw).toHaveBeenCalledOnce();
    unmount();
    expect(image.close).toHaveBeenCalledOnce();
  });

  it('keeps in-flight APNG export usable across unmount, then releases the canvases', async () => {
    const { slots } = mockStudio();
    let finish!: (blob: Blob) => void;
    vi.spyOn(cutin, 'encodeTransparentApng').mockReturnValue(new Promise<Blob>((done) => { finish = done; }));
    vi.spyOn(cutin, 'blobToBase64').mockResolvedValue('AA==');
    const { unmount } = studio();
    await screen.findByText('默认测试立绘 · 100 × 160');
    fireEvent.click(screen.getByRole('button', { name: '导出透明 APNG' }));
    unmount();
    const widths = () => slots.mock.results.map((r) => r.value.width);
    expect(widths()).toEqual([cutin.CUTIN_META.slot[0], cutin.CUTIN_META.slot[0]]);
    await act(async () => { finish(new Blob(['a'])); });
    expect(posted).toContainEqual(expect.objectContaining({ type: 'cutinSaveFile', format: 'apng', base64: 'AA==' }));
    expect(widths()).toEqual([1, 1]);
  });
});
