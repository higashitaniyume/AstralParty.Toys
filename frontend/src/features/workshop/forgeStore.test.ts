import { beforeEach, describe, expect, it } from 'vitest';
import { useForgeStore } from './forgeStore';

describe('useForgeStore', () => {
  beforeEach(() => {
    useForgeStore.setState({
      section: 'browse',
      submitTab: 'mod',
      consoleTab: 'overview',
      authInitialized: false,
      authenticated: false,
      verifying: false,
      authBaseUrl: '',
      authError: '',
      user: null,
      tokenInfo: null,
      authDialogOpen: false,
      deviceAuth: { phase: 'idle' },
      unreadCount: 0,
      notifications: null,
      modDraft: null,
      resDraft: null,
      resUploadProgress: null,
      stagedCpPackage: null,
      authorMods: [],
      authorResources: [],
      lastCreatedToken: null,
      lastRevealedWebhookSecret: null,
      lastActionError: '',
    });
  });

  it('tracks auth session, closes auth dialog on login, and clears private data on logout', () => {
    const store = useForgeStore.getState();
    store.openAuthDialog();
    expect(useForgeStore.getState().authDialogOpen).toBe(true);

    store.receiveAuthState({
      baseUrl: 'https://forge.hiynet.com',
      authenticated: true,
      verifying: false,
      user: {
        userId: 7,
        publicUid: 10007,
        displayName: 'TestAuthor',
        handle: 'test-author',
      },
      token: {
        id: 42,
        name: 'AstralParty Toys (PC)',
        scope: 'full',
      },
    });

    const signedIn = useForgeStore.getState();
    expect(signedIn.authenticated).toBe(true);
    expect(signedIn.authDialogOpen).toBe(false);
    expect(signedIn.user?.displayName).toBe('TestAuthor');
    expect(signedIn.tokenInfo?.scope).toBe('full');

    signedIn.receiveUnreadCount({ unreadCount: 5 });
    expect(useForgeStore.getState().unreadCount).toBe(5);

    // Simulate logout
    useForgeStore.getState().receiveAuthState({ authenticated: false });
    const signedOut = useForgeStore.getState();
    expect(signedOut.authenticated).toBe(false);
    expect(signedOut.user).toBeNull();
    expect(signedOut.tokenInfo).toBeNull();
    expect(signedOut.unreadCount).toBe(0);
  });

  it('routes Content Patcher staged package straight to resource submit tab', () => {
    const store = useForgeStore.getState();
    store.receiveCpStagedForSubmit({
      filePath: 'C:\\staging\\my-pack.zip',
      fileName: 'my-pack.zip',
      fileSize: 12_345_678,
      resourceType: 'content_pack',
      metadata: null,
    });

    const next = useForgeStore.getState();
    expect(next.section).toBe('submit');
    expect(next.submitTab).toBe('resource');
    expect(next.stagedCpPackage?.fileName).toBe('my-pack.zip');
  });

  it('transitions to console submissions tab on confirmed submission and exposes one-time secrets', () => {
    const store = useForgeStore.getState();
    store.receiveResSubmitDraft({
      data: {
        id: 'rsub_1',
        status: 'draft',
        resourceId: 'my_skin_pack',
        resourceType: 'content_pack',
        version: '1.0.0',
      },
    });
    expect(useForgeStore.getState().resDraft?.id).toBe('rsub_1');

    store.receiveActionResult({
      action: 'forgeResSubmitConfirm',
      ok: true,
    });
    expect(useForgeStore.getState().resDraft).toBeNull();
    expect(useForgeStore.getState().section).toBe('console');
    expect(useForgeStore.getState().consoleTab).toBe('submissions');

    store.receiveActionResult({
      action: 'forgeTokenCreate',
      ok: true,
      data: {
        id: 101,
        name: 'CI Publish',
        prefix: 'fhy_1234',
        scope: 'publish',
        clientName: 'web',
        token: 'fhy_plaintext_once',
        createdAt: '2026-12-26T00:00:00Z',
      },
    });
    expect(useForgeStore.getState().lastCreatedToken?.token).toBe('fhy_plaintext_once');
    useForgeStore.getState().dismissCreatedToken();
    expect(useForgeStore.getState().lastCreatedToken).toBeNull();
  });

  it('tracks resource delta upload progress and handles error results', () => {
    const store = useForgeStore.getState();
    store.receiveResUploadProgress({
      active: true,
      phase: 'uploading',
      percent: 62.5,
      reusedBytes: 5_000_000,
      uploadBytes: 1_200_000,
      message: '增量上传中…',
    });

    expect(useForgeStore.getState().resSubmitBusy).toBe(true);
    expect(useForgeStore.getState().resUploadProgress?.reusedBytes).toBe(5_000_000);

    store.receiveActionResult({
      action: 'forgeModSubmitConfirm',
      ok: false,
      status: 403,
      code: 'insufficient_scope',
      error: '当前令牌权限不足',
    });

    expect(useForgeStore.getState().lastActionError).toBe('当前令牌权限不足');
  });

  it('tracks site announcements loaded state for the top-of-market banner', () => {
    const store = useForgeStore.getState();
    store.receiveAnnouncements({
      data: {
        items: [
          {
            id: 'ann-1',
            title: '服务器维护通知',
            content: '今晚维护',
            level: 'important',
            published: true,
            pinned: true,
            createdAt: '2026-12-26T00:00:00Z',
            updatedAt: '2026-12-26T01:00:00Z',
          },
        ],
      },
    });
    expect(useForgeStore.getState().announcementsLoaded).toBe(true);
    expect(useForgeStore.getState().announcements).toHaveLength(1);
    expect(useForgeStore.getState().announcements[0]?.title).toBe('服务器维护通知');
  });

  it('merges cached mod/resource covers and avatars from both initial payloads and media events', () => {
    const store = useForgeStore.getState();
    store.receiveRankings({
      kind: 'mods',
      data: { total: 1, page: 1, pageSize: 20, items: [] },
      mediaCache: {
        modCovers: { HandViewerMod: 'https://assets.aspatoys.hiynet.localhost/workshop/hv.webp' },
      },
    });
    expect(useForgeStore.getState().cachedModCovers.HandViewerMod).toBe(
      'https://assets.aspatoys.hiynet.localhost/workshop/hv.webp',
    );

    store.applyMediaCached({
      resourceCovers: { my_pack: 'https://assets.aspatoys.hiynet.localhost/workshop/res.webp' },
      avatars: { '10007': 'https://assets.aspatoys.hiynet.localhost/workshop/u10007.webp' },
    });
    expect(useForgeStore.getState().cachedResourceCovers.my_pack).toBe(
      'https://assets.aspatoys.hiynet.localhost/workshop/res.webp',
    );
    expect(useForgeStore.getState().cachedAvatars['10007']).toBe(
      'https://assets.aspatoys.hiynet.localhost/workshop/u10007.webp',
    );
  });
});
