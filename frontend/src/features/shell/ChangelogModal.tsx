import { useId } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import { MarkdownView } from '@/ui/MarkdownView';
import { CloseIcon } from '@/ui/icons';

export function ChangelogModal() {
  const { ts } = useI18n();
  const { open, payload, activeTab } = useAppStore((s) => s.changelogModal);
  const setChangelogTab = useAppStore((s) => s.setChangelogTab);
  const closeChangelogModal = useAppStore((s) => s.closeChangelogModal);
  const librarySettings = useAppStore((s) => s.librarySettings);
  const titleId = useId();

  const autoPopupEnabled =
    librarySettings?.autoChangelogPopup ?? payload?.autoChangelogPopup ?? true;

  const isApp = activeTab === 'app';
  const markdown = isApp ? payload?.appMarkdown ?? '' : payload?.loaderMarkdown ?? '';
  const source = isApp ? payload?.appSource : payload?.loaderSource;
  const currentVersion = isApp
    ? payload?.appCurrentVersion || '—'
    : payload?.loaderCurrentVersion || payload?.loaderEmbeddedVersion || '—';

  return (
    <Dialog open={open} onClose={closeChangelogModal} closedby="any" size="wide" labelledBy={titleId}>
      <div className="v2-modal-head">
        <h1 id={titleId}>{ts('更新日志')}</h1>
        <span className="v2-tag">v{currentVersion}</span>
        {source ? <span className="v2-tag blue">{source}</span> : null}
        <button
          type="button"
          className="v2-icon-btn"
          aria-label={ts('关闭')}
          onClick={closeChangelogModal}
        >
          <CloseIcon />
        </button>
      </div>

      <div className="v2-tabs" style={{ padding: '0 18px' }}>
        <button
          type="button"
          className={activeTab === 'app' ? 'on' : ''}
          onClick={() => setChangelogTab('app')}
        >
          {ts('AstralParty.Toys 工具箱')}
        </button>
        <button
          type="button"
          className={activeTab === 'loader' ? 'on' : ''}
          onClick={() => setChangelogTab('loader')}
        >
          {ts('CesiumLoader 加载器')}
        </button>
      </div>

      <div className="v2-modal-body" style={{ minHeight: '280px' }}>
        {markdown ? (
          <MarkdownView markdown={markdown} />
        ) : (
          <div className="v2-empty">{ts('暂无更新日志内容')}</div>
        )}
      </div>

      <div className="v2-modal-foot">
        <label className="v2-check">
          <input
            type="checkbox"
            checked={autoPopupEnabled}
            onChange={(e) => post({ type: 'setAutoChangelogPopup', enabled: e.target.checked })}
          />
          <span>{ts('有新版本或更新完成后自动弹出')}</span>
        </label>
        <span className="v2-top-spacer" />
        <button type="button" className="v2-btn primary" onClick={closeChangelogModal}>
          {ts('关闭')}
        </button>
      </div>
    </Dialog>
  );
}
