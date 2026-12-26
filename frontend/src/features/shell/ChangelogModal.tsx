import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import { MarkdownView } from '@/ui/MarkdownView';
import { CloseIcon, RefreshIcon } from '@/ui/icons';
import { splitChangelogSections } from './changelogSections';

/** Number of latest release sections rendered synchronously on Frame 0 (~12 KB, fills 2x viewport). */
const INITIAL_SECTIONS = 4;
/** Number of historical release sections hydrated per subsequent animation frame. */
const SECTIONS_PER_FRAME = 4;

function formatSourceText(src: string | undefined, ts: (s: string) => string): string {
  if (src === 'github') return ts('来源：GitHub 仓库最新 CHANGELOG.md');
  if (src === 'package') return ts('来源：本次下载的加载器发布包');
  if (src === 'bundled') return ts('来源：程序内置版本（可点右侧刷新获取最新）');
  return ts('离线模式下暂未读取到远端日志');
}

const ProgressiveChangelogPane = memo(function ProgressiveChangelogPane({
  markdown,
  active,
  emptyText,
}: {
  markdown: string;
  active: boolean;
  emptyText: string;
}) {
  const { ts } = useI18n();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sections = useMemo(() => splitChangelogSections(markdown), [markdown]);
  const [renderedCount, setRenderedCount] = useState(() =>
    Math.min(INITIAL_SECTIONS, sections.length),
  );

  // Reset rendered window cleanly when markdown content actually changes
  useEffect(() => {
    setRenderedCount(Math.min(INITIAL_SECTIONS, sections.length));
  }, [sections]);

  // Incrementally hydrate remaining historical sections across frames when this tab is active,
  // keeping each frame well under the 50 ms INP budget without blocking modal open or tab switching.
  useEffect(() => {
    if (!active || renderedCount >= sections.length) return;
    const rafId = requestAnimationFrame(() => {
      setRenderedCount((prev) => Math.min(sections.length, prev + SECTIONS_PER_FRAME));
    });
    return () => cancelAnimationFrame(rafId);
  }, [active, renderedCount, sections.length]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el || renderedCount >= sections.length) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 480) {
      setRenderedCount((prev) => Math.min(sections.length, prev + SECTIONS_PER_FRAME * 2));
    }
  };

  return (
    <div
      ref={scrollRef}
      role="tabpanel"
      className="v2-cl-scroll"
      hidden={!active}
      aria-hidden={!active}
      onScroll={handleScroll}
    >
      {sections.length > 0 ? (
        <div className="v2-cl-sections">
          {sections.slice(0, renderedCount).map((sec, idx) => (
            <div
              key={sec.key}
              className={idx >= INITIAL_SECTIONS ? 'v2-cl-section is-deferred' : 'v2-cl-section'}
            >
              <MarkdownView markdown={sec.markdown} />
            </div>
          ))}
          {renderedCount < sections.length ? (
            <div className="v2-cl-hydrating" aria-live="polite">
              {ts('正在展开更早版本记录')} ({renderedCount} / {sections.length})…
            </div>
          ) : null}
        </div>
      ) : (
        <p className="v2-cl-empty">{emptyText}</p>
      )}
    </div>
  );
});

export function ChangelogModal() {
  const { ts } = useI18n();
  const { open, payload, activeTab } = useAppStore((s) => s.changelogModal);
  const setChangelogTab = useAppStore((s) => s.setChangelogTab);
  const closeChangelogModal = useAppStore((s) => s.closeChangelogModal);
  const librarySettings = useAppStore((s) => s.librarySettings);
  const titleId = useId();

  // Keep both tabs mounted after first activation while the modal is open so switching between
  // Toys and CesiumLoader changelogs is instantaneous (< 1 ms) and preserves scroll positions.
  const [activatedTabs, setActivatedTabs] = useState<{ app: boolean; loader: boolean }>({
    app: false,
    loader: false,
  });

  useEffect(() => {
    if (!open) return;
    setActivatedTabs((prev) =>
      prev[activeTab] ? prev : { ...prev, [activeTab]: true },
    );
  }, [open, activeTab]);

  const autoPopupEnabled =
    librarySettings?.autoChangelogPopup ?? payload?.autoChangelogPopup ?? true;

  const isApp = activeTab === 'app';
  const appMarkdown = payload?.appMarkdown ?? '';
  const loaderMarkdown = payload?.loaderMarkdown ?? '';
  const source = isApp ? payload?.appSource : payload?.loaderSource;
  const appVer = payload?.appTargetVersion || payload?.appCurrentVersion || '—';
  const loaderBase =
    payload?.loaderTargetVersion ||
    payload?.loaderCurrentVersion ||
    payload?.loaderEmbeddedVersion ||
    '';
  const loaderVer = loaderBase ? `v${loaderBase}` : ts('未安装');

  return (
    <Dialog
      open={open}
      onClose={closeChangelogModal}
      closedby="any"
      className="changelog-wide"
      labelledBy={titleId}
    >
      <div className="v2-modal-head v2-cl-head">
        <div className="v2-cl-title-wrap">
          <h1 id={titleId}>{ts('更新日志')}</h1>
          <div className="v2-cl-pills">
            <span className="v2-cl-pill">
              <span className="k">{ts('工具箱')}</span>
              <b>v{appVer}</b>
            </span>
            <span className="v2-cl-pill">
              <span className="k">{ts('加载器')}</span>
              <b>{loaderVer}</b>
            </span>
          </div>
        </div>
        <button
          type="button"
          className="v2-icon-btn"
          aria-label={ts('关闭')}
          onClick={closeChangelogModal}
        >
          <CloseIcon />
        </button>
      </div>

      <div className="v2-cl-toolbar">
        <div className="v2-tabs v2-cl-tabs" role="tablist" aria-label={ts('更新日志切换')}>
          <button
            type="button"
            role="tab"
            aria-selected={isApp}
            className={`changelog-tab${isApp ? ' is-active on' : ''}`}
            onClick={() => setChangelogTab('app')}
          >
            {ts('AstralParty.Toys 工具箱')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!isApp}
            className={`changelog-tab${!isApp ? ' is-active on' : ''}`}
            onClick={() => setChangelogTab('loader')}
          >
            {ts('CesiumLoader 加载器')}
          </button>
        </div>
        <div className="v2-cl-meta">
          <span className="v2-cl-source">{formatSourceText(source, ts)}</span>
          <button
            type="button"
            className="v2-btn line sm v2-cl-refresh"
            onClick={() => {
              post({ type: 'changelogGet' });
              post({ type: 'loaderChangelogGet', fresh: true });
            }}
          >
            <RefreshIcon />
            <span>{ts('刷新')}</span>
          </button>
        </div>
      </div>

      {open && (activatedTabs.app || isApp) ? (
        <ProgressiveChangelogPane
          markdown={appMarkdown}
          active={isApp}
          emptyText={ts('暂未读取到工具箱更新日志。')}
        />
      ) : null}
      {open && (activatedTabs.loader || !isApp) ? (
        <ProgressiveChangelogPane
          markdown={loaderMarkdown}
          active={!isApp}
          emptyText={ts('暂未读取到加载器更新日志，可点击「刷新」尝试从 GitHub 获取。')}
        />
      ) : null}

      <div className="v2-modal-foot v2-cl-foot">
        <label className="v2-check v2-cl-never">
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
