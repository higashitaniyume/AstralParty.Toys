import { useEffect, useMemo, useState } from 'react';
import { Send } from 'lucide-react';
import { post } from '@/bridge/host';
import { Dialog } from '@/ui/Dialog';
import { CloseIcon, InfoIcon, ShieldIcon } from '@/ui/icons';
import {
  useSkinsStore,
  type LicensePresetInfo,
  type ResourcePackageMetadata,
} from './skinsStore';

const ALL_PLATFORMS = [
  { id: 'windows', label: 'Windows' },
  { id: 'android', label: 'Android' },
  { id: 'ios', label: 'iOS' },
] as const;

function sanitizePreviewId(raw: string): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_.-]/g, '_');
  if (cleaned.length >= 2 && /^[A-Za-z_]/.test(cleaned)) {
    return cleaned.slice(0, 64);
  }
  return cleaned.length > 0 ? `res_${cleaned}`.slice(0, 64) : 'res_custom_pack';
}

export function ResourcePackageMetaModal() {
  const modal = useSkinsStore((s) => s.exportMetaModal);
  const closeExportMetaModal = useSkinsStore((s) => s.closeExportMetaModal);
  const submitExportMetaModal = useSkinsStore((s) => s.submitExportMetaModal);

  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [version, setVersion] = useState('1.0.0');
  const [author, setAuthor] = useState('');
  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');
  const [contentRating, setContentRating] = useState('general');
  const [tagsInput, setTagsInput] = useState('');
  const [platforms, setPlatforms] = useState<string[]>(['windows']);
  const [repositoryUrl, setRepositoryUrl] = useState('');
  const [gameVersion, setGameVersion] = useState('3.3.0');
  const [license, setLicense] = useState('');
  const [licenseText, setLicenseText] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    const m = modal?.metadata;
    if (!modal?.open || !m) return;
    setId(m.id || '');
    setName(m.name || '');
    setVersion(m.version || '1.0.0');
    setAuthor(m.author || '');
    setSummary(m.summary || '');
    setDescription(m.description || '');
    setContentRating(m.contentRating || 'general');
    setTagsInput(Array.isArray(m.tags) ? m.tags.join(', ') : '');
    setPlatforms(Array.isArray(m.platforms) && m.platforms.length > 0 ? m.platforms : ['windows']);
    setRepositoryUrl(m.repositoryUrl || '');
    setGameVersion(m.gameVersion || '3.3.0');
    setLicense(m.license || '');
    setLicenseText(m.licenseText || '');
    setFormError('');
  }, [modal?.open, modal?.metadata]);

  const presets: LicensePresetInfo[] = modal?.licensePresets || [];
  const activePreset = useMemo(
    () => presets.find((p) => p.id.toLowerCase() === license.trim().toLowerCase()) || null,
    [presets, license],
  );

  if (!modal?.open) return null;

  const isEditOnly = modal.mode === 'edit_bundle' || modal.mode === 'edit_content_pack';
  const validId = /^[A-Za-z_][A-Za-z0-9_.-]{1,63}$/.test(id.trim());
  const previewSanitizedId = validId ? id.trim() : sanitizePreviewId(id);

  const togglePlatform = (plat: string) => {
    setPlatforms((prev) =>
      prev.includes(plat) ? prev.filter((p) => p !== plat) : [...prev, plat],
    );
  };

  const applyPreset = (presetId: string) => {
    setLicense(presetId);
    const found = presets.find((p) => p.id === presetId);
    if (found && (!licenseText.trim() || presets.some((p) => p.template.trim() === licenseText.trim()))) {
      setLicenseText(found.template);
    }
  };

  const forceFillPresetTemplate = () => {
    if (activePreset) {
      setLicenseText(activePreset.template);
    }
  };

  const buildPayload = (): ResourcePackageMetadata | null => {
    if (!name.trim()) {
      setFormError('请填写资源名称。');
      return null;
    }
    const base = modal.metadata;
    return {
      id: id.trim() || previewSanitizedId,
      type: base?.type || modal.kind,
      version: version.trim() || '1.0.0',
      name: name.trim(),
      summary: summary.trim() || description.trim(),
      description: description.trim() || summary.trim(),
      author: author.trim(),
      tags: tagsInput
        .split(/[,，\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 12),
      contentRating: contentRating || 'general',
      license: license.trim(),
      licenseText: licenseText.trim(),
      repositoryUrl: repositoryUrl.trim(),
      gameVersion: gameVersion.trim() || '3.3.0',
      platforms: platforms.length > 0 ? platforms : ['windows'],
      credits: base?.credits || [],
      previews: base?.previews || [],
      availableImages: base?.availableImages || [],
    };
  };

  const handleSubmit = () => {
    const payload = buildPayload();
    if (!payload) return;
    submitExportMetaModal(payload);
  };

  const handleExportAndSubmitToForge = () => {
    const payload = buildPayload();
    if (!payload) return;
    post({
      type: 'forgeCpExportAndSubmit',
      packId: modal.id,
      metadata: payload as unknown as Record<string, unknown>,
    });
  };

  return (
    <Dialog
      open={modal.open}
      onClose={closeExportMetaModal}
      size="wide"
      label={modal.title || '编辑资源包信息'}
    >
      <div className="v2-modal-head">
        <b>{modal.title || '编辑资源包信息（resource.json 与许可证）'}</b>
        <button
          type="button"
          className="v2-icon-btn"
          onClick={closeExportMetaModal}
          aria-label="关闭"
        >
          <CloseIcon />
        </button>
      </div>

      <div className="v2-modal-body v2-modal-form-body" style={{ maxHeight: '72vh', overflowY: 'auto' }}>
        {modal.loading ? (
          <div style={{ padding: '20px 0', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="v2-skel v2-skel-block" style={{ width: '60%', height: 20 }} />
            <div className="v2-skel v2-skel-block" style={{ width: '90%', height: 80 }} />
          </div>
        ) : (
          <>
            {modal.error || formError ? (
              <div className="v2-notice" style={{ marginBottom: 12 }}>
                <InfoIcon />
                <span>{formError || modal.error}</span>
              </div>
            ) : null}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
              <div className="v2-field">
                <label htmlFor="meta-pkg-id">
                  资源 ID（市场识别用）
                </label>
                <input
                  id="meta-pkg-id"
                  type="text"
                  className="v2-input"
                  value={id}
                  onChange={(e) => setId(e.target.value)}
                  placeholder="英文/数字/下划线/点/连字符"
                />
                {!validId && id.trim() ? (
                  <small className="v2-muted">导出时将自动规范为：<code>{previewSanitizedId}</code></small>
                ) : null}
              </div>

              <div className="v2-field">
                <label htmlFor="meta-pkg-name">显示名称 *</label>
                <input
                  id="meta-pkg-name"
                  type="text"
                  className="v2-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="玩家在市场与工具箱里看到的名称"
                />
              </div>

              <div className="v2-field">
                <label htmlFor="meta-pkg-version">版本号</label>
                <input
                  id="meta-pkg-version"
                  type="text"
                  className="v2-input"
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  placeholder="1.0.0"
                />
              </div>

              <div className="v2-field">
                <label htmlFor="meta-pkg-author">作者</label>
                <input
                  id="meta-pkg-author"
                  type="text"
                  className="v2-input"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  placeholder="署名作者 / 原画 / 搬运者"
                />
              </div>
            </div>

            <div className="v2-field" style={{ marginTop: 10 }}>
              <label htmlFor="meta-pkg-summary">一句话简介（Summary）</label>
              <input
                id="meta-pkg-summary"
                type="text"
                className="v2-input"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="简短介绍这个包替换了什么内容"
              />
            </div>

            <div className="v2-field" style={{ marginTop: 10 }}>
              <label htmlFor="meta-pkg-desc">详细说明（Description）</label>
              <textarea
                id="meta-pkg-desc"
                className="v2-input"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="可填写制作说明、替换范围、注意事项、署名来源等"
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginTop: 10 }}>
              <div className="v2-field">
                <label htmlFor="meta-pkg-tags">标签（逗号分隔）</label>
                <input
                  id="meta-pkg-tags"
                  type="text"
                  className="v2-input"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="例如：立绘, 二创, 高清"
                />
              </div>

              <div className="v2-field">
                <label htmlFor="meta-pkg-rating">内容分级</label>
                <select
                  id="meta-pkg-rating"
                  className="v2-input"
                  value={contentRating}
                  onChange={(e) => setContentRating(e.target.value)}
                >
                  <option value="general">全年龄（general）</option>
                  <option value="r15">轻微暴露 / R-15</option>
                  <option value="r18">成人内容 / R-18</option>
                </select>
              </div>

              <div className="v2-field">
                <label htmlFor="meta-pkg-gamever">适配游戏版本</label>
                <input
                  id="meta-pkg-gamever"
                  type="text"
                  className="v2-input"
                  value={gameVersion}
                  onChange={(e) => setGameVersion(e.target.value)}
                  placeholder="3.3.0"
                />
              </div>

              <div className="v2-field">
                <label htmlFor="meta-pkg-repo">项目主页 / 仓库链接</label>
                <input
                  id="meta-pkg-repo"
                  type="text"
                  className="v2-input"
                  value={repositoryUrl}
                  onChange={(e) => setRepositoryUrl(e.target.value)}
                  placeholder="https://..."
                />
              </div>
            </div>

            <div className="v2-field" style={{ marginTop: 10 }}>
              <label>支持平台</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, paddingTop: 4 }}>
                {ALL_PLATFORMS.map((p) => (
                  <label key={p.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={platforms.includes(p.id)}
                      onChange={() => togglePlatform(p.id)}
                    />
                    {p.label}
                  </label>
                ))}
              </div>
            </div>

            {/* License Section */}
            <div
              style={{
                marginTop: 14,
                padding: '14px 16px',
                borderRadius: 10,
                border: '1px solid var(--border, rgba(148, 163, 184, 0.25))',
                background: 'var(--bg-subtle, rgba(148, 163, 184, 0.05))',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ShieldIcon size={16} />
                  <strong style={{ fontSize: 14 }}>许可证与条款（会写入 resource.json 与 LICENSE.txt）</strong>
                </div>
                {activePreset ? (
                  <button
                    type="button"
                    className="v2-btn line"
                    style={{ height: 28, fontSize: 12 }}
                    onClick={forceFillPresetTemplate}
                  >
                    填入预设模板全文
                  </button>
                ) : null}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginTop: 10 }}>
                <div className="v2-field">
                  <label htmlFor="meta-pkg-license-preset">选择常用协议模板</label>
                  <select
                    id="meta-pkg-license-preset"
                    className="v2-input"
                    value={activePreset?.id || ''}
                    onChange={(e) => {
                      if (e.target.value) applyPreset(e.target.value);
                    }}
                  >
                    <option value="">自定义 / 从常用模板套用…</option>
                    {presets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="v2-field">
                  <label htmlFor="meta-pkg-license-id">许可证标识（SPDX 或名称）</label>
                  <input
                    id="meta-pkg-license-id"
                    type="text"
                    className="v2-input"
                    value={license}
                    onChange={(e) => setLicense(e.target.value)}
                    placeholder="例如：CC-BY-NC-4.0 / MIT / All-Rights-Reserved"
                  />
                </div>
              </div>

              {activePreset ? (
                <div style={{ marginTop: 8, fontSize: 12 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 4 }}>
                    {activePreset.badges.map((b) => (
                      <span key={b.label} className={`v2-badge ${b.tone === 'deny' ? 'warn' : ''}`}>
                        {b.label}
                      </span>
                    ))}
                  </div>
                  <div className="v2-muted">{activePreset.summary}</div>
                </div>
              ) : null}

              <div className="v2-field" style={{ marginTop: 10 }}>
                <label htmlFor="meta-pkg-license-text">许可证全文（LICENSE.txt）</label>
                <textarea
                  id="meta-pkg-license-text"
                  className="v2-input"
                  rows={7}
                  value={licenseText}
                  onChange={(e) => setLicenseText(e.target.value)}
                  placeholder="粘贴或编辑完整许可证条款、署名要求、转载/二创授权范围；留空则不写入 LICENSE.txt。"
                  style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12 }}
                />
              </div>
            </div>
          </>
        )}
      </div>

      <div className="v2-modal-foot">
        <span className="v2-muted" style={{ fontSize: 12 }}>
          导出 ZIP 将自动包含兼容创意工坊上传校验的 <code>resource.json</code>
        </span>
        <span className="v2-top-spacer" />
        <button type="button" className="v2-btn ghost" onClick={closeExportMetaModal}>
          取消
        </button>
        {!isEditOnly && modal.kind === 'content_pack' ? (
          <button
            type="button"
            className="v2-btn line"
            disabled={modal.loading || modal.saving}
            onClick={handleExportAndSubmitToForge}
          >
            <Send size={13} aria-hidden="true" />
            打包并投稿到市场
          </button>
        ) : null}
        <button
          type="button"
          className="v2-btn primary"
          disabled={modal.loading || modal.saving}
          onClick={handleSubmit}
        >
          {modal.saving
            ? '正在保存…'
            : isEditOnly
              ? '保存包信息'
              : '确认并导出 ZIP'}
        </button>
      </div>
    </Dialog>
  );
}
