import { useEffect } from 'react';
import { post } from '@/bridge/host';
import { useAppStore } from '@/stores/appStore';
import { ChevronDownIcon, InfoIcon, PlayIcon, UploadIcon } from '@/ui/icons';
import { SkinsFrameHead } from './skinsHelpers';
import { useSkinsStore } from './skinsStore';

const formatMb = (bytes?: number) => {
  const n = Number(bytes) || 0;
  return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
};

export function SkinsHomeBgTab({ onManageGames }: { onManageGames: () => void }) {
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);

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
      onClick={() => {
        if (s?.mode !== 'video') {
          post({ type: 'homeBgPickImage' });
          return;
        }
        openConfirmDelete({
          title: '换成图片？',
          okLabel: '换成图片',
          lines: [
            `会删除模组文件夹里现在的视频背景（${s.videoFile || ''}），否则游戏会一直先用视频`,
            '你当初选的那个原视频文件不受影响，想换回来再选一次就行',
            s.gameRunning ? '游戏正在运行时删不掉视频，要先关闭游戏' : '',
          ].filter(Boolean),
          onConfirm: () => post({ type: 'homeBgPickImage' }),
        });
      }}
    >
      <UploadIcon />
      选择图片…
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
          ? '已启用，但还没有设置背景'
          : s.modInstalled
            ? '游戏默认（自定义背景已关闭，之前的文件还留着）'
            : '游戏默认';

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

      <div className="v2-card" style={{ overflow: 'hidden' }}>
        <div style={{ background: 'var(--v2-well)', padding: 12 }}>
          <div
            style={{
              aspectRatio: '16 / 9',
              width: 'min(100%, 560px)',
              margin: '0 auto',
              borderRadius: 8,
              overflow: 'hidden',
              background: 'var(--v2-panel-2)',
              position: 'relative',
            }}
          >
            {mode === 'image' || ((mode === 'off' || mode === 'none') && s.imagePreview) ? (
              <img
                src={s.imagePreview}
                alt=""
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  display: 'block',
                  ...(mode === 'image' ? {} : { opacity: 0.35, filter: 'grayscale(1)' }),
                }}
              />
            ) : (
              <div
                style={{
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  color: 'var(--gp-text-muted)',
                }}
              >
                {mode === 'video' ? (
                  <>
                    <span style={{ display: 'block', width: 36, height: 36 }}>
                      <PlayIcon />
                    </span>
                    <span>视频背景（工具箱里不能预览）</span>
                  </>
                ) : (
                  <span>游戏默认背景</span>
                )}
              </div>
            )}
            {busy ? (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'rgba(0,0,0,.45)',
                  color: '#fff',
                }}
              >
                {busyMsg || '处理中…'}
              </div>
            ) : null}
          </div>
        </div>
        <div className="v2-row">
          <span className="n">当前</span>
          <span className="d">{what}</span>
          <button
            type="button"
            className="v2-btn line"
            disabled={busy}
            onClick={() => post({ type: 'homeBgPickVideo' })}
          >
            选择视频…
          </button>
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

      <ul className="v2-confirm-lines" style={{ margin: '0 0 14px' }}>
        <li>
          图片：jpg、png、webp 等都可以，会自动裁成 16:9（游戏会把背景铺满屏幕），游戏开着也能换
        </li>
        <li>
          视频：<b>H.264 编码的 mp4</b>（最常见）或 VP8 编码的 webm；VP9 / AV1 / H.265
          游戏放不了，选的时候会拦下。静音循环播放，<b>重启游戏后生效</b>；设置了视频就优先用视频
        </li>
      </ul>

      <details className="v2-card">
        <summary>
          <div className="t">
            <b>更多</b>
            <small>恢复默认、模组文件夹</small>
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
