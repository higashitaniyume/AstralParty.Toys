import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { DownloadIcon, RefreshIcon, SlidersIcon } from '@/ui/icons';
import type { ExtendedMod } from './modList';
import type { ExtendedModStatusInner, LoaderVerdict } from './modsHelpers';
import type { ModUpdateInfo, SpeedSyncPayload } from './modsStore';
import styles from './ModsPage.module.css';

export function ModsLoaderCard({
  status: s,
  installedFlag,
  usable,
  loaderInfo,
  loaderVerText,
  sdkVerText,
  updateInfo,
  latestVer,
  checkedAtLabel,
  isChecking,
  isAnyBusy,
  onInstall,
  onStartRecovery,
  onStartDownloadUpdate,
  onOpenAdv,
  onCheckUpdate,
  onOpenReinstallConfirm,
  activeSpeedSync,
  speedAvailable,
  speedDisabled,
  speedOn,
  speedMin,
  speedMax,
  speedInput,
  onSpeedInputChange,
  onSaveSpeed,
  currentSpeed,
  speedKey,
  speedUpKey,
  speedDownKey,
  nativeSpeed,
  hotkeyReady,
  speedMod,
}: {
  status: ExtendedModStatusInner;
  installedFlag: boolean;
  usable: boolean;
  loaderInfo: LoaderVerdict;
  loaderVerText: string;
  sdkVerText: string;
  updateInfo: ModUpdateInfo;
  latestVer: string | undefined;
  checkedAtLabel: string;
  isChecking: boolean;
  isAnyBusy: boolean;
  onInstall: () => void;
  onStartRecovery: (restore: boolean) => void;
  onStartDownloadUpdate: (overwriteDll: boolean, actionLabel?: string) => void;
  onOpenAdv: () => void;
  onCheckUpdate: () => void;
  onOpenReinstallConfirm: () => void;
  activeSpeedSync: SpeedSyncPayload | null;
  speedAvailable: boolean;
  speedDisabled: boolean;
  speedOn: boolean;
  speedMin: number;
  speedMax: number;
  speedInput: string;
  onSpeedInputChange: (val: string) => void;
  onSaveSpeed: (nextSpeed: number) => void;
  currentSpeed: number;
  speedKey: string;
  speedUpKey: string;
  speedDownKey: string;
  nativeSpeed: boolean;
  hotkeyReady: boolean;
  speedMod: ExtendedMod | null;
}) {
  const { t, ts } = useI18n();
  const navigate = useAppStore((st) => st.navigate);
  const openConfirmDelete = useAppStore((st) => st.openConfirmDelete);

  return (
    <div className="v2-card">
      <div className={`v2-hero ${styles.v2ModsHero}`} style={{ padding: '14px 18px' }}>
        <div className="v2-hero-art" style={{ width: 40, height: 40 }}>
          <SlidersIcon />
        </div>
        <div className="v2-hero-text">
          <div className="v2-hero-title" style={{ fontSize: 15 }}>
            CesiumLoader <span className={`v2-badge ${loaderInfo.cls}`}>{loaderInfo.badge}</span>
            {isAnyBusy ? (
              <span className="v2-muted" style={{ fontSize: 12, fontWeight: 400, marginLeft: 6 }}>
                {ts('处理中…')}
              </span>
            ) : null}
          </div>
          <div className="v2-hero-sub">{loaderInfo.text}</div>
          <div className={styles.v2VersionPills} aria-label={ts('当前安装的加载器与 SDK 版本')}>
            <span className={styles.v2VersionPill}>
              <span className="k">{ts('加载器')}</span>
              <b>{loaderVerText}</b>
            </span>
            <span className={styles.v2VersionPill}>
              <span className="k">SDK</span>
              <b>{sdkVerText}</b>
              {s.embeddedSdkVersion ? (
                <span className="v2-muted"> · 内置 v{s.embeddedSdkVersion}</span>
              ) : null}
            </span>
            <span className={styles.v2VersionPill}>
              <span className="k">{ts('GitHub 最新')}</span>
              <b>
                {isChecking
                  ? ts('检查中…')
                  : latestVer
                    ? `v${latestVer}`
                    : updateInfo.error
                      ? ts('检查失败')
                      : ts('未检查')}
              </b>
              {latestVer && checkedAtLabel ? (
                <span className="v2-muted">{checkedAtLabel} 检查</span>
              ) : null}
            </span>
          </div>
        </div>

        <div className={styles.v2ModsHeroActions}>
          {loaderInfo.act === 'install' ? (
            <button
              type="button"
              className="v2-btn primary"
              disabled={isAnyBusy}
              onClick={onInstall}
            >
              <DownloadIcon style={{ width: 15, height: 15 }} />
              {ts('安装加载器')}
            </button>
          ) : loaderInfo.act === 'restore' ? (
            <button
              type="button"
              className="v2-btn primary"
              disabled={isAnyBusy || !s.canRestoreLoader}
              onClick={() => onStartRecovery(true)}
            >
              {ts('恢复加载器')}
            </button>
          ) : loaderInfo.act === 'repairMismatch' ? (
            <button
              type="button"
              className="v2-btn primary"
              disabled={isAnyBusy}
              onClick={() => onStartDownloadUpdate(true, ts('覆盖更新加载器'))}
            >
              <DownloadIcon style={{ width: 15, height: 15 }} />
              {loaderInfo.newer ? ts(`覆盖更新到 v${loaderInfo.newer}`) : ts('覆盖更新加载器')}
            </button>
          ) : loaderInfo.act === 'repairIncomplete' ? (
            <button
              type="button"
              className="v2-btn primary"
              disabled={isAnyBusy}
              onClick={() =>
                loaderInfo.newer
                  ? onStartDownloadUpdate(false, ts('更新修复加载器'))
                  : onOpenReinstallConfirm()
              }
            >
              <DownloadIcon style={{ width: 15, height: 15 }} />
              {loaderInfo.newer ? ts(`更新到 v${loaderInfo.newer} 并修复`) : ts('修复安装')}
            </button>
          ) : loaderInfo.act === 'update' || loaderInfo.act === 'updateForeign' ? (
            <button
              type="button"
              className="v2-btn primary"
              disabled={isAnyBusy}
              onClick={() => {
                const foreign = installedFlag && !s.loaderManaged;
                onStartDownloadUpdate(foreign, ts('更新加载器'));
              }}
            >
              <DownloadIcon style={{ width: 15, height: 15 }} />
              {loaderInfo.act === 'updateForeign'
                ? `更新到 v${loaderInfo.newer}（覆盖）`
                : `更新到 v${loaderInfo.newer}`}
            </button>
          ) : loaderInfo.act === 'adv' ? (
            <button type="button" className="v2-btn line" onClick={onOpenAdv}>
              {ts('查看处理办法')}
            </button>
          ) : null}

          {loaderInfo.act === 'check' || loaderInfo.act === 'foreign' || loaderInfo.act === 'updateForeign' || loaderInfo.act === 'repairIncomplete' ? (
            <button
              type="button"
              className="v2-btn ghost"
              disabled={isAnyBusy || isChecking}
              onClick={onCheckUpdate}
            >
              <RefreshIcon style={{ width: 15, height: 15 }} />
              {isChecking ? ts('检查中…') : ts('检查更新')}
            </button>
          ) : null}

          {loaderInfo.act === 'foreign' || loaderInfo.act === 'updateForeign' || loaderInfo.act === 'repairMismatch' ? (
            <button
              type="button"
              className="v2-btn line"
              disabled={isAnyBusy}
              onClick={onOpenReinstallConfirm}
            >
              <DownloadIcon style={{ width: 15, height: 15 }} />
              {ts('覆盖安装内置版本')}
            </button>
          ) : null}

          {installedFlag && s.loaderManaged ? (
            <button
              type="button"
              className="v2-btn line"
              disabled={isAnyBusy}
              title={ts('备份后只删除 version.dll，保留所有模组与配置，之后能恢复')}
              onClick={() =>
                openConfirmDelete({
                  title: ts('停用加载器？'),
                  okLabel: ts('停用'),
                  lines: [
                    `只影响这个目录：${s.gameDirectory || ''}`,
                    ts('会备份并删除游戏目录里的 version.dll，游戏就不再加载模组'),
                    ts('模组、配置、日志都保留，之后点「恢复加载器」就回来了'),
                    s.gameRunning ? ts('游戏正在运行，重启游戏后生效') : '',
                  ].filter(Boolean),
                  onConfirm: () => onStartRecovery(false),
                })
              }
            >
              {ts('停用加载器')}
            </button>
          ) : null}

          <button
            type="button"
            className="v2-icon-btn"
            title={ts('加载器设置')}
            disabled={!usable}
            onClick={() => post({ type: 'modReadLoaderConfig' })}
          >
            <SlidersIcon />
          </button>
        </div>
      </div>

      <div className="v2-row">
        <span className="k">{ts('游戏变速')}</span>
        <span className="v">
          {!speedAvailable ? (
            <span className="v2-muted">
              {activeSpeedSync?.error ||
                (activeSpeedSync?.settings
                  ? ts('请先选择变速模式')
                  : installedFlag && !s.coreMissing
                    ? ts('正在读取变速设置…')
                    : ts('先安装可用的加载器'))}
            </span>
          ) : speedOn ? (
            <>
              {ts('启动时')}{' '}
              <input
                type="number"
                className="v2-num"
                min={speedMin}
                max={speedMax}
                step="any"
                disabled={speedDisabled}
                value={speedInput}
                onChange={(e) => onSpeedInputChange(e.target.value)}
                onBlur={() => onSaveSpeed(Number(speedInput))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onSaveSpeed(Number(speedInput));
                }}
              />{' '}
              {ts('倍速')} <span className="v2-muted">{ts('重启游戏生效')}</span>
            </>
          ) : (
            <span className="v2-muted">{ts('关闭（1.0 = 正常速度，不支持减速）')}</span>
          )}
        </span>
        {activeSpeedSync?.settings && !activeSpeedSync.settings.mode ? (
          <button type="button" className="v2-btn line" onClick={() => navigate('speedhack')}>
            {ts('选择模式')}
          </button>
        ) : null}
        <label className="v2-switch">
          <input
            type="checkbox"
            aria-label={ts('游戏变速')}
            checked={speedAvailable && speedOn}
            disabled={speedMax === 1 || speedDisabled}
            onChange={(e) =>
              onSaveSpeed(e.target.checked ? Math.max(speedMin, Math.min(speedMax, 2)) : 1)
            }
          />
          <span />
        </label>
      </div>

      <div className="v2-row">
        <span className="k">{ts('变速热键')}</span>
        <span className="v">
          {nativeSpeed ? (
            <span className="v2-muted">
              {t('speedhack.native_hotkey', { key: speedKey })} · Alt+{speedUpKey} / Alt+{speedDownKey}
            </span>
          ) : hotkeyReady ? (
            <span className="v2-muted">
              {speedKey} 在 1.0x 和上次倍率间切换 · Alt+{speedUpKey} / Alt+{speedDownKey} 调倍率（由「变速」模组提供）
            </span>
          ) : speedMod ? (
            <>
              <span style={{ color: 'var(--gp-gold)' }}>{ts('需要开启「变速」模组')}</span>
              {speedOn ? (
                <span className="v2-muted">
                  　现在游戏会一直以 {currentSpeed}x 运行，没法切回 1.0x
                </span>
              ) : null}
            </>
          ) : (
            <span className="v2-muted">{ts('没装「变速」模组，游戏里不能用热键变速')}</span>
          )}
        </span>
        {nativeSpeed && activeSpeedSync?.settings?.canSelectUnity ? (
          <button type="button" className="v2-btn line" onClick={() => navigate('speedhack')}>
            {ts('切换 Unity')}
          </button>
        ) : speedMod && !hotkeyReady ? (
          <button
            type="button"
            className="v2-btn line"
            onClick={() => post({ type: 'modToggle', fileName: speedMod.fileName, enabled: true })}
          >
            {ts('开启模组')}
          </button>
        ) : null}
      </div>
    </div>
  );
}
