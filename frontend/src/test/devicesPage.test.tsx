import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { useDevicesStore } from '@/features/devices/devicesStore';
import { useAppStore } from '@/stores/appStore';
import { useWebViewTestHarness } from './testHostHarness';

describe('DevicesPage workbench and mobile Content Patcher flows', () => {
  const posted = useWebViewTestHarness();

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

  it('uses container-relative CesiumLoader shortcuts on Android without duplicating files/', () => {
    useDevicesStore.setState({
      initialized: true,
      selectedId: 'android:px8',
      tab: 'files',
      filesTargetId: 'android:px8',
      filesRootLabel: '/sdcard/Android/data/com.feimo.astralparty/files',
      filesPath: '',
      filesEntries: [],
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

    expect(screen.queryByRole('button', { name: 'files' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'CesiumLoader' }));
    expect(posted).toContainEqual(
      expect.objectContaining({
        type: 'deviceFilesList',
        targetId: 'android:px8',
        path: 'CesiumLoader',
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'mods' }));
    expect(posted).toContainEqual(
      expect.objectContaining({
        type: 'deviceFilesList',
        targetId: 'android:px8',
        path: 'CesiumLoader/mods',
      }),
    );
  });

  it('supports adding, guiding, opening, and exporting offline Android directories', () => {
    useDevicesStore.setState({
      initialized: true,
      selectedId: 'android-offline:C:\\Huawei\\files',
      defaultOfflineDir: 'C:\\Users\\Demo\\Documents\\AstralPartyReplays\\mobile\\offline-android',
      tab: 'overview',
      targets: [
        {
          id: 'android-offline:C:\\Huawei\\files',
          kind: 'android-offline',
          serial: 'C:\\Huawei\\files',
          label: 'Huawei (离线)',
          model: '离线目录（无 ADB / 鸿蒙）',
          osVersion: 'Android / HarmonyOS',
          state: 'offline-dir',
          paired: true,
          appId: 'com.feimo.astralparty',
          online: true,
          installed: true,
        },
      ],
    });
    useAppStore.setState({ currentPage: 'devices' });
    render(<App />);

    expect(screen.getAllByText('目录就绪').length).toBeGreaterThan(0);
    expect(screen.getByText(/离线安卓 \/ 鸿蒙使用步骤/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /添加离线目录/ }));
    expect(posted).toContainEqual(
      expect.objectContaining({ type: 'deviceAddOfflineDir', mode: 'default', openIfEmpty: true }),
    );

    fireEvent.click(screen.getByRole('button', { name: /指定其他目录/ }));
    expect(posted).toContainEqual(
      expect.objectContaining({ type: 'deviceAddOfflineDir', mode: 'browse' }),
    );

    fireEvent.click(screen.getByRole('button', { name: /导出手机覆盖包/ }));
    expect(posted).toContainEqual(
      expect.objectContaining({
        type: 'deviceExportOfflineZip',
        targetId: 'android-offline:C:\\Huawei\\files',
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /打开目录/ }));
    expect(posted).toContainEqual(
      expect.objectContaining({
        type: 'deviceOpenOfflineDir',
        targetId: 'android-offline:C:\\Huawei\\files',
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /查看完整教程/ }));
    expect(screen.getByText('华为鸿蒙 / 无 ADB 离线安装教程')).toBeInTheDocument();
    expect(screen.getByText(/第 1 步：把热更目录弄到电脑上/)).toBeInTheDocument();
    expect(screen.getByText(/AstralPartyReplays\\mobile\\offline-android/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /使用默认离线目录/ }));
    expect(useDevicesStore.getState().offlineGuideOpen).toBe(false);
    expect(posted.filter((m) => m.type === 'deviceAddOfflineDir' && m.mode === 'default').length).toBe(2);
  });
});
