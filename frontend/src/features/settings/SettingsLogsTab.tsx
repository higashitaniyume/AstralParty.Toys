import { useEffect, useMemo, useRef, useState } from 'react';
import { post } from '@/bridge/host';
import type { LibrarySettingsPayload } from '@/bridge/protocol';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { CopyIcon, FolderIcon, InfoIcon } from '@/ui/icons';
import { useSettingsStore } from './settingsStore';
import styles from './SettingsPage.module.css';

const ALL_LOG_LEVELS = [
  ['trace', 'Trace', '追踪'],
  ['debug', 'Debug', '调试'],
  ['info', 'Info', '信息'],
  ['warn', 'Warn', '警告'],
  ['error', 'Error', '错误'],
  ['critical', 'Critical', '致命'],
] as const;

const DEFAULT_MODULES = [
  { key: 'AppUpdate', label: '软件更新与版本' },
  { key: 'Modding', label: '加载器与模组' },
  { key: 'Workshop', label: '工坊市场' },
  { key: 'Skins', label: '皮肤与资源包' },
  { key: 'Replay', label: '回放库与分析' },
  { key: 'Game', label: '游戏目录与数据' },
  { key: 'Account', label: '我的账号与档案' },
  { key: 'Hub', label: '组队大厅' },
  { key: 'Mobile', label: '移动设备' },
  { key: 'System', label: '系统与调度' },
];

const LEVEL_NAMES: Record<string, string> = {
  trace: '追踪',
  debug: '调试',
  info: '信息',
  warn: '警告',
  error: '错误',
  critical: '致命',
};

export function SettingsLogsTab({ settings }: { settings: LibrarySettingsPayload | null }) {
  const { ts } = useI18n();
  const showToast = useAppStore((s) => s.showToast);

  const logs = useSettingsStore((s) => s.logs);
  const logsAsked = useSettingsStore((s) => s.logsAsked);
  const markLogsAsked = useSettingsStore((s) => s.markLogsAsked);
  const clearLogs = useSettingsStore((s) => s.clearLogs);

  const [viewFilter, setViewFilter] = useState<'all' | 'warn+' | 'error+'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const logBodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!logsAsked) {
      markLogsAsked();
      post({ type: 'toysLogsRequest' });
    }
  }, [logsAsked, markLogsAsked]);

  useEffect(() => {
    const el = logBodyRef.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 64) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logs.length]);

  const enabledLevels = new Set(
    (settings?.loggingEnabledLevels ?? ['info', 'warn', 'error', 'critical']).map((x) =>
      x.toLowerCase(),
    ),
  );
  const categoryLevels = settings?.loggingCategoryLevels ?? {};
  const modules = settings?.loggingModules?.length ? settings.loggingModules : DEFAULT_MODULES;
  const retentionDays = Number(settings?.loggingRetentionDays ?? 7);
  const maxFileMb = Number(settings?.loggingMaxFileMb ?? 10);

  const postLoggingSettings = (patch: {
    enabledLevels?: string[];
    categoryLevels?: Record<string, string>;
    retentionDays?: number;
    maxFileMb?: number;
  }) => {
    post({
      type: 'setLoggingSettings',
      enabledLevels:
        patch.enabledLevels ?? ALL_LOG_LEVELS.map((x) => x[0]).filter((k) => enabledLevels.has(k)),
      categoryLevels: patch.categoryLevels ?? { ...categoryLevels },
      retentionDays: patch.retentionDays ?? retentionDays,
      maxFileMb: patch.maxFileMb ?? maxFileMb,
    });
  };

  const filtered = useMemo(() => {
    const kw = searchQuery.trim().toLowerCase();
    return logs.filter((entry) => {
      const lv = String(entry.level ?? 'info').toLowerCase();
      if (viewFilter === 'warn+' && !['warn', 'error', 'critical'].includes(lv)) return false;
      if (viewFilter === 'error+' && !['error', 'critical'].includes(lv)) return false;
      if (kw && !`${entry.area ?? ''} ${entry.message ?? ''}`.toLowerCase().includes(kw)) {
        return false;
      }
      return true;
    });
  }, [logs, viewFilter, searchQuery]);

  return (
    <>
      <div className="v2-card">
        <div className="v2-card-title">
          <span>
            {ts('日志配置')} <span className="v2-muted" style={{ fontWeight: 400 }}>MEL + Serilog</span>
          </span>
        </div>
        <div className="v2-notice" style={{ margin: '12px 18px 4px' }}>
          <InfoIcon />
          <span>
            {ts('这里是 AstralParty.Toys 自身的日志目录，不是游戏 / 模组日志目录；每次启动生成一个独立日志文件，立即热生效。')}
          </span>
        </div>
        <div className="v2-row">
          <span className="k">{ts('日志文件夹')}</span>
          <span className="v v2-muted mono" style={{ fontSize: '12px', whiteSpace: 'normal' }}>
            {settings?.logsRoot || '数据文件夹\\logs'}
          </span>
          <button
            type="button"
            className="v2-btn ghost"
            onClick={() => post({ type: 'openLogsFolder' })}
          >
            {ts('打开')}
          </button>
        </div>

        {settings?.currentLogFile ? (
          <div className="v2-row">
            <span className="k">{ts('本次日志文件')}</span>
            <span className="v v2-muted mono" style={{ fontSize: '12px', whiteSpace: 'normal' }}>
              {settings.currentLogFile}
            </span>
          </div>
        ) : null}

        <div className="v2-row" style={{ alignItems: 'flex-start' }}>
          <span className="k" style={{ paddingTop: '4px' }}>
            {ts('记录级别')}
          </span>
          <div className="v" style={{ flex: 1 }}>
            <div className={styles.v2LogLevels}>
              {ALL_LOG_LEVELS.map(([k, en, zh]) => {
                const on = enabledLevels.has(k);
                return (
                  <label key={k} className={`${styles.v2LogChip}${on ? ' on' : ''}`}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={(e) => {
                        const next = new Set(enabledLevels);
                        if (e.target.checked) next.add(k);
                        else next.delete(k);
                        postLoggingSettings({
                          enabledLevels: ALL_LOG_LEVELS.map((x) => x[0]).filter((lv) => next.has(lv)),
                        });
                      }}
                    />
                    <span>
                      {en} · {ts(zh)}
                    </span>
                  </label>
                );
              })}
            </div>
            <div className={styles.v2LogPresets}>
              {(
                [
                  ['trace', '全部记录'],
                  ['debug', 'Debug 及以上'],
                  ['info', '默认（Info 及以上）'],
                  ['warn', '仅警告与错误'],
                  ['none', '全部关闭'],
                ] as const
              ).map(([lv, label]) => (
                <button
                  key={lv}
                  type="button"
                  className="v2-btn ghost"
                  onClick={() => post({ type: 'setLoggingLevel', level: lv })}
                >
                  {ts(label)}
                </button>
              ))}
            </div>
          </div>
          <select
            className="v2-select"
            title={ts('快速预设')}
            value={settings?.loggingLevel ?? 'info'}
            onChange={(e) => post({ type: 'setLoggingLevel', level: e.target.value })}
          >
            <option value="trace">Trace+</option>
            <option value="debug">Debug+</option>
            <option value="info">Info+</option>
            <option value="warn">Warn+</option>
            <option value="error">Error+</option>
            <option value="critical">Critical</option>
            <option value="none">{ts('关闭')}</option>
          </select>
        </div>

        <div className="v2-row">
          <span className="k">{ts('保留天数')}</span>
          <span className="v v2-muted">{ts('自动清理超过该天数的历史日志文件（1～365 天）')}</span>
          <input
            className="v2-num"
            type="number"
            min={1}
            max={365}
            value={retentionDays}
            onChange={(e) =>
              postLoggingSettings({
                retentionDays: Math.max(1, Math.min(365, parseInt(e.target.value, 10) || 7)),
              })
            }
          />
        </div>

        <div className="v2-row">
          <span className="k">{ts('单卷上限')}</span>
          <span className="v v2-muted">{ts('单次启动日志超过该大小时自动分卷（1～256 MB）')}</span>
          <input
            className="v2-num"
            type="number"
            min={1}
            max={256}
            value={maxFileMb}
            onChange={(e) =>
              postLoggingSettings({
                maxFileMb: Math.max(1, Math.min(256, parseInt(e.target.value, 10) || 10)),
              })
            }
          />
        </div>

        <details className={styles.v2LogModules}>
          <summary>
            {ts('按功能模块独立覆盖级别')}
            {Object.keys(categoryLevels).length
              ? `（${ts('已覆盖')} ${Object.keys(categoryLevels).length} ${ts('项')}）`
              : ts('（可选，默认跟随上面勾选）')}
          </summary>
          <div className={styles.v2LogModuleGrid}>
            {modules.map((m) => {
              const cur = String(categoryLevels[m.key] ?? 'inherit').toLowerCase();
              return (
                <div key={m.key} className={styles.v2LogModuleItem}>
                  <span>{ts(m.label)}</span>
                  <select
                    className="v2-select"
                    value={cur}
                    onChange={(e) => {
                      const nextCats = { ...categoryLevels };
                      if (e.target.value === 'inherit') delete nextCats[m.key];
                      else nextCats[m.key] = e.target.value;
                      postLoggingSettings({ categoryLevels: nextCats });
                    }}
                  >
                    <option value="inherit">{ts('跟随全局')}</option>
                    <option value="trace">Trace+</option>
                    <option value="debug">Debug+</option>
                    <option value="info">Info+</option>
                    <option value="warn">Warn+</option>
                    <option value="error">Error+</option>
                    <option value="critical">Critical</option>
                    <option value="none">{ts('关闭')}</option>
                  </select>
                </div>
              );
            })}
          </div>
        </details>
      </div>

      <div className="v2-card" style={{ marginTop: '14px' }}>
        <div className="v2-card-title">
          <span>
            {ts('运行日志')} <span className="v2-muted" style={{ fontWeight: 400 }}>{ts('本次运行')}</span>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            {logs.length > 0 ? <span className="v2-badge">{logs.length}</span> : null}
            <button
              type="button"
              className="v2-btn ghost"
              disabled={!filtered.length}
              onClick={async () => {
                const text = filtered
                  .map(
                    (p) =>
                      `${p.time ?? ''} [${String(p.level ?? 'info').toUpperCase()}] [${p.area ?? 'app'}] ${p.message ?? ''}`,
                  )
                  .join('\n');
                try {
                  await navigator.clipboard.writeText(text);
                  showToast('已复制当前日志');
                } catch {
                  showToast('复制失败');
                }
              }}
            >
              <CopyIcon />
              {ts('复制')}
            </button>
            <button
              type="button"
              className="v2-btn ghost"
              disabled={!logs.length}
              onClick={clearLogs}
            >
              {ts('清空')}
            </button>
            <button
              type="button"
              className="v2-btn ghost"
              onClick={() => post({ type: 'openLogsFolder' })}
            >
              <FolderIcon />
              {ts('打开日志文件夹')}
            </button>
          </span>
        </div>

        <div className={styles.v2LogFilterbar}>
          <select
            className="v2-select"
            value={viewFilter}
            onChange={(e) => setViewFilter(e.target.value as 'all' | 'warn+' | 'error+')}
          >
            <option value="all">{ts('显示全部已记录')}</option>
            <option value="warn+">{ts('仅 Warn 及以上')}</option>
            <option value="error+">{ts('仅 Error / Critical')}</option>
          </select>
          <input
            className="v2-input"
            style={{ flex: 1, minWidth: '180px', width: 'auto' }}
            placeholder={ts('按来源或内容过滤…')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <div ref={logBodyRef} className={styles.v2Livelog} role="log" aria-live="polite">
          {filtered.length ? (
            filtered.map((entry, idx) => {
              const lv = String(entry.level ?? 'info').toLowerCase();
              return (
                <div key={idx} className={`${styles.v2LivelogLine} ${({ trace: styles.lvTrace, debug: styles.lvDebug, warn: styles.lvWarn, error: styles.lvError, critical: styles.lvCritical }[lv] ?? '')}`}>
                  <span className="t">{entry.time ?? ''}</span>
                  <span className={styles.lv}>{ts(LEVEL_NAMES[lv] ?? lv)}</span>
                  <span className={styles.a}>{entry.area ?? 'app'}</span>
                  <span className={styles.m}>{entry.message ?? ''}</span>
                </div>
              );
            })
          ) : (
            <div className={styles.v2LivelogEmpty}>
              {ts('还没有日志。启动环境、自动更新、市场下载、皮肤修改、加载器与模组操作都会显示在这里。')}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
