import { useEffect, useId, useState } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { Dialog } from '@/ui/Dialog';
import { CloseIcon, FolderIcon, InfoIcon, RefreshIcon, TrashIcon } from '@/ui/icons';
import { useSettingsStore } from './settingsStore';

function fmtBytes(bytes = 0): string {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)} ${units[i]}`;
}

export function SettingsStorageTab({ onGoGameTab }: { onGoGameTab: () => void }) {
  const { ts } = useI18n();
  const cleanup = useSettingsStore((s) => s.cleanup);
  const cleanupLoading = useSettingsStore((s) => s.cleanupLoading);
  const cleanupSelected = useSettingsStore((s) => s.cleanupSelected);
  const cleanupRecycle = useSettingsStore((s) => s.cleanupRecycle);
  const migration = useSettingsStore((s) => s.migration);
  const migrationLoading = useSettingsStore((s) => s.migrationLoading);
  const migrationBusy = useSettingsStore((s) => s.migrationBusy);
  const migrationPicked = useSettingsStore((s) => s.migrationPicked);
  const migrationProgress = useSettingsStore((s) => s.migrationProgress);
  const migrationDone = useSettingsStore((s) => s.migrationDone);

  const requestStorageStatus = useSettingsStore((s) => s.requestStorageStatus);
  const setCleanupSelected = useSettingsStore((s) => s.setCleanupSelected);
  const setCleanupRecycle = useSettingsStore((s) => s.setCleanupRecycle);
  const setMigrationPicked = useSettingsStore((s) => s.setMigrationPicked);
  const setMigrationBusy = useSettingsStore((s) => s.setMigrationBusy);
  const clearMigrationResult = useSettingsStore((s) => s.clearMigrationResult);

  const [confirmCleanupOpen, setConfirmCleanupOpen] = useState(false);
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState(false);
  const [cancellingMig, setCancellingMig] = useState(false);

  const titleId = useId();

  useEffect(() => {
    if (!migration && !migrationLoading) {
      requestStorageStatus();
    }
  }, [migration, migrationLoading, requestStorageStatus]);

  const cleanupItems = cleanup?.items ?? [];
  const selectedCleanup = cleanupItems.filter((it) => it.safeToClean && cleanupSelected[it.id]);
  const selectedBytes = selectedCleanup.reduce((sum, it) => sum + (Number(it.bytes) || 0), 0);
  const selectedFiles = selectedCleanup.reduce((sum, it) => sum + (Number(it.fileCount) || 0), 0);

  const pct = Math.max(0, Math.min(100, Number(migrationProgress?.percent) || 0));
  const nonCancellable = ['switching', 'cleaning', 'rolling_back', 'done'].includes(
    String(migrationProgress?.stage ?? ''),
  );

  return (
    <>
      {/* Cleanup Card */}
      <div className="v2-card">
        <div className="v2-card-title">
          <span>{ts('C 盘旧缓存一键清理（推荐）')}</span>
          <button
            type="button"
            className="v2-btn ghost"
            disabled={cleanupLoading || migrationBusy}
            onClick={requestStorageStatus}
          >
            <RefreshIcon />
            {ts('重新检测')}
          </button>
        </div>

        {!cleanup ? (
          <div className="v2-row">
            <span className="v v2-muted">
              {ts(
                cleanupLoading
                  ? '正在扫描 C 盘旧版热更缓存与游戏目录状态…'
                  : '点击右上角「重新检测」开始扫描。',
              )}
            </span>
          </div>
        ) : !cleanup.available ? (
          <>
            <div className="v2-notice" style={{ margin: '12px 18px' }}>
              <InfoIcon />
              <span>{cleanup.error || ts('未能检测到游戏数据目录。')}</span>
            </div>
            <div className="v2-row">
              <span className="k">{ts('游戏目录')}</span>
              <span className="v v2-muted">{ts('添加游戏目录后可识别当前游戏版本并扫描旧缓存')}</span>
              <button type="button" className="v2-btn line" onClick={onGoGameTab}>
                {ts('前往游戏目录')}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="v2-row">
              <span className="k">{ts('检测结论')}</span>
              <span className="v" style={{ whiteSpace: 'normal' }}>
                {(cleanup.totalReclaimableBytes ?? 0) > 0 ? (
                  <>
                    <span className="v2-badge pink">
                      {ts('可释放')} {fmtBytes(cleanup.totalReclaimableBytes)}
                    </span>{' '}
                    <span style={{ marginLeft: '6px' }}>
                      {ts(
                        cleanup.cacheRedirectedToGameDir
                          ? '当前游戏已将热更新资源迁至游戏安装目录，以下旧版本残留可安全一键清理'
                          : '检测到可清理的旧版本残留索引 / 过期资源',
                      )}
                    </span>
                  </>
                ) : cleanup.cacheRedirectedToGameDir ? (
                  <>
                    <span className="v2-badge">{ts('已很干净')}</span>{' '}
                    <span style={{ marginLeft: '6px' }}>{ts('C 盘未检测到可清理的旧版本热更缓存')}</span>
                  </>
                ) : (
                  <>
                    <span className="v2-badge warn">{ts('待确认')}</span>{' '}
                    <span style={{ marginLeft: '6px' }}>
                      {ts('未检测到新版游戏目录重定向配置（如尚未在「游戏目录」添加最新版游戏，请先添加）')}
                    </span>
                  </>
                )}
              </span>
            </div>

            {cleanup.activeCatalogVersion ? (
              <div className="v2-row">
                <span className="k">{ts('受保护数据')}</span>
                <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                  {ts('自动保留当前版本')} <code>catalog_{cleanup.activeCatalogVersion}.*</code>、
                  {ts('游戏存档、BnSdk、回放与多开档案')}
                </span>
              </div>
            ) : null}

            {cleanup.gameAddressablesBundlesPath ? (
              <div className="v2-row">
                <span className="k">{ts('游戏目录缓存')}</span>
                <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                  <span className="mono" style={{ fontSize: '12px' }}>
                    {cleanup.gameAddressablesBundlesPath}
                  </span>
                  （{fmtBytes(cleanup.gameAddressablesBundlesBytes)}）
                </span>
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={() => post({ type: 'gameDataOpenGameBundles' })}
                >
                  {ts('打开')}
                </button>
              </div>
            ) : null}

            {cleanupItems.length ? (
              cleanupItems.map((it) => {
                const checked = Boolean(it.safeToClean && cleanupSelected[it.id]);
                const meta = [
                  fmtBytes(it.bytes),
                  `${it.fileCount || 0} ${ts('个文件')}`,
                  it.latestWriteTime ? `${ts('最后写入')} ${it.latestWriteTime}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <div key={it.id} className="v2-row" style={{ alignItems: 'flex-start' }}>
                    <span className="k" style={{ paddingTop: '2px' }}>
                      <label
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '8px',
                          cursor: it.safeToClean ? 'pointer' : 'not-allowed',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!it.safeToClean || migrationBusy}
                          onChange={(e) => setCleanupSelected(it.id, e.target.checked)}
                        />
                        <span>{it.title}</span>
                      </label>
                    </span>
                    <span className="v" style={{ whiteSpace: 'normal' }}>
                      <div>
                        <b>{meta}</b>
                      </div>
                      {it.description ? (
                        <div className="v2-muted" style={{ fontSize: '12px', marginTop: '2px' }}>
                          {it.description}
                        </div>
                      ) : null}
                      {it.blockedReason ? (
                        <div style={{ color: 'var(--gp-gold)', fontSize: '12px', marginTop: '4px' }}>
                          {it.blockedReason}
                        </div>
                      ) : null}
                    </span>
                  </div>
                );
              })
            ) : (
              <div className="v2-row">
                <span className="v v2-muted">{ts('没有发现需要清理的旧版本缓存或索引文件。')}</span>
              </div>
            )}

            {cleanup.gameRunning ? (
              <div className="v2-notice" style={{ margin: '10px 18px' }}>
                <InfoIcon />
                <span>{ts('检测到游戏正在运行，请先完全退出游戏后再执行清理。')}</span>
              </div>
            ) : null}

            {cleanupItems.some((i) => i.safeToClean) ? (
              <div className="v2-row">
                <span className="k">{ts('删除方式')}</span>
                <span className="v v2-muted">
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={cleanupRecycle}
                      disabled={migrationBusy}
                      onChange={(e) => setCleanupRecycle(e.target.checked)}
                    />
                    <span>{ts('放入回收站（勾选后不会立即释放 C 盘空间）')}</span>
                  </label>
                </span>
                <button
                  type="button"
                  className="v2-btn primary"
                  disabled={!selectedCleanup.length || cleanup.gameRunning || migrationBusy}
                  onClick={() => setConfirmCleanupOpen(true)}
                >
                  <TrashIcon />
                  {ts('一键清理已选项')}
                  {selectedCleanup.length ? `（${ts('释放')} ${fmtBytes(selectedBytes)}）` : ''}
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>

      {/* NTFS Junction Migration Card */}
      {!migration ? (
        <div className="v2-card" style={{ marginTop: '14px' }}>
          <div className="v2-card-title">
            <span>{ts('整目录迁移（NTFS 目录联接 · 进阶）')}</span>
            <button
              type="button"
              className="v2-btn ghost"
              disabled={migrationLoading}
              onClick={requestStorageStatus}
            >
              <RefreshIcon />
              {ts('重新检测')}
            </button>
          </div>
          <div className="v2-row">
            <span className="v v2-muted">
              {ts(migrationLoading ? '正在检测目录联接状态与可用磁盘…' : '点击「重新检测」读取当前状态。')}
            </span>
          </div>
        </div>
      ) : !migration.available ? (
        <div className="v2-card" style={{ marginTop: '14px' }}>
          <div className="v2-card-title">
            <span>{ts('整目录迁移（NTFS 目录联接 · 进阶）')}</span>
          </div>
          <div className="v2-notice" style={{ margin: '12px 18px' }}>
            <InfoIcon />
            <span>{migration.error || ts('未能检测到游戏数据目录。')}</span>
          </div>
        </div>
      ) : (
        <details className="v2-mini" style={{ marginTop: '14px' }} open={Boolean(migration.isMigrated)}>
          <summary>
            {migration.isMigrated
              ? ts('整目录迁移（NTFS 目录联接 · 已迁移）')
              : ts('进阶：整目录迁移到其他盘（NTFS 目录联接）—— 3.3.0+ 通常只需上方清理即可')}
          </summary>
          <div className="v2-card" style={{ marginTop: '10px' }}>
            <div className="v2-card-title">
              <span>{ts('整目录迁移（NTFS 目录联接 · 进阶）')}</span>
            </div>
            <div className="v2-row">
              <span className="k">{ts('联接状态')}</span>
              <span className="v" style={{ whiteSpace: 'normal' }}>
                {migration.isMigrated && migration.targetExists ? (
                  <>
                    <span className="v2-badge">{ts('已迁移')}</span>{' '}
                    <span>
                      {ts('已释放 C 盘')} <b>{fmtBytes(migration.totalBytes)}</b>（{migration.fileCount || 0} {ts('个文件')}）
                    </span>
                  </>
                ) : migration.isMigrated && !migration.targetExists ? (
                  <>
                    <span className="v2-badge warn">{ts('联接失效')}</span>{' '}
                    <span>{ts('原 C 盘入口指向的目标目录已不存在，请检查目标磁盘是否已断开')}</span>
                  </>
                ) : !migration.sourceExists ? (
                  <>
                    <span className="v2-badge off">{ts('未生成')}</span> <span>{ts('尚未检测到本地数据目录')}</span>
                  </>
                ) : (
                  <>
                    <span className="v2-badge off">{ts('未迁移')}</span>{' '}
                    <span>
                      {ts('当前 C 盘')} <code>{migration.company}</code> {ts('目录占用')}{' '}
                      <b>{fmtBytes(migration.totalBytes)}</b>（{migration.fileCount || 0} {ts('个文件')}）
                    </span>
                  </>
                )}
              </span>
            </div>

            <div className="v2-row">
              <span className="k">{ts('原 C 盘入口')}</span>
              <span className="v v2-muted mono" style={{ fontSize: '12px', whiteSpace: 'normal' }}>
                {migration.sourcePath}
              </span>
              <button
                type="button"
                className="v2-btn ghost"
                disabled={!migration.sourceExists}
                onClick={() => post({ type: 'gameDataMigrationOpenSource' })}
              >
                {ts('打开')}
              </button>
            </div>

            {migration.isMigrated && migration.targetPath ? (
              <div className="v2-row">
                <span className="k">{ts('实际存放位置')}</span>
                <span className="v mono" style={{ fontSize: '12px', whiteSpace: 'normal' }}>
                  {migration.targetPath}
                </span>
                <button
                  type="button"
                  className="v2-btn ghost"
                  disabled={!migration.targetExists}
                  onClick={() => post({ type: 'gameDataMigrationOpenTarget' })}
                >
                  {ts('打开')}
                </button>
              </div>
            ) : null}

            {!migration.isMigrated && migration.sourceExists ? (
              <>
                {(migration.drives ?? []).map((d) => (
                  <div key={d.root} className="v2-row">
                    <span className="k">{d.label}</span>
                    <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                      {ts('可用')} {fmtBytes(d.freeBytes)} · <span className="mono">{d.suggestedTarget}</span>
                    </span>
                    <button
                      type="button"
                      className="v2-btn line"
                      disabled={migration.gameRunning || migrationBusy}
                      onClick={() =>
                        post({ type: 'gameDataMigrationPreview', targetFolder: d.suggestedTarget })
                      }
                    >
                      {ts('迁移到')} {d.root.replace(/\\+$/, '')}
                    </button>
                  </div>
                ))}
                <div className="v2-row">
                  <span className="k">{ts('自定义目录')}</span>
                  <span className="v v2-muted">{ts('手动挑选任意本地 NTFS 盘中的空文件夹')}</span>
                  <button
                    type="button"
                    className="v2-btn line"
                    disabled={migration.gameRunning || migrationBusy}
                    onClick={() => post({ type: 'gameDataMigrationBrowse' })}
                  >
                    <FolderIcon />
                    {ts('选择文件夹…')}
                  </button>
                </div>
              </>
            ) : migration.isMigrated && migration.targetExists ? (
              <>
                <div className="v2-row">
                  <span className="k">{ts('更换存放位置')}</span>
                  <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                    {ts('将数据搬到其他盘或新目录，并自动更新 C 盘目录联接')}
                  </span>
                  <button
                    type="button"
                    className="v2-btn line"
                    disabled={migration.gameRunning || migrationBusy}
                    onClick={() => post({ type: 'gameDataMigrationBrowse' })}
                  >
                    <FolderIcon />
                    {ts('更换位置…')}
                  </button>
                </div>
                <div className="v2-row">
                  <span className="k">{ts('迁回 C 盘')}</span>
                  <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                    {ts('完整搬回 C 盘原位置并移除目录联接')}（C: {fmtBytes(migration.localLowFreeBytes)}）
                  </span>
                  <button
                    type="button"
                    className="v2-btn ghost"
                    disabled={migration.gameRunning || migrationBusy}
                    onClick={() => setConfirmRestoreOpen(true)}
                  >
                    {ts('一键迁回 C 盘')}
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </details>
      )}

      {/* Cleanup Confirm Dialog */}
      <Dialog
        open={confirmCleanupOpen}
        onClose={() => setConfirmCleanupOpen(false)}
        closedby="any"
        size="narrow"
        labelledBy={titleId}
      >
        <div className="v2-modal-head">
          <h1 id={titleId}>{ts('确认清理旧版本缓存？')}</h1>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label={ts('关闭')}
            onClick={() => setConfirmCleanupOpen(false)}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body" style={{ fontSize: '13px', lineHeight: 1.7 }}>
          <p className="v2-muted" style={{ marginTop: 0 }}>
            {ts(
              cleanupRecycle
                ? '本次将移入回收站以下旧版残留，不会影响当前版本资源、存档、BnSdk、回放与多开档案：'
                : '本次将永久删除以下旧版残留，不会影响当前版本资源、存档、BnSdk、回放与多开档案：',
            )}
          </p>
          <ul className="v2-confirm-lines">
            {selectedCleanup.map((it) => (
              <li key={it.id}>
                <b>{it.title}</b>（{fmtBytes(it.bytes)} · {it.fileCount || 0} {ts('个文件')}）
              </li>
            ))}
          </ul>
          <div style={{ marginTop: '10px' }}>
            <b>{ts('预计释放：')}</b>
            {fmtBytes(selectedBytes)}（{selectedFiles} {ts('个文件')}）
          </div>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={() => setConfirmCleanupOpen(false)}>
            {ts('取消')}
          </button>
          <button
            type="button"
            className="v2-btn primary"
            onClick={() => {
              setConfirmCleanupOpen(false);
              setMigrationBusy(true, { message: '正在清理旧缓存…', percent: 0 });
              post({
                type: 'gameDataCleanupRun',
                itemIds: selectedCleanup.map((i) => i.id),
                toRecycleBin: cleanupRecycle,
              });
            }}
          >
            <TrashIcon />
            {ts('立即清理')}
          </button>
        </div>
      </Dialog>

      {/* Migration Picked Preview Dialog */}
      <Dialog
        open={Boolean(migrationPicked)}
        onClose={() => setMigrationPicked(null)}
        closedby="any"
        size="narrow"
        label={ts('迁移确认')}
      >
        <div className="v2-modal-head">
          <h1>
            {migrationPicked?.ok
              ? ts(migration?.isMigrated ? '确认更换存放位置？' : '确认一键迁移游戏数据？')
              : ts('无法迁移到该位置')}
          </h1>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label={ts('关闭')}
            onClick={() => setMigrationPicked(null)}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body" style={{ fontSize: '13px', lineHeight: 1.7 }}>
          {migrationPicked?.ok ? (
            <>
              <p className="v2-muted" style={{ marginTop: 0 }}>
                {ts('操作流程：完整复制 → SHA-256 校验 → 原位建立 NTFS 目录联接 → 清理旧数据。过程中可随时取消，失败会自动无损回滚。')}
              </p>
              <div>
                <b>{ts('目标位置：')}</b>
                <span className="mono" style={{ fontSize: '12px' }}>
                  {migrationPicked.finalTarget}
                </span>
              </div>
              <div>
                <b>{ts('数据大小：')}</b>
                {fmtBytes(migration?.totalBytes)}（{migration?.fileCount || 0} {ts('个文件')}）
              </div>
              <div>
                <b>{ts('目标盘可用：')}</b>
                {fmtBytes(migrationPicked.freeBytes)}
              </div>
            </>
          ) : (
            <p style={{ margin: 0 }}>{migrationPicked?.message || ts('目标目录校验未通过。')}</p>
          )}
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={() => setMigrationPicked(null)}>
            {ts(migrationPicked?.ok ? '取消' : '知道了')}
          </button>
          {migrationPicked?.ok ? (
            <button
              type="button"
              className="v2-btn primary"
              onClick={() => {
                const targetFolder = migrationPicked.finalTarget;
                setMigrationPicked(null);
                setCancellingMig(false);
                setMigrationBusy(true, { message: '正在准备…', percent: 0 });
                post({ type: 'gameDataMigrationStart', targetFolder });
              }}
            >
              {ts('开始迁移')}
            </button>
          ) : null}
        </div>
      </Dialog>

      {/* Restore Confirm Dialog */}
      <Dialog
        open={confirmRestoreOpen}
        onClose={() => setConfirmRestoreOpen(false)}
        closedby="any"
        size="narrow"
        label={ts('确认迁回 C 盘原位置？')}
      >
        <div className="v2-modal-head">
          <h1>{ts('确认迁回 C 盘原位置？')}</h1>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label={ts('关闭')}
            onClick={() => setConfirmRestoreOpen(false)}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body" style={{ fontSize: '13px', lineHeight: 1.7 }}>
          <p className="v2-muted" style={{ marginTop: 0 }}>
            {ts('会将目标盘数据复制并校验回 C 盘原位置，然后移除目录联接并清理目标盘旧数据。')}
          </p>
          <div>
            <b>{ts('需要空间：')}</b>
            {fmtBytes(migration?.totalBytes)}（C: {fmtBytes(migration?.localLowFreeBytes)}）
          </div>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={() => setConfirmRestoreOpen(false)}>
            {ts('取消')}
          </button>
          <button
            type="button"
            className="v2-btn primary"
            onClick={() => {
              setConfirmRestoreOpen(false);
              setCancellingMig(false);
              setMigrationBusy(true, { message: '正在将游戏数据迁回 C 盘…', percent: 0 });
              post({ type: 'gameDataMigrationRestore' });
            }}
          >
            {ts('开始迁回')}
          </button>
        </div>
      </Dialog>

      {/* Progress Dialog */}
      <Dialog open={migrationBusy} onClose={() => {}} closedby="none" size="narrow" label={ts('正在处理')}>
        <div className="v2-modal-head">
          <h1>{ts('正在处理数据…')}</h1>
        </div>
        <div className="v2-modal-body">
          <div className="v2-modp" style={{ padding: 0 }}>
            <div className="v2-modp-head">
              <span className="msg">{migrationProgress?.message || ts('处理中…')}</span>
              <span className="pct">{pct}%</span>
            </div>
            <div className="v2-modp-bar">
              <i style={{ width: `${pct}%` }} />
            </div>
          </div>
          <p className="v2-muted" style={{ margin: '10px 0 0', fontSize: '12px' }}>
            {migrationProgress && ((migrationProgress.totalBytes ?? 0) > 0 || (migrationProgress.totalFiles ?? 0) > 0)
              ? `${fmtBytes(migrationProgress.copiedBytes)} / ${fmtBytes(migrationProgress.totalBytes)} · ${migrationProgress.copiedFiles || 0}/${migrationProgress.totalFiles || 0} ${ts('个文件')}`
              : ts('请不要关闭程序或启动游戏…')}
          </p>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button
            type="button"
            className="v2-btn ghost"
            disabled={cancellingMig || nonCancellable}
            onClick={() => {
              setCancellingMig(true);
              post({ type: 'gameDataMigrationCancel' });
            }}
          >
            {ts(cancellingMig ? '正在取消…' : '取消')}
          </button>
        </div>
      </Dialog>

      {/* Completion Dialog */}
      <Dialog
        open={Boolean(migrationDone)}
        onClose={clearMigrationResult}
        closedby="any"
        size="narrow"
        label={ts('操作结果')}
      >
        <div className="v2-modal-head">
          <h1>{ts(migrationDone?.ok ? '操作完成' : '操作未完成')}</h1>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label={ts('关闭')}
            onClick={clearMigrationResult}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body" style={{ fontSize: '13px', lineHeight: 1.6 }}>
          <p style={{ margin: 0 }}>{migrationDone?.message || ''}</p>
          {migrationDone?.warning ? (
            <div className="v2-notice" style={{ marginTop: '12px', marginBottom: 0 }}>
              <InfoIcon />
              <span>{migrationDone.warning}</span>
            </div>
          ) : null}
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn primary" onClick={clearMigrationResult}>
            {ts('知道了')}
          </button>
        </div>
      </Dialog>
    </>
  );
}
