import { useEffect, useMemo, useRef, useState } from 'react';
import { useSafeVirtualizer } from '@/ui/useSafeVirtualizer';
import { post } from '@/bridge/host';
import { useAppStore } from '@/stores/appStore';
import { useTargetGuard } from '@/hooks/useTargetGuard';
import { TargetGuardNotice } from '@/ui/TargetGuardNotice';
import { Dialog } from '@/ui/Dialog';
import {
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  CopyIcon,
  DotIcon,
  DownloadIcon,
  InfoIcon,
  MoreHorizontalIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  SlidersIcon,
  StopIcon,
  TrashIcon,
  UploadIcon,
} from '@/ui/icons';
import {
  fmtMinute,
  ID_RULE,
  MetaFormModal,
  SkinsCrumb,
  SkinsFrameHead,
  SkinsSkeletonGrid,
  thumbBg,
  type MetaFieldSpec,
} from './skinsHelpers';
import { useSkinsStore, type AudioBatchPreviewPayload, type AudioSkinItem } from './skinsStore';
import sharedStyles from './SkinsLayout.module.css';

const AUDIO_CATS: ReadonlyArray<readonly [string, string]> = [
  ['UI', '界面交互'],
  ['Dice', '掷骰与地图'],
  ['Combat', '战斗对拍'],
  ['Card', '卡牌与技能'],
  ['Voice', '角色语音'],
  ['BGM', '背景音乐'],
  ['Misc', '其它特效'],
];

export function SkinsAudioTab({ onManageGames }: { onManageGames: () => void }) {
  const { isUnsupported } = useTargetGuard();
  const showToast = useAppStore((s) => s.showToast);
  const openContextMenu = useAppStore((s) => s.openContextMenu);
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);

  const profilesLoaded = useSkinsStore((s) => s.audioProfilesLoaded);
  const profiles = useSkinsStore((s) => s.audioProfiles);
  const activeScheme = useSkinsStore((s) => s.activeAudioScheme);
  const selectedScheme = useSkinsStore((s) => s.selectedAudioScheme);
  const audioScheme = useSkinsStore((s) => s.audioScheme);
  const loadedFor = useSkinsStore((s) => s.loadedAudioForScheme);
  const items = useSkinsStore((s) => s.audioItems);
  const aCat = useSkinsStore((s) => s.audioCat);
  const aStatus = useSkinsStore((s) => s.audioStatus);
  const aChar = useSkinsStore((s) => s.audioChar);
  const aQ = useSkinsStore((s) => s.audioQuery);
  const extractProgress = useSkinsStore((s) => s.audioExtractProgress);
  const extractEmpty = useSkinsStore((s) => s.audioExtractEmpty);
  const extractProblem = useSkinsStore((s) => s.audioExtractProblem);
  const batchPreview = useSkinsStore((s) => s.audioBatchPreview);

  const openAudioScheme = useSkinsStore((s) => s.openAudioScheme);
  const setAudioCat = useSkinsStore((s) => s.setAudioCat);
  const setAudioStatus = useSkinsStore((s) => s.setAudioStatus);
  const setAudioChar = useSkinsStore((s) => s.setAudioChar);
  const setAudioQuery = useSkinsStore((s) => s.setAudioQuery);
  const clearBatchPreview = useSkinsStore((s) => s.clearAudioBatchPreview);
  const openExportMetaModal = useSkinsStore((s) => s.openExportMetaModal);

  const [prepOpen, setPrepOpen] = useState(false);
  const [volumes, setVolumes] = useState<Record<number, number>>({});
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioScrollRef = useRef<HTMLDivElement | null>(null);

  const [metaModal, setMetaModal] = useState<{
    open: boolean;
    title: string;
    okLabel: string;
    fields: MetaFieldSpec[];
    onSubmit: (v: Record<string, string>) => void;
  } | null>(null);

  useEffect(() => {
    setVolumes({});
  }, [items]);

  useEffect(() => {
    return () => {
      if (audioElRef.current) {
        audioElRef.current.pause();
        audioElRef.current = null;
      }
    };
  }, []);

  const currentProfile = useMemo(
    () => (audioScheme ? profiles.find((x) => x.id === audioScheme) ?? null : null),
    [audioScheme, profiles],
  );

  const isVoice = aCat === 'Voice';
  const voiceChars = useMemo(
    () =>
      [
        ...new Set(
          items
            .filter((i) => i.category === 'Voice' && i.characterName)
            .map((i) => i.characterName!),
        ),
      ].sort(),
    [items],
  );

  const q = aQ.trim().toLowerCase();
  const filteredItems = useMemo(
    () =>
      items.filter(
        (i) =>
          (aCat === 'all' || i.category === aCat) &&
          (!isVoice || aChar === 'all' || i.characterName === aChar) &&
          (aStatus === 'all' ||
            (aStatus === 'changed' ? Boolean(i.action) : i.action === aStatus)) &&
          (!q ||
            ('#' + i.id).includes(q) ||
            [i.name, i.label, i.characterName, i.skinName].some((v) =>
              String(v ?? '')
                .toLowerCase()
                .includes(q),
            )),
      ),
    [items, aCat, isVoice, aChar, aStatus, q],
  );

  const {
    virtualItems: virtualRows,
    totalSize,
    measureRow,
  } = useSafeVirtualizer({
    count: filteredItems.length,
    getScrollElement: () => audioScrollRef.current,
    estimateSize: () => 62,
    overscan: 6,
    initialRect: { width: 920, height: 600 },
    getItemKey: (idx) => filteredItems[idx]?.id ?? idx,
  });

  useEffect(() => {
    if (audioScrollRef.current) {
      audioScrollRef.current.scrollTop = 0;
    }
  }, [aCat, aChar, aStatus, q, audioScheme]);

  const togglePlay = (url: string) => {
    if (!url) return;
    if (audioElRef.current && playingUrl === url && !audioElRef.current.paused) {
      audioElRef.current.pause();
      audioElRef.current = null;
      setPlayingUrl(null);
      return;
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current = null;
    }
    const audio = new Audio(url);
    audioElRef.current = audio;
    setPlayingUrl(url);
    audio.onended = () => {
      if (audioElRef.current === audio) audioElRef.current = null;
      setPlayingUrl(null);
    };
    audio.onerror = () => {
      if (audioElRef.current === audio) audioElRef.current = null;
      setPlayingUrl(null);
      showToast('音频播放失败，请确认文件是否存在或格式是否受支持');
    };
    audio.play().catch((err) => {
      if (audioElRef.current === audio) audioElRef.current = null;
      setPlayingUrl(null);
      showToast('音频播放失败: ' + (err?.message || String(err)));
    });
  };

  if (isUnsupported('audioSkins')) {
    return (
      <>
        <SkinsFrameHead onManageGames={onManageGames} />
        <TargetGuardNotice />
      </>
    );
  }

  const extracted = items.some((i) => i.hasOriginal);

  const prepBanner = extractProgress ? (
    <div className="v2-card" style={{ padding: '14px 18px' }}>
      <b style={{ fontWeight: 500 }}>正在准备原版音频</b>{' '}
      <span className="v2-muted">{Math.round((extractProgress.progress || 0) * 100)}%</span>
      <br />
      <span className="v2-muted">{extractProgress.message || ''}</span>
      <div className="v2-bar" style={{ maxWidth: 'none', marginTop: 8 }}>
        <div style={{ width: `${Math.round((extractProgress.progress || 0) * 100)}%` }} />
      </div>
    </div>
  ) : !items.length || extracted ? null : extractEmpty ? (
    <div className="v2-notice">
      <InfoIcon />
      <span style={{ flex: 1 }}>
        刚才<b>没有找到原版音频</b>
        {extractProblem ? `：${extractProblem}` : ''}。替换、静音、调音量都不受影响。
      </span>
      <button type="button" className="v2-btn line" onClick={() => setPrepOpen(true)}>
        了解详情…
      </button>
    </div>
  ) : (
    <div className="v2-notice">
      <InfoIcon />
      <span style={{ flex: 1 }}>
        暂时<b>听不了原版</b>：先从游戏里找出原版音频（约 2 秒，替换、静音、调音量都不受影响）
      </span>
      <button type="button" className="v2-btn line" onClick={() => setPrepOpen(true)}>
        准备原版音频…
      </button>
    </div>
  );

  const openAddMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    openContextMenu(e.currentTarget, [
      {
        label: '新建空白方案…',
        icon: <PlusIcon />,
        onSelect: () =>
          setMetaModal({
            open: true,
            title: '新建音效方案',
            okLabel: '创建',
            fields: [
              { key: 'id', label: '方案 ID', required: true, value: 'my_audio', ...ID_RULE },
              { key: 'name', label: '显示名称', value: '我的音效' },
              { key: 'author', label: '作者' },
              { key: 'description', label: '简介', multiline: true },
            ],
            onSubmit: (v) =>
              post({
                type: 'audioSkinsCreate',
                id: v.id,
                name: v.name || v.id,
                author: v.author,
                description: v.description,
              }),
          }),
      },
      {
        label: '导入别人分享的方案（ZIP）…',
        icon: <UploadIcon />,
        onSelect: () => post({ type: 'audioSkinsImportZip' }),
      },
    ]);
  };

  if (!audioScheme || !currentProfile) {
    return (
      <>
        <SkinsFrameHead
          onManageGames={onManageGames}
          action={
            <button type="button" className="v2-btn primary" onClick={openAddMenu}>
              <PlusIcon />
              新建方案
              <ChevronDownIcon />
            </button>
          }
        />
        {prepBanner}
        {!profilesLoaded || !profiles.length ? (
          <SkinsSkeletonGrid count={6} />
        ) : (
          <div className={sharedStyles.v2Grid}>
            {profiles.map((p) => {
              const on = p.id === activeScheme;
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`v2-scheme ${on ? 'active' : ''}`}
                  onClick={() => openAudioScheme(p.id)}
                >
                  <div
                    className={sharedStyles.thumb}
                    style={{
                      background:
                        p.id === 'default'
                          ? 'linear-gradient(135deg,#2d3558,#1f2438)'
                          : thumbBg(p.id),
                    }}
                  >
                    <SlidersIcon />
                    {on ? <span className="v2-badge pink">使用中</span> : null}
                  </div>
                  <div className={sharedStyles.info}>
                    <b title={p.name || p.id}>{p.name || p.id}</b>
                    <small>
                      {p.id === 'default'
                        ? '官方原版，只能试听'
                        : `${p.ruleCount || 0} 项替换 / 静音${p.author ? ' · ' + p.author : ''}`}
                    </small>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <details className="v2-card" style={{ marginTop: 14 }}>
          <summary>
            <div className="t">
              <b>更多</b>
              <small>原版音频包、方案目录</small>
            </div>
            <ChevronDownIcon />
          </summary>
          <div className="v2-adv">
            <div className="v2-row">
              <span className="n">导出原版音频包</span>
              <span className="d">把原版音频打成 ZIP，只用来试听对比，不是替换方案（会先把没试听过的都转换一遍，约 100 MB）</span>
              <button
                type="button"
                className="v2-btn line"
                disabled={!extracted}
                onClick={() => post({ type: 'audioSkinsExportOriginalZip' })}
              >
                导出
              </button>
            </div>
            <div className="v2-row">
              <span className="n">重新准备原版音频</span>
              <span className="d">游戏更新后原版音频可能有变化，重新从游戏里找一遍</span>
              <button type="button" className="v2-btn line" onClick={() => setPrepOpen(true)}>
                准备…
              </button>
            </div>
            <div className="v2-row">
              <span className="n">打开方案目录</span>
              <span className="d">所有音效方案存放的位置</span>
              <button
                type="button"
                className="v2-btn line"
                onClick={() => post({ type: 'audioSkinsOpenFolder' })}
              >
                打开
              </button>
            </div>
          </div>
        </details>

        <AudioPrepDialog open={prepOpen} onClose={() => setPrepOpen(false)} />
        {metaModal ? (
          <MetaFormModal
            open={metaModal.open}
            title={metaModal.title}
            okLabel={metaModal.okLabel}
            fields={metaModal.fields}
            onClose={() => setMetaModal(null)}
            onSubmit={metaModal.onSubmit}
          />
        ) : null}
      </>
    );
  }

  // Scheme detail view
  const p = currentProfile;
  const isDefault = p.id === 'default';
  const on = p.id === activeScheme;
  const isLoaded = loadedFor === p.id || selectedScheme === p.id;

  const modified = fmtMinute(p.lastModified);
  const metaText = [
    p.description,
    p.author ? '作者 ' + p.author : '',
    modified !== '—' ? '更新于 ' + modified : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const duplicateCurrent = () =>
    setMetaModal({
      open: true,
      title: `复制「${p.name || p.id}」`,
      okLabel: '复制',
      fields: [
        { key: 'newId', label: '新方案 ID', required: true, value: `${p.id}_copy`, ...ID_RULE },
        { key: 'name', label: '显示名称', value: `${p.name || p.id} 副本` },
      ],
      onSubmit: (v) =>
        post({
          type: 'audioSkinsDuplicate',
          sourceId: p.id,
          newId: v.newId,
          name: v.name || v.newId,
        }),
    });

  const openSchemeMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    openContextMenu(e.currentTarget, [
      {
        label: '编辑方案信息…',
        icon: <SlidersIcon />,
        disabled: isDefault,
        onSelect: () =>
          setMetaModal({
            open: true,
            title: '编辑方案信息',
            okLabel: '保存',
            fields: [
              { key: 'name', label: '显示名称', required: true, value: p.name || '' },
              { key: 'author', label: '作者', value: p.author || '' },
              { key: 'description', label: '简介', multiline: true, value: p.description || '' },
            ],
            onSubmit: (v) =>
              post({
                type: 'audioSkinsUpdateMeta',
                id: p.id,
                name: v.name,
                author: v.author,
                description: v.description,
              }),
          }),
      },
      {
        label: '复制为新方案…',
        icon: <CopyIcon />,
        onSelect: duplicateCurrent,
      },
      {
        label: '导出方案 ZIP（含 resource.json）',
        icon: <DownloadIcon />,
        disabled: isDefault,
        onSelect: () => openExportMetaModal('audio_skin', p.id, `导出音效皮肤「${p.name || p.id}」`),
      },
      { type: 'separator' },
      {
        label: '删除方案…',
        icon: <TrashIcon />,
        disabled: isDefault,
        onSelect: () =>
          openConfirmDelete({
            title: `删除音效方案「${p.name || p.id}」？`,
            lines: [
              p.ruleCount
                ? `方案里 ${p.ruleCount} 项替换 / 静音和导入的音频文件会一起删除，无法恢复`
                : '这个方案里还没有改动',
              p.ruleCount ? '想留个备份，先在 ⋯ 里「导出方案 ZIP」' : '',
              p.id === activeScheme ? '这是当前正在用的方案' : '',
            ].filter(Boolean),
            onConfirm: () => {
              post({ type: 'audioSkinsDelete', id: p.id });
              openAudioScheme(null);
            },
          }),
      },
    ]);
  };

  const openItemMenu = (e: React.MouseEvent<HTMLButtonElement>, item: AudioSkinItem) => {
    const base = { schemeId: p.id, configId: item.id, eventName: item.name };
    openContextMenu(e.currentTarget, [
      {
        label: '替换音频（wav / ogg / mp3）…',
        icon: <UploadIcon />,
        onSelect: () => post({ type: 'audioSkinsPickAndReplace', ...base, volume: 1.0 }),
      },
      {
        label: item.action === 'mute' ? '取消静音' : '静音',
        icon: <DotIcon />,
        onSelect: () =>
          post({ type: 'audioSkinsSetMute', ...base, mute: item.action !== 'mute' }),
      },
      {
        label: '导出这条原版音频',
        icon: <DownloadIcon />,
        disabled: !item.hasOriginal,
        onSelect: () =>
          post({ type: 'audioSkinsExportSingleOriginal', id: item.id, name: item.name }),
      },
      { type: 'separator' },
      {
        label: '恢复原版',
        icon: <RefreshIcon />,
        disabled: !item.action,
        onSelect: () => post({ type: 'audioSkinsRevertAudio', ...base }),
      },
    ]);
  };

  return (
    <>
      <div className="v2-head">
        <SkinsCrumb name={p.name || p.id} onBack={() => openAudioScheme(null)} />
        <span className="v2-top-spacer" />
        {on ? (
          <span className="v2-badge pink">当前方案 · 重启游戏生效</span>
        ) : (
          <button
            type="button"
            className="v2-btn primary"
            onClick={() => post({ type: 'audioSkinsSetActive', id: p.id })}
          >
            <CheckIcon />
            设为当前方案
          </button>
        )}
        <button
          type="button"
          className="v2-icon-btn"
          onClick={openSchemeMenu}
          title="更多"
          aria-label="音效方案更多操作"
        >
          <MoreHorizontalIcon />
        </button>
      </div>

      {metaText ? (
        <p className="v2-muted" style={{ margin: '-10px 0 14px' }}>
          {metaText}
        </p>
      ) : null}

      {isDefault ? (
        <div className="v2-notice">
          <InfoIcon />
          <span style={{ flex: 1 }}>
            这是官方原版，只能试听。想替换或静音，先复制一份再改
          </span>
          <button type="button" className="v2-btn line" onClick={duplicateCurrent}>
            复制为新方案
          </button>
        </div>
      ) : null}

      {prepBanner}

      {!isLoaded ? (
        <div aria-hidden="true" style={{ display: 'grid', gap: 8 }}>
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="v2-skel-row"
              style={{ border: '1px solid var(--v2-border)', borderRadius: 10 }}
            >
              <div className="v2-skel" style={{ width: 28, height: 28, borderRadius: '50%' }} />
              <div style={{ flex: 1, display: 'grid', gap: 6 }}>
                <div className="v2-skel v2-skel-block" style={{ width: '40%' }} />
                <div className="v2-skel v2-skel-block" style={{ width: '65%' }} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="v2-toolbar">
            <div className="v2-seg">
              <button
                type="button"
                className={aCat === 'all' ? 'on' : ''}
                onClick={() => setAudioCat('all')}
              >
                全部 <span className="v2-muted">{items.length}</span>
              </button>
              {AUDIO_CATS.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className={aCat === k ? 'on' : ''}
                  onClick={() => setAudioCat(k)}
                >
                  {label}{' '}
                  <span className="v2-muted">
                    {items.filter((i) => i.category === k).length}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="v2-toolbar">
            {!isDefault ? (
              <div className="v2-seg">
                {(
                  [
                    ['all', '全部'],
                    ['changed', '已改动'],
                    ['mute', '已静音'],
                  ] as const
                ).map(([k, l]) => (
                  <button
                    key={k}
                    type="button"
                    className={aStatus === k ? 'on' : ''}
                    onClick={() => setAudioStatus(k)}
                  >
                    {l}
                  </button>
                ))}
              </div>
            ) : null}
            {isVoice ? (
              <select
                className="v2-select"
                value={aChar}
                onChange={(e) => setAudioChar(e.target.value)}
                aria-label="按角色筛选语音"
              >
                <option value="all">全部角色</option>
                {voiceChars.map((ch) => (
                  <option key={ch} value={ch}>
                    {ch}
                  </option>
                ))}
              </select>
            ) : null}
            <label className="v2-search">
              <SearchIcon />
              <input
                value={aQ}
                onChange={(e) => setAudioQuery(e.target.value)}
                placeholder="音效名、#编号、角色"
                spellCheck={false}
              />
            </label>
            {!isDefault ? (
              <button
                type="button"
                className="v2-btn line"
                title="一次选多个音频文件，按文件名对应到音效"
                onClick={() => post({ type: 'audioSkinsBatchPick', schemeId: p.id })}
              >
                <UploadIcon />
                批量替换…
              </button>
            ) : null}
          </div>

          <div className="v2-card">
            {filteredItems.length ? (
              <div ref={audioScrollRef} className={sharedStyles.v2AudioScroll} role="region" aria-label="音效列表">
                <div style={{ height: totalSize, position: 'relative' }}>
                  {virtualRows.map((vRow) => {
                    const item = filteredItems[vRow.index]!;
                    const vol = volumes[item.id] ?? item.volume ?? 1;
                    return (
                      <div
                        key={vRow.key}
                        data-index={vRow.index}
                        ref={measureRow}
                        className={`v2-mod ${sharedStyles.v2Audio} ${item.action === 'mute' ? 'off' : ''}`}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          transform: `translateY(${vRow.start}px)`,
                          boxSizing: 'border-box',
                        }}
                      >
                        <span className={sharedStyles.aid}>#{item.id}</span>
                        <div className="body">
                          <div className="name">
                            {item.label || item.name}{' '}
                            {item.action === 'replace' ? (
                              <span className="v2-badge">
                                已替换：{item.customFile || '自定义音频'}
                              </span>
                            ) : item.action === 'mute' ? (
                              <span className="v2-badge off">已静音</span>
                            ) : item.action === 'redirect' ? (
                              <span className="v2-tag">重定向 #{item.redirectId}</span>
                            ) : null}
                            {item.category === 'Voice' && item.characterName ? (
                              <>
                                <span className="v2-tag">{item.characterName}</span>
                                <span className="v2-tag">{item.skinName || '常规默认'}</span>
                                {item.slotName ? (
                                  <span className="v2-tag">{item.slotName}</span>
                                ) : null}
                              </>
                            ) : null}
                          </div>
                          <div className="desc" style={{ fontFamily: 'var(--v2-mono)', fontSize: 11 }}>
                            {item.name}
                          </div>
                        </div>
                        {item.action === 'replace' ? (
                          <label className={`v2-muted ${sharedStyles.vol}`} title="这一条的音量倍率">
                            音量{' '}
                            <input
                              type="range"
                              min={0}
                              max={2}
                              step={0.05}
                              value={vol}
                              aria-label={`${item.label || item.name} 音量`}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                setVolumes((prev) => ({ ...prev, [item.id]: val }));
                              }}
                              onPointerUp={(e) => {
                                post({
                                  type: 'audioSkinsSetVolume',
                                  schemeId: p.id,
                                  configId: item.id,
                                  eventName: item.name,
                                  volume: Number(e.currentTarget.value),
                                });
                              }}
                              onKeyUp={(e) => {
                                post({
                                  type: 'audioSkinsSetVolume',
                                  schemeId: p.id,
                                  configId: item.id,
                                  eventName: item.name,
                                  volume: Number(e.currentTarget.value),
                                });
                              }}
                            />
                            <span>{Math.round(vol * 100)}%</span>
                          </label>
                        ) : null}
                        <button
                          type="button"
                          className={`v2-btn ghost ${sharedStyles.play}${playingUrl === item.originalPreviewUrl ? ' on' : ''}`}
                          disabled={!item.hasOriginal}
                          title={item.hasOriginal ? undefined : '先「准备原版音频」才能试听'}
                          onClick={() => togglePlay(item.originalPreviewUrl || '')}
                        >
                          {playingUrl === item.originalPreviewUrl ? <StopIcon size={13} /> : <PlayIcon />}
                          {playingUrl === item.originalPreviewUrl ? '暂停' : '原版'}
                        </button>
                        {item.action === 'replace' && item.previewUrl ? (
                          <button
                            type="button"
                            className={`v2-btn ghost ${sharedStyles.play}${playingUrl === item.previewUrl ? ' on' : ''}`}
                            onClick={() => togglePlay(item.previewUrl ?? '')}
                          >
                            {playingUrl === item.previewUrl ? <StopIcon size={13} /> : <PlayIcon />}
                            {playingUrl === item.previewUrl ? '暂停' : '新的'}
                          </button>
                        ) : null}
                        {!isDefault ? (
                          <button
                            type="button"
                            className="v2-icon-btn"
                            title="更多"
                            aria-label="音效更多操作"
                            onClick={(e) => openItemMenu(e, item)}
                          >
                            <MoreHorizontalIcon />
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="v2-empty">没有符合条件的音效</div>
            )}
          </div>
        </>
      )}

      <AudioPrepDialog open={prepOpen} onClose={() => setPrepOpen(false)} />
      <AudioBatchModal preview={batchPreview} items={items} onClose={clearBatchPreview} />
      {metaModal ? (
        <MetaFormModal
          open={metaModal.open}
          title={metaModal.title}
          okLabel={metaModal.okLabel}
          fields={metaModal.fields}
          onClose={() => setMetaModal(null)}
          onSubmit={metaModal.onSubmit}
        />
      ) : null}
    </>
  );
}

function AudioBatchModal({
  preview,
  items,
  onClose,
}: {
  preview: AudioBatchPreviewPayload | null;
  items: AudioSkinItem[];
  onClose: () => void;
}) {
  if (!preview) return null;
  const matches = preview.matches || [];
  const skipped = preview.skipped || [];
  const replaced = new Set(items.filter((i) => i.action === 'replace').map((i) => i.id));

  const cancel = () => {
    onClose();
    post({ type: 'audioSkinsBatchCancel' });
  };

  return (
    <Dialog open={Boolean(preview)} onClose={cancel} closedby="any" label="批量替换">
      <div className="v2-modal-head">
        <b>批量替换</b>
        <button type="button" className="v2-icon-btn" onClick={cancel} aria-label="关闭">
          <CloseIcon />
        </button>
      </div>
      <div style={{ padding: '16px 18px', maxHeight: '60vh', overflow: 'auto', fontSize: 13 }}>
        <p style={{ margin: '0 0 10px' }}>
          {matches.length ? (
            <>
              对上 <b>{matches.length}</b> 个文件，确认后替换下面这些音效
            </>
          ) : (
            <>
              <b>一个文件都没有对上</b>，方案没有改动
            </>
          )}
          {skipped.length ? (
            <>
              ，另有 <b>{skipped.length}</b> 个没对上
            </>
          ) : null}
          。
        </p>

        {matches.map((m) => (
          <div
            key={`${m.id}-${m.file}`}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '6px 0',
              borderTop: '1px solid var(--v2-border)',
            }}
          >
            <span style={{ flex: 1, minWidth: 0 }}>
              <span className="v2-muted">#{m.id}</span> {m.label || m.name}
            </span>
            <span className="v2-muted" style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
              ← {m.file}
            </span>
            {replaced.has(m.id) ? <span className="v2-badge">覆盖原来的替换</span> : null}
          </div>
        ))}

        {skipped.length ? (
          <>
            <p style={{ margin: '14px 0 4px' }}>
              <b>没对上的文件</b>
            </p>
            {skipped.map((s) => (
              <div
                key={`${s.file}-${s.reason}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '6px 0',
                  borderTop: '1px solid var(--v2-border)',
                }}
              >
                <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{s.file}</span>
                <span className="v2-muted" style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                  {s.reason}
                </span>
              </div>
            ))}
          </>
        ) : null}

        <div className="v2-notice" style={{ margin: '14px 0 0' }}>
          <InfoIcon />
          <span>
            文件名可以是音效名（<span style={{ fontFamily: 'var(--v2-mono)' }}>Voice_101_achieve.wav</span>）、编号（
            <span style={{ fontFamily: 'var(--v2-mono)' }}>1010101.ogg</span>）或「编号_音效名」。用「导出原版音频包」导出的文件改好后，不改名就能直接批量换回来。
          </span>
        </div>
      </div>
      <div className="v2-modal-foot">
        <span className="v2-top-spacer" />
        <button type="button" className="v2-btn ghost" onClick={cancel}>
          {matches.length ? '取消' : '关闭'}
        </button>
        {matches.length ? (
          <button
            type="button"
            className="v2-btn primary"
            onClick={() => {
              const token = preview.token;
              onClose();
              post({ type: 'audioSkinsBatchApply', token });
            }}
          >
            替换 {matches.length} 条
          </button>
        ) : null}
      </div>
    </Dialog>
  );
}

function AudioPrepDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} label="准备原版音频">
      <div className="v2-modal-head">
        <b>准备原版音频</b>
        <button type="button" className="v2-icon-btn" onClick={onClose} aria-label="关闭">
          <CloseIcon />
        </button>
      </div>
      <div style={{ padding: '16px 18px' }}>
        <p style={{ margin: '0 0 10px' }}>
          想「试听原版」，要先从<b>这台电脑上安装的游戏</b>里找出原版音频。
        </p>
        <ul className="v2-confirm-lines" style={{ margin: '0 0 10px' }}>
          <li>
            只<b>读</b>游戏文件，不会修改游戏
          </li>
          <li>「开始准备」只记下每条音效在游戏文件里的位置，约 1～2 秒，几乎不占空间</li>
          <li>
            试听某一条时才把它转换成 ogg，存进游戏目录的{' '}
            <span style={{ fontFamily: 'var(--v2-mono)' }}>AstralParty_ModLoader\audio-cache\</span>
          </li>
          <li>游戏更新后，在「更多」里点「重新准备原版音频」</li>
        </ul>
        <div className="v2-notice" style={{ margin: 0 }}>
          <InfoIcon />
          <span>
            找不到时，先启动一次游戏完成资源更新再试，或者导入别人用「导出原版音频包」导出的 ZIP。
            <b>原版音频包只用来试听对比，不会改变游戏里的声音</b>；别人做好的替换方案，要在「新建方案 ▾ → 导入别人分享的方案」里导入。
          </span>
        </div>
      </div>
      <div className="v2-modal-foot">
        <button type="button" className="v2-btn ghost" onClick={onClose}>
          关闭
        </button>
        <span className="v2-top-spacer" />
        <button
          type="button"
          className="v2-btn line"
          onClick={() => {
            onClose();
            post({ type: 'audioSkinsImportOriginalZip' });
          }}
        >
          <UploadIcon />
          导入原版音频包（ZIP）…
        </button>
        <button
          type="button"
          className="v2-btn line"
          onClick={() => {
            onClose();
            post({ type: 'audioSkinsExtractGameAudio' });
          }}
        >
          开始准备
        </button>
      </div>
    </Dialog>
  );
}
