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
  gameRunning?: boolean;
  installed?: boolean;
  loaderPresent?: boolean;
  loaderMissing?: boolean;
  loaderDisabled?: boolean;
  loaderManaged?: boolean;
  canRestoreLoader?: boolean;
  loaderRootExists?: boolean;
  bundleLoaderPresent?: boolean;
  coreMissing?: boolean;
  installedVersion?: string;
  installedSdkVersion?: string;
  embeddedVersion?: string;
  embeddedSdkVersion?: string;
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

export function computeLoaderVerdict(
  s: ExtendedModStatusInner | null,
  installedFlag: boolean,
  latestVer: string | undefined,
  ts: (s: string) => string,
): LoaderVerdict {
  if (!s) {
    return { badge: '', cls: '', text: '', act: null, newer: '' };
  }
  const foreign = installedFlag && !s.loaderManaged;
  const newer =
    foreign && latestVer
      ? s.installedVersion
        ? cmpVer(latestVer, s.installedVersion) > 0
          ? latestVer
          : ''
        : latestVer
      : latestVer && s.installedVersion && cmpVer(latestVer, s.installedVersion) > 0
        ? latestVer
        : '';

  if (s.bundleLoaderPresent === false) {
    return {
      badge: ts('缺少内置文件'),
      cls: 'warn',
      text: ts('本程序缺少内置加载器文件，无法安装，请使用完整发布包'),
      act: null,
      newer,
    };
  }
  if (!s.gameDirectory) {
    return {
      badge: ts('未找到游戏'),
      cls: 'warn',
      text: ts('还没找到游戏目录，在下面「高级操作」里自动检测或手动选择'),
      act: 'adv',
      newer,
    };
  }
  if (s.coreMissing && !s.loaderManaged) {
    return {
      badge: ts('文件版本不一致'),
      cls: 'warn',
      text: s.gameRunning
        ? ts(
            '检测到加载器文件版本不一致（可能是游戏运行中更新被中断），部分模组可能无法加载。请先完全退出游戏，再覆盖更新或覆盖安装内置版本',
          )
        : newer
          ? ts(
              `检测到加载器文件版本不一致（可能是更新未完成），部分模组可能无法加载。点击下方按钮覆盖更新到 v${newer} 即可修复`,
            )
          : ts(
              '检测到加载器文件版本不一致（可能是更新未完成），部分模组可能无法加载。点击下方按钮覆盖更新或覆盖安装内置版本即可修复',
            ),
      act: 'repairMismatch',
      newer,
    };
  }
  if (s.coreMissing) {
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
  if (s.loaderMissing) {
    return {
      badge: s.loaderDisabled ? ts('已停用') : ts('DLL 缺失'),
      cls: 'off',
      text: s.canRestoreLoader
        ? `模组与配置都还在，可以恢复加载器（保留版本 ${s.installedVersion ? `v${s.installedVersion}` : '未知'}）`
        : ts('保留的组件读不出加载器版本，请重新安装或更新'),
      act: 'restore',
      newer,
    };
  }
  if (!installedFlag) {
    return {
      badge: ts('未安装'),
      cls: 'off',
      text: ts('安装后加载器和内置模组会一起装进游戏目录'),
      act: 'install',
      newer,
    };
  }
  if (foreign && newer) {
    return {
      badge: ts('文件不属于本工具 · 可更新'),
      cls: 'warn',
      text: `GitHub 最新 v${newer}，更新会覆盖游戏目录里那个不属于本工具的 version.dll`,
      act: 'updateForeign',
      newer,
    };
  }
  if (!s.loaderManaged) {
    return {
      badge: ts('文件不属于本工具'),
      cls: 'warn',
      text: ts('游戏目录里的 version.dll 不是本工具装的（可能是旧版变速器或第三方文件），仍可检查更新或覆盖安装内置版本'),
      act: 'foreign',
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
    text: `v${s.installedVersion || '?'}${note ? ` · ${note}` : ''}`,
    act: 'check',
    newer,
  };
}
