import { useEffect, useState } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { ProgressBar } from '@/ui/ProgressBar';
import {
  DownloadIcon,
  ExternalLinkIcon,
  FilmIcon,
  FolderIcon,
  RefreshIcon,
  TrashIcon,
} from '@/ui/icons';
import { useSettingsStore } from './settingsStore';
import styles from './SettingsPage.module.css';

const SOURCE_LABELS: Record<string, string> = {
  custom: '手动指定',
  env: '环境变量 ASTRAL_FFMPEG_PATH',
  app_tools: '程序旁 tools 目录',
  toys_tools: '工具箱内置目录',
  sibling: '与 ffmpeg 同目录',
  path: '系统 PATH',
  none: '未检测到',
};

function fmtSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return mb >= 100 ? `${mb.toFixed(0)} MB` : `${mb.toFixed(1)} MB`;
}

function fmtSpeed(bps: number): string {
  if (!bps || bps <= 0) return '';
  if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
  return `${Math.round(bps / 1024)} KB/s`;
}

export function SettingsMediaTab() {
  const { ts } = useI18n();
  const status = useSettingsStore((s) => s.mediaTools);
  const loading = useSettingsStore((s) => s.mediaToolsLoading);
  const download = useSettingsStore((s) => s.mediaToolsDownload);
  const requestStatus = useSettingsStore((s) => s.requestMediaToolsStatus);

  const [ffmpegInput, setFfmpegInput] = useState('');
  const [ffprobeInput, setFfprobeInput] = useState('');

  useEffect(() => {
    if (!status && !loading) {
      requestStatus();
    }
  }, [status, loading, requestStatus]);

  useEffect(() => {
    if (status) {
      setFfmpegInput(status.configuredFfmpegPath ?? '');
      setFfprobeInput(status.configuredFfprobePath ?? '');
    }
  }, [status?.configuredFfmpegPath, status?.configuredFfprobePath]);

  const downloading = Boolean(download?.active);

  const openUrl = (url: string) => {
    if (!url) return;
    post({ type: 'openBrowser', url });
  };

  const dirty =
    status !== null &&
    (ffmpegInput.trim() !== (status.configuredFfmpegPath ?? '') ||
      ffprobeInput.trim() !== (status.configuredFfprobePath ?? ''));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* 状态总览 */}
      <div className="v2-card">
        <div className="v2-card-title">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <FilmIcon />
            {ts('FFmpeg 媒体转码工具')}
          </span>
          <span style={{ display: 'inline-flex', gap: 6 }}>
            <button
              type="button"
              className="v2-btn ghost"
              disabled={loading || downloading}
              onClick={requestStatus}
            >
              <RefreshIcon /> {loading ? ts('检测中…') : ts('重新检测')}
            </button>
            <button
              type="button"
              className="v2-btn ghost"
              onClick={() => post({ type: 'mediaToolsOpenFolder' })}
            >
              <FolderIcon /> {ts('打开目录')}
            </button>
          </span>
        </div>

        <p className={`v2-muted ${styles.v2SidebarHint}`}>
          {ts('动态卡面、技能演出等 .usm 视频转换以及 GIF / 视频裁剪功能依赖本地 FFmpeg。你可以直接一键自动下载，或手动指定本机已安装的 ffmpeg.exe 路径。')}
        </p>

        <div className="v2-row">
          <span className="k">{ts('FFmpeg 状态')}</span>
          <span className="v" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            {loading && !status ? (
              <span className="v2-muted">{ts('正在检测…')}</span>
            ) : status?.ffmpegReady ? (
              <>
                <span className="v2-tag green">{ts('已就绪')}</span>
                <span className="v2-tag">{ts(SOURCE_LABELS[status.ffmpegSource] ?? status.ffmpegSource)}</span>
                {status.ffmpegVersion ? (
                  <code style={{ fontSize: 12 }}>{status.ffmpegVersion}</code>
                ) : null}
                {status.hasMpeg1Encoder ? (
                  <span className="v2-tag blue">{ts('支持 USM (mpeg1video)')}</span>
                ) : (
                  <span className="v2-tag warn">{ts('缺少 mpeg1video 编码器')}</span>
                )}
              </>
            ) : (
              <>
                <span className="v2-tag warn">{ts('未就绪')}</span>
                <span className="v2-muted" style={{ fontSize: 12.5 }}>
                  {status?.ffmpegError ? ts(status.ffmpegError) : ts('尚未找到可用的 ffmpeg.exe')}
                </span>
              </>
            )}
          </span>
        </div>

        {status?.resolvedFfmpegPath ? (
          <div className="v2-row">
            <span className="k">{ts('当前生效路径')}</span>
            <span className="v">
              <code style={{ fontSize: 12, wordBreak: 'break-all' }}>{status.resolvedFfmpegPath}</code>
            </span>
          </div>
        ) : null}

        <div className="v2-row">
          <span className="k">{ts('FFprobe 状态')}</span>
          <span className="v" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            {status?.ffprobeReady ? (
              <>
                <span className="v2-tag green">{ts('已就绪')}</span>
                <span className="v2-tag">{ts(SOURCE_LABELS[status.ffprobeSource] ?? status.ffprobeSource)}</span>
                {status.ffprobeVersion ? (
                  <code style={{ fontSize: 12 }}>{status.ffprobeVersion}</code>
                ) : null}
              </>
            ) : (
              <span className="v2-muted" style={{ fontSize: 12.5 }}>
                {ts('可选组件（未检测到时自动回退由 FFmpeg 探测视频时长与分辨率）')}
              </span>
            )}
          </span>
        </div>

        {/* 一键下载区域 + 实时进度条 */}
        <div className={styles.v2MediaCardBody}>
          <div className={styles.v2MediaDlBox}>
            <div className={styles.v2MediaDlHead}>
              <div>
                <strong style={{ fontSize: 13 }}>{ts('一键自动下载 FFmpeg（Windows 64 位）')}</strong>
                <p className="v2-muted" style={{ fontSize: 12, margin: '4px 0 0' }}>
                  {ts('自动使用「网络」设置中的 GitHub 镜像加速（失败自动回退直连），同时提取 ffmpeg.exe 与 ffprobe.exe 到工具箱目录。')}
                </p>
              </div>
              {downloading ? (
                <button
                  type="button"
                  className="v2-btn line"
                  onClick={() => post({ type: 'mediaToolsCancelDownload' })}
                >
                  {ts('取消下载')}
                </button>
              ) : (
                <button
                  type="button"
                  className="v2-btn primary"
                  disabled={loading}
                  onClick={() => post({ type: 'mediaToolsDownloadFfmpeg' })}
                >
                  <DownloadIcon /> {status?.ffmpegReady ? ts('重新下载 / 更新 FFmpeg') : ts('一键下载 FFmpeg')}
                </button>
              )}
            </div>

            {downloading && download ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} role="status" aria-live="polite">
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, gap: 8 }}>
                  <span>{download.message ? ts(download.message) : ts('正在下载 FFmpeg…')}</span>
                  <span className="v2-muted" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {download.totalBytes > 0
                      ? `${fmtSize(download.downloadedBytes)} / ${fmtSize(download.totalBytes)}`
                      : download.downloadedBytes > 0
                        ? fmtSize(download.downloadedBytes)
                        : ''}
                    {download.bytesPerSecond > 0 ? ` · ${fmtSpeed(download.bytesPerSecond)}` : ''}
                    {typeof download.percent === 'number' ? ` · ${download.percent}%` : ''}
                  </span>
                </div>
                <ProgressBar value={download.percent} label={ts('FFmpeg 下载进度')} />
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* 手动指定可执行文件路径 */}
      <div className="v2-card">
        <div className="v2-card-title">
          <span>{ts('手动指定路径')}</span>
          {status && (status.configuredFfmpegPath || status.configuredFfprobePath) ? (
            <button
              type="button"
              className="v2-btn ghost"
              disabled={downloading}
              onClick={() => post({ type: 'mediaToolsClearPaths' })}
            >
              <TrashIcon /> {ts('恢复自动检测')}
            </button>
          ) : null}
        </div>

        <div className={styles.v2MediaCardBody}>
          <div className={styles.v2MediaField}>
            <label htmlFor="mediaFfmpegPath">
              {ts('ffmpeg.exe 路径（可填可执行文件或包含它的 bin 目录）')}
            </label>
            <div className={styles.v2MediaInputRow}>
              <input
                id="mediaFfmpegPath"
                type="text"
                className="v2-input"
                placeholder={ts('留空则自动检测环境变量、tools 目录或系统 PATH')}
                value={ffmpegInput}
                onChange={(e) => setFfmpegInput(e.target.value)}
              />
              <button
                type="button"
                className="v2-btn line"
                disabled={downloading}
                onClick={() => post({ type: 'mediaToolsPickExe', kind: 'ffmpeg' })}
              >
                <FolderIcon /> {ts('浏览…')}
              </button>
            </div>
          </div>

          <div className={styles.v2MediaField}>
            <label htmlFor="mediaFfprobePath">
              {ts('ffprobe.exe 路径（可选，留空自动从 ffmpeg 同目录识别）')}
            </label>
            <div className={styles.v2MediaInputRow}>
              <input
                id="mediaFfprobePath"
                type="text"
                className="v2-input"
                placeholder={ts('自动跟随 ffmpeg.exe 所在目录')}
                value={ffprobeInput}
                onChange={(e) => setFfprobeInput(e.target.value)}
              />
              <button
                type="button"
                className="v2-btn line"
                disabled={downloading}
                onClick={() => post({ type: 'mediaToolsPickExe', kind: 'ffprobe' })}
              >
                <FolderIcon /> {ts('浏览…')}
              </button>
            </div>
          </div>

          <div className={styles.v2MediaActionsRow}>
            <button
              type="button"
              className="v2-btn primary"
              disabled={!dirty || downloading}
              onClick={() =>
                post({
                  type: 'mediaToolsSavePaths',
                  ffmpegPath: ffmpegInput.trim(),
                  ffprobePath: ffprobeInput.trim(),
                })
              }
            >
              {ts('保存并检测')}
            </button>
          </div>
        </div>
      </div>

      {/* 手动下载引导 */}
      <div className="v2-card">
        <div className="v2-card-title">
          <span>{ts('手动下载引导')}</span>
        </div>
        <div className={styles.v2MediaCardBody}>
          <p className="v2-muted" style={{ fontSize: 12.5, margin: 0, lineHeight: 1.6 }}>
            {ts('如果你习惯自行管理 FFmpeg，可从下方任意官方推荐来源下载 Windows 64 位压缩包，解压后将 bin\\ffmpeg.exe 指定到上方路径即可：')}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => openUrl(status?.officialDownloadUrl || 'https://ffmpeg.org/download.html')}
            >
              <ExternalLinkIcon /> {ts('FFmpeg 官网下载页')}
            </button>
            <button
              type="button"
              className="v2-btn line"
              onClick={() =>
                openUrl(status?.windowsBuildsUrl || 'https://github.com/BtbN/FFmpeg-Builds/releases')
              }
            >
              <ExternalLinkIcon /> {ts('BtbN Windows 预编译包 (GitHub)')}
            </button>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => openUrl(status?.gyanBuildsUrl || 'https://www.gyan.dev/ffmpeg/builds/')}
            >
              <ExternalLinkIcon /> {ts('Gyan.dev Windows 构建版')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
