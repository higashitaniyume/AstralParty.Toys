import { useEffect, useId, useRef, useState } from 'react';
import { useAppStore } from '@/stores/appStore';
import { useI18n } from '@/i18n/context';
import { Dialog } from './Dialog';
import { TrashIcon } from './icons';

export function ConfirmDeleteDialog() {
  const { ts } = useI18n();
  const state = useAppStore((s) => s.confirmDelete);
  const closeConfirmDelete = useAppStore((s) => s.closeConfirmDelete);
  const [armed, setArmed] = useState(false);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!state.open) {
      setArmed(false);
      return;
    }
    setArmed(false);
    cancelBtnRef.current?.focus();
    const timer = window.setTimeout(() => setArmed(true), 500);
    return () => window.clearTimeout(timer);
  }, [state.open]);

  const handleConfirm = () => {
    const fn = state.onConfirm;
    closeConfirmDelete(false);
    fn?.();
  };

  return (
    <Dialog
      open={state.open}
      onClose={() => closeConfirmDelete(true)}
      closedby="any"
      size="narrow"
      labelledBy={titleId}
    >
      <div className="v2-confirm">
        <div className="v2-confirm-icon">
          <TrashIcon />
        </div>
        <div>
          <h1 id={titleId} className="v2-confirm-title">
            {ts(state.title)}
          </h1>
          <ul className="v2-confirm-lines">
            {state.lines.filter(Boolean).map((line, i) => (
              <li key={i}>{ts(line)}</li>
            ))}
          </ul>
        </div>
      </div>
      <div className="v2-modal-foot">
        <span className="v2-top-spacer" />
        <button
          ref={cancelBtnRef}
          type="button"
          className="v2-btn ghost"
          autoFocus
          onClick={() => closeConfirmDelete(true)}
        >
          {ts('取消')}
        </button>
        <button
          type="button"
          className="v2-btn danger-fill"
          disabled={!armed}
          onClick={handleConfirm}
        >
          <TrashIcon />
          {ts(state.okLabel)}
        </button>
      </div>
    </Dialog>
  );
}
