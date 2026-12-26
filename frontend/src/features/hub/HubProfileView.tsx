import { useState } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { useReplaysStore } from '@/features/replays/replaysStore';
import { RefreshIcon, ShieldIcon } from '@/ui/icons';
import {
  formatHubTime,
  HubAvatar,
  regionDisplayLabel,
  resolveSafeHubImage,
} from './hubHelpers';
import { useHubStore, type HubDecoratedBinding } from './hubStore';
import styles from './Hub.module.css';
import accountStyles from '../account/AccountPage.module.css';

export function HubProfileView() {
  const { ts } = useI18n();
  const me = useHubStore((s) => s.me);
  const viewedProfile = useHubStore((s) => s.viewedProfile);
  const selectedBindingKey = useHubStore((s) => s.selectedBindingKey);
  const localAccounts = useHubStore((s) => s.localAccounts);
  const bridge = useHubStore((s) => s.bridge);
  const profileSubTab = useHubStore((s) => s.profileSubTab);
  const liveState = useHubStore((s) => s.liveState);
  const liveFriends = useHubStore((s) => s.liveFriends);
  const liveCapturedAt = useHubStore((s) => s.liveCapturedAt);
  const auth = useHubStore((s) => s.auth);

  const setProfileSubTab = useHubStore((s) => s.setProfileSubTab);
  const setSelectedBindingKey = useHubStore((s) => s.setSelectedBindingKey);
  const clearViewedProfile = useHubStore((s) => s.clearViewedProfile);
  const openAuthDialog = useHubStore((s) => s.openAuthDialog);
  const openSecurityDialog = useHubStore((s) => s.openSecurityDialog);
  const openPrivacyDialog = useHubStore((s) => s.openPrivacyDialog);
  const openServerDialog = useHubStore((s) => s.openServerDialog);
  const navigate = useAppStore((s) => s.navigate);

  const [selectedLocalUid, setSelectedLocalUid] = useState('');
  const [lookupUid, setLookupUid] = useState('');
  const [lookupRegion, setLookupRegion] = useState('cn');
  const [matchExpanded, setMatchExpanded] = useState<Record<number, boolean>>({});

  const targetProfile = viewedProfile ?? me;
  const isViewingOther = Boolean(viewedProfile && (!me || viewedProfile.userId !== me.userId));

  if (!auth.signedIn && !viewedProfile) {
    return (
      <div className={styles.hubCard}>
        <h3>{ts('个人主页与名片墙')}</h3>
        <p className={styles.hubMuted} style={{ marginTop: 8 }}>
          {ts('登录后可绑定本机或游戏内在线账号，生成可分享的组队名片、展示角色与战绩，并管理隐私与安全设置。')}
        </p>
        <div className={styles.hubToolbar} style={{ marginTop: 14 }}>
          <button type="button" className="v2-btn primary" onClick={() => openAuthDialog('login')}>
            {ts('登录 / 注册大厅账号')}
          </button>
        </div>
      </div>
    );
  }

  if (!targetProfile) {
    return (
      <div className={styles.hubCard}>
        <div className={styles.hubLobbyLoading}>
          <progress className={`${styles.hubSpinner} ${styles.hubSpinnerMd}`} />
          <span>{ts('正在加载名片资料…')}</span>
        </div>
      </div>
    );
  }

  const bindings = targetProfile.bindings ?? [];
  const activeBinding: HubDecoratedBinding | null =
    bindings.find((b) => `${b.region}:${b.uid}` === selectedBindingKey) ??
    bindings.find((b) => b.isPrimary) ??
    bindings[0] ??
    null;

  const snap = activeBinding?.snapshot ?? null;
  const activeBridgeSession = bridge?.sessions?.find((s) => s.isLoggedIn && s.uid);

  const effectiveSubTab = profileSubTab === 'chars' ? 'overview' : profileSubTab;

  const subTabs: Array<{ id: typeof profileSubTab; label: string; selfOnly?: boolean }> = [
    { id: 'overview', label: ts('战绩与角色') },
    { id: 'matches', label: ts('最近对局') },
    ...(isViewingOther ? [] : [{ id: 'friends' as const, label: ts('游戏好友') }]),
    { id: 'lookup', label: ts('按 UID 查找名片') },
  ];

  const effectiveLocalUid = selectedLocalUid || localAccounts[0]?.uid || '';

  return (
    <div className={styles.hubTabpanelInner}>
      {isViewingOther ? (
        <div className={styles.hubNoticeWarn} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <span>
            {ts('正在查看')} <strong>{targetProfile.displayName}</strong> {ts('的公开名片')}
          </span>
          <button type="button" className="v2-btn line sm" onClick={clearViewedProfile}>
            {ts('返回我的主页')}
          </button>
        </div>
      ) : null}

      {/* Master Card */}
      <div className={styles.hubCard}>
        <div className={styles.hubProfileMaster}>
          <div className={styles.hubProfileIdentity}>
            <HubAvatar
              src={targetProfile.avatarUrl}
              name={targetProfile.displayName}
              className={styles.hubShowcaseAvatar}
            />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h3 style={{ margin: 0, fontSize: 18 }}>{targetProfile.displayName}</h3>
                {targetProfile.username ? (
                  <span className={styles.hubPill}>@{targetProfile.username}</span>
                ) : null}
                {targetProfile.twoFactorEnabled ? (
                  <span className={`${styles.hubPill} ${styles.green}`}>{ts('已开启 2FA')}</span>
                ) : null}
              </div>
              <p className={styles.hubMuted} style={{ marginTop: 4 }}>
                User ID: {targetProfile.userId} · {ts('最近活跃')}: {formatHubTime(targetProfile.lastSeenAt)}
              </p>
            </div>
          </div>

          {!isViewingOther ? (
            <div className={styles.hubToolbar}>
              <button
                type="button"
                className="v2-btn line sm"
                onClick={() => post({ type: 'hubRefreshMe' })}
              >
                <RefreshIcon />
                <span>{ts('刷新资料')}</span>
              </button>
              <button type="button" className="v2-btn line sm" onClick={openPrivacyDialog}>
                {ts('隐私设置')}
              </button>
              <button
                type="button"
                className="v2-btn line sm"
                onClick={() => {
                  openSecurityDialog();
                  post({ type: 'hubLoadSecurity' });
                }}
              >
                <ShieldIcon />
                <span>{ts('账号与安全')}</span>
              </button>
              <button type="button" className="v2-btn line sm" onClick={openServerDialog}>
                {ts('服务配置')}
              </button>
            </div>
          ) : null}
        </div>

        {/* Binding Strip */}
        <div className={styles.hubBindingStrip}>
          {bindings.length === 0 ? (
            <span className={styles.hubMuted}>{ts('暂无已绑定的游戏账号')}</span>
          ) : (
            bindings.map((b) => {
              const key = `${b.region}:${b.uid}`;
              const isSelected = activeBinding && `${activeBinding.region}:${activeBinding.uid}` === key;
              return (
                <button
                  key={key}
                  type="button"
                  className={`${styles.hubBindingPill}${isSelected ? ' is-active' : ''}`}
                  onClick={() => setSelectedBindingKey(key)}
                >
                  {resolveSafeHubImage(b.headImage) ? (
                    <img src={resolveSafeHubImage(b.headImage)} alt="" />
                  ) : null}
                  <span>
                    {regionDisplayLabel(b.region, ts)} · {b.nick || b.uid} (Lv.{b.level})
                  </span>
                  {b.isPrimary ? <span className={`${styles.hubPill} pink`}>{ts('主展示')}</span> : null}
                </button>
              );
            })
          )}
        </div>

        {!isViewingOther ? (
          <div className={styles.hubToolbar} style={{ marginTop: 12 }}>
            {localAccounts.length > 0 ? (
              <>
                <select
                  className="v2-select"
                  value={effectiveLocalUid}
                  onChange={(e) => setSelectedLocalUid(e.target.value)}
                >
                  {localAccounts.map((acc) => (
                    <option key={acc.uid} value={acc.uid}>
                      {acc.uid} {acc.region ? `(${regionDisplayLabel(acc.region, ts)})` : ''}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="v2-btn line sm"
                  onClick={() =>
                    effectiveLocalUid &&
                    post({
                      type: 'hubBindLocalAccount',
                      uid: effectiveLocalUid,
                      setPrimary: true,
                      syncSnapshot: true,
                    })
                  }
                >
                  {ts('同步并绑定本机账号')}
                </button>
              </>
            ) : null}

            {activeBridgeSession ? (
              <button
                type="button"
                className="v2-btn line sm"
                onClick={() =>
                  post({
                    type: 'hubBindBridgeAccount',
                    uid: activeBridgeSession.uid,
                    region: activeBridgeSession.region || 'cn',
                    setPrimary: true,
                  })
                }
              >
                {ts('绑定当前在线游戏角色')} ({activeBridgeSession.uid})
              </button>
            ) : null}

            {activeBinding ? (
              <>
                {!activeBinding.isPrimary ? (
                  <button
                    type="button"
                    className="v2-btn line sm"
                    onClick={() =>
                      post({
                        type: 'hubUpdateProfile',
                        primaryRegion: activeBinding.region,
                        primaryUid: activeBinding.uid,
                      })
                    }
                  >
                    {ts('设为主展示账号')}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="v2-btn line sm"
                  onClick={() =>
                    post({
                      type: 'hubRefreshLiveAccount',
                      uid: activeBinding.uid,
                      region: activeBinding.region,
                    })
                  }
                >
                  {liveState?.loading && liveState.uid === activeBinding.uid
                    ? ts('同步中…')
                    : ts('刷新该账号快照')}
                </button>
                <button
                  type="button"
                  className={`v2-btn ghost sm ${styles.hubBtnDanger}`}
                  onClick={() =>
                    post({
                      type: 'hubUnbindAccount',
                      region: activeBinding.region,
                      uid: activeBinding.uid,
                    })
                  }
                >
                  {ts('解绑')}
                </button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Sub Tabs */}
      <div className={styles.hubSubtabs} role="tablist">
        {subTabs.map((st) => (
          <button
            key={st.id}
            type="button"
            role="tab"
            aria-selected={effectiveSubTab === st.id}
            onClick={() => setProfileSubTab(st.id)}
          >
            {st.label}
          </button>
        ))}
      </div>

      {effectiveSubTab === 'overview' ? (
        snap ? (
          <div className={`${styles.hubCard} ${accountStyles.accountPage}`} style={{ padding: 20 }}>
            <div className={styles.hubShowcaseHead}>
              <div className={styles.hubShowcaseId}>
                {resolveSafeHubImage(snap.headImage) ? (
                  <img
                    src={resolveSafeHubImage(snap.headImage)}
                    alt=""
                    className={styles.hubShowcaseAvatar}
                  />
                ) : (
                  <div className={styles.hubShowcaseAvatar}>{(snap.nick || '?').slice(0, 1)}</div>
                )}
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 18 }}>{snap.nick}</strong>
                    <span className={accountStyles.accountUid}>UID {activeBinding?.uid}</span>
                    <span className={styles.hubPill}>Lv.{snap.level}</span>
                  </div>
                  <p className={styles.hubMuted} style={{ marginTop: 4 }}>
                    {ts('当前角色')}: {snap.useHeroName || '—'} · {ts('快照采集')}: {formatHubTime(snap.capturedAt)}
                  </p>
                </div>
              </div>
              {resolveSafeHubImage(snap.useHeroImage) ? (
                <img
                  src={resolveSafeHubImage(snap.useHeroImage)}
                  alt={snap.useHeroName}
                  style={{ width: 56, height: 56, objectFit: 'contain', borderRadius: 10 }}
                />
              ) : null}
            </div>

            <div className={accountStyles.accountStatGrid}>
              <article className={accountStyles.accountStat}>
                <span>{ts('胜场 / 总场次')}</span>
                <strong>
                  {snap.winCount} / {snap.fightCount}
                </strong>
                <small>
                  {snap.fightCount > 0
                    ? `${Math.round((snap.winCount / snap.fightCount) * 1000) / 10}% ${ts('胜率')}`
                    : '—'}
                </small>
              </article>
              <article className={accountStyles.accountStat}>
                <span>{ts('持有角色数')}</span>
                <strong>{snap.roleCardCount}</strong>
              </article>
              <article className={accountStyles.accountStat}>
                <span>{ts('饰品 / 皮肤')}</span>
                <strong>
                  {snap.adornCount} / {snap.skinCount}
                </strong>
              </article>
              <article className={accountStyles.accountStat}>
                <span>{ts('信誉分')}</span>
                <strong>{snap.creditScore}</strong>
              </article>
              <article className={accountStyles.accountStat}>
                <span>{ts('获赞数')}</span>
                <strong>{snap.praiseNum}</strong>
              </article>
            </div>

            {snap.achievements?.length > 0 ? (
              <div className={accountStyles.accountAchievements}>
                <span className={accountStyles.accountSectionLabel}>{ts('展示成就')}</span>
                <div className={accountStyles.accountChips}>
                  {snap.achievements.map((a) => (
                    <span key={a.id} className={styles.hubPill}>
                      {a.name || `#${a.id}`}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            {snap.winMaps?.length > 0 ? (
              <div className={accountStyles.accountWinmaps}>
                <span className={accountStyles.accountSectionLabel}>{ts('地图胜场')}</span>
                <div className={accountStyles.accountChips}>
                  {snap.winMaps.map((m) => (
                    <span key={m.mapId} className={styles.hubRelicChip}>
                      {resolveSafeHubImage(m.image) ? (
                        <img src={resolveSafeHubImage(m.image)} alt="" />
                      ) : null}
                      <span>
                        {m.name || `#${m.mapId}`} · {m.wins} {ts('胜')}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            <div className={accountStyles.accountWinmaps} style={{ marginTop: 18 }}>
              <span className={accountStyles.accountSectionLabel}>
                {ts('持有角色')} {snap.characters?.length ? `(${snap.characters.length})` : ''}
              </span>
              {snap.characters?.length ? (
                <div className={accountStyles.accountCharacterGrid}>
                  {snap.characters.map((c) => (
                    <div key={c.id} className={accountStyles.accountCharacter}>
                      {resolveSafeHubImage(c.image) ? (
                        <img src={resolveSafeHubImage(c.image)} alt={c.name} />
                      ) : null}
                      <div>
                        <strong>{c.name || `#${c.id}`}</strong>
                        <span>
                          Lv.{c.level}
                          {c.breakthrough ? ` · ${ts('已突破')}` : ''}
                          {typeof c.fightCount === 'number' ? ` · ${c.fightCount} ${ts('场')}` : ''}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className={styles.hubMuted}>{ts('暂无角色统计数据')}</p>
              )}
            </div>
          </div>
        ) : (
          <div className={styles.hubCard}>
            <p className={styles.hubMuted}>
              {targetProfile.profileHidden
                ? ts('该玩家已隐藏详细名片信息。')
                : ts('暂无该绑定账号的游戏快照，点击「同步并绑定本机账号」或「刷新该账号快照」即可上传。')}
            </p>
          </div>
        )
      ) : null}

      {effectiveSubTab === 'matches' ? (
        <div className={`${styles.hubCard} ${accountStyles.accountPage}`} style={{ padding: 20 }}>
          {snap?.recentMatches?.length ? (
            <div className={styles.hubTabpanelInner}>
              {snap.recentMatches.map((rm) => {
                const expanded = Boolean(matchExpanded[rm.index]);
                return (
                  <div key={`${rm.replayId}_${rm.index}`} className={styles.hubSecCard}>
                    <div className={styles.hubCardHead} style={{ marginBottom: expanded ? 12 : 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        {resolveSafeHubImage(rm.heroImage) ? (
                          <img
                            src={resolveSafeHubImage(rm.heroImage)}
                            alt={rm.character}
                            style={{ width: 38, height: 38, borderRadius: 8, objectFit: 'contain' }}
                          />
                        ) : null}
                        <div>
                          <strong>
                            {rm.character} · {rm.mapName || `#${rm.mapType}`}
                          </strong>
                          <div className={styles.hubMuted}>
                            Rank #{rm.rank} · {formatHubTime(rm.playedAt)} · {rm.replayId || ts('无回放 ID')}
                          </div>
                        </div>
                      </div>
                      <div className={styles.hubToolbar}>
                        {rm.canDownload && rm.replayId ? (
                          <button
                            type="button"
                            className="v2-btn line sm"
                            onClick={() => {
                              useReplaysStore.getState().openDownloadDialog({
                                replayId: rm.replayId,
                                cdn: activeBinding?.region === 'int' ? 'JpProd' : 'CnProd',
                                autoStart: true,
                              });
                              navigate('tools');
                            }}
                          >
                            {ts('下载并分析回放')}
                          </button>
                        ) : null}
                        {rm.players && rm.players.length > 0 ? (
                          <button
                            type="button"
                            className="v2-btn ghost sm"
                            onClick={() =>
                              setMatchExpanded((prev) => ({
                                ...prev,
                                [rm.index]: !prev[rm.index],
                              }))
                            }
                          >
                            {expanded ? ts('收起对局详情') : ts('展开对局详情')}
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {expanded && rm.players ? (
                      <table className={accountStyles.accountDetailTable}>
                        <thead>
                          <tr>
                            <th>{ts('名次')}</th>
                            <th>{ts('玩家')}</th>
                            <th>{ts('角色')}</th>
                            <th>{ts('等级')}</th>
                            <th>{ts('金币')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rm.players.map((p) => (
                            <tr key={`${p.playerId}_${p.slot}`} className={p.isSelf ? accountStyles.self : ''}>
                              <td>#{p.rank || p.slot}</td>
                              <td>
                                <strong>{p.name}</strong>
                                <small>UID {p.playerId}</small>
                              </td>
                              <td>{p.character}</td>
                              <td>Lv.{p.level}</td>
                              <td>{p.gold}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className={styles.hubMuted}>{ts('暂无最近对局记录')}</p>
          )}
        </div>
      ) : null}

      {effectiveSubTab === 'friends' && !isViewingOther ? (
        <div className={styles.hubCard}>
          <div className={styles.hubCardHead}>
            <h3>{ts('游戏内好友列表（实时采集）')}</h3>
            {liveCapturedAt > 0 ? (
              <span className={styles.hubPill}>
                {ts('采集于')}: {formatHubTime(liveCapturedAt)}
              </span>
            ) : null}
          </div>
          {liveFriends.length === 0 ? (
            <p className={styles.hubMuted}>
              {ts('点击上方「刷新该账号快照」即可读取并展示游戏内好友。')}
            </p>
          ) : (
            <div className={styles.hubMembersGrid}>
              {liveFriends.map((f, idx) => (
                <div key={String(f.uid ?? idx)} className={styles.hubMemberCard}>
                  <div className={styles.hubMemberTop}>
                    <div className={styles.hubMemberInfo}>
                      <strong>{String(f.nick ?? f.name ?? f.uid ?? 'Player')}</strong>
                      <small>
                        UID {String(f.uid ?? '—')}
                        {f.level ? ` · Lv.${String(f.level)}` : ''}
                      </small>
                    </div>
                    {f.uid ? (
                      <button
                        type="button"
                        className="v2-btn line sm"
                        onClick={() =>
                          post({
                            type: 'hubViewProfileByUid',
                            region: activeBinding?.region || 'cn',
                            uid: String(f.uid),
                          })
                        }
                      >
                        {ts('查名片')}
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {effectiveSubTab === 'lookup' ? (
        <div className={styles.hubCard}>
          <h3>{ts('按游戏 UID 查找大厅名片')}</h3>
          <form
            className={styles.hubToolbar}
            style={{ marginTop: 12 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (!lookupUid.trim()) return;
              post({
                type: 'hubViewProfileByUid',
                region: lookupRegion,
                uid: lookupUid.trim(),
              });
            }}
          >
            <select
              className="v2-select"
              value={lookupRegion}
              onChange={(e) => setLookupRegion(e.target.value)}
            >
              <option value="cn">{ts('国服 (CN)')}</option>
              <option value="int">{ts('国际服 (INT)')}</option>
            </select>
            <input
              type="text"
              className={`v2-input ${styles.hubInput}`}
              value={lookupUid}
              placeholder={ts('输入游戏 UID')}
              onChange={(e) => setLookupUid(e.target.value)}
            />
            <button type="submit" className="v2-btn primary" disabled={!lookupUid.trim()}>
              {ts('查找并打开名片')}
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
