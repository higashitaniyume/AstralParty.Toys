import { useEffect, useRef, useState } from 'react';
import { post } from '@/bridge/host';
import { useAppStore } from '@/stores/appStore';
import { useTargetGuard } from '@/hooks/useTargetGuard';
import { TargetGuardNotice } from '@/ui/TargetGuardNotice';
import { Dialog } from '@/ui/Dialog';
import {
  ChevronDownIcon,
  CloseIcon,
  DownloadIcon,
  InfoIcon,
  MoreHorizontalIcon,
  PlayingCardsIcon,
  ShieldIcon,
  SlidersIcon,
  TrashIcon,
  UploadIcon,
} from '@/ui/icons';
import { fmtBytes, SkinsFrameHead } from './skinsHelpers';
import { useSkinsStore } from './skinsStore';
import styles from './SkinsLegacy.module.css';
import sharedStyles from './SkinsLayout.module.css';

const PHASE_LABELS: Record<string, string> = {
  import: '正在导入并应用',
  enable: '正在启用',
  disable: '正在停用',
  delete: '正在删除',
  apply: '正在应用',
  restore: '正在还原官方资源',
  done: '操作完成',
  cancelled: '已取消并还原',
};

export function SkinsResourceTab({ onManageGames }: { onManageGames: () => void }) {
  const { isUnsupported } = useTargetGuard();
  const openContextMenu = useAppStore((s) => s.openContextMenu);
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);

  const status = useSkinsStore((s) => s.resourceStatus);
  const progress = useSkinsStore((s) => s.resourceProgress);
  const op = useSkinsStore((s) => s.resourceOp);
  const paused = useSkinsStore((s) => s.resourcePaused);
  const logs = useSkinsStore((s) => s.resourceLogs);
  const rmlNoticeOpen = useSkinsStore((s) => s.rmlNoticeOpen);
  const dismissResourceLog = useSkinsStore((s) => s.dismissResourceLog);
  const setRmlNoticeOpen = useSkinsStore((s) => s.setRmlNoticeOpen);
  const openExportMetaModal = useSkinsStore((s) => s.openExportMetaModal);
  const startCpBundleScanResourceMod = useSkinsStore((s) => s.startCpBundleScanResourceMod);

  const logElRef = useRef<HTMLTextAreaElement>(null);
  const resultsElRef = useRef<HTMLDetailsElement>(null);
  const lastSeenAppliedAtRef = useRef<string | undefined>(undefined);
  const [resultsOpen, setResultsOpen] = useState(false);

  useEffect(() => {
    if (logElRef.current) {
      logElRef.current.scrollTop = logElRef.current.scrollHeight;
    }
  }, [logs.length]);

  const appliedAtKey = status?.appliedAt ? String(status.appliedAt) : '';
  const hasIssues = Boolean(
    status && ((status.appliedErrors ?? 0) > 0 || (status.appliedWarnings ?? 0) > 0),
  );
  useEffect(() => {
    if (appliedAtKey && appliedAtKey !== lastSeenAppliedAtRef.current) {
      lastSeenAppliedAtRef.current = appliedAtKey;
      if (hasIssues) {
        setResultsOpen(true);
      }
    }
  }, [appliedAtKey, hasIssues]);

  if (isUnsupported('resourceMods')) {
    return (
      <>
        <SkinsFrameHead onManageGames={onManageGames} />
        <TargetGuardNotice />
      </>
    );
  }

  const s = status || {};
  const mods = s.mods || [];
  const running = Boolean(progress && !['done', 'cancelled'].includes(progress.phase || ''));
  const opRunning = Boolean(op && op.active && !running);
  const busy = running || opRunning;
  const canApply =
    Boolean(s.catalogAvailable) &&
    !s.gameRunning &&
    mods.some((m) => m.enabled && (m.matchedBundles ?? 0) > 0) &&
    !busy;
  const canRestore = Boolean(s.appliedVersion) && !s.gameRunning && !busy;
  const phase = progress
    ? PHASE_LABELS[progress.phase || ''] || '处理中'
    : opRunning
      ? op?.title || '处理中'
      : '';
  const finished = Boolean(progress && !running);
  const hasLog = logs.length > 0;
  const logValue = hasLog
    ? logs.join('\n')
    : progress?.task || progress?.detail || op?.title || '等待日志…';
  const msgs = s.appliedMessages || [];

  const confirmCancel = () => {
    openConfirmDelete({
      title: '取消并还原？',
      okLabel: '取消并还原',
      lines: [
        '停止当前操作，并把游戏资源恢复到操作前的状态',
        '已经解压的临时文件会被删除',
      ],
      onConfirm: () => post({ type: 'resourceModsCancel' }),
    });
  };

  return (
    <>
      <SkinsFrameHead
        onManageGames={onManageGames}
        gamePickerDisabled={running}
        action={
          <button
            type="button"
            className={`v2-btn ${s.needsApply ? 'line' : 'primary'}`}
            disabled={busy}
            onClick={() => post({ type: 'resourceModsImport' })}
          >
            <UploadIcon />
            导入 Bundle 包
          </button>
        }
      />

      {s.catalogError ? (
        <div className="v2-notice">
          <InfoIcon />
          <span>{s.catalogError}</span>
        </div>
      ) : null}

      {s.catalogNotice ? (
        <div
          className="v2-notice"
          role={s.catalogNoticeSeverity === 'warn' ? 'alert' : 'status'}
        >
          <InfoIcon />
          <span>{s.catalogNotice}</span>
        </div>
      ) : null}

      {s.gameRunning ? (
        <div className="v2-notice">
          <InfoIcon />
          <span>游戏正在运行：要先关掉游戏，才能应用或还原资源包</span>
        </div>
      ) : null}

      {s.needsApply && !busy ? (
        <div className="v2-notice">
          <InfoIcon />
          <span style={{ flex: 1 }}>有未应用的更改，点「应用」后才会写入游戏</span>
          <button
            type="button"
            className="v2-btn primary"
            disabled={!canApply}
            onClick={() => post({ type: 'resourceModsApply' })}
          >
            应用
          </button>
        </div>
      ) : null}

      {progress && running ? (
        <div className="v2-card" style={{ padding: '14px 18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ flex: 1 }}>
              <b style={{ fontWeight: 600 }}>
                {phase}
                {progress.task ? ` · ${progress.task}` : ''}
              </b>{' '}
              <span className="v2-muted">
                {progress.paused ? '已暂停 · ' : ''}
                {progress.percent || 0}%
              </span>
              <br />
              <span className="v2-muted">{progress.detail || '准备中…'}</span>
            </div>
            {progress.canPause !== false ? (
              <button
                type="button"
                className="v2-btn ghost"
                onClick={() => post({ type: 'resourceModsPause', paused: !paused })}
              >
                {progress.paused || paused ? '继续' : '暂停'}
              </button>
            ) : null}
            {progress.canCancel !== false ? (
              <button type="button" className="v2-btn ghost" onClick={confirmCancel}>
                取消并还原
              </button>
            ) : null}
          </div>
          <div className="v2-bar" style={{ maxWidth: 'none', marginTop: 8 }}>
            <div style={{ width: `${progress.percent || 0}%` }} />
          </div>
        </div>
      ) : null}

      {opRunning ? (
        <div className="v2-card" style={{ padding: '14px 18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ flex: 1 }}>
              <b style={{ fontWeight: 600 }}>
                {op?.title || '处理中'} {op?.percent != null ? `${op.percent}%` : ''}
              </b>
              <br />
              <span className="v2-muted">{op?.detail || '准备中…'}</span>
            </div>
            {op?.canCancel ? (
              <button type="button" className="v2-btn ghost" onClick={confirmCancel}>
                取消并还原
              </button>
            ) : null}
          </div>
          <div className="v2-bar" style={{ maxWidth: 'none', marginTop: 8 }}>
            <div style={{ width: `${op?.percent ?? 5}%` }} />
          </div>
        </div>
      ) : null}

      <div className="v2-card">
        <div className="v2-row">
          <span className="k">状态</span>
          <span className="v">
            {s.catalogError ? (
              <span className="v2-muted">资源目录读取失败</span>
            ) : (
              `资源目录 ${s.catalogVersion || '—'} · ${s.appliedVersion ? `已应用 ${s.appliedRedirects ?? 0} 条` : '尚未应用'}`
            )}{' '}
            {(s.appliedErrors ?? 0) > 0 ? (
              <button
                type="button"
                className={`v2-badge warn ${styles.v2BadgeBtn}`}
                onClick={() => {
                  setResultsOpen(true);
                  resultsElRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }}
              >
                {s.appliedErrors} 条未生效
              </button>
            ) : (s.appliedWarnings ?? 0) > 0 ? (
              <button
                type="button"
                className={`v2-badge warn ${styles.v2BadgeBtn}`}
                onClick={() => {
                  setResultsOpen(true);
                  resultsElRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }}
              >
                {s.appliedWarnings} 条警告
              </button>
            ) : null}
          </span>
        </div>

        {mods.length ? (
          mods.map((m) => (
            <div key={m.id} className={`v2-mod ${m.enabled ? '' : 'off'}`}>
              <div className="body">
                <div className="name">
                  {m.name}
                  <span className="v2-tag">{fmtBytes(m.size)}</span>
                  {m.version ? <span className="v2-tag">v{m.version}</span> : null}
                  {m.hasResourceJson ? (
                    <span className="v2-badge" title="已包含市场识别清单 resource.json">
                      resource.json
                    </span>
                  ) : (
                    <span className="v2-badge warn" title="尚未包含 resource.json，点「编辑信息」或「导出」即可补齐">
                      未含 resource.json
                    </span>
                  )}
                  {m.license ? (
                    <span className="v2-tag blue" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <ShieldIcon size={12} />
                      {m.license}
                      {m.hasLicenseText ? ' · 含全文' : ''}
                    </span>
                  ) : null}
                  {(m.unmatchedBundles ?? 0) > 0 ? (
                    <span
                      className="v2-badge warn"
                      title={(m.unmatchedNames || []).join('\n')}
                    >
                      {m.unmatchedBundles} 个未匹配
                    </span>
                  ) : null}
                  {m.hasMojibakeNames ? (
                    <span className="v2-badge warn" title="压缩包里的文件名有乱码">
                      文件名乱码
                    </span>
                  ) : null}
                </div>
                <div className="desc">
                  {m.matchedBundles || 0} / {m.bundleCount || 0} 个资源匹配当前游戏
                  {m.author ? ` · 作者 ${m.author}` : ''}
                  {m.summary ? ` · ${m.summary}` : ''}
                </div>
              </div>
              <button
                type="button"
                className="v2-btn line"
                style={{ height: 30, fontSize: 12 }}
                disabled={busy}
                onClick={() =>
                  openExportMetaModal('rml_bundle', m.id, `编辑 Bundle 包信息「${m.name}」`, 'edit_bundle')
                }
              >
                <SlidersIcon size={14} />
                编辑信息
              </button>
              <button
                type="button"
                className="v2-btn line"
                style={{ height: 30, fontSize: 12 }}
                disabled={busy}
                onClick={() =>
                  openExportMetaModal('rml_bundle', m.id, `导出 Bundle 资源包「${m.name}」`)
                }
              >
                <DownloadIcon size={14} />
                导出 ZIP
              </button>
              <button
                type="button"
                className="v2-icon-btn"
                title="更多"
                aria-label={`${m.name} 更多操作`}
                onClick={(e) =>
                  openContextMenu(e.currentTarget, [
                    {
                      label: '编辑信息与许可证…',
                      icon: <SlidersIcon />,
                      disabled: busy,
                      onSelect: () =>
                        openExportMetaModal(
                          'rml_bundle',
                          m.id,
                          `编辑 Bundle 包信息「${m.name}」`,
                          'edit_bundle',
                        ),
                    },
                    {
                      label: '导出 ZIP（含 resource.json）…',
                      icon: <DownloadIcon />,
                      disabled: busy,
                      onSelect: () =>
                        openExportMetaModal('rml_bundle', m.id, `导出 Bundle 资源包「${m.name}」`),
                    },
                    {
                      label: '转为 Content Patcher 内容包…',
                      icon: <PlayingCardsIcon />,
                      disabled: busy,
                      onSelect: () => startCpBundleScanResourceMod(m.id, m.name),
                    },
                    { type: 'separator' },
                    {
                      label: '删除 Bundle 包…',
                      icon: <TrashIcon />,
                      disabled: running,
                      onSelect: () =>
                        openConfirmDelete({
                          title: `删除 Bundle 资源包「${m.name}」？`,
                          lines: [
                            `会删除导入的 Bundle 包文件（${fmtBytes(m.size)}），之后只能重新导入`,
                            m.enabled
                              ? '它现在是开启状态。删除后点一次「应用」，游戏才会撤掉它的修改'
                              : '',
                          ].filter(Boolean),
                          onConfirm: () =>
                            post({ type: 'resourceModsDelete', id: m.id, name: m.name }),
                        }),
                    },
                  ])
                }
              >
                <MoreHorizontalIcon />
              </button>
              <label className="v2-switch">
                <input
                  type="checkbox"
                  checked={Boolean(m.enabled)}
                  disabled={busy}
                  aria-label={`启用 ${m.name}`}
                  onChange={(e) =>
                    post({
                      type: 'resourceModsToggle',
                      id: m.id,
                      enabled: e.target.checked,
                      name: m.name,
                    })
                  }
                />
                <span />
              </label>
            </div>
          ))
        ) : (
          <div className="v2-empty">还没有 Bundle 资源包。点「导入 Bundle 包」添加仅含 .bundle 或带 prism-pack.json / resource.json 的 ZIP。</div>
        )}
      </div>

      {msgs.length ? (
        <details
          ref={resultsElRef}
          className="v2-card"
          open={resultsOpen}
          onToggle={(e) => setResultsOpen(e.currentTarget.open)}
        >
          <summary>
            <div className="t">
              <b>应用结果</b>
              <small>
                {s.appliedErrors || 0} 条未生效 / {s.appliedWarnings || 0} 条警告
              </small>
            </div>
            <ChevronDownIcon />
          </summary>
          <pre className={styles.v2Log}>{msgs.join('\n')}</pre>
        </details>
      ) : null}

      {busy || hasLog ? (
        <div className="v2-card" style={{ padding: '14px 18px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <b style={{ fontWeight: 600 }}>操作日志</b>
              <span className="v2-muted" style={{ marginLeft: 8 }}>
                {busy ? phase : finished ? phase : '最近一次操作'} · {logs.length} 条
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {hasLog ? (
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={() => {
                    try {
                      void navigator.clipboard.writeText(logValue);
                    } catch {
                      /* ignore */
                    }
                  }}
                >
                  复制日志
                </button>
              ) : null}
              {!busy ? (
                <button type="button" className="v2-btn ghost" onClick={dismissResourceLog}>
                  关闭日志
                </button>
              ) : null}
            </div>
          </div>
          <textarea
            ref={logElRef}
            className={sharedStyles.v2LogInput}
            readOnly
            rows={10}
            aria-label="资源模组操作日志"
            spellCheck={false}
            value={logValue}
          />
        </div>
      ) : null}

      <details className="v2-card">
        <summary>
          <div className="t">
            <b>更多</b>
            <small>应用、还原官方资源、打开目录</small>
          </div>
          <ChevronDownIcon />
        </summary>
        <div className="v2-adv">
          <div className="v2-row">
            <span className="n">应用</span>
            <span className="d">把开着的资源包写入游戏</span>
            <button
              type="button"
              className="v2-btn line"
              disabled={!canApply}
              onClick={() => post({ type: 'resourceModsApply' })}
            >
              应用
            </button>
          </div>
          <div className="v2-row">
            <span className="n">还原官方资源</span>
            <span className="d">撤销资源包对游戏文件的全部修改</span>
            <button
              type="button"
              className="v2-btn line"
              disabled={!canRestore}
              onClick={() =>
                openConfirmDelete({
                  title: '还原官方资源？',
                  okLabel: '还原',
                  lines: [
                    '撤销所有资源包对游戏文件的修改',
                    '资源包本身不会删除，之后可以重新应用',
                  ],
                  onConfirm: () => post({ type: 'resourceModsRestore' }),
                })
              }
            >
              还原
            </button>
          </div>
          <div className="v2-row">
            <span className="n">打开目录</span>
            <span className="d">资源包存放的位置</span>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => post({ type: 'resourceModsOpenFolder' })}
            >
              打开
            </button>
          </div>
          <div className="v2-row">
            <span className="n">刷新</span>
            <span className="d">重新读取资源包状态</span>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => post({ type: 'resourceModsStatus' })}
            >
              刷新
            </button>
          </div>
        </div>
      </details>

      {/* First-time Prism disclaimer */}
      <Dialog
        open={rmlNoticeOpen}
        onClose={() => {
          try {
            window.localStorage.setItem('rmlInstallerNoticeSeen.v1', '1');
          } catch {
            /* ignore */
          }
          setRmlNoticeOpen(false);
        }}
        label="Bundle 资源包安装器"
      >
        <div className="v2-modal-head">
          <b>Bundle 资源包安装器</b>
          <button
            type="button"
            className="v2-icon-btn"
            onClick={() => {
              try {
                window.localStorage.setItem('rmlInstallerNoticeSeen.v1', '1');
              } catch {
                /* ignore */
              }
              setRmlNoticeOpen(false);
            }}
            aria-label="关闭"
          >
            <CloseIcon />
          </button>
        </div>
        <div style={{ padding: '16px 18px', fontSize: 13, lineHeight: 1.65 }}>
          <p style={{ margin: '0 0 10px' }}>
            本页面由 <strong>Prism Bundle 引擎（AstralParty.Toys.AssetEngine）</strong> 驱动，支持纯 <code>.bundle</code> 资源包、<code>prism-pack.json</code> 与传统 RML 格式资源包，可导入编辑信息并导出含 <code>resource.json</code> 与许可证的市场兼容包。
          </p>
          <p style={{ margin: '0 0 10px' }}>
            项目仓库：{' '}
            <button
              type="button"
              className="link-btn"
              onClick={() =>
                post({
                  type: 'openBrowser',
                  url: 'https://github.com/higashitaniyume/AstralParty.Toys',
                })
              }
            >
              AstralParty.Toys
            </button>
          </p>
          <p style={{ margin: 0 }}>
            模组内容与版权归各模组作者所有。如有侵权，请联系删除。
          </p>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button
            type="button"
            className="v2-btn primary"
            onClick={() => {
              try {
                window.localStorage.setItem('rmlInstallerNoticeSeen.v1', '1');
              } catch {
                /* ignore */
              }
              setRmlNoticeOpen(false);
            }}
          >
            我已了解
          </button>
        </div>
      </Dialog>
    </>
  );
}
