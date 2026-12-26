import { useEffect, useMemo, useState } from 'react';
import { post } from '@/bridge/host';
import { ProgressBar } from '@/ui/ProgressBar';
import { DownloadIcon, FolderIcon, RefreshIcon, SearchIcon } from '@/ui/icons';
import { SkinsSkeletonGrid } from './skinsHelpers';
import { useSkinsStore } from './skinsStore';
import styles from './SkinsContentPatcher.module.css';
import sharedStyles from './SkinsLayout.module.css';
import {
  CpCharacterAnimationsPanel,
  CpCharacterTexturesPanel,
  CpCharacterVideosPanel,
} from './cp/CpCharacterMediaPanels';
import { GameSkinExportModal } from './cp/GameSkinExportModal';

export function CpCharactersPanel({ packId }: { packId: string }) {
  const heroesLoadedForPack = useSkinsStore((s) => s.cpHeroesLoadedForPack);
  const heroes = useSkinsStore((s) => s.cpHeroes);
  const heroId = useSkinsStore((s) => s.cpCharHeroId);
  const skinItemId = useSkinsStore((s) => s.cpCharSkinId);
  const workspace = useSkinsStore((s) => s.cpCharacterWorkspace);
  const exportTasks = useSkinsStore((s) => s.charExportTasks);
  const exportResult = useSkinsStore((s) => s.cpCharacterExportResult);
  const dismissExportResult = useSkinsStore((s) => s.dismissCpCharacterExportResult);
  const setCharTarget = useSkinsStore((s) => s.setCpCharacterTarget);

  const [heroQuery, setHeroQuery] = useState('');
  const [subMode, setSubMode] = useState<'animations' | 'textures' | 'videos'>('animations');
  const [selectedAction, setSelectedAction] = useState('Idle');
  const [customActionName, setCustomActionName] = useState('');
  const [exportModalOpen, setExportModalOpen] = useState(false);

  const [fps, setFps] = useState(30);
  const [loop, setLoop] = useState(true);
  const [pivotX, setPivotX] = useState(0.5);
  const [pivotY, setPivotY] = useState(0.1);
  const [ppu, setPpu] = useState(100);
  const [scale, setScale] = useState(1.0);

  const activeCpExportTask = useMemo(
    () =>
      exportTasks.find(
        (t) =>
          (t.status === 'queued' || t.status === 'running') &&
          typeof t.packageId === 'string' &&
          t.packageId.startsWith('cp-char-'),
      ) || null,
    [exportTasks],
  );

  useEffect(() => {
    if (packId && heroesLoadedForPack !== packId) {
      post({ type: 'cpGetHeroes', packId });
    }
  }, [packId, heroesLoadedForPack]);

  useEffect(() => {
    if (!packId || heroId <= 0) return;
    if (
      workspace &&
      workspace.packId === packId &&
      workspace.heroId === heroId &&
      workspace.skinItemId === skinItemId
    ) {
      return;
    }
    post({ type: 'cpGetCharacterWorkspace', packId, heroId, skinItemId });
  }, [packId, heroId, skinItemId, workspace]);

  const currentHero = useMemo(
    () => heroes.find((h) => h.heroId === heroId) || heroes[0],
    [heroes, heroId],
  );

  const filteredHeroes = useMemo(() => {
    const q = heroQuery.trim().toLowerCase();
    if (!q) return heroes;
    return heroes.filter(
      (h) => h.heroName.toLowerCase().includes(q) || String(h.heroId).includes(q),
    );
  }, [heroes, heroQuery]);

  const animations = workspace?.animations || [];
  const activeAnim = useMemo(
    () => animations.find((a) => a.actionName === selectedAction) || animations[0],
    [animations, selectedAction],
  );

  useEffect(() => {
    if (!activeAnim) return;
    setFps(activeAnim.fps || 30);
    setLoop(activeAnim.loop ?? true);
    setPivotX(activeAnim.pivotX ?? 0.5);
    setPivotY(activeAnim.pivotY ?? 0.1);
    setPpu(activeAnim.pixelsPerUnit || 100);
    setScale(activeAnim.scale || 1.0);
  }, [activeAnim]);

  const addCustomAction = () => {
    const clean = customActionName.trim();
    if (!clean || !packId || !currentHero) return;
    setSelectedAction(clean);
    setCustomActionName('');
    post({
      type: 'cpPackCharacterFrames',
      packId,
      heroId: currentHero.heroId,
      skinItemId,
      actionName: clean,
      fps,
      loop,
      pivotX,
      pivotY,
      ppu,
      scale,
    });
  };

  if (heroesLoadedForPack !== packId) {
    return <SkinsSkeletonGrid count={4} />;
  }

  return (
    <div className={sharedStyles.cpCharLayout}>
      <aside className={`v2-card ${sharedStyles.cpCharSidebar}`}>
        <div className="v2-search" style={{ marginBottom: 8 }}>
          <SearchIcon />
          <input
            type="search"
            placeholder="搜索角色…"
            value={heroQuery}
            onChange={(e) => setHeroQuery(e.target.value)}
          />
        </div>

        <div className={sharedStyles.cpHeroList}>
          {filteredHeroes.map((h) => {
            const isSelected = currentHero?.heroId === h.heroId;
            const totalCustom = h.customTextureCount + h.customAnimCount + (h.customVideoCount || 0);
            return (
              <button
                key={h.heroId}
                type="button"
                className={`${sharedStyles.cpHeroItem} ${isSelected ? 'on' : ''}`}
                onClick={() => setCharTarget(h.heroId, 0)}
              >
                <span>
                  <strong>{h.heroName}</strong>{' '}
                  <small className="v2-muted">#{h.heroId}</small>
                </span>
                {totalCustom > 0 ? <span className="v2-tag pink">{totalCustom}</span> : null}
              </button>
            );
          })}
        </div>
      </aside>

      <section className={sharedStyles.cpCharMain}>
        {currentHero ? (
          <>
            <div className={`v2-card ${styles.cpCharScopeBar}`}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 15 }}>
                  {currentHero.heroName}
                </strong>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                  <span className="v2-muted">皮肤：</span>
                  <select
                    className="v2-select"
                    style={{ height: 30, fontSize: 12.5 }}
                    value={skinItemId}
                    onChange={(e) => setCharTarget(currentHero.heroId, Number(e.target.value))}
                  >
                    {currentHero.skins.map((s) => {
                      const cnt = s.customAnimCount + (s.customVideoCount || 0);
                      return (
                        <option key={s.skinItemId} value={s.skinItemId}>
                          {s.skinItemId === 0 ? '全部皮肤' : `${s.skinName} (${s.skinItemId})`}
                          {cnt > 0 ? ` · ${cnt}` : ''}
                        </option>
                      );
                    })}
                  </select>
                </label>
                <button
                  type="button"
                  className="v2-btn line"
                  disabled={Boolean(activeCpExportTask)}
                  onClick={() => setExportModalOpen(true)}
                  title="从本地游戏资源提取当前角色当前皮肤的立绘与动作作为示例"
                >
                  <DownloadIcon /> 从游戏导出皮肤示例
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <div className={styles.cpSubtabs} role="tablist" aria-label="角色编辑分区">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={subMode === 'animations'}
                    className={styles.cpSubtab}
                    onClick={() => setSubMode('animations')}
                  >
                    动作 ({animations.filter((a) => a.isCustomized).length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={subMode === 'textures'}
                    className={styles.cpSubtab}
                    onClick={() => setSubMode('textures')}
                  >
                    立绘与贴图 ({(workspace?.textureSlots || []).filter((t) => t.isCustomized).length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={subMode === 'videos'}
                    className={styles.cpSubtab}
                    onClick={() => setSubMode('videos')}
                  >
                    技能视频 ({(workspace?.videoSlots || []).filter((v) => v.isCustomized).length})
                  </button>
                </div>
                <button
                  type="button"
                  className="v2-btn ghost"
                  title="刷新"
                  aria-label="刷新角色数据"
                  onClick={() => post({ type: 'cpGetHeroes', packId })}
                >
                  <RefreshIcon />
                </button>
              </div>
            </div>

            {activeCpExportTask ? (
              <div className={`v2-card ${styles.cpCharExportBanner}`} role="status" aria-live="polite">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontSize: 12.5 }}>
                    <strong>{activeCpExportTask.name || '正在导出游戏原版皮肤示例'}</strong>
                    {' · '}
                    {activeCpExportTask.message || '准备中…'}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: 12.5, fontVariantNumeric: 'tabular-nums' }}>
                      {activeCpExportTask.percent ?? 0}%
                    </strong>
                    <button
                      type="button"
                      className="v2-btn ghost"
                      onClick={() => post({ type: 'characterExportCancel', taskId: activeCpExportTask.taskId })}
                    >
                      取消
                    </button>
                  </div>
                </div>
                <ProgressBar value={activeCpExportTask.percent ?? 0} label="角色原皮导出进度" />
              </div>
            ) : null}

            {exportResult && exportResult.heroId === currentHero.heroId ? (
              <div className={`v2-card ${styles.cpCharExportBanner} is-done`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12.5 }}>
                    {exportResult.mode === 'folder' ? '参考示例已导出' : '已导入当前内容包'}：
                    <strong>{exportResult.images}</strong> 张贴图、<strong>{exportResult.actions}</strong> 个动作（
                    <strong>{exportResult.frames}</strong> 帧）
                    {exportResult.skippedRules > 0 ? `，已跳过 ${exportResult.skippedRules} 项已有自定义` : ''}
                    {exportResult.missing.length > 0 ? `；缺失 ${exportResult.missing.length} 项` : ''}
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {exportResult.outputDirectory ? (
                      <button
                        type="button"
                        className="v2-btn line"
                        onClick={() => post({ type: 'cpRevealPackFile', packId, directory: exportResult.outputDirectory })}
                      >
                        <FolderIcon /> 打开目录
                      </button>
                    ) : null}
                    <button type="button" className="v2-btn ghost" onClick={dismissExportResult}>
                      知道了
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {subMode === 'videos' ? (
              <CpCharacterVideosPanel
                packId={packId}
                currentHero={currentHero}
                skinItemId={skinItemId}
                workspace={workspace}
              />
            ) : subMode === 'textures' ? (
              <CpCharacterTexturesPanel
                packId={packId}
                currentHero={currentHero}
                skinItemId={skinItemId}
                workspace={workspace}
              />
            ) : (
              <CpCharacterAnimationsPanel
                packId={packId}
                currentHero={currentHero}
                skinItemId={skinItemId}
                animations={animations}
                activeAnim={activeAnim}
                customActionName={customActionName}
                onCustomActionNameChange={setCustomActionName}
                onAddCustomAction={addCustomAction}
                onSelectAction={setSelectedAction}
                fps={fps}
                loop={loop}
                pivotX={pivotX}
                pivotY={pivotY}
                ppu={ppu}
                scale={scale}
                onFpsChange={setFps}
                onLoopChange={setLoop}
                onPivotXChange={setPivotX}
                onPivotYChange={setPivotY}
                onPpuChange={setPpu}
                onScaleChange={setScale}
              />
            )}

            <GameSkinExportModal
              open={exportModalOpen}
              onClose={() => setExportModalOpen(false)}
              packId={packId}
              hero={currentHero}
              selectedSkinItemId={skinItemId}
              defaultCacheDir={workspace?.templateCacheDirectory || ''}
            />
          </>
        ) : null}
      </section>
    </div>
  );
}
