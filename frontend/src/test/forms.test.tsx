import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientMessage } from '@/bridge/protocol';
import { HubGlobalModals } from '@/features/hub/HubDialogs';
import { useHubStore } from '@/features/hub/hubStore';
import { ModProfilesCard } from '@/features/mods/ModProfilesCard';
import { useModsStore } from '@/features/mods/modsStore';
import { WorkshopPage } from '@/features/workshop/WorkshopPage';
import { useWorkshopStore } from '@/features/workshop/workshopStore';
import { I18nProvider } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { ContextMenu } from '@/ui/ContextMenu';
import { NumberInput } from '@/ui/NumberInput';
import { PasswordInput } from '@/ui/PasswordInput';
import { SegmentedControl } from '@/ui/SegmentedControl';

describe('Modern desktop form primitives & modal forms', () => {
  const posted: ClientMessage[] = [];

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('appLanguage', 'zh-Hans');
    posted.length = 0;
    (window as { chrome?: unknown }).chrome = {
      webview: {
        postMessage: (msg: ClientMessage) => {
          posted.push(msg);
        },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    };
  });

  afterEach(() => {
    delete (window as { chrome?: unknown }).chrome;
    useHubStore.setState({
      createRoomOpen: false,
      authDialog: {
        open: false,
        mode: 'login',
        twoFactorTicket: '',
        twoFactorUsername: '',
        error: '',
        busy: false,
      },
    });
  });

  it('toggles PasswordInput visibility and aria-pressed state', () => {
    render(
      <I18nProvider>
        <PasswordInput aria-label="测试密码" placeholder="输入密码" />
      </I18nProvider>,
    );

    const input = screen.getByLabelText('测试密码') as HTMLInputElement;
    const toggleBtn = screen.getByRole('button', { name: '显示密码' });
    expect(input.type).toBe('password');
    expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(toggleBtn);
    expect(input.type).toBe('text');
    expect(screen.getByRole('button', { name: '隐藏密码' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('handles SegmentedControl radio selection cleanly', () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        ariaLabel="区服"
        value="cn"
        onChange={onChange}
        options={[
          { value: 'cn', label: '国服 (CN)' },
          { value: 'int', label: '国际服 (INT)' },
        ]}
      />,
    );

    const cnBtn = screen.getByRole('radio', { name: '国服 (CN)' });
    const intBtn = screen.getByRole('radio', { name: '国际服 (INT)' });
    expect(cnBtn).toHaveAttribute('aria-checked', 'true');
    expect(intBtn).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(intBtn);
    expect(onChange).toHaveBeenCalledWith('int');
  });

  it('renders Hub Create Room dialog with segmented controls, counters, and submits values', () => {
    useHubStore.setState({
      region: 'cn',
      createRoomOpen: true,
      me: null,
    });

    render(
      <I18nProvider>
        <HubGlobalModals />
      </I18nProvider>,
    );

    expect(screen.getByText('创建组队房间')).toBeInTheDocument();
    expect(screen.getByText('0/40')).toBeInTheDocument();
    expect(screen.getByText('0/80')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: '国际服 (INT)' }));
    fireEvent.click(screen.getByRole('radio', { name: '3 人' }));

    const titleInput = screen.getByPlaceholderText('例如：PVE 速刷来熟练工 / 娱乐开黑');
    fireEvent.change(titleInput, { target: { value: '测试车队' } });
    expect(screen.getByText('4/40')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '立即建房' }));
    expect(posted).toContainEqual({
      type: 'hubCreateRoom',
      region: 'int',
      title: '测试车队',
      note: null,
      password: null,
      capacity: 3,
      activeUid: null,
    });
  });

  it('renders ModProfilesCard capture dialog with unified v2-input and character count', () => {
    useAppStore.setState({
      modProfiles: {
        profiles: [],
        nameRule: { maxLength: 32, pattern: '' },
        maxNoteLength: 100,
      },
    });

    render(
      <I18nProvider>
        <ModProfilesCard />
      </I18nProvider>,
    );

    act(() => {
      screen.getByRole('button', { name: '保存当前为新方案…' }).click();
    });

    const nameInput = screen.getByPlaceholderText('例如：PVE 日常');
    expect(nameInput).toHaveClass('v2-input');
    fireEvent.change(nameInput, { target: { value: 'PVE 日常' } });
    expect(screen.getByText('6/32')).toBeInTheDocument();
  });

  it('portals ContextMenu into the active modal dialog when opened from ModProfilesCard manager', () => {
    useAppStore.setState({
      contextMenu: { open: false, x: 0, y: 0, items: [], restoreEl: null },
      modProfiles: {
        profiles: [
          {
            id: 'daily-set',
            name: '日常套组',
            note: '',
            modCount: 3,
            enabledCount: 2,
            updatedAtUtc: '2026-12-01T00:00:00Z',
            active: false,
            dirty: false,
            missingCount: 0,
          },
        ],
        nameMaxLength: 32,
        maxNoteLength: 256,
      },
    });

    render(
      <I18nProvider>
        <ModProfilesCard />
        <ContextMenu />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: '管理…' }));
    const moreBtn = screen.getByRole('button', { name: '更多' });
    const managerDialog = moreBtn.closest('dialog');
    expect(managerDialog).toBeInTheDocument();

    fireEvent.click(moreBtn);
    const menu = document.getElementById('v2Menu');
    expect(menu).toBeInTheDocument();
    expect(menu).toHaveClass('show');
    expect(menu?.closest('dialog')).toBe(managerDialog);

    fireEvent.click(screen.getByRole('menuitem', { name: '改名…' }));
    expect(useAppStore.getState().contextMenu.open).toBe(false);
    expect(screen.getByText('重命名方案')).toBeInTheDocument();
  });

  it('renders ModProfilesCard .mp export modal and import modal with install-loader CTA', () => {
    useAppStore.setState({
      modProfiles: {
        profiles: [
          {
            id: 'coop',
            name: '联机套组',
            note: '带面板',
            modCount: 2,
            enabledCount: 2,
            updatedAtUtc: '2026-12-01T00:00:00Z',
            active: true,
            dirty: false,
            missingCount: 0,
          },
        ],
        nameMaxLength: 32,
        maxNoteLength: 256,
      },
    });
    useModsStore.setState({
      profilePackageInspectionModal: null,
      profilePackageImportResultModal: null,
    });

    render(
      <I18nProvider>
        <ModProfilesCard />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: '导出方案包 (.mp)…' }));
    expect(screen.getByText('导出模组方案包 (.mp)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '选择位置并导出…' }));
    expect(posted).toContainEqual(
      expect.objectContaining({
        type: 'modProfileExportPackage',
        profileName: '联机套组',
        includeBuiltInBinaries: true,
      }),
    );

    act(() => {
      useModsStore.getState().setProfilePackageInspectionModal({
        sourcePath: 'C:\\temp\\coop.mp',
        sourceName: 'coop.mp',
        profileName: '联机套组',
        needsLoaderInstall: true,
        canInstallEmbeddedLoader: true,
        embeddedLoaderVersion: '4.1.1',
        includesLoader: true,
        includesBootOverlay: true,
        totalDeclaredBytes: 2048,
        mods: [
          {
            modId: 'ModA',
            displayName: '模组 A',
            packageVersion: '1.0.0',
            action: 'install',
            targetEnabled: true,
            hasConfig: true,
          },
        ],
      });
    });

    const installAndImportBtn = screen.getByRole('button', { name: '安装内置加载器并导入' });
    expect(installAndImportBtn).toBeEnabled();
    fireEvent.click(installAndImportBtn);
    expect(posted).toContainEqual(
      expect.objectContaining({
        type: 'modProfileImportPackage',
        sourcePath: 'C:\\temp\\coop.mp',
        installEmbeddedLoader: true,
        overwriteConfigs: true,
        applyLoaderConfig: true,
        applyBootOverlay: true,
      }),
    );
  });

  it('renders WorkshopPage search input with single custom clear button', () => {
    useWorkshopStore.setState({
      consent: 'granted',
      loaded: true,
      loading: false,
      query: 'hand',
      items: [],
      total: 0,
    });

    render(
      <I18nProvider>
        <WorkshopPage />
      </I18nProvider>,
    );

    const searchInput = screen.getByRole('searchbox') as HTMLInputElement;
    expect(searchInput).toHaveAttribute('autocomplete', 'off');
    expect(searchInput).toHaveAttribute('spellcheck', 'false');
    const clearBtn = screen.getByRole('button', { name: '清空搜索' });
    expect(clearBtn).toBeInTheDocument();
    fireEvent.click(clearBtn);
    expect(useWorkshopStore.getState().query).toBe('');
  });

  it('lets NumberInput clear, type multi-digit, negative, and zero values cleanly', () => {
    const onValueChange = vi.fn();
    const { rerender } = render(
      <NumberInput aria-label="输出宽" min={32} max={1920} integer value={404} onValueChange={onValueChange} />,
    );
    const input = screen.getByLabelText('输出宽') as HTMLInputElement;

    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');
    expect(onValueChange).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '6' } });
    expect(input.value).toBe('6');
    expect(onValueChange).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '640' } });
    expect(onValueChange).toHaveBeenCalledWith(640);
    rerender(
      <NumberInput aria-label="输出宽" min={32} max={1920} integer value={640} onValueChange={onValueChange} />,
    );
    expect(input.value).toBe('640');

    fireEvent.change(input, { target: { value: '10' } });
    fireEvent.blur(input);
    expect(onValueChange).toHaveBeenLastCalledWith(32);

    rerender(
      <NumberInput aria-label="输出宽" min={32} max={1920} integer value={1280} onValueChange={onValueChange} />,
    );
    expect(input.value).toBe('1280');

    const onVolumeChange = vi.fn();
    render(
      <NumberInput aria-label="音量" min={0} max={2} step={0.1} value={1} onValueChange={onVolumeChange} />,
    );
    const volInput = screen.getByLabelText('音量') as HTMLInputElement;
    fireEvent.change(volInput, { target: { value: '0' } });
    fireEvent.blur(volInput);
    expect(onVolumeChange).toHaveBeenCalledTimes(1);
    expect(onVolumeChange).toHaveBeenCalledWith(0);

    // If the parent prop did not update yet, retrying the same value in a new edit session still emits.
    fireEvent.change(volInput, { target: { value: '0' } });
    fireEvent.blur(volInput);
    expect(onVolumeChange).toHaveBeenCalledTimes(2);
    expect(onVolumeChange).toHaveBeenLastCalledWith(0);
  });
});
