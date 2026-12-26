import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { post, subscribeHostMessage } from '@/bridge/host';
import { useWorkshopStore } from '@/features/workshop/workshopStore';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { KeyBindButton, useUnityKeyCapture } from '@/ui/KeyBindButton';
import styles from './SpeedhackPage.module.css';

type SpeedHotkeyField = 'toggleKey' | 'speedUpKey' | 'speedDownKey';

interface SpeedModeSettings {
  mode: 'unity' | 'native' | null;
  speed: number;
  toggleKey?: string;
  speedUpKey?: string;
  speedDownKey?: string;
  useNumpadKeys?: boolean;
  toggleRestoresSpeed?: boolean;
  speedStep?: number;
  canSelectUnity?: boolean;
  canSelectNative?: boolean;
  unityMinSpeed: number;
  unityMaxSpeed: number;
  nativeMinSpeed: number;
  nativeMaxSpeed: number;
}

interface SpeedControlValues {
  toggleKey: string;
  speedUpKey: string;
  speedDownKey: string;
  useNumpadKeys: boolean;
  toggleRestoresSpeed: boolean;
  speedStep: number;
}

const DEFAULT_CONTROLS: SpeedControlValues = {
  toggleKey: 'Delete',
  speedUpKey: 'Equals',
  speedDownKey: 'Minus',
  useNumpadKeys: true,
  toggleRestoresSpeed: true,
  speedStep: 0.5,
};

function normalizeControls(cfg?: SpeedModeSettings | null): SpeedControlValues {
  return {
    toggleKey: cfg?.toggleKey?.trim() || DEFAULT_CONTROLS.toggleKey,
    speedUpKey: cfg?.speedUpKey?.trim() || DEFAULT_CONTROLS.speedUpKey,
    speedDownKey: cfg?.speedDownKey?.trim() || DEFAULT_CONTROLS.speedDownKey,
    useNumpadKeys: cfg?.useNumpadKeys ?? DEFAULT_CONTROLS.useNumpadKeys,
    toggleRestoresSpeed: cfg?.toggleRestoresSpeed ?? DEFAULT_CONTROLS.toggleRestoresSpeed,
    speedStep:
      typeof cfg?.speedStep === 'number' && Number.isFinite(cfg.speedStep) && cfg.speedStep > 0
        ? cfg.speedStep
        : DEFAULT_CONTROLS.speedStep,
  };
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
  const [stepText, setStepText] = useState(String(DEFAULT_CONTROLS.speedStep));
  const [invalidStepInput, setInvalidStepInput] = useState(false);
  const [controls, setControls] = useState<SpeedControlValues>(DEFAULT_CONTROLS);
  const [capturingField, setCapturingField] = useState<SpeedHotkeyField | null>(null);
  const [pending, setPending] = useState(false);
  const [statusLabel, setStatusLabel] = useState(() => t('speedhack.reading'));
  const [feedback, setFeedback] = useState<{ message: string; kind: '' | 'error' | 'success' }>({
    message: '',
    kind: '',
  });

  const reqIdRef = useRef(0);
  const pendingRef = useRef<PendingReq | null>(null);
  const inputTimerRef = useRef<number | undefined>(undefined);
  const stepTimerRef = useRef<number | undefined>(undefined);
  const savedRef = useRef<SpeedModeSettings | null>(null);
  const gameDirRef = useRef('');
  const modeRef = useRef<'unity' | 'native' | null>(null);
  const speedTextRef = useRef('');
  const stepTextRef = useRef(String(DEFAULT_CONTROLS.speedStep));
  const controlsRef = useRef<SpeedControlValues>(DEFAULT_CONTROLS);

  const modeTitleId = useId();
  const unityTitleId = useId();
  const nativeTitleId = useId();
  const enabledLabelId = useId();
  const toggleRestoresLabelId = useId();
  const numpadLabelId = useId();

  const rangeFor = useCallback(
    (selectedMode: 'unity' | 'native' | null, cfg: SpeedModeSettings | null): [number, number] => {
      if (!cfg) return [1, 100];
      return selectedMode === 'unity'
        ? [cfg.unityMinSpeed, cfg.unityMaxSpeed]
        : [cfg.nativeMinSpeed ?? 1, cfg.nativeMaxSpeed ?? 100];
    },
    [],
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

  const parseStepInput = useCallback(
    (raw: string): { step?: number; error?: string } => {
      const trimmed = raw.trim();
      if (trimmed === '' || /^\d+\.$/.test(trimmed)) return {};
      if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return { error: t('speedhack.invalid_step') };
      const step = Number(trimmed);
      if (!Number.isFinite(step) || step <= 0 || step > 100) {
        return { error: t('speedhack.invalid_step') };
      }
      return { step };
    },
    [t],
  );

  const restoreSavedDraft = useCallback((cfg: SpeedModeSettings) => {
    const nextControls = normalizeControls(cfg);
    modeRef.current = cfg.mode;
    speedTextRef.current = String(cfg.speed);
    stepTextRef.current = String(nextControls.speedStep);
    controlsRef.current = nextControls;
    setMode(cfg.mode);
    setSpeedText(speedTextRef.current);
    setInvalidInput(false);
    setStepText(stepTextRef.current);
    setInvalidStepInput(false);
    setControls(nextControls);
    setCapturingField(null);
  }, []);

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
            restoreSavedDraft(savedRef.current);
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
    [restoreSavedDraft, t],
  );

  const commitSave = useCallback(
    (
      overrides: Partial<
        {
          mode: 'unity' | 'native' | null;
          speed: number;
        } & SpeedControlValues
      >,
    ) => {
      window.clearTimeout(inputTimerRef.current);
      window.clearTimeout(stepTimerRef.current);
      const curSaved = savedRef.current;
      if (!curSaved) return;
      const nextMode = overrides.mode !== undefined ? overrides.mode : modeRef.current;
      if (!nextMode) return;

      const savedControls = normalizeControls(curSaved);
      const curControls = controlsRef.current;
      const nextSpeed = overrides.speed ?? parseInput(speedTextRef.current).speed ?? curSaved.speed;
      const nextControls: SpeedControlValues = {
        toggleKey: overrides.toggleKey ?? curControls.toggleKey,
        speedUpKey: overrides.speedUpKey ?? curControls.speedUpKey,
        speedDownKey: overrides.speedDownKey ?? curControls.speedDownKey,
        useNumpadKeys: overrides.useNumpadKeys ?? curControls.useNumpadKeys,
        toggleRestoresSpeed: overrides.toggleRestoresSpeed ?? curControls.toggleRestoresSpeed,
        speedStep: overrides.speedStep ?? parseStepInput(stepTextRef.current).step ?? savedControls.speedStep,
      };

      const unchanged =
        nextMode === curSaved.mode &&
        nextSpeed === curSaved.speed &&
        nextControls.toggleKey === savedControls.toggleKey &&
        nextControls.speedUpKey === savedControls.speedUpKey &&
        nextControls.speedDownKey === savedControls.speedDownKey &&
        nextControls.useNumpadKeys === savedControls.useNumpadKeys &&
        nextControls.toggleRestoresSpeed === savedControls.toggleRestoresSpeed &&
        Math.abs(nextControls.speedStep - savedControls.speedStep) < 1e-6;

      if (unchanged) {
        setFeedback({ message: '', kind: '' });
        return;
      }

      modeRef.current = nextMode;
      speedTextRef.current = String(nextSpeed);
      stepTextRef.current = String(nextControls.speedStep);
      controlsRef.current = nextControls;
      setMode(nextMode);
      setSpeedText(speedTextRef.current);
      setInvalidInput(false);
      setStepText(stepTextRef.current);
      setInvalidStepInput(false);
      setControls(nextControls);
      setCapturingField(null);
      setFeedback({ message: t('speedhack.saving'), kind: '' });
      sendRequest('save', {
        gameDirectory: gameDirRef.current,
        mode: nextMode,
        speed: nextSpeed,
        ...nextControls,
      });
    },
    [parseInput, parseStepInput, sendRequest, t],
  );

  useUnityKeyCapture(capturingField !== null, {
    onCapture: useCallback(
      (keyName: string) => {
        if (!capturingField) return;
        const field = capturingField;
        setCapturingField(null);
        commitSave({ [field]: keyName });
      },
      [capturingField, commitSave],
    ),
    onCancel: useCallback(() => {
      setCapturingField(null);
    }, []),
    onUnsupportedKey: useCallback(() => {
      setFeedback({ message: t('speedhack.hotkey_unsupported'), kind: 'error' });
    }, [t]),
    onUnsupportedMouse: useCallback(() => {
      setFeedback({ message: t('speedhack.hotkey_unsupported'), kind: 'error' });
    }, [t]),
  });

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
          restoreSavedDraft(savedRef.current);
        } else {
          setStatusLabel(t('speedhack.read_failed'));
        }
        setFeedback({ message: result.error || t('speedhack.read_failed'), kind: 'error' });
        return;
      }

      const nextSaved = result.settings;
      savedRef.current = nextSaved;
      gameDirRef.current = result.gameDirectory ?? '';

      setSaved(nextSaved);
      setGameDirectory(result.gameDirectory ?? '');
      restoreSavedDraft(nextSaved);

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
      window.clearTimeout(stepTimerRef.current);
      if (pendingRef.current) {
        window.clearTimeout(pendingRef.current.timer);
      }
    };
  }, [restoreSavedDraft, sendRequest, t]);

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
    commitSave({ mode: nextMode, speed: Math.max(nextMin, Math.min(nextMax, parsed)) });
  };

  const hotkeyRows: {
    field: SpeedHotkeyField;
    id: string;
    labelKey: string;
    descKey: string;
    value: string;
    defaultValue: string;
    prefix?: string;
  }[] = [
    {
      field: 'toggleKey',
      id: 'speedhackToggleKeyBtn',
      labelKey: 'speedhack.hotkey_toggle',
      descKey: 'speedhack.hotkey_toggle_desc',
      value: controls.toggleKey,
      defaultValue: DEFAULT_CONTROLS.toggleKey,
    },
    {
      field: 'speedUpKey',
      id: 'speedhackSpeedUpKeyBtn',
      labelKey: 'speedhack.hotkey_up',
      descKey: 'speedhack.hotkey_up_desc',
      value: controls.speedUpKey,
      defaultValue: DEFAULT_CONTROLS.speedUpKey,
      prefix: 'Alt +',
    },
    {
      field: 'speedDownKey',
      id: 'speedhackSpeedDownKeyBtn',
      labelKey: 'speedhack.hotkey_down',
      descKey: 'speedhack.hotkey_down_desc',
      value: controls.speedDownKey,
      defaultValue: DEFAULT_CONTROLS.speedDownKey,
      prefix: 'Alt +',
    },
  ];

  return (
    <div className={`v2-page ${styles.speedhackBody}`}>
      <header className={`v2-card v2-head ${styles.speedhackHeader}`}>
        <h1>{t('speedhack.title')}</h1>
        <button
          type="button"
          className="v2-btn line"
          onClick={() => navigate('home')}
        >
          {t('speedhack.back_to_lobby')}
        </button>
      </header>

      <div className={`v2-card ${styles.speedhackStatusCard}`}>
        <div className="v2-row">
          <div className="k">{t('speedhack.current_mode')}</div>
          <div className={styles.statusValue} title={gameDirectory}>
            {statusLabel}
          </div>
        </div>
      </div>

      <section className={`v2-card ${styles.speedhackSection}`}>
        <h2 className={styles.speedhackSectionTitle} id={modeTitleId}>
          {t('speedhack.select_mode')}
        </h2>
        <div className={styles.speedhackModeCards} role="group" aria-labelledby={modeTitleId}>
          <article
            className={`${styles.speedhackModeCard}${mode === 'unity' ? ` ${styles.speedhackModeCardSelected}` : ''}`}
            onClick={() => handleSelectMode('unity')}
          >
            <div className={styles.modeCardHeader}>
              <h3 className={styles.modeCardTitle} id={unityTitleId}>
                {t('speedhack.unity_title')}
              </h3>
              <span className={styles.modeCardBadge}>{t('speedhack.recommended')}</span>
            </div>
            <p className={styles.modeCardDescription}>{t('speedhack.unity_desc')}</p>
            <ul className={styles.modeCardFeatures}>
              <li>{t('speedhack.unity_pros')}</li>
              <li>{t('speedhack.unity_performance')}</li>
              <li className={styles.modeCardTradeoff}>{t('speedhack.unity_cons')}</li>
            </ul>
            {unityUnavailable ? (
              <p className={styles.modeCardDescription}>{t('speedhack.unity_unavailable')}</p>
            ) : null}
            {!unityUnavailable ? (
              <button
                type="button"
                className={styles.modeCardButton}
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
            className={`${styles.speedhackModeCard}${mode === 'native' ? ` ${styles.speedhackModeCardSelected}` : ''}`}
            onClick={() => handleSelectMode('native')}
          >
            <div className={styles.modeCardHeader}>
              <h3 className={styles.modeCardTitle} id={nativeTitleId}>
                {t('speedhack.native_title')}
              </h3>
            </div>
            <p className={styles.modeCardDescription}>{t('speedhack.native_desc')}</p>
            {saved && !nativeUnavailable ? (
              <p className={styles.modeCardDescription}>
                {t('speedhack.native_hotkey', { key: saved.toggleKey || 'Delete' })}
              </p>
            ) : null}
            <ul className={styles.modeCardFeatures}>
              <li>{t('speedhack.native_pros')}</li>
              <li className={styles.modeCardTradeoff}>{t('speedhack.native_cons')}</li>
              <li className={styles.modeCardTradeoff}>{t('speedhack.native_performance')}</li>
            </ul>
            {!nativeUnavailable ? (
              <button
                type="button"
                className={styles.modeCardButton}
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
                className={styles.modeCardButton}
                onClick={(e) => {
                  e.stopPropagation();
                  useWorkshopStore.getState().openDetailState('NativeSpeedMod', 'mod');
                  navigate('workshopDetail');
                  post({ type: 'workshopDetail', id: 'NativeSpeedMod' });
                }}
              >
                {t('speedhack.native_market')}
              </button>
            )}
          </article>
        </div>
      </section>

      <section className={`v2-card ${styles.speedhackSection}`}>
        <div className={styles.speedhackSettingsHeading}>
          <h2 className={styles.speedhackSectionTitle}>{t('speedhack.speed_title')}</h2>
          <label className={styles.speedhackSwitch}>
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
                  commitSave({ speed: e.target.checked ? Math.max(min, Math.min(max, 2)) : 1 });
                }}
              />
              <span aria-hidden="true" />
            </span>
          </label>
        </div>

        <div className={styles.speedControlRow}>
          <label htmlFor="speedhackSpeedInput" className={styles.speedLabel}>
            {t('speedhack.speed_value')}
          </label>
          <div className={styles.speedDisplay}>
            <input
              id="speedhackSpeedInput"
              type="text"
              className={`v2-input ${styles.speedInputNumber}`}
              inputMode="decimal"
              autoComplete="off"
              value={speedText}
              aria-invalid={invalidInput || undefined}
              disabled={disabled || !mode || min === max}
              onChange={(e) => {
                const next = e.target.value;
                speedTextRef.current = next;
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
                  inputTimerRef.current = window.setTimeout(() => commitSave({ speed }), 500);
                }
              }}
              onBlur={() => {
                if (!saved || pending) return;
                const { speed, error } = parseInput(speedText);
                if (speed === undefined && !error) {
                  speedTextRef.current = String(saved.speed);
                  setSpeedText(speedTextRef.current);
                  setInvalidInput(false);
                  setFeedback({ message: '', kind: '' });
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  const { speed } = parseInput(speedText);
                  if (speed !== undefined) commitSave({ speed });
                }
              }}
            />
            <span className={styles.speedUnit} aria-hidden="true">
              x
            </span>
            <span className={styles.speedRange}>{saved ? t('speedhack.range', { min, max }) : ''}</span>
          </div>
        </div>

        <div>
          <p className={styles.speedRange}>{t('speedhack.save_hint')}</p>
          <p className={styles.speedhackFeedback} data-kind={feedback.kind} role="status">
            {feedback.message}
          </p>
        </div>
      </section>

      <section className={`v2-card ${styles.speedhackSection}`}>
        <div className={styles.speedhackSettingsHeading}>
          <h2 className={styles.speedhackSectionTitle}>{t('speedhack.hotkeys_title')}</h2>
        </div>
        <p className={styles.speedRange}>{t('speedhack.hotkeys_hint')}</p>

        <div className={styles.speedhackHotkeyList}>
          {hotkeyRows.map((row) => (
            <div key={row.field} className={styles.speedhackHotkeyRow}>
              <div className={styles.speedhackHotkeyMeta}>
                <span className={styles.speedhackHotkeyName}>{t(row.labelKey)}</span>
                <p className={styles.speedhackHotkeyDesc}>{t(row.descKey)}</p>
              </div>
              <div className={styles.speedhackHotkeyControl}>
                <KeyBindButton
                  id={row.id}
                  value={row.value}
                  prefix={row.prefix}
                  capturing={capturingField === row.field}
                  disabled={disabled || !mode}
                  clearDisabled={row.value === row.defaultValue}
                  captureText={t('speedhack.hotkey_capture')}
                  emptyText={row.defaultValue}
                  title={t('speedhack.hotkey_capture_tip')}
                  clearTitle={t('speedhack.hotkey_reset_title', { key: row.defaultValue })}
                  ariaLabel={t(row.labelKey)}
                  onToggleCapture={() =>
                    setCapturingField((cur) => (cur === row.field ? null : row.field))
                  }
                  onClear={() => commitSave({ [row.field]: row.defaultValue })}
                />
              </div>
            </div>
          ))}

          <div className={styles.speedhackHotkeyRow}>
            <div className={styles.speedhackHotkeyMeta}>
              <label htmlFor="speedhackToggleRestoresSwitch" className={styles.speedhackHotkeyName} id={toggleRestoresLabelId}>
                {t('speedhack.hotkey_toggle_restores')}
              </label>
              <p className={styles.speedhackHotkeyDesc}>{t('speedhack.hotkey_toggle_restores_desc')}</p>
            </div>
            <div className={styles.speedhackHotkeyControl}>
              <label className="v2-switch">
                <input
                  id="speedhackToggleRestoresSwitch"
                  type="checkbox"
                  aria-labelledby={toggleRestoresLabelId}
                  checked={controls.toggleRestoresSpeed}
                  disabled={disabled || !mode}
                  onChange={(e) => commitSave({ toggleRestoresSpeed: e.target.checked })}
                />
                <span aria-hidden="true" />
              </label>
            </div>
          </div>

          <div className={styles.speedhackHotkeyRow}>
            <div className={styles.speedhackHotkeyMeta}>
              <label htmlFor="speedhackUseNumpadSwitch" className={styles.speedhackHotkeyName} id={numpadLabelId}>
                {t('speedhack.hotkey_numpad')}
              </label>
              <p className={styles.speedhackHotkeyDesc}>{t('speedhack.hotkey_numpad_desc')}</p>
            </div>
            <div className={styles.speedhackHotkeyControl}>
              <label className="v2-switch">
                <input
                  id="speedhackUseNumpadSwitch"
                  type="checkbox"
                  aria-labelledby={numpadLabelId}
                  checked={controls.useNumpadKeys}
                  disabled={disabled || !mode}
                  onChange={(e) => commitSave({ useNumpadKeys: e.target.checked })}
                />
                <span aria-hidden="true" />
              </label>
            </div>
          </div>

          <div className={styles.speedhackHotkeyRow}>
            <div className={styles.speedhackHotkeyMeta}>
              <label htmlFor="speedhackStepInput" className={styles.speedhackHotkeyName}>
                {t('speedhack.hotkey_step')}
              </label>
              <p className={styles.speedhackHotkeyDesc}>{t('speedhack.hotkey_step_desc')}</p>
            </div>
            <div className={styles.speedhackHotkeyControl}>
              <input
                id="speedhackStepInput"
                type="text"
                className={`v2-input ${styles.speedInputNumber}`}
                inputMode="decimal"
                autoComplete="off"
                value={stepText}
                aria-invalid={invalidStepInput || undefined}
                disabled={disabled || !mode}
                onChange={(e) => {
                  const next = e.target.value;
                  stepTextRef.current = next;
                  setStepText(next);
                  window.clearTimeout(stepTimerRef.current);
                  if (!saved || pending) return;
                  const { step, error } = parseStepInput(next);
                  setInvalidStepInput(Boolean(error));
                  setFeedback({
                    message: error || (step === undefined ? t('speedhack.typing') : ''),
                    kind: error ? 'error' : '',
                  });
                  if (step !== undefined) {
                    stepTimerRef.current = window.setTimeout(() => commitSave({ speedStep: step }), 500);
                  }
                }}
                onBlur={() => {
                  if (!saved || pending) return;
                  const { step, error } = parseStepInput(stepText);
                  if (step === undefined && !error) {
                    const fallbackStep = String(normalizeControls(saved).speedStep);
                    stepTextRef.current = fallbackStep;
                    setStepText(fallbackStep);
                    setInvalidStepInput(false);
                    setFeedback({ message: '', kind: '' });
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    const { step } = parseStepInput(stepText);
                    if (step !== undefined) commitSave({ speedStep: step });
                  }
                }}
              />
              <span className={styles.speedUnit} aria-hidden="true">
                x
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
