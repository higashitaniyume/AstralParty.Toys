import { useEffect, useMemo, useState } from 'react';
import { post } from '@/bridge/host';
import type { ModProfileItem } from '@/bridge/protocol';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import { CloseIcon, DownloadIcon, InfoIcon, RefreshIcon, SlidersIcon, TrashIcon, UpgradeIcon } from '@/ui/icons';
import { useModsStore } from './modsStore';
import styles from './ModsPage.module.css';

function fmtTime(iso?: string): string {
  const t = Date.parse(iso ?? '');
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmtBytes(bytes?: number): string {
  const n = Number(bytes ?? 0);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GiB`;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MiB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${n} B`;
}

export function ModProfilesCard() {
  const { ts } = useI18n();
  const modProfiles = useAppStore((s) => s.modProfiles);
  const openContextMenu = useAppStore((s) => s.openContextMenu);
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);

  const profileBusy = useModsStore((s) => s.profileBusy);
  const profilePlanModal = useModsStore((s) => s.profilePlanModal);
  const profileApplyResultModal = useModsStore((s) => s.profileApplyResultModal);
  const profilePackageInspectionModal = useModsStore((s) => s.profilePackageInspectionModal);
  const profilePackageImportResultModal = useModsStore((s) => s.profilePackageImportResultModal);
  const historyModal = useModsStore((s) => s.historyModal);
  const rollbackConflictModal = useModsStore((s) => s.rollbackConflictModal);

  const setProfileBusy = useModsStore((s) => s.setProfileBusy);
  const setProfilePlanModal = useModsStore((s) => s.setProfilePlanModal);
  const setProfileApplyResultModal = useModsStore((s) => s.setProfileApplyResultModal);
  const setProfilePackageInspectionModal = useModsStore((s) => s.setProfilePackageInspectionModal);
  const setProfilePackageImportResultModal = useModsStore((s) => s.setProfilePackageImportResultModal);
  const setHistoryModal = useModsStore((s) => s.setHistoryModal);
  const setRollbackConflictModal = useModsStore((s) => s.setRollbackConflictModal);

  const [captureOpen, setCaptureOpen] = useState(false);
  const [capName, setCapName] = useState('');
  const [capNote, setCapNote] = useState('');
  const [capCfg, setCapCfg] = useState(true);
  const [capLdr, setCapLdr] = useState(true);

  const [exportOpen, setExportOpen] = useState(false);
  const [exportSource, setExportSource] = useState<'current' | 'saved'>('current');
  const [exportSavedName, setExportSavedName] = useState('');
  const [exportName, setExportName] = useState('');
  const [exportNote, setExportNote] = useState('');
  const [exportIncludeBuiltIn, setExportIncludeBuiltIn] = useState(true);

  const [impInstallLoader, setImpInstallLoader] = useState(false);
  const [impOverwriteDll, setImpOverwriteDll] = useState(false);
  const [impAllowDowngrade, setImpAllowDowngrade] = useState(false);
  const [impOverwriteConfigs, setImpOverwriteConfigs] = useState(true);
  const [impApplyLoader, setImpApplyLoader] = useState(true);
  const [impApplyBootOverlay, setImpApplyBootOverlay] = useState(true);
  const [impDisableExtra, setImpDisableExtra] = useState(false);
  const [impConflictMode, setImpConflictMode] = useState<'rename' | 'overwrite' | 'skip'>('rename');

  useEffect(() => {
    const ins = profilePackageInspectionModal;
    if (!ins) return;
    setImpInstallLoader(Boolean(ins.needsLoaderInstall && ins.canInstallEmbeddedLoader));
    setImpOverwriteDll(false);
    setImpAllowDowngrade(false);
    setImpOverwriteConfigs(true);
    setImpApplyLoader(Boolean(ins.includesLoader));
    setImpApplyBootOverlay(Boolean(ins.includesBootOverlay));
    setImpDisableExtra(false);
    setImpConflictMode('rename');
  }, [profilePackageInspectionModal]);

  const [managerOpen, setManagerOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<ModProfileItem | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [noteTarget, setNoteTarget] = useState<ModProfileItem | null>(null);
  const [noteValue, setNoteValue] = useState('');

  const profiles = modProfiles?.profiles ?? [];
  const active = profiles.find((p) => p.active) ?? null;

  const nameRule = useMemo(() => {
    const maxLength = Number(modProfiles?.nameMaxLength) || 32;
    let re = /^[\p{L}\p{N} _-]{1,32}$/u;
    if (modProfiles?.namePattern) {
      try {
        re = new RegExp(modProfiles.namePattern, 'u');
      } catch {
        // Fallback to default pattern
      }
    }
    return { re, maxLength };
  }, [modProfiles]);

  const maxNoteLength = Number(modProfiles?.maxNoteLength) || 256;

  const captureError = useMemo(() => {
    const name = capName.trim();
    if (!name) return '';
    if (name.length > nameRule.maxLength) return `方案名称最多 ${nameRule.maxLength} 个字符。`;
    if (!nameRule.re.test(name)) return ts('方案名称只能用文字、数字、空格、下划线和连字符。');
    if (profiles.some((p) => p.name === name)) return `已经有一个叫「${name}」的方案了。`;
    return '';
  }, [capName, nameRule, profiles, ts]);

  const renameError = useMemo(() => {
    if (!renameTarget) return '';
    const value = renameValue.trim();
    if (!value) return ts('请填写方案名称。');
    if (value.length > nameRule.maxLength) return `方案名称最多 ${nameRule.maxLength} 个字符。`;
    if (!nameRule.re.test(value)) return ts('方案名称只能用文字、数字、空格、下划线和连字符。');
    if (value !== renameTarget.name && profiles.some((p) => p.name === value)) {
      return `已经有一个叫「${value}」的方案了。`;
    }
    return '';
  }, [nameRule, profiles, renameTarget, renameValue, ts]);

  const chooseProfile = (name: string) => {
    if (!name || profileBusy) return;
    post({ type: 'modProfilePlan', name });
  };

  const confirmUpdate = (profile: ModProfileItem) => {
    openConfirmDelete({
      title: `用当前状态更新方案「${profile.name}」？`,
      lines: [
        ts('重新读取现在的启用状态、模组配置与加载器设置'),
        ts('方案里原来的内容会被替换'),
        ts('这次替换会记进「历史与回滚」，可以还原'),
      ],
      okLabel: ts('更新'),
      onConfirm: () =>
        post({
          type: 'modProfileUpdate',
          name: profile.name,
          includeConfigs: true,
          includeLoader: true,
        }),
    });
  };

  const openProfileMenu = (anchor: HTMLElement, profile: ModProfileItem) => {
    openContextMenu(anchor, [
      ...(profile.active
        ? [
            {
              label: ts('取消当前方案（不改模组）'),
              onSelect: () => {
                setManagerOpen(false);
                post({ type: 'modProfileClearActive' });
              },
            },
          ]
        : []),
      {
        label: ts('用当前状态更新'),
        icon: <RefreshIcon />,
        onSelect: () => {
          setManagerOpen(false);
          confirmUpdate(profile);
        },
      },
      {
        label: ts('导出为 .mp 包…'),
        icon: <DownloadIcon />,
        onSelect: () => {
          setManagerOpen(false);
          setExportSource('saved');
          setExportSavedName(profile.name);
          setExportName(profile.name);
          setExportNote(profile.note ?? '');
          setExportIncludeBuiltIn(true);
          setExportOpen(true);
        },
      },
      {
        label: ts('改名…'),
        icon: <SlidersIcon />,
        onSelect: () => {
          setManagerOpen(false);
          setRenameTarget(profile);
          setRenameValue(profile.name);
        },
      },
      {
        label: ts('备注…'),
        icon: <InfoIcon />,
        onSelect: () => {
          setManagerOpen(false);
          setNoteTarget(profile);
          setNoteValue(profile.note ?? '');
        },
      },
      { type: 'separator' },
      {
        label: ts('删除…'),
        icon: <TrashIcon />,
        onSelect: () => {
          setManagerOpen(false);
          openConfirmDelete({
            title: `删除方案「${profile.name}」？`,
            lines: [
              ts('只删除这套方案记录，不改动磁盘上的模组与配置'),
              profile.active ? ts('它当前是「当前方案」，删除后当前方案标记会清空') : '',
              ts('删除可以在「历史与回滚」里恢复'),
            ].filter(Boolean),
            onConfirm: () => post({ type: 'modProfileDelete', name: profile.name }),
          });
        },
      },
    ]);
  };

  let hintNode: React.ReactNode;
  if (!modProfiles) {
    hintNode = <span className="v2-muted">{ts('正在读取…')}</span>;
  } else if (modProfiles.error) {
    hintNode = <span style={{ color: 'var(--gp-gold)' }}>{modProfiles.error}</span>;
  } else if (!profiles.length) {
    hintNode = (
      <span className="v2-muted">
        {ts('把当前启用状态、每个模组的配置和加载器设置存成一套，随时一键切换。')}
      </span>
    );
  } else if (active) {
    hintNode = active.note ? (
      active.note
    ) : (
      <span className="v2-muted">
        {active.dirty
          ? ts('当前状态和方案不一致：重新套用，或用「更新当前方案」保存现在的状态。')
          : active.extraCount
            ? `有 ${active.extraCount} 个新安装的模组未纳入此方案（套用不会改动它们），点「更新当前方案」可一并保存。`
            : ts('当前状态与方案一致。')}
      </span>
    );
  } else {
    hintNode = <span className="v2-muted">{ts('当前没有使用方案。')}</span>;
  }

  return (
    <>
      <div className="v2-card" id="v2mProfiles">
        <div className="v2-row">
          <span className="k">{ts('模组方案')}</span>
          <span className="v">
            {active ? (
              <>
                <b>{active.name}</b>{' '}
                {active.dirty ? (
                  <span className="v2-badge warn" title={ts('当前磁盘状态和这个方案不一致')}>
                    {ts('已修改')}
                  </span>
                ) : (
                  <span className="v2-badge" title={ts('当前状态就是这个方案')}>
                    {ts('已应用')}
                  </span>
                )}{' '}
                {active.missingCount ? (
                  <span
                    className="v2-badge warn"
                    title={`方案里有 ${active.missingCount} 个模组当前没装，套用时会跳过`}
                  >
                    缺 {active.missingCount} 个模组
                  </span>
                ) : null}{' '}
                {active.extraCount ? (
                  <span
                    className="v2-tag blue"
                    title={`当前有 ${active.extraCount} 个新安装的模组尚未记录在此方案中；套用方案不会改动它们，点「更新当前方案」可一并保存`}
                  >
                    +{active.extraCount} 个未纳入方案
                  </span>
                ) : null}
                <br />
                {hintNode}
              </>
            ) : (
              hintNode
            )}
          </span>
          <select
            className="v2-select"
            aria-label={ts('选择模组方案')}
            disabled={!profiles.length || profileBusy}
            value={active?.name ?? ''}
            onChange={(e) => {
              const name = e.target.value;
              if (!name) {
                post({ type: 'modProfileClearActive' });
              } else {
                chooseProfile(name);
              }
            }}
          >
            {!profiles.length ? (
              <option value="">{ts('还没有保存方案')}</option>
            ) : (
              <>
                <option value="">{ts('不使用方案（保持当前）')}</option>
                {profiles.map((p) => {
                  const suffix =
                    (p.active && p.dirty ? '（已修改）' : '') +
                    (p.missingCount ? `（缺 ${p.missingCount} 个模组）` : '') +
                    (p.extraCount ? `（+${p.extraCount} 未纳入）` : '');
                  return (
                    <option key={p.name} value={p.name}>
                      {p.name}
                      {suffix}
                    </option>
                  );
                })}
              </>
            )}
          </select>
          <button
            type="button"
            className="v2-btn line"
            disabled={!modProfiles || profileBusy || Boolean(modProfiles.error)}
            title={ts('把当前启用状态、模组配置和加载器设置保存成一套')}
            onClick={() => {
              setCapName('');
              setCapNote('');
              setCapCfg(true);
              setCapLdr(true);
              setCaptureOpen(true);
            }}
          >
            {ts('保存当前为新方案…')}
          </button>
          <button
            type="button"
            className="v2-btn ghost"
            disabled={!profiles.length}
            onClick={() => setManagerOpen(true)}
          >
            {ts('管理…')}
          </button>
        </div>

        <div className="v2-row">
          <span className="k">{ts('方案操作')}</span>
          <span className="v">
            <span className="v2-muted">
              {active
                ? ts('「更新」会把当前状态写回方案；「历史与回滚」可以撤销最近的操作。')
                : ts('套用方案会启用 / 停用模组、改写模组配置和加载器设置，重启游戏后生效。')}
            </span>
          </span>
          <button
            type="button"
            className="v2-btn line"
            disabled={!active || profileBusy}
            onClick={() => active && confirmUpdate(active)}
          >
            {ts('更新当前方案')}
          </button>
          <button
            type="button"
            className="v2-btn line"
            disabled={!modProfiles || profileBusy || Boolean(modProfiles.error)}
            title={ts('把全部模组本体、模组配置与加载器设置打包导出为 .mp 文件，可在别的电脑一键还原')}
            onClick={() => {
              if (active && !active.dirty) {
                setExportSource('saved');
                setExportSavedName(active.name);
                setExportName(active.name);
                setExportNote(active.note ?? '');
              } else {
                setExportSource('current');
                setExportSavedName(active?.name ?? profiles[0]?.name ?? '');
                setExportName(active?.name ?? '');
                setExportNote(active?.note ?? '');
              }
              setExportIncludeBuiltIn(true);
              setExportOpen(true);
            }}
          >
            {ts('导出方案包 (.mp)…')}
          </button>
          <button
            type="button"
            className="v2-btn line"
            disabled={!modProfiles || profileBusy || Boolean(modProfiles.error)}
            title={ts('从 .mp 或 .zip 方案包安装全部模组、模组配置与加载器设置')}
            onClick={() => post({ type: 'modProfilePickPackage' })}
          >
            {ts('导入方案包…')}
          </button>
          <button
            type="button"
            className="v2-btn ghost"
            onClick={() => post({ type: 'modHistoryList' })}
          >
            {ts('历史与回滚')}
          </button>
        </div>
      </div>

      {/* Save Capture Modal */}
      <Dialog
        open={captureOpen}
        onClose={() => setCaptureOpen(false)}
        closedby="any"
        size="narrow"
        label={ts('保存当前为新方案')}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const cleanName = capName.trim();
            if (!cleanName || captureError) return;
            setCaptureOpen(false);
            post({
              type: 'modProfileCapture',
              name: cleanName,
              note: capNote.trim(),
              includeConfigs: capCfg,
              includeLoader: capLdr,
            });
          }}
        >
          <div className="v2-modal-head">
            <b>{ts('保存当前为新方案')}</b>
            <button
              type="button"
              className="v2-icon-btn"
              aria-label={ts('关闭')}
              onClick={() => setCaptureOpen(false)}
            >
              <CloseIcon />
            </button>
          </div>
          <div className="v2-modal-body v2-modal-form-body">
            <div className="v2-field">
              <label htmlFor="modProfileCapName">
                <span className="v2-field-title">
                  {ts('方案名称')}
                  <span className="v2-field-req" aria-hidden="true">*</span>
                </span>
                <span className="v2-field-count">
                  {capName.length}/{nameRule.maxLength}
                </span>
              </label>
              <input
                id="modProfileCapName"
                type="text"
                className="v2-input"
                autoFocus
                maxLength={nameRule.maxLength}
                spellCheck={false}
                autoComplete="off"
                aria-invalid={Boolean(captureError) || undefined}
                placeholder={ts('例如：PVE 日常')}
                value={capName}
                onChange={(e) => setCapName(e.target.value)}
              />
              {captureError ? (
                <p className="v2-field-error">{captureError}</p>
              ) : (
                <small>
                  {capName.trim()
                    ? ts('名称可用。')
                    : `方案名可以用中文、数字、空格、下划线和连字符，最多 ${nameRule.maxLength} 个字符。`}
                </small>
              )}
            </div>

            <div className="v2-field">
              <label htmlFor="modProfileCapNote">
                <span className="v2-field-title">{ts('备注（可选）')}</span>
                <span className="v2-field-count">
                  {capNote.length}/{maxNoteLength}
                </span>
              </label>
              <input
                id="modProfileCapNote"
                type="text"
                className="v2-input"
                maxLength={maxNoteLength}
                spellCheck={false}
                placeholder={ts('例如：只开胜率助手和面板')}
                value={capNote}
                onChange={(e) => setCapNote(e.target.value)}
              />
            </div>

            <label className={styles.utilCheckRow}>
              <input type="checkbox" checked={capCfg} onChange={(e) => setCapCfg(e.target.checked)} />
              <span>{ts('包含每个模组的配置文件')}</span>
            </label>
            <label className={styles.utilCheckRow}>
              <input type="checkbox" checked={capLdr} onChange={(e) => setCapLdr(e.target.checked)} />
              <span>{ts('包含加载器设置（倍速、控制台、绕过、日志等）')}</span>
            </label>
            <p className="v2-field-hint">
              {ts('方案不包含模组本体（DLL / 资源）；换到别的游戏目录时，缺的模组会被跳过。保存后它会成为当前方案。')}
            </p>
          </div>
          <div className="v2-modal-foot">
            <button type="button" className="v2-btn ghost" onClick={() => setCaptureOpen(false)}>
              {ts('取消')}
            </button>
            <button
              type="submit"
              className="v2-btn primary"
              disabled={!capName.trim() || Boolean(captureError)}
            >
              {ts('保存')}
            </button>
          </div>
        </form>
      </Dialog>

      {/* Profile Manager Modal */}
      <Dialog
        open={managerOpen}
        onClose={() => setManagerOpen(false)}
        closedby="any"
        size="wide"
        label={ts('模组方案')}
      >
        <div className="v2-modal-head">
          <b>{ts('模组方案')}</b>
          <button type="button" className="v2-icon-btn" onClick={() => setManagerOpen(false)}>
            <CloseIcon />
          </button>
        </div>
        <div style={{ padding: '4px 0 6px' }}>
          {profiles.length ? (
            profiles.map((p) => (
              <div key={p.name} className="v2-row">
                <span className="k">
                  {p.name}{' '}
                  {p.active ? <span className="v2-tag blue">{ts('当前')}</span> : null}
                  {p.active && p.dirty ? <span className="v2-badge warn">{ts('已修改')}</span> : null}
                  {p.missingCount ? <span className="v2-badge warn">缺 {p.missingCount} 个模组</span> : null}{' '}
                  {p.extraCount ? <span className="v2-tag blue">+{p.extraCount} 未纳入</span> : null}
                </span>
                <span className="v" style={{ fontSize: 12 }}>
                  {p.modCount ?? 0} 个模组（{p.enabledCount ?? 0} 启用）· 更新于 {fmtTime(p.updatedAtUtc)}
                  {p.note ? (
                    <>
                      <br />
                      {p.note}
                    </>
                  ) : null}
                </span>
                {p.active ? (
                  <button
                    type="button"
                    className="v2-btn line"
                    disabled={!p.dirty}
                    onClick={() => {
                      setManagerOpen(false);
                      chooseProfile(p.name);
                    }}
                  >
                    {ts('重新套用')}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="v2-btn line"
                    onClick={() => {
                      setManagerOpen(false);
                      chooseProfile(p.name);
                    }}
                  >
                    {ts('套用')}
                  </button>
                )}
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={(e) => openProfileMenu(e.currentTarget, p)}
                >
                  {ts('更多')}
                </button>
              </div>
            ))
          ) : (
            <div className="v2-empty">{ts('还没有保存方案。回到模组页点「保存当前为新方案」。')}</div>
          )}
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button
            type="button"
            className="v2-btn line"
            disabled={!modProfiles || profileBusy || Boolean(modProfiles.error)}
            onClick={() => {
              setManagerOpen(false);
              post({ type: 'modProfilePickPackage' });
            }}
          >
            {ts('导入方案包…')}
          </button>
          <button
            type="button"
            className="v2-btn line"
            onClick={() => {
              setManagerOpen(false);
              post({ type: 'modHistoryList' });
            }}
          >
            {ts('历史与回滚')}
          </button>
          <button type="button" className="v2-btn ghost" onClick={() => setManagerOpen(false)}>
            {ts('关闭')}
          </button>
        </div>
      </Dialog>

      {/* Rename Modal */}
      <Dialog
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        closedby="any"
        size="narrow"
        label={ts('重命名方案')}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!renameTarget || renameError || renameValue.trim() === renameTarget.name) return;
            const newName = renameValue.trim();
            setRenameTarget(null);
            post({ type: 'modProfileRename', name: renameTarget.name, newName });
          }}
        >
          <div className="v2-modal-head">
            <b>{ts('重命名方案')}</b>
            <button
              type="button"
              className="v2-icon-btn"
              aria-label={ts('关闭')}
              onClick={() => setRenameTarget(null)}
            >
              <CloseIcon />
            </button>
          </div>
          <div className="v2-modal-body v2-modal-form-body">
            <div className="v2-field">
              <label htmlFor="modProfileRenameInput">
                <span className="v2-field-title">{ts('新方案名称')}</span>
                <span className="v2-field-count">
                  {renameValue.length}/{nameRule.maxLength}
                </span>
              </label>
              <input
                id="modProfileRenameInput"
                type="text"
                className="v2-input"
                autoFocus
                maxLength={nameRule.maxLength}
                spellCheck={false}
                aria-invalid={Boolean(renameError) || undefined}
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
              />
              {renameError ? <p className="v2-field-error">{renameError}</p> : null}
            </div>
          </div>
          <div className="v2-modal-foot">
            <button type="button" className="v2-btn ghost" onClick={() => setRenameTarget(null)}>
              {ts('取消')}
            </button>
            <button
              type="submit"
              className="v2-btn primary"
              disabled={Boolean(renameError) || renameValue.trim() === renameTarget?.name}
            >
              {ts('改名')}
            </button>
          </div>
        </form>
      </Dialog>

      {/* Note Modal */}
      <Dialog
        open={Boolean(noteTarget)}
        onClose={() => setNoteTarget(null)}
        closedby="any"
        size="narrow"
        label={ts('方案备注')}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!noteTarget) return;
            const target = noteTarget.name;
            setNoteTarget(null);
            post({ type: 'modProfileSetNote', name: target, note: noteValue.trim() });
          }}
        >
          <div className="v2-modal-head">
            <b>{ts('方案备注')}</b>
            <button
              type="button"
              className="v2-icon-btn"
              aria-label={ts('关闭')}
              onClick={() => setNoteTarget(null)}
            >
              <CloseIcon />
            </button>
          </div>
          <div className="v2-modal-body v2-modal-form-body">
            <div className="v2-field">
              <label htmlFor="modProfileNoteInput">
                <span className="v2-field-title">{ts('备注内容')}</span>
                <span className="v2-field-count">
                  {noteValue.length}/{maxNoteLength}
                </span>
              </label>
              <textarea
                id="modProfileNoteInput"
                className="v2-textarea"
                rows={3}
                autoFocus
                maxLength={maxNoteLength}
                spellCheck={false}
                value={noteValue}
                onChange={(e) => setNoteValue(e.target.value)}
              />
              <small>{ts('只保存在本机的方案文件里。')}</small>
            </div>
          </div>
          <div className="v2-modal-foot">
            <button type="button" className="v2-btn ghost" onClick={() => setNoteTarget(null)}>
              {ts('取消')}
            </button>
            <button type="submit" className="v2-btn primary">
              {ts('保存')}
            </button>
          </div>
        </form>
      </Dialog>

      {/* Apply Plan Confirmation */}
      <Dialog
        open={Boolean(profilePlanModal)}
        onClose={() => setProfilePlanModal(null)}
        closedby="any"
        size="narrow"
        label={ts('套用方案')}
      >
        {profilePlanModal?.blocked ? (
          <>
            <div className="v2-confirm">
              <div className="v2-confirm-icon" style={{ background: 'rgba(250,204,21,.12)', color: 'var(--gp-gold)' }}>
                <InfoIcon />
              </div>
              <div>
                <b className="v2-confirm-title">现在不能套用方案「{profilePlanModal.name}」</b>
                <ul className="v2-confirm-lines">
                  <li>{profilePlanModal.blockReason}</li>
                </ul>
              </div>
            </div>
            <div className="v2-modal-foot">
              <span className="v2-top-spacer" />
              <button type="button" className="v2-btn ghost" onClick={() => setProfilePlanModal(null)}>
                {ts('知道了')}
              </button>
            </div>
          </>
        ) : profilePlanModal ? (
          <>
            <div className="v2-confirm">
              <div className="v2-confirm-icon" style={{ background: 'rgba(56,189,248,.12)', color: 'var(--gp-blue)' }}>
                <SlidersIcon />
              </div>
              <div>
                <b className="v2-confirm-title">套用方案「{profilePlanModal.name}」？</b>
                <ul className="v2-confirm-lines">
                  {(profilePlanModal.details ?? []).map((d, idx) => (
                    <li key={idx}>{d}</li>
                  ))}
                </ul>
                <p className="v2-muted" style={{ margin: '6px 0 0', fontSize: 12, lineHeight: 1.6 }}>
                  {ts('会改写模组目录、模组配置和加载器设置，重启游戏后生效。套用前的状态会记进「历史与回滚」。')}
                </p>
              </div>
            </div>
            <div className="v2-modal-foot">
              <span className="v2-top-spacer" />
              <button type="button" className="v2-btn ghost" onClick={() => setProfilePlanModal(null)}>
                {ts('取消')}
              </button>
              <button
                type="button"
                className="v2-btn primary"
                onClick={() => {
                  const name = profilePlanModal.name;
                  setProfilePlanModal(null);
                  setProfileBusy(true);
                  post({ type: 'modProfileApply', name });
                }}
              >
                {profilePlanModal.hasChanges ? ts('套用') : ts('设为当前')}
              </button>
            </div>
          </>
        ) : null}
      </Dialog>

      {/* Partial Apply Result */}
      <Dialog
        open={Boolean(profileApplyResultModal && !profileApplyResultModal.ok)}
        onClose={() => setProfileApplyResultModal(null)}
        closedby="any"
        size="narrow"
        label={ts('方案没有完全套用')}
      >
        <div className="v2-confirm">
          <div className="v2-confirm-icon" style={{ background: 'rgba(250,204,21,.12)', color: 'var(--gp-gold)' }}>
            <InfoIcon />
          </div>
          <div>
            <b className="v2-confirm-title">{ts('方案没有完全套用')}</b>
            <p className="v2-muted" style={{ margin: '0 0 6px', fontSize: 12 }}>
              {profileApplyResultModal?.message || ''}
            </p>
            <ul className="v2-confirm-lines">
              {(profileApplyResultModal?.failed ?? []).length
                ? profileApplyResultModal!.failed!.map((f, i) => <li key={i}>{f}</li>)
                : <li>{ts('没有失败项')}</li>}
              {(profileApplyResultModal?.skipped ?? []).map((s, i) => (
                <li key={`s-${i}`}>{s}</li>
              ))}
            </ul>
            <p className="v2-muted" style={{ margin: '6px 0 0', fontSize: 12 }}>
              {ts('可以用「历史与回滚」把这次改动还原。')}
            </p>
          </div>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={() => setProfileApplyResultModal(null)}>
            {ts('关闭')}
          </button>
          <button
            type="button"
            className="v2-btn line"
            onClick={() => {
              setProfileApplyResultModal(null);
              post({ type: 'modHistoryList' });
            }}
          >
            {ts('历史与回滚')}
          </button>
        </div>
      </Dialog>

      {/* History & Rollback Modal */}
      <Dialog
        open={Boolean(historyModal)}
        onClose={() => setHistoryModal(null)}
        closedby="any"
        size="wide"
        label={ts('历史与回滚')}
      >
        <div className="v2-modal-head">
          <b>{ts('历史与回滚')}</b>
          <button type="button" className="v2-icon-btn" onClick={() => setHistoryModal(null)}>
            <CloseIcon />
          </button>
        </div>
        <div style={{ padding: '4px 0 6px' }}>
          {(historyModal?.entries ?? []).length ? (
            historyModal!.entries.map((entry) => {
              const canRollback = !entry.rolledBack && (!entry.hasMods || !historyModal?.gameRunning);
              const reason = entry.rolledBack
                ? ts('这条已经回滚过了')
                : entry.hasMods && historyModal?.gameRunning
                  ? ts('游戏正在运行：先退出游戏再回滚模组文件')
                  : '';
              return (
                <div key={entry.id} className="v2-row">
                  <span className="k">
                    {entry.title}{' '}
                    {entry.rolledBack ? (
                      <span className="v2-badge">{ts('已回滚')}</span>
                    ) : !entry.completed ? (
                      <span className="v2-badge warn">{ts('未完成')}</span>
                    ) : null}
                  </span>
                  <span className="v" style={{ fontSize: 12 }}>
                    {fmtTime(entry.createdAtUtc)}
                    {entry.modCount ? ` · 涉及 ${entry.modCount} 个模组` : ''}
                    {entry.hasLoaderConfig ? ' · 加载器配置' : ''}
                    {entry.hasProfiles ? ' · 方案文件' : ''}
                  </span>
                  <button
                    type="button"
                    className="v2-btn line"
                    disabled={!canRollback}
                    title={reason}
                    onClick={() => {
                      openConfirmDelete({
                        title: `回滚「${entry.title}」？`,
                        lines: [
                          `时间：${fmtTime(entry.createdAtUtc)}`,
                          ts('会按当时的原始内容还原模组目录位置、模组配置与加载器配置'),
                          ts('操作之后被改过的文件会提示冲突，不会静默覆盖'),
                          entry.hasMods ? ts('游戏正在运行的话需要先退出') : ts('只改配置文件，不影响正在运行的游戏'),
                        ],
                        okLabel: ts('回滚'),
                        onConfirm: () => {
                          setHistoryModal(null);
                          setProfileBusy(true);
                          post({ type: 'modHistoryRollback', id: entry.id, force: false });
                        },
                      });
                    }}
                  >
                    {ts('回滚')}
                  </button>
                </div>
              );
            })
          ) : (
            <div className="v2-empty">{ts('还没有可回滚的操作。')}</div>
          )}
        </div>
        <p className="v2-muted" style={{ margin: 0, padding: '0 18px 10px', fontSize: 12, lineHeight: 1.6 }}>
          {ts('每个操作前的文件都按原始字节保存，回滚会把模组目录位置、模组配置和加载器配置还原到那一刻。保留最近 20 条 / 30 天。')}
        </p>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={() => setHistoryModal(null)}>
            {ts('关闭')}
          </button>
        </div>
      </Dialog>

      {/* History Rollback Conflict Modal */}
      <Dialog
        open={Boolean(rollbackConflictModal)}
        onClose={() => setRollbackConflictModal(null)}
        closedby="any"
        size="narrow"
        label={ts('回滚结果')}
      >
        {rollbackConflictModal?.needsForce ? (
          <>
            <div className="v2-confirm">
              <div className="v2-confirm-icon" style={{ background: 'rgba(250,204,21,.12)', color: 'var(--gp-gold)' }}>
                <InfoIcon />
              </div>
              <div>
                <b className="v2-confirm-title">{ts('有文件在操作之后被改过')}</b>
                <ul className="v2-confirm-lines">
                  {(rollbackConflictModal.conflicts ?? []).map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
                <p className="v2-muted" style={{ margin: '6px 0 0', fontSize: 12 }}>
                  {ts('强制回滚会用当初的记录覆盖这些改动。')}
                </p>
              </div>
            </div>
            <div className="v2-modal-foot">
              <span className="v2-top-spacer" />
              <button
                type="button"
                className="v2-btn ghost"
                onClick={() => setRollbackConflictModal(null)}
              >
                {ts('取消')}
              </button>
              <button
                type="button"
                className="v2-btn danger-fill"
                onClick={() => {
                  const id = rollbackConflictModal.id;
                  setRollbackConflictModal(null);
                  if (id) {
                    setProfileBusy(true);
                    post({ type: 'modHistoryRollback', id, force: true });
                  }
                }}
              >
                {ts('强制回滚')}
              </button>
            </div>
          </>
        ) : rollbackConflictModal ? (
          <>
            <div className="v2-confirm">
              <div className="v2-confirm-icon" style={{ background: 'rgba(250,204,21,.12)', color: 'var(--gp-gold)' }}>
                <InfoIcon />
              </div>
              <div>
                <b className="v2-confirm-title">{ts('回滚没有完全成功')}</b>
                <p className="v2-muted" style={{ margin: '0 0 6px', fontSize: 12 }}>
                  {rollbackConflictModal.message || ''}
                </p>
                <ul className="v2-confirm-lines">
                  {(rollbackConflictModal.failed ?? []).length
                    ? rollbackConflictModal.failed!.map((f, i) => <li key={i}>{f}</li>)
                    : <li>{ts('没有失败项')}</li>}
                </ul>
              </div>
            </div>
            <div className="v2-modal-foot">
              <span className="v2-top-spacer" />
              <button
                type="button"
                className="v2-btn ghost"
                onClick={() => setRollbackConflictModal(null)}
              >
                {ts('关闭')}
              </button>
            </div>
          </>
        ) : null}
      </Dialog>

      {/* Export .mp Package Modal */}
      <Dialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        closedby="any"
        size="narrow"
        label={ts('导出模组方案包')}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setExportOpen(false);
            post({
              type: 'modProfileExportPackage',
              profileName: exportSource === 'saved' ? exportSavedName : '',
              exportName: exportSource === 'current' ? exportName.trim() : '',
              note: exportSource === 'current' ? exportNote.trim() : '',
              includeBuiltInBinaries: exportIncludeBuiltIn,
            });
          }}
        >
          <div className="v2-modal-head">
            <b>{ts('导出模组方案包 (.mp)')}</b>
            <button
              type="button"
              className="v2-icon-btn"
              aria-label={ts('关闭')}
              onClick={() => setExportOpen(false)}
            >
              <CloseIcon />
            </button>
          </div>
          <div className="v2-modal-body v2-modal-form-body">
            {profiles.length > 0 ? (
              <div className="v2-field">
                <label htmlFor="modProfileExportSource">
                  <span className="v2-field-title">{ts('导出内容来源')}</span>
                </label>
                <select
                  id="modProfileExportSource"
                  className="v2-select"
                  value={exportSource}
                  onChange={(e) => setExportSource(e.target.value === 'saved' ? 'saved' : 'current')}
                >
                  <option value="current">{ts('当前游戏目录状态（全部已装模组与配置）')}</option>
                  <option value="saved">{ts('已保存方案')}</option>
                </select>
              </div>
            ) : null}

            {exportSource === 'saved' && profiles.length > 0 ? (
              <div className="v2-field">
                <label htmlFor="modProfileExportSaved">
                  <span className="v2-field-title">{ts('选择已保存方案')}</span>
                </label>
                <select
                  id="modProfileExportSaved"
                  className="v2-select"
                  value={exportSavedName}
                  onChange={(e) => setExportSavedName(e.target.value)}
                >
                  {profiles.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <>
                <div className="v2-field">
                  <label htmlFor="modProfileExportName">
                    <span className="v2-field-title">{ts('包内方案名称')}</span>
                    <span className="v2-field-count">
                      {exportName.length}/{nameRule.maxLength}
                    </span>
                  </label>
                  <input
                    id="modProfileExportName"
                    type="text"
                    className="v2-input"
                    maxLength={nameRule.maxLength}
                    spellCheck={false}
                    placeholder={ts('留空则使用导出文件名')}
                    value={exportName}
                    onChange={(e) => setExportName(e.target.value)}
                  />
                </div>
                <div className="v2-field">
                  <label htmlFor="modProfileExportNote">
                    <span className="v2-field-title">{ts('备注（可选）')}</span>
                    <span className="v2-field-count">
                      {exportNote.length}/{maxNoteLength}
                    </span>
                  </label>
                  <input
                    id="modProfileExportNote"
                    type="text"
                    className="v2-input"
                    maxLength={maxNoteLength}
                    spellCheck={false}
                    placeholder={ts('例如：给朋友联机用的一套模组')}
                    value={exportNote}
                    onChange={(e) => setExportNote(e.target.value)}
                  />
                </div>
              </>
            )}

            <label className={styles.utilCheckRow}>
              <input
                type="checkbox"
                checked={exportIncludeBuiltIn}
                onChange={(e) => setExportIncludeBuiltIn(e.target.checked)}
              />
              <span>{ts('包含内置模组本体（推荐，确保其它电脑版本一致）')}</span>
            </label>
            <p className="v2-field-hint">
              {ts('将完整导出模组本体（DLL 与资源）、全部模组配置（config.json）以及加载器设置（doorstop_config.json、boot-overlay.json），不限制包大小。')}
            </p>
          </div>
          <div className="v2-modal-foot">
            <button type="button" className="v2-btn ghost" onClick={() => setExportOpen(false)}>
              {ts('取消')}
            </button>
            <button
              type="submit"
              className="v2-btn primary"
              disabled={exportSource === 'saved' && !exportSavedName}
            >
              {ts('选择位置并导出…')}
            </button>
          </div>
        </form>
      </Dialog>

      {/* Import .mp / .zip Preview Modal */}
      <Dialog
        open={Boolean(profilePackageInspectionModal)}
        onClose={() => setProfilePackageInspectionModal(null)}
        closedby="any"
        size="wide"
        label={ts('导入模组方案包')}
      >
        {profilePackageInspectionModal?.blocked ? (
          <>
            <div className="v2-confirm">
              <div className="v2-confirm-icon" style={{ background: 'rgba(250,204,21,.12)', color: 'var(--gp-gold)' }}>
                <InfoIcon />
              </div>
              <div>
                <b className="v2-confirm-title">{ts('现在不能导入这个方案包')}</b>
                <ul className="v2-confirm-lines">
                  <li>{profilePackageInspectionModal.blockReason}</li>
                </ul>
              </div>
            </div>
            <div className="v2-modal-foot">
              <span className="v2-top-spacer" />
              <button
                type="button"
                className="v2-btn ghost"
                onClick={() => setProfilePackageInspectionModal(null)}
              >
                {ts('知道了')}
              </button>
            </div>
          </>
        ) : profilePackageInspectionModal ? (
          <>
            <div className="v2-modal-head">
              <b>
                {ts('导入模组方案包')} · {profilePackageInspectionModal.profileName || profilePackageInspectionModal.sourceName}
              </b>
              <button
                type="button"
                className="v2-icon-btn"
                aria-label={ts('关闭')}
                onClick={() => setProfilePackageInspectionModal(null)}
              >
                <CloseIcon />
              </button>
            </div>
            <div className="v2-modal-body v2-modal-form-body">
              <div style={{ fontSize: 12, lineHeight: 1.6 }}>
                <b>{profilePackageInspectionModal.sourceName}</b>{' '}
                <span className="v2-muted">
                  · {(profilePackageInspectionModal.mods ?? []).length} 个模组 · 约{' '}
                  {fmtBytes(profilePackageInspectionModal.totalDeclaredBytes)}
                  {profilePackageInspectionModal.sourceLoaderVersion
                    ? ` · 导出自加载器 v${profilePackageInspectionModal.sourceLoaderVersion}`
                    : ''}
                  {profilePackageInspectionModal.targetSdkVersion
                    ? ` · 目标 SDK ${profilePackageInspectionModal.targetSdkVersion}`
                    : ''}
                </span>
                {profilePackageInspectionModal.note ? (
                  <div className="v2-muted" style={{ marginTop: 4 }}>
                    {profilePackageInspectionModal.note}
                  </div>
                ) : null}
              </div>

              {profilePackageInspectionModal.needsLoaderInstall ? (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: 'rgba(56,189,248,.1)',
                    border: '1px solid rgba(56,189,248,.28)',
                    fontSize: 12,
                    lineHeight: 1.6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                    <UpgradeIcon />
                    <span>{ts('当前游戏目录尚未安装 CesiumLoader 加载器')}</span>
                  </div>
                  <label className={styles.utilCheckRow} style={{ marginTop: 6 }}>
                    <input
                      type="checkbox"
                      checked={impInstallLoader}
                      disabled={!profilePackageInspectionModal.canInstallEmbeddedLoader}
                      onChange={(e) => setImpInstallLoader(e.target.checked)}
                    />
                    <span>
                      先安装内置加载器（v{profilePackageInspectionModal.embeddedLoaderVersion || '内置'}）并导入
                    </span>
                  </label>
                  {profilePackageInspectionModal.hasUnmanagedVersionDll ? (
                    <label className={styles.utilCheckRow} style={{ marginTop: 4 }}>
                      <input
                        type="checkbox"
                        checked={impOverwriteDll}
                        onChange={(e) => setImpOverwriteDll(e.target.checked)}
                      />
                      <span>{ts('允许覆盖游戏目录中来源不明的 version.dll')}</span>
                    </label>
                  ) : null}
                </div>
              ) : null}

              {profilePackageInspectionModal.loaderDisabledWarning ? (
                <div className="v2-field-hint" style={{ color: 'var(--gp-gold)' }}>
                  {ts('当前加载器处于停用或缺少 version.dll 状态，导入后需要恢复加载器才会生效。')}
                </div>
              ) : null}

              <div
                style={{
                  maxHeight: 220,
                  overflowY: 'auto',
                  border: '1px solid var(--gp-border)',
                  borderRadius: 10,
                  padding: '6px 10px',
                }}
              >
                {(profilePackageInspectionModal.mods ?? []).map((m) => {
                  const actionText =
                    m.action === 'install'
                      ? `新装${m.packageVersion ? ` v${m.packageVersion}` : ''}`
                      : m.action === 'upgrade'
                        ? `升级 v${m.installedVersion} → v${m.packageVersion}`
                        : m.action === 'downgrade'
                          ? `降级 v${m.installedVersion} → v${m.packageVersion}`
                          : m.action === 'metadataOnly'
                            ? ts('仅状态与配置')
                            : `同版本${m.packageVersion ? ` v${m.packageVersion}` : ''}`;
                  return (
                    <div
                      key={m.modId}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '5px 0',
                        borderBottom: '1px solid var(--gp-border-soft, rgba(255,255,255,.06))',
                        fontSize: 12,
                      }}
                    >
                      <span>
                        <b>{m.displayName || m.modId}</b>{' '}
                        {m.displayName && m.displayName !== m.modId ? (
                          <span className="v2-muted">({m.modId})</span>
                        ) : null}
                      </span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span className={m.isDowngrade ? 'v2-badge warn' : 'v2-badge'}>{actionText}</span>
                        <span className={m.targetEnabled ? 'v2-tag blue' : 'v2-badge'}>
                          {m.targetEnabled ? ts('启用') : ts('停用')}
                        </span>
                        {m.hasConfig ? (
                          <span className="v2-badge">
                            {m.configWillOverwrite && impOverwriteConfigs ? ts('覆盖配置') : ts('含配置')}
                          </span>
                        ) : null}
                        {m.sdkIncompatible ? (
                          <span className="v2-badge warn">需 SDK {m.sdkVersion}</span>
                        ) : null}
                      </span>
                    </div>
                  );
                })}
              </div>

              <label className={styles.utilCheckRow}>
                <input
                  type="checkbox"
                  checked={impOverwriteConfigs}
                  onChange={(e) => setImpOverwriteConfigs(e.target.checked)}
                />
                <span>{ts('覆盖本机已有模组配置（config.json）')}</span>
              </label>

              {profilePackageInspectionModal.includesLoader ? (
                <label className={styles.utilCheckRow}>
                  <input
                    type="checkbox"
                    checked={impApplyLoader}
                    onChange={(e) => setImpApplyLoader(e.target.checked)}
                  />
                  <span>{ts('套用加载器设置（doorstop_config.json，保留本机多开档案）')}</span>
                </label>
              ) : null}

              {profilePackageInspectionModal.includesBootOverlay ? (
                <label className={styles.utilCheckRow}>
                  <input
                    type="checkbox"
                    checked={impApplyBootOverlay}
                    onChange={(e) => setImpApplyBootOverlay(e.target.checked)}
                  />
                  <span>{ts('套用加载界面配置（boot-overlay.json）')}</span>
                </label>
              ) : null}

              {(profilePackageInspectionModal.extraLocalMods ?? []).length > 0 ? (
                <div>
                  <label className={styles.utilCheckRow}>
                    <input
                      type="checkbox"
                      checked={impDisableExtra}
                      onChange={(e) => setImpDisableExtra(e.target.checked)}
                    />
                    <span>
                      停用方案外的本机其它模组（共 {profilePackageInspectionModal.extraLocalMods!.length} 个）
                    </span>
                  </label>
                  <div className="v2-field-hint" style={{ marginLeft: 24 }}>
                    {profilePackageInspectionModal.extraLocalMods!.slice(0, 6).join('、')}
                    {profilePackageInspectionModal.extraLocalMods!.length > 6
                      ? ` 等 ${profilePackageInspectionModal.extraLocalMods!.length} 个`
                      : ''}
                  </div>
                </div>
              ) : null}

              {profilePackageInspectionModal.hasDowngrade ? (
                <label className={styles.utilCheckRow} style={{ color: 'var(--gp-gold)' }}>
                  <input
                    type="checkbox"
                    checked={impAllowDowngrade}
                    onChange={(e) => setImpAllowDowngrade(e.target.checked)}
                  />
                  <span>{ts('允许用包内较旧版本覆盖本机已装的较新模组（必须勾选才能继续）')}</span>
                </label>
              ) : null}

              {profilePackageInspectionModal.hasProfileNameConflict ? (
                <div className="v2-field">
                  <label htmlFor="modProfileImportConflict">
                    <span className="v2-field-title">
                      本地已有同名方案「{profilePackageInspectionModal.profileName}」
                    </span>
                  </label>
                  <select
                    id="modProfileImportConflict"
                    className="v2-select"
                    value={impConflictMode}
                    onChange={(e) =>
                      setImpConflictMode(
                        e.target.value === 'overwrite'
                          ? 'overwrite'
                          : e.target.value === 'skip'
                            ? 'skip'
                            : 'rename',
                      )
                    }
                  >
                    <option value="rename">
                      自动改名为「{profilePackageInspectionModal.suggestedProfileName}」
                    </option>
                    <option value="overwrite">{ts('覆盖同名本地方案')}</option>
                    <option value="skip">{ts('仅安装模组与配置，不保存到方案列表')}</option>
                  </select>
                </div>
              ) : null}

              {profilePackageInspectionModal.hasSdkIncompatible ? (
                <p className="v2-field-error">
                  {ts('包内存在要求更高 SDK 版本的模组，请先更新本机加载器后再导入。')}
                </p>
              ) : null}
            </div>
            <div className="v2-modal-foot">
              <span className="v2-top-spacer" />
              <button
                type="button"
                className="v2-btn ghost"
                onClick={() => setProfilePackageInspectionModal(null)}
              >
                {ts('取消')}
              </button>
              <button
                type="button"
                className="v2-btn primary"
                disabled={
                  Boolean(profilePackageInspectionModal.hasSdkIncompatible) ||
                  (Boolean(profilePackageInspectionModal.needsLoaderInstall) &&
                    (!profilePackageInspectionModal.canInstallEmbeddedLoader || !impInstallLoader)) ||
                  (Boolean(profilePackageInspectionModal.hasDowngrade) && !impAllowDowngrade)
                }
                onClick={() => {
                  const ins = profilePackageInspectionModal;
                  setProfilePackageInspectionModal(null);
                  setProfileBusy(true);
                  post({
                    type: 'modProfileImportPackage',
                    sourcePath: ins.sourcePath,
                    installEmbeddedLoader: Boolean(ins.needsLoaderInstall && impInstallLoader),
                    overwriteUnmanagedDll: impOverwriteDll,
                    allowDowngrade: impAllowDowngrade,
                    overwriteConfigs: impOverwriteConfigs,
                    applyLoaderConfig: impApplyLoader,
                    applyBootOverlay: impApplyBootOverlay,
                    disableExtraMods: impDisableExtra,
                    profileConflictMode: impConflictMode,
                  });
                }}
              >
                {profilePackageInspectionModal.needsLoaderInstall
                  ? ts('安装内置加载器并导入')
                  : ts('确认并导入')}
              </button>
            </div>
          </>
        ) : null}
      </Dialog>

      {/* Import .mp Package Result Modal */}
      <Dialog
        open={Boolean(profilePackageImportResultModal)}
        onClose={() => setProfilePackageImportResultModal(null)}
        closedby="any"
        size="narrow"
        label={ts('方案包导入结果')}
      >
        {profilePackageImportResultModal ? (
          <>
            <div className="v2-confirm">
              <div className="v2-confirm-icon" style={{ background: 'rgba(250,204,21,.12)', color: 'var(--gp-gold)' }}>
                <InfoIcon />
              </div>
              <div>
                <b className="v2-confirm-title">
                  {profilePackageImportResultModal.ok ? ts('方案包导入完成（含提示）') : ts('方案包没有完全导入')}
                </b>
                <p className="v2-muted" style={{ margin: '0 0 6px', fontSize: 12 }}>
                  {profilePackageImportResultModal.message || ''}
                </p>
                <ul className="v2-confirm-lines">
                  {(profilePackageImportResultModal.failed ?? []).map((f, i) => (
                    <li key={`f-${i}`}>{f}</li>
                  ))}
                  {(profilePackageImportResultModal.skipped ?? []).map((s, i) => (
                    <li key={`s-${i}`}>{s}</li>
                  ))}
                  {(profilePackageImportResultModal.warnings ?? []).map((w, i) => (
                    <li key={`w-${i}`}>{w}</li>
                  ))}
                  {(profilePackageImportResultModal.keptFiles ?? []).map((k, i) => (
                    <li key={`k-${i}`}>旧文件未移入回收站，已保留：{k}</li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="v2-modal-foot">
              <span className="v2-top-spacer" />
              <button
                type="button"
                className="v2-btn ghost"
                onClick={() => setProfilePackageImportResultModal(null)}
              >
                {ts('关闭')}
              </button>
              <button
                type="button"
                className="v2-btn line"
                onClick={() => {
                  setProfilePackageImportResultModal(null);
                  post({ type: 'modHistoryList' });
                }}
              >
                {ts('历史与回滚')}
              </button>
            </div>
          </>
        ) : null}
      </Dialog>
    </>
  );
}
