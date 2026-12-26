import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/i18n/context';
import { RouteLoadingSpinner } from '@/ui/RouteLoadingSpinner';
import { CpAudioPanel } from '@/features/skins/SkinsCpAudioTab';
import { SkinsAudioTab } from '@/features/skins/SkinsAudioTab';
import { CardPreviewImage } from '@/features/skins/SkinsCardsTab';
import { cardAnimationClock } from '@/features/skins/cardAnimationClock';
import { useSkinsStore } from '@/features/skins/skinsStore';
import { TimelineInspector } from '@/features/replays/timeline/TimelineInspector';
import { buildTimelineAssetLookup } from '@/features/replays/timeline/timelineModel';
import { useReplaysStore, type ReplayFrameSummary, type ReplayTimelineEvent } from '@/features/replays/replaysStore';
import { useWebViewTestHarness } from './testHostHarness';

describe('Phase 6: Virtualized lists, shared card animation clock, and RouteLoadingSpinner', () => {
  const posted = useWebViewTestHarness();

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders accessible RouteLoadingSpinner with SVG ring and compact variant', () => {
    const { rerender } = render(
      <I18nProvider>
        <RouteLoadingSpinner />
      </I18nProvider>,
    );
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-busy', 'true');
    expect(status.querySelector('svg.v2-route-spinner')).toBeInTheDocument();
    expect(status).not.toHaveClass('is-compact');

    rerender(
      <I18nProvider>
        <RouteLoadingSpinner label="加载子视图…" compact />
      </I18nProvider>,
    );
    expect(screen.getByText('加载子视图…')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveClass('is-compact');
  });

  it('virtualizes 600 Content Patcher audio items to a bounded DOM window', () => {
    const items = Array.from({ length: 600 }, (_, i) => ({
      id: i + 1,
      eventName: `SE_Event_${i + 1}`,
      label: `音效条目 ${i + 1}`,
      category: 'UI',
      characterId: 0,
      characterName: '',
      skinName: '',
      slotName: '',
      action: 'default',
      channel: 'Sfx',
      volume: 1,
      loop: false,
      customFromFile: '',
      customAudioUrl: '',
      hasOriginal: false,
      originalAudioUrl: '',
    }));

    useSkinsStore.setState({
      cpAudioLoadedForPack: 'Test.Audio600',
      cpAudioItems: items,
      cpAudioIndexReady: true,
    });

    const { container } = render(
      <I18nProvider>
        <CpAudioPanel packId="Test.Audio600" />
      </I18nProvider>,
    );

    const renderedArticles = container.querySelectorAll('article');
    expect(renderedArticles.length).toBeGreaterThan(0);
    expect(renderedArticles.length).toBeLessThan(35);
    expect(screen.getByText('音效条目 1')).toBeInTheDocument();

    const search = screen.getByPlaceholderText('搜索音效…');
    fireEvent.change(search, { target: { value: 'SE_Event_599' } });
    expect(screen.getByText('音效条目 599')).toBeInTheDocument();
    expect(container.querySelectorAll('article')).toHaveLength(1);
  });

  it('virtualizes 500 legacy audio skin items to a bounded DOM window', () => {
    const items = Array.from({ length: 500 }, (_, i) => ({
      id: 1000 + i,
      name: `SE_Legacy_${i}`,
      label: `原版音效 ${i}`,
      category: 'Combat',
      hasOriginal: false,
    }));

    useSkinsStore.setState({
      audioProfilesLoaded: true,
      audioProfiles: [{ id: 'custom_1', name: '自定义音效方案', ruleCount: 0 }],
      activeAudioScheme: 'custom_1',
      selectedAudioScheme: 'custom_1',
      audioScheme: 'custom_1',
      loadedAudioForScheme: 'custom_1',
      audioItems: items,
      audioCat: 'all',
      audioStatus: 'all',
      audioChar: 'all',
      audioQuery: '',
    });

    const { container } = render(
      <I18nProvider>
        <SkinsAudioTab onManageGames={() => {}} />
      </I18nProvider>,
    );

    const rows = container.querySelectorAll('.v2-mod');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThan(35);
    expect(screen.getByText('原版音效 0')).toBeInTheDocument();
  });

  it('virtualizes 400 timeline events and 400 raw protocol frames in TimelineInspector', () => {
    const events: ReplayTimelineEvent[] = Array.from({ length: 400 }, (_, i) => ({
      id: i + 1,
      frameIndex: i + 1,
      cmdId: 1007,
      messageName: 'BattleS2C',
      round: 1,
      lane: 'player',
      playerId: 101,
      playerName: '芬妮',
      category: 'damage',
      isRoutine: false,
      title: `交战事件 #${i + 1}`,
      detail: `第 ${i + 1} 条战斗细节`,
    }));

    const rawFrames: ReplayFrameSummary[] = Array.from({ length: 400 }, (_, i) => ({
      index: i + 1,
      offsetText: `0x${i.toString(16)}`,
      cmdId: 1000 + (i % 10),
      messageName: `ProtoMsg_${i + 1}`,
      payloadLength: 64 + i,
    }));

    useReplaysStore.setState({ selectedFrame: undefined, frameDetail: null, frameLoading: false });
    const assetLookup = buildTimelineAssetLookup({
      players: [{ id: 101, nickname: '测试玩家', heroName: '芬妮' }],
    });

    const { container } = render(
      <I18nProvider>
        <TimelineInspector
          focusStart={1}
          focusEnd={400}
          focusLabel="整局回放"
          selectedSpan={null}
          selectedEvent={null}
          allEvents={events}
          snapshots={[]}
          players={[{ id: 101, nickname: '测试玩家', heroName: '芬妮' }]}
          rawFrames={rawFrames}
          assetLookup={assetLookup}
          showAllFrames={false}
          collapsed={false}
          onToggleCollapse={() => {}}
          canPrevSpan={false}
          canNextSpan={false}
          onPrevSpan={() => {}}
          onNextSpan={() => {}}
          onZoomToFocus={() => {}}
          onClearFocus={() => {}}
          onSelectEvent={() => {}}
        />
      </I18nProvider>,
    );

    // Event stream should only mount visible virtualized items, not all 400
    const renderedEventItems = container.querySelectorAll('[data-index]');
    expect(renderedEventItems.length).toBeGreaterThan(0);
    expect(renderedEventItems.length).toBeLessThan(35);
    expect(screen.getByText('交战事件 #1')).toBeInTheDocument();

    // Switch to Raw Frames tab and verify virtualized table rows + click dispatch
    fireEvent.click(screen.getByRole('tab', { name: /底层协议帧/ }));
    const frameRows = container.querySelectorAll('tbody tr');
    expect(frameRows.length).toBeGreaterThan(0);
    expect(frameRows.length).toBeLessThan(40);
    fireEvent.click(screen.getByText('ProtoMsg_1'));
    expect(posted).toContainEqual({ type: 'getFrame', index: 1 });
  });

  it('drives animated CardPreviewImage via one shared rAF clock and pauses when off-screen', () => {
    let ioCallback: IntersectionObserverCallback | null = null;
    const observed = new Set<Element>();

    class MockIntersectionObserver implements IntersectionObserver {
      readonly root = null;
      readonly rootMargin = '120px';
      readonly thresholds = [0];
      constructor(cb: IntersectionObserverCallback) {
        ioCallback = cb;
      }
      observe = vi.fn((el: Element) => {
        observed.add(el);
      });
      unobserve = vi.fn((el: Element) => {
        observed.delete(el);
      });
      disconnect = vi.fn();
      takeRecords = vi.fn(() => []);
    }

    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.fn((cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cancelSpy = vi.fn();

    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
    vi.stubGlobal('requestAnimationFrame', rafSpy);
    vi.stubGlobal('cancelAnimationFrame', cancelSpy);

    const cardA = {
      fileName: 'card_a.png',
      cardName: '动态卡A',
      previewUrl: 'https://skins.test/a.png',
      isAnimated: true,
      animationFrameUrlPrefix: 'https://skins.test/a_frame_',
      animationFrameCount: 4,
      animationFps: 10,
      lastModified: 'v1',
    };
    const cardB = {
      fileName: 'card_b.png',
      cardName: '动态卡B',
      previewUrl: 'https://skins.test/b.png',
      isAnimated: true,
      animationFrameUrlPrefix: 'https://skins.test/b_frame_',
      animationFrameCount: 4,
      animationFps: 10,
      lastModified: 'v1',
    };

    const { unmount } = render(
      <>
        <CardPreviewImage card={cardA} />
        <CardPreviewImage card={cardB} />
      </>,
    );

    const imgA = screen.getByAltText('动态卡A') as HTMLImageElement;
    const imgB = screen.getByAltText('动态卡B') as HTMLImageElement;

    // Two mounted cards share a single scheduled rAF loop
    expect(rafSpy).toHaveBeenCalledTimes(1);
    expect(cardAnimationClock.activeCount).toBe(2);
    expect(cardAnimationClock.isLoopRunning).toBe(true);
    expect(imgA.getAttribute('decoding')).toBe('async');

    // Mark both cards off-screen -> shared rAF loop pauses and cancels
    act(() => {
      ioCallback?.(
        [
          { target: imgA, isIntersecting: false } as unknown as IntersectionObserverEntry,
          { target: imgB, isIntersecting: false } as unknown as IntersectionObserverEntry,
        ],
        {} as IntersectionObserver,
      );
    });
    expect(cardAnimationClock.activeCount).toBe(0);
    expect(cardAnimationClock.isLoopRunning).toBe(false);
    expect(cancelSpy).toHaveBeenCalled();

    // Bring cardA back into view -> loop resumes and advances frame on tick
    act(() => {
      ioCallback?.(
        [{ target: imgA, isIntersecting: true } as unknown as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });
    expect(cardAnimationClock.activeCount).toBe(1);
    expect(cardAnimationClock.isLoopRunning).toBe(true);

    const latestTick = rafCallbacks[rafCallbacks.length - 1]!;
    act(() => {
      latestTick(performance.now() + 250);
    });
    expect(imgA.getAttribute('src')).toMatch(/a_frame_00000[1-3]\.png\?v=v1$/);

    unmount();
    expect(cardAnimationClock.activeCount).toBe(0);
    expect(cardAnimationClock.isLoopRunning).toBe(false);
  });
});
