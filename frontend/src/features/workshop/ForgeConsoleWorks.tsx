import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Edit3,
  EyeOff,
  ImagePlus,
  Package,
  RefreshCw,
  Save,
  Sparkles,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useForgeStore } from './forgeStore';
import type { ForgeLocalizedFields } from './forgeTypes';
import { formatBytes, formatDate } from './workshopHelpers';
import { useWorkshopStore } from './workshopStore';
import styles from './Forge.module.css';

const LOCALE_KEYS = [
  { key: 'zh-Hans', label: '简体中文' },
  { key: 'zh-Hant', label: '繁體中文' },
  { key: 'en', label: 'English' },
  { key: 'ja', label: '日本語' },
] as const;

function resolveUrl(baseUrl: string, path?: string | null): string {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  const base = (baseUrl || 'https://forge.hiynet.com').replace(/\/+$/, '');
  return `${base}${path.startsWith('/') ? '' : '/'}${path}`;
}

export function ForgeConsoleWorks() {
  const { formatNumber } = useI18n();
  const baseUrl = useWorkshopStore((s) => s.baseUrl);

  const tokenInfo = useForgeStore((s) => s.tokenInfo);
  const authorMods = useForgeStore((s) => s.authorMods);
  const authorResources = useForgeStore((s) => s.authorResources);
  const editingMod = useForgeStore((s) => s.editingMod);
  const editingResource = useForgeStore((s) => s.editingResource);
  const editingWorkLoading = useForgeStore((s) => s.editingWorkLoading);
  const setEditingWorkLoading = useForgeStore((s) => s.setEditingWorkLoading);
  const clearEditingWork = useForgeStore((s) => s.clearEditingWork);
  const workStats = useForgeStore((s) => s.workStats);
  const cachedModCovers = useForgeStore((s) => s.cachedModCovers);
  const cachedResourceCovers = useForgeStore((s) => s.cachedResourceCovers);
  const cachedResourcePreviews = useForgeStore((s) => s.cachedResourcePreviews);
  const setSection = useForgeStore((s) => s.setSection);
  const setSubmitPrefillTarget = useForgeStore((s) => s.setSubmitPrefillTarget);

  const readOnlyScope = tokenInfo?.scope === 'read';
  const [workFilter, setWorkFilter] = useState<'all' | 'mods' | 'resources'>('all');

  // Shared editor state
  const [name, setName] = useState('');
  const [author, setAuthor] = useState('');
  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [repo, setRepo] = useState('');
  const [license, setLicense] = useState('');
  const [licenseText, setLicenseText] = useState('');
  const [readme, setReadme] = useState('');
  const [published, setPublished] = useState(true);
  const [contentRating, setContentRating] = useState('general');
  const [activeLocale, setActiveLocale] = useState<string>('zh-Hans');
  const [locales, setLocales] = useState<Record<string, ForgeLocalizedFields>>({});
  const [editingVersion, setEditingVersion] = useState<string | null>(null);
  const [versionChangelog, setVersionChangelog] = useState('');
  const [previewCaption, setPreviewCaption] = useState('');
  const [statsDays, setStatsDays] = useState(30);

  const activeWork = editingMod ?? editingResource;
  const activeKind: 'mod' | 'resource' | null = editingMod
    ? 'mod'
    : editingResource
      ? 'resource'
      : null;

  useEffect(() => {
    if (editingMod) {
      setName(editingMod.name || '');
      setAuthor(editingMod.author || '');
      setSummary(editingMod.summary || '');
      setDescription(editingMod.description || '');
      setTags((editingMod.tags ?? []).join(', '));
      setRepo(editingMod.repositoryUrl || '');
      setLicense(editingMod.license || '');
      setLicenseText(editingMod.licenseText || '');
      setReadme(editingMod.readme || '');
      setPublished(Boolean(editingMod.published));
      setLocales(editingMod.locales ? { ...editingMod.locales } : {});
      setEditingVersion(null);
    } else if (editingResource) {
      setName(editingResource.name || '');
      setAuthor(editingResource.author || '');
      setSummary(editingResource.summary || '');
      setDescription(editingResource.description || '');
      setTags((editingResource.tags ?? []).join(', '));
      setRepo(editingResource.repositoryUrl || '');
      setLicense(editingResource.license || '');
      setLicenseText(editingResource.licenseText || '');
      setReadme(editingResource.readme || '');
      setPublished(Boolean(editingResource.published));
      setContentRating(editingResource.contentRating || 'general');
      setLocales(editingResource.locales ? { ...editingResource.locales } : {});
      setEditingVersion(null);
    }
  }, [editingMod, editingResource]);

  const openEditor = (kind: 'mod' | 'resource', id: string) => {
    setEditingWorkLoading(true);
    if (kind === 'mod') {
      post({ type: 'forgeConsoleModDetail', id });
      post({ type: 'forgeConsoleModStats', id, days: statsDays });
    } else {
      post({ type: 'forgeConsoleResDetail', id });
      post({ type: 'forgeConsoleResStats', id, days: statsDays });
    }
  };

  const changeWorkStatsDays = (days: number) => {
    setStatsDays(days);
    if (!activeWork || !activeKind) return;
    post({
      type: activeKind === 'mod' ? 'forgeConsoleModStats' : 'forgeConsoleResStats',
      id: activeWork.id,
      days,
    });
  };

  const updateLocaleField = (field: keyof ForgeLocalizedFields, val: string) => {
    setLocales((prev) => ({
      ...prev,
      [activeLocale]: {
        ...(prev[activeLocale] ?? {}),
        [field]: val,
      },
    }));
  };

  const saveWork = () => {
    if (!activeWork || !activeKind) return;
    setEditingWorkLoading(true);
    const parsedTags = tags
      .split(/[,，]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    if (activeKind === 'mod') {
      post({
        type: 'forgeConsoleModUpdate',
        id: activeWork.id,
        payload: {
          name: name.trim(),
          author: author.trim(),
          summary: summary.trim(),
          description: description.trim(),
          tags: parsedTags,
          repositoryUrl: repo.trim(),
          license: license.trim(),
          licenseText: licenseText.trim(),
          readme,
          locales,
          published,
        },
      });
    } else {
      post({
        type: 'forgeConsoleResUpdate',
        id: activeWork.id,
        payload: {
          name: name.trim(),
          author: author.trim(),
          summary: summary.trim(),
          description: description.trim(),
          tags: parsedTags,
          contentRating,
          repositoryUrl: repo.trim(),
          license: license.trim(),
          licenseText: licenseText.trim(),
          readme,
          locales,
          published,
        },
      });
    }
  };

  if (activeWork && activeKind) {
    const locObj = locales[activeLocale] ?? {};
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className={styles.forgeCard}>
          <div className={styles.forgeCardHead} style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button type="button" className="v2-btn line" style={{ height: 30 }} onClick={clearEditingWork}>
                <ArrowLeft size={14} aria-hidden="true" />
                返回作品列表
              </button>
              <strong style={{ fontSize: 15 }}>{activeWork.name || activeWork.id}</strong>
              <span className={styles.forgeScopePill}>{activeWork.id}</span>
              <span className={`${styles.forgeStatusBadge} ${activeWork.published ? styles.isApproved : styles.isMuted}`}>
                {activeWork.published ? '已公开上架' : '已隐藏'}
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="v2-btn line"
                onClick={() => {
                  setSubmitPrefillTarget({
                    kind: activeKind,
                    id: activeWork.id,
                    resourceType: editingResource?.type,
                  });
                  setSection('submit');
                }}
              >
                <Upload size={14} aria-hidden="true" />
                发布新版本
              </button>
              <button
                type="button"
                className="v2-btn primary"
                disabled={editingWorkLoading || readOnlyScope}
                onClick={saveWork}
              >
                <Save size={14} aria-hidden="true" />
                {editingWorkLoading ? '保存中…' : '保存资料更改'}
              </button>
            </div>
          </div>
        </div>

        {/* Cover / Previews & Sync Docs */}
        <div className={styles.forgeCard} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className={styles.forgeCardHead} style={{ marginBottom: 0 }}>
            <h4 className={styles.forgeCardTitle}>
              {activeKind === 'mod' ? '封面与包内文档同步' : '资源画廊与封面图（最多 8 张）'}
            </h4>
          </div>

          {editingMod ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
              {editingMod.coverUrl || cachedModCovers[editingMod.id] ? (
                <img
                  src={cachedModCovers[editingMod.id] || resolveUrl(baseUrl, editingMod.coverUrl)}
                  alt="模组封面"
                  style={{ width: 140, height: 78, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--v2-border)' }}
                />
              ) : (
                <span style={{ fontSize: 12.5, color: 'var(--gp-text-muted)' }}>当前未设置封面</span>
              )}
              <button
                type="button"
                className="v2-btn line"
                disabled={editingWorkLoading || readOnlyScope}
                onClick={() => {
                  setEditingWorkLoading(true);
                  post({ type: 'forgeConsoleModPickCover', id: editingMod.id });
                }}
              >
                <ImagePlus size={14} aria-hidden="true" />
                {editingMod.coverUrl ? '更换封面' : '上传封面'}
              </button>
              {editingMod.coverUrl ? (
                <button
                  type="button"
                  className="v2-btn ghost"
                  disabled={editingWorkLoading || readOnlyScope}
                  onClick={() => {
                    setEditingWorkLoading(true);
                    post({ type: 'forgeConsoleModDeleteCover', id: editingMod.id });
                  }}
                >
                  <Trash2 size={14} aria-hidden="true" />
                  移除封面
                </button>
              ) : null}
              <button
                type="button"
                className="v2-btn line"
                disabled={editingWorkLoading || readOnlyScope}
                onClick={() => {
                  setEditingWorkLoading(true);
                  post({ type: 'forgeConsoleModSyncDocs', id: editingMod.id, overwrite: true });
                }}
              >
                <BookOpen size={14} aria-hidden="true" />
                从最新版包内重新同步 README / LICENSE
              </button>
            </div>
          ) : editingResource ? (
            <>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  className="v2-input"
                  style={{ width: 220, height: 32 }}
                  value={previewCaption}
                  onChange={(e) => setPreviewCaption(e.target.value)}
                  placeholder="预览图说明（可选）"
                />
                <button
                  type="button"
                  className="v2-btn line"
                  disabled={editingWorkLoading || readOnlyScope || editingResource.previews.length >= 8}
                  onClick={() => {
                    setEditingWorkLoading(true);
                    post({
                      type: 'forgeConsoleResPickPreview',
                      id: editingResource.id,
                      caption: previewCaption.trim(),
                      setAsCover: editingResource.previews.length === 0,
                    });
                    setPreviewCaption('');
                  }}
                >
                  <ImagePlus size={14} aria-hidden="true" />
                  上传预览图 ({editingResource.previews.length}/8)
                </button>
              </div>
              {editingResource.previews.length > 0 ? (
                <div className={styles.forgePreviewGrid}>
                  {editingResource.previews.map((pv) => (
                    <div key={pv.sha256} className={styles.forgePreviewTile}>
                      <img
                        src={cachedResourcePreviews[editingResource.id]?.[pv.sha256] || resolveUrl(baseUrl, pv.url)}
                        alt={pv.caption || '预览图'}
                      />
                      <div className={styles.forgePreviewTileFoot}>
                        <button
                          type="button"
                          className="v2-btn ghost"
                          style={{ height: 24, fontSize: 11, padding: '0 6px' }}
                          disabled={readOnlyScope}
                          onClick={() => {
                            setEditingWorkLoading(true);
                            post({ type: 'forgeConsoleResSetCover', id: editingResource.id, sha: pv.sha256 });
                          }}
                        >
                          <Star size={11} aria-hidden="true" />
                          设为封面
                        </button>
                        <button
                          type="button"
                          className="v2-icon-btn"
                          title="删除"
                          disabled={readOnlyScope}
                          onClick={() => {
                            setEditingWorkLoading(true);
                            post({ type: 'forgeConsoleResDeletePreview', id: editingResource.id, sha: pv.sha256 });
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          ) : null}
        </div>

        {/* Metadata Editor */}
        <div className={styles.forgeCard} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className={styles.forgeCardHead} style={{ marginBottom: 0 }}>
            <h4 className={styles.forgeCardTitle}>基础资料与多语言配置</h4>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
              <input
                type="checkbox"
                checked={published}
                disabled={readOnlyScope}
                onChange={(e) => setPublished(e.target.checked)}
              />
              在市场公开上架显示
            </label>
          </div>

          <div className={styles.forgeFormGrid}>
            <div className={styles.forgeField}>
              <label htmlFor="work-edit-name">名称</label>
              <input id="work-edit-name" className="v2-input" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className={styles.forgeField}>
              <label htmlFor="work-edit-author">作者署名</label>
              <input id="work-edit-author" className="v2-input" value={author} onChange={(e) => setAuthor(e.target.value)} />
            </div>
            <div className={styles.forgeField}>
              <label htmlFor="work-edit-license">许可证</label>
              <input id="work-edit-license" className="v2-input" value={license} onChange={(e) => setLicense(e.target.value)} />
            </div>
            <div className={styles.forgeField}>
              <label htmlFor="work-edit-tags">标签（逗号分隔）</label>
              <input id="work-edit-tags" className="v2-input" value={tags} onChange={(e) => setTags(e.target.value)} />
            </div>
            <div className={styles.forgeField}>
              <label htmlFor="work-edit-repo">仓库 / 主页 URL</label>
              <input id="work-edit-repo" type="url" className="v2-input" value={repo} onChange={(e) => setRepo(e.target.value)} />
            </div>
            {editingResource ? (
              <div className={styles.forgeField}>
                <label htmlFor="work-edit-rating">内容分级</label>
                <select id="work-edit-rating" className="v2-input" value={contentRating} onChange={(e) => setContentRating(e.target.value)}>
                  <option value="general">全年龄 (general)</option>
                  <option value="teen">青少年 (teen)</option>
                  <option value="mature">成人 (mature)</option>
                </select>
              </div>
            ) : null}
          </div>

          <div className={styles.forgeField}>
            <label htmlFor="work-edit-summary">一句话简介</label>
            <input id="work-edit-summary" className="v2-input" value={summary} onChange={(e) => setSummary(e.target.value)} />
          </div>

          <div className={styles.forgeField}>
            <label htmlFor="work-edit-desc">详细描述</label>
            <textarea id="work-edit-desc" className={`v2-textarea ${styles.forgeTextareaMd}`} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>

          <div className={styles.forgeField}>
            <label htmlFor="work-edit-readme">README (Markdown)</label>
            <textarea id="work-edit-readme" className={`v2-textarea ${styles.forgeTextareaLg}`} rows={8} value={readme} onChange={(e) => setReadme(e.target.value)} />
          </div>

          <div className={styles.forgeField}>
            <label htmlFor="work-edit-lictext">许可证全文</label>
            <textarea id="work-edit-lictext" className={`v2-textarea ${styles.forgeTextareaLg}`} rows={5} value={licenseText} onChange={(e) => setLicenseText(e.target.value)} />
          </div>

          {/* 4-Locale Overrides */}
          <div style={{ borderTop: '1px solid var(--v2-border)', paddingTop: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              <strong style={{ fontSize: 13 }}>多语言覆盖文案（可选）</strong>
              <div className={styles.forgePillRow}>
                {LOCALE_KEYS.map((loc) => (
                  <button
                    key={loc.key}
                    type="button"
                    className={styles.forgePillBtn}
                    aria-pressed={activeLocale === loc.key}
                    onClick={() => setActiveLocale(loc.key)}
                  >
                    {loc.label}
                  </button>
                ))}
              </div>
            </div>
            <div className={styles.forgeFormGrid}>
              <div className={styles.forgeField}>
                <label>名称 ({activeLocale})</label>
                <input
                  className="v2-input"
                  value={locObj.name || ''}
                  onChange={(e) => updateLocaleField('name', e.target.value)}
                  placeholder="留空回退默认名称"
                />
              </div>
              <div className={styles.forgeField}>
                <label>简介 ({activeLocale})</label>
                <input
                  className="v2-input"
                  value={locObj.summary || ''}
                  onChange={(e) => updateLocaleField('summary', e.target.value)}
                  placeholder="留空回退默认简介"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Version Management */}
        <div className={styles.forgeCard}>
          <div className={styles.forgeCardHead}>
            <h4 className={styles.forgeCardTitle}>版本管理（更新说明与下架 Yank）</h4>
          </div>
          <div className={styles.forgeTableWrap}>
            <table className={styles.forgeTable}>
              <thead>
                <tr>
                  <th>版本</th>
                  <th>大小</th>
                  <th>下载量</th>
                  <th>发布时间</th>
                  <th>状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {activeWork.versions.map((ver) => (
                  <tr key={ver.version}>
                    <td>
                      <code>v{ver.version}</code>
                    </td>
                    <td>{formatBytes(ver.sizeBytes)}</td>
                    <td>{formatNumber(ver.downloads)}</td>
                    <td>{formatDate(ver.publishedAt)}</td>
                    <td>
                      <span className={`${styles.forgeStatusBadge} ${ver.yanked ? styles.isDanger : styles.isApproved}`}>
                        {ver.yanked ? '已下架' : '正常'}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="v2-btn line"
                          style={{ height: 26, fontSize: 11.5 }}
                          disabled={readOnlyScope}
                          onClick={() => {
                            setEditingVersion(ver.version);
                            setVersionChangelog(ver.changelog || '');
                          }}
                        >
                          <Edit3 size={12} aria-hidden="true" />
                          更新日志
                        </button>
                        <button
                          type="button"
                          className="v2-btn ghost"
                          style={{ height: 26, fontSize: 11.5 }}
                          disabled={readOnlyScope}
                          onClick={() => {
                            setEditingWorkLoading(true);
                            post({
                              type:
                                activeKind === 'mod'
                                  ? 'forgeConsoleModVersionUpdate'
                                  : 'forgeConsoleResVersionUpdate',
                              id: activeWork.id,
                              version: ver.version,
                              payload: { yanked: !ver.yanked },
                            });
                          }}
                        >
                          <EyeOff size={12} aria-hidden="true" />
                          {ver.yanked ? '恢复上架' : '下架版本'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {editingVersion ? (
            <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--v2-border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong style={{ fontSize: 13 }}>编辑 v{editingVersion} 更新日志 (Markdown)</strong>
              <textarea
                className={`v2-textarea ${styles.forgeTextareaLg}`}
                rows={6}
                value={versionChangelog}
                onChange={(e) => setVersionChangelog(e.target.value)}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="v2-btn ghost" onClick={() => setEditingVersion(null)}>
                  取消
                </button>
                <button
                  type="button"
                  className="v2-btn primary"
                  disabled={readOnlyScope}
                  onClick={() => {
                    setEditingWorkLoading(true);
                    post({
                      type:
                        activeKind === 'mod'
                          ? 'forgeConsoleModVersionUpdate'
                          : 'forgeConsoleResVersionUpdate',
                      id: activeWork.id,
                      version: editingVersion,
                      payload: { changelog: versionChangelog },
                    });
                    setEditingVersion(null);
                  }}
                >
                  保存更新日志
                </button>
              </div>
            </div>
          ) : null}
        </div>

        {/* Per-work Recharts Download Stats */}
        {workStats && workStats.id === activeWork.id ? (
          <div className={styles.forgeCard}>
            <div className={styles.forgeCardHead}>
              <h4 className={styles.forgeCardTitle}>
                <BarChart3 size={15} aria-hidden="true" />
                单作品下载趋势（总计 {formatNumber(workStats.totalDownloads)} · 近 7 天 {formatNumber(workStats.downloads7Days)}）
              </h4>
              <div className={styles.forgePillRow}>
                {[7, 30, 90].map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={styles.forgePillBtn}
                    aria-pressed={statsDays === d}
                    onClick={() => changeWorkStatsDays(d)}
                  >
                    近 {d} 天
                  </button>
                ))}
              </div>
            </div>
            <div style={{ width: '100%', height: 220 }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={workStats.series}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--v2-border)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="downloads"
                    name="下载次数"
                    stroke="var(--gp-pink)"
                    fill="var(--gp-pink)"
                    fillOpacity={0.18}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className={styles.forgeFilterBar}>
        <div className={styles.forgePillRow}>
          <button type="button" className={styles.forgePillBtn} aria-pressed={workFilter === 'all'} onClick={() => setWorkFilter('all')}>
            全部 ({authorMods.length + authorResources.length})
          </button>
          <button type="button" className={styles.forgePillBtn} aria-pressed={workFilter === 'mods'} onClick={() => setWorkFilter('mods')}>
            <Sparkles size={13} aria-hidden="true" /> 模组 ({authorMods.length})
          </button>
          <button type="button" className={styles.forgePillBtn} aria-pressed={workFilter === 'resources'} onClick={() => setWorkFilter('resources')}>
            <Package size={13} aria-hidden="true" /> 资源包 ({authorResources.length})
          </button>
        </div>
        <button
          type="button"
          className="v2-btn line"
          style={{ height: 30, fontSize: 12 }}
          onClick={() => post({ type: 'forgeConsoleOverview', days: 30 })}
        >
          <RefreshCw size={13} aria-hidden="true" />
          刷新列表
        </button>
      </div>

      {authorMods.length === 0 && authorResources.length === 0 ? (
        <div className={styles.forgeCard}>
          <div className={styles.forgeEmpty}>
            <span>你还没有已上架的作品。前往「投稿」发布第一个模组或资源包吧！</span>
          </div>
        </div>
      ) : (
        <div className={styles.forgeCard}>
          <div className={styles.forgeTableWrap}>
            <table className={styles.forgeTable}>
              <thead>
                <tr>
                  <th>类型</th>
                  <th>作品名称 / ID</th>
                  <th>最新版</th>
                  <th>状态</th>
                  <th>下载量 (7天 / 总计)</th>
                  <th>留言</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {(workFilter === 'all' || workFilter === 'mods') &&
                  authorMods.map((m) => {
                    const coverSrc =
                      cachedModCovers[m.id] || (m.coverUrl ? resolveUrl(baseUrl, m.coverUrl) : '');
                    return (
                      <tr key={`mod-${m.id}`}>
                        <td><span className={styles.forgeScopePill}>模组</span></td>
                        <td>
                          <div className={styles.forgeWorkCell}>
                            <div
                              className={styles.forgeWorkThumb}
                              onClick={() => openEditor('mod', m.id)}
                              title="点击管理模组"
                            >
                              {coverSrc ? (
                                <img src={coverSrc} alt="" loading="lazy" decoding="async" />
                              ) : (
                                <span className={styles.forgeThumbFallback}>
                                  {String(m.name || m.id).trim().slice(0, 2)}
                                </span>
                              )}
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <strong
                                style={{ cursor: 'pointer' }}
                                onClick={() => openEditor('mod', m.id)}
                              >
                                {m.name || m.id}
                              </strong>
                              <div style={{ fontSize: 11.5, color: 'var(--gp-text-muted)' }}>{m.id}</div>
                            </div>
                          </div>
                        </td>
                        <td><code>v{m.latestVersion || '—'}</code></td>
                        <td>
                          <span className={`${styles.forgeStatusBadge} ${m.published ? styles.isApproved : styles.isMuted}`}>
                            {m.published ? '已上架' : '已隐藏'}
                          </span>
                        </td>
                        <td>{formatNumber(m.downloads7Days)} / {formatNumber(m.downloads)}</td>
                        <td>{m.commentCount}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button type="button" className="v2-btn line" style={{ height: 28, fontSize: 12 }} onClick={() => openEditor('mod', m.id)}>
                              <Edit3 size={12} aria-hidden="true" /> 管理
                            </button>
                            <button
                              type="button"
                              className="v2-btn ghost"
                              style={{ height: 28, fontSize: 12 }}
                              onClick={() => {
                                setSubmitPrefillTarget({ kind: 'mod', id: m.id });
                                setSection('submit');
                              }}
                            >
                              发新版
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                {(workFilter === 'all' || workFilter === 'resources') &&
                  authorResources.map((r) => {
                    const coverSrc =
                      cachedResourceCovers[r.id] || (r.coverUrl ? resolveUrl(baseUrl, r.coverUrl) : '');
                    return (
                      <tr key={`res-${r.id}`}>
                        <td><span className={styles.forgeScopePill}>{r.typeName || r.type}</span></td>
                        <td>
                          <div className={styles.forgeWorkCell}>
                            <div
                              className={styles.forgeWorkThumb}
                              onClick={() => openEditor('resource', r.id)}
                              title="点击管理资源包"
                            >
                              {coverSrc ? (
                                <img src={coverSrc} alt="" loading="lazy" decoding="async" />
                              ) : (
                                <span className={styles.forgeThumbFallback}>
                                  {String(r.name || r.id).trim().slice(0, 2)}
                                </span>
                              )}
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <strong
                                style={{ cursor: 'pointer' }}
                                onClick={() => openEditor('resource', r.id)}
                              >
                                {r.name || r.id}
                              </strong>
                              <div style={{ fontSize: 11.5, color: 'var(--gp-text-muted)' }}>{r.id}</div>
                            </div>
                          </div>
                        </td>
                        <td><code>v{r.latestVersion || '—'}</code></td>
                        <td>
                          <span className={`${styles.forgeStatusBadge} ${r.published ? styles.isApproved : styles.isMuted}`}>
                            {r.published ? '已上架' : '已隐藏'}
                          </span>
                        </td>
                        <td>{formatNumber(r.downloads7Days)} / {formatNumber(r.downloads)}</td>
                        <td>{r.commentCount}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button type="button" className="v2-btn line" style={{ height: 28, fontSize: 12 }} onClick={() => openEditor('resource', r.id)}>
                              <Edit3 size={12} aria-hidden="true" /> 管理
                            </button>
                            <button
                              type="button"
                              className="v2-btn ghost"
                              style={{ height: 28, fontSize: 12 }}
                              onClick={() => {
                                setSubmitPrefillTarget({ kind: 'resource', id: r.id, resourceType: r.type });
                                setSection('submit');
                              }}
                            >
                              发新版
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
