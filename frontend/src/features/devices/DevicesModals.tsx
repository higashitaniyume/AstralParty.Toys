import { useEffect, useId, useState } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { Dialog } from '@/ui/Dialog';
import { CheckIcon, CloseIcon } from '@/ui/icons';
import { AlertTriangleIcon } from './devicesIcons';
import { useDevicesStore, type MobileConfigFieldDto } from './devicesStore';

interface FieldDraft {
  key: string;
  kind: string;
  boolValue: boolean;
  textValue: string;
}

export function DevicesModals() {
  const { ts } = useI18n();
  const configModal = useDevicesStore((s) => s.configModal);
  const closeConfigModal = useDevicesStore((s) => s.closeConfigModal);
  const setBusyLabel = useDevicesStore((s) => s.setBusyLabel);

  const experimentalOpen = useDevicesStore((s) => s.experimentalOpen);
  const closeExperimentalNotice = useDevicesStore((s) => s.closeExperimentalNotice);

  const [drafts, setDrafts] = useState<Record<string, FieldDraft>>({});
  const [showRaw, setShowRaw] = useState(false);

  const configTitleId = useId();
  const expTitleId = useId();
  const expDescId = useId();

  useEffect(() => {
    if (!configModal?.open) {
      setDrafts({});
      setShowRaw(false);
      return;
    }
    const next: Record<string, FieldDraft> = {};
    for (const f of configModal.fields) {
      next[f.name] = {
        key: f.name,
        kind: f.kind,
        boolValue: Boolean(f.boolValue),
        textValue: f.kind === 'number' ? String(f.numberValue) : (f.stringValue ?? ''),
      };
    }
    setDrafts(next);
    setShowRaw(configModal.fields.every((f) => f.kind === 'other'));
  }, [configModal]);

  const handleSaveConfig = () => {
    if (!configModal) return;
    const changes: Array<{ key: string; kind: string; value: string }> = [];
    for (const field of configModal.fields) {
      if (field.kind === 'other') continue;
      const d = drafts[field.name];
      if (!d) continue;
      if (field.kind === 'bool') {
        if (d.boolValue !== Boolean(field.boolValue)) {
          changes.push({ key: field.name, kind: 'bool', value: d.boolValue ? 'true' : 'false' });
        }
      } else if (field.kind === 'number') {
        const origStr = String(field.numberValue);
        if (d.textValue.trim() !== origStr && d.textValue.trim() !== '') {
          changes.push({ key: field.name, kind: 'number', value: d.textValue.trim() });
        }
      } else {
        if (d.textValue !== (field.stringValue ?? '')) {
          changes.push({ key: field.name, kind: 'string', value: d.textValue });
        }
      }
    }

    setBusyLabel(`${ts('保存配置')}: ${configModal.modId}`);
    post({
      type: 'deviceSetModConfig',
      targetId: configModal.targetId,
      modId: configModal.modId,
      changes,
    });
    closeConfigModal();
  };

  const renderField = (field: MobileConfigFieldDto) => {
    const draft = drafts[field.name];
    return (
      <div key={field.name} className="dv-config-field">
        <div className="dv-config-row">
          <span className="dv-config-label">{field.name}</span>
          {field.kind === 'bool' ? (
            <label className="v2-switch">
              <input
                type="checkbox"
                aria-label={field.name}
                checked={draft ? draft.boolValue : Boolean(field.boolValue)}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setDrafts((prev) => ({
                    ...prev,
                    [field.name]: {
                      key: field.name,
                      kind: 'bool',
                      boolValue: checked,
                      textValue: '',
                    },
                  }));
                }}
              />
              <span aria-hidden="true" />
            </label>
          ) : (
            <span className="dv-pill">{field.kind}</span>
          )}
        </div>
        {field.comment ? <div className="dv-config-comment">{field.comment}</div> : null}
        {field.kind === 'number' || field.kind === 'string' ? (
          <input
            type={field.kind === 'number' ? 'number' : 'text'}
            step={field.kind === 'number' ? 'any' : undefined}
            className="dv-input"
            value={draft ? draft.textValue : ''}
            onChange={(e) => {
              const value = e.target.value;
              setDrafts((prev) => ({
                ...prev,
                [field.name]: {
                  key: field.name,
                  kind: field.kind,
                  boolValue: false,
                  textValue: value,
                },
              }));
            }}
          />
        ) : field.kind === 'other' ? (
          <div className="dv-config-comment">
            {ts('复合结构字段请直接参考原文或前往设备容器文件编辑 config.json。')}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <>
      <Dialog
        open={Boolean(configModal?.open)}
        onClose={closeConfigModal}
        size="default"
        labelledBy={configTitleId}
      >
        {configModal ? (
          <>
            <div className="v2-modal-head">
              <h2>
                <span id={configTitleId}>{configModal.modId}</span>
                <span className="dv-pill" style={{ marginLeft: 8 }}>
                  config.json
                </span>
              </h2>
              <button
                type="button"
                className="v2-icon-btn"
                aria-label={ts('关闭')}
                onClick={closeConfigModal}
              >
                <CloseIcon />
              </button>
            </div>
            <div className="v2-modal-body v2-modal-form-body">
              <div className="dv-panel-toolbar">
                <span className="dv-payload-path">{configModal.path}</span>
                <button
                  type="button"
                  className="v2-btn line sm"
                  onClick={() => setShowRaw((v) => !v)}
                >
                  {showRaw ? ts('返回表单视图') : ts('查看原始 JSON')}
                </button>
              </div>
              {showRaw ? (
                <pre className="dv-file-pre">{configModal.text}</pre>
              ) : configModal.fields.length === 0 ? (
                <div className="dv-muted">{ts('配置文件没有可编辑的标量字段。')}</div>
              ) : (
                <div className="dv-config-form">{configModal.fields.map(renderField)}</div>
              )}
            </div>
            <div className="v2-modal-foot">
              <button type="button" className="v2-btn ghost" onClick={closeConfigModal}>
                {ts('取消')}
              </button>
              <button
                type="button"
                className="v2-btn primary"
                disabled={configModal.fields.filter((f) => f.kind !== 'other').length === 0}
                onClick={handleSaveConfig}
              >
                <CheckIcon />
                <span>{ts('保存修改')}</span>
              </button>
            </div>
          </>
        ) : null}
      </Dialog>

      <Dialog
        open={experimentalOpen}
        onClose={() => closeExperimentalNotice(true)}
        closedby="any"
        className="dv-experimental-dialog"
        labelledBy={expTitleId}
      >
        <div className="dv-experimental-form" aria-describedby={expDescId}>
          <div className="dv-experimental-head">
            <div className="dv-experimental-heading">
              <AlertTriangleIcon />
              <h2 id={expTitleId} className="dv-experimental-title">
                {ts('移动端实验性功能提示')}
              </h2>
            </div>
            <button
              type="button"
              className="v2-icon-btn dv-experimental-close"
              aria-label={ts('关闭')}
              onClick={() => closeExperimentalNotice(true)}
            >
              <CloseIcon />
            </button>
          </div>
          <div className="dv-experimental-body">
            <p className="dv-experimental-warn">
              {ts('移动端支持仍在持续完善中，部分功能可能与桌面版存在差异或受系统权限限制。')}
            </p>
            <p id={expDescId} className="dv-experimental-lead">
              {ts('使用前请注意以下事项：')}
            </p>
            <ul className="dv-experimental-points">
              <li>
                {ts(
                  '请先至少完整启动一次游戏完成热更下载，再执行「部署并注入」或「修改文件」。',
                )}
              </li>
              <li>
                {ts(
                  '安卓设备如果游戏已启动过一次，部分新版本系统可能会锁定 Android/data 写权限，只允许覆盖已有文件而不允许新建目录/文件（需要清除数据重装目录或使用 root）。',
                )}
              </li>
              <li>
                {ts(
                  '并非所有桌面版模组都兼容移动端（iOS / Android 运行环境及 Il2Cpp 差异），如遇闪退请还原或禁用对应模组。',
                )}
              </li>
            </ul>
            <div className="dv-experimental-foot">
              <button
                type="button"
                className="v2-btn ghost"
                onClick={() => closeExperimentalNotice(false)}
              >
                {ts('关闭')}
              </button>
              <button
                type="button"
                className="v2-btn primary"
                autoFocus
                onClick={() => closeExperimentalNotice(true)}
              >
                {ts('我已知晓')}
              </button>
            </div>
          </div>
        </div>
      </Dialog>
    </>
  );
}

export function DevicesCornerHud() {
  const { ts } = useI18n();
  const busy = useDevicesStore((s) => s.busy);
  const busyLabel = useDevicesStore((s) => s.busyLabel);
  const cornerToast = useDevicesStore((s) => s.cornerToast);
  const dismissCornerToast = useDevicesStore((s) => s.dismissCornerToast);

  if (!busy.active && !cornerToast) return null;

  const pct = Math.max(0, Math.min(100, Math.round(busy.percent)));

  return (
    <div className="dv-corner-stack" aria-live="polite">
      {busy.active ? (
        <div className="dv-progress-hud">
          <div className="dv-progress-hud-head">
            <span className="dv-progress-hud-title">{busyLabel || ts('设备操作中…')}</span>
            {!busy.indeterminate ? <span className="dv-progress-hud-pct">{pct}%</span> : null}
          </div>
          <div className="dv-busy-track">
            <div
              className={`dv-busy-fill${busy.indeterminate ? ' is-indeterminate' : ''}`}
              style={busy.indeterminate ? undefined : { width: `${pct}%` }}
            />
          </div>
          {busy.message ? <div className="dv-progress-hud-msg">{busy.message}</div> : null}
        </div>
      ) : null}

      {cornerToast ? (
        <div className={`dv-corner-toast ${cornerToast.ok ? 'is-ok' : 'is-bad'}`}>
          {cornerToast.ok ? <CheckIcon className="dv-ico" /> : <AlertTriangleIcon className="dv-ico" />}
          <div className="dv-corner-toast-body">
            <div className="dv-corner-toast-msg">{cornerToast.message}</div>
            {cornerToast.detail ? (
              <div className="dv-corner-toast-detail">{cornerToast.detail}</div>
            ) : null}
          </div>
          <button
            type="button"
            className="dv-corner-toast-close"
            aria-label={ts('关闭提示')}
            onClick={dismissCornerToast}
          >
            ×
          </button>
        </div>
      ) : null}
    </div>
  );
}
