import { useEffect, useId, useMemo, useState } from 'react';
import { post } from '@/bridge/host';
import { Dialog } from '@/ui/Dialog';
import {
  CloseIcon,
  FilmIcon,
  FolderZipIcon,
  GraphicEqIcon,
  InfoIcon,
  NavAccountIcon,
  PlayingCardsIcon,
  ShieldIcon,
  UploadIcon,
} from '@/ui/icons';
import type {
  CpBundleAnimTargetAssignment,
  CpBundleImportRequest,
  CpBundleScanPreview,
} from './cpTypes';
import { fmtBytes } from './skinsHelpers';
import { useSkinsStore, type CpSubTabId } from './skinsStore';
import styles from './SkinsBundleImport.module.css';
import sharedStyles from './SkinsLayout.module.css';

const LICENSE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'CC-BY-NC-4.0', label: 'CC-BY-NC-4.0（署名-非商用）' },
  { value: 'CC-BY-4.0', label: 'CC-BY-4.0（署名）' },
  { value: 'CC0-1.0', label: 'CC0-1.0（公共领域）' },
  { value: 'MIT', label: 'MIT' },
  { value: 'Apache-2.0', label: 'Apache-2.0' },
  { value: 'All-Rights-Reserved', label: 'All-Rights-Reserved（保留所有权利）' },
  { value: '', label: '暂不指定' },
];

function formatLanguageLabel(lang: string): string {
  if (lang === 'Simplified Chinese') return '简体中文 (Simplified Chinese)';
  if (lang === 'Japanese') return '日语 (Japanese)';
  if (lang === 'SFX') return '通用音效 (SFX)';
  return lang;
}

function defaultSubTabFromResult(res: {
  textureRules: number;
  animationRules: number;
  videoRules: number;
  audioRules: number;
}): CpSubTabId {
  if (res.animationRules > 0 && res.textureRules === 0 && res.audioRules === 0) return 'characters';
  if (res.audioRules > 0 && res.textureRules === 0 && res.animationRules === 0) return 'audio';
  if (res.videoRules > 0 && res.textureRules === 0 && res.animationRules === 0) return 'videos';
  return 'cards';
}

function buildInitialAnimAssignments(
  preview: CpBundleScanPreview,
): Record<string, CpBundleAnimTargetAssignment> {
  const map: Record<string, CpBundleAnimTargetAssignment> = {};
  for (const g of preview.animationGroups) {
    map[g.groupId] = {
      enabled: true,
      heroId: g.inferredHeroId || 0,
      skinItemId: g.inferredSkinItemId || 0,
    };
  }
  return map;
}

export function SkinsCpBundleImportModal() {
  const titleId = useId();
  const modal = useSkinsStore((s) => s.cpBundleModal);
  const packs = useSkinsStore((s) => s.cpPacks);
  const resourceStatus = useSkinsStore((s) => s.resourceStatus);
  const resourceProgress = useSkinsStore((s) => s.resourceProgress);
  const resourceOp = useSkinsStore((s) => s.resourceOp);
  const setTab = useSkinsStore((s) => s.setTab);
  const openCpPack = useSkinsStore((s) => s.openCpPack);
  const startScanMod = useSkinsStore((s) => s.startCpBundleScanResourceMod);
  const backToSource = useSkinsStore((s) => s.backToCpBundleSource);
  const closeModal = useSkinsStore((s) => s.closeCpBundleModal);

  const preview = modal.preview;
  const busy = modal.step === 'scanning' || modal.step === 'importing';
  const resourceBusy = Boolean(
    (resourceProgress && !['done', 'cancelled'].includes(resourceProgress.phase || '')) ||
      (resourceOp && resourceOp.active),
  );
  const gameRunning = Boolean(resourceStatus?.gameRunning);
  const doneResult = modal.step === 'done' ? modal.result : null;
  const sourceModState = doneResult?.sourceModId
    ? resourceStatus?.mods?.find((m) => m.id === doneResult.sourceModId)
    : undefined;
  const sourceModDisabled = Boolean(doneResult?.sourceModId && sourceModState && !sourceModState.enabled);

  // Preview form state (reset whenever a new scan preview arrives)
  const [targetMode, setTargetMode] = useState<'new' | 'merge'>('new');
  const [targetPackId, setTargetPackId] = useState('');
  const [packId, setPackId] = useState('');
  const [name, setName] = useState('');
  const [author, setAuthor] = useState('');
  const [version, setVersion] = useState('1.0.0');
  const [license, setLicense] = useState('');
  const [description, setDescription] = useState('');
  const [overwriteExisting, setOverwriteExisting] = useState(false);

  const [includeUnchanged, setIncludeUnchanged] = useState(false);
  const [includeTextures, setIncludeTextures] = useState(true);
  const [includeAnimations, setIncludeAnimations] = useState(true);
  const [includeVideos, setIncludeVideos] = useState(true);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [audioLanguageMode, setAudioLanguageMode] = useState('auto');
  const [animTargets, setAnimTargets] = useState<Record<string, CpBundleAnimTargetAssignment>>({});

  useEffect(() => {
    if (!preview) return;
    setTargetMode('new');
    setTargetPackId(packs[0]?.id || '');
    setPackId(preview.metadata.suggestedId || '');
    setName(preview.metadata.name || preview.sourceLabel || '');
    setAuthor(preview.metadata.author || '');
    setVersion(preview.metadata.version || '1.0.0');
    setLicense(preview.metadata.license || '');
    setDescription(preview.metadata.description || '');
    setOverwriteExisting(false);

    const hasAnyModified =
      preview.textures.some((t) => !t.isUnchanged) ||
      preview.videos.some((v) => !v.isUnchanged) ||
      preview.audioItems.some((a) => !a.isUnchanged) ||
      preview.animationGroups.some((g) => g.clips.some((c) => !c.isUnchanged));
    const hasAnyAsset =
      preview.textures.length > 0 ||
      preview.videos.length > 0 ||
      preview.audioItems.length > 0 ||
      preview.animationGroups.length > 0;
    // 若开启原版比对后全部资产都与原版一致，默认仍先关闭「包含未改动」让用户看到过滤结果并主动决定是否全量提取
    setIncludeUnchanged(!preview.vanillaCompareAvailable && hasAnyAsset && !hasAnyModified);

    setIncludeTextures(preview.textures.length > 0);
    setIncludeAnimations(preview.animationGroups.length > 0);
    setIncludeVideos(preview.videos.length > 0);
    setIncludeAudio(preview.audioItems.length > 0);
    setAudioLanguageMode('auto');
    setAnimTargets(buildInitialAnimAssignments(preview));
  }, [preview, packs]);

  const counts = useMemo(() => {
    if (!preview) {
      return {
        texActive: 0,
        texUnchanged: 0,
        animClipsActive: 0,
        animUnchanged: 0,
        animUnassigned: 0,
        vidActive: 0,
        vidUnchanged: 0,
        audActive: 0,
        audUnchanged: 0,
        totalUnchanged: 0,
        selectedTotal: 0,
      };
    }

    const texUnchanged = preview.textures.filter((t) => t.isUnchanged).length;
    const texActive = preview.textures.filter((t) => includeUnchanged || !t.isUnchanged).length;

    const vidUnchanged = preview.videos.filter((v) => v.isUnchanged).length;
    const vidActive = preview.videos.filter((v) => includeUnchanged || !v.isUnchanged).length;

    const audUnchanged = preview.audioItems.filter((a) => a.isUnchanged).length;
    const audActive = preview.audioItems.filter((a) => includeUnchanged || !a.isUnchanged).length;

    let animUnchanged = 0;
    let animClipsActive = 0;
    let animUnassigned = 0;
    for (const g of preview.animationGroups) {
      animUnchanged += g.clips.filter((c) => c.isUnchanged).length;
      const assign = animTargets[g.groupId];
      const enabled = assign ? assign.enabled : true;
      if (!enabled) continue;
      const activeClips = g.clips.filter((c) => includeUnchanged || !c.isUnchanged).length;
      if (activeClips === 0) continue;
      const heroId = assign ? assign.heroId : g.inferredHeroId;
      if (heroId > 0) {
        animClipsActive += activeClips;
      } else {
        animUnassigned++;
      }
    }

    const selectedTotal =
      (includeTextures ? texActive : 0) +
      (includeAnimations ? animClipsActive : 0) +
      (includeVideos ? vidActive : 0) +
      (includeAudio ? audActive : 0);

    return {
      texActive,
      texUnchanged,
      animClipsActive,
      animUnchanged,
      animUnassigned,
      vidActive,
      vidUnchanged,
      audActive,
      audUnchanged,
      totalUnchanged: texUnchanged + animUnchanged + vidUnchanged + audUnchanged,
      selectedTotal,
    };
  }, [
    preview,
    includeUnchanged,
    includeTextures,
    includeAnimations,
    includeVideos,
    includeAudio,
    animTargets,
  ]);

  const knownLicenseValues = useMemo(
    () => new Set(LICENSE_OPTIONS.map((o) => o.value)),
    [],
  );

  const canSubmit = useMemo(() => {
    if (!preview || counts.selectedTotal === 0) return false;
    if (targetMode === 'merge') return Boolean(targetPackId);
    return /^[A-Za-z0-9._-]{1,120}$/.test(packId.trim());
  }, [preview, counts.selectedTotal, targetMode, targetPackId, packId]);

  const handleSubmitImport = (e: React.FormEvent) => {
    e.preventDefault();
    if (!preview || !canSubmit) return;

    const req: CpBundleImportRequest = {
      token: preview.token,
      targetMode,
      targetPackId: targetMode === 'merge' ? targetPackId : '',
      packId: packId.trim(),
      name: name.trim() || packId.trim(),
      author: author.trim(),
      version: version.trim() || '1.0.0',
      description: description.trim(),
      license: license.trim(),
      licenseText: preview.metadata.licenseText || '',
      overwriteExisting,
      includeUnchanged,
      includeTextures,
      includeAnimations,
      includeVideos,
      includeAudio,
      audioLanguageMode,
      animationTargets: animTargets,
    };
    post({ type: 'cpBundleExecuteImport', request: req });
  };

  const handleOpenCreatedPack = () => {
    const res = modal.result;
    if (!res?.packId) return;
    setTab('contentPatcher');
    openCpPack(res.packId, defaultSubTabFromResult(res));
    closeModal();
  };

  const headingText =
    modal.step === 'source'
      ? '从 Bundle 包导入为内容包'
      : modal.step === 'scanning'
        ? '正在扫描 Bundle 资源'
        : modal.step === 'preview'
          ? `解析预览 · ${preview?.sourceLabel || 'Bundle 包'}`
          : modal.step === 'importing'
            ? '正在转换为 Content Patcher 内容包'
            : modal.step === 'done'
              ? 'Bundle 解析导入完成'
              : 'Bundle 解析失败';

  return (
    <Dialog
      open={modal.open}
      onClose={closeModal}
      labelledBy={titleId}
      size="wide"
      closedby={busy ? 'none' : 'closerequest'}
      className={styles.cpBundleDialog}
    >
      <div className="v2-modal-head">
        <h1 id={titleId} className={styles.cpBundleDialogTitle}>
          {headingText}
        </h1>
        {!busy ? (
          <button
            type="button"
            className="v2-icon-btn"
            aria-label="关闭"
            onClick={closeModal}
          >
            <CloseIcon />
          </button>
        ) : null}
      </div>

      {modal.step === 'source' ? (
        <>
          <div className={`v2-modal-body ${styles.cpBundleBody}`}>
            <div className={styles.cpBundleSourceHero}>
              <div className={styles.cpBundleSourceIcon}>
                <FolderZipIcon size={28} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 14.5 }}>
                  选择本地 .bundle / __data 或含 Bundle 的 .zip 压缩包
                </div>
                <div className="v2-muted" style={{ fontSize: 12.5, marginTop: 4, lineHeight: 1.55 }}>
                  支持单选/多选 Unity AssetBundle、RML 风格 ZIP 包（含 mod.json / 散图 / .patch.bnk）。
                  将自动识别贴图、角色动画、CRI USM 视频与 Wwise 音频，并与本地原版对比过滤未改动资产。
                </div>
              </div>
              <button
                type="button"
                className="v2-btn primary"
                autoFocus
                onClick={() => post({ type: 'cpBundlePickFiles' })}
              >
                <UploadIcon /> 选择文件…
              </button>
            </div>

            <section className={styles.cpBundleSection}>
              <div className={styles.cpBundleSectionHead}>
                <strong>或从「Bundle 包」已安装列表一键解析</strong>
                <span className="v2-muted" style={{ fontSize: 12 }}>
                  不会修改原 Bundle 包的启停状态与文件
                </span>
              </div>
              {modal.resourceModsLoading ? (
                <div className="v2-muted" style={{ fontSize: 13, padding: '12px 0' }}>
                  正在读取已安装的 Bundle 包列表…
                </div>
              ) : modal.resourceMods.length === 0 ? (
                <div className={`v2-card ${styles.cpBundleEmpty}`}>
                  当前游戏目录尚未安装任何 Bundle 资源包。点击上方「选择文件…」可直接导入本地 .bundle 或 .zip。
                </div>
              ) : (
                <div className={styles.cpBundleModList}>
                  {modal.resourceMods.map((m) => (
                    <div key={m.id} className={styles.cpBundleModRow}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong>{m.name}</strong>
                          <span className={`v2-tag ${m.enabled ? 'green' : ''}`}>
                            {m.enabled ? '已启用' : '已停用'}
                          </span>
                          <span className="v2-tag">{fmtBytes(m.size)}</span>
                          {m.version ? <span className="v2-tag">v{m.version}</span> : null}
                          {m.license ? (
                            <span className="v2-tag blue" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                              <ShieldIcon size={11} />
                              {m.license}
                            </span>
                          ) : null}
                        </div>
                        <div className="v2-muted" style={{ fontSize: 12, marginTop: 2 }}>
                          {m.bundleCount} 个文件
                          {m.author ? ` · 作者 ${m.author}` : ''}
                          {m.summary ? ` · ${m.summary}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="v2-btn line"
                        style={{ height: 30, fontSize: 12.5, flexShrink: 0 }}
                        onClick={() => startScanMod(m.id, m.name)}
                      >
                        扫描解析
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
          <div className="v2-modal-foot">
            <span className="v2-top-spacer" />
            <button type="button" className="v2-btn ghost" onClick={closeModal}>
              关闭
            </button>
          </div>
        </>
      ) : null}

      {modal.step === 'scanning' || modal.step === 'importing' ? (
        <>
          <div className={`v2-modal-body ${styles.cpBundleBody}`}>
            <div className={styles.cpBundleProgressCard} role="status" aria-live="polite">
              <div className={styles.cpBundleProgressHead}>
                <strong>
                  {modal.step === 'scanning'
                    ? `正在扫描「${modal.progress?.sourceLabel || 'Bundle 包'}」`
                    : `正在写入内容包「${name || packId || '内容包'}」`}
                </strong>
                <span className={styles.cpBundleProgressPct}>{modal.progress?.percent ?? 0}%</span>
              </div>
              <div className="v2-muted" style={{ fontSize: 12.5 }}>
                {modal.progress?.stage || '准备中…'}
              </div>
              <progress
                className={sharedStyles.cpProgress}
                max={100}
                value={modal.progress?.percent ?? 0}
                aria-label={headingText}
              />
            </div>
          </div>
          <div className="v2-modal-foot">
            <span className="v2-top-spacer" />
            <button
              type="button"
              className="v2-btn ghost"
              onClick={() =>
                post({
                  type: 'cpBundleCancel',
                  keepSession: modal.step === 'importing',
                })
              }
            >
              取消
            </button>
          </div>
        </>
      ) : null}

      {modal.step === 'preview' && preview ? (
        <form onSubmit={handleSubmitImport} className="cp-modal-form">
          <div className={`v2-modal-body ${styles.cpBundleBody}`}>
            {modal.error ? (
              <div className={`v2-notice ${styles.cpBundleErrorBar}`} role="alert">
                <InfoIcon />
                <span>{modal.error}</span>
              </div>
            ) : null}

            {/* 状态条与原版比对开关 */}
            <div className={styles.cpBundleBanner}>
              <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, lineHeight: 1.55 }}>
                <strong>共扫描 {preview.bundleFileCount} 个 Bundle</strong>
                {preview.vanillaCompareAvailable ? (
                  counts.totalUnchanged > 0 ? (
                    <span className="v2-muted" style={{ marginLeft: 8 }}>
                      已对照本地原版自动识别 {counts.totalUnchanged} 项未改动资产（默认跳过）
                    </span>
                  ) : (
                    <span className="v2-muted" style={{ marginLeft: 8 }}>
                      已对照本地原版缓存完成差异检测
                    </span>
                  )
                ) : (
                  <span className="v2-muted" style={{ marginLeft: 8 }}>
                    未定位到本地游戏原版缓存，已自动回退为全量提取
                  </span>
                )}
              </div>
              {counts.totalUnchanged > 0 ? (
                <label className={sharedStyles.cpTogglePill} style={{ flexShrink: 0 }}>
                  <input
                    type="checkbox"
                    checked={includeUnchanged}
                    onChange={(e) => setIncludeUnchanged(e.target.checked)}
                  />
                  <span>包含未改动原版资产 (+{counts.totalUnchanged})</span>
                </label>
              ) : null}
            </div>

            {preview.notices.length > 0 ? (
              <div className="v2-notice" style={{ margin: 0 }}>
                <InfoIcon />
                <span>{preview.notices.join(' ')}</span>
              </div>
            ) : null}

            {/* 分类勾选卡片 */}
            <div className={styles.cpBundleCatGrid}>
              <label className={`${sharedStyles.cpBundleCatCard} ${preview.textures.length === 0 ? sharedStyles.isEmpty : ''} ${includeTextures && counts.texActive > 0 ? sharedStyles.isOn : ''}`}>
                <div className={styles.cpBundleCatTop}>
                  <input
                    type="checkbox"
                    checked={includeTextures}
                    disabled={preview.textures.length === 0}
                    onChange={(e) => setIncludeTextures(e.target.checked)}
                  />
                  <PlayingCardsIcon size={15} />
                  <span>贴图 / 卡面</span>
                </div>
                <div className={styles.cpBundleCatCount}>{counts.texActive} 项</div>
                <div className="v2-muted" style={{ fontSize: 11.5 }}>
                  {counts.texUnchanged > 0 && !includeUnchanged
                    ? `过滤 ${counts.texUnchanged} 项原版`
                    : `共检出 ${preview.textures.length} 项`}
                </div>
              </label>

              <label className={`${sharedStyles.cpBundleCatCard} ${preview.animationGroups.length === 0 ? sharedStyles.isEmpty : ''} ${includeAnimations && counts.animClipsActive > 0 ? sharedStyles.isOn : ''}`}>
                <div className={styles.cpBundleCatTop}>
                  <input
                    type="checkbox"
                    checked={includeAnimations}
                    disabled={preview.animationGroups.length === 0}
                    onChange={(e) => setIncludeAnimations(e.target.checked)}
                  />
                  <NavAccountIcon size={15} />
                  <span>角色动作</span>
                </div>
                <div className={styles.cpBundleCatCount}>{counts.animClipsActive} 动作</div>
                <div className="v2-muted" style={{ fontSize: 11.5 }}>
                  {counts.animUnassigned > 0
                    ? `${counts.animUnassigned} 组待指定角色`
                    : `共 ${preview.animationGroups.length} 组`}
                </div>
              </label>

              <label className={`${sharedStyles.cpBundleCatCard} ${preview.videos.length === 0 ? sharedStyles.isEmpty : ''} ${includeVideos && counts.vidActive > 0 ? sharedStyles.isOn : ''}`}>
                <div className={styles.cpBundleCatTop}>
                  <input
                    type="checkbox"
                    checked={includeVideos}
                    disabled={preview.videos.length === 0}
                    onChange={(e) => setIncludeVideos(e.target.checked)}
                  />
                  <FilmIcon size={15} />
                  <span>CRI USM 视频</span>
                </div>
                <div className={styles.cpBundleCatCount}>{counts.vidActive} 项</div>
                <div className="v2-muted" style={{ fontSize: 11.5 }}>
                  {counts.vidUnchanged > 0 && !includeUnchanged
                    ? `过滤 ${counts.vidUnchanged} 项原版`
                    : `共检出 ${preview.videos.length} 项`}
                </div>
              </label>

              <label className={`${sharedStyles.cpBundleCatCard} ${preview.audioItems.length === 0 ? sharedStyles.isEmpty : ''} ${includeAudio && counts.audActive > 0 ? sharedStyles.isOn : ''}`}>
                <div className={styles.cpBundleCatTop}>
                  <input
                    type="checkbox"
                    checked={includeAudio}
                    disabled={preview.audioItems.length === 0}
                    onChange={(e) => setIncludeAudio(e.target.checked)}
                  />
                  <GraphicEqIcon size={15} />
                  <span>Wwise 音频</span>
                </div>
                <div className={styles.cpBundleCatCount}>{counts.audActive} 项</div>
                <div className="v2-muted" style={{ fontSize: 11.5 }}>
                  {counts.audUnchanged > 0 && !includeUnchanged
                    ? `过滤 ${counts.audUnchanged} 项原版`
                    : `自动转通用 WAV`}
                </div>
              </label>
            </div>

            {/* 角色动画目标指派 */}
            {includeAnimations && preview.animationGroups.length > 0 ? (
              <section className={styles.cpBundleSection}>
                <div className={styles.cpBundleSectionHead}>
                  <strong>角色动画目标指派 ({preview.animationGroups.length})</strong>
                  <span className="v2-muted" style={{ fontSize: 12 }}>
                    未指定角色的动作组将被跳过；皮肤选「全部皮肤通用」可对该角色全皮肤生效
                  </span>
                </div>
                <div className={styles.cpBundleAnimList}>
                  {preview.animationGroups.map((g) => {
                    const assign = animTargets[g.groupId] || {
                      enabled: true,
                      heroId: g.inferredHeroId,
                      skinItemId: g.inferredSkinItemId,
                    };
                    const heroOpt = preview.heroCatalog.find((h) => h.heroId === assign.heroId);
                    const statusClass =
                      assign.heroId > 0
                        ? g.matchStatus === 'matched' && assign.heroId === g.inferredHeroId
                          ? 'green'
                          : 'blue'
                        : 'warn';
                    const statusLabel =
                      assign.heroId > 0
                        ? g.matchStatus === 'matched' && assign.heroId === g.inferredHeroId
                          ? '已自动识别'
                          : '已指定目标'
                        : g.matchStatus === 'ambiguous'
                          ? '多候选待确认'
                          : '需手动指定角色';
                    return (
                      <div key={g.groupId} className={`${styles.cpBundleAnimRow} ${assign.enabled ? '' : styles.isOff}`}>
                        <div className={styles.cpBundleAnimMeta}>
                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={assign.enabled}
                              onChange={(e) =>
                                setAnimTargets((prev) => ({
                                  ...prev,
                                  [g.groupId]: { ...assign, enabled: e.target.checked },
                                }))
                              }
                            />
                            <strong title={g.sourceLabel}>
                              {g.sourceLabel.split(/[\\/]/).pop() || g.sourceLabel}
                            </strong>
                          </label>
                          <span className={`v2-tag ${statusClass}`}>{statusLabel}</span>
                          <span className="v2-muted" style={{ fontSize: 12 }}>
                            {g.clips.length} 动作 · {g.totalFrames} 帧
                          </span>
                        </div>

                        <div className={styles.cpBundleAnimPickers}>
                          <select
                            className="v2-select"
                            aria-label={`选择 ${g.sourceLabel} 对应的角色`}
                            disabled={!assign.enabled}
                            value={assign.heroId}
                            onChange={(e) => {
                              const nextHero = Number(e.target.value) || 0;
                              setAnimTargets((prev) => ({
                                ...prev,
                                [g.groupId]: { ...assign, heroId: nextHero, skinItemId: 0 },
                              }));
                            }}
                          >
                            <option value={0}>— 请选择角色 —</option>
                            {preview.heroCatalog.map((h) => (
                              <option key={h.heroId} value={h.heroId}>
                                #{h.heroId} {h.heroName}
                              </option>
                            ))}
                          </select>

                          <select
                            className="v2-select"
                            aria-label={`选择 ${g.sourceLabel} 对应的皮肤`}
                            disabled={!assign.enabled || assign.heroId <= 0}
                            value={assign.skinItemId}
                            onChange={(e) => {
                              const nextSkin = Number(e.target.value) || 0;
                              setAnimTargets((prev) => ({
                                ...prev,
                                [g.groupId]: { ...assign, skinItemId: nextSkin },
                              }));
                            }}
                          >
                            {heroOpt ? (
                              heroOpt.skins.map((s) => (
                                <option key={s.skinItemId} value={s.skinItemId}>
                                  {s.skinItemId === 0 ? '全部皮肤通用' : `${s.skinName} (${s.skinItemId})`}
                                </option>
                              ))
                            ) : (
                              <option value={0}>全部皮肤通用</option>
                            )}
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {/* 多语言 Wwise 音频冲突处理 */}
            {includeAudio && preview.multiLanguageConflictCount > 0 ? (
              <section className={styles.cpBundleSection}>
                <div className={styles.cpBundleSectionHead}>
                  <strong>多语言 Wwise 声音库策略</strong>
                  <span className="v2-tag blue">
                    {preview.multiLanguageConflictCount} 条事件含多语言版本
                  </span>
                </div>
                <label className={sharedStyles.cpField}>
                  <span className="v2-muted" style={{ fontSize: 12 }}>
                    同一音效事件在多个语言库（{preview.audioLanguages.join(' / ')}）中均存在不同改动，请选择导出方式：
                  </span>
                  <select
                    className="v2-select"
                    value={audioLanguageMode}
                    onChange={(e) => setAudioLanguageMode(e.target.value)}
                  >
                    <option value="auto">自动优选单语言（优先简体中文）</option>
                    <option value="config_schema">
                      生成内容包可切换语言选项（ConfigSchema，可在内容包卡片随时切换）
                    </option>
                    {preview.audioLanguages.map((lang) => (
                      <option key={lang} value={lang}>
                        仅保留 {formatLanguageLabel(lang)}
                      </option>
                    ))}
                  </select>
                </label>
              </section>
            ) : null}

            {/* 目标内容包设置 */}
            <section className={styles.cpBundleSection}>
              <div className={styles.cpBundleSectionHead}>
                <strong>写入目标</strong>
                <div className={styles.cpBundleModeSwitch} role="radiogroup" aria-label="目标内容包模式">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={targetMode === 'new'}
                    className={`v2-btn ${targetMode === 'new' ? 'primary' : 'ghost'}`}
                    style={{ height: 28, fontSize: 12 }}
                    onClick={() => setTargetMode('new')}
                  >
                    新建内容包
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={targetMode === 'merge'}
                    disabled={packs.length === 0}
                    className={`v2-btn ${targetMode === 'merge' ? 'primary' : 'ghost'}`}
                    style={{ height: 28, fontSize: 12 }}
                    onClick={() => {
                      setTargetMode('merge');
                      if (!targetPackId && packs[0]) setTargetPackId(packs[0].id);
                    }}
                  >
                    合并到已有包{packs.length === 0 ? '（暂无）' : ''}
                  </button>
                </div>
              </div>

              {targetMode === 'new' ? (
                <div className={styles.cpBundleMetaGrid}>
                  <label className={sharedStyles.cpField}>
                    <span>内容包 ID</span>
                    <input
                      type="text"
                      className="v2-input"
                      value={packId}
                      onChange={(e) => setPackId(e.target.value)}
                      pattern="^[A-Za-z0-9._-]{1,120}$"
                      required
                    />
                  </label>
                  <label className={sharedStyles.cpField}>
                    <span>名称</span>
                    <input
                      type="text"
                      className="v2-input"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                  <label className={sharedStyles.cpField}>
                    <span>作者</span>
                    <input
                      type="text"
                      className="v2-input"
                      value={author}
                      onChange={(e) => setAuthor(e.target.value)}
                    />
                  </label>
                  <label className={sharedStyles.cpField}>
                    <span>版本</span>
                    <input
                      type="text"
                      className="v2-input"
                      value={version}
                      onChange={(e) => setVersion(e.target.value)}
                    />
                  </label>
                  <label className={sharedStyles.cpField}>
                    <span>许可证</span>
                    <select
                      className="v2-select"
                      value={license}
                      onChange={(e) => setLicense(e.target.value)}
                    >
                      {!knownLicenseValues.has(license) && license ? (
                        <option value={license}>{license}（继承自源包）</option>
                      ) : null}
                      {LICENSE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={sharedStyles.cpField}>
                    <span>简介</span>
                    <input
                      type="text"
                      className="v2-input"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </label>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <label className={sharedStyles.cpField}>
                    <span>目标内容包</span>
                    <select
                      className="v2-select"
                      value={targetPackId}
                      onChange={(e) => setTargetPackId(e.target.value)}
                    >
                      {packs.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name || p.id} ({p.id} · 现有 {p.totalRules} 条规则)
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={sharedStyles.cpTogglePill} style={{ alignSelf: 'flex-start' }}>
                    <input
                      type="checkbox"
                      checked={overwriteExisting}
                      onChange={(e) => setOverwriteExisting(e.target.checked)}
                    />
                    <span>覆盖目标内容包中已存在的同名规则（默认跳过以保留原规则）</span>
                  </label>
                </div>
              )}
            </section>

            {/* 折叠明细与跳过清单 */}
            <details className={sharedStyles.cpDisclosureSubtle}>
              <summary>
                查看扫描明细（{preview.textures.length} 贴图 · {preview.animationGroups.reduce((n, g) => n + g.clips.length, 0)} 动作 · {preview.videos.length} 视频 · {preview.audioItems.length} 音频）
              </summary>
              <div className={styles.cpBundleDetailList}>
                {preview.textures.slice(0, 60).map((t) => (
                  <div key={`t:${t.assetKey}`} className={styles.cpBundleDetailRow}>
                    <span className="v2-tag">{t.isCard ? '卡面' : '贴图'}</span>
                    <span className={styles.cpBundleDetailKey}>{t.assetKey}</span>
                    <span className="v2-muted">
                      {t.width}×{t.height}
                    </span>
                    {t.isUnchanged ? <span className="v2-tag">原版未改动</span> : null}
                  </div>
                ))}
                {preview.textures.length > 60 ? (
                  <div className="v2-muted" style={{ fontSize: 12 }}>
                    … 其余 {preview.textures.length - 60} 项贴图已省略
                  </div>
                ) : null}
                {preview.videos.map((v) => (
                  <div key={`v:${v.videoKey}`} className={styles.cpBundleDetailRow}>
                    <span className="v2-tag blue">视频</span>
                    <span className={styles.cpBundleDetailKey}>{v.videoKey}</span>
                    <span className="v2-muted">{fmtBytes(v.sizeBytes)}</span>
                    {v.isUnchanged ? <span className="v2-tag">原版未改动</span> : null}
                  </div>
                ))}
                {preview.audioItems.slice(0, 60).map((a) => (
                  <div key={a.itemId} className={styles.cpBundleDetailRow}>
                    <span className="v2-tag">{a.channel}</span>
                    <span className={styles.cpBundleDetailKey}>
                      {a.eventName || a.label}
                      {a.configId > 0 ? ` (#${a.configId})` : ''}
                    </span>
                    <span className="v2-muted">{a.language}</span>
                    {a.isUnchanged ? <span className="v2-tag">原版未改动</span> : null}
                  </div>
                ))}
                {preview.audioItems.length > 60 ? (
                  <div className="v2-muted" style={{ fontSize: 12 }}>
                    … 其余 {preview.audioItems.length - 60} 项音频已省略
                  </div>
                ) : null}
              </div>
            </details>

            {preview.skipped.length > 0 ? (
              <details className={sharedStyles.cpDisclosureSubtle}>
                <summary>
                  不支持 / 已跳过资产（{preview.skipped.reduce((n, s) => n + s.count, 0)} 项）
                </summary>
                <div className={styles.cpBundleSkipList}>
                  {preview.skipped.map((s) => (
                    <div key={s.category} className={styles.cpBundleSkipRow}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <strong>{s.category}</strong>
                        <span className="v2-tag warn">×{s.count}</span>
                      </div>
                      <div className="v2-muted" style={{ fontSize: 12 }}>{s.reason}</div>
                      {s.examples.length > 0 ? (
                        <div className="v2-muted" style={{ fontSize: 11.5, fontFamily: 'var(--v2-mono)' }}>
                          示例：{s.examples.slice(0, 4).join('、')}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </details>
            ) : null}
          </div>

          <div className="v2-modal-foot">
            <button type="button" className="v2-btn ghost" onClick={backToSource}>
              重选来源
            </button>
            <span className="v2-top-spacer" />
            <button type="button" className="v2-btn ghost" onClick={closeModal}>
              取消
            </button>
            <button
              type="submit"
              className="v2-btn primary"
              disabled={!canSubmit}
              autoFocus
            >
              {targetMode === 'merge'
                ? `合并导入（${counts.selectedTotal} 项）`
                : `创建并导入（${counts.selectedTotal} 项）`}
            </button>
          </div>
        </form>
      ) : null}

      {modal.step === 'done' && modal.result ? (
        <>
          <div className={`v2-modal-body ${styles.cpBundleBody}`}>
            <div className={styles.cpBundleDoneCard}>
              <div style={{ fontSize: 15, fontWeight: 600 }}>
                {modal.result.isMerged
                  ? `已合并到内容包「${modal.result.packName}」`
                  : `已创建并启用内容包「${modal.result.packName}」`}
              </div>
              <div className={styles.cpBundleDoneStats}>
                <span className="v2-tag green">共写入 {modal.result.createdRules} 条规则</span>
                {modal.result.textureRules > 0 ? (
                  <span className="v2-tag">贴图 {modal.result.textureRules}</span>
                ) : null}
                {modal.result.animationRules > 0 ? (
                  <span className="v2-tag">角色动作 {modal.result.animationRules}</span>
                ) : null}
                {modal.result.videoRules > 0 ? (
                  <span className="v2-tag">视频 {modal.result.videoRules}</span>
                ) : null}
                {modal.result.audioRules > 0 ? (
                  <span className="v2-tag">音频 {modal.result.audioRules}</span>
                ) : null}
                {modal.result.skippedUnchanged > 0 ? (
                  <span className="v2-tag">过滤原版未改动 {modal.result.skippedUnchanged}</span>
                ) : null}
                {modal.result.skippedExistingRules > 0 ? (
                  <span className="v2-tag">跳过已有规则 {modal.result.skippedExistingRules}</span>
                ) : null}
                {modal.result.generatedVoiceLanguageOption ? (
                  <span className="v2-tag blue">已生成 VoiceLanguage 切换选项</span>
                ) : null}
              </div>
            </div>

            {modal.result.sourceModEnabled && modal.result.sourceModName ? (
              sourceModDisabled ? (
                <div className="v2-notice" role="status" style={{ margin: 0 }}>
                  <InfoIcon />
                  <span>
                    已停用原 Bundle 资源包「{modal.result.sourceModName}」，并已同步更新游戏 Catalog（防止新旧冲突或残留失效路径）。
                  </span>
                </div>
              ) : (
                <div className="v2-notice" style={{ margin: 0, flexWrap: 'wrap', gap: 10 }}>
                  <InfoIcon />
                  <span style={{ flex: 1, minWidth: 220 }}>
                    原 Bundle 资源包「{modal.result.sourceModName}」仍处于启用状态（转换未自动修改其开关）。如需完全改用 Content Patcher，可直接停用并还原/重算游戏 Catalog。
                    {gameRunning ? '（游戏运行中，请先退出游戏后再停用）' : ''}
                  </span>
                  {modal.result.sourceModId ? (
                    <button
                      type="button"
                      className="v2-btn line"
                      style={{ height: 30, fontSize: 12, flexShrink: 0 }}
                      disabled={resourceBusy || gameRunning}
                      onClick={() =>
                        post({
                          type: 'resourceModsToggle',
                          id: modal.result!.sourceModId,
                          enabled: false,
                          name: modal.result!.sourceModName,
                        })
                      }
                    >
                      {resourceBusy ? '正在停用…' : '停用原 Bundle 包'}
                    </button>
                  ) : null}
                </div>
              )
            ) : null}

            {modal.result.warnings.length > 0 ? (
              <details className={sharedStyles.cpDisclosureSubtle} open>
                <summary>转换警告（{modal.result.warnings.length} 条）</summary>
                <ul className={styles.cpBundleWarnList}>
                  {modal.result.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </details>
            ) : null}

            {modal.result.skippedUnsupported.length > 0 ? (
              <details className={sharedStyles.cpDisclosureSubtle}>
                <summary>
                  未纳入转换的不支持资产（{modal.result.skippedUnsupported.reduce((n, s) => n + s.count, 0)} 项）
                </summary>
                <div className={styles.cpBundleSkipList}>
                  {modal.result.skippedUnsupported.map((s) => (
                    <div key={s.category} className={styles.cpBundleSkipRow}>
                      <strong>{s.category} ×{s.count}</strong>
                      <span className="v2-muted" style={{ fontSize: 12 }}>{s.reason}</span>
                    </div>
                  ))}
                </div>
              </details>
            ) : null}
          </div>

          <div className="v2-modal-foot">
            <span className="v2-top-spacer" />
            <button type="button" className="v2-btn ghost" onClick={closeModal}>
              完成
            </button>
            <button
              type="button"
              className="v2-btn primary"
              autoFocus
              onClick={handleOpenCreatedPack}
            >
              打开内容包编辑
            </button>
          </div>
        </>
      ) : null}

      {modal.step === 'error' ? (
        <>
          <div className={`v2-modal-body ${styles.cpBundleBody}`}>
            <div className={`v2-notice ${styles.cpBundleErrorBar}`} role="alert">
              <InfoIcon />
              <span>{modal.error || '解析 Bundle 包失败。'}</span>
            </div>
          </div>
          <div className="v2-modal-foot">
            <button type="button" className="v2-btn ghost" onClick={backToSource}>
              重选来源
            </button>
            <span className="v2-top-spacer" />
            <button type="button" className="v2-btn primary" autoFocus onClick={closeModal}>
              关闭
            </button>
          </div>
        </>
      ) : null}
    </Dialog>
  );
}
