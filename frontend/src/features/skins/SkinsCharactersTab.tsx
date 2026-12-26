import { useState } from 'react';
import { post } from '@/bridge/host';
import { characterImageUrl } from '@/bridge/virtualUrl';
import { useAppStore } from '@/stores/appStore';
import { useTargetGuard } from '@/hooks/useTargetGuard';
import { TargetGuardNotice } from '@/ui/TargetGuardNotice';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  DownloadIcon,
  FolderIcon,
  InfoIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SlidersIcon,
  TrashIcon,
  UploadIcon,
} from '@/ui/icons';
import {
  MetaFormModal,
  SkinsCrumb,
  SkinsFrameHead,
  thumbBg,
  type MetaFieldSpec,
} from './skinsHelpers';
import {
  useSkinsStore,
  type CharacterManifest,
  type CharacterPkgProfile,
  type CharacterRule,
  type CharacterSchemeData,
  type CharacterSchemeProfile,
} from './skinsStore';
import styles from './SkinsCharacters.module.css';
import sharedStyles from './SkinsLayout.module.css';
import { f, pkgThumbPath } from './characters/characterHelpers';
import { CharacterWizardModal } from './characters/CharacterWizardModal';
import { CreatePackageModal } from './characters/CreatePackageModal';
import { PackageWorkbench } from './characters/CharacterMediaWorkbenches';

export function SkinsCharactersTab({ onManageGames }: { onManageGames: () => void }) {
  const { isUnsupported } = useTargetGuard();
  const pushToast = useAppStore((s) => s.showToast);
  const openContextMenu = useAppStore((s) => s.openContextMenu);
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);

  const data = useSkinsStore((s) => s.charData);
  const schemeId = useSkinsStore((s) => s.charScheme);
  const pkgId = useSkinsStore((s) => s.charPkg);
  const pkgTab = useSkinsStore((s) => s.charPkgTab);
  const slot = useSkinsStore((s) => s.charSlot);
  const imgFilter = useSkinsStore((s) => s.charImgFilter);
  const sfwOpen = useSkinsStore((s) => s.charSfwOpen);
  const backdrop = useSkinsStore((s) => s.charBackdrop);
  const pixelAnim = useSkinsStore((s) => s.charPixelAnim);
  const action = useSkinsStore((s) => s.charAction);
  const frame = useSkinsStore((s) => s.charFrame);
  const createModal = useSkinsStore((s) => s.charCreateModal);

  const setScheme = useSkinsStore((s) => s.setCharScheme);
  const setPendingScheme = useSkinsStore((s) => s.setCharPendingScheme);
  const openPkg = useSkinsStore((s) => s.openCharPkg);
  const setPkgTab = useSkinsStore((s) => s.setCharPkgTab);
  const setSlot = useSkinsStore((s) => s.setCharSlot);
  const setImgFilter = useSkinsStore((s) => s.setCharImgFilter);
  const setSfwOpen = useSkinsStore((s) => s.setCharSfwOpen);
  const setBackdrop = useSkinsStore((s) => s.setCharBackdrop);
  const setPixelAnim = useSkinsStore((s) => s.setCharPixelAnim);
  const setAction = useSkinsStore((s) => s.setCharAction);
  const setFrame = useSkinsStore((s) => s.setCharFrame);
  const openCharCreateModal = useSkinsStore((s) => s.openCharCreateModal);
  const closeCharCreateModal = useSkinsStore((s) => s.closeCharCreateModal);
  const openExportMetaModal = useSkinsStore((s) => s.openExportMetaModal);

  const [wizardRuleId, setWizardRuleId] = useState<string | null | undefined>(undefined); // undefined = closed, null = add, string = edit
  const [metaModal, setMetaModal] = useState<{
    open: boolean;
    title: string;
    okLabel: string;
    fields: MetaFieldSpec[];
    onSubmit: (v: Record<string, string>) => void;
  } | null>(null);

  if (isUnsupported('characterSkins')) {
    return (
      <>
        <SkinsFrameHead onManageGames={onManageGames} />
        <TargetGuardNotice />
      </>
    );
  }

  const heroes = data?.heroes || [];
  const targets = data?.targets || [];
  const packages = data?.profiles || [];
  const schemes = data?.schemeProfiles || [];

  const heroName = (id?: number) =>
    heroes.find((h) => h.id === id)?.name || `角色 ${id ?? '?'}`;
  const targetsOf = (heroId: number) => targets.filter((t) => f<number>(t, 'heroId') === heroId);
  const skinName = (heroId: number, itemId?: number) =>
    f<string>(
      targetsOf(heroId).find((t) => f<number>(t, 'itemId') === itemId),
      'name',
    ) || '未识别的皮肤';
  const pkgOf = (id: string) => packages.find((p) => f<string>(p, 'id') === id);
  const pkgName = (p?: CharacterPkgProfile) =>
    f<string>(f<CharacterManifest>(p, 'manifest'), 'name') ||
    f<string>(p, 'id') ||
    '自定义皮肤包';
  const schemeOf = (id: string) => schemes.find((s) => f<string>(s, 'id') === id);
  const rulesOf = (p?: CharacterSchemeProfile): CharacterRule[] =>
    f<CharacterRule[]>(f<CharacterSchemeData>(p, 'scheme'), 'rules') || [];
  const peopleCount = (p?: CharacterSchemeProfile) =>
    new Set(rulesOf(p).map((r) => f<number>(r, 'heroId'))).size;

  const currentPkg = pkgId ? pkgOf(pkgId) ?? null : null;
  const currentScheme = schemeId ? schemeOf(schemeId) ?? null : null;

  const savePkgManifest = (targetPkg: CharacterPkgProfile, manifest: unknown, toastMsg?: string) => {
    post({
      type: 'characterSkinsSave',
      id: f<string>(targetPkg, 'id') || '',
      manifest,
    });
    if (toastMsg) pushToast(toastMsg);
  };

  const createPackageModalEl = (
    <CreatePackageModal
      modal={createModal}
      heroes={heroes}
      targets={targets}
      templateCache={data?.templateCache || ''}
      schemes={schemes}
      onClose={closeCharCreateModal}
    />
  );

  // Package Workbench View
  if (currentPkg) {
    return (
      <>
        <PackageWorkbench
          pkg={currentPkg}
          data={data!}
          backScheme={currentScheme}
          pkgTab={pkgTab}
          slot={slot}
          imgFilter={imgFilter}
          sfwOpen={sfwOpen}
          backdrop={backdrop}
          pixelAnim={pixelAnim}
          action={action}
          frame={frame}
          heroName={heroName}
          pkgName={pkgName(currentPkg)}
          schemesUsing={schemes.filter((s) =>
            rulesOf(s).some((r) => f<string>(r, 'customPackageId') === f<string>(currentPkg, 'id')),
          )}
          onBackRoot={() => {
            setScheme(null);
            openPkg(null);
          }}
          onBackScheme={() => openPkg(null)}
          onTabChange={setPkgTab}
          onSlotSelect={setSlot}
          onImgFilter={setImgFilter}
          onSfwToggle={setSfwOpen}
          onBackdropChange={setBackdrop}
          onPixelToggle={setPixelAnim}
          onActionChange={setAction}
          onFrameChange={setFrame}
          onSaveManifest={(manifest, msg) => savePkgManifest(currentPkg, manifest, msg)}
          onOpenMenu={(e) => {
            const pId = f<string>(currentPkg, 'id') || '';
            const err = f<string>(currentPkg, 'error');
            const users = schemes.filter((s) =>
              rulesOf(s).some((r) => f<string>(r, 'customPackageId') === pId),
            );
            openContextMenu(e.currentTarget, [
              {
                label: '导出皮肤包 ZIP',
                icon: <DownloadIcon />,
                disabled: Boolean(err),
                onSelect: () => post({ type: 'characterSkinsExport', id: pId }),
              },
              {
                label: '打开目录',
                icon: <FolderIcon />,
                onSelect: () => post({ type: 'characterSkinsOpen', id: pId }),
              },
              { type: 'separator' },
              {
                label: '删除皮肤包…',
                icon: <TrashIcon />,
                onSelect: () =>
                  openConfirmDelete({
                    title: `删除人物皮肤包「${pkgName(currentPkg)}」？`,
                    lines: [
                      '皮肤包会被停用，并移到皮肤目录的 .deleted 文件夹',
                      '想留个备份，先在 ⋯ 里「导出皮肤包 ZIP」',
                      users.length
                        ? `有 ${users.length} 个方案用到它：${users
                            .map((s) => `「${f<string>(f<CharacterSchemeData>(s, 'scheme'), 'name') || ''}」`)
                            .join('')}，这些方案里的对应人物要重新配置`
                        : '',
                    ].filter(Boolean),
                    onConfirm: () => {
                      post({ type: 'characterSkinsDelete', id: pId });
                      openPkg(null);
                    },
                  }),
              },
            ]);
          }}
        />
        {createPackageModalEl}
      </>
    );
  }

  // Scheme Detail View
  if (currentScheme) {
    const sId = f<string>(currentScheme, 'id') || '';
    const s = f<CharacterSchemeData>(currentScheme, 'scheme');
    const on = Boolean(f<boolean>(currentScheme, 'active'));
    const err = f<string>(currentScheme, 'error');
    const rules = rulesOf(currentScheme);
    const meta = [
      `${peopleCount(currentScheme)} 个人物`,
      f<string>(s, 'author') ? `作者 ${f<string>(s, 'author')}` : '',
      f<string>(s, 'description') || '',
    ]
      .filter(Boolean)
      .join(' · ');

    return (
      <>
        <div className="v2-head">
          <SkinsCrumb
            name={f<string>(s, 'name') || '未命名方案'}
            onBack={() => {
              setScheme(null);
              openPkg(null);
            }}
          />
          <span className="v2-top-spacer" />
          {on ? (
            <>
              <span className="v2-badge pink">已启用 · 重启游戏生效</span>
              <button
                type="button"
                className="v2-btn line"
                onClick={() => post({ type: 'characterSchemesActive', id: '' })}
              >
                停用
              </button>
            </>
          ) : (
            <button
              type="button"
              className="v2-btn primary"
              disabled={Boolean(err)}
              onClick={() => post({ type: 'characterSchemesActive', id: sId })}
            >
              <CheckIcon />
              应用此方案
            </button>
          )}
          <button
            type="button"
            className="v2-icon-btn"
            title="更多"
            aria-label="方案更多操作"
            onClick={(e) =>
              openContextMenu(e.currentTarget, [
                {
                  label: '编辑方案信息…',
                  icon: <SlidersIcon />,
                  disabled: Boolean(err),
                  onSelect: () =>
                    setMetaModal({
                      open: true,
                      title: '编辑方案信息',
                      okLabel: '保存',
                      fields: [
                        {
                          key: 'name',
                          label: '方案名称',
                          required: true,
                          value: f<string>(s, 'name') || '',
                        },
                        { key: 'author', label: '作者', value: f<string>(s, 'author') || '' },
                        {
                          key: 'description',
                          label: '简介',
                          multiline: true,
                          value: f<string>(s, 'description') || '',
                        },
                      ],
                      onSubmit: (v) =>
                        post({
                          type: 'characterSchemesUpdateMetadata',
                          id: sId,
                          name: v.name,
                          author: v.author,
                          description: v.description,
                        }),
                    }),
                },
                {
                  label: '导入人物包…',
                  icon: <UploadIcon />,
                  disabled: Boolean(err),
                  onSelect: () => post({ type: 'characterSchemesImportPackage', id: sId }),
                },
                {
                  label: '导出方案 ZIP（含 resource.json）',
                  icon: <DownloadIcon />,
                  disabled: Boolean(err),
                  onSelect: () =>
                    openExportMetaModal(
                      'character_skin',
                      sId,
                      `导出角色皮肤方案「${f<string>(s, 'name') || sId}」`,
                    ),
                },
                {
                  label: '打开方案目录',
                  icon: <FolderIcon />,
                  onSelect: () => post({ type: 'characterSchemesOpen', id: sId }),
                },
                { type: 'separator' },
                {
                  label: '删除方案…',
                  icon: <TrashIcon />,
                  onSelect: () =>
                    openConfirmDelete({
                      title: `删除角色方案「${f<string>(s, 'name') || sId}」？`,
                      lines: [
                        `方案和里面 ${peopleCount(currentScheme)} 个人物的搭配会被移到方案目录的 .deleted 文件夹`,
                        '方案用到的自定义皮肤包会保留',
                        on ? '这是已启用的方案，删除后重启游戏生效' : '',
                      ].filter(Boolean),
                      onConfirm: () => {
                        post({ type: 'characterSchemesDelete', id: sId });
                        setScheme(null);
                      },
                    }),
                },
              ])
            }
          >
            <MoreHorizontalIcon />
          </button>
        </div>

        <p className="v2-muted" style={{ margin: '-10px 0 14px' }}>
          {meta}
          {on ? '　添加或修改人物后，完全退出并重启游戏才会生效' : ''}
        </p>

        {err ? (
          <div className="v2-notice">
            <InfoIcon />
            <span style={{ flex: 1 }}>{err}</span>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => post({ type: 'characterSchemesOpen', id: sId })}
            >
              打开目录修复
            </button>
          </div>
        ) : (
          <div className="v2-card">
            <div className="v2-card-title">
              <span>方案中的人物</span>
              <button
                type="button"
                className="v2-btn ghost"
                onClick={() => setWizardRuleId(null)}
              >
                <PlusIcon />
                添加人物
              </button>
            </div>
            {rules.length ? (
              <div className={styles.v2CRuleGrid}>
                {rules.map((r) => {
                  const hero = f<number>(r, 'heroId') || 0;
                  const off = f<number>(r, 'officialSourceSkinItemId') || 0;
                  const cp = f<string>(r, 'customPackageId') || '';
                  const tgt = f<number>(r, 'targetSkinItemId') || 0;
                  const pk = cp ? pkgOf(cp) : undefined;
                  const thumb = pk && !f<string>(pk, 'error') ? pkgThumbPath(pk) : '';
                  const source = cp ? (off ? '自定义 + 官方基础' : '自定义皮肤') : '官方皮肤';
                  const summary = cp
                    ? `${pk ? pkgName(pk) : '找不到皮肤包'}${off ? ' + ' + skinName(hero, off) : ''}`
                    : skinName(hero, off);
                  const hName = heroName(hero);
                  const rId = f<string>(r, 'id') || '';

                  return (
                    <article key={rId} className={sharedStyles.v2CRuleCard}>
                      <div className={styles.v2CRuleHead}>
                        <div className={sharedStyles.v2CRuleThumb}>
                          {thumb ? (
                            <img
                              src={characterImageUrl(cp, thumb)}
                              alt=""
                              loading="lazy"
                            />
                          ) : (
                            hName.slice(0, 1)
                          )}
                        </div>
                        <div className={styles.v2CRuleTitle}>
                          <div className={styles.v2CRuleTitleRow}>
                            <b>{hName}</b>
                            <span className="v2-tag">{source}</span>
                          </div>
                        </div>
                      </div>
                      <div className={styles.v2CRuleBody}>
                        <div className={styles.v2CRuleSource}>{summary}</div>
                        <div className={styles.v2CRuleTarget}>
                          {tgt ? `只替换「${skinName(hero, tgt)}」` : '替换这个人物的全部原皮肤'}
                        </div>
                      </div>
                      <footer className={styles.v2CRuleActions}>
                        {cp ? (
                          <button
                            type="button"
                            className="v2-btn line"
                            onClick={() => openPkg(cp)}
                          >
                            编辑素材
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="v2-btn ghost"
                          onClick={() => setWizardRuleId(rId)}
                        >
                          <SlidersIcon />
                          修改规则
                        </button>
                      </footer>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="v2-empty">
                还没有人物。点「添加人物」开始搭配：可以用官方皮肤、已有的皮肤包，或者自己做一个。
              </div>
            )}
          </div>
        )}

        <CharacterWizardModal
          open={wizardRuleId !== undefined}
          ruleId={wizardRuleId ?? null}
          scheme={currentScheme}
          heroes={heroes}
          targets={targets}
          packages={packages}
          gameDirectory={data?.gameDirectory || ''}
          heroName={heroName}
          skinName={skinName}
          pkgName={pkgName}
          onClose={() => setWizardRuleId(undefined)}
          onStartCreatePkg={(heroId, targetSkinItemId, officialSourceSkinItemId, binding) => {
            setWizardRuleId(undefined);
            openCharCreateModal({
              heroId,
              skinItemId: targetSkinItemId,
              officialSourceId: officialSourceSkinItemId,
              creatingContext: {
                schemeId: sId,
                binding,
                gameDirectory: data?.gameDirectory || '',
              },
            });
          }}
        />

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
        {createPackageModalEl}
      </>
    );
  }

  // Scheme List View
  const addMenuBtn = (
    <button
      type="button"
      className={`v2-btn ${data && (!data.installed || data.updateRequired) ? 'line' : 'primary'}`}
      onClick={(e) =>
        openContextMenu(e.currentTarget, [
          {
            label: '新建方案…',
            icon: <PlusIcon />,
            onSelect: () =>
              setMetaModal({
                open: true,
                title: '新建角色方案',
                okLabel: '创建',
                fields: [
                  {
                    key: 'name',
                    label: '方案名称',
                    required: true,
                    hint: '先给搭配起个名字，之后再添加人物皮肤',
                  },
                ],
                onSubmit: (v) => {
                  const id = 'scheme-' + crypto.randomUUID();
                  setPendingScheme(id);
                  post({ type: 'characterSchemesCreate', id, name: v.name });
                },
              }),
          },
          {
            label: '导入方案 ZIP…',
            icon: <UploadIcon />,
            onSelect: () => post({ type: 'characterSchemesImport' }),
          },
        ])
      }
    >
      <PlusIcon />
      新建方案
      <ChevronDownIcon />
    </button>
  );

  if (!data) {
    return (
      <>
        <SkinsFrameHead onManageGames={onManageGames} action={addMenuBtn} />
        <div className="v2-card v2-empty">正在读取角色皮肤…</div>
      </>
    );
  }

  const rt = data.runtimeStatus;
  return (
    <>
      <SkinsFrameHead onManageGames={onManageGames} action={addMenuBtn} />

      {!data.installed || data.updateRequired ? (
        <div className="v2-card">
          <div className="v2-hero" style={{ padding: '14px 18px' }}>
            <div className="v2-hero-text">
              <div className="v2-hero-title" style={{ fontSize: 15 }}>
                角色皮肤模组{' '}
                <span className={`v2-badge ${data.installed ? 'warn' : 'off'}`}>
                  {data.installed ? '需要更新' : '未安装'}
                </span>
              </div>
              <div className="v2-hero-sub">
                {data.installed
                  ? `游戏里是 ${data.installedVersion || '未知版本'}，请更新到 ${data.bundledVersion || ''} 并重启游戏`
                  : '先安装角色皮肤模组，方案才能在游戏里生效'}
              </div>
            </div>
            <button
              type="button"
              className="v2-btn primary"
              onClick={() => post({ type: 'characterSkinsInstall' })}
            >
              {data.installed ? '更新' : '安装'}
            </button>
          </div>
        </div>
      ) : null}

      {f<string>(rt, 'state') === 'Failed' ? (
        <div className="v2-notice">
          <InfoIcon />
          <span>上次进游戏时方案没能应用：{f<string>(rt, 'error') || '原因未知'}</span>
        </div>
      ) : null}

      <div className={sharedStyles.v2Grid}>
        {schemes.length ? (
          schemes.map((p) => {
            const id = f<string>(p, 'id') || '';
            const s = f<CharacterSchemeData>(p, 'scheme');
            const on = Boolean(f<boolean>(p, 'active'));
            const err = f<string>(p, 'error');
            const sName = f<string>(s, 'name') || '未命名方案';
            return (
              <button
                key={id}
                type="button"
                className={`v2-scheme ${on ? 'active' : ''}`}
                onClick={() => setScheme(id)}
              >
                <div
                  className={sharedStyles.thumb}
                  style={{
                    background: err
                      ? 'linear-gradient(135deg,#3a2f1a,#1f2438)'
                      : thumbBg(id),
                  }}
                >
                  {err ? '!' : sName.slice(0, 1)}
                  {on ? <span className="v2-badge pink">已启用</span> : null}
                </div>
                <div className={sharedStyles.info}>
                  <b title={sName}>{sName}</b>
                  <small>
                    {err ? (
                      <span style={{ color: 'var(--gp-gold)' }}>需要修复</span>
                    ) : (
                      `${peopleCount(p)} 个人物`
                    )}
                  </small>
                </div>
              </button>
            );
          })
        ) : (
          <div className="v2-card v2-empty" style={{ gridColumn: '1 / -1' }}>
            还没有方案。新建一个，把喜欢的人物皮肤放进去，之后可以一键切换整套搭配。
          </div>
        )}
      </div>

      <p className="v2-muted" style={{ marginTop: 12 }}>
        同一时间只能启用一个角色方案
      </p>

      <details className="v2-card" style={{ marginTop: 14 }}>
        <summary>
          <div className="t">
            <b>人物皮肤包</b>
            <small>{packages.length} 个 · 导入、直接编辑素材、打开目录</small>
          </div>
          <ChevronDownIcon />
        </summary>
        {packages.length ? (
          <div className={styles.v2CPkgGrid}>
            {packages.map((p) => {
              const id = f<string>(p, 'id') || '';
              const m = f<CharacterManifest>(p, 'manifest') || {};
              const err = f<string>(p, 'error');
              const thumb = !err ? pkgThumbPath(p) : '';
              const imgCount = Object.keys(f<Record<string, unknown>>(m, 'images') || {}).length;
              const animCount = Object.keys(
                f<Record<string, unknown>>(m, 'animations') || {},
              ).length;
              return (
                <button
                  key={id}
                  type="button"
                  className={sharedStyles.v2CPkgCard}
                  onClick={() => openPkg(id)}
                >
                  <div className={sharedStyles.v2CRuleThumb}>
                    {thumb ? (
                      <img src={characterImageUrl(id, thumb)} alt="" loading="lazy" />
                    ) : (
                      pkgName(p).slice(0, 1)
                    )}
                  </div>
                  <div className={styles.v2CPkgCardInfo}>
                    <b title={pkgName(p)}>{pkgName(p)}</b>
                    <small>
                      {err ? (
                        <span style={{ color: 'var(--gp-gold)' }}>{err}</span>
                      ) : (
                        `${heroName(f<number>(m, 'heroId'))} · ${imgCount} 图 / ${animCount} 动作`
                      )}
                    </small>
                  </div>
                  <ChevronRightIcon className="chev" />
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="v2-adv">
          <div className="v2-row">
            <span className="n">导入皮肤包</span>
            <span className="d">ZIP 或旧式皮肤包</span>
            <button
              type="button"
              className="v2-btn line"
              onClick={(e) =>
                openContextMenu(e.currentTarget, [
                  {
                    label: '导入皮肤包 ZIP…',
                    icon: <UploadIcon />,
                    onSelect: () => post({ type: 'characterSkinsImport', id: '' }),
                  },
                  {
                    label: '导入旧式皮肤包…',
                    icon: <UploadIcon />,
                    onSelect: () => post({ type: 'characterSkinsImportLegacy', id: '' }),
                  },
                ])
              }
            >
              导入…
            </button>
          </div>
          <div className="v2-row">
            <span className="n">打开目录</span>
            <span className="d">方案 / 皮肤包存放的位置</span>
            <button
              type="button"
              className="v2-btn line"
              onClick={(e) =>
                openContextMenu(e.currentTarget, [
                  {
                    label: '方案目录',
                    icon: <FolderIcon />,
                    onSelect: () => post({ type: 'characterSchemesOpen', id: '' }),
                  },
                  {
                    label: '皮肤包目录',
                    icon: <FolderIcon />,
                    onSelect: () => post({ type: 'characterSkinsOpen', id: '' }),
                  },
                ])
              }
            >
              选择…
            </button>
          </div>
          {data.installed && !data.updateRequired ? (
            <div className="v2-row">
              <span className="n">重装角色皮肤模组</span>
              <span className="d">把游戏里的角色皮肤模组装回程序附带的版本</span>
              <button
                type="button"
                className="v2-btn line"
                onClick={() => post({ type: 'characterSkinsInstall' })}
              >
                重装
              </button>
            </div>
          ) : null}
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

      {createPackageModalEl}
    </>
  );
}
