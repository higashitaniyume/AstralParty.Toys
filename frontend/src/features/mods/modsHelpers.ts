import type { ExtendedMod } from './modList';

export const PREF_SORT_KEY = 'v2ModsSort';
export const PREF_GROUP_KEY = 'v2ModsGroup';

export function readPref<T extends string>(key: string, fallback: T): T {
  try {
    return (localStorage.getItem(key) as T | null) || fallback;
  } catch {
    return fallback;
  }
}

export function writePref(key: string, val: string): void {
  try {
    localStorage.setItem(key, val);
  } catch {
    // Ignore storage errors
  }
}

export function cmpVer(a: string, b: string): number {
  const pa = String(a)
    .replace(/^v/i, '')
    .split(/[.-]/)
    .map((n) => parseInt(n, 10) || 0);
  const pb = String(b)
    .replace(/^v/i, '')
    .split(/[.-]/)
    .map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

export interface ExtendedModStatusInner {
  gameDirectory?: string;
  gameExeName?: string;
  unityStructureValid?: boolean;
  isKnownAstralGame?: boolean;
  appCompany?: string;
  appProduct?: string;
  gameRunning?: boolean;
  installed?: boolean;
  installState?: string;
  issues?: string[];
  loaderPresent?: boolean;
  loaderMissing?: boolean;
  loaderDisabled?: boolean;
  loaderManaged?: boolean;
  canRestoreLoader?: boolean;
  loaderRootExists?: boolean;
  bundleLoaderPresent?: boolean;
  coreMissing?: boolean;
  installedVersion?: string;
  versionSource?: string;
  manifestStaleVersion?: string;
  foreignDllDescription?: string;
  installedSdkVersion?: string;
  embeddedVersion?: string;
  embeddedSdkVersion?: string;
  message?: string;
  sdk?: Array<{ name?: string; fileName?: string; version?: string }>;
  mods?: ExtendedMod[];
}

export interface LoaderVerdict {
  badge: string;
  cls: string;
  text: string;
  act: string | null;
  newer: string;
}

const ISSUE_LABELS: Record<string, string> = {
  manifest_missing: '缺少版本清单 cesium-loader.json',
  manifest_invalid: '版本清单 cesium-loader.json 已损坏',
  manifest_hash_mismatch: 'version.dll 与版本清单不一致',
  core_missing: '缺少加载器核心 CesiumLoader.dll',
  core_mismatch: '核心 CesiumLoader.dll 哈希不一致',
  core_unverified: '无法校验核心 CesiumLoader.dll 完整性',
  config_missing: '缺少配置文件 doorstop_config.json',
  config_invalid: '配置文件 doorstop_config.json 已损坏',
  sdk_missing: '缺少 SDK（CesiumLoader.SDK.dll）',
  mods_dir_missing: '缺少 mods 目录',
  proxy_empty: 'version.dll 为空文件（0 字节）',
  proxy_read_failed: '无法读取 version.dll',
  state_history_corrupt: '本地安装历史快照损坏',
  read_error: '读取状态异常',
};

export function describeLoaderIssues(issues: string[] | undefined): string {
  if (!issues?.length) return '';
  const labels: string[] = [];
  for (const code of issues) {
    if (code === 'state_history_corrupt') continue;
    const label = ISSUE_LABELS[code];
    if (label && !labels.includes(label)) labels.push(label);
  }
  return labels.join('、');
}

export function isKnownAstralExe(name?: string | null): boolean {
  const text = (name ?? '').trim();
  return /^AstralParty/i.test(text) || /^吉星派对(?:\.exe)?$/i.test(text);
}

export interface NonAstralGameWarning {
  reason: string;
  detail: string;
  directory: string;
}

export function getNonAstralGameWarning(
  status: {
    gameDirectory?: string;
    gameExeName?: string;
    unityStructureValid?: boolean;
    isKnownAstralGame?: boolean;
    appCompany?: string;
    appProduct?: string;
  } | null | undefined,
  activeGame?: {
    directory?: string;
    exeName?: string | unknown;
    valid?: boolean;
    isKnownAstralGame?: boolean;
    appCompany?: string | null;
    appProduct?: string | null;
  } | null,
): NonAstralGameWarning | null {
  const directory = status?.gameDirectory || activeGame?.directory || '';
  if (!directory) return null;

  if (
    status?.unityStructureValid === false ||
    (status?.unityStructureValid === undefined && activeGame?.valid === false)
  ) {
    return {
      reason: '未检测到 Unity 游戏结构（缺少 UnityPlayer.dll 或 *_Data 文件夹），这可能是启动器目录而非游戏目录',
      detail: '加载器必须安装到包含 UnityPlayer.dll 与 *_Data 的游戏目录（例如启动器下的 AstralParty Game 子目录），请取消后更换目录',
      directory,
    };
  }

  if (status?.isKnownAstralGame === true || activeGame?.isKnownAstralGame === true) {
    return null;
  }

  const exeName =
    status?.gameExeName ||
    (typeof activeGame?.exeName === 'string' ? activeGame.exeName : '');
  const company = status?.appCompany || activeGame?.appCompany || '';
  const product = status?.appProduct || activeGame?.appProduct || '';

  if (status?.isKnownAstralGame === false || activeGame?.isKnownAstralGame === false) {
    const reason =
      company || product
        ? `app.info 标识为 ${[company, product].filter(Boolean).join(' / ')}，不是 feimo / 吉星派对`
        : exeName
          ? `主程序是 ${exeName}，不是 AstralParty 或 吉星派对.exe`
          : '未能确认这是吉星派对的游戏目录';
    return {
      reason,
      detail: '只有渠道版改过主程序名或产品标识时才需要继续，否则请取消后更换目录',
      directory,
    };
  }

  if (!exeName || isKnownAstralExe(exeName)) {
    return null;
  }
  return {
    reason: `主程序是 ${exeName}，不是 AstralParty 或 吉星派对.exe`,
    detail: '只有渠道版改过主程序名才需要继续，否则请取消后更换目录',
    directory,
  };
}

export function isLoaderReady(s: ExtendedModStatusInner | null): boolean {
  if (!s) return false;
  if (s.installState) return s.installState === 'ready';
  return (s.installed === true || s.loaderPresent === true) && s.loaderManaged !== false && !s.coreMissing;
}

export function computeLoaderVerdict(
  s: ExtendedModStatusInner | null,
  installedFlag: boolean,
  latestVer: string | undefined,
  ts: (s: string) => string,
): LoaderVerdict {
  if (!s) {
    return { badge: '', cls: '', text: '', act: null, newer: '' };
  }
  const state = s.installState || '';
  const foreign =
    state === 'foreign' ||
    state === 'mismatch' ||
    (installedFlag && !s.loaderManaged);
  const canBlindUpdate =
    Boolean(latestVer) &&
    (foreign || state === 'incomplete' || state === 'error' || !s.installedVersion);
  const newer = latestVer
    ? s.installedVersion
      ? cmpVer(latestVer, s.installedVersion) > 0
        ? latestVer
        : ''
      : canBlindUpdate
        ? latestVer
        : ''
    : '';

  if (state === 'error') {
    return {
      badge: ts('状态读取异常'),
      cls: 'warn',
      text: s.message || ts('读取加载器状态失败，请重试或重新安装'),
      act: 'check',
      newer,
    };
  }
  if (s.bundleLoaderPresent === false && (state === 'no_bundle' || (!s.loaderPresent && !s.loaderRootExists))) {
    return {
      badge: ts('缺少内置文件'),
      cls: 'warn',
      text: ts('本程序缺少内置加载器文件，无法安装，请使用完整发布包'),
      act: null,
      newer,
    };
  }
  if (state === 'no_game' || !s.gameDirectory) {
    return {
      badge: ts('未找到游戏'),
      cls: 'warn',
      text: ts('还没找到游戏目录，在下面「高级操作」里自动检测或手动选择'),
      act: 'adv',
      newer,
    };
  }
  if (state === 'mismatch' || (s.coreMissing && !s.loaderManaged)) {
    const staleNote = s.manifestStaleVersion ? `（清单记录为 v${s.manifestStaleVersion}）` : '';
    return {
      badge: ts('文件版本不一致'),
      cls: 'warn',
      text: s.gameRunning
        ? ts(
            `检测到加载器文件与版本清单不一致${staleNote}（可能是游戏运行中更新被中断或手动替换），部分模组可能无法加载。请先完全退出游戏，再覆盖更新或覆盖安装内置版本`,
          )
        : newer
          ? ts(
              `检测到加载器文件与版本清单不一致${staleNote}（可能是更新未完成或手动/脚本替换），部分模组可能无法加载。点击下方按钮覆盖更新到 v${newer} 即可修复`,
            )
          : ts(
              `检测到加载器文件与版本清单不一致${staleNote}（可能是更新未完成或手动/脚本替换），部分模组可能无法加载。点击下方按钮覆盖更新或覆盖安装内置版本即可修复`,
            ),
      act: 'repairMismatch',
      newer,
    };
  }
  if (state === 'foreign' || (installedFlag && !s.loaderManaged)) {
    const desc = s.foreignDllDescription
      ? `（${s.foreignDllDescription}）`
      : '';
    return {
      badge: newer ? ts('检测到其他 version.dll · 可更新') : ts('检测到其他 version.dll'),
      cls: 'warn',
      text: newer
        ? `检测到其他 version.dll${desc}，不是本工具安装的 CesiumLoader。GitHub 最新 v${newer}，覆盖更新前请确认是否需要保留原文件`
        : `检测到其他 version.dll${desc}，不是本工具安装的 CesiumLoader（可能是旧版独立变速器或第三方文件），覆盖或卸载前请先确认`,
      act: newer ? 'updateForeign' : 'foreign',
      newer,
    };
  }
  if (state === 'core_missing' || s.coreMissing) {
    return {
      badge: ts('核心缺失'),
      cls: 'off',
      text: ts(
        'version.dll 在，但加载器核心 CesiumLoader.dll 缺失或损坏 —— 游戏能启动，只是不会加载任何模组。点「恢复加载器」把它补回来',
      ),
      act: 'restore',
      newer,
    };
  }
  if (state === 'disabled' || state === 'dll_missing' || s.loaderMissing) {
    return {
      badge: state === 'disabled' || s.loaderDisabled ? ts('已停用') : ts('DLL 缺失'),
      cls: 'off',
      text: s.canRestoreLoader
        ? `模组与配置都还在，可以恢复加载器（保留版本 ${s.installedVersion ? `v${s.installedVersion}` : '未知'}）`
        : ts('保留的组件读不出加载器版本，请重新安装或更新'),
      act: 'restore',
      newer,
    };
  }
  if (state === 'not_installed' || !installedFlag) {
    return {
      badge: ts('未安装'),
      cls: 'off',
      text: ts('安装后加载器和内置模组会一起装进游戏目录'),
      act: 'install',
      newer,
    };
  }
  if (state === 'incomplete' || (s.loaderManaged && !s.installedVersion && state !== 'ready')) {
    const detail = describeLoaderIssues(s.issues);
    const verPart = s.installedVersion ? `（检测到 v${s.installedVersion}）` : '';
    return {
      badge: ts('安装不完整'),
      cls: 'warn',
      text: detail
        ? `加载器未安装完整${verPart}：${detail}。请重新安装或更新修复`
        : `加载器未安装完整${verPart}，请重新安装或更新修复`,
      act: 'repairIncomplete',
      newer,
    };
  }
  if (newer) {
    return {
      badge: ts('可更新'),
      cls: 'warn',
      text: `已装 v${s.installedVersion}，最新 v${newer}`,
      act: 'update',
      newer,
    };
  }
  const note = latestVer
    ? cmpVer(latestVer, s.installedVersion || '') === 0
      ? ts('已是最新')
      : ts('比 GitHub 上的更新')
    : s.embeddedVersion && cmpVer(s.installedVersion || '', s.embeddedVersion) === 0
      ? ts('与内置版本一致')
      : s.embeddedVersion && cmpVer(s.installedVersion || '', s.embeddedVersion) > 0
        ? `比程序内置的 v${s.embeddedVersion} 新`
        : '';
  return {
    badge: ts('已安装'),
    cls: '',
    text: s.installedVersion
      ? `v${s.installedVersion}${note ? ` · ${note}` : ''}`
      : ts('版本未知'),
    act: 'check',
    newer,
  };
}
