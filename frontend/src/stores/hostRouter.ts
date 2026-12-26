import { post, subscribeHostMessage } from '@/bridge/host';
import type { AppLanguage } from '@/bridge/protocol';
import {
  type LibraryResultPayload,
  type ReplayDownloadStatePayload,
  type ReplayFrameDetail,
  type ReplayLibraryPayload,
  type ReplayReportPayload,
  useReplaysStore,
} from '@/features/replays/replaysStore';
import {
  type ModConfigField,
  type ModHistoryEntry,
  type ModHistoryRollbackResult,
  type ModImportDowngradePackage,
  type ModLoaderProgress,
  type ModProfileApplyResult,
  type ModProfilePackageImportResult,
  type ModProfilePackageInspection,
  type ModProfilePlan,
  type ModRollbackVersion,
  useModsStore,
} from '@/features/mods/modsStore';
import {
  type WorkshopItem,
  type WorkshopProgress,
  useWorkshopStore,
} from '@/features/workshop/workshopStore';
import { useForgeStore } from '@/features/workshop/forgeStore';
import type {
  ForgeActionResultPayload,
  ForgeAuthStatePayload,
  ForgeCpStagedPackage,
  ForgeDeviceAuthStatePayload,
  ForgeResourceUploadProgress,
} from '@/features/workshop/forgeTypes';
import {
  useDevicesStore,
  type MobileConfigFieldDto,
  type MobileContentPackStateDto,
  type MobileDetectReportDto,
  type MobileEnvironmentReportDto,
  type MobileFileListResultDto,
  type MobileFilePreviewResultDto,
  type MobileLogEntryDto,
  type MobileModEntryDto,
  type MobileOperationResultDto,
  type MobilePackageCandidateDto,
  type MobileSkinStateDto,
} from '@/features/devices/devicesStore';
import { useHubStore } from '@/features/hub/hubStore';
import { useSettingsStore } from '@/features/settings/settingsStore';
import { useSkinsStore } from '@/features/skins/skinsStore';
import { useAppStore } from '@/stores/appStore';

export function registerCoreHostHandlers(setLanguage: (lang: AppLanguage, persist?: boolean) => void): () => void {
  return subscribeHostMessage((msg) => {
    const store = useAppStore.getState();
    switch (msg.type) {
      case 'windowState':
        store.setMaximized(Boolean(msg.maximized));
        break;
      case 'toast':
        store.showToast(msg.message);
        break;
      case 'loading':
        store.setLoading(Boolean(msg.active), msg.message ?? '');
        break;
      case 'error':
        store.setLoading(false, '');
        useModsStore.getState().setBusy(false);
        useModsStore.getState().setRecoveryBusy(false);
        useSkinsStore.getState().onHostError();
        useDevicesStore.getState().onHostError();
        store.showToast(`错误：${msg.message}`);
        break;
      case 'appVersion':
        store.setAppVersion(msg.payload);
        break;
      case 'homeData':
        store.setHomeData(msg.payload);
        break;
      case 'launchModeSync':
        store.setLaunchMode(msg.payload.mode);
        break;
      case 'steamBypassSync':
        store.setSteamBypass(Boolean(msg.payload.enabled));
        break;
      case 'librarySettings':
        store.setLibrarySettings(msg.payload);
        if (msg.payload.language) {
          setLanguage(msg.payload.language, false);
        }
        if (msg.payload.workshopConsented) {
          useWorkshopStore.getState().setConsent('granted');
          if (!useForgeStore.getState().authInitialized) {
            post({ type: 'forgeAuthInit' });
          }
        }
        break;
      case 'gameProfiles': {
        const prevActiveId = store.gameProfiles?.activeId;
        const prevActiveDir = store.gameProfiles?.profiles?.find((p) => p.active)?.directory;
        store.setGameProfiles(msg.payload);
        const nextActiveDir = msg.payload?.profiles?.find((p) => p.active)?.directory;
        if (
          (prevActiveId && msg.payload.activeId && prevActiveId !== msg.payload.activeId) ||
          (prevActiveDir && nextActiveDir && prevActiveDir !== nextActiveDir)
        ) {
          useSkinsStore.getState().onGameProfileChanged();
          useSettingsStore.getState().onGameProfileChanged();
        }
        const activeTarget = msg.payload.targets?.find((t) => t.id === msg.payload.activeTargetId)
          ?? msg.payload.targets?.find((t) => t.active);
        if (activeTarget && !store.targetChanged) {
          store.setTargetChanged({
            kind: activeTarget.kind,
            targetId: activeTarget.id,
            deviceLabel: activeTarget.label,
            deviceKind: activeTarget.editionLabel === 'iOS' ? 'ios' : 'android',
            serial: '',
            appId: '',
            online: activeTarget.online,
            unsupported:
              activeTarget.kind === 'mobile'
                ? ['characterSkins', 'audioSkins', 'fonts', 'resourceMods', 'modProfiles', 'historyRollback', 'launchGame']
                : [],
          });
        }
        break;
      }
      case 'gameScanProgress': {
        const p = msg.payload;
        const prev = store.gameScan;
        if (prev && prev.mode === p.mode && prev.running === Boolean(p.running) &&
            prev.message === p.message && prev.current === p.current) break;
        store.setGameScan({
          mode: p.mode,
          running: Boolean(p.running),
          message: p.message,
          current: p.current,
          candidates: store.gameScan?.candidates ?? [],
        });
        break;
      }
      case 'gameScanResult':
        store.setGameScan({
          mode: msg.payload.mode,
          running: false,
          candidates: (msg.payload.candidates ?? []) as NonNullable<typeof store.gameScan>['candidates'],
        });
        break;
      case 'replayLibrary':
        store.setReplayLibrary(msg.payload);
        useReplaysStore.getState().setLibrary(msg.payload as ReplayLibraryPayload);
        break;
      case 'libraryResult': {
        const result = msg.payload as LibraryResultPayload;
        store.showToast(result.summary || (result.ok ? '操作完成。' : '操作失败。'));
        if (result.needsConfirmation && result.pendingIds?.length) {
          useReplaysStore.getState().setLibraryResult(result);
        } else if ((result.messages?.length ?? 0) > 1) {
          useReplaysStore.getState().setLibraryResult(result);
        }
        break;
      }
      case 'replayDownloadState': {
        const dl = msg.payload as unknown as ReplayDownloadStatePayload;
        useReplaysStore.getState().handleDownloadState(dl);
        if (dl.state === 'done') {
          store.showToast(dl.summary || '下载完成。');
        }
        break;
      }
      case 'report':
        useReplaysStore.getState().setReport(msg.payload as ReplayReportPayload);
        store.navigate('tools');
        store.showToast('回放文件解析成功！');
        break;
      case 'frameDetail':
        useReplaysStore.getState().setFrameDetail(msg.payload as unknown as ReplayFrameDetail);
        break;
      case 'skinsProfiles':
        store.setSkinsProfiles(msg.payload);
        useSkinsStore.getState().receiveSkinsProfiles(msg.payload);
        break;
      case 'skinsCards':
        useSkinsStore.getState().receiveSkinsCards(msg.payload);
        break;
      case 'skinsCardUpdated':
        useSkinsStore.getState().receiveSkinsCardUpdated(msg.payload);
        break;
      case 'skinsLegacyImported':
        useSkinsStore.getState().receiveSkinsLegacyImported(msg.payload);
        break;
      case 'skinsDownloadState':
        useSkinsStore.getState().receiveSkinsDownloadState(msg.payload);
        break;
      case 'skinsDefaultPackPlan':
        useSkinsStore.getState().receiveSkinsDefaultPackPlan(msg.payload);
        break;
      case 'skinsAnimationState':
        useSkinsStore.getState().receiveSkinsAnimationState(msg.payload);
        break;
      case 'skinsExportConfirm':
        useSkinsStore.getState().setExportConfirmModal({
          fileName: String(msg.payload?.fileName || ''),
          token: String(msg.payload?.token || ''),
        });
        break;
      case 'skinsDownloadConfirm':
        useSkinsStore.getState().setDownloadConfirmOpen(true);
        break;
      case 'skinsAnimationCropSource':
      case 'skinsCropSource':
        useSkinsStore.getState().receiveSkinsCropSource(msg.payload);
        break;
      case 'skinsCropSaved':
        useSkinsStore.getState().receiveSkinsCropSaved(msg.payload);
        break;
      case 'audioSkinProfiles':
        useSkinsStore.getState().receiveAudioProfiles(msg.payload);
        break;
      case 'audioSkinItems':
        useSkinsStore.getState().receiveAudioItems(msg.payload);
        break;
      case 'audioSkinExtractProgress':
        useSkinsStore.getState().receiveAudioExtractProgress(msg.payload);
        break;
      case 'audioSkinExtractDone':
        useSkinsStore.getState().receiveAudioExtractDone(msg.payload);
        break;
      case 'audioSkinBatchPreview':
        useSkinsStore.getState().receiveAudioBatchPreview(msg.payload);
        break;
      case 'resourceModsStatus':
        useSkinsStore.getState().receiveResourceStatus(msg.payload);
        break;
      case 'resourceModsProgress':
        useSkinsStore.getState().receiveResourceProgress(msg.payload);
        break;
      case 'resourceModsPaused':
        useSkinsStore.getState().receiveResourcePaused(Boolean(msg.payload?.paused));
        break;
      case 'resourceModsOperation':
        useSkinsStore.getState().receiveResourceOperation(msg.payload);
        break;
      case 'resourceModMeta':
        useSkinsStore.getState().receiveResourceModMeta(msg.payload);
        break;
      case 'resourceModMetaSaved':
        useSkinsStore.getState().receiveResourceModMetaSaved(msg.payload);
        break;
      case 'skinsOverviewInspected':
        useSkinsStore.getState().receiveOverviewInspected(msg.payload);
        break;
      case 'skinsOverviewImported':
        useSkinsStore.getState().receiveOverviewImported(msg.payload);
        break;
      case 'skinsExportDefaults':
        useSkinsStore.getState().receiveExportDefaults(msg.payload);
        break;
      case 'systemFonts':
        useSkinsStore.getState().receiveSystemFonts(msg.payload);
        break;
      case 'fontModApplied':
        useSkinsStore.getState().receiveFontModApplied(msg.payload);
        break;
      case 'homeBgStatus':
        useSkinsStore.getState().receiveHomeBgStatus(msg.payload);
        break;
      case 'homeBgBusy':
        useSkinsStore.getState().receiveHomeBgBusy(msg.payload);
        break;
      case 'cpOverviewData':
        useSkinsStore.getState().receiveCpOverview(msg.payload);
        break;
      case 'cpPackCreated':
        useSkinsStore.getState().receiveCpPackCreated(msg.payload);
        break;
      case 'cpMigrateProgress':
        useSkinsStore.getState().receiveCpMigrateProgress(msg.payload);
        break;
      case 'cpTransitionNotice':
        useSkinsStore.getState().receiveCpTransitionNotice(msg.payload);
        break;
      case 'cpCardsData':
        useSkinsStore.getState().receiveCpCards(msg.payload);
        break;
      case 'cpHeroesData':
        useSkinsStore.getState().receiveCpHeroes(msg.payload);
        break;
      case 'cpCharacterWorkspace':
        useSkinsStore.getState().receiveCpCharacterWorkspace(msg.payload);
        break;
      case 'cpCharacterExportDone':
        useSkinsStore.getState().receiveCpCharacterExportDone(msg.payload);
        break;
      case 'cpAudioData':
        useSkinsStore.getState().receiveCpAudio(msg.payload);
        break;
      case 'cpVideosData':
        useSkinsStore.getState().receiveCpVideos(msg.payload);
        break;
      case 'cpCustomRulesData':
        useSkinsStore.getState().receiveCpCustomRules(msg.payload);
        break;
      case 'cpBundleResourceMods':
        useSkinsStore.getState().receiveCpBundleResourceMods(msg.payload);
        break;
      case 'cpBundleProgress':
        useSkinsStore.getState().receiveCpBundleProgress(msg.payload);
        break;
      case 'cpBundleScanned':
        useSkinsStore.getState().receiveCpBundleScanned(msg.payload);
        break;
      case 'cpBundleImported':
        useSkinsStore.getState().receiveCpBundleImported(msg.payload);
        break;
      case 'usmPrepareProgress':
        useSkinsStore.getState().receiveUsmPrepareProgress(msg.payload);
        break;
      case 'usmCropOpen':
        useSkinsStore.getState().receiveUsmCropOpen(msg.payload);
        break;
      case 'usmConvertProgress':
        useSkinsStore.getState().receiveUsmConvertProgress(msg.payload);
        break;
      case 'usmConvertDone':
        useSkinsStore.getState().receiveUsmConvertDone(msg.payload);
        break;
      case 'usmFfmpegMissing':
        useSkinsStore.getState().receiveUsmFfmpegMissing(msg.payload);
        break;
      case 'mediaToolsStatus':
        useSettingsStore.getState().setMediaToolsStatus(msg.payload as never);
        break;
      case 'mediaToolsDownloadProgress':
        useSettingsStore.getState().setMediaToolsDownloadProgress(msg.payload as never);
        break;
      case 'homeBgConfirmImageReplace': {
        const token = String(msg.payload?.token || '');
        const videoFile = String(msg.payload?.videoFile || '');
        const gameRunning = Boolean(msg.payload?.gameRunning);
        if (!token) break;
        store.openConfirmDelete({
          title: '换成图片？',
          okLabel: '换成图片',
          lines: [
            `会删除模组文件夹里现在的视频背景（${videoFile}），否则游戏会一直先用视频`,
            '你当初选的那个原视频文件不受影响，想换回来再选一次就行',
            gameRunning ? '游戏正在运行时删不掉视频，要先关闭游戏' : '',
          ].filter(Boolean),
          onConfirm: () => post({ type: 'homeBgConfirmImageReplace', token }),
        });
        break;
      }
      case 'skinChanceState':
        useSkinsStore.getState().receiveSkinChanceState(msg.payload);
        break;
      case 'skinChanceDetailState':
        useSkinsStore.getState().receiveSkinChanceDetail(msg.payload);
        break;
      case 'skinChanceBusy':
        useSkinsStore.getState().receiveSkinChanceBusy(msg.payload);
        break;
      case 'skinChanceMarket':
        useSkinsStore.getState().receiveSkinChanceMarket(msg.payload);
        break;
      case 'characterSkins':
        useSkinsStore.getState().receiveCharacterSkins(msg.payload);
        break;
      case 'characterExportTasks':
        useSkinsStore.getState().receiveCharacterExportTasks(msg.payload);
        break;
      case 'characterTemplateState':
        useSkinsStore.getState().receiveCharacterTemplateState(msg.payload);
        break;
      case 'characterCropOpen':
        useSkinsStore.getState().receiveCharacterCropOpen(msg.payload);
        break;
      case 'characterCropSaved':
        useSkinsStore.getState().receiveCharacterCropSaved(msg.payload);
        break;
      case 'characterSchemePackageAttached':
        useSkinsStore.getState().receiveCharacterPackageAttached(msg.payload);
        break;
      case 'characterSchemesSaved':
        useSkinsStore.getState().receiveCharacterSchemesSaved(msg.payload);
        break;
      case 'backgroundList':
        useSkinsStore.getState().receiveBackgroundList(msg.payload);
        break;
      case 'backgroundFrameNeeded':
        useSkinsStore.getState().receiveBackgroundFrameNeeded(msg.payload);
        break;
      case 'backgroundFrameSaved':
        store.showToast('已截取中间一帧，点图片就能用作背景');
        break;
      case 'targetChanged': {
        const prevTarget = store.targetChanged;
        store.setTargetChanged(msg.payload);
        if (
          prevTarget &&
          (prevTarget.targetId !== msg.payload.targetId || prevTarget.kind !== msg.payload.kind)
        ) {
          useWorkshopStore.setState({ loaded: false });
        }
        break;
      }
      case 'modStatus': {
        store.setModStatus(msg.payload);
        if (!useModsStore.getState().recoveryBusy) {
          useModsStore.getState().setBusy(false);
        }
        if (store.targetChanged?.kind !== 'mobile') {
          const mods = msg.payload?.status?.mods ?? [];
          useWorkshopStore.getState().syncInstalledModsFromModStatus(mods);
          const skins = useSkinsStore.getState();
          if (skins.skinChanceAsked && skins.skinChanceState) {
            const scMod = mods.find(
              (m) =>
                String(m.id ?? '').toLowerCase() === 'skinchancemod' ||
                String(m.name ?? '').toLowerCase() === 'skinchancemod',
            );
            const scInstalled = Boolean(scMod);
            const scEnabled = scMod ? scMod.enabled !== false && !scMod.disabledFolder : false;
            const scVer = scMod ? String(scMod.version ?? '') : '';
            if (
              Boolean(skins.skinChanceState.modInstalled) !== scInstalled ||
              Boolean(skins.skinChanceState.modEnabled) !== scEnabled ||
              (skins.skinChanceState.installedVersion || '') !== scVer
            ) {
              if (skins.tab === 'skinchance') {
                post({ type: 'skinChanceGet' });
              } else {
                useSkinsStore.setState({ skinChanceAsked: false });
              }
            }
          }
        }
        break;
      }
      case 'modRecoveryDone':
        useModsStore.getState().setRecoveryBusy(false);
        useModsStore.getState().setBusy(false);
        break;
      case 'modLoaderGameRunningWarning': {
        const mods = useModsStore.getState();
        mods.setBusy(false);
        mods.setRecoveryBusy(false);
        mods.setPackageImportPending(false);
        mods.setGameRunningWarning({
          actionLabel: String(msg.payload?.actionLabel || '更新加载器'),
          message: msg.payload?.message ? String(msg.payload.message) : undefined,
          retryCommand:
            msg.payload?.retry && typeof msg.payload.retry === 'object'
              ? msg.payload.retry
              : undefined,
        });
        break;
      }
      case 'modLoaderProgress': {
        const p = msg.payload as ModLoaderProgress;
        useModsStore.getState().setProgress(p);
        if (p?.phase === 'done') {
          window.setTimeout(() => {
            const cur = useModsStore.getState().progress;
            if (cur?.phase === 'done') useModsStore.getState().setProgress(null);
          }, 4000);
        }
        break;
      }
      case 'modUpdateCheck':
        useModsStore.getState().setUpdateCheckResult(msg.payload);
        useModsStore.getState().setBusy(false);
        break;
      case 'modLoaderConfig':
        useModsStore.getState().setLoaderConfigModal({
          config: msg.payload.config ?? {},
          bootOverlay: msg.payload.bootOverlay ?? {},
          bootOverlayPath: msg.payload.bootOverlayPath,
        });
        break;
      case 'modSpeedhackSync':
        useModsStore.getState().setSpeedSync(msg.payload as never);
        break;
      case 'modConfigFields':
        useModsStore.getState().setModConfigModal({
          fileName: msg.payload.fileName,
          fields: (msg.payload.fields ?? []) as ModConfigField[],
        });
        break;
      case 'modPackageFileSelected':
        if (msg.payload?.path && !useModsStore.getState().packageImportPending) {
          useModsStore.getState().setPackagePickedPath(String(msg.payload.path));
        }
        break;
      case 'modPackageImportResult':
        useModsStore.getState().setPackageImportResult(msg.payload as never);
        break;
      case 'modImportConfirm':
        useModsStore
          .getState()
          .setDowngradeConfirmPackages(
            ((msg.payload?.packages as ModImportDowngradePackage[]) ?? []),
          );
        break;
      case 'modRollbackVersions':
        useModsStore
          .getState()
          .setRollbackVersionsModal(
            ((msg.payload?.versions as ModRollbackVersion[]) ?? []),
          );
        break;
      case 'modLogExportPreview':
        useModsStore.getState().setLogExportPreview(msg.payload as never);
        break;
      case 'modLogExportResult':
        useModsStore.getState().setLogExportResult(msg.payload as never);
        break;
      case 'modBatchUpdateProgress':
        useModsStore.getState().setBatchUpdateProgress(msg.payload as never);
        break;
      case 'modBatchUpdateResult':
        useModsStore.getState().setBatchUpdateResult(msg.payload as never);
        break;
      case 'workshopModVersions': {
        const wsPayload = msg.payload as {
          consentGranted?: boolean;
          source?: string;
          versions?: Record<string, string>;
          manual?: boolean;
          error?: string;
        };
        if (typeof wsPayload.consentGranted === 'boolean') {
          const ws = useWorkshopStore.getState();
          if (wsPayload.consentGranted) ws.setConsent('granted');
          else if (ws.consent === 'unknown') ws.setConsent('required');
        }
        useModsStore.getState().setWorkshopVersions(wsPayload);
        if (wsPayload.manual && wsPayload.error) {
          store.showToast(`检查 Mod 更新失败：${wsPayload.error}`);
        }
        break;
      }
      case 'workshopList': {
        const ws = useWorkshopStore.getState();
        if (!ws.setListResult('mods', msg.payload)) break;
        const modIds = ((msg.payload.items as WorkshopItem[] | undefined) ?? []).map((x) => x.id);
        if (modIds.length) {
          let voterId = 'anon';
          try {
            voterId = localStorage.getItem('forge.voter') || 'anon';
          } catch {
            // ignore
          }
          post({ type: 'workshopStickers', modIds, voterId });
        }
        const pendingMod = ws.pendingExternalMod;
        if (pendingMod && !msg.payload.error) {
          ws.setPendingExternalMod(null);
          ws.openDetailState(pendingMod.id, 'mod');
          store.navigate('workshopDetail');
          post({ type: 'workshopDetail', id: pendingMod.id });
        }
        break;
      }
      case 'workshopResourceList': {
        const ws = useWorkshopStore.getState();
        if (!ws.setListResult('resources', msg.payload)) break;
        const resourceIds = ((msg.payload.items as WorkshopItem[] | undefined) ?? []).map((x) => x.id);
        if (resourceIds.length) {
          let voterId = 'anon';
          try {
            voterId = localStorage.getItem('forge.voter') || 'anon';
          } catch {
            // ignore
          }
          post({ type: 'workshopResourceStickers', resourceIds, voterId });
        }
        const pendingRes = ws.pendingExternalResource;
        if (pendingRes && !msg.payload.error) {
          ws.setPendingExternalResource(null);
          ws.openDetailState(pendingRes.id, 'resource');
          store.navigate('workshopDetail');
          post({ type: 'workshopResourceDetail', id: pendingRes.id });
        }
        break;
      }
      case 'workshopDetail': {
        const ws = useWorkshopStore.getState();
        ws.setDetailResult('mod', msg.payload);
        const mod = msg.payload.mod as WorkshopItem | undefined;
        const detailId = mod?.id || String(msg.payload.id ?? '');
        if (detailId && !ws.stickerCountsByMod[detailId]) {
          let voterId = 'anon';
          try {
            voterId = localStorage.getItem('forge.voter') || 'anon';
          } catch {
            // ignore
          }
          post({ type: 'workshopStickers', modIds: [detailId], voterId });
        }
        break;
      }
      case 'workshopResourceDetail': {
        const ws = useWorkshopStore.getState();
        ws.setDetailResult('resource', msg.payload);
        const res = msg.payload.resource as WorkshopItem | undefined;
        const detailId = res?.id || String(msg.payload.id ?? '');
        if (detailId && !ws.stickerCountsByResource[detailId]) {
          let voterId = 'anon';
          try {
            voterId = localStorage.getItem('forge.voter') || 'anon';
          } catch {
            // ignore
          }
          post({ type: 'workshopResourceStickers', resourceIds: [detailId], voterId });
        }
        break;
      }
      case 'workshopAuthor': {
        const ws = useWorkshopStore.getState();
        ws.setAuthorResult(msg.payload);
        const author = msg.payload.author as { mods?: WorkshopItem[]; resources?: WorkshopItem[] } | undefined;
        if (author) {
          let voterId = 'anon';
          try {
            voterId = localStorage.getItem('forge.voter') || 'anon';
          } catch {
            // ignore
          }
          const modIds = (author.mods ?? []).map((m) => m.id).filter(Boolean);
          const resourceIds = (author.resources ?? []).map((r) => r.id).filter(Boolean);
          if (modIds.length) post({ type: 'workshopStickers', modIds, voterId });
          if (resourceIds.length) post({ type: 'workshopResourceStickers', resourceIds, voterId });
        }
        break;
      }
      case 'workshopPostCommentResult': {
        useWorkshopStore.getState().applyCommentResult(msg.payload);
        if (msg.payload.ok) {
          store.showToast('留言已发送给作者');
        } else if (msg.payload.error) {
          store.showToast(String(msg.payload.error));
        }
        break;
      }
      case 'workshopMediaCached':
        useWorkshopStore.getState().applyMediaCached(msg.payload);
        useForgeStore.getState().applyMediaCached(msg.payload);
        break;
      case 'workshopOpenMod': {
        const ws = useWorkshopStore.getState();
        const id = msg.payload?.id;
        if (!id) break;
        if (ws.consent === 'granted') {
          ws.openDetailState(id, 'mod');
          store.navigate('workshopDetail');
          post({ type: 'workshopDetail', id });
        } else {
          ws.setPendingExternalMod({ id, version: msg.payload?.version });
          store.navigate('workshop');
          ws.openConsentModal();
        }
        break;
      }
      case 'workshopOpenResource': {
        const ws = useWorkshopStore.getState();
        const id = msg.payload?.id;
        if (!id) break;
        if (ws.consent === 'granted') {
          ws.openDetailState(id, 'resource');
          store.navigate('workshopDetail');
          post({ type: 'workshopResourceDetail', id });
        } else {
          ws.setPendingExternalResource({ id, version: msg.payload?.version });
          store.navigate('workshop');
          ws.openConsentModal();
        }
        break;
      }
      case 'workshopProgress':
      case 'workshopResourceProgress':
        useWorkshopStore.getState().setProgress(msg.payload as unknown as WorkshopProgress);
        if (msg.type === 'workshopProgress') {
          useSkinsStore.getState().receiveSkinChanceWorkshopEvent('workshopProgress', msg.payload);
        }
        break;
      case 'workshopResult':
      case 'workshopResourceResult': {
        if (msg.type === 'workshopResult') {
          useSkinsStore.getState().receiveSkinChanceWorkshopEvent('workshopResult', msg.payload);
        }
        const isRes = msg.type === 'workshopResourceResult';
        const kind = isRes ? 'resource' : 'mod';
        const ws = useWorkshopStore.getState();
        const listMatch = ws.items.find((x) => x.id === msg.payload.id)?.name;
        const marketTitle = listMatch || (ws.detail?.id === msg.payload.id ? ws.detail?.name : '') || '';
        ws.setInstallResult(kind, msg.payload);
        if (msg.payload.success) {
          const pName = String(msg.payload.name ?? '');
          if (pName && marketTitle && pName !== marketTitle) {
            store.showToast(
              `${String(msg.payload.message ?? '安装成功')} 市场上的「${marketTitle}」在模组页叫「${pName}」，排在列表最前面。`,
            );
          } else {
            store.showToast(String(msg.payload.message || '安装完成'));
          }
        } else if (msg.payload.cancelled) {
          store.showToast(String(msg.payload.message || '已取消'));
        } else {
          store.showToast(String(msg.payload.message || '安装失败'));
        }
        window.setTimeout(
          () => {
            const cur = useWorkshopStore.getState();
            if (cur.installStatus && cur.installStatus !== 'running') {
              cur.dismissInstallToast();
            }
          },
          msg.payload.success || msg.payload.cancelled ? 4500 : 10000,
        );
        if (isRes && ws.detail?.id === msg.payload.id && ws.detailKind === 'resource') {
          post({ type: 'workshopResourceDetail', id: msg.payload.id });
        } else if (!isRes && ws.detail?.id === msg.payload.id && ws.detailKind === 'mod') {
          post({ type: 'workshopDetail', id: msg.payload.id });
        }
        break;
      }
      case 'workshopInstallConfirm':
        useWorkshopStore
          .getState()
          .setDowngradeConfirmPackages(
            ((msg.payload?.packages as Array<{ name: string; from: string; to: string }>) ?? []),
          );
        break;
      case 'workshopConsentRequired': {
        const ws = useWorkshopStore.getState();
        ws.setLoading(false);
        ws.setConsent('required');
        ws.openConsentModal();
        useSkinsStore.getState().receiveSkinChanceWorkshopEvent('workshopConsentRequired', msg.payload);
        break;
      }
      case 'workshopConsent':
        if (msg.payload?.granted ?? msg.payload?.accepted) {
          const ws = useWorkshopStore.getState();
          ws.setConsent('granted');
          ws.closeConsentModal(false);
          post({ type: 'forgeAuthInit' });
          store.showToast('已开启市场功能');
          const requestId = ws.beginListRequest(1);
          post(
            ws.catalog === 'resources'
              ? {
                  type: 'workshopResourceList',
                  resourceType: ws.resourceType || '',
                  query: ws.query,
                  tag: ws.tag,
                  rating: ws.rating || '',
                  sort: ws.sort,
                  status: ws.statusFilter,
                  page: 1,
                  requestId,
                }
              : {
                  type: 'workshopList',
                  query: ws.query,
                  tag: ws.tag,
                  sort: ws.sort,
                  status: ws.statusFilter,
                  page: 1,
                  requestId,
                },
          );
        }
        break;
      case 'workshopStickers':
        useWorkshopStore.getState().applyStickersBulk(msg.payload);
        break;
      case 'workshopStickerCatalog':
        useWorkshopStore.getState().applyStickerCatalog(msg.payload);
        break;
      case 'workshopStickerCatalogProgress':
        useWorkshopStore.getState().applyStickerCatalogProgress(msg.payload);
        break;
      case 'workshopStickerToggle':
        useWorkshopStore.getState().applyStickerToggle(msg.payload);
        break;
      case 'workshopResourceStickers':
        useWorkshopStore.getState().applyResourceStickersBulk(msg.payload);
        break;
      case 'workshopResourceStickerToggle':
        useWorkshopStore.getState().applyResourceStickerToggle(msg.payload);
        break;
      case 'modProfiles':
        store.setModProfiles(msg.payload);
        break;
      case 'modProfilePlan':
        useModsStore.getState().setProfilePlanModal(msg.payload as unknown as ModProfilePlan);
        break;
      case 'modProfileApplyResult':
        useModsStore
          .getState()
          .setProfileApplyResultModal(msg.payload as unknown as ModProfileApplyResult);
        break;
      case 'modProfilePackageExportResult':
        useModsStore.getState().setProfileBusy(false);
        break;
      case 'modProfilePackageInspection':
        useModsStore
          .getState()
          .setProfilePackageInspectionModal(msg.payload as unknown as ModProfilePackageInspection);
        break;
      case 'modProfilePackageImportResult': {
        const res = msg.payload as unknown as ModProfilePackageImportResult;
        const hasDetails =
          !res?.ok ||
          (res?.skipped?.length ?? 0) > 0 ||
          (res?.warnings?.length ?? 0) > 0 ||
          (res?.keptFiles?.length ?? 0) > 0;
        if (hasDetails) {
          useModsStore.getState().setProfilePackageImportResultModal(res ?? null);
        } else {
          useModsStore.getState().setProfilePackageImportResultModal(null);
        }
        break;
      }
      case 'modHistoryEntries':
        useModsStore.getState().setHistoryModal({
          entries: (msg.payload?.entries as ModHistoryEntry[]) ?? [],
          gameRunning: Boolean(msg.payload?.gameRunning),
        });
        break;
      case 'modHistoryRollbackResult': {
        const res = msg.payload as unknown as ModHistoryRollbackResult;
        if (res?.ok) {
          useModsStore.getState().setProfileBusy(false);
          post({ type: 'modHistoryList' });
        } else {
          useModsStore.getState().setRollbackConflictModal(res ?? null);
        }
        break;
      }
      case 'appUpdateState':
        store.setAppUpdateState(msg.payload);
        break;
      case 'changelog':
        if (msg.payload?.markdown) {
          store.refreshChangelogModal({ appMarkdown: msg.payload.markdown, appSource: 'bundled' });
        }
        break;
      case 'loaderChangelog':
        if (msg.payload?.markdown) {
          store.refreshChangelogModal({
            loaderMarkdown: msg.payload.markdown,
            loaderSource: msg.payload.source || 'github',
          });
        }
        break;
      case 'changelogModal':
        store.openChangelogModal(msg.payload);
        break;
      case 'changelogModalRefresh':
        store.refreshChangelogModal(msg.payload);
        break;
      case 'toysLog':
        useSettingsStore.getState().appendLog(msg.payload);
        break;
      case 'toysLogsBatch':
        useSettingsStore.getState().appendLogsBatch(msg.payload?.lines ?? []);
        break;
      case 'toysLogHistory':
        useSettingsStore.getState().mergeLogHistory(msg.payload?.lines ?? []);
        break;
      case 'gameDataCleanupStatus':
        useSettingsStore.getState().setCleanupStatus(msg.payload as never);
        break;
      case 'toysStorageStatus':
        useSettingsStore.getState().setToysStorageStatus(msg.payload as never);
        break;
      case 'gameDataCleanupDone':
        useSettingsStore.getState().setCleanupDone(msg.payload as never);
        break;
      case 'gameDataMigrationStatus':
        useSettingsStore.getState().setMigrationStatus(msg.payload as never);
        break;
      case 'gameDataMigrationPicked':
        useSettingsStore.getState().setMigrationPicked(msg.payload as never);
        break;
      case 'gameDataMigrationProgress':
        useSettingsStore.getState().setMigrationBusy(true, msg.payload as never);
        break;
      case 'gameDataMigrationDone':
        useSettingsStore.getState().setMigrationDone(msg.payload as never);
        break;
      case 'appUninstallInfo':
        useSettingsStore.getState().openUninstallInfo(msg.payload as never);
        break;
      case 'appUninstallResult':
        useSettingsStore.getState().setUninstallResult(msg.payload as never);
        break;
      case 'devices':
        useDevicesStore.getState().receiveDevices(msg.payload);
        break;
      case 'deviceOfflineAdded':
        useDevicesStore.getState().receiveOfflineAdded(
          msg.payload as unknown as { targetId?: string; note?: string },
        );
        break;
      case 'deviceActive':
        useDevicesStore.getState().receiveDeviceActive(msg.payload);
        break;
      case 'deviceEnvReport':
        useDevicesStore
          .getState()
          .receiveEnvReport(msg.payload as unknown as MobileEnvironmentReportDto);
        break;
      case 'deviceDetectProgress':
        useDevicesStore.getState().receiveDetectProgress(msg.payload);
        break;
      case 'deviceDetectReport':
        useDevicesStore
          .getState()
          .receiveDetectReport(msg.payload as unknown as MobileDetectReportDto);
        break;
      case 'deviceAdbScanResult':
        useDevicesStore.getState().receiveAdbScanResult(
          msg.payload as unknown as {
            found: boolean;
            path?: string;
            candidates?: string[];
            message: string;
          },
        );
        break;
      case 'devicePackages':
        useDevicesStore.getState().receivePackages(
          msg.payload as unknown as {
            targetId: string;
            packages: MobilePackageCandidateDto[];
          },
        );
        break;
      case 'deviceMods':
        useDevicesStore.getState().receiveMods(
          msg.payload as unknown as {
            targetId: string;
            mods: MobileModEntryDto[];
          },
        );
        break;
      case 'deviceModConfig':
        useDevicesStore.getState().receiveModConfig(
          msg.payload as unknown as {
            targetId: string;
            modId: string;
            path: string;
            text: string;
            fields: MobileConfigFieldDto[];
          },
        );
        break;
      case 'deviceSkins':
        useDevicesStore
          .getState()
          .receiveSkins(msg.payload as unknown as MobileSkinStateDto);
        break;
      case 'deviceContentPacks':
        useDevicesStore
          .getState()
          .receiveContentPacks(msg.payload as unknown as MobileContentPackStateDto);
        break;
      case 'deviceOperationResult':
        useDevicesStore.getState().receiveOperationResult(
          msg.payload as unknown as MobileOperationResultDto,
          (msg as { targetId?: string }).targetId,
        );
        break;
      case 'devicePullResult':
        useDevicesStore.getState().receivePullResult(msg.payload);
        break;
      case 'deviceLoaderCheckResult':
        useDevicesStore.getState().receiveLoaderCheckResult(msg.payload);
        break;
      case 'deviceLog':
        useDevicesStore
          .getState()
          .receiveDeviceLog(msg.payload as unknown as MobileLogEntryDto);
        break;
      case 'deviceFilesListed':
        useDevicesStore
          .getState()
          .receiveFilesListed(msg.payload as unknown as MobileFileListResultDto);
        break;
      case 'deviceFilePreview':
        useDevicesStore
          .getState()
          .receiveFilePreview(msg.payload as unknown as MobileFilePreviewResultDto);
        break;
      case 'deviceFilesOpResult':
        useDevicesStore
          .getState()
          .receiveFilesOpResult(msg.payload as unknown as MobileOperationResultDto);
        break;
      case 'myAccountMarket': {
        if (store.currentPage !== 'account') {
          const marketId = String((msg as { payload?: { id?: string } }).payload?.id ?? '');
          if (marketId) {
            const ws = useWorkshopStore.getState();
            if (ws.consent === 'granted') {
              ws.openDetailState(marketId, 'mod');
              store.navigate('workshopDetail');
              post({ type: 'workshopDetail', id: marketId });
            } else {
              ws.setPendingExternalMod({ id: marketId });
              store.navigate('workshop');
              ws.openConsentModal();
            }
          }
        }
        break;
      }
      default:
        if (msg.type.startsWith('forge')) {
          const forgePayload = ((msg as { payload?: Record<string, unknown> }).payload ?? {}) as Record<
            string,
            unknown
          >;
          const forge = useForgeStore.getState();
          switch (msg.type) {
            case 'forgeAuthState':
              forge.receiveAuthState(forgePayload as unknown as ForgeAuthStatePayload);
              break;
            case 'forgeDeviceAuthState':
              forge.receiveDeviceAuthState(forgePayload as unknown as ForgeDeviceAuthStatePayload);
              break;
            case 'forgeNotificationsUnread':
              forge.receiveUnreadCount(forgePayload as { unreadCount?: number });
              break;
            case 'forgeNotificationsList':
              forge.receiveNotificationsList(forgePayload as never);
              break;
            case 'forgeRankings':
              forge.receiveRankings(forgePayload as { kind: string; data?: unknown });
              break;
            case 'forgeAnnouncements':
              forge.receiveAnnouncements(forgePayload as never);
              break;
            case 'forgeModSubmitConfig':
              forge.receiveModSubmitConfig(forgePayload as never);
              break;
            case 'forgeModSubmitDraft':
              forge.receiveModSubmitDraft(forgePayload as never);
              break;
            case 'forgeResSubmitConfig':
              forge.receiveResSubmitConfig(forgePayload as never);
              break;
            case 'forgeResUploadProgress':
              forge.receiveResUploadProgress(forgePayload as unknown as ForgeResourceUploadProgress);
              break;
            case 'forgeResSubmitDraft':
              forge.receiveResSubmitDraft(forgePayload as never);
              break;
            case 'forgeSubmissionsList':
              forge.receiveSubmissionsList(forgePayload as never);
              break;
            case 'forgeSubmissionDetail':
              forge.receiveSubmissionDetail(forgePayload as { kind: string; data?: unknown });
              break;
            case 'forgeCpStagedForSubmit':
              useSkinsStore.getState().closeExportMetaModal();
              forge.receiveCpStagedForSubmit(forgePayload as unknown as ForgeCpStagedPackage);
              store.navigate('workshop');
              break;
            case 'forgeConsoleOverview':
              forge.receiveConsoleOverview(forgePayload as never);
              break;
            case 'forgeConsoleOverviewStats':
              forge.receiveConsoleOverviewStats(forgePayload as never);
              break;
            case 'forgeConsoleModDetail':
              forge.receiveConsoleModDetail(forgePayload as never);
              break;
            case 'forgeConsoleResDetail':
              forge.receiveConsoleResDetail(forgePayload as never);
              break;
            case 'forgeConsoleWorkStats':
              forge.receiveConsoleWorkStats(forgePayload as never);
              break;
            case 'forgeConsoleWorkComments':
              forge.receiveConsoleWorkComments(forgePayload as never);
              break;
            case 'forgeWebhooksList':
              forge.receiveWebhooksList(forgePayload as never);
              break;
            case 'forgeWebhookDeliveries':
              forge.receiveWebhookDeliveries(forgePayload as never);
              break;
            case 'forgeTokensList':
              forge.receiveTokensList(forgePayload as never);
              break;
            case 'forgeAccountProfile':
              forge.receiveAccountProfile(forgePayload as never);
              break;
            case 'forgeActionResult': {
              const res = forgePayload as unknown as ForgeActionResultPayload;
              forge.receiveActionResult(res);
              if (!res.ok && !res.cancelled && res.error) {
                store.showToast(res.error);
              }
              break;
            }
          }
          break;
        }
        if (msg.type.startsWith('hub')) {
          const hubPayload = ((msg as { payload?: Record<string, unknown> }).payload ?? {}) as Record<
            string,
            unknown
          >;
          useHubStore.getState().handleHostMessage(msg.type, hubPayload);
          if (msg.type === 'hubError') {
            store.showToast(String(hubPayload.message ?? hubPayload.error ?? '大厅操作失败'));
          } else if (msg.type === 'hubAuthSuccess') {
            store.showToast(`欢迎，${String(hubPayload.displayName ?? hubPayload.userId ?? '玩家')}`);
          }
        }
        break;
    }
  });
}
