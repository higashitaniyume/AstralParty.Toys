import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { ChevronDownIcon, FolderIcon, InfoIcon, SearchIcon, SlidersIcon } from '@/ui/icons';
import { cmpVer, type ExtendedModStatusInner } from './modsHelpers';
import type { ModUpdateInfo } from './modsStore';

export function ModsAdvancedDetails({
  status: s,
  installedFlag,
  usable,
  open,
  onToggleOpen,
  latestVer,
  isChecking,
  isAnyBusy,
  checkedAtLabel,
  updateInfo,
  onCheckUpdate,
  onOpenReinstallConfirm,
  onOpenPackageImport,
}: {
  status: ExtendedModStatusInner;
  installedFlag: boolean;
  usable: boolean;
  open: boolean;
  onToggleOpen: (open: boolean) => void;
  latestVer: string | undefined;
  isChecking: boolean;
  isAnyBusy: boolean;
  checkedAtLabel: string;
  updateInfo: ModUpdateInfo;
  onCheckUpdate: () => void;
  onOpenReinstallConfirm: () => void;
  onOpenPackageImport: () => void;
}) {
  const { ts } = useI18n();
  const navigate = useAppStore((st) => st.navigate);
  const openContextMenu = useAppStore((st) => st.openContextMenu);
  const openConfirmDelete = useAppStore((st) => st.openConfirmDelete);

  return (
    <details
      className="v2-card"
      open={open}
      onToggle={(e) => onToggleOpen(e.currentTarget.open)}
    >
      <summary>
        <div className="t">
          <b>{ts('高级操作')}</b>
          <small>{ts('版本、目录、发布包、停用与卸载')}</small>
        </div>
        <ChevronDownIcon />
      </summary>
      <div className="v2-adv">
        {installedFlag && !s.loaderManaged ? (
          <div className="v2-notice" style={{ margin: '0 18px 12px' }}>
            <InfoIcon />
            <span>
              {s.installState === 'mismatch'
                ? ts('检测到加载器文件与版本清单不一致（可能是更新中断或手动/脚本替换）。要修复成完整受管版本，用下面的「覆盖安装」；只想清掉就用「强制卸载」。')
                : ts('检测到其他 version.dll（不是本工具安装的 CesiumLoader）。要换成 CesiumLoader，用下面的「覆盖安装」；只想清掉就用「强制卸载」。')}
            </span>
          </div>
        ) : null}

        <div className="v2-row">
          <span className="n">{ts('版本')}</span>
          <span className="d">
            已装 {s.installedVersion || '—'} · 程序内置 {s.embeddedVersion || '—'} · GitHub{' '}
            <b>
              {latestVer
                ? `v${latestVer}`
                : isChecking
                  ? ts('检查中…')
                  : updateInfo.error
                    ? ts('检查失败')
                    : ts('未检查')}
            </b>
            {latestVer && checkedAtLabel ? ` (${checkedAtLabel} 检查)` : ''}
          </span>
          <button
            type="button"
            className="v2-btn line"
            disabled={isAnyBusy || isChecking}
            onClick={onCheckUpdate}
          >
            {ts('检查 GitHub 更新')}
          </button>
          <button
            type="button"
            className="v2-btn line"
            onClick={() => post({ type: 'openChangelogModal', tab: 'loader' })}
          >
            {ts('更新日志')}
          </button>
          <a
            className="v2-btn line"
            href={updateInfo.htmlUrl || 'https://github.com/higashitaniyume/CesiumLoader/releases/latest'}
            target="_blank"
            rel="noopener noreferrer"
            style={{ textDecoration: 'none' }}
          >
            GitHub ↗
          </a>
        </div>

        <div className="v2-row">
          <span className="n">{ts('回滚版本')}</span>
          <span className="d">{ts('从安装历史恢复之前用过的加载器（整包回滚，保留最近 20 次 / 30 天）')}</span>
          <button
            type="button"
            className="v2-btn line"
            disabled={isAnyBusy || !installedFlag}
            onClick={() => post({ type: 'modRollbackList' })}
          >
            {ts('选择…')}
          </button>
        </div>

        <div className="v2-row">
          <span className="n">{ts('游戏目录')}</span>
          <span className="d mono" style={{ fontSize: 12 }}>
            {s.gameDirectory || ts('未找到')}
          </span>
          <button
            type="button"
            className="v2-btn line"
            onClick={(e) =>
              openContextMenu(e.currentTarget, [
                { label: ts('自动检测'), icon: <SearchIcon />, onSelect: () => post({ type: 'modDetect' }) },
                { label: ts('手动选择游戏文件夹…'), icon: <FolderIcon />, onSelect: () => post({ type: 'modBrowse' }) },
                {
                  label: ts('管理多个游戏目录…'),
                  icon: <SlidersIcon />,
                  onSelect: () => navigate('settings', { settingsTab: 'game' }),
                },
              ])
            }
          >
            {ts('更改…')}
          </button>
        </div>

        <div className="v2-row">
          <span className="n">{ts('打开文件夹')}</span>
          <span className="d">mods / SDK / 日志</span>
          <button
            type="button"
            className="v2-btn line"
            onClick={(e) =>
              openContextMenu(e.currentTarget, [
                { label: ts('mods 目录'), icon: <FolderIcon />, onSelect: () => post({ type: 'modOpenModsFolder' }) },
                { label: ts('SDK 目录'), icon: <FolderIcon />, onSelect: () => post({ type: 'modOpenSdkFolder' }) },
                { label: ts('日志目录'), icon: <FolderIcon />, onSelect: () => post({ type: 'modOpenLogsFolder' }) },
              ])
            }
          >
            {ts('选择…')}
          </button>
        </div>

        {s.sdk?.length ? (
          <div className="v2-row">
            <span className="n">SDK</span>
            <span className="d">
              {s.sdk.map((x, idx) => (
                <div key={idx}>{`${x.name || x.fileName}${x.version ? ` v${x.version}` : ''}`}</div>
              ))}
            </span>
          </div>
        ) : null}

        <div className="v2-row">
          <span className="n">
            {installedFlag && !s.loaderManaged ? ts('覆盖安装') : ts('重新安装内置版本')}
          </span>
          <span className="d">
            装回程序附带的 v{s.embeddedVersion || '?'}
            {s.installedVersion &&
            s.embeddedVersion &&
            cmpVer(s.installedVersion, s.embeddedVersion) > 0 ? (
              <>
                ，<span style={{ color: 'var(--gp-gold)' }}>{ts('比你现在的旧，属于降级')}</span>
              </>
            ) : null}
          </span>
          <button
            type="button"
            className="v2-btn line"
            disabled={isAnyBusy}
            onClick={onOpenReinstallConfirm}
          >
            {ts('安装…')}
          </button>
        </div>

        <div className="v2-row">
          <span className="n">{ts('导入发布包')}</span>
          <span className="d">{ts('用本地的加载器发布 ZIP 安装或降级')}</span>
          <button type="button" className="v2-btn line" disabled={isAnyBusy} onClick={onOpenPackageImport}>
            {ts('导入…')}
          </button>
        </div>

        <div className="v2-row">
          <span className="n">
            {installedFlag && !s.loaderManaged ? ts('强制卸载') : ts('完整卸载')}
          </span>
          <span className="d">
            删除加载器和整个 AstralParty_ModLoader 文件夹，
            <b style={{ color: '#f43f5e' }}>{ts('模组、配置、日志都会删掉')}</b>
          </span>
          <button
            type="button"
            className="v2-btn danger"
            disabled={isAnyBusy || !usable}
            onClick={() => {
              const foreign = installedFlag && !s.loaderManaged;
              openConfirmDelete({
                title: foreign
                  ? ts('强制卸载游戏目录里的 version.dll？')
                  : ts('完整卸载 CesiumLoader？'),
                okLabel: ts('卸载'),
                lines: [
                  `只影响这个目录：${s.gameDirectory || ''}`,
                  foreign ? ts('这个文件不是本工具装的，可能属于别的工具，删掉后那个工具也会失效') : '',
                  ts('会删除加载器和整个 AstralParty_ModLoader 文件夹，包括所有模组、配置和日志，无法撤销'),
                  installedFlag && s.loaderManaged ? ts('只是暂时不想用模组的话，用「停用加载器」更安全') : '',
                  s.gameRunning ? ts('游戏正在运行，重启游戏后生效') : '',
                ].filter(Boolean),
                onConfirm: () => post({ type: 'modUninstall', force: foreign }),
              });
            }}
          >
            {ts('卸载…')}
          </button>
        </div>
      </div>
    </details>
  );
}
