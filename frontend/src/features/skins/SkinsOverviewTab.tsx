import { useEffect, useState, type DragEvent, type ReactNode } from 'react';
import { useI18n } from '@/i18n/context';
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  FolderZipIcon,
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
import styles from './SkinsLayout.module.css';

const TARGET_TYPE_OPTIONS: ReadonlyArray<{ value: string; label: string; tab: SkinsTabId }> = [
  { value: 'content_pack', label: 'Content Patcher 内容包', tab: 'contentPatcher' },
  { value: 'card_skin', label: '旧版卡面方案', tab: 'cards' },
  { value: 'audio_skin', label: '旧版音效皮肤', tab: 'audio' },
  { value: 'character_skin', label: '旧版角色皮肤', tab: 'characters' },
  { value: 'home_background', label: '主页背景', tab: 'homebg' },
  { value: 'rml_bundle', label: 'Bundle 资源包', tab: 'resource' },
];

const TYPE_LABEL_MAP: Record<string, string> = {
  content_pack: 'Content Patcher 内容包',
  card_skin: '旧版卡面方案',
  audio_skin: '旧版音效皮肤',
  character_skin: '旧版角色皮肤',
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

const NO_LOGS: string[] = [];

export function SkinsOverviewTab({ onManageGames }: { onManageGames: () => void }) {
  const { ts } = useI18n();
  const setTab = useSkinsStore((s) => s.setTab);
  const openCpPack = useSkinsStore((s) => s.openCpPack);
  const inspecting = useSkinsStore((s) => s.overviewInspecting);
  const inspection = useSkinsStore((s) => s.overviewInspection);
  const inspectError = useSkinsStore((s) => s.overviewInspectError);
  const importing = useSkinsStore((s) => s.overviewImporting);
  const importResult = useSkinsStore((s) => s.overviewImportResult);

  const inspectOverviewFile = useSkinsStore((s) => s.inspectOverviewFile);
  const pickOverviewFile = useSkinsStore((s) => s.pickOverviewFile);
  const importOverviewPackage = useSkinsStore((s) => s.importOverviewPackage);
  const clearOverviewInspection = useSkinsStore((s) => s.clearOverviewInspection);

  const cpPacks = useSkinsStore((s) => s.cpPacks);
  const cardCount = useSkinsStore((s) => s.cardProfiles.length);
  const activeSkin = useSkinsStore((s) => s.activeSkin);
  const audioCount = useSkinsStore((s) => s.audioProfiles.length);
  const activeAudioScheme = useSkinsStore((s) => s.activeAudioScheme);
  const charSchemesCount = useSkinsStore((s) => s.charData?.schemeProfiles?.length ?? 0);
  const homeBgMode = useSkinsStore((s) => s.homeBgStatus?.mode);
  const resourceStatus = useSkinsStore((s) => s.resourceStatus);
  // 只有本页导入面板会展示资源任务。其它来源的后台进度无需触发整页重绘。
  const resourceProgress = useSkinsStore((s) =>
    s.overviewInspection && s.overviewImporting ? s.resourceProgress : null,
  );
  const resourceLogs = useSkinsStore((s) =>
    s.overviewInspection && s.overviewImporting && s.resourceProgress ? s.resourceLogs : null,
  ) ?? NO_LOGS;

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

  const cpEnabledCount = cpPacks.filter((p) => p.enabled).length;
  const bundleCount = resourceStatus?.mods?.length ?? 0;
  const bundleEnabledCount = resourceStatus?.mods?.filter((m) => m.enabled).length ?? 0;

  const primaryCards: ReadonlyArray<{
    tab: SkinsTabId;
    title: string;
    subtitle: string;
    stat: string;
    icon: ReactNode;
  }> = [
    {
      tab: 'contentPatcher',
      title: 'Content Patcher',
      subtitle: ts('卡面、角色皮肤与音效内容包'),
      stat: ts(`${cpPacks.length} 个内容包 · ${cpEnabledCount} 启用`),
      icon: <PlayingCardsIcon />,
    },
    {
      tab: 'homebg',
      title: ts('主页背景'),
      subtitle: ts('主界面图片 / 视频背景'),
      stat:
        homeBgMode === 'video'
          ? ts('视频背景已启用')
          : homeBgMode === 'image'
            ? ts('图片背景已启用')
            : ts('游戏默认'),
      icon: <NavHomeIcon />,
    },
    {
      tab: 'resource',
      title: ts('Bundle 包'),
      subtitle: ts('AssetBundle 与 Prism 资源包'),
      stat: ts(`${bundleCount} 个已导入 · ${bundleEnabledCount} 启用`),
      icon: <FolderZipIcon />,
    },
  ];

  const legacyCards: ReadonlyArray<{
    tab: SkinsTabId;
    title: string;
    stat: string;
    icon: ReactNode;
  }> = [
    {
      tab: 'cards',
      title: ts('旧版卡面'),
      stat: ts(`${cardCount} 个方案 · ${activeSkin || 'default'}`),
      icon: <PlayingCardsIcon />,
    },
    {
      tab: 'characters',
      title: ts('旧版角色皮肤'),
      stat: ts(`${charSchemesCount} 个搭配方案`),
      icon: <NavAccountIcon />,
    },
    {
      tab: 'audio',
      title: ts('旧版音效'),
      stat: ts(`${audioCount} 个方案 · ${activeAudioScheme || 'default'}`),
      icon: <GraphicEqIcon />,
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

  const handleGoToImported = () => {
    if (!importResult?.targetTab) return;
    const target = importResult.targetTab as SkinsTabId;
    if (target === 'contentPatcher' && importResult.packId) {
      openCpPack(importResult.packId);
    }
    setTab(target);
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
            {ts('选择压缩包导入…')}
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
                ? ts('正在识别压缩包…')
                : dragOver
                  ? ts('松开鼠标开始识别')
                  : ts('把皮肤 / 资源压缩包 (.zip) 拖到这里，或点击选择文件')}
            </div>
            <div className="v2-muted" style={{ fontSize: 12, marginTop: 4 }}>
              {ts('支持 Content Patcher 内容包、主页背景、Bundle 包，以及旧版卡面 / 角色 / 音效包')}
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
              {ts('选择 .zip 文件')}
            </button>
            {inspection ? (
              <button
                type="button"
                className="v2-btn ghost"
                disabled={inspecting || importing}
                onClick={clearOverviewInspection}
              >
                <CloseIcon />
                {ts('清空')}
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {inspectError ? (
        <div className="v2-notice" role="alert">
          <InfoIcon />
          <span style={{ flex: 1 }}>{ts(inspectError)}</span>
          <button type="button" className="v2-btn ghost" onClick={clearOverviewInspection}>
            {ts('关闭')}
          </button>
        </div>
      ) : null}

      {/* Inspection Result + License Card */}
      {inspection ? (
        <div className="v2-card" style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 12 }}>
            <div style={{ flex: '1 1 280px', minWidth: 0 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                <b style={{ fontSize: 16 }}>{inspection.name || inspection.fileName}</b>
                <span className="v2-tag blue">{ts(inspection.typeLabel)}</span>
                {inspection.hasResourceJson ? (
                  <span className="v2-badge">{ts('含 resource.json')}</span>
                ) : null}
                {inspection.license ? (
                  <span className="v2-tag">{inspection.license}</span>
                ) : null}
              </div>
              <div className="v2-muted" style={{ fontSize: 12, marginTop: 6 }}>
                {inspection.fileName} · {fmtBytes(inspection.fileSize)} · {ts(`${inspection.fileCount} 个文件`)}
                {inspection.version ? ` · v${inspection.version}` : ''}
                {inspection.author ? ` · ${inspection.author}` : ''}
              </div>
              {inspection.summary ? (
                <div style={{ fontSize: 13, marginTop: 6 }}>{inspection.summary}</div>
              ) : null}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                <span className="v2-muted">{ts('导入分类：')}</span>
                <select
                  className="v2-input"
                  style={{ width: 'auto', minWidth: 150, height: 32, padding: '0 8px' }}
                  aria-label={ts('选择导入资源类型')}
                  value={effectiveType}
                  onChange={(e) => setOverrideType(e.target.value)}
                >
                  <option value="">{ts('请选择类型…')}</option>
                  {TARGET_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {ts(opt.label)}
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
                {importing ? ts('正在导入…') : ts(`导入到「${effectiveLabel}」`)}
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
              <strong>{ts('识别依据：')}</strong>
              {ts(inspection.reason)}
            </div>
            {inspection.highlights.length > 0 ? (
              <ul style={{ margin: '6px 0 0 18px', padding: 0, lineHeight: 1.6 }}>
                {inspection.highlights.map((h) => (
                  <li key={h}>{ts(h)}</li>
                ))}
              </ul>
            ) : null}
          </div>

          {inspection.warnings.length > 0 ? (
            <div className="v2-notice">
              <InfoIcon />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {inspection.warnings.map((w) => (
                  <span key={w}>{ts(w)}</span>
                ))}
              </div>
            </div>
          ) : null}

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
                  {ts(`许可证：${inspection.licenseTitle || inspection.license || '未声明'}`)}
                </strong>
                {inspection.license ? <span className="v2-tag blue">{inspection.license}</span> : null}
              </div>
              {inspection.licenseText ? (
                <button type="button" className="v2-btn line" style={{ height: 28, fontSize: 12 }} onClick={handleCopyLicense}>
                  <CopyIcon size={14} />
                  {copiedLicense ? ts('已复制') : ts('复制全文')}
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
                      {ts(b.label)}
                    </span>
                  );
                })}
              </div>
            ) : null}

            {inspection.licenseSummary ? (
              <p className="v2-muted" style={{ margin: '8px 0 0', fontSize: 12.5, lineHeight: 1.5 }}>
                {ts(inspection.licenseSummary)}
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
                {ts('未包含许可证全文')}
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
                <b>{resourceProgress.task ? ts(resourceProgress.task) : ts('正在导入…')}</b>
                <span className="v2-muted">{resourceProgress.percent ?? 0}%</span>
              </div>
              {resourceProgress.detail ? (
                <div className="v2-muted" style={{ fontSize: 12, marginTop: 3 }}>
                  {ts(resourceProgress.detail)}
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
                {importResult.ok
                  ? importResult.message
                    ? ts(importResult.message)
                    : ts('导入成功。')
                  : ts(`导入失败：${importResult.error || '未知错误'}`)}
              </span>
              {importResult.ok && importResult.targetTab ? (
                <button type="button" className="v2-btn primary" onClick={handleGoToImported}>
                  {ts('前往管理')}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Resource Quick Overview */}
      <div className="v2-card" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <b style={{ fontSize: 14 }}>{ts('资源与皮肤')}</b>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
            gap: 10,
          }}
        >
          {primaryCards.map((card) => (
            <button
              key={card.tab}
              type="button"
              onClick={() => setTab(card.tab)}
              className={styles.cpOverviewCard}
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

        <div style={{ borderTop: '1px solid var(--v2-border)', paddingTop: 12 }}>
          <div className="v2-muted" style={{ fontSize: 12, marginBottom: 8 }}>
            {ts('旧版皮肤（兼容）')}
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
              gap: 8,
            }}
          >
            {legacyCards.map((card) => (
              <button
                key={card.tab}
                type="button"
                onClick={() => setTab(card.tab)}
                className={`${styles.cpOverviewCard} ${styles.isCompact}`}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {card.icon}
                  <strong style={{ fontSize: 13 }}>{card.title}</strong>
                </div>
                <div className="v2-muted" style={{ fontSize: 12 }}>
                  {card.stat}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
