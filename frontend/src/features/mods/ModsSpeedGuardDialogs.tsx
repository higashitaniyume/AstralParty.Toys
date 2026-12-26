import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import { InfoIcon } from '@/ui/icons';
import type { ExtendedMod, ModRow } from './modList';

export interface SpeedBatchDialogState {
  fileNames: string[];
  enabled: boolean;
  mode: 'toggle' | 'delete';
}

export function ModsSpeedGuardDialogs({
  baseSpeed,
  speedMod,
  byFile,
  speedOffTarget,
  onCloseSpeedOff,
  speedBatchDialog,
  onCloseSpeedBatch,
  onClearSelection,
}: {
  baseSpeed: number;
  speedMod: ExtendedMod | null;
  byFile: Map<string, ModRow>;
  speedOffTarget: ExtendedMod | null;
  onCloseSpeedOff: () => void;
  speedBatchDialog: SpeedBatchDialogState | null;
  onCloseSpeedBatch: () => void;
  onClearSelection: () => void;
}) {
  const { ts } = useI18n();
  const showToast = useAppStore((s) => s.showToast);

  return (
    <>
      <Dialog
        open={Boolean(speedOffTarget)}
        onClose={onCloseSpeedOff}
        closedby="any"
        size="narrow"
        label={ts('停用变速模组')}
      >
        <div className="v2-confirm">
          <div className="v2-confirm-icon" style={{ background: 'rgba(250,204,21,.12)', color: 'var(--gp-gold)' }}>
            <InfoIcon />
          </div>
          <div>
            <b className="v2-confirm-title">
              关掉「{speedOffTarget?.displayName || speedOffTarget?.name || 'SpeedHackMod'}」模组？
            </b>
            <ul className="v2-confirm-lines">
              <li>
                现在的启动倍速是 <b>{baseSpeed}x</b>
              </li>
              <li>
                Delete、Alt+= / Alt+- 这些热键都由这个模组提供，关掉后
                <b>游戏会一直以 {baseSpeed}x 运行，没法切回 1.0x</b>
              </li>
            </ul>
          </div>
        </div>
        <div className="v2-modal-foot">
          <button type="button" className="v2-btn ghost" onClick={onCloseSpeedOff}>
            {ts('取消')}
          </button>
          <span className="v2-top-spacer" />
          <button
            type="button"
            className="v2-btn line"
            onClick={() => {
              const target = speedOffTarget;
              onCloseSpeedOff();
              if (target) post({ type: 'modToggle', fileName: target.fileName, enabled: false });
            }}
          >
            {ts('只关模组')}
          </button>
          <button
            type="button"
            className="v2-btn primary"
            onClick={() => {
              const target = speedOffTarget;
              onCloseSpeedOff();
              post({ type: 'modSaveSpeedhack', speedhackBaseSpeed: 1.0 });
              if (target) post({ type: 'modToggle', fileName: target.fileName, enabled: false });
            }}
          >
            {ts('关模组，并把倍速改回 1.0x')}
          </button>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(speedBatchDialog)}
        onClose={onCloseSpeedBatch}
        closedby="any"
        size="narrow"
        label={ts('确认批量操作')}
      >
        {speedBatchDialog ? (
          <>
            <div className="v2-confirm">
              <div className="v2-confirm-icon" style={{ background: 'rgba(250,204,21,.12)', color: 'var(--gp-gold)' }}>
                <InfoIcon />
              </div>
              <div>
                <b className="v2-confirm-title">
                  {speedBatchDialog.mode === 'delete' ? ts('删除') : ts('禁用')}{' '}
                  {speedBatchDialog.fileNames.length} 个模组？
                </b>
                <ul className="v2-confirm-lines">
                  <li>
                    {speedBatchDialog.fileNames
                      .slice(0, 8)
                      .map((f) => {
                        const mod = byFile.get(f)?.mod;
                        return mod?.displayName || mod?.name || f;
                      })
                      .join('、')}
                    {speedBatchDialog.fileNames.length > 8
                      ? ` 等 ${speedBatchDialog.fileNames.length} 个`
                      : ''}
                  </li>
                  <li>
                    现在的启动倍速是 <b>{baseSpeed}x</b>，
                    {speedMod?.displayName || speedMod?.name || 'SpeedHackMod'} 是切回 1.0x 的热键，
                    {speedBatchDialog.mode === 'delete' ? '删掉后' : '关掉后'}
                    <b>游戏会一直以 {baseSpeed}x 运行，没法切回 1.0x</b>
                  </li>
                </ul>
              </div>
            </div>
            <div className="v2-modal-foot">
              <button type="button" className="v2-btn ghost" onClick={onCloseSpeedBatch}>
                {ts('取消')}
              </button>
              <span className="v2-top-spacer" />
              <button
                type="button"
                className="v2-btn line"
                onClick={() => {
                  const rest = speedBatchDialog.fileNames.filter((f) => f !== speedMod?.fileName);
                  const { mode, enabled } = speedBatchDialog;
                  onCloseSpeedBatch();
                  if (!rest.length) {
                    showToast(ts('已跳过「变速」模组，其余没有可操作的模组'));
                    return;
                  }
                  if (mode === 'delete') post({ type: 'modDeleteBatch', fileNames: rest });
                  else post({ type: 'modToggleBatch', fileNames: rest, enabled });
                  onClearSelection();
                }}
              >
                {ts('跳过变速模组，其他照常')}
              </button>
              <button
                type="button"
                className="v2-btn primary"
                onClick={() => {
                  const { fileNames, mode, enabled } = speedBatchDialog;
                  onCloseSpeedBatch();
                  post({ type: 'modSaveSpeedhack', speedhackBaseSpeed: 1.0 });
                  if (mode === 'delete') post({ type: 'modDeleteBatch', fileNames });
                  else post({ type: 'modToggleBatch', fileNames, enabled });
                  onClearSelection();
                }}
              >
                同时把倍速改回 1.0x 并全部{speedBatchDialog.mode === 'delete' ? ts('删除') : ts('禁用')}
              </button>
            </div>
          </>
        ) : null}
      </Dialog>
    </>
  );
}
