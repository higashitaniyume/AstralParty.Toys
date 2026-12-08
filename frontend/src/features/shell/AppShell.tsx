import { useEffect, type ReactNode } from 'react';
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
import { DevicesCornerHud } from '@/features/devices/DevicesModals';
import { HubGlobalModals } from '@/features/hub/HubDialogs';
import { HubGlobalRoomBar } from '@/features/hub/HubGlobalRoomBar';
import { ReplayGlobalModals } from '@/features/replays/ReplayGlobalModals';
import { BackgroundEffectSync } from '@/features/skins/BackgroundEffectSync';
import { SkinsGlobalModals } from '@/features/skins/SkinsGlobalModals';
import { WorkshopGlobalModals } from '@/features/workshop/WorkshopGlobalModals';
import { Sidebar } from './Sidebar';
import { TitleBar } from './TitleBar';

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
  const loading = useAppStore((s) => s.loading);
  const appUpdateState = useAppStore((s) => s.appUpdateState);
  useReducedMotion();

  const updateStatus = String(appUpdateState?.status ?? '').toLowerCase();
  const updateMode = String(appUpdateState?.updateMode ?? '').toLowerCase();
  const isRestartingForSelfUpdate =
    updateStatus === 'installing' &&
    (updateMode === 'replace-exe' || updateMode === 'replace-folder');
  const isDeltaSelfUpdate = Boolean(appUpdateState?.isDelta);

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

      <ToastHost />
      <ContextMenu />
      <ConfirmDeleteDialog />
      <ChangelogModal />
      <ReplayGlobalModals />
      <WorkshopGlobalModals />
      <SkinsGlobalModals />
      <DevicesCornerHud />
      <HubGlobalModals />
      <BackgroundEffectSync />

      {isRestartingForSelfUpdate ? (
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
              {ts(isDeltaSelfUpdate ? '即将重启自动增量更新' : '即将重启自动更新')}
            </div>
            <div className="loading-card-desc">
              {ts(
                isDeltaSelfUpdate
                  ? '应用即将重启并自动完成增量更新，请不要重复打开，稍候将自动重新启动。'
                  : '应用即将重启并自动完成更新，请不要重复打开，稍候将自动重新启动。',
              )}
            </div>
          </div>
        </div>
      ) : loading.active ? (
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
