import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { CopyIcon, ExternalLinkIcon, HeartIcon } from '@/ui/icons';
import styles from './CreditsPanel.module.css';

interface CreditLink {
  platform?: string;
  label: string;
  url?: string;
}

interface CreditPerson {
  name: string;
  avatar: string;
  badge?: string;
  note?: string;
  links?: CreditLink[];
}

interface CreditSection {
  id: string;
  title: string;
  subtitle?: string;
  repoUrl?: string;
  repoLabel?: string;
  actionUrl?: string;
  actionLabel?: string;
  actionCopyLabel?: string;
  members: CreditPerson[];
}

const AVATARS = {
  aperfish: 'images/credits/aperfish.webp',
  fengmiao: 'images/credits/fengmiao.webp',
  tenkinmori: 'images/credits/tenkinmori.webp',
  higashitaniyume: 'images/credits/higashitaniyume.webp',
  glyceryl6: 'images/credits/glyceryl6.webp',
  zhizhi: 'images/credits/zhizhi.webp',
  gujimy: 'images/credits/gujimy.webp',
  sean: 'images/credits/sean.webp',
  jhuli5254: 'images/credits/jhuli5254.webp',
  nullumeta: 'images/credits/nullumeta.webp',
  shinku: 'images/credits/shinku.webp',
  nineAq7xpm: 'images/credits/9aq7xpm.webp',
  creeperdisco: 'images/credits/creeperdisco.webp',
  sunyuheng365: 'images/credits/sunyuheng365.webp',
  mengmengzi: 'images/credits/mengmengzi.webp',
  minasannomama: 'images/credits/minasannomama.webp',
  kokomi: 'images/credits/kokomi.webp',
  fenglingxing: 'images/credits/fenglingxing.webp',
  ziye: 'images/credits/ziye.webp',
  qiannong: 'images/credits/qiannong.webp',
  rekaime: 'images/credits/rekaime.webp',
  jsmbjsm: 'images/credits/jsmbjsm.webp',
  fengxueyanpiaomiao: 'images/credits/fengxueyanpiaomiao.webp',
  nqxall: 'images/credits/nqxall.webp',
  rarpi: 'images/credits/rarpi.webp',
  community: 'images/UT_AccountHeadShot_70902.webp',
} as const;

const QQ_JOIN_URL =
  'https://qm.qq.com/cgi-bin/qm/qr?k=tYrqev4U2Xr2PPAA4EkILA0NKmP3zgeU&jump_from=webapi&authKey=jHiIqsg0jEV53dBtQ9V3qXohKKHwLDGmfWprcrg7gueM9pU9iz+ST/QHR6d1j3wa';
const QQ_JOIN_URL_2 =
  'https://qm.qq.com/cgi-bin/qm/qr?k=hdNymhlWG6hpneJRaz_KQBWwhDUoDsTN&jump_from=webapi&authKey=Z0K81bVlJ0c0wN4pO2EKOmudeBnc+AC3aR1UiYY3UXObTHdfvrnJIxfE+KxDyfZX';
const QQ_CHANNEL_URL = 'https://pd.qq.com/s/0jt9c30c1p';
const DISCORD_URL = 'https://discord.gg/SZaYSwGX94';
const SPONSOR_URL = 'https://cnb.cool/users/hyumerin/appreciate';

const PEOPLE = {
  aperfish: (
    note = '给 Windows 端加上了 C 盘瘦身、变速和更新提醒，还有给安卓端做出了丝滑悬浮窗和各种渠道服适配，还写了很多很多实用Mod咪～',
  ): CreditPerson => ({
    name: '囚魚玖',
    avatar: AVATARS.aperfish,
    note,
    links: [
      { platform: 'GitHub', label: '@Aperfish', url: 'https://github.com/Aperfish' },
      { platform: 'Bilibili', label: '@Aper_fish' },
    ],
  }),
  fengmiao: (
    note = '枫喵给 AstralParty.Toys 换了一个新皮肤！还塞了主页背景和 PVE 小面板，让工具箱内外都漂漂亮亮的咪～现在看到的新界面就是枫喵做的咪~ 而且还给企鹅咪开发工具箱给予了极大的帮助咪~',
  ): CreditPerson => ({
    name: '枫喵',
    avatar: AVATARS.fengmiao,
    note,
    links: [{ platform: 'Bilibili', label: '@枫华璃67', url: 'https://space.bilibili.com/1943206718' }],
  }),
  tenkinmori: (
    note = '把安卓悬浮窗打磨得又顺手又可爱咪，搞定了 Shizuku / Root 权限兼容，大家超喜欢的主页背景 Mod 原作也是他写的咪~ 而且还有他的很多技术支持咪~',
  ): CreditPerson => ({
    name: 'TenkinMori',
    avatar: AVATARS.tenkinmori,
    note,
    links: [
      { platform: 'GitHub', label: '@TenkinMori', url: 'https://github.com/TenkinMori' },
      { platform: 'Bilibili', label: '@TenkinMori' },
    ],
  }),
  higashitaniyume: (note = ''): CreditPerson => ({
    name: '企鹅鹅',
    avatar: AVATARS.higashitaniyume,
    note,
    links: [
      { platform: 'GitHub', label: '@higashitaniyume', url: 'https://github.com/higashitaniyume' },
      { platform: 'Bilibili', label: '@企饿饿大魔王', url: 'https://space.bilibili.com/521228175' },
    ],
  }),
  glyceryl6: (note = '开发了很多好用的Mod咪！'): CreditPerson => ({
    name: 'Glyceryl6',
    avatar: AVATARS.glyceryl6,
    note,
    links: [{ platform: 'GitHub', label: '@Glyceryl6', url: 'https://github.com/Glyceryl6' }],
  }),
  zhizhi: (note = ''): CreditPerson => ({
    name: '知芝酱',
    avatar: AVATARS.zhizhi,
    note,
    links: [{ platform: 'GitHub', label: '@Ff1462118047', url: 'https://github.com/Ff1462118047' }],
  }),
  sean: (note = ''): CreditPerson => ({
    name: '这就是上树（Sean）',
    avatar: AVATARS.sean,
    note,
    links: [{ platform: 'GitHub', label: '@climbtree' }],
  }),
  gujimy: (note = ''): CreditPerson => ({
    name: 'laomo',
    avatar: AVATARS.gujimy,
    note,
    links: [{ platform: 'GitHub', label: '@gujimy', url: 'https://github.com/gujimy' }],
  }),
  minasannomama: (note = ''): CreditPerson => ({
    name: '米娜桑的妈妈',
    avatar: AVATARS.minasannomama,
    note,
    links: [],
  }),
  jhuli5254: (
    note = '帮我们修复了 CombatOddsMod 的好多问题，大幅优化了性能与生命周期清理咪～',
  ): CreditPerson => ({
    name: 'jhuli5254-ship-it',
    avatar: AVATARS.jhuli5254,
    note,
    links: [{ platform: 'GitHub', label: '@jhuli5254-ship-it', url: 'https://github.com/jhuli5254-ship-it' }],
  }),
  nullumeta: (
    note = '连续提交了多批高质量安全与边界修复（adb 路径转义、ZIP 流式解压限额、多段下载降级、SemVer 预发布比对、媒体预览 Range 校验等），还细致润色了繁体中文译文咪～',
  ): CreditPerson => ({
    name: '幻夢（nullumeta）',
    avatar: AVATARS.nullumeta,
    note,
    links: [{ platform: 'GitHub', label: '@nullumeta', url: 'https://github.com/nullumeta' }],
  }),
  shinku: (
    note = '大幅优化了回放读取、分析统计、流式 JSON 导出、资源索引缓存与市场下载缓冲，并修复了协议解析回调泄漏与多语言重载并发竞态咪～',
  ): CreditPerson => ({
    name: '岛村月月（Shinku）',
    avatar: AVATARS.shinku,
    note,
    links: [],
  }),
  nineAq7xpm: (note = '在 Forge 带来了自动选角色、弹窗广告与自动闪退等趣味模组～'): CreditPerson => ({
    name: '9aQ7Xpm',
    avatar: AVATARS.nineAq7xpm,
    note,
    links: [{ platform: 'GitHub', label: '@9aQ7Xpm', url: 'https://github.com/9aQ7Xpm' }],
  }),
  creeperdisco: (note = '在 Forge 带来了强制显示登出按钮等实用模组～'): CreditPerson => ({
    name: 'CreeperDisco',
    avatar: AVATARS.creeperdisco,
    note,
    links: [{ platform: 'GitHub', label: '@CreeperDisco', url: 'https://github.com/CreeperDisco' }],
  }),
  sunyuheng365: (
    note = '在 Forge 带来了怪物寻路预测与移动终点受击概率等实用模组～',
  ): CreditPerson => ({
    name: '杂毛小鸡（sunyuheng365）',
    avatar: AVATARS.sunyuheng365,
    note,
    links: [{ platform: 'GitHub', label: '@sunyuheng365', url: 'https://github.com/sunyuheng365' }],
  }),
  mengmengzi: (
    note = '在 Forge 带来了怪物路线预测及锁定角色、队友阵亡播放雨爱等模组～',
  ): CreditPerson => ({
    name: '梦梦梓',
    avatar: AVATARS.mengmengzi,
    note,
    links: [],
  }),
  kokomi: (note = '感谢 kokomi 对项目的慷慨捐款与大力支持咪～爱你咪~'): CreditPerson => ({
    name: 'kokomi',
    avatar: AVATARS.kokomi,
    note,
    links: [],
  }),
  fenglingxing: (note = '感谢風鈴星对项目的慷慨捐款与大力支持咪～爱你咪~'): CreditPerson => ({
    name: '風鈴星',
    avatar: AVATARS.fenglingxing,
    note,
    links: [],
  }),
  ziye: (note = '感谢梓夜对项目的慷慨捐款与大力支持咪～爱你咪~'): CreditPerson => ({
    name: '梓夜',
    avatar: AVATARS.ziye,
    note,
    links: [],
  }),
  qiannong: (note = '在 Forge 带来了筹码推荐助手与行动参谋等对局辅助模组～'): CreditPerson => ({
    name: 'QianNong',
    avatar: AVATARS.qiannong,
    note,
    links: [],
  }),
  rekaime: (
    note = '在 Forge 带来了異議あり！、PVE 对局选择增强、这是何物、闪退回房与记到起房间配置等模组～',
  ): CreditPerson => ({
    name: 'rekaime',
    avatar: AVATARS.rekaime,
    note,
    links: [{ platform: 'GitHub', label: '@rekaime', url: 'https://github.com/rekaime' }],
  }),
  ranshao: (note = '在 Forge 带来了筹码参谋、一键启动与摩西光环等模组～'): CreditPerson => ({
    name: 'ranshao',
    avatar: '',
    note,
    links: [],
  }),
  jsmbjsm: (note = '在 Forge 带来了希罗自动应战等实用模组～'): CreditPerson => ({
    name: 'jsmbjsm',
    avatar: AVATARS.jsmbjsm,
    note,
    links: [{ platform: 'GitHub', label: '@jsmbjsm', url: 'https://github.com/jsmbjsm' }],
  }),
  fengxueyanpiaomiao: (note = '在 Forge 带来了彩色路线模组～'): CreditPerson => ({
    name: '风雪烟飘渺',
    avatar: AVATARS.fengxueyanpiaomiao,
    note,
    links: [],
  }),
  nqxall: (note = '在 Forge 带来了战绩与回放增强等实用模组～'): CreditPerson => ({
    name: 'Nqxall',
    avatar: AVATARS.nqxall,
    note,
    links: [{ platform: 'GitHub', label: '@Nqxall', url: 'https://github.com/Nqxall' }],
  }),
  yangding: (note = '在 Forge 带来了话痨、超速与大肥鱼陪玩等趣味模组～'): CreditPerson => ({
    name: 'yang ding',
    avatar: '',
    note,
    links: [],
  }),
  rarpi: (note = '在 Forge 带来了不切战斗音乐等体验优化模组～'): CreditPerson => ({
    name: 'RARPI',
    avatar: AVATARS.rarpi,
    note,
    links: [],
  }),
};

const DEVELOPER_SECTIONS: readonly CreditSection[] = [
  {
    id: 'community',
    title: 'QQ 群与 Discord 社区',
    subtitle: '感谢大家的帮助、建议与反馈',
    members: [
      {
        name: 'QQ 群 & Discord 频道的大家',
        avatar: AVATARS.community,
        note: '感谢 QQ 群和 Discord 频道里每一位朋友给予的帮助、建议、测试反馈与意见，让工具箱和加载器不断变好咪～',
        links: [
          { label: 'QQ 三群（1071939984，主群）' },
          { label: '加入 QQ 一群（1078464597）', url: QQ_JOIN_URL },
          { label: '加入 QQ 二群（1132381330）', url: QQ_JOIN_URL_2 },
          { label: '加入 QQ 频道', url: QQ_CHANNEL_URL },
          { label: '加入 Discord 频道', url: DISCORD_URL },
        ],
      },
    ],
  },
  {
    id: 'sponsors',
    title: '捐款与赞助',
    subtitle: '感谢慷慨支持项目与市场持续维护的赞助者',
    actionUrl: SPONSOR_URL,
    actionLabel: '前往赞赏支持',
    actionCopyLabel: '复制赞赏链接',
    members: [
      PEOPLE.fengmiao('感谢枫喵对项目的慷慨捐款与大力支持咪～爱你咪~'),
      PEOPLE.mengmengzi('感谢梦梦梓对项目的慷慨捐款与大力支持咪～爱你咪~'),
      PEOPLE.kokomi(),
      PEOPLE.fenglingxing(),
      PEOPLE.ziye(),
    ],
  },
  {
    id: 'windows',
    title: 'AstralParty.Toys · Windows',
    subtitle: '主要开发者',
    repoUrl: 'https://github.com/aspatoys/AstralParty.Toys',
    repoLabel: 'aspatoys/AstralParty.Toys',
    members: [
      PEOPLE.higashitaniyume(),
      PEOPLE.fengmiao(),
      PEOPLE.aperfish(),
      PEOPLE.nullumeta(),
      PEOPLE.shinku(),
      PEOPLE.mengmengzi(
        '提供了华为鸿蒙（HarmonyOS / 卓易通）无 ADB 离线安装方案与实机验证参考，帮鸿蒙玩家也用上了加载器与模组咪～',
      ),
    ],
  },
  {
    id: 'android',
    title: 'AstralParty.Toys · 安卓端',
    subtitle: '主要开发者',
    repoUrl: 'https://github.com/aspatoys/AstralParty.Toys.Android',
    repoLabel: 'aspatoys/AstralParty.Toys.Android',
    members: [PEOPLE.higashitaniyume(), PEOPLE.tenkinmori(), PEOPLE.aperfish()],
  },
  {
    id: 'ios',
    title: 'AstralParty.Toys · iOS 端',
    subtitle: '主要开发者',
    repoUrl: 'https://github.com/aspatoys/AstralParty.Toys.iOS',
    repoLabel: 'aspatoys/AstralParty.Toys.iOS',
    members: [PEOPLE.higashitaniyume()],
  },
  {
    id: 'cesiumloader',
    title: 'CesiumLoader',
    subtitle: '主要开发者',
    repoUrl: 'https://github.com/aspatoys/CesiumLoader',
    repoLabel: 'aspatoys/CesiumLoader',
    members: [PEOPLE.higashitaniyume(), PEOPLE.aperfish(), PEOPLE.fengmiao(), PEOPLE.glyceryl6(), PEOPLE.jhuli5254()],
  },
  {
    id: 'forge',
    title: 'forge.hiynet.com · 模组创作者',
    subtitle: '',
    repoUrl: 'https://forge.hiynet.com',
    repoLabel: 'forge.hiynet.com',
    members: [
      {
        ...PEOPLE.glyceryl6(
          '在 Forge 带来了自动领取奖励、怪物路线显示、手牌合并筛选、樱羽艾玛选牌显示、自由镜头、Buff 显示和界面检查器等超实用辅助模组～',
        ),
        name: '一路走来（Glyceryl6）',
      },
      PEOPLE.tenkinmori(
        '在 Forge 带来了队友/好友大调查、缺人时不补人机、自定义主页背景、吉星小镇修改器和魔裁主题首页等很多很有用的很有意思的Mod咪～',
      ),
      PEOPLE.zhizhi(
        '在 Forge 贡献了超多趣味与实用模组（炫彩 ID、想去哪就去哪、吉星双语字幕、黑名单扩展、星趴游戏箱、露露的复仇等），高产又好玩咪～',
      ),
      PEOPLE.aperfish('在 Forge 带来了战斗牌点数显示、异变图书馆 BGM 拓展、旧版大厅 UI 与文言（华夏）语言包等模组咪～'),
      PEOPLE.sunyuheng365(),
      PEOPLE.sean('在 Forge 带来了房间助手、星怒的酒、Boss 血条、抽卡模拟器与琉华开大运等脑洞大开的模组咪～'),
      PEOPLE.qiannong(),
      PEOPLE.rekaime(),
      PEOPLE.mengmengzi(),
      PEOPLE.ranshao(),
      PEOPLE.minasannomama('在 Forge 带来了星奴绿油油（疾行道路高亮）模组～'),
      PEOPLE.gujimy('在 Forge 带来了智能倍速等实用模组～'),
      PEOPLE.jsmbjsm(),
      PEOPLE.nineAq7xpm(),
      PEOPLE.fengxueyanpiaomiao(),
      PEOPLE.nqxall(),
      PEOPLE.creeperdisco('在 Forge 带来了强制显示登出按钮与战绩回放助手等实用模组～'),
      PEOPLE.yangding(),
      PEOPLE.rarpi(),
    ],
  },
];

export function CreditsPanel() {
  const { ts } = useI18n();
  const showToast = useAppStore((s) => s.showToast);

  const copyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      showToast(`已复制链接：${url}`);
    } catch {
      showToast(`复制失败：${url}`);
    }
  };

  return (
    <div className={styles.v2CreditsStack}>
      <section className="v2-card v2-credits-intro">
        <div className="v2-card-title">
          <span>{ts('鸣谢开发者与赞助者')}</span>
        </div>
        <p className={`v2-muted ${styles.v2CreditsLead}`}>
          {ts('感谢为 AstralParty.Toys 全平台工具链、加载器与社区建设付出时间的每一位开发者与赞助者。')}
        </p>
      </section>

      {DEVELOPER_SECTIONS.map((sec) => (
        <section key={sec.id} className="v2-card v2-credits-section">
          <div className="v2-card-title">
            <span>
              {ts(sec.title)}{' '}
              {sec.subtitle ? <span className={`v2-muted ${styles.v2CreditSub}`}>{ts(sec.subtitle)}</span> : null}
            </span>
            {sec.actionUrl ? (
              <span className={styles.v2CreditRepoActions}>
                <a
                  className={`v2-btn line ${styles.v2CreditSponsorBtn}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  href={sec.actionUrl}
                  title={sec.actionUrl}
                  onClick={(e) => {
                    e.preventDefault();
                    post({ type: 'openBrowser', url: sec.actionUrl! });
                  }}
                >
                  <HeartIcon />
                  {ts(sec.actionLabel || '前往赞赏支持')}
                  <ExternalLinkIcon />
                </a>
                <button
                  type="button"
                  className="v2-icon-btn"
                  title={ts(sec.actionCopyLabel || '复制链接')}
                  aria-label={ts(sec.actionCopyLabel || '复制链接')}
                  onClick={() => copyUrl(sec.actionUrl!)}
                >
                  <CopyIcon />
                </button>
              </span>
            ) : sec.repoUrl ? (
              <span className={styles.v2CreditRepoActions}>
                <a
                  className={`v2-btn ghost ${styles.v2CreditRepoBtn}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  href={sec.repoUrl}
                  title={sec.repoUrl}
                  onClick={(e) => {
                    e.preventDefault();
                    post({ type: 'openBrowser', url: sec.repoUrl! });
                  }}
                >
                  <ExternalLinkIcon />
                  {sec.repoLabel}
                </a>
                <button
                  type="button"
                  className="v2-icon-btn"
                  title={ts('复制仓库链接')}
                  aria-label={ts(`复制 ${sec.title} 仓库链接`)}
                  onClick={() => copyUrl(sec.repoUrl!)}
                >
                  <CopyIcon />
                </button>
              </span>
            ) : null}
          </div>

          <div className={styles.v2CreditsGrid}>
            {sec.members.map((person) => {
              const initial = (person.name || '?').slice(0, 1).toUpperCase();
              return (
                <article key={person.name} className={styles.v2CreditCard}>
                  {person.avatar ? (
                    <img
                      className={styles.v2CreditAvatar}
                      src={person.avatar}
                      alt={person.name}
                      width={48}
                      height={48}
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <span className={`${styles.v2CreditAvatar} ${styles.v2CreditAvatarFallback}`} aria-hidden="true">
                      {initial}
                    </span>
                  )}
                  <header>
                    <b>{person.name}</b>
                    {person.badge ? <span className="v2-tag">{ts(person.badge)}</span> : null}
                  </header>
                  {person.note ? <p className={styles.v2CreditNote}>{ts(person.note)}</p> : null}
                  {person.links && person.links.length > 0 ? (
                    <footer>
                      {person.links.map((link) => {
                        const text = link.platform ? `${link.platform} ${link.label}` : link.label;
                        return link.url ? (
                          <a
                            key={text}
                            className={styles.v2CreditLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            href={link.url}
                            title={link.url}
                            onClick={(e) => {
                              e.preventDefault();
                              post({ type: 'openBrowser', url: link.url! });
                            }}
                          >
                            {ts(text)}
                          </a>
                        ) : (
                          <span key={text} className={styles.v2CreditHandle}>
                            {text}
                          </span>
                        );
                      })}
                    </footer>
                  ) : null}
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
