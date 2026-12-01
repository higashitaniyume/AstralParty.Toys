import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import {
  HubAvatar,
  openMemberContextMenu,
  regionDisplayLabel,
  roomStatusBadge,
  triggerInspectPlayer,
} from './hubHelpers';
import { useHubStore } from './hubStore';

export function HubGlobalRoomBar() {
  const { ts } = useI18n();
  const activeRoom = useHubStore((s) => s.activeRoom);
  const autoJoinEnabled = useHubStore((s) => s.autoJoinEnabled);
  const setTab = useHubStore((s) => s.setTab);
  const navigate = useAppStore((s) => s.navigate);
  const showToast = useAppStore((s) => s.showToast);

  if (!activeRoom) return null;

  const badge = roomStatusBadge(activeRoom.status, ts);
  const gameRoom = activeRoom.gameRoom;
  const selfMember = activeRoom.members.find((m) => m.self);
  const isHost = Boolean(selfMember?.isHost);

  return (
    <aside id="hubGlobalRoomBar" className="hub-global-bar" aria-label={ts('当前组队房间')}>
      <div className="hub-global-bar-left">
        <span className="hub-pill pink">{regionDisplayLabel(activeRoom.region, ts)}</span>
        <span className="hub-global-bar-title" title={activeRoom.title}>
          {activeRoom.title}
        </span>
        <span className={`hub-pill ${badge.cls}`}>{badge.label}</span>
        <span className="hub-pill">
          {activeRoom.onlineCount}/{activeRoom.capacity}
        </span>
        {gameRoom && gameRoom.gameRoomId > 0 ? (
          <span className="hub-bar-code-group">
            <span className="hub-pill green hub-bar-code-pill">
              <span>{ts('房号')}</span>
              <strong>{gameRoom.gameRoomId}</strong>
              {gameRoom.gamePwd ? (
                <>
                  <span>· {ts('密码')}</span>
                  <strong>{gameRoom.gamePwd}</strong>
                </>
              ) : null}
            </span>
            <button
              type="button"
              className="v2-btn line hub-bar-copy-btn"
              onClick={() => {
                const text = gameRoom.gamePwd
                  ? `${gameRoom.gameRoomId} ${gameRoom.gamePwd}`
                  : String(gameRoom.gameRoomId);
                navigator.clipboard?.writeText(text);
                showToast(ts('已复制游戏房号与密码'));
              }}
            >
              {ts('复制')}
            </button>
          </span>
        ) : null}
      </div>

      <div className="hub-global-bar-right">
        <div className="hub-bar-avatars">
          {activeRoom.members.map((m) => (
            <HubAvatar
              key={m.userId}
              src={m.avatarUrl}
              name={m.displayName}
              className="hub-bar-avatar hub-inspectable-avatar"
              title={`${m.displayName}${m.activeUid ? ` · UID ${m.activeUid}` : ''} (${ts('点击查成分')})`}
              onClick={() =>
                triggerInspectPlayer({
                  userId: m.userId,
                  displayName: m.displayName,
                  avatarUrl: m.avatarUrl,
                  activeUid: m.activeUid,
                  region: activeRoom.region,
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
                    region: activeRoom.region,
                  },
                  ts,
                );
              }}
            />
          ))}
        </div>

        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 12,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          <input
            type="checkbox"
            checked={autoJoinEnabled}
            onChange={(e) => post({ type: 'hubSetAutoJoin', enabled: e.target.checked })}
          />
          <span>{ts('自动进房')}</span>
        </label>

        <button
          type="button"
          className="v2-btn primary hub-bar-btn"
          onClick={() => {
            setTab('room');
            navigate('hub');
          }}
        >
          {ts('回到房间')}
        </button>
        <button
          type="button"
          className="v2-btn line hub-bar-btn"
          onClick={() =>
            isHost
              ? useHubStore.getState().openDisbandDialog()
              : post({ type: 'hubLeaveRoom' })
          }
        >
          {isHost ? ts('解散') : ts('退出')}
        </button>
      </div>
    </aside>
  );
}
