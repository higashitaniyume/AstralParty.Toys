import { useEffect, useMemo, type ReactNode } from 'react';
import { initializeHostBridge, post } from '@/bridge/host';
import type { PageId, ResizeEdge } from '@/bridge/protocol';
import { useI18n } from '@/i18n/context';
import { useReducedMotion } from '@/hooks/useMotion';
import { useAppStore } from '@/stores/appStore';
import { registerCoreHostHandlers } from '@/stores/hostRouter';
import { ConfirmDeleteDialog } from '@/ui/ConfirmDeleteDialog';
import { ContextMenu } from '@/ui/ContextMenu';
import { ToastHost } from '@/ui/ToastHost';
import { TooltipProvider } from '@/ui/Tooltip';
import { ChangelogModal } from './ChangelogModal';
import { LoaderGameRunningDialog } from '@/features/mods/LoaderGameRunningDialog';
import { DevicesCornerHud } from '@/features/devices/DevicesModals';
import { HubGlobalModals } from '@/features/hub/HubDialogs';
import { useDevicesStore } from '@/features/devices/devicesStore';
import { HubGlobalRoomBar } from '@/features/hub/HubGlobalRoomBar';
import { useHubStore } from '@/features/hub/hubStore';
import { ReplayGlobalModals } from '@/features/replays/ReplayGlobalModals';
import { BackgroundEffectSync } from '@/features/skins/BackgroundEffectSync';
import { SkinsGlobalModals } from '@/features/skins/SkinsGlobalModals';
import { WorkshopGlobalModals } from '@/features/workshop/WorkshopGlobalModals';
import { Sidebar } from './Sidebar';
import { TitleBar } from './TitleBar';

function AppGlobalModals() {
  const showDevicesHud = useDevicesStore((s) => Boolean(s.busy.active || s.cornerToast));
  const showHubModals = useHubStore((s) =>
    Boolean(
      s.createRoomOpen ||
        s.joinPrompt?.open ||
        s.authDialog.open ||
        s.oauthOverlay?.active ||
        s.securityDialog.open ||
        s.privacyOpen ||
        s.serverDialogOpen ||
        s.disbandOpen ||
        s.inspectDialog?.open,
    ),
  );
  return (
    <>
      {showDevicesHud ? <DevicesCornerHud /> : null}
      {showHubModals ? <HubGlobalModals /> : null}
    </>
  );
}

const RESIZE_EDGES: readonly ResizeEdge[] = [
  'left',
  'right',
  'top',
  'bottom',
  'topLeft',
  'topRight',
  'bottomLeft',
  'bottomRight',
];

export function AppShell({
  renderPage,
}: {
  renderPage: (page: PageId) => ReactNode;
}) {
  const { setLanguage, ts } = useI18n();
  const currentPage = useAppStore((s) => s.currentPage);
  const loading = useAppStore((s) => s.loading.active ? s.loading : null);
  // 只有安装阶段的两种原地更新需要重启遮罩，下载字节数不影响主框架。
  const restart = useAppStore((s) => {
    const state = s.appUpdateState;
    if (String(state?.status ?? '').toLowerCase() !== 'installing') return null;
    const mode = String(state?.updateMode ?? '').toLowerCase();
    if (mode !== 'replace-exe' && mode !== 'replace-folder') return null;
    return state?.isDelta ? 'delta' : 'full';
  });
  useReducedMotion();

  // 子组件继续订阅各自的数据和语言，遮罩文案变化不再重建整页。
  const shell = useMemo(() => (
    <div className="app-shell">
      <TitleBar />
      <Sidebar />
      <main className="page-container">
        <HubGlobalRoomBar />
        <section key={currentPage} id={`${currentPage}View`} className="page-view">
          {renderPage(currentPage)}
        </section>
      </main>
    </div>
  ), [currentPage, renderPage]);

  useEffect(() => {
    initializeHostBridge();
    const unsub = registerCoreHostHandlers(setLanguage);
    post({ type: 'windowStateGet' });
    post({ type: 'ready' });
    return unsub;
  }, [setLanguage]);

  return (
    <TooltipProvider delayDuration={350}>
      <div id="v2BgLayer" className="v2-bg-layer" aria-hidden="true" />

      {shell}

      <ToastHost />
      <ContextMenu />
      <ConfirmDeleteDialog />
      <LoaderGameRunningDialog />
      <ChangelogModal />
      <ReplayGlobalModals />
      <WorkshopGlobalModals />
      <SkinsGlobalModals />
      <AppGlobalModals />
      <BackgroundEffectSync />

      {restart ? (
        <div
          id="appUpdateRestartOverlay"
          className="loading-backdrop"
          role="alertdialog"
          aria-modal="true"
          aria-live="assertive"
        >
          <div className="loading-card loading-card-update">
            <div className="loading-spinner" />
            <div className="loading-card-title">
              {ts(restart === 'delta' ? '即将重启自动增量更新' : '即将重启自动更新')}
            </div>
            <div className="loading-card-desc">
              {ts(
                restart === 'delta'
                  ? '应用即将重启并自动完成增量更新，请不要重复打开，稍候将自动重新启动。'
                  : '应用即将重启并自动完成更新，请不要重复打开，稍候将自动重新启动。',
              )}
            </div>
          </div>
        </div>
      ) : loading ? (
        <div id="loadingOverlay" className="loading-backdrop" role="status" aria-live="polite">
          <div className="loading-card">
            <div className="loading-spinner" />
            <div>{loading.message || '处理中…'}</div>
          </div>
        </div>
      ) : null}

      <div className="v2-edges" aria-hidden="true">
        {RESIZE_EDGES.map((edge) => (
          <i
            key={edge}
            data-v2edge={edge}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              post({ type: 'windowResize', edge });
            }}
          />
        ))}
      </div>
    </TooltipProvider>
  );
}
