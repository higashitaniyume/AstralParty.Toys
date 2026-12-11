import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { dispatchHostMessage } from '@/bridge/host';
import { useSkinsStore } from '@/features/skins/skinsStore';
import { useAppStore } from '@/stores/appStore';
import { useWebViewTestHarness } from './testHostHarness';

describe('Content Patcher pack workbench, cards, audio, characters and animations', () => {
  const posted = useWebViewTestHarness();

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
});
