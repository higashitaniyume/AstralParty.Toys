import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  ImagePlus,
  Link2,
  LogIn,
  Package,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { post } from '@/bridge/host';
import { ProgressBar } from '@/ui/ProgressBar';
import { useForgeStore } from './forgeStore';
import { formatBytes } from './workshopHelpers';
import { useWorkshopStore } from './workshopStore';
import styles from './Forge.module.css';

function resolveForgeAssetUrl(baseUrl: string, path?: string | null): string {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  const base = (baseUrl || 'https://forge.hiynet.com').replace(/\/+$/, '');
  return `${base}${path.startsWith('/') ? '' : '/'}${path}`;
}

export function ForgeSubmitView() {
  const baseUrl = useWorkshopStore((s) => s.baseUrl);
  const workshopResourceTypes = useWorkshopStore((s) => s.resourceTypes);

  const authenticated = useForgeStore((s) => s.authenticated);
  const user = useForgeStore((s) => s.user);
  const tokenInfo = useForgeStore((s) => s.tokenInfo);
  const openAuthDialog = useForgeStore((s) => s.openAuthDialog);

  const submitTab = useForgeStore((s) => s.submitTab);
  const setSubmitTab = useForgeStore((s) => s.setSubmitTab);
  const modDraft = useForgeStore((s) => s.modDraft);
  const modSubmitBusy = useForgeStore((s) => s.modSubmitBusy);
  const setModSubmitBusy = useForgeStore((s) => s.setModSubmitBusy);
  const clearModDraft = useForgeStore((s) => s.clearModDraft);

  const resSubmitConfig = useForgeStore((s) => s.resSubmitConfig);
  const resDraft = useForgeStore((s) => s.resDraft);
  const resUploadProgress = useForgeStore((s) => s.resUploadProgress);
  const resSubmitBusy = useForgeStore((s) => s.resSubmitBusy);
  const setResSubmitBusy = useForgeStore((s) => s.setResSubmitBusy);
  const clearResDraft = useForgeStore((s) => s.clearResDraft);
  const stagedCpPackage = useForgeStore((s) => s.stagedCpPackage);
  const clearStagedCpPackage = useForgeStore((s) => s.clearStagedCpPackage);
  const submitPrefillTarget = useForgeStore((s) => s.submitPrefillTarget);
  const setSubmitPrefillTarget = useForgeStore((s) => s.setSubmitPrefillTarget);
  const lastActionError = useForgeStore((s) => s.lastActionError);
  const clearLastActionError = useForgeStore((s) => s.clearLastActionError);

  // Mod intake state
  const [modUrl, setModUrl] = useState('');
  const [modReplaceUrl, setModReplaceUrl] = useState('');
  const [modIdInput, setModIdInput] = useState('');
  const [modVersionInput, setModVersionInput] = useState('');
  const [modName, setModName] = useState('');
  const [modSummary, setModSummary] = useState('');
  const [modDesc, setModDesc] = useState('');
  const [modTags, setModTags] = useState('');
  const [modRepo, setModRepo] = useState('');
  const [modLicense, setModLicense] = useState('');
  const [modLicenseText, setModLicenseText] = useState('');
  const [modReadme, setModReadme] = useState('');
  const [modChangelog, setModChangelog] = useState('');
  const [modAuthor, setModAuthor] = useState('');
  const [modContact, setModContact] = useState('');
  const [modNote, setModNote] = useState('');
  const [modHost, setModHost] = useState(true);
  const [modUpdateMeta, setModUpdateMeta] = useState(true);
  const [modReadmePreview, setModReadmePreview] = useState(false);

  // Resource intake state
  const [resType, setResType] = useState('content_pack');
  const [resTargetId, setResTargetId] = useState('');
  const [resUseDelta, setResUseDelta] = useState(true);
  const [resExternalUrl, setResExternalUrl] = useState('');
  const [resExternalHost, setResExternalHost] = useState(true);
  const [resPreviewCaption, setResPreviewCaption] = useState('');
  const [resName, setResName] = useState('');
  const [resSummary, setResSummary] = useState('');
  const [resDesc, setResDesc] = useState('');
  const [resTags, setResTags] = useState('');
  const [resRating, setResRating] = useState('general');
  const [resGameVer, setResGameVer] = useState('3.3.0');
  const [resLicense, setResLicense] = useState('');
  const [resLicenseText, setResLicenseText] = useState('');
  const [resRepo, setResRepo] = useState('');
  const [resReadme, setResReadme] = useState('');
  const [resChangelog, setResChangelog] = useState('');
  const [resAuthor, setResAuthor] = useState('');
  const [resContact, setResContact] = useState('');
  const [resNote, setResNote] = useState('');
  const [resHost, setResHost] = useState(true);
  const [resUpdateMeta, setResUpdateMeta] = useState(true);
  const [resReadmePreview, setResReadmePreview] = useState(false);

  useEffect(() => {
    if (!authenticated) return;
    post({ type: 'forgeModSubmitConfig' });
    post({ type: 'forgeResSubmitConfig' });
  }, [authenticated]);

  useEffect(() => {
    if (!submitPrefillTarget) return;
    if (submitPrefillTarget.kind === 'resource') {
      setSubmitTab('resource');
      setResTargetId(submitPrefillTarget.id);
      if (submitPrefillTarget.resourceType) setResType(submitPrefillTarget.resourceType);
    } else {
      setSubmitTab('mod');
    }
    setSubmitPrefillTarget(null);
  }, [submitPrefillTarget, setSubmitPrefillTarget, setSubmitTab]);

  // Populate Mod draft fields when server returns inspection/draft
  useEffect(() => {
    if (!modDraft) return;
    const p = modDraft.payload || modDraft.prefill || {};
    const ex = modDraft.existingMod;
    setModIdInput(modDraft.modId || '');
    setModVersionInput(modDraft.version || '');
    setModName(p.name || modDraft.modName || ex?.name || '');
    setModSummary(p.summary || ex?.summary || '');
    setModDesc(p.description || ex?.description || '');
    setModTags(Array.isArray(p.tags) && p.tags.length > 0 ? p.tags.join(', ') : (ex?.tags ?? []).join(', '));
    setModRepo(p.repositoryUrl || ex?.repositoryUrl || '');
    setModLicense(p.license || modDraft.inspection?.license || ex?.license || '');
    setModLicenseText(p.licenseText || '');
    setModReadme(p.readme || modDraft.inspection?.readme || ex?.readme || '');
    setModChangelog(p.changelog || '');
    setModAuthor(p.author || ex?.author || user?.displayName || '');
    setModContact(p.contact || (user?.handle ? `@${user.handle}` : user?.displayName || ''));
    setModNote(p.note || '');
    setModHost(p.host ?? true);
    setModUpdateMeta(p.updateMetadata ?? !modDraft.isUpdate);
  }, [modDraft, user?.displayName, user?.handle]);

  // Populate Resource draft fields when server returns inspection/draft
  useEffect(() => {
    if (!resDraft) return;
    const p = resDraft.payload || {};
    const cpMeta = stagedCpPackage?.metadata;
    setResName(p.name || resDraft.resourceName || cpMeta?.name || '');
    setResSummary(p.summary || cpMeta?.summary || '');
    setResDesc(p.description || cpMeta?.description || '');
    const tags = Array.isArray(p.tags) && p.tags.length > 0 ? p.tags : (cpMeta?.tags ?? []);
    setResTags(tags.join(', '));
    setResRating(p.contentRating || cpMeta?.contentRating || 'general');
    setResGameVer(p.gameVersion || cpMeta?.gameVersion || '3.3.0');
    setResLicense(p.license || cpMeta?.license || '');
    setResLicenseText(p.licenseText || cpMeta?.licenseText || '');
    setResRepo(p.repositoryUrl || cpMeta?.repositoryUrl || '');
    setResReadme(p.readme || '');
    setResChangelog(p.changelog || '');
    setResAuthor(p.author || cpMeta?.author || user?.displayName || '');
    setResContact(p.contact || (user?.handle ? `@${user.handle}` : user?.displayName || ''));
    setResNote(p.note || '');
    setResHost(p.host ?? resDraft.hosted ?? true);
    setResUpdateMeta(p.updateMetadata ?? !resDraft.isUpdate);
  }, [resDraft, stagedCpPackage, user?.displayName, user?.handle]);

  if (!authenticated) {
    return (
      <div className={styles.forgeView} role="tabpanel" aria-labelledby="forge-section-tab-submit">
        <div className={styles.forgeCard}>
          <div className={styles.forgeEmpty}>
            <Send size={32} aria-hidden="true" />
            <strong style={{ fontSize: 15, color: 'var(--gp-text-main)' }}>登录后即可向 Forge 市场投稿</strong>
            <span>支持功能模组（直链 / ZIP / DLL）与大体积资源包（文件级增量 & 8 MB 分片上传）。</span>
            <button type="button" className="v2-btn primary" onClick={openAuthDialog}>
              <LogIn size={14} aria-hidden="true" />
              登录 Forge 账号
            </button>
          </div>
        </div>
      </div>
    );
  }

  const readOnlyScope = tokenInfo?.scope === 'read';
  const availableResourceTypes =
    resSubmitConfig?.resourceTypes?.filter((r) => r.enabled !== false) ??
    workshopResourceTypes.filter((r) => r.enabled !== false);

  const buildModPayload = () => ({
    id: modDraft?.id ?? '',
    modId: modDraft?.isDll ? modIdInput.trim() : undefined,
    version: modDraft?.isDll ? modVersionInput.trim() : undefined,
    name: modName.trim(),
    summary: modSummary.trim(),
    description: modDesc.trim(),
    tags: modTags
      .split(/[,，]+/)
      .map((t) => t.trim())
      .filter(Boolean),
    repositoryUrl: modRepo.trim(),
    license: modLicense.trim(),
    licenseText: modLicenseText.trim(),
    readme: modReadme,
    changelog: modChangelog,
    author: modAuthor.trim(),
    contact: modContact.trim(),
    note: modNote.trim(),
    host: modHost,
    updateMetadata: modUpdateMeta,
  });

  const buildResPayload = () => ({
    name: resName.trim(),
    summary: resSummary.trim(),
    description: resDesc.trim(),
    tags: resTags
      .split(/[,，]+/)
      .map((t) => t.trim())
      .filter(Boolean),
    contentRating: resRating,
    gameVersion: resGameVer.trim(),
    repositoryUrl: resRepo.trim(),
    license: resLicense.trim(),
    licenseText: resLicenseText.trim(),
    readme: resReadme,
    changelog: resChangelog,
    author: resAuthor.trim(),
    contact: resContact.trim(),
    note: resNote.trim(),
    host: resHost,
    updateMetadata: resUpdateMeta,
  });

  return (
    <div className={styles.forgeView} role="tabpanel" aria-labelledby="forge-section-tab-submit">
      <div className={styles.forgeCard}>
        <div className={styles.forgeFilterBar}>
          <div className={styles.forgePillRow} role="tablist" aria-label="投稿类型">
            <button
              type="button"
              role="tab"
              aria-selected={submitTab === 'mod'}
              className={styles.forgePillBtn}
              aria-pressed={submitTab === 'mod'}
              onClick={() => setSubmitTab('mod')}
            >
              <Sparkles size={14} aria-hidden="true" />
              功能模组投稿 (.zip / .dll / 外链)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={submitTab === 'resource'}
              className={styles.forgePillBtn}
              aria-pressed={submitTab === 'resource'}
              onClick={() => setSubmitTab('resource')}
            >
              <Package size={14} aria-hidden="true" />
              资源包投稿 (增量 / 分片)
            </button>
          </div>
          {readOnlyScope ? (
            <span className={`${styles.forgeStatusBadge} ${styles.isDanger}`}>
              当前令牌为 read 只读权限，请重新登录并授予 publish 或 full 权限
            </span>
          ) : null}
        </div>
      </div>

      {lastActionError ? (
        <div className={`${styles.forgeAlert} ${styles.isError}`} role="alert">
          <AlertTriangle size={16} style={{ flex: 'none', marginTop: 2 }} aria-hidden="true" />
          <span style={{ flex: 1 }}>{lastActionError}</span>
          <button type="button" className="v2-icon-btn" onClick={clearLastActionError} aria-label="关闭错误提示">
            <X size={14} />
          </button>
        </div>
      ) : null}

      {/* ===================== 功能模组投稿 ===================== */}
      {submitTab === 'mod' ? (
        <>
          <div className={styles.forgeCard}>
            <div className={styles.forgeCardHead}>
              <h3 className={styles.forgeCardTitle}>1. 上传模组包或粘贴直链</h3>
              {modDraft ? (
                <button type="button" className="v2-btn ghost" style={{ height: 28, fontSize: 12 }} onClick={clearModDraft}>
                  清空当前草稿
                </button>
              ) : null}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <button
                type="button"
                className="v2-btn primary"
                disabled={modSubmitBusy || readOnlyScope}
                onClick={() => {
                  clearLastActionError();
                  setModSubmitBusy(true);
                  post({ type: 'forgeModSubmitPickAndUpload' });
                }}
              >
                <Upload size={14} aria-hidden="true" />
                {modSubmitBusy ? '正在上传并校验…' : '选择本地 .zip / .dll 上传'}
              </button>

              <div style={{ flex: '1 1 280px', display: 'flex', gap: 8 }}>
                <input
                  type="url"
                  className="v2-input"
                  value={modUrl}
                  onChange={(e) => setModUrl(e.target.value)}
                  placeholder="或粘贴 GitHub Release / 直链 .zip URL…"
                  aria-label="模组外链 URL"
                />
                <button
                  type="button"
                  className="v2-btn line"
                  disabled={modSubmitBusy || !modUrl.trim() || readOnlyScope}
                  onClick={() => {
                    clearLastActionError();
                    setModSubmitBusy(true);
                    post({ type: 'forgeModSubmitInspectUrl', url: modUrl.trim() });
                  }}
                >
                  <Link2 size={14} aria-hidden="true" />
                  抓取校验
                </button>
              </div>
            </div>
          </div>

          {modDraft ? (
            <div className={styles.forgeCard} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className={styles.forgeCardHead} style={{ marginBottom: 0 }}>
                <h3 className={styles.forgeCardTitle}>
                  2. 完善模组投稿信息
                  <span className={styles.forgeScopePill}>{modDraft.modId} v{modDraft.version}</span>
                  <span className={`${styles.forgeStatusBadge} ${styles.isChanges}`}>{modDraft.status}</span>
                </h3>
                <div style={{ fontSize: 12, color: 'var(--gp-text-muted)' }}>
                  大小：{formatBytes(modDraft.packageSize)} · 草稿 ID：{modDraft.id}
                </div>
              </div>

              {modDraft.reviewNote ? (
                <div className={`${styles.forgeAlert} ${styles.isWarn}`}>
                  <AlertTriangle size={16} style={{ flex: 'none', marginTop: 2 }} aria-hidden="true" />
                  <div>
                    <strong>审核员退回意见：</strong>
                    <div>{modDraft.reviewNote}</div>
                  </div>
                </div>
              ) : null}

              {Array.isArray(modDraft.warnings) && modDraft.warnings.length > 0 ? (
                <div className={`${styles.forgeAlert} ${styles.isWarn}`}>
                  <AlertTriangle size={16} style={{ flex: 'none', marginTop: 2 }} aria-hidden="true" />
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {modDraft.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {/* Cover & Replace Package */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
                {modDraft.coverUrl ? (
                  <img
                    src={resolveForgeAssetUrl(baseUrl, modDraft.coverUrl)}
                    alt="投稿封面预览"
                    style={{ width: 128, height: 72, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--v2-border)' }}
                  />
                ) : null}
                <button
                  type="button"
                  className="v2-btn line"
                  disabled={modSubmitBusy || readOnlyScope}
                  onClick={() => {
                    setModSubmitBusy(true);
                    post({ type: 'forgeModSubmitPickCover', id: modDraft.id });
                  }}
                >
                  <ImagePlus size={14} aria-hidden="true" />
                  {modDraft.coverUrl ? '更换封面' : '上传封面'}
                </button>
                {modDraft.coverUrl ? (
                  <button
                    type="button"
                    className="v2-btn ghost"
                    disabled={modSubmitBusy || readOnlyScope}
                    onClick={() => {
                      setModSubmitBusy(true);
                      post({ type: 'forgeModSubmitDeleteCover', id: modDraft.id });
                    }}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    移除封面
                  </button>
                ) : null}
                <button
                  type="button"
                  className="v2-btn line"
                  disabled={modSubmitBusy || readOnlyScope}
                  onClick={() => {
                    setModSubmitBusy(true);
                    post({ type: 'forgeModSubmitReplacePackage', id: modDraft.id });
                  }}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  重新上传替换包
                </button>
                <div style={{ display: 'flex', gap: 6, flex: '1 1 220px' }}>
                  <input
                    type="url"
                    className="v2-input"
                    value={modReplaceUrl}
                    onChange={(e) => setModReplaceUrl(e.target.value)}
                    placeholder="或用新直链替换包…"
                  />
                  <button
                    type="button"
                    className="v2-btn line"
                    disabled={modSubmitBusy || !modReplaceUrl.trim() || readOnlyScope}
                    onClick={() => {
                      setModSubmitBusy(true);
                      post({ type: 'forgeModSubmitReplacePackage', id: modDraft.id, url: modReplaceUrl.trim() });
                    }}
                  >
                    替换
                  </button>
                </div>
              </div>

              <div className={styles.forgeFormGrid}>
                {modDraft.isDll ? (
                  <>
                    <div className={styles.forgeField}>
                      <label htmlFor="forge-mod-id">模组 ID（单 DLL 投稿）*</label>
                      <input
                        id="forge-mod-id"
                        className="v2-input"
                        required
                        value={modIdInput}
                        onChange={(e) => setModIdInput(e.target.value)}
                      />
                    </div>
                    <div className={styles.forgeField}>
                      <label htmlFor="forge-mod-ver">版本号（单 DLL 投稿）*</label>
                      <input
                        id="forge-mod-ver"
                        className="v2-input"
                        required
                        value={modVersionInput}
                        onChange={(e) => setModVersionInput(e.target.value)}
                      />
                    </div>
                  </>
                ) : null}
                <div className={styles.forgeField}>
                  <label htmlFor="forge-mod-name">显示名称 *</label>
                  <input id="forge-mod-name" className="v2-input" required value={modName} onChange={(e) => setModName(e.target.value)} />
                </div>
                <div className={styles.forgeField}>
                  <label htmlFor="forge-mod-author">作者署名</label>
                  <input id="forge-mod-author" className="v2-input" value={modAuthor} onChange={(e) => setModAuthor(e.target.value)} />
                </div>
                <div className={styles.forgeField}>
                  <label htmlFor="forge-mod-license">开源许可证 (SPDX) *</label>
                  <input id="forge-mod-license" className="v2-input" required value={modLicense} onChange={(e) => setModLicense(e.target.value)} placeholder="如 MIT / AGPL-3.0 / Apache-2.0" />
                </div>
                <div className={styles.forgeField}>
                  <label htmlFor="forge-mod-contact">联系方式 *</label>
                  <input id="forge-mod-contact" className="v2-input" required value={modContact} onChange={(e) => setModContact(e.target.value)} placeholder="邮箱 / GitHub / QQ" />
                </div>
                <div className={styles.forgeField}>
                  <label htmlFor="forge-mod-tags">标签（逗号分隔）</label>
                  <input id="forge-mod-tags" className="v2-input" value={modTags} onChange={(e) => setModTags(e.target.value)} placeholder="UI, 辅助, PVE" />
                </div>
                <div className={styles.forgeField}>
                  <label htmlFor="forge-mod-repo">开源仓库地址</label>
                  <input id="forge-mod-repo" type="url" className="v2-input" value={modRepo} onChange={(e) => setModRepo(e.target.value)} placeholder="https://github.com/..." />
                </div>
              </div>

              <div className={styles.forgeField}>
                <label htmlFor="forge-mod-summary">一句话简介</label>
                <input id="forge-mod-summary" className="v2-input" value={modSummary} onChange={(e) => setModSummary(e.target.value)} />
              </div>

              <div className={styles.forgeField}>
                <label htmlFor="forge-mod-desc">详细描述</label>
                <textarea id="forge-mod-desc" className={`v2-textarea ${styles.forgeTextareaMd}`} rows={4} value={modDesc} onChange={(e) => setModDesc(e.target.value)} />
              </div>

              <div className={styles.forgeField}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label htmlFor="forge-mod-readme">README (Markdown)</label>
                  <button
                    type="button"
                    className="v2-btn ghost"
                    style={{ height: 24, fontSize: 11.5 }}
                    onClick={() => setModReadmePreview((v) => !v)}
                  >
                    <Eye size={12} aria-hidden="true" />
                    {modReadmePreview ? '编辑源码' : '预览渲染'}
                  </button>
                </div>
                {modReadmePreview ? (
                  <div className={`${styles.forgeCard} ${styles.forgeMarkdown}`} style={{ minHeight: 120 }}>
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{modReadme || '*暂无内容*'}</ReactMarkdown>
                  </div>
                ) : (
                  <textarea id="forge-mod-readme" className={`v2-textarea ${styles.forgeTextareaLg}`} rows={8} value={modReadme} onChange={(e) => setModReadme(e.target.value)} />
                )}
              </div>

              <div className={styles.forgeFormGrid}>
                <div className={styles.forgeField}>
                  <label htmlFor="forge-mod-changelog">本次版本更新日志 (Changelog)</label>
                  <textarea id="forge-mod-changelog" className={`v2-textarea ${styles.forgeTextareaMd}`} rows={4} value={modChangelog} onChange={(e) => setModChangelog(e.target.value)} />
                </div>
                <div className={styles.forgeField}>
                  <label htmlFor="forge-mod-note">给审核员的备注</label>
                  <textarea id="forge-mod-note" className={`v2-textarea ${styles.forgeTextareaMd}`} rows={4} value={modNote} onChange={(e) => setModNote(e.target.value)} />
                </div>
              </div>

              <div className={styles.forgeField}>
                <label htmlFor="forge-mod-lictext">许可证全文（可选）</label>
                <textarea id="forge-mod-lictext" className={`v2-textarea ${styles.forgeTextareaLg}`} rows={5} value={modLicenseText} onChange={(e) => setModLicenseText(e.target.value)} />
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, fontSize: 12.5 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <input type="checkbox" checked={modHost} onChange={(e) => setModHost(e.target.checked)} />
                  由 Forge 服务器托管包体（推荐，支持高速下载）
                </label>
                {modDraft.isUpdate ? (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <input type="checkbox" checked={modUpdateMeta} onChange={(e) => setModUpdateMeta(e.target.checked)} />
                    同步更新已有模组的名称/简介/README 等元数据
                  </label>
                ) : null}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 6 }}>
                <button
                  type="button"
                  className="v2-btn line"
                  disabled={modSubmitBusy || readOnlyScope}
                  onClick={() => {
                    setModSubmitBusy(true);
                    post({ type: 'forgeModSubmitUpdate', id: modDraft.id, payload: buildModPayload() });
                  }}
                >
                  保存草稿
                </button>
                <button
                  type="button"
                  className="v2-btn primary"
                  disabled={modSubmitBusy || readOnlyScope || modDraft.versionValid === false}
                  onClick={() => {
                    setModSubmitBusy(true);
                    post({ type: 'forgeModSubmitConfirm', payload: buildModPayload() });
                  }}
                >
                  <Send size={14} aria-hidden="true" />
                  正式提交审核
                </button>
              </div>
            </div>
          ) : null}
        </>
      ) : (
        /* ===================== 资源包投稿 ===================== */
        <>
          {stagedCpPackage ? (
            <div className={`${styles.forgeAlert} ${styles.isSuccess}`}>
              <CheckCircle2 size={18} style={{ flex: 'none', marginTop: 2 }} aria-hidden="true" />
              <div style={{ flex: 1 }}>
                <strong>已从 Content Patcher 工作台打包就绪：{stagedCpPackage.fileName}</strong>
                <div style={{ fontSize: 12, marginTop: 2 }}>
                  文件大小：{formatBytes(stagedCpPackage.fileSize)}
                  {stagedCpPackage.metadata?.id ? ` · 资源 ID：${stagedCpPackage.metadata.id}` : ''}
                </div>
              </div>
              <button
                type="button"
                className="v2-btn primary"
                disabled={resSubmitBusy || readOnlyScope}
                onClick={() => {
                  clearLastActionError();
                  setResSubmitBusy(true);
                  post({
                    type: 'forgeResSubmitPickAndUpload',
                    resourceType: stagedCpPackage.resourceType || 'content_pack',
                    targetResourceId: resTargetId.trim() || stagedCpPackage.metadata?.id || '',
                    useDelta: resUseDelta,
                    filePath: stagedCpPackage.filePath,
                  });
                }}
              >
                <Upload size={14} aria-hidden="true" />
                立即上传该内容包
              </button>
              <button type="button" className="v2-icon-btn" onClick={clearStagedCpPackage} aria-label="清除暂存包">
                <X size={14} />
              </button>
            </div>
          ) : null}

          <div className={styles.forgeCard} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className={styles.forgeCardHead} style={{ marginBottom: 0 }}>
              <h3 className={styles.forgeCardTitle}>1. 选择资源类型并上传 ZIP 或校验外链</h3>
              {resDraft ? (
                <button type="button" className="v2-btn ghost" style={{ height: 28, fontSize: 12 }} onClick={clearResDraft}>
                  清空当前草稿
                </button>
              ) : null}
            </div>

            <div className={styles.forgeFormGrid}>
              <div className={styles.forgeField}>
                <label htmlFor="forge-res-type">资源类型</label>
                <select
                  id="forge-res-type"
                  className="v2-input"
                  value={resType}
                  onChange={(e) => setResType(e.target.value)}
                >
                  {availableResourceTypes.length > 0 ? (
                    availableResourceTypes.map((rt) => (
                      <option key={rt.type} value={rt.type}>
                        {rt.displayName || rt.type}
                      </option>
                    ))
                  ) : (
                    <>
                      <option value="content_pack">内容整合包 (content_pack)</option>
                      <option value="rml_bundle">RML 资源包 (rml_bundle)</option>
                    </>
                  )}
                </select>
              </div>

              <div className={styles.forgeField}>
                <label htmlFor="forge-res-target">目标资源 ID（发新版本时填写，可启用增量复用）</label>
                <input
                  id="forge-res-target"
                  className="v2-input"
                  value={resTargetId}
                  onChange={(e) => setResTargetId(e.target.value)}
                  placeholder="新作品可留空（自动读包内 resource.json）"
                />
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                <input type="checkbox" checked={resUseDelta} onChange={(e) => setResUseDelta(e.target.checked)} />
                启用文件级增量上传（自动跳过服务端已存在的未改动素材，大包发版极速上传）
              </label>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <button
                type="button"
                className="v2-btn primary"
                disabled={resSubmitBusy || readOnlyScope}
                onClick={() => {
                  clearLastActionError();
                  setResSubmitBusy(true);
                  post({
                    type: 'forgeResSubmitPickAndUpload',
                    resourceType: resType,
                    targetResourceId: resTargetId.trim(),
                    useDelta: resUseDelta,
                  });
                }}
              >
                <Upload size={14} aria-hidden="true" />
                {resSubmitBusy ? '正在上传 / 校验…' : '选择本地资源包 (.zip) 上传'}
              </button>

              <div style={{ flex: '1 1 280px', display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  type="url"
                  className="v2-input"
                  value={resExternalUrl}
                  onChange={(e) => setResExternalUrl(e.target.value)}
                  placeholder="或粘贴外链 .zip URL…"
                  aria-label="资源包外链 URL"
                />
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, whiteSpace: 'nowrap' }}>
                  <input type="checkbox" checked={resExternalHost} onChange={(e) => setResExternalHost(e.target.checked)} />
                  镜像托管
                </label>
                <button
                  type="button"
                  className="v2-btn line"
                  disabled={resSubmitBusy || !resExternalUrl.trim() || readOnlyScope}
                  onClick={() => {
                    clearLastActionError();
                    setResSubmitBusy(true);
                    post({
                      type: 'forgeResSubmitInspectUrl',
                      resourceType: resType,
                      url: resExternalUrl.trim(),
                      host: resExternalHost,
                      targetResourceId: resTargetId.trim(),
                    });
                  }}
                >
                  <Link2 size={14} aria-hidden="true" />
                  外链校验
                </button>
              </div>
            </div>

            {resUploadProgress && (resUploadProgress.active || resUploadProgress.phase === 'error') ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5 }}>
                  <span>{resUploadProgress.message || resUploadProgress.phase}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {typeof resUploadProgress.reusedBytes === 'number' && resUploadProgress.reusedBytes > 0 ? (
                      <span className={`${styles.forgeStatusBadge} ${styles.isSuccess}`}>
                        增量复用 {formatBytes(resUploadProgress.reusedBytes)}
                      </span>
                    ) : null}
                    {typeof resUploadProgress.percent === 'number' ? (
                      <strong>{Math.round(resUploadProgress.percent)}%</strong>
                    ) : null}
                    {resUploadProgress.active ? (
                      <button
                        type="button"
                        className="v2-btn ghost"
                        style={{ height: 26, fontSize: 11.5 }}
                        onClick={() => post({ type: 'forgeResSubmitCancelUpload' })}
                      >
                        取消上传
                      </button>
                    ) : null}
                  </div>
                </div>
                <ProgressBar
                  value={typeof resUploadProgress.percent === 'number' ? resUploadProgress.percent : null}
                  tone={resUploadProgress.phase === 'error' ? 'error' : 'accent'}
                  size="md"
                  label="资源包上传进度"
                />
              </div>
            ) : null}
          </div>

          {resDraft ? (
            <div className={styles.forgeCard} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className={styles.forgeCardHead} style={{ marginBottom: 0 }}>
                <h3 className={styles.forgeCardTitle}>
                  2. 完善资源包投稿信息与画廊预览
                  <span className={styles.forgeScopePill}>{resDraft.resourceId} v{resDraft.version}</span>
                  <span className={`${styles.forgeStatusBadge} ${styles.isChanges}`}>{resDraft.status}</span>
                </h3>
                <div style={{ fontSize: 12, color: 'var(--gp-text-muted)' }}>
                  包体：{formatBytes(resDraft.packageSize)} · {resDraft.fileCount ?? 0} 个文件
                </div>
              </div>

              {resDraft.reviewNote ? (
                <div className={`${styles.forgeAlert} ${styles.isWarn}`}>
                  <AlertTriangle size={16} style={{ flex: 'none', marginTop: 2 }} aria-hidden="true" />
                  <div>
                    <strong>审核员退回意见：</strong>
                    <div>{resDraft.reviewNote}</div>
                  </div>
                </div>
              ) : null}

              {/* Preview gallery (up to 8 images) */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <strong style={{ fontSize: 13 }}>
                    画廊预览图（{(resDraft.previews ?? []).length} / 8，首张默认作为封面）
                  </strong>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input
                      type="text"
                      className="v2-input"
                      style={{ width: 180, height: 30, fontSize: 12 }}
                      value={resPreviewCaption}
                      onChange={(e) => setResPreviewCaption(e.target.value)}
                      placeholder="可选：图片说明文字"
                    />
                    <button
                      type="button"
                      className="v2-btn line"
                      style={{ height: 30, fontSize: 12 }}
                      disabled={resSubmitBusy || readOnlyScope || (resDraft.previews?.length ?? 0) >= 8}
                      onClick={() => {
                        setResSubmitBusy(true);
                        post({
                          type: 'forgeResSubmitPickPreview',
                          id: resDraft.id,
                          caption: resPreviewCaption.trim(),
                        });
                        setResPreviewCaption('');
                      }}
                    >
                      <ImagePlus size={13} aria-hidden="true" />
                      添加预览图
                    </button>
                  </div>
                </div>

                {(resDraft.previews ?? []).length > 0 ? (
                  <div className={styles.forgePreviewGrid}>
                    {(resDraft.previews ?? []).map((pv) => (
                      <div key={pv.sha256} className={styles.forgePreviewTile}>
                        <img src={resolveForgeAssetUrl(baseUrl, pv.url)} alt={pv.caption || '预览图'} />
                        <div className={styles.forgePreviewTileFoot}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {pv.caption || pv.sha256.slice(0, 8)}
                          </span>
                          <button
                            type="button"
                            className="v2-icon-btn"
                            title="删除预览图"
                            onClick={() => {
                              setResSubmitBusy(true);
                              post({ type: 'forgeResSubmitDeletePreview', id: resDraft.id, sha: pv.sha256 });
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className={styles.forgeFormGrid}>
                <div className={styles.forgeField}>
                  <label htmlFor="forge-res-name">显示名称 *</label>
                  <input id="forge-res-name" className="v2-input" required value={resName} onChange={(e) => setResName(e.target.value)} />
                </div>
                <div className={styles.forgeField}>
                  <label htmlFor="forge-res-author">作者署名</label>
                  <input id="forge-res-author" className="v2-input" value={resAuthor} onChange={(e) => setResAuthor(e.target.value)} />
                </div>
                <div className={styles.forgeField}>
                  <label htmlFor="forge-res-rating">内容分级</label>
                  <select id="forge-res-rating" className="v2-input" value={resRating} onChange={(e) => setResRating(e.target.value)}>
                    <option value="general">全年龄 (general)</option>
                    <option value="teen">青少年 / 轻度暴露 (teen)</option>
                    <option value="mature">成人内容 (mature)</option>
                  </select>
                </div>
                <div className={styles.forgeField}>
                  <label htmlFor="forge-res-gamever">适配游戏版本</label>
                  <input id="forge-res-gamever" className="v2-input" value={resGameVer} onChange={(e) => setResGameVer(e.target.value)} />
                </div>
                <div className={styles.forgeField}>
                  <label htmlFor="forge-res-license">许可证标识 *</label>
                  <input id="forge-res-license" className="v2-input" required value={resLicense} onChange={(e) => setResLicense(e.target.value)} placeholder="CC-BY-NC-4.0 / MIT" />
                </div>
                <div className={styles.forgeField}>
                  <label htmlFor="forge-res-contact">联系方式 *</label>
                  <input id="forge-res-contact" className="v2-input" required value={resContact} onChange={(e) => setResContact(e.target.value)} />
                </div>
                <div className={styles.forgeField}>
                  <label htmlFor="forge-res-tags">标签（逗号分隔）</label>
                  <input id="forge-res-tags" className="v2-input" value={resTags} onChange={(e) => setResTags(e.target.value)} />
                </div>
                <div className={styles.forgeField}>
                  <label htmlFor="forge-res-repo">项目主页 / 仓库地址</label>
                  <input id="forge-res-repo" type="url" className="v2-input" value={resRepo} onChange={(e) => setResRepo(e.target.value)} />
                </div>
              </div>

              <div className={styles.forgeField}>
                <label htmlFor="forge-res-summary">一句话简介</label>
                <input id="forge-res-summary" className="v2-input" value={resSummary} onChange={(e) => setResSummary(e.target.value)} />
              </div>

              <div className={styles.forgeField}>
                <label htmlFor="forge-res-desc">详细说明</label>
                <textarea id="forge-res-desc" className={`v2-textarea ${styles.forgeTextareaMd}`} rows={4} value={resDesc} onChange={(e) => setResDesc(e.target.value)} />
              </div>

              <div className={styles.forgeField}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label htmlFor="forge-res-readme">README (Markdown)</label>
                  <button
                    type="button"
                    className="v2-btn ghost"
                    style={{ height: 24, fontSize: 11.5 }}
                    onClick={() => setResReadmePreview((v) => !v)}
                  >
                    <Eye size={12} aria-hidden="true" />
                    {resReadmePreview ? '编辑源码' : '预览渲染'}
                  </button>
                </div>
                {resReadmePreview ? (
                  <div className={`${styles.forgeCard} ${styles.forgeMarkdown}`} style={{ minHeight: 120 }}>
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{resReadme || '*暂无内容*'}</ReactMarkdown>
                  </div>
                ) : (
                  <textarea id="forge-res-readme" className={`v2-textarea ${styles.forgeTextareaLg}`} rows={8} value={resReadme} onChange={(e) => setResReadme(e.target.value)} />
                )}
              </div>

              <div className={styles.forgeFormGrid}>
                <div className={styles.forgeField}>
                  <label htmlFor="forge-res-changelog">本次版本更新日志</label>
                  <textarea id="forge-res-changelog" className={`v2-textarea ${styles.forgeTextareaMd}`} rows={4} value={resChangelog} onChange={(e) => setResChangelog(e.target.value)} />
                </div>
                <div className={styles.forgeField}>
                  <label htmlFor="forge-res-note">给审核员的备注</label>
                  <textarea id="forge-res-note" className={`v2-textarea ${styles.forgeTextareaMd}`} rows={4} value={resNote} onChange={(e) => setResNote(e.target.value)} />
                </div>
              </div>

              <div className={styles.forgeField}>
                <label htmlFor="forge-res-lictext">许可证全文（可选）</label>
                <textarea id="forge-res-lictext" className={`v2-textarea ${styles.forgeTextareaLg}`} rows={5} value={resLicenseText} onChange={(e) => setResLicenseText(e.target.value)} />
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, fontSize: 12.5 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <input type="checkbox" checked={resHost} onChange={(e) => setResHost(e.target.checked)} />
                  由 Forge 服务器托管资源包
                </label>
                {resDraft.isUpdate ? (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <input type="checkbox" checked={resUpdateMeta} onChange={(e) => setResUpdateMeta(e.target.checked)} />
                    同步更新已有资源包的展示元数据
                  </label>
                ) : null}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 6 }}>
                <button
                  type="button"
                  className="v2-btn line"
                  disabled={resSubmitBusy || readOnlyScope}
                  onClick={() => {
                    setResSubmitBusy(true);
                    post({ type: 'forgeResSubmitUpdate', id: resDraft.id, payload: buildResPayload() });
                  }}
                >
                  保存草稿
                </button>
                <button
                  type="button"
                  className="v2-btn primary"
                  disabled={resSubmitBusy || readOnlyScope || resDraft.versionValid === false}
                  onClick={() => {
                    setResSubmitBusy(true);
                    post({ type: 'forgeResSubmitConfirm', id: resDraft.id, payload: buildResPayload() });
                  }}
                >
                  <Send size={14} aria-hidden="true" />
                  正式提交审核
                </button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
