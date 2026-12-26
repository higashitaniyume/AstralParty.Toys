import { useState } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import {
  ImportIcon,
  NavSkinsIcon,
  PlayingCardsIcon,
  RefreshIcon,
  SlidersIcon,
  TrashIcon,
} from '@/ui/icons';
import { AlertTriangleIcon, LayersIcon } from './devicesIcons';
import type {
  MobileContentPackStateDto,
  MobileSkinStateDto,
  MobileTargetDto,
} from './devicesStore';
import styles from './DevicesPage.module.css';

const LEGACY_KIND_LABELS: Record<string, string> = {
  card_skin: '旧版卡面',
  audio_skin: '旧版音效',
  character_package: '旧版角色皮肤',
};

interface DeviceContentPatcherTabProps {
  target: MobileTargetDto;
  busy: boolean;
  cpState?: MobileContentPackStateDto;
  legacySkins?: MobileSkinStateDto;
  onSetBusyLabel: (label: string) => void;
}

export function DeviceContentPatcherTab({
  target,
  busy,
  cpState,
  legacySkins,
  onSetBusyLabel,
}: DeviceContentPatcherTabProps) {
  const { ts } = useI18n();
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);
  const [expandedOptionsPack, setExpandedOptionsPack] = useState<string | null>(null);
  const [legacyPanelOpen, setLegacyPanelOpen] = useState(false);

  const settings = cpState?.settings;
  const disabledOps = !target.online || busy;

  const toggleSetting = (
    key: 'enabled' | 'fixCharacterFlicker' | 'enableUsmCardVideos' | 'debugLogging',
    next: boolean,
  ) => {
    onSetBusyLabel(ts('保存设备 Content Patcher 设置'));
    post({
      type: 'deviceCpSaveSettings',
      targetId: target.id,
      [key]: next,
    });
  };

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {/* Content Patcher 主面板 */}
      <div className={`v2-card ${styles.dvCard}`}>
        <div className={styles.dvPanelToolbar}>
          <h3 className={styles.dvCardTitle}>
            <LayersIcon />
            <span>{ts('设备 Content Patcher 内容包')}</span>
          </h3>
          <div className={styles.dvPanelToolbarRight}>
            <button
              type="button"
              className="v2-btn line sm"
              disabled={disabledOps}
              onClick={() => {
                onSetBusyLabel(ts('导入内容包或旧皮肤到设备'));
                post({ type: 'deviceCpImportZip', targetId: target.id });
              }}
            >
              <ImportIcon />
              <span>{ts('导入内容包 / 旧皮肤 (.zip)…')}</span>
            </button>
            <button
              type="button"
              className="v2-btn primary sm"
              disabled={disabledOps}
              onClick={() => {
                onSetBusyLabel(ts('读取设备内容包'));
                post({ type: 'deviceContentPacks', targetId: target.id });
              }}
            >
              <RefreshIcon />
              <span>{ts('刷新列表')}</span>
            </button>
          </div>
        </div>

        {cpState ? (
          <>
            <div className={styles.dvDeviceBadges}>
              <span className={styles.dvPill}>
                {ts('目录')}: {cpState.packsRoot || '—'}
              </span>
              <span
                className={`${styles.dvPill} ${settings?.modInstalled
                    ? settings.modEnabledInLoader
                      ? 'ok'
                      : 'warn'
                    : 'warn'}`}
              >
                {settings?.modInstalled
                  ? settings.modEnabledInLoader
                    ? ts('ContentPatcherMod 已启用')
                    : ts('ContentPatcherMod 已停用')
                  : ts('未检测到 ContentPatcherMod')}
              </span>
              <span className={styles.dvPill}>
                {ts('内容包')}: {cpState.packs.length}
              </span>
            </div>

            {settings && settings.activeLegacyMods.length > 0 ? (
              <div className={`${styles.dvAlert} warn`}>
                <AlertTriangleIcon />
                <div className={styles.dvAlertContent} style={{ display: 'grid', gap: 8 }}>
                  <div>
                    {ts('检测到旧版皮肤模组仍在启用：')}
                    <strong>{settings.activeLegacyMods.join('、')}</strong>
                    {ts('，可能与 ContentPatcher 冲突。')}
                  </div>
                  <div>
                    <button
                      type="button"
                      className="v2-btn line sm"
                      disabled={disabledOps || !settings.modInstalled}
                      onClick={() => {
                        onSetBusyLabel(ts('停用旧皮肤模组并启用 ContentPatcher'));
                        post({ type: 'deviceCpTransitionLegacyMods', targetId: target.id });
                      }}
                    >
                      {ts('一键停用旧模组并启用 ContentPatcher')}
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {cpState.issues && cpState.issues.length > 0 ? (
              <div className={`${styles.dvAlert} warn`}>
                <AlertTriangleIcon />
                <div className={styles.dvAlertContent}>
                  {cpState.issues.map((iss, idx) => (
                    <div key={idx}>{iss}</div>
                  ))}
                </div>
              </div>
            ) : null}

            {settings ? (
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 16,
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: 'var(--gp-surface-soft, rgba(128,128,128,0.08))',
                  fontSize: 13,
                }}
              >
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontWeight: 500 }}>{ts('启用 ContentPatcher')}</span>
                  <label
                    className="v2-switch"
                    title={settings.enabled ? ts('已启用') : ts('已停用')}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(settings.enabled)}
                      disabled={disabledOps}
                      aria-label={ts('启用 ContentPatcher')}
                      onChange={(e) => toggleSetting('enabled', e.target.checked)}
                    />
                    <span />
                  </label>
                </div>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.fixCharacterFlicker)}
                    disabled={disabledOps}
                    onChange={(e) => toggleSetting('fixCharacterFlicker', e.target.checked)}
                  />
                  <span>{ts('修复角色闪烁')}</span>
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.enableUsmCardVideos)}
                    disabled={disabledOps}
                    onChange={(e) => toggleSetting('enableUsmCardVideos', e.target.checked)}
                  />
                  <span>{ts('启用 .usm 动态卡面')}</span>
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.debugLogging)}
                    disabled={disabledOps}
                    onChange={(e) => toggleSetting('debugLogging', e.target.checked)}
                  />
                  <span>{ts('调试日志')}</span>
                </label>
              </div>
            ) : null}

            {cpState.packs.length === 0 ? (
              <p className={styles.dvMuted}>
                {ts('设备上暂无 Content Patcher 内容包。可从上方导入内容包或旧版皮肤 ZIP（将自动转换），或在「资源市场」直接安装到设备。')}
              </p>
            ) : (
              <div className={styles.dvList}>
                {cpState.packs.map((pack) => {
                  const schemaKeys = Object.keys(pack.configSchema || {});
                  const isOptsOpen = expandedOptionsPack === pack.id;
                  const ruleTags: string[] = [];
                  if (pack.textureRules > 0) ruleTags.push(`${ts('贴图')} ${pack.textureRules}`);
                  if (pack.characterAnimRules > 0) ruleTags.push(`${ts('角色动画')} ${pack.characterAnimRules}`);
                  if (pack.audioRules > 0) ruleTags.push(`${ts('音效')} ${pack.audioRules}`);
                  if (pack.videoRules > 0) ruleTags.push(`${ts('视频')} ${pack.videoRules}`);
                  if (pack.otherRules > 0) ruleTags.push(`${ts('其他')} ${pack.otherRules}`);

                  return (
                    <div
                      key={pack.folderName}
                      className={`${styles.dvItemRow}${!pack.enabled ? ` ${styles.isDisabled}` : ''}`}
                      style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                        <div className={styles.dvItemMain}>
                          <div className={styles.dvItemTitle}>
                            <NavSkinsIcon style={{ width: 15, height: 15 }} />
                            <span>{pack.name || pack.id}</span>
                            <span className={styles.dvPill}>v{pack.version || '1.0.0'}</span>
                            <span className={`${styles.dvPill} ${pack.enabled ? 'ok' : ''}`}>
                              {pack.enabled ? ts('已启用') : ts('已停用')}
                            </span>
                            <span className={styles.dvPill}>
                              {pack.totalRules} {ts('条规则')}
                            </span>
                            {pack.license ? <span className={styles.dvPill}>{pack.license}</span> : null}
                          </div>
                          {pack.description ? (
                            <div className={styles.dvItemDesc}>{pack.description}</div>
                          ) : null}
                          {pack.parseError ? (
                            <div className={styles.dvItemDesc} style={{ color: 'var(--gp-danger, #e55353)' }}>
                              {pack.parseError}
                            </div>
                          ) : null}
                          <div className={styles.dvItemSub}>
                            {pack.id}
                            {pack.author ? ` · ${pack.author}` : ''}
                            {ruleTags.length > 0 ? ` · ${ruleTags.join(' / ')}` : ''}
                          </div>
                        </div>

                        <div className={styles.dvItemActions}>
                          {schemaKeys.length > 0 ? (
                            <button
                              type="button"
                              className="v2-btn line sm"
                              disabled={disabledOps}
                              onClick={() =>
                                setExpandedOptionsPack(isOptsOpen ? null : pack.id)
                              }
                            >
                              <SlidersIcon />
                              <span>{ts('选项')}</span>
                            </button>
                          ) : null}
                          <label
                            className="v2-switch"
                            title={pack.enabled ? ts('已启用') : ts('已停用')}
                          >
                            <input
                              type="checkbox"
                              checked={pack.enabled}
                              disabled={disabledOps}
                              aria-label={`${ts('启用')} ${pack.name || pack.id}`}
                              onChange={(e) => {
                                const next = e.target.checked;
                                onSetBusyLabel(
                                  `${next ? ts('启用内容包') : ts('停用内容包')}: ${pack.name || pack.id}`,
                                );
                                post({
                                  type: 'deviceCpSetPackEnabled',
                                  targetId: target.id,
                                  packId: pack.id,
                                  enabled: next,
                                });
                              }}
                            />
                            <span />
                          </label>
                          <button
                            type="button"
                            className={`v2-btn ghost sm ${styles.dvDangerBtn}`}
                            disabled={disabledOps}
                            onClick={() => {
                              openConfirmDelete({
                                title: '删除设备内容包',
                                lines: [
                                  `确定要从设备移除内容包「${pack.name || pack.id}」吗？`,
                                ],
                                okLabel: '删除',
                                onConfirm: () => {
                                  onSetBusyLabel(`${ts('删除内容包')}: ${pack.id}`);
                                  post({
                                    type: 'deviceCpDeletePack',
                                    targetId: target.id,
                                    packId: pack.folderName,
                                  });
                                },
                              });
                            }}
                          >
                            <TrashIcon />
                          </button>
                        </div>
                      </div>

                      {isOptsOpen && schemaKeys.length > 0 ? (
                        <div
                          style={{
                            display: 'grid',
                            gap: 8,
                            paddingTop: 8,
                            borderTop: '1px solid var(--gp-border, rgba(128,128,128,0.2))',
                          }}
                        >
                          {schemaKeys.map((optKey) => {
                            const entry = pack.configSchema[optKey];
                            const allowValues = (entry?.allowValues || '')
                              .split(',')
                              .map((v) => v.trim())
                              .filter(Boolean);
                            const currentVal =
                              pack.selectedOptions?.[optKey] ?? entry?.default ?? '';
                            return (
                              <div
                                key={optKey}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 12,
                                }}
                              >
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontWeight: 500, fontSize: 13 }}>{optKey}</div>
                                  {entry?.description ? (
                                    <div className={styles.dvMuted} style={{ fontSize: 12 }}>
                                      {entry.description}
                                    </div>
                                  ) : null}
                                </div>
                                {allowValues.length > 0 ? (
                                  <select
                                    className="v2-select"
                                    style={{ width: 'auto', minWidth: 140 }}
                                    value={currentVal}
                                    disabled={disabledOps}
                                    onChange={(e) => {
                                      onSetBusyLabel(`${ts('保存选项')}: ${optKey}`);
                                      post({
                                        type: 'deviceCpSetPackOption',
                                        targetId: target.id,
                                        packId: pack.id,
                                        optionKey: optKey,
                                        value: e.target.value,
                                      });
                                    }}
                                  >
                                    {allowValues.map((val) => (
                                      <option key={val} value={val}>
                                        {val}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <input
                                    type="text"
                                    className={`v2-input ${styles.dvInput}`}
                                    style={{ maxWidth: 180 }}
                                    defaultValue={currentVal}
                                    disabled={disabledOps}
                                    onBlur={(e) => {
                                      if (e.target.value === currentVal) return;
                                      onSetBusyLabel(`${ts('保存选项')}: ${optKey}`);
                                      post({
                                        type: 'deviceCpSetPackOption',
                                        targetId: target.id,
                                        packId: pack.id,
                                        optionKey: optKey,
                                        value: e.target.value,
                                      });
                                    }}
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <p className={styles.dvMuted}>{ts('请点击「刷新列表」读取设备上的 Content Patcher 内容包。')}</p>
        )}
      </div>

      {/* 设备内旧版皮肤一键迁移 */}
      {cpState && cpState.legacyCandidates.length > 0 ? (
        <div className={`v2-card ${styles.dvCard}`}>
          <div className={styles.dvPanelToolbar}>
            <h3 className={styles.dvCardTitle}>
              <PlayingCardsIcon />
              <span>{ts('检测到设备上的旧版皮肤（可一键迁移至 Content Patcher）')}</span>
            </h3>
          </div>
          <p className={styles.dvMuted} style={{ marginTop: 0 }}>
            {ts('迁移会将设备上的旧版卡面、音效或角色皮肤转换为标准 Content Patcher 内容包并自动停用旧皮肤模组，原旧目录保持不动。')}
          </p>
          <div className={styles.dvList}>
            {cpState.legacyCandidates.map((cand) => (
              <div key={`${cand.kind}:${cand.id}`} className={styles.dvItemRow}>
                <div className={styles.dvItemMain}>
                  <div className={styles.dvItemTitle}>
                    <span className={styles.dvPill}>
                      {ts(LEGACY_KIND_LABELS[cand.kind] ?? cand.kind)}
                    </span>
                    <span>{cand.name || cand.id}</span>
                  </div>
                  <div className={styles.dvItemSub}>
                    {cand.id} · {cand.detail}
                  </div>
                </div>
                <div className={styles.dvItemActions}>
                  <button
                    type="button"
                    className="v2-btn primary sm"
                    disabled={disabledOps}
                    onClick={() => {
                      onSetBusyLabel(`${ts('迁移旧版皮肤')}: ${cand.name || cand.id}`);
                      post({
                        type: 'deviceCpMigrateLegacy',
                        targetId: target.id,
                        kind: cand.kind,
                        sourceId: cand.id,
                      });
                    }}
                  >
                    {ts('迁移为内容包')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* 旧版卡面方案兼容折叠面板 */}
      <details
        className={`v2-card ${styles.dvCard}`}
        open={legacyPanelOpen}
        onToggle={(e) => {
          const isOpen = (e.currentTarget as HTMLDetailsElement).open;
          setLegacyPanelOpen(isOpen);
          if (isOpen && !legacySkins && target.online && !busy) {
            onSetBusyLabel(ts('读取设备旧版卡面方案'));
            post({ type: 'deviceSkins', targetId: target.id });
          }
        }}
      >
        <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 14, userSelect: 'none' }}>
          {ts('旧版卡面方案管理（兼容 CardSkinMod）')}
        </summary>
        <div style={{ marginTop: 12, display: 'grid', gap: 10 }}>
          <div className={styles.dvPanelToolbar}>
            <span className={styles.dvMuted}>
              {ts('仅供仍使用旧版 CardSkinMod 的设备兼容维护；新加载器请优先使用上方 Content Patcher。')}
            </span>
            <div className={styles.dvPanelToolbarRight}>
              <button
                type="button"
                className="v2-btn line sm"
                disabled={disabledOps}
                onClick={() => {
                  onSetBusyLabel(ts('导入旧版卡面方案到设备'));
                  post({ type: 'deviceImportSkin', targetId: target.id });
                }}
              >
                <ImportIcon />
                <span>{ts('导入旧卡面 (.zip)…')}</span>
              </button>
              <button
                type="button"
                className="v2-btn line sm"
                disabled={disabledOps}
                onClick={() => {
                  onSetBusyLabel(ts('读取设备旧版卡面方案'));
                  post({ type: 'deviceSkins', targetId: target.id });
                }}
              >
                <RefreshIcon />
                <span>{ts('刷新')}</span>
              </button>
            </div>
          </div>

          {legacySkins ? (
            <>
              <div className={styles.dvDeviceBadges}>
                <span className={styles.dvPill}>
                  {ts('目录')}: {legacySkins.skinsRoot || '—'}
                </span>
                <span className={`${styles.dvPill} ${legacySkins.cardSkinModPresent ? 'ok' : 'warn'}`}>
                  {legacySkins.cardSkinModPresent
                    ? ts('CardSkinMod 已安装')
                    : ts('未检测到 CardSkinMod')}
                </span>
                <span className={`${styles.dvPill} ${legacySkins.hasDefaultPool ? 'ok' : ''}`}>
                  {legacySkins.hasDefaultPool ? ts('含默认卡面底池') : ts('无默认卡面底池')}
                </span>
              </div>

              {legacySkins.profiles.length === 0 ? (
                <p className={styles.dvMuted}>{ts('设备上暂无旧版卡面方案。')}</p>
              ) : (
                <div className={styles.dvList}>
                  {legacySkins.profiles.map((prof) => (
                    <div key={prof.name} className={styles.dvItemRow}>
                      <div className={styles.dvItemMain}>
                        <div className={styles.dvItemTitle}>
                          <NavSkinsIcon style={{ width: 15, height: 15 }} />
                          <span>{prof.displayName || prof.name}</span>
                          <span className={styles.dvPill}>
                            {prof.cardCount} {ts('张')}
                          </span>
                          {prof.active ? (
                            <span className={`${styles.dvPill} ok`}>{ts('当前生效')}</span>
                          ) : null}
                          {prof.isDefault ? (
                            <span className={styles.dvPill}>{ts('默认底池')}</span>
                          ) : null}
                        </div>
                        <div className={styles.dvItemSub}>
                          {prof.name}
                          {prof.author ? ` · ${prof.author}` : ''}
                        </div>
                      </div>
                      <div className={styles.dvItemActions}>
                        {!prof.isDefault ? (
                          <>
                            <button
                              type="button"
                              className="v2-btn line sm"
                              disabled={disabledOps}
                              onClick={() => {
                                onSetBusyLabel(`${ts('迁移旧版卡面')}: ${prof.displayName || prof.name}`);
                                post({
                                  type: 'deviceCpMigrateLegacy',
                                  targetId: target.id,
                                  kind: 'card_skin',
                                  sourceId: prof.name,
                                });
                              }}
                            >
                              {ts('迁移至 Content Patcher')}
                            </button>
                            <label
                              className="v2-switch"
                              title={prof.active ? ts('已启用') : ts('已停用')}
                            >
                              <input
                                type="checkbox"
                                checked={prof.active}
                                disabled={disabledOps || !legacySkins.cardSkinModPresent}
                                aria-label={`${ts('启用')} ${prof.displayName || prof.name}`}
                                onChange={(e) => {
                                  const next = e.target.checked;
                                  onSetBusyLabel(
                                    next
                                      ? `${ts('启用卡面方案')}: ${prof.name}`
                                      : ts('停用旧版卡面方案'),
                                  );
                                  post({
                                    type: 'deviceSetSkin',
                                    targetId: target.id,
                                    profile: next ? prof.name : '__game_default__',
                                  });
                                }}
                              />
                              <span />
                            </label>
                            <button
                              type="button"
                              className={`v2-btn ghost sm ${styles.dvDangerBtn}`}
                              disabled={disabledOps}
                              onClick={() => {
                                openConfirmDelete({
                                  title: '删除设备旧版卡面方案',
                                  lines: [
                                    `确定要从设备移除旧版卡面方案「${prof.displayName || prof.name}」吗？`,
                                  ],
                                  okLabel: '删除',
                                  onConfirm: () => {
                                    onSetBusyLabel(`${ts('删除卡面方案')}: ${prof.name}`);
                                    post({
                                      type: 'deviceDeleteSkin',
                                      targetId: target.id,
                                      profile: prof.name,
                                    });
                                  },
                                });
                              }}
                            >
                              <TrashIcon />
                            </button>
                          </>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <p className={styles.dvMuted}>{ts('展开后自动加载设备旧版卡面方案。')}</p>
          )}
        </div>
      </details>
    </div>
  );
}
