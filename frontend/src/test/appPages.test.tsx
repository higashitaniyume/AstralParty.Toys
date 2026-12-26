import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { dispatchHostMessage } from '@/bridge/host';
import type { PageId } from '@/bridge/protocol';
import { useHubStore } from '@/features/hub/hubStore';
import { useAppStore } from '@/stores/appStore';
import { MarkdownView } from '@/ui/MarkdownView';
import wikiStyles from '@/features/wiki/WikiPage.module.css';
import { useWebViewTestHarness, waitForLazyReady } from './testHostHarness';

describe('App shell pages, Home, Hub bar, Wiki, MarkdownView and Speedhack', () => {
  const posted = useWebViewTestHarness();

  it.each<PageId>([
    'home',
    'tools',
    'speedhack',
    'mods',
    'workshop',
    'skins',
    'profiles',
    'account',
    'hub',
    'devices',
    'wiki',
    'settings',
  ])('renders %s page cleanly without crashing', (page) => {
    useAppStore.setState({ currentPage: page });
    render(<App />);
    expect(document.getElementById(`${page}View`)).toBeInTheDocument();
  });

  it('renders Hub global room bar across non-Hub pages when in a room', () => {
    useHubStore.setState({
      activeRoom: {
        roomId: 'r1',
        region: 'cn',
        title: 'PVE 速通车队',
        note: '',
        hasPassword: false,
        capacity: 4,
        onlineCount: 2,
        status: 'recruiting',
        hostUserId: 'u1',
        epoch: 1,
        cursor: 1,
        createdAt: 1000,
        lastActivityAt: 1000,
        gameRoom: { gameRoomId: 888999, gamePwd: '1234', roomServerId: 1, mapId: 1, mapType: 4, publishedAt: 1 },
        members: [
          {
            userId: 'u1',
            displayName: 'HostUser',
            avatarUrl: '',
            activeUid: '10001',
            activeNick: 'HostNick',
            activeHeadIcon: 1,
            activeLevel: 10,
            isHost: true,
            online: true,
            self: true,
            gameState: 'idle',
            joinError: '',
            joinedAt: 1,
            lastSeenAt: 1,
          },
        ],
      },
    });
    useAppStore.setState({ currentPage: 'home' });
    render(<App />);
    expect(document.getElementById('hubGlobalRoomBar')).toHaveTextContent('PVE 速通车队');
    expect(document.getElementById('hubGlobalRoomBar')).toHaveTextContent('888999');
  });

  it('opens WikiPage with iframe pointing to BWiki', async () => {
    useAppStore.setState({ currentPage: 'wiki' });
    render(<App />);
    await waitForLazyReady();
    const iframe = document.querySelector(`iframe.${wikiStyles.wikiIframe}`) as HTMLIFrameElement | null;
    expect(iframe).toBeInTheDocument();
    expect(iframe?.src).toContain('wiki.biligame.com/starengine');
  });

  it('renders MarkdownView with react-markdown GFM and delegates external links', async () => {
    render(
      <MarkdownView
        markdown={
          '# 标题\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n[链接](https://example.com) [相对](docs/guide.md) [锚点](#sec)'
        }
      />,
    );
    expect(await screen.findByRole('heading', { name: '标题' })).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    act(() => {
      screen.getByRole('link', { name: '链接' }).click();
    });
    expect(posted).toContainEqual({ type: 'openBrowser', url: 'https://example.com' });

    const relClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    screen.getByRole('link', { name: '相对' }).dispatchEvent(relClick);
    expect(relClick.defaultPrevented).toBe(true);

    const anchorClick = new MouseEvent('click', { bubbles: true, cancelable: true });
    screen.getByRole('link', { name: '锚点' }).dispatchEvent(anchorClick);
    expect(anchorClick.defaultPrevented).toBe(false);
  });

  it('renders non-Steam/TapTap launch disclaimer on HomePage', () => {
    useAppStore.setState({
      currentPage: 'home',
      gameProfiles: {
        profiles: [
          {
            id: 'p1',
            label: '渠道服',
            directory: 'D:/Games/Channel/AstralParty',
            edition: 'custom',
            editionLabel: '自定义',
            active: true,
            directoryExists: true,
            valid: true,
            exeName: '吉星派对.exe',
          },
        ],
        activeId: 'p1',
        drives: ['C:\\', 'D:\\'],
        targets: [],
        activeTargetId: 'local:p1',
      },
    });
    render(<App />);
    expect(
      screen.getByText('声明：非 Steam 和 TapTap 渠道不得使用 Toys 启动，请自行从对应平台启动。'),
    ).toBeInTheDocument();
  });

  it('captures, toggles, and saves speedhack hotkeys and step settings', async () => {
    const posted: Record<string, unknown>[] = [];
    (window as { chrome?: unknown }).chrome = {
      webview: {
        postMessage: (raw: unknown) => {
          posted.push(typeof raw === 'string' ? JSON.parse(raw) : (raw as Record<string, unknown>));
        },
      },
    };

    useAppStore.setState({ currentPage: 'speedhack' });
    render(<App />);
    await waitForLazyReady();

    const readReq = posted.find((m) => m.type === 'speedModeRead');
    expect(readReq).toBeDefined();

    act(() => {
      dispatchHostMessage({
        type: 'speedModeResult',
        payload: {
          requestId: readReq!.requestId,
          gameDirectory: 'D:/Game/AstralParty',
          settings: {
            mode: 'unity',
            speed: 2,
            toggleKey: 'Delete',
            speedUpKey: 'Equals',
            speedDownKey: 'Minus',
            useNumpadKeys: true,
            toggleRestoresSpeed: true,
            speedStep: 0.5,
            canSelectUnity: true,
            canSelectNative: true,
            unityMinSpeed: 1,
            unityMaxSpeed: 10,
            nativeMinSpeed: 1,
            nativeMaxSpeed: 100,
          },
        },
      });
    });

    const toggleBtn = document.getElementById('speedhackToggleKeyBtn') as HTMLButtonElement;
    const speedUpBtn = document.getElementById('speedhackSpeedUpKeyBtn') as HTMLButtonElement;
    expect(toggleBtn).toHaveTextContent('Delete');
    expect(speedUpBtn).toHaveTextContent('Equals');

    // Capture F8 for speedUpKey
    fireEvent.click(speedUpBtn);
    expect(speedUpBtn).toHaveClass('capturing');
    fireEvent.keyDown(document, { code: 'F8', key: 'F8' });

    const keySave = [...posted].reverse().find((m) => m.type === 'speedModeSave');
    expect(keySave).toMatchObject({
      mode: 'unity',
      speed: 2,
      toggleKey: 'Delete',
      speedUpKey: 'F8',
      speedDownKey: 'Minus',
      useNumpadKeys: true,
      toggleRestoresSpeed: true,
      speedStep: 0.5,
    });

    // Host confirms save
    act(() => {
      dispatchHostMessage({
        type: 'speedModeResult',
        payload: {
          requestId: keySave!.requestId,
          gameDirectory: 'D:/Game/AstralParty',
          settings: {
            mode: 'unity',
            speed: 2,
            toggleKey: 'Delete',
            speedUpKey: 'F8',
            speedDownKey: 'Minus',
            useNumpadKeys: true,
            toggleRestoresSpeed: true,
            speedStep: 0.5,
            canSelectUnity: true,
            canSelectNative: true,
            unityMinSpeed: 1,
            unityMaxSpeed: 10,
            nativeMinSpeed: 1,
            nativeMaxSpeed: 100,
          },
        },
      });
    });

    // Toggle useNumpadKeys off
    const numpadSwitch = document.getElementById('speedhackUseNumpadSwitch') as HTMLInputElement;
    fireEvent.click(numpadSwitch);

    const numpadSave = [...posted].reverse().find((m) => m.type === 'speedModeSave');
    expect(numpadSave).toMatchObject({
      speedUpKey: 'F8',
      useNumpadKeys: false,
    });
  });
});
