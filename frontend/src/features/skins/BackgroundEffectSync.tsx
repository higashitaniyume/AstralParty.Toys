import { useEffect } from 'react';
import { post } from '@/bridge/host';
import { backgroundPendingUrl, backgroundUrl } from '@/bridge/virtualUrl';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { BG_UI_MIN, useSkinsStore } from './skinsStore';

const BLUR_PX_PER_UNIT = 0.24;
const FRAME_TIMEOUT_MS = 30000;

function extractMiddleFrame(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    let seekingMiddle = false;
    let settled = false;
    const finish = (fn: (v: never) => void, val: unknown) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      fn(val as never);
    };
    const timer = window.setTimeout(
      () => finish(reject, new Error('解码超时')),
      FRAME_TIMEOUT_MS,
    );
    const grab = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法创建画布');
        ctx.drawImage(video, 0, 0);
        finish(resolve, canvas.toDataURL('image/png'));
      } catch (e) {
        finish(reject, e);
      }
    };
    const seekToMiddle = () => {
      seekingMiddle = true;
      video.currentTime = video.duration / 2;
    };
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.preload = 'auto';
    video.onerror = () => finish(reject, new Error('无法解码这个 WebM'));
    video.onloadedmetadata = () => {
      if (!video.videoWidth) {
        finish(reject, new Error('这个文件里没有画面'));
        return;
      }
      if (Number.isFinite(video.duration) && video.duration > 0) seekToMiddle();
      else video.currentTime = 1e7;
    };
    video.onseeked = () => {
      if (seekingMiddle) return grab();
      if (Number.isFinite(video.duration) && video.duration > 0) seekToMiddle();
      else grab();
    };
    video.src = url;
  });
}

export function BackgroundEffectSync() {
  const { ts } = useI18n();
  const showToast = useAppStore((s) => s.showToast);

  const bgFile = useSkinsStore((s) => s.bgFile);
  const bgBlur = useSkinsStore((s) => s.bgBlur);
  const bgUi = useSkinsStore((s) => s.bgUi);
  const bgQueueLength = useSkinsStore((s) => s.bgQueue.length);
  const bgExtracting = useSkinsStore((s) => s.bgExtracting);

  // Sync CSS vars
  useEffect(() => {
    const style = document.documentElement.style;
    style.setProperty('--v2-bg-blur', `${bgBlur * BLUR_PX_PER_UNIT}px`);
    style.setProperty('--v2-ui', String(Math.max(BG_UI_MIN, bgUi) / 100));
  }, [bgBlur, bgUi]);

  // Preload and apply background image to #v2BgLayer + body.v2-has-bg
  useEffect(() => {
    const layer = document.getElementById('v2BgLayer');
    if (!layer) return;
    if (!bgFile) {
      document.body.classList.remove('v2-has-bg');
      layer.style.backgroundImage = '';
      return;
    }
    let cancelled = false;
    const url = backgroundUrl(bgFile);
    const img = new Image();
    img.onload = () => {
      if (cancelled || useSkinsStore.getState().bgFile !== bgFile) return;
      layer.style.backgroundImage = `url("${url}")`;
      document.body.classList.add('v2-has-bg');
    };
    img.onerror = () => {
      if (!cancelled && useSkinsStore.getState().bgFile === bgFile) {
        document.body.classList.remove('v2-has-bg');
      }
    };
    img.src = url;
    return () => {
      cancelled = true;
    };
  }, [bgFile]);

  // Process WebM pending frame extraction queue
  useEffect(() => {
    if (bgQueueLength === 0 || bgExtracting) return;
    let alive = true;
    (async () => {
      useSkinsStore.getState().setBgExtracting(true);
      try {
        while (alive) {
          const job = useSkinsStore.getState().shiftBgQueue();
          if (!job) break;
          try {
            const dataUrl = await extractMiddleFrame(backgroundPendingUrl(job.file));
            post({ type: 'backgroundSaveFrame', file: job.file, dataUrl });
          } catch (err) {
            post({ type: 'backgroundFrameFailed', file: job.file });
            const msg = err instanceof Error ? err.message : '未知原因';
            showToast(ts(`「${job.name}」提取失败：${msg}`));
          }
        }
      } finally {
        useSkinsStore.getState().setBgExtracting(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [bgQueueLength, bgExtracting, showToast, ts]);

  return null;
}
