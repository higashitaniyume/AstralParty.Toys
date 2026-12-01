import { useEffect, useMemo, useState } from 'react';
import { post } from '@/bridge/host';
import { useAppStore } from '@/stores/appStore';
import { useWorkshopStore } from '@/features/workshop/workshopStore';
import {
  ChevronDownIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FolderIcon,
  InfoIcon,
  SearchIcon,
  UploadIcon,
} from '@/ui/icons';
import { SkinsFrameHead, SkinsSkeletonGrid } from './skinsHelpers';
import { useSkinsStore, type SkinChanceDetail, type SkinChanceStage } from './skinsStore';

const MOD_ID = 'SkinChanceMod';

function StageCard({
  detail,
  stage,
  onConfirmReset,
}: {
  detail: SkinChanceDetail;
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
    <div className="v2sc-stage">
      <div className="v2sc-stage-head">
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
          onClick={() =>
            post({ type: 'skinChancePickImage', folder: detail.folder, index: stage.index })
          }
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
      <div className="v2sc-stage-body">
        <div className="v2sc-thumb">
          {stage.preview ? (
            <img src={stage.preview} alt="" loading="lazy" />
          ) : (
            <span className="v2sc-placeholder">
              {stage.isOriginal ? '游戏原图' : stage.hasImage ? '无法预览' : '缺图'}
            </span>
          )}
        </div>
        <div className="v2sc-fields">
          <label>
            血量上限
            <input
              type="number"
              min={1}
              max={100}
              step={1}
              value={hpPercent}
              onChange={(e) => setHpPercent(Number(e.target.value))}
            />
          </label>
          <label>
            缩放
            <input
              type="number"
              min={0.05}
              max={5}
              step={0.05}
              value={scale}
              onChange={(e) => setScale(Number(e.target.value))}
            />
          </label>
          <label>
            水平偏移
            <input
              type="number"
              step={1}
              value={offsetX}
              onChange={(e) => setOffsetX(Number(e.target.value))}
            />
          </label>
          <label>
            垂直偏移
            <input
              type="number"
              step={1}
              value={offsetY}
              onChange={(e) => setOffsetY(Number(e.target.value))}
            />
          </label>
          <button
            type="button"
            className="v2-btn primary"
            onClick={() =>
              post({
                type: 'skinChanceSetStage',
                folder: detail.folder,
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
  const closeDetail = useSkinsStore((s) => s.closeSkinChanceDetail);
  const openDetail = useSkinsStore((s) => s.openSkinChanceDetail);
  const startInstall = useSkinsStore((s) => s.startSkinChanceInstall);
  const startMarketCheck = useSkinsStore((s) => s.startSkinChanceMarketCheck);

  const [hideFightVideo, setHideFightVideo] = useState(true);
  const [reloadSeconds, setReloadSeconds] = useState(2);
  const [editKey, setEditKey] = useState('F12');
  const [rawJson, setRawJson] = useState('');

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

  useEffect(() => {
    if (detail) {
      setRawJson(detail.rawJson || '');
    }
  }, [detail]);

  const openMarketPage = () => {
    useWorkshopStore.getState().openDetailState(MOD_ID, 'mod', 'details');
    navigate('workshopDetail');
    post({ type: 'workshopDetail', id: MOD_ID, refresh: true });
  };

  const skins = state?.skins || [];
  const heroes = useMemo(() => {
    const map = new Map<string, string>();
    for (const skin of skins) {
      if (!skin.heroId) continue;
      const key = String(skin.heroId);
      if (!map.has(key)) map.set(key, skin.heroName || `角色 ${skin.heroId}`);
    }
    return [...map.entries()].sort((a, b) => Number(a[0]) - Number(b[0]));
  }, [skins]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return skins.filter((skin) => {
      if (hero !== 'all' && String(skin.heroId) !== hero) return false;
      if (only && !(skin.configured && skin.configured > 0)) return false;
      if (!needle) return true;
      return [skin.name, skin.folder, skin.heroName, String(skin.itemId ?? '')].some((val) =>
        String(val || '')
          .toLowerCase()
          .includes(needle),
      );
    });
  }, [skins, hero, only, q]);

  const busyNotice = busy ? (
    <div className="v2-notice">
      <InfoIcon />
      <span style={{ flex: 1 }}>{busyMsg || '正在处理…'}</span>
    </div>
  ) : null;

  // Detail View
  if (detail) {
    const stages = [...detail.stages].sort((a, b) => b.hpPercent - a.hpPercent);
    return (
      <>
        <div className="v2-head">
          <div className="v2-crumb">
            <button type="button" onClick={closeDetail}>
              战损立绘
            </button>
            <ChevronDownIcon style={{ transform: 'rotate(-90deg)' }} />
            <span className="cur">{detail.name}</span>
          </div>
          <span className="v2-top-spacer" />
          <button
            type="button"
            className="v2-btn line"
            onClick={() => post({ type: 'skinChanceOpenFolder', folder: detail.folder })}
          >
            <FolderIcon />
            打开文件夹
          </button>
        </div>

        <p className="v2-muted" style={{ margin: '-8px 0 14px' }}>
          {detail.heroName || (detail.heroId ? `角色 ${detail.heroId}` : '未知角色')} · #
          {detail.itemId}{' '}
          <span style={{ fontFamily: 'var(--v2-mono)' }}>{detail.folder}</span>
          {detail.modified ? ` · 更新于 ${detail.modified}` : ''}
        </p>

        {busyNotice}
        {detail.error ? (
          <div className="v2-notice danger">
            <InfoIcon />
            <span style={{ flex: 1 }}>{detail.error}</span>
          </div>
        ) : null}

        {stages.map((st) => (
          <StageCard
            key={st.index}
            detail={detail}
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
                    folder: detail.folder,
                    index: stage.index,
                  }),
              })
            }
          />
        ))}

        <div className="v2-notice">
          <InfoIcon />
          <span style={{ flex: 1 }}>
            图片会转成 PNG 放进这张皮肤的文件夹；游戏里 2 秒内热重载。游戏内按 F12
            也能拖动立绘调缩放和偏移。
          </span>
        </div>

        <details className="v2-card">
          <summary>
            <div className="t">
              <b>高级：编辑 JSON</b>
              <small>原样编辑这张皮肤的 config.json</small>
            </div>
            <ChevronDownIcon />
          </summary>
          <div style={{ padding: '12px 18px' }}>
            <textarea
              className="v2-log-input"
              rows={12}
              spellCheck={false}
              disabled={!detail.rawJson}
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
                disabled={!detail.rawJson}
                onClick={() =>
                  post({ type: 'skinChanceSaveRaw', folder: detail.folder, json: rawJson })
                }
              >
                保存 JSON
              </button>
            </div>
          </div>
        </details>
      </>
    );
  }

  if (detailLoading || !state) {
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
          <span style={{ flex: 1 }}>战损立绘靠加载器里的模组实现，要先到「模组」页安装 CesiumLoader</span>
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
            （MIT）实现：按血量把局内左下角自己的立绘换成配置里的贴图。工具箱不内置这个模组，直接从市场安装；装好后由模组自己建好
            140 张皮肤的文件夹。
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

        <ul className="v2-confirm-lines" style={{ margin: '0 0 14px' }}>
          <li>
            安装走市场链路：下载 → SHA-256 校验 → 包预检 → 写入{' '}
            <span style={{ fontFamily: 'var(--v2-mono)' }}>mods\SkinChanceMod</span>
          </li>
          <li>
            第一次进游戏后模组会建好皮肤文件夹；也可以在这个页面直接给某张皮肤导入贴图，文件夹会自动创建
          </li>
          <li>
            市场里显示的是「根据角色状态自动切换立绘」，作者 TenkinMori；版本更新也在市场里完成
          </li>
        </ul>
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

  return (
    <>
      <SkinsFrameHead
        onManageGames={onManageGames}
        action={
          <button
            type="button"
            className="v2-btn ghost"
            onClick={() => post({ type: 'skinChanceGet' })}
          >
            刷新
          </button>
        }
      />
      {busyNotice}
      {state.catalogError ? (
        <div className="v2-notice danger">
          <InfoIcon />
          <span style={{ flex: 1 }}>{state.catalogError}</span>
        </div>
      ) : null}

      <div className="v2-card">
        <div className="v2-row">
          <span className="k">模组版本</span>
          <span className="v">
            v{state.installedVersion || '未知'}{' '}
            {newer ? <span className="v2-badge warn">市场有 v{latest}</span> : null}
          </span>
          <button
            type="button"
            className="v2-btn line"
            disabled={marketBusy}
            onClick={startMarketCheck}
          >
            {marketBusy ? '检查中…' : '检查更新'}
          </button>
        </div>
        <div className="v2-row">
          <span className="k">状态</span>
          <span className="v">
            {state.modEnabled ? '已启用（重启游戏后加载）' : '已停用（在 disabled_mods 里）'}
          </span>
          <button
            type="button"
            className="v2-btn line"
            onClick={() => post({ type: 'skinChanceToggle', enabled: !state.modEnabled })}
          >
            {state.modEnabled ? '停用' : '启用'}
          </button>
        </div>
        <div className="v2-row">
          <span className="k">已配置皮肤</span>
          <span className="v">
            {state.configuredCount} / {state.skinCount} 张
          </span>
          <button
            type="button"
            className="v2-btn line"
            onClick={() => post({ type: 'skinChanceOpenFolder' })}
          >
            打开皮肤目录
          </button>
        </div>
      </div>

      {market?.error ? (
        <div className="v2-notice">
          <InfoIcon />
          <span style={{ flex: 1 }}>检查更新失败：{market.error}</span>
        </div>
      ) : null}

      <details className="v2-card">
        <summary>
          <div className="t">
            <b>模组设置</b>
            <small>游戏内热重载与 F12 编辑器</small>
          </div>
          <ChevronDownIcon />
        </summary>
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
            <input
              type="number"
              className="v2-input"
              min={1}
              max={60}
              step={1}
              style={{ width: 90 }}
              value={reloadSeconds}
              onChange={(e) => setReloadSeconds(Number(e.target.value))}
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
      </details>

      <div className="v2-toolbar" style={{ flexWrap: 'wrap', gap: 10 }}>
        <select
          className="v2-select"
          value={hero}
          onChange={(e) => setHero(e.target.value)}
          aria-label="筛选角色"
        >
          <option value="all">全部角色</option>
          {heroes.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <label className="v2-search">
          <SearchIcon />
          <input
            value={q}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索角色 / 皮肤 / 编号"
            spellCheck={false}
          />
        </label>
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 13,
            color: 'var(--v2-text-soft)',
            cursor: 'pointer',
          }}
        >
          <span className="v2-switch" style={{ display: 'inline-block' }}>
            <input
              type="checkbox"
              checked={only}
              onChange={(e) => setOnly(e.target.checked)}
            />
            <span />
          </span>
          只看已配置
        </label>
        <span className="v2-top-spacer" />
        <span className="v2-muted">
          显示 {filtered.length} / {skins.length} 张
        </span>
      </div>

      <div className="v2-card v2sc-list">
        {filtered.length ? (
          filtered.map((skin) => (
            <button
              key={skin.folder}
              type="button"
              className="v2sc-row"
              onClick={() => openDetail(skin.folder)}
            >
              <span className="v2sc-hero">
                {skin.heroName || (skin.heroId ? `角色 ${skin.heroId}` : '未知角色')}
              </span>
              <span className="v2sc-name">
                <b>{skin.name}</b>
                <small>
                  {skin.itemId ? `#${skin.itemId} · ` : ''}
                  {skin.folder}
                  {skin.folderExists ? '' : ' · 未创建'}
                </small>
              </span>
              <span className="v2sc-chips">
                {[...skin.stages]
                  .sort((a, b) => b.hpPercent - a.hpPercent)
                  .map((st) => {
                    const cls = st.isOriginal ? '' : st.hasImage ? ' ok' : ' miss';
                    const lbl = st.isOriginal ? '原图' : st.hasImage ? '已换' : '缺图';
                    return (
                      <span
                        key={st.index}
                        className={`v2sc-chip${cls}`}
                        title={st.fileName || '游戏原图'}
                      >
                        ≤{st.hpPercent}% {lbl}
                      </span>
                    );
                  })}
              </span>
              <span className="v2sc-state">
                {skin.error ? (
                  <span className="v2-badge warn">配置损坏</span>
                ) : (skin.configured ?? 0) > 0 ? (
                  `${skin.configured} 档已配置`
                ) : (
                  <span className="v2-muted">未配置</span>
                )}
              </span>
            </button>
          ))
        ) : (
          <div className="v2-empty">没有找到匹配的皮肤</div>
        )}
      </div>
    </>
  );
}
