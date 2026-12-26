import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { post } from '@/bridge/host';
import { useTargetGuard } from '@/hooks/useTargetGuard';
import { useAppStore } from '@/stores/appStore';
import { useDevicesStore } from '@/features/devices/devicesStore';
import { Dialog } from '@/ui/Dialog';
import { TargetGuardNotice } from '@/ui/TargetGuardNotice';
import {
  DownloadIcon,
  FilmIcon,
  FolderIcon,
  FolderZipIcon,
  GraphicEqIcon,
  MoreHorizontalIcon,
  NavAccountIcon,
  PlayingCardsIcon,
  PlusIcon,
  RefreshIcon,
  ShieldIcon,
  SlidersIcon,
  TrashIcon,
  UploadIcon,
} from '@/ui/icons';
import type { CpPackSummary } from './cpTypes';
import { CpAudioPanel } from './SkinsCpAudioTab';
import { CpCardsPanel } from './SkinsCpCardsTab';
import { CpCharactersPanel } from './SkinsCpCharactersTab';
import { CpCustomRulesPanel } from './SkinsCpCustomTab';
import { CpVideosPanel } from './SkinsCpVideosTab';
import { fmtBytes, SkinsFrameHead, SkinsSkeletonGrid } from './skinsHelpers';
import { useSkinsStore, type CpSubTabId } from './skinsStore';
import styles from './SkinsContentPatcher.module.css';
import sharedStyles from './SkinsLayout.module.css';

const LEGACY_KIND_LABELS: Record<string, string> = {
  card_skin: '卡面',
  audio_skin: '音效',
  character_package: '角色',
};

function defaultSubTabForPack(pack: CpPackSummary): CpSubTabId {
  if (pack.characterAnimRules > 0 && pack.textureRules === 0 && pack.audioRules === 0) return 'characters';
  if (pack.audioRules > 0 && pack.textureRules === 0 && pack.characterAnimRules === 0) return 'audio';
  return 'cards';
}

function CpPackCreateModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const titleId = useId();
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [author, setAuthor] = useState('');
  const [version, setVersion] = useState('1.0.0');
  const [license, setLicense] = useState('CC-BY-NC-4.0');
  const [description, setDescription] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const safeId = id.trim() || `MyPack.${Date.now().toString(36)}`;
    post({
      type: 'cpCreatePack',
      id: safeId,
      name: name.trim() || safeId,
      author: author.trim(),
      version: version.trim() || '1.0.0',
      license: license.trim(),
      description: description.trim(),
    });
    setId('');
    setName('');
    setAuthor('');
    setVersion('1.0.0');
    setLicense('CC-BY-NC-4.0');
    setDescription('');
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} labelledBy={titleId} size="narrow">
      <div className="v2-modal-head">
        <h2 id={titleId} style={{ margin: 0, fontSize: 16 }}>
          新建内容包
        </h2>
      </div>
      <form onSubmit={handleSubmit} className="cp-modal-form">
        <div className="v2-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className={sharedStyles.cpField}>
            <span>内容包 ID</span>
            <input
              type="text"
              className="v2-input"
              placeholder="MyName.HeroSkin"
              value={id}
              onChange={(e) => setId(e.target.value)}
              pattern="^[A-Za-z0-9._-]{1,120}$"
              required
              autoFocus
            />
          </label>
          <label className={sharedStyles.cpField}>
            <span>名称</span>
            <input
              type="text"
              className="v2-input"
              placeholder="自定义内容包"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px', gap: 10 }}>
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
          </div>
          <label className={sharedStyles.cpField}>
            <span>许可证</span>
            <select
              className="v2-select"
              value={license}
              onChange={(e) => setLicense(e.target.value)}
            >
              <option value="CC-BY-NC-4.0">CC-BY-NC-4.0（署名-非商用）</option>
              <option value="CC-BY-4.0">CC-BY-4.0（署名）</option>
              <option value="CC0-1.0">CC0-1.0（公共领域）</option>
              <option value="MIT">MIT</option>
              <option value="All-Rights-Reserved">All-Rights-Reserved（保留所有权利）</option>
              <option value="">暂不指定</option>
            </select>
          </label>
          <label className={sharedStyles.cpField}>
            <span>简介</span>
            <textarea
              className="v2-input"
              rows={2}
              style={{ height: 'auto', padding: '8px 10px', resize: 'vertical' }}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        </div>
        <div className="v2-modal-foot">
          <button type="button" className="v2-btn ghost" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="v2-btn primary">
            创建
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function SkinsContentPatcherTab({ onManageGames }: { onManageGames: () => void }) {
  const navigate = useAppStore((s) => s.navigate);
  const { isMobileTarget } = useTargetGuard();
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);
  const openContextMenu = useAppStore((s) => s.openContextMenu);
  const openExportMetaModal = useSkinsStore((s) => s.openExportMetaModal);

  const cpLoaded = useSkinsStore((s) => s.cpLoaded);
  const settings = useSkinsStore((s) => s.cpSettings);
  const packs = useSkinsStore((s) => s.cpPacks);
  const legacyCandidates = useSkinsStore((s) => s.cpLegacyCandidates);
  const migrateProgress = useSkinsStore((s) => s.cpMigrateProgress);
  const transitionNotice = useSkinsStore((s) => s.cpTransitionNotice);
  const dismissTransitionNotice = useSkinsStore((s) => s.dismissCpTransitionNotice);
  const editingPackId = useSkinsStore((s) => s.cpEditingPackId);
  const subTab = useSkinsStore((s) => s.cpSubTab);
  const openCpPack = useSkinsStore((s) => s.openCpPack);
  const setCpSubTab = useSkinsStore((s) => s.setCpSubTab);
  const openCpBundleModal = useSkinsStore((s) => s.openCpBundleModal);

  const [createOpen, setCreateOpen] = useState(false);
  const openSentRef = useRef(false);

  useEffect(() => {
    if (openSentRef.current) return;
    openSentRef.current = true;
    post({ type: 'cpGetOverview', onPageOpen: true });
  }, []);

  const activePack = editingPackId ? packs.find((p) => p.id === editingPackId) || null : null;

  const toggleSetting = (
    key: 'enabled' | 'fixCharacterFlicker' | 'enableUsmCardVideos' | 'debugLogging',
    next: boolean,
  ) => {
    post({ type: 'cpSaveSettings', [key]: next });
  };

  if (activePack) {
    const moduleTabs: ReadonlyArray<{ id: CpSubTabId; label: string; count: number; icon: ReactNode }> = [
      { id: 'cards', label: '卡面皮肤', count: activePack.textureRules, icon: <PlayingCardsIcon /> },
      { id: 'videos', label: '游戏视频', count: activePack.videoRules ?? 0, icon: <FilmIcon /> },
      { id: 'characters', label: '角色皮肤', count: activePack.characterAnimRules, icon: <NavAccountIcon /> },
      { id: 'audio', label: '音效', count: activePack.audioRules, icon: <GraphicEqIcon /> },
      { id: 'custom', label: '自定义 Key', count: activePack.totalRules, icon: <SlidersIcon /> },
    ];

    return (
      <>
        <SkinsFrameHead
          onManageGames={onManageGames}
          action={
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="v2-btn line"
                onClick={() =>
                  openExportMetaModal('content_pack', activePack.id, `导出内容包「${activePack.name || activePack.id}」`, 'export')
                }
              >
                <DownloadIcon /> 导出
              </button>
              <button
                type="button"
                className="v2-btn ghost"
                title="编辑信息与许可证"
                onClick={() =>
                  openExportMetaModal('content_pack', activePack.id, `编辑「${activePack.name || activePack.id}」`, 'edit_content_pack')
                }
              >
                <SlidersIcon /> 信息与许可证
              </button>
              <button
                type="button"
                className="v2-btn ghost"
                title="打开目录"
                onClick={() => post({ type: 'cpOpenPackFolder', packId: activePack.id })}
              >
                <FolderIcon /> 目录
              </button>
            </div>
          }
        />

        <div className={`v2-card ${styles.cpEditorHead}`}>
          <nav className={styles.cpBreadcrumb} aria-label="内容包路径">
            <ol>
              <li>
                <button type="button" onClick={() => openCpPack(null)}>
                  Content Patcher
                </button>
              </li>
              <li>
                <a
                  href="#cp-pack-current"
                  aria-current="page"
                  onClick={(e) => e.preventDefault()}
                >
                  {activePack.name || activePack.id}
                </a>
              </li>
            </ol>
          </nav>

          <div className={styles.cpEditorHeadRight}>
            {packs.length > 1 ? (
              <select
                className="v2-select"
                style={{ height: 30, fontSize: 12.5 }}
                aria-label="切换内容包"
                value={activePack.id}
                onChange={(e) => openCpPack(e.target.value)}
              >
                {packs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name || p.id}
                  </option>
                ))}
              </select>
            ) : null}

            <label className="v2-switch" title={activePack.enabled ? '已启用' : '已停用'}>
              <input
                type="checkbox"
                checked={activePack.enabled}
                aria-label={`启用 ${activePack.name || activePack.id}`}
                onChange={(e) =>
                  post({ type: 'cpSetPackEnabled', packId: activePack.id, enabled: e.target.checked })
                }
              />
              <span />
            </label>
          </div>
        </div>

        <div className={styles.cpModuleTabs} role="tablist" aria-label="内容包编辑模块">
          {moduleTabs.map((t) => (
            <button
              key={t.id}
              id={`cp-mod-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={subTab === t.id}
              className={styles.cpModuleTab}
              onClick={() => setCpSubTab(t.id)}
            >
              {t.icon}
              <span>{t.label}</span>
              {t.count > 0 ? <span className={styles.cpModuleCount}>{t.count}</span> : null}
            </button>
          ))}
        </div>

        <div role="tabpanel" aria-labelledby={`cp-mod-tab-${subTab}`} className={styles.cpModulePanel}>
          {subTab === 'cards' ? (
            <CpCardsPanel packId={activePack.id} />
          ) : subTab === 'videos' ? (
            <CpVideosPanel packId={activePack.id} />
          ) : subTab === 'characters' ? (
            <CpCharactersPanel packId={activePack.id} />
          ) : subTab === 'audio' ? (
            <CpAudioPanel packId={activePack.id} />
          ) : (
            <CpCustomRulesPanel packId={activePack.id} />
          )}
        </div>
      </>
    );
  }

  const migrating = Boolean(migrateProgress?.active);

  return (
    <>
      {isMobileTarget ? (
        <div style={{ display: 'grid', gap: 8, marginBottom: 12 }}>
          <TargetGuardNotice />
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => {
                useDevicesStore.getState().setTab('skins');
                navigate('devices');
              }}
            >
              前往「移动设备 → 内容包 / 皮肤」管理设备内容包
            </button>
          </div>
        </div>
      ) : null}
      <SkinsFrameHead
        onManageGames={onManageGames}
        action={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="v2-btn line"
              disabled={migrating}
              onClick={openCpBundleModal}
            >
              <FolderZipIcon /> 从 Bundle 导入
            </button>
            <button
              type="button"
              className="v2-btn line"
              disabled={migrating}
              onClick={() => post({ type: 'cpImportZip' })}
            >
              <UploadIcon /> 导入
            </button>
            <button
              type="button"
              className="v2-btn primary"
              disabled={migrating}
              onClick={() => setCreateOpen(true)}
            >
              <PlusIcon /> 新建内容包
            </button>
          </div>
        }
      />

      {transitionNotice ? (
        <section
          className={`v2-card ${styles.cpTransitionNotice}${transitionNotice.severity === 'warn' ? ` ${styles.isWarn}` : ''}`}
          role="status"
          aria-live="polite"
        >
          <div style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: 1.55 }}>
            {transitionNotice.message}
          </div>
          <button
            type="button"
            className="v2-btn ghost"
            style={{ flexShrink: 0 }}
            onClick={dismissTransitionNotice}
          >
            知道了
          </button>
        </section>
      ) : null}

      {settings ? (
        <section className={`v2-card ${styles.cpStatusBar}`}>
          <div className={styles.cpStatusBarMain}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 14 }}>Content Patcher</strong>
              <span className={`v2-tag ${settings.modInstalled && settings.modEnabledInLoader ? 'green' : 'warn'}`}>
                {!settings.modInstalled
                  ? '未安装'
                  : settings.modEnabledInLoader
                    ? '模组已启用'
                    : '模组已停用'}
              </span>
              <label className="v2-switch" title={settings.enabled ? '已启用' : '已停用'}>
                <input
                  type="checkbox"
                  checked={settings.enabled}
                  aria-label="启用 Content Patcher"
                  onChange={(e) => toggleSetting('enabled', e.target.checked)}
                />
                <span />
              </label>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="v2-btn ghost"
                title="打开目录"
                onClick={() => post({ type: 'cpOpenPackFolder' })}
              >
                <FolderIcon /> 目录
              </button>
              <button
                type="button"
                className="v2-btn ghost"
                title="刷新"
                aria-label="刷新内容包"
                onClick={() => post({ type: 'cpGetOverview' })}
              >
                <RefreshIcon />
              </button>
            </div>
          </div>

          <details className={sharedStyles.cpDisclosureSubtle}>
            <summary>高级选项</summary>
            <div className={styles.cpSettingsToggles} style={{ paddingTop: 10 }}>
              <label className={sharedStyles.cpTogglePill}>
                <input
                  type="checkbox"
                  checked={settings.fixCharacterFlicker}
                  onChange={(e) => toggleSetting('fixCharacterFlicker', e.target.checked)}
                />
                <span>角色动画防闪回</span>
              </label>
              <label className={sharedStyles.cpTogglePill}>
                <input
                  type="checkbox"
                  checked={settings.enableUsmCardVideos}
                  onChange={(e) => toggleSetting('enableUsmCardVideos', e.target.checked)}
                />
                <span>允许 .usm 动态卡面</span>
              </label>
              <label className={sharedStyles.cpTogglePill}>
                <input
                  type="checkbox"
                  checked={settings.debugLogging}
                  onChange={(e) => toggleSetting('debugLogging', e.target.checked)}
                />
                <span>调试日志</span>
              </label>
            </div>
          </details>
        </section>
      ) : null}

      {migrateProgress?.active ? (
        <section className={`v2-card ${styles.cpMigrateBar}`}>
          <div className={styles.cpMigrateBarHead} role="status" aria-live="polite">
            <div className={styles.cpMigrateBarTitle}>
              <strong>正在迁移「{migrateProgress.name || migrateProgress.sourceId}」</strong>
              {migrateProgress.stage ? (
                <span className="v2-muted">{migrateProgress.stage}</span>
              ) : null}
            </div>
            <span className={styles.cpMigrateBarPct}>
              {migrateProgress.total > 0
                ? `${migrateProgress.current} / ${migrateProgress.total} · ${migrateProgress.percent ?? 0}%`
                : '准备中…'}
            </span>
          </div>
          <progress
            className={sharedStyles.cpProgress}
            max={100}
            value={migrateProgress.percent ?? undefined}
            aria-label={`迁移 ${migrateProgress.name || migrateProgress.sourceId}`}
          />
        </section>
      ) : null}

      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: 15 }}>内容包 ({packs.length})</h2>
        </div>

        {!cpLoaded ? (
          <SkinsSkeletonGrid count={3} />
        ) : packs.length === 0 ? (
          <div className="v2-card" style={{ padding: 28, textAlign: 'center' }}>
            <div className="v2-muted">暂无内容包，点击右上角「新建内容包」或「导入」</div>
          </div>
        ) : (
          <div className={`v2-card ${styles.cpPacksList}`}>
            {packs.map((pack) => {
              const optionEntries = Object.entries(pack.configSchema || {});
              return (
                <div
                  key={pack.id}
                  className={`${styles.cpPackRow} ${pack.enabled ? '' : 'off'}`}
                >
                  <div className={styles.cpPackRowMain}>
                    <div className={styles.cpPackRowBody}>
                      <div className={styles.cpPackRowTitle}>
                        <button
                          type="button"
                          className={styles.cpPackNameBtn}
                          onClick={() => openCpPack(pack.id, defaultSubTabForPack(pack))}
                        >
                          {pack.name || pack.id}
                        </button>
                        <span className="v2-tag">v{pack.version}</span>
                        <span className="v2-tag">{fmtBytes(pack.totalBytes)}</span>
                        {pack.license ? (
                          <span className="v2-tag blue" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <ShieldIcon size={12} />
                            {pack.license}
                          </span>
                        ) : null}
                        {pack.parseError ? (
                          <span className="v2-badge warn" title={pack.parseError}>
                            解析失败
                          </span>
                        ) : (
                          <>
                            {pack.textureRules > 0 ? <span className="v2-tag">贴图 {pack.textureRules}</span> : null}
                            {pack.characterAnimRules > 0 ? <span className="v2-tag">角色 {pack.characterAnimRules}</span> : null}
                            {pack.audioRules > 0 ? <span className="v2-tag">音效 {pack.audioRules}</span> : null}
                            {pack.otherRules > 0 ? <span className="v2-tag">其它 {pack.otherRules}</span> : null}
                            {pack.totalRules === 0 ? <span className="v2-tag">空</span> : null}
                          </>
                        )}
                      </div>

                      <div className={`${styles.cpPackRowMeta} v2-muted`} title={pack.description || pack.id}>
                        {pack.author ? `${pack.author} · ` : ''}
                        {pack.description ? pack.description : pack.id}
                      </div>
                    </div>

                    <div className={styles.cpPackRowActions}>
                      <button
                        type="button"
                        className="v2-btn line"
                        style={{ height: 30, fontSize: 12.5 }}
                        onClick={() => openCpPack(pack.id, defaultSubTabForPack(pack))}
                      >
                        编辑内容
                      </button>
                      <button
                        type="button"
                        className="v2-icon-btn"
                        title="导出"
                        aria-label={`导出 ${pack.name || pack.id}`}
                        onClick={() =>
                          openExportMetaModal('content_pack', pack.id, `导出内容包「${pack.name || pack.id}」`, 'export')
                        }
                      >
                        <DownloadIcon size={15} />
                      </button>
                      <button
                        type="button"
                        className="v2-icon-btn"
                        title="更多"
                        aria-label={`${pack.name || pack.id} 更多操作`}
                        onClick={(e) =>
                          openContextMenu(e.currentTarget, [
                            {
                              label: '编辑信息与许可证…',
                              icon: <SlidersIcon />,
                              onSelect: () =>
                                openExportMetaModal('content_pack', pack.id, `编辑「${pack.name || pack.id}」`, 'edit_content_pack'),
                            },
                            {
                              label: '打开目录',
                              icon: <FolderIcon />,
                              onSelect: () => post({ type: 'cpOpenPackFolder', packId: pack.id }),
                            },
                            { type: 'separator' },
                            {
                              label: '删除内容包…',
                              icon: <TrashIcon />,
                              onSelect: () =>
                                openConfirmDelete({
                                  title: `删除「${pack.name || pack.id}」？`,
                                  lines: [`将移入 .deleted 目录，不再加载包内规则。`],
                                  okLabel: '删除',
                                  onConfirm: () => post({ type: 'cpDeletePack', packId: pack.id }),
                                }),
                            },
                          ])
                        }
                      >
                        <MoreHorizontalIcon />
                      </button>
                      <label className="v2-switch">
                        <input
                          type="checkbox"
                          checked={pack.enabled}
                          aria-label={`启用 ${pack.name || pack.id}`}
                          onChange={(e) =>
                            post({ type: 'cpSetPackEnabled', packId: pack.id, enabled: e.target.checked })
                          }
                        />
                        <span />
                      </label>
                    </div>
                  </div>

                  {optionEntries.length > 0 ? (
                    <div className={styles.cpPackOptions}>
                      {optionEntries.map(([optKey, schema]) => {
                        const opts = (schema.allowValues || '')
                          .split(',')
                          .map((x) => x.trim())
                          .filter(Boolean);
                        const curVal = pack.selectedOptions?.[optKey] ?? schema.default ?? opts[0] ?? '';
                        return (
                          <label key={optKey} className={styles.cpOptRow}>
                            <span title={schema.description || optKey}>{optKey}</span>
                            {opts.length > 0 ? (
                              <select
                                className="v2-select"
                                style={{ height: 28, fontSize: 12 }}
                                value={curVal}
                                onChange={(e) =>
                                  post({
                                    type: 'cpSetPackOption',
                                    packId: pack.id,
                                    optionKey: optKey,
                                    value: e.target.value,
                                  })
                                }
                              >
                                {opts.map((v) => (
                                  <option key={v} value={v}>
                                    {v}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type="text"
                                className="v2-input"
                                style={{ height: 28, fontSize: 12 }}
                                value={curVal}
                                onChange={(e) =>
                                  post({
                                    type: 'cpSetPackOption',
                                    packId: pack.id,
                                    optionKey: optKey,
                                    value: e.target.value,
                                  })
                                }
                              />
                            )}
                          </label>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {legacyCandidates.length > 0 ? (
        <details className={`v2-card ${styles.cpDisclosure}`}>
          <summary>迁移旧版皮肤 ({legacyCandidates.length})</summary>
          <div className={styles.cpLegacyList} style={{ paddingTop: 10 }}>
            {legacyCandidates.map((item) => {
              const isThisMigrating =
                migrating &&
                migrateProgress?.kind === item.kind &&
                migrateProgress?.sourceId === item.id;
              return (
                <div key={`${item.kind}:${item.id}`} className={styles.cpLegacyRow}>
                  <div style={{ minWidth: 0 }}>
                    <span className="v2-tag">{LEGACY_KIND_LABELS[item.kind] || item.kind}</span>{' '}
                    <strong>{item.name}</strong>
                    <span className="v2-muted" style={{ fontSize: 12, marginLeft: 8 }}>
                      {item.detail}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="v2-btn line"
                    style={{ height: 30, fontSize: 12.5 }}
                    disabled={migrating}
                    onClick={() =>
                      post({
                        type: 'cpMigrateLegacy',
                        kind: item.kind,
                        sourceId: item.id,
                        name: item.name,
                      })
                    }
                  >
                    {isThisMigrating ? '迁移中…' : '迁移'}
                  </button>
                </div>
              );
            })}
          </div>
        </details>
      ) : null}

      <CpPackCreateModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </>
  );
}
