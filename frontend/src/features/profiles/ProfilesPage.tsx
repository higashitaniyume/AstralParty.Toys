import { useEffect, useId, useMemo, useState } from 'react';
import { post, subscribeHostMessage } from '@/bridge/host';
import type { LaunchMode } from '@/bridge/protocol';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import {
  CloseIcon,
  FolderIcon,
  InfoIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  SlidersIcon,
  TrashIcon,
} from '@/ui/icons';
import styles from './ProfilesPage.module.css';

interface AccountProfileItem {
  name: string;
  isDefault?: boolean;
  active?: boolean;
  exists?: boolean;
  directory?: string;
  replays?: number;
  bytes?: number;
  lastWrite?: string | number;
  cacheSeeded?: boolean;
  note?: string;
}

interface AccountProfilesData {
  profiles?: AccountProfileItem[];
  activeName?: string;
  canManage?: boolean;
  error?: string | null;
  loaderInstalled?: boolean;
  windowTitleEnabled?: boolean;
  nameMaxLength?: number;
  namePattern?: string;
}

function fmtBytes(bytes = 0): string {
  const value = Number(bytes) || 0;
  if (value >= 1024 * 1024 * 1024) return `${(value / 1024 / 1024 / 1024).toFixed(2)} GB`;
  if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${value} B`;
}

function fmtMinute(value?: string | number): string {
  if (value === null || value === undefined || value === '') return '—';
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) return '—';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ProfilesPage() {
  const { t, ts } = useI18n();
  const launchMode = useAppStore((s) => s.launchMode);
  const setLaunchMode = useAppStore((s) => s.setLaunchMode);
  const showToast = useAppStore((s) => s.showToast);
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);

  const [data, setData] = useState<AccountProfilesData>({});
  const [loading, setLoading] = useState(true);
  const [createName, setCreateName] = useState('');
  const [profileModes, setProfileModes] = useState<Record<string, string>>({});

  const [renameTarget, setRenameTarget] = useState<AccountProfileItem | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const [noteTarget, setNoteTarget] = useState<AccountProfileItem | null>(null);
  const [noteValue, setNoteValue] = useState('');

  const renameTitleId = useId();
  const noteTitleId = useId();

  useEffect(() => {
    const unsub = subscribeHostMessage((msg) => {
      if (msg.type === 'accountProfiles') {
        setLoading(false);
        setData(msg.payload as AccountProfilesData);
      }
    });
    post({ type: 'accountProfilesGet' });
    return unsub;
  }, []);

  const nameRule = useMemo(() => {
    const maxLength = Number(data.nameMaxLength) || 32;
    let re = /^[A-Za-z0-9_]{1,32}$/;
    if (data.namePattern) {
      try {
        re = new RegExp(data.namePattern);
      } catch {
        // Fallback to default
      }
    }
    return { re, maxLength };
  }, [data.nameMaxLength, data.namePattern]);

  const validateName = (raw: string, ignoreName = ''): { ok: boolean; message: string } => {
    const value = raw.trim();
    if (!value) return { ok: false, message: t('profile.name_required') };
    if (value.length > nameRule.maxLength) {
      return { ok: false, message: t('profile.name_too_long', { max: nameRule.maxLength }) };
    }
    if (!nameRule.re.test(value)) return { ok: false, message: t('profile.name_invalid') };
    const lower = value.toLowerCase();
    const taken = (data.profiles ?? []).some(
      (p) => !p.isDefault && p.name.toLowerCase() === lower,
    );
    if (taken && lower !== ignoreName.toLowerCase()) {
      return { ok: false, message: t('profile.name_exists', { name: value }) };
    }
    return { ok: true, message: '' };
  };

  const createValidation = createName.trim()
    ? validateName(createName)
    : { ok: false, message: '' };
  const renameValidation = renameTarget
    ? validateName(renameValue, renameTarget.name)
    : { ok: false, message: '' };

  const profiles = data.profiles ?? [];
  const namedProfiles = profiles.filter((p) => !p.isDefault);
  const ready = Boolean(data.loaderInstalled) && !data.error;

  const getModeForProfile = (p: AccountProfileItem): LaunchMode => {
    if (p.isDefault) return launchMode || 'steam';
    if (profileModes[p.name]) return profileModes[p.name]!;
    try {
      return localStorage.getItem(`launchMode_${p.name}`) || 'bypassSteam';
    } catch {
      return 'bypassSteam';
    }
  };

  const handleCreate = () => {
    const res = validateName(createName);
    if (!res.ok) {
      showToast(res.message);
      return;
    }
    post({ type: 'accountProfileCreate', name: createName.trim() });
    setCreateName('');
  };

  return (
    <div className={styles.profilesPage}>
      <div className={styles.profilesHeader}>
        <h2>{t('nav.profiles')}</h2>
        <p>{t('profile.subtitle')}</p>
      </div>

      <div className={styles.profilesStatus}>
        {data.error ? (
          <span className={styles.profilesWarn}>
            <InfoIcon /> {data.error}
          </span>
        ) : (
          <>
            <span className="profiles-count">
              {t('profile.count', { count: namedProfiles.length })}
            </span>
            {!data.loaderInstalled ? (
              <span className={styles.profilesWarn}>
                <InfoIcon /> {t('profile.loader_missing')}
              </span>
            ) : null}
          </>
        )}
      </div>

      <div className={`${styles.profilesOption}${ready ? '' : ` ${styles.isDisabled}`}`} style={{ cursor: 'default' }}>
        <div className={styles.profilesOptionText} style={{ flex: 1 }}>
          <span className={styles.profilesOptionTitle}>{t('profile.current_label')}</span>
          <span className={styles.profilesOptionHint}>{t('profile.current_hint')}</span>
        </div>
        <select
          id="accountProfileCurrentSelect"
          className="v2-select"
          disabled={!ready || loading}
          value={namedProfiles.some((p) => p.name === data.activeName) ? data.activeName : ''}
          onChange={(e) => post({ type: 'accountProfileActivate', name: e.target.value || '' })}
        >
          <option value="">{t('profile.default_name')}</option>
          {namedProfiles.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      <label className={`${styles.profilesOption}${data.loaderInstalled ? '' : ` ${styles.isDisabled}`}`}>
        <input
          type="checkbox"
          disabled={!data.loaderInstalled}
          checked={!data.loaderInstalled || data.windowTitleEnabled !== false}
          onChange={(e) => {
            if (!data.loaderInstalled) return;
            setData((prev) => ({ ...prev, windowTitleEnabled: e.target.checked }));
            post({ type: 'accountProfileSetWindowTitle', enabled: e.target.checked });
          }}
        />
        <span className={styles.profilesOptionText}>
          <span className={styles.profilesOptionTitle}>{t('profile.window_title')}</span>
          <span className={styles.profilesOptionHint}>{t('profile.window_title_hint')}</span>
        </span>
      </label>

      <div className={styles.profilesCreate}>
        <input
          className={`v2-input ${styles.profilesInput}`}
          maxLength={nameRule.maxLength}
          placeholder={t('profile.name_placeholder')}
          spellCheck={false}
          autoComplete="off"
          value={createName}
          onChange={(e) => setCreateName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleCreate();
            }
          }}
        />
        <button
          type="button"
          className="v2-btn primary"
          disabled={!createValidation.ok}
          onClick={handleCreate}
        >
          <PlusIcon />
          {t('profile.create')}
        </button>
        <button
          type="button"
          className="v2-btn line"
          onClick={() => {
            setLoading(true);
            post({ type: 'accountProfilesGet' });
          }}
        >
          <RefreshIcon />
          {ts('刷新')}
        </button>
      </div>

      <div
        className={`${styles.profilesNameHint}${createName.trim() && !createValidation.ok ? ' is-error' : ''}`}
      >
        {!createName.trim()
          ? t('profile.name_hint')
          : createValidation.ok
            ? t('profile.name_ok', { name: createName.trim() })
            : createValidation.message}
      </div>

      <div className={styles.profilesList}>
        {loading ? (
          <div className={styles.profilesEmpty}>{ts('正在读取多开档案…')}</div>
        ) : !profiles.length ? (
          <div className={styles.profilesEmpty}>{data.error || t('profile.empty')}</div>
        ) : (
          profiles.map((p) => {
            const isDefault = Boolean(p.isDefault);
            const label = isDefault ? t('profile.default_name') : p.name;
            const mode = getModeForProfile(p);
            const noteText = String(p.note ?? '').trim();
            const meta = p.exists
              ? t('profile.meta', {
                  replays: Number(p.replays) || 0,
                  size: fmtBytes(p.bytes),
                  last: p.lastWrite ? fmtMinute(p.lastWrite) : t('profile.never_used'),
                })
              : t('profile.missing_tag');

            return (
              <div
                key={p.name || '__default__'}
                className={`${styles.profilesCard}${p.active ? ' is-active' : ''}${p.exists ? '' : ` ${styles.isMissing}`}`}
              >
                <div>
                  <div className={styles.profilesRowTitle}>
                    <span className={styles.profilesName}>{label}</span>
                    {p.active ? (
                      <span className={`${styles.profilesTag} active`}>{t('profile.active_tag')}</span>
                    ) : null}
                    {!p.exists ? (
                      <span className={`${styles.profilesTag} warn`}>
                        <InfoIcon style={{ width: 13, height: 13 }} />
                        {t('profile.missing_tag')}
                      </span>
                    ) : null}
                  </div>
                  <div className={styles.profilesPath} title={p.directory}>
                    {p.directory}
                  </div>
                  <div className={styles.profilesRowSub}>{meta}</div>
                  {!isDefault && p.exists ? (
                    <div className={styles.profilesRowSub}>
                      {t(p.cacheSeeded ? 'profile.cache_shared' : 'profile.cache_pending')}
                    </div>
                  ) : null}
                  {!isDefault ? (
                    <button
                      type="button"
                      className={`${styles.profilesNoteLine}${noteText ? '' : ` ${styles.isEmpty}`}`}
                      title={t('profile.note_title')}
                      onClick={() => {
                        setNoteTarget(p);
                        setNoteValue(p.note || '');
                      }}
                    >
                      <SlidersIcon />
                      <span>{noteText || t('profile.note_add')}</span>
                    </button>
                  ) : null}
                </div>

                <div className={styles.profilesCardActions}>
                  {data.loaderInstalled && !p.active ? (
                    <button
                      type="button"
                      className="v2-btn line"
                      onClick={() => post({ type: 'accountProfileActivate', name: p.name })}
                    >
                      {t('profile.set_active')}
                    </button>
                  ) : null}

                  {data.loaderInstalled ? (
                    <>
                      <select
                        className={`v2-select ${styles.profilesModeSelect}`}
                        aria-label={t('profile.launch_mode')}
                        value={mode}
                        onChange={(e) => {
                          const next = e.target.value;
                          if (isDefault) {
                            setLaunchMode(next);
                            post({ type: 'setLaunchMode', mode: next });
                          } else {
                            setProfileModes((prev) => ({ ...prev, [p.name]: next }));
                            try {
                              localStorage.setItem(`launchMode_${p.name}`, next);
                            } catch {
                              // Ignore
                            }
                          }
                        }}
                      >
                        {isDefault ? (
                          <>
                            <option value="steam">{t('home.launch_steam')}</option>
                            <option value="bypassSteam">{t('home.launch_bypass')}</option>
                            <option value="taptap">{t('home.launch_taptap')}</option>
                            <option value="bypassTapTap">{t('home.launch_bypass_taptap')}</option>
                          </>
                        ) : (
                          <>
                            <option value="bypassSteam">{t('home.launch_bypass')}</option>
                            <option value="bypassTapTap">{t('home.launch_bypass_taptap')}</option>
                          </>
                        )}
                      </select>
                      <button
                        type="button"
                        className={`v2-btn ${p.active ? 'primary' : 'line'}`}
                        onClick={() =>
                          post({
                            type: 'accountProfileLaunch',
                            name: p.name,
                            mode,
                            bypassSteam: mode === 'bypassSteam',
                          })
                        }
                      >
                        <PlayIcon />
                        {t('profile.launch')}
                      </button>
                    </>
                  ) : null}

                  <button
                    type="button"
                    className="v2-btn line"
                    title={p.directory}
                    onClick={() => post({ type: 'accountProfileOpen', name: p.name })}
                  >
                    <FolderIcon />
                    {t('profile.open')}
                  </button>

                  {!isDefault ? (
                    <>
                      <button
                        type="button"
                        className="v2-btn line"
                        onClick={() => {
                          setRenameTarget(p);
                          setRenameValue(p.name);
                        }}
                      >
                        <SlidersIcon />
                        {t('profile.rename')}
                      </button>
                      <button
                        type="button"
                        className="v2-btn danger"
                        onClick={() =>
                          openConfirmDelete({
                            title: `删除账号档案「${p.name}」？`,
                            lines: [
                              '这个档案的账号缓存、存档和回放会移进回收站，可以从回收站找回',
                              '默认目录（游戏自己的目录）不受影响',
                            ],
                            onConfirm: () =>
                              post({ type: 'accountProfileDelete', name: p.name }),
                          })
                        }
                      >
                        <TrashIcon />
                        {t('profile.delete')}
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Rename Modal */}
      <Dialog
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        closedby="any"
        size="narrow"
        labelledBy={renameTitleId}
      >
        <div className="v2-modal-head">
          <h1 id={renameTitleId}>{t('profile.rename_title')}</h1>
          <button type="button" className="v2-icon-btn" onClick={() => setRenameTarget(null)}>
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body">
          <p className="v2-muted" style={{ marginTop: 0, fontSize: '13px' }}>
            {t('profile.rename_hint')}
          </p>
          <input
            className={`v2-input ${styles.profilesInput}`}
            style={{ width: '100%' }}
            maxLength={nameRule.maxLength}
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            autoFocus
          />
          <div className={`${styles.profilesNameHint}${renameValidation.ok ? '' : ' is-error'}`} style={{ marginTop: '6px' }}>
            {renameValidation.ok ? '' : renameValidation.message}
          </div>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={() => setRenameTarget(null)}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="v2-btn primary"
            disabled={!renameValidation.ok}
            onClick={() => {
              if (!renameTarget || !renameValidation.ok) return;
              post({
                type: 'accountProfileRename',
                name: renameTarget.name,
                newName: renameValue.trim(),
              });
              setRenameTarget(null);
            }}
          >
            {t('common.confirm')}
          </button>
        </div>
      </Dialog>

      {/* Note Modal */}
      <Dialog
        open={Boolean(noteTarget)}
        onClose={() => setNoteTarget(null)}
        closedby="any"
        size="narrow"
        labelledBy={noteTitleId}
      >
        <div className="v2-modal-head">
          <h1 id={noteTitleId}>{t('profile.note_title')}</h1>
          <button type="button" className="v2-icon-btn" onClick={() => setNoteTarget(null)}>
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body">
          <div className="v2-field" style={{ marginBottom: 0 }}>
            <textarea
              maxLength={256}
              rows={3}
              spellCheck={false}
              placeholder={t('profile.note_placeholder')}
              value={noteValue}
              onChange={(e) => setNoteValue(e.target.value)}
              autoFocus
            />
            <small style={{ marginTop: '6px', marginBottom: 0 }}>{t('profile.note_hint')}</small>
          </div>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={() => setNoteTarget(null)}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="v2-btn primary"
            onClick={() => {
              if (!noteTarget) return;
              post({
                type: 'accountProfileSetNote',
                name: noteTarget.name,
                note: noteValue.trim(),
              });
              setNoteTarget(null);
            }}
          >
            {t('common.save')}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
