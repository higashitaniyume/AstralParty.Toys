import { useEffect } from 'react';
import { post } from '@/bridge/host';
import { ChevronDownIcon, InfoIcon, NavHomeIcon, PlayIcon, UploadIcon } from '@/ui/icons';
import { SkinsFrameHead } from './skinsHelpers';
import { useSkinsStore } from './skinsStore';

const formatMb = (bytes?: number) => {
  const n = Number(bytes) || 0;
  return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
};

export function SkinsHomeBgTab({ onManageGames }: { onManageGames: () => void }) {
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
      选择图片 / 视频…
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
        <div className="v2-empty">还没有选择游戏目录</div>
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
            主页背景靠加载器里的模组实现，要先到「模组」页<b>安装加载器</b>
          </span>
        </div>
      </>
    );
  }

  const mode = s.mode;
  const what =
    mode === 'image'
      ? `图片 · ${s.imageWidth}×${s.imageHeight}`
      : mode === 'video'
        ? `视频 · ${s.videoFile || ''}${s.videoCodec ? ' · ' + s.videoCodec : ''} · ${formatMb(s.videoSize)}`
        : mode === 'none'
          ? '已启用，但还没有设置背景文件'
          : s.modInstalled
            ? '游戏默认（自定义背景已停用，之前的文件仍保留）'
            : '游戏默认';

  const pill =
    mode === 'image'
      ? { cls: 'v2-badge pink', text: '图片生效中' }
      : mode === 'video'
        ? { cls: 'v2-badge pink', text: '视频生效中' }
        : mode === 'none'
          ? { cls: 'v2-badge warn', text: '未设置' }
          : { cls: 'v2-badge off', text: '已停用' };

  return (
    <>
      <SkinsFrameHead onManageGames={onManageGames} action={action} />

      {mode === 'video' && s.videoProblem ? (
        <div className="v2-notice danger">
          <InfoIcon />
          <span style={{ flex: 1 }}>
            <b>现在的视频背景放不出来</b>：{s.videoProblem}。
            {s.installedVersion === s.bundledVersion
              ? '游戏里会在 10 秒左右后改用图片背景（没设置图片就是游戏默认背景）。'
              : '现在装的模组版本放不了时主页会一闪一闪；重新选一次背景，工具箱会换成修好这个问题的版本。'}
            重新选一个视频或换成图片就好
          </span>
        </div>
      ) : null}

      {s.gameRunning ? (
        <div className="v2-notice">
          <InfoIcon />
          <span style={{ flex: 1 }}>
            <b>游戏正在运行</b>：换图片回到主页就能看到；换视频、恢复默认要先关闭游戏
          </span>
        </div>
      ) : null}

      <div className="v2-card v2-homebg-card">
        <div className="v2-homebg-stage">
          <div className="v2-homebg-frame">
            {mode === 'image' || ((mode === 'off' || mode === 'none') && s.imagePreview) ? (
              <img
                src={s.imagePreview}
                alt=""
                className={mode === 'image' ? 'v2-homebg-img' : 'v2-homebg-img is-dim'}
              />
            ) : mode === 'video' ? (
              <>
                {s.imagePreview ? (
                  <img src={s.imagePreview} alt="" className="v2-homebg-img is-backdrop" />
                ) : null}
                <div className="v2-homebg-placeholder">
                  <span className="v2-homebg-play">
                    <PlayIcon size={20} />
                  </span>
                  <b>{s.videoFile || '视频背景'}</b>
                  <small>
                    {[s.videoCodec, formatMb(s.videoSize), '工具箱内不预览，游戏启动后静音循环播放']
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
              </>
            ) : (
              <div className="v2-homebg-placeholder">
                <span className="v2-homebg-empty-icon">
                  <NavHomeIcon size={24} />
                </span>
                <b>游戏默认背景</b>
                <small>点击右上角「选择图片 / 视频…」即可自定义主页背景</small>
              </div>
            )}
            <span className={`${pill.cls} v2-homebg-pill`}>{pill.text}</span>
            {busy ? (
              <div className="v2-homebg-busy" role="status" aria-live="polite">
                {busyMsg || '处理中…'}
              </div>
            ) : null}
          </div>
        </div>

        <div className="v2-row">
          <span className="n">当前背景</span>
          <span className="d">{what}</span>
          {mode === 'image' || mode === 'video' ? (
            <span className="v2-badge">{mode === 'video' ? '视频优先' : '实时生效'}</span>
          ) : null}
        </div>
        <div className="v2-row">
          <span className="n">隐藏主题背景动画</span>
          <span className="d">换了背景后，盖住游戏主题自带的动态背景</span>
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

      <div className="v2-card v2-homebg-notes">
        <div className="v2-homebg-note">
          <span className="v2-tag">图片</span>
          <span>
            支持 jpg、png、webp 等常见格式，会自动裁成 16:9 铺满屏幕；<b>游戏开着也能直接换</b>。
          </span>
        </div>
        <div className="v2-homebg-note">
          <span className="v2-tag">视频</span>
          <span>
            支持 <b>H.264 编码的 mp4</b> 或 VP8 编码的 webm（VP9 / AV1 / H.265 游戏放不了，选的时候会拦下）；静音循环播放，<b>重启游戏后生效</b>，设置了视频会优先使用视频。
          </span>
        </div>
      </div>

      <details className="v2-card">
        <summary>
          <div className="t">
            <b>更多</b>
            <small>导出背景包、恢复默认、模组文件夹</small>
          </div>
          <ChevronDownIcon />
        </summary>
        <div className="v2-adv">
          <div className="v2-row">
            <span className="n">导出主页背景包</span>
            <span className="d">打包当前图片 / 视频，并写入 resource.json 与许可证文件以便上传市场</span>
            <button
              type="button"
              className="v2-btn line"
              disabled={busy || (mode !== 'image' && mode !== 'video')}
              onClick={() => openExportMetaModal('home_background', 'custom_home_bg', '导出主页背景资源包')}
            >
              导出 ZIP
            </button>
          </div>
          <div className="v2-row">
            <span className="n">恢复游戏默认背景</span>
            <span className="d">
              停用这个功能，重启游戏后生效；你设置的背景文件留着，下次再选就回来
            </span>
            <button
              type="button"
              className="v2-btn line"
              disabled={busy || mode === 'off'}
              onClick={() => post({ type: 'homeBgRestore' })}
            >
              恢复默认
            </button>
          </div>
          <div className="v2-row">
            <span className="n">打开模组文件夹</span>
            <span className="d">背景文件放在这里</span>
            <button
              type="button"
              className="v2-btn line"
              disabled={!s.modInstalled}
              onClick={() => post({ type: 'homeBgOpenFolder' })}
            >
              打开
            </button>
          </div>
          <div className="v2-row">
            <span className="n">关于</span>
            <span className="d">
              由 TenkinMori 的「自定义主页背景」模组实现（
              {s.installedVersion || s.bundledVersion}，MIT 许可），源码
              github.com/TenkinMori/astralparty-homebg-cesium。工具箱内置的是修改版（1.1.0.1）：游戏放不了的视频会自动退回图片背景，不再闪烁
            </span>
          </div>
        </div>
      </details>
    </>
  );
}
