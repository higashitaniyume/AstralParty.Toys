import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  CheckCheck,
  Edit3,
  FilePlus2,
  HardDrive,
  KeyRound,
  LayoutDashboard,
  LogIn,
  MessageSquare,
  Package,
  RefreshCw,
  Trash2,
  User,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { ProgressBar } from '@/ui/ProgressBar';
import { ForgeConsoleAccountPanel, ForgeConsoleDeveloperPanel } from './ForgeConsoleDevAndAccount';
import { ForgeConsoleWorks } from './ForgeConsoleWorks';
import { useForgeStore } from './forgeStore';
import type { ForgeConsoleTab } from './forgeTypes';
import { formatBytes, formatDate } from './workshopHelpers';
import styles from './Forge.module.css';

const CONSOLE_TABS: Array<{ id: ForgeConsoleTab; label: string; Icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: '数据总览', Icon: LayoutDashboard },
  { id: 'works', label: '我的作品', Icon: Package },
  { id: 'submissions', label: '我的投稿', Icon: FilePlus2 },
  { id: 'comments', label: '访客留言', Icon: MessageSquare },
  { id: 'developer', label: 'Webhook 与令牌', Icon: KeyRound },
  { id: 'notifications', label: '站内信', Icon: Bell },
  { id: 'account', label: '个人资料', Icon: User },
];

function submissionStatusBadge(status: string): { label: string; cls: string } {
  switch (status) {
    case 'pending':
      return { label: '审核中', cls: styles.isPending ?? '' };
    case 'approved':
      return { label: '已通过', cls: styles.isApproved ?? '' };
    case 'rejected':
      return { label: '已驳回', cls: styles.isRejected ?? '' };
    case 'changes_requested':
      return { label: '需补充修改', cls: styles.isChanges ?? '' };
    case 'withdrawn':
      return { label: '已撤回', cls: styles.isMuted ?? '' };
    case 'draft':
      return { label: '草稿', cls: styles.isMuted ?? '' };
    default:
      return { label: status, cls: styles.isMuted ?? '' };
  }
}

export function ForgeConsoleView() {
  const { formatNumber } = useI18n();

  const authenticated = useForgeStore((s) => s.authenticated);
  const openAuthDialog = useForgeStore((s) => s.openAuthDialog);
  const tokenInfo = useForgeStore((s) => s.tokenInfo);

  const consoleTab = useForgeStore((s) => s.consoleTab);
  const setConsoleTab = useForgeStore((s) => s.setConsoleTab);
  const consoleLoading = useForgeStore((s) => s.consoleLoading);
  const setConsoleLoading = useForgeStore((s) => s.setConsoleLoading);
  const consoleDays = useForgeStore((s) => s.consoleDays);
  const setConsoleDays = useForgeStore((s) => s.setConsoleDays);

  const authorMods = useForgeStore((s) => s.authorMods);
  const authorResources = useForgeStore((s) => s.authorResources);
  const overviewStats = useForgeStore((s) => s.overviewStats);
  const storageQuota = useForgeStore((s) => s.storageQuota);

  const submissionsLoading = useForgeStore((s) => s.submissionsLoading);
  const setSubmissionsLoading = useForgeStore((s) => s.setSubmissionsLoading);
  const modSubmissions = useForgeStore((s) => s.modSubmissions);
  const resourceSubmissions = useForgeStore((s) => s.resourceSubmissions);

  const workComments = useForgeStore((s) => s.workComments);
  const unreadCount = useForgeStore((s) => s.unreadCount);
  const notifications = useForgeStore((s) => s.notifications);
  const notificationsLoading = useForgeStore((s) => s.notificationsLoading);
  const setNotificationsLoading = useForgeStore((s) => s.setNotificationsLoading);

  const [selectedCommentWork, setSelectedCommentWork] = useState<string>('');
  const [notifCategory, setNotifCategory] = useState('');
  const [notifUnreadOnly, setNotifUnreadOnly] = useState(false);
  const subTabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const readOnlyScope = tokenInfo?.scope === 'read';

  useEffect(() => {
    if (!authenticated) return;
    setConsoleLoading(true);
    post({ type: 'forgeConsoleOverview', days: consoleDays });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authenticated]);

  useEffect(() => {
    if (!authenticated) return;
    if (consoleTab === 'submissions') {
      setSubmissionsLoading(true);
      post({ type: 'forgeSubmissionsList' });
    } else if (consoleTab === 'notifications') {
      setNotificationsLoading(true);
      post({
        type: 'forgeNotificationsList',
        category: notifCategory,
        unreadOnly: notifUnreadOnly,
        page: 1,
        pageSize: 30,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authenticated, consoleTab, notifCategory, notifUnreadOnly]);

  if (!authenticated) {
    return (
      <div className={styles.forgeView} role="tabpanel" aria-labelledby="forge-section-tab-console">
        <div className={styles.forgeCard}>
          <div className={styles.forgeEmpty}>
            <LayoutDashboard size={32} aria-hidden="true" />
            <strong style={{ fontSize: 15, color: 'var(--gp-text-main)' }}>登录 Forge 账号以访问作者工作台</strong>
            <span>在这里管理你的模组与资源包、追踪下载趋势、回复/查阅访客留言、配置 Webhook、PAT 令牌与站内通知。</span>
            <button type="button" className="v2-btn primary" onClick={openAuthDialog}>
              <LogIn size={14} aria-hidden="true" />
              立即登录 Forge
            </button>
          </div>
        </div>
      </div>
    );
  }

  const quotaPct =
    storageQuota && storageQuota.quotaBytes > 0
      ? Math.min(100, Math.round((storageQuota.totalUsedBytes / storageQuota.quotaBytes) * 100))
      : 0;

  const allWorksForComments = [
    ...authorMods.map((m) => ({ key: `mod:${m.id}`, kind: 'mod' as const, id: m.id, label: `[模组] ${m.name || m.id} (${m.commentCount})` })),
    ...authorResources.map((r) => ({ key: `resource:${r.id}`, kind: 'resource' as const, id: r.id, label: `[资源] ${r.name || r.id} (${r.commentCount})` })),
  ];

  const loadCommentsFor = (key: string) => {
    setSelectedCommentWork(key);
    const [kind, ...rest] = key.split(':');
    const id = rest.join(':');
    if (!id) return;
    post({ type: kind === 'resource' ? 'forgeConsoleResComments' : 'forgeConsoleModComments', id });
  };

  const handleSubTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let targetIdx: number | null = null;
    if (e.key === 'ArrowRight') targetIdx = (idx + 1) % CONSOLE_TABS.length;
    else if (e.key === 'ArrowLeft') targetIdx = (idx - 1 + CONSOLE_TABS.length) % CONSOLE_TABS.length;
    else if (e.key === 'Home') targetIdx = 0;
    else if (e.key === 'End') targetIdx = CONSOLE_TABS.length - 1;
    if (targetIdx !== null) {
      e.preventDefault();
      subTabRefs.current[targetIdx]?.focus();
    }
  };

  return (
    <div className={styles.forgeConsoleShell} role="tabpanel" aria-labelledby="forge-section-tab-console">
      <div className={styles.forgeConsoleSubnav}>
        <div className={styles.forgeSubtablist} role="tablist" aria-label="作者工作台子菜单">
          {CONSOLE_TABS.map(({ id, label, Icon }, idx) => {
            const selected = consoleTab === id;
            return (
              <button
                key={id}
                ref={(el) => {
                  subTabRefs.current[idx] = el;
                }}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                className={styles.forgeSubtab}
                onClick={() => {
                  setConsoleTab(id);
                  subTabRefs.current[idx]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                }}
                onKeyDown={(e) => handleSubTabKeyDown(e, idx)}
              >
                <Icon size={13.5} aria-hidden="true" />
                <span>{label}</span>
                {id === 'notifications' && unreadCount > 0 ? (
                  <span className={`${styles.forgeStatusBadge} ${styles.isDanger}`} style={{ padding: '0 6px', fontSize: 10.5 }}>
                    {unreadCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className={styles.forgeConsoleBody}>
      {/* ===================== Overview ===================== */}
      {consoleTab === 'overview' ? (
        <>
          <div className={styles.forgeKpiGrid}>
            <div className={styles.forgeKpiCard}>
              <span className={styles.forgeKpiLabel}>累计总下载</span>
              <strong className={styles.forgeKpiVal}>{formatNumber(overviewStats?.totalDownloads ?? 0)}</strong>
              <span className={styles.forgeKpiSub}>今日 +{formatNumber(overviewStats?.downloadsToday ?? 0)}</span>
            </div>
            <div className={styles.forgeKpiCard}>
              <span className={styles.forgeKpiLabel}>近 7 天下载</span>
              <strong className={styles.forgeKpiVal}>{formatNumber(overviewStats?.downloads7Days ?? 0)}</strong>
              <span className={styles.forgeKpiSub}>近 30 天 {formatNumber(overviewStats?.downloads30Days ?? 0)}</span>
            </div>
            <div className={styles.forgeKpiCard}>
              <span className={styles.forgeKpiLabel}>已上架作品</span>
              <strong className={styles.forgeKpiVal}>{authorMods.length + authorResources.length}</strong>
              <span className={styles.forgeKpiSub}>{authorMods.length} 模组 · {authorResources.length} 资源包</span>
            </div>
            <div className={styles.forgeKpiCard}>
              <span className={styles.forgeKpiLabel}>待审 / 需修改投稿</span>
              <strong className={styles.forgeKpiVal}>
                {[...modSubmissions, ...resourceSubmissions].filter(
                  (s) => s.status === 'pending' || s.status === 'changes_requested',
                ).length}
              </strong>
              <span className={styles.forgeKpiSub}>
                总投稿记录 {modSubmissions.length + resourceSubmissions.length}
              </span>
            </div>
          </div>

          <div className={styles.forgeCard}>
            <div className={styles.forgeCardHead}>
              <h4 className={styles.forgeCardTitle}>
                <BarChart3 size={15} aria-hidden="true" />
                名下作品每日下载趋势
              </h4>
              <div className={styles.forgePillRow}>
                {[7, 30, 90].map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={styles.forgePillBtn}
                    aria-pressed={consoleDays === d}
                    onClick={() => {
                      setConsoleDays(d);
                      post({ type: 'forgeConsoleOverviewStats', days: d });
                    }}
                  >
                    近 {d} 天
                  </button>
                ))}
                <button
                  type="button"
                  className="v2-btn line"
                  style={{ height: 28, fontSize: 12 }}
                  disabled={consoleLoading}
                  onClick={() => {
                    setConsoleLoading(true);
                    post({ type: 'forgeConsoleOverview', days: consoleDays });
                  }}
                >
                  <RefreshCw size={12} aria-hidden="true" /> 刷新
                </button>
              </div>
            </div>
            <div style={{ width: '100%', height: 240 }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={overviewStats?.series ?? []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--v2-border)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="downloads"
                    name="下载次数"
                    stroke="var(--gp-pink)"
                    fill="var(--gp-pink)"
                    fillOpacity={0.2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {storageQuota ? (
            <div className={styles.forgeCard} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className={styles.forgeCardHead} style={{ marginBottom: 0 }}>
                <h4 className={styles.forgeCardTitle}>
                  <HardDrive size={15} aria-hidden="true" />
                  托管资源存储配额
                </h4>
                <span style={{ fontSize: 12.5, color: 'var(--gp-text-sub)' }}>
                  已用 {formatBytes(storageQuota.totalUsedBytes)} / {formatBytes(storageQuota.quotaBytes)} ({quotaPct}%)
                </span>
              </div>
              <ProgressBar
                value={quotaPct}
                tone={quotaPct >= 90 ? 'error' : quotaPct >= 75 ? 'warning' : 'accent'}
                size="md"
                label="存储配额占用"
              />
              {storageQuota.items.length > 0 ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 12, color: 'var(--gp-text-muted)' }}>
                  {storageQuota.items.slice(0, 6).map((item) => (
                    <span key={item.resourceId} className={styles.forgeScopePill}>
                      {item.name || item.resourceId}: {formatBytes(item.hostedBytes)} ({item.hostedVersionCount} 版本)
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </>
      ) : consoleTab === 'works' ? (
        <ForgeConsoleWorks />
      ) : consoleTab === 'submissions' ? (
        /* ===================== Submissions ===================== */
        <div className={styles.forgeCard}>
          <div className={styles.forgeCardHead}>
            <h4 className={styles.forgeCardTitle}>我的模组与资源包投稿记录</h4>
            <button
              type="button"
              className="v2-btn line"
              style={{ height: 28, fontSize: 12 }}
              disabled={submissionsLoading}
              onClick={() => {
                setSubmissionsLoading(true);
                post({ type: 'forgeSubmissionsList' });
              }}
            >
              <RefreshCw size={12} aria-hidden="true" /> 刷新
            </button>
          </div>
          {modSubmissions.length === 0 && resourceSubmissions.length === 0 ? (
            <div className={styles.forgeEmpty}>暂无投稿记录。</div>
          ) : (
            <div className={styles.forgeTableWrap}>
              <table className={styles.forgeTable}>
                <thead>
                  <tr>
                    <th>类型</th>
                    <th>作品 / 版本</th>
                    <th>状态</th>
                    <th>审核意见 / 风险标志</th>
                    <th>更新时间</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {modSubmissions.map((s) => {
                    const st = submissionStatusBadge(s.status);
                    const editable = s.status === 'draft' || s.status === 'pending' || s.status === 'changes_requested';
                    return (
                      <tr key={`ms-${s.id}`}>
                        <td><span className={styles.forgeScopePill}>模组</span></td>
                        <td>
                          <strong>{s.modName || s.modId}</strong>{' '}
                          <code>v{s.version}</code>
                          <div style={{ fontSize: 11, color: 'var(--gp-text-muted)' }}>{s.id}</div>
                        </td>
                        <td><span className={`${styles.forgeStatusBadge} ${st.cls}`}>{st.label}</span></td>
                        <td>
                          {s.reviewNote ? <div>{s.reviewNote}</div> : null}
                          {s.riskFlags && s.riskFlags.length > 0 ? (
                            <div style={{ fontSize: 11.5, color: '#f59e0b' }}>
                              <AlertTriangle size={11} style={{ verticalAlign: 'middle' }} /> {s.riskFlags.join(', ')}
                            </div>
                          ) : !s.reviewNote ? (
                            <span style={{ color: 'var(--gp-text-muted)' }}>—</span>
                          ) : null}
                        </td>
                        <td>{formatDate(s.updatedAt || s.createdAt)}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 6 }}>
                            {editable && !readOnlyScope ? (
                              <button
                                type="button"
                                className="v2-btn line"
                                style={{ height: 26, fontSize: 11.5 }}
                                onClick={() => post({ type: 'forgeSubmissionDetail', kind: 'mod', id: s.id })}
                              >
                                <Edit3 size={11} aria-hidden="true" /> 编辑 / 重提
                              </button>
                            ) : null}
                            {s.status !== 'approved' && s.status !== 'withdrawn' && !readOnlyScope ? (
                              <button
                                type="button"
                                className="v2-btn ghost"
                                style={{ height: 26, fontSize: 11.5, color: '#ef4444' }}
                                onClick={() => {
                                  post({ type: 'forgeSubmissionWithdraw', kind: 'mod', id: s.id });
                                  window.setTimeout(() => post({ type: 'forgeSubmissionsList' }), 400);
                                }}
                              >
                                撤回
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {resourceSubmissions.map((s) => {
                    const st = submissionStatusBadge(s.status);
                    const editable = s.status === 'draft' || s.status === 'pending' || s.status === 'changes_requested';
                    return (
                      <tr key={`rs-${s.id}`}>
                        <td><span className={styles.forgeScopePill}>{s.resourceType || '资源包'}</span></td>
                        <td>
                          <strong>{s.resourceName || s.resourceId}</strong>{' '}
                          <code>v{s.version}</code>
                          <div style={{ fontSize: 11, color: 'var(--gp-text-muted)' }}>{s.id}</div>
                        </td>
                        <td><span className={`${styles.forgeStatusBadge} ${st.cls}`}>{st.label}</span></td>
                        <td>
                          {s.reviewNote ? <div>{s.reviewNote}</div> : null}
                          {s.riskFlags && s.riskFlags.length > 0 ? (
                            <div style={{ fontSize: 11.5, color: '#f59e0b' }}>
                              <AlertTriangle size={11} style={{ verticalAlign: 'middle' }} /> {s.riskFlags.join(', ')}
                            </div>
                          ) : !s.reviewNote ? (
                            <span style={{ color: 'var(--gp-text-muted)' }}>—</span>
                          ) : null}
                        </td>
                        <td>{formatDate(s.updatedAt || s.createdAt)}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 6 }}>
                            {editable && !readOnlyScope ? (
                              <button
                                type="button"
                                className="v2-btn line"
                                style={{ height: 26, fontSize: 11.5 }}
                                onClick={() => post({ type: 'forgeSubmissionDetail', kind: 'resource', id: s.id })}
                              >
                                <Edit3 size={11} aria-hidden="true" /> 编辑 / 重提
                              </button>
                            ) : null}
                            {s.status !== 'approved' && s.status !== 'withdrawn' && !readOnlyScope ? (
                              <button
                                type="button"
                                className="v2-btn ghost"
                                style={{ height: 26, fontSize: 11.5, color: '#ef4444' }}
                                onClick={() => {
                                  post({ type: 'forgeSubmissionWithdraw', kind: 'resource', id: s.id });
                                  window.setTimeout(() => post({ type: 'forgeSubmissionsList' }), 400);
                                }}
                              >
                                撤回
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : consoleTab === 'comments' ? (
        /* ===================== Visitor Comments ===================== */
        <div className={styles.forgeCard} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className={styles.forgeCardHead} style={{ marginBottom: 0 }}>
            <h4 className={styles.forgeCardTitle}>
              <MessageSquare size={15} aria-hidden="true" />
              作品私密访客留言（仅作者可见）
            </h4>
            <select
              className="v2-select"
              style={{ minWidth: 240, height: 32 }}
              value={selectedCommentWork}
              onChange={(e) => loadCommentsFor(e.target.value)}
            >
              <option value="">请选择要查看的作品…</option>
              {allWorksForComments.map((w) => (
                <option key={w.key} value={w.key}>
                  {w.label}
                </option>
              ))}
            </select>
          </div>
          {!selectedCommentWork ? (
            <div className={styles.forgeEmpty}>请在上方下拉框选择一个你名下的模组或资源包以查看访客留言。</div>
          ) : !workComments || workComments.items.length === 0 ? (
            <div className={styles.forgeEmpty}>该作品暂时还没有访客留言。</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {workComments.items.map((c) => (
                <div key={c.id} style={{ padding: 12, borderRadius: 8, border: '1px solid var(--v2-border)', background: 'var(--v2-panel-2)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--gp-text-muted)', marginBottom: 6 }}>
                    <strong style={{ color: 'var(--gp-text-main)' }}>{c.authorName || '匿名访客'}</strong>
                    <span>{formatDate(c.createdAt)}</span>
                  </div>
                  <div style={{ fontSize: 13, whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{c.content}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : consoleTab === 'developer' ? (
        <ForgeConsoleDeveloperPanel />
      ) : consoleTab === 'notifications' ? (
        /* ===================== Notifications Inbox ===================== */
        <div className={styles.forgeCard} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className={styles.forgeFilterBar}>
            <div className={styles.forgePillRow}>
              {(
                [
                  ['', '全部'],
                  ['review', '审核'],
                  ['comment', '留言'],
                  ['moderation', '处置'],
                  ['account', '账号'],
                  ['system', '系统'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key || 'all'}
                  type="button"
                  className={styles.forgePillBtn}
                  aria-pressed={notifCategory === key}
                  onClick={() => setNotifCategory(key)}
                >
                  {label}
                </button>
              ))}
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, marginLeft: 6 }}>
                <input type="checkbox" checked={notifUnreadOnly} onChange={(e) => setNotifUnreadOnly(e.target.checked)} />
                仅看未读
              </label>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              {!readOnlyScope ? (
                <>
                  <button
                    type="button"
                    className="v2-btn line"
                    style={{ height: 28, fontSize: 12 }}
                    onClick={() => {
                      post({ type: 'forgeNotificationsReadAll', category: notifCategory });
                      window.setTimeout(
                        () => post({ type: 'forgeNotificationsList', category: notifCategory, unreadOnly: notifUnreadOnly, page: 1, pageSize: 30 }),
                        350,
                      );
                    }}
                  >
                    <CheckCheck size={13} aria-hidden="true" /> 全部标为已读
                  </button>
                  <button
                    type="button"
                    className="v2-btn ghost"
                    style={{ height: 28, fontSize: 12 }}
                    onClick={() => {
                      post({ type: 'forgeNotificationsDeleteRead' });
                      window.setTimeout(
                        () => post({ type: 'forgeNotificationsList', category: notifCategory, unreadOnly: notifUnreadOnly, page: 1, pageSize: 30 }),
                        350,
                      );
                    }}
                  >
                    <Trash2 size={13} aria-hidden="true" /> 清空已读
                  </button>
                </>
              ) : null}
            </div>
          </div>

          {notificationsLoading ? (
            <div className="v2-skel v2-skel-block" style={{ height: 80 }} />
          ) : (notifications?.items ?? []).length === 0 ? (
            <div className={styles.forgeEmpty}>暂无站内通知。</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(notifications?.items ?? []).map((n) => (
                <div
                  key={n.id}
                  style={{
                    padding: 12,
                    borderRadius: 8,
                    border: `1px solid ${n.isRead ? 'var(--v2-border)' : 'var(--gp-pink)'}`,
                    background: 'var(--v2-panel-2)',
                    opacity: n.isRead ? 0.78 : 1,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span className={styles.forgeScopePill}>{n.category}</span>
                      <strong>{n.title}</strong>
                      {!n.isRead ? <span className={`${styles.forgeStatusBadge} ${styles.isChanges}`}>未读</span> : null}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 11.5, color: 'var(--gp-text-muted)' }}>{formatDate(n.createdAt)}</span>
                      {!n.isRead && !readOnlyScope ? (
                        <button
                          type="button"
                          className="v2-btn ghost"
                          style={{ height: 24, fontSize: 11 }}
                          onClick={() => {
                            post({ type: 'forgeNotificationRead', id: n.id });
                            window.setTimeout(
                              () => post({ type: 'forgeNotificationsList', category: notifCategory, unreadOnly: notifUnreadOnly, page: 1, pageSize: 30 }),
                              300,
                            );
                          }}
                        >
                          标为已读
                        </button>
                      ) : null}
                      {!readOnlyScope ? (
                        <button
                          type="button"
                          className="v2-icon-btn"
                          title="删除"
                          onClick={() => {
                            post({ type: 'forgeNotificationDelete', id: n.id });
                            window.setTimeout(
                              () => post({ type: 'forgeNotificationsList', category: notifCategory, unreadOnly: notifUnreadOnly, page: 1, pageSize: 30 }),
                              300,
                            );
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                  {n.body ? (
                    <div style={{ fontSize: 12.5, color: 'var(--gp-text-sub)', marginTop: 6, whiteSpace: 'pre-wrap' }}>
                      {n.body}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <ForgeConsoleAccountPanel />
      )}
      </div>
    </div>
  );
}
