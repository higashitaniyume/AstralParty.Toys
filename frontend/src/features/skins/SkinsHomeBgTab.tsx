import { useEffect } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { ChevronDownIcon, InfoIcon, NavHomeIcon, PlayIcon, UploadIcon } from '@/ui/icons';
import { SkinsFrameHead } from './skinsHelpers';
import { useSkinsStore } from './skinsStore';
import styles from './SkinsAppearance.module.css';

const formatMb = (bytes?: number) => {
  const n = Number(bytes) || 0;
  return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
};

export function SkinsHomeBgTab({ onManageGames }: { onManageGames: () => void }) {
  const { ts } = useI18n();
  const asked = useSkinsStore((s) => s.homeBgAsked);
  const status = useSkinsStore((s) => s.homeBgStatus);
  const busy = useSkinsStore((s) => s.homeBgBusy);
  const busyMsg = useSkinsStore((s) => s.homeBgBusyMsg);
  const openExportMetaModal = useSkinsStore((s) => s.openExportMetaModal);

  useEffect(() => {
    if (!asked) {
      useSkinsStore.setState({ homeBgAsked: true });
      post({ type: 'homeBgGetStatus' });
    }
  }, [asked]);

  const s = status;
  const action = (
    <button
      type="button"
      className="v2-btn primary"
      disabled={busy || Boolean(s && !s.loaderInstalled)}
      onClick={() => post({ type: 'homeBgPickMedia' })}
    >
      <UploadIcon />
      {ts('选择图片 / 视频…')}
    </button>
  );

  if (!s) {
    return (
      <>
        <SkinsFrameHead onManageGames={onManageGames} action={action} />
        <div className="v2-card" style={{ padding: '16px 18px' }}>
          <div className="v2-skel v2-skel-block" style={{ width: '40%' }} />
        </div>
      </>
    );
  }

  if (!s.gameDirectory) {
    return (
      <>
        <SkinsFrameHead onManageGames={onManageGames} />
        <div className="v2-empty">{ts('还没有选择游戏目录')}</div>
      </>
    );
  }

  if (!s.loaderInstalled) {
    return (
      <>
        <SkinsFrameHead onManageGames={onManageGames} action={action} />
        <div className="v2-notice">
          <InfoIcon />
          <span style={{ flex: 1 }}>
            {ts('主页背景靠加载器里的模组实现，要先到「模组」页安装加载器')}
          </span>
        </div>
      </>
    );
  }

  const mode = s.mode;
  const what =
    mode === 'image'
      ? `${ts('图片')} · ${s.imageWidth}×${s.imageHeight}`
      : mode === 'video'
        ? `${ts('视频')} · ${s.videoFile || ''}${s.videoCodec ? ' · ' + s.videoCodec : ''} · ${formatMb(s.videoSize)}`
        : mode === 'none'
          ? ts('已启用，但还没有设置背景文件')
          : s.modInstalled
            ? ts('游戏默认（自定义背景已停用，之前的文件仍保留）')
            : ts('游戏默认');

  const pill =
    mode === 'image'
      ? { cls: 'v2-badge pink', text: ts('图片生效中') }
      : mode === 'video'
        ? { cls: 'v2-badge pink', text: ts('视频生效中') }
        : mode === 'none'
          ? { cls: 'v2-badge warn', text: ts('未设置') }
          : { cls: 'v2-badge off', text: ts('已停用') };

  return (
    <>
      <SkinsFrameHead onManageGames={onManageGames} action={action} />

      {mode === 'video' && s.videoProblem ? (
        <div className="v2-notice danger">
          <InfoIcon />
          <span style={{ flex: 1 }}>
            {ts(`现在的视频背景放不出来：${s.videoProblem}。`)}{' '}
            {s.installedVersion === s.bundledVersion
              ? ts('游戏里会在 10 秒左右后改用图片背景（没设置图片就是游戏默认背景）。')
              : ts('现在装的模组版本放不了时主页会一闪一闪；重新选一次背景，工具箱会换成修好这个问题的版本。')}{' '}
            {ts('重新选一个视频或换成图片就好')}
          </span>
        </div>
      ) : null}

      {s.gameRunning ? (
        <div className="v2-notice">
          <InfoIcon />
          <span style={{ flex: 1 }}>
            {ts('游戏正在运行：换图片回到主页就能看到；换视频、恢复默认要先关闭游戏')}
          </span>
        </div>
      ) : null}

      <div className={`v2-card ${styles.v2HomebgCard}`}>
        <div className={styles.v2HomebgStage}>
          <div className={styles.v2HomebgFrame}>
            {mode === 'image' || ((mode === 'off' || mode === 'none') && s.imagePreview) ? (
              <img
                src={s.imagePreview}
                alt=""
                className={mode === 'image' ? styles.v2HomebgImg : `${styles.v2HomebgImg} ${styles.isDim}`}
              />
            ) : mode === 'video' ? (
              <>
                {s.imagePreview ? (
                  <img src={s.imagePreview} alt="" className={`${styles.v2HomebgImg} ${styles.isBackdrop}`} />
                ) : null}
                <div className={styles.v2HomebgPlaceholder}>
                  <span className={styles.v2HomebgPlay}>
                    <PlayIcon size={20} />
                  </span>
                  <b>{s.videoFile || ts('视频背景')}</b>
                  <small>
                    {[s.videoCodec, formatMb(s.videoSize), ts('工具箱内不预览，游戏启动后静音循环播放')]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
              </>
            ) : (
              <div className={styles.v2HomebgPlaceholder}>
                <span className={styles.v2HomebgEmptyIcon}>
                  <NavHomeIcon size={24} />
                </span>
                <b>{ts('游戏默认背景')}</b>
                <small>{ts('点击右上角「选择图片 / 视频…」即可自定义主页背景')}</small>
              </div>
            )}
            <span className={`${pill.cls} ${styles.v2HomebgPill}`}>{pill.text}</span>
            {busy ? (
              <div className={styles.v2HomebgBusy} role="status" aria-live="polite">
                {busyMsg ? ts(busyMsg) : ts('处理中…')}
              </div>
            ) : null}
          </div>
        </div>

        <div className="v2-row">
          <span className="n">{ts('当前背景')}</span>
          <span className="d">{what}</span>
          {mode === 'image' || mode === 'video' ? (
            <span className="v2-badge">{mode === 'video' ? ts('视频优先') : ts('实时生效')}</span>
          ) : null}
        </div>
        <div className="v2-row">
          <span className="n">{ts('隐藏主题背景动画')}</span>
          <span className="d">{ts('换了背景后，盖住游戏主题自带的动态背景')}</span>
          <label className="v2-switch">
            <input
              type="checkbox"
              checked={Boolean(s.hideThemeVideo)}
              disabled={busy || !s.modInstalled}
              onChange={(e) => post({ type: 'homeBgSetHideTheme', hide: e.target.checked })}
            />
            <span />
          </label>
        </div>
      </div>

      <div className={`v2-card ${styles.v2HomebgNotes}`}>
        <div className={styles.v2HomebgNote}>
          <span className="v2-tag">{ts('图片')}</span>
          <span>
            {ts('支持 jpg、png、webp 等常见格式，会自动裁成 16:9 铺满屏幕；游戏开着也能直接换。')}
          </span>
        </div>
        <div className={styles.v2HomebgNote}>
          <span className="v2-tag">{ts('视频')}</span>
          <span>
            {ts('支持 H.264 编码的 mp4 或 VP8 编码的 webm（VP9 / AV1 / H.265 游戏放不了，选的时候会拦下）；静音循环播放，重启游戏后生效，设置了视频会优先使用视频。')}
          </span>
        </div>
      </div>

      <details className="v2-card">
        <summary>
          <div className="t">
            <b>{ts('更多')}</b>
            <small>{ts('导出背景包、恢复默认、模组文件夹')}</small>
          </div>
          <ChevronDownIcon />
        </summary>
        <div className="v2-adv">
          <div className="v2-row">
            <span className="n">{ts('导出主页背景包')}</span>
            <span className="d">{ts('打包当前图片 / 视频，并写入 resource.json 与许可证文件以便上传市场')}</span>
            <button
              type="button"
              className="v2-btn line"
              disabled={busy || (mode !== 'image' && mode !== 'video')}
              onClick={() => openExportMetaModal('home_background', 'custom_home_bg', ts('导出主页背景资源包'))}
            >
              {ts('导出 ZIP')}
            </button>
          </div>
          <div className="v2-row">
            <span className="n">{ts('恢复游戏默认背景')}</span>
            <span className="d">
              {ts('停用这个功能，重启游戏后生效；你设置的背景文件留着，下次再选就回来')}
            </span>
            <button
              type="button"
              className="v2-btn line"
              disabled={busy || mode === 'off'}
              onClick={() => post({ type: 'homeBgRestore' })}
            >
              {ts('恢复默认')}
            </button>
          </div>
          <div className="v2-row">
            <span className="n">{ts('打开模组文件夹')}</span>
            <span className="d">{ts('背景文件放在这里')}</span>
            <button
              type="button"
              className="v2-btn line"
              disabled={!s.modInstalled}
              onClick={() => post({ type: 'homeBgOpenFolder' })}
            >
              {ts('打开')}
            </button>
          </div>
          <div className="v2-row">
            <span className="n">{ts('关于')}</span>
            <span className="d">
              {ts(`由 TenkinMori 的「自定义主页背景」模组实现（${s.installedVersion || s.bundledVersion}，MIT 许可），源码 github.com/TenkinMori/astralparty-homebg-cesium。工具箱内置的是修改版（1.1.0.1）：游戏放不了的视频会自动退回图片背景，不再闪烁`)}
            </span>
          </div>
        </div>
      </details>
    </>
  );
}
