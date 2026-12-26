import { post } from '@/bridge/host';
import { useAppStore } from '@/stores/appStore';
import { NumberInput } from '@/ui/NumberInput';
import {
  DownloadIcon,
  FilmIcon,
  FolderIcon,
  PlusIcon,
  TrashIcon,
  UploadIcon,
} from '@/ui/icons';
import type {
  CpCharacterWorkspace,
  CpHeroAnimEntry,
  CpHeroScopeSummary,
} from '../cpTypes';
import { fmtBytes } from '../skinsHelpers';
import { useSkinsStore } from '../skinsStore';
import styles from '../SkinsContentPatcher.module.css';
import sharedStyles from '../SkinsLayout.module.css';
import { SpriteAtlasPlayer } from './SpriteAtlasPlayer';

export function CpCharacterVideosPanel({
  packId,
  currentHero,
  skinItemId,
  workspace,
}: {
  packId: string;
  currentHero: CpHeroScopeSummary;
  skinItemId: number;
  workspace: CpCharacterWorkspace | null;
}) {
  const openCutin = useSkinsStore((s) => s.openCutinForCharacterVideo);
  const videoSlots = workspace?.videoSlots || [];

  return (
    <div className={styles.cpCharVideosPanel}>
      {videoSlots.length === 0 ? (
        <div className="v2-card" style={{ padding: '28px 18px', textAlign: 'center' }}>
          <span className="v2-muted">
            该角色当前皮肤在游戏配表中未配置独立技能视频 Key。你也可以前往「游戏视频」页签手动指定自定义 Key。
          </span>
        </div>
      ) : (
        <div className={styles.cpVideosGrid}>
          {videoSlots.map((slot) => (
            <article
              key={slot.videoKey}
              className={`v2-card ${styles.cpVideoCard}${slot.isCustomized ? ` ${styles.isCustom}` : ''}`}
            >
              <div className={`${sharedStyles.cpVideoThumb}${slot.defaultPreserveAlpha ? ` ${sharedStyles.isAlpha}` : ''}`}>
                {slot.isCustomized && slot.posterUrl ? (
                  <img src={slot.posterUrl} alt={slot.label} loading="lazy" decoding="async" />
                ) : (
                  <div className={styles.cpVideoPlaceholder}>
                    <FilmIcon size={24} />
                    <span>
                      {slot.isCustomized ? '已替换为自定义 .usm' : '使用游戏原版视频'}
                    </span>
                  </div>
                )}
                {slot.isCustomized ? (
                  <span className="v2-badge blue">
                    {slot.hasAlpha ? '已替换 · 透明 .usm' : '已替换 .usm'}
                  </span>
                ) : null}
              </div>

              <div className={styles.cpVideoBody}>
                <div className={styles.cpCardTitle}>{slot.label}</div>
                <div className="v2-muted" style={{ fontSize: 11.5, wordBreak: 'break-all' }}>
                  <code>Video:{slot.videoKey}</code> · 推荐 {slot.recommendedWidth}×{slot.recommendedHeight}
                </div>
                {slot.isCustomized ? (
                  <div className="v2-muted" style={{ fontSize: 11.5 }}>
                    {slot.customFromFile}
                    {slot.fileSizeBytes > 0 ? ` · ${fmtBytes(slot.fileSizeBytes)}` : ''}
                  </div>
                ) : (
                  <div className="v2-muted" style={{ fontSize: 11.5 }}>
                    {slot.defaultPreserveAlpha
                      ? '支持直接导入技能演出生成器导出的透明 WebM / APNG，或一键前往生成器制作。'
                      : '支持导入 MP4 / WebM / GIF 或已有 .usm 文件。'}
                  </div>
                )}

                <div className={styles.cpCardActions} style={{ marginTop: 'auto', paddingTop: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="v2-btn line"
                    onClick={() =>
                      post({
                        type: 'cpPickCharacterVideo',
                        packId,
                        heroId: currentHero.heroId,
                        skinItemId,
                        videoKey: slot.videoKey,
                        label: `${currentHero.heroName} · ${slot.label}`,
                        recommendedWidth: slot.recommendedWidth,
                        recommendedHeight: slot.recommendedHeight,
                        defaultPreserveAlpha: slot.defaultPreserveAlpha,
                      })
                    }
                  >
                    <UploadIcon /> 导入视频 / 动图
                  </button>
                  {slot.defaultPreserveAlpha ? (
                    <button
                      type="button"
                      className="v2-btn primary"
                      onClick={() =>
                        openCutin({
                          packId,
                          heroId: currentHero.heroId,
                          skinItemId,
                          heroName: currentHero.heroName,
                          skinName: workspace?.skinName || '当前皮肤',
                          videoKey: slot.videoKey,
                          label: slot.label,
                        })
                      }
                    >
                      <FilmIcon /> 技能演出制作
                    </button>
                  ) : null}
                  {slot.isCustomized && slot.customFromFile ? (
                    <button
                      type="button"
                      className="v2-btn ghost"
                      title="在资源管理器中显示"
                      aria-label="打开文件所在位置"
                      onClick={() =>
                        post({ type: 'cpRevealPackFile', packId, relativePath: slot.customFromFile })
                      }
                    >
                      <FolderIcon />
                    </button>
                  ) : null}
                  {slot.isCustomized ? (
                    <button
                      type="button"
                      className="v2-btn ghost"
                      title="还原原版视频"
                      aria-label="还原技能视频"
                      onClick={() =>
                        post({
                          type: 'cpRemoveCharacterVideo',
                          packId,
                          heroId: currentHero.heroId,
                          skinItemId,
                          videoKey: slot.videoKey,
                        })
                      }
                    >
                      <TrashIcon />
                    </button>
                  ) : null}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

export function CpCharacterTexturesPanel({
  packId,
  currentHero,
  skinItemId,
  workspace,
}: {
  packId: string;
  currentHero: CpHeroScopeSummary;
  skinItemId: number;
  workspace: CpCharacterWorkspace | null;
}) {
  return (
    <div className={styles.cpTexGrid}>
      {(workspace?.textureSlots || []).map((slot) => (
        <article key={slot.assetKey} className={`v2-card ${styles.cpTexCard} ${slot.isCustomized ? styles.isCustom : ''}`}>
          <div className={styles.cpTexThumb}>
            {slot.isCustomized && slot.previewUrl ? (
              <img src={slot.previewUrl} alt={slot.label} loading="lazy" decoding="async" />
            ) : (
              <span className="v2-muted" style={{ fontSize: 11 }}>
                原版
              </span>
            )}
            {slot.isCustomized ? <span className="v2-badge pink">已替换</span> : null}
          </div>
          <div className={styles.cpCardBody}>
            <div className={styles.cpCardTitle}>{slot.label}</div>
            <div className="v2-muted" style={{ fontSize: 11 }}>
              {slot.recommendedWidth}×{slot.recommendedHeight}
            </div>
            <div className={styles.cpCardActions}>
              <button
                type="button"
                className="v2-btn line"
                onClick={() =>
                  post({
                    type: 'cpPickCharacterTexture',
                    packId,
                    assetKey: slot.assetKey,
                    heroId: currentHero.heroId,
                    skinItemId,
                  })
                }
              >
                <UploadIcon /> 选择图片
              </button>
              {slot.isCustomized && slot.customFromFile ? (
                <button
                  type="button"
                  className="v2-btn ghost"
                  title="打开文件所在位置"
                  aria-label="打开贴图文件"
                  onClick={() =>
                    post({ type: 'cpRevealPackFile', packId, relativePath: slot.customFromFile })
                  }
                >
                  <FolderIcon />
                </button>
              ) : null}
              {slot.isCustomized ? (
                <button
                  type="button"
                  className="v2-btn ghost"
                  title="还原"
                  aria-label="还原贴图"
                  onClick={() =>
                    post({
                      type: 'cpRemoveCharacterTexture',
                      packId,
                      assetKey: slot.assetKey,
                      heroId: currentHero.heroId,
                      skinItemId,
                    })
                  }
                >
                  <TrashIcon />
                </button>
              ) : null}
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

export function CpCharacterAnimationsPanel({
  packId,
  currentHero,
  skinItemId,
  animations,
  activeAnim,
  customActionName,
  onCustomActionNameChange,
  onAddCustomAction,
  onSelectAction,
  fps,
  loop,
  pivotX,
  pivotY,
  ppu,
  scale,
  onFpsChange,
  onLoopChange,
  onPivotXChange,
  onPivotYChange,
  onPpuChange,
  onScaleChange,
}: {
  packId: string;
  currentHero: CpHeroScopeSummary;
  skinItemId: number;
  animations: CpHeroAnimEntry[];
  activeAnim: CpHeroAnimEntry | undefined;
  customActionName: string;
  onCustomActionNameChange: (val: string) => void;
  onAddCustomAction: () => void;
  onSelectAction: (action: string) => void;
  fps: number;
  loop: boolean;
  pivotX: number;
  pivotY: number;
  ppu: number;
  scale: number;
  onFpsChange: (v: number) => void;
  onLoopChange: (v: boolean) => void;
  onPivotXChange: (v: number) => void;
  onPivotYChange: (v: number) => void;
  onPpuChange: (v: number) => void;
  onScaleChange: (v: number) => void;
}) {
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);

  return (
    <div className={styles.cpAnimStudio}>
      <div className={`v2-card ${styles.cpAnimListPanel}`}>
        <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
          <input
            type="text"
            className="v2-input"
            style={{ height: 30, fontSize: 12 }}
            placeholder="自定义动作名…"
            value={customActionName}
            onChange={(e) => onCustomActionNameChange(e.target.value)}
          />
          <button
            type="button"
            className="v2-btn line"
            title="添加动作"
            aria-label="添加动作"
            onClick={onAddCustomAction}
          >
            <PlusIcon />
          </button>
        </div>
        <div className={styles.cpAnimList}>
          {animations.map((a) => (
            <button
              key={a.actionName}
              type="button"
              className={`${styles.cpAnimItem} ${activeAnim?.actionName === a.actionName ? 'on' : ''}`}
              onClick={() => onSelectAction(a.actionName)}
            >
              <span>{a.actionName}</span>
              {a.isCustomized ? (
                <span className="v2-tag pink">{a.frameCount}f</span>
              ) : (
                <span className="v2-muted" style={{ fontSize: 11 }}>
                  原版
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {activeAnim ? (
        <div className={`v2-card ${styles.cpAnimEditor}`}>
          <div className={styles.cpAnimEditorHead}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 14 }}>{activeAnim.actionName}</strong>
              {activeAnim.atlasWidth > 0 ? (
                <span className="v2-tag">
                  {activeAnim.atlasWidth}×{activeAnim.atlasHeight}
                </span>
              ) : null}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="v2-btn primary"
                onClick={() =>
                  post({
                    type: 'cpPackCharacterFrames',
                    packId,
                    heroId: currentHero.heroId,
                    skinItemId,
                    actionName: activeAnim.actionName,
                    fps,
                    loop,
                    pivotX,
                    pivotY,
                    ppu,
                    scale,
                  })
                }
              >
                <UploadIcon /> 导入序列帧
              </button>
              <button
                type="button"
                className="v2-btn line"
                onClick={() =>
                  post({
                    type: 'cpPackCharacterFramesFromFolder',
                    packId,
                    heroId: currentHero.heroId,
                    skinItemId,
                    actionName: activeAnim.actionName,
                    fps,
                    loop,
                    pivotX,
                    pivotY,
                    ppu,
                    scale,
                  })
                }
              >
                <FolderIcon /> 从文件夹导入
              </button>
              <button
                type="button"
                className="v2-btn line"
                onClick={() =>
                  post({
                    type: 'cpImportCharacterAtlas',
                    packId,
                    heroId: currentHero.heroId,
                    skinItemId,
                    actionName: activeAnim.actionName,
                    fps,
                    loop,
                    pivotX,
                    pivotY,
                    ppu,
                    scale,
                  })
                }
              >
                导入图集
              </button>
              {activeAnim.isCustomized ? (
                <button
                  type="button"
                  className="v2-btn line"
                  title="将当前动作图集拆分为逐帧 PNG 到文件夹，方便外部绘图软件修改"
                  onClick={() =>
                    post({
                      type: 'cpExportCharacterAnimFrames',
                      packId,
                      heroId: currentHero.heroId,
                      skinItemId,
                      actionName: activeAnim.actionName,
                    })
                  }
                >
                  <DownloadIcon /> 导出散帧
                </button>
              ) : null}
              {activeAnim.isCustomized ? (
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={() =>
                    post({
                      type: 'cpRemoveCharacterAnim',
                      packId,
                      heroId: currentHero.heroId,
                      skinItemId,
                      actionName: activeAnim.actionName,
                    })
                  }
                >
                  <TrashIcon /> 还原
                </button>
              ) : null}
            </div>
          </div>

          <SpriteAtlasPlayer
            anim={activeAnim}
            previewFps={fps}
            previewLoop={loop}
            fallbackPivotX={pivotX}
            fallbackPivotY={pivotY}
            onReplaceFrame={(frameIndex) =>
              post({
                type: 'cpReplaceCharacterAnimFrame',
                packId,
                heroId: currentHero.heroId,
                skinItemId,
                actionName: activeAnim.actionName,
                frameIndex,
              })
            }
            onInsertFrames={(insertIndex) =>
              post({
                type: 'cpInsertCharacterAnimFrames',
                packId,
                heroId: currentHero.heroId,
                skinItemId,
                actionName: activeAnim.actionName,
                insertIndex,
              })
            }
            onDeleteFrame={(frameIndex) =>
              openConfirmDelete({
                title: `删除「${activeAnim.actionName}」第 ${frameIndex + 1} 帧？`,
                lines: [
                  '删除后会自动重新打包图集并保留其他帧的画面与锚点。',
                  '若需留底，可先点击「导出当前帧」备份。',
                ],
                okLabel: '删除该帧',
                onConfirm: () =>
                  post({
                    type: 'cpDeleteCharacterAnimFrame',
                    packId,
                    heroId: currentHero.heroId,
                    skinItemId,
                    actionName: activeAnim.actionName,
                    frameIndex,
                  }),
              })
            }
            onMoveFrame={(fromIndex, toIndex) =>
              post({
                type: 'cpMoveCharacterAnimFrame',
                packId,
                heroId: currentHero.heroId,
                skinItemId,
                actionName: activeAnim.actionName,
                fromIndex,
                toIndex,
              })
            }
            onExportSingleFrame={(frameIndex) =>
              post({
                type: 'cpExportCharacterAnimSingleFrame',
                packId,
                heroId: currentHero.heroId,
                skinItemId,
                actionName: activeAnim.actionName,
                frameIndex,
              })
            }
          />

          <div className={styles.cpAnimParams}>
            <label className={sharedStyles.cpField}>
              <span>FPS</span>
              <NumberInput
                className="v2-input"
                min={1}
                max={120}
                step={1}
                integer
                value={fps}
                onValueChange={onFpsChange}
              />
            </label>
            <label className={sharedStyles.cpField}>
              <span>锚点 X</span>
              <NumberInput
                className="v2-input"
                step={0.01}
                value={pivotX}
                onValueChange={onPivotXChange}
              />
            </label>
            <label className={sharedStyles.cpField}>
              <span>锚点 Y</span>
              <NumberInput
                className="v2-input"
                step={0.01}
                value={pivotY}
                onValueChange={onPivotYChange}
              />
            </label>
            <label className={sharedStyles.cpField}>
              <span>PPU</span>
              <NumberInput
                className="v2-input"
                min={1}
                step={10}
                value={ppu}
                onValueChange={onPpuChange}
              />
            </label>
            <label className={sharedStyles.cpField}>
              <span>缩放</span>
              <NumberInput
                className="v2-input"
                min={0.1}
                max={10}
                step={0.05}
                value={scale}
                onValueChange={onScaleChange}
              />
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <label className={sharedStyles.cpTogglePill} style={{ height: 34 }}>
                <input
                  type="checkbox"
                  checked={loop}
                  onChange={(e) => onLoopChange(e.target.checked)}
                />
                <span>循环</span>
              </label>
              {activeAnim.isCustomized ? (
                <button
                  type="button"
                  className="v2-btn line"
                  onClick={() =>
                    post({
                      type: 'cpUpdateCharacterAnim',
                      packId,
                      heroId: currentHero.heroId,
                      skinItemId,
                      actionName: activeAnim.actionName,
                      fps,
                      loop,
                      pivotX,
                      pivotY,
                      ppu,
                      scale,
                    })
                  }
                >
                  保存参数
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
