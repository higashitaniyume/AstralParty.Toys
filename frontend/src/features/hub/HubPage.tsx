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
import './hub.css';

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
    <div className="hub-page">
      {/* Header */}
      <header className="hub-header">
        <div className="hub-header-title">
          <h2>
            <span>{ts('组队大厅')}</span>
            <span className="hub-beta-badge">BETA</span>
          </h2>
          <p className="hub-sub">
            {ts('跨服招募、房间暗号一键自动进房、玩家名片查成分与实时两阶段结算战报')}
          </p>
        </div>

        <div className="hub-header-controls">
          <div className="hub-region-switch" role="group" aria-label={ts('区服切换')}>
            <button
              type="button"
              className={`hub-region-btn${region === 'cn' ? ' is-active' : ''}`}
              onClick={() => {
                setRoomsLoading(true);
                post({ type: 'hubSetRegion', region: 'cn', query: filterQuery, status: filterStatus });
              }}
            >
              {ts('国服')}
            </button>
            <button
              type="button"
              className={`hub-region-btn${region === 'int' ? ' is-active' : ''}`}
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
            <span className={`hub-dot ${bridgeOnlineCount > 0 ? 'online' : bridge?.running ? 'warn' : ''}`} />
            <span>
              {bridgeOnlineCount > 0
                ? `${ts('游戏已连接')} (${bridgeOnlineCount})`
                : bridge?.running
                  ? ts('桥接就绪')
                  : ts('服务配置')}
            </span>
            <SlidersIcon style={{ width: 13, height: 13 }} />
          </button>

          <div className="hub-auth-control">
            {auth.restoring ? (
              <span className="hub-auth-loading-pill">
                <progress className="hub-spinner" />
                <span>{ts('正在恢复登录…')}</span>
              </span>
            ) : auth.signedIn ? (
              <>
                <button
                  type="button"
                  className="hub-user-chip is-clickable"
                  onClick={() => setTab('profile')}
                >
                  <HubAvatar
                    src={me?.avatarUrl}
                    name={me?.displayName || auth.displayName}
                    className="hub-ms-avatar"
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
      <div className="hub-tablist" role="tablist" aria-label={ts('组队大厅分区')} onKeyDown={handleTabKeyDown}>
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
              <span className="hub-tab-count">{item.count}</span>
            ) : null}
          </button>
        ))}
      </div>

      {/* TAB 1: Lobby */}
      {tab === 'lobby' ? (
        <div className="hub-tabpanel hub-tabpanel-inner" role="tabpanel">
          {auth.error ? <div className="hub-notice-warn">{auth.error}</div> : null}

          <div className="hub-card">
            <div className="hub-card-head" style={{ marginBottom: 0 }}>
              <div className="hub-toolbar" style={{ flex: 1 }}>
                <input
                  type="text"
                  className="hub-input"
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

          {roomsError ? <div className="dv-alert bad">{roomsError}</div> : null}

          {roomsLoading ? (
            <div className="hub-lobby-loading">
              <progress className="hub-spinner hub-spinner-md" />
              <span>{ts('正在刷新车队列表…')}</span>
            </div>
          ) : rooms.length === 0 ? (
            <div className="hub-card">
              <p className="hub-muted" style={{ textAlign: 'center', padding: '18px 0' }}>
                {ts('当前区服暂无公开招募的车队，你可以点击右上角「创建房间」发起车队！')}
              </p>
            </div>
          ) : (
            <div className="hub-rooms-grid">
              {rooms.map((rm) => {
                const badge = roomStatusBadge(rm.status, ts);
                const isMine = activeRoom?.roomId === rm.roomId;
                return (
                  <article
                    key={rm.roomId}
                    className={`hub-room-card${isMine ? ' is-mine' : ''}`}
                  >
                    <div className="hub-room-card-top">
                      <h4>{rm.title}</h4>
                      <span className={`hub-pill ${badge.cls}`}>{badge.label}</span>
                    </div>

                    <div className="hub-room-note">{rm.note || ts('无附加说明')}</div>

                    <div className="hub-room-meta">
                      <span>{regionDisplayLabel(rm.region, ts)}</span>
                      <span>
                        · {rm.memberCount}/{rm.capacity} {ts('人')} ({rm.onlineCount} {ts('在线')})
                      </span>
                      {rm.hasPassword ? <span className="hub-pill gold">{ts('需密码')}</span> : null}
                    </div>

                    <div className="hub-lobby-members">
                      <div className="hub-lobby-member-strip">
                        {rm.members.map((m) => (
                          <button
                            key={m.userId}
                            type="button"
                            className={`hub-lobby-member-chip${m.isHost ? ' is-host' : ''}`}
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
                              className="hub-ms-avatar"
                            />
                            <span className="hub-chip-name">{m.displayName}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="hub-room-foot">
                      <span className="hub-muted">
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
        <div className="hub-tabpanel hub-tabpanel-inner" role="tabpanel">
          {!activeRoom ? (
            <div className="hub-card">
              <h3>{ts('当前未加入任何组队房间')}</h3>
              <p className="hub-muted" style={{ marginTop: 8 }}>
                {ts('请前往「大厅车队」加入一个房间，或点击创建你自己的车队房间。')}
              </p>
              <div className="hub-toolbar" style={{ marginTop: 14 }}>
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
              <div className="hub-card">
                <div className="hub-card-head">
                  <div>
                    <h3>
                      <span>{activeRoom.title}</span>
                      <span className="hub-pill pink">{regionDisplayLabel(activeRoom.region, ts)}</span>
                      <span className={`hub-pill ${roomStatusBadge(activeRoom.status, ts).cls}`}>
                        {roomStatusBadge(activeRoom.status, ts).label}
                      </span>
                    </h3>
                    {activeRoom.note ? (
                      <p className="hub-muted" style={{ marginTop: 4 }}>
                        {activeRoom.note}
                      </p>
                    ) : null}
                  </div>
                  <div className="hub-toolbar">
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
                        className="v2-btn ghost sm hub-btn-danger"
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
                <div className="hub-gameroom-banner">
                  <div className="hub-gameroom-codes">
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
                      <span className="hub-muted">
                        {isHost
                          ? ts('你可以直接用左侧控制条通知游戏自动建房，或在游戏内建房后自动广播房号。')
                          : ts('等待房主建立游戏房间后将显示房号并触发自动进房。')}
                      </span>
                    )}
                  </div>

                  <div className="hub-toolbar">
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
                          className="hub-input"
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
              <div className="hub-stage-grid">
                <div className="hub-card">
                  <div className="hub-card-head">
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

                  <div className="hub-members-grid">
                    {activeRoom.members.map((m) => (
                      <div key={m.userId} className={`hub-member-card${m.self ? ' is-self' : ''}`}>
                        <div className="hub-member-top">
                          <HubAvatar
                            src={m.avatarUrl}
                            name={m.displayName}
                            className="hub-avatar round hub-inspectable-avatar"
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
                          <div className="hub-member-info">
                            <strong>
                              <span>{m.displayName}</span>
                              {m.isHost ? <span className="hub-pill pink">{ts('房主')}</span> : null}
                              {m.self ? <span className="hub-pill">{ts('我')}</span> : null}
                            </strong>
                            <small>
                              {m.activeNick ? `${m.activeNick} · ` : ''}
                              {m.activeUid ? `UID ${m.activeUid}` : ts('未绑定 UID')}
                              {m.activeLevel > 0 ? ` · Lv.${m.activeLevel}` : ''}
                            </small>
                          </div>
                        </div>

                        <div className="hub-room-meta">
                          <span className={`hub-pill ${m.online ? 'green' : ''}`}>
                            {m.online ? ts('在线') : ts('离线')}
                          </span>
                          <span className="hub-pill">{memberGameStateText(m.gameState, ts)}</span>
                        </div>

                        {m.joinError ? <div className="dv-alert bad">{m.joinError}</div> : null}

                        <div className="hub-member-actions">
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
                              className="v2-btn ghost sm hub-btn-danger"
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
                <div className="hub-card hub-chat-box">
                  <div className="hub-card-head">
                    <h3>{ts('队伍频道')}</h3>
                  </div>
                  <div ref={chatLogRef} className="hub-chat-log">
                    {roomEvents.length === 0 ? (
                      <div className="hub-muted">{ts('暂无消息，打个招呼吧…')}</div>
                    ) : (
                      roomEvents.map((ev) => {
                        const isSys = ev.kind !== 'chat';
                        return (
                          <div key={ev.id || ev.seq} className={`hub-chat-item${isSys ? ' sys' : ''}`}>
                            <span className="at">{formatShortClock(ev.at)}</span>
                            {ev.displayName ? <span className="who">{ev.displayName}</span> : null}
                            <span>{ev.text}</span>
                          </div>
                        );
                      })
                    )}
                  </div>
                  <form
                    className="hub-chat-compose"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!chatText.trim()) return;
                      post({ type: 'hubSendMessage', text: chatText.trim() });
                      setChatText('');
                    }}
                  >
                    <input
                      type="text"
                      className="hub-input"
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
        <div className="hub-tabpanel hub-tabpanel-inner" role="tabpanel">
          {!settlementStage1 && !settlementStage2Report ? (
            <div className="hub-card">
              <h3>{ts('两阶段对局战报')}</h3>
              <p className="hub-muted" style={{ marginTop: 8 }}>
                {ts('完成一局通过 HubBridgeMod 记录的游戏后，这里会立刻展示第一阶段即时结算，并自动后台轮询官方回放 CDN 下载完整第二阶段战报。')}
              </p>
            </div>
          ) : (
            <>
              {settlementStage1 ? (
                <div className="hub-settle-hero">
                  <div className="hub-settle-map">
                    {resolveSafeHubImage(settlementStage1.mapImage) ? (
                      <img src={resolveSafeHubImage(settlementStage1.mapImage)} alt="" />
                    ) : null}
                    <div>
                      <h3 style={{ margin: 0, fontSize: 18 }}>
                        {settlementStage1.mapName} · {settlementStage1.round} {ts('回合')}
                      </h3>
                      <p className="hub-muted" style={{ marginTop: 4 }}>
                        {regionDisplayLabel(settlementStage1.region, ts)} · Replay ID:{' '}
                        <code>{settlementStage1.replayId || '—'}</code> · {formatHubTime(settlementStage1.finishTime)}
                      </p>
                    </div>
                  </div>
                  <div className="hub-toolbar">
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
                  className={`dv-alert ${
                    settlementStage2Status.status === 'ready'
                      ? 'ok'
                      : settlementStage2Status.status === 'failed'
                        ? 'bad'
                        : 'warn'
                  }`}
                >
                  <span>{settlementStage2Status.message}</span>
                </div>
              ) : null}

              {/* Stage 2 Detailed Report or Stage 1 Fallback */}
              {settlementStage2Report ? (
                <div className="hub-settle-players">
                  {settlementStage2Report.players.map((p) => (
                    <div
                      key={`${p.slot}_${p.playerId}`}
                      className={`hub-settle-player${p.slot === 1 ? ' winner' : ''}`}
                    >
                      <div className="hub-member-top">
                        {resolveSafeHubImage(p.heroImage) ? (
                          <img
                            src={resolveSafeHubImage(p.heroImage)}
                            alt={p.heroName}
                            className="hub-avatar"
                          />
                        ) : (
                          <div className="hub-avatar">{p.slot}</div>
                        )}
                        <div className="hub-member-info">
                          <strong>
                            #{p.slot} {p.nickname}
                          </strong>
                          <small>
                            {p.heroName} · Lv.{p.accountLevel} · {p.finalStatus}
                          </small>
                        </div>
                      </div>
                      <div className="hub-settle-kpis">
                        <div className="hub-kpi">
                          <span>{ts('造成伤害')}</span>
                          <strong>{p.damage}</strong>
                        </div>
                        <div className="hub-kpi">
                          <span>{ts('击杀')}</span>
                          <strong>{p.kills}</strong>
                        </div>
                        <div className="hub-kpi">
                          <span>{ts('均骰 / 次数')}</span>
                          <strong>
                            {p.avgDice} ({p.diceCount})
                          </strong>
                        </div>
                        <div className="hub-kpi">
                          <span>{ts('持有金币')}</span>
                          <strong>{p.gold}</strong>
                        </div>
                        <div className="hub-kpi">
                          <span>{ts('使用手牌')}</span>
                          <strong>{p.usedCards}</strong>
                        </div>
                        <div className="hub-kpi">
                          <span>{ts('治疗')}</span>
                          <strong>{p.healing}</strong>
                        </div>
                      </div>
                      {p.selectedRelics?.length > 0 ? (
                        <div className="hub-relic-chips">
                          {p.selectedRelics.map((r) => (
                            <span key={r.relicId} className="hub-relic-chip">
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
                <div className="hub-settle-players">
                  {settlementStage1.players.map((p) => (
                    <div
                      key={`${p.slot}_${p.playerId}`}
                      className={`hub-settle-player${p.rank === 1 ? ' winner' : ''}`}
                    >
                      <div className="hub-member-top">
                        {resolveSafeHubImage(p.heroImage) ? (
                          <img
                            src={resolveSafeHubImage(p.heroImage)}
                            alt={p.heroName}
                            className="hub-avatar"
                          />
                        ) : (
                          <div className="hub-avatar">{p.rank || p.slot}</div>
                        )}
                        <div className="hub-member-info">
                          <strong>
                            #{p.rank || p.slot} {p.name}
                          </strong>
                          <small>
                            {p.heroName} · Lv.{p.level} · HP {p.hp}/{p.maxHp}
                          </small>
                        </div>
                      </div>
                      <div className="hub-settle-kpis">
                        <div className="hub-kpi">
                          <span>{ts('伤害')}</span>
                          <strong>{p.totalDamage}</strong>
                        </div>
                        <div className="hub-kpi">
                          <span>{ts('承伤')}</span>
                          <strong>{p.totalInjured}</strong>
                        </div>
                        <div className="hub-kpi">
                          <span>{ts('击杀')}</span>
                          <strong>{p.killCount}</strong>
                        </div>
                        <div className="hub-kpi">
                          <span>{ts('总金币')}</span>
                          <strong>{p.totalGold}</strong>
                        </div>
                        <div className="hub-kpi">
                          <span>{ts('阵亡')}</span>
                          <strong>{p.totalDie}</strong>
                        </div>
                        <div className="hub-kpi">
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
