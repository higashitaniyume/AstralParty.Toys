import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { countUpdatableMods, getModWorkshopUpdate } from '@/features/mods/modUpdateHelpers';
import { useModsStore } from '@/features/mods/modsStore';
import { useAppStore } from '@/stores/appStore';
import { useWebViewTestHarness } from './testHostHarness';

describe('Mod workshop update indicators, pinning, and Home launch hint', () => {
  const posted = useWebViewTestHarness();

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

  it('requests workshopModVersions, shows update badges, and pins updatable mods into a top group on ModsPage', () => {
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

    expect(posted).toContainEqual({ type: 'workshopModVersions' });
    expect(screen.getByRole('button', { name: '查看 Outdated Mod 的市场更新' })).toBeInTheDocument();

    const groups = Array.from(document.querySelectorAll('.v2-mod-group'));
    expect(groups.length).toBeGreaterThanOrEqual(3);
    expect(groups[0]).toHaveClass('is-updatable');
    expect(within(groups[0] as HTMLElement).getByText('可更新')).toBeInTheDocument();
    expect(within(groups[0] as HTMLElement).getByText('Outdated Mod')).toBeInTheDocument();
    expect(within(groups[1] as HTMLElement).getByText('UpToDate Mod')).toBeInTheDocument();
  });

  it('shows updatable mods hint next to Launch Game on HomePage and navigates to ModsPage on click', () => {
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
});
