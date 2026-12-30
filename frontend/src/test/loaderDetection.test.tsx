import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { computeLoaderVerdict, getNonAstralGameWarning } from '@/features/mods/modsHelpers';
import { useAppStore } from '@/stores/appStore';
import { useWebViewTestHarness, waitForLazyReady } from './testHostHarness';

const identity = (s: string) => s;

describe('Loader detection states and warnings', () => {
  const posted = useWebViewTestHarness();

  it('warns explicitly when version.dll is foreign and still allows update detection', () => {
    const verdict = computeLoaderVerdict(
      {
        gameDirectory: 'D:/Game/AstralParty',
        installState: 'foreign',
        installed: false,
        loaderPresent: true,
        loaderManaged: false,
        foreignDllDescription: '旧版独立变速器（speedhack-rs）',
      },
      true,
      '5.0.4',
      identity,
    );
    expect(verdict.cls).toBe('warn');
    expect(verdict.badge).toContain('检测到其他 version.dll');
    expect(verdict.text).toContain('speedhack-rs');
    expect(verdict.act).toBe('updateForeign');
    expect(verdict.newer).toBe('5.0.4');
  });

  it('reports incomplete install instead of green 已安装 or v?', () => {
    const verdict = computeLoaderVerdict(
      {
        gameDirectory: 'D:/Game/AstralParty',
        installState: 'incomplete',
        installed: false,
        loaderPresent: true,
        loaderManaged: true,
        installedVersion: '',
        issues: ['manifest_missing', 'config_missing'],
      },
      true,
      '5.0.4',
      identity,
    );
    expect(verdict.badge).toBe('安装不完整');
    expect(verdict.cls).toBe('warn');
    expect(verdict.text).toContain('cesium-loader.json');
    expect(verdict.text).toContain('doorstop_config.json');
    expect(verdict.text).not.toContain('v?');
    expect(verdict.act).toBe('repairIncomplete');
    expect(verdict.newer).toBe('5.0.4');
  });

  it('renders mismatch warning with stale manifest hint and without v版本未知 on ModsPage', async () => {
    useAppStore.setState({
      currentPage: 'mods',
      modStatus: {
        status: {
          gameDirectory: 'D:/Game/AstralParty',
          installState: 'mismatch',
          installed: false,
          loaderPresent: true,
          loaderManaged: false,
          coreMissing: true,
          installedVersion: '',
          manifestStaleVersion: '4.6.6',
          issues: ['manifest_hash_mismatch', 'core_mismatch'],
          mods: [],
        },
        builtInMods: [],
      },
    });
    render(<App />);
    await waitForLazyReady();
    expect(screen.getByText('文件版本不一致')).toBeInTheDocument();
    expect(screen.getByText(/清单记录为 v4\.6\.6/)).toBeInTheDocument();
    expect(screen.queryByText('v版本未知')).not.toBeInTheDocument();
    expect(screen.getByText('未知（清单为 v4.6.6）')).toBeInTheDocument();
  });

  it('does not treat loaderPresent as installed when installState is error', () => {
    const verdict = computeLoaderVerdict(
      {
        gameDirectory: 'D:/Game/AstralParty',
        installState: 'error',
        installed: false,
        loaderPresent: true,
        loaderManaged: false,
        message: '读取状态失败：boom',
      },
      false,
      undefined,
      identity,
    );
    expect(verdict.badge).toBe('状态读取异常');
    expect(verdict.cls).toBe('warn');
    expect(verdict.text).toBe('读取状态失败：boom');
  });

  it('shows warning and guide card on HomePage for foreign and incomplete states', async () => {
    useAppStore.setState({
      currentPage: 'home',
      gameProfiles: {
        activeId: 'g1',
        drives: ['D:\\'],
        targets: [],
        profiles: [
          {
            id: 'g1',
            label: 'CN',
            directory: 'D:/Game/AstralParty',
            active: true,
            directoryExists: true,
            valid: true,
          },
        ],
      },
      modStatus: {
        status: {
          gameDirectory: 'D:/Game/AstralParty',
          installState: 'foreign',
          installed: false,
          loaderPresent: true,
          loaderManaged: false,
          foreignDllDescription: '来源不明的 version.dll',
          mods: [],
        },
      },
    });
    const { rerender } = render(<App />);
    await waitForLazyReady();
    expect(screen.getByText('游戏目录里已经有别的 version.dll')).toBeInTheDocument();

    useAppStore.setState({
      modStatus: {
        status: {
          gameDirectory: 'D:/Game/AstralParty',
          installState: 'incomplete',
          installed: false,
          loaderPresent: true,
          loaderManaged: true,
          message: '加载器未安装完整（缺少版本清单 cesium-loader.json），请重新安装或覆盖更新修复。',
          mods: [],
        },
      },
    });
    rerender(<App />);
    await waitForLazyReady();
    expect(screen.getByText('加载器尚未安装完整')).toBeInTheDocument();
  });

  it('recognizes 吉星派对.exe and app.info while warning on other Unity games on ModsPage', async () => {
    expect(
      getNonAstralGameWarning({
        gameDirectory: 'D:/Channel',
        gameExeName: '吉星派对.exe',
      }),
    ).toBeNull();

    expect(
      getNonAstralGameWarning({
        gameDirectory: 'D:/OtherUnity',
        gameExeName: 'OtherGame.exe',
        isKnownAstralGame: false,
        appCompany: 'OtherStudio',
        appProduct: 'OtherGame',
      })?.reason,
    ).toContain('OtherStudio / OtherGame');

    posted.length = 0;
    useAppStore.setState({
      currentPage: 'mods',
      modStatus: {
        status: {
          gameDirectory: 'D:/OtherUnity',
          gameExeName: 'OtherGame.exe',
          isKnownAstralGame: false,
          appCompany: 'OtherStudio',
          appProduct: 'OtherGame',
          installState: 'not_installed',
          installed: false,
          loaderPresent: false,
          mods: [],
        },
        builtInMods: [],
      },
    });
    render(<App />);
    await waitForLazyReady();
    fireEvent.click(screen.getByRole('button', { name: '安装加载器' }));
    expect(screen.getByText('这个目录看起来不是吉星派对，还要继续吗？')).toBeInTheDocument();
    expect(screen.getByText(/OtherStudio \/ OtherGame/)).toBeInTheDocument();
    expect(posted.some((m) => (m as { type?: string }).type === 'modInstall')).toBe(false);
  });

  it('warns when unityStructureValid is false even if exe name looks like AstralParty', async () => {
    const warning = getNonAstralGameWarning(
      {
        gameDirectory: 'W:/AstralParty',
        gameExeName: 'AstralParty.exe',
        unityStructureValid: false,
        isKnownAstralGame: true,
      },
      { directory: 'W:/AstralParty', valid: false, isKnownAstralGame: true },
    );
    expect(warning?.reason).toContain('UnityPlayer.dll');

    posted.length = 0;
    useAppStore.setState({
      currentPage: 'mods',
      modStatus: {
        status: {
          gameDirectory: 'W:/AstralParty',
          gameExeName: 'AstralParty.exe',
          unityStructureValid: false,
          isKnownAstralGame: false,
          installState: 'not_installed',
          installed: false,
          loaderPresent: false,
          mods: [],
        },
        builtInMods: [],
      },
    });
    render(<App />);
    await waitForLazyReady();
    fireEvent.click(screen.getByRole('button', { name: '安装加载器' }));
    expect(screen.getByText('这个目录看起来不是吉星派对，还要继续吗？')).toBeInTheDocument();
    expect(screen.getByText(/未检测到 Unity 游戏结构/)).toBeInTheDocument();
    expect(posted.some((m) => (m as { type?: string }).type === 'modInstall')).toBe(false);
  });
});
