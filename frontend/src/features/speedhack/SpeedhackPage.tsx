import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { post, subscribeHostMessage } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import './speedhack.css';

interface SpeedModeSettings {
  mode: 'unity' | 'native' | null;
  speed: number;
  toggleKey?: string;
  canSelectUnity?: boolean;
  canSelectNative?: boolean;
  unityMinSpeed: number;
  unityMaxSpeed: number;
  nativeMinSpeed: number;
  nativeMaxSpeed: number;
}

interface PendingReq {
  id: number;
  kind: 'read' | 'save';
  recovering: boolean;
  timer: number;
}

export function SpeedhackPage() {
  const { t } = useI18n();
  const navigate = useAppStore((s) => s.navigate);

  const [saved, setSaved] = useState<SpeedModeSettings | null>(null);
  const [gameDirectory, setGameDirectory] = useState('');
  const [mode, setMode] = useState<'unity' | 'native' | null>(null);
  const [speedText, setSpeedText] = useState('');
  const [invalidInput, setInvalidInput] = useState(false);
  const [pending, setPending] = useState(false);
  const [statusLabel, setStatusLabel] = useState(() => t('speedhack.reading'));
  const [feedback, setFeedback] = useState<{ message: string; kind: '' | 'error' | 'success' }>({
    message: '',
    kind: '',
  });

  const reqIdRef = useRef(0);
  const pendingRef = useRef<PendingReq | null>(null);
  const inputTimerRef = useRef<number | undefined>(undefined);
  const savedRef = useRef<SpeedModeSettings | null>(null);
  const gameDirRef = useRef('');
  const modeRef = useRef<'unity' | 'native' | null>(null);

  const modeTitleId = useId();
  const unityTitleId = useId();
  const nativeTitleId = useId();
  const enabledLabelId = useId();

  const rangeFor = useCallback(
    (selectedMode: 'unity' | 'native' | null, cfg: SpeedModeSettings | null): [number, number] => {
      if (!cfg) return [1, 100];
      return selectedMode === 'unity'
        ? [cfg.unityMinSpeed, cfg.unityMaxSpeed]
        : [cfg.nativeMinSpeed ?? 1, cfg.nativeMaxSpeed ?? 100];
    },
    [],
  );

  const sendRequest = useCallback(
    (kind: 'read' | 'save', details: Record<string, unknown> = {}, recovering = false) => {
      const id = ++reqIdRef.current;
      if (pendingRef.current) {
        window.clearTimeout(pendingRef.current.timer);
      }
      const timer = window.setTimeout(() => {
        if (pendingRef.current?.id !== id) return;
        if (kind === 'save') {
          setFeedback({ message: t('speedhack.save_timeout'), kind: '' });
          sendRequest('read', {}, true);
        } else {
          pendingRef.current = null;
          setPending(false);
          if (savedRef.current) {
            setMode(savedRef.current.mode);
            modeRef.current = savedRef.current.mode;
            setSpeedText(String(savedRef.current.speed));
            setInvalidInput(false);
          } else {
            setStatusLabel(t('speedhack.read_failed'));
          }
          setFeedback({
            message: t(recovering ? 'speedhack.save_unconfirmed' : 'speedhack.read_timeout'),
            kind: 'error',
          });
        }
      }, 5000);

      pendingRef.current = { id, kind, recovering, timer };
      setPending(true);
      post(
        kind === 'save'
          ? { type: 'speedModeSave', requestId: id, ...details }
          : { type: 'speedModeRead', requestId: id, ...details },
      );
    },
    [t],
  );

  const commitSave = useCallback(
    (nextMode: 'unity' | 'native' | null, speed: number) => {
      window.clearTimeout(inputTimerRef.current);
      const curSaved = savedRef.current;
      if (!curSaved || !nextMode) return;
      if (nextMode === curSaved.mode && speed === curSaved.speed) {
        setFeedback({ message: '', kind: '' });
        return;
      }
      modeRef.current = nextMode;
      setMode(nextMode);
      setSpeedText(String(speed));
      setInvalidInput(false);
      setFeedback({ message: t('speedhack.saving'), kind: '' });
      sendRequest('save', { gameDirectory: gameDirRef.current, mode: nextMode, speed });
    },
    [sendRequest, t],
  );

  const parseInput = useCallback(
    (raw: string): { speed?: number; error?: string } => {
      const trimmed = raw.trim();
      if (trimmed === '' || /^\d+\.$/.test(trimmed)) return {};
      if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return { error: t('speedhack.invalid_speed') };
      const speed = Number(trimmed);
      const [min, max] = rangeFor(modeRef.current, savedRef.current);
      if (!Number.isFinite(speed) || speed < min || speed > max) {
        return { error: t('speedhack.out_of_range', { min, max }) };
      }
      return { speed };
    },
    [rangeFor, t],
  );

  useEffect(() => {
    const unsub = subscribeHostMessage((msg) => {
      if (msg.type !== 'speedModeResult') return;
      const result = msg.payload as {
        requestId?: number;
        error?: string;
        gameDirectory?: string;
        settings?: SpeedModeSettings;
      };
      const curPending = pendingRef.current;
      if (!curPending || result?.requestId !== curPending.id) return;

      window.clearTimeout(curPending.timer);
      pendingRef.current = null;
      setPending(false);

      if (result.error || !result.settings) {
        if (savedRef.current) {
          setMode(savedRef.current.mode);
          modeRef.current = savedRef.current.mode;
          setSpeedText(String(savedRef.current.speed));
          setInvalidInput(false);
        } else {
          setStatusLabel(t('speedhack.read_failed'));
        }
        setFeedback({ message: result.error || t('speedhack.read_failed'), kind: 'error' });
        return;
      }

      const nextSaved = result.settings;
      savedRef.current = nextSaved;
      gameDirRef.current = result.gameDirectory ?? '';
      modeRef.current = nextSaved.mode;

      setSaved(nextSaved);
      setGameDirectory(result.gameDirectory ?? '');
      setMode(nextSaved.mode);
      setSpeedText(String(nextSaved.speed));
      setInvalidInput(false);

      const modeName = t(
        nextSaved.mode === 'unity' ? 'speedhack.unity_title' : 'speedhack.native_title',
      );
      setStatusLabel(nextSaved.mode ? `${modeName} · ${nextSaved.speed}x` : t('speedhack.no_mode'));
      setFeedback({
        message:
          curPending.kind === 'save'
            ? t('speedhack.saved')
            : curPending.recovering
              ? t('speedhack.reloaded')
              : '',
        kind: curPending.kind === 'save' ? 'success' : '',
      });
    });

    sendRequest('read');

    return () => {
      unsub();
      window.clearTimeout(inputTimerRef.current);
      if (pendingRef.current) {
        window.clearTimeout(pendingRef.current.timer);
      }
    };
  }, [sendRequest, t]);

  const disabled = pending || !saved;
  const nativeUnavailable = saved?.canSelectNative === false;
  const unityUnavailable = saved?.canSelectUnity === false;
  const [min, max] = rangeFor(mode, saved);
  const numericSpeed = Number(speedText);
  const isEnabled = Boolean(mode) && Number.isFinite(numericSpeed) && numericSpeed > 1.0001;

  const handleSelectMode = (nextMode: 'unity' | 'native') => {
    if (disabled || nextMode === mode) return;
    if (nextMode === 'unity' && unityUnavailable) return;
    if (nextMode === 'native' && nativeUnavailable) return;
    const parsed = parseInput(speedText).speed ?? saved?.speed ?? 1;
    const [nextMin, nextMax] = rangeFor(nextMode, saved);
    commitSave(nextMode, Math.max(nextMin, Math.min(nextMax, parsed)));
  };

  return (
    <div className="v2-page speedhack-body">
      <header className="v2-card v2-head speedhack-header">
        <h1>{t('speedhack.title')}</h1>
        <button
          type="button"
          className="v2-btn line"
          onClick={() => navigate('home')}
        >
          {t('speedhack.back_to_lobby')}
        </button>
      </header>

      <div className="v2-card speedhack-status-card">
        <div className="v2-row">
          <div className="k">{t('speedhack.current_mode')}</div>
          <div className="status-value" title={gameDirectory}>
            {statusLabel}
          </div>
        </div>
      </div>

      <section className="v2-card speedhack-section">
        <h2 className="speedhack-section-title" id={modeTitleId}>
          {t('speedhack.select_mode')}
        </h2>
        <div className="speedhack-mode-cards" role="group" aria-labelledby={modeTitleId}>
          <article
            className={`speedhack-mode-card${mode === 'unity' ? ' speedhack-mode-card-selected' : ''}`}
            onClick={() => handleSelectMode('unity')}
          >
            <div className="mode-card-header">
              <h3 className="mode-card-title" id={unityTitleId}>
                {t('speedhack.unity_title')}
              </h3>
              <span className="mode-card-badge">{t('speedhack.recommended')}</span>
            </div>
            <p className="mode-card-description">{t('speedhack.unity_desc')}</p>
            <ul className="mode-card-features">
              <li>{t('speedhack.unity_pros')}</li>
              <li>{t('speedhack.unity_performance')}</li>
              <li className="mode-card-tradeoff">{t('speedhack.unity_cons')}</li>
            </ul>
            {unityUnavailable ? (
              <p className="mode-card-description">{t('speedhack.unity_unavailable')}</p>
            ) : null}
            {!unityUnavailable ? (
              <button
                type="button"
                className="mode-card-button"
                aria-labelledby={unityTitleId}
                aria-pressed={mode === 'unity'}
                disabled={disabled}
                onClick={(e) => {
                  e.stopPropagation();
                  handleSelectMode('unity');
                }}
              >
                {t(mode === 'unity' ? 'speedhack.selected' : 'speedhack.select_this_mode')}
              </button>
            ) : null}
          </article>

          <article
            className={`speedhack-mode-card${mode === 'native' ? ' speedhack-mode-card-selected' : ''}`}
            onClick={() => handleSelectMode('native')}
          >
            <div className="mode-card-header">
              <h3 className="mode-card-title" id={nativeTitleId}>
                {t('speedhack.native_title')}
              </h3>
            </div>
            <p className="mode-card-description">{t('speedhack.native_desc')}</p>
            {saved && !nativeUnavailable ? (
              <p className="mode-card-description">
                {t('speedhack.native_hotkey', { key: saved.toggleKey || 'Delete' })}
              </p>
            ) : null}
            <ul className="mode-card-features">
              <li>{t('speedhack.native_pros')}</li>
              <li className="mode-card-tradeoff">{t('speedhack.native_cons')}</li>
              <li className="mode-card-tradeoff">{t('speedhack.native_performance')}</li>
            </ul>
            {!nativeUnavailable ? (
              <button
                type="button"
                className="mode-card-button"
                aria-labelledby={nativeTitleId}
                aria-pressed={mode === 'native'}
                disabled={disabled}
                onClick={(e) => {
                  e.stopPropagation();
                  handleSelectMode('native');
                }}
              >
                {t(mode === 'native' ? 'speedhack.selected' : 'speedhack.select_this_mode')}
              </button>
            ) : (
              <button
                type="button"
                className="mode-card-button"
                onClick={(e) => {
                  e.stopPropagation();
                  navigate('workshop');
                  post({ type: 'workshopDetail', id: 'NativeSpeedMod' });
                }}
              >
                {t('speedhack.native_market')}
              </button>
            )}
          </article>
        </div>
      </section>

      <section className="v2-card speedhack-section">
        <div className="speedhack-settings-heading">
          <h2 className="speedhack-section-title">{t('speedhack.speed_title')}</h2>
          <label className="speedhack-switch">
            <span id={enabledLabelId}>{t('speedhack.enabled')}</span>
            <span className="v2-switch">
              <input
                type="checkbox"
                aria-labelledby={enabledLabelId}
                checked={isEnabled}
                disabled={disabled || !mode || max === 1}
                onChange={(e) => {
                  if (pending || !saved) return;
                  if (!e.target.checked && min > 1) {
                    setFeedback({ message: t('speedhack.out_of_range', { min, max }), kind: 'error' });
                    return;
                  }
                  commitSave(mode, e.target.checked ? Math.max(min, Math.min(max, 2)) : 1);
                }}
              />
              <span aria-hidden="true" />
            </span>
          </label>
        </div>

        <div className="speed-control-row">
          <label htmlFor="speedhackSpeedInput" className="speed-label">
            {t('speedhack.speed_value')}
          </label>
          <div className="speed-display">
            <input
              id="speedhackSpeedInput"
              type="text"
              className="speed-input-number"
              inputMode="decimal"
              autoComplete="off"
              value={speedText}
              aria-invalid={invalidInput || undefined}
              disabled={disabled || !mode || min === max}
              onChange={(e) => {
                const next = e.target.value;
                setSpeedText(next);
                window.clearTimeout(inputTimerRef.current);
                if (!saved || pending) return;
                const { speed, error } = parseInput(next);
                setInvalidInput(Boolean(error));
                setFeedback({
                  message: error || (speed === undefined ? t('speedhack.typing') : ''),
                  kind: error ? 'error' : '',
                });
                if (speed !== undefined) {
                  inputTimerRef.current = window.setTimeout(() => commitSave(modeRef.current, speed), 500);
                }
              }}
              onBlur={() => {
                if (!saved || pending) return;
                const { speed, error } = parseInput(speedText);
                if (speed === undefined && !error) {
                  setSpeedText(String(saved.speed));
                  setInvalidInput(false);
                  setFeedback({ message: '', kind: '' });
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  const { speed } = parseInput(speedText);
                  if (speed !== undefined) commitSave(mode, speed);
                }
              }}
            />
            <span className="speed-unit" aria-hidden="true">
              x
            </span>
            <span className="speed-range">{saved ? t('speedhack.range', { min, max }) : ''}</span>
          </div>
        </div>

        <div>
          <p className="speed-range">{t('speedhack.save_hint')}</p>
          <p className="speedhack-feedback" data-kind={feedback.kind} role="status">
            {feedback.message}
          </p>
        </div>
      </section>
    </div>
  );
}
