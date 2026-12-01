import { useState } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import { CloseIcon, DownloadIcon } from '@/ui/icons';
import { formatProgressDetail } from './workshopHelpers';
import { useWorkshopStore } from './workshopStore';

export function WorkshopGlobalModals() {
  const { t, ts } = useI18n();
  const librarySettings = useAppStore((s) => s.librarySettings);
  const showToast = useAppStore((s) => s.showToast);

  const consentModalOpen = useWorkshopStore((s) => s.consentModalOpen);
  const closeConsentModal = useWorkshopStore((s) => s.closeConsentModal);
  const baseUrl = useWorkshopStore((s) => s.baseUrl);
  const downgradeConfirmPackages = useWorkshopStore((s) => s.downgradeConfirmPackages);
  const setDowngradeConfirmPackages = useWorkshopStore((s) => s.setDowngradeConfirmPackages);

  const installStatus = useWorkshopStore((s) => s.installStatus);
  const installName = useWorkshopStore((s) => s.installName);
  const installingId = useWorkshopStore((s) => s.installingId);
  const installVersion = useWorkshopStore((s) => s.installVersion);
  const installMessage = useWorkshopStore((s) => s.installMessage);
  const installPhase = useWorkshopStore((s) => s.installPhase);
  const progress = useWorkshopStore((s) => s.progress);
  const dismissInstallToast = useWorkshopStore((s) => s.dismissInstallToast);

  const [agreeing, setAgreeing] = useState(false);

  const effectiveBase = baseUrl || librarySettings?.workshopUrl || 'https://forge.hiynet.com';
  const running = installStatus === 'running';
  const done = installStatus === 'success';
  const failed = installStatus === 'failed';
  const cancelled = installStatus === 'cancelled';
  const activePhase = running ? progress?.phase || installPhase || 'prepare' : installPhase;
  const activeIdx = activePhase === 'install' || activePhase === 'device' ? 2 : activePhase === 'verify' ? 1 : 0;
  const pct =
    running && progress?.phase === 'download' && typeof progress.percent === 'number'
      ? progress.percent
      : done
        ? 100
        : null;
  const canCancel = running && (activePhase === 'prepare' || activePhase === 'download');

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
        <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p style={{ margin: 0, textAlign: 'center', color: 'var(--gp-gold)' }}>
            {t('workshop.consent_warn')}
          </p>
          <p style={{ margin: 0, textAlign: 'center', color: 'var(--gp-gold)' }}>
            {t('workshop.consent_lead')}
          </p>
          <ul style={{ margin: 0, padding: '14px 18px 14px 34px', background: 'var(--v2-panel-2)', borderRadius: 10 }}>
            <li>{t('workshop.consent_point_third_party')}</li>
            <li>{t('workshop.consent_point_risk')}</li>
            <li>{t('workshop.consent_point_network')}</li>
          </ul>
          <p style={{ margin: 0, textAlign: 'center', color: 'var(--gp-gold)', wordBreak: 'break-all' }}>
            {t('workshop.consent_current_url', { url: effectiveBase })}
          </p>
          <p style={{ margin: 0, textAlign: 'center', color: 'var(--gp-text-muted)', fontSize: 12 }}>
            {t('workshop.consent_default_url_note')}
          </p>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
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

      {/* Floating Install Progress Toast */}
      {installStatus ? (
        <div
          className={`wit${done ? ' is-done' : ''}${failed ? ' is-error' : ''}`}
          role="status"
          aria-live="polite"
        >
          <div className="wit-head">
            <DownloadIcon style={{ width: 18, height: 18, flex: 'none', marginTop: 2 }} />
            <div className="wit-heading">
              <strong>{t('workshop.install_toast_title', { name: installName || installingId })}</strong>
              {installVersion ? <span>v{installVersion}</span> : null}
            </div>
            <span style={{ fontSize: 12, fontWeight: 600 }}>
              {done ? '100%' : pct !== null ? `${pct}%` : ''}
            </span>
            <button
              type="button"
              className="v2-icon-btn"
              onClick={dismissInstallToast}
              aria-label={ts('关闭')}
            >
              <CloseIcon />
            </button>
          </div>
          <ul className="wit-steps">
            {[
              t('workshop.install_step_download'),
              t('workshop.install_step_verify'),
              t('workshop.install_step_install'),
            ].map((label, idx) => (
              <li
                key={label}
                className={
                  done || (running && idx < activeIdx)
                    ? 'is-done'
                    : running && idx === activeIdx
                      ? 'is-active'
                      : ''
                }
              >
                <span className="wit-dot" />
                <span>{label}</span>
              </li>
            ))}
          </ul>
          <div className="wit-bar">
            <span
              style={{
                width: done ? '100%' : pct !== null ? `${pct}%` : failed ? '100%' : '35%',
              }}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <span style={{ fontSize: 12, color: 'var(--gp-text-muted)' }}>
              {running
                ? formatProgressDetail(progress, t)
                : done
                  ? t('workshop.install_done')
                  : cancelled
                    ? t('workshop.cancelled')
                    : installMessage || t('workshop.install_failed')}
            </span>
            {canCancel ? (
              <button
                type="button"
                className="v2-btn line"
                style={{ height: 26, padding: '0 8px', fontSize: 11.5 }}
                onClick={() => {
                  post({ type: 'workshopCancelDownload' });
                  showToast(t('workshop.cancelling'));
                }}
              >
                {t('workshop.cancel')}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
