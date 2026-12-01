import { useEffect, useMemo, useRef, useState } from 'react';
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
import { useSkinsStore, type AudioSkinItem } from './skinsStore';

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
  const aLimit = useSkinsStore((s) => s.audioLimit);
  const extractProgress = useSkinsStore((s) => s.audioExtractProgress);
  const extractEmpty = useSkinsStore((s) => s.audioExtractEmpty);

  const openAudioScheme = useSkinsStore((s) => s.openAudioScheme);
  const setAudioCat = useSkinsStore((s) => s.setAudioCat);
  const setAudioStatus = useSkinsStore((s) => s.setAudioStatus);
  const setAudioChar = useSkinsStore((s) => s.setAudioChar);
  const setAudioQuery = useSkinsStore((s) => s.setAudioQuery);
  const showMoreAudio = useSkinsStore((s) => s.showMoreAudio);

  const [prepOpen, setPrepOpen] = useState(false);
  const [volumes, setVolumes] = useState<Record<number, number>>({});
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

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
        刚才提取到 <b>0 个</b>：这台电脑上没有事先导出的 audio-export 文件夹，所以暂时
        <b>听不了原版</b>。替换、静音、调音量都不受影响。
      </span>
      <button type="button" className="v2-btn line" onClick={() => setPrepOpen(true)}>
        了解详情…
      </button>
    </div>
  ) : (
    <div className="v2-notice">
      <InfoIcon />
      <span style={{ flex: 1 }}>
        暂时<b>听不了原版</b>：需要事先导出好的原版音频（替换、静音、调音量都不受影响）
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
        label: '导入方案 ZIP…',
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
          <div className="v2-grid">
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
                    className="thumb"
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
                  <div className="info">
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
              <span className="d">把整理好的原版音频打成 ZIP，换电脑时直接导入</span>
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
              <span className="n">重新整理原版音频</span>
              <span className="d">游戏更新后，原版音频可能有变化</span>
              <button type="button" className="v2-btn line" onClick={() => setPrepOpen(true)}>
                整理…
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
        label: '导出方案 ZIP',
        icon: <DownloadIcon />,
        disabled: isDefault,
        onSelect: () => post({ type: 'audioSkinsExportZip', id: p.id }),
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
        label: '替换音频（.wav）…',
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
          </div>

          <div className="v2-card">
            {filteredItems.length ? (
              filteredItems.slice(0, aLimit).map((item) => {
                const vol = volumes[item.id] ?? item.volume ?? 1;
                return (
                  <div
                    key={item.id}
                    className={`v2-mod v2-audio ${item.action === 'mute' ? 'off' : ''}`}
                  >
                    <span className="aid">#{item.id}</span>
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
                      <label className="v2-muted vol" title="这一条的音量倍率">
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
                      className="v2-btn ghost play"
                      disabled={!item.hasOriginal}
                      title={item.hasOriginal ? undefined : '先「准备原版音频」才能试听'}
                      onClick={() => togglePlay(item.originalPreviewUrl || '')}
                    >
                      <PlayIcon />
                      {playingUrl === item.originalPreviewUrl ? '暂停' : '原版'}
                    </button>
                    {item.action === 'replace' && item.previewUrl ? (
                      <button
                        type="button"
                        className="v2-btn ghost play"
                        onClick={() => togglePlay(item.previewUrl ?? '')}
                      >
                        <PlayIcon />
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
              })
            ) : (
              <div className="v2-empty">没有符合条件的音效</div>
            )}
            {filteredItems.length > aLimit ? (
              <div className="v2-row" style={{ justifyContent: 'center' }}>
                <button type="button" className="v2-btn ghost" onClick={showMoreAudio}>
                  再显示 200 条（共 {filteredItems.length} 条）
                </button>
              </div>
            ) : null}
          </div>
        </>
      )}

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
          想「试听原版」，要先把约 1,300 个原版音频放进游戏目录的{' '}
          <span style={{ fontFamily: 'var(--v2-mono)' }}>AstralParty_ModLoader\audio-cache\</span>。
        </p>
        <div className="v2-notice" style={{ margin: '0 0 10px' }}>
          <InfoIcon />
          <span>
            <b>目前的限制：</b>「从游戏提取」其实<b>不会解包游戏</b>，只会从一个事先导出好的{' '}
            <span style={{ fontFamily: 'var(--v2-mono)' }}>audio-export</span>{' '}
            文件夹里复制。这个文件夹和原版音频包目前都没有公开，所以在大多数电脑上会提取到 0 个。
          </span>
        </div>
        <ul className="v2-confirm-lines" style={{ margin: 0 }}>
          <li>
            如果你从别处拿到了别人导出的 <b>audio-export</b> 文件夹，放进游戏目录（或
            AstralParty_ModLoader 里）再点「尝试提取」
          </li>
          <li>
            如果你拿到了<b>原版音频包 ZIP</b>，点「导入音频包 ZIP」
          </li>
          <li>两样都没有也没关系：替换、静音、调音量都能正常用，只是听不了原版对比</li>
        </ul>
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
          导入音频包 ZIP…
        </button>
        <button
          type="button"
          className="v2-btn line"
          onClick={() => {
            onClose();
            post({ type: 'audioSkinsExtractGameAudio' });
          }}
        >
          尝试提取
        </button>
      </div>
    </Dialog>
  );
}
