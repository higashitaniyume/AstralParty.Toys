import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { dispatchHostMessage } from '@/bridge/host';
import { useSettingsStore } from '@/features/settings/settingsStore';
import storageStyles from '@/features/settings/SettingsStorage.module.css';
import { useAppStore } from '@/stores/appStore';
import { useWebViewTestHarness, waitForLazyReady } from './testHostHarness';

describe('SettingsStorageTab breakdown, pie chart, scope filter and cleanup', () => {
  const posted = useWebViewTestHarness();

  it('renders SettingsStorageTab pie chart, hardlink notice, and dispatches cancel during cleanup', async () => {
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
    await waitForLazyReady();

    fireEvent.click(screen.getByRole('tab', { name: '存储与清理' }));
    await waitForLazyReady();
    expect(document.querySelector(`.${storageStyles.storagePieBox}`)).toBeInTheDocument();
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

  it('renders ModLoader storage breakdown, scope filter, and scanning animation in SettingsStorageTab', async () => {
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
    await waitForLazyReady();

    fireEvent.click(screen.getByRole('tab', { name: '存储与清理' }));
    await waitForLazyReady();
    expect(document.querySelector(`.${storageStyles.storageScanProgress}`)).toBeInTheDocument();
    expect(document.querySelector(`.${storageStyles.storagePieScanning}`)).toBeInTheDocument();
    expect(document.querySelectorAll(`.${storageStyles.storageSkeletonRow}`).length).toBeGreaterThan(0);
    expect(document.querySelector(`.${storageStyles.storageRefreshIcon}.${storageStyles.isSpinning}`)).toBeInTheDocument();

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

    expect(document.querySelector(`.${storageStyles.storagePieScanning}`)).not.toBeInTheDocument();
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
});
