import { useEffect, useState } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import { CloseIcon } from '@/ui/icons';
import { fmtBytes } from './replayHelpers';
import { type ReplayCdnOption, useReplaysStore } from './replaysStore';
import styles from './ReplaysList.module.css';

const CDN_OPTIONS: Array<{ value: ReplayCdnOption; label: string }> = [
  { value: 'CnProd', label: '国服（正式服）' },
  { value: 'CnDev', label: '国服（测试服）' },
  { value: 'JpProd', label: '国际服（正式服）' },
  { value: 'JpDev', label: '国际服（测试服）' },
];

export function ReplayGlobalModals() {
  const { ts } = useI18n();
  const showToast = useAppStore((s) => s.showToast);
  const gameProfiles = useAppStore((s) => s.gameProfiles);

  const downloadDialogOpen = useReplaysStore((s) => s.downloadDialogOpen);
  const downloadPreset = useReplaysStore((s) => s.downloadPreset);
  const downloadNonce = useReplaysStore((s) => s.downloadNonce);
  const activeDownloadId = useReplaysStore((s) => s.activeDownloadId);
  const downloadProgress = useReplaysStore((s) => s.downloadProgress);
  const downloadResultMessages = useReplaysStore((s) => s.downloadResultMessages);
  const libraryResultModal = useReplaysStore((s) => s.libraryResultModal);

  const closeDownloadDialog = useReplaysStore((s) => s.closeDownloadDialog);
  const setActiveDownloadId = useReplaysStore((s) => s.setActiveDownloadId);
  const closeDownloadResultMessages = useReplaysStore((s) => s.closeDownloadResultMessages);
  const setLibraryResult = useReplaysStore((s) => s.setLibraryResult);

  const [replayIdInput, setReplayIdInput] = useState('');
  const [cdnSelect, setCdnSelect] = useState<ReplayCdnOption>('CnProd');
  const [localError, setLocalError] = useState('');
  const [canceling, setCanceling] = useState(false);

  const defaultCdn = (): ReplayCdnOption => {
    const active = gameProfiles?.profiles?.find((p) => p.active);
    return active?.edition === 'global' ? 'JpProd' : 'CnProd';
  };

  useEffect(() => {
    if (!downloadDialogOpen) return;
    const presetCdn =
      downloadPreset?.cdn && CDN_OPTIONS.some((c) => c.value === downloadPreset.cdn)
        ? downloadPreset.cdn
        : defaultCdn();
    const presetId = downloadPreset?.replayId ?? '';
    setReplayIdInput(presetId);
    setCdnSelect(presetCdn);
    setLocalError('');
    setCanceling(false);

    if (downloadPreset?.autoStart && /^\d{1,32}$/.test(presetId.trim())) {
      const cleanId = presetId.trim();
      setActiveDownloadId(cleanId);
      post({ type: 'replayDownload', replayId: cleanId, cdn: presetCdn });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [downloadDialogOpen, downloadNonce]);

  const startDownload = () => {
    const cleanId = replayIdInput.trim();
    if (!/^\d{1,32}$/.test(cleanId)) {
      setLocalError(ts('回放 ID 只能是数字——就是游戏战绩里那一长串数字。'));
      return;
    }
    setLocalError('');
    setCanceling(false);
    setActiveDownloadId(cleanId);
    post({ type: 'replayDownload', replayId: cleanId, cdn: cdnSelect });
  };

  const isRunning = Boolean(activeDownloadId);
  const percent = downloadProgress?.percent ?? null;
  const receivedBytes = downloadProgress?.receivedBytes ?? 0;
  const totalBytes = downloadProgress?.totalBytes ?? null;
  const statusMsgs = (downloadProgress?.messages ?? []).filter(Boolean);
  const finishStatusText =
    localError ||
    (downloadProgress && downloadProgress.state !== 'running'
      ? statusMsgs.join('\n') || downloadProgress.summary || ts('下载失败。')
      : '');
  const finishStatusOk = Boolean(
    !localError && downloadProgress && downloadProgress.state === 'canceled',
  );

  return (
    <>
      <Dialog
        open={downloadDialogOpen}
        onClose={closeDownloadDialog}
        closedby={isRunning ? 'none' : 'any'}
        size="narrow"
        label={ts('按回放 ID 下载到回放库')}
      >
        <div className="v2-modal-head">
          <b>{ts('按回放 ID 下载到回放库')}</b>
          <button
            type="button"
            className="v2-icon-btn"
            onClick={closeDownloadDialog}
            aria-label={ts('关闭')}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body v2-modal-form-body">
          <p className={styles.downloadIntro} style={{ margin: 0 }}>
            {ts('回放由服务器录制后放在官方回放服务器上，游戏里点「保存回放」也是从那里拉的。填上回放 ID 就能直接下载进')}
            <strong>{ts('回放库')}</strong>
            {ts('：不用打开游戏，也不占游戏内的 10 个席位。')}
          </p>

          <div className={styles.downloadForm}>
            <div className="v2-field">
              <label htmlFor="replayDownloadIdInput">{ts('回放 ID')}</label>
              <input
                id="replayDownloadIdInput"
                className="v2-input"
                inputMode="numeric"
                autoComplete="off"
                autoFocus
                placeholder={ts('战绩里那一长串数字')}
                value={replayIdInput}
                onChange={(e) => setReplayIdInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    startDownload();
                  }
                }}
              />
            </div>

            <div className="v2-field">
              <label htmlFor="replayDownloadCdnSelect">
                {ts('回放服务器（不确定就按当前游戏版本选）')}
              </label>
              <select
                id="replayDownloadCdnSelect"
                className="v2-select"
                style={{ width: '100%' }}
                value={cdnSelect}
                onChange={(e) => setCdnSelect(e.target.value as ReplayCdnOption)}
              >
                {CDN_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {ts(o.label)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {isRunning ? (
            <div className={styles.downloadProgress}>
              <div className={`${styles.downloadBar}${percent == null ? ` ${styles.indeterminate}` : ''}`}>
                <i style={percent != null ? { width: `${percent}%` } : undefined} />
              </div>
              <span>
                {percent != null
                  ? `已下载 ${fmtBytes(receivedBytes)} / ${fmtBytes(totalBytes)}（${percent}%）`
                  : `已下载 ${fmtBytes(receivedBytes)}`}
              </span>
            </div>
          ) : null}

          {finishStatusText ? (
            <p className={`${styles.downloadStatus}${finishStatusOk ? ' ok' : ''}`}>{finishStatusText}</p>
          ) : null}
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          {isRunning ? (
            <button
              type="button"
              className="v2-btn line"
              disabled={canceling}
              onClick={() => {
                setCanceling(true);
                post({ type: 'replayDownloadCancel' });
                showToast(ts('正在取消下载…'));
              }}
            >
              {ts('取消下载')}
            </button>
          ) : null}
          <button
            type="button"
            className="v2-btn primary"
            disabled={isRunning}
            onClick={startDownload}
          >
            {isRunning ? ts('下载中…') : ts('开始下载')}
          </button>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(downloadResultMessages?.length)}
        onClose={closeDownloadResultMessages}
        closedby="any"
        size="narrow"
        label={ts('下载完成')}
      >
        <div className="v2-modal-head">
          <b>{ts('下载完成')}</b>
          <button
            type="button"
            className="v2-icon-btn"
            onClick={closeDownloadResultMessages}
            aria-label={ts('关闭')}
          >
            <CloseIcon />
          </button>
        </div>
        <div style={{ padding: '16px 18px', display: 'grid', gap: 7, fontSize: 13 }}>
          {(downloadResultMessages ?? []).map((m, idx) => (
            <div key={idx}>{m}</div>
          ))}
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn primary" onClick={closeDownloadResultMessages}>
            {ts('关闭')}
          </button>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(libraryResultModal)}
        onClose={() => setLibraryResult(null)}
        closedby="any"
        size="narrow"
        label={
          libraryResultModal?.needsConfirmation
            ? ts('这些回放解析不出结算帧')
            : ts('回放库操作结果')
        }
      >
        <div className="v2-modal-head">
          <b>
            {libraryResultModal?.needsConfirmation
              ? ts('这些回放解析不出结算帧')
              : ts('回放库操作结果')}
          </b>
          <button
            type="button"
            className="v2-icon-btn"
            onClick={() => setLibraryResult(null)}
            aria-label={ts('关闭')}
          >
            <CloseIcon />
          </button>
        </div>
        {libraryResultModal?.needsConfirmation && libraryResultModal.pendingIds?.length ? (
          <>
            <div style={{ padding: '16px 18px' }}>
              <p style={{ fontSize: 13, color: 'var(--gp-text-sub)', lineHeight: 1.75, margin: '0 0 12px' }}>
                {ts('本工具读不出它们的结算帧（工具自带的协议版本可能比游戏旧）。如果游戏也读不出来，')}
                <strong style={{ color: '#fca5a5' }}>
                  {ts('游戏在「本地回放」列表里遇到这种目录会把它整个删掉')}
                </strong>
                {ts('。确认要继续放回，就点下面的按钮；库里的副本无论如何都会保留。')}
              </p>
              <p style={{ fontSize: 12, color: 'var(--gp-text-muted)', margin: 0, wordBreak: 'break-all' }}>
                {libraryResultModal.pendingIds.join('\n')}
              </p>
            </div>
            <div className="v2-modal-foot">
              <span className="v2-top-spacer" />
              <button type="button" className="v2-btn ghost" onClick={() => setLibraryResult(null)}>
                {ts('取消')}
              </button>
              <button
                type="button"
                className="v2-btn primary"
                onClick={() => {
                  const ids = libraryResultModal.pendingIds ?? [];
                  setLibraryResult(null);
                  post({ type: 'libraryRestore', ids, allowUnparseable: true });
                }}
              >
                {ts(`仍要放回（${libraryResultModal.pendingIds.length} 份）`)}
              </button>
            </div>
          </>
        ) : (
          <>
            <div style={{ padding: '16px 18px', display: 'grid', gap: 7, fontSize: 12.5, lineHeight: 1.65 }}>
              {(libraryResultModal?.messages ?? []).map((m, idx) => (
                <div key={idx}>{m}</div>
              ))}
            </div>
            <div className="v2-modal-foot">
              <span className="v2-top-spacer" />
              <button type="button" className="v2-btn primary" onClick={() => setLibraryResult(null)}>
                {ts('关闭')}
              </button>
            </div>
          </>
        )}
      </Dialog>
    </>
  );
}
