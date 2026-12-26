import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { post } from '@/bridge/host';
import { characterImageUrl } from '@/bridge/virtualUrl';
import { useAppStore } from '@/stores/appStore';
import { NumberInput } from '@/ui/NumberInput';
import {
  ChevronDownIcon,
  DownloadIcon,
  FolderIcon,
  InfoIcon,
  MoreHorizontalIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  UploadIcon,
} from '@/ui/icons';
import { SkinsCrumb } from '../skinsHelpers';
import {
  useSkinsStore,
  type CharacterManifest,
  type CharacterPkgProfile,
  type CharacterSchemeData,
  type CharacterSchemeProfile,
} from '../skinsStore';
import styles from '../SkinsCharacters.module.css';
import sharedStyles from '../SkinsLayout.module.css';
import { ACTIONS, BackdropSeg, ensureSub, f, slotDesc, slotLabel } from './characterHelpers';
import { LayoutWorkbench, TextWorkbench } from './CharacterTextLayoutWorkbenches';

function ImagesWorkbench({
  pkgId,
  manifest,
  images,
  allImgSlots,
  slotSizes,
  activeSlot,
  filter,
  sfwOpen,
  backdrop,
  onFilter,
  onSelectSlot,
  onSfwToggle,
  onBackdropChange,
  onSaveManifest,
}: {
  pkgId: string;
  manifest: CharacterManifest;
  images: Record<string, string>;
  allImgSlots: string[];
  slotSizes: Record<string, { width: number; height: number; verified?: boolean }>;
  activeSlot: string | null;
  filter: 'all' | 'custom' | 'default';
  sfwOpen: boolean;
  backdrop: 'check' | 'dark' | 'light';
  onFilter: (f: 'all' | 'custom' | 'default') => void;
  onSelectSlot: (s: string | null) => void;
  onSfwToggle: (o: boolean) => void;
  onBackdropChange: (b: 'check' | 'dark' | 'light') => void;
  onSaveManifest: (m: unknown, msg?: string) => void;
}) {
  const [actualDim, setActualDim] = useState('—');

  const filterFn = (s: string) =>
    filter === 'all' ? true : filter === 'custom' ? Boolean(images[s]) : !images[s];
  const mainAll = allImgSlots.filter((s) => !/sfw/i.test(s));
  const sfwAll = allImgSlots.filter((s) => /sfw/i.test(s));
  const main = mainAll.filter(filterFn);
  const sfw = sfwAll.filter(filterFn);
  const visibleAll = main.concat(sfw);
  const currentSlot =
    activeSlot && visibleAll.includes(activeSlot) ? activeSlot : visibleAll[0] || allImgSlots[0] || null;

  const customCount = allImgSlots.filter((s) => images[s]).length;
  const defaultCount = allImgSlots.length - customCount;
  const relPath = currentSlot ? images[currentSlot] || '' : '';

  useEffect(() => {
    setActualDim(relPath ? '读取中…' : '—');
  }, [currentSlot, relPath]);

  const renderSlotBtn = (s: string) => {
    const sz = slotSizes[s];
    const lbl = slotLabel(s);
    const set = Boolean(images[s]);
    const selected = currentSlot === s;
    const isPixel = s === 'CharacterMap';
    return (
      <button
        key={s}
        type="button"
        className={`${sharedStyles.v2CSlot} ${set ? sharedStyles.set : ''} ${selected ? sharedStyles.isSelected : ''}`}
        aria-pressed={selected}
        onClick={() => onSelectSlot(s)}
        onDoubleClick={() => {
          onSelectSlot(s);
          post({ type: 'characterSkinsImage', id: pkgId, slot: s });
        }}
      >
        <div className={sharedStyles.v2CSlotMedia}>
          {set ? (
            <>
              <img
                className={isPixel ? styles.isPixel : ''}
                src={characterImageUrl(pkgId, images[s] ?? '')}
                alt=""
                loading="lazy"
                decoding="async"
              />
              <span className={styles.v2CSlotBadge}>已改</span>
            </>
          ) : (
            <PlusIcon />
          )}
        </div>
        <span className={styles.v2CSlotName} title={`${lbl} · ${s}`}>
          {lbl}
        </span>
        <span className={styles.v2CSlotFoot}>
          <span className={sharedStyles.v2CSlotStatus}>{set ? '已自定义' : '使用原版'}</span>
          {sz ? (
            <span className={styles.v2CSlotDim}>
              {sz.width}×{sz.height}
            </span>
          ) : null}
        </span>
      </button>
    );
  };

  return (
    <div className={styles.v2CImagesWb}>
      <div className="v2-toolbar" style={{ marginBottom: 12 }}>
        <div className="v2-seg">
          <button
            type="button"
            className={filter === 'all' ? 'on' : ''}
            onClick={() => onFilter('all')}
          >
            全部 <span className="v2-muted">{allImgSlots.length}</span>
          </button>
          <button
            type="button"
            className={filter === 'custom' ? 'on' : ''}
            onClick={() => onFilter('custom')}
          >
            已自定义 <span className="v2-muted">{customCount}</span>
          </button>
          <button
            type="button"
            className={filter === 'default' ? 'on' : ''}
            onClick={() => onFilter('default')}
          >
            未修改 <span className="v2-muted">{defaultCount}</span>
          </button>
        </div>
        <span className="v2-top-spacer" />
        <span className="v2-muted" style={{ fontSize: 12.5 }}>
          单击选中预览，双击直接选图替换
        </span>
      </div>

      <div className={styles.v2CImagesSplit}>
        <div className={styles.v2CImagesMain}>
          <div className={styles.v2CSlots}>
            {main.length ? (
              main.map(renderSlotBtn)
            ) : (
              <div className="v2-card v2-empty" style={{ gridColumn: '1 / -1' }}>
                当前筛选下没有常规图片槽位
              </div>
            )}
          </div>
          {sfwAll.length ? (
            <details
              className="v2-card"
              open={sfwOpen}
              onToggle={(e) => onSfwToggle(e.currentTarget.open)}
            >
              <summary>
                <div className="t">
                  <b>SFW 替代图</b>
                  <small>
                    {sfwAll.filter((s) => images[s]).length} / {sfwAll.length} 已自定义 · 游戏开启 SFW 时使用
                  </small>
                </div>
                <ChevronDownIcon />
              </summary>
              <div className={styles.v2CSlots} style={{ padding: '0 16px 16px' }}>
                {sfw.length ? (
                  sfw.map(renderSlotBtn)
                ) : (
                  <div className="v2-empty" style={{ gridColumn: '1 / -1' }}>
                    当前筛选下没有 SFW 槽位
                  </div>
                )}
              </div>
            </details>
          ) : null}
        </div>

        <aside className={`v2-card ${sharedStyles.v2CInspector}`} aria-label="图片槽位详情">
          {!currentSlot ? (
            <div className="v2-empty">点选左侧任意图片槽位查看高清预览与参数</div>
          ) : (
            <>
              <div className={styles.v2CInspectorHead}>
                <div>
                  <h3>{slotLabel(currentSlot)}</h3>
                  <div className={styles.v2CInspectorKey}>{currentSlot}</div>
                </div>
                {relPath ? (
                  <span className="v2-badge">已自定义</span>
                ) : (
                  <span className="v2-badge off">使用原版</span>
                )}
              </div>
              <div className={`${styles.v2CInspectorStage} ${sharedStyles.v2CStageBg} ${backdrop === 'dark' ? sharedStyles.bgDark : backdrop === 'light' ? sharedStyles.bgLight : sharedStyles.bgCheck}`}>
                {relPath ? (
                  <img
                    className={currentSlot === 'CharacterMap' ? styles.isPixel : ''}
                    src={characterImageUrl(pkgId, relPath)}
                    alt={slotLabel(currentSlot)}
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      if (img.naturalWidth > 0) {
                        setActualDim(`${img.naturalWidth} × ${img.naturalHeight} px`);
                      }
                    }}
                    onError={() => setActualDim('加载失败')}
                  />
                ) : (
                  <span>未替换，游戏内沿用原版「{slotLabel(currentSlot)}」</span>
                )}
              </div>
              <div className={styles.v2CStageControls}>
                <span className="v2-muted" style={{ fontSize: 12 }}>
                  预览底色
                </span>
                <BackdropSeg backdrop={backdrop} onChange={onBackdropChange} />
              </div>
              <dl className={styles.v2CMetaDl}>
                <dt>推荐尺寸</dt>
                <dd className="mono">
                  {slotSizes[currentSlot]
                    ? `${slotSizes[currentSlot].width} × ${slotSizes[currentSlot].height} px（${slotSizes[currentSlot].verified ? '原版尺寸' : '预设'}）`
                    : '未知'}
                </dd>
                <dt>实图尺寸</dt>
                <dd className="mono">{actualDim}</dd>
                <dt>包内路径</dt>
                <dd className="mono">{relPath || '—'}</dd>
              </dl>
              <p className={styles.v2CInspectorDesc}>{slotDesc(currentSlot)}</p>
              <div className={styles.v2CInspectorActions}>
                <button
                  type="button"
                  className="v2-btn primary"
                  onClick={() =>
                    post({ type: 'characterSkinsImage', id: pkgId, slot: currentSlot })
                  }
                >
                  <UploadIcon />
                  {relPath ? '更换图片（裁切）…' : '选择图片（裁切）…'}
                </button>
                <button
                  type="button"
                  className="v2-btn line"
                  disabled={!relPath}
                  onClick={() => {
                    const cloned = structuredClone(manifest);
                    const imgs = ensureSub(cloned, 'images');
                    delete imgs[currentSlot];
                    onSaveManifest(cloned, `「${slotLabel(currentSlot)}」已恢复原版`);
                  }}
                >
                  <RefreshIcon />
                  恢复原版
                </button>
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

function AnimWorkbench({
  pkgId,
  manifest,
  animations,
  action,
  frame,
  backdrop,
  pixelAnim,
  onActionChange,
  onFrameChange,
  onBackdropChange,
  onPixelToggle,
  onSaveManifest,
  openContextMenu,
  openConfirmDelete,
}: {
  pkgId: string;
  manifest: CharacterManifest;
  animations: Record<string, Record<string, unknown>>;
  action: string;
  frame: number;
  backdrop: 'check' | 'dark' | 'light';
  pixelAnim: boolean;
  onActionChange: (act: string) => void;
  onFrameChange: (idx: number) => void;
  onBackdropChange: (b: 'check' | 'dark' | 'light') => void;
  onPixelToggle: (px: boolean) => void;
  onSaveManifest: (m: unknown, msg?: string) => void;
  openContextMenu: ReturnType<typeof useAppStore.getState>['openContextMenu'];
  openConfirmDelete: ReturnType<typeof useAppStore.getState>['openConfirmDelete'];
}) {
  const [playing, setPlaying] = useState(false);
  const frameRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const list = useMemo(() => {
    const extra = Object.keys(animations)
      .filter((k) => !ACTIONS.some((a) => a[0] === k))
      .map((k) => [k, ''] as const);
    return [...ACTIONS, ...extra];
  }, [animations]);

  const currentAnim = animations[action];
  const frames = f<string[]>(currentAnim, 'frames') || [];
  const safeFrame = frames.length ? Math.min(frame, frames.length - 1) : 0;
  const durations = f<number[]>(currentAnim, 'durationsMs') || [];
  const fps = Number(f<number>(currentAnim, 'fps')) || 15;
  const loop = f<boolean>(currentAnim, 'loop') !== false;
  const curMs = frames.length ? durations[safeFrame] || 1000 / fps : 0;

  useEffect(() => {
    setPlaying(false);
  }, [pkgId, action]);

  useEffect(() => {
    if (!playing || !frames.length) return;
    const ms = durations[safeFrame] || 1000 / fps;
    const id = window.setTimeout(() => {
      if (safeFrame === frames.length - 1 && !loop) {
        setPlaying(false);
        return;
      }
      onFrameChange((safeFrame + 1) % frames.length);
    }, ms);
    return () => window.clearTimeout(id);
  }, [playing, safeFrame, frames.length, durations, fps, loop, onFrameChange]);

  return (
    <div className={styles.v2CAnimWb}>
      <div className={styles.v2CAnimGrid}>
        <div className={`v2-card ${styles.v2CAnimList}`} role="listbox" aria-label="角色动作列表">
          {list.map(([k, zh]) => {
            const fc = (f<string[]>(animations[k], 'frames') || []).length;
            return (
              <button
                key={k}
                type="button"
                className={action === k ? 'on' : ''}
                onClick={() => {
                  setPlaying(false);
                  onActionChange(k);
                }}
              >
                <span className={`${styles.v2DotS} ${fc ? '' : 'off'}`} />
                <span className={styles.actLabel}>
                  {k}
                  {zh ? (
                    <>
                      {' '}
                      <span className="v2-muted">{zh}</span>
                    </>
                  ) : null}
                </span>
                <span className={styles.actCount}>{fc ? `${fc} 帧` : '原版'}</span>
              </button>
            );
          })}
        </div>

        <div className={styles.v2CAnimMain}>
          <div className={`${sharedStyles.v2CAnimStage} ${sharedStyles.v2CStageBg} ${backdrop === 'dark' ? sharedStyles.bgDark : backdrop === 'light' ? sharedStyles.bgLight : sharedStyles.bgCheck}`}>
            <span className={styles.v2CStageChip}>
              {frames.length
                ? `${action} · 第 ${safeFrame + 1} / ${frames.length} 帧 · ${Math.round(curMs)} ms`
                : `${action} · 使用原版动作`}
            </span>
            {frames.length ? (
              <img
                className={pixelAnim ? styles.isPixel : ''}
                src={characterImageUrl(pkgId, frames[safeFrame] ?? '')}
                alt={`${action} 第 ${safeFrame + 1} 帧`}
              />
            ) : (
              <div className="v2-empty">「{action}」还没有自定义帧，游戏里沿用原版动作</div>
            )}
          </div>

          <div className={`v2-card ${styles.v2CAnimBar}`}>
            <button
              type="button"
              className="v2-btn line"
              disabled={!frames.length}
              onClick={() => {
                setPlaying(false);
                onFrameChange((safeFrame - 1 + frames.length) % frames.length);
              }}
            >
              上一帧
            </button>
            <button
              type="button"
              className="v2-btn line"
              disabled={!frames.length}
              onClick={() => setPlaying((p) => !p)}
            >
              <PlayIcon />
              <span>{playing ? '停止' : '播放'}</span>
            </button>
            <button
              type="button"
              className="v2-btn line"
              disabled={!frames.length}
              onClick={() => {
                setPlaying(false);
                onFrameChange((safeFrame + 1) % frames.length);
              }}
            >
              下一帧
            </button>
            <input
              type="range"
              className={styles.v2CSeek}
              min={0}
              max={Math.max(0, frames.length - 1)}
              value={safeFrame}
              disabled={!frames.length}
              aria-label="跳转动画帧"
              onChange={(e) => {
                setPlaying(false);
                onFrameChange(Number(e.target.value));
              }}
            />
            <span className="v2-muted" style={{ fontSize: 12 }}>
              FPS
            </span>
            <NumberInput
              className="v2-num"
              min={1}
              max={120}
              integer
              disabled={!frames.length}
              value={fps}
              onValueChange={(v) => {
                if (!currentAnim) return;
                const cloned = structuredClone(manifest);
                const anims = ensureSub(cloned, 'animations');
                const entry = anims[action] as Record<string, unknown>;
                if (entry) {
                  entry[Object.hasOwn(entry, 'Fps') ? 'Fps' : 'fps'] = v;
                  onSaveManifest(cloned, `FPS ${v} 已保存`);
                }
              }}
            />
            <label
              className="v2-muted"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}
            >
              循环{' '}
              <label className="v2-switch">
                <input
                  type="checkbox"
                  checked={loop}
                  disabled={!frames.length}
                  onChange={(e) => {
                    if (!currentAnim) return;
                    const cloned = structuredClone(manifest);
                    const anims = ensureSub(cloned, 'animations');
                    const entry = anims[action] as Record<string, unknown>;
                    if (entry) {
                      entry[Object.hasOwn(entry, 'Loop') ? 'Loop' : 'loop'] = e.target.checked;
                      onSaveManifest(cloned, e.target.checked ? '已设为循环播放' : '已设为单次播放');
                    }
                  }}
                />
                <span />
              </label>
            </label>
            <BackdropSeg backdrop={backdrop} onChange={onBackdropChange} />
            <button
              type="button"
              className={`v2-btn ${pixelAnim ? 'primary' : 'line'}`}
              onClick={() => onPixelToggle(!pixelAnim)}
            >
              像素清晰
            </button>
            <button
              type="button"
              className={`v2-btn ${frames.length ? 'line' : 'primary'}`}
              onClick={() =>
                post({ type: 'characterSkinsFrames', id: pkgId, action, fps, loop })
              }
            >
              <UploadIcon />
              导入帧序列…
            </button>
            {frames.length ? (
              <>
                <button
                  type="button"
                  className="v2-btn line"
                  onClick={() => {
                    setPlaying(false);
                    post({ type: 'characterSkinsFrame', id: pkgId, action, index: safeFrame });
                  }}
                >
                  替换当前帧…
                </button>
                <button
                  type="button"
                  className="v2-icon-btn"
                  title="更多"
                  aria-label="动作更多操作"
                  onClick={(e) =>
                    openContextMenu(e.currentTarget, [
                      {
                        label: `替换第 ${safeFrame + 1} 帧…`,
                        icon: <UploadIcon />,
                        onSelect: () => {
                          setPlaying(false);
                          post({
                            type: 'characterSkinsFrame',
                            id: pkgId,
                            action,
                            index: safeFrame,
                          });
                        },
                      },
                      { type: 'separator' },
                      {
                        label: '恢复原版动作…',
                        icon: <RefreshIcon />,
                        onSelect: () =>
                          openConfirmDelete({
                            title: `恢复「${action}」原版动作？`,
                            okLabel: '恢复',
                            lines: ['会移除这个动作的自制帧和原精灵映射', '重启游戏后恢复原动作'],
                            onConfirm: () => {
                              setPlaying(false);
                              post({ type: 'characterSkinsClearAction', id: pkgId, action });
                            },
                          }),
                      },
                    ])
                  }
                >
                  <MoreHorizontalIcon />
                </button>
              </>
            ) : null}
          </div>

          {frames.length ? (
            <div className={`v2-card ${sharedStyles.v2CFrameGrid}`} role="group" aria-label="动画帧序列">
              {frames.map((fr, idx) => (
                <button
                  key={`${fr}-${idx}`}
                  ref={(el) => {
                    frameRefs.current[idx] = el;
                  }}
                  type="button"
                  className={`${sharedStyles.v2CFrame} ${safeFrame === idx ? 'on' : ''}`}
                  aria-pressed={safeFrame === idx}
                  title={`点击跳转，双击替换第 ${idx + 1} 帧`}
                  onClick={() => {
                    setPlaying(false);
                    onFrameChange(idx);
                    frameRefs.current[idx]?.scrollIntoView?.({
                      block: 'nearest',
                      inline: 'nearest',
                    });
                  }}
                  onDoubleClick={() => {
                    setPlaying(false);
                    onFrameChange(idx);
                    post({ type: 'characterSkinsFrame', id: pkgId, action, index: idx });
                  }}
                >
                  <div className={styles.v2CFrameBox}>
                    <img
                      className={pixelAnim ? styles.isPixel : ''}
                      src={characterImageUrl(pkgId, fr)}
                      alt=""
                      loading="lazy"
                      decoding="async"
                    />
                  </div>
                  <span>第 {idx + 1} 帧</span>
                </button>
              ))}
            </div>
          ) : null}

          <p className="v2-muted" style={{ margin: 0, fontSize: 12.5 }}>
            PNG / JPG 帧按文件名排序。点击任意帧跳转预览，双击帧缩略图直接替换；FPS 与循环设置修改后自动保存。
          </p>
        </div>
      </div>
    </div>
  );
}

export function PackageWorkbench({
  pkg,
  data,
  backScheme,
  pkgTab,
  slot,
  imgFilter,
  sfwOpen,
  backdrop,
  pixelAnim,
  action,
  frame,
  heroName,
  pkgName,
  onBackRoot,
  onBackScheme,
  onTabChange,
  onSlotSelect,
  onImgFilter,
  onSfwToggle,
  onBackdropChange,
  onPixelToggle,
  onActionChange,
  onFrameChange,
  onSaveManifest,
  onOpenMenu,
}: {
  pkg: CharacterPkgProfile;
  data: ReturnType<typeof useSkinsStore.getState>['charData'] & object;
  backScheme: CharacterSchemeProfile | null;
  pkgTab: 'images' | 'anim' | 'text' | 'layout';
  slot: string | null;
  imgFilter: 'all' | 'custom' | 'default';
  sfwOpen: boolean;
  backdrop: 'check' | 'dark' | 'light';
  pixelAnim: boolean;
  action: string;
  frame: number;
  heroName: (id?: number) => string;
  pkgName: string;
  schemesUsing: CharacterSchemeProfile[];
  onBackRoot: () => void;
  onBackScheme: () => void;
  onTabChange: (t: 'images' | 'anim' | 'text' | 'layout') => void;
  onSlotSelect: (s: string | null) => void;
  onImgFilter: (f: 'all' | 'custom' | 'default') => void;
  onSfwToggle: (open: boolean) => void;
  onBackdropChange: (b: 'check' | 'dark' | 'light') => void;
  onPixelToggle: (px: boolean) => void;
  onActionChange: (act: string) => void;
  onFrameChange: (idx: number) => void;
  onSaveManifest: (m: unknown, msg?: string) => void;
  onOpenMenu: (e: MouseEvent<HTMLButtonElement>) => void;
}) {
  const pushToast = useAppStore((s) => s.showToast);
  const openContextMenu = useAppStore((s) => s.openContextMenu);
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);

  const pkgId = f<string>(pkg, 'id') || '';
  const manifest = f<CharacterManifest>(pkg, 'manifest') || {};
  const pkgErr = f<string>(pkg, 'error');
  const images = f<Record<string, string>>(manifest, 'images') || {};
  const animations = f<Record<string, Record<string, unknown>>>(manifest, 'animations') || {};
  const texts = f<Record<string, string>>(manifest, 'texts') || {};
  const layout = f<Record<string, unknown>>(manifest, 'layout') || {};

  const [rememberedAssetsByPkg, setRememberedAssetsByPkg] = useState<Record<string, string[]>>({});
  useEffect(() => {
    const incoming = Object.keys(images).filter((s) => s.startsWith('asset:'));
    if (!pkgId || incoming.length === 0) return;
    setRememberedAssetsByPkg((prev) => {
      const cur = prev[pkgId] || [];
      const missing = incoming.filter((s) => !cur.includes(s));
      if (missing.length === 0) return prev;
      return { ...prev, [pkgId]: [...cur, ...missing] };
    });
  }, [pkgId, images]);

  const allImgSlots = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    const push = (s: string) => {
      if (!seen.has(s)) {
        seen.add(s);
        out.push(s);
      }
    };
    for (const s of data.imageSlots || []) push(s);
    for (const s of Object.keys(data.slotSizes?.[pkgId] || {})) {
      if (s.startsWith('asset:')) push(s);
    }
    for (const s of Object.keys(images)) {
      if (s.startsWith('asset:')) push(s);
    }
    for (const s of rememberedAssetsByPkg[pkgId] || []) {
      if (s.startsWith('asset:')) push(s);
    }
    return out;
  }, [data.imageSlots, data.slotSizes, pkgId, images, rememberedAssetsByPkg]);
  const customImgCount = allImgSlots.filter((s) => images[s]).length;
  const animCount = Object.values(animations).filter(
    (a) => (f<string[]>(a, 'frames') || []).length > 0,
  ).length;
  const textCount = Object.values(texts).filter(Boolean).length;

  const backSchemeName = backScheme
    ? f<string>(f<CharacterSchemeData>(backScheme, 'scheme'), 'name') || ''
    : '';

  return (
    <>
      <div className="v2-head">
        <SkinsCrumb
          name={pkgName}
          onBack={onBackRoot}
          middle={backScheme ? { label: backSchemeName, onClick: onBackScheme } : null}
        />
        <span className="v2-top-spacer" />
        <div className={styles.v2CHeadActions}>
          <button
            type="button"
            className="v2-btn line"
            disabled={Boolean(pkgErr)}
            onClick={() => post({ type: 'characterSkinsExport', id: pkgId })}
          >
            <DownloadIcon />
            导出 ZIP
          </button>
          <button
            type="button"
            className="v2-btn line"
            onClick={() => post({ type: 'characterSkinsOpen', id: pkgId })}
          >
            <FolderIcon />
            打开目录
          </button>
          <button
            type="button"
            className="v2-icon-btn"
            title="更多"
            aria-label="皮肤包更多操作"
            onClick={onOpenMenu}
          >
            <MoreHorizontalIcon />
          </button>
        </div>
      </div>

      <div className={styles.v2CPkgMeta}>
        <span>
          {heroName(f<number>(manifest, 'heroId'))}
          {f<string>(manifest, 'author') ? ` · 作者 ${f<string>(manifest, 'author')}` : ''} · 改完后完全退出并重启游戏生效
        </span>
        <span className={sharedStyles.v2CStatPill}>
          图片 <b>{customImgCount}</b> / {allImgSlots.length}
        </span>
        <span className={sharedStyles.v2CStatPill}>
          动画 <b>{animCount}</b>
        </span>
        <span className={sharedStyles.v2CStatPill}>
          文案 <b>{textCount}</b>
        </span>
      </div>

      <div className="v2-tabs" style={{ marginBottom: 14 }}>
        {(
          [
            ['images', '图片'],
            ['anim', '动画'],
            ['text', '文案'],
            ['layout', '布局'],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            className={pkgTab === k ? 'on' : ''}
            onClick={() => onTabChange(k)}
          >
            {lbl}
          </button>
        ))}
      </div>

      {pkgErr ? (
        <div className="v2-notice">
          <InfoIcon />
          <span style={{ flex: 1 }}>{pkgErr}</span>
          <button
            type="button"
            className="v2-btn line"
            onClick={() => post({ type: 'characterSkinsOpen', id: pkgId })}
          >
            打开目录修复
          </button>
        </div>
      ) : pkgTab === 'images' ? (
        <ImagesWorkbench
          pkgId={pkgId}
          manifest={manifest}
          images={images}
          allImgSlots={allImgSlots}
          slotSizes={data.slotSizes?.[pkgId] || {}}
          activeSlot={slot}
          filter={imgFilter}
          sfwOpen={sfwOpen}
          backdrop={backdrop}
          onFilter={onImgFilter}
          onSelectSlot={onSlotSelect}
          onSfwToggle={onSfwToggle}
          onBackdropChange={onBackdropChange}
          onSaveManifest={onSaveManifest}
        />
      ) : pkgTab === 'anim' ? (
        <AnimWorkbench
          pkgId={pkgId}
          manifest={manifest}
          animations={animations}
          action={action}
          frame={frame}
          backdrop={backdrop}
          pixelAnim={pixelAnim}
          onActionChange={onActionChange}
          onFrameChange={onFrameChange}
          onBackdropChange={onBackdropChange}
          onPixelToggle={onPixelToggle}
          onSaveManifest={onSaveManifest}
          openContextMenu={openContextMenu}
          openConfirmDelete={openConfirmDelete}
        />
      ) : pkgTab === 'text' ? (
        <TextWorkbench
          manifest={manifest}
          texts={texts}
          textSlots={
            data.textSlots || ['Name', 'Nick', 'Biography', 'Lines', 'SkinLong', 'SkinShort']
          }
          onSaveManifest={onSaveManifest}
        />
      ) : (
        <LayoutWorkbench
          pkgId={pkgId}
          manifest={manifest}
          layout={layout}
          animations={animations}
          images={images}
          backdrop={backdrop}
          onBackdropChange={onBackdropChange}
          onSaveManifest={onSaveManifest}
          pushToast={pushToast}
        />
      )}
    </>
  );
}
