import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { ProgressBar } from '@/ui/ProgressBar';
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FolderIcon,
  ImportIcon,
  NavModsIcon,
  PhoneIcon,
  RefreshIcon,
  RestoreIcon,
  SearchIcon,
  SlidersIcon,
  TrashIcon,
  UploadIcon,
} from '@/ui/icons';
import {
  AlertTriangleIcon,
  BookOpenIcon,
  DeviceKindIcon,
  FolderPlusIcon,
  LayersIcon,
  PackageIcon,
  TerminalIcon,
  WrenchIcon,
} from './devicesIcons';
import { DeviceContentPatcherTab } from './DeviceContentPatcherTab';
import { DeviceFilesTab } from './DeviceFilesTab';
import { DevicesModals } from './DevicesModals';
import {
  useDevicesStore,
  type DeviceTabId,
  type MobileTargetDto,
} from './devicesStore';
import './devices.css';

function patchStateBadge(patchState: string | undefined, ts: (s: string) => string) {
  switch (patchState) {
    case 'patched':
      return { cls: 'ok', text: ts('已注入当前加载器') };
    case 'patched-external':
      return { cls: 'warn', text: ts('检测到外部/旧式注入') };
    case 'stale':
      return { cls: 'warn', text: ts('热更已变化 · 需重新注入') };
    case 'clean':
      return { cls: '', text: ts('原版纯净状态') };
    default:
      return { cls: '', text: ts('尚未检测') };
  }
}

export function DevicesPage() {
  const { ts, lang } = useI18n();
  const showToast = useAppStore((s) => s.showToast);
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);

  const initialized = useDevicesStore((s) => s.initialized);
  const targets = useDevicesStore((s) => s.targets);
  const activeTargetId = useDevicesStore((s) => s.activeTargetId);
  const selectedId = useDevicesStore((s) => s.selectedId);
  const logPath = useDevicesStore((s) => s.logPath);
  const logs = useDevicesStore((s) => s.logs);
  const payloadPresent = useDevicesStore((s) => s.payloadPresent);
  const payloadPath = useDevicesStore((s) => s.payloadPath);
  const payloadVersion = useDevicesStore((s) => s.payloadVersion);
  const payloadSdkVersion = useDevicesStore((s) => s.payloadSdkVersion);
  const payloadFileCount = useDevicesStore((s) => s.payloadFileCount);
  const defaultOfflineDir = useDevicesStore((s) => s.defaultOfflineDir);
  const pullState = useDevicesStore((s) => s.pullState);
  const env = useDevicesStore((s) => s.env);
  const envExpanded = useDevicesStore((s) => s.envExpanded);
  const adbScanResult = useDevicesStore((s) => s.adbScanResult);
  const busy = useDevicesStore((s) => s.busy);
  const tab = useDevicesStore((s) => s.tab);
  const manualPkgOpen = useDevicesStore((s) => s.manualPkgOpen);
  const detectByTarget = useDevicesStore((s) => s.detectByTarget);
  const packagesByTarget = useDevicesStore((s) => s.packagesByTarget);
  const modsByTarget = useDevicesStore((s) => s.modsByTarget);
  const skinsByTarget = useDevicesStore((s) => s.skinsByTarget);
  const contentPacksByTarget = useDevicesStore((s) => s.contentPacksByTarget);
  const opResultByTarget = useDevicesStore((s) => s.opResultByTarget);
  const loaderCheckByTarget = useDevicesStore((s) => s.loaderCheckByTarget);

  const setTab = useDevicesStore((s) => s.setTab);
  const selectDevice = useDevicesStore((s) => s.selectDevice);
  const setEnvExpanded = useDevicesStore((s) => s.setEnvExpanded);
  const setManualPkgOpen = useDevicesStore((s) => s.setManualPkgOpen);
  const setBusyLabel = useDevicesStore((s) => s.setBusyLabel);
  const openExperimentalNotice = useDevicesStore((s) => s.openExperimentalNotice);
  const openOfflineGuide = useDevicesStore((s) => s.openOfflineGuide);
  const maybeOpenFirstExperimentalNotice = useDevicesStore(
    (s) => s.maybeOpenFirstExperimentalNotice,
  );
  const setPullBusy = useDevicesStore((s) => s.setPullBusy);
  const setLoaderCheckBusy = useDevicesStore((s) => s.setLoaderCheckBusy);

  const [adbInput, setAdbInput] = useState('');
  const [manualPkgId, setManualPkgId] = useState('');
  const sideLogRef = useRef<HTMLDivElement>(null);
  const tabLogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    maybeOpenFirstExperimentalNotice();
    if (!initialized) {
      post({ type: 'devicesGet' });
      post({ type: 'deviceCheckEnv' });
    }
  }, [initialized, maybeOpenFirstExperimentalNotice]);

  useEffect(() => {
    if (env?.adb?.configuredPath !== undefined) {
      setAdbInput(env.adb.configuredPath);
    }
  }, [env?.adb?.configuredPath]);

  useEffect(() => {
    if (sideLogRef.current) {
      sideLogRef.current.scrollTop = sideLogRef.current.scrollHeight;
    }
    if (tabLogRef.current) {
      tabLogRef.current.scrollTop = tabLogRef.current.scrollHeight;
    }
  }, [logs.length]);

  const selectedTarget: MobileTargetDto | null =
    targets.find((t) => t.id === selectedId) ?? targets[0] ?? null;

  const selectedDetect = selectedTarget ? detectByTarget[selectedTarget.id] : undefined;
  const selectedPackages = selectedTarget ? packagesByTarget[selectedTarget.id] : undefined;
  const selectedMods = selectedTarget ? modsByTarget[selectedTarget.id] : undefined;
  const selectedSkins = selectedTarget ? skinsByTarget[selectedTarget.id] : undefined;
  const selectedContentPacks = selectedTarget
    ? contentPacksByTarget[selectedTarget.id]
    : undefined;
  const selectedOpResult = selectedTarget ? opResultByTarget[selectedTarget.id] : undefined;
  const selectedLoaderCheck = selectedTarget
    ? loaderCheckByTarget[selectedTarget.id]
    : undefined;

  const isGlobalTarget = Boolean(selectedTarget && activeTargetId === selectedTarget.id);
  const isOfflineDir = selectedTarget?.kind === 'android-offline';
  const hasDefaultOfflineTarget = Boolean(
    defaultOfflineDir &&
      targets.some(
        (t) =>
          t.kind === 'android-offline' &&
          t.serial.toLowerCase() === defaultOfflineDir.toLowerCase(),
      ),
  );
  const patchBadge = patchStateBadge(selectedDetect?.patchState, ts);
  const pct = Math.max(0, Math.min(100, Math.round(busy.percent)));

  const switchToTab = (nextTab: DeviceTabId) => {
    setTab(nextTab);
    if (!selectedTarget || !selectedTarget.online || busy.active) return;
    if (nextTab === 'mods' && selectedMods === undefined) {
      setBusyLabel(ts('读取设备模组'));
      post({ type: 'deviceMods', targetId: selectedTarget.id });
    } else if (nextTab === 'skins' && selectedContentPacks === undefined) {
      setBusyLabel(ts('读取设备内容包'));
      post({ type: 'deviceContentPacks', targetId: selectedTarget.id });
    }
  };

  const tabItems: Array<{
    id: DeviceTabId;
    label: string;
    count?: number;
    narrowOnly?: boolean;
  }> = [
    { id: 'overview', label: ts('设备概览与诊断') },
    { id: 'packages', label: ts('游戏包选择'), count: selectedPackages?.length },
    { id: 'mods', label: ts('模组管理'), count: selectedMods?.length },
    { id: 'skins', label: ts('内容包 / 皮肤'), count: selectedContentPacks?.packs?.length },
    { id: 'files', label: ts('容器文件') },
    { id: 'logs', label: ts('操作日志'), count: logs.length, narrowOnly: true },
  ];

  const handleTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const visibleTabs = tabItems;
    const curIdx = visibleTabs.findIndex((x) => x.id === tab);
    if (curIdx < 0) return;
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (curIdx + 1) % visibleTabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (curIdx - 1 + visibleTabs.length) % visibleTabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = visibleTabs.length - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      const targetTab = visibleTabs[nextIdx];
      if (targetTab) switchToTab(targetTab.id);
    }
  };

  const renderLogList = (ref: React.RefObject<HTMLDivElement | null>) => (
    <div ref={ref} className="dv-log">
      {logs.length === 0 ? (
        <div className="dv-muted">{ts('暂无操作日志')}</div>
      ) : (
        logs.map((entry, idx) => {
          const lvl = (entry.level || 'INFO').toUpperCase();
          const cls =
            lvl === 'ERROR'
              ? 'is-error'
              : lvl === 'WARN'
                ? 'is-warn'
                : lvl === 'FILE'
                  ? 'is-file'
                  : '';
          return (
            <div key={idx} className={`dv-log-line ${cls}`}>
              <span className="dv-log-time">{entry.time}</span>
              <span className="dv-log-lvl">[{lvl}]</span>
              <span className="dv-log-msg">{entry.message}</span>
            </div>
          );
        })
      )}
    </div>
  );

  return (
    <div className="v2-page v2-page-wide dv-page">
      <div className="dv-head">
        <div className="dv-head-text">
          <button
            type="button"
            className="dv-head-experimental"
            onClick={openExperimentalNotice}
          >
            <AlertTriangleIcon />
            <span>{ts('实验性功能')}</span>
          </button>
          <h1>{ts('移动设备管理')}</h1>
          <p className="dv-head-sub">
            {ts('通过 USB 连接安卓 / iOS 设备，或添加离线安卓目录（支持华为鸿蒙 / 无 ADB 机型），部署 CesiumLoader 载荷、管理模组、内容包与皮肤')}
          </p>
        </div>
        <div className="dv-head-actions">
          <button
            type="button"
            className="v2-btn ghost"
            onClick={openOfflineGuide}
          >
            <BookOpenIcon />
            <span>{ts('鸿蒙 / 离线教程')}</span>
          </button>
          <button
            type="button"
            className="v2-btn line"
            disabled={busy.active}
            title={
              hasDefaultOfflineTarget
                ? ts('再指定一个自定义离线目录')
                : defaultOfflineDir
                  ? `${ts('默认使用数据目录')}：${defaultOfflineDir}`
                  : ts('默认在数据文件夹中创建离线目录')
            }
            onClick={() => {
              if (hasDefaultOfflineTarget) {
                setBusyLabel(ts('选择自定义离线目录'));
                post({ type: 'deviceAddOfflineDir', mode: 'browse' });
              } else {
                setBusyLabel(ts('准备默认离线目录'));
                post({ type: 'deviceAddOfflineDir', mode: 'default', openIfEmpty: true });
              }
            }}
          >
            <FolderPlusIcon />
            <span>{hasDefaultOfflineTarget ? ts('指定其他目录') : ts('添加离线目录')}</span>
          </button>
          <button
            type="button"
            className="v2-btn line"
            disabled={busy.active || pullState.busy}
            onClick={() => {
              setPullBusy(true);
              setBusyLabel(ts('拉取最新移动端载荷'));
              post({ type: 'devicePullPayload' });
            }}
          >
            <DownloadIcon />
            <span>
              {pullState.busy ? ts('正在拉取载荷…') : ts('拉取最新载荷')}
            </span>
          </button>
          <button
            type="button"
            className="v2-btn primary"
            disabled={busy.active}
            onClick={() => {
              setBusyLabel(ts('刷新已连接设备'));
              post({ type: 'devicesRefresh' });
            }}
          >
            <RefreshIcon />
            <span>{ts('刷新设备')}</span>
          </button>
        </div>
      </div>

      {/* Environment Diagnostics Card */}
      {env ? (
        <section className="v2-card dv-card dv-env-card">
          <div className="dv-env-head">
            <div className="dv-env-summary">
              <h2 className="dv-card-title">
                <WrenchIcon />
                <span>{ts('USB 运行环境诊断')}</span>
              </h2>
              <span className={`dv-pill ${env.adb.ok ? 'ok' : 'bad'}`}>
                ADB：{env.adb.ok ? env.adb.version || ts('就绪') : ts('未检测到')}
              </span>
              <span className={`dv-pill ${env.itunes.ok ? 'ok' : 'warn'}`}>
                iTunes / Apple：{env.itunes.ok ? ts('就绪') : ts('未就绪')}
              </span>
            </div>
            <div className="dv-env-controls">
              <button
                type="button"
                className="v2-btn line sm"
                disabled={busy.active}
                onClick={() => {
                  setBusyLabel(ts('检测 ADB / iTunes 环境'));
                  post({ type: 'deviceCheckEnv' });
                }}
              >
                <RefreshIcon />
                <span>{ts('重新检测')}</span>
              </button>
              <button
                type="button"
                className="v2-btn ghost sm"
                onClick={() => setEnvExpanded((v) => !v)}
              >
                {envExpanded ? ts('收起') : ts('配置路径与详情')}
              </button>
            </div>
          </div>

          {envExpanded ? (
            <div className="dv-env-list">
              <div className="dv-env-item">
                <div className="dv-env-item-head">
                  <div className="dv-env-item-title">
                    <DeviceKindIcon kind="android" />
                    <span>Android Debug Bridge (adb.exe)</span>
                  </div>
                  <span className={`dv-pill ${env.adb.ok ? 'ok' : 'bad'}`}>
                    {env.adb.ok ? ts('可用') : ts('不可用')}
                  </span>
                </div>
                <div className="dv-item-desc">{env.adb.message}</div>
                {env.adb.resolvedPath ? (
                  <div className="dv-item-sub">{env.adb.resolvedPath}</div>
                ) : null}
                <form
                  className="dv-env-path-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    setBusyLabel(ts('设置 ADB 路径'));
                    post({ type: 'deviceSetAdbPath', path: adbInput });
                  }}
                >
                  <input
                    type="text"
                    className="dv-input"
                    value={adbInput}
                    placeholder={ts('可选：手动指定 adb.exe 路径')}
                    onChange={(e) => setAdbInput(e.target.value)}
                  />
                  <button type="submit" className="v2-btn line sm" disabled={busy.active}>
                    {ts('保存')}
                  </button>
                </form>
                <div className="dv-env-controls">
                  <button
                    type="button"
                    className="v2-btn line sm"
                    disabled={busy.active}
                    onClick={() => {
                      setBusyLabel(ts('从运行进程扫描 ADB'));
                      post({ type: 'deviceScanAdb' });
                    }}
                  >
                    <SearchIcon />
                    <span>{ts('扫描进程中的 ADB')}</span>
                  </button>
                  <button
                    type="button"
                    className="v2-btn line sm"
                    disabled={busy.active}
                    onClick={() => {
                      setBusyLabel(ts('选择 adb.exe'));
                      post({ type: 'deviceBrowseAdb' });
                    }}
                  >
                    <FolderIcon />
                    <span>{ts('浏览…')}</span>
                  </button>
                  {env.adb.configuredPath ? (
                    <button
                      type="button"
                      className="v2-btn ghost sm"
                      disabled={busy.active}
                      onClick={() => {
                        setAdbInput('');
                        setBusyLabel(ts('清除自定义 ADB 路径'));
                        post({ type: 'deviceClearAdbPath' });
                      }}
                    >
                      {ts('清除自定义路径')}
                    </button>
                  ) : null}
                </div>
                {adbScanResult ? (
                  <div className={`dv-alert ${adbScanResult.found ? 'ok' : 'warn'}`}>
                    <span>{adbScanResult.message}</span>
                  </div>
                ) : null}
                {env.adb.downloadUrl ? (
                  <div className="dv-env-link-row">
                    <button
                      type="button"
                      className="dv-env-link"
                      onClick={() => post({ type: 'openBrowser', url: env.adb.downloadUrl })}
                    >
                      <ExternalLinkIcon className="dv-ico" />
                      <span className="dv-env-link-label">{ts('官方 Platform Tools 下载')}</span>
                      <span className="dv-env-link-url">{env.adb.downloadUrl}</span>
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="dv-env-item">
                <div className="dv-env-item-head">
                  <div className="dv-env-item-title">
                    <DeviceKindIcon kind="ios" />
                    <span>iTunes / Apple Mobile Device Service</span>
                  </div>
                  <span className={`dv-pill ${env.itunes.ok ? 'ok' : 'warn'}`}>
                    {env.itunes.serviceRunning
                      ? ts('服务运行中')
                      : env.itunes.installed
                        ? ts('服务未启动')
                        : ts('未安装')}
                  </span>
                </div>
                <div className="dv-item-desc">{env.itunes.message}</div>
                {env.itunes.executablePath ? (
                  <div className="dv-item-sub">{env.itunes.executablePath}</div>
                ) : null}
                {env.itunes.downloadUrl ? (
                  <div className="dv-env-link-row">
                    <button
                      type="button"
                      className="dv-env-link"
                      onClick={() => post({ type: 'openBrowser', url: env.itunes.downloadUrl })}
                    >
                      <ExternalLinkIcon className="dv-ico" />
                      <span className="dv-env-link-label">{ts('下载 Windows 版 iTunes')}</span>
                      <span className="dv-env-link-url">{env.itunes.downloadUrl}</span>
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      <div className="dv-workbench">
        <div className="dv-main-col">
          {/* Device Strip */}
          {targets.length > 0 ? (
            <div className="dv-device-strip" role="listbox" aria-label={ts('已发现设备')}>
              {targets.map((dev) => {
                const isSel = selectedTarget?.id === dev.id;
                const isActiveGlobal = activeTargetId === dev.id;
                const det = detectByTarget[dev.id];
                const isInjected = det ? det.injected : dev.installed;
                return (
                  <button
                    key={dev.id}
                    type="button"
                    role="option"
                    aria-selected={isSel}
                    className={`dv-device${isSel ? ' is-selected' : ''}${!dev.online ? ' is-offline' : ''}`}
                    onClick={() => selectDevice(dev.id)}
                  >
                    <div className="dv-device-top">
                      <div className="dv-device-id">
                        <div className={`dv-device-icon${dev.kind !== 'ios' ? ' is-android' : ''}`}>
                          <DeviceKindIcon kind={dev.kind} />
                        </div>
                        <div className="dv-device-titles">
                          <div className="dv-device-name">{dev.label || dev.id}</div>
                          <div className="dv-device-model">
                            {[dev.model, dev.osVersion].filter(Boolean).join(' · ') || dev.kind.toUpperCase()}
                          </div>
                        </div>
                      </div>
                      <span className={`dv-pill ${dev.online ? 'ok' : ''}`}>
                        {dev.kind === 'android-offline'
                          ? dev.online
                            ? ts('目录就绪')
                            : ts('目录缺失')
                          : dev.online
                            ? ts('在线')
                            : ts('离线')}
                      </span>
                    </div>
                    <div className="dv-device-meta">
                      <div className="dv-device-badges">
                        <span className={`dv-pill ${isInjected ? 'ok' : ''}`}>
                          {isInjected ? ts('已注入') : ts('未注入')}
                        </span>
                        {isActiveGlobal ? (
                          <span className="dv-pill accent">{ts('当前全局目标')}</span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : null}

          {!selectedTarget ? (
            <div className="dv-empty-hero">
              <div className="dv-empty-art">
                <PhoneIcon />
              </div>
              <h2 className="dv-empty-title">{ts('未发现已连接的移动设备')}</h2>
              <p className="dv-empty-desc">
                {ts(
                  '请通过 USB 数据线连接手机并开启安卓「USB 调试」或 iOS「信任此电脑」，然后点击刷新。华为鸿蒙 / 无 ADB 机型可直接点击「添加离线目录」导入手机中的 com.unity.addressables 文件夹。',
                )}
              </p>
              <div className="dv-empty-actions">
                <button
                  type="button"
                  className="v2-btn primary"
                  disabled={busy.active}
                  onClick={() => {
                    setBusyLabel(ts('扫描移动设备'));
                    post({ type: 'devicesRefresh' });
                  }}
                >
                  <RefreshIcon />
                  <span>{ts('立即扫描设备')}</span>
                </button>
                <button
                  type="button"
                  className="v2-btn line"
                  disabled={busy.active}
                  onClick={() => {
                    setBusyLabel(ts('准备默认离线目录'));
                    post({ type: 'deviceAddOfflineDir', mode: 'default', openIfEmpty: true });
                  }}
                >
                  <FolderPlusIcon />
                  <span>{ts('使用默认离线目录（鸿蒙 / 无 ADB）')}</span>
                </button>
                <button
                  type="button"
                  className="v2-btn ghost"
                  disabled={busy.active}
                  onClick={() => {
                    setBusyLabel(ts('选择自定义离线目录'));
                    post({ type: 'deviceAddOfflineDir', mode: 'browse' });
                  }}
                >
                  <FolderIcon />
                  <span>{ts('指定其他目录')}</span>
                </button>
                <button
                  type="button"
                  className="v2-btn ghost"
                  onClick={openOfflineGuide}
                >
                  <BookOpenIcon />
                  <span>{ts('查看新手教程')}</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Hero & Actions Deck */}
              <section className="v2-card dv-hero-card">
                <div className="dv-hero-head">
                  <div className="dv-hero-left">
                    <div
                      className={`dv-device-icon${selectedTarget.kind !== 'ios' ? ' is-android' : ''}`}
                    >
                      <DeviceKindIcon kind={selectedTarget.kind} />
                    </div>
                    <div className="dv-device-titles">
                      <div className="dv-hero-title">
                        <span>{selectedTarget.label || selectedTarget.id}</span>
                        <span className={`dv-pill ${selectedTarget.online ? 'ok' : 'warn'}`}>
                          {isOfflineDir
                            ? selectedTarget.online
                              ? ts('目录就绪')
                              : ts('目录缺失')
                            : selectedTarget.online
                              ? ts('在线')
                              : ts('离线')}
                        </span>
                        <span className={`dv-pill ${patchBadge.cls}`}>{patchBadge.text}</span>
                        {isGlobalTarget ? (
                          <span className="dv-pill accent">{ts('当前全局操作目标')}</span>
                        ) : null}
                      </div>
                      <div className="dv-hero-sub">
                        <span>
                          {selectedTarget.kind === 'ios'
                            ? 'iOS'
                            : isOfflineDir
                              ? ts('Android 离线目录')
                              : 'Android'}
                        </span>
                        {selectedTarget.model ? <span>· {selectedTarget.model}</span> : null}
                        {selectedTarget.osVersion ? <span>· {selectedTarget.osVersion}</span> : null}
                        <span>· App:</span>
                        <code>{selectedTarget.appId || ts('未选择')}</code>
                        {selectedTarget.serial ? (
                          <button
                            type="button"
                            className="dv-serial-btn"
                            title={isOfflineDir ? ts('点击复制离线目录路径') : ts('点击复制设备序列号')}
                            onClick={() => {
                              navigator.clipboard?.writeText(selectedTarget.serial);
                              showToast(isOfflineDir ? ts('已复制离线目录路径') : ts('已复制设备序列号'));
                            }}
                          >
                            <CopyIcon style={{ width: 11, height: 11 }} />
                            <span>{selectedTarget.serial}</span>
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <div className="dv-hero-right">
                    <button
                      type="button"
                      className={`v2-btn ${isGlobalTarget ? 'line' : 'primary'} sm`}
                      onClick={() => {
                        if (isGlobalTarget) {
                          post({ type: 'targetSetActive', id: 'local:' });
                        } else {
                          post({ type: 'deviceSetActive', targetId: selectedTarget.id });
                        }
                      }}
                    >
                      <CheckIcon />
                      <span>
                        {isGlobalTarget ? ts('切回本机目标') : ts('设为当前操作目标')}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="v2-btn line sm"
                      disabled={!selectedTarget.online || busy.active}
                      onClick={() => {
                        setBusyLabel(ts('检测设备状态'));
                        post({ type: 'deviceDetect', targetId: selectedTarget.id });
                      }}
                    >
                      <SearchIcon />
                      <span>{ts('检测状态')}</span>
                    </button>
                  </div>
                </div>

                {/* Payload strip */}
                <div className="dv-payload-strip">
                  <div className="dv-payload-info">
                    <LayersIcon />
                    <b>{ts('随包移动端载荷')}:</b>
                    <span className={`dv-pill ${payloadPresent ? 'ok' : 'warn'}`}>
                      {payloadPresent
                        ? `v${payloadVersion || '?'} · SDK ${payloadSdkVersion || '?'} (${payloadFileCount} ${ts('文件')})`
                        : ts('本地未就绪')}
                    </span>
                    {payloadPath ? <span className="dv-payload-path">{payloadPath}</span> : null}
                  </div>
                  {pullState.ok && pullState.tag ? (
                    <span className="dv-pill ok">
                      {ts('已拉取')}: {pullState.tag}
                    </span>
                  ) : null}
                </div>

                {/* Offline directory workflow guide */}
                {isOfflineDir ? (
                  <div className="dv-offline-guide">
                    <div className="dv-offline-guide-head">
                      <div className="dv-offline-guide-title">
                        {ts('离线安卓 / 鸿蒙使用步骤（无需 ADB）')}
                      </div>
                      <button
                        type="button"
                        className="v2-btn ghost sm"
                        onClick={openOfflineGuide}
                      >
                        <BookOpenIcon />
                        <span>{ts('查看完整教程')}</span>
                      </button>
                    </div>
                    <ol className="dv-offline-guide-steps">
                      <li>
                        {ts('将手机中 ')}
                        <code>
                          Android/data/{selectedTarget.appId || 'com.feimo.astralparty'}/files/com.unity.addressables
                        </code>
                        {ts(' 复制到此离线目录内。')}
                      </li>
                      <li>
                        {ts('点击下方「一键部署并注入」，并可继续安装/配置模组、内容包与皮肤。')}
                      </li>
                      <li>
                        {ts('点击「导出手机覆盖包 (.zip)」传回手机，用系统自带文件管理解压出 ')}
                        <code>files</code>
                        {ts(' 覆盖到 ')}
                        <code>Android/data/{selectedTarget.appId || 'com.feimo.astralparty'}/</code>
                        {ts(' 即可生效。')}
                      </li>
                    </ol>
                  </div>
                ) : null}

                {/* Primary Actions Bar */}
                <div className="dv-actions-bar">
                  <button
                    type="button"
                    className="v2-btn primary"
                    disabled={!selectedTarget.online || busy.active || !payloadPresent}
                    onClick={() => {
                      setBusyLabel(ts('部署载荷并注入代码包'));
                      post({ type: 'deviceInstall', targetId: selectedTarget.id });
                    }}
                  >
                    <CheckIcon />
                    <span>{ts('一键部署并注入')}</span>
                  </button>
                  {isOfflineDir ? (
                    <button
                      type="button"
                      className="v2-btn line dv-export-btn"
                      disabled={!selectedTarget.online || busy.active}
                      onClick={() => {
                        setBusyLabel(ts('导出手机覆盖压缩包'));
                        post({ type: 'deviceExportOfflineZip', targetId: selectedTarget.id });
                      }}
                    >
                      <DownloadIcon />
                      <span>{ts('导出手机覆盖包 (.zip)')}</span>
                    </button>
                  ) : null}
                  {isOfflineDir ? (
                    <button
                      type="button"
                      className="v2-btn ghost"
                      disabled={!selectedTarget.online}
                      onClick={() => {
                        post({ type: 'deviceOpenOfflineDir', targetId: selectedTarget.id });
                      }}
                    >
                      <FolderIcon />
                      <span>{ts('打开目录')}</span>
                    </button>
                  ) : null}
                  {isOfflineDir ? (
                    <button
                      type="button"
                      className="v2-btn ghost"
                      disabled={busy.active}
                      onClick={() => {
                        setBusyLabel(ts('选择自定义离线目录'));
                        post({ type: 'deviceAddOfflineDir', mode: 'browse' });
                      }}
                    >
                      <FolderPlusIcon />
                      <span>{ts('指定其他目录')}</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="v2-btn line"
                    disabled={!selectedTarget.online || busy.active || !payloadPresent}
                    onClick={() => {
                      setBusyLabel(ts('仅投放载荷'));
                      post({ type: 'deviceDeployPayload', targetId: selectedTarget.id });
                    }}
                  >
                    <UploadIcon />
                    <span>{ts('仅投放载荷')}</span>
                  </button>
                  <button
                    type="button"
                    className="v2-btn line"
                    disabled={!selectedTarget.online || busy.active}
                    onClick={() => {
                      setBusyLabel(ts('仅注入代码包'));
                      post({ type: 'devicePatch', targetId: selectedTarget.id });
                    }}
                  >
                    <span>{ts('仅注入代码包')}</span>
                  </button>

                  <div className="dv-actions-danger">
                    <button
                      type="button"
                      className="v2-btn ghost dv-danger-btn"
                      disabled={!selectedTarget.online || busy.active}
                      onClick={() => {
                        setBusyLabel(ts('还原原版代码包'));
                        post({
                          type: 'deviceRestore',
                          targetId: selectedTarget.id,
                          removeLoader: false,
                        });
                      }}
                    >
                      <RestoreIcon />
                      <span>{ts('还原代码包')}</span>
                    </button>
                    <button
                      type="button"
                      className="v2-btn ghost dv-danger-btn"
                      disabled={!selectedTarget.online || busy.active}
                      onClick={() => {
                        openConfirmDelete({
                          title: '彻底还原并移除加载器',
                          lines: [
                            `将对「${selectedTarget.label}」执行还原并删除设备上的 CesiumLoader 目录。`,
                            '注：部分安卓设备若无写入删除权限，可在结果详情中查看说明。',
                          ],
                          okLabel: '确认卸载',
                          onConfirm: () => {
                            setBusyLabel(ts('还原并移除加载器'));
                            post({
                              type: 'deviceRestore',
                              targetId: selectedTarget.id,
                              removeLoader: true,
                            });
                          },
                        });
                      }}
                    >
                      <TrashIcon />
                      <span>{ts('彻底卸载')}</span>
                    </button>
                    {isOfflineDir ? (
                      <button
                        type="button"
                        className="v2-btn ghost dv-danger-btn"
                        disabled={busy.active}
                        onClick={() => {
                          openConfirmDelete({
                            title: '移除离线目录记录',
                            lines: [
                              `确定从设备列表移除「${selectedTarget.label}」吗？`,
                              '仅移除列表记录，不会删除你电脑上的实际文件夹。',
                            ],
                            okLabel: '确认移除',
                            onConfirm: () => {
                              post({ type: 'deviceRemoveTarget', targetId: selectedTarget.id });
                            },
                          });
                        }}
                      >
                        <TrashIcon />
                        <span>{ts('移除记录')}</span>
                      </button>
                    ) : null}
                  </div>
                </div>

                {busy.active ? (
                  <div className="dev-busy">
                    <div className="dv-busy-row">
                      <span>{busy.message || ts('正在执行设备操作…')}</span>
                      {!busy.indeterminate ? <span className="dv-busy-pct">{pct}%</span> : null}
                    </div>
                    <ProgressBar
                      value={busy.indeterminate ? null : pct}
                      size="sm"
                      label={busy.message || ts('正在执行设备操作…')}
                    />
                  </div>
                ) : null}

                {selectedOpResult ? (
                  <div className={`dv-alert ${selectedOpResult.ok ? 'ok' : 'bad'}`}>
                    {selectedOpResult.ok ? <CheckIcon /> : <AlertTriangleIcon />}
                    <div className="dv-alert-content">
                      <div>{selectedOpResult.message}</div>
                      {selectedOpResult.detail ? (
                        <div className="dv-alert-detail">{selectedOpResult.detail}</div>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </section>

              {/* Workspace Tabs */}
              <div
                className="dv-tabs"
                role="tablist"
                aria-label={ts('设备工作区标签')}
                onKeyDown={handleTabKeyDown}
              >
                {tabItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === item.id}
                    className={`dv-tab${item.narrowOnly ? ' dv-log-tab' : ''}`}
                    onClick={() => switchToTab(item.id)}
                  >
                    <span>{item.label}</span>
                    {typeof item.count === 'number' ? (
                      <span className="dv-tab-count">{item.count}</span>
                    ) : null}
                  </button>
                ))}
              </div>

              <div className="dv-tabpanel" role="tabpanel">
                {tab === 'overview' ? (
                  <div className="dv-bento">
                    <div className="v2-card dv-card">
                      <div className="dv-card-head">
                        <h3 className="dv-card-title">
                          <PhoneIcon />
                          <span>{ts('应用与热更缓存')}</span>
                        </h3>
                        {selectedDetect?.detectedAt ? (
                          <span className="dv-pill">{selectedDetect.detectedAt}</span>
                        ) : null}
                      </div>
                      {selectedDetect ? (
                        <dl className="dv-kv-list">
                          <dt className="dv-kv-k">{ts('包名 / Bundle ID')}</dt>
                          <dd className="dv-kv-v mono">{selectedDetect.bundleId || '—'}</dd>
                          <dt className="dv-kv-k">{ts('应用版本')}</dt>
                          <dd className="dv-kv-v">{selectedDetect.appVersion || '—'}</dd>
                          <dt className="dv-kv-k">{ts('Code Bundle Hash')}</dt>
                          <dd className="dv-kv-v mono">{selectedDetect.codeBundleHash || '—'}</dd>
                          <dt className="dv-kv-k">{ts('Bundle 体积')}</dt>
                          <dd className="dv-kv-v">
                            {selectedDetect.bundleBytes
                              ? `${(selectedDetect.bundleBytes / (1024 * 1024)).toFixed(2)} MB`
                              : '—'}
                          </dd>
                          <dt className="dv-kv-k">{ts('Catalog SHA-256')}</dt>
                          <dd className="dv-kv-v mono">{selectedDetect.catalogSha256 || '—'}</dd>
                        </dl>
                      ) : (
                        <p className="dv-muted">{ts('尚未检测设备，请点击上方「检测状态」。')}</p>
                      )}
                    </div>

                    <div className="v2-card dv-card">
                      <div className="dv-card-head">
                        <h3 className="dv-card-title">
                          <LayersIcon />
                          <span>{ts('加载器与注入状态')}</span>
                        </h3>
                        <span className={`dv-pill ${patchBadge.cls}`}>{patchBadge.text}</span>
                      </div>
                      {selectedDetect ? (
                        <dl className="dv-kv-list">
                          <dt className="dv-kv-k">{ts('加载器根目录')}</dt>
                          <dd className="dv-kv-v mono">{selectedDetect.loaderRoot || '—'}</dd>
                          <dt className="dv-kv-k">{ts('加载器版本 / SDK')}</dt>
                          <dd className="dv-kv-v">
                            {selectedDetect.loaderVersion || '—'} / {selectedDetect.sdkVersion || '—'}
                          </dd>
                          <dt className="dv-kv-k">{ts('引导程序集')}</dt>
                          <dd className="dv-kv-v mono">{selectedDetect.bootstrapAssembly || '—'}</dd>
                          <dt className="dv-kv-k">{ts('设备模组统计')}</dt>
                          <dd className="dv-kv-v">
                            {ts('总计')} {selectedDetect.modCount} · {ts('成功')}{' '}
                            {selectedDetect.modsOk} · {ts('失败')} {selectedDetect.modsFailed}
                          </dd>
                          <dt className="dv-kv-k">{ts('标记')}</dt>
                          <dd className="dv-kv-v mono">
                            {selectedDetect.markers?.join(', ') || '—'}
                          </dd>
                        </dl>
                      ) : (
                        <p className="dv-muted">{ts('检测后显示设备注入和引导详情。')}</p>
                      )}
                    </div>

                    {/* Loader update strip */}
                    <div className="v2-card dv-card dv-card-wide">
                      <div className="dv-loader-update">
                        <div className="dv-loader-update-head">
                          <div className="dv-loader-update-info">
                            <b>{ts('线上加载器与模组包更新（CesiumLoader）')}</b>
                            <span className="dv-loader-update-meta">
                              {ts('设备当前')}: {selectedDetect?.loaderVersion || ts('未知')}
                            </span>
                            {selectedLoaderCheck?.ok && selectedLoaderCheck.version ? (
                              <span className="dv-pill ok">
                                {ts('最新')}: v{selectedLoaderCheck.version}
                              </span>
                            ) : null}
                          </div>
                          <div className="dv-loader-update-actions">
                            <button
                              type="button"
                              className="v2-btn line sm"
                              disabled={busy.active || selectedLoaderCheck?.busy}
                              onClick={() => {
                                setLoaderCheckBusy(selectedTarget.id, true);
                                post({
                                  type: 'deviceCheckLoaderUpdate',
                                  targetId: selectedTarget.id,
                                  installedVersion: selectedDetect?.loaderVersion,
                                });
                              }}
                            >
                              <SearchIcon />
                              <span>
                                {selectedLoaderCheck?.busy ? ts('检查中…') : ts('检查更新')}
                              </span>
                            </button>
                            <button
                              type="button"
                              className="v2-btn primary sm"
                              disabled={!selectedTarget.online || busy.active}
                              onClick={() => {
                                setBusyLabel(ts('在线更新设备加载器'));
                                post({
                                  type: 'deviceUpdateLoader',
                                  targetId: selectedTarget.id,
                                  expectedVersion: selectedLoaderCheck?.version,
                                  installedVersion: selectedDetect?.loaderVersion,
                                });
                              }}
                            >
                              <DownloadIcon />
                              <span>{ts('下载并更新到设备')}</span>
                            </button>
                            {selectedLoaderCheck?.htmlUrl ? (
                              <button
                                type="button"
                                className="v2-btn ghost sm dv-loader-gh-link"
                                onClick={() =>
                                  post({ type: 'openBrowser', url: selectedLoaderCheck.htmlUrl! })
                                }
                              >
                                <ExternalLinkIcon />
                                <span>GitHub</span>
                              </button>
                            ) : null}
                          </div>
                        </div>
                        {selectedLoaderCheck?.ok === false && selectedLoaderCheck.message ? (
                          <div className="dv-alert bad">{selectedLoaderCheck.message}</div>
                        ) : null}
                        <div className="dv-loader-update-hint">
                          {ts(
                            '将使用「系统设置」中的 GitHub 镜像偏好拉取最新桌面发行包中的 SDK 与内置模组更新到设备。',
                          )}
                        </div>
                      </div>
                    </div>

                    {selectedDetect?.issues && selectedDetect.issues.length > 0 ? (
                      <div className="v2-card dv-card dv-card-wide">
                        <div className="dv-card-head">
                          <h3 className="dv-card-title">
                            <AlertTriangleIcon />
                            <span>{ts('诊断问题与提示')}</span>
                          </h3>
                        </div>
                        <ul className="dv-issues-list">
                          {selectedDetect.issues.map((issue, idx) => (
                            <li key={idx}>{issue}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {selectedDetect?.bootstrapTail && selectedDetect.bootstrapTail.length > 0 ? (
                      <div className="v2-card dv-card dv-card-wide">
                        <div className="dv-card-head">
                          <h3 className="dv-card-title">
                            <TerminalIcon />
                            <span>{ts('设备 Bootstrap 日志尾部')}</span>
                          </h3>
                        </div>
                        <pre className="dv-file-pre">{selectedDetect.bootstrapTail.join('\n')}</pre>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {tab === 'packages' ? (
                  <div className="v2-card dv-card">
                    <div className="dv-panel-toolbar">
                      <h3 className="dv-card-title">
                        <PackageIcon />
                        <span>{ts('设备上已安装的游戏包（渠道服选择）')}</span>
                      </h3>
                      <div className="dv-panel-toolbar-right">
                        <button
                          type="button"
                          className="v2-btn line sm"
                          onClick={() => setManualPkgOpen((v) => !v)}
                        >
                          {manualPkgOpen ? ts('收起手动输入') : ts('手动填写包名')}
                        </button>
                        <button
                          type="button"
                          className="v2-btn primary sm"
                          disabled={!selectedTarget.online || busy.active}
                          onClick={() => {
                            setBusyLabel(ts('扫描游戏包'));
                            post({ type: 'deviceScanPackages', targetId: selectedTarget.id });
                          }}
                        >
                          <SearchIcon />
                          <span>{ts('扫描游戏包')}</span>
                        </button>
                      </div>
                    </div>

                    {manualPkgOpen ? (
                      <form
                        className="dv-manual-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const trimmed = manualPkgId.trim();
                          if (!trimmed) return;
                          post({
                            type: 'deviceSetApp',
                            targetId: selectedTarget.id,
                            appId: trimmed,
                          });
                          setManualPkgOpen(false);
                        }}
                      >
                        <label className="dv-manual-field">
                          <span className="dv-manual-label">{ts('手动指定包名 / Bundle ID')}</span>
                          <input
                            type="text"
                            className="dv-input"
                            value={manualPkgId}
                            placeholder="com.feimo.astralparty"
                            onChange={(e) => setManualPkgId(e.target.value)}
                          />
                          <span className="dv-manual-hint">
                            {ts('若未在列表中扫描到自定义渠道包，可直接填写完整包名。')}
                          </span>
                        </label>
                        <button
                          type="submit"
                          className="v2-btn primary"
                          disabled={!manualPkgId.trim()}
                        >
                          {ts('应用包名')}
                        </button>
                      </form>
                    ) : null}

                    {!selectedPackages || selectedPackages.length === 0 ? (
                      <p className="dv-muted">{ts('请点击「扫描游戏包」查找设备上的游戏客户端。')}</p>
                    ) : (
                      <div className="dv-pkg-grid">
                        {selectedPackages.map((pkg) => {
                          const isCurrent = pkg.appId === selectedTarget.appId;
                          return (
                            <div
                              key={pkg.appId}
                              className={`dv-pkg-item${isCurrent ? ' is-current' : ''}`}
                            >
                              <div className="dv-pkg-info">
                                <div className="dv-pkg-name">
                                  {pkg.name || pkg.appId}
                                  {pkg.version ? ` (v${pkg.version})` : ''}
                                </div>
                                <div className="dv-pkg-id">{pkg.appId}</div>
                                <div className="dv-device-badges">
                                  <span className={`dv-pill ${pkg.hasCache ? 'ok' : 'warn'}`}>
                                    {pkg.hasCache ? ts('有热更缓存') : ts('未发现热更')}
                                  </span>
                                  <span
                                    className={`dv-pill ${pkg.containerAccessible ? 'ok' : 'bad'}`}
                                  >
                                    {pkg.containerAccessible ? ts('容器可读') : ts('容器不可读')}
                                  </span>
                                  {pkg.matchedBy ? (
                                    <span className="dv-pill">{pkg.matchedBy}</span>
                                  ) : null}
                                </div>
                              </div>
                              <button
                                type="button"
                                className={`v2-btn ${isCurrent ? 'line' : 'primary'} sm`}
                                disabled={isCurrent}
                                onClick={() =>
                                  post({
                                    type: 'deviceSetApp',
                                    targetId: selectedTarget.id,
                                    appId: pkg.appId,
                                  })
                                }
                              >
                                {isCurrent ? ts('当前') : ts('选用')}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : null}

                {tab === 'mods' ? (
                  <div className="v2-card dv-card">
                    <div className="dv-panel-toolbar">
                      <h3 className="dv-card-title">
                        <NavModsIcon />
                        <span>{ts('设备模组管理')}</span>
                      </h3>
                      <div className="dv-panel-toolbar-right">
                        <button
                          type="button"
                          className="v2-btn line sm"
                          disabled={!selectedTarget.online || busy.active}
                          onClick={() => {
                            setBusyLabel(ts('导入模组到设备'));
                            post({ type: 'deviceImportMod', targetId: selectedTarget.id });
                          }}
                        >
                          <ImportIcon />
                          <span>{ts('导入模组包 (.zip)…')}</span>
                        </button>
                        <button
                          type="button"
                          className="v2-btn primary sm"
                          disabled={!selectedTarget.online || busy.active}
                          onClick={() => {
                            setBusyLabel(ts('读取设备模组'));
                            post({ type: 'deviceMods', targetId: selectedTarget.id });
                          }}
                        >
                          <RefreshIcon />
                          <span>{ts('刷新列表')}</span>
                        </button>
                      </div>
                    </div>

                    {!selectedMods || selectedMods.length === 0 ? (
                      <p className="dv-muted">{ts('设备上暂无已识别的模组，或尚未读取。')}</p>
                    ) : (
                      <div className="dv-list">
                        {selectedMods.map((mod) => (
                          <div
                            key={mod.id}
                            className={`dv-item-row${!mod.enabled ? ' is-disabled' : ''}`}
                          >
                            <div className="dv-item-main">
                              <div className="dv-item-title">
                                <span>{mod.name || mod.id}</span>
                                <span className="dv-pill">v{mod.version || '?'}</span>
                                <span className={`dv-pill ${mod.enabled ? 'ok' : ''}`}>
                                  {mod.enabled ? ts('已启用 (mods/)') : ts('已停用 (disabled_mods/)')}
                                </span>
                                {mod.sdkVersion ? (
                                  <span className="dv-pill">SDK {mod.sdkVersion}</span>
                                ) : null}
                              </div>
                              {mod.description ? (
                                <div className="dv-item-desc">{mod.description}</div>
                              ) : null}
                              <div className="dv-item-sub">
                                {mod.id} · {mod.directory}/{mod.id}/
                              </div>
                            </div>
                            <div className="dv-item-actions">
                              {mod.hasConfig ? (
                                <button
                                  type="button"
                                  className="v2-btn line sm"
                                  disabled={!selectedTarget.online || busy.active}
                                  onClick={() => {
                                    setBusyLabel(`${ts('读取配置')}: ${mod.id}`);
                                    post({
                                      type: 'deviceModConfig',
                                      targetId: selectedTarget.id,
                                      modId: mod.id,
                                      language: lang,
                                    });
                                  }}
                                >
                                  <SlidersIcon />
                                  <span>{ts('配置')}</span>
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="v2-btn line sm"
                                disabled={!selectedTarget.online || busy.active}
                                onClick={() => {
                                  setBusyLabel(`${mod.enabled ? ts('停用') : ts('启用')}: ${mod.id}`);
                                  post({
                                    type: 'deviceSetMod',
                                    targetId: selectedTarget.id,
                                    modId: mod.id,
                                    enabled: !mod.enabled,
                                  });
                                }}
                              >
                                {mod.enabled ? ts('停用') : ts('启用')}
                              </button>
                              <button
                                type="button"
                                className="v2-btn ghost sm dv-danger-btn"
                                disabled={!selectedTarget.online || busy.active}
                                onClick={() => {
                                  openConfirmDelete({
                                    title: '删除设备模组',
                                    lines: [`确定要从设备移除模组「${mod.name || mod.id}」吗？`],
                                    okLabel: '删除',
                                    onConfirm: () => {
                                      setBusyLabel(`${ts('删除模组')}: ${mod.id}`);
                                      post({
                                        type: 'deviceDeleteMod',
                                        targetId: selectedTarget.id,
                                        modId: mod.id,
                                      });
                                    },
                                  });
                                }}
                              >
                                <TrashIcon />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}

                {tab === 'skins' ? (
                  <DeviceContentPatcherTab
                    target={selectedTarget}
                    busy={busy.active}
                    cpState={selectedContentPacks}
                    legacySkins={selectedSkins}
                    onSetBusyLabel={setBusyLabel}
                  />
                ) : null}

                {tab === 'files' ? (
                  <DeviceFilesTab target={selectedTarget} busy={busy.active} />
                ) : null}

                {tab === 'logs' ? (
                  <div className="v2-card dv-card">
                    <div className="dv-card-head">
                      <h3 className="dv-card-title">
                        <TerminalIcon />
                        <span>{ts('操作日志')}</span>
                      </h3>
                      <button
                        type="button"
                        className="v2-btn line sm"
                        onClick={() => post({ type: 'openLogsFolder' })}
                      >
                        <FolderIcon />
                        <span>{ts('打开日志目录')}</span>
                      </button>
                    </div>
                    {logPath ? <div className="dv-payload-path">{logPath}</div> : null}
                    {renderLogList(tabLogRef)}
                  </div>
                ) : null}
              </div>
            </>
          )}
        </div>

        {/* Sticky Wide-Layout Operation Log */}
        <aside className="dv-side-log" aria-label={ts('实时操作日志')}>
          <div className="v2-card dv-card dv-side-log-card">
            <div className="dv-card-head">
              <h2 className="dv-card-title">
                <TerminalIcon />
                <span>{ts('操作日志')}</span>
              </h2>
              <button
                type="button"
                className="v2-btn line sm"
                onClick={() => post({ type: 'openLogsFolder' })}
              >
                <FolderIcon />
                <span>{ts('日志目录')}</span>
              </button>
            </div>
            {logPath ? <div className="dv-payload-path">{logPath}</div> : null}
            {renderLogList(sideLogRef)}
          </div>
        </aside>
      </div>

      <DevicesModals />
    </div>
  );
}
