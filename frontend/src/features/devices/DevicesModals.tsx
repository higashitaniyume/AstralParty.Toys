import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Loader2, X } from 'lucide-react';
import { toast as sonnerToast } from 'sonner';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { Dialog } from '@/ui/Dialog';
import { MarkdownView } from '@/ui/MarkdownView';
import { ProgressBar } from '@/ui/ProgressBar';
import { CORNER_HUD_TOASTER_ID } from '@/ui/ToastHost';
import { CheckIcon, CloseIcon } from '@/ui/icons';
import { AlertTriangleIcon, BookOpenIcon, FolderPlusIcon } from './devicesIcons';
import { useDevicesStore, type MobileConfigFieldDto } from './devicesStore';
import { buildOfflineAndroidGuideMarkdown } from './offlineGuideMarkdown';
import styles from './DevicesModals.module.css';
import sharedStyles from './DevicesPage.module.css';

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
  const offlineGuideOpen = useDevicesStore((s) => s.offlineGuideOpen);
  const closeOfflineGuide = useDevicesStore((s) => s.closeOfflineGuide);
  const busy = useDevicesStore((s) => s.busy);
  const targets = useDevicesStore((s) => s.targets);
  const selectedId = useDevicesStore((s) => s.selectedId);
  const defaultOfflineDir = useDevicesStore((s) => s.defaultOfflineDir);

  const selectedOfflineTarget = targets.find(
    (t) => t.id === selectedId && t.kind === 'android-offline',
  );
  const offlineGuideMarkdown = useMemo(
    () => buildOfflineAndroidGuideMarkdown(selectedOfflineTarget?.appId, defaultOfflineDir),
    [selectedOfflineTarget?.appId, defaultOfflineDir],
  );

  const [drafts, setDrafts] = useState<Record<string, FieldDraft>>({});
  const [showRaw, setShowRaw] = useState(false);

  const configTitleId = useId();
  const expTitleId = useId();
  const expDescId = useId();
  const guideTitleId = useId();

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
      <div key={field.name} className={styles.dvConfigField}>
        <div className={styles.dvConfigRow}>
          <span className={styles.dvConfigLabel}>{field.name}</span>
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
            <span className={sharedStyles.dvPill}>{field.kind}</span>
          )}
        </div>
        {field.comment ? <div className={styles.dvConfigComment}>{field.comment}</div> : null}
        {field.kind === 'number' || field.kind === 'string' ? (
          <input
            type={field.kind === 'number' ? 'number' : 'text'}
            step={field.kind === 'number' ? 'any' : undefined}
            className={`v2-input ${sharedStyles.dvInput}`}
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
          <div className={styles.dvConfigComment}>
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
                <span className={sharedStyles.dvPill} style={{ marginLeft: 8 }}>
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
              <div className={sharedStyles.dvPanelToolbar}>
                <span className={sharedStyles.dvPayloadPath}>{configModal.path}</span>
                <button
                  type="button"
                  className="v2-btn line sm"
                  onClick={() => setShowRaw((v) => !v)}
                >
                  {showRaw ? ts('返回表单视图') : ts('查看原始 JSON')}
                </button>
              </div>
              {showRaw ? (
                <pre className={sharedStyles.dvFilePre}>{configModal.text}</pre>
              ) : configModal.fields.length === 0 ? (
                <div className={sharedStyles.dvMuted}>{ts('配置文件没有可编辑的标量字段。')}</div>
              ) : (
                <div className={styles.dvConfigForm}>{configModal.fields.map(renderField)}</div>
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
        className={styles.dvExperimentalDialog}
        labelledBy={expTitleId}
      >
        <div className={styles.dvExperimentalForm} aria-describedby={expDescId}>
          <div className={styles.dvExperimentalHead}>
            <div className={styles.dvExperimentalHeading}>
              <AlertTriangleIcon />
              <h2 id={expTitleId} className={styles.dvExperimentalTitle}>
                {ts('移动端实验性功能提示')}
              </h2>
            </div>
            <button
              type="button"
              className={`v2-icon-btn ${styles.dvExperimentalClose}`}
              aria-label={ts('关闭')}
              onClick={() => closeExperimentalNotice(true)}
            >
              <CloseIcon />
            </button>
          </div>
          <div className={styles.dvExperimentalBody}>
            <p className={styles.dvExperimentalWarn}>
              {ts('移动端支持仍在持续完善中，部分功能可能与桌面版存在差异或受系统权限限制。')}
            </p>
            <p id={expDescId} className={styles.dvExperimentalLead}>
              {ts('使用前请注意以下事项：')}
            </p>
            <ul className={styles.dvExperimentalPoints}>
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
            <div className={styles.dvExperimentalFoot}>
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

      <Dialog
        open={offlineGuideOpen}
        onClose={closeOfflineGuide}
        closedby="any"
        className={styles.dvGuideDialog}
        labelledBy={guideTitleId}
      >
        <div className={`v2-modal-head ${styles.dvGuideHead}`}>
          <h2 id={guideTitleId} className={styles.dvGuideTitle}>
            <BookOpenIcon />
            <span>{ts('华为鸿蒙 / 无 ADB 离线安装教程')}</span>
          </h2>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label={ts('关闭')}
            onClick={closeOfflineGuide}
          >
            <CloseIcon />
          </button>
        </div>
        <div className={styles.dvGuideScroll}>
          <MarkdownView markdown={offlineGuideMarkdown} />
        </div>
        <div className={`v2-modal-foot ${styles.dvGuideFoot}`}>
          <div className={styles.dvGuideFootLeft}>
            <button
              type="button"
              className="v2-btn line"
              disabled={busy.active}
              onClick={() => {
                closeOfflineGuide();
                setBusyLabel(ts('准备默认离线目录'));
                post({ type: 'deviceAddOfflineDir', mode: 'default', openIfEmpty: true });
              }}
            >
              <FolderPlusIcon />
              <span>{ts('使用默认离线目录')}</span>
            </button>
            <button
              type="button"
              className="v2-btn ghost"
              disabled={busy.active}
              onClick={() => {
                closeOfflineGuide();
                setBusyLabel(ts('选择自定义离线目录'));
                post({ type: 'deviceAddOfflineDir', mode: 'browse' });
              }}
            >
              <span>{ts('指定其他目录…')}</span>
            </button>
          </div>
          <button type="button" className="v2-btn primary" onClick={closeOfflineGuide}>
            <CheckIcon />
            <span>{ts('我知道了')}</span>
          </button>
        </div>
      </Dialog>
    </>
  );
}

const DEVICES_BUSY_HUD_ID = 'devices-busy-hud';
const DEVICES_RESULT_HUD_ID = 'devices-result-hud';

function DevicesBusyHudCard() {
  const { ts } = useI18n();
  const busy = useDevicesStore((s) => s.busy);
  const busyLabel = useDevicesStore((s) => s.busyLabel);
  if (!busy.active) return null;

  const title = busyLabel || ts('设备操作中…');
  const pct = busy.indeterminate ? null : Math.max(0, Math.min(100, Math.round(busy.percent)));

  return (
    <section className="wit-card" role="status" aria-live="polite" aria-label={title}>
      <div className="wit-head">
        <span className="wit-badge" aria-hidden="true">
          <Loader2 size={17} strokeWidth={2.2} className="wit-spin" />
        </span>
        <div className="wit-heading">
          <div className="wit-title-row">
            <strong>{title}</strong>
          </div>
        </div>
        {pct !== null ? (
          <div className="wit-head-right">
            <span className="wit-pct">{pct}%</span>
          </div>
        ) : null}
      </div>
      <ProgressBar value={pct} label={title} />
      {busy.message ? (
        <div className="wit-foot">
          <span className="wit-sub" title={busy.message}>
            {busy.message}
          </span>
        </div>
      ) : null}
    </section>
  );
}

function DevicesResultHudCard() {
  const { ts } = useI18n();
  const cornerToast = useDevicesStore((s) => s.cornerToast);
  const dismissCornerToast = useDevicesStore((s) => s.dismissCornerToast);
  if (!cornerToast) return null;

  const tone = cornerToast.ok ? 'success' : 'error';

  return (
    <section
      className={`wit-card is-${cornerToast.ok ? 'success' : 'failed'}`}
      role={cornerToast.ok ? 'status' : 'alert'}
      aria-live="polite"
    >
      <div className="wit-head">
        <span className={`wit-badge is-${tone}`} aria-hidden="true">
          {cornerToast.ok ? (
            <CheckCircle2 size={17} strokeWidth={2.1} />
          ) : (
            <AlertTriangleIcon className={sharedStyles.dvIco} />
          )}
        </span>
        <div className="wit-heading">
          <div className="wit-title-row">
            <strong style={{ whiteSpace: 'normal' }}>{cornerToast.message}</strong>
          </div>
          {cornerToast.detail ? (
            <span className={styles.dvCornerToastDetail}>{cornerToast.detail}</span>
          ) : null}
        </div>
        <button
          type="button"
          className="wit-close"
          aria-label={ts('关闭提示')}
          onClick={() => {
            dismissCornerToast();
            sonnerToast.dismiss(DEVICES_RESULT_HUD_ID);
          }}
        >
          <X size={14} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}

export function DevicesCornerHud() {
  const busyActive = useDevicesStore((s) => s.busy.active);
  const cornerToast = useDevicesStore((s) => s.cornerToast);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sonnerToast.dismiss(DEVICES_BUSY_HUD_ID);
      sonnerToast.dismiss(DEVICES_RESULT_HUD_ID);
    };
  }, []);

  useEffect(() => {
    if (!busyActive) {
      sonnerToast.dismiss(DEVICES_BUSY_HUD_ID);
      return;
    }
    sonnerToast.custom(() => <DevicesBusyHudCard />, {
      id: DEVICES_BUSY_HUD_ID,
      toasterId: CORNER_HUD_TOASTER_ID,
      duration: Infinity,
      dismissible: false,
      unstyled: true,
    });
  }, [busyActive]);

  useEffect(() => {
    if (!cornerToast) {
      sonnerToast.dismiss(DEVICES_RESULT_HUD_ID);
      return;
    }
    sonnerToast.custom(() => <DevicesResultHudCard />, {
      id: DEVICES_RESULT_HUD_ID,
      toasterId: CORNER_HUD_TOASTER_ID,
      duration: Infinity,
      dismissible: true,
      unstyled: true,
      onDismiss: () => {
        if (!mountedRef.current) return;
        useDevicesStore.getState().dismissCornerToast();
      },
    });
  }, [cornerToast]);

  return null;
}
