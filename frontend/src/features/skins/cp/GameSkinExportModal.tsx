import { useEffect, useMemo, useState } from 'react';
import { post } from '@/bridge/host';
import { Dialog } from '@/ui/Dialog';
import { CloseIcon, DownloadIcon } from '@/ui/icons';
import type { CpHeroScopeSummary } from '../cpTypes';
import sharedStyles from '../SkinsLayout.module.css';

export function GameSkinExportModal({
  open,
  onClose,
  packId,
  hero,
  selectedSkinItemId,
  defaultCacheDir,
}: {
  open: boolean;
  onClose: () => void;
  packId: string;
  hero: CpHeroScopeSummary;
  selectedSkinItemId: number;
  defaultCacheDir: string;
}) {
  const realSkins = useMemo(() => hero.skins.filter((s) => s.skinItemId > 0), [hero.skins]);
  const defaultSourceSkin = useMemo(() => {
    if (selectedSkinItemId > 0 && realSkins.some((s) => s.skinItemId === selectedSkinItemId)) {
      return selectedSkinItemId;
    }
    const baseId = 100000000 + hero.heroId * 1000 + 1;
    return realSkins.find((s) => s.skinItemId === baseId)?.skinItemId ?? realSkins[0]?.skinItemId ?? 0;
  }, [hero.heroId, realSkins, selectedSkinItemId]);

  const [sourceSkinItemId, setSourceSkinItemId] = useState<number>(defaultSourceSkin);
  const [mode, setMode] = useState<'pack' | 'folder'>('pack');
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [keepLooseFrames, setKeepLooseFrames] = useState(true);
  const [cacheDirectory, setCacheDirectory] = useState(defaultCacheDir);

  useEffect(() => {
    if (!open) return;
    setSourceSkinItemId(defaultSourceSkin);
    setCacheDirectory(defaultCacheDir);
  }, [open, defaultSourceSkin, defaultCacheDir]);

  const startExport = () => {
    post({
      type: 'cpExportGameCharacterSkin',
      packId,
      heroId: hero.heroId,
      skinItemId: selectedSkinItemId,
      sourceSkinItemId,
      mode,
      overwriteExisting,
      keepLooseFrames,
      cacheDirectory: cacheDirectory.trim(),
    });
    onClose();
  };

  return (
    <Dialog open={open} size="narrow" onClose={onClose} label="从游戏资源导出角色皮肤示例">
      <div className="v2-modal-head">
        <b>从游戏导出原版皮肤示例 · {hero.heroName}</b>
        <button type="button" className="v2-icon-btn" onClick={onClose} aria-label="关闭">
          <CloseIcon />
        </button>
      </div>

      <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label className={sharedStyles.cpField}>
          <span>提取来源皮肤（从本地安装目录与热更缓存读取）</span>
          <select
            className="v2-select"
            value={sourceSkinItemId}
            onChange={(e) => setSourceSkinItemId(Number(e.target.value))}
          >
            {realSkins.map((s) => (
              <option key={s.skinItemId} value={s.skinItemId}>
                {s.skinName} ({s.skinItemId})
              </option>
            ))}
          </select>
        </label>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span style={{ fontSize: 12.5, fontWeight: 600 }}>导出方式</span>
          <label className={`${sharedStyles.usmModeOption}${mode === 'pack' ? ' on' : ''}`}>
            <input
              type="radio"
              name="cpCharExportMode"
              checked={mode === 'pack'}
              onChange={() => setMode('pack')}
            />
            <div>
              <strong>直接导入当前内容包作为示例并修改（推荐）</strong>
              <div className="v2-muted" style={{ fontSize: 12 }}>
                自动提取立绘与全部动作（保留原版锚点、PPU 与帧率）并打包进当前内容包，可立即预览与二次修改。
              </div>
            </div>
          </label>
          <label className={`${sharedStyles.usmModeOption}${mode === 'folder' ? ' on' : ''}`}>
            <input
              type="radio"
              name="cpCharExportMode"
              checked={mode === 'folder'}
              onChange={() => setMode('folder')}
            />
            <div>
              <strong>仅导出参考示例文件夹</strong>
              <div className="v2-muted" style={{ fontSize: 12 }}>
                把立绘 PNG 与动作散帧导出到你选择的文件夹作为绘画参考，不改动当前内容包。
              </div>
            </div>
          </label>
        </div>

        {mode === 'pack' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label className={sharedStyles.cpTogglePill} style={{ justifyContent: 'space-between', width: '100%' }}>
              <span>同时保留散帧 PNG 到内容包 workspace/frames 目录</span>
              <input
                type="checkbox"
                checked={keepLooseFrames}
                onChange={(e) => setKeepLooseFrames(e.target.checked)}
              />
            </label>
            <label className={sharedStyles.cpTogglePill} style={{ justifyContent: 'space-between', width: '100%' }}>
              <span>覆盖该角色已存在的自定义立绘与动作</span>
              <input
                type="checkbox"
                checked={overwriteExisting}
                onChange={(e) => setOverwriteExisting(e.target.checked)}
              />
            </label>
          </div>
        ) : null}

        <label className={sharedStyles.cpField}>
          <span>热更新缓存目录（留空或保持默认即可）</span>
          <input
            type="text"
            className="v2-input"
            value={cacheDirectory}
            onChange={(e) => setCacheDirectory(e.target.value)}
            placeholder="默认自动检测 com.unity.addressables"
          />
        </label>

        <p className="v2-muted" style={{ margin: 0, fontSize: 12, lineHeight: 1.55 }}>
          如果提示未找到指定皮肤资源，请先在游戏内查看一次该角色皮肤触发热更新下载后再重试。
        </p>
      </div>

      <div className="v2-modal-foot">
        <span className="v2-top-spacer" />
        <button type="button" className="v2-btn ghost" onClick={onClose}>
          取消
        </button>
        <button type="button" className="v2-btn primary" onClick={startExport}>
          <DownloadIcon /> {mode === 'pack' ? '导出并导入内容包' : '选择文件夹并导出'}
        </button>
      </div>
    </Dialog>
  );
}
