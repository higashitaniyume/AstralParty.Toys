import type { ClientMessage, HostMessage } from './protocol';

export function handleMockMessage(
  message: ClientMessage,
  emit: (msg: HostMessage) => void,
): void {
  const sendAsync = (msg: HostMessage, delay = 20) => {
    window.setTimeout(() => emit(msg), delay);
  };

  switch (message.type) {
    case 'ready':
      sendAsync({
        type: 'appVersion',
        payload: {
          version: '2.5.5',
          fileVersion: '2.5.5.0',
          commit: 'devmock',
          commitFull: 'devmock-browser-preview',
          configuration: 'Debug',
          isLocalBuild: true,
          runtime: '.NET 8.0 (Mock)',
          architecture: 'X64',
          operatingSystem: 'Windows 11',
          embeddedLoaderVersion: '4.1.1',
          embeddedSdkVersion: '3.7.6',
          assemblyTime: '2026-12-01 15:00',
          appDirectory: 'C:/Games/AstralParty.Toys',
          shortLabel: 'v2.5.5 · devmock',
          detailText: 'AstralParty.Toys v2.5.5 (Browser Mock Preview)',
          loaderStatusKnown: true,
          gameDirectory: 'D:/SteamLibrary/steamapps/common/AstralParty',
          gameRunning: false,
          loaderPresent: true,
          loaderDisabled: false,
          loaderManaged: true,
          loaderOrigin: 'cesium',
          installedLoaderVersion: '4.1.1',
          installedSdkVersion: '3.7.6',
          installedModCount: 26,
        },
      });
      sendAsync({
        type: 'librarySettings',
        payload: {
          libraryRoot: 'C:/Users/Demo/AppData/Roaming/AstralParty.Toys',
          defaultLibraryRoot: 'C:/Users/Demo/AppData/Roaming/AstralParty.Toys',
          replaysRoot: 'C:/Users/Demo/AppData/Roaming/AstralParty.Toys/replays',
          logsRoot: 'C:/Users/Demo/AppData/Roaming/AstralParty.Toys/logs',
          currentLogFile: 'toys-20261201.log',
          loggingLevel: 'info',
          loggingEnabledLevels: ['info', 'warn', 'error'],
          loggingCategoryLevels: {},
          loggingModules: [
            { key: 'web', label: '界面交互' },
            { key: 'mod', label: '模组管理' },
            { key: 'workshop', label: '工坊市场' },
          ],
          loggingRetentionDays: 7,
          loggingMaxFileMb: 10,
          autoMaintain: true,
          keepInGame: true,
          capacity: 20,
          language: 'zh-Hans',
          hiddenSidebarPages: ['hub'],
          workshopUrl: 'https://forge.hiynet.com',
          defaultWorkshopUrl: 'https://forge.hiynet.com',
          workshopDownloadThreads: 4,
          workshopConsentVersion: 2,
          workshopConsented: true,
          autoCheckUpdates: true,
          autoDownloadUpdates: false,
          autoInstallUpdates: false,
          autoChangelogPopup: true,
          githubMirrorType: 'direct',
          customGitHubMirrorUrl: '',
        },
      });
      sendAsync({
        type: 'homeData',
        payload: {
          launchMode: 'steam',
          steamBypass: false,
          portraits: [],
        },
      });
      sendAsync({
        type: 'gameProfiles',
        payload: {
          activeId: 'main',
          drives: ['C:\\', 'D:\\'],
          activeTargetId: 'local:main',
          profiles: [
            {
              id: 'main',
              label: '星趴国服 (Steam)',
              directory: 'D:/SteamLibrary/steamapps/common/AstralParty',
              edition: 'cn',
              editionLabel: '国服',
              active: true,
              directoryExists: true,
              valid: true,
            },
          ],
          targets: [
            {
              id: 'local:main',
              kind: 'local',
              label: '星趴国服 (Steam)',
              subtitle: 'D:/SteamLibrary/steamapps/common/AstralParty',
              editionLabel: '国服',
              active: true,
              online: true,
              valid: true,
            },
          ],
        },
      });
      sendAsync({
        type: 'modStatus',
        payload: {
          status: {
            gameDirectory: 'D:/SteamLibrary/steamapps/common/AstralParty',
            gameRunning: false,
            loaderPresent: true,
            loaderDisabled: false,
            loaderManaged: true,
            installedVersion: '4.1.1',
            installedSdkVersion: '3.7.6',
            embeddedVersion: '4.1.1',
            embeddedSdkVersion: '3.7.6',
            mods: [],
          },
          builtInMods: [],
        },
      });
      break;

    case 'openChangelogModal':
      sendAsync({
        type: 'changelogModal',
        payload: {
          trigger: 'manual',
          defaultTab: message.tab === 'loader' ? 'loader' : 'app',
          isAutoPopup: false,
          autoChangelogPopup: true,
          appPrevVersion: '',
          appCurrentVersion: '2.5.5',
          appTargetVersion: '',
          appSource: 'bundled',
          appMarkdown: '# AstralParty.Toys v2.5.5\n\n- React + TypeScript 浏览器预览模式。',
          loaderPrevVersion: '',
          loaderCurrentVersion: '4.1.1',
          loaderEmbeddedVersion: '4.1.1',
          loaderTargetVersion: '',
          loaderSource: 'bundled',
          loaderMarkdown: '# CesiumLoader 4.1.1\n\n- 原生代理与核心分离。',
        },
      });
      break;

    case 'copyVersionInfo':
      sendAsync({ type: 'toast', message: '版本信息已复制到剪贴板' });
      break;

    case 'setSidebarHiddenPages':
      sendAsync({
        type: 'toast',
        message: '已更新侧边栏显示配置（预览模式）',
      });
      break;

    case 'windowStateGet':
      sendAsync({ type: 'windowState', maximized: false });
      break;

    case 'speedModeRead':
    case 'speedModeSave': {
      const m = message as {
        requestId?: number;
        mode?: string;
        speed?: number;
        toggleKey?: string;
        speedUpKey?: string;
        speedDownKey?: string;
        useNumpadKeys?: boolean;
        toggleRestoresSpeed?: boolean;
        speedStep?: number;
      };
      sendAsync({
        type: 'speedModeResult',
        payload: {
          requestId: m.requestId,
          gameDirectory: 'D:/SteamLibrary/steamapps/common/AstralParty',
          settings: {
            mode: m.mode || 'unity',
            speed: m.speed ?? 1,
            toggleKey: m.toggleKey || 'Delete',
            speedUpKey: m.speedUpKey || 'Equals',
            speedDownKey: m.speedDownKey || 'Minus',
            useNumpadKeys: m.useNumpadKeys ?? true,
            toggleRestoresSpeed: m.toggleRestoresSpeed ?? true,
            speedStep: m.speedStep ?? 0.5,
            canSelectUnity: true,
            canSelectNative: true,
            unityMinSpeed: 1,
            unityMaxSpeed: 10,
            nativeMinSpeed: 1,
            nativeMaxSpeed: 100,
          },
        },
      });
      break;
    }

    case 'targetSetActive':
      sendAsync({
        type: 'targetChanged',
        payload: {
          kind: message.id.startsWith('local:') ? 'local' : 'mobile',
          targetId: message.id,
          deviceLabel: message.id.startsWith('local:') ? '星趴国服 (Steam)' : message.id,
          deviceKind: message.id.startsWith('ios:') ? 'ios' : 'android',
          serial: message.id,
          appId: 'com.feimo.astralparty',
          online: true,
          unsupported: message.id.startsWith('local:')
            ? []
            : ['characterSkins', 'audioSkins', 'fonts', 'resourceMods', 'modProfiles', 'historyRollback', 'launchGame'],
        },
      });
      break;

    case 'refreshReplays':
      sendAsync({
        type: 'replayLibrary',
        payload: {
          available: true,
          libraryAvailable: true,
          directory: 'D:/SteamLibrary/steamapps/common/AstralParty/replays',
          libraryRoot: 'C:/Users/Demo/AppData/Roaming/AstralParty.Toys/replays',
          libraryCount: 1,
          librarySizeText: '1.24 MB',
          gameCount: 1,
          capacity: 10,
          keepInGame: 10,
          autoMaintain: true,
          upgradeTargetVersion: '3.3.0',
          warnings: [],
          entries: [
            {
              token: 'replay-0',
              replayId: '100001',
              inGame: true,
              inLibrary: true,
              healthy: true,
              sizeText: '1.24 MB',
              sizeBytes: 1300234,
              sortTime: Date.now(),
              finishText: '2026-12-01 12:00',
              durationText: '00:18:42',
              mapName: '糖果乐园',
              roundCount: 14,
              frameCount: 2480,
              gameVersion: '3.3.0',
              isCurrentVersion: true,
              winnerText: 'DemoPlayer',
              playersText: 'DemoPlayer · 玩家二',
              heroesText: '米米 · 帕露南',
            },
          ],
        },
      });
      break;

    case 'myAccountEnter':
      sendAsync({
        type: 'myAccountAvailability',
        payload: {
          consent: true,
          credentialRoot: 'D:/SteamLibrary/steamapps/common/AstralParty/credentials',
          installed: true,
          enabled: true,
          gameFound: true,
          gameRunning: false,
          accounts: [],
        },
      });
      break;

    case 'workshopModVersions':
      sendAsync({
        type: 'workshopModVersions',
        payload: {
          source: 'https://forge.hiynet.com',
          consentGranted: true,
          versions: {
            HandViewerMod: '1.2.0',
            AttackNancyLuMod: '1.1.0',
          },
        },
      });
      break;

    case 'workshopList':
      sendAsync({
        type: 'workshopList',
        payload: {
          baseUrl: 'https://forge.hiynet.com',
          total: 2,
          page: 1,
          pageSize: 24,
          tags: ['Utility', 'PVE', 'UI'],
          items: [
            {
              id: 'sample-hand-viewer',
              name: 'HandViewerMod',
              author: 'Community',
              summary: '查看其他玩家手牌（仅演示预览）',
              latestVersion: '1.2.0',
              installedVersion: '1.2.0',
              sizeBytes: 42000,
              downloads: 1234,
              tags: ['Utility'],
            },
            {
              id: 'sample-attack-nancy',
              name: 'AttackNancyLuMod',
              author: 'hpenguins',
              summary: '集火提示与标点轮盘增强',
              latestVersion: '1.1.0',
              sizeBytes: 38000,
              downloads: 890,
              tags: ['PVE'],
              featured: true,
            },
          ],
        },
      });
      break;

    case 'devicesGet':
    case 'devicesRefresh':
      sendAsync({
        type: 'devices',
        payload: {
          targets: [],
          active: { kind: 'local', profileId: 'main', targetId: '' },
          activeTargetId: 'local:main',
          logPath: 'C:/Users/Demo/AppData/Roaming/AstralParty.Toys/logs/mobile.log',
          logLines: [],
          payloadPath: 'Resources/ModLoader/cesium-loader-mobile-managed.zip',
          payloadPresent: true,
          payloadVersion: '0.4.0',
          payloadSdkVersion: '3.7.5-android-mobile',
          payloadFileCount: 6,
        },
      });
      break;

    case 'deviceCheckEnv':
      sendAsync({
        type: 'deviceEnvReport',
        payload: {
          adb: {
            ok: true,
            source: 'path',
            resolvedPath: 'C:/Android/platform-tools/adb.exe',
            configuredPath: '',
            configInvalid: false,
            version: '1.0.41',
            message: 'ADB 可用',
            downloadUrl: 'https://developer.android.com/tools/releases/platform-tools',
          },
          itunes: {
            ok: false,
            status: 'missing',
            installed: false,
            serviceRunning: false,
            serviceName: 'Apple Mobile Device Service',
            executablePath: '',
            message: '未检测到 iTunes / Apple Mobile Device Service（浏览器演示环境）',
            downloadUrl: 'https://www.apple.com/itunes/',
          },
          checkedAt: '2026-12-01 15:00:00',
        },
      });
      break;

    case 'hubInit':
      sendAsync({
        type: 'hubInitState',
        payload: {
          serverUrl: 'https://hub.hiynet.com',
          activeRegion: 'cn',
          autoJoinEnabled: true,
          serverConfig: {
            protocol: 1,
            passwordAuthEnabled: true,
            microsoftAuthEnabled: true,
            googleAuthEnabled: false,
            githubAuthEnabled: false,
            regions: ['cn', 'int'],
          },
          auth: { signedIn: false, signingIn: false, restoring: false },
          me: null,
          localAccounts: [],
          bridge: {
            running: true,
            port: 39180,
            gameFound: true,
            gameDirectory: 'D:/SteamLibrary/steamapps/common/AstralParty',
            modInstalled: true,
            modEnabled: true,
            sessions: [],
          },
        },
      });
      break;

    case 'hubListRooms':
      sendAsync({
        type: 'hubRoomsList',
        payload: { region: 'cn', rooms: [] },
      });
      break;

    case 'cutinSaveFile':
      sendAsync({
        type: 'cutinSaveResult',
        payload: { saved: false, canceled: false, error: 'browser_preview' },
      });
      break;

    default:
      break;
  }
}
