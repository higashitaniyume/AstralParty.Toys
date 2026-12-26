import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { InfoIcon, RefreshIcon } from '@/ui/icons';
import type {
  CleanupStatus,
  ModLoaderStorageStatus,
  ToysStorageItem,
  ToysStorageStatus,
} from '../settingsStore';
import styles from '../SettingsStorage.module.css';
import { fmtBytes } from './storageHelpers';

function StorageSkeletonRows({ count = 3 }: { count?: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, idx) => (
        <div
          key={`skel-${idx}`}
          className={`v2-row ${styles.storageItemRow} ${styles.storageSkeletonRow}`}
          aria-hidden="true"
        >
          <div className={styles.storageItemHead}>
            <span className={`${styles.storageSkelBlock} ${styles.storageSkelTitle}`} />
            <span className={`${styles.storageSkelBlock} ${styles.storageSkelBadge}`} />
          </div>
          <span className={`${styles.storageSkelBlock} ${styles.storageSkelBtn} ${styles.storageItemAction}`} />
          <div className={styles.storageItemBody}>
            <span className={`${styles.storageSkelBlock} ${styles.storageSkelMeta}`} />
            <span className={`${styles.storageSkelBlock} ${styles.storageSkelDesc}`} />
          </div>
        </div>
      ))}
    </>
  );
}

function StorageToysRow({
  item,
  selected,
  migrationBusy,
  onToggle,
}: {
  item: ToysStorageItem;
  selected: boolean;
  migrationBusy: boolean;
  onToggle: (id: string, checked: boolean) => void;
}) {
  const { ts } = useI18n();
  const bytes = Number(item.bytes) || 0;
  const checked = Boolean(item.safeToClean && item.exists && selected);
  const disabled = !item.safeToClean || !item.exists || migrationBusy;
  const primarySize = item.isHardLinked
    ? `${ts('实际占用')} ${fmtBytes(bytes)}`
    : fmtBytes(bytes);
  const metaDetails = [
    `${item.fileCount || 0} ${ts('个文件')}`,
    item.junctionCount ? `${item.junctionCount} ${ts('个目录联接')}` : '',
    item.latestWriteTime ? `${ts('最后写入')} ${item.latestWriteTime}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const renderRiskBadge = () => {
    if (item.isHardLinked) {
      return <span className={`v2-badge ${styles.storageBadgeLink}`}>{ts('硬链接 / 联接')}</span>;
    }
    switch (item.risk) {
      case 'safe':
        return <span className={`v2-badge ${styles.storageBadgeSafe}`}>{ts('安全缓存')}</span>;
      case 'caution':
        return <span className="v2-badge warn">{ts('请确认保留')}</span>;
      case 'warning':
        return <span className={`v2-badge ${styles.storageBadgeDanger}`}>{ts('影响回滚/配置')}</span>;
      case 'protected':
        return <span className="v2-badge off">{ts('受保护')}</span>;
      default:
        return null;
    }
  };

  const badge = renderRiskBadge();

  return (
    <div className={`v2-row ${styles.storageItemRow}`}>
      <div className={styles.storageItemHead}>
        <label
          className={styles.storageItemCheck}
          style={{ cursor: disabled ? 'not-allowed' : 'pointer' }}
        >
          <input
            type="checkbox"
            checked={checked}
            disabled={disabled}
            onChange={(e) => onToggle(item.id, e.target.checked)}
          />
          <span className={styles.storageItemTitle}>{item.title}</span>
        </label>
        {badge ? <div className={styles.storageItemBadges}>{badge}</div> : null}
      </div>
      <button
        type="button"
        className={`v2-btn ghost ${styles.storageItemAction}`}
        aria-label={`${ts('打开')} ${item.title}`}
        disabled={!item.path || (!item.exists && !item.isHardLinked && item.risk !== 'protected')}
        onClick={() => post({ type: 'toysStorageOpenPath', path: item.path })}
      >
        {ts('打开')}
      </button>
      <div className={styles.storageItemBody}>
        <div className={styles.storageItemMeta}>
          <span
            className={`${styles.storageItemSize}${bytes === 0 ? ` ${styles.isZero}` : ''}${checked ? ` ${styles.isSelected}` : ''}`}
          >
            {primarySize}
          </span>
          {item.isHardLinked ? (
            <span className={styles.storageItemApparent}>
              {ts('表观')} {fmtBytes(item.apparentBytes)}
            </span>
          ) : null}
          {metaDetails ? <span className={styles.storageItemMetaRest}>{metaDetails}</span> : null}
        </div>
        {item.description ? <div className={`v2-muted ${styles.storageItemDesc}`}>{item.description}</div> : null}
        {item.notice ? (
          <div className={styles.storageItemNotice}>
            <InfoIcon />
            <span>{item.notice}</span>
          </div>
        ) : null}
        {item.blockedReason ? <div className={styles.storageItemWarn}>{item.blockedReason}</div> : null}
        {item.path ? <div className={`mono ${styles.storageItemPath}`}>{item.path}</div> : null}
      </div>
    </div>
  );
}

export function StorageCleanupCards({
  toysStorage,
  localToysItems,
  legacyToysItems,
  docsToysItems,
  modLoader,
  modLoaderItems,
  animatedModLoaderTotal,
  toysSelected,
  onToggleToysItem,
  cleanup,
  cleanupLoading,
  cleanupSelected,
  onToggleCleanupItem,
  migrationBusy,
  onRescan,
  onGoGameTab,
}: {
  toysStorage: ToysStorageStatus | null;
  localToysItems: ToysStorageItem[];
  legacyToysItems: ToysStorageItem[];
  docsToysItems: ToysStorageItem[];
  modLoader: ModLoaderStorageStatus | null;
  modLoaderItems: ToysStorageItem[];
  animatedModLoaderTotal: number;
  toysSelected: Record<string, boolean>;
  onToggleToysItem: (id: string, checked: boolean) => void;
  cleanup: CleanupStatus | null;
  cleanupLoading: boolean;
  cleanupSelected: Record<string, boolean>;
  onToggleCleanupItem: (id: string, checked: boolean) => void;
  migrationBusy: boolean;
  onRescan: () => void;
  onGoGameTab: () => void;
}) {
  const { ts } = useI18n();
  const cleanupItems = cleanup?.items ?? [];

  return (
    <>
      {/* 工具本地运行目录 */}
      <div className={`v2-card ${styles.storageCard}`}>
        <div className="v2-card-title">
          <span>{ts('工具本地运行目录（LocalAppData & 临时文件）')}</span>
          <span className={`v2-muted mono ${styles.storageCardPath}`}>
            {toysStorage?.localRoot || ''}
          </span>
        </div>
        {!toysStorage ? (
          <StorageSkeletonRows count={2} />
        ) : (
          <>
            {localToysItems.map((it) => (
              <StorageToysRow
                key={it.id}
                item={it}
                selected={Boolean(toysSelected[it.id])}
                migrationBusy={migrationBusy}
                onToggle={onToggleToysItem}
              />
            ))}
            {legacyToysItems.map((it) => (
              <StorageToysRow
                key={it.id}
                item={it}
                selected={Boolean(toysSelected[it.id])}
                migrationBusy={migrationBusy}
                onToggle={onToggleToysItem}
              />
            ))}
          </>
        )}
      </div>

      {/* 工具文档数据目录 */}
      <div className={`v2-card ${styles.storageCard}`}>
        <div className="v2-card-title">
          <span>{ts('工具文档数据目录（AstralParty.Toys）')}</span>
          <span className={`v2-muted mono ${styles.storageCardPath}`}>
            {toysStorage?.dataRoot || ''}
          </span>
        </div>
        {!toysStorage ? (
          <StorageSkeletonRows count={4} />
        ) : docsToysItems.length ? (
          docsToysItems.map((it) => (
            <StorageToysRow
              key={it.id}
              item={it}
              selected={Boolean(toysSelected[it.id])}
              migrationBusy={migrationBusy}
              onToggle={onToggleToysItem}
            />
          ))
        ) : (
          <div className="v2-row">
            <span className="v v2-muted">{ts('未发现文档数据子目录。')}</span>
          </div>
        )}
      </div>

      {/* 当前游戏目录 ModLoader 占用 */}
      <div className={`v2-card ${styles.storageCard}`}>
        <div className="v2-card-title">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span>{ts('当前游戏 ModLoader 目录占用（AstralParty_ModLoader）')}</span>
            {modLoader?.installed ? (
              <span className="v2-badge">{fmtBytes(animatedModLoaderTotal)}</span>
            ) : null}
          </span>
          <span className={`v2-muted mono ${styles.storageCardPath}`}>
            {modLoader?.loaderRoot || modLoader?.gameDirectory || ''}
          </span>
        </div>
        {!toysStorage ? (
          <StorageSkeletonRows count={3} />
        ) : !modLoader?.available ? (
          <>
            <div className="v2-notice" style={{ margin: '12px 18px' }}>
              <InfoIcon />
              <span>{modLoader?.error || ts('未能识别当前游戏目录。')}</span>
            </div>
            <div className={`v2-row ${styles.storageKvRow}`}>
              <span className="k">{ts('游戏目录')}</span>
              <span className="v v2-muted">{ts('添加游戏目录后可查看该游戏内 ModLoader 占用情况')}</span>
              <button type="button" className="v2-btn line" onClick={onGoGameTab}>
                {ts('前往游戏目录')}
              </button>
            </div>
          </>
        ) : !modLoader.installed ? (
          <div className="v2-row">
            <span className="v v2-muted">
              {ts('当前游戏目录尚未检测到 ModLoader 安装文件（未发现 AstralParty_ModLoader 目录）。')}
            </span>
          </div>
        ) : modLoaderItems.length ? (
          modLoaderItems.map((it) => (
            <StorageToysRow
              key={it.id}
              item={it}
              selected={Boolean(toysSelected[it.id])}
              migrationBusy={migrationBusy}
              onToggle={onToggleToysItem}
            />
          ))
        ) : (
          <div className="v2-row">
            <span className="v v2-muted">{ts('ModLoader 目录为空（0 B）。')}</span>
          </div>
        )}
      </div>

      {/* 游戏 C 盘旧缓存一键清理 */}
      <div className={`v2-card ${styles.storageCard}`}>
        <div className="v2-card-title">
          <span>{ts('游戏 C 盘旧版本缓存清理')}</span>
          <button
            type="button"
            className="v2-btn ghost"
            disabled={cleanupLoading || migrationBusy}
            onClick={onRescan}
          >
            <span className={`${styles.storageRefreshIcon}${cleanupLoading ? ` ${styles.isSpinning}` : ''}`}>
              <RefreshIcon />
            </span>
            {ts('重新检测')}
          </button>
        </div>

        {!cleanup ? (
          cleanupLoading ? (
            <StorageSkeletonRows count={2} />
          ) : (
            <div className="v2-row">
              <span className="v v2-muted">{ts('点击右上角「重新检测」开始扫描。')}</span>
            </div>
          )
        ) : !cleanup.available ? (
          <>
            <div className="v2-notice" style={{ margin: '12px 18px' }}>
              <InfoIcon />
              <span>{cleanup.error || ts('未能检测到游戏数据目录。')}</span>
            </div>
            <div className={`v2-row ${styles.storageKvRow}`}>
              <span className="k">{ts('游戏目录')}</span>
              <span className="v v2-muted">{ts('添加游戏目录后可识别当前游戏版本并扫描旧缓存')}</span>
              <button type="button" className="v2-btn line" onClick={onGoGameTab}>
                {ts('前往游戏目录')}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className={`v2-row ${styles.storageKvRow}`}>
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
              <div className={`v2-row ${styles.storageKvRow}`}>
                <span className="k">{ts('受保护数据')}</span>
                <span className="v v2-muted" style={{ whiteSpace: 'normal' }}>
                  {ts('自动保留当前版本')} <code>catalog_{cleanup.activeCatalogVersion}.*</code>、
                  {ts('游戏存档、BnSdk、回放与多开档案')}
                </span>
              </div>
            ) : null}

            {cleanup.gameAddressablesBundlesPath ? (
              <div className={`v2-row ${styles.storageKvRow}`}>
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
                const bytes = Number(it.bytes) || 0;
                const checked = Boolean(it.safeToClean && cleanupSelected[it.id]);
                const metaDetails = [
                  `${it.fileCount || 0} ${ts('个文件')}`,
                  it.latestWriteTime ? `${ts('最后写入')} ${it.latestWriteTime}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <div key={it.id} className={`v2-row ${styles.storageItemRow}`}>
                    <div className={styles.storageItemHead}>
                      <label
                        className={styles.storageItemCheck}
                        style={{ cursor: it.safeToClean ? 'pointer' : 'not-allowed' }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!it.safeToClean || migrationBusy}
                          onChange={(e) => onToggleCleanupItem(it.id, e.target.checked)}
                        />
                        <span className={styles.storageItemTitle}>{it.title}</span>
                      </label>
                      {!it.safeToClean ? (
                        <div className={styles.storageItemBadges}>
                          <span className="v2-badge off">{ts('受保护')}</span>
                        </div>
                      ) : null}
                    </div>
                    <div className={styles.storageItemBody}>
                      <div className={styles.storageItemMeta}>
                        <span
                          className={`${styles.storageItemSize}${bytes === 0 ? ` ${styles.isZero}` : ''}${checked ? ` ${styles.isSelected}` : ''}`}
                        >
                          {fmtBytes(bytes)}
                        </span>
                        {metaDetails ? (
                          <span className={styles.storageItemMetaRest}>{metaDetails}</span>
                        ) : null}
                      </div>
                      {it.description ? (
                        <div className={`v2-muted ${styles.storageItemDesc}`}>{it.description}</div>
                      ) : null}
                      {it.blockedReason ? (
                        <div className={styles.storageItemWarn}>{it.blockedReason}</div>
                      ) : null}
                    </div>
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
          </>
        )}
      </div>
    </>
  );
}
