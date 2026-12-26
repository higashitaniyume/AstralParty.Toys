import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { dispatchHostMessage } from '@/bridge/host';
import { useModsStore } from '@/features/mods/modsStore';
import modsStyles from '@/features/mods/ModsPage.module.css';
import { useAppStore } from '@/stores/appStore';
import { useWebViewTestHarness, waitForLazyReady } from './testHostHarness';

describe('ModsPage, ModProfilesCard and log export flows', () => {
  const posted = useWebViewTestHarness();

  it('renders mod items from store in ModsPage', async () => {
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
    await waitForLazyReady();
    expect(screen.getByText('Test Mod Alpha')).toBeInTheDocument();
    const layout = document.querySelector(`.${modsStyles.v2ModsLayout}`);
    expect(layout).toBeInTheDocument();
    expect(layout?.querySelector(`.${modsStyles.v2ModsOps}`)).toContainElement(
      screen.getByText('CesiumLoader'),
    );
    expect(layout?.querySelector(`.${modsStyles.v2ModsList}`)).toContainElement(
      screen.getByText('Test Mod Alpha'),
    );
  });

  it('shows 已禁用 badge for disabled mods and opens each mod own folder', async () => {
    useAppStore.setState({
      currentPage: 'mods',
      modStatus: {
        status: {
          gameDirectory: 'D:/Game/AstralParty',
          installed: true,
          loaderPresent: true,
          loaderManaged: true,
          installedVersion: '4.3.0',
          mods: [
            {
              id: 'EnabledMod',
              name: 'EnabledMod',
              displayName: '启用模组',
              version: '1.0.0',
              fileName: 'EnabledMod.dll',
              directoryName: 'EnabledMod',
              enabled: true,
              disabledFolder: false,
            },
            {
              id: 'DisabledMod',
              name: 'DisabledMod',
              displayName: '禁用模组',
              version: '1.0.0',
              fileName: 'DisabledMod.dll',
              directoryName: 'DisabledMod',
              enabled: false,
              disabledFolder: true,
            },
          ],
        },
        builtInMods: [],
      },
    });
    render(<App />);
    await waitForLazyReady();

    const enabledRow = screen.getByText('启用模组').closest('.v2-mod') as HTMLElement;
    const disabledRow = screen.getByText('禁用模组').closest('.v2-mod') as HTMLElement;
    expect(within(disabledRow).getByText('已禁用')).toBeInTheDocument();
    expect(within(disabledRow).queryByText('disabled_mods')).not.toBeInTheDocument();

    fireEvent.click(within(enabledRow).getByRole('button', { name: '更多' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '打开模组目录' }));
    expect(posted).toContainEqual({
      type: 'modOpenModFolder',
      fileName: 'EnabledMod.dll',
      disabledFolder: false,
    });

    fireEvent.click(within(disabledRow).getByRole('button', { name: '更多' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '打开模组目录' }));
    expect(posted).toContainEqual({
      type: 'modOpenModFolder',
      fileName: 'DisabledMod.dll',
      disabledFolder: true,
    });
  });

  it('shows unmanaged extra mods notice in ModProfilesCard when extraCount > 0', async () => {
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
    await waitForLazyReady();

    expect(screen.getByText('+2 个未纳入方案')).toBeInTheDocument();
    expect(
      screen.getByText(
        '有 2 个新安装的模组未纳入此方案（套用不会改动它们），点「更新当前方案」可一并保存。',
      ),
    ).toBeInTheDocument();
  });

  it('opens Mods Export Logs modal with default Today scope and posts modLogExport', async () => {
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
    await waitForLazyReady();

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
    expect(dialog).toHaveClass('v2-dialog', 'wide', modsStyles.logExportDialog!);
    expect(within(dialog).getByText(/2 次启动 · 5 个文件/)).toBeInTheDocument();
    expect(within(dialog).getByText(/LocalLow\\feimo\\吉星派对/)).toBeInTheDocument();
    expect(within(dialog).getByText(/1 个 · 640\.0 KB/)).toBeInTheDocument();

    // Verify new descriptive checkboxes are rendered and toggling one updates payload
    const hwCheckbox = within(dialog).getByRole('checkbox', { name: /系统与硬件环境/ });
    expect(hwCheckbox).toBeChecked();
    expect(within(dialog).getByText(/显卡型号\/驱动版本\/显存/)).toBeInTheDocument();
    fireEvent.click(hwCheckbox);
    expect(hwCheckbox).not.toBeChecked();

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
      includeSystemHardware: false,
      includeGameAndHotUpdate: true,
      includeModDetailsAndConfigs: true,
      includeWindowsCrashEvents: true,
      includeProcessModules: true,
      destination: 'desktop',
    });
  });

  it('guides user to overwrite update instead of doomed restore when coreMissing and loaderManaged=false', async () => {
    useModsStore.setState({ busy: false, recoveryBusy: false });
    useAppStore.setState({
      currentPage: 'mods',
      modStatus: {
        status: {
          gameDirectory: 'C:/Games/AstralParty',
          installed: true,
          loaderPresent: true,
          loaderManaged: false,
          corePresent: true,
          coreMissing: true,
          canRestoreLoader: false,
          gameRunning: false,
          installedVersion: '4.6.0',
          embeddedVersion: '4.5.1',
          mods: [],
        },
        builtInMods: [],
      },
    });
    render(<App />);
    await waitForLazyReady();

    act(() => {
      dispatchHostMessage({
        type: 'modUpdateCheck',
        payload: { latest: '4.6.3' },
      });
    });

    expect(screen.getByText('文件版本不一致')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '恢复加载器' })).not.toBeInTheDocument();

    const repairBtn = screen.getByRole('button', { name: '覆盖更新到 v4.6.3' });
    fireEvent.click(repairBtn);
    expect(posted).toContainEqual({
      type: 'modDownloadUpdate',
      overwriteDll: true,
      allowDowngrade: false,
    });
    expect(screen.getByRole('button', { name: '覆盖安装内置版本' })).toBeInTheDocument();
  });

  it('keeps restore button when coreMissing and loaderManaged=true', async () => {
    useModsStore.setState({ busy: false, recoveryBusy: false, gameRunningWarning: null });
    useAppStore.setState({
      currentPage: 'mods',
      modStatus: {
        status: {
          gameDirectory: 'C:/Games/AstralParty',
          installed: true,
          loaderPresent: true,
          loaderManaged: true,
          corePresent: false,
          coreMissing: true,
          canRestoreLoader: true,
          installedVersion: '4.6.0',
          embeddedVersion: '4.5.1',
          mods: [],
        },
        builtInMods: [],
      },
    });
    render(<App />);
    await waitForLazyReady();

    expect(screen.getByText('核心缺失')).toBeInTheDocument();
    const restoreBtn = screen.getByRole('button', { name: '恢复加载器' });
    expect(restoreBtn).not.toBeDisabled();
    fireEvent.click(restoreBtn);
    expect(posted).toContainEqual(
      expect.objectContaining({ type: 'modRestoreLoader' }),
    );
  });

  it('shows warning dialog and blocks modDownloadUpdate when gameRunning is true', async () => {
    useModsStore.setState({ busy: false, recoveryBusy: false, gameRunningWarning: null });
    useAppStore.setState({
      currentPage: 'mods',
      modStatus: {
        status: {
          gameDirectory: 'C:/Games/AstralParty',
          installed: true,
          loaderPresent: true,
          loaderManaged: true,
          corePresent: true,
          coreMissing: false,
          gameRunning: true,
          installedVersion: '4.6.0',
          embeddedVersion: '4.5.1',
          mods: [],
        },
        builtInMods: [],
      },
    });
    render(<App />);
    await waitForLazyReady();

    act(() => {
      dispatchHostMessage({
        type: 'modUpdateCheck',
        payload: { latest: '4.6.3' },
      });
    });

    fireEvent.click(screen.getByRole('button', { name: '更新到 v4.6.3' }));
    expect(posted).not.toContainEqual(expect.objectContaining({ type: 'modDownloadUpdate' }));
    expect(screen.getByText('游戏正在运行，请先退出游戏')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '我已退出，继续更新加载器' }));
    expect(posted).toContainEqual({
      type: 'modDownloadUpdate',
      overwriteDll: false,
      allowDowngrade: false,
    });
  });

  it('opens warning dialog when host intercepts update with modLoaderGameRunningWarning', async () => {
    useModsStore.setState({ busy: true, recoveryBusy: false, gameRunningWarning: null });
    useAppStore.setState({
      currentPage: 'mods',
      modStatus: {
        status: {
          gameDirectory: 'C:/Games/AstralParty',
          installed: true,
          loaderPresent: true,
          loaderManaged: true,
          gameRunning: false,
          installedVersion: '4.6.0',
          mods: [],
        },
        builtInMods: [],
      },
    });
    render(<App />);
    await waitForLazyReady();

    act(() => {
      dispatchHostMessage({
        type: 'modLoaderGameRunningWarning',
        payload: {
          actionLabel: '更新加载器',
          message: '检测到游戏正在运行，version.dll 与 CesiumLoader.dll 正被占用，无法覆盖写入。请先完全退出游戏后再更新加载器。',
          retry: { type: 'modDownloadUpdate', overwriteDll: false, allowDowngrade: false },
        },
      });
    });

    expect(useModsStore.getState().busy).toBe(false);
    expect(screen.getByText('游戏正在运行，请先退出游戏')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '我已退出，继续更新加载器' }));
    expect(posted).toContainEqual({
      type: 'modDownloadUpdate',
      overwriteDll: false,
      allowDowngrade: false,
    });
  });

  it('translates LoaderGameRunningDialog and mismatch banner when language is English', async () => {
    localStorage.setItem('appLanguage', 'en');
    try {
      useModsStore.setState({ busy: false, recoveryBusy: false, gameRunningWarning: null });
      useAppStore.setState({
        currentPage: 'mods',
        modStatus: {
          status: {
            gameDirectory: 'C:/Games/AstralParty',
            installed: true,
            loaderPresent: true,
            loaderManaged: false,
            corePresent: true,
            coreMissing: true,
            canRestoreLoader: false,
            gameRunning: true,
            installedVersion: '4.6.0',
            embeddedVersion: '4.5.1',
            mods: [],
          },
          builtInMods: [],
        },
      });
      render(<App />);
    await waitForLazyReady();

      act(() => {
        dispatchHostMessage({
          type: 'modUpdateCheck',
          payload: { latest: '4.6.4' },
        });
      });

      expect(screen.getByText('File version mismatch')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Overwrite-update to v4.6.4' }));
      expect(screen.getByText('Game is running — please exit first')).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: "I've exited — continue (Overwrite-update loader)" }),
      ).toBeInTheDocument();
    } finally {
      localStorage.removeItem('appLanguage');
    }
  });
});
