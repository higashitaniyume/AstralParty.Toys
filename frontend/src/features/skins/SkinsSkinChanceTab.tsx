import { useEffect, useMemo, useRef, useState } from 'react';
import { post } from '@/bridge/host';
import { useAppStore } from '@/stores/appStore';
import { useWorkshopStore } from '@/features/workshop/workshopStore';
import { NumberInput } from '@/ui/NumberInput';
import {
  ChevronDownIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FolderIcon,
  InfoIcon,
  RefreshIcon,
  SearchIcon,
  SlidersIcon,
  UploadIcon,
} from '@/ui/icons';
import { SkinsFrameHead, SkinsSkeletonGrid } from './skinsHelpers';
import {
  useSkinsStore,
  type SkinChanceDetail,
  type SkinChanceSkinSummary,
  type SkinChanceStage,
} from './skinsStore';
import styles from './SkinsAppearance.module.css';
import sharedStyles from './SkinsLayout.module.css';

const MOD_ID = 'SkinChanceMod';
const UNKNOWN_HERO_KEY = '0';

interface HeroGroup {
  key: string;
  heroId: number;
  heroName: string;
  skins: SkinChanceSkinSummary[];
  configuredSkins: number;
}

function StageCard({
  folder,
  stage,
  onConfirmReset,
}: {
  folder: string;
  stage: SkinChanceStage;
  onConfirmReset: (stage: SkinChanceStage) => void;
}) {
  const [hpPercent, setHpPercent] = useState(stage.hpPercent);
  const [scale, setScale] = useState(Number(stage.scale ?? 1));
  const [offsetX, setOffsetX] = useState(Number(stage.offsetX ?? 0));
  const [offsetY, setOffsetY] = useState(Number(stage.offsetY ?? 0));

  useEffect(() => {
    setHpPercent(stage.hpPercent);
    setScale(Number(stage.scale ?? 1));
    setOffsetX(Number(stage.offsetX ?? 0));
    setOffsetY(Number(stage.offsetY ?? 0));
  }, [stage.hpPercent, stage.offsetX, stage.offsetY, stage.scale]);

  return (
    <div className={styles.v2ScStage}>
      <div className={styles.v2ScStageHead}>
        <b>血量 ≤ {stage.hpPercent}%</b>
        <span className="v2-muted">
          {stage.isOriginal
            ? '使用游戏原图'
            : stage.hasImage
              ? `${stage.width}×${stage.height} · ${stage.fileName || ''}`
              : '配置指向的图片不存在'}
        </span>
        <span className="v2-top-spacer" />
        <button
          type="button"
          className="v2-btn line"
          onClick={() => post({ type: 'skinChancePickImage', folder, index: stage.index })}
        >
          <UploadIcon />
          选择图片…
        </button>
        <button
          type="button"
          className="v2-btn ghost"
          disabled={Boolean(stage.isOriginal)}
          onClick={() => onConfirmReset(stage)}
        >
          恢复原图
        </button>
      </div>
      <div className={styles.v2ScStageBody}>
        <div className={styles.v2ScThumb}>
          {stage.preview ? (
            <img src={stage.preview} alt="" loading="lazy" />
          ) : (
            <span className={styles.v2ScPlaceholder}>
              {stage.isOriginal ? '游戏原图' : stage.hasImage ? '预览加载中…' : '缺图'}
            </span>
          )}
        </div>
        <div className={styles.v2ScFields}>
          <label>
            血量上限 (%)
            <NumberInput
              min={1}
              max={100}
              step={1}
              integer
              value={hpPercent}
              onValueChange={setHpPercent}
            />
          </label>
          <label>
            缩放
            <NumberInput
              min={0.05}
              max={5}
              step={0.05}
              value={scale}
              onValueChange={setScale}
            />
          </label>
          <label>
            水平偏移
            <NumberInput
              step={1}
              value={offsetX}
              onValueChange={setOffsetX}
            />
          </label>
          <label>
            垂直偏移
            <NumberInput
              step={1}
              value={offsetY}
              onValueChange={setOffsetY}
            />
          </label>
          <button
            type="button"
            className="v2-btn primary"
            onClick={() =>
              post({
                type: 'skinChanceSetStage',
                folder,
                index: stage.index,
                hpPercent,
                scale,
                offsetX,
                offsetY,
              })
            }
          >
            保存这一档
          </button>
        </div>
      </div>
    </div>
  );
}

export function SkinsSkinChanceTab({ onManageGames }: { onManageGames: () => void }) {
  const navigate = useAppStore((s) => s.navigate);
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);

  const asked = useSkinsStore((s) => s.skinChanceAsked);
  const state = useSkinsStore((s) => s.skinChanceState);
  const detail = useSkinsStore((s) => s.skinChanceDetail);
  const detailLoading = useSkinsStore((s) => s.skinChanceDetailLoading);
  const busy = useSkinsStore((s) => s.skinChanceBusy);
  const busyMsg = useSkinsStore((s) => s.skinChanceBusyMsg);
  const q = useSkinsStore((s) => s.skinChanceQuery);
  const hero = useSkinsStore((s) => s.skinChanceHero);
  const only = useSkinsStore((s) => s.skinChanceOnly);
  const market = useSkinsStore((s) => s.skinChanceMarket);
  const marketBusy = useSkinsStore((s) => s.skinChanceMarketBusy);
  const install = useSkinsStore((s) => s.skinChanceInstall);

  const setHero = useSkinsStore((s) => s.setSkinChanceHero);
  const setQuery = useSkinsStore((s) => s.setSkinChanceQuery);
  const setOnly = useSkinsStore((s) => s.setSkinChanceOnly);
  const openDetail = useSkinsStore((s) => s.openSkinChanceDetail);
  const startInstall = useSkinsStore((s) => s.startSkinChanceInstall);
  const startMarketCheck = useSkinsStore((s) => s.startSkinChanceMarketCheck);

  const [selectedFolder, setSelectedFolder] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hideFightVideo, setHideFightVideo] = useState(true);
  const [reloadSeconds, setReloadSeconds] = useState(2);
  const [editKey, setEditKey] = useState('F12');
  const [rawJson, setRawJson] = useState('');
  const lastRequestedFolderRef = useRef('');

  useEffect(() => {
    if (!asked) {
      useSkinsStore.setState({ skinChanceAsked: true });
      post({ type: 'skinChanceGet' });
    }
  }, [asked]);

  useEffect(() => {
    if (state?.root) {
      setHideFightVideo(Boolean(state.root.hideFightVideo));
      setReloadSeconds(Number(state.root.reloadSeconds) || 2);
      setEditKey(state.root.editKey || 'F12');
    }
  }, [state?.root]);

  const skins = state?.skins || [];

  // 按人物分组，人物内再按皮肤分类
  const heroGroups = useMemo<HeroGroup[]>(() => {
    const needle = q.trim().toLowerCase();
    const map = new Map<string, HeroGroup>();

    for (const skin of skins) {
      const heroId = Number(skin.heroId || 0);
      const key = heroId > 0 ? String(heroId) : UNKNOWN_HERO_KEY;
      const heroName = skin.heroName || (heroId > 0 ? `角色 ${heroId}` : '其他皮肤');

      if (only && !(skin.configured && skin.configured > 0)) continue;

      if (needle) {
        const hitHero = heroName.toLowerCase().includes(needle) || key.includes(needle);
        const hitSkin = [skin.name, skin.folder, String(skin.itemId ?? '')].some((val) =>
          String(val || '').toLowerCase().includes(needle),
        );
        if (!hitHero && !hitSkin) continue;
      }

      let group = map.get(key);
      if (!group) {
        group = {
          key,
          heroId,
          heroName,
          skins: [],
          configuredSkins: 0,
        };
        map.set(key, group);
      }
      group.skins.push(skin);
      if ((skin.configured ?? 0) > 0) group.configuredSkins += 1;
    }

    return [...map.values()].sort((a, b) => {
      if (a.heroId === 0 && b.heroId !== 0) return 1;
      if (b.heroId === 0 && a.heroId !== 0) return -1;
      return a.heroId - b.heroId;
    });
  }, [skins, only, q]);

  // 解析当前选中的人物与皮肤
  const activeHeroGroup = useMemo<HeroGroup | null>(() => {
    if (heroGroups.length === 0) return null;
    if (hero && hero !== 'all') {
      const exact = heroGroups.find((g) => g.key === hero);
      if (exact) return exact;
    }
    return heroGroups.find((g) => g.configuredSkins > 0) ?? heroGroups[0] ?? null;
  }, [heroGroups, hero]);

  const activeSkinSummary = useMemo<SkinChanceSkinSummary | null>(() => {
    if (!activeHeroGroup || activeHeroGroup.skins.length === 0) return null;
    if (selectedFolder) {
      const match = activeHeroGroup.skins.find((s) => s.folder === selectedFolder);
      if (match) return match;
    }
    if (detail?.folder) {
      const fromDetail = activeHeroGroup.skins.find((s) => s.folder === detail.folder);
      if (fromDetail) return fromDetail;
    }
    return (
      activeHeroGroup.skins.find((s) => (s.configured ?? 0) > 0) ??
      activeHeroGroup.skins[0] ??
      null
    );
  }, [activeHeroGroup, selectedFolder, detail?.folder]);

  // 自动拉取当前选中皮肤的带缩略图详情
  useEffect(() => {
    if (!state?.modInstalled || !state?.compatible || !activeSkinSummary) return;
    const folder = activeSkinSummary.folder;
    if (detail?.folder === folder) {
      lastRequestedFolderRef.current = folder;
      return;
    }
    if (lastRequestedFolderRef.current === folder) return;
    lastRequestedFolderRef.current = folder;
    openDetail(folder);
  }, [state?.modInstalled, state?.compatible, activeSkinSummary, detail?.folder, openDetail]);

  const activeDetail: SkinChanceDetail | null =
    activeSkinSummary && detail?.folder === activeSkinSummary.folder ? detail : null;

  useEffect(() => {
    if (activeDetail) {
      setRawJson(activeDetail.rawJson || '');
    } else {
      setRawJson('');
    }
  }, [activeDetail]);

  const openMarketPage = () => {
    useWorkshopStore.getState().openDetailState(MOD_ID, 'mod', 'details');
    navigate('workshopDetail');
    post({ type: 'workshopDetail', id: MOD_ID, refresh: true });
  };

  const selectHero = (group: HeroGroup) => {
    setHero(group.key);
    const nextSkin = group.skins.find((s) => (s.configured ?? 0) > 0) ?? group.skins[0];
    if (nextSkin) {
      setSelectedFolder(nextSkin.folder);
      lastRequestedFolderRef.current = nextSkin.folder;
      openDetail(nextSkin.folder);
    }
  };

  const selectSkin = (skin: SkinChanceSkinSummary) => {
    setSelectedFolder(skin.folder);
    if (detail?.folder !== skin.folder) {
      lastRequestedFolderRef.current = skin.folder;
      openDetail(skin.folder);
    }
  };

  const busyNotice = busy ? (
    <div className="v2-notice">
      <InfoIcon />
      <span style={{ flex: 1 }}>{busyMsg || '正在处理…'}</span>
    </div>
  ) : null;

  if (!state) {
    return (
      <>
        <SkinsFrameHead onManageGames={onManageGames} />
        <SkinsSkeletonGrid count={8} />
      </>
    );
  }

  if (!state.gameDirectory) {
    return (
      <>
        <SkinsFrameHead onManageGames={onManageGames} />
        <div className="v2-empty">还没有选择游戏目录</div>
      </>
    );
  }

  if (!state.loaderInstalled) {
    return (
      <>
        <SkinsFrameHead onManageGames={onManageGames} />
        <div className="v2-notice">
          <InfoIcon />
          <span style={{ flex: 1 }}>
            战损立绘靠加载器里的模组实现，要先到「模组」页安装 CesiumLoader
          </span>
        </div>
        <div className="v2-toolbar">
          <button type="button" className="v2-btn primary" onClick={() => navigate('mods')}>
            去模组页
          </button>
        </div>
      </>
    );
  }

  if (!state.modInstalled) {
    const pct = typeof install?.percent === 'number' ? install.percent : null;
    const installLabel =
      install?.phase === 'download'
        ? '正在下载模组…'
        : install?.phase === 'verify'
          ? '正在校验安装包…'
          : install?.phase === 'install'
            ? '正在写入模组目录…'
            : '正在准备安装…';

    return (
      <>
        <SkinsFrameHead onManageGames={onManageGames} />
        {install ? (
          <div className="v2-card" style={{ padding: '14px 18px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <b style={{ fontWeight: 500 }}>{installLabel}</b>
              <span className="v2-muted">{pct === null ? '' : `${pct}%`}</span>
            </div>
            <div className="v2-bar" style={{ maxWidth: 'none', marginTop: 8 }}>
              <div style={{ width: `${pct === null ? 15 : pct}%` }} />
            </div>
          </div>
        ) : null}

        <div className="v2-card" style={{ padding: 18 }}>
          <h3 style={{ margin: '0 0 6px' }}>还没有安装战损立绘</h3>
          <p className="v2-muted" style={{ margin: '0 0 12px' }}>
            这个页面由 TenkinMori 的 <b>SkinChanceMod</b>
            （MIT）实现：按血量把局内左下角自己的立绘换成配置里的贴图。工具箱不内置这个模组，直接从市场安装即可。
          </p>
          <div className="v2-toolbar" style={{ margin: 0 }}>
            <button
              type="button"
              className="v2-btn primary"
              disabled={Boolean(install)}
              onClick={startInstall}
            >
              <DownloadIcon />
              从市场安装
            </button>
            <button type="button" className="v2-btn line" onClick={openMarketPage}>
              <ExternalLinkIcon />
              去市场看详情
            </button>
            <button
              type="button"
              className="v2-btn ghost"
              onClick={() => post({ type: 'skinChanceGet' })}
            >
              重新检测
            </button>
          </div>
        </div>

        {state.gameRunning ? (
          <div className="v2-notice">
            <InfoIcon />
            <span style={{ flex: 1 }}>游戏正在运行：装模组不影响，但要重启游戏才会加载。</span>
          </div>
        ) : null}
      </>
    );
  }

  if (!state.compatible) {
    return (
      <>
        <SkinsFrameHead onManageGames={onManageGames} />
        <div className="v2-notice">
          <InfoIcon />
          <span style={{ flex: 1 }}>
            当前安装的战损立绘版本太旧（需要 1.2.0 以上才支持每张皮肤一份配置）。请到市场更新后再用这个页面。
          </span>
        </div>
        <div className="v2-toolbar">
          <button type="button" className="v2-btn primary" onClick={openMarketPage}>
            去市场更新
          </button>
          <button
            type="button"
            className="v2-btn ghost"
            onClick={() => post({ type: 'skinChanceGet' })}
          >
            重新检测
          </button>
        </div>
      </>
    );
  }

  const latest = market?.latestVersion || '';
  const newer = Boolean(latest && latest !== state.installedVersion);
  const displayStages = [
    ...((activeDetail?.stages ?? activeSkinSummary?.stages) || []),
  ].sort((a, b) => b.hpPercent - a.hpPercent);

  return (
    <>
      <SkinsFrameHead
        onManageGames={onManageGames}
        action={
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`v2-btn ${settingsOpen ? 'line' : 'ghost'}`}
              onClick={() => setSettingsOpen((v) => !v)}
            >
              <SlidersIcon />
              模组设置
            </button>
            <button
              type="button"
              className="v2-btn ghost"
              onClick={() => post({ type: 'skinChanceOpenFolder' })}
            >
              <FolderIcon />
              皮肤目录
            </button>
            <button
              type="button"
              className="v2-btn ghost"
              onClick={() => {
                lastRequestedFolderRef.current = '';
                post({ type: 'skinChanceGet' });
              }}
            >
              <RefreshIcon />
              刷新
            </button>
          </div>
        }
      />

      {/* 精简一行状态栏 */}
      <div className={`v2-card ${styles.v2ScTopbar}`}>
        <div className={styles.v2ScTopbarLeft}>
          <label
            className="v2-switch"
            title={state.modEnabled ? '已启用（重启游戏后生效）' : '已停用'}
          >
            <input
              type="checkbox"
              checked={Boolean(state.modEnabled)}
              aria-label="启用战损立绘"
              onChange={(e) => post({ type: 'skinChanceToggle', enabled: e.target.checked })}
            />
            <span />
          </label>
          <div className={styles.v2ScTopbarMeta}>
            <b>{state.modEnabled ? '战损立绘已启用' : '战损立绘已停用'}</b>
            <span className="v2-muted">
              v{state.installedVersion || '未知'} · 已配置 {state.configuredCount ?? 0} /{' '}
              {state.skinCount ?? skins.length} 套皮肤
            </span>
          </div>
          {newer ? (
            <button type="button" className="v2-badge warn" onClick={openMarketPage}>
              市场有 v{latest}
            </button>
          ) : null}
        </div>
        <button
          type="button"
          className="v2-btn line"
          disabled={marketBusy}
          onClick={startMarketCheck}
        >
          {marketBusy ? '检查中…' : '检查更新'}
        </button>
      </div>

      {busyNotice}
      {state.catalogError ? (
        <div className="v2-notice danger">
          <InfoIcon />
          <span style={{ flex: 1 }}>{state.catalogError}</span>
        </div>
      ) : null}
      {market?.error ? (
        <div className="v2-notice">
          <InfoIcon />
          <span style={{ flex: 1 }}>检查更新失败：{market.error}</span>
        </div>
      ) : null}

      {settingsOpen ? (
        <div className="v2-card" style={{ marginBottom: 12 }}>
          <div className="v2-adv">
            <div className="v2-row">
              <span className="n">隐藏战斗视频</span>
              <span className="d">立绘是视频时也允许接管（模组默认开启）</span>
              <label className="v2-switch">
                <input
                  type="checkbox"
                  checked={hideFightVideo}
                  onChange={(e) => setHideFightVideo(e.target.checked)}
                />
                <span />
              </label>
            </div>
            <div className="v2-row">
              <span className="n">热重载间隔</span>
              <span className="d">模组按文件时间戳检查配置的间隔（秒，1 ~ 60）</span>
              <NumberInput
                className="v2-input"
                min={1}
                max={60}
                step={1}
                integer
                style={{ width: 90 }}
                value={reloadSeconds}
                onValueChange={setReloadSeconds}
              />
            </div>
            <div className="v2-row">
              <span className="n">局内编辑键</span>
              <span className="d">进对局后按这个键拖动立绘；写 None 停用</span>
              <input
                type="text"
                className="v2-input"
                style={{ width: 110 }}
                spellCheck={false}
                value={editKey}
                onChange={(e) => setEditKey(e.target.value)}
              />
            </div>
            <div className="v2-row">
              <span className="n">保存设置</span>
              <span className="d">改完游戏里 2 秒内生效</span>
              <button
                type="button"
                className="v2-btn primary"
                onClick={() =>
                  post({
                    type: 'skinChanceSetRoot',
                    hideFightVideo,
                    reloadSeconds,
                    editKey,
                  })
                }
              >
                保存设置
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* 主工作区：左栏按人物分类，右栏人物内按皮肤分类并直接配置 */}
      <div className={sharedStyles.cpCharLayout}>
        <aside className={`v2-card ${sharedStyles.cpCharSidebar}`}>
          <div className="v2-search" style={{ marginBottom: 8 }}>
            <SearchIcon />
            <input
              type="search"
              value={q}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索人物或皮肤…"
              spellCheck={false}
            />
          </div>

          <label className={styles.v2ScOnlyToggle}>
            <span className="v2-switch" style={{ display: 'inline-block' }}>
              <input
                type="checkbox"
                checked={only}
                onChange={(e) => setOnly(e.target.checked)}
              />
              <span />
            </span>
            <span>仅看已配置</span>
            <span className="v2-top-spacer" />
            <small className="v2-muted">{heroGroups.length} 人</small>
          </label>

          <div className={sharedStyles.cpHeroList} role="listbox" aria-label="人物分类">
            {heroGroups.length === 0 ? (
              <div className="v2-muted" style={{ padding: '18px 8px', textAlign: 'center', fontSize: 12 }}>
                没有匹配的人物或皮肤
              </div>
            ) : (
              heroGroups.map((group) => {
                const isSelected = activeHeroGroup?.key === group.key;
                return (
                  <button
                    key={group.key}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`${sharedStyles.cpHeroItem} ${isSelected ? 'on' : ''}`}
                    onClick={() => selectHero(group)}
                  >
                    <span>
                      <strong>{group.heroName}</strong>{' '}
                      <small className="v2-muted">{group.skins.length}</small>
                    </span>
                    {group.configuredSkins > 0 ? (
                      <span className="v2-tag pink">{group.configuredSkins}</span>
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        </aside>

        <section className={sharedStyles.cpCharMain}>
          {activeHeroGroup && activeSkinSummary ? (
            <>
              {/* 人物内的皮肤分类选择器 */}
              <div className={`v2-card ${styles.v2ScSkinsBar}`}>
                <div className={styles.v2ScSkinsBarHead}>
                  <div>
                    <strong style={{ fontSize: 15 }}>{activeHeroGroup.heroName}</strong>
                    <span className="v2-muted" style={{ marginLeft: 8, fontSize: 12 }}>
                      共 {activeHeroGroup.skins.length} 套皮肤
                      {activeHeroGroup.configuredSkins > 0
                        ? ` · 已配置 ${activeHeroGroup.configuredSkins} 套`
                        : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="v2-btn line"
                    onClick={() =>
                      post({ type: 'skinChanceOpenFolder', folder: activeSkinSummary.folder })
                    }
                  >
                    <FolderIcon />
                    打开当前皮肤目录
                  </button>
                </div>

                <div className={styles.v2ScSkinTabs} role="tablist" aria-label="人物皮肤分类">
                  {activeHeroGroup.skins.map((skin) => {
                    const isSelected = skin.folder === activeSkinSummary.folder;
                    const configured = skin.configured ?? 0;
                    const total = skin.stages?.length ?? 3;
                    const hasMissing = skin.stages?.some((st) => !st.isOriginal && !st.hasImage);
                    return (
                      <button
                        key={skin.folder}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        className={`${styles.v2ScSkinPill}${isSelected ? ' on' : ''}`}
                        onClick={() => selectSkin(skin)}
                      >
                        <span className="v2sc-skin-pill-name">{skin.name}</span>
                        {skin.error ? (
                          <span className={`${styles.v2ScSkinPillBadge} warn`}>损坏</span>
                        ) : hasMissing ? (
                          <span className={`${styles.v2ScSkinPillBadge} warn`}>缺图</span>
                        ) : configured > 0 ? (
                          <span className={`${styles.v2ScSkinPillBadge} ok`}>
                            {configured}/{total}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 当前选中皮肤的战损立绘配置区 */}
              <div className={styles.v2ScSkinMeta}>
                <b>{activeSkinSummary.name}</b>
                <span className="v2-muted">
                  {activeSkinSummary.itemId ? `#${activeSkinSummary.itemId} · ` : ''}
                  <span style={{ fontFamily: 'var(--v2-mono)' }}>{activeSkinSummary.folder}</span>
                  {activeDetail?.modified ? ` · 更新于 ${activeDetail.modified}` : ''}
                </span>
                {detailLoading && !activeDetail ? (
                  <span className="v2-muted">正在加载预览…</span>
                ) : null}
              </div>

              {activeDetail?.error || activeSkinSummary.error ? (
                <div className="v2-notice danger">
                  <InfoIcon />
                  <span style={{ flex: 1 }}>
                    {activeDetail?.error || activeSkinSummary.error}
                  </span>
                </div>
              ) : null}

              <div>
                {displayStages.map((st) => (
                  <StageCard
                    key={`${activeSkinSummary.folder}:${st.index}`}
                    folder={activeSkinSummary.folder}
                    stage={st}
                    onConfirmReset={(stage) =>
                      openConfirmDelete({
                        title: `把「≤ ${stage.hpPercent}%」恢复成游戏原图？`,
                        okLabel: '恢复',
                        lines: [
                          '只会把这一档的 image 改回 "0"，并把缩放/偏移恢复默认',
                          '之前导入的图片文件不会删除，想再用可以重新选择',
                        ],
                        onConfirm: () =>
                          post({
                            type: 'skinChanceResetStage',
                            folder: activeSkinSummary.folder,
                            index: stage.index,
                          }),
                      })
                    }
                  />
                ))}
              </div>

              <div className="v2-notice">
                <InfoIcon />
                <span style={{ flex: 1 }}>
                  图片会转成 PNG 放进当前皮肤目录，游戏内 2 秒自动热重载；对局中按{' '}
                  <b>{editKey || 'F12'}</b> 可直接拖动立绘调缩放和偏移。
                </span>
              </div>

              <details className="v2-card">
                <summary>
                  <div className="t">
                    <b>高级：编辑 JSON</b>
                    <small>原样编辑当前皮肤的 config.json</small>
                  </div>
                  <ChevronDownIcon />
                </summary>
                <div style={{ padding: '12px 18px' }}>
                  <textarea
                    className={sharedStyles.v2LogInput}
                    rows={10}
                    spellCheck={false}
                    disabled={!activeDetail?.rawJson}
                    value={rawJson}
                    onChange={(e) => setRawJson(e.target.value)}
                  />
                  <div className="v2-toolbar" style={{ margin: '10px 0 0' }}>
                    <span className="v2-muted">
                      保存前会校验 stages、血量上限和 image；坏 JSON 不会落盘。
                    </span>
                    <span className="v2-top-spacer" />
                    <button
                      type="button"
                      className="v2-btn primary"
                      disabled={!activeDetail?.rawJson}
                      onClick={() =>
                        post({
                          type: 'skinChanceSaveRaw',
                          folder: activeSkinSummary.folder,
                          json: rawJson,
                        })
                      }
                    >
                      保存 JSON
                    </button>
                  </div>
                </div>
              </details>
            </>
          ) : (
            <div className="v2-card v2-empty">没有找到匹配的皮肤</div>
          )}
        </section>
      </div>
    </>
  );
}
