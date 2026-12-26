import { useId } from 'react';
import { AlertTriangle } from 'lucide-react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { Dialog } from '@/ui/Dialog';
import { CloseIcon } from '@/ui/icons';
import { useModsStore } from './modsStore';
import styles from './ModsPage.module.css';

export function LoaderGameRunningDialog() {
  const { ts } = useI18n();
  const warning = useModsStore((s) => s.gameRunningWarning);
  const setGameRunningWarning = useModsStore((s) => s.setGameRunningWarning);
  const titleId = useId();

  const close = () => {
    setGameRunningWarning(null);
    post({ type: 'modStatus' });
  };

  const handleRetry = () => {
    if (!warning) return;
    const { onRetry, retryCommand } = warning;
    setGameRunningWarning(null);
    if (onRetry) {
      onRetry();
    } else if (retryCommand && typeof retryCommand.type === 'string') {
      post(retryCommand as Parameters<typeof post>[0]);
    }
  };

  const actionLabel = ts(warning?.actionLabel || '更新加载器');

  return (
    <Dialog
      open={Boolean(warning)}
      onClose={close}
      closedby="any"
      size="narrow"
      labelledBy={titleId}
    >
      <div className="v2-modal-head">
        <b id={titleId} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <AlertTriangle
            size={18}
            strokeWidth={2}
            aria-hidden="true"
            style={{ color: 'var(--gp-gold, #f59e0b)', flexShrink: 0 }}
          />
          {ts('游戏正在运行，请先退出游戏')}
        </b>
        <button
          type="button"
          className="v2-icon-btn"
          onClick={close}
          aria-label={ts('关闭')}
        >
          <CloseIcon />
        </button>
      </div>
      <div className={styles.cfgForm}>
        <p className={styles.cfgHint} style={{ margin: 0, color: 'var(--text-primary, inherit)', fontWeight: 500 }}>
          {warning?.message
            ? ts(warning.message)
            : ts(`检测到游戏进程仍在运行，无法直接${actionLabel}。`)}
        </p>
        <ul className="v2-confirm-lines" style={{ margin: 0 }}>
          <li>{ts('游戏运行期间会占用 version.dll 与 CesiumLoader.dll，直接覆盖会被系统拒绝。')}</li>
          <li>{ts('请先完全退出游戏（确认后台无游戏进程），再点击下方按钮继续。')}</li>
        </ul>
      </div>
      <div className="v2-modal-foot">
        <span className="v2-top-spacer" />
        <button type="button" className="v2-btn ghost" autoFocus onClick={close}>
          {ts('取消')}
        </button>
        {warning?.onRetry || warning?.retryCommand ? (
          <button type="button" className="v2-btn primary" onClick={handleRetry}>
            {ts(`我已退出，继续${actionLabel}`)}
          </button>
        ) : null}
      </div>
    </Dialog>
  );
}
