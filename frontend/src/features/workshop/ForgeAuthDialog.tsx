import { useEffect, useId, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { post } from '@/bridge/host';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import { CloseIcon } from '@/ui/icons';
import { useForgeStore } from './forgeStore';
import type { ForgePatScope } from './forgeTypes';
import styles from './Forge.module.css';

const SCOPE_OPTIONS: Array<{ value: ForgePatScope; title: string; desc: string }> = [
  {
    value: 'full',
    title: '完整权限（推荐，默认）',
    desc: '支持市场投稿、作品编辑、站内信、个人资料/头像、Webhook 及 PAT 令牌管理。',
  },
  {
    value: 'publish',
    title: '发布与编辑（publish）',
    desc: '支持模组/资源投稿、作品与版本管理、表情反应与留言，不可改动资料或令牌。',
  },
  {
    value: 'read',
    title: '仅只读（read）',
    desc: '仅同步个人账号、查看作品统计、站内信与访客留言，禁止任何写入操作。',
  },
];

export function ForgeAuthDialog() {
  const showToast = useAppStore((s) => s.showToast);
  const open = useForgeStore((s) => s.authDialogOpen);
  const closeAuthDialog = useForgeStore((s) => s.closeAuthDialog);
  const deviceAuth = useForgeStore((s) => s.deviceAuth);
  const lastActionError = useForgeStore((s) => s.lastActionError);
  const clearLastActionError = useForgeStore((s) => s.clearLastActionError);

  const [scope, setScope] = useState<ForgePatScope>('full');
  const [showManual, setShowManual] = useState(false);
  const [patInput, setPatInput] = useState('');
  const [patTouched, setPatTouched] = useState(false);
  const [submittingPat, setSubmittingPat] = useState(false);
  const [copied, setCopied] = useState(false);

  const patInputId = useId();
  const patErrorId = useId();

  useEffect(() => {
    if (!open) {
      setPatInput('');
      setPatTouched(false);
      setSubmittingPat(false);
      setCopied(false);
    }
  }, [open]);

  useEffect(() => {
    if (lastActionError) {
      setSubmittingPat(false);
    }
  }, [lastActionError]);

  const isWaiting = deviceAuth.phase === 'starting' || deviceAuth.phase === 'waiting';
  const trimmedPat = patInput.trim();
  const patInvalid = patTouched && (!trimmedPat || !trimmedPat.startsWith('fhy_'));

  const handleClose = () => {
    if (isWaiting) {
      post({ type: 'forgeAuthCancelDevice' });
    }
    clearLastActionError();
    closeAuthDialog();
  };

  const handleStartDevice = () => {
    clearLastActionError();
    post({ type: 'forgeAuthStartDevice', scope });
  };

  const handleCopyCode = async () => {
    if (!deviceAuth.userCode) return;
    try {
      await navigator.clipboard.writeText(deviceAuth.userCode);
      setCopied(true);
      showToast('已复制设备验证码');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast('请手动选中验证码复制');
    }
  };

  const handleSubmitPat = (e: React.FormEvent) => {
    e.preventDefault();
    setPatTouched(true);
    if (!trimmedPat || !trimmedPat.startsWith('fhy_')) return;
    clearLastActionError();
    setSubmittingPat(true);
    post({ type: 'forgeAuthLoginWithToken', token: trimmedPat });
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      closedby="any"
      size="default"
      label="登录 Forge Hiynet 账号"
    >
      <div className="v2-modal-head">
        <b style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <ShieldCheck size={17} aria-hidden="true" />
          登录 Forge Hiynet 账号
        </b>
        <button
          type="button"
          className="v2-icon-btn"
          onClick={handleClose}
          aria-label="关闭"
        >
          <CloseIcon />
        </button>
      </div>

      <div className="v2-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--gp-text-sub)', lineHeight: 1.6 }}>
          使用类似 GitHub CLI 的浏览器设备码授权登录。令牌会通过 Windows DPAPI 加密存储在本地，
          不会在网页前端暴露，也可随时在网页端或作者工作台吊销。
        </p>

        {!isWaiting ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span style={{ fontSize: 12.5, fontWeight: 600 }}>申请授权范围（可在浏览器确认页降级）</span>
            {SCOPE_OPTIONS.map((opt) => (
              <label
                key={opt.value}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 10,
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: `1px solid ${scope === opt.value ? 'var(--gp-pink)' : 'var(--v2-border)'}`,
                  background: scope === opt.value ? 'var(--v2-pink-soft)' : 'var(--v2-panel-2)',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="radio"
                  name="forge-device-scope"
                  value={opt.value}
                  checked={scope === opt.value}
                  onChange={() => setScope(opt.value)}
                  style={{ marginTop: 3 }}
                />
                <span>
                  <strong style={{ display: 'block', fontSize: 13 }}>{opt.title}</strong>
                  <span style={{ fontSize: 12, color: 'var(--gp-text-muted)' }}>{opt.desc}</span>
                </span>
              </label>
            ))}

            <button
              type="button"
              className="v2-btn primary"
              style={{ marginTop: 4, height: 38 }}
              onClick={handleStartDevice}
            >
              <Sparkles size={15} aria-hidden="true" />
              打开浏览器完成授权登录
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {deviceAuth.userCode ? (
              <>
                <div className={styles.forgeDeviceCode}>
                  <span>{deviceAuth.userCode}</span>
                  <button
                    type="button"
                    className="v2-icon-btn"
                    onClick={handleCopyCode}
                    aria-label="复制验证码"
                    title="复制验证码"
                  >
                    {copied ? <Check size={16} /> : <Copy size={16} />}
                  </button>
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                    fontSize: 12.5,
                    color: 'var(--gp-text-sub)',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Loader2 size={14} className="wit-spin" aria-hidden="true" />
                    等待你在浏览器中点击「确认批准授权」…
                  </span>
                  {deviceAuth.verificationUriComplete || deviceAuth.verificationUri ? (
                    <button
                      type="button"
                      className="v2-btn line"
                      style={{ height: 28, fontSize: 12 }}
                      onClick={() =>
                        post({
                          type: 'openBrowser',
                          url:
                            deviceAuth.verificationUriComplete ||
                            deviceAuth.verificationUri ||
                            '',
                        })
                      }
                    >
                      <ExternalLink size={12} aria-hidden="true" />
                      重新打开授权页
                    </button>
                  ) : null}
                </div>
              </>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 0' }}>
                <Loader2 size={16} className="wit-spin" aria-hidden="true" />
                <span>{deviceAuth.message || '正在向 Forge 申请设备验证码…'}</span>
              </div>
            )}

            <button
              type="button"
              className="v2-btn ghost"
              onClick={() => post({ type: 'forgeAuthCancelDevice' })}
            >
              取消等待
            </button>
          </div>
        )}

        {deviceAuth.phase === 'error' && deviceAuth.error ? (
          <div className={`${styles.forgeAlert} ${styles.isError}`} role="alert">
            <span>{deviceAuth.error}</span>
          </div>
        ) : null}

        {lastActionError ? (
          <div className={`${styles.forgeAlert} ${styles.isError}`} role="alert">
            <span>{lastActionError}</span>
          </div>
        ) : null}

        <div style={{ borderTop: '1px solid var(--v2-border)', paddingTop: 10 }}>
          <button
            type="button"
            className="v2-btn ghost"
            style={{ fontSize: 12, padding: '4px 8px', height: 28 }}
            aria-expanded={showManual}
            onClick={() => setShowManual((v) => !v)}
          >
            <KeyRound size={13} aria-hidden="true" />
            {showManual ? '收起手动粘贴 PAT 令牌' : '无法打开浏览器？手动粘贴个人访问令牌 (PAT)'}
          </button>

          {showManual ? (
            <form
              onSubmit={handleSubmitPat}
              noValidate
              style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <div className={styles.forgeField}>
                <label htmlFor={patInputId}>个人访问令牌（以 fhy_ 开头）</label>
                <span className={styles.forgeFieldHint}>
                  可在 Forge 网页端「开发者工具 → 个人访问令牌」创建后粘贴至此处。
                </span>
                <input
                  id={patInputId}
                  type="password"
                  className="v2-input"
                  value={patInput}
                  required
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="fhy_..."
                  aria-invalid={patInvalid ? 'true' : 'false'}
                  aria-describedby={patInvalid ? patErrorId : undefined}
                  onChange={(e) => setPatInput(e.target.value)}
                  onBlur={() => setPatTouched(true)}
                />
                <div
                  id={patErrorId}
                  className={`${styles.forgeFieldError}${patInvalid ? ` ${styles.isShown}` : ''}`}
                >
                  请输入以 fhy_ 开头的有效个人访问令牌。
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="submit"
                  className="v2-btn primary"
                  disabled={submittingPat}
                >
                  {submittingPat ? '正在验证令牌…' : '使用 PAT 登录'}
                </button>
              </div>
            </form>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}
