import { useEffect, useId, useMemo, useState } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import { PasswordInput } from '@/ui/PasswordInput';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { CheckIcon, CloseIcon, ShieldIcon } from '@/ui/icons';
import { formatHubTime, HubAvatar, regionDisplayLabel } from './hubHelpers';
import { useHubStore, type HubPrivacySettings } from './hubStore';
import styles from './Hub.module.css';

const PRIVACY_ITEMS: ReadonlyArray<{
  key: keyof HubPrivacySettings;
  title: string;
  desc: string;
}> = [
  { key: 'showLinkedAccounts', title: '公开已绑定的游戏账号', desc: '允许其他玩家看到你的区服 UID 与昵称' },
  { key: 'showProfileMeta', title: '公开等级与活跃元信息', desc: '展示角色卡数、皮肤饰品数等基础信息' },
  { key: 'showCreditAndPraise', title: '公开信誉分与获赞数', desc: '展示信誉分与获赞统计' },
  { key: 'showSummaryStats', title: '公开胜率与总场次', desc: '展示累计胜场、总场次和胜率' },
  { key: 'showAchievements', title: '公开展示成就', desc: '在名片中显示成就标签' },
  { key: 'showWinMaps', title: '公开地图胜场', desc: '展示各地图胜场分布' },
  { key: 'showCharacters', title: '公开持有角色列表', desc: '允许他人查看你的角色培养详情' },
  { key: 'showRecentMatches', title: '公开最近对局记录', desc: '在名片中显示近期战绩列表' },
  { key: 'showMatchDetails', title: '允许展开对局同局玩家', desc: '展示近期对局中的全部参战玩家' },
  { key: 'showLobbyPresence', title: '在大厅卡片中展示我', desc: '入队时在大厅列表中显示头像与昵称' },
];

const DEFAULT_PRIVACY: HubPrivacySettings = {
  showLinkedAccounts: true,
  showProfileMeta: true,
  showCreditAndPraise: true,
  showSummaryStats: true,
  showAchievements: true,
  showWinMaps: true,
  showCharacters: true,
  showRecentMatches: true,
  showMatchDetails: false,
  showLobbyPresence: true,
};

export function HubGlobalModals() {
  const { ts } = useI18n();
  const me = useHubStore((s) => s.me);
  const region = useHubStore((s) => s.region);
  const serverUrl = useHubStore((s) => s.serverUrl);
  const serverConfig = useHubStore((s) => s.serverConfig);
  const bridge = useHubStore((s) => s.bridge);

  const createRoomOpen = useHubStore((s) => s.createRoomOpen);
  const closeCreateRoom = useHubStore((s) => s.closeCreateRoom);
  const joinPrompt = useHubStore((s) => s.joinPrompt);
  const closeJoinPrompt = useHubStore((s) => s.closeJoinPrompt);
  const authDialog = useHubStore((s) => s.authDialog);
  const setAuthDialogMode = useHubStore((s) => s.setAuthDialogMode);
  const setAuthDialogBusy = useHubStore((s) => s.setAuthDialogBusy);
  const closeAuthDialog = useHubStore((s) => s.closeAuthDialog);
  const oauthOverlay = useHubStore((s) => s.oauthOverlay);
  const securityDialog = useHubStore((s) => s.securityDialog);
  const closeSecurityDialog = useHubStore((s) => s.closeSecurityDialog);
  const privacyOpen = useHubStore((s) => s.privacyOpen);
  const closePrivacyDialog = useHubStore((s) => s.closePrivacyDialog);
  const serverDialogOpen = useHubStore((s) => s.serverDialogOpen);
  const closeServerDialog = useHubStore((s) => s.closeServerDialog);
  const disbandOpen = useHubStore((s) => s.disbandOpen);
  const closeDisbandDialog = useHubStore((s) => s.closeDisbandDialog);
  const inspectDialog = useHubStore((s) => s.inspectDialog);
  const closeInspectDialog = useHubStore((s) => s.closeInspectDialog);

  const bindings = useMemo(() => me?.bindings ?? [], [me?.bindings]);

  // Create room form
  const [crTitle, setCrTitle] = useState('');
  const [crRegion, setCrRegion] = useState(region);
  const [crNote, setCrNote] = useState('');
  const [crPassword, setCrPassword] = useState('');
  const [crCapacity, setCrCapacity] = useState(4);
  const [crActiveUid, setCrActiveUid] = useState('');

  useEffect(() => {
    if (createRoomOpen) {
      setCrRegion(region);
      setCrTitle('');
      setCrNote('');
      setCrPassword('');
      setCrCapacity(4);
      setCrActiveUid(me?.primaryUid || bindings[0]?.uid || '');
    }
  }, [createRoomOpen, region, me?.primaryUid, bindings]);

  // Join prompt
  const [jpPassword, setJpPassword] = useState('');
  const [jpUid, setJpUid] = useState('');
  useEffect(() => {
    if (joinPrompt?.open) {
      setJpPassword('');
      setJpUid(me?.primaryUid || bindings[0]?.uid || '');
    }
  }, [joinPrompt?.open, me?.primaryUid, bindings]);

  // Auth form
  const [authUser, setAuthUser] = useState('');
  const [authPass, setAuthPass] = useState('');
  const [authConfirmPass, setAuthConfirmPass] = useState('');
  const [totpInput, setTotpInput] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);

  useEffect(() => {
    if (!authDialog.open) {
      setAuthPass('');
      setAuthConfirmPass('');
      setTotpInput('');
      setUseRecovery(false);
    }
  }, [authDialog.open]);

  // Security form
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [totpVerifyCode, setTotpVerifyCode] = useState('');
  const [totpDisableCode, setTotpDisableCode] = useState('');

  // Privacy draft
  const [privacyDraft, setPrivacyDraft] = useState<HubPrivacySettings>(DEFAULT_PRIVACY);
  useEffect(() => {
    if (privacyOpen) {
      setPrivacyDraft(me?.privacy ?? DEFAULT_PRIVACY);
    }
  }, [privacyOpen, me?.privacy]);

  // Server URL draft
  const [srvInput, setSrvInput] = useState(serverUrl);
  useEffect(() => {
    if (serverDialogOpen) setSrvInput(serverUrl);
  }, [serverDialogOpen, serverUrl]);

  const titleIdCreate = useId();
  const titleIdJoin = useId();
  const titleIdAuth = useId();
  const titleIdOAuth = useId();
  const titleIdSec = useId();
  const titleIdPrivacy = useId();
  const titleIdServer = useId();
  const titleIdDisband = useId();
  const titleIdInspect = useId();

  const handleAuthSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (authDialog.mode === 'twofactor') {
      if (!totpInput.trim()) return;
      setAuthDialogBusy(true);
      post({
        type: 'hubCompleteTwoFactor',
        twoFactorTicket: authDialog.twoFactorTicket,
        code: totpInput.trim(),
        isRecoveryCode: useRecovery,
      });
      return;
    }

    if (!authUser.trim() || !authPass) {
      setAuthDialogBusy(false, ts('请填写用户名与密码'));
      return;
    }

    if (authDialog.mode === 'register') {
      if (authPass !== authConfirmPass) {
        setAuthDialogBusy(false, ts('两次输入的密码不一致'));
        return;
      }
      setAuthDialogBusy(true);
      post({ type: 'hubRegisterPassword', username: authUser.trim(), password: authPass });
    } else {
      setAuthDialogBusy(true);
      post({ type: 'hubLoginPassword', username: authUser.trim(), password: authPass });
    }
  };

  const secStatus = securityDialog.status;
  const microsoftLinked = secStatus?.linkedProviders?.find(
    (p) => p.provider.toLowerCase() === 'microsoft',
  );

  const inspectBinding = inspectDialog?.profile?.bindings?.find((b) => b.isPrimary) ??
    inspectDialog?.profile?.bindings?.[0] ??
    null;
  const inspectSnap = inspectBinding?.snapshot ?? null;

  return (
    <>
      {/* 1. Create Room Dialog */}
      <Dialog open={createRoomOpen} onClose={closeCreateRoom} labelledBy={titleIdCreate}>
        <form
          className="hub-dialog-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!crTitle.trim()) return;
            closeCreateRoom();
            post({
              type: 'hubCreateRoom',
              region: crRegion,
              title: crTitle.trim(),
              note: crNote.trim() || null,
              password: crPassword.trim() || null,
              capacity: crCapacity,
              activeUid: crActiveUid || null,
            });
          }}
        >
          <div className="v2-modal-head">
            <div className="v2-modal-head-stack">
              <h2 id={titleIdCreate}>{ts('创建组队房间')}</h2>
              <p className="v2-modal-sub">{ts('设置房间信息与人数上限，建房后队友即可一键加入')}</p>
            </div>
            <button
              type="button"
              className="v2-icon-btn"
              aria-label={ts('关闭')}
              onClick={closeCreateRoom}
            >
              <CloseIcon />
            </button>
          </div>
          <div className="v2-modal-body v2-modal-form-body">
            <div className={styles.hubDialogRow}>
              <div className="v2-field">
                <span className="v2-field-label" id={`${titleIdCreate}-region`}>
                  <span className="v2-field-title">{ts('目标区服')}</span>
                </span>
                <SegmentedControl
                  labelledBy={`${titleIdCreate}-region`}
                  value={crRegion}
                  onChange={setCrRegion}
                  options={[
                    { value: 'cn', label: ts('国服 (CN)') },
                    { value: 'int', label: ts('国际服 (INT)') },
                  ]}
                />
              </div>
              <div className="v2-field">
                <span className="v2-field-label" id={`${titleIdCreate}-cap`}>
                  <span className="v2-field-title">{ts('人数上限')}</span>
                </span>
                <SegmentedControl
                  labelledBy={`${titleIdCreate}-cap`}
                  value={crCapacity}
                  onChange={setCrCapacity}
                  options={[
                    { value: 4, label: `4 ${ts('人')}` },
                    { value: 3, label: `3 ${ts('人')}` },
                    { value: 2, label: `2 ${ts('人')}` },
                  ]}
                />
              </div>
            </div>

            <div className="v2-field">
              <label htmlFor={`${titleIdCreate}-title`}>
                <span className="v2-field-title">
                  {ts('房间标题')}
                  <span className="v2-field-req" aria-hidden="true">*</span>
                </span>
                <span className="v2-field-count">{crTitle.length}/40</span>
              </label>
              <input
                id={`${titleIdCreate}-title`}
                type="text"
                className="v2-input"
                maxLength={40}
                required
                value={crTitle}
                placeholder={ts('例如：PVE 速刷来熟练工 / 娱乐开黑')}
                autoFocus
                onChange={(e) => setCrTitle(e.target.value)}
              />
            </div>

            <div className="v2-field">
              <label htmlFor={`${titleIdCreate}-note`}>
                <span className="v2-field-title">{ts('房间公告 / 备注（可选）')}</span>
                <span className="v2-field-count">{crNote.length}/80</span>
              </label>
              <input
                id={`${titleIdCreate}-note`}
                type="text"
                className="v2-input"
                maxLength={80}
                value={crNote}
                placeholder={ts('例如：带什么角色、语音或打法说明')}
                onChange={(e) => setCrNote(e.target.value)}
              />
            </div>

            <div className={styles.hubDialogRow}>
              <div className="v2-field">
                <label htmlFor={`${titleIdCreate}-pwd`}>
                  <span className="v2-field-title">{ts('房间密码（留空公开）')}</span>
                </label>
                <PasswordInput
                  id={`${titleIdCreate}-pwd`}
                  className="v2-input"
                  autoComplete="new-password"
                  value={crPassword}
                  placeholder={ts('可选')}
                  onChange={(e) => setCrPassword(e.target.value)}
                />
              </div>
              <div className="v2-field">
                <label htmlFor={`${titleIdCreate}-uid`}>
                  <span className="v2-field-title">{ts('出战游戏 UID')}</span>
                </label>
                {bindings.length > 0 ? (
                  <select
                    id={`${titleIdCreate}-uid`}
                    className="v2-select"
                    value={crActiveUid}
                    onChange={(e) => setCrActiveUid(e.target.value)}
                  >
                    <option value="">{ts('暂不指定')}</option>
                    {bindings.map((b) => (
                      <option key={`${b.region}:${b.uid}`} value={b.uid}>
                        {b.nick || b.uid} ({b.uid})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={`${titleIdCreate}-uid`}
                    type="text"
                    className="v2-input"
                    inputMode="numeric"
                    value={crActiveUid}
                    placeholder={ts('可选')}
                    onChange={(e) => setCrActiveUid(e.target.value)}
                  />
                )}
              </div>
            </div>
          </div>
          <div className="v2-modal-foot">
            <button type="button" className="v2-btn ghost" onClick={closeCreateRoom}>
              {ts('取消')}
            </button>
            <button type="submit" className="v2-btn primary" disabled={!crTitle.trim()}>
              {ts('立即建房')}
            </button>
          </div>
        </form>
      </Dialog>

      {/* 2. Join Password Dialog */}
      <Dialog open={Boolean(joinPrompt?.open)} onClose={closeJoinPrompt} size="narrow" labelledBy={titleIdJoin}>
        {joinPrompt ? (
          <form
            className="hub-dialog-form"
            onSubmit={(e) => {
              e.preventDefault();
              post({
                type: 'hubJoinRoom',
                roomId: joinPrompt.roomId,
                password: jpPassword,
                activeUid: jpUid || null,
              });
              closeJoinPrompt();
            }}
          >
            <div className="v2-modal-head">
              <h2 id={titleIdJoin}>{ts('加入加密房间')}</h2>
              <button
                type="button"
                className="v2-icon-btn"
                aria-label={ts('关闭')}
                onClick={closeJoinPrompt}
              >
                <CloseIcon />
              </button>
            </div>
            <div className="v2-modal-body v2-modal-form-body">
              <div className={styles.hubDialogBanner}>
                <span className={styles.hubMuted}>{ts('房间')}</span>
                <strong>{joinPrompt.title}</strong>
              </div>
              <div className="v2-field">
                <label htmlFor={`${titleIdJoin}-pwd`}>
                  <span className="v2-field-title">{ts('入队密码')}</span>
                </label>
                <PasswordInput
                  id={`${titleIdJoin}-pwd`}
                  className="v2-input"
                  autoComplete="current-password"
                  value={jpPassword}
                  autoFocus
                  onChange={(e) => setJpPassword(e.target.value)}
                />
              </div>
              {bindings.length > 0 ? (
                <div className="v2-field">
                  <label htmlFor={`${titleIdJoin}-uid`}>
                    <span className="v2-field-title">{ts('出战游戏 UID')}</span>
                  </label>
                  <select
                    id={`${titleIdJoin}-uid`}
                    className="v2-select"
                    value={jpUid}
                    onChange={(e) => setJpUid(e.target.value)}
                  >
                    <option value="">{ts('默认')}</option>
                    {bindings.map((b) => (
                      <option key={`${b.region}:${b.uid}`} value={b.uid}>
                        {b.nick || b.uid} ({b.uid})
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              {joinPrompt.error ? <div className="v2-alert bad">{joinPrompt.error}</div> : null}
            </div>
            <div className="v2-modal-foot">
              <button type="button" className="v2-btn ghost" onClick={closeJoinPrompt}>
                {ts('取消')}
              </button>
              <button type="submit" className="v2-btn primary">
                {ts('加入房间')}
              </button>
            </div>
          </form>
        ) : null}
      </Dialog>

      {/* 3. Unified Auth Dialog */}
      <Dialog open={authDialog.open} onClose={closeAuthDialog} size="narrow" labelledBy={titleIdAuth}>
        <form onSubmit={handleAuthSubmit}>
          <div className="v2-modal-head">
            <h2 id={titleIdAuth}>
              {authDialog.mode === 'twofactor'
                ? ts('二步验证 (2FA)')
                : authDialog.mode === 'register'
                  ? ts('注册大厅账号')
                  : ts('登录组队大厅')}
            </h2>
            <button
              type="button"
              className="v2-icon-btn"
              aria-label={ts('关闭')}
              onClick={closeAuthDialog}
            >
              <CloseIcon />
            </button>
          </div>

          <div className="v2-modal-body v2-modal-form-body">
            {authDialog.mode !== 'twofactor' ? (
              <div className={styles.hubAuthTabs} style={{ marginBottom: 2 }}>
                <button
                  type="button"
                  className={`${styles.hubAuthTab}${authDialog.mode === 'login' ? ' is-active' : ''}`}
                  onClick={() => setAuthDialogMode('login')}
                >
                  {ts('账号密码登录')}
                </button>
                <button
                  type="button"
                  className={`${styles.hubAuthTab}${authDialog.mode === 'register' ? ' is-active' : ''}`}
                  onClick={() => setAuthDialogMode('register')}
                >
                  {ts('注册新账号')}
                </button>
              </div>
            ) : null}

            {authDialog.error ? <div className="v2-alert bad">{authDialog.error}</div> : null}

            {authDialog.mode === 'twofactor' ? (
              <>
                <p className={styles.hubMuted} style={{ margin: 0 }}>
                  {ts('账号')} <strong>{authDialog.twoFactorUsername}</strong> {ts('已开启 TOTP 二步验证，请输入 6 位动态验证码或 8 位备用恢复码。')}
                </p>
                <div className="v2-field">
                  <label htmlFor={`${titleIdAuth}-totp`}>
                    <span className="v2-field-title">
                      {useRecovery ? ts('备用恢复码') : ts('6 位动态验证码')}
                    </span>
                  </label>
                  <input
                    id={`${titleIdAuth}-totp`}
                    type="text"
                    className="v2-input"
                    inputMode={useRecovery ? 'text' : 'numeric'}
                    autoComplete={useRecovery ? 'off' : 'one-time-code'}
                    spellCheck={false}
                    value={totpInput}
                    autoFocus
                    placeholder={useRecovery ? 'XXXX-XXXX' : '123456'}
                    onChange={(e) => setTotpInput(e.target.value)}
                  />
                </div>
                <label className={styles.hubAuthRecoveryToggle}>
                  <input
                    type="checkbox"
                    checked={useRecovery}
                    onChange={(e) => setUseRecovery(e.target.checked)}
                  />
                  <span>{ts('使用一次性备用恢复码')}</span>
                </label>
                <div className={styles.hubToolbar} style={{ marginTop: 4 }}>
                  <button
                    type="button"
                    className="v2-btn ghost"
                    onClick={() => setAuthDialogMode('login')}
                  >
                    {ts('返回登录')}
                  </button>
                  <span className="v2-top-spacer" />
                  <button
                    type="submit"
                    className="v2-btn primary"
                    disabled={authDialog.busy || !totpInput.trim()}
                  >
                    {authDialog.busy ? ts('验证中…') : ts('验证并登录')}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="v2-field">
                  <label htmlFor={`${titleIdAuth}-user`}>
                    <span className="v2-field-title">{ts('用户名')}</span>
                  </label>
                  <input
                    id={`${titleIdAuth}-user`}
                    type="text"
                    className="v2-input"
                    autoComplete="username"
                    spellCheck={false}
                    value={authUser}
                    placeholder={ts('输入用户名')}
                    onChange={(e) => setAuthUser(e.target.value)}
                  />
                </div>
                <div className="v2-field">
                  <label htmlFor={`${titleIdAuth}-pass`}>
                    <span className="v2-field-title">{ts('密码')}</span>
                  </label>
                  <PasswordInput
                    id={`${titleIdAuth}-pass`}
                    className="v2-input"
                    autoComplete={authDialog.mode === 'register' ? 'new-password' : 'current-password'}
                    value={authPass}
                    placeholder={ts('输入密码')}
                    onChange={(e) => setAuthPass(e.target.value)}
                  />
                </div>
                {authDialog.mode === 'register' ? (
                  <div className="v2-field">
                    <label htmlFor={`${titleIdAuth}-pass2`}>
                      <span className="v2-field-title">{ts('确认密码')}</span>
                    </label>
                    <PasswordInput
                      id={`${titleIdAuth}-pass2`}
                      className="v2-input"
                      autoComplete="new-password"
                      value={authConfirmPass}
                      placeholder={ts('再次输入密码')}
                      onChange={(e) => setAuthConfirmPass(e.target.value)}
                    />
                  </div>
                ) : null}

                <div className={styles.hubAuthSubmitRow}>
                  <button
                    type="submit"
                    className="v2-btn primary"
                    style={{ width: '100%' }}
                    disabled={authDialog.busy}
                  >
                    {authDialog.busy
                      ? ts('提交中…')
                      : authDialog.mode === 'register'
                        ? ts('注册并登录')
                        : ts('登录')}
                  </button>
                </div>

                {serverConfig?.microsoftAuthEnabled !== false ? (
                  <>
                    <div className={styles.hubAuthDivider}>
                      <span>{ts('或使用第三方登录')}</span>
                    </div>
                    <div className={styles.hubAuthOauthGrid}>
                      <button
                        type="button"
                        className="v2-btn line"
                        disabled={authDialog.busy}
                        onClick={() => post({ type: 'hubSignIn' })}
                      >
                        {ts('通过 Microsoft 账号浏览器登录')}
                      </button>
                    </div>
                  </>
                ) : null}
              </>
            )}
          </div>
        </form>
      </Dialog>

      {/* 4. OAuth Blocking Overlay */}
      <Dialog
        open={Boolean(oauthOverlay?.active)}
        onClose={() => post({ type: 'hubCancelSignIn' })}
        closedby="none"
        className={styles.hubOauthBlockingDialog}
        labelledBy={titleIdOAuth}
      >
        {oauthOverlay ? (
          <div className={styles.hubOauthBlockingBox}>
            <progress className={`${styles.hubSpinner} ${styles.hubSpinnerLg}`} />
            <h1 id={titleIdOAuth}>{oauthOverlay.title}</h1>
            <p className={styles.hubMuted}>{oauthOverlay.description}</p>
            <div className={styles.hubOauthBlockingActions}>
              <button
                type="button"
                className="v2-btn line"
                onClick={() => post({ type: 'hubCancelSignIn' })}
              >
                {oauthOverlay.cancelText || ts('取消登录')}
              </button>
            </div>
          </div>
        ) : null}
      </Dialog>

      {/* 5. Account & Security Dialog */}
      <Dialog
        open={securityDialog.open}
        onClose={closeSecurityDialog}
        size="wide"
        labelledBy={titleIdSec}
      >
        <div className="v2-modal-head">
          <h2 id={titleIdSec} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldIcon />
            <span>{ts('账号与安全中心')}</span>
          </h2>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label={ts('关闭')}
            onClick={closeSecurityDialog}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="v2-modal-body" style={{ display: 'grid', gap: 14 }}>
          {securityDialog.error ? <div className="v2-alert bad">{securityDialog.error}</div> : null}

          {securityDialog.loading || !secStatus ? (
            <div className={styles.hubLobbyLoading}>
              <progress className={`${styles.hubSpinner} ${styles.hubSpinnerMd}`} />
              <span>{ts('正在加载安全状态…')}</span>
            </div>
          ) : (
            <div className={styles.hubSecGrid}>
              {/* Password Card */}
              <div className={styles.hubSecCard}>
                <h3>{secStatus.hasPassword ? ts('修改登录密码') : ts('设置本地账号密码')}</h3>
                <p className={styles.hubMuted}>
                  {ts('用户名')}: <strong>{secStatus.username || '—'}</strong> ·{' '}
                  {secStatus.hasPassword ? ts('已设置密码') : ts('尚未设置本地密码')}
                </p>
                <div className={styles.hubSecPwRow}>
                  {secStatus.hasPassword && !secStatus.canResetPasswordWithoutCurrent ? (
                    <PasswordInput
                      className="v2-input"
                      autoComplete="current-password"
                      value={curPass}
                      placeholder={ts('当前密码')}
                      onChange={(e) => setCurPass(e.target.value)}
                    />
                  ) : null}
                  <PasswordInput
                    className="v2-input"
                    autoComplete="new-password"
                    value={newPass}
                    placeholder={ts('新密码')}
                    onChange={(e) => setNewPass(e.target.value)}
                  />
                  <button
                    type="button"
                    className="v2-btn primary"
                    disabled={!newPass}
                    onClick={() => {
                      post({
                        type: 'hubSavePassword',
                        currentPassword: curPass || null,
                        newPassword: newPass,
                      });
                      setCurPass('');
                      setNewPass('');
                    }}
                  >
                    {ts('保存密码')}
                  </button>
                </div>
              </div>

              {/* TOTP Card */}
              <div className={styles.hubSecCard}>
                <div className={styles.hubCardHead} style={{ marginBottom: 8 }}>
                  <h3>{ts('TOTP 二步验证 (2FA)')}</h3>
                  <span className={`${styles.hubPill} ${secStatus.twoFactorEnabled ? styles.green : ''}`}>
                    {secStatus.twoFactorEnabled
                      ? `${ts('已启用')} · ${ts('剩余恢复码')} ${secStatus.recoveryCodesLeft}`
                      : ts('未启用')}
                  </span>
                </div>

                {!secStatus.twoFactorEnabled ? (
                  <>
                    <div className={styles.hubToolbar}>
                      <button
                        type="button"
                        className="v2-btn line sm"
                        onClick={() => post({ type: 'hubTotpSetup', reset: true })}
                      >
                        {securityDialog.totpSetup ? ts('重新生成密钥') : ts('生成绑定二维码')}
                      </button>
                    </div>
                    {securityDialog.totpSetup ? (
                      <div className={styles.hubTotpSetupBox}>
                        <div
                          className={styles.hubTotpQr}
                          dangerouslySetInnerHTML={
                            securityDialog.totpSetup.qrSvg.trim().startsWith('<svg')
                              ? { __html: securityDialog.totpSetup.qrSvg }
                              : undefined
                          }
                        />
                        <div style={{ display: 'grid', gap: 10 }}>
                          <div className={styles.hubMuted}>
                            {ts('请使用 Microsoft Authenticator / Google Authenticator 等验证器扫描二维码或手动输入密钥：')}
                          </div>
                          <code className={styles.hubTotpSecret}>
                            {securityDialog.totpSetup.formattedKey || securityDialog.totpSetup.sharedKey}
                          </code>
                          <div className={styles.hubToolbar}>
                            <input
                              type="text"
                              className={`v2-input ${styles.hubInput}`}
                              value={totpVerifyCode}
                              placeholder={ts('输入验证器生成的 6 位验证码')}
                              onChange={(e) => setTotpVerifyCode(e.target.value)}
                            />
                            <button
                              type="button"
                              className="v2-btn primary sm"
                              disabled={!totpVerifyCode.trim()}
                              onClick={() => {
                                post({ type: 'hubTotpEnable', code: totpVerifyCode.trim() });
                                setTotpVerifyCode('');
                              }}
                            >
                              {ts('验证并启用')}
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className={styles.hubToolbar} style={{ marginTop: 8 }}>
                    <input
                      type="text"
                      className={`v2-input ${styles.hubInput}`}
                      value={totpDisableCode}
                      placeholder={ts('输入 6 位验证码以操作')}
                      onChange={(e) => setTotpDisableCode(e.target.value)}
                    />
                    <button
                      type="button"
                      className="v2-btn line sm"
                      onClick={() => {
                        post({ type: 'hubTotpRegenerateCodes', code: totpDisableCode.trim() || null });
                        setTotpDisableCode('');
                      }}
                    >
                      {ts('重新生成恢复码')}
                    </button>
                    <button
                      type="button"
                      className={`v2-btn ghost sm ${styles.hubBtnDanger}`}
                      onClick={() => {
                        post({
                          type: 'hubTotpDisable',
                          code: totpDisableCode.trim() || null,
                          isRecoveryCode: false,
                        });
                        setTotpDisableCode('');
                      }}
                    >
                      {ts('关闭 2FA')}
                    </button>
                  </div>
                )}

                {securityDialog.recoveryCodes && securityDialog.recoveryCodes.length > 0 ? (
                  <div style={{ marginTop: 12 }}>
                    <div className="v2-alert warn">
                      {ts('请立即妥善保存以下一次性备用恢复码，关闭弹窗后将无法再次查看：')}
                    </div>
                    <div className={styles.hubRecoveryGrid}>
                      {securityDialog.recoveryCodes.map((code) => (
                        <code key={code} className={styles.hubRecoveryCode}>
                          {code}
                        </code>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Linked OAuth Card */}
              <div className={styles.hubSecCard}>
                <h3>{ts('第三方关联账号')}</h3>
                <div className={styles.hubSecProviderRow}>
                  <div>
                    <strong>Microsoft</strong>
                    <div className={styles.hubMuted}>
                      {microsoftLinked
                        ? `${ts('已绑定')}: ${microsoftLinked.displayName}`
                        : ts('未绑定（绑定后可在忘记密码时找回登录）')}
                    </div>
                  </div>
                  {microsoftLinked ? (
                    <button
                      type="button"
                      className={`v2-btn ghost sm ${styles.hubBtnDanger}`}
                      onClick={() => post({ type: 'hubUnlinkProvider', provider: 'microsoft' })}
                    >
                      {ts('解绑')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="v2-btn line sm"
                      onClick={() => post({ type: 'hubLinkMicrosoft' })}
                    >
                      {ts('绑定 Microsoft')}
                    </button>
                  )}
                </div>
              </div>

              {/* Active Sessions Card */}
              <div className={styles.hubSecCard}>
                <div className={styles.hubCardHead} style={{ marginBottom: 4 }}>
                  <h3>{ts('在线登录会话')}</h3>
                  <span className={styles.hubPill}>
                    {secStatus.activeSessionsCount} {ts('个活跃会话')}
                  </span>
                </div>
                <div className={styles.hubToolbar} style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className={`v2-btn ghost sm ${styles.hubBtnDanger}`}
                    onClick={() => post({ type: 'hubRevokeOtherSessions' })}
                  >
                    {ts('踢出其他设备上的全部会话')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
        <div className="v2-modal-foot">
          <button type="button" className="v2-btn primary" onClick={closeSecurityDialog}>
            {ts('完成')}
          </button>
        </div>
      </Dialog>

      {/* 6. Privacy Settings Dialog */}
      <Dialog open={privacyOpen} onClose={closePrivacyDialog} size="wide" labelledBy={titleIdPrivacy}>
        <div className="v2-modal-head">
          <h2 id={titleIdPrivacy}>{ts('名片隐私设置')}</h2>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label={ts('关闭')}
            onClick={closePrivacyDialog}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body">
          <div className={styles.hubSwitchList}>
            {PRIVACY_ITEMS.map((item) => (
              <label key={item.key} className={styles.hubSwitchRow}>
                <span>
                  <strong>{ts(item.title)}</strong>
                  <small>{ts(item.desc)}</small>
                </span>
                <span className="v2-switch">
                  <input
                    type="checkbox"
                    checked={Boolean(privacyDraft[item.key])}
                    onChange={(e) =>
                      setPrivacyDraft((prev) => ({
                        ...prev,
                        [item.key]: e.target.checked,
                      }))
                    }
                  />
                  <span aria-hidden="true" />
                </span>
              </label>
            ))}
          </div>
        </div>
        <div className="v2-modal-foot">
          <button type="button" className="v2-btn ghost" onClick={closePrivacyDialog}>
            {ts('取消')}
          </button>
          <button
            type="button"
            className="v2-btn primary"
            onClick={() => {
              post({ type: 'hubUpdatePrivacy', privacy: privacyDraft });
              closePrivacyDialog();
            }}
          >
            <CheckIcon />
            <span>{ts('保存设置')}</span>
          </button>
        </div>
      </Dialog>

      {/* 7. Server & Bridge Config Dialog */}
      <Dialog open={serverDialogOpen} onClose={closeServerDialog} labelledBy={titleIdServer}>
        <div className="v2-modal-head">
          <h2 id={titleIdServer}>{ts('大厅服务与游戏桥接诊断')}</h2>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label={ts('关闭')}
            onClick={closeServerDialog}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body v2-modal-form-body">
          <form
            className={styles.hubServerFormRow}
            onSubmit={(e) => {
              e.preventDefault();
              post({ type: 'hubSaveServerUrl', serverUrl: srvInput.trim() });
              closeServerDialog();
            }}
          >
            <div className="v2-field" style={{ flex: 1 }}>
              <label htmlFor={`${titleIdServer}-url`}>
                <span className="v2-field-title">{ts('组队大厅服务端地址')}</span>
              </label>
              <input
                id={`${titleIdServer}-url`}
                type="url"
                className="v2-input"
                value={srvInput}
                placeholder="https://hub.hiynet.com"
                onChange={(e) => setSrvInput(e.target.value)}
              />
            </div>
            <button type="submit" className="v2-btn primary">
              {ts('保存并重连')}
            </button>
          </form>

          <div className={styles.hubDiagBox}>
            <div>
              <strong>{ts('本地桥接服务')}</strong>:{' '}
              {bridge?.running ? `${ts('运行中')} (Port ${bridge.port})` : ts('未启动')}
            </div>
            <div>
              <strong>HubBridgeMod</strong>:{' '}
              {bridge?.modInstalled
                ? bridge.modEnabled
                  ? ts('已安装且启用')
                  : ts('已安装但已停用')
                : ts('未安装')}
            </div>
            {bridge?.gameDirectory ? (
              <div>
                <strong>{ts('游戏目录')}</strong>: {bridge.gameDirectory}
              </div>
            ) : null}
            <div>
              <strong>{ts('活跃游戏会话')}</strong>: {bridge?.sessions?.length ?? 0}
            </div>
          </div>

          {!bridge?.modInstalled ? (
            <div className={styles.hubToolbar}>
              <button
                type="button"
                className="v2-btn line sm"
                onClick={() => {
                  post({ type: 'hubInstallBridgeMod' });
                  closeServerDialog();
                }}
              >
                {ts('前往市场安装 HubBridgeMod')}
              </button>
            </div>
          ) : null}
        </div>
        <div className="v2-modal-foot">
          <button type="button" className="v2-btn primary" onClick={closeServerDialog}>
            {ts('关闭')}
          </button>
        </div>
      </Dialog>

      {/* 8. Disband Room Confirm Dialog */}
      <Dialog open={disbandOpen} onClose={closeDisbandDialog} size="narrow" labelledBy={titleIdDisband}>
        <div className="v2-modal-head">
          <h2 id={titleIdDisband}>{ts('确认解散房间')}</h2>
          <button
            type="button"
            className="v2-icon-btn"
            aria-label={ts('关闭')}
            onClick={closeDisbandDialog}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body">
          <p className={styles.hubMuted}>
            {ts('确定要解散当前组队房间吗？所有队内成员将被移出，房间聊天记录也会停止更新。')}
          </p>
        </div>
        <div className="v2-modal-foot">
          <button type="button" className="v2-btn ghost" onClick={closeDisbandDialog}>
            {ts('取消')}
          </button>
          <button
            type="button"
            className={`v2-btn ghost ${styles.hubBtnDanger}`}
            onClick={() => {
              closeDisbandDialog();
              post({ type: 'hubDisbandRoom' });
            }}
          >
            {ts('确认解散')}
          </button>
        </div>
      </Dialog>

      {/* 9. Inspect Player Dialog ("查成分") */}
      <Dialog
        open={Boolean(inspectDialog?.open)}
        onClose={closeInspectDialog}
        size="default"
        labelledBy={titleIdInspect}
      >
        {inspectDialog ? (
          <>
            <div className="v2-modal-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <HubAvatar
                  src={inspectDialog.profile?.avatarUrl || inspectDialog.avatarUrl}
                  name={inspectDialog.profile?.displayName || inspectDialog.displayName}
                  className={`${styles.hubAvatar} ${styles.round}`}
                />
                <div style={{ minWidth: 0 }}>
                  <h2 id={titleIdInspect} style={{ margin: 0, fontSize: 16 }}>
                    {inspectDialog.profile?.displayName || inspectDialog.displayName}
                  </h2>
                  {inspectBinding ? (
                    <div className={styles.hubMuted}>
                      {regionDisplayLabel(inspectBinding.region, ts)} · UID {inspectBinding.uid} · Lv.
                      {inspectBinding.level}
                    </div>
                  ) : null}
                </div>
              </div>
              <button
                type="button"
                className="v2-icon-btn"
                aria-label={ts('关闭')}
                onClick={closeInspectDialog}
              >
                <CloseIcon />
              </button>
            </div>

            <div className="v2-modal-body" style={{ display: 'grid', gap: 12 }}>
              {inspectDialog.loading ? (
                <div className={styles.hubLobbyLoading}>
                  <progress className={`${styles.hubSpinner} ${styles.hubSpinnerMd}`} />
                  <span>{ts('正在查询玩家成分…')}</span>
                </div>
              ) : inspectDialog.error ? (
                <div className="v2-alert bad">{inspectDialog.error}</div>
              ) : inspectDialog.profile?.profileHidden || !inspectSnap ? (
                <div className={styles.hubNoticeWarn}>
                  {inspectDialog.profile?.profileHidden
                    ? ts('该玩家开启了隐私保护，隐藏了详细资料。')
                    : ts('该玩家尚未上传游戏战绩快照。')}
                </div>
              ) : (
                <>
                  <div className={styles.hubInspectKpis}>
                    <div className={styles.hubInspectKpi}>
                      <span>{ts('等级')}</span>
                      <strong>Lv.{inspectSnap.level}</strong>
                    </div>
                    <div className={styles.hubInspectKpi}>
                      <span>{ts('胜率')}</span>
                      <strong>
                        {inspectSnap.fightCount > 0
                          ? `${Math.round((inspectSnap.winCount / inspectSnap.fightCount) * 1000) / 10}%`
                          : '—'}
                      </strong>
                    </div>
                    <div className={styles.hubInspectKpi}>
                      <span>{ts('胜场 / 总场')}</span>
                      <strong>
                        {inspectSnap.winCount}/{inspectSnap.fightCount}
                      </strong>
                    </div>
                    <div className={styles.hubInspectKpi}>
                      <span>{ts('信誉分')}</span>
                      <strong>{inspectSnap.creditScore}</strong>
                    </div>
                    <div className={styles.hubInspectKpi}>
                      <span>{ts('获赞')}</span>
                      <strong>{inspectSnap.praiseNum}</strong>
                    </div>
                  </div>
                  <div className={styles.hubMuted}>
                    {ts('当前使用角色')}: <strong>{inspectSnap.useHeroName || '—'}</strong> ·{' '}
                    {ts('持有角色')}: <strong>{inspectSnap.roleCardCount}</strong> ·{' '}
                    {ts('快照时间')}: {formatHubTime(inspectSnap.capturedAt)}
                  </div>
                </>
              )}
            </div>

            <div className="v2-modal-foot">
              {inspectDialog.userId ? (
                <button
                  type="button"
                  className="v2-btn line"
                  onClick={() => {
                    const userId = inspectDialog.userId;
                    closeInspectDialog();
                    useAppStore.getState().navigate('hub');
                    useHubStore.getState().setTab('profile');
                    post({ type: 'hubViewProfile', userId });
                  }}
                >
                  {ts('打开完整名片页')}
                </button>
              ) : null}
              <button type="button" className="v2-btn primary" onClick={closeInspectDialog}>
                {ts('关闭')}
              </button>
            </div>
          </>
        ) : null}
      </Dialog>
    </>
  );
}
