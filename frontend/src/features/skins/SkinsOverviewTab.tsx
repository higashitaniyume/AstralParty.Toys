import { useEffect, useState, type DragEvent, type ReactNode } from 'react';
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  FolderZipIcon,
  FontDownloadIcon,
  GraphicEqIcon,
  InfoIcon,
  NavAccountIcon,
  NavHomeIcon,
  PlayingCardsIcon,
  ShieldIcon,
  UploadIcon,
} from '@/ui/icons';
import { fmtBytes, SkinsFrameHead } from './skinsHelpers';
import { useSkinsStore, type SkinsTabId } from './skinsStore';

const TARGET_TYPE_OPTIONS: ReadonlyArray<{ value: string; label: string; tab: SkinsTabId }> = [
  { value: 'card_skin', label: '卡面方案', tab: 'cards' },
  { value: 'audio_skin', label: '音效皮肤', tab: 'audio' },
  { value: 'character_skin', label: '角色皮肤', tab: 'characters' },
  { value: 'home_background', label: '主页背景', tab: 'homebg' },
  { value: 'rml_bundle', label: 'Bundle 资源包', tab: 'resource' },
];

const TYPE_LABEL_MAP: Record<string, string> = {
  card_skin: '卡面方案',
  audio_skin: '音效皮肤',
  character_skin: '角色皮肤',
  home_background: '主页背景',
  rml_bundle: 'Bundle 资源包',
};

function licenseToneStyle(tone: string): { background: string; color: string; borderColor: string } {
  switch (tone) {
    case 'allow':
      return {
        background: 'rgba(16, 185, 129, 0.14)',
        color: '#34d399',
        borderColor: 'rgba(16, 185, 129, 0.35)',
      };
    case 'deny':
      return {
        background: 'rgba(239, 68, 68, 0.14)',
        color: '#f87171',
        borderColor: 'rgba(239, 68, 68, 0.35)',
      };
    case 'warn':
      return {
        background: 'rgba(245, 158, 11, 0.14)',
        color: '#fbbf24',
        borderColor: 'rgba(245, 158, 11, 0.35)',
      };
    default:
      return {
        background: 'var(--bg-muted, rgba(148, 163, 184, 0.14))',
        color: 'var(--fg-muted, #94a3b8)',
        borderColor: 'rgba(148, 163, 184, 0.3)',
      };
  }
}

export function SkinsOverviewTab({ onManageGames }: { onManageGames: () => void }) {
  const setTab = useSkinsStore((s) => s.setTab);
  const inspecting = useSkinsStore((s) => s.overviewInspecting);
  const inspection = useSkinsStore((s) => s.overviewInspection);
  const inspectError = useSkinsStore((s) => s.overviewInspectError);
  const importing = useSkinsStore((s) => s.overviewImporting);
  const importResult = useSkinsStore((s) => s.overviewImportResult);

  const inspectOverviewFile = useSkinsStore((s) => s.inspectOverviewFile);
  const pickOverviewFile = useSkinsStore((s) => s.pickOverviewFile);
  const importOverviewPackage = useSkinsStore((s) => s.importOverviewPackage);
  const clearOverviewInspection = useSkinsStore((s) => s.clearOverviewInspection);

  // Live resource counts for the 5 marketplace resource types
  const cardProfiles = useSkinsStore((s) => s.cardProfiles);
  const activeSkin = useSkinsStore((s) => s.activeSkin);
  const audioProfiles = useSkinsStore((s) => s.audioProfiles);
  const activeAudioScheme = useSkinsStore((s) => s.activeAudioScheme);
  const charData = useSkinsStore((s) => s.charData);
  const homeBgStatus = useSkinsStore((s) => s.homeBgStatus);
  const resourceStatus = useSkinsStore((s) => s.resourceStatus);
  const resourceProgress = useSkinsStore((s) => s.resourceProgress);
  const resourceLogs = useSkinsStore((s) => s.resourceLogs);

  const [dragOver, setDragOver] = useState(false);
  const [overrideType, setOverrideType] = useState('');
  const [copiedLicense, setCopiedLicense] = useState(false);

  useEffect(() => {
    setOverrideType(
      inspection && inspection.detectedType && inspection.detectedType !== 'unknown'
        ? inspection.detectedType
        : '',
    );
    setCopiedLicense(false);
  }, [inspection]);

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragOver) setDragOver(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length > 0) {
      inspectOverviewFile(files);
    }
  };

  const charSchemesCount = charData?.schemeProfiles?.length ?? 0;
  const bundleCount = resourceStatus?.mods?.length ?? 0;
  const bundleEnabledCount = resourceStatus?.mods?.filter((m) => m.enabled).length ?? 0;

  const summaryCards: ReadonlyArray<{
    tab: SkinsTabId;
    title: string;
    subtitle: string;
    stat: string;
    icon: ReactNode;
  }> = [
    {
      tab: 'cards',
      title: '卡面',
      subtitle: '牌面图片与动态卡面',
      stat: `${cardProfiles.length} 个方案 · 当前 ${activeSkin || 'default'}`,
      icon: <PlayingCardsIcon />,
    },
    {
      tab: 'audio',
      title: '音效皮肤',
      subtitle: '角色语音 / 音效替换',
      stat: `${audioProfiles.length} 个方案 · 当前 ${activeAudioScheme || 'default'}`,
      icon: <GraphicEqIcon />,
    },
    {
      tab: 'characters',
      title: '角色皮肤',
      subtitle: '角色皮肤搭配方案',
      stat: `${charSchemesCount} 个搭配方案`,
      icon: <NavAccountIcon />,
    },
    {
      tab: 'homebg',
      title: '主页背景',
      subtitle: '主界面图片 / 视频背景',
      stat:
        homeBgStatus?.mode === 'video'
          ? '视频背景已启用'
          : homeBgStatus?.mode === 'image'
            ? '图片背景已启用'
            : '游戏默认',
      icon: <NavHomeIcon />,
    },
    {
      tab: 'resource',
      title: 'Bundle 包',
      subtitle: 'AssetBundle 与 Prism 资源包',
      stat: `${bundleCount} 个已导入（${bundleEnabledCount} 启用）`,
      icon: <FolderZipIcon />,
    },
  ];

  const effectiveType = overrideType || (inspection?.detectedType !== 'unknown' ? inspection?.detectedType || '' : '');
  const effectiveLabel = TYPE_LABEL_MAP[effectiveType] || inspection?.typeLabel || '请选择类型';

  const handleCopyLicense = async () => {
    const text = inspection?.licenseText || inspection?.licenseTitle || inspection?.license || '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLicense(true);
      setTimeout(() => setCopiedLicense(false), 1800);
    } catch {
      /* clipboard blocked */
    }
  };

  return (
    <>
      <SkinsFrameHead
        onManageGames={onManageGames}
        action={
          <button
            type="button"
            className="v2-btn primary"
            disabled={inspecting || importing}
            onClick={pickOverviewFile}
          >
            <UploadIcon />
            选择压缩包导入…
          </button>
        }
      />

      {/* Smart Dropzone */}
      <div
        className="v2-card"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        style={{
          padding: '22px 20px',
          borderStyle: 'dashed',
          borderWidth: 2,
          borderColor: dragOver ? 'var(--accent, #e11d48)' : 'var(--border, rgba(148,163,184,0.28))',
          background: dragOver ? 'rgba(225, 29, 72, 0.06)' : undefined,
          textAlign: 'center',
          transition: 'border-color 0.15s ease, background 0.15s ease',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          <div style={{ opacity: 0.85 }}>
            <FolderZipIcon size={28} />
          </div>
          <div>
            <div style={{ fontSize: 15, fontWeight: 600 }}>
              {inspecting
                ? '正在分析压缩包内容…'
                : dragOver
                  ? '松开鼠标，立即识别压缩包类型'
                  : '把任意皮肤 / 资源压缩包 (.zip) 拖到这里，或点击选择文件'}
            </div>
            <div className="v2-muted" style={{ fontSize: 12, marginTop: 4 }}>
              支持自动识别：卡面方案、音效皮肤、角色皮肤方案 / 皮肤包、主页背景包、纯 .bundle / Prism Bundle 资源包
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
            <button
              type="button"
              className="v2-btn line"
              disabled={inspecting || importing}
              onClick={pickOverviewFile}
            >
              <UploadIcon />
              选择 .zip 文件
            </button>
            {inspection ? (
              <button
                type="button"
                className="v2-btn ghost"
                disabled={inspecting || importing}
                onClick={clearOverviewInspection}
              >
                <CloseIcon />
                清空识别结果
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {inspectError ? (
        <div className="v2-notice" role="alert">
          <InfoIcon />
          <span style={{ flex: 1 }}>{inspectError}</span>
          <button type="button" className="v2-btn ghost" onClick={clearOverviewInspection}>
            关闭
          </button>
        </div>
      ) : null}

      {/* Inspection Result + Prominent License Card */}
      {inspection ? (
        <div className="v2-card" style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 12 }}>
            <div style={{ flex: '1 1 280px', minWidth: 0 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <b style={{ fontSize: 16 }}>{inspection.name || inspection.fileName}</b>
                <span className="v2-tag blue">识别类型：{inspection.typeLabel}</span>
                {inspection.hasResourceJson ? (
                  <span className="v2-badge">含 resource.json</span>
                ) : (
                  <span className="v2-badge warn">未含 resource.json（可在导入后编辑并导出补齐）</span>
                )}
                {inspection.license ? (
                  <span className="v2-tag">许可证：{inspection.license}</span>
                ) : null}
              </div>
              <div className="v2-muted" style={{ fontSize: 12, marginTop: 6 }}>
                文件：{inspection.fileName} · {fmtBytes(inspection.fileSize)} · {inspection.fileCount} 个文件
                {inspection.version ? ` · v${inspection.version}` : ''}
                {inspection.author ? ` · 作者 ${inspection.author}` : ''}
              </div>
              {inspection.summary ? (
                <div style={{ fontSize: 13, marginTop: 6 }}>{inspection.summary}</div>
              ) : null}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                <span className="v2-muted">导入分类：</span>
                <select
                  className="v2-input"
                  style={{ width: 'auto', minWidth: 140, height: 32, padding: '0 8px' }}
                  aria-label="选择导入资源类型"
                  value={effectiveType}
                  onChange={(e) => setOverrideType(e.target.value)}
                >
                  <option value="">请手动选择类型…</option>
                  {TARGET_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                className="v2-btn primary"
                disabled={importing || !effectiveType}
                onClick={() => importOverviewPackage(inspection.filePath, effectiveType)}
              >
                <CheckIcon />
                {importing ? '正在导入…' : `确认并导入到「${effectiveLabel}」`}
              </button>
            </div>
          </div>

          <div
            style={{
              padding: '10px 12px',
              borderRadius: 8,
              background: 'var(--bg-subtle, rgba(148, 163, 184, 0.08))',
              fontSize: 13,
            }}
          >
            <div>
              <strong>识别依据：</strong>
              {inspection.reason}
            </div>
            {inspection.highlights.length > 0 ? (
              <ul style={{ margin: '6px 0 0 18px', padding: 0, lineHeight: 1.6 }}>
                {inspection.highlights.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            ) : null}
          </div>

          {inspection.warnings.length > 0 ? (
            <div className="v2-notice">
              <InfoIcon />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {inspection.warnings.map((w) => (
                  <span key={w}>{w}</span>
                ))}
              </div>
            </div>
          ) : null}

          {/* Prominent License Box & Full Text */}
          <div
            style={{
              padding: '14px 16px',
              borderRadius: 10,
              border: '1px solid var(--border, rgba(148, 163, 184, 0.25))',
              background: 'var(--bg-subtle, rgba(148, 163, 184, 0.05))',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <ShieldIcon size={16} />
                <strong style={{ fontSize: 14 }}>
                  许可证与授权条款：{inspection.licenseTitle || inspection.license || '未声明许可证'}
                </strong>
                {inspection.license ? <span className="v2-tag blue">{inspection.license}</span> : null}
              </div>
              {inspection.licenseText ? (
                <button type="button" className="v2-btn line" style={{ height: 28, fontSize: 12 }} onClick={handleCopyLicense}>
                  <CopyIcon size={14} />
                  {copiedLicense ? '已复制全文' : '复制许可证全文'}
                </button>
              ) : null}
            </div>

            {inspection.licenseBadges.length > 0 ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                {inspection.licenseBadges.map((b) => {
                  const st = licenseToneStyle(b.tone);
                  return (
                    <span
                      key={b.label}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        padding: '2px 9px',
                        borderRadius: 999,
                        fontSize: 12,
                        fontWeight: 500,
                        border: `1px solid ${st.borderColor}`,
                        background: st.background,
                        color: st.color,
                      }}
                    >
                      {b.label}
                    </span>
                  );
                })}
              </div>
            ) : null}

            {inspection.licenseSummary ? (
              <p className="v2-muted" style={{ margin: '8px 0 0', fontSize: 12.5, lineHeight: 1.5 }}>
                {inspection.licenseSummary}
              </p>
            ) : null}

            {inspection.licenseText ? (
              <pre
                style={{
                  margin: '10px 0 0',
                  padding: '12px 14px',
                  borderRadius: 8,
                  border: '1px solid var(--border, rgba(148, 163, 184, 0.22))',
                  background: 'var(--bg-card, rgba(15, 23, 42, 0.35))',
                  maxHeight: 260,
                  overflow: 'auto',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  fontSize: 12,
                  lineHeight: 1.6,
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                }}
              >
                {inspection.licenseText}
              </pre>
            ) : (
              <div className="v2-muted" style={{ marginTop: 8, fontSize: 12 }}>
                该压缩包内未包含 LICENSE.txt 或完整许可证全文。导入并整理后，可在对应导出弹窗中补充许可证再重新打包分享。
              </div>
            )}
          </div>

          {importing && resourceProgress ? (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 8,
                border: '1px solid var(--border, rgba(148, 163, 184, 0.22))',
                background: 'var(--bg-subtle, rgba(148, 163, 184, 0.06))',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                <b>{resourceProgress.task || '正在导入…'}</b>
                <span className="v2-muted">{resourceProgress.percent ?? 0}%</span>
              </div>
              {resourceProgress.detail ? (
                <div className="v2-muted" style={{ fontSize: 12, marginTop: 3 }}>
                  {resourceProgress.detail}
                </div>
              ) : null}
              <div className="v2-bar" style={{ maxWidth: 'none', marginTop: 8 }}>
                <div style={{ width: `${resourceProgress.percent || 0}%` }} />
              </div>
              {resourceLogs.length > 0 ? (
                <pre
                  style={{
                    margin: '8px 0 0',
                    maxHeight: 140,
                    overflow: 'auto',
                    fontSize: 11.5,
                    lineHeight: 1.5,
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {resourceLogs.slice(-20).join('\n')}
                </pre>
              ) : null}
            </div>
          ) : null}

          {importResult ? (
            <div className="v2-notice" style={{ alignItems: 'center' }}>
              <InfoIcon />
              <span style={{ flex: 1 }}>
                {importResult.ok ? importResult.message || '导入成功。' : `导入失败：${importResult.error || '未知错误'}`}
              </span>
              {importResult.ok && importResult.targetTab ? (
                <button
                  type="button"
                  className="v2-btn primary"
                  onClick={() => setTab(importResult.targetTab as SkinsTabId)}
                >
                  前往管理
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Unified 5 Resource Types Quick Overview */}
      <div className="v2-card" style={{ padding: '16px 18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <b style={{ fontSize: 14 }}>市场支持的 5 类自定义资源</b>
          <span className="v2-muted" style={{ fontSize: 12 }}>
            所有类别导出均会自动写入 <code>resource.json</code> 与许可证文件，可直接上传到创意工坊市场
          </span>
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
            gap: 10,
          }}
        >
          {summaryCards.map((card) => (
            <button
              key={card.tab}
              type="button"
              onClick={() => setTab(card.tab)}
              style={{
                textAlign: 'left',
                padding: '12px 14px',
                borderRadius: 10,
                border: '1px solid var(--border, rgba(148, 163, 184, 0.22))',
                background: 'var(--bg-subtle, rgba(148, 163, 184, 0.05))',
                color: 'inherit',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {card.icon}
                <strong style={{ fontSize: 14 }}>{card.title}</strong>
              </div>
              <div className="v2-muted" style={{ fontSize: 12 }}>
                {card.subtitle}
              </div>
              <div style={{ fontSize: 12, fontWeight: 500, marginTop: 2 }}>{card.stat}</div>
            </button>
          ))}
        </div>
        <div className="v2-muted" style={{ fontSize: 12, marginTop: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
          <FontDownloadIcon size={14} />
          <span>其他外观设置（字体、战损立绘、Toys 窗口背景）请在左侧对应分类查看。</span>
        </div>
      </div>
    </>
  );
}
