import { useTargetGuard } from '@/hooks/useTargetGuard';
import { useI18n } from '@/i18n/context';
import { PhoneIcon } from './icons';

export function TargetGuardNotice({ className = '' }: { className?: string }) {
  const { ts } = useI18n();
  const { isMobileTarget, target, switchToLocal } = useTargetGuard();

  if (!isMobileTarget || !target) return null;

  const deviceKind = target.deviceKind === 'ios' ? 'iOS' : 'Android';
  const statusText = target.online ? ts('已连接') : ts('离线');

  return (
    <div id="targetNotice" className={`v2-notice ${className}`.trim()}>
      <PhoneIcon />
      <span style={{ flex: 1, minWidth: 0 }}>
        {ts('当前操作目标为移动设备')}：{target.deviceLabel || target.targetId}（{deviceKind} · {statusText}）
        {!target.online ? ` — ${ts('请先连接设备或切回本机游戏目录')}` : ''}
      </span>
      <button type="button" className="v2-btn line" onClick={switchToLocal}>
        {ts('切回本机')}
      </button>
    </div>
  );
}
