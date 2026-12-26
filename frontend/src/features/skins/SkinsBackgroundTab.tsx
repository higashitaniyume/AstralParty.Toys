import { useEffect } from 'react';
import { post } from '@/bridge/host';
import { backgroundUrl } from '@/bridge/virtualUrl';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { TrashIcon, UploadIcon } from '@/ui/icons';
import { SkinsFrameHead } from './skinsHelpers';
import { BG_DEFAULTS, BG_UI_MIN, useSkinsStore } from './skinsStore';
import styles from './SkinsAppearance.module.css';
import sharedStyles from './SkinsLayout.module.css';

export function SkinsBackgroundTab({ onManageGames }: { onManageGames: () => void }) {
  const { ts } = useI18n();
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);

  const bgFile = useSkinsStore((s) => s.bgFile);
  const bgBlur = useSkinsStore((s) => s.bgBlur);
  const bgUi = useSkinsStore((s) => s.bgUi);
  const bgItems = useSkinsStore((s) => s.bgItems);
  const bgExtracting = useSkinsStore((s) => s.bgExtracting);

  const setBgFile = useSkinsStore((s) => s.setBgFile);
  const setBgBlur = useSkinsStore((s) => s.setBgBlur);
  const setBgUi = useSkinsStore((s) => s.setBgUi);
  const resetBgSliders = useSkinsStore((s) => s.resetBgSliders);
  const saveBgToStorage = useSkinsStore((s) => s.saveBgToStorage);

  useEffect(() => {
    if (bgItems === null) {
      useSkinsStore.setState({ bgItems: [] });
      post({ type: 'backgroundList' });
    }
  }, [bgItems]);

  const removeItem = (file: string) => {
    const active = bgFile === file;
    openConfirmDelete({
      title: ts(`删除背景「${file}」？`),
      lines: [
        ts('只删除程序保存的这份副本，你的原文件不受影响'),
        ts('删除后不能从程序里找回，要用可以重新导入'),
        active ? ts('这是正在使用的背景，删除后恢复默认外观') : '',
      ].filter(Boolean),
      onConfirm: () => {
        if (active) setBgFile(null);
        post({ type: 'backgroundDelete', file });
      },
    });
  };

  return (
    <>
      <SkinsFrameHead
        showGamePicker={false}
        onManageGames={onManageGames}
        action={
          <button
            type="button"
            className="v2-btn primary"
            onClick={() => post({ type: 'backgroundImport' })}
          >
            <UploadIcon />
            {ts('导入图片')}
          </button>
        }
      />

      <div className="v2-card">
        <div className="v2-card-title">
          <span>{ts('效果')}</span>
          <button
            type="button"
            className="v2-btn ghost"
            disabled={bgBlur === BG_DEFAULTS.blur && bgUi === BG_DEFAULTS.ui}
            onClick={resetBgSliders}
          >
            {ts('重置')}
          </button>
        </div>
        <div className={`v2-row ${styles.v2BgSlider}`}>
          <span className="k">{ts('模糊度')}</span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={bgBlur}
            aria-label={ts('模糊度')}
            aria-valuetext={`${bgBlur}%`}
            disabled={!bgFile}
            onChange={(e) => setBgBlur(Number(e.target.value))}
            onPointerUp={saveBgToStorage}
            onKeyUp={saveBgToStorage}
          />
          <span className={styles.v2BgVal}>{bgBlur}</span>
        </div>
        <div className={`v2-row ${styles.v2BgSlider}`}>
          <span className="k">{ts('界面不透明度')}</span>
          <input
            type="range"
            min={BG_UI_MIN}
            max={100}
            step={1}
            value={bgUi}
            aria-label={ts('界面不透明度')}
            aria-valuetext={`${bgUi}%`}
            disabled={!bgFile}
            onChange={(e) => setBgUi(Number(e.target.value))}
            onPointerUp={saveBgToStorage}
            onKeyUp={saveBgToStorage}
          />
          <span className={styles.v2BgVal}>{bgUi}</span>
        </div>
        <p className="v2-muted" style={{ margin: 0, padding: '10px 18px 12px' }}>
          {ts('只改变这个工具的外观，不影响游戏。支持 PNG、JPG、WebP、BMP；WebM 动图会截取中间一帧存成图片。')}
        </p>
      </div>

      {bgExtracting ? <p className="v2-muted">{ts('正在截取 WebM 的画面…')}</p> : null}

      <div className={sharedStyles.v2Grid}>
        <div
          className={`v2-scheme ${sharedStyles.v2BgTile} ${bgFile ? '' : 'active'}`}
          role="button"
          tabIndex={0}
          onClick={() => setBgFile(null)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setBgFile(null);
            }
          }}
        >
          <div className={`${sharedStyles.thumb} ${sharedStyles.v2BgNone}`}>
            {bgFile ? null : <span className="v2-badge pink">{ts('使用中')}</span>}{ts('无背景')}
          </div>
          <div className={sharedStyles.info}>
            <b>{ts('默认外观')}</b>
          </div>
        </div>

        {(bgItems || []).map((it) => {
          const isUsing = bgFile === it.file;
          return (
            <div
              key={it.file}
              className={`v2-scheme ${sharedStyles.v2BgTile} ${isUsing ? 'active' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => setBgFile(it.file)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setBgFile(it.file);
                }
              }}
            >
              <div className={sharedStyles.thumb}>
                <img src={backgroundUrl(it.file)} alt="" loading="lazy" />
                {isUsing ? <span className="v2-badge pink">{ts('使用中')}</span> : null}
                <button
                  type="button"
                  className={`v2-icon-btn ${sharedStyles.v2BgDel}`}
                  title={ts('删除')}
                  aria-label={ts(`删除 ${it.name}`)}
                  onClick={(e) => {
                    e.stopPropagation();
                    removeItem(it.file);
                  }}
                >
                  <TrashIcon />
                </button>
              </div>
              <div className={sharedStyles.info}>
                <b title={it.name}>{it.name}</b>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
