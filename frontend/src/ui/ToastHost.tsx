import { useAppStore } from '@/stores/appStore';
import { useI18n } from '@/i18n/context';

export function ToastHost() {
  const { ts } = useI18n();
  const toast = useAppStore((s) => s.toast);

  return (
    <div
      id="toast"
      role="status"
      aria-live="polite"
      className={`toast-container${toast.visible ? ' show' : ''}`}
    >
      {ts(toast.message)}
    </div>
  );
}
