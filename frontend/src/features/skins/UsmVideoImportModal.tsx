import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Cropper, { type Area, type Point } from 'react-easy-crop';
import * as Slider from '@radix-ui/react-slider';
import { post } from '@/bridge/host';
import { useAppStore } from '@/stores/appStore';
import { useSettingsStore } from '@/features/settings/settingsStore';
import { Dialog } from '@/ui/Dialog';
import { NumberInput } from '@/ui/NumberInput';
import { ProgressBar } from '@/ui/ProgressBar';
import {
  CloseIcon,
  DownloadIcon,
  FilmIcon,
  NavSettingsIcon,
  PlayIcon,
  StopIcon,
} from '@/ui/icons';
import type { UsmCropOpenPayload } from './cpTypes';
import { fmtBytes } from './skinsHelpers';
import { useSkinsStore } from './skinsStore';
import styles from './SkinsUsmCrop.module.css';
import sharedStyles from './SkinsLayout.module.css';

type CardVideoPresetKey = 'normal' | 'full_hd' | 'full_compact';

const CARD_VIDEO_PRESETS: Record<
  CardVideoPresetKey,
  { label: string; desc: string; width: number; height: number; fullCard: boolean }
> = {
  normal: {
    label: '普通卡面',
    desc: '404 × 400（标准手牌窗口）',
    width: 404,
    height: 400,
    fullCard: false,
  },
  full_hd: {
    label: '全图卡面（原版高清）',
    desc: '880 × 1205（与游戏原生一致）',
    width: 880,
    height: 1205,
    fullCard: true,
  },
  full_compact: {
    label: '全图卡面（轻量）',
    desc: '592 × 810（体积更小）',
    width: 592,
    height: 810,
    fullCard: true,
  },
};

const GENERIC_PRESETS: ReadonlyArray<{ id: string; label: string; width: number; height: number }> = [
  { id: '16x9_hd', label: '16:9 (1280×720)', width: 1280, height: 720 },
  { id: '16x9_fhd', label: '16:9 高清 (1920×1080)', width: 1920, height: 1080 },
  { id: 'skill', label: '技能演出 (1500×1080)', width: 1500, height: 1080 },
  { id: 'card_normal', label: '普通卡面 (404×400)', width: 404, height: 400 },
  { id: 'card_full', label: '全图卡面 (880×1205)', width: 880, height: 1205 },
  { id: 'square', label: '1:1 正方形 (512×512)', width: 512, height: 512 },
];

const STAGES = [
  { key: 'prepare', label: '准备参数' },
  { key: 'encode', label: 'FFmpeg 转码' },
  { key: 'mux', label: '封装 USM' },
  { key: 'finalize', label: '写入内容包' },
] as const;

function fmtSec(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  return mins > 0 ? `${mins}:${rem.toFixed(1).padStart(4, '0')}` : `${rem.toFixed(1)}s`;
}

function align16(v: number): number {
  const c = Math.min(1920, Math.max(32, Math.round(v)));
  return Math.ceil(c / 16) * 16;
}

function DirectUsmModal({ payload }: { payload: UsmCropOpenPayload }) {
  const close = useSkinsStore((s) => s.closeUsmCropModal);
  const [fullCard, setFullCard] = useState(Boolean(payload.defaultFullCard));

  return (
    <Dialog open size="narrow" onClose={close} label="绑定已有 .usm 动态卡面">
      <div className="v2-modal-head">
        <b>绑定已有 .usm 动态卡面</b>
        <button type="button" className="v2-icon-btn" onClick={close} aria-label="关闭">
          <CloseIcon />
        </button>
      </div>
      <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="v2-card" style={{ padding: '10px 12px', fontSize: 12.5 }}>
          <div>
            <strong>{payload.fileName}</strong>{' '}
            <span className="v2-muted">({fmtBytes(payload.fileSizeBytes)})</span>
          </div>
          <div className="v2-muted" style={{ marginTop: 4 }}>
            目标：{payload.targetLabel} · 已通过 CRI USM 格式校验
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span style={{ fontSize: 12.5, fontWeight: 600 }}>显示方式</span>
          <label className={`${sharedStyles.usmModeOption}${!fullCard ? ' on' : ''}`}>
            <input
              type="radio"
              name="directUsmMode"
              checked={!fullCard}
              onChange={() => setFullCard(false)}
            />
            <div>
              <strong>普通卡面（CardVideo）</strong>
              <div className="v2-muted" style={{ fontSize: 12 }}>
                显示在标准卡面框内（比例约 404 × 400）
              </div>
            </div>
          </label>
          <label className={`${sharedStyles.usmModeOption}${fullCard ? ' on' : ''}`}>
            <input
              type="radio"
              name="directUsmMode"
              checked={fullCard}
              onChange={() => setFullCard(true)}
            />
            <div>
              <strong>全图卡面（CardVideoFull）</strong>
              <div className="v2-muted" style={{ fontSize: 12 }}>
                铺满整张卡牌背景（比例约 880 × 1205）
              </div>
            </div>
          </label>
        </div>
      </div>
      <div className="v2-modal-foot">
        <span className="v2-top-spacer" />
        <button type="button" className="v2-btn ghost" onClick={close}>
          取消
        </button>
        <button
          type="button"
          className="v2-btn primary"
          onClick={() => post({ type: 'usmDirectCommit', token: payload.token, fullCard })}
        >
          确认绑定
        </button>
      </div>
    </Dialog>
  );
}

function InteractiveVideoCropModal({ payload }: { payload: UsmCropOpenPayload }) {
  const close = useSkinsStore((s) => s.closeUsmCropModal);
  const convertProgress = useSkinsStore((s) => s.usmConvertProgress);
  const convertError = useSkinsStore((s) => s.usmConvertError);

  const isCardTarget = payload.targetKind === 'card_video';
  const isGif = Boolean(payload.isGif);
  const srcW = Math.max(1, payload.width || 1280);
  const srcH = Math.max(1, payload.height || 720);
  const totalDuration = Math.max(0.5, payload.durationSec || 5);
  const maxWindow = Math.min(totalDuration, 60);

  const [cardPreset, setCardPreset] = useState<CardVideoPresetKey>(
    payload.defaultFullCard ? 'full_hd' : 'normal',
  );
  const [outW, setOutW] = useState<number>(
    isCardTarget
      ? payload.defaultFullCard
        ? 880
        : 404
      : Math.max(32, payload.suggestedWidth || Math.min(srcW, 1280)),
  );
  const [outH, setOutH] = useState<number>(
    isCardTarget
      ? payload.defaultFullCard
        ? 1205
        : 400
      : Math.max(32, payload.suggestedHeight || Math.min(srcH, 720)),
  );

  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState<number>(1);
  const [croppedPixels, setCroppedPixels] = useState<Area>({
    x: 0,
    y: 0,
    width: srcW,
    height: srcH,
  });

  const [trimRange, setTrimRange] = useState<[number, number]>(() => [
    0,
    Math.min(totalDuration, isCardTarget ? 12 : 20),
  ]);
  const [fps, setFps] = useState<number>(30);
  const [quality, setQuality] = useState<'compact' | 'standard' | 'high'>('standard');
  const [preserveAlpha, setPreserveAlpha] = useState<boolean>(Boolean(payload.defaultPreserveAlpha));
  const [playing, setPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);

  // 重置状态（更换文件时）
  useEffect(() => {
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    const defaultEnd = Math.min(totalDuration, isCardTarget ? 12 : 20);
    setTrimRange([0, Math.max(0.5, Number(defaultEnd.toFixed(1)))]);
    setPreserveAlpha(Boolean(payload.defaultPreserveAlpha));
    setCurrentTime(0);
    setPlaying(true);
  }, [payload.token, totalDuration, isCardTarget, payload.defaultPreserveAlpha]);

  // 卡面模式切换联动尺寸
  useEffect(() => {
    if (!isCardTarget) return;
    const p = CARD_VIDEO_PRESETS[cardPreset];
    setOutW(p.width);
    setOutH(p.height);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
  }, [cardPreset, isCardTarget]);

  const aspect = useMemo(() => {
    return Math.max(0.1, outW / Math.max(1, outH));
  }, [outW, outH]);

  const onCropComplete = useCallback((_croppedArea: Area, pixels: Area) => {
    setCroppedPixels({
      x: Math.max(0, Math.round(pixels.x)),
      y: Math.max(0, Math.round(pixels.y)),
      width: Math.max(1, Math.round(pixels.width)),
      height: Math.max(1, Math.round(pixels.height)),
    });
  }, []);

  // 同步视频预览循环在 [trimStart, trimEnd] 区间内
  useEffect(() => {
    if (isGif) return;
    const v = videoRef.current;
    if (!v) return;
    const [start, end] = trimRange;
    const onTimeUpdate = () => {
      if (v.currentTime < start - 0.05 || v.currentTime >= end) {
        v.currentTime = start;
      }
      setCurrentTime(v.currentTime);
    };
    const onLoaded = () => {
      v.currentTime = start;
      if (playing) {
        v.play().catch(() => {});
      }
    };
    v.addEventListener('timeupdate', onTimeUpdate);
    v.addEventListener('loadedmetadata', onLoaded);
    return () => {
      v.removeEventListener('timeupdate', onTimeUpdate);
      v.removeEventListener('loadedmetadata', onLoaded);
    };
  }, [isGif, trimRange, playing, payload.token]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
      setPlaying(true);
    } else {
      v.pause();
      setPlaying(false);
    }
  };

  const handleTrimChange = (vals: number[]) => {
    const s = vals[0];
    let e = vals[1];
    if (s === undefined || e === undefined) return;
    if (e - s < 0.3) e = Math.min(totalDuration, s + 0.3);
    if (e - s > maxWindow) e = s + maxWindow;
    setTrimRange([Number(s.toFixed(1)), Number(e.toFixed(1))]);
    const v = videoRef.current;
    if (v && (v.currentTime < s || v.currentTime > e)) {
      v.currentTime = s;
    }
  };

  const busy = Boolean(convertProgress?.active);
  const clipDuration = Math.max(0.2, trimRange[1] - trimRange[0]);
  const estFrames = Math.max(1, Math.round(clipDuration * fps));
  const codedW = align16(outW);
  const codedH = align16(outH);

  const handleStartConvert = () => {
    if (busy) return;
    const v = videoRef.current;
    if (v && !v.paused) {
      v.pause();
      setPlaying(false);
    }

    const safeW = Math.min(srcW, Math.max(1, croppedPixels.width));
    const safeH = Math.min(srcH, Math.max(1, croppedPixels.height));
    const safeX = Math.min(Math.max(0, croppedPixels.x), Math.max(0, srcW - safeW));
    const safeY = Math.min(Math.max(0, croppedPixels.y), Math.max(0, srcH - safeH));

    post({
      type: 'usmConvertStart',
      token: payload.token,
      x: safeX,
      y: safeY,
      width: safeW,
      height: safeH,
      outputWidth: outW,
      outputHeight: outH,
      startSec: trimRange[0],
      endSec: trimRange[1],
      fps,
      quality,
      preserveAlpha,
      fullCard: isCardTarget ? CARD_VIDEO_PRESETS[cardPreset].fullCard : Boolean(payload.defaultFullCard),
      videoKey: payload.videoKey,
    });
  };

  return (
    <Dialog open size="wide" onClose={busy ? () => {} : close} label="裁剪视频 / GIF 并生成 USM">
      <div className="v2-modal-head">
        <b style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <FilmIcon />
          裁剪并转换为 .usm · {payload.targetLabel}
        </b>
        {!busy ? (
          <button type="button" className="v2-icon-btn" onClick={close} aria-label="关闭">
            <CloseIcon />
          </button>
        ) : null}
      </div>

      <div style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className={styles.usmCropLayout}>
          {/* 左侧：实时播放裁剪画布 + 时间段双滑块 */}
          <div className={styles.usmCropLeft}>
            <div className={`${sharedStyles.usmCropStage}${preserveAlpha ? ` ${sharedStyles.isAlpha}` : ''}`}>
              <Cropper
                image={isGif ? payload.mediaUrl : undefined}
                video={!isGif ? payload.mediaUrl : undefined}
                crop={crop}
                zoom={zoom}
                minZoom={1}
                maxZoom={4}
                aspect={aspect}
                showGrid
                objectFit="contain"
                onCropChange={busy ? () => {} : setCrop}
                onZoomChange={busy ? () => {} : setZoom}
                onCropComplete={onCropComplete}
                setVideoRef={(ref) => {
                  videoRef.current = ref.current;
                }}
                mediaProps={
                  isGif
                    ? undefined
                    : {
                        autoPlay: true,
                        loop: true,
                        muted: true,
                        playsInline: true,
                      }
                }
              />
            </div>

            {/* 缩放 + 播放控制条 */}
            <div className={styles.usmStageBar}>
              {!isGif ? (
                <button
                  type="button"
                  className="v2-btn ghost"
                  disabled={busy}
                  onClick={togglePlay}
                  title={playing ? '暂停预览' : '继续播放'}
                >
                  {playing ? <StopIcon /> : <PlayIcon />}
                  {playing ? '暂停' : '播放'}
                </button>
              ) : (
                <span className="v2-tag blue">GIF 动图</span>
              )}

              <div className={styles.usmZoomControl}>
                <span className="v2-muted" style={{ fontSize: 12 }}>
                  缩放 {Math.round(zoom * 100)}%
                </span>
                <Slider.Root
                  className={styles.usmSlider}
                  min={1}
                  max={4}
                  step={0.05}
                  value={[zoom]}
                  disabled={busy}
                  aria-label="画面缩放"
                  onValueChange={(v) => setZoom(v[0] ?? 1)}
                >
                  <Slider.Track className={styles.usmSliderTrack}>
                    <Slider.Range className={styles.usmSliderRange} />
                  </Slider.Track>
                  <Slider.Thumb className={styles.usmSliderThumb} />
                </Slider.Root>
              </div>

              <button
                type="button"
                className="v2-btn ghost"
                disabled={busy}
                onClick={() => {
                  setCrop({ x: 0, y: 0 });
                  setZoom(1);
                }}
              >
                重置视图
              </button>
            </div>

            {/* 时间段双滑块（视频 / 多帧动图均支持截取区间） */}
            <div className={styles.usmTrimBox}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                <strong>片段截取区间</strong>
                <span className="v2-muted" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {fmtSec(trimRange[0])} ~ {fmtSec(trimRange[1])}（共 {clipDuration.toFixed(1)} 秒
                  {!isGif ? ` · 当前 ${fmtSec(currentTime)}` : ''}）
                </span>
              </div>
              <Slider.Root
                className={styles.usmSlider}
                min={0}
                max={Number(totalDuration.toFixed(1))}
                step={0.1}
                minStepsBetweenThumbs={3}
                value={trimRange}
                disabled={busy || totalDuration <= 0.5}
                aria-label="视频截取起止时间"
                onValueChange={handleTrimChange}
              >
                <Slider.Track className={styles.usmSliderTrack}>
                  <Slider.Range className={styles.usmSliderRange} />
                </Slider.Track>
                <Slider.Thumb className={styles.usmSliderThumb} aria-label="开始时间" />
                <Slider.Thumb className={styles.usmSliderThumb} aria-label="结束时间" />
              </Slider.Root>
              <div className="v2-muted" style={{ fontSize: 11.5, display: 'flex', justifyContent: 'space-between' }}>
                <span>
                  源文件：{payload.fileName}（{srcW} × {srcH} · {fmtSec(totalDuration)}）
                </span>
                <span>
                  选区：{croppedPixels.width} × {croppedPixels.height} @ ({croppedPixels.x}, {croppedPixels.y})
                </span>
              </div>
            </div>
          </div>

          {/* 右侧：输出预设、帧率画质与进度面板 */}
          <aside className={styles.usmCropRight}>
            {isCardTarget ? (
              <div className={styles.usmControlGroup}>
                <span className={styles.usmControlLabel}>动态卡面样式</span>
                {(Object.keys(CARD_VIDEO_PRESETS) as CardVideoPresetKey[]).map((key) => {
                  const p = CARD_VIDEO_PRESETS[key];
                  return (
                    <label key={key} className={`${sharedStyles.usmModeOption} ${sharedStyles.compact}${cardPreset === key ? ' on' : ''}`}>
                      <input
                        type="radio"
                        name="usmCardPreset"
                        disabled={busy}
                        checked={cardPreset === key}
                        onChange={() => setCardPreset(key)}
                      />
                      <div>
                        <strong>{p.label}</strong>
                        <div className="v2-muted" style={{ fontSize: 11.5 }}>
                          {p.desc}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            ) : (
              <div className={styles.usmControlGroup}>
                <span className={styles.usmControlLabel}>目标分辨率预设</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {payload.suggestedWidth > 0 && payload.suggestedHeight > 0 ? (
                    <button
                      type="button"
                      disabled={busy}
                      className={`${sharedStyles.v2Chip} ${outW === payload.suggestedWidth && outH === payload.suggestedHeight ? 'on' : ''}`}
                      onClick={() => {
                        setOutW(payload.suggestedWidth);
                        setOutH(payload.suggestedHeight);
                      }}
                    >
                      推荐 {payload.suggestedWidth}×{payload.suggestedHeight}
                    </button>
                  ) : null}
                  {GENERIC_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={busy}
                      className={`${sharedStyles.v2Chip} ${outW === p.width && outH === p.height ? 'on' : ''}`}
                      onClick={() => {
                        setOutW(p.width);
                        setOutH(p.height);
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 6 }}>
                  <label className={sharedStyles.cpField}>
                    <span>输出宽 (px)</span>
                    <NumberInput
                      className="v2-input"
                      min={32}
                      max={1920}
                      integer
                      disabled={busy}
                      value={outW}
                      onValueChange={setOutW}
                    />
                  </label>
                  <label className={sharedStyles.cpField}>
                    <span>输出高 (px)</span>
                    <NumberInput
                      className="v2-input"
                      min={32}
                      max={1920}
                      integer
                      disabled={busy}
                      value={outH}
                      onValueChange={setOutH}
                    />
                  </label>
                </div>
              </div>
            )}

            <div className={styles.usmControlGroup}>
              <span className={styles.usmControlLabel}>帧率与画质</span>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <label className={sharedStyles.cpField}>
                  <span>帧率</span>
                  <select
                    className="v2-select"
                    disabled={busy}
                    value={fps}
                    onChange={(e) => setFps(Number(e.target.value))}
                  >
                    <option value={24}>24 fps</option>
                    <option value={25}>25 fps</option>
                    <option value={30}>30 fps（推荐）</option>
                  </select>
                </label>
                <label className={sharedStyles.cpField}>
                  <span>画质挡位</span>
                  <select
                    className="v2-select"
                    disabled={busy}
                    value={quality}
                    onChange={(e) => setQuality(e.target.value as 'compact' | 'standard' | 'high')}
                  >
                    <option value="compact">紧凑（更小体积）</option>
                    <option value="standard">标准（推荐）</option>
                    <option value="high">高清（高码率）</option>
                  </select>
                </label>
              </div>
            </div>

            {!isCardTarget ? (
              <div className={styles.usmControlGroup}>
                <label className={sharedStyles.cpTogglePill} style={{ justifyContent: 'space-between', width: '100%' }}>
                  <span>
                    保留透明通道（@ALP 双流）
                    {payload.hasAlpha ? ' · 检测到透明通道' : ''}
                  </span>
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={preserveAlpha}
                    onChange={(e) => setPreserveAlpha(e.target.checked)}
                  />
                </label>
                <span className="v2-muted" style={{ fontSize: 11.5 }}>
                  角色技能释放动画（VSkill_*）建议开启，配合透明 WebM / APNG 可避免出现黑底。
                </span>
              </div>
            ) : null}

            <div className={styles.usmSummaryCard}>
              <div>
                <span>显示尺寸</span>
                <strong>
                  {outW} × {outH}
                </strong>
              </div>
              <div>
                <span>USM 编码尺寸</span>
                <strong>
                  {codedW} × {codedH}
                </strong>
              </div>
              <div>
                <span>输出格式</span>
                <strong>{preserveAlpha ? '双流透明 (@SFV+@ALP)' : '标准单流 (@SFV)'}</strong>
              </div>
              <div>
                <span>预计总帧数</span>
                <strong>约 {estFrames} 帧</strong>
              </div>
            </div>

            {convertError ? (
              <p className="v2-err" role="alert" style={{ margin: 0, fontSize: 12.5 }}>
                {convertError}
              </p>
            ) : null}
          </aside>
        </div>

        {/* 底部实时转换进度面板 */}
        {busy && convertProgress ? (
          <div className={styles.usmProgressPanel} role="status" aria-live="polite">
            <div className={styles.usmStepper}>
              {STAGES.map((st, idx) => {
                const stepNo = idx + 1;
                const state =
                  convertProgress.stageIndex > stepNo
                    ? 'done'
                    : convertProgress.stageIndex === stepNo
                      ? 'active'
                      : 'pending';
                return (
                  <div key={st.key} className={`${styles.usmStep} is-${state}`}>
                    <span className={styles.usmStepDot}>{state === 'done' ? '✓' : stepNo}</span>
                    <span>{st.label}</span>
                  </div>
                );
              })}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5 }}>
              <span>{convertProgress.message || '正在处理…'}</span>
              <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{convertProgress.percent}%</strong>
            </div>
            <ProgressBar value={convertProgress.percent} label="USM 视频转换进度" />
          </div>
        ) : null}
      </div>

      <div className="v2-modal-foot">
        <span className="v2-muted" style={{ fontSize: 12 }}>
          拖动画面调整构图，滚轮缩放；生成的 .usm 自动写入内容包。
        </span>
        <span className="v2-top-spacer" />
        {busy ? (
          <button
            type="button"
            className="v2-btn line"
            onClick={() => post({ type: 'usmConvertCancel' })}
          >
            取消转换
          </button>
        ) : (
          <>
            <button type="button" className="v2-btn ghost" onClick={close}>
              取消
            </button>
            <button type="button" className="v2-btn primary" onClick={handleStartConvert}>
              <FilmIcon /> 裁剪并生成 .usm
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}

export function UsmVideoModals() {
  const payload = useSkinsStore((s) => s.usmCropModal);
  const prepareProgress = useSkinsStore((s) => s.usmPrepareProgress);
  const ffmpegMissing = useSkinsStore((s) => s.usmFfmpegMissingMsg);
  const dismissMissing = useSkinsStore((s) => s.dismissUsmFfmpegMissing);
  const navigate = useAppStore((s) => s.navigate);
  const setSettingsTab = useAppStore((s) => s.setSettingsTab);
  const mediaDownload = useSettingsStore((s) => s.mediaToolsDownload);
  const mediaTools = useSettingsStore((s) => s.mediaTools);

  // 下载完成后若 FFmpeg 就绪，自动关闭缺 FFmpeg 提示弹窗
  useEffect(() => {
    if (ffmpegMissing && mediaTools?.ffmpegReady && !mediaDownload?.active) {
      dismissMissing();
    }
  }, [ffmpegMissing, mediaTools?.ffmpegReady, mediaDownload?.active, dismissMissing]);

  return (
    <>
      {prepareProgress?.active ? (
        <Dialog open size="narrow" onClose={() => {}} label="正在准备视频预览">
          <div className="v2-modal-head">
            <b>正在准备视频预览</b>
          </div>
          <div style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: 10 }} role="status" aria-live="polite">
            <div style={{ fontSize: 13 }}>{prepareProgress.message || '正在读取视频信息…'}</div>
            <ProgressBar value={prepareProgress.percent} label="视频准备进度" />
          </div>
          <div className="v2-modal-foot">
            <span className="v2-top-spacer" />
            <button
              type="button"
              className="v2-btn line"
              onClick={() => post({ type: 'usmConvertCancel' })}
            >
              取消
            </button>
          </div>
        </Dialog>
      ) : null}

      {ffmpegMissing ? (
        <Dialog
          open
          size="narrow"
          onClose={mediaDownload?.active ? () => {} : dismissMissing}
          label="需要配置 FFmpeg"
        >
          <div className="v2-modal-head">
            <b>需要 FFmpeg 转换工具</b>
            {!mediaDownload?.active ? (
              <button type="button" className="v2-icon-btn" onClick={dismissMissing} aria-label="关闭">
                <CloseIcon />
              </button>
            ) : null}
          </div>
          <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>{ffmpegMissing}</p>
            {mediaDownload?.active ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} role="status" aria-live="polite">
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                  <span>{mediaDownload.message}</span>
                  <span>{typeof mediaDownload.percent === 'number' ? `${mediaDownload.percent}%` : ''}</span>
                </div>
                <ProgressBar value={mediaDownload.percent} label="FFmpeg 下载进度" />
              </div>
            ) : null}
          </div>
          <div className="v2-modal-foot">
            <span className="v2-top-spacer" />
            {mediaDownload?.active ? (
              <button
                type="button"
                className="v2-btn line"
                onClick={() => post({ type: 'mediaToolsCancelDownload' })}
              >
                取消下载
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="v2-btn line"
                  onClick={() => {
                    dismissMissing();
                    setSettingsTab('media');
                    navigate('settings');
                  }}
                >
                  <NavSettingsIcon /> 前往 FFmpeg 设置
                </button>
                <button
                  type="button"
                  className="v2-btn primary"
                  onClick={() => post({ type: 'mediaToolsDownloadFfmpeg' })}
                >
                  <DownloadIcon /> 一键下载 FFmpeg
                </button>
              </>
            )}
          </div>
        </Dialog>
      ) : null}

      {payload ? (
        payload.isDirectUsm ? (
          <DirectUsmModal key={payload.token} payload={payload} />
        ) : (
          <InteractiveVideoCropModal key={payload.token} payload={payload} />
        )
      ) : null}
    </>
  );
}
