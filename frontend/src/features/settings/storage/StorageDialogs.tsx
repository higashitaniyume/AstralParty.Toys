import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { Dialog } from '@/ui/Dialog';
import { CloseIcon, InfoIcon, TrashIcon } from '@/ui/icons';
import type {
  CleanupItem,
  MigrationDoneResult,
  MigrationPickedPreview,
  MigrationProgress,
  MigrationStatus,
  ToysStorageItem,
} from '../settingsStore';
import { fmtBytes } from './storageHelpers';

export function StorageDialogs({
  titleId,
  confirmCleanupOpen,
  onCloseConfirmCleanup,
  cleanupRecycle,
  hasDirectOnlySelected,
  hasInstancesSelected,
  hasCautionSelected,
  selectedGame,
  selectedToys,
  selectedModLoader,
  totalSelectedBytes,
  totalSelectedFiles,
  onExecuteCleanup,
  migration,
  migrationPicked,
  onCloseMigrationPicked,
  onStartMigration,
  confirmRestoreOpen,
  onCloseConfirmRestore,
  onStartRestore,
  migrationBusy,
  migrationProgress,
  cancellingMig,
  onCancelOperation,
  migrationDone,
  onClearMigrationResult,
}: {
  titleId: string;
  confirmCleanupOpen: boolean;
  onCloseConfirmCleanup: () => void;
  cleanupRecycle: boolean;
  hasDirectOnlySelected: boolean;
  hasInstancesSelected: boolean;
  hasCautionSelected: boolean;
  selectedGame: CleanupItem[];
  selectedToys: ToysStorageItem[];
  selectedModLoader: ToysStorageItem[];
  totalSelectedBytes: number;
  totalSelectedFiles: number;
  onExecuteCleanup: () => void;
  migration: MigrationStatus | null;
  migrationPicked: MigrationPickedPreview | null;
  onCloseMigrationPicked: () => void;
  onStartMigration: (targetFolder: string | undefined) => void;
  confirmRestoreOpen: boolean;
  onCloseConfirmRestore: () => void;
  onStartRestore: () => void;
  migrationBusy: boolean;
  migrationProgress: MigrationProgress | null;
  cancellingMig: boolean;
  onCancelOperation: () => void;
  migrationDone: MigrationDoneResult | null;
  onClearMigrationResult: () => void;
}) {
  const { ts } = useI18n();
  const pct = Math.max(0, Math.min(100, Number(migrationProgress?.percent) || 0));
  const nonCancellable = ['switching', 'cleaning', 'rolling_back', 'done'].includes(
    String(migrationProgress?.stage ?? ''),
  );

  return (
    <>
      {/* Cleanup Confirm Dialog */}
      <Dialog
        open={confirmCleanupOpen}
        onClose={onCloseConfirmCleanup}
        closedby="any"
        size="narrow"
        labelledBy={titleId}
      >
        <div className="v2-modal-head">
          <h1 id={titleId}>{ts('确认清理所选存储数据？')}</h1>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label={ts('关闭')}
            onClick={onCloseConfirmCleanup}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body" style={{ fontSize: '13px', lineHeight: 1.7 }}>
          <p className="v2-muted" style={{ marginTop: 0 }}>
            {ts(
              cleanupRecycle && !hasDirectOnlySelected
                ? '本次将把以下选中的目录/文件移入回收站，不会影响游戏主程序与当前受保护配置：'
                : '本次将清理以下选中项目，清理过程中可随时点击「取消」中止后续删除：',
            )}
          </p>
          <ul className="v2-confirm-lines">
            {selectedGame.map((it) => (
              <li key={`g-${it.id}`}>
                <b>{it.title}</b>（{fmtBytes(it.bytes)} · {it.fileCount || 0} {ts('个文件')}）
              </li>
            ))}
            {[...selectedToys, ...selectedModLoader].map((it) => (
              <li key={`t-${it.id}`}>
                <b>{it.title}</b>（{fmtBytes(it.bytes)} · {it.fileCount || 0} {ts('个文件')}）
              </li>
            ))}
          </ul>
          {hasInstancesSelected ? (
            <div className="v2-notice" style={{ marginTop: '10px', marginBottom: 0 }}>
              <InfoIcon />
              <span>
                {ts('多开实例目录采用 NTFS 硬链接与目录联接：清理仅移除外壳入口本身，绝不会删除或损坏主游戏目录的文件。')}
              </span>
            </div>
          ) : null}
          {hasCautionSelected ? (
            <div className="v2-notice warn" style={{ marginTop: '10px', marginBottom: 0 }}>
              <InfoIcon />
              <span>
                {ts('已勾选含回放、壁纸、安装历史或变速配置的个人数据项，删除后无法由工具自动恢复（除非移入回收站），请再次确认。')}
              </span>
            </div>
          ) : null}
          <div style={{ marginTop: '10px' }}>
            <b>{ts('预计释放：')}</b>
            {fmtBytes(totalSelectedBytes)}（{totalSelectedFiles} {ts('个文件')}）
          </div>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={onCloseConfirmCleanup}>
            {ts('取消')}
          </button>
          <button type="button" className="v2-btn primary" onClick={onExecuteCleanup}>
            <TrashIcon />
            {ts('立即清理')}
          </button>
        </div>
      </Dialog>

      {/* Migration Picked Preview Dialog */}
      <Dialog
        open={Boolean(migrationPicked)}
        onClose={onCloseMigrationPicked}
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
            onClick={onCloseMigrationPicked}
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
          <button type="button" className="v2-btn ghost" onClick={onCloseMigrationPicked}>
            {ts(migrationPicked?.ok ? '取消' : '知道了')}
          </button>
          {migrationPicked?.ok ? (
            <button
              type="button"
              className="v2-btn primary"
              onClick={() => onStartMigration(migrationPicked.finalTarget)}
            >
              {ts('开始迁移')}
            </button>
          ) : null}
        </div>
      </Dialog>

      {/* Restore Confirm Dialog */}
      <Dialog
        open={confirmRestoreOpen}
        onClose={onCloseConfirmRestore}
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
            onClick={onCloseConfirmRestore}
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
          <button type="button" className="v2-btn ghost" onClick={onCloseConfirmRestore}>
            {ts('取消')}
          </button>
          <button type="button" className="v2-btn primary" onClick={onStartRestore}>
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
              onCancelOperation();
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
        onClose={onClearMigrationResult}
        closedby="any"
        size="narrow"
        label={ts('操作结果')}
      >
        <div className="v2-modal-head">
          <h1>
            {ts(
              migrationDone?.cancelled
                ? '已取消清理'
                : migrationDone?.ok
                  ? '操作完成'
                  : '操作未完成',
            )}
          </h1>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label={ts('关闭')}
            onClick={onClearMigrationResult}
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
          <button type="button" className="v2-btn primary" onClick={onClearMigrationResult}>
            {ts('知道了')}
          </button>
        </div>
      </Dialog>
    </>
  );
}
