import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { PlusIcon, RefreshIcon, SearchIcon, SlidersIcon } from '@/ui/icons';
import {
  formatHubTime,
  formatShortClock,
  HubAvatar,
  memberGameStateText,
  openMemberContextMenu,
  regionDisplayLabel,
  resolveSafeHubImage,
  roomStatusBadge,
  triggerInspectPlayer,
} from './hubHelpers';
import { HubProfileView } from './HubProfileView';
import { useHubStore, type HubTabId } from './hubStore';
import styles from './Hub.module.css';

export function HubPage() {
  const { ts } = useI18n();
  const showToast = useAppStore((s) => s.showToast);

  const initRequested = useHubStore((s) => s.initRequested);
  const tab = useHubStore((s) => s.tab);
  const region = useHubStore((s) => s.region);
  const auth = useHubStore((s) => s.auth);
  const me = useHubStore((s) => s.me);
  const bridge = useHubStore((s) => s.bridge);
  const roomsLoading = useHubStore((s) => s.roomsLoading);
  const rooms = useHubStore((s) => s.rooms);
  const roomsError = useHubStore((s) => s.roomsError);
  const filterQuery = useHubStore((s) => s.filterQuery);
  const filterStatus = useHubStore((s) => s.filterStatus);
  const activeRoom = useHubStore((s) => s.activeRoom);
  const roomEvents = useHubStore((s) => s.roomEvents);
  const autoJoinEnabled = useHubStore((s) => s.autoJoinEnabled);
  const settlementStage1 = useHubStore((s) => s.settlementStage1);
  const settlementStage2Status = useHubStore((s) => s.settlementStage2Status);
  const settlementStage2Report = useHubStore((s) => s.settlementStage2Report);

  const setTab = useHubStore((s) => s.setTab);
  const setFilterQuery = useHubStore((s) => s.setFilterQuery);
  const setFilterStatus = useHubStore((s) => s.setFilterStatus);
  const setRoomsLoading = useHubStore((s) => s.setRoomsLoading);
  const openAuthDialog = useHubStore((s) => s.openAuthDialog);
  const openCreateRoom = useHubStore((s) => s.openCreateRoom);
  const openJoinPrompt = useHubStore((s) => s.openJoinPrompt);
  const openServerDialog = useHubStore((s) => s.openServerDialog);
  const openDisbandDialog = useHubStore((s) => s.openDisbandDialog);
  const markInitRequested = useHubStore((s) => s.markInitRequested);

  const [chatText, setChatText] = useState('');
  const [hostGamePwd, setHostGamePwd] = useState('');
  const [hostMapType, setHostMapType] = useState(4);
  const chatLogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!initRequested) {
      markInitRequested();
      post({ type: 'hubInit' });
    }
  }, [initRequested, markInitRequested]);

  useEffect(() => {
    if (chatLogRef.current) {
      chatLogRef.current.scrollTop = chatLogRef.current.scrollHeight;
    }
  }, [roomEvents.length]);

  const refreshRooms = (nextRegion = region) => {
    setRoomsLoading(true);
    post({
      type: 'hubListRooms',
      region: nextRegion,
      query: filterQuery.trim(),
      status: filterStatus,
    });
  };

  const bridgeOnlineCount = bridge?.sessions?.filter((s) => s.isLoggedIn).length ?? 0;

  const tabs: Array<{ id: HubTabId; label: string; count?: number }> = [
    { id: 'lobby', label: ts('大厅车队'), count: rooms.length },
    { id: 'room', label: ts('当前房间'), count: activeRoom ? activeRoom.onlineCount : undefined },
    { id: 'profile', label: ts('个人主页') },
    { id: 'settlement', label: ts('对局战报') },
  ];

  const handleTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const idx = tabs.findIndex((t) => t.id === tab);
    if (idx < 0) return;
    let next = -1;
    if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next >= 0) {
      e.preventDefault();
      const target = tabs[next];
      if (target) setTab(target.id);
    }
  };

  const selfMember = activeRoom?.members?.find((m) => m.self);
  const isHost = Boolean(selfMember?.isHost);
  const myBindings = me?.bindings ?? [];

  return (
    <div className={styles.hubPage}>
      {/* Header */}
      <header className={styles.hubHeader}>
        <div className={styles.hubHeaderTitle}>
          <h2>
            <span>{ts('组队大厅')}</span>
            <span className={styles.hubBetaBadge}>BETA</span>
          </h2>
          <p className={styles.hubSub}>
            {ts('跨服招募、房间暗号一键自动进房、玩家名片查成分与实时两阶段结算战报')}
          </p>
        </div>

        <div className={styles.hubHeaderControls}>
          <div className={styles.hubRegionSwitch} role="group" aria-label={ts('区服切换')}>
            <button
              type="button"
              className={`${styles.hubRegionBtn}${region === 'cn' ? ' is-active' : ''}`}
              onClick={() => {
                setRoomsLoading(true);
                post({ type: 'hubSetRegion', region: 'cn', query: filterQuery, status: filterStatus });
              }}
            >
              {ts('国服')}
            </button>
            <button
              type="button"
              className={`${styles.hubRegionBtn}${region === 'int' ? ' is-active' : ''}`}
              onClick={() => {
                setRoomsLoading(true);
                post({ type: 'hubSetRegion', region: 'int', query: filterQuery, status: filterStatus });
              }}
            >
              {ts('国际服')}
            </button>
          </div>

          <button
            type="button"
            className="v2-btn line sm"
            onClick={openServerDialog}
          >
            <span className={`${styles.hubDot} ${bridgeOnlineCount > 0 ? styles.online : bridge?.running ? 'warn' : ''}`} />
            <span>
              {bridgeOnlineCount > 0
                ? `${ts('游戏已连接')} (${bridgeOnlineCount})`
                : bridge?.running
                  ? ts('桥接就绪')
                  : ts('服务配置')}
            </span>
            <SlidersIcon style={{ width: 13, height: 13 }} />
          </button>

          <div className={styles.hubAuthControl}>
            {auth.restoring ? (
              <span className={styles.hubAuthLoadingPill}>
                <progress className={styles.hubSpinner} />
                <span>{ts('正在恢复登录…')}</span>
              </span>
            ) : auth.signedIn ? (
              <>
                <button
                  type="button"
                  className={`${styles.hubUserChip} ${styles.isClickable}`}
                  onClick={() => setTab('profile')}
                >
                  <HubAvatar
                    src={me?.avatarUrl}
                    name={me?.displayName || auth.displayName}
                    className={styles.hubMsAvatar}
                  />
                  <strong>{me?.displayName || auth.displayName || auth.userId}</strong>
                </button>
                <button
                  type="button"
                  className="v2-btn ghost sm"
                  onClick={() => post({ type: 'hubLogout' })}
                >
                  {ts('退出登录')}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="v2-btn primary sm"
                disabled={auth.signingIn}
                onClick={() => openAuthDialog('login')}
              >
                {auth.signingIn ? ts('登录中…') : ts('登录 / 注册')}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Tabs */}
      <div className={styles.hubTablist} role="tablist" aria-label={ts('组队大厅分区')} onKeyDown={handleTabKeyDown}>
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
          >
            <span>{item.label}</span>
            {typeof item.count === 'number' ? (
              <span className={styles.hubTabCount}>{item.count}</span>
            ) : null}
          </button>
        ))}
      </div>

      {/* TAB 1: Lobby */}
      {tab === 'lobby' ? (
        <div className={`hub-tabpanel ${styles.hubTabpanelInner}`} role="tabpanel">
          {auth.error ? <div className={styles.hubNoticeWarn}>{auth.error}</div> : null}

          <div className={styles.hubCard}>
            <div className={styles.hubCardHead} style={{ marginBottom: 0 }}>
              <div className={styles.hubToolbar} style={{ flex: 1 }}>
                <input
                  type="text"
                  className={`v2-input ${styles.hubInput}`}
                  value={filterQuery}
                  placeholder={ts('搜索房间标题、房主或备注…')}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') refreshRooms();
                  }}
                />
                <select
                  className="v2-select"
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                >
                  <option value="">{ts('全部状态')}</option>
                  <option value="recruiting">{ts('仅招募中')}</option>
                  <option value="in_game">{ts('对局中')}</option>
                </select>
                <button
                  type="button"
                  className="v2-btn line sm"
                  disabled={roomsLoading}
                  onClick={() => refreshRooms()}
                >
                  <SearchIcon />
                  <span>{ts('搜索 / 刷新')}</span>
                </button>
              </div>
              <button
                type="button"
                className="v2-btn primary sm"
                disabled={!auth.signedIn}
                title={auth.signedIn ? ts('创建组队房间') : ts('请先登录组队大厅')}
                onClick={openCreateRoom}
              >
                <PlusIcon />
                <span>{ts('创建房间')}</span>
              </button>
            </div>
          </div>

          {roomsError ? <div className="v2-alert bad">{roomsError}</div> : null}

          {roomsLoading ? (
            <div className={styles.hubLobbyLoading}>
              <progress className={`${styles.hubSpinner} ${styles.hubSpinnerMd}`} />
              <span>{ts('正在刷新车队列表…')}</span>
            </div>
          ) : rooms.length === 0 ? (
            <div className={styles.hubCard}>
              <p className={styles.hubMuted} style={{ textAlign: 'center', padding: '18px 0' }}>
                {ts('当前区服暂无公开招募的车队，你可以点击右上角「创建房间」发起车队！')}
              </p>
            </div>
          ) : (
            <div className={styles.hubRoomsGrid}>
              {rooms.map((rm) => {
                const badge = roomStatusBadge(rm.status, ts);
                const isMine = activeRoom?.roomId === rm.roomId;
                return (
                  <article
                    key={rm.roomId}
                    className={`${styles.hubRoomCard}${isMine ? ` ${styles.isMine}` : ''}`}
                  >
                    <div className={styles.hubRoomCardTop}>
                      <h4>{rm.title}</h4>
                      <span className={`${styles.hubPill} ${badge.cls}`}>{badge.label}</span>
                    </div>

                    <div className={styles.hubRoomNote}>{rm.note || ts('无附加说明')}</div>

                    <div className={styles.hubRoomMeta}>
                      <span>{regionDisplayLabel(rm.region, ts)}</span>
                      <span>
                        · {rm.memberCount}/{rm.capacity} {ts('人')} ({rm.onlineCount} {ts('在线')})
                      </span>
                      {rm.hasPassword ? <span className={`${styles.hubPill} ${styles.gold}`}>{ts('需密码')}</span> : null}
                    </div>

                    <div className={styles.hubLobbyMembers}>
                      <div className={styles.hubLobbyMemberStrip}>
                        {rm.members.map((m) => (
                          <button
                            key={m.userId}
                            type="button"
                            className={`${styles.hubLobbyMemberChip}${m.isHost ? ` ${styles.isHost}` : ''}`}
                            title={ts('点击查成分，右键更多操作')}
                            onClick={() =>
                              triggerInspectPlayer({
                                userId: m.userId,
                                displayName: m.displayName,
                                avatarUrl: m.avatarUrl,
                                activeUid: m.activeUid,
                                region: rm.region,
                              })
                            }
                            onContextMenu={(e) => {
                              e.preventDefault();
                              openMemberContextMenu(
                                e.currentTarget,
                                {
                                  userId: m.userId,
                                  displayName: m.displayName,
                                  avatarUrl: m.avatarUrl,
                                  activeUid: m.activeUid,
                                  region: rm.region,
                                },
                                ts,
                              );
                            }}
                          >
                            <HubAvatar
                              src={m.avatarUrl}
                              name={m.displayName}
                              className={styles.hubMsAvatar}
                            />
                            <span className={styles.hubChipName}>{m.displayName}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className={styles.hubRoomFoot}>
                      <span className={styles.hubMuted}>
                        {ts('房主')}: {rm.hostDisplayName}
                      </span>
                      {isMine ? (
                        <button
                          type="button"
                          className="v2-btn line sm"
                          onClick={() => setTab('room')}
                        >
                          {ts('进入房间')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="v2-btn primary sm"
                          disabled={!auth.signedIn}
                          onClick={() => {
                            if (rm.hasPassword) {
                              openJoinPrompt(rm.roomId, rm.title);
                            } else {
                              post({
                                type: 'hubJoinRoom',
                                roomId: rm.roomId,
                                password: null,
                                activeUid: me?.primaryUid || myBindings[0]?.uid || null,
                              });
                            }
                          }}
                        >
                          {ts('加入车队')}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 2: Room */}
      {tab === 'room' ? (
        <div className={`hub-tabpanel ${styles.hubTabpanelInner}`} role="tabpanel">
          {!activeRoom ? (
            <div className={styles.hubCard}>
              <h3>{ts('当前未加入任何组队房间')}</h3>
              <p className={styles.hubMuted} style={{ marginTop: 8 }}>
                {ts('请前往「大厅车队」加入一个房间，或点击创建你自己的车队房间。')}
              </p>
              <div className={styles.hubToolbar} style={{ marginTop: 14 }}>
                <button type="button" className="v2-btn line sm" onClick={() => setTab('lobby')}>
                  {ts('浏览大厅')}
                </button>
                <button
                  type="button"
                  className="v2-btn primary sm"
                  disabled={!auth.signedIn}
                  onClick={openCreateRoom}
                >
                  {ts('创建房间')}
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Room Banner & Game Bridge Controls */}
              <div className={styles.hubCard}>
                <div className={styles.hubCardHead}>
                  <div>
                    <h3>
                      <span>{activeRoom.title}</span>
                      <span className={`${styles.hubPill} pink`}>{regionDisplayLabel(activeRoom.region, ts)}</span>
                      <span className={`${styles.hubPill} ${roomStatusBadge(activeRoom.status, ts).cls}`}>
                        {roomStatusBadge(activeRoom.status, ts).label}
                      </span>
                    </h3>
                    {activeRoom.note ? (
                      <p className={styles.hubMuted} style={{ marginTop: 4 }}>
                        {activeRoom.note}
                      </p>
                    ) : null}
                  </div>
                  <div className={styles.hubToolbar}>
                    {isHost && activeRoom.status !== 'recruiting' ? (
                      <button
                        type="button"
                        className="v2-btn line sm"
                        onClick={() => post({ type: 'hubReopenRoom' })}
                      >
                        {ts('重新开放招募')}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="v2-btn line sm"
                      onClick={() => post({ type: 'hubLaunchGameOnly', mode: 'bypassSteam' })}
                    >
                      {ts('启动游戏')}
                    </button>
                    {isHost ? (
                      <button
                        type="button"
                        className={`v2-btn ghost sm ${styles.hubBtnDanger}`}
                        onClick={openDisbandDialog}
                      >
                        {ts('解散房间')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="v2-btn line sm"
                        onClick={() => post({ type: 'hubLeaveRoom' })}
                      >
                        {ts('退出房间')}
                      </button>
                    )}
                  </div>
                </div>

                {/* Game Room Sync Banner */}
                <div className={styles.hubGameroomBanner}>
                  <div className={styles.hubGameroomCodes}>
                    {activeRoom.gameRoom && activeRoom.gameRoom.gameRoomId > 0 ? (
                      <>
                        <div>
                          <span>{ts('游戏房间号')}: </span>
                          <strong>{activeRoom.gameRoom.gameRoomId}</strong>
                        </div>
                        {activeRoom.gameRoom.gamePwd ? (
                          <div>
                            <span>{ts('密码')}: </span>
                            <strong>{activeRoom.gameRoom.gamePwd}</strong>
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <span className={styles.hubMuted}>
                        {isHost
                          ? ts('你可以直接用左侧控制条通知游戏自动建房，或在游戏内建房后自动广播房号。')
                          : ts('等待房主建立游戏房间后将显示房号并触发自动进房。')}
                      </span>
                    )}
                  </div>

                  <div className={styles.hubToolbar}>
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 13,
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={autoJoinEnabled}
                        onChange={(e) => post({ type: 'hubSetAutoJoin', enabled: e.target.checked })}
                      />
                      <span>{ts('自动进房')}</span>
                    </label>

                    {activeRoom.gameRoom && activeRoom.gameRoom.gameRoomId > 0 ? (
                      <>
                        <button
                          type="button"
                          className="v2-btn line sm"
                          onClick={() => {
                            const gr = activeRoom.gameRoom!;
                            const txt = gr.gamePwd
                              ? `${gr.gameRoomId} ${gr.gamePwd}`
                              : String(gr.gameRoomId);
                            navigator.clipboard?.writeText(txt);
                            showToast(ts('已复制游戏房号与密码'));
                          }}
                        >
                          {ts('复制房号')}
                        </button>
                        {!isHost ? (
                          <button
                            type="button"
                            className="v2-btn primary sm"
                            onClick={() =>
                              post({
                                type: 'hubTriggerBridgeJoin',
                                gameRoomId: activeRoom.gameRoom!.gameRoomId,
                                gamePwd: activeRoom.gameRoom!.gamePwd,
                                roomServerId: activeRoom.gameRoom!.roomServerId,
                              })
                            }
                          >
                            {ts('通知游戏加入该房')}
                          </button>
                        ) : null}
                      </>
                    ) : null}

                    {isHost ? (
                      <>
                        <select
                          className="v2-select"
                          value={hostMapType}
                          onChange={(e) => setHostMapType(Number(e.target.value))}
                        >
                          <option value={4}>PVE</option>
                          <option value={1}>PVP</option>
                        </select>
                        <input
                          type="text"
                          className={`v2-input ${styles.hubInput}`}
                          style={{ minWidth: 110, width: 110 }}
                          value={hostGamePwd}
                          placeholder={ts('密码(可空)')}
                          onChange={(e) => setHostGamePwd(e.target.value)}
                        />
                        <button
                          type="button"
                          className="v2-btn primary sm"
                          onClick={() =>
                            post({
                              type: 'hubHostCreateGameRoom',
                              mapType: hostMapType,
                              gamePwd: hostGamePwd,
                            })
                          }
                        >
                          {ts('通知游戏自动建房')}
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* Members + Chat */}
              <div className={styles.hubStageGrid}>
                <div className={styles.hubCard}>
                  <div className={styles.hubCardHead}>
                    <h3>
                      {ts('房间成员')} ({activeRoom.onlineCount}/{activeRoom.capacity})
                    </h3>
                    {selfMember && myBindings.length > 0 ? (
                      <select
                        className="v2-select"
                        value={selfMember.activeUid}
                        onChange={(e) =>
                          post({ type: 'hubSwitchActiveUid', activeUid: e.target.value })
                        }
                      >
                        <option value="">{ts('切换出战 UID…')}</option>
                        {myBindings.map((b) => (
                          <option key={`${b.region}:${b.uid}`} value={b.uid}>
                            {b.nick || b.uid} ({b.uid})
                          </option>
                        ))}
                      </select>
                    ) : null}
                  </div>

                  <div className={styles.hubMembersGrid}>
                    {activeRoom.members.map((m) => (
                      <div key={m.userId} className={`${styles.hubMemberCard}${m.self ? ` ${styles.isSelf}` : ''}`}>
                        <div className={styles.hubMemberTop}>
                          <HubAvatar
                            src={m.avatarUrl}
                            name={m.displayName}
                            className={`${styles.hubAvatar} ${styles.round} ${styles.hubInspectableAvatar}`}
                            title={ts('点击查成分')}
                            onClick={() =>
                              triggerInspectPlayer({
                                userId: m.userId,
                                displayName: m.displayName,
                                avatarUrl: m.avatarUrl,
                                activeUid: m.activeUid,
                                region: activeRoom.region,
                              })
                            }
                          />
                          <div className={styles.hubMemberInfo}>
                            <strong>
                              <span>{m.displayName}</span>
                              {m.isHost ? <span className={`${styles.hubPill} pink`}>{ts('房主')}</span> : null}
                              {m.self ? <span className={styles.hubPill}>{ts('我')}</span> : null}
                            </strong>
                            <small>
                              {m.activeNick ? `${m.activeNick} · ` : ''}
                              {m.activeUid ? `UID ${m.activeUid}` : ts('未绑定 UID')}
                              {m.activeLevel > 0 ? ` · Lv.${m.activeLevel}` : ''}
                            </small>
                          </div>
                        </div>

                        <div className={styles.hubRoomMeta}>
                          <span className={`${styles.hubPill} ${m.online ? styles.green : ''}`}>
                            {m.online ? ts('在线') : ts('离线')}
                          </span>
                          <span className={styles.hubPill}>{memberGameStateText(m.gameState, ts)}</span>
                        </div>

                        {m.joinError ? <div className="v2-alert bad">{m.joinError}</div> : null}

                        <div className={styles.hubMemberActions}>
                          <button
                            type="button"
                            className="v2-btn line sm"
                            onClick={() =>
                              triggerInspectPlayer({
                                userId: m.userId,
                                displayName: m.displayName,
                                avatarUrl: m.avatarUrl,
                                activeUid: m.activeUid,
                                region: activeRoom.region,
                              })
                            }
                          >
                            {ts('查成分')}
                          </button>
                          {isHost && !m.self ? (
                            <button
                              type="button"
                              className={`v2-btn ghost sm ${styles.hubBtnDanger}`}
                              onClick={() =>
                                post({ type: 'hubKickMember', targetUserId: m.userId })
                              }
                            >
                              {ts('请出')}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Chat */}
                <div className={`${styles.hubCard} ${styles.hubChatBox}`}>
                  <div className={styles.hubCardHead}>
                    <h3>{ts('队伍频道')}</h3>
                  </div>
                  <div ref={chatLogRef} className={styles.hubChatLog}>
                    {roomEvents.length === 0 ? (
                      <div className={styles.hubMuted}>{ts('暂无消息，打个招呼吧…')}</div>
                    ) : (
                      roomEvents.map((ev) => {
                        const isSys = ev.kind !== 'chat';
                        return (
                          <div key={ev.id || ev.seq} className={`${styles.hubChatItem}${isSys ? ` ${styles.sys}` : ''}`}>
                            <span className={styles.at}>{formatShortClock(ev.at)}</span>
                            {ev.displayName ? <span className={styles.who}>{ev.displayName}</span> : null}
                            <span>{ev.text}</span>
                          </div>
                        );
                      })
                    )}
                  </div>
                  <form
                    className={styles.hubChatCompose}
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!chatText.trim()) return;
                      post({ type: 'hubSendMessage', text: chatText.trim() });
                      setChatText('');
                    }}
                  >
                    <input
                      type="text"
                      className={`v2-input ${styles.hubInput}`}
                      value={chatText}
                      maxLength={300}
                      placeholder={ts('发送队伍聊天消息…')}
                      onChange={(e) => setChatText(e.target.value)}
                    />
                    <button type="submit" className="v2-btn primary sm" disabled={!chatText.trim()}>
                      {ts('发送')}
                    </button>
                  </form>
                </div>
              </div>
            </>
          )}
        </div>
      ) : null}

      {/* TAB 3: Profile */}
      {tab === 'profile' ? (
        <div className="hub-tabpanel" role="tabpanel">
          <HubProfileView />
        </div>
      ) : null}

      {/* TAB 4: Settlement */}
      {tab === 'settlement' ? (
        <div className={`hub-tabpanel ${styles.hubTabpanelInner}`} role="tabpanel">
          {!settlementStage1 && !settlementStage2Report ? (
            <div className={styles.hubCard}>
              <h3>{ts('两阶段对局战报')}</h3>
              <p className={styles.hubMuted} style={{ marginTop: 8 }}>
                {ts('完成一局通过 HubBridgeMod 记录的游戏后，这里会立刻展示第一阶段即时结算，并自动后台轮询官方回放 CDN 下载完整第二阶段战报。')}
              </p>
            </div>
          ) : (
            <>
              {settlementStage1 ? (
                <div className={styles.hubSettleHero}>
                  <div className={styles.hubSettleMap}>
                    {resolveSafeHubImage(settlementStage1.mapImage) ? (
                      <img src={resolveSafeHubImage(settlementStage1.mapImage)} alt="" />
                    ) : null}
                    <div>
                      <h3 style={{ margin: 0, fontSize: 18 }}>
                        {settlementStage1.mapName} · {settlementStage1.round} {ts('回合')}
                      </h3>
                      <p className={styles.hubMuted} style={{ marginTop: 4 }}>
                        {regionDisplayLabel(settlementStage1.region, ts)} · Replay ID:{' '}
                        <code>{settlementStage1.replayId || '—'}</code> · {formatHubTime(settlementStage1.finishTime)}
                      </p>
                    </div>
                  </div>
                  <div className={styles.hubToolbar}>
                    {settlementStage1.canPollReplay && settlementStage1.replayId ? (
                      <button
                        type="button"
                        className="v2-btn line sm"
                        onClick={() =>
                          post({
                            type: 'hubPollSettlement',
                            region: settlementStage1.region,
                            replayId: settlementStage1.replayId,
                          })
                        }
                      >
                        <RefreshIcon />
                        <span>{ts('重新轮询完整回放')}</span>
                      </button>
                    ) : null}
                    {settlementStage2Report?.filePath ? (
                      <button
                        type="button"
                        className="v2-btn primary sm"
                        onClick={() =>
                          post({
                            type: 'hubOpenSettlementReplay',
                            filePath: settlementStage2Report.filePath,
                          })
                        }
                      >
                        {ts('在「回放」中打开完整复盘')}
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {settlementStage2Status ? (
                <div
                  className={`v2-alert ${settlementStage2Status.status === 'ready'
                      ? 'ok'
                      : settlementStage2Status.status === 'failed'
                        ? 'bad'
                        : 'warn'}`}
                >
                  <span>{settlementStage2Status.message}</span>
                </div>
              ) : null}

              {/* Stage 2 Detailed Report or Stage 1 Fallback */}
              {settlementStage2Report ? (
                <div className={styles.hubSettlePlayers}>
                  {settlementStage2Report.players.map((p) => (
                    <div
                      key={`${p.slot}_${p.playerId}`}
                      className={`${styles.hubSettlePlayer}${p.slot === 1 ? ` ${styles.winner}` : ''}`}
                    >
                      <div className={styles.hubMemberTop}>
                        {resolveSafeHubImage(p.heroImage) ? (
                          <img
                            src={resolveSafeHubImage(p.heroImage)}
                            alt={p.heroName}
                            className={styles.hubAvatar}
                          />
                        ) : (
                          <div className={styles.hubAvatar}>{p.slot}</div>
                        )}
                        <div className={styles.hubMemberInfo}>
                          <strong>
                            #{p.slot} {p.nickname}
                          </strong>
                          <small>
                            {p.heroName} · Lv.{p.accountLevel} · {p.finalStatus}
                          </small>
                        </div>
                      </div>
                      <div className={styles.hubSettleKpis}>
                        <div className={styles.hubKpi}>
                          <span>{ts('造成伤害')}</span>
                          <strong>{p.damage}</strong>
                        </div>
                        <div className={styles.hubKpi}>
                          <span>{ts('击杀')}</span>
                          <strong>{p.kills}</strong>
                        </div>
                        <div className={styles.hubKpi}>
                          <span>{ts('均骰 / 次数')}</span>
                          <strong>
                            {p.avgDice} ({p.diceCount})
                          </strong>
                        </div>
                        <div className={styles.hubKpi}>
                          <span>{ts('持有金币')}</span>
                          <strong>{p.gold}</strong>
                        </div>
                        <div className={styles.hubKpi}>
                          <span>{ts('使用手牌')}</span>
                          <strong>{p.usedCards}</strong>
                        </div>
                        <div className={styles.hubKpi}>
                          <span>{ts('治疗')}</span>
                          <strong>{p.healing}</strong>
                        </div>
                      </div>
                      {p.selectedRelics?.length > 0 ? (
                        <div className={styles.hubRelicChips}>
                          {p.selectedRelics.map((r) => (
                            <span key={r.relicId} className={styles.hubRelicChip}>
                              {resolveSafeHubImage(r.icon) ? (
                                <img src={resolveSafeHubImage(r.icon)} alt="" />
                              ) : null}
                              <span>{r.name}</span>
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : settlementStage1 ? (
                <div className={styles.hubSettlePlayers}>
                  {settlementStage1.players.map((p) => (
                    <div
                      key={`${p.slot}_${p.playerId}`}
                      className={`${styles.hubSettlePlayer}${p.rank === 1 ? ` ${styles.winner}` : ''}`}
                    >
                      <div className={styles.hubMemberTop}>
                        {resolveSafeHubImage(p.heroImage) ? (
                          <img
                            src={resolveSafeHubImage(p.heroImage)}
                            alt={p.heroName}
                            className={styles.hubAvatar}
                          />
                        ) : (
                          <div className={styles.hubAvatar}>{p.rank || p.slot}</div>
                        )}
                        <div className={styles.hubMemberInfo}>
                          <strong>
                            #{p.rank || p.slot} {p.name}
                          </strong>
                          <small>
                            {p.heroName} · Lv.{p.level} · HP {p.hp}/{p.maxHp}
                          </small>
                        </div>
                      </div>
                      <div className={styles.hubSettleKpis}>
                        <div className={styles.hubKpi}>
                          <span>{ts('伤害')}</span>
                          <strong>{p.totalDamage}</strong>
                        </div>
                        <div className={styles.hubKpi}>
                          <span>{ts('承伤')}</span>
                          <strong>{p.totalInjured}</strong>
                        </div>
                        <div className={styles.hubKpi}>
                          <span>{ts('击杀')}</span>
                          <strong>{p.killCount}</strong>
                        </div>
                        <div className={styles.hubKpi}>
                          <span>{ts('总金币')}</span>
                          <strong>{p.totalGold}</strong>
                        </div>
                        <div className={styles.hubKpi}>
                          <span>{ts('阵亡')}</span>
                          <strong>{p.totalDie}</strong>
                        </div>
                        <div className={styles.hubKpi}>
                          <span>{ts('治疗量')}</span>
                          <strong>{p.treatmentScore}</strong>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
