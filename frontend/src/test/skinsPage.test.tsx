import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { dispatchHostMessage } from '@/bridge/host';
import { useSkinsStore } from '@/features/skins/skinsStore';
import cutinStyles from '@/features/skins/SkinsCutin.module.css';
import skinsLayoutStyles from '@/features/skins/SkinsLayout.module.css';
import { useAppStore } from '@/stores/appStore';
import { useWebViewTestHarness, waitForLazyReady } from './testHostHarness';

describe('SkinsPage overview, package metadata, home background, cut-in and SkinChance', () => {
  const posted = useWebViewTestHarness();

  it('switches between all Skins sub-tabs cleanly', async () => {
    useAppStore.setState({ currentPage: 'skins' });
    render(<App />);
    await waitForLazyReady();
    for (const tab of ['overview', 'contentPatcher', 'audio', 'resource', 'fonts', 'homebg', 'skinchance', 'characters', 'background', 'cards'] as const) {
      act(() => {
        useSkinsStore.getState().setTab(tab);
      });
      await waitForLazyReady();
      expect(useSkinsStore.getState().tab).toBe(tab);
      expect(document.querySelector(`.${skinsLayoutStyles.v2SkinsPage}.v2-page-wide`)).toBeInTheDocument();
    }
  });

  it('renders restored Skins overview with Content Patcher & legacy cards, inspects zip, and triggers import', async () => {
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
    await waitForLazyReady();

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

  it('opens ResourcePackageMetaModal for bundle metadata editing and saves resourceModsSaveMeta', async () => {
    useSkinsStore.setState({ tab: 'resource' });
    useAppStore.setState({ currentPage: 'skins' });
    render(<App />);
    await waitForLazyReady();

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

    fireEvent.change(await screen.findByLabelText('选择常用协议模板'), { target: { value: 'MIT' } });
    fireEvent.click(screen.getByRole('button', { name: '保存包信息' }));

    const saveCall = posted.find((m) => m.type === 'resourceModsSaveMeta');
    expect(saveCall).toBeDefined();
    expect((saveCall as { metadata: Record<string, unknown> }).metadata.license).toBe('MIT');
    expect((saveCall as { metadata: Record<string, unknown> }).metadata.licenseText).toBe('MIT FULL TEXT EXAMPLE');
  });

  it('opens ResourcePackageMetaModal for content_pack license editing and saves cpSavePackageMeta', async () => {
    useSkinsStore.setState({ tab: 'contentPatcher', cpLoaded: true, cpPacks: [] });
    useAppStore.setState({ currentPage: 'skins' });
    render(<App />);
    await waitForLazyReady();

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

    fireEvent.change(await screen.findByLabelText('选择常用协议模板'), { target: { value: 'CC-BY-NC-4.0' } });
    fireEvent.click(screen.getByRole('button', { name: '保存包信息' }));

    const saveCall = posted.find((m) => m.type === 'cpSavePackageMeta') as unknown as
      | { packId: string; metadata: Record<string, unknown> }
      | undefined;
    expect(saveCall).toBeDefined();
    expect(saveCall!.packId).toBe('My.Pack');
    expect(saveCall!.metadata.license).toBe('CC-BY-NC-4.0');
  });

  it('shows step progress bar and detailed timestamped logs when disabling or restoring Bundle packs', async () => {
    useSkinsStore.setState({ tab: 'resource', resourceLogs: [], resourceProgress: null, resourceOp: null });
    useAppStore.setState({ currentPage: 'skins' });
    render(<App />);
    await waitForLazyReady();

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

  it('triggers unified homeBgPickMedia from top-right button and confirms replacing video with image', async () => {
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
    await waitForLazyReady();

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
      await waitForLazyReady();

      const cutinTab = screen.getByRole('tab', { name: /技能切入生成/ });
      fireEvent.click(cutinTab);
      await waitForLazyReady();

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
      const fileInput = document.querySelector(`.${cutinStyles.cutinDropzone} input[type="file"]`) as HTMLInputElement;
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

    const offsetXInput = screen.getByLabelText('水平偏移') as HTMLInputElement;
    fireEvent.change(offsetXInput, { target: { value: '' } });
    expect(offsetXInput.value).toBe('');
    fireEvent.change(offsetXInput, { target: { value: '-12' } });
    fireEvent.blur(offsetXInput);
    fireEvent.click(screen.getByRole('button', { name: '保存这一档' }));
    expect(posted).toContainEqual(
      expect.objectContaining({
        type: 'skinChanceSetStage',
        folder: '10201_原皮',
        offsetX: -12,
      }),
    );
  });
});
