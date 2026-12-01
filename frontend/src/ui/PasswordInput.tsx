import { forwardRef, useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useI18n } from '@/i18n/context';

export interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  wrapperClassName?: string;
}

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  function PasswordInput({ className, wrapperClassName, disabled, ...rest }, ref) {
    const { ts } = useI18n();
    const [visible, setVisible] = useState(false);

    const toggleLabel = visible ? ts('隐藏密码') : ts('显示密码');

    return (
      <div className={`ui-password-wrap${wrapperClassName ? ` ${wrapperClassName}` : ''}`}>
        <input
          ref={ref}
          type={visible ? 'text' : 'password'}
          className={className}
          disabled={disabled}
          {...rest}
        />
        <button
          type="button"
          className="ui-password-toggle"
          aria-pressed={visible}
          aria-label={toggleLabel}
          title={toggleLabel}
          disabled={disabled}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </button>
      </div>
    );
  },
);
