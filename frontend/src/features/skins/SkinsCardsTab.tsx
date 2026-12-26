import { useEffect, useMemo, useRef, useState } from 'react';
import { post } from '@/bridge/host';
import { useAppStore } from '@/stores/appStore';
import { Dialog } from '@/ui/Dialog';
import {
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  FolderIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SearchIcon,
  SlidersIcon,
  TrashIcon,
  UploadIcon,
} from '@/ui/icons';
import {
  fmtBytes,
  fmtMinute,
  ID_RULE,
  MetaFormModal,
  SkinsCrumb,
  SkinsFrameHead,
  SkinsSkeletonGrid,
  thumbBg,
  type MetaFieldSpec,
} from './skinsHelpers';
import { useSkinsStore, type SkinCardItem, type SkinProfile } from './skinsStore';
import { subscribeCardAnimation } from './cardAnimationClock';
import styles from './SkinsLegacy.module.css';
import sharedStyles from './SkinsLayout.module.css';

const CARD_CATS = ['手牌卡', '命运卡', '事件卡', '地图事件', '异画道具'] as const;

const isSpecialScheme = (name: string) =>
  name === '__game_default__' || name.toLowerCase() === 'default';

const profileDisplayName = (p: SkinProfile) =>
  p.name === '__game_default__' ? '游戏默认' : p.displayName || p.name;

function SchemeCoverThumb({ profile, active }: { profile: SkinProfile; active: boolean }) {
  const [failed, setFailed] = useState(false);
  const coverUrl = profile.coverUrl || '';

  useEffect(() => {
    setFailed(false);
  }, [coverUrl]);

  const showCover = Boolean(coverUrl) && !failed;
  return (
    <div
      className={sharedStyles.thumb}
      style={{
        background:
          profile.name === '__game_default__'
            ? 'linear-gradient(135deg,#2d3558,#1f2438)'
            : thumbBg(profile.name),
      }}
    >
      {showCover ? (
        <img src={coverUrl} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
      ) : (
        profileDisplayName(profile).slice(0, 1)
      )}
      {active ? <span className="v2-badge pink">使用中</span> : null}
    </div>
  );
}

/**
 * Animated or static card artwork preview backed by a shared rAF clock with visibility gating.
 */
export function CardPreviewImage({ card }: { card: SkinCardItem }) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [frameSrc, setFrameSrc] = useState(card.previewUrl || '');

  useEffect(() => {
    setFrameSrc(card.previewUrl || '');
    if (
      !card.isAnimated ||
      !card.animationFrameUrlPrefix ||
      !(card.animationFrameCount && card.animationFrameCount > 0) ||
      !(card.animationFps && card.animationFps > 0)
    ) {
      return;
    }

    const prefix = card.animationFrameUrlPrefix;
    const version = encodeURIComponent(card.lastModified || '');
    return subscribeCardAnimation(imgRef.current, {
      fps: card.animationFps,
      frameCount: card.animationFrameCount,
      onFrame: (frame) => {
        setFrameSrc(`${prefix}${String(frame).padStart(6, '0')}.png?v=${version}`);
      },
    });
  }, [
    card.previewUrl,
    card.isAnimated,
    card.animationFrameUrlPrefix,
    card.animationFrameCount,
    card.animationFps,
    card.lastModified,
  ]);

  return <img ref={imgRef} src={frameSrc} alt={card.cardName || card.fileName} decoding="async" />;
}

export function SkinsCardsTab({ onManageGames }: { onManageGames: () => void }) {
  const openContextMenu = useAppStore((s) => s.openContextMenu);
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);

  const profilesLoaded = useSkinsStore((s) => s.cardProfilesLoaded);
  const profiles = useSkinsStore((s) => s.cardProfiles);
  const activeSkin = useSkinsStore((s) => s.activeSkin);
  const selectedSkin = useSkinsStore((s) => s.selectedSkin);
  const loadedCardsForSkin = useSkinsStore((s) => s.loadedCardsForSkin);
  const cardScheme = useSkinsStore((s) => s.cardScheme);
  const cards = useSkinsStore((s) => s.cards);
  const cardCat = useSkinsStore((s) => s.cardCat);
  const cardQuery = useSkinsStore((s) => s.cardQuery);
  const defaultPack = useSkinsStore((s) => s.defaultPack);
  const cardPackDownload = useSkinsStore((s) => s.cardPackDownload);
  const defaultPackPlanModal = useSkinsStore((s) => s.defaultPackPlanModal);

  const openCardScheme = useSkinsStore((s) => s.openCardScheme);
  const setCardCat = useSkinsStore((s) => s.setCardCat);
  const setCardQuery = useSkinsStore((s) => s.setCardQuery);
  const setDefaultPackPlanModal = useSkinsStore((s) => s.setDefaultPackPlanModal);
  const setAnimBindingModalOpen = useSkinsStore((s) => s.setAnimBindingModalOpen);
  const openExportMetaModal = useSkinsStore((s) => s.openExportMetaModal);

  const [detailCardName, setDetailCardName] = useState<string | null>(null);
  const [metaModal, setMetaModal] = useState<{
    open: boolean;
    title: string;
    okLabel: string;
    fields: MetaFieldSpec[];
    onSubmit: (v: Record<string, string>) => void;
  } | null>(null);

  const detailCard = useMemo(
    () => (detailCardName ? cards.find((c) => c.fileName === detailCardName) ?? null : null),
    [cards, detailCardName],
  );

  const openNewSchemeModal = () => {
    setMetaModal({
      open: true,
      title: '新建卡牌方案',
      okLabel: '创建',
      fields: [
        { key: 'newName', label: '方案目录名', required: true, value: 'my_skin', ...ID_RULE },
        { key: 'displayName', label: '显示名称', value: '我的卡面' },
        { key: 'author', label: '作者' },
        { key: 'description', label: '简介', multiline: true },
      ],
      onSubmit: (v) =>
        post({
          type: 'skinsDuplicate',
          source: 'default',
          newName: v.newName,
          displayName: v.displayName || v.newName,
          author: v.author,
          description: v.description,
        }),
    });
  };

  const openAddMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    openContextMenu(e.currentTarget, [
      {
        label: '新建方案（复制 default）…',
        icon: <PlusIcon />,
        onSelect: openNewSchemeModal,
      },
      {
        label: '从 GitHub 下载默认包…',
        icon: <DownloadIcon />,
        onSelect: () => post({ type: 'skinsDefaultPackInfo' }),
      },
      {
        label: '导入方案 ZIP…',
        icon: <UploadIcon />,
        onSelect: () => post({ type: 'skinsImportZip' }),
      },
      {
        label: '导入旧式皮肤包…',
        icon: <UploadIcon />,
        onSelect: () => post({ type: 'skinsImportLegacyZip' }),
      },
    ]);
  };

  const packStrip = cardPackDownload ? (
    <div className={`v2-card ${styles.v2Packstrip}`}>
      <span className="v2-muted">
        {cardPackDownload.phase === 'check'
          ? '正在确认 GitHub 上的最新默认包…'
          : '正在下载默认包…'}
      </span>
      {typeof cardPackDownload.percent === 'number' && cardPackDownload.percent >= 0 ? (
        <span className="v2-muted">{cardPackDownload.percent}%</span>
      ) : null}
      <span className="v2-top-spacer" />
      <button
        type="button"
        className="v2-btn line"
        onClick={() => post({ type: 'skinsCancelDefaultPack' })}
      >
        取消
      </button>
    </div>
  ) : null;

  const currentProfile = useMemo(
    () => (cardScheme ? profiles.find((x) => x.name === cardScheme) ?? null : null),
    [cardScheme, profiles],
  );

  // List view
  if (!cardScheme || !currentProfile) {
    const packDesc = defaultPack?.version
      ? `已下载 ${defaultPack.version}`
      : '还没有下载 —— 新建方案要先有它';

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
        {packStrip}
        {!profilesLoaded || !profiles.length ? (
          <SkinsSkeletonGrid count={6} />
        ) : (
          <div className={sharedStyles.v2Grid}>
            {profiles.map((p) => {
              const on = p.name.toLowerCase() === activeSkin.toLowerCase();
              const sub =
                p.name === '__game_default__'
                  ? '使用游戏内置卡面'
                  : `${p.cardCount || 0} 张卡面${p.author ? ' · ' + p.author : ''}`;
              return (
                <button
                  key={p.name}
                  type="button"
                  className={`v2-scheme ${on ? 'active' : ''}`}
                  onClick={() => openCardScheme(p.name)}
                >
                  <SchemeCoverThumb profile={p} active={on} />
                  <div className={sharedStyles.info}>
                    <b title={profileDisplayName(p)}>{profileDisplayName(p)}</b>
                    <small>{sub}</small>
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
              <small>皮肤目录</small>
            </div>
            <ChevronDownIcon />
          </summary>
          <div className="v2-adv">
            <div className="v2-row">
              <span className="n">默认包</span>
              <span className="d">{packDesc}</span>
              <button
                type="button"
                className="v2-btn line"
                onClick={() => post({ type: 'skinsDefaultPackInfo' })}
              >
                {defaultPack ? '检查更新' : '下载'}
              </button>
            </div>
            <div className="v2-row">
              <span className="n">打开皮肤目录</span>
              <span className="d">所有卡牌方案存放的位置</span>
              <button
                type="button"
                className="v2-btn line"
                onClick={() => post({ type: 'skinsOpenFolder' })}
              >
                打开
              </button>
            </div>
          </div>
        </details>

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

        <DefaultPackPlanDialog
          plan={defaultPackPlanModal}
          onClose={() => setDefaultPackPlanModal(null)}
        />
      </>
    );
  }

  // Scheme detail view
  const p = currentProfile;
  const isOn = p.name.toLowerCase() === activeSkin.toLowerCase();
  const isLoaded = selectedSkin === p.name && loadedCardsForSkin === p.name;
  const q = cardQuery.trim().toLowerCase();
  const filteredCards = isLoaded
    ? cards.filter(
        (c) =>
          (cardCat === 'all' || c.category === cardCat) &&
          (!q ||
            (q.startsWith('#')
              ? String(c.cardId || '').includes(q.slice(1))
              : [c.cardName, c.fileName, c.assetKey, String(c.cardId || '')].some((v) =>
                  String(v ?? '')
                    .toLowerCase()
                    .includes(q),
                ))),
      )
    : [];
  const customCount = cards.filter((c) => c.isCustomized).length;
  const modified = fmtMinute(p.lastModified);
  const metaText = [
    p.description,
    p.author ? '作者 ' + p.author : '',
    modified !== '—' ? '修改于 ' + modified : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const openSchemeMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    const gd = p.name === '__game_default__';
    const sp = isSpecialScheme(p.name);
    const isDefault = p.name.toLowerCase() === 'default';
    openContextMenu(e.currentTarget, [
      {
        label: '编辑方案信息…',
        icon: <SlidersIcon />,
        disabled: sp,
        onSelect: () =>
          setMetaModal({
            open: true,
            title: '编辑方案信息',
            okLabel: '保存',
            fields: [
              { key: 'displayName', label: '显示名称', required: true, value: p.displayName || '' },
              { key: 'author', label: '作者', value: p.author || '' },
              {
                key: 'description',
                label: '简介',
                multiline: true,
                value: p.description || '',
              },
            ],
            onSubmit: (v) =>
              post({
                type: 'skinsUpdateMeta',
                name: p.name,
                displayName: v.displayName,
                author: v.author,
                description: v.description,
              }),
          }),
      },
      {
        label: '按编号导入动态卡面…',
        icon: <UploadIcon />,
        disabled: gd,
        onSelect: () => setAnimBindingModalOpen(true),
      },
      {
        label: '导出 ZIP（含 resource.json）',
        icon: <DownloadIcon />,
        disabled: gd || !p.cardCount,
        onSelect: () => openExportMetaModal('card_skin', p.name, `导出卡面方案「${p.displayName || p.name}」`),
      },
      {
        label: '打开方案目录',
        icon: <FolderIcon />,
        disabled: gd,
        onSelect: () => post({ type: 'skinsOpenFolder', name: p.name }),
      },
      ...(isDefault
        ? [
            { type: 'separator' as const },
            {
              label: '从 GitHub 下载最新默认包…',
              icon: <DownloadIcon />,
              onSelect: () => post({ type: 'skinsDefaultPackInfo' }),
            },
          ]
        : []),
      { type: 'separator' },
      {
        label: '删除方案…',
        icon: <TrashIcon />,
        disabled: sp,
        onSelect: () =>
          openConfirmDelete({
            title: `删除卡牌方案「${profileDisplayName(p)}」？`,
            lines: [
              `方案和目录下的 ${p.cardCount || 0} 张卡面图片会一起删除，无法恢复`,
              p.cardCount ? '想留个备份，先在 ⋯ 里「导出 ZIP」' : '',
              p.name.toLowerCase() === activeSkin.toLowerCase()
                ? '这是当前正在用的方案，删除后会切回「游戏默认」'
                : '',
            ].filter(Boolean),
            onConfirm: () => {
              post({ type: 'skinsDelete', name: p.name });
              openCardScheme(null);
            },
          }),
      },
    ]);
  };

  return (
    <>
      <div className="v2-head">
        <SkinsCrumb name={profileDisplayName(p)} onBack={() => openCardScheme(null)} />
        <span className="v2-top-spacer" />
        {isOn ? (
          <span className="v2-badge pink">当前方案 · 重启游戏生效</span>
        ) : (
          <button
            type="button"
            className="v2-btn primary"
            onClick={() => post({ type: 'skinsSetActive', name: p.name })}
          >
            <CheckIcon />
            设为当前皮肤
          </button>
        )}
        <button
          type="button"
          className="v2-icon-btn"
          onClick={openSchemeMenu}
          title="更多"
          aria-label="方案更多操作"
        >
          <MoreHorizontalIcon />
        </button>
      </div>

      {packStrip}
      {metaText ? (
        <p className="v2-muted" style={{ margin: '-10px 0 14px' }}>
          {metaText}
        </p>
      ) : null}

      {p.name === '__game_default__' ? (
        <div className="v2-card v2-empty">
          游戏默认方案只使用游戏内部卡面，不需要外部图片。
        </div>
      ) : !isLoaded ? (
        <div className={styles.v2Cards} aria-hidden="true">
          {Array.from({ length: 12 }).map((_, i) => (
            <div className="v2-skel-card" key={i}>
              <div className="v2-skel" style={{ aspectRatio: '404 / 400', borderRadius: 0 }} />
              <div className="v2-skel-body">
                <div className="v2-skel v2-skel-block" style={{ width: '75%' }} />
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
                className={cardCat === 'all' ? 'on' : ''}
                onClick={() => setCardCat('all')}
              >
                全部 <span className="v2-muted">{cards.length}</span>
              </button>
              {CARD_CATS.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={cardCat === cat ? 'on' : ''}
                  onClick={() => setCardCat(cat)}
                >
                  {cat}{' '}
                  <span className="v2-muted">
                    {cards.filter((c) => c.category === cat).length}
                  </span>
                </button>
              ))}
            </div>
            <label className="v2-search">
              <SearchIcon />
              <input
                value={cardQuery}
                onChange={(e) => setCardQuery(e.target.value)}
                placeholder="卡名 / #编号"
                spellCheck={false}
              />
            </label>
          </div>
          <p className="v2-muted" style={{ margin: '0 0 10px' }}>
            <span className="v2-dot" />
            已自定义 {customCount} 张　点卡牌可以更换或恢复
          </p>
          {filteredCards.length ? (
            <div className={styles.v2Cards}>
              {filteredCards.map((c) => (
                <button
                  key={c.fileName}
                  type="button"
                  className={`v2-tcard ${c.isCustomized ? 'custom' : ''}`}
                  title={c.fileName}
                  onClick={() => setDetailCardName(c.fileName)}
                >
                  <img
                    src={c.previewUrl}
                    loading="lazy"
                    decoding="async"
                    alt=""
                    onError={(e) => {
                      e.currentTarget.style.opacity = '0.15';
                    }}
                  />
                  {c.isCustomized ? <span className="v2-dot" /> : null}
                  {c.isAnimated ? <span className={`v2-tag ${sharedStyles.anim}`}>动态</span> : null}
                  <span className={styles.cap}>
                    {c.cardName || c.assetKey || c.fileName}
                    {c.cardId && c.cardId > 0 ? <small>#{c.cardId}</small> : null}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="v2-empty">没有找到匹配的卡牌</div>
          )}
        </>
      )}

      {/* Card Detail Modal */}
      <Dialog
        open={Boolean(detailCard)}
        onClose={() => setDetailCardName(null)}
        label={detailCard?.cardName || detailCard?.fileName || '卡面详情'}
      >
        {detailCard ? (
          <>
            <div className="v2-modal-head">
              <b>{detailCard.cardName || detailCard.fileName}</b>
              {detailCard.cardId && detailCard.cardId > 0 ? (
                <span className="v2-tag">#{detailCard.cardId}</span>
              ) : null}
              <button
                type="button"
                className="v2-icon-btn"
                onClick={() => setDetailCardName(null)}
                aria-label="关闭"
              >
                <CloseIcon />
              </button>
            </div>
            <div className={styles.v2Cardmodal}>
              <CardPreviewImage card={detailCard} />
              <div className={styles.side}>
                <p className="v2-muted" style={{ margin: '0 0 6px' }}>
                  {detailCard.category || ''} · {fmtBytes(detailCard.fileSizeBytes)}
                  <br />
                  <span style={{ fontFamily: 'var(--v2-mono)', fontSize: 12 }}>
                    {detailCard.fileName}
                  </span>
                </p>
                <p style={{ margin: '0 0 12px' }}>
                  {detailCard.isCustomized ? '已使用自定义卡面' : '当前是内置卡面'}
                  {detailCard.isAnimated ? '，带动态覆盖' : ''}
                </p>
                <button
                  type="button"
                  className="v2-btn primary"
                  onClick={() => {
                    const skin = selectedSkin;
                    setDetailCardName(null);
                    post({
                      type: 'skinsPickAndReplaceCard',
                      skinName: skin,
                      fileName: detailCard.fileName,
                    });
                  }}
                >
                  <UploadIcon />
                  更换图片…
                </button>
                <button
                  type="button"
                  className="v2-btn line"
                  onClick={() => {
                    const skin = selectedSkin;
                    const file = detailCard.animationBinding
                      ? `${detailCard.animationBinding}.png`
                      : detailCard.fileName;
                    setDetailCardName(null);
                    post({
                      type: 'skinsPickCardAnimation',
                      skinName: skin,
                      fileName: file,
                    });
                  }}
                >
                  导入视频 / GIF…
                </button>
                {detailCard.isAnimated ? (
                  <button
                    type="button"
                    className="v2-btn ghost"
                    onClick={() => {
                      const skin = selectedSkin;
                      const file = detailCard.animationBinding
                        ? `${detailCard.animationBinding}.png`
                        : detailCard.fileName;
                      setDetailCardName(null);
                      post({
                        type: 'skinsRemoveCardAnimation',
                        skinName: skin,
                        fileName: file,
                      });
                    }}
                  >
                    移除动态覆盖
                  </button>
                ) : null}
                {detailCard.canRestore ? (
                  <button
                    type="button"
                    className="v2-btn ghost"
                    onClick={() => {
                      const skin = selectedSkin;
                      const cardName = detailCard.cardName || detailCard.fileName;
                      const fileName = detailCard.fileName;
                      const anim = detailCard.isAnimated;
                      setDetailCardName(null);
                      openConfirmDelete({
                        title: `把「${cardName}」恢复成内置卡面？`,
                        okLabel: '恢复',
                        lines: [
                          '会删除这个方案里替换的图片，改用程序内置的卡面',
                          anim ? '动态覆盖也会一起移除' : '',
                        ].filter(Boolean),
                        onConfirm: () =>
                          post({ type: 'skinsRevertCard', skinName: skin, fileName }),
                      });
                    }}
                  >
                    恢复内置卡面
                  </button>
                ) : null}
                <p className="v2-muted" style={{ fontSize: 12, margin: '8px 0 0' }}>
                  选好文件后会打开裁切窗口。视频 / GIF 会转换成动态卡面（404 × 400）。
                </p>
              </div>
            </div>
          </>
        ) : null}
      </Dialog>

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

      <DefaultPackPlanDialog
        plan={defaultPackPlanModal}
        onClose={() => setDefaultPackPlanModal(null)}
      />
    </>
  );
}

function DefaultPackPlanDialog({
  plan,
  onClose,
}: {
  plan: ReturnType<typeof useSkinsStore.getState>['defaultPackPlanModal'];
  onClose: () => void;
}) {
  const local = plan?.local || null;
  const latest = plan?.latest || null;
  const same = Boolean(local?.version && latest?.version && local.version === latest.version);

  const lines = [
    local?.version
      ? `本地默认包：${local.version}`
      : '本地还没有默认包，新建方案需要先下载它',
    latest?.version
      ? `GitHub 最新：${latest.version}`
      : '暂时查不到 GitHub 上的最新版本，将直接下载最新发布包',
    '下载会覆盖 default 里的同名图片，不会切换当前方案',
    same ? '本地已经是最新版本，不需要重复下载' : '',
  ].filter(Boolean);

  return (
    <Dialog open={Boolean(plan)} onClose={onClose} size="narrow" label="从 GitHub 下载默认包">
      <div className="v2-modal-head">
        <b>从 GitHub 下载默认包</b>
        <button type="button" className="v2-icon-btn" onClick={onClose} aria-label="关闭">
          <CloseIcon />
        </button>
      </div>
      <ul className="v2-confirm-lines">
        {lines.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
      <div className="v2-modal-foot">
        <span className="v2-top-spacer" />
        <button type="button" className="v2-btn ghost" onClick={onClose}>
          取消
        </button>
        <button
          type="button"
          className="v2-btn primary"
          onClick={() => {
            onClose();
            post({ type: 'skinsDownloadDefault', overwrite: true });
          }}
        >
          {same ? '仍然重新下载' : '下载最新默认包'}
        </button>
      </div>
    </Dialog>
  );
}

export function unusedSkinsIconsHelper() {
  return <CopyIcon />;
}
