import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  PackageCheck,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { toast as sonnerToast } from 'sonner';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import { ProgressBar } from '@/ui/ProgressBar';
import { CORNER_HUD_TOASTER_ID } from '@/ui/ToastHost';
import { CloseIcon } from '@/ui/icons';
import {
  FORGE_HOME_URL,
  FORGE_PRIVACY_URL,
  FORGE_TERMS_URL,
  formatProgressDetail,
} from './workshopHelpers';
import { ForgeAuthDialog } from './ForgeAuthDialog';
import { useWorkshopStore } from './workshopStore';

const WORKSHOP_HUD_ID = 'workshop-install-hud';

function WorkshopInstallHudCard() {
  const { t, ts } = useI18n();
  const showToast = useAppStore((s) => s.showToast);

  const installStatus = useWorkshopStore((s) => s.installStatus);
  const installName = useWorkshopStore((s) => s.installName);
  const installingId = useWorkshopStore((s) => s.installingId);
  const installVersion = useWorkshopStore((s) => s.installVersion);
  const installMessage = useWorkshopStore((s) => s.installMessage);
  const installPhase = useWorkshopStore((s) => s.installPhase);
  const progress = useWorkshopStore((s) => s.progress);
  const dismissInstallToast = useWorkshopStore((s) => s.dismissInstallToast);

  if (!installStatus) return null;

  const running = installStatus === 'running';
  const done = installStatus === 'success';
  const failed = installStatus === 'failed';
  const cancelled = installStatus === 'cancelled';

  const activePhase = running ? progress?.phase || installPhase || 'prepare' : installPhase;
  const activeIdx =
    activePhase === 'install' || activePhase === 'device' ? 2 : activePhase === 'verify' ? 1 : 0;

  const pct =
    running &&
    (progress?.phase === 'download' || progress?.phase === 'install') &&
    typeof progress.percent === 'number'
      ? Math.max(0, Math.min(100, Math.round(progress.percent)))
      : done
        ? 100
        : failed
          ? 100
          : null;

  const canCancel = running && (activePhase === 'prepare' || activePhase === 'download');
  const tone = done ? 'success' : failed ? 'error' : cancelled ? 'warning' : 'accent';
  const titleText = t('workshop.install_toast_title', { name: installName || installingId });

  const steps = [
    { key: 'download', label: t('workshop.install_step_download'), Icon: Download },
    { key: 'verify', label: t('workshop.install_step_verify'), Icon: ShieldCheck },
    { key: 'install', label: t('workshop.install_step_install'), Icon: PackageCheck },
  ];

  const statusText = running
    ? formatProgressDetail(progress, t)
    : done
      ? t('workshop.install_done')
      : cancelled
        ? t('workshop.cancelled')
        : installMessage || t('workshop.install_failed');

  return (
    <section
      className={`wit-card is-${installStatus}`}
      role={failed ? 'alert' : 'status'}
      aria-live="polite"
      aria-label={titleText}
    >
      <div className="wit-head">
        <span className={`wit-badge is-${tone}`} aria-hidden="true">
          {done ? (
            <CheckCircle2 size={17} strokeWidth={2.1} />
          ) : failed ? (
            <XCircle size={17} strokeWidth={2.1} />
          ) : cancelled ? (
            <AlertCircle size={17} strokeWidth={2.1} />
          ) : (
            <Loader2 size={17} strokeWidth={2.2} className="wit-spin" />
          )}
        </span>

        <div className="wit-heading">
          <div className="wit-title-row">
            <strong>{titleText}</strong>
            {installVersion ? <span className="wit-ver">v{installVersion}</span> : null}
          </div>
        </div>

        <div className="wit-head-right">
          {pct !== null && !failed ? (
            <span className={`wit-pct is-${tone}`}>{pct}%</span>
          ) : null}
          <button
            type="button"
            className="wit-close"
            onClick={() => {
              dismissInstallToast();
              sonnerToast.dismiss(WORKSHOP_HUD_ID);
            }}
            aria-label={ts('关闭')}
          >
            <X size={14} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      </div>

      <ol className="wit-steps">
        {steps.map(({ key, label, Icon }, idx) => {
          const isStepDone = done || (running && idx < activeIdx);
          const isStepActive = running && idx === activeIdx;
          return (
            <li
              key={key}
              className={
                isStepDone ? 'is-done' : isStepActive ? 'is-active' : ''
              }
            >
              <span className="wit-step-node" aria-hidden="true">
                {isStepDone ? (
                  <Check size={11} strokeWidth={2.6} />
                ) : (
                  <Icon size={11} strokeWidth={2.1} />
                )}
              </span>
              <span className="wit-step-label">{label}</span>
            </li>
          );
        })}
      </ol>

      <ProgressBar
        value={pct}
        tone={tone}
        size="md"
        label={titleText}
      />

      <div className="wit-foot">
        <span className="wit-sub" title={statusText}>
          {statusText}
        </span>
        {canCancel ? (
          <button
            type="button"
            className="v2-btn line wit-cancel-btn"
            onClick={() => {
              post({ type: 'workshopCancelDownload' });
              showToast(t('workshop.cancelling'));
            }}
          >
            {t('workshop.cancel')}
          </button>
        ) : null}
      </div>
    </section>
  );
}

export function WorkshopGlobalModals() {
  const { t, ts } = useI18n();
  const librarySettings = useAppStore((s) => s.librarySettings);

  const consent = useWorkshopStore((s) => s.consent);
  const consentModalOpen = useWorkshopStore((s) => s.consentModalOpen);
  const closeConsentModal = useWorkshopStore((s) => s.closeConsentModal);
  const baseUrl = useWorkshopStore((s) => s.baseUrl);
  const downgradeConfirmPackages = useWorkshopStore((s) => s.downgradeConfirmPackages);
  const setDowngradeConfirmPackages = useWorkshopStore((s) => s.setDowngradeConfirmPackages);
  const installStatus = useWorkshopStore((s) => s.installStatus);

  const [agreeing, setAgreeing] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sonnerToast.dismiss(WORKSHOP_HUD_ID);
    };
  }, []);

  const hasInstallHud = Boolean(installStatus);
  const isRunning = installStatus === 'running';

  useEffect(() => {
    if (!hasInstallHud) {
      sonnerToast.dismiss(WORKSHOP_HUD_ID);
      return;
    }
    sonnerToast.custom(() => <WorkshopInstallHudCard />, {
      id: WORKSHOP_HUD_ID,
      toasterId: CORNER_HUD_TOASTER_ID,
      duration: Infinity,
      dismissible: !isRunning,
      unstyled: true,
      onDismiss: () => {
        if (!mountedRef.current) return;
        const cur = useWorkshopStore.getState();
        if (cur.installStatus && cur.installStatus !== 'running') {
          cur.dismissInstallToast();
        }
      },
    });
  }, [hasInstallHud, isRunning]);

  useEffect(() => {
    if (!consentModalOpen) {
      setAgreeing(false);
    }
  }, [consentModalOpen]);

  const effectiveBase = baseUrl || librarySettings?.workshopUrl || FORGE_HOME_URL;
  const alreadyConsented = consent === 'granted';

  const openExternal = (url: string) => {
    post({ type: 'openBrowser', url });
  };

  const answerDowngrade = (accept: boolean) => {
    setDowngradeConfirmPackages(null);
    post({ type: 'workshopInstallConfirmAnswer', accept });
  };

  return (
    <>
      {/* Consent Dialog */}
      <Dialog
        open={consentModalOpen}
        onClose={() => {
          setAgreeing(false);
          closeConsentModal(true);
        }}
        closedby="any"
        size="wide"
        label={t('workshop.consent_title')}
      >
        <div className="v2-modal-head">
          <b>{t('workshop.consent_title')}</b>
          <button
            type="button"
            className="v2-icon-btn"
            onClick={() => {
              setAgreeing(false);
              closeConsentModal(true);
            }}
            aria-label={ts('关闭')}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="workshop-consent">
          <p className="workshop-consent-warn">
            {t('workshop.consent_warn')}
          </p>
          <p className="workshop-consent-lead">
            {t('workshop.consent_lead')}
          </p>
          <ul className="workshop-consent-points">
            <li>{t('workshop.consent_point_third_party')}</li>
            <li>{t('workshop.consent_point_risk')}</li>
            <li>{t('workshop.consent_point_network')}</li>
            <li>{t('workshop.consent_point_source')}</li>
          </ul>
          <p className="workshop-consent-url">
            {t('workshop.consent_current_url', { url: effectiveBase })}
          </p>
          <p className="workshop-consent-legal">
            {t('workshop.consent_legal_prefix')}
            <a
              className="workshop-consent-link"
              href={FORGE_TERMS_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.preventDefault();
                openExternal(FORGE_TERMS_URL);
              }}
            >
              {t('workshop.terms_link')}
              <ExternalLink size={12} strokeWidth={2.2} aria-hidden="true" />
            </a>
            {t('workshop.consent_legal_conj')}
            <a
              className="workshop-consent-link"
              href={FORGE_PRIVACY_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.preventDefault();
                openExternal(FORGE_PRIVACY_URL);
              }}
            >
              {t('workshop.privacy_link')}
              <ExternalLink size={12} strokeWidth={2.2} aria-hidden="true" />
            </a>
            {t('workshop.consent_legal_suffix')}
          </p>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          {alreadyConsented ? (
            <button
              type="button"
              className="v2-btn primary"
              onClick={() => closeConsentModal(false)}
            >
              {t('workshop.consent_close_review')}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="v2-btn ghost"
                onClick={() => {
                  setAgreeing(false);
                  closeConsentModal(true);
                }}
              >
                {t('workshop.consent_skip')}
              </button>
              <button
                type="button"
                className="v2-btn primary"
                disabled={agreeing}
                onClick={() => {
                  setAgreeing(true);
                  post({ type: 'workshopConsent', accept: true });
                }}
              >
                {agreeing ? t('workshop.consent_agreeing') : t('workshop.consent_agree')}
              </button>
            </>
          )}
        </div>
      </Dialog>

      {/* Downgrade Confirm Dialog */}
      <Dialog
        open={Boolean(downgradeConfirmPackages)}
        onClose={() => answerDowngrade(false)}
        closedby="closerequest"
        size="narrow"
        label={t('workshop.downgrade_title')}
      >
        <div className="v2-modal-head">
          <b>{t('workshop.downgrade_title')}</b>
          <button
            type="button"
            className="v2-icon-btn"
            onClick={() => answerDowngrade(false)}
            aria-label={ts('关闭')}
          >
            <CloseIcon />
          </button>
        </div>
        <div style={{ padding: '16px 20px' }}>
          <p style={{ margin: '0 0 12px', fontSize: 13, lineHeight: 1.6 }}>
            {t('workshop.downgrade_message')}
          </p>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 8 }}>
            {(downgradeConfirmPackages ?? []).map((pkg, idx) => (
              <li
                key={idx}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '10px 12px',
                  border: '1px solid var(--v2-border)',
                  borderRadius: 8,
                  fontSize: 12.5,
                }}
              >
                <strong>{pkg.name}</strong>
                <span style={{ color: 'var(--gp-gold)', fontFamily: 'var(--v2-mono)' }}>
                  v{pkg.from} → v{pkg.to}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={() => answerDowngrade(false)}>
            {t('workshop.downgrade_reject')}
          </button>
          <button type="button" className="v2-btn primary" onClick={() => answerDowngrade(true)}>
            {t('workshop.downgrade_accept')}
          </button>
        </div>
      </Dialog>

      <ForgeAuthDialog />
    </>
  );
}
