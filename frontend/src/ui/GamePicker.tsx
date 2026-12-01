import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';

export function GamePicker({
  disabled = false,
  id,
  onManage,
}: {
  disabled?: boolean;
  id?: string;
  onManage?: () => void;
}) {
  const { ts } = useI18n();
  const gameProfiles = useAppStore((s) => s.gameProfiles);
  const navigate = useAppStore((s) => s.navigate);

  const profiles = gameProfiles?.profiles ?? [];
  const active = profiles.find((p) => p.active);

  return (
    <div className="v2-card v2-game-picker">
      <div className="v2-row">
        <span className="k">{ts('当前游戏')}</span>
        <select
          id={id}
          className="v2-select"
          aria-label={ts('选择当前正在操作的游戏')}
          disabled={!profiles.length || disabled}
          value={active?.id ?? ''}
          onChange={(e) => {
            if (e.target.value) post({ type: 'gameProfileSetActive', id: e.target.value });
          }}
        >
          {!profiles.length ? (
            <option value="">{ts('未添加游戏')}</option>
          ) : (
            <>
              {!active ? (
                <option value="" disabled>
                  {ts('请选择')}
                </option>
              ) : null}
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {`[${p.editionLabel || ''}] ${p.label}${p.directoryExists === false ? '（目录不存在）' : ''}`}
                </option>
              ))}
            </>
          )}
        </select>
        <span className="v mono v2-muted" title={active?.directory || ''}>
          {active?.directory || ''}
        </span>
        <button
          type="button"
          className="v2-btn ghost"
          onClick={() => (onManage ? onManage() : navigate('settings', { settingsTab: 'game' }))}
        >
          {ts('管理游戏目录…')}
        </button>
      </div>
    </div>
  );
}
