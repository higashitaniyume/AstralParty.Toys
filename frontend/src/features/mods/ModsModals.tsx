import { type FormEvent, useCallback, useEffect, useId, useState } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import { NumberInput } from '@/ui/NumberInput';
import { KeyBindButton, useUnityKeyCapture } from '@/ui/KeyBindButton';
import { CloseIcon, FolderZipIcon, RefreshIcon } from '@/ui/icons';
import { getNonAstralGameWarning } from './modsHelpers';
import { type ModConfigField, useModsStore } from './modsStore';
import styles from './ModsPage.module.css';

const BOOT_OVERLAY_DEFAULTS: Record<string, unknown> = {
  enabled: true,
  waitForClick: false,
  autoEnterHoldSeconds: 0.24,
  backgroundOpacity: 0.95,
  backgroundColor: '#FBB8D9',
  bannerColor: '#F5A8CF',
  progressColor: '#F2579E',
  accentColor: '#F0478F',
  timelineRows: 9,
  rowSpacing: 78,
  bannerHeight: 96,
  exitFadeSeconds: 0.32,
  progressLerpSpeed: 2.5,
  enterText: '进入游戏',
  quitText: '退出',
  enterKeys: 'Enter,Space',
  mascotEnabled: true,
  mascotMode: 'random',
  mascotKey: '',
  mascotHeightPx: 172,
  mascotFlip: true,
  mascotSpeed: 1,
  mascotLoadTimeoutMs: 3000,
  mascotMaxAttempts: 3,
  mascotAvoidRecentCount: 10,
  mascotFadeSeconds: 0.25,
};

function fmtWhen(iso?: string): string {
  const t = Date.parse(iso ?? '');
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmtSize(bytes?: number): string {
  const b = Number(bytes ?? 0);
  if (!(b > 0)) return '0 B';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function ModsModals() {
  const { ts } = useI18n();
  const showToast = useAppStore((s) => s.showToast);
  const modStatus = useAppStore((s) => s.modStatus);
  const gameProfiles = useAppStore((s) => s.gameProfiles);
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);

  const loaderConfigModal = useModsStore((s) => s.loaderConfigModal);
  const modConfigModal = useModsStore((s) => s.modConfigModal);
  const rollbackVersionsModal = useModsStore((s) => s.rollbackVersionsModal);
  const packageImportOpen = useModsStore((s) => s.packageImportOpen);
  const packagePickedPath = useModsStore((s) => s.packagePickedPath);
  const packageImportPending = useModsStore((s) => s.packageImportPending);
  const packageImportResult = useModsStore((s) => s.packageImportResult);
  const downgradeConfirmPackages = useModsStore((s) => s.downgradeConfirmPackages);
  const logExportOpen = useModsStore((s) => s.logExportOpen);
  const logExportLoading = useModsStore((s) => s.logExportLoading);
  const logExportPending = useModsStore((s) => s.logExportPending);
  const logExportPreview = useModsStore((s) => s.logExportPreview);
  const logExportResult = useModsStore((s) => s.logExportResult);

  const setLoaderConfigModal = useModsStore((s) => s.setLoaderConfigModal);
  const setModConfigModal = useModsStore((s) => s.setModConfigModal);
  const setRollbackVersionsModal = useModsStore((s) => s.setRollbackVersionsModal);
  const closePackageImport = useModsStore((s) => s.closePackageImport);
  const setPackageImportPending = useModsStore((s) => s.setPackageImportPending);
  const setDowngradeConfirmPackages = useModsStore((s) => s.setDowngradeConfirmPackages);
  const setGameRunningWarning = useModsStore((s) => s.setGameRunningWarning);
  const closeLogExport = useModsStore((s) => s.closeLogExport);
  const setLogExportPending = useModsStore((s) => s.setLogExportPending);

  const logExportTitleId = useId();
  const descPrefix = useId();
  const [logScope, setLogScope] = useState<'today' | 'recent' | 'all'>('today');
  const [logRecentCount, setLogRecentCount] = useState<number>(3);
  const [includePlayerLog, setIncludePlayerLog] = useState<boolean>(true);
  const [includeCrashDumps, setIncludeCrashDumps] = useState<boolean>(true);
  const [crashDumpScope, setCrashDumpScope] = useState<'follow' | 'latest3' | 'all'>('follow');
  const [includeToysLogs, setIncludeToysLogs] = useState<boolean>(false);
  const [includeSystemHardware, setIncludeSystemHardware] = useState<boolean>(true);
  const [includeGameAndHotUpdate, setIncludeGameAndHotUpdate] = useState<boolean>(true);
  const [includeModDetailsAndConfigs, setIncludeModDetailsAndConfigs] = useState<boolean>(true);
  const [includeWindowsCrashEvents, setIncludeWindowsCrashEvents] = useState<boolean>(true);
  const [includeProcessModules, setIncludeProcessModules] = useState<boolean>(true);
  const [logDestination, setLogDestination] = useState<'desktop' | 'browse'>('desktop');

  useEffect(() => {
    if (!logExportOpen) return;
    setLogScope('today');
    setLogRecentCount(3);
    setIncludePlayerLog(true);
    setIncludeCrashDumps(true);
    setCrashDumpScope('follow');
    setIncludeToysLogs(false);
    setIncludeSystemHardware(true);
    setIncludeGameAndHotUpdate(true);
    setIncludeModDetailsAndConfigs(true);
    setIncludeWindowsCrashEvents(true);
    setIncludeProcessModules(true);
    setLogDestination('desktop');
  }, [logExportOpen]);

  const followCrashDumpCount =
    logScope === 'all'
      ? (logExportPreview?.totalCrashDumpCount ?? 0)
      : logScope === 'recent'
        ? (logExportPreview?.recentCrashDumpCounts?.[String(logRecentCount)] ?? 0)
        : (logExportPreview?.todayCrashDumpCount ?? 0);
  const followCrashDumpBytes =
    logScope === 'all'
      ? (logExportPreview?.totalCrashDumpBytes ?? 0)
      : logScope === 'recent'
        ? (logExportPreview?.recentCrashDumpBytes?.[String(logRecentCount)] ?? 0)
        : (logExportPreview?.todayCrashDumpBytes ?? 0);

  const scopedCrashDumpCount =
    crashDumpScope === 'all'
      ? (logExportPreview?.totalCrashDumpCount ?? 0)
      : crashDumpScope === 'latest3'
        ? (logExportPreview?.latest3CrashDumpCount ?? 0)
        : followCrashDumpCount;
  const scopedCrashDumpBytes =
    crashDumpScope === 'all'
      ? (logExportPreview?.totalCrashDumpBytes ?? 0)
      : crashDumpScope === 'latest3'
        ? (logExportPreview?.latest3CrashDumpBytes ?? 0)
        : followCrashDumpBytes;

  const handleExportLogsSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (logExportPending) return;
    setLogExportPending(true);
    post({
      type: 'modLogExport',
      scope: logScope,
      recentCount: logRecentCount,
      includePlayerLog,
      includeCrashDumps,
      crashDumpScope,
      includeToysLogs,
      includeSystemHardware,
      includeGameAndHotUpdate,
      includeModDetailsAndConfigs,
      includeWindowsCrashEvents,
      includeProcessModules,
      destination: logDestination,
    });
  };

  // Local editable form state for Loader Config + Boot Overlay
  const [cfgState, setCfgState] = useState<Record<string, unknown>>({});
  const [bootState, setBootState] = useState<Record<string, unknown>>({});

  useEffect(() => {
    if (!loaderConfigModal) return;
    setCfgState({ ...loaderConfigModal.config });
    setBootState({ ...BOOT_OVERLAY_DEFAULTS, ...loaderConfigModal.bootOverlay });
  }, [loaderConfigModal]);

  // Local editable fields state for Mod Config + key capture index
  const [modFields, setModFields] = useState<ModConfigField[]>([]);
  const [capturingIdx, setCapturingIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!modConfigModal) {
      setCapturingIdx(null);
      return;
    }
    setModFields(modConfigModal.fields.map((f) => ({ ...f })));
    setCapturingIdx(null);
  }, [modConfigModal]);

  const handleCaptureKey = useCallback(
    (name: string) => {
      setModFields((prev) =>
        prev.map((f, i) => (i === capturingIdx ? { ...f, stringValue: name } : f)),
      );
      setCapturingIdx(null);
      showToast(`已设为 ${name}`);
    },
    [capturingIdx, showToast],
  );

  const handleCancelCapture = useCallback(() => {
    setCapturingIdx(null);
    showToast(ts('取消'));
  }, [showToast, ts]);

  const handleUnsupportedKey = useCallback(() => showToast(ts('这个键不支持，请换一个')), [showToast, ts]);
  const handleUnsupportedMouse = useCallback(
    () => showToast(ts('这个鼠标键不支持，请换一个')),
    [showToast, ts],
  );

  useUnityKeyCapture(capturingIdx !== null, {
    onCapture: handleCaptureKey,
    onCancel: handleCancelCapture,
    onUnsupportedKey: handleUnsupportedKey,
    onUnsupportedMouse: handleUnsupportedMouse,
  });

  // Package import local state
  const [pkgPath, setPkgPath] = useState('');
  const [pkgOverwrite, setPkgOverwrite] = useState(false);
  const [pkgDowngrade, setPkgDowngrade] = useState(false);
  const [pkgValidation, setPkgValidation] = useState('');

  useEffect(() => {
    if (packagePickedPath) {
      setPkgPath(packagePickedPath);
      setPkgValidation(ts('文件已选择，确认上方安装说明后点击「确认并导入」。'));
    }
  }, [packagePickedPath, ts]);

  useEffect(() => {
    if (packageImportOpen) {
      setPkgPath('');
      setPkgOverwrite(false);
      setPkgDowngrade(false);
      setPkgValidation('');
    }
  }, [packageImportOpen]);

  const handleSaveLoaderConfig = () => {
    const speed = Number(cfgState.speedhackBaseSpeed ?? 1);
    if (!(speed >= 1 && speed <= 100)) {
      showToast(ts('启动时基础倍速必须在 1.0 ~ 100 之间（1.0 = 正常速度，不支持减速）'));
      return;
    }
    const wd = Number(cfgState.nativeWatchdogTimeoutSec ?? 30);
    if (!(wd >= 1 && wd <= 3600)) {
      showToast(ts('卡死判定时间必须在 1 ~ 3600 秒之间'));
      return;
    }
    const dbg = Number(cfgState.debugWaitTimeoutSec ?? 30);
    if (!(dbg >= 1 && dbg <= 3600)) {
      showToast(ts('等待调试器超时必须在 1 ~ 3600 秒之间'));
      return;
    }
    const updTimeout = Number(cfgState.updateCheckTimeoutSec ?? 8);
    if (!(updTimeout >= 2 && updTimeout <= 60)) {
      showToast(ts('更新检查请求超时必须在 2 ~ 60 秒之间'));
      return;
    }

    const bootRanges: Array<[string, string, number, number]> = [
      ['autoEnterHoldSeconds', '自动进入前的停留时间', 0, 5],
      ['backgroundOpacity', '背景不透明度', 0, 1],
      ['timelineRows', '时间轴行数', 3, 14],
      ['rowSpacing', '时间轴行距', 40, 160],
      ['bannerHeight', '底部横幅高度', 40, 240],
      ['mascotHeightPx', '角色显示高度', 64, 640],
      ['mascotSpeed', '走路播放速度', 0.25, 2],
      ['mascotLoadTimeoutMs', '候选动画加载超时', 500, 10000],
      ['mascotMaxAttempts', '最大尝试次数', 1, 6],
      ['mascotAvoidRecentCount', '避重角色数', 0, 50],
      ['mascotFadeSeconds', '角色淡入时长', 0, 2],
    ];
    for (const [k, label, min, max] of bootRanges) {
      const v = Number(bootState[k]);
      if (!(v >= min && v <= max)) {
        showToast(`${label}必须在 ${min} ~ ${max} 之间`);
        return;
      }
    }
    for (const [k, label] of [
      ['backgroundColor', '背景色'],
      ['bannerColor', '底部横幅底色'],
      ['progressColor', '进度条填充色'],
      ['accentColor', '强调色'],
    ] as const) {
      const v = String(bootState[k] ?? '').trim();
      if (v && !/^#?[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(v)) {
        showToast(`${label}必须是 #RRGGBB 或 #RRGGBBAA`);
        return;
      }
    }

    const rawMode = String(bootState.mascotMode ?? 'random').trim().toLowerCase();
    const outConfig = {
      ...cfgState,
      speedhackBaseSpeed: speed,
      nativeWatchdogTimeoutSec: wd,
      debugWaitTimeoutSec: dbg,
      updateCheckTimeoutSec: updTimeout || 8,
      updateCheckMirror: String(cfgState.updateCheckMirror || 'auto'),
      profileWindowTitle: cfgState.profileWindowTitle === true || cfgState.profileWindowTitle === 'true',
    };
    const outBoot = {
      ...bootState,
      timelineRows: Math.round(Number(bootState.timelineRows)),
      mascotMode: rawMode === 'fixed' || rawMode === 'off' ? rawMode : 'random',
      mascotLoadTimeoutMs: Math.round(Number(bootState.mascotLoadTimeoutMs)),
      mascotMaxAttempts: Math.round(Number(bootState.mascotMaxAttempts)),
      mascotAvoidRecentCount: Math.round(Number(bootState.mascotAvoidRecentCount)),
    };

    post({ type: 'modSaveLoaderConfig', config: outConfig, bootOverlay: outBoot });
    setLoaderConfigModal(null);
  };

  const renderCfgBool = (
    state: Record<string, unknown>,
    setter: (fn: (prev: Record<string, unknown>) => Record<string, unknown>) => void,
    key: string,
    label: string,
  ) => (
    <label key={key} className={`${styles.cfgRow} ${styles.cfgCheck}`}>
      <input
        type="checkbox"
        checked={Boolean(state[key])}
        onChange={(e) => setter((prev) => ({ ...prev, [key]: e.target.checked }))}
      />
      <span>{label}</span>
    </label>
  );

  const renderCfgInput = (
    state: Record<string, unknown>,
    setter: (fn: (prev: Record<string, unknown>) => Record<string, unknown>) => void,
    key: string,
    label: string,
    kind: 'text' | 'number' | 'readonly',
    attrs?: { min?: number; max?: number; step?: number },
  ) => (
    <label key={key} className={styles.cfgRow}>
      <span className={styles.cfgLabel}>{label}</span>
      <input
        type={kind === 'number' ? 'number' : 'text'}
        readOnly={kind === 'readonly'}
        min={attrs?.min}
        max={attrs?.max}
        step={attrs?.step}
        value={String(state[key] ?? '')}
        onChange={(e) =>
          setter((prev) => ({
            ...prev,
            [key]: kind === 'number' ? e.target.value : e.target.value,
          }))
        }
      />
    </label>
  );

  const dismissDowngrade = (allow: boolean) => {
    setDowngradeConfirmPackages(null);
    post({ type: 'modImportConfirmAnswer', allow });
  };

  return (
    <>
      {/* 1. Loader Settings & Boot Overlay Modal */}
      <Dialog
        open={Boolean(loaderConfigModal)}
        onClose={() => setLoaderConfigModal(null)}
        closedby="any"
        size="wide"
        label={ts('加载器设置')}
      >
        <div className="v2-modal-head">
          <b>{ts('加载器设置')}</b>
          <button
            type="button"
            className="v2-icon-btn"
            onClick={() => setLoaderConfigModal(null)}
            aria-label={ts('关闭')}
          >
            <CloseIcon />
          </button>
        </div>
        <div className={styles.cfgForm}>
          {renderCfgBool(cfgState, setCfgState, 'enabled', ts('启用加载器'))}
          {renderCfgInput(
            cfgState,
            setCfgState,
            'speedhackBaseSpeed',
            ts('启动时基础倍速（1.0 = 正常；2.0 = 全程 2 倍速；也可留 1.0 由游戏内热键变速。不支持减速，最小 1.0）'),
            'number',
            { min: 1, max: 100, step: 0.1 },
          )}
          {renderCfgBool(
            cfgState,
            setCfgState,
            'speedControlEnabled',
            ts('允许游戏内热键变速（Delete 在 1.0x 与刚才的倍率之间切换，Alt+= / Alt+- 调倍率）'),
          )}
          {renderCfgBool(cfgState, setCfgState, 'consoleEnabled', ts('显示控制台窗口（模组日志）'))}
          {renderCfgBool(cfgState, setCfgState, 'consoleTopmost', ts('控制台窗口置顶'))}
          {renderCfgBool(
            cfgState,
            setCfgState,
            'debugShell',
            ts('控制台命令输入（CesiumLoader Debug Shell，输入 help 查看命令）'),
          )}
          {renderCfgBool(cfgState, setCfgState, 'forwardActivityLog', ts('把模组日志转发到控制台'))}
          {renderCfgBool(
            cfgState,
            setCfgState,
            'updateCheckEnabled',
            ts('每次启动游戏时自动检查加载器更新（发现新版本会在游戏内提示；关掉就不联网检查）'),
          )}
          {renderCfgBool(
            cfgState,
            setCfgState,
            'steamBypassEnabled',
            ts('不装 Steam 也能启动游戏（首页「启动方式」把这一套三个开关一起开 / 关）'),
          )}
          {renderCfgBool(
            cfgState,
            setCfgState,
            'tapTapBypassEnabled',
            ts('TapTap 自杀门绕过（首页「启动方式」绕过 TapTap 启动，TapTap 版专用）'),
          )}

          <details className={styles.cfgAdvanced} open>
            <summary>{ts('加载界面（加载动画 · 外观）')}</summary>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6 }}>
              <div className={styles.cfgSection}>{ts('加载界面（全屏加载遮罩 · boot-overlay.json）')}</div>
              {renderCfgBool(
                bootState,
                setBootState,
                'enabled',
                ts('显示加载界面（关闭后不覆盖画面，模组照常加载；排障也可用环境变量 CESIUM_BOOT_OVERLAY=0）'),
              )}
              {renderCfgBool(
                bootState,
                setBootState,
                'waitForClick',
                ts('加载完成后等待点击「进入游戏」（关闭 = 自动进入游戏）'),
              )}
              {renderCfgInput(
                bootState,
                setBootState,
                'autoEnterHoldSeconds',
                ts('自动进入前在完成画面停留的秒数（仅关闭「等待点击」时生效，0 ~ 5）'),
                'number',
                { min: 0, max: 5, step: 0.05 },
              )}
              {renderCfgInput(
                bootState,
                setBootState,
                'backgroundOpacity',
                ts('背景不透明度 0 ~ 1（只影响背景色块，不影响文字与时间轴；0 = 完全透出游戏画面）'),
                'number',
                { min: 0, max: 1, step: 0.05 },
              )}
              {renderCfgInput(bootState, setBootState, 'backgroundColor', ts('背景色（#RRGGBB；透明度以上面的「背景不透明度」为准）'), 'text')}
              {renderCfgInput(bootState, setBootState, 'bannerColor', ts('底部横幅底色（#RRGGBB）'), 'text')}
              {renderCfgInput(bootState, setBootState, 'progressColor', ts('进度条填充色（#RRGGBB）'), 'text')}
              {renderCfgInput(bootState, setBootState, 'accentColor', ts('时间轴与边框强调色（#RRGGBB）'), 'text')}
              {renderCfgInput(bootState, setBootState, 'timelineRows', ts('时间轴同时显示的行数（3 ~ 14）'), 'number', { min: 3, max: 14, step: 1 })}
              {renderCfgInput(bootState, setBootState, 'rowSpacing', ts('时间轴行距（像素，40 ~ 160）'), 'number', { min: 40, max: 160, step: 1 })}
              {renderCfgInput(bootState, setBootState, 'bannerHeight', ts('底部横幅高度（像素，40 ~ 240；重启游戏生效）'), 'number', { min: 40, max: 240, step: 1 })}
              {renderCfgInput(bootState, setBootState, 'enterText', ts('「进入游戏」按钮文案'), 'text')}
              {renderCfgInput(bootState, setBootState, 'quitText', ts('「退出」按钮文案'), 'text')}
              {renderCfgInput(bootState, setBootState, 'enterKeys', ts('确认进入的快捷键（逗号分隔：Enter / KeypadEnter / Space）'), 'text')}
              {renderCfgBool(bootState, setBootState, 'mascotEnabled', ts('显示进度条上的角色走路动画'))}
              {renderCfgInput(bootState, setBootState, 'mascotMode', ts('角色抽取：random = 每次启动从所有角色皮肤随机一个；fixed = 固定下面的动画键；off = 不显示'), 'text')}
              {renderCfgInput(bootState, setBootState, 'mascotKey', ts('fixed 模式使用的动画键（如 Hero107_04_Walk_PC，留空 = 官方默认角色）'), 'text')}
              {renderCfgInput(bootState, setBootState, 'mascotHeightPx', ts('角色显示高度（像素，64 ~ 640）'), 'number', { min: 64, max: 640, step: 1 })}
              {renderCfgBool(bootState, setBootState, 'mascotFlip', ts('水平镜像（原生走路精灵默认朝左，勾选后朝右行进）'))}
              {renderCfgInput(bootState, setBootState, 'mascotSpeed', ts('走路播放速度倍率（0.25 ~ 2）'), 'number', { min: 0.25, max: 2, step: 0.05 })}
              {renderCfgInput(bootState, setBootState, 'mascotLoadTimeoutMs', ts('单个候选动画加载超时（毫秒，500 ~ 10000）'), 'number', { min: 500, max: 10000, step: 100 })}
              {renderCfgInput(bootState, setBootState, 'mascotMaxAttempts', ts('最多尝试几个候选（1 ~ 6；全部失败回退官方默认角色）'), 'number', { min: 1, max: 6, step: 1 })}
              {renderCfgInput(bootState, setBootState, 'mascotAvoidRecentCount', ts('避开最近抽到过的角色数（0 ~ 50；0 = 不避重）'), 'number', { min: 0, max: 50, step: 1 })}
              {renderCfgInput(bootState, setBootState, 'mascotFadeSeconds', ts('角色淡入时长（秒，0 ~ 2）'), 'number', { min: 0, max: 2, step: 0.05 })}
              <label className={styles.cfgRow}>
                <span className={styles.cfgLabel}>{ts('配置文件路径')}</span>
                <input
                  type="text"
                  readOnly
                  value={loaderConfigModal?.bootOverlayPath || ts('（尚未生成，首次启动游戏时创建）')}
                />
              </label>
            </div>
          </details>

          <details className={styles.cfgAdvanced}>
            <summary>{ts('高级选项（排查 · 转储与看门狗 · Steam 绕过细节 · 引导 · 超时）')}</summary>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6 }}>
              <div className={styles.cfgSection}>{ts('排查 · 崩溃转储与卡死看门狗 —— 平时保持默认，遇到崩溃 / 卡死再打开')}</div>
              {renderCfgBool(cfgState, setCfgState, 'crashDumpEnabled', ts('崩溃转储（加载器目录 crash\\ 下生成 <会话>.dmp + 同名 .txt，可用 Visual Studio 打开看线程栈）'))}
              {renderCfgBool(cfgState, setCfgState, 'crashDumpFullMemory', ts('转储包含完整内存 —— 文件可达数 GB、写出时游戏停顿更久，只在需要看托管堆 / 局部变量时开'))}
              {renderCfgBool(cfgState, setCfgState, 'nativeWatchdogEnabled', ts('卡死看门狗（主线程长时间不响应时自动写 crash\\hang-<会话>.dmp；平时有轻微开销）'))}
              {renderCfgInput(cfgState, setCfgState, 'nativeWatchdogTimeoutSec', ts('卡死判定时间（秒，1 ~ 3600，建议 20 ~ 60）'), 'number', { min: 1, max: 3600 })}
              {renderCfgInput(cfgState, setCfgState, 'logLevel', ts('日志级别（inherit = 跟随环境变量 / Debug / Info / Warn / Error / Fatal；Debug 会写出大量每帧日志）'), 'text')}
              {renderCfgBool(cfgState, setCfgState, 'debugWaitForDebugger', ts('启动时等待调试器接入（开发用：没接调试器会一直等到超时，普通玩家保持关闭）'))}
              {renderCfgInput(cfgState, setCfgState, 'debugWaitTimeoutSec', ts('等待调试器超时（秒，1 ~ 3600）'), 'number', { min: 1, max: 3600 })}

              <div className={styles.cfgSection}>{ts('原生通道（回合置前 / 自定义音效与 BGM，关掉只影响用到它们的 mod）')}</div>
              {renderCfgBool(cfgState, setCfgState, 'windowControlEnabled', ts('窗口置前文件通道'))}
              {renderCfgBool(cfgState, setCfgState, 'audioControlEnabled', ts('原生音频控制通道（UDP + 加载器 audio 目录）'))}

              <div className={styles.cfgSection}>{ts('Steam 绕过细节 —— 要从 Steam 启动并使用真大厅，这三个开关必须全部关闭')}</div>
              {renderCfgBool(cfgState, setCfgState, 'steamBypassRestartCheck', ts('附加保险：忽略 Steam 的“请从 Steam 启动”重启请求'))}
              {renderCfgBool(cfgState, setCfgState, 'steamBypassMatchmaking', ts('修复点“创建 / 加入房间”没反应（大厅匹配改为直接返回空结果）'))}
              {renderCfgBool(cfgState, setCfgState, 'steamBypassLobbyQuery', ts('修复退房 / 被踢时报错（房间列表查询返回空列表）'))}
              {renderCfgBool(cfgState, setCfgState, 'steamBypassLobbyHasValue', ts('阶段3 兜底（实测已作废、hook 从未命中；保持开启即可）'))}
              {renderCfgInput(cfgState, setCfgState, 'steamBypassTaskCtorMode', ts('Task 构造方式（auto / direct / invoke，一般保持 auto）'), 'text')}
              {renderCfgBool(cfgState, setCfgState, 'steamBypassLobbyMethods', ts('方案B 备用安全网 —— 实测开启会导致游戏启动崩溃（0xC0000005），请保持关闭'))}

              <div className={styles.cfgSection}>{ts('TapTap 绕过细节')}</div>
              {renderCfgBool(cfgState, setCfgState, 'tapTapBypassRestartCheck', ts('附加保险：忽略 TapTap 重启请求（TapSDK_RestartAppIfNecessary 恒返回 0）'))}
              {renderCfgBool(cfgState, setCfgState, 'tapTapBypassLogin', ts('TapTap 登录 stub（预留开关）'))}

              <div className={styles.cfgSection}>{ts('引导与超时（一般不用改）')}</div>
              {renderCfgBool(cfgState, setCfgState, 'useManagedBootstrap', ts('使用托管引导（实验性，一般保持关闭）'))}
              {renderCfgInput(cfgState, setCfgState, 'gameAssemblyTimeoutSec', ts('等待 GameAssembly.dll 秒数'), 'number', { min: 1, max: 600 })}
              {renderCfgInput(cfgState, setCfgState, 'domainTimeoutSec', ts('等待托管域初始化秒数'), 'number', { min: 1, max: 600 })}
              {renderCfgInput(cfgState, setCfgState, 'hybridclrTimeoutSec', ts('等待 HybridCLR 热更秒数'), 'number', { min: 1, max: 600 })}
              {renderCfgInput(cfgState, setCfgState, 'bootstrapAssembly', ts('托管引导程序集'), 'text')}
              {renderCfgInput(cfgState, setCfgState, 'bootstrapType', ts('引导类型'), 'text')}
              {renderCfgInput(cfgState, setCfgState, 'bootstrapMethod', ts('引导方法'), 'text')}
              {renderCfgInput(cfgState, setCfgState, 'sdkVersion', ts('SDK 版本（只读，随包更新）'), 'readonly')}
            </div>
          </details>

          <div className={styles.cfgHint}>
            {ts('加载界面外观与不透明度保存后立即生效，其余（横幅高度、行距等布局）重启游戏生效；日常只需要改「启用加载器」或「启动时基础倍速」。')}
          </div>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={() => setLoaderConfigModal(null)}>
            {ts('取消')}
          </button>
          <button type="button" className="v2-btn primary" onClick={handleSaveLoaderConfig}>
            {ts('保存设置')}
          </button>
        </div>
      </Dialog>

      {/* 2. Mod Config Fields Modal */}
      <Dialog
        open={Boolean(modConfigModal)}
        onClose={() => setModConfigModal(null)}
        closedby={capturingIdx !== null ? 'none' : 'any'}
        size="wide"
        label={modConfigModal ? `配置 · ${modConfigModal.fileName}` : ts('模组配置')}
      >
        <div className="v2-modal-head">
          <b>{modConfigModal ? `配置 · ${modConfigModal.fileName}` : ts('模组配置')}</b>
          <button
            type="button"
            className="v2-icon-btn"
            onClick={() => setModConfigModal(null)}
            aria-label={ts('关闭')}
          >
            <CloseIcon />
          </button>
        </div>
        <div className={styles.cfgForm}>
          <div className={styles.cfgHint}>
            配置保存在{' '}
            <b>mods\{modConfigModal?.fileName.replace(/\.dll$/i, '')}\config.json</b>
            （与 mod 的 dll 同目录，由 mod 的 SdkConfig 读写；重启游戏后生效）。勾选框 = 开关，数字框 = 数值，文本框 = 文字；
            <b>按键按钮</b> = 点一下再按要绑的键（键盘任意键或鼠标左/右/中键、侧键，Esc 取消）。
          </div>

          {modFields.length === 0 ? (
            <div className={styles.cfgHint}>
              还没有配置文件（mods\{modConfigModal?.fileName.replace(/\.dll$/i, '')}\config.json）。保存后将创建。
            </div>
          ) : (
            modFields.map((f, idx) => {
              const labelNode = (suffix = '') =>
                f.comment ? (
                  <span className={styles.cfgLabel}>
                    <span className={styles.cfgComment}>{f.comment}</span>
                    <span className={styles.cfgFieldKey}>
                      （{f.name}
                      {suffix}）
                    </span>
                  </span>
                ) : (
                  <span className={styles.cfgLabel}>
                    {f.name}
                    {suffix}
                  </span>
                );

              if (f.kind === 'bool') {
                return (
                  <label key={f.name} className={`${styles.cfgRow} ${styles.cfgCheck}${f.comment ? ` ${styles.cfgDescribed}` : ''}`}>
                    <input
                      type="checkbox"
                      checked={Boolean(f.boolValue)}
                      onChange={(e) =>
                        setModFields((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, boolValue: e.target.checked } : item,
                          ),
                        )
                      }
                    />
                    {labelNode()}
                  </label>
                );
              }
              if (f.kind === 'number') {
                return (
                  <label key={f.name} className={`${styles.cfgRow}${f.comment ? ` ${styles.cfgDescribed}` : ''}`}>
                    {labelNode()}
                    <NumberInput
                      step="any"
                      value={f.numberValue ?? 0}
                      onValueChange={(numberValue) =>
                        setModFields((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, numberValue } : item)),
                        )
                      }
                    />
                  </label>
                );
              }
              if (f.kind === 'key') {
                const isCapturing = capturingIdx === idx;
                return (
                  <div key={f.name} className={`${styles.cfgRow} ${styles.cfgKey}${f.comment ? ` ${styles.cfgDescribed}` : ''}`}>
                    {labelNode()}
                    <KeyBindButton
                      value={f.stringValue ?? ''}
                      capturing={isCapturing}
                      title={ts('点一下，再按下要绑的键（支持鼠标左/右/中键与侧键；Esc 取消）')}
                      captureText={ts('按下按键…（Esc 取消）')}
                      emptyText={ts('未设置（用 mod 默认）')}
                      clearTitle={ts('清空（让 mod 用它自己的默认键）')}
                      onToggleCapture={() => setCapturingIdx(isCapturing ? null : idx)}
                      onClear={() =>
                        setModFields((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, stringValue: '' } : item)),
                        )
                      }
                    />
                  </div>
                );
              }
              return (
                <label key={f.name} className={`${styles.cfgRow}${f.comment ? ` ${styles.cfgDescribed}` : ''}`}>
                  {labelNode(f.kind === 'other' ? ' · JSON' : '')}
                  <input
                    type="text"
                    value={f.stringValue ?? ''}
                    onChange={(e) =>
                      setModFields((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, stringValue: e.target.value } : item,
                        ),
                      )
                    }
                  />
                </label>
              );
            })
          )}
        </div>
        <div className="v2-modal-foot">
          <button
            type="button"
            className="v2-btn line"
            title={ts('高级：用系统默认编辑器直接改 JSON')}
            onClick={() => {
              const fn = modConfigModal?.fileName;
              setModConfigModal(null);
              if (fn) post({ type: 'modOpenConfigRaw', fileName: fn });
            }}
          >
            {ts('高级编辑…')}
          </button>
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={() => setModConfigModal(null)}>
            {ts('取消')}
          </button>
          <button
            type="button"
            className="v2-btn primary"
            onClick={() => {
              if (!modConfigModal) return;
              const out = modFields.map((f) => {
                if (f.kind === 'bool') return { name: f.name, kind: 'bool', boolValue: Boolean(f.boolValue) };
                if (f.kind === 'number') return { name: f.name, kind: 'number', numberValue: Number(f.numberValue) };
                if (f.kind === 'key') return { name: f.name, kind: 'string', stringValue: f.stringValue ?? '' };
                if (f.kind === 'other') return { name: f.name, kind: 'other', stringValue: f.stringValue ?? '' };
                return { name: f.name, kind: 'string', stringValue: f.stringValue ?? '' };
              });
              post({ type: 'modSaveConfigFields', fileName: modConfigModal.fileName, fields: out });
              setModConfigModal(null);
            }}
          >
            {ts('保存配置')}
          </button>
        </div>
      </Dialog>

      {/* 3. Rollback Versions Modal */}
      <Dialog
        open={Boolean(rollbackVersionsModal)}
        onClose={() => setRollbackVersionsModal(null)}
        closedby="any"
        size="narrow"
        label={ts('回滚加载器版本')}
      >
        <div className="v2-modal-head">
          <b>{ts('回滚加载器版本')}</b>
          <button
            type="button"
            className="v2-icon-btn"
            onClick={() => setRollbackVersionsModal(null)}
            aria-label={ts('关闭')}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="v2-modal-body">
          <div style={{ padding: '4px 0' }}>
            {(rollbackVersionsModal ?? []).length ? (
              rollbackVersionsModal!.map((v) => {
                const can = v.packageAvailable && !v.current;
                return (
                  <div key={v.version} className="v2-row">
                    <span className="k">
                      v{v.version}{' '}
                      {v.current ? (
                        <span className="v2-tag blue">{ts('当前')}</span>
                      ) : !v.packageAvailable ? (
                        <span className="v2-tag" title={ts('安装历史里只留下了加载器 DLL，没有完整发布包')}>
                          {ts('缺少发布包')}
                        </span>
                      ) : null}
                    </span>
                    <span className="v v2-muted">{fmtWhen(v.timeUtc)}</span>
                    <button
                      type="button"
                      className="v2-btn line"
                      disabled={!can}
                      title={
                        v.current
                          ? ts('当前已经是这个版本')
                          : v.packageAvailable
                            ? ts('用安装历史里的发布包整包回滚')
                            : ts('没有完整发布包，无法整包回滚')
                      }
                      onClick={() => {
                        setRollbackVersionsModal(null);
                        const runRollback = () => post({ type: 'modRollbackApply', version: v.version });
                        if (modStatus?.status?.gameRunning) {
                          setGameRunningWarning({
                            actionLabel: `回滚到 v${v.version}`,
                            onRetry: runRollback,
                          });
                          return;
                        }
                        openConfirmDelete({
                          title: `回滚到 v${v.version}？`,
                          lines: [
                            ts('用安装历史里的发布包重新安装加载器、SDK 与内置模组'),
                            ts('你的模组配置和停用状态会保留'),
                            ts('重启游戏后生效'),
                          ],
                          okLabel: ts('回滚'),
                          onConfirm: runRollback,
                        });
                      }}
                    >
                      {ts('回滚')}
                    </button>
                  </div>
                );
              })
            ) : (
              <div className="v2-empty">{ts('安装历史里没有可回滚的版本。')}</div>
            )}
          </div>
          <p className="v2-muted" style={{ margin: '10px 0 0', fontSize: 12, lineHeight: 1.6 }}>
            {ts('回滚会用当时那份发布包重新安装加载器、SDK 与内置模组，保留你的模组配置和停用状态。安装历史按「最近 20 次 / 30 天」保留。')}
          </p>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button
            type="button"
            className="v2-btn ghost"
            onClick={() => setRollbackVersionsModal(null)}
          >
            {ts('关闭')}
          </button>
        </div>
      </Dialog>

      {/* 4. Package Import Modal */}
      <Dialog
        open={packageImportOpen}
        onClose={closePackageImport}
        closedby={packageImportPending ? 'none' : 'any'}
        size="narrow"
        label={ts('导入发布包')}
      >
        <div className="v2-modal-head">
          <b>{ts('导入发布包')}</b>
          <button
            type="button"
            className="v2-icon-btn"
            disabled={packageImportPending}
            onClick={closePackageImport}
            aria-label={ts('关闭')}
          >
            <CloseIcon />
          </button>
        </div>
        <div className={styles.cfgForm}>
          <p className={styles.cfgHint} style={{ margin: 0 }}>
            {ts('加载器发布 ZIP 将一起安装加载器、SDK、bootstrap 和包内模组，保留已有加载器配置。仅使用可信的官方发布文件，重启游戏后生效。')}
          </p>
          <label className={styles.cfgRow}>
            <span className={styles.cfgLabel}>{ts('发布包完整路径')}</span>
            <input
              type="text"
              readOnly={packageImportPending}
              placeholder={ts('选择发布包或粘贴完整路径')}
              autoComplete="off"
              value={pkgPath}
              onChange={(e) => setPkgPath(e.target.value)}
            />
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="v2-btn line"
              disabled={packageImportPending}
              onClick={() => post({ type: 'modPickPackageFile' })}
            >
              {ts('选择文件…')}
            </button>
          </div>
          <p className={styles.cfgHint} style={{ margin: 0 }}>
            {ts('选择文件后，点击「确认并导入」才会安装。SDK 工具包或单独 SDK DLL 仅更新 SDK。')}
          </p>
          <label className={styles.utilCheckRow}>
            <input
              type="checkbox"
              checked={pkgOverwrite}
              onChange={(e) => setPkgOverwrite(e.target.checked)}
            />
            {ts('允许覆盖不属于本工具的 version.dll')}
          </label>
          <label className={styles.utilCheckRow}>
            <input
              type="checkbox"
              checked={pkgDowngrade}
              onChange={(e) => setPkgDowngrade(e.target.checked)}
            />
            {ts('允许安装较旧版本（降级）')}
          </label>
          <div className={styles.cfgHint} role="status" aria-live="polite">
            {packageImportResult?.message || pkgValidation}
          </div>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button
            type="button"
            className="v2-btn ghost"
            disabled={packageImportPending}
            onClick={closePackageImport}
          >
            {packageImportResult ? ts('关闭') : ts('取消')}
          </button>
          <button
            type="button"
            className="v2-btn primary"
            disabled={packageImportPending}
            onClick={() => {
              const clean = pkgPath.trim().replace(/^"|"$/g, '');
              if (!clean) {
                setPkgValidation(ts('请选择发布包或粘贴完整路径。'));
                return;
              }
              const runImport = () => {
                setPkgValidation(ts('正在校验并安装发布包…'));
                setPackageImportPending(true);
                post({
                  type: 'modImportPackage',
                  path: clean,
                  overwriteDll: pkgOverwrite,
                  allowDowngrade: pkgDowngrade,
                });
              };
              const confirmNonAstralAndImport = () => {
                const statusInner = modStatus?.status ?? null;
                const activeGame =
                  gameProfiles?.profiles?.find(
                    (p) =>
                      (statusInner?.gameDirectory &&
                        (p.directory || '').toLowerCase() === statusInner.gameDirectory.toLowerCase()) ||
                      p.active ||
                      p.id === gameProfiles?.activeId,
                  ) ?? null;
                const warning = getNonAstralGameWarning(statusInner, activeGame);
                if (!warning) {
                  runImport();
                  return;
                }
                openConfirmDelete({
                  title: ts('这个目录看起来不是吉星派对，还要继续吗？'),
                  lines: [
                    warning.reason,
                    `加载器会写进：${warning.directory}`,
                    ts(warning.detail),
                  ],
                  okLabel: ts('仍然继续'),
                  onConfirm: runImport,
                });
              };
              if (modStatus?.status?.gameRunning) {
                setGameRunningWarning({
                  actionLabel: ts('导入发布包'),
                  onRetry: confirmNonAstralAndImport,
                });
                return;
              }
              confirmNonAstralAndImport();
            }}
          >
            {packageImportPending
              ? ts('导入中…')
              : packageImportResult
                ? packageImportResult.success
                  ? ts('再次导入')
                  : ts('重试导入')
                : ts('确认并导入')}
          </button>
        </div>
      </Dialog>

      {/* 5. Downgrade Confirm Modal */}
      <Dialog
        open={Boolean(downgradeConfirmPackages)}
        onClose={() => dismissDowngrade(false)}
        closedby="closerequest"
        size="narrow"
        label={ts('检测到版本降级')}
      >
        <div className="v2-modal-head">
          <b>{ts('检测到版本降级')}</b>
          <button
            type="button"
            className="v2-icon-btn"
            onClick={() => dismissDowngrade(false)}
            aria-label={ts('关闭')}
          >
            <CloseIcon />
          </button>
        </div>
        <div className={styles.cfgForm}>
          <p className={styles.cfgHint} style={{ margin: 0 }}>
            {ts('下面这些模组，包里的版本比游戏目录里已装的更旧：')}
          </p>
          <ul className={styles.cfgList}>
            {(downgradeConfirmPackages ?? []).map((pkg, idx) => (
              <li key={idx}>
                <b>{pkg.name}</b>
                <ul className={styles.cfgList}>
                  {pkg.mods.map((mod, mIdx) => (
                    <li key={mIdx}>
                      <b>{mod.name}</b>：已装 <code>v{mod.from}</code> → 包内 <code>v{mod.to}</code>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          <p className={styles.cfgHint} style={{ margin: 0 }}>
            继续导入会用包里的旧版本覆盖现有文件。玩家改过的 <code>config.json</code> 与「已禁用」状态仍会保留，
            被替换掉的旧文件会移入回收站（回收站不可用时保留原文件）。如果只是想升级，请改用更新的模组包。
          </p>
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={() => dismissDowngrade(false)}>
            {ts('取消')}
          </button>
          <button type="button" className="v2-btn danger-fill" onClick={() => dismissDowngrade(true)}>
            <RefreshIcon style={{ width: 14, height: 14 }} />
            {ts('仍然导入')}
          </button>
        </div>
      </Dialog>

      {/* 6. Export Logs Modal */}
      <Dialog
        open={logExportOpen}
        onClose={closeLogExport}
        closedby={logExportPending ? 'none' : 'any'}
        size="wide"
        className={styles.logExportDialog}
        labelledBy={logExportTitleId}
      >
        <div className="v2-modal-head">
          <h1 id={logExportTitleId} className={styles.v2ModalTitleHeading}>
            {ts('导出日志')}
          </h1>
          <button
            type="button"
            className="v2-icon-btn"
            disabled={logExportPending}
            onClick={closeLogExport}
            aria-label={ts('关闭')}
          >
            <CloseIcon />
          </button>
        </div>
        <form onSubmit={handleExportLogsSubmit}>
          <div className={`${styles.cfgForm} ${styles.logExportForm}`}>
            <div className={styles.logExportTopGrid}>
              <fieldset className={styles.logExportFieldset}>
                <legend>{ts('加载器日志范围')}</legend>
                <label className={`${styles.logExportOption}${logScope === 'today' ? ' on' : ''}`}>
                  <input
                    type="radio"
                    name="modLogScope"
                    value="today"
                    checked={logScope === 'today'}
                    onChange={() => setLogScope('today')}
                  />
                  <span className={styles.logExportOptionBody}>
                    <strong>{ts('今天（默认）')}</strong>
                    <small className="v2-muted">
                      {logExportLoading
                        ? ts('正在扫描日志目录…')
                        : `${logExportPreview?.todaySessions ?? 0} 次启动 · ${logExportPreview?.todayLoaderFiles ?? 0} 个文件`}
                    </small>
                  </span>
                </label>

                <label className={`${styles.logExportOption}${logScope === 'recent' ? ' on' : ''}`}>
                  <input
                    type="radio"
                    name="modLogScope"
                    value="recent"
                    checked={logScope === 'recent'}
                    onChange={() => setLogScope('recent')}
                  />
                  <span className={styles.logExportOptionBody}>
                    <span className={styles.logExportRecentRow}>
                      <strong>{ts('近几次启动')}</strong>
                      <select
                        name="modLogRecentCount"
                        className={`v2-select ${styles.logExportCountSelect}`}
                        aria-label={ts('选择最近启动次数')}
                        value={logRecentCount}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          setLogScope('recent');
                          setLogRecentCount(Number(e.target.value));
                        }}
                      >
                        {[1, 3, 5, 10].map((n) => (
                          <option key={n} value={n}>
                            最近 {n} 次启动
                          </option>
                        ))}
                      </select>
                    </span>
                    <small className="v2-muted">
                      {logExportLoading
                        ? ts('正在扫描日志目录…')
                        : `共 ${logExportPreview?.recentFileCounts?.[String(logRecentCount)] ?? 0} 个加载器日志文件（成对包含 loader 与 mod 日志）`}
                    </small>
                  </span>
                </label>

                <label className={`${styles.logExportOption}${logScope === 'all' ? ' on' : ''}`}>
                  <input
                    type="radio"
                    name="modLogScope"
                    value="all"
                    checked={logScope === 'all'}
                    onChange={() => setLogScope('all')}
                  />
                  <span className={styles.logExportOptionBody}>
                    <strong>{ts('所有日志')}</strong>
                    <small className="v2-muted">
                      {logExportLoading
                        ? ts('正在扫描日志目录…')
                        : `${logExportPreview?.totalSessions ?? 0} 次启动 · ${logExportPreview?.totalLoaderFiles ?? 0} 个文件`}
                    </small>
                  </span>
                </label>
              </fieldset>

              <fieldset className={styles.logExportFieldset}>
                <legend>{ts('ZIP 保存位置')}</legend>
                <label className={`${styles.logExportOption}${logDestination === 'desktop' ? ' on' : ''}`}>
                  <input
                    type="radio"
                    name="modLogDestination"
                    value="desktop"
                    checked={logDestination === 'desktop'}
                    onChange={() => setLogDestination('desktop')}
                  />
                  <span className={styles.logExportOptionBody}>
                    <strong>{ts('保存到桌面（默认）')}</strong>
                    <small className={`v2-muted ${styles.logExportPath}`}>
                      {logExportPreview?.desktopDirectory
                        ? `${logExportPreview.desktopDirectory}\\${logExportPreview.defaultFileName ?? 'AstralParty-Logs.zip'}`
                        : ts('桌面\\AstralParty-Logs-时间戳.zip')}
                    </small>
                  </span>
                </label>

                <label className={`${styles.logExportOption}${logDestination === 'browse' ? ' on' : ''}`}>
                  <input
                    type="radio"
                    name="modLogDestination"
                    value="browse"
                    checked={logDestination === 'browse'}
                    onChange={() => setLogDestination('browse')}
                  />
                  <span className={styles.logExportOptionBody}>
                    <strong>{ts('手动选择保存位置…')}</strong>
                    <small className="v2-muted">{ts('导出时弹出系统保存框自定义文件夹与文件名')}</small>
                  </span>
                </label>

                <div className={styles.logExportBundleNote}>
                  <strong>{ts('压缩包自动包含结构化数据与 AI 排障指引')}</strong>
                  <small className="v2-muted">
                    {ts('根目录会生成 diagnostics.json（仅写入下方勾选的类别）、export-info.txt 与 AGENTS.md（含仓库与市场下载入口，方便直接交给 AI 分析）。')}
                  </small>
                </div>
              </fieldset>
            </div>

            <fieldset className={styles.logExportFieldset}>
              <legend>{ts('诊断信息与附加日志（勾选即收集，取消勾选则完全不采集）')}</legend>
              <div className={styles.logExportChecksGrid}>
                <label className={`${styles.logExportCheck}${includeSystemHardware ? ' on' : ''}`}>
                  <input
                    type="checkbox"
                    name="includeSystemHardware"
                    checked={includeSystemHardware}
                    aria-describedby={`${descPrefix}-hw`}
                    onChange={(e) => setIncludeSystemHardware(e.target.checked)}
                  />
                  <span className={styles.logExportOptionBody}>
                    <span>
                      <strong>{ts('系统与硬件环境')}</strong>{' '}
                      <span className="v2-tag blue">{ts('脱敏')}</span>
                    </span>
                    <small id={`${descPrefix}-hw`} className="v2-muted">
                      {ts('收集 Windows 版本、CPU 型号与核心数、显卡型号/驱动版本/显存、物理与提交内存、分辨率/DPI、磁盘空间、系统代理地址（不含凭据）与兼容层标志。')}
                    </small>
                  </span>
                </label>

                <label className={`${styles.logExportCheck}${includeGameAndHotUpdate ? ' on' : ''}`}>
                  <input
                    type="checkbox"
                    name="includeGameAndHotUpdate"
                    checked={includeGameAndHotUpdate}
                    aria-describedby={`${descPrefix}-game`}
                    onChange={(e) => setIncludeGameAndHotUpdate(e.target.checked)}
                  />
                  <span className={styles.logExportOptionBody}>
                    <strong>{ts('游戏客户端与热更状态')}</strong>
                    <small id={`${descPrefix}-game`} className="v2-muted">
                      {ts('收集游戏目录与版本渠道、GameAssembly.dll 哈希、Addressables 热更 catalog 指纹、根目录可疑注入 DLL 检测及 ContentPatcher/皮肤清单。')}
                    </small>
                  </span>
                </label>

                <label className={`${styles.logExportCheck}${includeModDetailsAndConfigs ? ' on' : ''}`}>
                  <input
                    type="checkbox"
                    name="includeModDetailsAndConfigs"
                    checked={includeModDetailsAndConfigs}
                    aria-describedby={`${descPrefix}-mods`}
                    onChange={(e) => setIncludeModDetailsAndConfigs(e.target.checked)}
                  />
                  <span className={styles.logExportOptionBody}>
                    <span>
                      <strong>{ts('模组二进制指纹与脱敏配置')}</strong>{' '}
                      <span className="v2-tag blue">{ts('脱敏')}</span>
                    </span>
                    <small id={`${descPrefix}-mods`} className="v2-muted">
                      {ts('收集启用/停用模组的 DLL 哈希、PE 编译时间、引用的 AstralParty.Runtime / SDK 版本，以及自动脱敏的 config.json（绝不打包 account.json）。')}
                    </small>
                  </span>
                </label>

                <label className={`${styles.logExportCheck}${includeWindowsCrashEvents ? ' on' : ''}`}>
                  <input
                    type="checkbox"
                    name="includeWindowsCrashEvents"
                    checked={includeWindowsCrashEvents}
                    aria-describedby={`${descPrefix}-win`}
                    onChange={(e) => setIncludeWindowsCrashEvents(e.target.checked)}
                  />
                  <span className={styles.logExportOptionBody}>
                    <strong>{ts('Windows 崩溃事件与 WER 报告')}</strong>
                    <small id={`${descPrefix}-win`} className="v2-muted">
                      {ts('免管理员收集近 7 天游戏相关的系统事件日志（1000/1001/1002）、Windows 错误报告 Report.wer 摘要、本地 CrashDumps 清单与 Unity 临时崩溃日志。')}
                    </small>
                  </span>
                </label>

                <label className={`${styles.logExportCheck}${includeProcessModules ? ' on' : ''}`}>
                  <input
                    type="checkbox"
                    name="includeProcessModules"
                    checked={includeProcessModules}
                    aria-describedby={`${descPrefix}-proc`}
                    onChange={(e) => setIncludeProcessModules(e.target.checked)}
                  />
                  <span className={styles.logExportOptionBody}>
                    <strong>{ts('运行中游戏进程与第三方注入模块')}</strong>
                    <small id={`${descPrefix}-proc`} className="v2-muted">
                      {ts('若导出时游戏正在运行，枚举进程内非系统第三方 DLL（排查 RTSS/OBS/录屏/覆盖层/加速器/输入法冲突），并在开启 Debug Shell 时采集实时状态。')}
                    </small>
                  </span>
                </label>

                <label className={`${styles.logExportCheck}${includePlayerLog ? ' on' : ''}`}>
                  <input
                    type="checkbox"
                    name="includePlayerLog"
                    checked={includePlayerLog}
                    aria-describedby={`${descPrefix}-player`}
                    onChange={(e) => setIncludePlayerLog(e.target.checked)}
                  />
                  <span className={styles.logExportOptionBody}>
                    <span>
                      <strong>{ts('包含 LocalLow 游戏日志（Player.log）')}</strong>{' '}
                      {!logExportLoading && logExportPreview ? (
                        logExportPreview.hasPlayerLog || logExportPreview.hasPlayerPrevLog ? (
                          <span className="v2-tag blue">
                            已找到 {(logExportPreview.unityLogFiles ?? []).join('、')}
                          </span>
                        ) : (
                          <span className="v2-tag">{ts('未找到')}</span>
                        )
                      ) : null}
                    </span>
                    <small id={`${descPrefix}-player`} className={`v2-muted ${styles.logExportPath}`}>
                      {logExportPreview?.unityLogDirectory
                        ? logExportPreview.unityLogDirectory
                        : ts('自动识别国服（AstralParty_CN）、渠道服（吉星派对）与国际服目录')}
                    </small>
                  </span>
                </label>

                <div className={`${styles.logExportCheckCard}${includeCrashDumps ? ' on' : ''}`}>
                  <label className={styles.logExportCheckHead}>
                    <input
                      type="checkbox"
                      name="includeCrashDumps"
                      checked={includeCrashDumps}
                      aria-describedby={`${descPrefix}-dmp`}
                      onChange={(e) => setIncludeCrashDumps(e.target.checked)}
                    />
                    <span className={styles.logExportOptionBody}>
                      <span>
                        <strong>{ts('包含 crash 目录转储文件（.dmp）')}</strong>{' '}
                        {!logExportLoading && logExportPreview ? (
                          scopedCrashDumpCount > 0 ? (
                            <span className={`v2-tag${scopedCrashDumpBytes > 100 * 1024 * 1024 ? ' pink' : ' blue'}`}>
                              {scopedCrashDumpCount} 个 · {fmtSize(scopedCrashDumpBytes)}
                            </span>
                          ) : (
                            <span className="v2-tag">{ts('0 个')}</span>
                          )
                        ) : null}
                      </span>
                      <small id={`${descPrefix}-dmp`} className="v2-muted">
                        {logExportLoading
                          ? ts('正在扫描 crash 目录…')
                          : (logExportPreview?.totalCrashDumpCount ?? 0) > 0
                            ? `crash 目录共 ${logExportPreview?.totalCrashDumpCount ?? 0} 个 .dmp（${fmtSize(logExportPreview?.totalCrashDumpBytes)}）${scopedCrashDumpBytes > 100 * 1024 * 1024 ? ' · 含大体积完整内存转储' : ''}；结构化 .crash.json 与飞行记录会自动附带`
                            : ts('AstralParty_ModLoader\\crash 目录目前没有 .dmp 文件（若有 .txt / .crash.json / 飞行记录仍会自动附带）')}
                      </small>
                    </span>
                  </label>
                  {includeCrashDumps ? (
                    <div className={styles.logExportDumpScopes} role="radiogroup" aria-label={ts('转储文件筛选范围')}>
                      {(
                        [
                          ['follow', ts('跟随日志范围')],
                          ['latest3', ts('最近 3 个')],
                          ['all', ts('全部')],
                        ] as const
                      ).map(([val, lbl]) => (
                        <label key={val} className={`${styles.logExportDumpPill}${crashDumpScope === val ? ' on' : ''}`}>
                          <input
                            type="radio"
                            name="crashDumpScope"
                            value={val}
                            checked={crashDumpScope === val}
                            onChange={() => setCrashDumpScope(val)}
                          />
                          <span>{lbl}</span>
                        </label>
                      ))}
                    </div>
                  ) : null}
                </div>

                <label className={`${styles.logExportCheck}${includeToysLogs ? ' on' : ''}`}>
                  <input
                    type="checkbox"
                    name="includeToysLogs"
                    checked={includeToysLogs}
                    aria-describedby={`${descPrefix}-toys`}
                    onChange={(e) => setIncludeToysLogs(e.target.checked)}
                  />
                  <span className={styles.logExportOptionBody}>
                    <strong>{ts('同时包含 Toys 工具箱日志')}</strong>
                    <small id={`${descPrefix}-toys`} className="v2-muted">
                      {logExportLoading
                        ? ts('检查中…')
                        : `当前有 ${logExportPreview?.toysLogFileCount ?? 0} 个工具箱日志文件（排查 Toys 自身下载/安装/UI 异常时勾选）`}
                    </small>
                  </span>
                </label>
              </div>
            </fieldset>

            {logExportPreview?.error || logExportResult?.error ? (
              <div className={`${styles.cfgHint} ${styles.logExportError}`} role="status" aria-live="polite">
                {logExportResult?.error || logExportPreview?.error}
              </div>
            ) : (
              <div className={styles.cfgHint} role="status" aria-live="polite">
                {logExportPending
                  ? ts('正在采集诊断信息并压缩 ZIP，请稍候…')
                  : ts('所有敏感凭据（token、sid、watchCode、password、apiKey、代理认证等）都会自动脱敏；导出完成后会自动在资源管理器中定位该 ZIP。')}
              </div>
            )}
          </div>
          <div className="v2-modal-foot">
            <span className="v2-top-spacer" />
            <button
              type="button"
              className="v2-btn ghost"
              disabled={logExportPending}
              onClick={closeLogExport}
            >
              {ts('取消')}
            </button>
            <button type="submit" className="v2-btn primary" disabled={logExportPending}>
              <FolderZipIcon style={{ width: 15, height: 15 }} />
              {logExportPending ? ts('打包中…') : ts('导出 ZIP')}
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
