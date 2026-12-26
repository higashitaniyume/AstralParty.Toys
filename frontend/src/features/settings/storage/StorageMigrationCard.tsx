import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { FolderIcon, InfoIcon, RefreshIcon } from '@/ui/icons';
import type { MigrationStatus } from '../settingsStore';
import styles from '../SettingsStorage.module.css';
import { fmtBytes } from './storageHelpers';

export function StorageMigrationCard({
  migration,
  migrationLoading,
  migrationBusy,
  onRescan,
  onOpenRestoreConfirm,
}: {
  migration: MigrationStatus | null;
  migrationLoading: boolean;
  migrationBusy: boolean;
  onRescan: () => void;
  onOpenRestoreConfirm: () => void;
}) {
  const { ts } = useI18n();

  if (!migration) {
    return (
      <div className={`v2-card ${styles.storageCard}`}>
        <div className="v2-card-title">
          <span>{ts('整目录迁移（NTFS 目录联接 · 进阶）')}</span>
          <button
            type="button"
            className="v2-btn ghost"
            disabled={migrationLoading}
            onClick={onRescan}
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
    );
  }

  if (!migration.available) {
    return (
      <div className={`v2-card ${styles.storageCard}`}>
        <div className="v2-card-title">
          <span>{ts('整目录迁移（NTFS 目录联接 · 进阶）')}</span>
        </div>
        <div className="v2-notice" style={{ margin: '12px 18px' }}>
          <InfoIcon />
          <span>{migration.error || ts('未能检测到游戏数据目录。')}</span>
        </div>
      </div>
    );
  }

  return (
    <details className="v2-mini" open={Boolean(migration.isMigrated)}>
      <summary>
        {migration.isMigrated
          ? ts('整目录迁移（NTFS 目录联接 · 已迁移）')
          : ts('进阶：整目录迁移到其他盘（NTFS 目录联接）—— 3.3.0+ 通常只需上方清理即可')}
      </summary>
      <div className={`v2-card ${styles.storageCard}`} style={{ marginTop: '10px' }}>
        <div className="v2-card-title">
          <span>{ts('整目录迁移（NTFS 目录联接 · 进阶）')}</span>
        </div>
        <div className={`v2-row ${styles.storageKvRow}`}>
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

        <div className={`v2-row ${styles.storageKvRow}`}>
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
          <div className={`v2-row ${styles.storageKvRow}`}>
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
              <div key={d.root} className={`v2-row ${styles.storageKvRow}`}>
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
            <div className={`v2-row ${styles.storageKvRow}`}>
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
            <div className={`v2-row ${styles.storageKvRow}`}>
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
            <div className={`v2-row ${styles.storageKvRow}`}>
              <span className="k">{ts('迁回 C 盘')}</span>
              <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                {ts('完整搬回 C 盘原位置并移除目录联接')}（C: {fmtBytes(migration.localLowFreeBytes)}）
              </span>
              <button
                type="button"
                className="v2-btn ghost"
                disabled={migration.gameRunning || migrationBusy}
                onClick={onOpenRestoreConfirm}
              >
                {ts('一键迁回 C 盘')}
              </button>
            </div>
          </>
        ) : null}
      </div>
    </details>
  );
}
