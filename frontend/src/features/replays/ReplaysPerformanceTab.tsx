import { useCallback, useMemo, useState, type CSSProperties } from 'react';
import { useI18n } from '@/i18n/context';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { fmtNum } from './replayHelpers';
import type { ReplayPerformancePoint, ReplayReportPayload } from './replaysStore';
import styles from './ReplaysPerformance.module.css';
import sharedStyles from './ReplaysReport.module.css';
import { DamageSourcesSection } from './performance/DamageSourcesSection';
import { DiceDistributionSection } from './performance/DiceDistributionSection';
import { MetricTrendCard, SyncSectionSubtitle } from './performance/MetricTrendCard';
import {
  buildDiceStats,
  COLOR_LIST,
  METRICS,
  readDamageSource,
  type DamageSourceFilter,
} from './performance/perfMetrics';

export function ReplaysPerformanceTab({ report }: { report: ReplayReportPayload }) {
  const { ts } = useI18n();
  const data = report.performance ?? [];
  const players = report.players ?? [];

  const [cumulative, setCumulative] = useState(true);
  const [hiddenPlayers, setHiddenPlayers] = useState<Set<string>>(() => new Set());
  const [damageSource, setDamageSource] = useState<DamageSourceFilter>('all');

  const colorOf = useCallback(
    (id: string | number): string => {
      const idx = Math.max(0, players.findIndex((p) => String(p.id) === String(id)));
      return COLOR_LIST[idx % COLOR_LIST.length] ?? '#ef4444';
    },
    [players],
  );
  const playerMeta = useCallback(
    (id: string | number) => players.find((p) => String(p.id) === String(id)),
    [players],
  );
  const playerName = useCallback(
    (id: string | number) => playerMeta(id)?.nickname || `玩家 ${id}`,
    [playerMeta],
  );

  // All metric cards share the same point lookup. Duplicate rounds still take the last point.
  const { rounds, roundIndexMap, indexedPlayers } = useMemo(() => {
    const unique = new Set<number>();
    const indexedPlayers = data.map((item) => {
      const ptsByRound = new Map<number, ReplayPerformancePoint>();
      for (const pt of item.points ?? []) {
        unique.add(pt.round);
        ptsByRound.set(pt.round, pt);
      }
      return {
        id: String(item.playerId),
        name: playerName(item.playerId),
        color: colorOf(item.playerId),
        ptsByRound,
      };
    });
    const rounds = [...unique].sort((a, b) => a - b);
    const roundIndexMap = new Map<number, number>();
    rounds.forEach((round, i) => roundIndexMap.set(round, i));
    return { rounds, roundIndexMap, indexedPlayers };
  }, [data, colorOf, playerName]);

  const playerPointMaps = useMemo(
    () => indexedPlayers.filter((item) => !hiddenPlayers.has(item.id)),
    [indexedPlayers, hiddenPlayers],
  );

  const visible = useMemo(
    () => data.filter((item) => !hiddenPlayers.has(String(item.playerId))),
    [data, hiddenPlayers],
  );

  const damageTakenOverviewData = useMemo(
    () =>
      visible.map((item) => {
        const meta = playerMeta(item.playerId);
        const lastPt = item.points?.[item.points.length - 1];
        const src = meta?.damageTakenSources ?? lastPt?.damageTakenSources;
        return {
          playerId: String(item.playerId),
          name: playerName(item.playerId),
          heroName: meta?.heroName ?? '',
          battle: src?.battle ?? 0,
          skill: src?.skill ?? 0,
          card: src?.card ?? 0,
          landEvent: src?.landEvent ?? 0,
          other: src?.other ?? 0,
          total: readDamageSource(src, 'all'),
        };
      }),
    [playerMeta, playerName, visible],
  );

  const hasDamageTakenSources = useMemo(
    () => damageTakenOverviewData.some((row) => row.total > 0),
    [damageTakenOverviewData],
  );

  const diceStats = useMemo(
    () =>
      visible.map((item) => {
        const dice = item.dice ?? [];
        return {
          all: buildDiceStats(dice, 'all'),
          move: buildDiceStats(dice, 'move'),
          battle: buildDiceStats(dice, 'battle'),
        };
      }),
    [visible],
  );

  const diceOverviewData = useMemo(
    () =>
      visible.map((item, index) => {
        const { all: allStats, move: moveStats, battle: battleStats } = diceStats[index]!;
        return {
          playerId: String(item.playerId),
          name: playerName(item.playerId),
          heroName: playerMeta(item.playerId)?.heroName ?? '',
          allAvg: Number(allStats.avgValue.toFixed(2)),
          moveAvg: Number(moveStats.avgValue.toFixed(2)),
          battleAvg: Number(battleStats.avgValue.toFixed(2)),
          allCount: allStats.dieCount,
          moveCount: moveStats.dieCount,
          battleCount: battleStats.dieCount,
        };
      }),
    [diceStats, playerMeta, playerName, visible],
  );

  const totalDiceCount = useMemo(
    () =>
      data.reduce(
        (sum, item) =>
          sum + (item.dice ?? []).reduce((inner, roll) => inner + (roll.values?.length ?? 0), 0),
        0,
      ),
    [data],
  );

  const hasBattleDice = useMemo(
    () =>
      data.some((item) =>
        (item.dice ?? []).some(
          (roll) => roll.kind === 'battle_attack' || roll.kind === 'battle_defense',
        ),
      ),
    [data],
  );

  if (!data.length) {
    return (
      <div className={sharedStyles.replayView}>
        <div className={`${sharedStyles.dataTableCard} ${styles.performanceEmpty}`} style={{ padding: 30 }}>
          <h3>{ts('对局表现分析')}</h3>
          <p>{ts('当前报告没有逐回合数据，请重新打开原始回放。')}</p>
        </div>
      </div>
    );
  }

  const totalTransfer = players.reduce((sum, p) => sum + (p.transferGold ?? 0), 0);
  const totalEffectiveDamage = players.reduce((sum, p) => sum + (p.effectiveDamage ?? 0), 0);
  const reduceMotion =
    typeof document !== 'undefined' && document.body.classList.contains('reduce-motion');

  return (
    <div className={sharedStyles.replayView}>
      <section className={styles.performancePanel}>
        <header className={sharedStyles.performanceHero}>
          <div>
            <p className={styles.performanceEyebrow}>{ts('战局复盘')}</p>
            <h3>{ts('对局表现与骰运分析')}</h3>
            <p>
              {ts(
                '逐回合平铺展示输出与有效伤害、行动回合含筹码攻击力成长、多来源承伤、转账往来、手牌与经济走势；鼠标移到任意图表上，所有回合图将同步高亮对应回合的数值。',
              )}
            </p>
          </div>
          <div className={styles.performanceHeroStats}>
            <div className={styles.performanceTotal}>
              <small>{ts('有效伤害')}</small>
              <strong>{fmtNum(totalEffectiveDamage)}</strong>
              <span>{ts('点')}</span>
            </div>
            <div className={styles.performanceTotal}>
              <small>{ts('全队转账')}</small>
              <strong>{fmtNum(totalTransfer)}</strong>
              <span>{ts('星币')}</span>
            </div>
            <div className={styles.performanceTotal}>
              <small>{ts('全队掷骰')}</small>
              <strong>{fmtNum(totalDiceCount)}</strong>
              <span>{ts('颗')}</span>
            </div>
          </div>
        </header>

        <div className={styles.performanceControls}>
          <div className={styles.performanceControlGroup}>
            <span className={styles.performanceControlLabel}>{ts('指标口径')}</span>
            <SegmentedControl
              ariaLabel={ts('指标口径')}
              value={cumulative ? 'cumulative' : 'delta'}
              onChange={(next) => setCumulative(next === 'cumulative')}
              options={[
                { value: 'cumulative', label: ts('累计数值') },
                { value: 'delta', label: ts('单回合增量') },
              ]}
            />
          </div>

          <div className={styles.performancePlayers}>
            {data.map((item) => {
              const idStr = String(item.playerId);
              const meta = playerMeta(item.playerId);
              const checked = !hiddenPlayers.has(idStr);
              return (
                <label
                  key={idStr}
                  className={`${styles.performancePlayerToggle}${checked ? '' : ` ${styles.isOff}`}`}
                  style={{ '--player-color': colorOf(item.playerId) } as CSSProperties}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      setHiddenPlayers((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.delete(idStr);
                        else next.add(idStr);
                        return next;
                      });
                    }}
                  />
                  <span>
                    {playerName(item.playerId)}
                    {meta?.heroName ? ` · ${meta.heroName}` : ''}
                  </span>
                </label>
              );
            })}
            {hiddenPlayers.size > 0 ? (
              <button
                type="button"
                className="v2-btn line"
                style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                onClick={() => setHiddenPlayers(new Set())}
              >
                {ts('全部显示')}
              </button>
            ) : null}
          </div>
        </div>

        <div className={sharedStyles.performanceSectionHead}>
          <h4>{ts('逐回合核心指标走势')}</h4>
          <SyncSectionSubtitle />
        </div>

        <div className={styles.performanceChartsGrid}>
          {METRICS.map((metric) => (
            <MetricTrendCard
              key={metric.key}
              metric={metric}
              cumulative={cumulative}
              damageSource={metric.key === 'damageTaken' ? damageSource : 'all'}
              playerPointMaps={playerPointMaps}
              roundIndexMap={roundIndexMap}
              onDamageSourceChange={setDamageSource}
              rounds={rounds}
              visible={visible}
              players={players}
              colorOf={colorOf}
              playerName={playerName}
            />
          ))}
        </div>

        <DamageSourcesSection
          hasDamageTakenSources={hasDamageTakenSources}
          damageTakenOverviewData={damageTakenOverviewData}
          players={players}
          data={data}
          reduceMotion={reduceMotion}
          colorOf={colorOf}
          playerName={playerName}
        />

        <DiceDistributionSection
          visible={visible}
          diceStats={diceStats}
          diceOverviewData={diceOverviewData}
          hasBattleDice={hasBattleDice}
          reduceMotion={reduceMotion}
          colorOf={colorOf}
          playerMeta={playerMeta}
          playerName={playerName}
        />
      </section>
    </div>
  );
}
