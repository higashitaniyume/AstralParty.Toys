import { useEffect } from 'react';

export const UNITY_KEY_BY_CODE: Record<string, string> = {
  Backquote: 'BackQuote',
  Minus: 'Minus',
  Equal: 'Equals',
  Backspace: 'Backspace',
  Tab: 'Tab',
  CapsLock: 'CapsLock',
  Space: 'Space',
  Enter: 'Return',
  NumpadEnter: 'KeypadEnter',
  Escape: 'Escape',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  PrintScreen: 'Print',
  ScrollLock: 'ScrollLock',
  Pause: 'Pause',
  ArrowUp: 'UpArrow',
  ArrowDown: 'DownArrow',
  ArrowLeft: 'LeftArrow',
  ArrowRight: 'RightArrow',
  ShiftLeft: 'LeftShift',
  ShiftRight: 'RightShift',
  ControlLeft: 'LeftControl',
  ControlRight: 'RightControl',
  AltLeft: 'LeftAlt',
  AltRight: 'RightAlt',
  MetaLeft: 'LeftWindows',
  MetaRight: 'RightWindows',
  BracketLeft: 'LeftBracket',
  BracketRight: 'RightBracket',
  Backslash: 'Backslash',
  Semicolon: 'Semicolon',
  Quote: 'Quote',
  Comma: 'Comma',
  Period: 'Period',
  Slash: 'Slash',
  NumpadAdd: 'KeypadPlus',
  NumpadSubtract: 'KeypadMinus',
  NumpadMultiply: 'KeypadMultiply',
  NumpadDivide: 'KeypadDivide',
  NumpadDecimal: 'KeypadPeriod',
  NumLock: 'Numlock',
  ContextMenu: 'Menu',
};

export const UNITY_KEY_BY_MOUSE_BUTTON: Record<number, string> = {
  0: 'Mouse0',
  1: 'Mouse2',
  2: 'Mouse1',
  3: 'Mouse3',
  4: 'Mouse4',
};

export function unityKeyNameFromCode(code: string): string {
  if (!code) return '';
  if (UNITY_KEY_BY_CODE[code]) return UNITY_KEY_BY_CODE[code];
  let m = /^Key([A-Z])$/.exec(code);
  if (m?.[1]) return m[1];
  m = /^Digit([0-9])$/.exec(code);
  if (m?.[1]) return `Alpha${m[1]}`;
  m = /^F([1-9]|1[0-2])$/.exec(code);
  if (m) return code;
  m = /^Numpad([0-9])$/.exec(code);
  if (m?.[1]) return `Keypad${m[1]}`;
  return '';
}

export interface UnityKeyCaptureHandlers {
  onCapture: (keyName: string) => void;
  onCancel: () => void;
  onUnsupportedKey?: () => void;
  onUnsupportedMouse?: () => void;
}

/** Captures the next keyboard or mouse button into a Unity KeyCode name while `active` is true. */
export function useUnityKeyCapture(active: boolean, handlers: UnityKeyCaptureHandlers) {
  const { onCapture, onCancel, onUnsupportedKey, onUnsupportedMouse } = handlers;

  useEffect(() => {
    if (!active) return;

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.key === 'Escape' || e.code === 'Escape') {
        onCancel();
        return;
      }
      const name = unityKeyNameFromCode(e.code);
      if (!name) {
        onUnsupportedKey?.();
        return;
      }
      onCapture(name);
    };

    const onMouseDown = (e: MouseEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      const name = UNITY_KEY_BY_MOUSE_BUTTON[e.button];
      if (!name) {
        onUnsupportedMouse?.();
        return;
      }
      onCapture(name);
    };

    const swallow = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('mousedown', onMouseDown, true);
    document.addEventListener('mouseup', swallow, true);
    document.addEventListener('auxclick', swallow, true);
    document.addEventListener('click', swallow, true);
    document.addEventListener('contextmenu', swallow, true);

    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('mousedown', onMouseDown, true);
      document.removeEventListener('mouseup', swallow, true);
      document.removeEventListener('auxclick', swallow, true);
      document.removeEventListener('click', swallow, true);
      document.removeEventListener('contextmenu', swallow, true);
    };
  }, [active, onCapture, onCancel, onUnsupportedKey, onUnsupportedMouse]);
}

export interface KeyBindButtonProps {
  id?: string;
  value: string;
  capturing: boolean;
  onToggleCapture: () => void;
  onClear?: () => void;
  clearDisabled?: boolean;
  disabled?: boolean;
  prefix?: string;
  captureText: string;
  emptyText: string;
  title?: string;
  clearTitle?: string;
  clearSymbol?: string;
  ariaLabel?: string;
}

export function KeyBindButton({
  id,
  value,
  capturing,
  onToggleCapture,
  onClear,
  clearDisabled = false,
  disabled = false,
  prefix,
  captureText,
  emptyText,
  title,
  clearTitle,
  clearSymbol = '×',
  ariaLabel,
}: KeyBindButtonProps) {
  return (
    <div className="key-bind-group">
      {prefix ? <span className="key-modifier-tag">{prefix}</span> : null}
      <button
        id={id}
        type="button"
        className={`key-btn${capturing ? ' capturing' : ''}`}
        title={title}
        aria-label={ariaLabel}
        aria-pressed={capturing}
        disabled={disabled}
        onClick={onToggleCapture}
      >
        {capturing ? captureText : value || emptyText}
      </button>
      {onClear ? (
        <button
          type="button"
          className="key-clear"
          title={clearTitle}
          aria-label={clearTitle}
          disabled={disabled || clearDisabled}
          onClick={onClear}
        >
          {clearSymbol}
        </button>
      ) : null}
    </div>
  );
}
