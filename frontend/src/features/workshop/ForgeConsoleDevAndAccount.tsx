import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Copy,
  ImagePlus,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  Send,
  Trash2,
  User,
  Webhook,
  X,
} from 'lucide-react';
import { post } from '@/bridge/host';
import { useAppStore } from '@/stores/appStore';
import { useForgeStore } from './forgeStore';
import type { ForgePatScope } from './forgeTypes';
import { formatDate } from './workshopHelpers';
import { useWorkshopStore } from './workshopStore';
import styles from './Forge.module.css';

function resolveAvatar(baseUrl: string, path?: string | null): string {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  const base = (baseUrl || 'https://forge.hiynet.com').replace(/\/+$/, '');
  return `${base}${path.startsWith('/') ? '' : '/'}${path}`;
}

export function ForgeConsoleDeveloperPanel() {
  const showToast = useAppStore((s) => s.showToast);
  const tokenInfo = useForgeStore((s) => s.tokenInfo);

  const webhooksLoading = useForgeStore((s) => s.webhooksLoading);
  const setWebhooksLoading = useForgeStore((s) => s.setWebhooksLoading);
  const webhooksData = useForgeStore((s) => s.webhooksData);
  const webhookDeliveriesById = useForgeStore((s) => s.webhookDeliveriesById);
  const lastRevealedWebhookSecret = useForgeStore((s) => s.lastRevealedWebhookSecret);
  const dismissWebhookSecret = useForgeStore((s) => s.dismissWebhookSecret);
  const lastWebhookTestResult = useForgeStore((s) => s.lastWebhookTestResult);

  const tokensLoading = useForgeStore((s) => s.tokensLoading);
  const setTokensLoading = useForgeStore((s) => s.setTokensLoading);
  const tokens = useForgeStore((s) => s.tokens);
  const lastCreatedToken = useForgeStore((s) => s.lastCreatedToken);
  const dismissCreatedToken = useForgeStore((s) => s.dismissCreatedToken);

  const isFullScope = tokenInfo?.scope === 'full' || !tokenInfo?.scope;

  // Webhook create form
  const [whName, setWhName] = useState('');
  const [whUrl, setWhUrl] = useState('');
  const [whFormat, setWhFormat] = useState('standard');
  const [whEvents, setWhEvents] = useState<string[]>(['*']);
  const [expandedWhId, setExpandedWhId] = useState<string | null>(null);

  // PAT create form
  const [patName, setPatName] = useState('');
  const [patScope, setPatScope] = useState<ForgePatScope>('publish');
  const [patExpireDays, setPatExpireDays] = useState<number>(90);

  const refreshAll = () => {
    setWebhooksLoading(true);
    post({ type: 'forgeWebhooksList' });
    if (isFullScope) {
      setTokensLoading(true);
      post({ type: 'forgeTokensList' });
    }
  };

  useEffect(() => {
    refreshAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`已复制${label}`);
    } catch {
      showToast('复制失败，请手动选中复制');
    }
  };

  const toggleWhEvent = (ev: string) => {
    if (ev === '*') {
      setWhEvents(['*']);
      return;
    }
    setWhEvents((prev) => {
      const clean = prev.filter((x) => x !== '*');
      return clean.includes(ev) ? clean.filter((x) => x !== ev) : [...clean, ev];
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {!isFullScope ? (
        <div className={`${styles.forgeAlert} ${styles.isWarn}`}>
          <AlertTriangle size={16} style={{ flex: 'none', marginTop: 2 }} aria-hidden="true" />
          <span>
            当前登录令牌权限为 <code>{tokenInfo?.scope}</code>，创建/修改 Webhook 及管理 PAT 令牌需要 <code>full</code> 权限（可在顶部重新登录升级权限）。
          </span>
        </div>
      ) : null}

      {/* ===================== Webhooks ===================== */}
      <div className={styles.forgeCard} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className={styles.forgeCardHead} style={{ marginBottom: 0 }}>
          <h4 className={styles.forgeCardTitle}>
            <Webhook size={16} aria-hidden="true" />
            作者 Webhook 推送
            {webhooksData ? (
              <span className={styles.forgeScopePill}>
                {webhooksData.items.length} / {webhooksData.maxEndpoints}
              </span>
            ) : null}
          </h4>
          <button type="button" className="v2-btn line" style={{ height: 28, fontSize: 12 }} disabled={webhooksLoading} onClick={refreshAll}>
            <RefreshCw size={12} aria-hidden="true" /> 刷新
          </button>
        </div>

        {lastRevealedWebhookSecret ? (
          <div className={styles.forgeSecretBox}>
            <div style={{ flex: 1 }}>
              <strong>「{lastRevealedWebhookSecret.endpointName}」签名密钥（仅展示一次，请立即保存）：</strong>
              <div>{lastRevealedWebhookSecret.secret}</div>
            </div>
            <button type="button" className="v2-btn line" style={{ height: 28 }} onClick={() => copyText(lastRevealedWebhookSecret.secret, '签名密钥')}>
              <Copy size={12} /> 复制
            </button>
            <button type="button" className="v2-icon-btn" onClick={dismissWebhookSecret} aria-label="关闭">
              <X size={14} />
            </button>
          </div>
        ) : null}

        {lastWebhookTestResult ? (
          <div className={`${styles.forgeAlert} ${lastWebhookTestResult.success ? styles.isSuccess : styles.isError}`}>
            <span>
              测试 Ping {lastWebhookTestResult.success ? '成功' : '失败'}
              {lastWebhookTestResult.statusCode ? ` (HTTP ${lastWebhookTestResult.statusCode})` : ''}
              · {lastWebhookTestResult.durationMs} ms
              {lastWebhookTestResult.error ? ` · ${lastWebhookTestResult.error}` : ''}
            </span>
          </div>
        ) : null}

        {isFullScope ? (
          <form
            style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 12, borderRadius: 8, background: 'var(--v2-panel-2)', border: '1px solid var(--v2-border)' }}
            onSubmit={(e) => {
              e.preventDefault();
              if (!whName.trim() || !whUrl.trim()) return;
              post({
                type: 'forgeWebhookCreate',
                payload: {
                  name: whName.trim(),
                  url: whUrl.trim(),
                  payloadFormat: whFormat,
                  events: whEvents.length > 0 ? whEvents : ['*'],
                  enabled: true,
                },
              });
              setWhName('');
              setWhUrl('');
              window.setTimeout(() => post({ type: 'forgeWebhooksList' }), 400);
            }}
          >
            <strong style={{ fontSize: 13 }}>新建 Webhook 端点</strong>
            <div className={styles.forgeFormGrid}>
              <div className={styles.forgeField}>
                <label htmlFor="wh-name">名称 *</label>
                <input id="wh-name" className="v2-input" required value={whName} onChange={(e) => setWhName(e.target.value)} placeholder="如 飞书审稿群通知" />
              </div>
              <div className={styles.forgeField}>
                <label htmlFor="wh-url">回调 URL *</label>
                <input id="wh-url" type="url" className="v2-input" required value={whUrl} onChange={(e) => setWhUrl(e.target.value)} placeholder="https://..." />
              </div>
              <div className={styles.forgeField}>
                <label htmlFor="wh-format">消息格式</label>
                <select id="wh-format" className="v2-input" value={whFormat} onChange={(e) => setWhFormat(e.target.value)}>
                  {(webhooksData?.availableFormats ?? ['standard', 'discord', 'feishu', 'dingtalk', 'wecom', 'slack']).map((fmt) => (
                    <option key={fmt} value={fmt}>{fmt}</option>
                  ))}
                </select>
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 12 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <input type="checkbox" checked={whEvents.includes('*')} onChange={() => toggleWhEvent('*')} />
                全部事件 (*)
              </label>
              {(webhooksData?.availableEvents ?? []).map((ev) => (
                <label key={ev.event} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }} title={ev.description}>
                  <input
                    type="checkbox"
                    checked={whEvents.includes('*') || whEvents.includes(ev.event)}
                    onChange={() => toggleWhEvent(ev.event)}
                  />
                  {ev.label}
                </label>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="v2-btn primary" style={{ height: 32 }}>
                <Plus size={14} aria-hidden="true" /> 创建 Webhook
              </button>
            </div>
          </form>
        ) : null}

        {(webhooksData?.items ?? []).length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--gp-text-muted)', padding: '8px 0' }}>尚未配置 Webhook。</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {(webhooksData?.items ?? []).map((ep) => {
              const deliveries = webhookDeliveriesById[ep.id] ?? [];
              const expanded = expandedWhId === ep.id;
              return (
                <div key={ep.id} style={{ padding: 12, borderRadius: 8, border: '1px solid var(--v2-border)', background: 'var(--v2-panel-2)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    <div>
                      <strong>{ep.name}</strong>{' '}
                      <span className={styles.forgeScopePill}>{ep.payloadFormat}</span>{' '}
                      <span className={`${styles.forgeStatusBadge} ${ep.enabled ? styles.isApproved : styles.isMuted}`}>
                        {ep.enabled ? '启用' : '已停用'}
                      </span>
                      <div style={{ fontSize: 11.5, color: 'var(--gp-text-muted)', fontFamily: 'var(--v2-mono)', marginTop: 2 }}>
                        {ep.url}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {isFullScope ? (
                        <>
                          <button
                            type="button"
                            className="v2-btn line"
                            style={{ height: 26, fontSize: 11.5 }}
                            onClick={() => {
                              post({ type: 'forgeWebhookUpdate', id: ep.id, payload: { enabled: !ep.enabled } });
                              window.setTimeout(() => post({ type: 'forgeWebhooksList' }), 300);
                            }}
                          >
                            {ep.enabled ? '停用' : '启用'}
                          </button>
                          <button
                            type="button"
                            className="v2-btn line"
                            style={{ height: 26, fontSize: 11.5 }}
                            onClick={() => post({ type: 'forgeWebhookTest', id: ep.id })}
                          >
                            <Send size={11} aria-hidden="true" /> 测试
                          </button>
                          <button
                            type="button"
                            className="v2-btn line"
                            style={{ height: 26, fontSize: 11.5 }}
                            onClick={() => post({ type: 'forgeWebhookRotateSecret', id: ep.id })}
                          >
                            <RotateCw size={11} aria-hidden="true" /> 轮换密钥
                          </button>
                        </>
                      ) : null}
                      <button
                        type="button"
                        className="v2-btn ghost"
                        style={{ height: 26, fontSize: 11.5 }}
                        onClick={() => {
                          if (expanded) {
                            setExpandedWhId(null);
                          } else {
                            setExpandedWhId(ep.id);
                            post({ type: 'forgeWebhookDeliveries', id: ep.id, limit: 20 });
                          }
                        }}
                      >
                        <Activity size={11} aria-hidden="true" /> 投递记录
                      </button>
                      {isFullScope ? (
                        <button
                          type="button"
                          className="v2-icon-btn"
                          title="删除端点"
                          onClick={() => {
                            post({ type: 'forgeWebhookDelete', id: ep.id });
                            window.setTimeout(() => post({ type: 'forgeWebhooksList' }), 300);
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {expanded ? (
                    <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--v2-border)' }}>
                      {deliveries.length === 0 ? (
                        <span style={{ fontSize: 12, color: 'var(--gp-text-muted)' }}>暂无投递记录。</span>
                      ) : (
                        <table className={styles.forgeTable}>
                          <thead>
                            <tr>
                              <th>事件</th>
                              <th>状态</th>
                              <th>HTTP</th>
                              <th>耗时</th>
                              <th>时间</th>
                              <th>重投</th>
                            </tr>
                          </thead>
                          <tbody>
                            {deliveries.map((d) => (
                              <tr key={d.id}>
                                <td><code>{d.eventType}</code></td>
                                <td>{d.status}</td>
                                <td>{d.responseStatus ?? '—'}</td>
                                <td>{d.durationMs} ms</td>
                                <td>{formatDate(d.createdAt)}</td>
                                <td>
                                  {isFullScope ? (
                                    <button
                                      type="button"
                                      className="v2-btn ghost"
                                      style={{ height: 24, fontSize: 11 }}
                                      onClick={() => {
                                        post({ type: 'forgeWebhookRedeliver', id: ep.id, deliveryId: d.id });
                                        window.setTimeout(() => post({ type: 'forgeWebhookDeliveries', id: ep.id, limit: 20 }), 500);
                                      }}
                                    >
                                      重投
                                    </button>
                                  ) : null}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ===================== Personal Access Tokens (PAT) ===================== */}
      <div className={styles.forgeCard} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className={styles.forgeCardHead} style={{ marginBottom: 0 }}>
          <h4 className={styles.forgeCardTitle}>
            <KeyRound size={16} aria-hidden="true" />
            个人访问令牌 (PAT)
          </h4>
        </div>

        {lastCreatedToken ? (
          <div className={styles.forgeSecretBox}>
            <div style={{ flex: 1 }}>
              <strong>新令牌「{lastCreatedToken.name}」({lastCreatedToken.scope}) 仅展示一次：</strong>
              <div>{lastCreatedToken.token}</div>
            </div>
            <button type="button" className="v2-btn line" style={{ height: 28 }} onClick={() => copyText(lastCreatedToken.token, 'PAT 令牌')}>
              <Copy size={12} /> 复制
            </button>
            <button type="button" className="v2-icon-btn" onClick={dismissCreatedToken} aria-label="关闭">
              <X size={14} />
            </button>
          </div>
        ) : null}

        {isFullScope ? (
          <form
            style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}
            onSubmit={(e) => {
              e.preventDefault();
              if (!patName.trim()) return;
              post({
                type: 'forgeTokenCreate',
                name: patName.trim(),
                scope: patScope,
                expireDays: patExpireDays,
              });
              setPatName('');
              window.setTimeout(() => post({ type: 'forgeTokensList' }), 400);
            }}
          >
            <div className={styles.forgeField} style={{ flex: '1 1 200px' }}>
              <label htmlFor="pat-new-name">令牌备注名 *</label>
              <input id="pat-new-name" className="v2-input" required value={patName} onChange={(e) => setPatName(e.target.value)} placeholder="如 GitHub Actions / 本机 apcsm" />
            </div>
            <div className={styles.forgeField}>
              <label htmlFor="pat-new-scope">权限级别</label>
              <select id="pat-new-scope" className="v2-input" value={patScope} onChange={(e) => setPatScope(e.target.value as ForgePatScope)}>
                <option value="read">read（仅只读）</option>
                <option value="publish">publish（投稿与作品编辑）</option>
                <option value="full">full（完整账号权限）</option>
              </select>
            </div>
            <div className={styles.forgeField}>
              <label htmlFor="pat-new-exp">有效期</label>
              <select id="pat-new-exp" className="v2-input" value={patExpireDays} onChange={(e) => setPatExpireDays(Number(e.target.value))}>
                <option value={30}>30 天</option>
                <option value={90}>90 天</option>
                <option value={365}>365 天</option>
                <option value={0}>永不过期</option>
              </select>
            </div>
            <button type="submit" className="v2-btn primary" style={{ height: 34 }}>
              <Plus size={14} aria-hidden="true" /> 创建 PAT
            </button>
          </form>
        ) : null}

        {tokensLoading ? (
          <div className="v2-skel v2-skel-block" style={{ height: 48 }} />
        ) : (
          <div className={styles.forgeTableWrap}>
            <table className={styles.forgeTable}>
              <thead>
                <tr>
                  <th>名称</th>
                  <th>前缀</th>
                  <th>权限</th>
                  <th>来源客户端</th>
                  <th>最近使用</th>
                  <th>到期时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {tokens.map((tk) => (
                  <tr key={tk.id}>
                    <td>
                      <strong>{tk.name}</strong>
                      {tokenInfo?.id === tk.id ? (
                        <span className={`${styles.forgeStatusBadge} ${styles.isChanges}`} style={{ marginLeft: 6 }}>
                          当前会话
                        </span>
                      ) : null}
                    </td>
                    <td><code>{tk.prefix}…</code></td>
                    <td><span className={styles.forgeScopePill}>{tk.scope}</span></td>
                    <td>{tk.clientName}</td>
                    <td>{formatDate(tk.lastUsedAt ?? undefined)}</td>
                    <td>{tk.expiresAt ? formatDate(tk.expiresAt) : '永不过期'}</td>
                    <td>
                      {tk.revokedAt ? (
                        <span className={`${styles.forgeStatusBadge} ${styles.isMuted}`}>已吊销</span>
                      ) : isFullScope ? (
                        <button
                          type="button"
                          className="v2-btn ghost"
                          style={{ height: 26, fontSize: 11.5, color: '#ef4444' }}
                          onClick={() => {
                            post({ type: 'forgeTokenRevoke', tokenId: tk.id });
                            window.setTimeout(() => post({ type: 'forgeTokensList' }), 300);
                          }}
                        >
                          吊销
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function ForgeConsoleAccountPanel() {
  const baseUrl = useWorkshopStore((s) => s.baseUrl);
  const user = useForgeStore((s) => s.user);
  const cachedAvatars = useForgeStore((s) => s.cachedAvatars);
  const tokenInfo = useForgeStore((s) => s.tokenInfo);
  const profileLoading = useForgeStore((s) => s.profileLoading);
  const setProfileLoading = useForgeStore((s) => s.setProfileLoading);
  const profile = useForgeStore((s) => s.accountProfile);
  const identities = useForgeStore((s) => s.accountIdentities);

  const isFullScope = tokenInfo?.scope === 'full' || !tokenInfo?.scope;

  const [displayName, setDisplayName] = useState('');
  const [handle, setHandle] = useState('');
  const [bio, setBio] = useState('');

  useEffect(() => {
    setProfileLoading(true);
    post({ type: 'forgeAccountProfileGet' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!profile) return;
    setDisplayName(profile.pendingDisplayName || profile.displayName || '');
    setHandle(profile.pendingHandle || profile.handle || '');
    setBio(profile.pendingBio || profile.bio || '');
  }, [profile]);

  if (profileLoading && !profile) {
    return (
      <div className={styles.forgeCard}>
        <div className="v2-skel v2-skel-block" style={{ width: '40%', marginBottom: 10 }} />
        <div className="v2-skel v2-skel-block" style={{ height: 100 }} />
      </div>
    );
  }

  const avatarSrc =
    (profile?.publicUid ? cachedAvatars[String(profile.publicUid)] : '') ||
    user?.avatarUrl ||
    resolveAvatar(baseUrl, profile?.avatarUrl);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className={styles.forgeCard} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className={styles.forgeCardHead} style={{ marginBottom: 0 }}>
          <h4 className={styles.forgeCardTitle}>
            <User size={16} aria-hidden="true" />
            个人资料与自定义头像
          </h4>
          {profile ? <span className={styles.forgeScopePill}>UID #{profile.publicUid}</span> : null}
        </div>

        {profile?.profileStatus === 'pending' ? (
          <div className={`${styles.forgeAlert} ${styles.isWarn}`}>
            <span>你提交的资料修改正在等待管理员审核（审核通过前主页仍显示原资料）。</span>
          </div>
        ) : profile?.profileStatus === 'rejected' ? (
          <div className={`${styles.forgeAlert} ${styles.isError}`}>
            <span>上次资料修改未通过审核：{profile.rejectReason || '请调整后重新提交。'}</span>
          </div>
        ) : null}

        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          {avatarSrc ? (
            <img src={avatarSrc} alt="个人头像" className={styles.forgeAvatarLg} />
          ) : (
            <span className={styles.forgeAvatarLg}>{(displayName || 'U').slice(0, 1).toUpperCase()}</span>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="v2-btn line"
                disabled={!isFullScope}
                onClick={() => {
                  post({ type: 'forgeAccountAvatarPickAndUpload' });
                  window.setTimeout(() => post({ type: 'forgeAccountProfileGet' }), 800);
                }}
              >
                <ImagePlus size={14} aria-hidden="true" />
                上传新头像
              </button>
              {profile?.hasCustomAvatar ? (
                <button
                  type="button"
                  className="v2-btn ghost"
                  disabled={!isFullScope}
                  onClick={() => {
                    post({ type: 'forgeAccountAvatarDelete' });
                    window.setTimeout(() => post({ type: 'forgeAccountProfileGet' }), 600);
                  }}
                >
                  <Trash2 size={14} aria-hidden="true" />
                  清除自定义头像
                </button>
              ) : null}
            </div>
            <span style={{ fontSize: 12, color: 'var(--gp-text-muted)' }}>
              支持 PNG / JPG / WebP，服务端会自动裁剪缩放为 WebP 头像。
            </span>
          </div>
        </div>

        <form
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!isFullScope) return;
            post({
              type: 'forgeAccountProfileUpdate',
              displayName: displayName.trim(),
              handle: handle.trim(),
              bio: bio.trim(),
            });
            window.setTimeout(() => post({ type: 'forgeAccountProfileGet' }), 500);
          }}
        >
          <div className={styles.forgeFormGrid}>
            <div className={styles.forgeField}>
              <label htmlFor="acc-display">显示昵称 *</label>
              <input id="acc-display" className="v2-input" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            </div>
            <div className={styles.forgeField}>
              <label htmlFor="acc-handle">个人主页短链 (Handle)</label>
              <input id="acc-handle" className="v2-input" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="英文/数字/连字符" />
            </div>
          </div>

          <div className={styles.forgeField}>
            <label htmlFor="acc-bio">个人简介</label>
            <textarea id="acc-bio" className={`v2-textarea ${styles.forgeTextareaMd}`} rows={4} value={bio} onChange={(e) => setBio(e.target.value)} />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="v2-btn primary" disabled={!isFullScope}>
              <Save size={14} aria-hidden="true" />
              提交资料修改审核
            </button>
          </div>
        </form>
      </div>

      <div className={styles.forgeCard}>
        <h4 className={styles.forgeCardTitle} style={{ marginBottom: 10 }}>已绑定的第三方登录身份</h4>
        {identities.length === 0 ? (
          <span style={{ fontSize: 12.5, color: 'var(--gp-text-muted)' }}>暂无外部身份记录。</span>
        ) : (
          <table className={styles.forgeTable}>
            <thead>
              <tr>
                <th>平台</th>
                <th>账号标识</th>
                <th>显示名称</th>
                <th>绑定时间</th>
              </tr>
            </thead>
            <tbody>
              {identities.map((idn, idx) => (
                <tr key={`${idn.provider}-${idx}`}>
                  <td><span className={styles.forgeScopePill}>{idn.provider}</span></td>
                  <td><code>{idn.login}</code></td>
                  <td>{idn.displayName}</td>
                  <td>{formatDate(idn.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
