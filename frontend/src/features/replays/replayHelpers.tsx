import { useI18n } from '@/i18n/context';
import type { ReplayRelicItem } from './replaysStore';
import styles from './ReplaysReport.module.css';

export function fmtBytes(bytes: number | null | undefined): string {
  const value = Number(bytes ?? 0);
  if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(2)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${value} B`;
}

export function fmtNum(n: number | string | null | undefined): string {
  if (n == null || n === '') return '0';
  const num = Number(n);
  return Number.isFinite(num) ? num.toLocaleString() : String(n);
}

const QUALITY_TONE: Record<string, string> = {
  blue: 'blue',
  普通: 'blue',
  common: 'blue',
  通常: 'blue',
  一般: 'blue',
  purple: 'purple',
  稀有: 'purple',
  rare: 'purple',
  レア: 'purple',
  epic: 'epic',
  史诗: 'epic',
  史詩: 'epic',
  gold: 'gold',
  orange: 'gold',
  传说: 'gold',
  傳說: 'gold',
  legendary: 'gold',
  レジェンド: 'gold',
  传奇: 'gold',
  傳奇: 'gold',
};

export function qualityTone(quality?: string): string {
  const trimmed = String(quality ?? '').trim();
  const key = trimmed.toLowerCase();
  return QUALITY_TONE[key] ?? QUALITY_TONE[trimmed] ?? 'unknown';
}

export function RelicBadge({
  relic,
  iconOnly = false,
}: {
  relic: ReplayRelicItem;
  iconOnly?: boolean;
}) {
  const { ts } = useI18n();
  const name = relic.name || relic.relicName || ts('未知筹码');
  const label = [name, relic.quality].filter(Boolean).join(' · ');
  const rarity = qualityTone(relic.quality);
  return (
    <span
      className={`${styles.replayRelic} ${({ blue: styles.replayRelicBlue, purple: styles.replayRelicPurple, epic: styles.replayRelicEpic, gold: styles.replayRelicGold }[rarity] ?? '')}`}
      title={label}
      {...(iconOnly ? { role: 'img', 'aria-label': label } : {})}
    >
      {relic.image ? (
        <img
          src={relic.image}
          alt=""
          width={36}
          height={36}
          loading="lazy"
          onError={(e) => {
            e.currentTarget.hidden = true;
          }}
        />
      ) : null}
      {iconOnly ? null : <span>{name}</span>}
    </span>
  );
}

export function RelicList({
  relics,
  fallback = '',
  iconOnly = false,
}: {
  relics?: ReplayRelicItem[] | null;
  fallback?: string;
  iconOnly?: boolean;
}) {
  if (!relics?.length) return <>{fallback}</>;
  return (
    <span className={styles.replayRelicList}>
      {relics.map((relic, idx) => (
        <RelicBadge key={`${relic.relicId ?? relic.id ?? idx}-${idx}`} relic={relic} iconOnly={iconOnly} />
      ))}
    </span>
  );
}
