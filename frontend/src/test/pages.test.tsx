import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { dispatchHostMessage } from '@/bridge/host';
import type { ClientMessage, PageId } from '@/bridge/protocol';
import { useDevicesStore, EXPERIMENTAL_NOTICE_STORAGE_KEY } from '@/features/devices/devicesStore';
import { useHubStore } from '@/features/hub/hubStore';
import { useSkinsStore } from '@/features/skins/skinsStore';
import { useWorkshopStore } from '@/features/workshop/workshopStore';
import { useAppStore } from '@/stores/appStore';
import { MarkdownView } from '@/ui/MarkdownView';

describe('Full React WebUI page coverage & store flows', () => {
  const posted: ClientMessage[] = [];

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('appLanguage', 'zh-Hans');
    localStorage.setItem(EXPERIMENTAL_NOTICE_STORAGE_KEY, '1');
    posted.length = 0;
    (window as { chrome?: unknown }).chrome = {
      webview: {
        postMessage: (msg: ClientMessage) => {
          posted.push(msg);
        },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    };
    useAppStore.setState({
      currentPage: 'home',
      hiddenSidebarPages: ['hub'],
      targetChanged: null,
      loading: { active: false, message: '' },
      toast: { visible: false, message: '', id: 0 },
    });
  });

  afterEach(() => {
    delete (window as { chrome?: unknown }).chrome;
  });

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

  it('renders mod items from store in ModsPage', () => {
    useAppStore.setState({
      currentPage: 'mods',
      modStatus: {
        gameFound: true,
        gameDirectory: 'D:/Game/AstralParty',
        gameRunning: false,
        loaderPresent: true,
        loaderDisabled: false,
        loaderManaged: true,
        loaderVersion: '4.1.1',
        sdkVersion: '3.7.6',
        mods: [
          {
            id: 'TestModA',
            name: 'Test Mod Alpha',
            version: '1.0.0',
            author: 'Author',
            description: 'First sample mod',
            fileName: 'TestModA',
            enabled: true,
            isManaged: true,
            isBuiltIn: false,
            hasConfig: false,
          },
        ],
        coreMissing: false,
        coreMissingReason: '',
        corePath: '',
        coreDllMissing: false,
        versionDllPresent: true,
        embeddedLoaderVersion: '4.1.1',
        embeddedSdkVersion: '3.7.6',
        loaderOrigin: 'cesium',
      },
    });
    render(<App />);
    expect(screen.getByText('Test Mod Alpha')).toBeInTheDocument();
  });

  it('switches Workshop consent and renders workshop catalog items', () => {
    useWorkshopStore.setState({
      consent: 'granted',
      loaded: true,
      loading: false,
      catalog: 'mods',
      items: [
        {
          id: 'mod-1',
          name: 'Community Helper',
          author: 'Dev',
          summary: 'Nice utility',
          latestVersion: '2.0.0',
          downloads: 42,
        },
      ],
      total: 1,
    });
    useAppStore.setState({ currentPage: 'workshop' });
    render(<App />);
    expect(screen.getByText('Community Helper')).toBeInTheDocument();
  });

  it('switches between all 8 Skins sub-tabs cleanly', () => {
    useAppStore.setState({ currentPage: 'skins' });
    render(<App />);
    for (const tab of ['audio', 'resource', 'fonts', 'homebg', 'skinchance', 'characters', 'background', 'cards'] as const) {
      act(() => {
        useSkinsStore.getState().setTab(tab);
      });
      expect(useSkinsStore.getState().tab).toBe(tab);
    }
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

  it('renders DevicesPage workbench, switches tabs, and triggers inspect action', () => {
    useDevicesStore.setState({
      initialized: true,
      selectedId: 'android:px8',
      targets: [
        {
          id: 'android:px8',
          kind: 'android',
          serial: 'PX8-001',
          label: 'Pixel 8',
          model: 'Pixel 8',
          osVersion: 'Android 14',
          state: 'online',
          paired: true,
          appId: 'com.feimo.astralparty',
          online: true,
          installed: true,
        },
      ],
    });
    useAppStore.setState({ currentPage: 'devices' });
    render(<App />);
    expect(screen.getAllByText('Pixel 8').length).toBeGreaterThan(0);
    const modsTab = screen.getByRole('tab', { name: /模组管理/ });
    act(() => {
      modsTab.click();
    });
    expect(useDevicesStore.getState().tab).toBe('mods');
    expect(posted.some((m) => m.type === 'deviceMods')).toBe(true);
  });

  it('opens WikiPage with iframe pointing to BWiki', () => {
    useAppStore.setState({ currentPage: 'wiki' });
    render(<App />);
    const iframe = document.querySelector('iframe.wiki-iframe') as HTMLIFrameElement | null;
    expect(iframe).toBeInTheDocument();
    expect(iframe?.src).toContain('wiki.biligame.com/starengine');
  });

  it('renders MarkdownView with react-markdown GFM and delegates external links', () => {
    render(
      <MarkdownView markdown={'# 标题\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n[链接](https://example.com)'} />,
    );
    expect(screen.getByRole('heading', { name: '标题' })).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    act(() => {
      screen.getByRole('link', { name: '链接' }).click();
    });
    expect(posted).toContainEqual({ type: 'openBrowser', url: 'https://example.com' });
  });

  it('renders WorkshopPage list and grid skeletons while loading', () => {
    useWorkshopStore.setState({
      consent: 'granted',
      loaded: false,
      loading: true,
      viewMode: 'grid',
      items: [],
    });
    useAppStore.setState({ currentPage: 'workshop' });
    render(<App />);
    expect(document.querySelectorAll('.v2-skel-card').length).toBeGreaterThan(0);

    act(() => {
      useWorkshopStore.getState().setViewMode('list');
    });
    expect(document.querySelectorAll('.workshop-list .workshop-row .v2-skel').length).toBeGreaterThan(0);
  });

  it('renders Workshop resource type displayName and C# sticker reactions', () => {
    act(() => {
      useWorkshopStore.getState().applyStickersBulk({
        items: [
          {
            modId: 'mod-1',
            reactionTotal: 3,
            stickers: [{ stickerId: 'stk-happy', imageUrl: 'https://workshop.aspatoys.hiynet.localhost/s.webp', count: 3, reactedByMe: true }],
          },
        ],
      });
    });
    useWorkshopStore.setState({
      consent: 'granted',
      loaded: true,
      loading: false,
      catalog: 'resources',
      resourceTypes: [{ type: 'cards', displayName: '卡面方案', enabled: true }],
      items: [
        { id: 'mod-1', name: 'Sample Pack', latestVersion: '1.0.0', downloads: 10 },
      ],
      total: 1,
    });
    useAppStore.setState({ currentPage: 'workshop' });
    render(<App />);
    expect(screen.getByRole('button', { name: '卡面方案' })).toBeInTheDocument();

    act(() => {
      useWorkshopStore.getState().setCatalog('mods');
      useWorkshopStore.setState({
        items: [{ id: 'mod-1', name: 'Sample Mod', latestVersion: '1.0.0', downloads: 10 }],
        total: 1,
      });
    });
    expect(document.querySelector('.forge-sticker-pill.is-mine')).toBeInTheDocument();
  });

  it('renders WorkshopDetailPage licenseText via MarkdownView', () => {
    useWorkshopStore.setState({
      consent: 'granted',
      detailKind: 'mod',
      detailId: 'mod-lic',
      detailTab: 'license',
      detail: {
        id: 'mod-lic',
        name: 'Licensed Mod',
        license: 'MIT',
        licenseText: '# MIT License\n\nPermission is hereby granted.',
      },
    });
    useAppStore.setState({ currentPage: 'workshopDetail' });
    render(<App />);
    expect(screen.getByRole('heading', { name: 'MIT License' })).toBeInTheDocument();
    expect(screen.getByText('Permission is hereby granted.')).toBeInTheDocument();
  });

  it('closes workshop consent modal when host replies with granted=true and resets button state', () => {
    useAppStore.setState({ currentPage: 'workshop' });
    useWorkshopStore.setState({
      consent: 'unknown',
      consentModalOpen: false,
      loading: true,
      loaded: false,
    });
    render(<App />);

    act(() => {
      dispatchHostMessage({ type: 'workshopConsentRequired', payload: { version: 2 } });
    });
    expect(useWorkshopStore.getState().consentModalOpen).toBe(true);
    expect(useWorkshopStore.getState().loading).toBe(false);

    const agreeBtn = screen.getByRole('button', { name: '我已知晓并自愿承担风险' });
    fireEvent.click(agreeBtn);
    expect(posted.some((m) => m.type === 'workshopConsent' && m.accept === true)).toBe(true);
    expect(screen.getByRole('button', { name: '正在启用…' })).toBeDisabled();

    act(() => {
      dispatchHostMessage({ type: 'workshopConsent', payload: { granted: true, version: 2 } });
    });
    expect(useWorkshopStore.getState().consent).toBe('granted');
    expect(useWorkshopStore.getState().consentModalOpen).toBe(false);
    expect(posted.some((m) => m.type === 'workshopList')).toBe(true);

    act(() => {
      dispatchHostMessage({ type: 'workshopConsentRequired', payload: { version: 3 } });
    });
    expect(screen.getByRole('button', { name: '我已知晓并自愿承担风险' })).toBeEnabled();
  });
});
