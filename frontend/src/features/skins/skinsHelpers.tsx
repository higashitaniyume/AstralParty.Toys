import { useEffect, useState, type ReactNode } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { Dialog } from '@/ui/Dialog';
import { GamePicker } from '@/ui/GamePicker';
import { ChevronRightIcon, CloseIcon } from '@/ui/icons';

export function fmtBytes(bytes?: number | null): string {
  const b = Number(bytes) || 0;
  if (!b) return '0 B';
  if (b >= 1073741824) return (b / 1073741824).toFixed(1) + ' GB';
  if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB';
  return Math.max(1, Math.round(b / 1024)) + ' KB';
}

export function fmtMinute(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function hue(str: string): number {
  let sum = 0;
  for (const ch of String(str)) {
    sum += ch.charCodeAt(0);
  }
  return sum % 360;
}

export function thumbBg(str: string): string {
  const h = hue(str);
  return `linear-gradient(135deg, hsl(${h},60%,45%), hsl(${(h + 50) % 360},55%,25%))`;
}

export const ID_RULE = {
  pattern: /^[A-Za-z0-9_-]+$/,
  hint: '只能用英文、数字、下划线和减号',
};

export function SkinsFrameHead({
  action,
  showGamePicker = true,
  gamePickerDisabled = false,
  onManageGames,
}: {
  action?: ReactNode;
  showGamePicker?: boolean;
  gamePickerDisabled?: boolean;
  onManageGames: () => void;
}) {
  const { ts } = useI18n();
  return (
    <>
      <div className="v2-head">
        <h1>{ts('自定义')}</h1>
        <span className="v2-top-spacer" />
        {action}
      </div>
      {showGamePicker ? (
        <GamePicker disabled={gamePickerDisabled} onManage={onManageGames} />
      ) : null}
    </>
  );
}

export function SkinsCrumb({
  name,
  onBack,
  middle,
}: {
  name: string;
  onBack: () => void;
  middle?: { label: string; onClick: () => void } | null;
}) {
  const { ts } = useI18n();
  return (
    <div className="v2-crumb">
      <button type="button" onClick={onBack}>
        {ts('自定义')}
      </button>
      <ChevronRightIcon />
      {middle ? (
        <>
          <button type="button" onClick={middle.onClick}>
            {ts(middle.label)}
          </button>
          <ChevronRightIcon />
        </>
      ) : null}
      <span className="cur">{ts(name)}</span>
    </div>
  );
}

export interface MetaFieldSpec {
  key: string;
  label: string;
  required?: boolean;
  value?: string;
  multiline?: boolean;
  pattern?: RegExp;
  hint?: string;
}

export function MetaFormModal({
  open,
  title,
  okLabel,
  fields,
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  okLabel: string;
  fields: MetaFieldSpec[];
  onClose: () => void;
  onSubmit: (values: Record<string, string>) => void;
}) {
  const { ts } = useI18n();
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const init: Record<string, string> = {};
    for (const f of fields) init[f.key] = f.value ?? '';
    setValues(init);
    setError('');
  }, [open, fields]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed: Record<string, string> = {};
    for (const f of fields) {
      trimmed[f.key] = (values[f.key] ?? '').trim();
    }
    const missing = fields.find((f) => f.required && !trimmed[f.key]);
    if (missing) {
      setError(ts(`请填写「${missing.label}」`));
      return;
    }
    const invalid = fields.find(
      (f) => f.pattern && trimmed[f.key] && !f.pattern.test(trimmed[f.key] ?? ''),
    );
    if (invalid) {
      setError(ts(`「${invalid.label}」${invalid.hint || '格式不正确'}`));
      return;
    }
    onClose();
    onSubmit(trimmed);
  };

  return (
    <Dialog open={open} onClose={onClose} label={ts(title)}>
      <form onSubmit={handleSubmit}>
        <div className="v2-modal-head">
          <b>{ts(title)}</b>
          <button type="button" className="v2-icon-btn" onClick={onClose} aria-label={ts('关闭')}>
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body v2-modal-form-body">
          {fields.map((f, idx) => (
            <div className="v2-field" key={f.key}>
              <label htmlFor={`v2sf_${f.key}`}>
                <span className="v2-field-title">
                  {ts(f.label)}
                  {f.required ? (
                    <span className="v2-field-req" aria-hidden="true">*</span>
                  ) : (
                    <span className="v2-muted" style={{ fontWeight: 400 }}>{ts('（可选）')}</span>
                  )}
                </span>
              </label>
              {f.hint ? <small>{ts(f.hint)}</small> : null}
              {f.multiline ? (
                <textarea
                  id={`v2sf_${f.key}`}
                  className="v2-textarea"
                  rows={2}
                  value={values[f.key] ?? ''}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  autoFocus={idx === 0}
                />
              ) : (
                <input
                  id={`v2sf_${f.key}`}
                  className="v2-input"
                  value={values[f.key] ?? ''}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  spellCheck={false}
                  autoFocus={idx === 0}
                />
              )}
            </div>
          ))}
          {error ? <p className="v2-field-error">{error}</p> : null}
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={onClose}>
            {ts('取消')}
          </button>
          <button type="submit" className="v2-btn primary">
            {ts(okLabel)}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function SkinsSkeletonGrid({ count = 6 }: { count?: number }) {
  return (
    <div className="v2-skel-grid" aria-hidden="true">
      {Array.from({ length: count }).map((_, idx) => (
        <div className="v2-skel-card" key={idx}>
          <div className="v2-skel v2-skel-thumb" />
          <div className="v2-skel-body">
            <div className="v2-skel v2-skel-block" style={{ width: '60%' }} />
            <div className="v2-skel v2-skel-block" style={{ width: '85%' }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function postGameRefreshForTab(tab: string) {
  if (tab === 'overview') post({ type: 'cpGetOverview' });
  else if (tab === 'cards' || tab === 'characters' || tab === 'audio') {
    post({ type: 'cpGetOverview' });
  } else if (tab === 'resource') post({ type: 'resourceModsStatus' });
  else if (tab === 'fonts') post({ type: 'systemFonts' });
}
