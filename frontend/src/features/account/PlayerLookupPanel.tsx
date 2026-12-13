import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { post, subscribeHostMessage } from '@/bridge/host';
import type { HostMessage } from '@/bridge/protocol';
import { useReplaysStore } from '@/features/replays/replaysStore';
import { useI18n } from '@/i18n/context';
import { RefreshIcon } from '@/ui/icons';

export interface LookupRelicItem {
  id: number;
  name: string;
  quality?: string;
  image?: string;
}

export interface LookupPlayerSummary {
  playerId: string;
  nickname: string;
  heroId: number;
  heroName: string;
  avatar?: string;
  damage: number;
  effectiveDamage: number;
  earnedGold: number;
  finalGold: number;
  kills: number;
  deaths: number;
  isTarget: boolean;
  finalBossKill: boolean;
  relics?: LookupRelicItem[];
}

export interface LookupMatchAnalysis {
  replayId: string;
  mapId: number;
  mapName: string;
  mapImage?: string;
  mapType: number;
  isPve: boolean;
  difficulty: number;
  difficultyLabel: string;
  outcome: 'win' | 'loss' | 'unknown';
  outcomeText: string;
  winnerText?: string;
  roundCount: number;
  durationText?: string;
  bossName?: string;
  targetPlayer: LookupPlayerSummary | null;
  otherPlayers: LookupPlayerSummary[];
}

export interface LookupMatchItem {
  index: number;
  rank?: number;
  heroId?: number;
  mapType?: number;
  replayId?: string;
  version?: string;
  isReplay?: boolean;
  playedAt?: string | null;
  character?: string;
  characterImage?: string;
  mapName?: string | null;
  mapImage?: string | null;
  canDownload?: boolean;
  analysisState: 'pending' | 'parsing' | 'done' | 'error' | 'unavailable';
  analysisStage?: 'queued' | 'downloading' | 'analyzing' | null;
  analysisError?: string | null;
  analysis?: LookupMatchAnalysis | null;
}

export interface LookupProfilePayload {
  lookupId: number;
  uid: string;
  name: string;
  level: number;
  status: string;
  headImage?: string;
  loginAt?: string | null;
  offlineAt?: string | null;
  roomId?: string | null;
  roomPlayerCount?: number;
  signalScore?: number;
  praiseNum?: number;
  source?: 'online' | 'local';
  sourceNote?: string | null;
  privacy?: { stats?: boolean; matches?: boolean };
  achievements?: Array<{ id: number; name: string }>;
  statistics?: {
    fightCount?: number;
    winCount?: number;
    roleCardCount?: number;
    useHero?: number;
    useHeroName?: string | null;
    useHeroImage?: string | null;
    adornCount?: number;
    skinCount?: number;
  } | null;
  guild?: {
    id: string;
    name: string;
    memberCount: number;
    lastWeekActiveCount?: number;
    announcement?: string;
  } | null;
  matches: LookupMatchItem[];
  capturedAt?: string;
}

interface PlayerLookupPanelProps {
  externalUid?: string;
  externalSeq?: number;
}

const SAFE_IMAGE_RE = /^https:\/\/(assets|materials\d+)\.aspatoys\.hiynet\.localhost\//;
const FRIEND_STATUSES = new Set(['offline', 'online', 'busy', 'room', 'playing', 'unknown']);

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

function fmtNumber(value?: number | null): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return value.toLocaleString();
}

function relicQualityClass(quality?: string): string {
  if (!quality) return '';
  if (/传说|傳說|legendary|レジェンド/i.test(quality)) return 'is-orange';
  if (/稀有|rare|レア/i.test(quality)) return 'is-purple';
  if (/普通|common|通常/i.test(quality)) return 'is-blue';
  return '';
}

export function PlayerLookupPanel({ externalUid, externalSeq = 0 }: PlayerLookupPanelProps) {
  const { t, ts } = useI18n();
  const openDownloadDialog = useReplaysStore((s) => s.openDownloadDialog);
  const inputId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const lookupIdRef = useRef(0);

  const [uidInput, setUidInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorCode, setErrorCode] = useState('');
  const [profile, setProfile] = useState<LookupProfilePayload | null>(null);

  const startLookup = useCallback((rawUid: string) => {
    const cleaned = rawUid.trim();
    setUidInput(cleaned);
    if (!/^\d{1,20}$/.test(cleaned)) {
      setErrorCode('invalid_uid');
      return;
    }
    lookupIdRef.current += 1;
    const lookupId = lookupIdRef.current;
    setErrorCode('');
    setLoading(true);
    post({ type: 'myAccountLookupPlayer', uid: cleaned, lookupId });
  }, []);

  // Trigger lookup when jumped from friend list or another panel
  useEffect(() => {
    if (externalSeq > 0 && externalUid) {
      startLookup(externalUid);
    }
  }, [externalSeq, externalUid, startLookup]);

  useEffect(() => {
    const unsub = subscribeHostMessage((msg: HostMessage) => {
      if (!msg.type.startsWith('myAccountLookup')) return;
      const payload = (msg as { payload?: Record<string, unknown> }).payload ?? {};
      const payloadLookupId = payload.lookupId as number | undefined;
      if (payloadLookupId != null && payloadLookupId !== lookupIdRef.current) return;

      if (msg.type === 'myAccountLookupState') {
        setLoading(payload.loading === true);
        setErrorCode(typeof payload.error === 'string' ? payload.error : '');
        return;
      }

      if (msg.type === 'myAccountLookupProfile') {
        const nextProfile = payload as unknown as LookupProfilePayload;
        setProfile(nextProfile);
        setErrorCode('');
        return;
      }

      if (msg.type === 'myAccountLookupMatchUpdate') {
        const rid = String(payload.replayId ?? '');
        const status = String(payload.status ?? '') as LookupMatchItem['analysisState'];
        const stage = (payload.stage as LookupMatchItem['analysisStage']) ?? null;
        const analysis = (payload.analysis as LookupMatchAnalysis | undefined) ?? null;
        const error = typeof payload.error === 'string' ? payload.error : null;

        setProfile((prev) => {
          if (!prev || prev.uid !== String(payload.uid ?? '')) return prev;
          return {
            ...prev,
            matches: prev.matches.map((m) =>
              m.replayId === rid
                ? {
                    ...m,
                    analysisState: status,
                    analysisStage: status === 'parsing' ? stage : null,
                    analysisError: status === 'error' ? error : null,
                    analysis: status === 'done' && analysis ? analysis : m.analysis,
                    mapName: status === 'done' && analysis?.mapName ? analysis.mapName : m.mapName,
                    mapImage: status === 'done' && analysis?.mapImage ? analysis.mapImage : m.mapImage,
                  }
                : m,
            ),
          };
        });
      }
    });
    return unsub;
  }, []);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    startLookup(uidInput);
  };

  // IME-safe Enter handling per modern-web-guidance (guards isComposing and Safari keyCode 229)
  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      formRef.current?.requestSubmit();
    }
  };

  const progressStats = useMemo(() => {
    const list = profile?.matches ?? [];
    let total = 0;
    let done = 0;
    let active = 0;
    for (const m of list) {
      if (m.analysisState === 'unavailable') continue;
      total++;
      if (m.analysisState === 'done' || m.analysisState === 'error') done++;
      if (m.analysisState === 'pending' || m.analysisState === 'parsing') active++;
    }
    return { total, done, active };
  }, [profile?.matches]);

  const errorMessage = useMemo(() => {
    switch (errorCode) {
      case '':
        return '';
      case 'invalid_uid':
        return ts('请输入有效的纯数字玩家 UID（例如 1234567）。');
      case 'player_not_found':
        return ts('未找到该 UID 对应的玩家，请确认 UID 与当前区服是否一致。');
      case 'local_empty_game_running':
        return ts('游戏正在运行，暂无法自动连服拉取在线资料，且本地回放库中未找到该 UID 的对局记录。');
      case 'local_empty_no_credential':
        return ts('未检测到本地账号凭据，且本地回放库中未找到该 UID 的对局记录。导出凭据后可自动联网查询全服玩家。');
      case 'local_empty_credential_expired':
        return ts('本地账号凭据已过期，且本地回放库中未找到该 UID 的对局记录。重新启动一次游戏刷新凭据后即可联网查询。');
      default:
        return ts('查询玩家失败，请稍后重试。');
    }
  }, [errorCode, ts]);

  const localSourceHint = useMemo(() => {
    if (profile?.source !== 'local') return '';
    switch (profile.sourceNote) {
      case 'game_running':
        return ts('当前游戏正在运行，已为你从本地回放库匹配该玩家的对局并解析（退出游戏后可自动联网拉取全服最新公开战绩）。');
      case 'no_credential':
        return ts('当前未检测到本地账号凭据，已为你从本地回放库匹配该玩家的对局并解析。');
      case 'credential_expired':
        return ts('本地凭据已过期，已为你从本地回放库匹配该玩家的对局并解析。');
      default:
        return ts('当前展示来自本地回放库匹配到的对局记录。');
    }
  }, [profile?.source, profile?.sourceNote, ts]);

  const s = profile?.statistics;
  const winRate =
    s?.fightCount && s.fightCount > 0 && s.winCount != null
      ? `${((s.winCount / s.fightCount) * 100).toFixed(1)}%`
      : '—';
  const statusKey = profile?.status && FRIEND_STATUSES.has(profile.status) ? profile.status : 'unknown';

  return (
    <div className="lookup-panel">
      <form ref={formRef} className="account-toolbar lookup-search-form" onSubmit={handleSubmit}>
        <label htmlFor={inputId} className="sr-only">
          {ts('玩家 UID')}
        </label>
        <input
          id={inputId}
          type="search"
          inputMode="numeric"
          autoComplete="off"
          value={uidInput}
          onChange={(e) => setUidInput(e.target.value)}
          onKeyDown={handleInputKeyDown}
          placeholder={ts('输入玩家 UID，例如 1234567')}
          disabled={loading}
        />
        <button type="submit" className="v2-btn primary" disabled={loading || !uidInput.trim()}>
          {loading ? ts('正在查询…') : ts('查询玩家')}
        </button>
        {profile && progressStats.active > 0 ? (
          <button
            type="button"
            className="v2-btn"
            onClick={() => {
              lookupIdRef.current += 1;
              post({ type: 'myAccountLookupCancel' });
              setProfile((prev) =>
                prev
                  ? {
                      ...prev,
                      matches: prev.matches.map((m) =>
                        m.analysisState === 'pending' || m.analysisState === 'parsing'
                          ? { ...m, analysisState: 'error', analysisStage: null, analysisError: ts('已取消解析') }
                          : m,
                      ),
                    }
                  : prev,
              );
            }}
          >
            {ts('停止解析')}
          </button>
        ) : null}
        {profile && progressStats.total > 0 ? (
          <span className="account-muted lookup-progress-text" role="status" aria-live="polite">
            {progressStats.active > 0
              ? ts(`并发解析中：${progressStats.done} / ${progressStats.total} 局`)
              : ts(`已解析 ${progressStats.done} / ${progressStats.total} 局`)}
          </span>
        ) : null}
      </form>

      {errorMessage ? (
        <p className="lookup-error" role="alert">
          {errorMessage}
        </p>
      ) : null}

      {localSourceHint ? (
        <p className="lookup-source-note" role="status">
          {localSourceHint}
        </p>
      ) : null}

      {/* Target player basic profile */}
      {profile ? (
        <section className="lookup-profile-card">
          <div className="lookup-profile-head">
            <div className="lookup-profile-identity">
              {isSafeImageUrl(profile.headImage) ? (
                <img className="lookup-avatar" src={profile.headImage} alt="" loading="lazy" />
              ) : (
                <div className="lookup-avatar placeholder" aria-hidden="true" />
              )}
              <div className="lookup-profile-title-wrap">
                <div className="account-profile-title">
                  <strong>{profile.name}</strong>
                  <span className="account-uid">UID {profile.uid}</span>
                  {profile.source !== 'local' ? (
                    <span className={`account-badge ${statusKey}`}>{t(`account.friend.${statusKey}`)}</span>
                  ) : (
                    <span className="account-badge">{ts('本地回放库')}</span>
                  )}
                </div>
                <div className="lookup-profile-sub">
                  {profile.level > 0 ? (
                    <span>
                      {t('account.level')} {profile.level}
                    </span>
                  ) : null}
                  {profile.guild?.name ? (
                    <span className="lookup-guild-tag">
                      {ts('公会')} · {profile.guild.name}
                      {profile.guild.memberCount > 0 ? ` (${profile.guild.memberCount}人)` : ''}
                    </span>
                  ) : null}
                  {profile.roomId ? (
                    <span className="lookup-room-tag">
                      {ts('房间')} #{profile.roomId}
                      {profile.roomPlayerCount ? ` · ${profile.roomPlayerCount}人` : ''}
                    </span>
                  ) : null}
                  {statusKey === 'offline' && profile.offlineAt ? (
                    <span>
                      {t('account.lastOffline')} · {fmtMinute(profile.offlineAt)}
                    </span>
                  ) : profile.loginAt ? (
                    <span>
                      {t('account.lastLogin')} · {fmtMinute(profile.loginAt)}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="account-profile-meta">
              {profile.source !== 'local' ? (
                <>
                  <span className="account-badge">
                    {t('account.privacyStats')} · {t(profile.privacy?.stats ? 'account.privacyYes' : 'account.privacyNo')}
                  </span>
                  <span className="account-badge">
                    {t('account.privacyMatches')} · {t(profile.privacy?.matches ? 'account.privacyYes' : 'account.privacyNo')}
                  </span>
                </>
              ) : null}
              <button
                type="button"
                className="v2-btn"
                disabled={loading}
                onClick={() => startLookup(profile.uid)}
              >
                <RefreshIcon style={{ width: 14, height: 14 }} />
                {t('account.refresh')}
              </button>
            </div>
          </div>

          {profile.source !== 'local' ? (
            <div className="account-stat-grid lookup-stat-grid">
              <article className="account-stat">
                <span>{t('account.totalFights')}</span>
                <strong>{s?.fightCount != null ? fmtNumber(s.fightCount) : '—'}</strong>
              </article>
              <article className="account-stat">
                <span>{t('account.wins')}</span>
                <strong>{s?.winCount != null ? fmtNumber(s.winCount) : '—'}</strong>
              </article>
              <article className="account-stat">
                <span>{t('account.winRate')}</span>
                <strong>{winRate}</strong>
              </article>
              <article className="account-stat">
                <span>{t('account.mostUsed')}</span>
                <strong>{s?.useHeroName || '—'}</strong>
              </article>
              <article className="account-stat">
                <span>{t('account.roleCards')}</span>
                <strong>{s?.roleCardCount != null ? fmtNumber(s.roleCardCount) : '—'}</strong>
              </article>
              <article className="account-stat">
                <span>{t('account.skins')}</span>
                <strong>{s?.skinCount != null ? fmtNumber(s.skinCount) : '—'}</strong>
              </article>
              <article className="account-stat">
                <span>{t('account.adorns')}</span>
                <strong>{s?.adornCount != null ? fmtNumber(s.adornCount) : '—'}</strong>
              </article>
              <article className="account-stat">
                <span>{t('account.praise')}</span>
                <strong>{fmtNumber(profile.praiseNum)}</strong>
              </article>
            </div>
          ) : null}

          {profile.source !== 'local' && !profile.privacy?.stats && !s ? (
            <p className="account-muted" style={{ marginTop: 10 }}>
              {ts('对方未公开生涯统计数据。')}
            </p>
          ) : null}

          {profile.achievements?.length ? (
            <div className="account-achievements">
              <span className="account-section-label">{t('account.achievements')}</span>
              <div className="account-chips">
                {profile.achievements.map((a, idx) => (
                  <span key={`${a.id}-${idx}`} className="account-chip">
                    {a.name}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Match replay analysis cards */}
      {profile ? (
        <section className="lookup-matches-section">
          <div className="account-panel-heading">
            <h3>
              {profile.source === 'local' ? ts('本地回放库匹配对局') : ts('公开对局回放解析')} · {profile.matches.length}
            </h3>
            {profile.capturedAt ? (
              <span className="account-muted">
                {t('account.updated')} · {fmtMinute(profile.capturedAt)}
              </span>
            ) : null}
          </div>

          {!profile.matches.length ? (
            <p className="account-empty">
              {profile.privacy?.matches === false
                ? ts('对方未公开近期战绩记录。')
                : ts('暂无可见的对局记录。')}
            </p>
          ) : (
            <div className="lookup-match-grid">
              {profile.matches.map((m) => {
                const key = m.replayId || `i${m.index}`;
                const a = m.analysis;
                const isBusy = m.analysisState === 'pending' || m.analysisState === 'parsing';
                const stageLabel =
                  m.analysisStage === 'downloading'
                    ? ts('正在下载回放…')
                    : m.analysisStage === 'analyzing'
                      ? ts('正在解析回放…')
                      : ts('正在解析…');
                const modeText =
                  Number.isInteger(m.mapType) && (m.mapType ?? 0) >= 1 && (m.mapType ?? 0) <= 12
                    ? t(`account.mode.${m.mapType}`)
                    : `${t('account.mode')} ${m.mapType ?? '—'}`;
                const targetHeroName = a?.targetPlayer?.heroName || m.character || '—';
                const targetHeroAvatar = a?.targetPlayer?.avatar || m.characterImage || '';
                const targetRelics = a?.targetPlayer?.relics ?? [];
                const mapName = a?.mapName || m.mapName || t('account.unknownMap');
                const mapImage = a?.mapImage || m.mapImage || '';
                const outcomeClass =
                  a?.outcome === 'win'
                    ? 'is-win'
                    : a?.outcome === 'loss'
                      ? 'is-loss'
                      : m.rank === 1
                        ? 'is-win'
                        : '';
                const outcomeText =
                  a?.outcomeText || (m.rank && m.rank > 0 ? `${t('account.rank')} #${m.rank}` : '—');
                const difficultyClass =
                  a?.isPve && a.difficulty >= 4
                    ? 'is-extreme'
                    : a?.isPve && a.difficulty === 3
                      ? 'is-crazy'
                      : '';

                return (
                  <article
                    key={key}
                    className={`lookup-match-card ${outcomeClass}${isBusy ? ' is-busy' : ''}`}
                    aria-busy={isBusy}
                  >
                    {/* Header: Map + Difficulty + Win/Loss */}
                    <div className="lookup-match-head">
                      <div className="lookup-match-map">
                        {isSafeImageUrl(mapImage) ? (
                          <img className="account-match-map" src={mapImage} alt="" loading="lazy" />
                        ) : (
                          <span className="lookup-map-fallback" aria-hidden="true">
                            {mapName.slice(0, 1)}
                          </span>
                        )}
                        <div className="lookup-match-map-info">
                          <div className="lookup-match-title-row">
                            <strong>{mapName}</strong>
                            {a?.isPve && a.difficultyLabel ? (
                              <span className={`lookup-diff-badge ${difficultyClass}`}>
                                {a.difficultyLabel}
                              </span>
                            ) : (
                              <span className="lookup-mode-badge">{modeText}</span>
                            )}
                          </div>
                          <small>
                            {fmtMinute(m.playedAt)}
                            {a?.roundCount ? ` · ${a.roundCount} ${ts('回合')}` : ''}
                            {a?.durationText && a.durationText !== '—' ? ` · ${a.durationText}` : ''}
                            {a?.bossName && a.bossName !== '—' ? ` · ${a.bossName}` : ''}
                          </small>
                        </div>
                      </div>
                      <span className={`lookup-outcome-badge ${outcomeClass}`}>
                        {outcomeText}
                        {m.rank && m.rank > 0 && !a?.isPve ? ` · #${m.rank}` : ''}
                      </span>
                    </div>

                    {/* Key Metrics: Hero / Total Damage / Earned Gold */}
                    <div className="lookup-metrics-row">
                      <div className="lookup-metric hero">
                        <span className="lookup-metric-label">{ts('使用角色')}</span>
                        <div className="lookup-hero-cell">
                          {isSafeImageUrl(targetHeroAvatar) ? (
                            <img className="lookup-hero-avatar" src={targetHeroAvatar} alt="" loading="lazy" />
                          ) : null}
                          <strong>{targetHeroName}</strong>
                        </div>
                      </div>
                      <div className="lookup-metric">
                        <span className="lookup-metric-label">{ts('总造成伤害')}</span>
                        <strong className="lookup-metric-num">
                          {a?.targetPlayer ? fmtNumber(a.targetPlayer.damage) : '—'}
                        </strong>
                        {a?.targetPlayer &&
                        a.targetPlayer.effectiveDamage > 0 &&
                        a.targetPlayer.effectiveDamage !== a.targetPlayer.damage ? (
                          <small className="lookup-metric-sub">
                            {ts('有效')} {fmtNumber(a.targetPlayer.effectiveDamage)}
                          </small>
                        ) : null}
                      </div>
                      <div className="lookup-metric">
                        <span className="lookup-metric-label">{ts('共赚星币')}</span>
                        <strong className="lookup-metric-num gold">
                          {a?.targetPlayer ? fmtNumber(a.targetPlayer.earnedGold) : '—'}
                        </strong>
                        {a?.targetPlayer && a.targetPlayer.finalGold !== a.targetPlayer.earnedGold ? (
                          <small className="lookup-metric-sub">
                            {ts('剩余')} {fmtNumber(a.targetPlayer.finalGold)}
                          </small>
                        ) : null}
                      </div>
                    </div>

                    {/* Relics picked by target player (icon-only badges with hover tooltip) */}
                    {targetRelics.length > 0 ? (
                      <div className="lookup-relics">
                        <span className="lookup-metric-label">
                          {ts('选用筹码')} ({targetRelics.length})
                        </span>
                        <div className="lookup-relic-list">
                          {targetRelics.map((r, idx) => (
                            <span
                              key={`${r.id}-${idx}`}
                              className={`lookup-relic-badge ${relicQualityClass(r.quality)}`}
                              title={r.quality ? `${r.name} · ${r.quality}` : r.name}
                              aria-label={r.name}
                            >
                              {isSafeImageUrl(r.image) ? (
                                <img className="lookup-relic-icon" src={r.image} alt={r.name} loading="lazy" />
                              ) : (
                                <span className="lookup-relic-fallback" aria-hidden="true">
                                  {r.name.slice(0, 1)}
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    {/* Remaining characters / teammates in this match */}
                    {a?.otherPlayers?.length ? (
                      <div className="lookup-others">
                        <span className="lookup-metric-label">
                          {ts('同局其他角色')} ({a.otherPlayers.length})
                        </span>
                        <div className="lookup-others-list">
                          {a.otherPlayers.map((op) => (
                            <button
                              key={`${op.playerId}-${op.heroId}`}
                              type="button"
                              className="lookup-other-chip"
                              title={ts(
                                `${op.nickname} (UID ${op.playerId}) · ${op.heroName} · 伤害 ${fmtNumber(op.damage)} · 星币 ${fmtNumber(op.earnedGold)} · 筹码 ${op.relics?.length ?? 0} 个（点击查询该玩家）`,
                              )}
                              onClick={() => startLookup(op.playerId)}
                            >
                              {isSafeImageUrl(op.avatar) ? (
                                <img className="lookup-other-avatar" src={op.avatar} alt="" loading="lazy" />
                              ) : null}
                              <span className="lookup-other-hero">{op.heroName}</span>
                              <small className="lookup-other-name">{op.nickname}</small>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    {/* Error state */}
                    {m.analysisState === 'error' ? (
                      <div className="lookup-match-error">
                        <span>{m.analysisError || ts('回放解析失败')}</span>
                        {m.replayId ? (
                          <button
                            type="button"
                            className="v2-btn"
                            onClick={() =>
                              post({
                                type: 'myAccountLookupRetryMatch',
                                uid: profile.uid,
                                replayId: m.replayId,
                                rank: m.rank ?? 0,
                                lookupId: lookupIdRef.current,
                              })
                            }
                          >
                            {ts('重试')}
                          </button>
                        ) : null}
                      </div>
                    ) : null}

                    {/* Footer: Replay ID & Download */}
                    <div className="lookup-match-foot">
                      <small className="account-replay-id">
                        {t('account.replayId')} {m.replayId || '—'}
                        {m.version ? ` · ${m.version}` : ''}
                      </small>
                      {m.canDownload && m.replayId ? (
                        <button
                          type="button"
                          className="v2-btn"
                          onClick={() =>
                            openDownloadDialog({
                              replayId: m.replayId!,
                              cdn: 'CnProd',
                              autoStart: true,
                            })
                          }
                        >
                          {t('account.download')}
                        </button>
                      ) : (
                        <span className="account-muted">{t('account.noReplay')}</span>
                      )}
                    </div>

                    {/* Parsing spinner overlay per card */}
                    {isBusy ? (
                      <div className="lookup-card-overlay" role="status" aria-live="polite">
                        <span className="lookup-spinner" role="progressbar" aria-label={stageLabel} />
                        <span>{stageLabel}</span>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
