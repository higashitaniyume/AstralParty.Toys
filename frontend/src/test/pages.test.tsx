import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { dispatchHostMessage } from '@/bridge/host';
import type { ClientMessage, PageId } from '@/bridge/protocol';
import { useDevicesStore, EXPERIMENTAL_NOTICE_STORAGE_KEY } from '@/features/devices/devicesStore';
import { useHubStore } from '@/features/hub/hubStore';
import { useReplaysStore } from '@/features/replays/replaysStore';
import { useSkinsStore } from '@/features/skins/skinsStore';
import { useWorkshopStore } from '@/features/workshop/workshopStore';
import { useSettingsStore } from '@/features/settings/settingsStore';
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
    const layout = document.querySelector('.v2-mods-layout');
    expect(layout).toBeInTheDocument();
    expect(layout?.querySelector('.v2-mods-ops')).toContainElement(
      screen.getByText('CesiumLoader'),
    );
    expect(layout?.querySelector('.v2-mods-list')).toContainElement(
      screen.getByText('Test Mod Alpha'),
    );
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

  it('switches between all Skins sub-tabs cleanly', () => {
    useAppStore.setState({ currentPage: 'skins' });
    render(<App />);
    for (const tab of ['overview', 'contentPatcher', 'audio', 'resource', 'fonts', 'homebg', 'skinchance', 'characters', 'background', 'cards'] as const) {
      act(() => {
        useSkinsStore.getState().setTab(tab);
      });
      expect(useSkinsStore.getState().tab).toBe(tab);
      expect(document.querySelector('.v2-skins-page.v2-page-wide')).toBeInTheDocument();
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
    expect(document.querySelector('.dv-page.v2-page-wide')).toBeInTheDocument();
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
      <MarkdownView
        markdown={
          '# 标题\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n[链接](https://example.com) [相对](docs/guide.md) [锚点](#sec)'
        }
      />,
    );
    expect(screen.getByRole('heading', { name: '标题' })).toBeInTheDocument();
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

  it('portals Workshop StickerBar picker to document.body, blocks row click propagation, and closes on Escape', () => {
    useWorkshopStore.setState({
      consent: 'granted',
      loaded: true,
      loading: false,
      catalog: 'mods',
      viewMode: 'list',
      items: [
        { id: 'mod-1', name: 'Sample Mod', latestVersion: '1.0.0', downloads: 10 },
      ],
      total: 1,
      stickerCatalogReady: true,
      stickerCatalogItems: [
        {
          stickerId: 'stk-happy',
          groupId: 'pack-1',
          groupName: 'Pack 1',
          imageUrl: 'https://workshop.aspatoys.hiynet.localhost/s.webp',
          kind: 'static',
        },
      ],
    });
    useAppStore.setState({ currentPage: 'workshop' });
    render(<App />);

    const trigger = document.querySelector('.forge-sticker-trigger') as HTMLButtonElement | null;
    expect(trigger).toBeInTheDocument();

    fireEvent.click(trigger!);
    const picker = document.querySelector('.forge-sticker-picker') as HTMLElement | null;
    expect(picker).toBeInTheDocument();
    expect(picker?.parentElement).toBe(document.body);
    expect(document.querySelector('.workshop-stickers .forge-sticker-picker')).toBeNull();

    const searchInput = picker?.querySelector('.forge-sticker-search') as HTMLInputElement | null;
    expect(searchInput).toBeInTheDocument();
    fireEvent.click(searchInput!);
    expect(useAppStore.getState().currentPage).toBe('workshop');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.querySelector('.forge-sticker-picker')).toBeNull();
  });

  it('opens in-app WorkshopAuthorPage from AuthorByline and renders author bio, stats, and works', () => {
    useWorkshopStore.setState({
      consent: 'granted',
      loaded: true,
      loading: false,
      catalog: 'mods',
      viewMode: 'list',
      items: [
        {
          id: 'mod-owner-1',
          name: 'Owner Mod',
          author: 'DeclaredAlias',
          latestVersion: '1.0.0',
          downloads: 99,
          owner: {
            publicUid: 1000000009,
            displayName: 'Shimi',
            handle: 'shimi',
            avatarUrl: 'https://workshop.aspatoys.hiynet.localhost/avatars/a.webp',
          },
        },
      ],
      total: 1,
    });
    useAppStore.setState({ currentPage: 'workshop' });
    render(<App />);

    const authorBtn = screen.getByRole('button', { name: 'Shimi' });
    fireEvent.click(authorBtn);

    expect(useAppStore.getState().currentPage).toBe('workshopAuthor');
    expect(posted.some((m) => m.type === 'workshopAuthor' && m.slug === 'shimi')).toBe(true);

    act(() => {
      dispatchHostMessage({
        type: 'workshopAuthor',
        payload: {
          baseUrl: 'https://forge.hiynet.com',
          slug: 'shimi',
          author: {
            publicUid: 1000000009,
            displayName: 'Shimi',
            handle: 'shimi',
            bio: '**Creator** of cool mods',
            avatarUrl: 'https://workshop.aspatoys.hiynet.localhost/avatars/a.webp',
            joinedAt: '2026-01-01T00:00:00Z',
            stats: { modCount: 1, resourceCount: 1, totalDownloads: 500 },
            mods: [{ id: 'mod-owner-1', name: 'Owner Mod', latestVersion: '1.0.0', downloads: 300 }],
            resources: [
              {
                id: 'res-owner-1',
                type: 'content_pack',
                typeName: '内容包',
                name: 'Owner Pack',
                latestVersion: '2.0.0',
                downloads: 200,
              },
            ],
          },
        },
      });
    });

    expect(screen.getByText('Creator')).toBeInTheDocument();
    expect(screen.getByText('@shimi')).toBeInTheDocument();
    expect(screen.getByText('UID 1000000009')).toBeInTheDocument();
    expect(screen.getByText('Owner Mod')).toBeInTheDocument();
    expect(screen.getByText('Owner Pack')).toBeInTheDocument();
    expect(posted.some((m) => m.type === 'workshopResourceStickers')).toBe(true);
  });

  it('submits in-app private comment on WorkshopDetailPage and supports resource StickerBar', () => {
    useWorkshopStore.setState({
      consent: 'granted',
      detailKind: 'resource',
      detailId: 'res-comment-1',
      detailTab: 'details',
      detail: {
        id: 'res-comment-1',
        name: 'Cool Skin Pack',
        type: 'content_pack',
        typeName: '内容包',
        author: 'Shimi',
        latestVersion: '1.0.0',
        downloads: 50,
      },
      stickerCatalogReady: true,
      stickerCatalogItems: [
        {
          stickerId: 'stk-like',
          groupId: 'g1',
          groupName: 'G1',
          imageUrl: 'https://workshop.aspatoys.hiynet.localhost/stickers/101/a.webp',
          kind: 'static',
        },
      ],
      stickerCountsByResource: {
        'res-comment-1': [{ stickerId: 'stk-like', count: 3, reacted: false }],
      },
    });
    useAppStore.setState({ currentPage: 'workshopDetail' });
    render(<App />);

    // Resource StickerBar pill is rendered and toggles via workshopResourceStickerToggle
    const pill = document.querySelector('.forge-sticker-pill') as HTMLButtonElement | null;
    expect(pill).toBeInTheDocument();
    fireEvent.click(pill!);
    expect(
      posted.some(
        (m) =>
          m.type === 'workshopResourceStickerToggle' &&
          m.resourceId === 'res-comment-1' &&
          m.stickerId === 'stk-like',
      ),
    ).toBe(true);

    // Click hero "给作者留言" button switches to in-app comments tab
    fireEvent.click(screen.getByRole('button', { name: '给作者留言' }));
    expect(useWorkshopStore.getState().detailTab).toBe('comments');

    fireEvent.change(screen.getByLabelText('你的称呼（选填）'), { target: { value: '玩家A' } });
    fireEvent.change(screen.getByLabelText('留言内容'), { target: { value: '非常好看的皮肤包！' } });
    fireEvent.click(screen.getByRole('button', { name: '发送留言' }));

    const sent = posted.find((m) => m.type === 'workshopPostComment') as Record<string, unknown> | undefined;
    expect(sent).toBeTruthy();
    expect(sent?.kind).toBe('resource');
    expect(sent?.id).toBe('res-comment-1');
    expect(sent?.authorName).toBe('玩家A');
    expect(sent?.content).toBe('非常好看的皮肤包！');

    act(() => {
      dispatchHostMessage({
        type: 'workshopPostCommentResult',
        payload: {
          requestId: sent?.requestId,
          kind: 'resource',
          id: 'res-comment-1',
          ok: true,
          createdAt: '2026-12-06T12:00:00Z',
        },
      });
    });

    expect(
      screen.getByText('留言已发送！作者可在 Forge 作者中心查看你的反馈。'),
    ).toBeInTheDocument();
  });

  it('progressively patches covers, avatars, and resource previews on workshopMediaCached', () => {
    useWorkshopStore.setState({
      consent: 'granted',
      loaded: true,
      loading: false,
      catalog: 'mods',
      items: [
        {
          id: 'mod-cold',
          name: 'Cold Mod',
          coverUrl: '',
          owner: { publicUid: 1000000009, displayName: 'Shimi', handle: 'shimi', avatarUrl: '' },
        },
      ],
      detailKind: 'resource',
      detailId: 'res-cold',
      detail: {
        id: 'res-cold',
        name: 'Cold Resource',
        coverUrl: '',
        owner: { publicUid: 1000000009, displayName: 'Shimi', handle: 'shimi', avatarUrl: '' },
        previews: [{ sha256: 'abc123', url: '', caption: 'Shot 1' }],
      },
      authorProfile: {
        publicUid: 1000000009,
        displayName: 'Shimi',
        handle: 'shimi',
        avatarUrl: '',
        stats: { modCount: 1, resourceCount: 1, totalDownloads: 10 },
        mods: [{ id: 'mod-cold', name: 'Cold Mod', coverUrl: '' }],
        resources: [{ id: 'res-cold', name: 'Cold Resource', coverUrl: '' }],
      },
    });
    useAppStore.setState({ currentPage: 'workshopDetail' });
    render(<App />);

    act(() => {
      dispatchHostMessage({
        type: 'workshopMediaCached',
        payload: {
          modCovers: { 'mod-cold': 'https://workshop.aspatoys.hiynet.localhost/mod-cold.webp' },
          resourceCovers: { 'res-cold': 'https://workshop.aspatoys.hiynet.localhost/res-cold.webp' },
          avatars: { '1000000009': 'https://workshop.aspatoys.hiynet.localhost/avatars/a.webp' },
          resourcePreviews: {
            'res-cold': { abc123: 'https://workshop.aspatoys.hiynet.localhost/p1.webp' },
          },
        },
      });
    });

    const state = useWorkshopStore.getState();
    expect(state.items[0]?.coverUrl).toBe('https://workshop.aspatoys.hiynet.localhost/mod-cold.webp');
    expect(state.items[0]?.owner?.avatarUrl).toBe(
      'https://workshop.aspatoys.hiynet.localhost/avatars/a.webp',
    );
    expect(state.detail?.coverUrl).toBe('https://workshop.aspatoys.hiynet.localhost/res-cold.webp');
    expect(state.detail?.previews?.[0]?.url).toBe(
      'https://workshop.aspatoys.hiynet.localhost/p1.webp',
    );
    expect(state.authorProfile?.avatarUrl).toBe(
      'https://workshop.aspatoys.hiynet.localhost/avatars/a.webp',
    );
    expect(state.authorProfile?.mods[0]?.coverUrl).toBe(
      'https://workshop.aspatoys.hiynet.localhost/mod-cold.webp',
    );
    expect(state.authorProfile?.resources[0]?.coverUrl).toBe(
      'https://workshop.aspatoys.hiynet.localhost/res-cold.webp',
    );
  });

  it('renders SettingsStorageTab pie chart, hardlink notice, and dispatches cancel during cleanup', () => {
    useSettingsStore.setState({
      cleanupLoading: false,
      toysStorageLoading: false,
      migrationLoading: false,
      migrationBusy: false,
      migrationProgress: null,
      migrationDone: null,
      cleanupSelected: { legacy_catalogs: true },
      toysSelected: { toys_webview2: true },
      cleanup: {
        available: true,
        totalReclaimableBytes: 4096,
        cacheRedirectedToGameDir: true,
        items: [
          {
            id: 'legacy_catalogs',
            title: '旧版本资源索引文件 (catalog_*)',
            bytes: 4096,
            fileCount: 2,
            safeToClean: true,
            defaultSelected: true,
          },
        ],
      },
      toysStorage: {
        available: true,
        dataRoot: 'D:/Docs/AstralParty.Toys',
        localRoot: 'C:/Users/Test/AppData/Local/AstralParty.Toys',
        totalBytes: 20480,
        reclaimableBytes: 12288,
        gameRunning: false,
        items: [
          {
            id: 'toys_webview2',
            group: 'local',
            title: 'WebView2 网页与脚本缓存',
            path: 'C:/Users/Test/AppData/Local/AstralParty.Toys/WebView2',
            bytes: 12288,
            apparentBytes: 12288,
            fileCount: 15,
            exists: true,
            safeToClean: true,
            defaultSelected: true,
            risk: 'safe',
            directDeleteOnly: true,
          },
          {
            id: 'toys_instances',
            group: 'local',
            title: '多开实例外壳目录 (instances)',
            path: 'C:/Users/Test/AppData/Local/AstralParty.Toys/instances',
            bytes: 0,
            apparentBytes: 512000,
            fileCount: 5,
            exists: true,
            safeToClean: true,
            defaultSelected: false,
            risk: 'safe',
            isHardLinked: true,
            hardLinkFileCount: 5,
            hardLinkBytes: 512000,
            junctionCount: 2,
            notice: '检测到 5 个硬链接文件（与游戏主目录共享磁盘扇区）及 2 个目录联接',
            directDeleteOnly: true,
          },
        ],
      },
      migration: { available: false, error: '未设置游戏目录' },
    });

    useAppStore.setState({ currentPage: 'settings' });
    render(<App />);

    fireEvent.click(screen.getByRole('tab', { name: '存储与清理' }));
    expect(document.querySelector('.storage-pie-box')).toBeInTheDocument();
    expect(screen.getByText(/检测到 5 个硬链接文件/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /清理已选项/ }));
    expect(screen.getByRole('heading', { name: '确认清理所选存储数据？' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '立即清理' }));
    expect(posted).toContainEqual({
      type: 'storageCleanupRun',
      gameItemIds: ['legacy_catalogs'],
      toysItemIds: ['toys_webview2'],
      toRecycleBin: false,
    });

    const cancelBtn = screen.getByRole('button', { name: '取消' });
    expect(cancelBtn).toBeEnabled();
    fireEvent.click(cancelBtn);
    expect(posted).toContainEqual({ type: 'gameDataMigrationCancel' });
  });

  it('renders Content Patcher audio editor inside pack workbench and supports wav replacement', () => {
    useSkinsStore.setState({
      tab: 'contentPatcher',
      cpLoaded: true,
      cpSelectedPackId: 'Test.Audio',
      cpEditingPackId: 'Test.Audio',
      cpSubTab: 'audio',
      cpAudioLoadedForPack: 'Test.Audio',
      cpPacks: [
        {
          folderName: 'Test.Audio',
          id: 'Test.Audio',
          name: '自定义音效包',
          author: 'Tester',
          version: '1.0.0',
          description: '',
          enabled: true,
          totalRules: 1,
          textureRules: 0,
          characterAnimRules: 0,
          audioRules: 1,
          otherRules: 0,
          totalBytes: 1024,
          lastModified: '2026-12-04 19:00',
          configSchema: {},
          selectedOptions: {},
        },
      ],
      cpAudioItems: [
        {
          id: 1,
          eventName: 'SE_Click',
          label: '点击音效',
          category: 'UI',
          characterId: 0,
          characterName: '',
          skinName: '',
          slotName: '',
          action: 'replace',
          channel: 'Sfx',
          volume: 1.0,
          loop: true,
          customFromFile: 'assets/audio/1_click.wav',
          customAudioUrl: 'https://contentpacks.aspatoys.hiynet.localhost/Test.Audio/assets/audio/1_click.wav',
          hasOriginal: true,
          originalAudioUrl: 'https://audio.aspatoys.hiynet.localhost/original/1',
        },
      ],
    });
    useAppStore.setState({ currentPage: 'skins' });
    render(<App />);

    expect(screen.getByText('自定义音效包')).toBeInTheDocument();
    expect(screen.getByText('点击音效')).toBeInTheDocument();
    expect(screen.getByText('assets/audio/1_click.wav')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /替换/ }));
    expect(posted).toContainEqual(
      expect.objectContaining({
        type: 'cpPickAudioWav',
        packId: 'Test.Audio',
        configId: 1,
        eventName: 'SE_Click',
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: '静音' }));
    expect(posted).toContainEqual(
      expect.objectContaining({
        type: 'cpMuteAudio',
        packId: 'Test.Audio',
        configId: 1,
      }),
    );
  });

  it('renders ModLoader storage breakdown, scope filter, and scanning animation in SettingsStorageTab', () => {
    useSettingsStore.setState({
      cleanup: null,
      cleanupLoading: true,
      toysStorage: null,
      toysStorageLoading: true,
      migration: null,
      migrationLoading: true,
      migrationBusy: false,
      migrationProgress: null,
      migrationDone: null,
      cleanupSelected: {},
      toysSelected: {},
    });

    useAppStore.setState({ currentPage: 'settings' });
    render(<App />);

    fireEvent.click(screen.getByRole('tab', { name: '存储与清理' }));
    expect(document.querySelector('.storage-scan-progress')).toBeInTheDocument();
    expect(document.querySelector('.storage-pie-scanning')).toBeInTheDocument();
    expect(document.querySelectorAll('.storage-skeleton-row').length).toBeGreaterThan(0);
    expect(document.querySelector('.storage-refresh-icon.is-spinning')).toBeInTheDocument();

    act(() => {
      dispatchHostMessage({
        type: 'gameDataCleanupStatus',
        payload: {
          available: true,
          totalReclaimableBytes: 0,
          cacheRedirectedToGameDir: true,
          items: [],
        },
      });
      dispatchHostMessage({
        type: 'toysStorageStatus',
        payload: {
          available: true,
          dataRoot: 'D:/Docs/AstralParty.Toys',
          localRoot: 'C:/Users/Test/AppData/Local/AstralParty.Toys',
          totalBytes: 2048,
          reclaimableBytes: 0,
          gameRunning: false,
          items: [
            {
              id: 'toys_state_config',
              group: 'documents',
              title: '核心配置与状态档案 (state & Config)',
              path: 'D:/Docs/AstralParty.Toys/state',
              bytes: 2048,
              fileCount: 2,
              exists: true,
              safeToClean: false,
              defaultSelected: false,
              risk: 'protected',
            },
          ],
          modLoader: {
            available: true,
            installed: true,
            gameDirectory: 'D:/Games/AstralParty',
            loaderRoot: 'D:/Games/AstralParty/AstralParty_ModLoader',
            totalBytes: 512000,
            reclaimableBytes: 128000,
            items: [
              {
                id: 'ml_mods',
                group: 'modloader',
                title: '已启用模组与配置 (mods)',
                path: 'D:/Games/AstralParty/AstralParty_ModLoader/mods',
                bytes: 384000,
                fileCount: 12,
                exists: true,
                safeToClean: false,
                defaultSelected: false,
                risk: 'protected',
              },
              {
                id: 'ml_dumps',
                group: 'modloader',
                title: '崩溃转储文件 (dumps)',
                path: 'D:/Games/AstralParty/AstralParty_ModLoader/dumps',
                bytes: 128000,
                fileCount: 2,
                exists: true,
                safeToClean: true,
                defaultSelected: true,
                risk: 'safe',
              },
            ],
          },
        },
      });
      dispatchHostMessage({
        type: 'gameDataMigrationStatus',
        payload: { available: false, error: '未检测到需要迁移的数据' },
      });
    });

    expect(document.querySelector('.storage-pie-scanning')).not.toBeInTheDocument();
    expect(screen.getByText('当前游戏 ModLoader 目录占用（AstralParty_ModLoader）')).toBeInTheDocument();
    expect(screen.getByText('ModLoader 占用')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '打开 ModLoader 目录' }));
    expect(posted).toContainEqual({
      type: 'toysStorageOpenPath',
      path: 'D:/Games/AstralParty/AstralParty_ModLoader',
    });

    fireEvent.click(screen.getByRole('radio', { name: 'ModLoader' }));
    expect(screen.getAllByText('已启用模组与配置 (mods)').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('崩溃转储文件 (dumps)').length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole('button', { name: /清理已选项/ }));
    fireEvent.click(screen.getByRole('button', { name: '立即清理' }));
    expect(posted).toContainEqual({
      type: 'storageCleanupRun',
      gameItemIds: [],
      toysItemIds: ['ml_dumps'],
      toRecycleBin: false,
    });
  });

  it('renders restored Skins overview with Content Patcher & legacy cards, inspects zip, and triggers import', () => {
    useSkinsStore.getState().clearOverviewInspection();
    useSkinsStore.setState({
      tab: 'overview',
      cpLoaded: true,
      cpPacks: [
        {
          folderName: 'NunNan_Cards',
          id: 'NunNan.Cards',
          name: 'NunNan 卡面',
          author: 'NunNan',
          version: '1.4.0',
          description: '92 张卡牌替换',
          enabled: true,
          totalRules: 92,
          textureRules: 92,
          characterAnimRules: 0,
          audioRules: 0,
          otherRules: 0,
          totalBytes: 1024 * 500,
          lastModified: '2026-12-04 19:00',
          configSchema: {},
          selectedOptions: {},
        },
      ],
      cpLegacyCandidates: [],
    });
    useAppStore.setState({ currentPage: 'skins' });
    render(<App />);

    expect(screen.getByText('1 个内容包 · 1 启用')).toBeInTheDocument();
    expect(screen.getAllByText('旧版卡面').length).toBeGreaterThan(0);

    act(() => {
      dispatchHostMessage({
        type: 'skinsOverviewInspected',
        payload: {
          ok: true,
          inspection: {
            filePath: 'C:/tmp/sample-pack.zip',
            fileName: 'sample-pack.zip',
            fileSize: 1024 * 1024,
            fileCount: 5,
            detectedType: 'content_pack',
            typeLabel: 'Content Patcher 内容包',
            subKind: 'Content Patcher 内容包',
            targetTab: 'contentPatcher',
            canImport: true,
            reason: '检测到 manifest.json 与 content.json（包含 5 条资源补丁规则）。',
            name: '示例内容包',
            author: '作者A',
            version: '1.0.0',
            summary: '测试摘要',
            hasResourceJson: false,
            license: '',
            licenseTitle: '',
            licenseSummary: '',
            licenseText: '',
            licenseBadges: [],
            highlights: ['5 条补丁规则'],
            warnings: [],
          },
        },
      });
    });

    expect(screen.getByText('示例内容包')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /导入到「Content Patcher 内容包」/ }));
    expect(posted).toContainEqual({
      type: 'skinsOverviewImport',
      filePath: 'C:/tmp/sample-pack.zip',
      targetType: 'content_pack',
    });
  });

  it('opens ResourcePackageMetaModal for bundle metadata editing and saves resourceModsSaveMeta', () => {
    useSkinsStore.setState({ tab: 'resource' });
    useAppStore.setState({ currentPage: 'skins' });
    render(<App />);

    act(() => {
      useSkinsStore.getState().openExportMetaModal('rml_bundle', 'bundle-1', '编辑 Bundle 包信息', 'edit_bundle');
      dispatchHostMessage({
        type: 'skinsExportDefaults',
        payload: {
          ok: true,
          kind: 'rml_bundle',
          id: 'bundle-1',
          metadata: {
            id: 'res_bundle1',
            type: 'rml_bundle',
            version: '1.0.0',
            name: '示例包',
            summary: '',
            description: '',
            author: '',
            tags: [],
            contentRating: 'general',
            license: '',
            licenseText: '',
            repositoryUrl: '',
            gameVersion: '3.3.0',
            platforms: ['windows'],
            credits: [],
            previews: [],
          },
          licensePresets: [
            {
              id: 'MIT',
              title: 'MIT 协议',
              summary: '宽松开源协议',
              badges: [{ label: '允许商业用途', tone: 'allow' }],
              template: 'MIT FULL TEXT EXAMPLE',
            },
          ],
        },
      });
    });

    fireEvent.change(screen.getByLabelText('选择常用协议模板'), { target: { value: 'MIT' } });
    fireEvent.click(screen.getByRole('button', { name: '保存包信息' }));

    const saveCall = posted.find((m) => m.type === 'resourceModsSaveMeta');
    expect(saveCall).toBeDefined();
    expect((saveCall as { metadata: Record<string, unknown> }).metadata.license).toBe('MIT');
    expect((saveCall as { metadata: Record<string, unknown> }).metadata.licenseText).toBe('MIT FULL TEXT EXAMPLE');
  });

  it('opens ResourcePackageMetaModal for content_pack license editing and saves cpSavePackageMeta', () => {
    useSkinsStore.setState({ tab: 'contentPatcher', cpLoaded: true, cpPacks: [] });
    useAppStore.setState({ currentPage: 'skins' });
    render(<App />);

    act(() => {
      useSkinsStore.getState().openExportMetaModal('content_pack', 'My.Pack', '编辑「My.Pack」', 'edit_content_pack');
      dispatchHostMessage({
        type: 'skinsExportDefaults',
        payload: {
          ok: true,
          kind: 'content_pack',
          id: 'My.Pack',
          metadata: {
            id: 'My.Pack',
            type: 'content_pack',
            version: '1.0.0',
            name: '测试内容包',
            summary: '',
            description: '',
            author: 'Tester',
            tags: [],
            contentRating: 'general',
            license: '',
            licenseText: '',
            repositoryUrl: '',
            gameVersion: '3.3.0',
            platforms: ['windows'],
            credits: [],
            previews: [],
          },
          licensePresets: [
            {
              id: 'CC-BY-NC-4.0',
              title: 'CC BY-NC 4.0',
              summary: '署名-非商业性使用',
              badges: [{ label: '禁止商业用途', tone: 'deny' }],
              template: 'SPDX-License-Identifier: CC-BY-NC-4.0',
            },
          ],
        },
      });
    });

    fireEvent.change(screen.getByLabelText('选择常用协议模板'), { target: { value: 'CC-BY-NC-4.0' } });
    fireEvent.click(screen.getByRole('button', { name: '保存包信息' }));

    const saveCall = posted.find((m) => m.type === 'cpSavePackageMeta') as unknown as
      | { packId: string; metadata: Record<string, unknown> }
      | undefined;
    expect(saveCall).toBeDefined();
    expect(saveCall!.packId).toBe('My.Pack');
    expect(saveCall!.metadata.license).toBe('CC-BY-NC-4.0');
  });

  it('shows step progress bar and detailed timestamped logs when disabling or restoring Bundle packs', () => {
    useSkinsStore.setState({ tab: 'resource', resourceLogs: [], resourceProgress: null, resourceOp: null });
    useAppStore.setState({ currentPage: 'skins' });
    render(<App />);

    act(() => {
      dispatchHostMessage({
        type: 'resourceModsProgress',
        payload: {
          phase: 'disable',
          percent: 45,
          task: '还原官方 catalog JSON',
          detail: 'catalog_1.0.0.json',
          logMessage: '正在写回官方纯净 Catalog 备份…',
          canPause: false,
          canCancel: true,
        },
      });
    });

    expect(screen.getByText(/正在停用 · 还原官方 catalog JSON/)).toBeInTheDocument();
    expect(screen.getByText('45%')).toBeInTheDocument();
    const logBox = screen.getByLabelText('资源模组操作日志') as HTMLTextAreaElement;
    expect(logBox.value).toContain('[45%] 正在写回官方纯净 Catalog 备份…');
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

  it('renders tiled performance charts, all dice histograms, and Fanny skill event choices in replay detail', async () => {
    useReplaysStore.getState().setReport({
      file: { fileName: '1795183491887857', fileSizeText: '1.02 MB' },
      match: { roundCount: 2, frameCount: 120 },
      players: [
        {
          id: 1744079,
          nickname: '企鹅鹅大魔王',
          heroName: '芬妮',
          damage: 42,
          effectiveDamage: 34,
          injured: 10,
          damageTakenSources: { battle: 6, skill: 3, card: 1, landEvent: 0, other: 0 },
          healing: 6,
          transferGold: 15,
          receivedTransferGold: 10,
          kills: 3,
          movePoints: 18,
          usedCards: 9,
          usedSkills: 4,
        },
        {
          id: 2752545,
          nickname: '测试帕露南',
          heroName: '帕露南',
          damage: 25,
          effectiveDamage: 20,
          injured: 14,
          damageTakenSources: { battle: 8, skill: 4, card: 0, landEvent: 2, other: 0 },
          healing: 2,
          transferGold: 5,
          receivedTransferGold: 10,
          kills: 1,
          movePoints: 14,
          usedCards: 7,
          usedSkills: 2,
        },
      ],
      performance: [
        {
          playerId: 1744079,
          points: [
            {
              round: 1,
              damage: 18,
              damageDelta: 18,
              effectiveDamage: 15,
              effectiveDamageDelta: 15,
              transfer: 5,
              transferDelta: 5,
              receivedTransfer: 5,
              receivedTransferDelta: 5,
              cards: 4,
              cardsDelta: 4,
              earnedGold: 10,
              earnedGoldDelta: 10,
              currentGold: 12,
              attack: 12,
              baseAttack: 4,
              relicAttackBonus: 8,
              attackBonusItems: [{ relicId: 50043, name: '星币锤', value: 8 }],
              damageTaken: 4,
              damageTakenDelta: 4,
              damageTakenSources: { battle: 4, skill: 0, card: 0, landEvent: 0, other: 0 },
              damageTakenDeltaSources: { battle: 4, skill: 0, card: 0, landEvent: 0, other: 0 },
              kills: 1,
              killsDelta: 1,
              deaths: 0,
              deathsDelta: 0,
            },
            {
              round: 2,
              damage: 42,
              damageDelta: 24,
              effectiveDamage: 34,
              effectiveDamageDelta: 19,
              transfer: 15,
              transferDelta: 10,
              receivedTransfer: 10,
              receivedTransferDelta: 5,
              cards: 9,
              cardsDelta: 5,
              earnedGold: 22,
              earnedGoldDelta: 12,
              currentGold: 18,
              attack: 18,
              baseAttack: 6,
              relicAttackBonus: 12,
              attackBonusItems: [
                { relicId: 50010, name: '美工刀-初级', value: 6 },
                { relicId: 50011, name: '美工刀-锋利', value: 6 },
              ],
              damageTaken: 10,
              damageTakenDelta: 6,
              damageTakenSources: { battle: 6, skill: 3, card: 1, landEvent: 0, other: 0 },
              damageTakenDeltaSources: { battle: 2, skill: 3, card: 1, landEvent: 0, other: 0 },
              kills: 3,
              killsDelta: 2,
              deaths: 0,
              deathsDelta: 0,
            },
          ],
          dice: [
            { round: 1, kind: 'move', values: [3, 6], controlled: false },
            { round: 1, kind: 'battle_attack', values: [5] },
            { round: 2, kind: 'battle_defense', values: [4] },
            { round: 2, kind: 'event', values: [2] },
          ],
        },
        {
          playerId: 2752545,
          points: [
            {
              round: 1,
              damage: 10,
              damageDelta: 10,
              transfer: 5,
              transferDelta: 5,
              cards: 3,
              cardsDelta: 3,
              earnedGold: 8,
              earnedGoldDelta: 8,
              currentGold: 10,
              kills: 0,
              killsDelta: 0,
              deaths: 1,
              deathsDelta: 1,
            },
          ],
          dice: [{ round: 1, kind: 'move', values: [2], controlled: true }],
        },
      ],
      events: [
        {
          frameIndex: 425,
          round: 2,
          playerName: '企鹅鹅大魔王',
          type: '技能',
          title: '芬妮主动技能 · 触发「天使降临」',
          description: '企鹅鹅大魔王发动芬妮主动技能，从 「天使降临」 / 「取长补短」 中选择了「天使降临」',
          eventSelection: {
            skillName: '芬妮主动技能',
            selectedId: 30008,
            selectedName: '天使降临',
            options: [
              { id: 30008, name: '天使降临', description: '所有角色恢复2点生命值', selected: true },
              {
                id: 30206,
                name: '取长补短',
                description: '生命值最低的角色恢复4点生命值，生命值最高的角色受到4点伤害',
                selected: false,
              },
            ],
          },
        },
      ],
      statistics: {
        commands: [{ name: '1002 · PredictActionS2C', count: 20, percent: 0.5 }],
        actions: [{ name: '5021 · 掷骰', count: 10, percent: 0.5 }],
        relicQualities: [{ name: '稀有', count: 3, percent: 1 }],
      },
    });
    useReplaysStore.getState().setActiveTab('performance');
    useAppStore.setState({ currentPage: 'tools' });

    render(<App />);

    // All 11 metric charts are tiled directly without dropdown selection
    for (const label of [
      '造成伤害',
      '有效伤害',
      '攻击成长',
      '受到伤害',
      '星币转账',
      '收到转账',
      '手牌使用数',
      '累计获得星币',
      '当前持有星币',
      '击破怪物数',
      '倒地次数',
    ]) {
      expect(screen.getByRole('heading', { level: 4, name: label })).toBeInTheDocument();
    }

    // Hovering one trend chart synchronously highlights crosshairs across all 11 charts
    const damageChart = screen.getByRole('img', { name: '造成伤害 · 累计' });
    Object.defineProperty(damageChart, 'getBoundingClientRect', {
      value: () => ({ left: 0, width: 456, top: 0, height: 214, right: 456, bottom: 214 }),
    });
    fireEvent.mouseEnter(damageChart);
    fireEvent.mouseMove(damageChart, { clientX: 44 });
    await waitFor(() => {
      expect(document.querySelectorAll('.performance-crosshair-rail')).toHaveLength(11);
      expect(screen.getByText('当前正在同步对照第 1 回合的所有图表纵坐标数值。')).toBeInTheDocument();
    });
    fireEvent.mouseLeave(damageChart);

    // Damage-taken source filter pills & stacked source breakdown chart
    expect(screen.getByRole('heading', { level: 4, name: '玩家承受伤害来源构成' })).toBeInTheDocument();
    const skillSourceBtn = screen.getByRole('button', { name: '技能' });
    fireEvent.click(skillSourceBtn);
    expect(skillSourceBtn).toHaveAttribute('aria-pressed', 'true');

    // Removed per-player summary card block ("平均每回合")
    expect(screen.queryByText(/平均每回合/)).not.toBeInTheDocument();

    // Tiled dice bar chart sections (All, Move, Battle)
    expect(screen.getByText('全类型掷骰点数分布（按玩家平铺）')).toBeInTheDocument();
    expect(screen.getByText('移动掷骰点数分布（按玩家平铺）')).toBeInTheDocument();
    expect(screen.getByText('战斗掷骰点数分布（按玩家平铺）')).toBeInTheDocument();

    // Switch to timeline tab and verify Fanny's two candidate events & chosen event
    fireEvent.click(screen.getByRole('tab', { name: 'Timeline' }));
    expect(screen.getByText('天使降临')).toBeInTheDocument();
    expect(screen.getByText('取长补短')).toBeInTheDocument();
    expect(screen.getByText('已选择触发')).toBeInTheDocument();
    expect(screen.getByText('未选择')).toBeInTheDocument();
    expect(screen.getByText('所有角色恢复2点生命值')).toBeInTheDocument();

    // Switch to technical tab and verify Recharts stats cards render
    fireEvent.click(screen.getByRole('tab', { name: '专业信息' }));
    expect(screen.getByText('协议命令统计')).toBeInTheDocument();
    expect(screen.getByText('去重玩家动作统计')).toBeInTheDocument();
    expect(screen.getByText('筹码选择品质分布')).toBeInTheDocument();

    act(() => {
      useReplaysStore.getState().closeReport();
    });
  });

  it('assigns player colors in red, green, blue, yellow order from 1st to 4th seat', () => {
    useReplaysStore.getState().setReport({
      match: { mapName: '森秋幻境', roundCount: 1 },
      players: [
        { id: 1, nickname: '一号位', heroName: '芬妮' },
        { id: 2, nickname: '二号位', heroName: '姬梦朝' },
        { id: 3, nickname: '三号位', heroName: '姬梦枫' },
        { id: 4, nickname: '四号位', heroName: '南希露' },
      ],
      performance: [1, 2, 3, 4].map((playerId) => ({
        playerId,
        points: [{ round: 1, attack: 10 + playerId, baseAttack: 10 + playerId }],
        dice: [],
      })),
    });
    useReplaysStore.getState().setActiveTab('performance');
    useAppStore.setState({ currentPage: 'tools' });

    render(<App />);

    const toggles = Array.from(document.querySelectorAll<HTMLElement>('.performance-player-toggle'));
    expect(toggles).toHaveLength(4);
    expect(toggles.map((el) => el.style.getPropertyValue('--player-color'))).toEqual([
      '#ef4444',
      '#4ade80',
      '#38bdf8',
      '#f5b942',
    ]);

    act(() => {
      useReplaysStore.getState().closeReport();
    });
  });

  it('triggers unified homeBgPickMedia from top-right button and confirms replacing video with image', () => {
    useSkinsStore.setState({
      tab: 'homebg',
      homeBgAsked: true,
      homeBgStatus: {
        gameDirectory: 'D:/Game/AstralParty',
        loaderInstalled: true,
        modInstalled: true,
        mode: 'video',
        videoFile: 'bg.mp4',
        videoCodec: 'H.264',
        videoSize: 2097152,
        hideThemeVideo: true,
      },
    });
    useAppStore.setState({ currentPage: 'skins' });
    render(<App />);

    const pickBtn = screen.getByRole('button', { name: /选择图片 \/ 视频/ });
    fireEvent.click(pickBtn);
    expect(posted).toContainEqual({ type: 'homeBgPickMedia' });

    act(() => {
      dispatchHostMessage({
        type: 'homeBgConfirmImageReplace',
        payload: { token: 'tok-1', videoFile: 'bg.mp4', gameRunning: false },
      });
    });
    expect(screen.getByText('换成图片？')).toBeInTheDocument();
  });

  it('renders Content Patcher card editor inside unified tab with preview and crop trigger', () => {
    useSkinsStore.setState({
      tab: 'contentPatcher',
      cpLoaded: true,
      cpSelectedPackId: 'My.Cards',
      cpEditingPackId: 'My.Cards',
      cpSubTab: 'cards',
      cpCardsLoadedForPack: 'My.Cards',
      cpPacks: [
        {
          folderName: 'My.Cards',
          id: 'My.Cards',
          name: '自制卡面',
          author: 'Tester',
          version: '1.0.0',
          description: '',
          enabled: true,
          totalRules: 1,
          textureRules: 1,
          characterAnimRules: 0,
          audioRules: 0,
          otherRules: 0,
          totalBytes: 2048,
          lastModified: '2026-12-04 19:00',
          configSchema: {},
          selectedOptions: {},
        },
      ],
      cpCards: [
        {
          assetKey: 'UT_HandCard_101',
          fileName: 'UT_HandCard_101.png',
          cardId: 101,
          cardName: '示例手牌',
          category: '手牌卡',
          isSfw: false,
          isCustomized: true,
          isVideo: false,
          fullCard: false,
          customFromFile: 'assets/cards/UT_HandCard_101.png',
          previewUrl: 'https://contentpacks.aspatoys.hiynet.localhost/My.Cards/assets/cards/UT_HandCard_101.png?v=1',
          defaultPreviewUrl: '',
        },
      ],
    });
    useAppStore.setState({ currentPage: 'skins' });
    render(<App />);

    const img = screen.getByRole('img', { name: '示例手牌' });
    expect(img).toHaveAttribute(
      'src',
      'https://contentpacks.aspatoys.hiynet.localhost/My.Cards/assets/cards/UT_HandCard_101.png?v=1',
    );
    fireEvent.click(screen.getByRole('button', { name: /替换图片/ }));
    expect(posted).toContainEqual({
      type: 'cpPickCardImage',
      packId: 'My.Cards',
      assetKey: 'UT_HandCard_101',
    });
  });

  it('opens Create Pack modal from Content Patcher list and drills into characters workbench', () => {
    useSkinsStore.setState({
      tab: 'contentPatcher',
      cpLoaded: true,
      cpSelectedPackId: 'Taidao.Skin',
      cpEditingPackId: null,
      cpHeroesLoadedForPack: 'Taidao.Skin',
      cpCharHeroId: 115,
      cpCharSkinId: 100115001,
      cpPacks: [
        {
          folderName: 'Taidao.Skin',
          id: 'Taidao.Skin',
          name: '太刀皮肤',
          author: 'Tester',
          version: '1.0.0',
          description: '',
          enabled: true,
          totalRules: 1,
          textureRules: 0,
          characterAnimRules: 1,
          audioRules: 0,
          otherRules: 0,
          totalBytes: 4096,
          lastModified: '2026-12-04 19:00',
          configSchema: {},
          selectedOptions: {},
        },
      ],
      cpHeroes: [
        {
          heroId: 115,
          heroName: '太刀',
          customTextureCount: 0,
          customAnimCount: 1,
          skins: [
            { skinItemId: 0, skinName: '全部皮肤', characterLabel: '', customAnimCount: 0 },
            { skinItemId: 100115001, skinName: '太刀原皮', characterLabel: 'Chara_115', customAnimCount: 1 },
          ],
        },
      ],
      cpCharacterWorkspace: {
        packId: 'Taidao.Skin',
        heroId: 115,
        heroName: '太刀',
        skinItemId: 100115001,
        skinName: '太刀原皮',
        textureSlots: [],
        animations: [
          {
            actionName: 'Idle',
            target: 'CharacterAnim:115:100115001/Idle',
            isCustomized: false,
            mode: '',
            atlasFile: '',
            atlasData: '',
            atlasPreviewUrl: '',
            atlasDataUrl: '',
            frameUrls: [],
            frameCount: 0,
            atlasWidth: 0,
            atlasHeight: 0,
            fps: 30,
            loop: true,
            pivotX: 0.5,
            pivotY: 0.1,
            pixelsPerUnit: 100,
            scale: 1,
          },
        ],
      },
    });
    useAppStore.setState({ currentPage: 'skins' });
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: /新建内容包/ }));
    const createHeading = screen.getByRole('heading', { name: '新建内容包' });
    expect(createHeading).toBeInTheDocument();
    const createDialog = createHeading.closest('dialog')!;
    fireEvent.click(within(createDialog).getByRole('button', { name: '取消' }));

    fireEvent.click(screen.getByRole('button', { name: '编辑内容' }));
    fireEvent.click(screen.getByRole('button', { name: /导入序列帧/ }));
    expect(posted).toContainEqual(
      expect.objectContaining({
        type: 'cpPackCharacterFrames',
        packId: 'Taidao.Skin',
        heroId: 115,
        skinItemId: 100115001,
        actionName: 'Idle',
      }),
    );

    act(() => {
      useSkinsStore.getState().openCpPack(null);
      dispatchHostMessage({
        type: 'cpMigrateProgress',
        payload: {
          active: true,
          kind: 'character_package',
          sourceId: 'legacy-1',
          name: '旧太刀皮肤',
          current: 3,
          total: 10,
          percent: 30,
          stage: '处理动作 Idle (24 帧)…',
        },
      });
    });

    expect(screen.getByText('正在迁移「旧太刀皮肤」')).toBeInTheDocument();
    expect(screen.getByText('3 / 10 · 30%')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: '迁移 旧太刀皮肤' })).toHaveAttribute('value', '30');

    act(() => {
      dispatchHostMessage({
        type: 'cpMigrateProgress',
        payload: { active: false },
      });
    });
    expect(screen.queryByRole('progressbar', { name: '迁移 旧太刀皮肤' })).not.toBeInTheDocument();
  });

  it('allows replacing static textures in Content Patcher characters panel', () => {
    useSkinsStore.setState({
      tab: 'contentPatcher',
      cpLoaded: true,
      cpSelectedPackId: 'Jill.Skin',
      cpEditingPackId: 'Jill.Skin',
      cpSubTab: 'characters',
      cpHeroesLoadedForPack: 'Jill.Skin',
      cpCharHeroId: 104,
      cpCharSkinId: 100104001,
      cpPacks: [
        {
          folderName: 'Jill.Skin',
          id: 'Jill.Skin',
          name: '吉尔皮肤',
          author: '',
          version: '1.0.0',
          description: '',
          enabled: true,
          totalRules: 1,
          textureRules: 1,
          characterAnimRules: 0,
          audioRules: 0,
          otherRules: 0,
          totalBytes: 1024,
          lastModified: '2026-12-04 19:00',
          configSchema: {},
          selectedOptions: {},
        },
      ],
      cpHeroes: [
        {
          heroId: 104,
          heroName: '吉尔·斯汀雷',
          customTextureCount: 1,
          customAnimCount: 0,
          skins: [{ skinItemId: 100104001, skinName: '初始皮肤-吉尔', characterLabel: 'Chara_104', customAnimCount: 0 }],
        },
      ],
      cpCharacterWorkspace: {
        packId: 'Jill.Skin',
        heroId: 104,
        heroName: '吉尔·斯汀雷',
        skinItemId: 100104001,
        skinName: '初始皮肤-吉尔',
        textureSlots: [
          {
            slot: 'Character',
            label: '完整立绘',
            assetKey: 'UT_Hero_Card_104',
            isCustomized: true,
            customFromFile: 'assets/images/UT_Hero_Card_104.png',
            previewUrl: 'https://contentpacks.aspatoys.hiynet.localhost/Jill.Skin/assets/images/UT_Hero_Card_104.png',
            recommendedWidth: 1024,
            recommendedHeight: 1024,
          },
        ],
        animations: [],
      },
    });
    useAppStore.setState({ currentPage: 'skins' });
    render(<App />);

    fireEvent.click(screen.getByRole('tab', { name: /立绘与贴图/ }));
    expect(screen.getByText('完整立绘')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /选择图片/ }));
    expect(posted).toContainEqual({
      type: 'cpPickCharacterTexture',
      packId: 'Jill.Skin',
      assetKey: 'UT_Hero_Card_104',
      heroId: 104,
      skinItemId: 100104001,
    });
  });

  it('opens CharacterCropModal with ratio, free crop and contain modes for Content Patcher textures', async () => {
    const OriginalImage = globalThis.Image;
    class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      complete = true;
      naturalWidth = 800;
      naturalHeight = 1000;
      private _src = '';
      get src() {
        return this._src;
      }
      set src(val: string) {
        this._src = val;
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', MockImage as unknown as typeof Image);
    try {
      useAppStore.setState({ currentPage: 'skins' });
      useSkinsStore.setState({ tab: 'contentPatcher' });
      render(<App />);

      act(() => {
        dispatchHostMessage({
          type: 'characterCropOpen',
          payload: {
            token: 'cp-crop-1',
            slot: 'Character',
            asset: 'UT_Hero_Card_104',
            fileName: 'portrait.png',
            width: 800,
            height: 1000,
            targetWidth: 400,
            targetHeight: 800,
            verified: true,
            allowFreeCrop: true,
            previewUrl: 'data:image/png;base64,AA==',
          },
        });
      });

      const dialog = screen.getByRole('dialog', { name: '裁剪角色素材' });
      expect(within(dialog).getByText(/portrait\.png · 原图 800 × 1000/)).toBeInTheDocument();

      const modeSelect = within(dialog).getByLabelText('处理方式') as HTMLSelectElement;
      expect(Array.from(modeSelect.options).map((o) => o.value)).toEqual(['crop', 'free', 'contain']);

      fireEvent.change(modeSelect, { target: { value: 'free' } });
      fireEvent.change(within(dialog).getByLabelText('选区宽度（像素）'), { target: { value: '500' } });
      fireEvent.change(within(dialog).getByLabelText('选区高度（像素）'), { target: { value: '700' } });

      await act(async () => {
        await Promise.resolve();
      });

      const saveBtn = within(dialog).getByRole('button', { name: '转换并保存' });
      expect(saveBtn).not.toBeDisabled();
      fireEvent.click(saveBtn);

      expect(posted).toContainEqual(
        expect.objectContaining({
          type: 'characterCropSave',
          token: 'cp-crop-1',
          mode: 'free',
          contain: false,
          width: 500,
          height: 700,
        }),
      );

      act(() => {
        dispatchHostMessage({
          type: 'characterCropSaved',
          payload: { token: 'cp-crop-1', success: true },
        });
      });
      expect(screen.queryByRole('dialog', { name: '裁剪角色素材' })).not.toBeInTheDocument();
    } finally {
      vi.stubGlobal('Image', OriginalImage);
    }
  });

  it('renders frame-level Timeline with round ticks, spans, events, snapshot diff, and raw frames', () => {
    useReplaysStore.getState().setReport({
      file: { fileName: '1796023073217317', fileSizeText: '1.04 MB' },
      match: {
        mapName: '霓虹小镇',
        bossName: '测试首领',
        roundCount: 2,
        frameCount: 100,
      },
      players: [
        {
          id: 101,
          nickname: '玩家甲',
          heroName: '芬妮',
          avatar: 'http://asset/fanny.png',
          finalBossKill: true,
        },
        {
          id: 102,
          nickname: '玩家乙',
          heroName: '米米',
          avatar: 'http://asset/mimi.png',
        },
      ],
      frames: [
        { index: 12, offsetText: '0x00000100', cmdId: 5056, messageName: 'UseEffectCardS2C', payloadLength: 28 },
        { index: 30, offsetText: '0x00000240', cmdId: 1007, messageName: 'BattleS2C', payloadLength: 180 },
      ],
      timeline: {
        frameCount: 100,
        rounds: [
          { round: 1, startFrame: 5, endFrame: 49, turnCount: 2, eventCount: 4, battleCount: 1, killCount: 0, damageTotal: 12 },
          { round: 2, startFrame: 50, endFrame: 99, turnCount: 2, eventCount: 2, battleCount: 0, killCount: 1, damageTotal: 8 },
        ],
        spans: [
          { id: 'span-0', level: 0, lane: 'player', playerId: 101, round: 1, startFrame: 5, endFrame: 45, category: 'turn', title: '玩家甲 行动回合', timerSeconds: 15 },
          { id: 'span-1', level: 1, lane: 'player', playerId: 101, round: 1, startFrame: 20, endFrame: 40, category: 'battle', title: 'PVE 交战 · vs 幽灵', subtitle: '伤害 12（有效 8）', timerSeconds: 15 },
          { id: 'span-2', level: 1, lane: 'player', playerId: 102, round: 2, startFrame: 55, endFrame: 85, category: 'shop', title: '进入 PVE 商店', subtitle: '分红转账 +4' },
        ],
        events: [
          { id: 1, frameIndex: 12, cmdId: 5056, messageName: 'UseEffectCardS2C', round: 1, lane: 'player', playerId: 101, playerName: '玩家甲', category: 'skill', isRoutine: false, title: '发动技能《治疗波动》', detail: '恢复生命', spanId: 'span-0' },
          { id: 2, frameIndex: 30, cmdId: 1007, messageName: 'BattleS2C', round: 1, lane: 'player', playerId: 101, playerName: '玩家甲', category: 'damage', isRoutine: false, title: '对「幽灵」造成 12 伤（有效 8）', detail: '命中目标造成 12 点战斗伤害', damageDealt: 12, effectiveDamageDealt: 8, spanId: 'span-1' },
          { id: 3, frameIndex: 70, cmdId: 1040, messageName: 'UpdateHeroAttrS2C', round: 2, lane: 'player', playerId: 102, playerName: '玩家乙', category: 'transfer', isRoutine: false, title: '收到转账 +4 星币', detail: '购物分红转账 +4 星币', goldDelta: 4, transferAmount: 4, spanId: 'span-2' },
          { id: 4, frameIndex: 35, cmdId: 1115, messageName: 'ReplayDieS2C', round: 1, lane: 'player', playerId: 102, playerName: '玩家乙', category: 'death', isRoutine: false, title: '玩家倒地 · 玩家乙', detail: '玩家乙 被 幽灵 击倒进入休整', spanId: 'span-1' },
        ],
        snapshots: [
          {
            frameIndex: 5,
            round: 1,
            activePlayerId: 101,
            aliveMonsters: 2,
            players: [
              { playerId: 101, hp: 10, maxHp: 12, gold: 10, attack: 8, baseAttack: 4, relicAttackBonus: 4, defense: 2, nodeId: 1, landType: 1, landName: '起点', handCardCount: 4, relicCount: 1, kills: 0, deaths: 0, buffNames: ['激昂'] },
              { playerId: 102, hp: 9, maxHp: 10, gold: 5, attack: 3, baseAttack: 3, relicAttackBonus: 0, defense: 1, nodeId: 2, landType: 2, landName: '星币格', handCardCount: 3, relicCount: 0, kills: 0, deaths: 0, buffNames: [] },
            ],
          },
          {
            frameIndex: 49,
            round: 1,
            activePlayerId: 102,
            aliveMonsters: 1,
            players: [
              { playerId: 101, hp: 10, maxHp: 12, gold: 14, attack: 8, baseAttack: 4, relicAttackBonus: 4, defense: 2, nodeId: 4, landType: 1, landName: '商店格', handCardCount: 3, relicCount: 2, kills: 1, deaths: 0, buffNames: ['激昂'] },
              { playerId: 102, hp: 9, maxHp: 10, gold: 9, attack: 3, baseAttack: 3, relicAttackBonus: 0, defense: 1, nodeId: 2, landType: 2, landName: '星币格', handCardCount: 3, relicCount: 0, kills: 0, deaths: 0, buffNames: [] },
            ],
          },
        ],
      },
    });
    useReplaysStore.getState().setActiveTab('timeline');
    useAppStore.setState({ currentPage: 'tools' });

    render(<App />);

    // Round navigation pills and battle span render
    expect(screen.getByRole('button', { name: /R1/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /R2/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /PVE 交战 · vs 幽灵/ }));

    expect(screen.getByText('对「幽灵」造成 12 伤（有效 8）')).toBeInTheDocument();
    expect(screen.getByText('⏱ 15s')).toBeInTheDocument();

    // Summary tab
    fireEvent.click(screen.getByRole('tab', { name: /片段摘要/ }));
    expect(screen.getByText('片段战果与收支汇总')).toBeInTheDocument();
    expect(screen.getByText('倒地 ×1')).toBeInTheDocument();
    expect(screen.queryByText('击败 ×1')).not.toBeInTheDocument();

    // Snapshot diff tab
    fireEvent.click(screen.getByRole('tab', { name: /快照状态对比/ }));
    expect(screen.getByText('激昂')).toBeInTheDocument();

    // Raw frames tab triggers getFrame bridge call
    fireEvent.click(screen.getByRole('tab', { name: /底层协议帧/ }));
    fireEvent.click(screen.getByText('BattleS2C'));
    expect(posted).toContainEqual({ type: 'getFrame', index: 30 });

    // Collapse & expand bottom inspector
    fireEvent.click(screen.getByRole('button', { name: /收起详情/ }));
    expect(screen.queryByRole('tablist', { name: '详情视图切换' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /展开详情/ }));
    expect(screen.getByRole('tablist', { name: '详情视图切换' })).toBeInTheDocument();

    // Mouse wheel outside top overview must NOT zoom, wheel inside top overview zooms
    expect(screen.getByText(/#0 ~ #99/)).toBeInTheDocument();
    const tracksPlot = document.querySelector('.tl-tracks-plot')!;
    fireEvent.wheel(tracksPlot, { deltaY: -120 });
    expect(screen.getByText(/#0 ~ #99/)).toBeInTheDocument();

    const overviewTrack = screen.getByRole('region', { name: '全局帧时间轴总览' });
    fireEvent.wheel(overviewTrack, { deltaY: -120, clientX: 50 });
    expect(screen.queryByText(/#0 ~ #99 \(100 \/ 100/)).not.toBeInTheDocument();

    // Keyboard shortcuts: 0 resets zoom, B toggles inspector, M toggles pan/select mode, ? opens shortcut sheet
    fireEvent.keyDown(window, { key: '0' });
    expect(screen.getByText(/#0 ~ #99 \(100 \/ 100/)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'b' });
    expect(screen.queryByRole('tablist', { name: '详情视图切换' })).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'b' });
    expect(screen.getByRole('tablist', { name: '详情视图切换' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'm' });
    expect(document.querySelector('.tl-tracks-plot.mode-select')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'm' });
    expect(document.querySelector('.tl-tracks-plot.mode-pan')).toBeTruthy();

    fireEvent.keyDown(window, { key: '?' });
    expect(screen.getByRole('dialog', { name: 'Timeline 操作快捷键' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Timeline 操作快捷键' })).not.toBeInTheDocument();

    // Boss must NOT appear as an independent player-like swimlane
    expect(screen.queryByRole('button', { name: /测试首领/ })).not.toBeInTheDocument();

    // Shift + Wheel moves left cleanly on negative delta, right on positive delta
    fireEvent.wheel(overviewTrack, { deltaY: -200, clientX: 50 });
    fireEvent.wheel(tracksPlot, { deltaY: 120, shiftKey: true });
    const afterRightText = document.querySelector('.tl-viewport-readout')?.textContent ?? '';
    const rightMatch = afterRightText.match(/#(\d+)/);
    const rightStart = Number(rightMatch?.[1] ?? 0);
    fireEvent.wheel(tracksPlot, { deltaY: -120, shiftKey: true });
    const afterLeftText = document.querySelector('.tl-viewport-readout')?.textContent ?? '';
    const leftMatch = afterLeftText.match(/#(\d+)/);
    const leftStart = Number(leftMatch?.[1] ?? 999);
    expect(leftStart).toBeLessThanOrEqual(rightStart);

    act(() => {
      useReplaysStore.getState().closeReport();
    });
  });

  it('isolates per-player relic candidate icons when multiple players share the same frameIndex', () => {
    useReplaysStore.getState().setReport({
      file: { fileName: 'multi-relic-512', fileSizeText: '10 KB' },
      match: { roundCount: 2, frameCount: 600 },
      players: [
        { id: 1, nickname: '界徐盛', heroName: '界徐盛' },
        { id: 2, nickname: '天川真梦', heroName: '米米' },
      ],
      relics: [
        {
          frameIndex: 512,
          round: 2,
          playerId: 1,
          playerName: '界徐盛',
          options: [{ relicId: 50001, name: '电流剑', quality: '普通' }],
        },
        {
          frameIndex: 512,
          round: 2,
          playerId: 2,
          playerName: '天川真梦',
          options: [{ relicId: 50002, name: '跃迁引擎', quality: '稀有' }],
        },
      ],
      timeline: {
        frameCount: 600,
        rounds: [
          { round: 1, startFrame: 0, endFrame: 300, turnCount: 2, eventCount: 0, battleCount: 0, killCount: 0, damageTotal: 0 },
          { round: 2, startFrame: 301, endFrame: 599, turnCount: 2, eventCount: 2, battleCount: 0, killCount: 0, damageTotal: 0 },
        ],
        events: [
          { id: 10, frameIndex: 512, cmdId: 1002, messageName: 'PredictActionS2C', round: 2, lane: 'player', playerId: 1, playerName: '界徐盛', category: 'relic', title: '任务筹码三选一', detail: '界徐盛候选：电流剑' },
          { id: 11, frameIndex: 512, cmdId: 1002, messageName: 'PredictActionS2C', round: 2, lane: 'player', playerId: 2, playerName: '天川真梦', category: 'relic', title: '任务筹码三选一', detail: '天川真梦候选：跃迁引擎' },
        ],
      },
    });
    useReplaysStore.getState().setActiveTab('timeline');
    useAppStore.setState({ currentPage: 'tools' });
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: /R2/ }));
    expect(screen.getAllByText('电流剑')).toHaveLength(1);
    expect(screen.getAllByText('跃迁引擎')).toHaveLength(1);

    act(() => {
      useReplaysStore.getState().closeReport();
    });
  });

  it('automatically updates workshop list and detail installed status on workshopResult and modStatus', () => {
    useWorkshopStore.setState({
      consent: 'granted',
      loaded: true,
      loading: false,
      catalog: 'mods',
      viewMode: 'list',
      items: [
        { id: 'SampleMod', name: 'Sample Mod', latestVersion: '1.2.0', downloads: 10, installedVersion: '' },
      ],
      detailKind: 'mod',
      detailId: 'SampleMod',
      detail: { id: 'SampleMod', name: 'Sample Mod', latestVersion: '1.2.0', installedVersion: '' },
      total: 1,
    });
    useAppStore.setState({ currentPage: 'workshop' });
    render(<App />);

    expect(screen.getByRole('button', { name: '安装 v1.2.0' })).toBeEnabled();

    act(() => {
      dispatchHostMessage({
        type: 'workshopResult',
        payload: {
          success: true,
          id: 'SampleMod',
          version: '1.2.0',
          name: 'Sample Mod',
          message: 'Sample Mod v1.2.0 已安装',
        },
      });
    });

    expect(screen.queryByRole('button', { name: '安装 v1.2.0' })).not.toBeInTheDocument();
    const installedBtn = screen.getByRole('button', { name: '已安装 v1.2.0' });
    expect(installedBtn).toBeDisabled();
    expect(useWorkshopStore.getState().detail?.installedVersion).toBe('1.2.0');

    // Also syncs when modStatus reports removal or update on local Windows target
    act(() => {
      dispatchHostMessage({
        type: 'modStatus',
        payload: {
          status: {
            gameDirectory: 'D:/Game',
            mods: [],
          },
        },
      });
    });
    expect(screen.getByRole('button', { name: '安装 v1.2.0' })).toBeEnabled();
    expect(useWorkshopStore.getState().detail?.installedVersion).toBe('');
  });

  it('invalidates skinChanceAsked when SkinChanceMod finishes installing off-tab', () => {
    useSkinsStore.setState({
      tab: 'cards',
      skinChanceAsked: true,
      skinChanceState: { gameDirectory: 'D:/Game', loaderInstalled: true, modInstalled: false },
    });
    render(<App />);

    act(() => {
      dispatchHostMessage({
        type: 'workshopResult',
        payload: {
          success: true,
          id: 'SkinChanceMod',
          version: '1.0.0',
          name: 'SkinChanceMod',
          message: 'SkinChanceMod v1.0.0 已安装',
        },
      });
    });

    expect(useSkinsStore.getState().skinChanceAsked).toBe(false);
  });

  it('renders Workshop install progress HUD inside Sonner corner-hud with semantic progressbar', async () => {
    useWorkshopStore.setState({
      consent: 'granted',
      loaded: true,
      loading: false,
      catalog: 'mods',
      items: [{ id: 'SampleMod', name: 'Sample Mod', latestVersion: '1.2.0', downloads: 10 }],
      total: 1,
      installStatus: '',
      installingId: '',
    });
    useAppStore.setState({ currentPage: 'workshop' });
    render(<App />);

    act(() => {
      useWorkshopStore.getState().startInstall('SampleMod', '1.2.0', 'mod', 'Sample Mod');
      useWorkshopStore.getState().setProgress({
        id: 'SampleMod',
        phase: 'download',
        percent: 42,
        receivedBytes: 420 * 1024,
        totalBytes: 1000 * 1024,
        bytesPerSecond: 1536 * 1024,
        resumable: true,
      });
    });

    const bar = await screen.findByRole('progressbar', { name: '正在安装 Sample Mod' });
    expect(bar).toHaveAttribute('value', '42');
    expect(bar).toHaveAttribute('max', '100');
    const card = bar.closest('.wit-card') as HTMLElement;
    expect(within(card).getByText('42%')).toBeInTheDocument();
    expect(within(card).getByText(/1\.5 MB\/s/)).toBeInTheDocument();

    fireEvent.click(within(card).getByRole('button', { name: '取消' }));
    expect(posted.some((m) => m.type === 'workshopCancelDownload')).toBe(true);

    act(() => {
      dispatchHostMessage({
        type: 'workshopResult',
        payload: {
          success: true,
          id: 'SampleMod',
          version: '1.2.0',
          name: 'Sample Mod',
          message: 'Sample Mod v1.2.0 已安装',
        },
      });
    });

    expect(await screen.findByText('100%')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: '正在安装 Sample Mod' })).toHaveAttribute(
      'value',
      '100',
    );
  });

  it('shows unmanaged extra mods notice in ModProfilesCard when extraCount > 0', () => {
    useAppStore.setState({
      currentPage: 'mods',
      modProfiles: {
        profiles: [
          {
            id: 'Default',
            name: 'Default',
            active: true,
            dirty: false,
            missingCount: 0,
            extraCount: 2,
            modCount: 3,
            enabledCount: 3,
          },
        ],
      },
    });
    render(<App />);

    expect(screen.getByText('+2 个未纳入方案')).toBeInTheDocument();
    expect(
      screen.getByText(
        '有 2 个新安装的模组未纳入此方案（套用不会改动它们），点「更新当前方案」可一并保存。',
      ),
    ).toBeInTheDocument();
  });

  it('captures, toggles, and saves speedhack hotkeys and step settings', () => {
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

  it('opens the skill cut-in generator tab inside SkinsPage and shows the studio controls', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('effects.zip')) {
        return new Response(new Uint8Array(5910101), { status: 200 });
      }
      return new Response(new Uint8Array([0x52, 0x49, 0x46, 0x46]), { status: 200 });
    });
    const drawnSources: unknown[] = [];
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return {
        canvas: this,
        save: vi.fn(),
        restore: vi.fn(),
        resetTransform: vi.fn(),
        clearRect: vi.fn(),
        fillRect: vi.fn(),
        scale: vi.fn(),
        translate: vi.fn(),
        rotate: vi.fn(),
        strokeRect: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
        setLineDash: vi.fn(),
        drawImage: vi.fn((src: unknown) => {
          drawnSources.push(src);
        }),
        globalCompositeOperation: 'source-over',
        globalAlpha: 1,
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        imageSmoothingQuality: 'high',
      } as unknown as CanvasRenderingContext2D;
    });
    const defaultBitmap = { width: 1000, height: 1400, close: vi.fn(), tag: 'default' };
    const customBitmap = { width: 800, height: 1200, close: vi.fn(), tag: 'custom' };
    let bitmapCalls = 0;
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async (blob: Blob) => {
        if (blob instanceof File) return customBitmap;
        bitmapCalls += 1;
        return bitmapCalls === 1 ? defaultBitmap : { width: 100, height: 100, close: vi.fn() };
      }),
    );

    try {
      useSkinsStore.setState({ tab: 'overview' });
      useAppStore.setState({ currentPage: 'skins' });
      render(<App />);

      const cutinTab = screen.getByRole('tab', { name: /技能切入生成/ });
      fireEvent.click(cutinTab);

      expect(screen.getByText('技能切入动画生成器')).toBeInTheDocument();
      expect(screen.getByText('1504 × 1080 · 30 fps · 40 帧')).toBeInTheDocument();
      expect(await screen.findByText(/默认测试立绘 · 1000 × 1400/)).toBeInTheDocument();

      drawnSources.length = 0;
      const pngBytes = new Uint8Array([
        137, 80, 78, 71, 13, 10, 26, 10,
        0, 0, 0, 13, 73, 72, 68, 82,
        0, 0, 3, 32, 0, 0, 4, 176,
        8, 6, 0, 0, 0,
      ]);
      const pngFile = new File([pngBytes], 'custom-hero.png', { type: 'image/png' });
      const fileInput = document.querySelector('.cutin-dropzone input[type="file"]') as HTMLInputElement;
      Object.defineProperty(fileInput, 'files', { value: [pngFile], configurable: true });
      fireEvent.change(fileInput);

      expect(await screen.findByText(/custom-hero\.png · 800 × 1200/)).toBeInTheDocument();
      expect(drawnSources).toContain(customBitmap);

      act(() => {
        dispatchHostMessage({
          type: 'cutinSaveResult',
          payload: { saved: true, path: 'C:/Exports/test-技能动画.webm' },
        });
      });
      expect(screen.getByText('已保存到：C:/Exports/test-技能动画.webm')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /在资源管理器中显示/ })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /访问原网页/ }));
      expect(posted).toContainEqual({
        type: 'openBrowser',
        url: 'https://asatorina.top/archives/skill-cut-in-generator',
      });

      fireEvent.click(screen.getByRole('button', { name: /打开 GitHub/ }));
      expect(posted).toContainEqual({
        type: 'openBrowser',
        url: 'https://github.com/Aperfish',
      });
    } finally {
      getContextSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('opens Mods Export Logs modal with default Today scope and posts modLogExport', () => {
    useAppStore.setState({
      currentPage: 'mods',
      modStatus: {
        status: {
          gameDirectory: 'C:/Games/AstralParty',
          installed: true,
          loaderPresent: true,
          loaderManaged: true,
          installedVersion: '4.1.19',
          mods: [],
        },
        builtInMods: [],
      },
    });
    render(<App />);

    const exportBtn = screen.getByRole('button', { name: /导出日志/ });
    expect(exportBtn).toHaveClass('v2-btn', 'primary');
    fireEvent.click(exportBtn);
    expect(posted).toContainEqual({ type: 'modLogExportPreview' });

    act(() => {
      dispatchHostMessage({
        type: 'modLogExportPreview',
        payload: {
          todaySessions: 2,
          todayLoaderFiles: 5,
          totalSessions: 6,
          totalLoaderFiles: 13,
          recentFileCounts: { '1': 3, '3': 7, '5': 11, '10': 13 },
          totalCrashDumpCount: 4,
          totalCrashDumpBytes: 2621440,
          latest3CrashDumpCount: 3,
          latest3CrashDumpBytes: 1966080,
          todayCrashDumpCount: 1,
          todayCrashDumpBytes: 655360,
          recentCrashDumpCounts: { '1': 1, '3': 2, '5': 4, '10': 4 },
          recentCrashDumpBytes: { '1': 655360, '3': 1310720, '5': 2621440, '10': 2621440 },
          unityLogDirectory: 'C:\\Users\\Test\\AppData\\LocalLow\\feimo\\吉星派对',
          unityProductName: '吉星派对',
          hasPlayerLog: true,
          hasPlayerPrevLog: true,
          unityLogFiles: ['Player.log', 'Player-prev.log'],
          desktopDirectory: 'C:\\Users\\Test\\Desktop',
          defaultFileName: 'AstralParty-Logs-20261206-185000.zip',
          toysLogFileCount: 2,
        },
      });
    });

    const heading = screen.getByRole('heading', { name: '导出日志' });
    const dialog = heading.closest('dialog')!;
    expect(within(dialog).getByText(/2 次启动 · 5 个文件/)).toBeInTheDocument();
    expect(within(dialog).getByText(/LocalLow\\feimo\\吉星派对/)).toBeInTheDocument();
    expect(within(dialog).getByText(/1 个 · 640\.0 KB/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('radio', { name: '最近 3 个' }));
    expect(within(dialog).getByText(/3 个 · 1\.88 MB/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: /导出 ZIP/ }));
    expect(posted).toContainEqual({
      type: 'modLogExport',
      scope: 'today',
      recentCount: 3,
      includePlayerLog: true,
      includeCrashDumps: true,
      crashDumpScope: 'latest3',
      includeToysLogs: false,
      destination: 'desktop',
    });
  });

  it('renders per-frame editing controls and thumbnails in Content Patcher character animations', async () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      strokeStyle: '',
      lineWidth: 1,
    } as unknown as CanvasRenderingContext2D);

    class FakeImage {
      width = 64;
      height = 64;
      naturalWidth = 64;
      naturalHeight = 64;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', FakeImage);

    try {
      useSkinsStore.setState({
        tab: 'contentPatcher',
        cpLoaded: true,
        cpSelectedPackId: 'PerFrame.Pack',
        cpEditingPackId: 'PerFrame.Pack',
        cpSubTab: 'characters',
        cpHeroesLoadedForPack: 'PerFrame.Pack',
        cpCharHeroId: 101,
        cpCharSkinId: 0,
        cpSettings: {
          modInstalled: true,
          modEnabledInLoader: true,
          enabled: true,
          fixCharacterFlicker: true,
          enableUsmCardVideos: true,
          debugLogging: false,
          disabledPacks: [],
          packOptions: {},
        },
        cpPacks: [
          {
            folderName: 'PerFrame.Pack',
            id: 'PerFrame.Pack',
            name: '单帧测试包',
            author: 'Tester',
            version: '1.0.0',
            description: '',
            enabled: true,
            totalRules: 1,
            textureRules: 0,
            characterAnimRules: 1,
            audioRules: 0,
            otherRules: 0,
            totalBytes: 2048,
            lastModified: '2026-12-06 18:50',
            configSchema: {},
            selectedOptions: {},
          },
        ],
        cpHeroes: [
          {
            heroId: 101,
            heroName: '帕露南',
            customTextureCount: 0,
            customAnimCount: 1,
            skins: [{ skinItemId: 0, skinName: '全部皮肤', characterLabel: '', customAnimCount: 1 }],
          },
        ],
        cpCharacterWorkspace: {
          packId: 'PerFrame.Pack',
          heroId: 101,
          heroName: '帕露南',
          skinItemId: 0,
          skinName: '全部皮肤',
          textureSlots: [],
          animations: [
            {
              actionName: 'Idle',
              target: 'CharacterAnim:101/Idle',
              isCustomized: true,
              mode: 'frames',
              atlasFile: '',
              atlasData: '',
              atlasPreviewUrl: '',
              atlasDataUrl: '',
              frameUrls: [
                'https://contentpacks.aspatoys.hiynet.localhost/PerFrame.Pack/f0.png',
                'https://contentpacks.aspatoys.hiynet.localhost/PerFrame.Pack/f1.png',
              ],
              frameCount: 2,
              atlasWidth: 0,
              atlasHeight: 0,
              fps: 30,
              loop: true,
              pivotX: 0.5,
              pivotY: 0.1,
              pixelsPerUnit: 100,
              scale: 1,
            },
          ],
        },
      });
      useAppStore.setState({ currentPage: 'skins' });
      render(<App />);

      const replaceBtn = await screen.findByRole('button', { name: /替换当前帧/ });
      expect(screen.getByRole('button', { name: /#2/ })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /#2/ }));
      fireEvent.click(replaceBtn);
      expect(posted).toContainEqual(
        expect.objectContaining({
          type: 'cpReplaceCharacterAnimFrame',
          packId: 'PerFrame.Pack',
          heroId: 101,
          skinItemId: 0,
          actionName: 'Idle',
          frameIndex: 1,
        }),
      );
    } finally {
      getContextSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('renders mobile Content Patcher packs, legacy migration, and workshop mobile support gating', async () => {
    useDevicesStore.setState({
      initialized: true,
      selectedId: 'android:demo-1',
      tab: 'skins',
      targets: [
        {
          id: 'android:demo-1',
          kind: 'android',
          serial: 'demo-1',
          label: 'Pixel Demo',
          model: 'Pixel',
          osVersion: '14',
          state: 'online',
          paired: true,
          appId: 'com.feimo.astralparty',
          online: true,
          installed: true,
        },
      ],
      contentPacksByTarget: {
        'android:demo-1': {
          targetId: 'android:demo-1',
          packsRoot: '/sdcard/Android/data/com.feimo.astralparty/files/CesiumLoader/content-packs',
          settings: {
            modInstalled: true,
            modEnabledInLoader: true,
            enabled: true,
            fixCharacterFlicker: true,
            enableUsmCardVideos: true,
            debugLogging: false,
            disabledPacks: [],
            packOptions: {},
            activeLegacyMods: ['CardSkinMod'],
          },
          packs: [
            {
              folderName: 'Demo.Pack',
              id: 'Demo.Pack',
              name: '手机测试内容包',
              author: 'Tester',
              version: '1.0.0',
              description: '移动端内容包测试',
              license: 'MIT',
              enabled: true,
              totalRules: 3,
              textureRules: 2,
              videoRules: 0,
              characterAnimRules: 0,
              audioRules: 1,
              otherRules: 0,
              configSchema: {},
              selectedOptions: {},
            },
          ],
          legacyCandidates: [
            {
              kind: 'card_skin',
              id: 'OldPhoneCards',
              name: '旧手机卡面',
              detail: '12 张卡面图片',
            },
          ],
          issues: [],
        },
      },
    });
    useAppStore.setState({ currentPage: 'devices' });
    render(<App />);

    expect(await screen.findByText('手机测试内容包')).toBeInTheDocument();
    expect(screen.getByText('旧手机卡面')).toBeInTheDocument();

    const packToggle = screen.getByRole('checkbox', { name: '启用 手机测试内容包' });
    expect(packToggle).toBeChecked();
    fireEvent.click(packToggle);
    expect(posted).toContainEqual(
      expect.objectContaining({
        type: 'deviceCpSetPackEnabled',
        targetId: 'android:demo-1',
        packId: 'Demo.Pack',
        enabled: false,
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /一键停用旧模组并启用 ContentPatcher/ }));
    expect(posted).toContainEqual(
      expect.objectContaining({ type: 'deviceCpTransitionLegacyMods', targetId: 'android:demo-1' }),
    );

    fireEvent.click(screen.getByRole('button', { name: '迁移为内容包' }));
    expect(posted).toContainEqual(
      expect.objectContaining({
        type: 'deviceCpMigrateLegacy',
        targetId: 'android:demo-1',
        kind: 'card_skin',
        sourceId: 'OldPhoneCards',
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /导入内容包 \/ 旧皮肤/ }));
    expect(posted).toContainEqual(
      expect.objectContaining({ type: 'deviceCpImportZip', targetId: 'android:demo-1' }),
    );
  });

  it('allows content_pack and disables unsupported resource types in Workshop when target is mobile', async () => {
    useAppStore.setState({
      currentPage: 'workshop',
      targetChanged: {
        kind: 'mobile',
        targetId: 'android:demo-1',
        deviceLabel: 'Pixel Demo',
        deviceKind: 'android',
        serial: 'demo-1',
        appId: 'com.feimo.astralparty',
        online: true,
        unsupported: [],
      },
    });
    useWorkshopStore.setState({
      catalog: 'resources',
      consent: 'granted',
      loaded: true,
      loading: false,
      viewMode: 'list',
      items: [
        {
          id: 'cp-res-1',
          name: '内容包资源',
          type: 'content_pack',
          typeName: '内容包',
          latestVersion: '1.0.0',
          isMobileSupported: true,
        },
        {
          id: 'rml-res-1',
          name: 'Bundle 资源',
          type: 'rml_bundle',
          typeName: 'Bundle 包',
          latestVersion: '1.0.0',
          isMobileSupported: false,
        },
      ],
    });
    render(<App />);

    const cpRow = (await screen.findByText('内容包资源')).closest('article')!;
    const cpInstallBtn = within(cpRow).getByRole('button', { name: /1\.0\.0/ });
    expect(cpInstallBtn).not.toBeDisabled();

    const rmlRow = screen.getByText('Bundle 资源').closest('article')!;
    const rmlBtn = within(rmlRow).getByRole('button', { name: '暂不支持移动设备' });
    expect(rmlBtn).toBeDisabled();
  });

  it('organizes SkinChance tab by hero then skin tabs and uses a toggle switch for mod enabled state', async () => {
    useSkinsStore.setState({
      tab: 'skinchance',
      skinChanceAsked: true,
      skinChanceDetail: null,
      skinChanceHero: 'all',
      skinChanceQuery: '',
      skinChanceOnly: false,
      skinChanceState: {
        gameDirectory: 'D:/Game',
        loaderInstalled: true,
        modInstalled: true,
        modEnabled: true,
        installedVersion: '1.2.0',
        compatible: true,
        skinCount: 3,
        configuredCount: 1,
        root: { hideFightVideo: true, reloadSeconds: 2, editKey: 'F12' },
        skins: [
          {
            folder: '10101_原皮',
            itemId: 10101,
            name: '恋 原皮',
            heroId: 101,
            heroName: '恋',
            configured: 1,
            stages: [
              { index: 0, hpPercent: 100, isOriginal: true },
              { index: 1, hpPercent: 60, isOriginal: false, hasImage: true, fileName: 'dmg.png', width: 512, height: 512 },
            ],
          },
          {
            folder: '10102_泳装',
            itemId: 10102,
            name: '恋 泳装',
            heroId: 101,
            heroName: '恋',
            configured: 0,
            stages: [{ index: 0, hpPercent: 100, isOriginal: true }],
          },
          {
            folder: '10201_原皮',
            itemId: 10201,
            name: '米米 原皮',
            heroId: 102,
            heroName: '米米',
            configured: 0,
            stages: [{ index: 0, hpPercent: 100, isOriginal: true }],
          },
        ],
      },
    });
    useAppStore.setState({ currentPage: 'skins' });
    render(<App />);

    // 左侧按人物分类列出「恋」与「米米」
    const heroList = await screen.findByRole('listbox', { name: '人物分类' });
    expect(within(heroList).getByRole('option', { name: /恋/ })).toBeInTheDocument();
    expect(within(heroList).getByRole('option', { name: /米米/ })).toBeInTheDocument();

    // 右侧按当前人物的皮肤分类展示选项卡
    const skinTabs = screen.getByRole('tablist', { name: '人物皮肤分类' });
    expect(within(skinTabs).getByRole('tab', { name: /恋 原皮/ })).toHaveAttribute('aria-selected', 'true');
    expect(within(skinTabs).getByRole('tab', { name: /恋 泳装/ })).toBeInTheDocument();

    // 切换同一人物的另一套皮肤直接请求详情
    fireEvent.click(within(skinTabs).getByRole('tab', { name: /恋 泳装/ }));
    expect(posted).toContainEqual(
      expect.objectContaining({ type: 'skinChanceDetail', folder: '10102_泳装' }),
    );

    // 切换到另一位人物后，皮肤分类切换为该人物的皮肤
    fireEvent.click(within(heroList).getByRole('option', { name: /米米/ }));
    expect(within(screen.getByRole('tablist', { name: '人物皮肤分类' })).getByRole('tab', { name: /米米 原皮/ })).toBeInTheDocument();

    // 模组启停使用开关
    const modSwitch = screen.getByRole('checkbox', { name: '启用战损立绘' });
    expect(modSwitch).toBeChecked();
    fireEvent.click(modSwitch);
    expect(posted).toContainEqual(
      expect.objectContaining({ type: 'skinChanceToggle', enabled: false }),
    );
  });
});
