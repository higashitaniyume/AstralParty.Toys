import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { dispatchHostMessage } from '@/bridge/host';
import { countUpdatableMods, getModWorkshopUpdate } from '@/features/mods/modUpdateHelpers';
import { useModsStore } from '@/features/mods/modsStore';
import modsStyles from '@/features/mods/ModsPage.module.css';
import { useAppStore } from '@/stores/appStore';
import { useWebViewTestHarness, waitForLazyReady } from './testHostHarness';

describe('Mod workshop update indicators, pinning, and Home launch hint', () => {
  const posted = useWebViewTestHarness();

  it('looks up renamed mods by stable workshop id without changing their runtime id', () => {
    const source = 'https://forge.hiynet.com';
    const mod = { id: 'New', workshopId: 'Old', fileName: 'New.dll', version: '1.0.0', enabled: true };
    const versions = { old: { id: 'Old', version: '2.0.0' }, new: { id: 'New', version: '9.0.0' } };
    expect(getModWorkshopUpdate(mod, [], versions, source, source)?.id).toBe('Old');
    expect(countUpdatableMods([mod], [], versions, source, source)).toBe(1);
    expect(getModWorkshopUpdate(mod, [], { new: versions.new }, source, source)).toBeNull();
  });

  it('computes updatable third-party mods consistently and ignores built-in or mismatched sources', () => {
    const versions = {
      modone: { id: 'ModOne', version: '2.0.0' },
      modtwo: { id: 'ModTwo', version: '1.1.0' },
      builtinmod: { id: 'BuiltInMod', version: '9.0.0' },
    };
    const mods = [
      { id: 'ModOne', name: 'ModOne', fileName: 'ModOne.dll', version: '1.2.0', enabled: true },
      { id: 'ModTwo', name: 'ModTwo', fileName: 'ModTwo.dll', version: '1.1.0', enabled: true },
      { id: 'BuiltInMod', name: 'BuiltInMod', fileName: 'BuiltInMod.dll', version: '1.0.0', enabled: true },
    ];

    expect(
      getModWorkshopUpdate(
        mods[0]!,
        ['BuiltInMod'],
        versions,
        'https://forge.hiynet.com/',
        'https://forge.hiynet.com',
      ),
    ).toEqual({ id: 'ModOne', installed: '1.2.0', latest: '2.0.0' });
    expect(
      countUpdatableMods(
        mods,
        ['BuiltInMod'],
        versions,
        'https://forge.hiynet.com',
        'https://forge.hiynet.com',
      ),
    ).toBe(1);
    expect(
      countUpdatableMods(
        mods,
        ['BuiltInMod'],
        versions,
        'https://other.example.com',
        'https://forge.hiynet.com',
      ),
    ).toBe(0);
  });

  it('requests workshopModVersions, shows update badges, and pins updatable mods into a top group on ModsPage', async () => {
    useModsStore.setState({
      workshopSource: 'https://forge.hiynet.com',
      workshopVersions: {
        outdatedmod: { id: 'OutdatedMod', version: '2.0.0' },
        uptodatemod: { id: 'UpToDateMod', version: '1.5.0' },
      },
    });
    useAppStore.setState({
      currentPage: 'mods',
      modStatus: {
        builtInMods: ['BuiltInMod'],
        status: {
          gameDirectory: 'D:/Games/AstralParty',
          installed: true,
          loaderPresent: true,
          loaderManaged: true,
          installedVersion: '4.2.0',
          embeddedVersion: '4.2.0',
          mods: [
            {
              id: 'BuiltInMod',
              name: 'BuiltInMod',
              displayName: 'Built-in Mod',
              fileName: 'BuiltInMod.dll',
              version: '1.0.0',
              enabled: true,
              modifiedUtc: '2026-12-11T00:00:00Z',
            },
            {
              id: 'UpToDateMod',
              name: 'UpToDateMod',
              displayName: 'UpToDate Mod',
              fileName: 'UpToDateMod.dll',
              version: '1.5.0',
              enabled: true,
              modifiedUtc: '2026-12-10T00:00:00Z',
            },
            {
              id: 'OutdatedMod',
              name: 'OutdatedMod',
              displayName: 'Outdated Mod',
              fileName: 'OutdatedMod.dll',
              version: '1.0.0',
              enabled: true,
              modifiedUtc: '2026-12-01T00:00:00Z',
            },
          ],
        },
      },
    });

    render(<App />);
    await waitForLazyReady();

    expect(posted).toContainEqual({ type: 'workshopModVersions' });
    expect(screen.getByRole('button', { name: '查看 Outdated Mod 的市场更新' })).toBeInTheDocument();

    const groups = Array.from(document.querySelectorAll(`.${modsStyles.v2ModGroup}`));
    expect(groups.length).toBeGreaterThanOrEqual(3);
    expect(groups[0]).toHaveClass(modsStyles.isUpdatable!);
    expect(within(groups[0] as HTMLElement).getByText('可更新')).toBeInTheDocument();
    expect(within(groups[0] as HTMLElement).getByText('Outdated Mod')).toBeInTheDocument();
    expect(within(groups[1] as HTMLElement).getByText('UpToDate Mod')).toBeInTheDocument();
  });

  it('shows updatable mods hint next to Launch Game on HomePage and navigates to ModsPage on click', async () => {
    useModsStore.setState({
      workshopSource: 'https://forge.hiynet.com',
      workshopVersions: {
        modone: { id: 'ModOne', version: '2.0.0' },
        modtwo: { id: 'ModTwo', version: '1.2.0' },
        builtinmod: { id: 'BuiltInMod', version: '9.9.9' },
      },
    });
    useAppStore.setState({
      currentPage: 'home',
      gameProfiles: {
        activeId: 'main',
        activeTargetId: 'local:main',
        drives: ['D:\\'],
        targets: [],
        profiles: [
          {
            id: 'main',
            label: '国服',
            directory: 'D:/Games/AstralParty',
            edition: 'cn',
            editionLabel: '国服',
            active: true,
            directoryExists: true,
            valid: true,
          },
        ],
      },
      modStatus: {
        builtInMods: ['BuiltInMod'],
        status: {
          gameDirectory: 'D:/Games/AstralParty',
          installed: true,
          loaderPresent: true,
          loaderManaged: true,
          installedVersion: '4.2.0',
          mods: [
            { id: 'ModOne', name: 'ModOne', fileName: 'ModOne.dll', version: '1.0.0', enabled: true },
            { id: 'ModTwo', name: 'ModTwo', fileName: 'ModTwo.dll', version: '1.1.0', enabled: true },
            { id: 'BuiltInMod', name: 'BuiltInMod', fileName: 'BuiltInMod.dll', version: '1.0.0', enabled: true },
          ],
        },
      },
    });

    render(<App />);
    await waitForLazyReady();

    expect(posted).toContainEqual({ type: 'workshopModVersions' });
    const hintBtn = screen.getByRole('button', { name: '有 2 个模组可更新至最新版本' });
    expect(hintBtn).toBeInTheDocument();
    expect(hintBtn.closest('.v2-hero-actions')).toContainElement(
      screen.getByRole('button', { name: '启动游戏' }),
    );

    fireEvent.click(hintBtn);
    expect(useAppStore.getState().currentPage).toBe('mods');
  });

  it('hides the HomePage updatable mods hint when targeting a mobile device', () => {
    useModsStore.setState({
      workshopSource: 'https://forge.hiynet.com',
      workshopVersions: {
        modone: { id: 'ModOne', version: '2.0.0' },
      },
    });
    useAppStore.setState({
      currentPage: 'home',
      targetChanged: {
        kind: 'mobile',
        targetId: 'android:dev1',
        deviceLabel: 'Pixel',
        deviceKind: 'android',
        serial: 'dev1',
        appId: 'com.feimo.astralparty',
        online: true,
        unsupported: ['launchGame'],
      },
      gameProfiles: {
        activeId: 'main',
        activeTargetId: 'android:dev1',
        drives: ['D:\\'],
        targets: [],
        profiles: [
          {
            id: 'main',
            label: '国服',
            directory: 'D:/Games/AstralParty',
            edition: 'cn',
            editionLabel: '国服',
            active: true,
            directoryExists: true,
            valid: true,
          },
        ],
      },
      modStatus: {
        builtInMods: [],
        status: {
          gameDirectory: 'D:/Games/AstralParty',
          installed: true,
          loaderPresent: true,
          loaderManaged: true,
          installedVersion: '4.2.0',
          mods: [
            { id: 'ModOne', name: 'ModOne', fileName: 'ModOne.dll', version: '1.0.0', enabled: true },
          ],
        },
      },
    });

    render(<App />);

    expect(screen.queryByRole('button', { name: /个模组可更新至最新版本/ })).not.toBeInTheDocument();
    expect(posted).not.toContainEqual({ type: 'workshopModVersions' });
  });

  it('supports checking mod updates and one-click batch updating from the installed mods header bar', async () => {
    useModsStore.setState({
      workshopSource: 'https://forge.hiynet.com',
      workshopVersions: {
        outdateda: { id: 'OutdatedA', version: '2.1.0' },
        outdatedb: { id: 'OutdatedB', version: '3.0.0' },
        uptodate: { id: 'UpToDate', version: '1.0.0' },
      },
      workshopVersionsChecking: false,
      workshopVersionsCheckedAt: 0,
      workshopVersionsError: '',
      batchUpdate: null,
      batchUpdateResult: null,
    });
    useAppStore.setState({
      currentPage: 'mods',
      modStatus: {
        builtInMods: ['BuiltInMod'],
        status: {
          gameDirectory: 'D:/Games/AstralParty',
          installed: true,
          loaderPresent: true,
          loaderManaged: true,
          installedVersion: '4.4.2',
          embeddedVersion: '4.4.2',
          mods: [
            {
              id: 'OutdatedA',
              name: 'OutdatedA',
              displayName: '模组甲',
              fileName: 'OutdatedA.dll',
              version: '1.0.0',
              enabled: true,
            },
            {
              id: 'OutdatedB',
              name: 'OutdatedB',
              displayName: '模组乙',
              fileName: 'OutdatedB.dll',
              version: '2.0.0',
              enabled: true,
            },
            {
              id: 'UpToDate',
              name: 'UpToDate',
              displayName: '模组丙',
              fileName: 'UpToDate.dll',
              version: '1.0.0',
              enabled: true,
            },
            {
              id: 'BuiltInMod',
              name: 'BuiltInMod',
              displayName: '内置模组',
              fileName: 'BuiltInMod.dll',
              version: '1.0.0',
              enabled: true,
            },
          ],
        },
      },
    });

    render(<App />);
    await waitForLazyReady();

    const header = document.querySelector(`.${modsStyles.v2ModsListHead}`) as HTMLElement;
    expect(header).toBeInTheDocument();

    // 1. Clicking "检查 Mod 更新" forces a fresh interactive workshop version check
    const checkBtn = within(header).getByRole('button', { name: '检查 Mod 更新' });
    fireEvent.click(checkBtn);
    expect(posted).toContainEqual({ type: 'workshopModVersions', refresh: true, interactive: true });
    expect(within(header).getByRole('button', { name: '检查中…' })).toBeDisabled();

    // 2. Host responds with updated catalog
    act(() => {
      dispatchHostMessage({
        type: 'workshopModVersions',
        payload: {
          source: 'https://forge.hiynet.com',
          consentGranted: true,
          manual: true,
          versions: {
            OutdatedA: '2.1.0',
            OutdatedB: '3.0.0',
            UpToDate: '1.0.0',
          },
        },
      });
    });

    // 3. One-click "一键更新 (2)" button appears in the header bar and posts workshopInstallBatch
    const updateAllBtn = within(header).getByRole('button', { name: '一键更新 (2)' });
    fireEvent.click(updateAllBtn);
    expect(posted).toContainEqual({
      type: 'workshopInstallBatch',
      items: [
        { id: 'OutdatedA', version: '2.1.0', name: '模组甲' },
        { id: 'OutdatedB', version: '3.0.0', name: '模组乙' },
      ],
    });

    // 4. Progress & cancel button render while batch update is active
    act(() => {
      dispatchHostMessage({
        type: 'modBatchUpdateProgress',
        payload: {
          active: true,
          currentIndex: 1,
          total: 2,
          currentId: 'OutdatedA',
          currentName: '模组甲',
          percent: 45,
        },
      });
    });
    expect(within(header).getByText(/更新中 1\/2 · 模组甲 \(45%\)/)).toBeInTheDocument();
    fireEvent.click(within(header).getByRole('button', { name: '取消' }));
    expect(posted).toContainEqual({ type: 'workshopCancelDownload' });

    // 5. Partial failure displays inline failure banner
    act(() => {
      dispatchHostMessage({
        type: 'modBatchUpdateResult',
        payload: {
          ok: false,
          cancelled: false,
          total: 2,
          succeeded: [{ id: 'OutdatedA', name: '模组甲', version: '2.1.0' }],
          failed: [{ id: 'OutdatedB', name: '模组乙', error: 'SDK 版本过低' }],
          message: '已更新 1 个模组，1 个失败',
        },
      });
    });
    expect(screen.getByText(/部分模组更新失败（1 个）：/)).toBeInTheDocument();
    expect(screen.getByText(/模组乙（SDK 版本过低）/)).toBeInTheDocument();
  });
});
