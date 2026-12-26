import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { post, subscribeHostMessage } from '@/bridge/host';
import type { HostMessage } from '@/bridge/protocol';
import { useReplaysStore } from '@/features/replays/replaysStore';
import { useWorkshopStore } from '@/features/workshop/workshopStore';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import { CloseIcon, RefreshIcon, ShieldIcon } from '@/ui/icons';
import { PlayerLookupPanel } from './PlayerLookupPanel';
import styles from './AccountPage.module.css';

interface AccountEntry {
  uid: string;
  nickname?: string;
  region?: string;
  server?: string;
  capturedAt?: string;
}

interface AccountAvailability {
  consent?: boolean;
  credentialRoot?: string | null;
  installed?: boolean;
  enabled?: boolean;
  gameFound?: boolean;
  gameRunning?: boolean;
  accounts?: Array<string | AccountEntry>;
}

function normalizeAccountEntries(raw?: Array<string | AccountEntry> | null): AccountEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => (typeof item === 'string' ? { uid: item } : item))
    .filter((item): item is AccountEntry => Boolean(item && item.uid));
}

interface AccountCharacter {
  id?: string | number;
  name?: string;
  image?: string;
  level?: number;
  breakthrough?: boolean;
  fightCount?: number | null;
  winCount?: number | null;
  doneCount?: number | null;
}

function characterMatchCount(c: AccountCharacter): number | null {
  const hasFight = c.fightCount != null;
  const hasDone = c.doneCount != null;
  if (!hasFight && !hasDone) return null;
  return Math.max(c.fightCount ?? 0, c.doneCount ?? 0);
}

interface AccountWinMap {
  name?: string;
  image?: string;
  wins?: number;
}

interface AccountAchievement {
  name?: string;
}

interface AccountPlayer {
  uid: string;
  name: string;
  level: number;
  exp?: number;
  expNeed?: number;
  winCount?: number;
  praiseNum?: number;
  creditScore?: number;
  createdAt?: string;
  lastLoginAt?: string;
  capturedAt?: string;
  privacy?: { stats?: boolean; matches?: boolean };
  characters?: AccountCharacter[];
  winMaps?: AccountWinMap[];
  achievements?: AccountAchievement[];
}

interface AccountStatsPayload {
  uid: string;
  capturedAt?: string;
  praiseNum?: number;
  achievements?: AccountAchievement[];
  statistics?: {
    fightCount?: number;
    winCount?: number;
    roleCardCount?: number;
    skinCount?: number;
    adornCount?: number;
    useHeroName?: string;
  };
}

interface AccountFriend {
  uid: string;
  name: string;
  note?: string;
  level?: number;
  status?: string;
  offlineAt?: string;
  image?: string;
}

interface AccountMatchDetailPlayer {
  playerId?: string | number;
  name?: string;
  image?: string;
  playerLevel?: number;
  character?: string;
  heroId?: string | number;
  level?: number;
  gold?: number;
  rank?: number;
  gaveUp?: boolean;
  isSelf?: boolean;
}

interface AccountMatch {
  index: number;
  replayId?: string;
  canDownload?: boolean;
  mapType?: number;
  mapName?: string;
  mapImage?: string;
  mapLoading?: boolean;
  character?: string;
  rank?: number;
  playedAt?: string;
  version?: string;
}

interface DeleteConfirmPayload {
  token: string;
  uid: string;
  path?: string;
}

type AccountTabId = 'accountCharacters' | 'accountFriends' | 'accountRecent' | 'accountLookup';

const ACTIVE_STATUSES = new Set(['connected', 'refreshing', 'connecting']);
const KNOWN_REASONS = new Set([
  'no_credential',
  'bad_credential',
  'invalid_credential',
  'connect_failed',
  'login_rejected',
  'login_incomplete',
  'query_failed',
  'credential_expired',
]);
const FRIEND_STATUSES = new Set(['offline', 'online', 'busy', 'room', 'playing', 'unknown']);
const SAFE_IMAGE_RE = /^https:\/\/(assets|materials\d+)\.aspatoys\.hiynet\.localhost\//;

function isSafeImageUrl(url?: string | null): url is string {
  return Boolean(url && SAFE_IMAGE_RE.test(url));
}

function fmtMinute(value?: string | null): string {
  if (!value) return '—';
  const ts = Date.parse(value);
  if (Number.isNaN(ts)) return String(value);
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function matchDetailKey(m: Pick<AccountMatch, 'replayId' | 'index'>): string {
  return m.replayId || `i${m.index}`;
}

export function AccountPage() {
  const { t } = useI18n();
  const navigate = useAppStore((s) => s.navigate);
  const showToast = useAppStore((s) => s.showToast);
  const openDownloadDialog = useReplaysStore((s) => s.openDownloadDialog);

  const [consentChecked, setConsentChecked] = useState(false);
  const [availability, setAvailability] = useState<AccountAvailability>({});
  const [selectedUid, setSelectedUid] = useState('');
  const [status, setStatus] = useState('disconnected');
  const [stale, setStale] = useState(true);
  const [diagnostic, setDiagnostic] = useState('');
  const [player, setPlayer] = useState<AccountPlayer | null>(null);
  const [stats, setStats] = useState<AccountStatsPayload | null>(null);
  const [friends, setFriends] = useState<AccountFriend[] | null>(null);
  const [friendsCapturedAt, setFriendsCapturedAt] = useState<string | null>(null);
  const [matches, setMatches] = useState<AccountMatch[] | null>(null);
  const [matchesCapturedAt, setMatchesCapturedAt] = useState<string | null>(null);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [matchesFailed, setMatchesFailed] = useState(false);
  const [matchesAttempt, setMatchesAttempt] = useState(0);
  const [details, setDetails] = useState<Record<string, { failed?: boolean; players?: AccountMatchDetailPlayer[] }>>({});
  const [detailLoading, setDetailLoading] = useState<Record<string, boolean>>({});
  const [activeTab, setActiveTab] = useState<AccountTabId>('accountCharacters');
  const [lookupUidTarget, setLookupUidTarget] = useState('');
  const [lookupTriggerSeq, setLookupTriggerSeq] = useState(0);

  const jumpToPlayerLookup = useCallback((uid: string) => {
    setLookupUidTarget(uid);
    setLookupTriggerSeq((n) => n + 1);
    setActiveTab('accountLookup');
  }, []);

  // Filter states
  const [characterSearch, setCharacterSearch] = useState('');
  const [playedOnly, setPlayedOnly] = useState(false);
  const [friendSearch, setFriendSearch] = useState('');
  const [onlineOnly, setOnlineOnly] = useState(false);

  // Modals
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [tutorialChecking, setTutorialChecking] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirmPayload | null>(null);

  // Tick timer to re-evaluate the 3s refresh cooldown cleanly
  const [nowMs, setNowMs] = useState(() => Date.now());
  const requestIdRef = useRef(0);
  const selectedUidRef = useRef('');
  selectedUidRef.current = selectedUid;

  const isActive = ACTIVE_STATUSES.has(status);
  const isConnected = status === 'connected';
  const consentGranted = availability.consent === true;
  const accounts = useMemo(
    () => normalizeAccountEntries(availability.accounts),
    [availability.accounts],
  );

  const nextRequestId = () => {
    requestIdRef.current += 1;
    return requestIdRef.current;
  };

  const clearAccountData = useCallback(() => {
    setPlayer(null);
    setStats(null);
    setFriends(null);
    setFriendsCapturedAt(null);
    setMatches(null);
    setMatchesCapturedAt(null);
    setMatchesLoading(false);
    setMatchesFailed(false);
    setMatchesAttempt(0);
    setDetails({});
    setDetailLoading({});
    setStale(true);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const reqId = nextRequestId();
    post({ type: 'myAccountEnter', requestId: reqId });

    const unsub = subscribeHostMessage((msg: HostMessage) => {
      if (!msg.type.startsWith('myAccount') || msg.type.startsWith('myAccountLookup')) return;
      const payload = (msg as { payload?: Record<string, unknown> }).payload ?? {};
      const payloadReqId = payload.requestId as number | undefined;
      const isCurrent = payloadReqId == null || payloadReqId === requestIdRef.current;

      if (msg.type === 'myAccountAvailability') {
        const nextAvail = payload as unknown as AccountAvailability;
        setConsentChecked(true);
        setTutorialChecking(false);
        setAvailability(nextAvail);
        const granted = nextAvail.consent === true;
        if (granted) setPrivacyOpen(false);
        const list = normalizeAccountEntries(nextAvail.accounts);
        const hasSelected = list.some((a) => a.uid === selectedUidRef.current);
        if (!hasSelected) {
          const fallbackUid = list[0]?.uid ?? '';
          if (selectedUidRef.current && selectedUidRef.current !== fallbackUid) {
            clearAccountData();
            setStatus('disconnected');
            setDiagnostic('');
          }
          setSelectedUid(fallbackUid);
        }
        if (nextAvail.gameRunning && !ACTIVE_STATUSES.has(status)) {
          setStatus('game_running');
        }
        return;
      }

      if (!isCurrent) return;

      switch (msg.type) {
        case 'myAccountDeleteConfirm':
          setDeleteConfirm(payload as unknown as DeleteConfirmPayload);
          break;
        case 'myAccountDeleteResult': {
          const ok = payload.success === true;
          const uid = String(payload.uid ?? '');
          showToast(t(ok ? 'account.deleteSuccess' : 'account.deleteFailed'));
          if (ok && uid === selectedUidRef.current) {
            nextRequestId();
            clearAccountData();
            setSelectedUid('');
            setStatus('disconnected');
            setDiagnostic('');
          }
          break;
        }
        case 'myAccountState': {
          const nextStatus = String(payload.status ?? 'disconnected');
          setStatus(nextStatus);
          if (typeof payload.stale === 'boolean') setStale(payload.stale);
          if (!ACTIVE_STATUSES.has(nextStatus)) {
            setMatchesLoading(false);
          }
          if (nextStatus === 'game_changed') {
            clearAccountData();
            setSelectedUid('');
            post({ type: 'myAccountDiscover', requestId: nextRequestId() });
          }
          const reason = typeof payload.reason === 'string' ? payload.reason : '';
          if (KNOWN_REASONS.has(reason)) {
            const cmd = Number.isInteger(payload.command) ? ` · RPC ${payload.command}` : '';
            const err = Number.isInteger(payload.serverError) ? ` · #${payload.serverError}` : '';
            setDiagnostic(` [${reason}${cmd}${err}]`);
          } else {
            setDiagnostic('');
          }
          if (nextStatus === 'unavailable') {
            setTutorialChecking(false);
          }
          break;
        }
        case 'myAccountPlayer': {
          const p = payload as unknown as AccountPlayer;
          if (p.uid !== selectedUidRef.current) return;
          setPlayer(p);
          break;
        }
        case 'myAccountStats': {
          const s = payload as unknown as AccountStatsPayload;
          if (s.uid !== selectedUidRef.current) return;
          setStats(s);
          break;
        }
        case 'myAccountFriends': {
          const uid = String(payload.uid ?? '');
          if (uid !== selectedUidRef.current) return;
          setFriends((payload.friends as AccountFriend[]) ?? []);
          setFriendsCapturedAt((payload.capturedAt as string) ?? null);
          setStale(false);
          break;
        }
        case 'myAccountRecent': {
          const uid = String(payload.uid ?? '');
          if (uid !== selectedUidRef.current) return;
          setMatches((payload.matches as AccountMatch[]) ?? []);
          setMatchesCapturedAt((payload.capturedAt as string) ?? null);
          setMatchesFailed(false);
          break;
        }
        case 'myAccountRecentMap': {
          const uid = String(payload.uid ?? '');
          if (uid !== selectedUidRef.current) return;
          const rid = String(payload.replayId ?? '');
          setMatches((prev) =>
            prev
              ? prev.map((m) =>
                  m.replayId === rid
                    ? {
                        ...m,
                        mapName: payload.mapName as string | undefined,
                        mapImage: payload.mapImage as string | undefined,
                        mapLoading: false,
                      }
                    : m,
                )
              : prev,
          );
          break;
        }
        case 'myAccountMatchDetail': {
          const uid = String(payload.uid ?? '');
          if (uid !== selectedUidRef.current) return;
          const key = payload.replayId
            ? String(payload.replayId)
            : `i${String(payload.index ?? 0)}`;
          setDetailLoading((prev) => {
            const next = { ...prev };
            delete next[key];
            return next;
          });
          setDetails((prev) => ({
            ...prev,
            [key]: payload.failed
              ? { failed: true }
              : { players: (payload.players as AccountMatchDetailPlayer[]) ?? [] },
          }));
          break;
        }
        case 'myAccountRecentState': {
          const loading = payload.loading === true;
          setMatchesLoading(loading);
          if (loading) {
            setMatchesAttempt(Date.now());
            setMatchesFailed(false);
          }
          if (payload.failed) {
            setMatchesFailed(true);
          }
          break;
        }
        case 'myAccountMarket': {
          const id = payload.id as string | undefined;
          if (id) {
            useWorkshopStore.getState().openDetailState(id, 'mod');
            navigate('workshopDetail');
            post({ type: 'workshopDetail', id });
          } else {
            showToast(t('account.marketPending'));
            navigate('workshop');
          }
          break;
        }
      }
    });

    return () => {
      unsub();
      setDeleteConfirm(null);
      post({ type: 'myAccountLeave', requestId: nextRequestId() });
    };
  }, [clearAccountData, navigate, showToast, t]);

  const credentialLocation = useMemo(() => {
    const root = availability.credentialRoot;
    return root ? `${root}\\${selectedUid || '<UID>'}\\account.json` : t('account.credentialPath');
  }, [availability.credentialRoot, selectedUid, t]);

  const friendRefreshCooldown =
    !isConnected || (friendsCapturedAt ? nowMs - Date.parse(friendsCapturedAt) < 3000 : false);
  const recentRefreshCooldown =
    !isConnected || matchesLoading || nowMs - matchesAttempt < 3000;

  const openTutorial = (refresh = true) => {
    setPrivacyOpen(false);
    setTutorialOpen(true);
    if (refresh) {
      setTutorialChecking(true);
      post({ type: 'myAccountDiscover', requestId: nextRequestId() });
    }
  };

  const handleTutorialAction = () => {
    setTutorialOpen(false);
    if (!consentGranted) {
      setPrivacyOpen(true);
      return;
    }
    if (!availability.gameFound) {
      navigate('settings');
      return;
    }
    if (!availability.installed) {
      post({ type: 'myAccountInstallMod', requestId: nextRequestId() });
      return;
    }
    navigate('mods');
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    const order: AccountTabId[] = ['accountCharacters', 'accountFriends', 'accountRecent', 'accountLookup'];
    let next = idx;
    if (e.key === 'ArrowRight') next = (idx + 1) % order.length;
    else if (e.key === 'ArrowLeft') next = (idx + order.length - 1) % order.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = order.length - 1;
    else return;
    e.preventDefault();
    const targetTab = order[next];
    if (targetTab) setActiveTab(targetTab);
  };

  const statusText = `${t(`account.status.${status}`)}${diagnostic}${status === 'disconnected' && stale && player ? ` · ${t('account.stale')}` : ''}`;

  const noticeText = useMemo(() => {
    if (!consentGranted) return t('account.tutorialConsent');
    if (availability.gameRunning) return t('account.status.game_running');
    if (!availability.installed) return t('account.noMod');
    if (!availability.enabled) return t('account.disabledMod');
    if (accounts.length === 0) return t('account.noCredentials');
    return '';
  }, [accounts.length, availability.enabled, availability.gameRunning, availability.installed, consentGranted, t]);

  const filteredCharacters = useMemo(() => {
    const q = characterSearch.trim().toLowerCase();
    return (player?.characters ?? []).filter(
      (c) =>
        (!playedOnly || (characterMatchCount(c) ?? 0) > 0) &&
        `${c.name ?? ''} ${c.id ?? ''}`.toLowerCase().includes(q),
    );
  }, [characterSearch, playedOnly, player?.characters]);

  const filteredFriends = useMemo(() => {
    const q = friendSearch.trim().toLowerCase();
    return (friends ?? []).filter(
      (f) =>
        (!onlineOnly || f.status !== 'offline') &&
        `${f.name ?? ''} ${f.note ?? ''} ${f.uid ?? ''}`.toLowerCase().includes(q),
    );
  }, [friendSearch, friends, onlineOnly]);

  const tutorialKnown = consentChecked && consentGranted && availability.gameFound && !tutorialChecking;
  const tutorialInstallStatus = tutorialKnown
    ? t(availability.installed ? 'account.installed' : 'account.notInstalled')
    : t(tutorialChecking ? 'account.checking' : 'account.unknown');
  const tutorialEnableStatus = tutorialKnown
    ? t(!availability.installed ? 'account.notApplicable' : availability.enabled ? 'account.enabled' : 'account.notEnabled')
    : t(tutorialChecking ? 'account.checking' : 'account.unknown');
  const tutorialActionLabel = !consentGranted
    ? t('account.privacy')
    : !availability.gameFound
      ? t('nav.settings')
      : !availability.installed
        ? t('account.install')
        : t('account.enable');

  const expNeed = Number(player?.expNeed) || 0;
  const expVal = Number(player?.exp) || 0;
  const expPercent = expNeed > 0 ? Math.max(0, Math.min(100, (expVal / expNeed) * 100)) : 0;
  const s = stats?.statistics ?? null;
  const topChar = [...(player?.characters ?? [])].sort(
    (a, b) => (characterMatchCount(b) ?? 0) - (characterMatchCount(a) ?? 0),
  )[0];
  const totalFights = s?.fightCount ?? null;
  const totalWins = s?.winCount ?? player?.winCount ?? null;
  const winRate = totalFights && totalFights > 0 && totalWins != null ? `${((totalWins * 100) / totalFights).toFixed(1)}%` : '—';
  const winMaps = player?.winMaps ?? [];
  const achievements = (stats?.achievements ?? player?.achievements ?? []).filter((a) => a && a.name);

  return (
    <div className={`v2-page-wrap ${styles.accountPage}`}>
      <div className={styles.accountHeading}>
        <div>
          <h2>{t('nav.account')}</h2>
          <p>{t('account.subtitle')}</p>
        </div>
        <div className={styles.accountHeadingActions}>
          <button type="button" className="v2-btn" onClick={() => openTutorial(true)}>
            {t('account.tutorial')}
          </button>
          <button type="button" className="v2-btn" onClick={() => setPrivacyOpen(true)}>
            {t('account.privacy')}
          </button>
        </div>
      </div>

      {/* Consent Gate */}
      {!consentGranted ? (
        <section className={`${styles.accountPanel} workshop-consent account-consent`}>
          <div className={styles.accountSafety}>
            <ShieldIcon style={{ width: 42, height: 42 }} />
            <h3>{t('account.warning')}</h3>
          </div>
          <p className="workshop-consent-lead">{t('account.safety')}</p>
          <ul className="workshop-consent-points">
            <li>{t('account.direct')}</li>
            <li>{t('account.conflict')}</li>
          </ul>
          <p className="workshop-consent-url">{t('account.savedLocation')}</p>
          <p className={`workshop-consent-url ${styles.accountConsentPath}`}>{credentialLocation}</p>
          <p className="workshop-consent-url-note">{t('account.exportLocationNote')}</p>
          <div className={`workshop-consent-actions ${styles.accountActions}`}>
            <button
              type="button"
              className="v2-btn ghost"
              onClick={() => navigate('home')}
            >
              {t('account.decline')}
            </button>
            <button
              type="button"
              className="v2-btn primary"
              onClick={() => post({ type: 'myAccountAccept', requestId: nextRequestId() })}
            >
              {t('account.accept')}
            </button>
          </div>
        </section>
      ) : (
        /* Connection / Controls Panel */
        <section className={styles.accountPanel}>
          <div className={styles.accountToolbar}>
            <select
              className="v2-select"
              aria-label={t('account.select')}
              value={selectedUid}
              onChange={(e) => {
                const nextUid = e.target.value;
                nextRequestId();
                clearAccountData();
                setStatus('disconnected');
                setDiagnostic('');
                setSelectedUid(nextUid);
              }}
            >
              {accounts.length === 0 ? (
                <option value="">{t('account.select')}</option>
              ) : (
                accounts.map((a) => {
                  const meta = [
                    a.region === 'abroad' ? `[${t('account.regionAbroad')}]` : '',
                    a.server ? `(${a.server})` : '',
                    a.nickname ? `· ${a.nickname}` : '',
                    a.capturedAt ? `(${fmtMinute(a.capturedAt)})` : '',
                  ]
                    .filter(Boolean)
                    .join(' ');
                  return (
                    <option key={a.uid} value={a.uid}>
                      {meta ? `${a.uid} ${meta}` : a.uid}
                    </option>
                  );
                })
              )}
            </select>

            <button
              type="button"
              className="v2-btn primary"
              disabled={!selectedUid || availability.gameRunning || status === 'connecting'}
              onClick={() => {
                if (!selectedUid) return;
                clearAccountData();
                setDiagnostic('');
                post({ type: 'myAccountConnect', uid: selectedUid, requestId: nextRequestId() });
              }}
            >
              {t('account.connect')}
            </button>

            <button
              type="button"
              className="v2-btn"
              disabled={!isActive}
              onClick={() => post({ type: 'myAccountDisconnect', requestId: nextRequestId() })}
            >
              {t('account.disconnect')}
            </button>

            <button
              type="button"
              className="v2-btn"
              onClick={() => post({ type: 'myAccountDiscover', requestId: nextRequestId() })}
            >
              {t('account.scan')}
            </button>

            <button
              type="button"
              className={`v2-btn ${styles.accountDanger}`}
              disabled={!selectedUid}
              onClick={() =>
                selectedUid &&
                post({ type: 'myAccountDeleteRequest', uid: selectedUid, requestId: nextRequestId() })
              }
            >
              {t('account.delete')}
            </button>
          </div>

          {noticeText ? (
            <div className={styles.accountNotice} style={{ marginTop: 12 }}>
              <p className={styles.accountMuted}>{noticeText}</p>
              {!availability.installed && !availability.gameRunning ? (
                <div className={styles.accountActions}>
                  <button
                    type="button"
                    className="v2-btn primary"
                    onClick={() => post({ type: 'myAccountInstallMod', requestId: nextRequestId() })}
                  >
                    {t('account.install')}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          <p className={styles.accountPath}>{credentialLocation}</p>
          <p className={styles.accountStatus}>{statusText}</p>
        </section>
      )}

      {/* Overview Panel */}
      {player ? (
        <section className={`${styles.accountPanel} ${styles.accountOverview}`}>
          <div className={styles.accountProfileMain}>
            <div className={styles.accountProfileTitle}>
              <strong>{player.name}</strong>
              <span className={styles.accountUid}>UID {player.uid}</span>
            </div>
            <div className={styles.accountProfileLevel}>
              <span>
                {t('account.level')} {player.level}
              </span>
              {expNeed > 0 ? (
                <>
                  <div className={styles.accountExp} role="img" aria-label={`${expVal} / ${expNeed}`}>
                    <i style={{ width: `${expPercent.toFixed(1)}%` }} />
                  </div>
                  <small>
                    {expVal} / {expNeed}
                  </small>
                </>
              ) : (
                <small>{expVal} EXP</small>
              )}
            </div>
          </div>
          <div className={styles.accountProfileMeta}>
            <span className={styles.accountBadge}>
              {t('account.privacyStats')} · {t(player.privacy?.stats ? 'account.privacyYes' : 'account.privacyNo')}
            </span>
            <span className={styles.accountBadge}>
              {t('account.privacyMatches')} · {t(player.privacy?.matches ? 'account.privacyYes' : 'account.privacyNo')}
            </span>
          </div>
        </section>
      ) : null}

      {/* Stats Panel */}
      {player ? (
        <section className={styles.accountPanel}>
          <div className={styles.accountPanelHeading}>
            <h3>{t('account.statsTitle')}</h3>
            <div className={styles.accountPanelActions}>
              <span className={styles.accountMuted}>
                {stats?.capturedAt ? `${t('account.updated')} · ${fmtMinute(stats.capturedAt)}` : ''}
              </span>
              <button
                type="button"
                className="v2-btn"
                disabled={recentRefreshCooldown}
                onClick={() => {
                  setMatchesAttempt(Date.now());
                  setMatchesLoading(true);
                  setMatchesFailed(false);
                  post({ type: 'myAccountRecentRefresh', requestId: nextRequestId() });
                }}
              >
                <RefreshIcon style={{ width: 15, height: 15 }} />
                {t('account.refresh')}
              </button>
            </div>
          </div>

          <div className={styles.accountStatGrid}>
            <article className={styles.accountStat}>
              <span>{t('account.totalFights')}</span>
              <strong>{totalFights ?? '—'}</strong>
            </article>
            <article className={styles.accountStat}>
              <span>{t('account.wins')}</span>
              <strong>{totalWins ?? '—'}</strong>
            </article>
            <article className={styles.accountStat}>
              <span>{t('account.winRate')}</span>
              <strong>{winRate}</strong>
            </article>
            <article className={styles.accountStat}>
              <span>{t('account.praise')}</span>
              <strong>{stats?.praiseNum ?? player.praiseNum ?? '—'}</strong>
            </article>
            <article className={styles.accountStat}>
              <span>{t('account.roleCards')}</span>
              <strong>{s?.roleCardCount ?? player.characters?.length ?? 0}</strong>
            </article>
            <article className={styles.accountStat}>
              <span>{t('account.skins')}</span>
              <strong>{s?.skinCount ?? '—'}</strong>
            </article>
            <article className={styles.accountStat}>
              <span>{t('account.adorns')}</span>
              <strong>{s?.adornCount ?? '—'}</strong>
            </article>
            <article className={styles.accountStat}>
              <span>{t('account.clearedMaps')}</span>
              <strong>{winMaps.length}</strong>
            </article>
            <article className={styles.accountStat}>
              <span>{t('account.mostUsed')}</span>
              <strong>{s?.useHeroName || topChar?.name || '—'}</strong>
            </article>
            <article className={styles.accountStat}>
              <span>{t('account.credit')}</span>
              <strong>{player.creditScore ?? '—'}</strong>
            </article>
            <article className={styles.accountStat}>
              <span>{t('account.createdAt')}</span>
              <strong>{fmtMinute(player.createdAt)}</strong>
            </article>
            <article className={styles.accountStat}>
              <span>{t('account.lastLogin')}</span>
              <strong>{fmtMinute(player.lastLoginAt)}</strong>
            </article>
          </div>

          <div className={styles.accountAchievements}>
            <span className={styles.accountSectionLabel}>{t('account.achievements')}</span>
            {achievements.length ? (
              <div className={styles.accountChips}>
                {achievements.map((a, idx) => (
                  <span key={`${a.name}-${idx}`} className={styles.accountChip}>
                    {a.name}
                  </span>
                ))}
              </div>
            ) : (
              <span className={styles.accountMuted}>{t('account.noAchievements')}</span>
            )}
          </div>

          <div className={styles.accountWinmaps}>
            <span className={styles.accountSectionLabel}>
              {t('account.clearedMaps')} · {winMaps.length}
            </span>
            {winMaps.length ? (
              <div className={styles.accountChips}>
                {winMaps.map((m, idx) => (
                  <span key={`${m.name ?? idx}-${idx}`} className={styles.accountChip}>
                    {isSafeImageUrl(m.image) ? (
                      <img className={styles.accountMapThumb} src={m.image} alt="" loading="lazy" />
                    ) : null}
                    {m.name || t('account.unknownMap')}
                    <b>{m.wins ?? 0}</b>
                    <small>{t('account.wins')}</small>
                  </span>
                ))}
              </div>
            ) : (
              <span className={styles.accountMuted}>{t('account.noStats')}</span>
            )}
          </div>
        </section>
      ) : null}

      {/* Tabs */}
      {consentGranted ? (
        <section className={styles.accountPanel}>
          <div className={styles.accountTabs} role="tablist" aria-label={t('nav.account')}>
            {(
              [
                ['accountCharacters', t('account.characters')],
                ['accountFriends', t('account.friends')],
                ['accountRecent', t('account.recent')],
                ['accountLookup', t('account.lookup')],
              ] as const
            ).map(([tabId, label], idx) => (
              <button
                key={tabId}
                type="button"
                role="tab"
                id={`${tabId}Tab`}
                aria-selected={activeTab === tabId}
                tabIndex={activeTab === tabId ? 0 : -1}
                onClick={() => setActiveTab(tabId)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Characters TabPanel */}
          <div role="tabpanel" aria-labelledby="accountCharactersTab" hidden={activeTab !== 'accountCharacters'}>
            <div className={styles.accountToolbar}>
              <input
                type="search"
                value={characterSearch}
                onChange={(e) => setCharacterSearch(e.target.value)}
                placeholder={t('account.search')}
                aria-label={t('account.search')}
              />
              <label>
                <input
                  type="checkbox"
                  checked={playedOnly}
                  onChange={(e) => setPlayedOnly(e.target.checked)}
                />
                {t('account.playedOnly')}
              </label>
            </div>
            <div className={styles.accountCharacterGrid}>
              {filteredCharacters.length ? (
                filteredCharacters.map((c, idx) => {
                  const matchCount = characterMatchCount(c);
                  const winBase = c.doneCount != null && c.doneCount > 0 ? c.doneCount : (c.fightCount ?? 0);
                  const winCount = c.winCount != null ? Math.max(0, Math.min(c.winCount, winBase)) : null;
                  const charWinRate =
                    winCount != null && winBase > 0 ? `${((winCount * 100) / winBase).toFixed(1)}%` : null;
                  const winTooltip =
                    charWinRate != null
                      ? `${t('account.winRate')} ${charWinRate} (${winCount}/${winBase})`
                      : undefined;
                  return (
                    <article key={`${c.id ?? c.name ?? idx}`} className={styles.accountCharacter}>
                      {isSafeImageUrl(c.image) ? (
                        <img src={c.image} alt="" loading="lazy" />
                      ) : (
                        <div className={styles.accountAvatar} aria-hidden="true" />
                      )}
                      <div className={styles.accountCharacterBody}>
                        <strong>{c.name || String(c.id ?? '')}</strong>
                        <div className={styles.accountCharacterMetrics}>
                          <span className={styles.accountCharacterCount} title={t('account.count')}>
                            <b>{matchCount == null ? '—' : matchCount}</b>
                            {t('account.countShort')}
                          </span>
                          {charWinRate != null ? (
                            <span className={styles.accountCharacterWinrate} title={winTooltip}>
                              <em>{charWinRate}</em>
                              {t('account.winRateShort')}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  );
                })
              ) : (
                <p className={styles.accountEmpty}>
                  {t(player ? 'account.empty' : 'account.noSelection')}
                </p>
              )}
            </div>
          </div>

          {/* Friends TabPanel */}
          <div role="tabpanel" aria-labelledby="accountFriendsTab" hidden={activeTab !== 'accountFriends'}>
            <div className={styles.accountToolbar}>
              <input
                type="search"
                value={friendSearch}
                onChange={(e) => setFriendSearch(e.target.value)}
                placeholder={t('account.search')}
                aria-label={t('account.search')}
              />
              <label>
                <input
                  type="checkbox"
                  checked={onlineOnly}
                  onChange={(e) => setOnlineOnly(e.target.checked)}
                />
                {t('account.onlineOnly')}
              </label>
              <button
                type="button"
                className="v2-btn"
                disabled={friendRefreshCooldown}
                onClick={() => post({ type: 'myAccountRefresh', requestId: nextRequestId() })}
              >
                <RefreshIcon style={{ width: 15, height: 15 }} />
                {t('account.refresh')}
              </button>
              <span className={`${styles.accountMuted}${stale ? ` ${styles.accountStale}` : ''}`}>
                {stale ? `${t('account.stale')} ` : ''}
                {friendsCapturedAt ? `${t('account.updated')} · ${fmtMinute(friendsCapturedAt)}` : ''}
              </span>
            </div>
            <div className={styles.accountFriends}>
              {filteredFriends.length ? (
                filteredFriends.map((f) => {
                  const fStatus = f.status && FRIEND_STATUSES.has(f.status) ? f.status : 'unknown';
                  return (
                    <article key={f.uid} className={styles.accountFriend}>
                      {isSafeImageUrl(f.image) ? (
                        <img className={styles.accountAvatar} src={f.image} alt="" loading="lazy" />
                      ) : (
                        <div className={styles.accountAvatar} aria-hidden="true" />
                      )}
                      <div className={styles.accountFriendMain}>
                        <strong>{f.name}</strong>
                        {f.note ? <small>{f.note}</small> : null}
                        <small>
                          UID {f.uid} · {t('account.level')} {f.level ?? 0}
                        </small>
                        {fStatus === 'offline' && f.offlineAt ? (
                          <small>
                            {t('account.lastOffline')} · {fmtMinute(f.offlineAt)}
                          </small>
                        ) : null}
                      </div>
                      <div className={styles.accountFriendActions}>
                        <span className={`${styles.accountBadge} ${fStatus}`}>{t(`account.friend.${fStatus}`)}</span>
                        <button
                          type="button"
                          className={`v2-btn ${styles.lookupInlineBtn}`}
                          onClick={() => jumpToPlayerLookup(f.uid)}
                        >
                          {t('account.lookup')}
                        </button>
                      </div>
                    </article>
                  );
                })
              ) : (
                <p className={styles.accountEmpty}>
                  {t(friends ? 'account.empty' : 'account.noSelection')}
                </p>
              )}
            </div>
          </div>

          {/* Recent Matches TabPanel */}
          <div role="tabpanel" aria-labelledby="accountRecentTab" hidden={activeTab !== 'accountRecent'}>
            <div className={styles.accountToolbar}>
              <button
                type="button"
                className="v2-btn"
                disabled={recentRefreshCooldown}
                onClick={() => {
                  setMatchesAttempt(Date.now());
                  setMatchesLoading(true);
                  setMatchesFailed(false);
                  post({ type: 'myAccountRecentRefresh', requestId: nextRequestId() });
                }}
              >
                <RefreshIcon style={{ width: 15, height: 15 }} />
                {t('account.refresh')}
              </button>
              <span className={`${styles.accountMuted}${!isActive || matchesFailed ? ` ${styles.accountStale}` : ''}`}>
                {[
                  matchesLoading ? t('account.loading') : matchesFailed ? t('account.recentFailed') : '',
                  !isActive && matchesCapturedAt ? t('account.stale') : '',
                  matchesCapturedAt ? `${t('account.updated')} · ${fmtMinute(matchesCapturedAt)}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>

            <div className={styles.accountRecent}>
              {matches?.length ? (
                matches.map((m) => {
                  const dKey = matchDetailKey(m);
                  const detail = details[dKey];
                  const isDetailLoading = Boolean(detailLoading[dKey]);
                  const detailOpen = Boolean(detail && !detail.failed);
                  const downloadable = m.canDownload === true && /^\d{1,32}$/.test(m.replayId ?? '');
                  const mode =
                    Number.isInteger(m.mapType) && (m.mapType ?? 0) >= 1 && (m.mapType ?? 0) <= 12
                      ? t(`account.mode.${m.mapType}`)
                      : `${t('account.mode')} ${m.mapType ?? '—'}`;

                  return (
                    <article key={dKey} className={styles.accountMatch}>
                      <div className={styles.accountMatchMain}>
                        <strong>
                          {isSafeImageUrl(m.mapImage) ? (
                            <img className={styles.accountMatchMap} src={m.mapImage} alt="" loading="lazy" />
                          ) : null}
                          <span>
                            {m.mapName || t(m.mapLoading ? 'account.mapLoading' : 'account.unknownMap')}
                          </span>
                        </strong>
                        <span>
                          {m.character} · {t('account.rank')} {(m.rank ?? 0) > 0 ? m.rank : '—'}
                        </span>
                        <small>
                          {mode} · {fmtMinute(m.playedAt)}
                          {m.version ? ` · ${m.version}` : ''}
                        </small>
                        <small className={styles.accountReplayId}>
                          {t('account.replayId')} {m.replayId || '—'}
                        </small>
                      </div>

                      <div className={styles.accountMatchActions}>
                        {downloadable ? (
                          <button
                            type="button"
                            className="v2-btn"
                            onClick={() =>
                              m.replayId &&
                              openDownloadDialog({
                                replayId: m.replayId,
                                cdn: 'CnProd',
                                autoStart: true,
                              })
                            }
                          >
                            {t('account.download')}
                          </button>
                        ) : (
                          <span className={styles.accountMuted}>{t('account.noReplay')}</span>
                        )}
                        <button
                          type="button"
                          className="v2-btn"
                          onClick={() => {
                            if (detailOpen) {
                              setDetails((prev) => {
                                const next = { ...prev };
                                delete next[dKey];
                                return next;
                              });
                              return;
                            }
                            if (isDetailLoading) return;
                            setDetailLoading((prev) => ({ ...prev, [dKey]: true }));
                            post({
                              type: 'myAccountMatchDetail',
                              requestId: requestIdRef.current,
                              index: m.index,
                              replayId: m.replayId ?? '',
                            });
                          }}
                        >
                          {t(detailOpen ? 'account.matchDetailHide' : 'account.matchDetail')}
                        </button>
                      </div>

                      {isDetailLoading ? (
                        <div className={styles.accountMatchDetail}>
                          <p className={styles.accountMuted}>{t('account.matchDetailLoading')}</p>
                        </div>
                      ) : detail ? (
                        detail.failed ? (
                          <div className={styles.accountMatchDetail}>
                            <p className={styles.accountMuted}>{t('account.matchDetailFailed')}</p>
                          </div>
                        ) : !(detail.players ?? []).length ? (
                          <div className={styles.accountMatchDetail}>
                            <p className={styles.accountMuted}>{t('account.noStats')}</p>
                          </div>
                        ) : (
                          <div className={styles.accountMatchDetail}>
                            <table className={styles.accountDetailTable}>
                              <thead>
                                <tr>
                                  <th scope="col">{t('account.rankInMatch')}</th>
                                  <th scope="col">{t('account.matchPlayers')}</th>
                                  <th scope="col">{t('account.character')}</th>
                                  <th scope="col">{t('account.matchLevel')}</th>
                                  <th scope="col">{t('account.gold')}</th>
                                  <th scope="col">{t('account.result')}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {(detail.players ?? []).map((p, idx) => (
                                  <tr key={`${p.playerId ?? idx}-${idx}`} className={p.isSelf ? styles.self : ''}>
                                    <td>{(p.rank ?? 0) > 0 ? p.rank : '—'}</td>
                                    <td>
                                      <div className={styles.accountDetailPlayer}>
                                        {isSafeImageUrl(p.image) ? (
                                          <img className={styles.accountDetailAvatar} src={p.image} alt="" loading="lazy" />
                                        ) : (
                                          <span className={`${styles.accountDetailAvatar} ${styles.placeholder}`} aria-hidden="true" />
                                        )}
                                        <div>
                                          <strong>{p.name || p.playerId}</strong>
                                          {p.isSelf ? <em className={styles.accountTag}>{t('account.self')}</em> : null}
                                          <small>
                                            {t('account.level')} {p.playerLevel ?? '—'}
                                          </small>
                                        </div>
                                      </div>
                                    </td>
                                    <td>{p.character || p.heroId}</td>
                                    <td>{p.level ?? '—'}</td>
                                    <td>{p.gold ?? '—'}</td>
                                    <td>{p.gaveUp ? t('account.gaveUp') : '—'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )
                      ) : null}
                    </article>
                  );
                })
              ) : (
                <p className={styles.accountEmpty}>
                  {t(matchesLoading ? 'account.loading' : matches ? 'account.noRecent' : 'account.noSelection')}
                </p>
              )}
            </div>
          </div>

          {/* Player Lookup TabPanel */}
          <div role="tabpanel" aria-labelledby="accountLookupTab" hidden={activeTab !== 'accountLookup'}>
            <PlayerLookupPanel
              externalUid={lookupUidTarget}
              externalSeq={lookupTriggerSeq}
            />
          </div>
        </section>
      ) : (
        <section className={styles.accountPanel}>
          <div className={styles.accountPanelHeading}>
            <h3>{t('account.lookup')}</h3>
          </div>
          <PlayerLookupPanel
            externalUid={lookupUidTarget}
            externalSeq={lookupTriggerSeq}
          />
        </section>
      )}

      {/* Privacy Dialog */}
      <Dialog
        open={privacyOpen}
        onClose={() => setPrivacyOpen(false)}
        closedby="any"
        size="wide"
        label={t('account.privacy')}
      >
        <div className="v2-modal-head">
          <b>{t('account.privacy')}</b>
          <button
            type="button"
            className="v2-icon-btn"
            onClick={() => setPrivacyOpen(false)}
            aria-label={t('common.close')}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="workshop-consent account-consent">
          <p className="workshop-consent-warn">{t('account.warning')}</p>
          <p className="workshop-consent-lead">{t('account.safety')}</p>
          <ul className="workshop-consent-points">
            <li>{t('account.direct')}</li>
            <li>{t('account.conflict')}</li>
          </ul>
          <p className="workshop-consent-url">{t('account.savedLocation')}</p>
          <p className={`workshop-consent-url ${styles.accountConsentPath}`}>{credentialLocation}</p>
          <p className="workshop-consent-url-note">{t('account.exportLocationNote')}</p>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button
            type="button"
            className="v2-btn ghost"
            onClick={() => setPrivacyOpen(false)}
          >
            {t(consentGranted ? 'common.close' : 'account.decline')}
          </button>
          {!consentGranted ? (
            <button
              type="button"
              className="v2-btn primary"
              onClick={() => {
                setPrivacyOpen(false);
                post({ type: 'myAccountAccept', requestId: nextRequestId() });
              }}
            >
              {t('account.accept')}
            </button>
          ) : null}
        </div>
      </Dialog>

      {/* Tutorial Dialog */}
      <Dialog
        open={tutorialOpen}
        onClose={() => setTutorialOpen(false)}
        closedby="any"
        size="narrow"
        label={t('account.tutorial')}
      >
        <div className="v2-modal-head">
          <b>{t('account.tutorial')}</b>
          <button
            type="button"
            className="v2-icon-btn"
            onClick={() => setTutorialOpen(false)}
            aria-label={t('common.close')}
          >
            <CloseIcon />
          </button>
        </div>
        <div className={styles.accountTutorial}>
          <div className={styles.accountTutorialStatus} role="status" aria-live="polite">
            <p>
              <span>{t('account.modName')}</span>
              <strong>
                {t('account.installStatus')} · {tutorialInstallStatus}
              </strong>
            </p>
            <p>
              <span>{t('account.enableStatus')}</span>
              <strong>{tutorialEnableStatus}</strong>
            </p>
          </div>
          {!consentGranted ? (
            <p>{t('account.tutorialConsent')}</p>
          ) : !availability.gameFound ? (
            <p>{t('account.noGame')}</p>
          ) : null}
          <ol>
            <li>{t('account.tutorialInstall')}</li>
            <li>{t('account.tutorialEnable')}</li>
            <li>{t('account.tutorialExport')}</li>
            <li>{t('account.tutorialConnect')}</li>
          </ol>
          <p className={styles.accountTutorialPath}>
            {t('account.savedLocation')}
            <br />
            {credentialLocation}
          </p>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={() => setTutorialOpen(false)}>
            {t('common.close')}
          </button>
          {!consentGranted || !availability.gameFound || !availability.enabled ? (
            <button type="button" className="v2-btn primary" onClick={handleTutorialAction}>
              {tutorialActionLabel}
            </button>
          ) : null}
        </div>
      </Dialog>

      {/* Delete Credential Confirmation */}
      <Dialog
        open={Boolean(deleteConfirm)}
        onClose={() => {
          post({ type: 'myAccountDeleteCancel' });
          setDeleteConfirm(null);
        }}
        closedby="closerequest"
        size="narrow"
        label={t('account.delete')}
      >
        <div className="v2-modal-head">
          <b>{t('account.delete')}</b>
          <button
            type="button"
            className="v2-icon-btn"
            onClick={() => {
              post({ type: 'myAccountDeleteCancel' });
              setDeleteConfirm(null);
            }}
            aria-label={t('common.close')}
          >
            <CloseIcon />
          </button>
        </div>
        <div className={styles.accountTutorial}>
          <p>{t('account.deleteConfirm')}</p>
          <p>{t('account.deleteScope')}</p>
          <p className={styles.accountTutorialPath}>
            {deleteConfirm?.path ?? credentialLocation}
          </p>
          <p className={styles.accountMuted}>{t('account.deleteRegenerate')}</p>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button
            type="button"
            className="v2-btn ghost"
            onClick={() => {
              post({ type: 'myAccountDeleteCancel' });
              setDeleteConfirm(null);
            }}
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="v2-btn danger-fill"
            onClick={() => {
              const payload = deleteConfirm;
              setDeleteConfirm(null);
              if (payload) {
                post({
                  type: 'myAccountDelete',
                  token: payload.token,
                  requestId: nextRequestId(),
                });
              }
            }}
          >
            {t('account.delete')}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
