import { useMemo, useState } from 'react';
import { post } from '@/bridge/host';
import type { ModProfileItem } from '@/bridge/protocol';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import { CloseIcon, InfoIcon, RefreshIcon, SlidersIcon, TrashIcon } from '@/ui/icons';
import { useModsStore } from './modsStore';

function fmtTime(iso?: string): string {
  const t = Date.parse(iso ?? '');
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ModProfilesCard() {
  const { ts } = useI18n();
  const modProfiles = useAppStore((s) => s.modProfiles);
  const openContextMenu = useAppStore((s) => s.openContextMenu);
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);

  const profileBusy = useModsStore((s) => s.profileBusy);
  const profilePlanModal = useModsStore((s) => s.profilePlanModal);
  const profileApplyResultModal = useModsStore((s) => s.profileApplyResultModal);
  const historyModal = useModsStore((s) => s.historyModal);
  const rollbackConflictModal = useModsStore((s) => s.rollbackConflictModal);

  const setProfileBusy = useModsStore((s) => s.setProfileBusy);
  const setProfilePlanModal = useModsStore((s) => s.setProfilePlanModal);
  const setProfileApplyResultModal = useModsStore((s) => s.setProfileApplyResultModal);
  const setHistoryModal = useModsStore((s) => s.setHistoryModal);
  const setRollbackConflictModal = useModsStore((s) => s.setRollbackConflictModal);

  const [captureOpen, setCaptureOpen] = useState(false);
  const [capName, setCapName] = useState('');
  const [capNote, setCapNote] = useState('');
  const [capCfg, setCapCfg] = useState(true);
  const [capLdr, setCapLdr] = useState(true);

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
                    (p.missingCount ? `（缺 ${p.missingCount} 个模组）` : '');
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

            <label className="util-check-row">
              <input type="checkbox" checked={capCfg} onChange={(e) => setCapCfg(e.target.checked)} />
              <span>{ts('包含每个模组的配置文件')}</span>
            </label>
            <label className="util-check-row">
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
                  {p.missingCount ? <span className="v2-badge warn">缺 {p.missingCount} 个模组</span> : null}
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
    </>
  );
}
