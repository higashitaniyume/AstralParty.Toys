import { useEffect, useId, useState, type DragEvent } from 'react';
import { post } from '@/bridge/host';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import {
  CheckIcon,
  CloseIcon,
  DownloadIcon,
  FolderIcon,
  GraphicEqIcon,
  InfoIcon,
  NavAccountIcon,
  PlayingCardsIcon,
  PlusIcon,
  RefreshIcon,
  SlidersIcon,
  TrashIcon,
  UploadIcon,
} from '@/ui/icons';
import type { CpPackSummary } from './cpTypes';
import { CpPackCreateModal } from './CpPackToolbar';
import { fmtBytes, SkinsFrameHead, SkinsSkeletonGrid } from './skinsHelpers';
import { useSkinsStore, type SkinsTabId } from './skinsStore';

const LEGACY_KIND_LABELS: Record<string, string> = {
  card_skin: '旧版卡面方案',
  audio_skin: '旧版音效方案',
  character_package: '旧版角色皮肤',
};

function CpManifestEditModal({
  pack,
  onClose,
}: {
  pack: CpPackSummary | null;
  onClose: () => void;
}) {
  const titleId = useId();
  const [name, setName] = useState(pack?.name || '');
  const [author, setAuthor] = useState(pack?.author || '');
  const [version, setVersion] = useState(pack?.version || '1.0.0');
  const [description, setDescription] = useState(pack?.description || '');

  useEffect(() => {
    if (!pack) return;
    setName(pack.name || pack.id);
    setAuthor(pack.author || '');
    setVersion(pack.version || '1.0.0');
    setDescription(pack.description || '');
  }, [pack]);

  if (!pack) return null;

  const onSave = (e: React.FormEvent) => {
    e.preventDefault();
    post({
      type: 'cpUpdateManifest',
      packId: pack.id,
      name: name.trim(),
      author: author.trim(),
      version: version.trim() || '1.0.0',
      description: description.trim(),
    });
    onClose();
  };

  return (
    <Dialog open={Boolean(pack)} onClose={onClose} labelledBy={titleId} size="narrow">
      <div className="v2-modal-head">
        <h2 id={titleId} style={{ margin: 0, fontSize: 16 }}>
          编辑内容包信息 ({pack.id})
        </h2>
      </div>
      <form onSubmit={onSave}>
        <div className="v2-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="cp-field">
            <span>名称</span>
            <input
              type="text"
              className="v2-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
            />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px', gap: 10 }}>
            <label className="cp-field">
              <span>作者</span>
              <input
                type="text"
                className="v2-input"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
              />
            </label>
            <label className="cp-field">
              <span>版本</span>
              <input
                type="text"
                className="v2-input"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
              />
            </label>
          </div>
          <label className="cp-field">
            <span>简介</span>
            <textarea
              className="v2-input"
              rows={3}
              style={{ height: 'auto', padding: '8px 10px' }}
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
            保存修改
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function SkinsCpOverviewTab({ onManageGames }: { onManageGames: () => void }) {
  const setTab = useSkinsStore((s) => s.setTab);
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);

  const cpLoaded = useSkinsStore((s) => s.cpLoaded);
  const packsRoot = useSkinsStore((s) => s.cpPacksRoot);
  const settings = useSkinsStore((s) => s.cpSettings);
  const packs = useSkinsStore((s) => s.cpPacks);
  const legacyCandidates = useSkinsStore((s) => s.cpLegacyCandidates);
  const setCpSelectedPackId = useSkinsStore((s) => s.setCpSelectedPackId);

  const inspecting = useSkinsStore((s) => s.overviewInspecting);
  const inspection = useSkinsStore((s) => s.overviewInspection);
  const inspectError = useSkinsStore((s) => s.overviewInspectError);
  const importing = useSkinsStore((s) => s.overviewImporting);
  const importResult = useSkinsStore((s) => s.overviewImportResult);
  const inspectOverviewFile = useSkinsStore((s) => s.inspectOverviewFile);
  const importOverviewPackage = useSkinsStore((s) => s.importOverviewPackage);
  const clearOverviewInspection = useSkinsStore((s) => s.clearOverviewInspection);

  const [createOpen, setCreateOpen] = useState(false);
  const [editingPack, setEditingPack] = useState<CpPackSummary | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [overrideType, setOverrideType] = useState('');

  useEffect(() => {
    if (!cpLoaded) post({ type: 'cpGetOverview' });
  }, [cpLoaded]);

  useEffect(() => {
    setOverrideType(
      inspection && inspection.detectedType && inspection.detectedType !== 'unknown'
        ? inspection.detectedType
        : '',
    );
  }, [inspection]);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length > 0) inspectOverviewFile(files);
  };

  const openPackInEditor = (packId: string, tab: SkinsTabId) => {
    setCpSelectedPackId(packId);
    setTab(tab);
  };

  const toggleSetting = (key: 'enabled' | 'fixCharacterFlicker' | 'enableUsmCardVideos' | 'debugLogging', next: boolean) => {
    post({ type: 'cpSaveSettings', [key]: next });
  };

  return (
    <>
      <SkinsFrameHead onManageGames={onManageGames} />
      <div className="v2-subhead">
        <h2>Content Patcher · 概览</h2>
        <p className="v2-muted">统一管理、制作与导入导出游戏内卡面贴图、角色动作雪碧图与音效替换内容包</p>
      </div>

      {settings ? (
        <section className="v2-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 14 }}>ContentPatcherMod 运行状态</strong>
              <span className={`v2-tag ${settings.modInstalled && settings.modEnabledInLoader ? 'green' : 'warn'}`}>
                {!settings.modInstalled
                  ? '尚未安装加载器 / ContentPatcherMod'
                  : settings.modEnabledInLoader
                    ? '模组已启用'
                    : '模组在加载器中被停用'}
              </span>
              {packsRoot ? (
                <span className="v2-muted" style={{ fontSize: 12 }}>
                  目录：{packsRoot}
                </span>
              ) : null}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="v2-btn line" onClick={() => post({ type: 'cpGetOverview' })}>
                <RefreshIcon /> 刷新
              </button>
              <button type="button" className="v2-btn line" onClick={() => post({ type: 'cpOpenPackFolder' })}>
                <FolderIcon /> 打开目录
              </button>
              <button type="button" className="v2-btn primary" onClick={() => setCreateOpen(true)}>
                <PlusIcon /> 新建内容包
              </button>
            </div>
          </div>

          <div className="cp-settings-toggles">
            <label className="cp-toggle-pill">
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={(e) => toggleSetting('enabled', e.target.checked)}
              />
              <span>启用 ContentPatcher 引擎</span>
            </label>
            <label className="cp-toggle-pill">
              <input
                type="checkbox"
                checked={settings.fixCharacterFlicker}
                onChange={(e) => toggleSetting('fixCharacterFlicker', e.target.checked)}
              />
              <span>角色动画缺帧防闪回</span>
            </label>
            <label className="cp-toggle-pill">
              <input
                type="checkbox"
                checked={settings.enableUsmCardVideos}
                onChange={(e) => toggleSetting('enableUsmCardVideos', e.target.checked)}
              />
              <span>允许 .usm 动态卡面</span>
            </label>
            <label className="cp-toggle-pill">
              <input
                type="checkbox"
                checked={settings.debugLogging}
                onChange={(e) => toggleSetting('debugLogging', e.target.checked)}
              />
              <span>详细调试日志</span>
            </label>
          </div>
        </section>
      ) : null}

      {/* 智能拖放导入框 */}
      <section
        className={`v2-card cp-dropzone ${dragOver ? 'is-drag' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>导入或识别压缩包 (.zip)</div>
            <div className="v2-muted" style={{ fontSize: 12, marginTop: 3 }}>
              拖入或选择 Content Patcher 内容包（自动解压到 content-packs/），也兼容识别主页背景和 Bundle 包
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="v2-btn primary" onClick={() => post({ type: 'cpImportZip' })}>
              <UploadIcon /> 直接导入内容包 (.zip)
            </button>
            <button
              type="button"
              className="v2-btn line"
              disabled={inspecting}
              onClick={() => post({ type: 'skinsOverviewInspect', pickFile: true })}
            >
              智能识别其它 ZIP…
            </button>
          </div>
        </div>

        {inspectError ? (
          <div className="v2-notice warn" style={{ marginTop: 10 }}>
            <InfoIcon /> <span>{inspectError}</span>
          </div>
        ) : null}

        {inspection ? (
          <div className="cp-inspect-box">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div>
                <strong>{inspection.name}</strong>{' '}
                <span className="v2-tag blue">{inspection.typeLabel}</span>
                <div className="v2-muted" style={{ fontSize: 12, marginTop: 4 }}>
                  {inspection.reason}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button
                  type="button"
                  className="v2-btn primary"
                  disabled={importing || !overrideType}
                  onClick={() => importOverviewPackage(inspection.filePath, overrideType)}
                >
                  {importing ? '导入中…' : '确认导入'}
                </button>
                <button type="button" className="v2-btn ghost" onClick={clearOverviewInspection}>
                  <CloseIcon />
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {importResult ? (
          <div className={`v2-notice ${importResult.ok ? '' : 'warn'}`} style={{ marginTop: 10 }}>
            <CheckIcon /> <span>{importResult.message}</span>
          </div>
        ) : null}
      </section>

      {/* 已安装内容包列表 */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>已安装的内容包 ({packs.length})</h3>
          <span className="v2-muted" style={{ fontSize: 12 }}>
            所有已启用的内容包会按文件夹顺序叠加生效；同名目标规则由后者覆盖
          </span>
        </div>

        {!cpLoaded ? (
          <SkinsSkeletonGrid count={3} />
        ) : packs.length === 0 ? (
          <div className="v2-card" style={{ padding: 24, textAlign: 'center' }}>
            <div className="v2-muted">
              当前游戏目录下还没有 Content Patcher 内容包，可以点击上方「新建内容包」自己制作，或直接导入 `.zip`。
            </div>
          </div>
        ) : (
          <div className="cp-packs-grid">
            {packs.map((pack) => (
              <article key={pack.id} className={`v2-card cp-pack-card ${pack.enabled ? '' : 'is-disabled'}`}>
                <div className="cp-pack-card-head">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 14 }}>{pack.name || pack.id}</strong>
                      <span className={`v2-tag ${pack.enabled ? 'green' : ''}`}>
                        {pack.enabled ? '已启用' : '已停用'}
                      </span>
                      <span className="v2-tag">v{pack.version}</span>
                    </div>
                    <div className="v2-muted" style={{ fontSize: 12, marginTop: 3 }}>
                      ID: {pack.id}
                      {pack.author ? ` · 作者 ${pack.author}` : ''} · {fmtBytes(pack.totalBytes)}
                    </div>
                  </div>
                  <label className="cp-switch">
                    <input
                      type="checkbox"
                      checked={pack.enabled}
                      aria-label={`启用 ${pack.name || pack.id}`}
                      onChange={(e) =>
                        post({ type: 'cpSetPackEnabled', packId: pack.id, enabled: e.target.checked })
                      }
                    />
                    <span>{pack.enabled ? '启用' : '停用'}</span>
                  </label>
                </div>

                {pack.description ? (
                  <p className="v2-muted" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5 }}>
                    {pack.description}
                  </p>
                ) : null}

                {pack.parseError ? (
                  <div className="v2-notice warn">清单解析失败：{pack.parseError}</div>
                ) : (
                  <div className="cp-pack-stats">
                    <span>贴图/视频：{pack.textureRules}</span>
                    <span>角色动作：{pack.characterAnimRules}</span>
                    <span>音频：{pack.audioRules}</span>
                    {pack.otherRules > 0 ? <span>配表/其它：{pack.otherRules}</span> : null}
                  </div>
                )}

                {Object.keys(pack.configSchema || {}).length > 0 ? (
                  <div className="cp-pack-options">
                    {Object.entries(pack.configSchema).map(([optKey, schema]) => {
                      const opts = (schema.allowValues || '')
                        .split(',')
                        .map((x) => x.trim())
                        .filter(Boolean);
                      const curVal = pack.selectedOptions?.[optKey] ?? schema.default ?? opts[0] ?? '';
                      return (
                        <label key={optKey} className="cp-opt-row">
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

                <div className="cp-pack-card-foot">
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="v2-btn line"
                      onClick={() => openPackInEditor(pack.id, 'cards')}
                    >
                      <PlayingCardsIcon /> 卡面
                    </button>
                    <button
                      type="button"
                      className="v2-btn line"
                      onClick={() => openPackInEditor(pack.id, 'characters')}
                    >
                      <NavAccountIcon /> 角色
                    </button>
                    <button
                      type="button"
                      className="v2-btn line"
                      onClick={() => openPackInEditor(pack.id, 'audio')}
                    >
                      <GraphicEqIcon /> 音效
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="v2-btn ghost"
                      title="编辑名称与版本信息"
                      onClick={() => setEditingPack(pack)}
                    >
                      <SlidersIcon />
                    </button>
                    <button
                      type="button"
                      className="v2-btn ghost"
                      title="导出为 .zip 内容包"
                      onClick={() => post({ type: 'cpExportZip', packId: pack.id })}
                    >
                      <DownloadIcon />
                    </button>
                    <button
                      type="button"
                      className="v2-btn ghost"
                      title="在文件管理器中打开"
                      onClick={() => post({ type: 'cpOpenPackFolder', packId: pack.id })}
                    >
                      <FolderIcon />
                    </button>
                    <button
                      type="button"
                      className="v2-btn ghost"
                      title="删除内容包"
                      onClick={() =>
                        openConfirmDelete({
                          title: `删除内容包「${pack.name || pack.id}」？`,
                          lines: [`将移除内容包目录（移入 .deleted），包内 ${pack.totalRules} 条规则不再加载。`],
                          okLabel: '删除',
                          onConfirm: () => post({ type: 'cpDeletePack', packId: pack.id }),
                        })
                      }
                    >
                      <TrashIcon />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* 旧版皮肤资产一键迁移 */}
      {legacyCandidates.length > 0 ? (
        <section className="v2-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>
            <strong style={{ fontSize: 14 }}>检测到旧版皮肤/音效资产，可一键迁移至 Content Patcher</strong>
            <div className="v2-muted" style={{ fontSize: 12, marginTop: 2 }}>
              迁移只读取旧目录并生成标准内容包（旧角色散帧会自动裁边压为雪碧图），不会删除你原有的旧版文件夹
            </div>
          </div>
          <div className="cp-legacy-list">
            {legacyCandidates.map((item) => (
              <div key={`${item.kind}:${item.id}`} className="cp-legacy-row">
                <div>
                  <span className="v2-tag">{LEGACY_KIND_LABELS[item.kind] || item.kind}</span>{' '}
                  <strong>{item.name}</strong>
                  <span className="v2-muted" style={{ fontSize: 12, marginLeft: 8 }}>
                    {item.detail}
                  </span>
                </div>
                <button
                  type="button"
                  className="v2-btn line"
                  onClick={() => post({ type: 'cpMigrateLegacy', kind: item.kind, sourceId: item.id })}
                >
                  转换迁移到内容包
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <CpPackCreateModal open={createOpen} onClose={() => setCreateOpen(false)} />
      <CpManifestEditModal pack={editingPack} onClose={() => setEditingPack(null)} />
    </>
  );
}
