import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '@/App';
import { dispatchHostMessage } from '@/bridge/host';
import { useWorkshopStore } from '@/features/workshop/workshopStore';
import stickerStyles from '@/features/workshop/StickerBar.module.css';
import workshopStyles from '@/features/workshop/Workshop.module.css';
import { useAppStore } from '@/stores/appStore';
import { useWebViewTestHarness, waitForLazyReady } from './testHostHarness';

describe('WorkshopPage, detail, author, stickers, media cache and install HUD', () => {
  const posted = useWebViewTestHarness();

  beforeEach(() => {
    useWorkshopStore.setState({
      query: '',
      tag: '',
      statusFilter: 'all',
      resourceType: '',
      rating: '',
      listRequestId: 0,
      consentModalOpen: false,
      listError: '',
      detailError: '',
    });
  });

  it('switches Workshop consent and renders workshop catalog items', async () => {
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
    await waitForLazyReady();
    expect(screen.getByText('Community Helper')).toBeInTheDocument();
  });

  it('renders WorkshopPage list and grid skeletons while loading', async () => {
    useWorkshopStore.setState({
      consent: 'granted',
      loaded: false,
      loading: true,
      viewMode: 'grid',
      items: [],
    });
    useAppStore.setState({ currentPage: 'workshop' });
    render(<App />);
    await waitForLazyReady();
    expect(document.querySelectorAll('.v2-skel-card').length).toBeGreaterThan(0);

    act(() => {
      useWorkshopStore.getState().setViewMode('list');
    });
    expect(document.querySelectorAll(`.${workshopStyles.workshopList} .${workshopStyles.workshopRow} .v2-skel`).length).toBeGreaterThan(0);
  });

  it('renders Workshop resource type displayName and C# sticker reactions', async () => {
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
    await waitForLazyReady();
    expect(screen.getByRole('button', { name: '卡面方案' })).toBeInTheDocument();

    act(() => {
      useWorkshopStore.getState().setCatalog('mods');
      useWorkshopStore.setState({
        items: [{ id: 'mod-1', name: 'Sample Mod', latestVersion: '1.0.0', downloads: 10 }],
        total: 1,
      });
    });
    expect(document.querySelector(`.${stickerStyles.forgeStickerPill}.${stickerStyles.isMine}`)).toBeInTheDocument();
  });

  it('renders WorkshopDetailPage licenseText via MarkdownView', async () => {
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
    await waitForLazyReady();
    expect(screen.getByRole('heading', { name: 'MIT License' })).toBeInTheDocument();
    expect(screen.getByText('Permission is hereby granted.')).toBeInTheDocument();
  });

  it('closes workshop consent modal when host replies with granted=true, opens legal links, and supports review mode', async () => {
    useAppStore.setState({ currentPage: 'workshop' });
    useWorkshopStore.setState({
      consent: 'unknown',
      consentModalOpen: false,
      loading: true,
      loaded: false,
    });
    render(<App />);
    await waitForLazyReady();

    act(() => {
      dispatchHostMessage({ type: 'workshopConsentRequired', payload: { version: 3 } });
    });
    expect(useWorkshopStore.getState().consentModalOpen).toBe(true);
    expect(useWorkshopStore.getState().loading).toBe(false);

    const dialog = screen.getByRole('dialog', { name: '市场服务协议与免责声明' });
    const termsLink = within(dialog).getByRole('link', { name: '《用户协议》' });
    const privacyLink = within(dialog).getByRole('link', { name: '《隐私协议》' });
    expect(termsLink).toHaveAttribute('href', 'https://forge.hiynet.com/terms');
    expect(privacyLink).toHaveAttribute('href', 'https://forge.hiynet.com/privacy');

    fireEvent.click(termsLink);
    fireEvent.click(privacyLink);
    expect(posted).toContainEqual({ type: 'openBrowser', url: 'https://forge.hiynet.com/terms' });
    expect(posted).toContainEqual({ type: 'openBrowser', url: 'https://forge.hiynet.com/privacy' });

    const agreeBtn = within(dialog).getByRole('button', { name: '我已阅读并同意以上协议' });
    fireEvent.click(agreeBtn);
    expect(posted.some((m) => m.type === 'workshopConsent' && m.accept === true)).toBe(true);
    expect(within(dialog).getByRole('button', { name: '正在启用…' })).toBeDisabled();

    act(() => {
      dispatchHostMessage({ type: 'workshopConsent', payload: { granted: true, version: 3 } });
    });
    expect(useWorkshopStore.getState().consent).toBe('granted');
    expect(useWorkshopStore.getState().consentModalOpen).toBe(false);
    expect(posted.some((m) => m.type === 'workshopList')).toBe(true);

    // Opening the disclaimer after consent enters review mode ("我知道了")
    fireEvent.click(screen.getByRole('button', { name: '服务协议与免责声明' }));
    expect(screen.getByRole('button', { name: '我知道了' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '我知道了' }));
    expect(useWorkshopStore.getState().consentModalOpen).toBe(false);

    act(() => {
      dispatchHostMessage({ type: 'workshopConsentRequired', payload: { version: 4 } });
    });
    expect(screen.getByRole('button', { name: '我已阅读并同意以上协议' })).toBeEnabled();
  });

  it('renders Scheme B sidebar filters and header Forge legal links on WorkshopPage', async () => {
    useWorkshopStore.setState({
      consent: 'granted',
      loaded: true,
      loading: false,
      catalog: 'mods',
      baseUrl: 'https://forge.hiynet.com',
      tags: ['工具', '筹码'],
      items: [
        {
          id: 'mod-a',
          name: 'Installed Utility',
          latestVersion: '1.0.0',
          installedVersion: '1.0.0',
          downloads: 10,
          tags: ['工具'],
        },
        {
          id: 'mod-b',
          name: 'Uninstalled Helper',
          latestVersion: '2.0.0',
          downloads: 20,
          tags: ['筹码'],
        },
      ],
      total: 2,
    });
    useAppStore.setState({ currentPage: 'workshop' });
    render(<App />);
    await waitForLazyReady();

    // Header legal links open in browser
    fireEvent.click(screen.getByRole('link', { name: '用户协议' }));
    fireEvent.click(screen.getByRole('link', { name: '隐私协议' }));
    expect(posted).toContainEqual({ type: 'openBrowser', url: 'https://forge.hiynet.com/terms' });
    expect(posted).toContainEqual({ type: 'openBrowser', url: 'https://forge.hiynet.com/privacy' });

    // Sidebar status filter requests page 1 from host with status so installed items across all pages are returned
    const statusGroup = screen.getByRole('group', { name: '安装状态' });
    fireEvent.click(within(statusGroup).getByRole('button', { name: '已安装' }));
    const statusReq = posted.find(
      (m) => m.type === 'workshopList' && m.status === 'installed' && m.page === 1,
    ) as Record<string, unknown> | undefined;
    expect(statusReq).toBeTruthy();

    act(() => {
      dispatchHostMessage({
        type: 'workshopList',
        payload: {
          baseUrl: 'https://forge.hiynet.com',
          requestId: statusReq?.requestId,
          total: 2,
          page: 1,
          pageSize: 24,
          tags: ['工具', '筹码'],
          items: [
            {
              id: 'mod-a',
              name: 'Installed Utility',
              latestVersion: '1.0.0',
              installedVersion: '1.0.0',
              downloads: 10,
              tags: ['工具'],
            },
            {
              id: 'mod-page2',
              name: 'Installed From Page 2',
              latestVersion: '3.0.0',
              installedVersion: '3.0.0',
              downloads: 5,
              tags: ['工具'],
            },
          ],
        },
      });
    });

    expect(screen.getByText('Installed Utility')).toBeInTheDocument();
    expect(screen.getByText('Installed From Page 2')).toBeInTheDocument();
    expect(screen.queryByText('Uninstalled Helper')).not.toBeInTheDocument();

    // Sidebar tag pill triggers workshopList with selected tag and current status filter
    const tagGroup = screen.getByRole('group', { name: '标签筛选' });
    fireEvent.click(within(tagGroup).getByRole('button', { name: '筹码' }));
    expect(
      posted.some((m) => m.type === 'workshopList' && m.tag === '筹码' && m.status === 'installed'),
    ).toBe(true);

    // Reset button restores filters and refetches status='all'
    fireEvent.click(screen.getByRole('button', { name: '重置筛选' }));
    expect(useWorkshopStore.getState().statusFilter).toBe('all');
    expect(useWorkshopStore.getState().tag).toBe('');
    expect(posted.some((m) => m.type === 'workshopList' && m.status === 'all' && m.tag === '')).toBe(true);
  });

  it('ignores stale out-of-order workshopList responses and sends status filter for resources catalog', async () => {
    useWorkshopStore.setState({
      consent: 'granted',
      loaded: true,
      loading: false,
      catalog: 'resources',
      items: [
        { id: 'res-1', name: 'Resource One', latestVersion: '1.0.0', downloads: 5 },
      ],
      total: 30,
      page: 1,
      pages: 2,
    });
    useAppStore.setState({ currentPage: 'workshop' });
    render(<App />);
    await waitForLazyReady();

    const statusGroup = screen.getByRole('group', { name: '安装状态' });
    fireEvent.click(within(statusGroup).getByRole('button', { name: '已安装' }));
    const firstReq = posted.find(
      (m) => m.type === 'workshopResourceList' && m.status === 'installed',
    ) as Record<string, unknown> | undefined;
    expect(firstReq).toBeTruthy();

    fireEvent.click(within(statusGroup).getByRole('button', { name: '可更新' }));
    const secondReq = posted.find(
      (m) => m.type === 'workshopResourceList' && m.status === 'updatable',
    ) as Record<string, unknown> | undefined;
    expect(secondReq).toBeTruthy();

    // Stale response for firstReq is ignored
    act(() => {
      dispatchHostMessage({
        type: 'workshopResourceList',
        payload: {
          requestId: firstReq?.requestId,
          total: 1,
          page: 1,
          pageSize: 24,
          items: [{ id: 'stale-res', name: 'Stale Resource', latestVersion: '1.0.0', installedVersion: '1.0.0' }],
        },
      });
    });
    expect(useWorkshopStore.getState().loading).toBe(true);
    expect(screen.queryByText('Stale Resource')).not.toBeInTheDocument();

    // Latest response for secondReq is applied
    act(() => {
      dispatchHostMessage({
        type: 'workshopResourceList',
        payload: {
          requestId: secondReq?.requestId,
          total: 1,
          page: 1,
          pageSize: 24,
          items: [
            {
              id: 'upd-res',
              name: 'Updatable Resource',
              latestVersion: '2.0.0',
              installedVersion: '1.0.0',
            },
          ],
        },
      });
    });
    expect(screen.getByText('Updatable Resource')).toBeInTheDocument();
    expect(useWorkshopStore.getState().pages).toBe(1);
  });

  it('renders Forge Terms and Privacy links in Settings About and Network tabs', async () => {
    useAppStore.setState({ currentPage: 'settings', settingsTab: 'about' });
    render(<App />);
    await waitForLazyReady();

    fireEvent.click(screen.getByRole('link', { name: '用户协议' }));
    fireEvent.click(screen.getByRole('link', { name: '隐私协议' }));
    expect(posted).toContainEqual({ type: 'openBrowser', url: 'https://forge.hiynet.com/terms' });
    expect(posted).toContainEqual({ type: 'openBrowser', url: 'https://forge.hiynet.com/privacy' });

    act(() => {
      useAppStore.getState().setSettingsTab('net');
    });
    expect(screen.getByRole('link', { name: '用户协议' })).toHaveAttribute(
      'href',
      'https://forge.hiynet.com/terms',
    );
    expect(screen.getByRole('link', { name: '隐私协议' })).toHaveAttribute(
      'href',
      'https://forge.hiynet.com/privacy',
    );

    act(() => {
      useAppStore.getState().setSettingsTab('credits');
    });
    await waitForLazyReady();
    const sponsorLink = screen.getByRole('link', { name: '前往赞赏支持' });
    expect(sponsorLink).toHaveAttribute('href', 'https://cnb.cool/users/hyumerin/appreciate');
    fireEvent.click(sponsorLink);
    expect(posted).toContainEqual({
      type: 'openBrowser',
      url: 'https://cnb.cool/users/hyumerin/appreciate',
    });
  });

  it('portals Workshop StickerBar picker to document.body, blocks row click propagation, and closes on Escape', async () => {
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
    await waitForLazyReady();

    const trigger = document.querySelector(`.${stickerStyles.forgeStickerTrigger}`) as HTMLButtonElement | null;
    expect(trigger).toBeInTheDocument();

    fireEvent.click(trigger!);
    const picker = document.querySelector(`.${stickerStyles.forgeStickerPicker}`) as HTMLElement | null;
    expect(picker).toBeInTheDocument();
    expect(picker?.parentElement).toBe(document.body);
    expect(document.querySelector(`.${workshopStyles.workshopStickers} .${stickerStyles.forgeStickerPicker}`)).toBeNull();

    const searchInput = picker?.querySelector(`.${stickerStyles.forgeStickerSearch}`) as HTMLInputElement | null;
    expect(searchInput).toBeInTheDocument();
    fireEvent.click(searchInput!);
    expect(useAppStore.getState().currentPage).toBe('workshop');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.querySelector(`.${stickerStyles.forgeStickerPicker}`)).toBeNull();
  });

  it('opens in-app WorkshopAuthorPage from AuthorByline and renders author bio, stats, and works', async () => {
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
    await waitForLazyReady();

    const authorBtn = screen.getByRole('button', { name: 'Shimi' });
    fireEvent.click(authorBtn);
    await waitForLazyReady();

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

    expect(await screen.findByText('Creator')).toBeInTheDocument();
    expect(screen.getByText('@shimi')).toBeInTheDocument();
    expect(screen.getByText('UID 1000000009')).toBeInTheDocument();
    expect(screen.getByText('Owner Mod')).toBeInTheDocument();
    expect(screen.getByText('Owner Pack')).toBeInTheDocument();
    expect(posted.some((m) => m.type === 'workshopResourceStickers')).toBe(true);
  });

  it('submits in-app private comment on WorkshopDetailPage and supports resource StickerBar', async () => {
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
    await waitForLazyReady();

    // Resource StickerBar pill is rendered and toggles via workshopResourceStickerToggle
    const pill = document.querySelector(`.${stickerStyles.forgeStickerPill}`) as HTMLButtonElement | null;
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

  it('progressively patches covers, avatars, and resource previews on workshopMediaCached', async () => {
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
    await waitForLazyReady();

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

  it('automatically updates workshop list and detail installed status on workshopResult and modStatus', async () => {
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
    await waitForLazyReady();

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
    await waitForLazyReady();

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
    await waitForLazyReady();

    const cpRow = (await screen.findByText('内容包资源')).closest('article')!;
    const cpInstallBtn = within(cpRow).getByRole('button', { name: /1\.0\.0/ });
    expect(cpInstallBtn).not.toBeDisabled();

    const rmlRow = screen.getByText('Bundle 资源').closest('article')!;
    const rmlBtn = within(rmlRow).getByRole('button', { name: '暂不支持移动设备' });
    expect(rmlBtn).toBeDisabled();
  });
});
