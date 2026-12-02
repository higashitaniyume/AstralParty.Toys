import { useEffect, useMemo, useRef, useState } from 'react';
import { post } from '@/bridge/host';
import { characterImageUrl } from '@/bridge/virtualUrl';
import { useAppStore } from '@/stores/appStore';
import { useTargetGuard } from '@/hooks/useTargetGuard';
import { TargetGuardNotice } from '@/ui/TargetGuardNotice';
import { Dialog } from '@/ui/Dialog';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  DownloadIcon,
  FolderIcon,
  InfoIcon,
  MoreHorizontalIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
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

const f = <T = unknown>(obj: unknown, key: string): T | undefined => {
  if (!obj || typeof obj !== 'object') return undefined;
  const o = obj as Record<string, unknown>;
  const pascal = (key[0] ?? '').toUpperCase() + key.slice(1);
  return (o[key] ?? o[pascal]) as T | undefined;
};

const ensureSub = (obj: Record<string, unknown>, key: string): Record<string, unknown> => {
  const cur = f<Record<string, unknown>>(obj, key);
  if (cur && typeof cur === 'object') return cur;
  const pascal = Object.keys(obj).some((k) => /^[A-Z]/.test(k));
  const nextKey = pascal ? (key[0] ?? '').toUpperCase() + key.slice(1) : key;
  const created: Record<string, unknown> = {};
  obj[nextKey] = created;
  return created;
};

const SLOT_LABELS: Record<string, string> = {
  Character: '完整立绘',
  SfwCharacter: 'SFW 立绘',
  ProfilePhoto: '角色头像',
  CharacterMap: '倒计时 / 地图像素头像',
  InGameCharacter: 'HUD 角色图',
  InGameCharacterSFW: 'SFW HUD',
  RolePhoto: '角色缩略图',
  SfwRolePhoto: 'SFW 缩略图',
  CharacterReady: '准备界面',
  SfwCharacterReady: 'SFW 准备图',
  CharacterThin: '窄幅角色图',
  SfwCharacterThin: 'SFW 窄幅图',
  LandIcon: '地块标志',
  Bust0: '战斗半身图 1',
  Bust1: '战斗半身图 2',
  SfwBust0: 'SFW 半身图 1',
  SfwBust1: 'SFW 半身图 2',
  Name: '角色名字',
  Nick: '称号',
  Biography: '角色简介',
  Lines: '台词',
  SkinLong: '皮肤故事',
  SkinShort: '皮肤短描述',
};

const SLOT_DESCS: Record<string, string> = {
  Character: '图鉴、主界面与结算等场景展示的全身立绘。',
  SfwCharacter: '开启 SFW（和谐模式）时替代完整立绘使用。',
  ProfilePhoto: '选人与玩家信息栏使用的正方形头像。',
  CharacterMap: '地图行动条与倒计时提示使用的像素小头像。',
  InGameCharacter: '对局内左下角 / 阵营 HUD 展示的角色立绘。',
  InGameCharacterSFW: '开启 SFW 时替代 HUD 角色图使用。',
  RolePhoto: '选人列表与卡片槽位使用的竖向缩略图。',
  SfwRolePhoto: '开启 SFW 时替代角色缩略图使用。',
  CharacterReady: '准备大厅与匹配确认界面展示的竖幅角色图。',
  SfwCharacterReady: '开启 SFW 时替代准备界面图使用。',
  CharacterThin: '房间右侧或紧凑列表使用的窄幅竖条图。',
  SfwCharacterThin: '开启 SFW 时替代窄幅角色图使用。',
  LandIcon: '角色专属地块或地图标记使用的圆形/方形徽章。',
  Bust0: '战斗对拍与技能特写使用的半身图 1。',
  Bust1: '战斗受击或第二阶段特写使用的半身图 2。',
  SfwBust0: '开启 SFW 时替代战斗半身图 1 使用。',
  SfwBust1: '开启 SFW 时替代战斗半身图 2 使用。',
};

const ACTIONS: ReadonlyArray<readonly [string, string]> = [
  ['Idle', '待机'],
  ['Walk', '正面行走'],
  ['Walk-back', '背面行走'],
  ['Show', '登场展示'],
  ['Talent', '技能释放'],
  ['Hit', '受击'],
  ['Hit-01', '受击 1'],
  ['Hit-02', '受击 2'],
  ['Cheer', '欢呼'],
  ['Cry', '哭泣'],
  ['Die', '倒下'],
  ['Eat', '进食'],
  ['Hospitalized', '住院'],
  ['Vomit', '呕吐'],
  ['Lose', '失败'],
  ['Electricshock', '触电'],
];

function slotLabel(slot: string): string {
  if (SLOT_LABELS[slot]) return SLOT_LABELS[slot];
  const a = slot.startsWith('asset:') ? slot.slice(6) : slot;
  if (a.startsWith('UT_AccountBackground_')) return '账号背景';
  if (a.startsWith('UT_Item_AccountBackground_')) return '背景物品图标';
  if (a.startsWith('UT_Item_StandingPainting_')) return '立绘物品图标';
  if (a.startsWith('UT_Hero_LevelUp_')) return '升级立绘';
  if (a.startsWith('UT_Hero_Story_')) return '剧情立绘';
  return a;
}

function slotDesc(slot: string): string {
  if (SLOT_DESCS[slot]) return SLOT_DESCS[slot];
  if (slot.startsWith('asset:')) {
    const a = slot.slice(6);
    if (a.startsWith('UT_Hero_LevelUp_')) return '用于角色升级 / 突破展示，支持直接裁切替换或恢复原版。';
    return '来自清单自定义资源映射（asset:），支持直接裁切替换或恢复原版。';
  }
  return '角色皮肤图片槽位，留空则沿用游戏原版素材。';
}

function pkgThumbPath(p: CharacterPkgProfile): string {
  const m = f<CharacterManifest>(p, 'manifest') || {};
  const images = f<Record<string, string>>(m, 'images') || {};
  const prefer = ['ProfilePhoto', 'RolePhoto', 'Character', 'CharacterReady', 'LandIcon'];
  for (const k of prefer) if (images[k]) return images[k];
  const firstImg = Object.values(images).find(Boolean);
  if (firstImg) return firstImg;
  const anims = f<Record<string, Record<string, unknown>>>(m, 'animations') || {};
  const idleFrames = f<string[]>(anims.Idle, 'frames');
  if (idleFrames?.[0]) return idleFrames[0];
  for (const a of Object.values(anims)) {
    const fr = f<string[]>(a, 'frames');
    if (fr?.[0]) return fr[0];
  }
  return '';
}

function BackdropSeg({
  backdrop,
  onChange,
}: {
  backdrop: 'check' | 'dark' | 'light';
  onChange: (next: 'check' | 'dark' | 'light') => void;
}) {
  return (
    <div className="v2-seg">
      {(
        [
          ['check', '棋盘'],
          ['dark', '深底'],
          ['light', '浅底'],
        ] as const
      ).map(([k, lbl]) => (
        <button
          key={k}
          type="button"
          className={backdrop === k ? 'on' : ''}
          onClick={() => onChange(k)}
        >
          {lbl}
        </button>
      ))}
    </div>
  );
}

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
              <div className="v2c-rule-grid">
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
                    <article key={rId} className="v2c-rule-card">
                      <div className="v2c-rule-head">
                        <div className="v2c-rule-thumb">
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
                        <div className="v2c-rule-title">
                          <div className="v2c-rule-title-row">
                            <b>{hName}</b>
                            <span className="v2-tag">{source}</span>
                          </div>
                        </div>
                      </div>
                      <div className="v2c-rule-body">
                        <div className="v2c-rule-source">{summary}</div>
                        <div className="v2c-rule-target">
                          {tgt ? `只替换「${skinName(hero, tgt)}」` : '替换这个人物的全部原皮肤'}
                        </div>
                      </div>
                      <footer className="v2c-rule-actions">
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

      <div className="v2-grid">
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
                  className="thumb"
                  style={{
                    background: err
                      ? 'linear-gradient(135deg,#3a2f1a,#1f2438)'
                      : thumbBg(id),
                  }}
                >
                  {err ? '!' : sName.slice(0, 1)}
                  {on ? <span className="v2-badge pink">已启用</span> : null}
                </div>
                <div className="info">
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
          <div className="v2c-pkg-grid">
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
                  className="v2c-pkg-card"
                  onClick={() => openPkg(id)}
                >
                  <div className="v2c-rule-thumb">
                    {thumb ? (
                      <img src={characterImageUrl(id, thumb)} alt="" loading="lazy" />
                    ) : (
                      pkgName(p).slice(0, 1)
                    )}
                  </div>
                  <div className="v2c-pkg-card-info">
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

/* ---------- 3-Step Character Rule Wizard Modal ---------- */
function CharacterWizardModal({
  open,
  ruleId,
  scheme,
  heroes,
  targets,
  packages,
  gameDirectory,
  heroName,
  skinName,
  pkgName,
  onClose,
  onStartCreatePkg,
}: {
  open: boolean;
  ruleId: string | null;
  scheme: CharacterSchemeProfile;
  heroes: Array<{ id: number; name: string }>;
  targets: Array<Record<string, unknown>>;
  packages: CharacterPkgProfile[];
  gameDirectory: string;
  heroName: (id?: number) => string;
  skinName: (heroId: number, itemId?: number) => string;
  pkgName: (p?: CharacterPkgProfile) => string;
  onClose: () => void;
  onStartCreatePkg: (
    heroId: number,
    targetSkinItemId: number,
    officialSourceSkinItemId: number,
    binding: Record<string, unknown>,
  ) => void;
}) {
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);
  const pushToast = useAppStore((s) => s.showToast);
  const wizSavedNonce = useSkinsStore((s) => s.charWizSavedNonce);
  const wizSavedResult = useSkinsStore((s) => s.charWizSavedResult);

  const schemeId = f<string>(scheme, 'id') || '';
  const inner = f<CharacterSchemeData>(scheme, 'scheme');
  const rules = f<CharacterRule[]>(inner, 'rules') || [];

  const [step, setStep] = useState(1);
  const [heroId, setHeroId] = useState<number | null>(null);
  const [mode, setMode] = useState<'official' | 'package' | 'create' | null>(null);
  const [official, setOfficial] = useState(0);
  const [pkg, setPkg] = useState('');
  const [target, setTarget] = useState(0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const existing = ruleId ? rules.find((r) => f<string>(r, 'id') === ruleId) : undefined;
    if (existing) {
      setStep(2);
      setHeroId(f<number>(existing, 'heroId') ?? null);
      setMode(f<string>(existing, 'customPackageId') ? 'package' : 'official');
      setOfficial(f<number>(existing, 'officialSourceSkinItemId') || 0);
      setPkg(f<string>(existing, 'customPackageId') || '');
      setTarget(f<number>(existing, 'targetSkinItemId') || 0);
    } else {
      setStep(1);
      setHeroId(null);
      setMode(null);
      setOfficial(0);
      setPkg('');
      setTarget(0);
    }
    setError('');
    setSaving(false);
  }, [open, ruleId]);

  useEffect(() => {
    if (!saving || !wizSavedNonce) return;
    if (wizSavedResult?.success) {
      setSaving(false);
      onClose();
      pushToast('已保存，完全退出并重启游戏后生效');
    } else {
      setSaving(false);
      setError(wizSavedResult?.error || '保存失败');
    }
  }, [wizSavedNonce]);

  const buildCopyScheme = () => ({
    Id: f<string>(inner, 'id') || schemeId,
    Name: f<string>(inner, 'name') || '',
    Author: f<string>(inner, 'author') || '',
    Description: f<string>(inner, 'description') || '',
    Rules: rules.map((r) => ({
      Id: f<string>(r, 'id'),
      HeroId: f<number>(r, 'heroId'),
      TargetSkinItemId: f<number>(r, 'targetSkinItemId'),
      OfficialSourceSkinItemId: f<number>(r, 'officialSourceSkinItemId'),
      CustomPackageId: f<string>(r, 'customPackageId') || '',
    })),
  });

  const handleFinish = () => {
    if (!heroId) return;
    const copy = buildCopyScheme();
    if (
      copy.Rules.some(
        (r) => r.Id !== ruleId && r.HeroId === heroId && r.TargetSkinItemId === target,
      )
    ) {
      setError('这个人物的同一款原皮肤已经配置过了，请编辑原来那一条。');
      return;
    }

    const rule = {
      Id: ruleId || 'rule-' + crypto.randomUUID(),
      HeroId: heroId,
      TargetSkinItemId: target,
      OfficialSourceSkinItemId: mode === 'official' ? official : official || 0,
      CustomPackageId: mode === 'official' ? '' : pkg,
    };

    if (mode === 'create') {
      onStartCreatePkg(heroId, target, official || 0, rule);
      return;
    }

    copy.Rules = copy.Rules.filter((r) => r.Id !== rule.Id).concat(rule);
    setSaving(true);
    post({ type: 'characterSchemesSave', id: schemeId, scheme: copy });
  };

  const tg = heroId ? targets.filter((t) => f<number>(t, 'heroId') === heroId) : [];
  const pk = heroId
    ? packages.filter(
        (p) => !f<string>(p, 'error') && f<number>(f<CharacterManifest>(p, 'manifest'), 'heroId') === heroId,
      )
    : [];
  const canNext =
    step === 1
      ? Boolean(heroId)
      : step === 2
        ? mode === 'official'
          ? official > 0
          : mode === 'package'
            ? Boolean(pkg)
            : mode === 'create'
        : true;
  const finishLabel = mode === 'create' ? '下一步：创建皮肤包' : ruleId ? '保存' : '添加到方案';

  return (
    <Dialog open={open} onClose={onClose} size="wide" label={ruleId ? '编辑人物皮肤' : '添加人物皮肤'}>
      <div className="v2-modal-head">
        <b>{ruleId ? '编辑人物皮肤' : '添加人物皮肤'}</b>
        <button type="button" className="v2-icon-btn" onClick={onClose} aria-label="关闭">
          <CloseIcon />
        </button>
      </div>
      <div className="v2-wz-bar">
        {['选人物', '选外观', '替换范围'].map((lbl, idx) => (
          <>
            {idx > 0 ? <span className="v2-wz-line" /> : null}
            <span
              key={lbl}
              className={`v2-wz-step ${step === idx + 1 ? 'on' : step > idx + 1 ? 'done' : ''}`}
            >
              {step > idx + 1 ? <CheckIcon /> : idx + 1} {lbl}
            </span>
          </>
        ))}
      </div>

      <div className="v2-wz-body">
        {step === 1 ? (
          <>
            <p className="v2-muted" style={{ margin: '0 0 12px' }}>
              给哪个人物换皮肤？
            </p>
            <div className="v2-choices">
              {heroes.map((h) => {
                const n = rules.filter((r) => f<number>(r, 'heroId') === h.id).length;
                return (
                  <button
                    key={h.id}
                    type="button"
                    className={`v2-choice ${heroId === h.id ? 'on' : ''}`}
                    onClick={() => {
                      setHeroId(h.id);
                      setMode(null);
                      setOfficial(0);
                      setPkg('');
                      setTarget(0);
                      setError('');
                    }}
                  >
                    <b>{h.name}</b>
                    <small>{n ? `方案里已有 ${n} 条` : '还没配置'}</small>
                  </button>
                );
              })}
            </div>
          </>
        ) : step === 2 ? (
          <>
            <p className="v2-muted" style={{ margin: '0 0 12px' }}>
              「{heroName(heroId ?? undefined)}」用什么外观？
            </p>
            <button
              type="button"
              className={`v2-choice row ${mode === 'official' ? 'on' : ''}`}
              onClick={() => {
                if (mode !== 'official') {
                  setMode('official');
                  setOfficial(0);
                  setPkg('');
                }
              }}
            >
              <b>官方皮肤</b>
              <small>直接换成游戏里已有的另一款皮肤</small>
            </button>
            {mode === 'official' ? (
              <div className="v2-subpick">
                {tg.length ? (
                  tg.map((t) => {
                    const id = f<number>(t, 'itemId') || 0;
                    return (
                      <button
                        key={id}
                        type="button"
                        className={`v2-chip ${official === id ? 'on' : ''}`}
                        onClick={() => setOfficial(id)}
                      >
                        {f<string>(t, 'name')}
                      </button>
                    );
                  })
                ) : (
                  <span className="v2-muted">没有可选的官方皮肤</span>
                )}
              </div>
            ) : null}

            <button
              type="button"
              className={`v2-choice row ${mode === 'package' ? 'on' : ''}`}
              onClick={() => {
                if (mode !== 'package') {
                  setMode('package');
                  setOfficial(0);
                  setPkg('');
                }
              }}
            >
              <b>已有的皮肤包</b>
              <small>
                {pk.length
                  ? `这个人物有 ${pk.length} 个自定义皮肤包`
                  : '这个人物还没有皮肤包，可以从 ZIP 导入'}
              </small>
            </button>
            {mode === 'package' ? (
              <div className="v2-subpick">
                {pk.map((p) => {
                  const id = f<string>(p, 'id') || '';
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`v2-chip ${pkg === id ? 'on' : ''}`}
                      onClick={() => setPkg(id)}
                    >
                      {pkgName(p)}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="v2-chip ghost"
                  onClick={() => {
                    onClose();
                    post({
                      type: 'characterSchemesImportPackage',
                      id: schemeId,
                      gameDirectory,
                      binding: {
                        Id: 'rule-' + crypto.randomUUID(),
                        HeroId: heroId,
                        TargetSkinItemId: 0,
                        OfficialSourceSkinItemId: 0,
                        CustomPackageId: '',
                      },
                    });
                  }}
                >
                  <UploadIcon />
                  从 ZIP 导入…
                </button>
              </div>
            ) : null}

            {!ruleId ? (
              <button
                type="button"
                className={`v2-choice row ${mode === 'create' ? 'on' : ''}`}
                onClick={() => {
                  if (mode !== 'create') {
                    setMode('create');
                    setOfficial(0);
                    setPkg('');
                  }
                }}
              >
                <b>自己做一个</b>
                <small>新建皮肤包：下一步之后会打开创建表单，可以从游戏复制原皮肤当模板</small>
              </button>
            ) : null}
          </>
        ) : (
          <>
            <p className="v2-muted" style={{ margin: '0 0 12px' }}>
              替换「{heroName(heroId ?? undefined)}」的哪些原皮肤？
            </p>
            <div className="v2-radios">
              <label>
                <input
                  type="radio"
                  name="v2wzt"
                  checked={target === 0}
                  onChange={() => setTarget(0)}
                />
                全部原皮肤 <span className="v2-muted">（推荐）</span>
              </label>
              {tg.map((t) => {
                const id = f<number>(t, 'itemId') || 0;
                return (
                  <label key={id}>
                    <input
                      type="radio"
                      name="v2wzt"
                      checked={target === id}
                      onChange={() => setTarget(id)}
                    />
                    只替换「{f<string>(t, 'name')}」
                  </label>
                );
              })}
            </div>

            {mode !== 'official' ? (
              <details className="v2-mini" open={official > 0}>
                <summary>混合搭配（可选）</summary>
                <p className="v2-muted" style={{ margin: '6px 0' }}>
                  自定义素材优先，没改的部分沿用：
                </p>
                <select
                  className="v2-select"
                  value={official}
                  onChange={(e) => setOfficial(Number(e.target.value))}
                >
                  <option value={0}>原皮肤</option>
                  {tg.map((t) => {
                    const id = f<number>(t, 'itemId') || 0;
                    return (
                      <option key={id} value={id}>
                        官方「{f<string>(t, 'name')}」
                      </option>
                    );
                  })}
                </select>
              </details>
            ) : null}

            <div className="v2-wz-summary">
              {heroName(heroId ?? undefined)} →{' '}
              {mode === 'official'
                ? `官方「${skinName(heroId!, official)}」`
                : mode === 'create'
                  ? '新的自定义皮肤包'
                  : pkgName(packages.find((p) => f<string>(p, 'id') === pkg))}
            </div>
          </>
        )}

        {error ? (
          <p className="v2-err" style={{ marginTop: 12 }}>
            {error}
          </p>
        ) : null}
      </div>

      <div className="v2-modal-foot">
        {step > 1 && !(ruleId && step === 2) ? (
          <button
            type="button"
            className="v2-btn ghost"
            onClick={() => {
              setStep((s) => s - 1);
              setError('');
            }}
          >
            上一步
          </button>
        ) : null}
        {ruleId ? (
          <button
            type="button"
            className="v2-btn danger"
            onClick={() => {
              const targetRule = rules.find((r) => f<string>(r, 'id') === ruleId);
              openConfirmDelete({
                title: `把「${heroName(heroId ?? undefined)}」从方案移除？`,
                okLabel: '移除',
                lines: [
                  '只删掉方案里的这一条配置',
                  f<string>(targetRule, 'customPackageId')
                    ? '用到的人物皮肤包不会被删除，以后还能再加回来'
                    : '',
                  f<boolean>(scheme, 'active') ? '这个方案正在启用，完全退出并重启游戏后生效' : '',
                ].filter(Boolean),
                onConfirm: () => {
                  post({ type: 'characterSchemesRemoveRule', id: schemeId, ruleId });
                  onClose();
                },
              });
            }}
          >
            从方案移除
          </button>
        ) : null}
        <span className="v2-top-spacer" />
        {step < 3 ? (
          <button
            type="button"
            className="v2-btn primary"
            disabled={!canNext}
            onClick={() => {
              setStep((s) => s + 1);
              setError('');
            }}
          >
            下一步
          </button>
        ) : (
          <button
            type="button"
            className="v2-btn primary"
            disabled={saving}
            onClick={handleFinish}
          >
            {saving ? '保存中…' : finishLabel}
          </button>
        )}
      </div>
    </Dialog>
  );
}

/* ---------- Create Package Modal ---------- */
function CreatePackageModal({
  modal,
  heroes,
  targets,
  templateCache,
  schemes,
  onClose,
}: {
  modal: ReturnType<typeof useSkinsStore.getState>['charCreateModal'];
  heroes: Array<{ id: number; name: string }>;
  targets: Array<Record<string, unknown>>;
  templateCache: string;
  schemes: CharacterSchemeProfile[];
  onClose: () => void;
}) {
  const registerAwaitingPackage = useSkinsStore((s) => s.registerAwaitingPackage);
  const templateStatus = useSkinsStore((s) => s.charTemplateStatus);

  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [heroId, setHeroId] = useState(0);
  const [skinItemId, setSkinItemId] = useState(0);
  const [fromGame, setFromGame] = useState(true);
  const [sourceId, setSourceId] = useState(0);
  const [cache, setCache] = useState('');

  useEffect(() => {
    if (!modal) return;
    const h = modal.heroId || heroes[0]?.id || 0;
    const scheme = modal.creatingContext
      ? schemes.find((s) => f<string>(s, 'id') === modal.creatingContext?.schemeId)
      : undefined;
    const hName = heroes.find((x) => x.id === h)?.name || `角色 ${h}`;
    const schemeTitle = f<string>(f<CharacterSchemeData>(scheme, 'scheme'), 'name') || '';

    setHeroId(h);
    setSkinItemId(modal.skinItemId || 0);
    setId(
      modal.creatingContext
        ? `${modal.creatingContext.schemeId.slice(0, 35)}-hero-${h}-${Date.now().toString(36)}`
        : `skin-${crypto.randomUUID()}`,
    );
    setName(schemeTitle ? `${hName} · ${schemeTitle}` : `${hName}的皮肤`);
    setFromGame(modal.creatingContext ? modal.officialSourceId === 0 : true);
    setCache(templateCache);

    const hTargets = targets.filter((t) => f<number>(t, 'heroId') === h);
    const preferred =
      modal.officialSourceId ||
      modal.skinItemId ||
      f<number>(
        hTargets.find((t) => f<number>(t, 'itemId') === 100000000 + h * 1000 + 1) || hTargets[0],
        'itemId',
      ) ||
      0;
    setSourceId(preferred);
  }, [modal, heroes, targets, schemes, templateCache]);

  const heroTargets = targets.filter((t) => f<number>(t, 'heroId') === heroId);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modal) return;
    if (modal.creatingContext) {
      registerAwaitingPackage(id, modal.creatingContext);
    }
    useSkinsStore.setState({ charPendingPkgId: id });
    post({
      type: 'characterSkinsCreate',
      id,
      name,
      heroId,
      skinItemId,
      fromGame,
      sourceSkinItemId: fromGame ? sourceId : 0,
      cache,
      ...(modal.creatingContext || {}),
    });
    onClose();
  };

  return (
    <Dialog open={Boolean(modal?.open)} onClose={onClose} label="新建自定义皮肤包">
      <form onSubmit={handleSubmit}>
        <div className="v2-modal-head">
          <b>新建自定义皮肤包</b>
          <button type="button" className="v2-icon-btn" onClick={onClose} aria-label="关闭">
            <CloseIcon />
          </button>
        </div>
        <div style={{ padding: '16px 18px' }}>
          <div className="v2-field">
            <label htmlFor="charCreateName">显示名称</label>
            <input
              id="charCreateName"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="v2-field">
            <label htmlFor="charCreateHero">目标角色</label>
            <select
              id="charCreateHero"
              className="v2-select"
              disabled={Boolean(modal?.creatingContext)}
              value={heroId}
              onChange={(e) => {
                const nh = Number(e.target.value);
                setHeroId(nh);
                const nt = targets.filter((t) => f<number>(t, 'heroId') === nh);
                const defSrc =
                  f<number>(
                    nt.find((t) => f<number>(t, 'itemId') === 100000000 + nh * 1000 + 1) || nt[0],
                    'itemId',
                  ) || 0;
                setSourceId(defSrc);
              }}
            >
              {heroes.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name} ({h.id})
                </option>
              ))}
            </select>
          </div>
          {!fromGame && !modal?.creatingContext ? (
            <div className="v2-field">
              <label htmlFor="charCreateSkin">适用原皮肤</label>
              <select
                id="charCreateSkin"
                className="v2-select"
                value={skinItemId}
                onChange={(e) => setSkinItemId(Number(e.target.value))}
              >
                <option value={0}>该角色全部原皮肤</option>
                {heroTargets.map((t) => {
                  const tid = f<number>(t, 'itemId') || 0;
                  return (
                    <option key={tid} value={tid}>
                      {f<string>(t, 'name')}
                    </option>
                  );
                })}
              </select>
            </div>
          ) : null}

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <input
              type="checkbox"
              checked={fromGame}
              onChange={(e) => setFromGame(e.target.checked)}
            />
            从游戏导出官方皮肤素材
          </label>

          {fromGame ? (
            <>
              <div className="v2-field">
                <label htmlFor="charCreateSource">导出哪套官方皮肤</label>
                <select
                  id="charCreateSource"
                  className="v2-select"
                  value={sourceId}
                  onChange={(e) => setSourceId(Number(e.target.value))}
                >
                  {heroTargets.map((t) => {
                    const tid = f<number>(t, 'itemId') || 0;
                    return (
                      <option key={tid} value={tid}>
                        {f<string>(t, 'name')}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="v2-field">
                <label htmlFor="charCreateCache">热更新资源缓存</label>
                <input
                  id="charCreateCache"
                  placeholder="com.unity.addressables 目录"
                  value={cache}
                  onChange={(e) => setCache(e.target.value)}
                />
                <small>导出所选皮肤的图片与二维动画作为编辑起点。</small>
              </div>
            </>
          ) : null}

          {templateStatus ? (
            <p className="v2-muted" role="status" aria-live="polite" style={{ fontSize: 12 }}>
              {templateStatus}
            </p>
          ) : null}
        </div>
        <div className="v2-modal-foot">
          <span className="v2-top-spacer" />
          <button type="button" className="v2-btn ghost" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="v2-btn primary" disabled={fromGame && !sourceId}>
            {fromGame ? '导出所选皮肤并创建' : '创建'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/* ---------- 4-Tab Package Material Workbench ---------- */
function PackageWorkbench({
  pkg,
  data,
  backScheme,
  pkgTab,
  slot,
  imgFilter,
  sfwOpen,
  backdrop,
  pixelAnim,
  action,
  frame,
  heroName,
  pkgName,
  onBackRoot,
  onBackScheme,
  onTabChange,
  onSlotSelect,
  onImgFilter,
  onSfwToggle,
  onBackdropChange,
  onPixelToggle,
  onActionChange,
  onFrameChange,
  onSaveManifest,
  onOpenMenu,
}: {
  pkg: CharacterPkgProfile;
  data: ReturnType<typeof useSkinsStore.getState>['charData'] & object;
  backScheme: CharacterSchemeProfile | null;
  pkgTab: 'images' | 'anim' | 'text' | 'layout';
  slot: string | null;
  imgFilter: 'all' | 'custom' | 'default';
  sfwOpen: boolean;
  backdrop: 'check' | 'dark' | 'light';
  pixelAnim: boolean;
  action: string;
  frame: number;
  heroName: (id?: number) => string;
  pkgName: string;
  schemesUsing: CharacterSchemeProfile[];
  onBackRoot: () => void;
  onBackScheme: () => void;
  onTabChange: (t: 'images' | 'anim' | 'text' | 'layout') => void;
  onSlotSelect: (s: string | null) => void;
  onImgFilter: (f: 'all' | 'custom' | 'default') => void;
  onSfwToggle: (open: boolean) => void;
  onBackdropChange: (b: 'check' | 'dark' | 'light') => void;
  onPixelToggle: (px: boolean) => void;
  onActionChange: (act: string) => void;
  onFrameChange: (idx: number) => void;
  onSaveManifest: (m: unknown, msg?: string) => void;
  onOpenMenu: (e: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  const pushToast = useAppStore((s) => s.showToast);
  const openContextMenu = useAppStore((s) => s.openContextMenu);
  const openConfirmDelete = useAppStore((s) => s.openConfirmDelete);

  const pkgId = f<string>(pkg, 'id') || '';
  const manifest = f<CharacterManifest>(pkg, 'manifest') || {};
  const pkgErr = f<string>(pkg, 'error');
  const images = f<Record<string, string>>(manifest, 'images') || {};
  const animations = f<Record<string, Record<string, unknown>>>(manifest, 'animations') || {};
  const texts = f<Record<string, string>>(manifest, 'texts') || {};
  const layout = f<Record<string, unknown>>(manifest, 'layout') || {};

  const [rememberedAssetsByPkg, setRememberedAssetsByPkg] = useState<Record<string, string[]>>({});
  useEffect(() => {
    const incoming = Object.keys(images).filter((s) => s.startsWith('asset:'));
    if (!pkgId || incoming.length === 0) return;
    setRememberedAssetsByPkg((prev) => {
      const cur = prev[pkgId] || [];
      const missing = incoming.filter((s) => !cur.includes(s));
      if (missing.length === 0) return prev;
      return { ...prev, [pkgId]: [...cur, ...missing] };
    });
  }, [pkgId, images]);

  const allImgSlots = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    const push = (s: string) => {
      if (!seen.has(s)) {
        seen.add(s);
        out.push(s);
      }
    };
    for (const s of data.imageSlots || []) push(s);
    for (const s of Object.keys(data.slotSizes?.[pkgId] || {})) {
      if (s.startsWith('asset:')) push(s);
    }
    for (const s of Object.keys(images)) {
      if (s.startsWith('asset:')) push(s);
    }
    for (const s of rememberedAssetsByPkg[pkgId] || []) {
      if (s.startsWith('asset:')) push(s);
    }
    return out;
  }, [data.imageSlots, data.slotSizes, pkgId, images, rememberedAssetsByPkg]);
  const customImgCount = allImgSlots.filter((s) => images[s]).length;
  const animCount = Object.values(animations).filter(
    (a) => (f<string[]>(a, 'frames') || []).length > 0,
  ).length;
  const textCount = Object.values(texts).filter(Boolean).length;

  const backSchemeName = backScheme
    ? f<string>(f<CharacterSchemeData>(backScheme, 'scheme'), 'name') || ''
    : '';

  return (
    <>
      <div className="v2-head">
        <SkinsCrumb
          name={pkgName}
          onBack={onBackRoot}
          middle={backScheme ? { label: backSchemeName, onClick: onBackScheme } : null}
        />
        <span className="v2-top-spacer" />
        <div className="v2c-head-actions">
          <button
            type="button"
            className="v2-btn line"
            disabled={Boolean(pkgErr)}
            onClick={() => post({ type: 'characterSkinsExport', id: pkgId })}
          >
            <DownloadIcon />
            导出 ZIP
          </button>
          <button
            type="button"
            className="v2-btn line"
            onClick={() => post({ type: 'characterSkinsOpen', id: pkgId })}
          >
            <FolderIcon />
            打开目录
          </button>
          <button
            type="button"
            className="v2-icon-btn"
            title="更多"
            aria-label="皮肤包更多操作"
            onClick={onOpenMenu}
          >
            <MoreHorizontalIcon />
          </button>
        </div>
      </div>

      <div className="v2c-pkg-meta">
        <span>
          {heroName(f<number>(manifest, 'heroId'))}
          {f<string>(manifest, 'author') ? ` · 作者 ${f<string>(manifest, 'author')}` : ''} · 改完后完全退出并重启游戏生效
        </span>
        <span className="v2c-stat-pill">
          图片 <b>{customImgCount}</b> / {allImgSlots.length}
        </span>
        <span className="v2c-stat-pill">
          动画 <b>{animCount}</b>
        </span>
        <span className="v2c-stat-pill">
          文案 <b>{textCount}</b>
        </span>
      </div>

      <div className="v2-tabs" style={{ marginBottom: 14 }}>
        {(
          [
            ['images', '图片'],
            ['anim', '动画'],
            ['text', '文案'],
            ['layout', '布局'],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            className={pkgTab === k ? 'on' : ''}
            onClick={() => onTabChange(k)}
          >
            {lbl}
          </button>
        ))}
      </div>

      {pkgErr ? (
        <div className="v2-notice">
          <InfoIcon />
          <span style={{ flex: 1 }}>{pkgErr}</span>
          <button
            type="button"
            className="v2-btn line"
            onClick={() => post({ type: 'characterSkinsOpen', id: pkgId })}
          >
            打开目录修复
          </button>
        </div>
      ) : pkgTab === 'images' ? (
        <ImagesWorkbench
          pkgId={pkgId}
          manifest={manifest}
          images={images}
          allImgSlots={allImgSlots}
          slotSizes={data.slotSizes?.[pkgId] || {}}
          activeSlot={slot}
          filter={imgFilter}
          sfwOpen={sfwOpen}
          backdrop={backdrop}
          onFilter={onImgFilter}
          onSelectSlot={onSlotSelect}
          onSfwToggle={onSfwToggle}
          onBackdropChange={onBackdropChange}
          onSaveManifest={onSaveManifest}
        />
      ) : pkgTab === 'anim' ? (
        <AnimWorkbench
          pkgId={pkgId}
          manifest={manifest}
          animations={animations}
          action={action}
          frame={frame}
          backdrop={backdrop}
          pixelAnim={pixelAnim}
          onActionChange={onActionChange}
          onFrameChange={onFrameChange}
          onBackdropChange={onBackdropChange}
          onPixelToggle={onPixelToggle}
          onSaveManifest={onSaveManifest}
          openContextMenu={openContextMenu}
          openConfirmDelete={openConfirmDelete}
          pushToast={pushToast}
        />
      ) : pkgTab === 'text' ? (
        <TextWorkbench
          manifest={manifest}
          texts={texts}
          textSlots={
            data.textSlots || ['Name', 'Nick', 'Biography', 'Lines', 'SkinLong', 'SkinShort']
          }
          onSaveManifest={onSaveManifest}
        />
      ) : (
        <LayoutWorkbench
          pkgId={pkgId}
          manifest={manifest}
          layout={layout}
          animations={animations}
          images={images}
          backdrop={backdrop}
          onBackdropChange={onBackdropChange}
          onSaveManifest={onSaveManifest}
          pushToast={pushToast}
        />
      )}
    </>
  );
}

/* ---------- Images Workbench ---------- */
function ImagesWorkbench({
  pkgId,
  manifest,
  images,
  allImgSlots,
  slotSizes,
  activeSlot,
  filter,
  sfwOpen,
  backdrop,
  onFilter,
  onSelectSlot,
  onSfwToggle,
  onBackdropChange,
  onSaveManifest,
}: {
  pkgId: string;
  manifest: CharacterManifest;
  images: Record<string, string>;
  allImgSlots: string[];
  slotSizes: Record<string, { width: number; height: number; verified?: boolean }>;
  activeSlot: string | null;
  filter: 'all' | 'custom' | 'default';
  sfwOpen: boolean;
  backdrop: 'check' | 'dark' | 'light';
  onFilter: (f: 'all' | 'custom' | 'default') => void;
  onSelectSlot: (s: string | null) => void;
  onSfwToggle: (o: boolean) => void;
  onBackdropChange: (b: 'check' | 'dark' | 'light') => void;
  onSaveManifest: (m: unknown, msg?: string) => void;
}) {
  const [actualDim, setActualDim] = useState('—');

  const filterFn = (s: string) =>
    filter === 'all' ? true : filter === 'custom' ? Boolean(images[s]) : !images[s];
  const mainAll = allImgSlots.filter((s) => !/sfw/i.test(s));
  const sfwAll = allImgSlots.filter((s) => /sfw/i.test(s));
  const main = mainAll.filter(filterFn);
  const sfw = sfwAll.filter(filterFn);
  const visibleAll = main.concat(sfw);
  const currentSlot =
    activeSlot && visibleAll.includes(activeSlot) ? activeSlot : visibleAll[0] || allImgSlots[0] || null;

  const customCount = allImgSlots.filter((s) => images[s]).length;
  const defaultCount = allImgSlots.length - customCount;
  const relPath = currentSlot ? images[currentSlot] || '' : '';

  useEffect(() => {
    setActualDim(relPath ? '读取中…' : '—');
  }, [currentSlot, relPath]);

  const renderSlotBtn = (s: string) => {
    const sz = slotSizes[s];
    const lbl = slotLabel(s);
    const set = Boolean(images[s]);
    const selected = currentSlot === s;
    const isPixel = s === 'CharacterMap';
    return (
      <button
        key={s}
        type="button"
        className={`v2c-slot ${set ? 'set' : ''} ${selected ? 'is-selected' : ''}`}
        aria-pressed={selected}
        onClick={() => onSelectSlot(s)}
        onDoubleClick={() => {
          onSelectSlot(s);
          post({ type: 'characterSkinsImage', id: pkgId, slot: s });
        }}
      >
        <div className="v2c-slot-media">
          {set ? (
            <>
              <img
                className={isPixel ? 'is-pixel' : ''}
                src={characterImageUrl(pkgId, images[s] ?? '')}
                alt=""
                loading="lazy"
              />
              <span className="v2c-slot-badge">已改</span>
            </>
          ) : (
            <PlusIcon />
          )}
        </div>
        <span className="v2c-slot-name" title={`${lbl} · ${s}`}>
          {lbl}
        </span>
        <span className="v2c-slot-foot">
          <span className="v2c-slot-status">{set ? '已自定义' : '使用原版'}</span>
          {sz ? (
            <span className="v2c-slot-dim">
              {sz.width}×{sz.height}
            </span>
          ) : null}
        </span>
      </button>
    );
  };

  return (
    <div className="v2c-images-wb">
      <div className="v2-toolbar" style={{ marginBottom: 12 }}>
        <div className="v2-seg">
          <button
            type="button"
            className={filter === 'all' ? 'on' : ''}
            onClick={() => onFilter('all')}
          >
            全部 <span className="v2-muted">{allImgSlots.length}</span>
          </button>
          <button
            type="button"
            className={filter === 'custom' ? 'on' : ''}
            onClick={() => onFilter('custom')}
          >
            已自定义 <span className="v2-muted">{customCount}</span>
          </button>
          <button
            type="button"
            className={filter === 'default' ? 'on' : ''}
            onClick={() => onFilter('default')}
          >
            未修改 <span className="v2-muted">{defaultCount}</span>
          </button>
        </div>
        <span className="v2-top-spacer" />
        <span className="v2-muted" style={{ fontSize: 12.5 }}>
          单击选中预览，双击直接选图替换
        </span>
      </div>

      <div className="v2c-images-split">
        <div className="v2c-images-main">
          <div className="v2c-slots">
            {main.length ? (
              main.map(renderSlotBtn)
            ) : (
              <div className="v2-card v2-empty" style={{ gridColumn: '1 / -1' }}>
                当前筛选下没有常规图片槽位
              </div>
            )}
          </div>
          {sfwAll.length ? (
            <details
              className="v2-card"
              open={sfwOpen}
              onToggle={(e) => onSfwToggle(e.currentTarget.open)}
            >
              <summary>
                <div className="t">
                  <b>SFW 替代图</b>
                  <small>
                    {sfwAll.filter((s) => images[s]).length} / {sfwAll.length} 已自定义 · 游戏开启 SFW 时使用
                  </small>
                </div>
                <ChevronDownIcon />
              </summary>
              <div className="v2c-slots" style={{ padding: '0 16px 16px' }}>
                {sfw.length ? (
                  sfw.map(renderSlotBtn)
                ) : (
                  <div className="v2-empty" style={{ gridColumn: '1 / -1' }}>
                    当前筛选下没有 SFW 槽位
                  </div>
                )}
              </div>
            </details>
          ) : null}
        </div>

        <aside className="v2-card v2c-inspector" aria-label="图片槽位详情">
          {!currentSlot ? (
            <div className="v2-empty">点选左侧任意图片槽位查看高清预览与参数</div>
          ) : (
            <>
              <div className="v2c-inspector-head">
                <div>
                  <h3>{slotLabel(currentSlot)}</h3>
                  <div className="v2c-inspector-key">{currentSlot}</div>
                </div>
                {relPath ? (
                  <span className="v2-badge">已自定义</span>
                ) : (
                  <span className="v2-badge off">使用原版</span>
                )}
              </div>
              <div className={`v2c-inspector-stage v2c-stage-bg bg-${backdrop}`}>
                {relPath ? (
                  <img
                    className={currentSlot === 'CharacterMap' ? 'is-pixel' : ''}
                    src={characterImageUrl(pkgId, relPath)}
                    alt={slotLabel(currentSlot)}
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      if (img.naturalWidth > 0) {
                        setActualDim(`${img.naturalWidth} × ${img.naturalHeight} px`);
                      }
                    }}
                    onError={() => setActualDim('加载失败')}
                  />
                ) : (
                  <span>未替换，游戏内沿用原版「{slotLabel(currentSlot)}」</span>
                )}
              </div>
              <div className="v2c-stage-controls">
                <span className="v2-muted" style={{ fontSize: 12 }}>
                  预览底色
                </span>
                <BackdropSeg backdrop={backdrop} onChange={onBackdropChange} />
              </div>
              <dl className="v2c-meta-dl">
                <dt>推荐尺寸</dt>
                <dd className="mono">
                  {slotSizes[currentSlot]
                    ? `${slotSizes[currentSlot].width} × ${slotSizes[currentSlot].height} px（${slotSizes[currentSlot].verified ? '原版尺寸' : '预设'}）`
                    : '未知'}
                </dd>
                <dt>实图尺寸</dt>
                <dd className="mono">{actualDim}</dd>
                <dt>包内路径</dt>
                <dd className="mono">{relPath || '—'}</dd>
              </dl>
              <p className="v2c-inspector-desc">{slotDesc(currentSlot)}</p>
              <div className="v2c-inspector-actions">
                <button
                  type="button"
                  className="v2-btn primary"
                  onClick={() =>
                    post({ type: 'characterSkinsImage', id: pkgId, slot: currentSlot })
                  }
                >
                  <UploadIcon />
                  {relPath ? '更换图片（裁切）…' : '选择图片（裁切）…'}
                </button>
                <button
                  type="button"
                  className="v2-btn line"
                  disabled={!relPath}
                  onClick={() => {
                    const cloned = structuredClone(manifest);
                    const imgs = ensureSub(cloned, 'images');
                    delete imgs[currentSlot];
                    onSaveManifest(cloned, `「${slotLabel(currentSlot)}」已恢复原版`);
                  }}
                >
                  <RefreshIcon />
                  恢复原版
                </button>
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

/* ---------- Animation Workbench ---------- */
function AnimWorkbench({
  pkgId,
  manifest,
  animations,
  action,
  frame,
  backdrop,
  pixelAnim,
  onActionChange,
  onFrameChange,
  onBackdropChange,
  onPixelToggle,
  onSaveManifest,
  openContextMenu,
  openConfirmDelete,
  pushToast,
}: {
  pkgId: string;
  manifest: CharacterManifest;
  animations: Record<string, Record<string, unknown>>;
  action: string;
  frame: number;
  backdrop: 'check' | 'dark' | 'light';
  pixelAnim: boolean;
  onActionChange: (act: string) => void;
  onFrameChange: (idx: number) => void;
  onBackdropChange: (b: 'check' | 'dark' | 'light') => void;
  onPixelToggle: (px: boolean) => void;
  onSaveManifest: (m: unknown, msg?: string) => void;
  openContextMenu: ReturnType<typeof useAppStore.getState>['openContextMenu'];
  openConfirmDelete: ReturnType<typeof useAppStore.getState>['openConfirmDelete'];
  pushToast: (msg: string) => void;
}) {
  const [playing, setPlaying] = useState(false);
  const frameRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const list = useMemo(() => {
    const extra = Object.keys(animations)
      .filter((k) => !ACTIONS.some((a) => a[0] === k))
      .map((k) => [k, ''] as const);
    return [...ACTIONS, ...extra];
  }, [animations]);

  const currentAnim = animations[action];
  const frames = f<string[]>(currentAnim, 'frames') || [];
  const safeFrame = frames.length ? Math.min(frame, frames.length - 1) : 0;
  const durations = f<number[]>(currentAnim, 'durationsMs') || [];
  const fps = Number(f<number>(currentAnim, 'fps')) || 15;
  const loop = f<boolean>(currentAnim, 'loop') !== false;
  const curMs = frames.length ? durations[safeFrame] || 1000 / fps : 0;

  useEffect(() => {
    setPlaying(false);
  }, [pkgId, action]);

  useEffect(() => {
    if (!playing || !frames.length) return;
    const ms = durations[safeFrame] || 1000 / fps;
    const id = window.setTimeout(() => {
      if (safeFrame === frames.length - 1 && !loop) {
        setPlaying(false);
        return;
      }
      onFrameChange((safeFrame + 1) % frames.length);
    }, ms);
    return () => window.clearTimeout(id);
  }, [playing, safeFrame, frames.length, durations, fps, loop, onFrameChange]);

  return (
    <div className="v2c-anim-wb">
      <div className="v2c-anim-grid">
        <div className="v2-card v2c-anim-list" role="listbox" aria-label="角色动作列表">
          {list.map(([k, zh]) => {
            const fc = (f<string[]>(animations[k], 'frames') || []).length;
            return (
              <button
                key={k}
                type="button"
                className={action === k ? 'on' : ''}
                onClick={() => {
                  setPlaying(false);
                  onActionChange(k);
                }}
              >
                <span className={`v2-dot-s ${fc ? '' : 'off'}`} />
                <span className="act-label">
                  {k}
                  {zh ? (
                    <>
                      {' '}
                      <span className="v2-muted">{zh}</span>
                    </>
                  ) : null}
                </span>
                <span className="act-count">{fc ? `${fc} 帧` : '原版'}</span>
              </button>
            );
          })}
        </div>

        <div className="v2c-anim-main">
          <div className={`v2c-anim-stage v2c-stage-bg bg-${backdrop}`}>
            <span className="v2c-stage-chip">
              {frames.length
                ? `${action} · 第 ${safeFrame + 1} / ${frames.length} 帧 · ${Math.round(curMs)} ms`
                : `${action} · 使用原版动作`}
            </span>
            {frames.length ? (
              <img
                className={pixelAnim ? 'is-pixel' : ''}
                src={characterImageUrl(pkgId, frames[safeFrame] ?? '')}
                alt={`${action} 第 ${safeFrame + 1} 帧`}
              />
            ) : (
              <div className="v2-empty">「{action}」还没有自定义帧，游戏里沿用原版动作</div>
            )}
          </div>

          <div className="v2-card v2c-anim-bar">
            <button
              type="button"
              className="v2-btn line"
              disabled={!frames.length}
              onClick={() => {
                setPlaying(false);
                onFrameChange((safeFrame - 1 + frames.length) % frames.length);
              }}
            >
              上一帧
            </button>
            <button
              type="button"
              className="v2-btn line"
              disabled={!frames.length}
              onClick={() => setPlaying((p) => !p)}
            >
              <PlayIcon />
              <span>{playing ? '停止' : '播放'}</span>
            </button>
            <button
              type="button"
              className="v2-btn line"
              disabled={!frames.length}
              onClick={() => {
                setPlaying(false);
                onFrameChange((safeFrame + 1) % frames.length);
              }}
            >
              下一帧
            </button>
            <input
              type="range"
              className="v2c-seek"
              min={0}
              max={Math.max(0, frames.length - 1)}
              value={safeFrame}
              disabled={!frames.length}
              aria-label="跳转动画帧"
              onChange={(e) => {
                setPlaying(false);
                onFrameChange(Number(e.target.value));
              }}
            />
            <span className="v2-muted" style={{ fontSize: 12 }}>
              FPS
            </span>
            <input
              type="number"
              className="v2-num"
              min={1}
              max={120}
              disabled={!frames.length}
              value={fps}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (!currentAnim) return;
                if (!(v >= 1 && v <= 120)) {
                  pushToast('FPS 要在 1～120 之间');
                  return;
                }
                const cloned = structuredClone(manifest);
                const anims = ensureSub(cloned, 'animations');
                const entry = anims[action] as Record<string, unknown>;
                if (entry) {
                  entry[Object.hasOwn(entry, 'Fps') ? 'Fps' : 'fps'] = v;
                  onSaveManifest(cloned, `FPS ${v} 已保存`);
                }
              }}
            />
            <label
              className="v2-muted"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}
            >
              循环{' '}
              <label className="v2-switch">
                <input
                  type="checkbox"
                  checked={loop}
                  disabled={!frames.length}
                  onChange={(e) => {
                    if (!currentAnim) return;
                    const cloned = structuredClone(manifest);
                    const anims = ensureSub(cloned, 'animations');
                    const entry = anims[action] as Record<string, unknown>;
                    if (entry) {
                      entry[Object.hasOwn(entry, 'Loop') ? 'Loop' : 'loop'] = e.target.checked;
                      onSaveManifest(cloned, e.target.checked ? '已设为循环播放' : '已设为单次播放');
                    }
                  }}
                />
                <span />
              </label>
            </label>
            <BackdropSeg backdrop={backdrop} onChange={onBackdropChange} />
            <button
              type="button"
              className={`v2-btn ${pixelAnim ? 'primary' : 'line'}`}
              onClick={() => onPixelToggle(!pixelAnim)}
            >
              像素清晰
            </button>
            <button
              type="button"
              className={`v2-btn ${frames.length ? 'line' : 'primary'}`}
              onClick={() =>
                post({ type: 'characterSkinsFrames', id: pkgId, action, fps, loop })
              }
            >
              <UploadIcon />
              导入帧序列…
            </button>
            {frames.length ? (
              <>
                <button
                  type="button"
                  className="v2-btn line"
                  onClick={() => {
                    setPlaying(false);
                    post({ type: 'characterSkinsFrame', id: pkgId, action, index: safeFrame });
                  }}
                >
                  替换当前帧…
                </button>
                <button
                  type="button"
                  className="v2-icon-btn"
                  title="更多"
                  aria-label="动作更多操作"
                  onClick={(e) =>
                    openContextMenu(e.currentTarget, [
                      {
                        label: `替换第 ${safeFrame + 1} 帧…`,
                        icon: <UploadIcon />,
                        onSelect: () => {
                          setPlaying(false);
                          post({
                            type: 'characterSkinsFrame',
                            id: pkgId,
                            action,
                            index: safeFrame,
                          });
                        },
                      },
                      { type: 'separator' },
                      {
                        label: '恢复原版动作…',
                        icon: <RefreshIcon />,
                        onSelect: () =>
                          openConfirmDelete({
                            title: `恢复「${action}」原版动作？`,
                            okLabel: '恢复',
                            lines: ['会移除这个动作的自制帧和原精灵映射', '重启游戏后恢复原动作'],
                            onConfirm: () => {
                              setPlaying(false);
                              post({ type: 'characterSkinsClearAction', id: pkgId, action });
                            },
                          }),
                      },
                    ])
                  }
                >
                  <MoreHorizontalIcon />
                </button>
              </>
            ) : null}
          </div>

          {frames.length ? (
            <div className="v2-card v2c-frame-grid" role="group" aria-label="动画帧序列">
              {frames.map((fr, idx) => (
                <button
                  key={`${fr}-${idx}`}
                  ref={(el) => {
                    frameRefs.current[idx] = el;
                  }}
                  type="button"
                  className={`v2c-frame ${safeFrame === idx ? 'on' : ''}`}
                  aria-pressed={safeFrame === idx}
                  title={`点击跳转，双击替换第 ${idx + 1} 帧`}
                  onClick={() => {
                    setPlaying(false);
                    onFrameChange(idx);
                    frameRefs.current[idx]?.scrollIntoView?.({
                      block: 'nearest',
                      inline: 'nearest',
                    });
                  }}
                  onDoubleClick={() => {
                    setPlaying(false);
                    onFrameChange(idx);
                    post({ type: 'characterSkinsFrame', id: pkgId, action, index: idx });
                  }}
                >
                  <div className="v2c-frame-box">
                    <img
                      className={pixelAnim ? 'is-pixel' : ''}
                      src={characterImageUrl(pkgId, fr)}
                      alt=""
                      loading="lazy"
                    />
                  </div>
                  <span>第 {idx + 1} 帧</span>
                </button>
              ))}
            </div>
          ) : null}

          <p className="v2-muted" style={{ margin: 0, fontSize: 12.5 }}>
            PNG / JPG 帧按文件名排序。点击任意帧跳转预览，双击帧缩略图直接替换；FPS 与循环设置修改后自动保存。
          </p>
        </div>
      </div>
    </div>
  );
}

/* ---------- Text Workbench ---------- */
function TextWorkbench({
  manifest,
  texts,
  textSlots,
  onSaveManifest,
}: {
  manifest: CharacterManifest;
  texts: Record<string, string>;
  textSlots: string[];
  onSaveManifest: (m: unknown, msg?: string) => void;
}) {
  const [draft, setDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const s of textSlots) next[s] = texts[s] || '';
    setDraft(next);
  }, [texts, textSlots]);

  const shortKeys = ['Name', 'Nick', 'SkinShort'];
  const shortSlots = textSlots.filter((s) => shortKeys.includes(s));
  const longSlots = textSlots.filter((s) => !shortKeys.includes(s));

  const renderField = (s: string) => {
    const val = draft[s] ?? '';
    const rows = /Biography|Lines|SkinLong/.test(s) ? 4 : 2;
    return (
      <div className="v2-field" key={s}>
        <div className="v2c-field-head">
          <label>
            {slotLabel(s)} <span className="v2-muted">{s}</span>
          </label>
          <span className="v2c-char-count">{val.length} 字</span>
        </div>
        <textarea
          rows={rows}
          maxLength={32000}
          placeholder="留空使用原版"
          value={val}
          onChange={(e) => setDraft((d) => ({ ...d, [s]: e.target.value }))}
        />
        {/^(Name|Biography)$/.test(s) ? (
          <small style={{ marginTop: 4 }}>这是人物共用文案，可能也会影响这个人物的其他皮肤</small>
        ) : null}
      </div>
    );
  };

  return (
    <div className="v2c-text-wb">
      <div className="v2c-text-grid">
        <div className="v2-card v2c-text-card">
          <h3>基础信息</h3>
          {shortSlots.map(renderField)}
        </div>
        <div className="v2-card v2c-text-card">
          <h3>人物传记与台词</h3>
          {longSlots.map(renderField)}
        </div>
      </div>
      <div className="v2-toolbar">
        <button
          type="button"
          className="v2-btn primary"
          onClick={() => {
            const cloned = structuredClone(manifest);
            const tObj = ensureSub(cloned, 'texts');
            for (const s of textSlots) {
              if (draft[s]) tObj[s] = draft[s];
              else delete tObj[s];
            }
            onSaveManifest(cloned, '文案已保存');
          }}
        >
          <CheckIcon />
          保存文案
        </button>
        <span className="v2-muted" style={{ fontSize: 12.5 }}>
          留空的字段会在游戏里沿用原版文案
        </span>
      </div>
    </div>
  );
}

/* ---------- Layout Workbench ---------- */
function LayoutWorkbench({
  pkgId,
  manifest,
  layout,
  animations,
  images,
  backdrop,
  onBackdropChange,
  onSaveManifest,
  pushToast,
}: {
  pkgId: string;
  manifest: CharacterManifest;
  layout: Record<string, unknown>;
  animations: Record<string, Record<string, unknown>>;
  images: Record<string, string>;
  backdrop: 'check' | 'dark' | 'light';
  onBackdropChange: (b: 'check' | 'dark' | 'light') => void;
  onSaveManifest: (m: unknown, msg?: string) => void;
  pushToast: (msg: string) => void;
}) {
  const [pivotX, setPivotX] = useState(Number(f<number>(layout, 'pivotX') ?? 0.5));
  const [pivotY, setPivotY] = useState(Number(f<number>(layout, 'pivotY') ?? 0.1));
  const [ppu, setPpu] = useState(Number(f<number>(layout, 'pixelsPerUnit') ?? 100));
  const [scale, setScale] = useState(Number(f<number>(layout, 'scale') ?? 1));
  const [rawManifest, setRawManifest] = useState(() => JSON.stringify(manifest, null, 2));

  useEffect(() => {
    setPivotX(Number(f<number>(layout, 'pivotX') ?? 0.5));
    setPivotY(Number(f<number>(layout, 'pivotY') ?? 0.1));
    setPpu(Number(f<number>(layout, 'pixelsPerUnit') ?? 100));
    setScale(Number(f<number>(layout, 'scale') ?? 1));
  }, [layout]);

  useEffect(() => {
    setRawManifest(JSON.stringify(manifest, null, 2));
  }, [manifest]);

  let spritePath = (f<string[]>(animations.Idle, 'frames') || [])[0] || '';
  if (!spritePath) {
    for (const a of Object.values(animations)) {
      const fr = f<string[]>(a, 'frames');
      if (fr?.[0]) {
        spritePath = fr[0];
        break;
      }
    }
  }
  if (!spritePath) spritePath = images.Character || images.RolePhoto || '';

  const px = Math.min(1, Math.max(0, Number.isFinite(pivotX) ? pivotX : 0.5));
  const py = Math.min(1, Math.max(0, Number.isFinite(pivotY) ? pivotY : 0.1));
  const clampedPpu = Math.min(10000, Math.max(1, Number.isFinite(ppu) ? ppu : 100));
  const clampedScale = Math.min(20, Math.max(0.01, Number.isFinite(scale) ? scale : 1));
  const ratio = clampedScale * (100 / clampedPpu);
  const visualScale = Math.min(3.5, Math.max(0.12, ratio));
  const spriteStyle: React.CSSProperties = {
    transformOrigin: `${(px * 100).toFixed(2)}% ${((1 - py) * 100).toFixed(2)}%`,
    transform: `translate(${(-px * 100).toFixed(2)}%, ${(py * 100).toFixed(2)}%) scale(${visualScale.toFixed(3)})`,
  };

  const renderSlider = (
    label: string,
    hint: string,
    min: number,
    max: number,
    step: number,
    val: number,
    setVal: (n: number) => void,
  ) => (
    <div className="v2-field">
      <label>{label}</label>
      <small>{hint}</small>
      <div className="v2c-slider-row">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={val}
          aria-label={label}
          onChange={(e) => setVal(Number(e.target.value))}
        />
        <input
          type="number"
          min={min}
          max={max}
          step={step}
          value={val}
          onChange={(e) => setVal(Number(e.target.value))}
        />
      </div>
    </div>
  );

  return (
    <div className="v2c-layout-wb">
      <div className="v2c-layout-grid">
        <div className="v2-card v2c-layout-form">
          <p className="v2-muted" style={{ margin: 0 }}>
            控制人物在地图上的位置和大小，不影响碰撞与移动。拖动滑块可在右侧实时预览脚底锚点。
          </p>
          {renderSlider('脚底锚点 X', '0～1，0.5 是水平正中', 0, 1, 0.01, pivotX, setPivotX)}
          {renderSlider('脚底锚点 Y', '0～1，从画布底部往上算', 0, 1, 0.01, pivotY, setPivotY)}
          {renderSlider('每单位像素 PPU', '数值越大，人物在地图上显得越小', 1, 10000, 1, ppu, setPpu)}
          {renderSlider('人物缩放', '乘在 PPU 上，1 = 原大小', 0.01, 20, 0.01, scale, setScale)}
          <div className="v2-toolbar" style={{ margin: '2px 0 0' }}>
            <button
              type="button"
              className="v2-btn primary"
              onClick={() => {
                const checks: Array<[string, number, number, number]> = [
                  ['脚底锚点 X', pivotX, 0, 1],
                  ['脚底锚点 Y', pivotY, 0, 1],
                  ['每单位像素 PPU', ppu, 1, 10000],
                  ['人物缩放', scale, 0.01, 20],
                ];
                const bad = checks.find(([, v, min, max]) => !(v >= min && v <= max));
                if (bad) {
                  pushToast(`${bad[0]} 超出范围（${bad[2]}～${bad[3]}）`);
                  return;
                }
                const cloned = structuredClone(manifest);
                const L = ensureSub(cloned, 'layout');
                const writeKey = (pascal: string, val: number) => {
                  const camel = (pascal[0] ?? '').toLowerCase() + pascal.slice(1);
                  L[Object.hasOwn(L, pascal) ? pascal : camel] = val;
                };
                writeKey('PivotX', pivotX);
                writeKey('PivotY', pivotY);
                writeKey('PixelsPerUnit', ppu);
                writeKey('Scale', scale);
                onSaveManifest(cloned, '布局已保存');
              }}
            >
              <CheckIcon />
              保存布局
            </button>
            <button
              type="button"
              className="v2-btn line"
              onClick={() => {
                setPivotX(0.5);
                setPivotY(0.1);
                setPpu(100);
                setScale(1);
              }}
            >
              恢复默认值
            </button>
          </div>
        </div>

        <div className="v2-card v2c-layout-preview-card">
          <div className="v2c-stage-controls">
            <b style={{ fontSize: 14 }}>脚底锚点与缩放预览</b>
            <BackdropSeg backdrop={backdrop} onChange={onBackdropChange} />
          </div>
          <div className={`v2c-layout-stage v2c-stage-bg bg-${backdrop}`}>
            <div className="v2c-layout-axis-x" title="地图地面参考线" />
            <div className="v2c-layout-axis-y" title="人物中心线" />
            {spritePath ? (
              <img
                className="v2c-layout-sprite"
                src={characterImageUrl(pkgId, spritePath)}
                alt="布局预览"
                style={spriteStyle}
              />
            ) : (
              <div className="v2c-layout-placeholder" style={spriteStyle}>
                无精灵图占位
              </div>
            )}
            <div className="v2c-layout-anchor" title="脚底锚点" />
          </div>
          <div className="v2c-layout-readout">
            <span>
              锚点 ({px.toFixed(2)}, {py.toFixed(2)})
            </span>
            <span>
              等效倍率 {ratio.toFixed(2)}×{ratio !== visualScale ? '（预览比例已钳位）' : ''}
            </span>
          </div>
        </div>
      </div>

      <details className="v2-card">
        <summary>
          <div className="t">
            <b>完整清单（高级）</b>
            <small>直接编辑 JSON：原精灵名映射、自定义资源地址等</small>
          </div>
          <ChevronDownIcon />
        </summary>
        <div style={{ padding: '0 18px 16px' }}>
          <textarea
            className="v2-code"
            spellCheck={false}
            value={rawManifest}
            onChange={(e) => setRawManifest(e.target.value)}
          />
          <button
            type="button"
            className="v2-btn line"
            style={{ marginTop: 8 }}
            onClick={() => {
              try {
                const parsed = JSON.parse(rawManifest);
                onSaveManifest(parsed, '清单已保存');
              } catch (e) {
                pushToast(`清单 JSON 无效：${e instanceof Error ? e.message : String(e)}`);
              }
            }}
          >
            保存清单
          </button>
        </div>
      </details>
    </div>
  );
}
