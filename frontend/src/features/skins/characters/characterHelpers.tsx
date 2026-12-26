import type { CharacterManifest, CharacterPkgProfile } from '../skinsStore';

export const f = <T = unknown>(obj: unknown, key: string): T | undefined => {
  if (!obj || typeof obj !== 'object') return undefined;
  const o = obj as Record<string, unknown>;
  const pascal = (key[0] ?? '').toUpperCase() + key.slice(1);
  return (o[key] ?? o[pascal]) as T | undefined;
};

export const ensureSub = (obj: Record<string, unknown>, key: string): Record<string, unknown> => {
  const cur = f<Record<string, unknown>>(obj, key);
  if (cur && typeof cur === 'object') return cur;
  const pascal = Object.keys(obj).some((k) => /^[A-Z]/.test(k));
  const nextKey = pascal ? (key[0] ?? '').toUpperCase() + key.slice(1) : key;
  const created: Record<string, unknown> = {};
  obj[nextKey] = created;
  return created;
};

export const SLOT_LABELS: Record<string, string> = {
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

export const SLOT_DESCS: Record<string, string> = {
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

export const ACTIONS: ReadonlyArray<readonly [string, string]> = [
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

export function slotLabel(slot: string): string {
  if (SLOT_LABELS[slot]) return SLOT_LABELS[slot];
  const a = slot.startsWith('asset:') ? slot.slice(6) : slot;
  if (a.startsWith('UT_AccountBackground_')) return '账号背景';
  if (a.startsWith('UT_Item_AccountBackground_')) return '背景物品图标';
  if (a.startsWith('UT_Item_StandingPainting_')) return '立绘物品图标';
  if (a.startsWith('UT_Hero_LevelUp_')) return '升级立绘';
  if (a.startsWith('UT_Hero_Story_')) return '剧情立绘';
  return a;
}

export function slotDesc(slot: string): string {
  if (SLOT_DESCS[slot]) return SLOT_DESCS[slot];
  if (slot.startsWith('asset:')) {
    const a = slot.slice(6);
    if (a.startsWith('UT_Hero_LevelUp_')) return '用于角色升级 / 突破展示，支持直接裁切替换或恢复原版。';
    return '来自清单自定义资源映射（asset:），支持直接裁切替换或恢复原版。';
  }
  return '角色皮肤图片槽位，留空则沿用游戏原版素材。';
}

export function pkgThumbPath(p: CharacterPkgProfile): string {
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

export function BackdropSeg({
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
