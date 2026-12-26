import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import { useReplaysStore } from '@/features/replays/replaysStore';
import perfStyles from '@/features/replays/ReplaysPerformance.module.css';
import tlStyles from '@/features/replays/ReplaysTimeline.module.css';
import { useAppStore } from '@/stores/appStore';
import { useWebViewTestHarness, waitForLazyReady } from './testHostHarness';

describe('Replays detail charts, seat colors, timeline and relic candidates', () => {
  const posted = useWebViewTestHarness();

  it('renders tiled performance charts, all dice histograms, and Fanny skill event choices in replay detail', async () => {
    useReplaysStore.getState().setReport({
      file: { fileName: '1795183491887857', fileSizeText: '1.02 MB' },
      match: { roundCount: 2, frameCount: 120 },
      players: [
        {
          id: 1744079,
          nickname: '企鹅鹅大魔王',
          heroName: '芬妮',
          damage: 42,
          effectiveDamage: 34,
          injured: 10,
          damageTakenSources: { battle: 6, skill: 3, card: 1, landEvent: 0, other: 0 },
          healing: 6,
          transferGold: 15,
          receivedTransferGold: 10,
          kills: 3,
          movePoints: 18,
          usedCards: 9,
          usedSkills: 4,
        },
        {
          id: 2752545,
          nickname: '测试帕露南',
          heroName: '帕露南',
          damage: 25,
          effectiveDamage: 20,
          injured: 14,
          damageTakenSources: { battle: 8, skill: 4, card: 0, landEvent: 2, other: 0 },
          healing: 2,
          transferGold: 5,
          receivedTransferGold: 10,
          kills: 1,
          movePoints: 14,
          usedCards: 7,
          usedSkills: 2,
        },
      ],
      performance: [
        {
          playerId: 1744079,
          points: [
            {
              round: 1,
              damage: 18,
              damageDelta: 18,
              effectiveDamage: 15,
              effectiveDamageDelta: 15,
              transfer: 5,
              transferDelta: 5,
              receivedTransfer: 5,
              receivedTransferDelta: 5,
              cards: 4,
              cardsDelta: 4,
              earnedGold: 10,
              earnedGoldDelta: 10,
              currentGold: 12,
              attack: 12,
              baseAttack: 4,
              relicAttackBonus: 8,
              attackBonusItems: [{ relicId: 50043, name: '星币锤', value: 8 }],
              damageTaken: 4,
              damageTakenDelta: 4,
              damageTakenSources: { battle: 4, skill: 0, card: 0, landEvent: 0, other: 0 },
              damageTakenDeltaSources: { battle: 4, skill: 0, card: 0, landEvent: 0, other: 0 },
              kills: 1,
              killsDelta: 1,
              deaths: 0,
              deathsDelta: 0,
            },
            {
              round: 2,
              damage: 42,
              damageDelta: 24,
              effectiveDamage: 34,
              effectiveDamageDelta: 19,
              transfer: 15,
              transferDelta: 10,
              receivedTransfer: 10,
              receivedTransferDelta: 5,
              cards: 9,
              cardsDelta: 5,
              earnedGold: 22,
              earnedGoldDelta: 12,
              currentGold: 18,
              attack: 18,
              baseAttack: 6,
              relicAttackBonus: 12,
              attackBonusItems: [
                { relicId: 50010, name: '美工刀-初级', value: 6 },
                { relicId: 50011, name: '美工刀-锋利', value: 6 },
              ],
              damageTaken: 10,
              damageTakenDelta: 6,
              damageTakenSources: { battle: 6, skill: 3, card: 1, landEvent: 0, other: 0 },
              damageTakenDeltaSources: { battle: 2, skill: 3, card: 1, landEvent: 0, other: 0 },
              kills: 3,
              killsDelta: 2,
              deaths: 0,
              deathsDelta: 0,
            },
          ],
          dice: [
            { round: 1, kind: 'move', values: [3, 6], controlled: false },
            { round: 1, kind: 'battle_attack', values: [5] },
            { round: 2, kind: 'battle_defense', values: [4] },
            { round: 2, kind: 'event', values: [2] },
          ],
        },
        {
          playerId: 2752545,
          points: [
            {
              round: 1,
              damage: 10,
              damageDelta: 10,
              transfer: 5,
              transferDelta: 5,
              cards: 3,
              cardsDelta: 3,
              earnedGold: 8,
              earnedGoldDelta: 8,
              currentGold: 10,
              kills: 0,
              killsDelta: 0,
              deaths: 1,
              deathsDelta: 1,
            },
          ],
          dice: [{ round: 1, kind: 'move', values: [2], controlled: true }],
        },
      ],
      events: [
        {
          frameIndex: 425,
          round: 2,
          playerName: '企鹅鹅大魔王',
          type: '技能',
          title: '芬妮主动技能 · 触发「天使降临」',
          description: '企鹅鹅大魔王发动芬妮主动技能，从 「天使降临」 / 「取长补短」 中选择了「天使降临」',
          eventSelection: {
            skillName: '芬妮主动技能',
            selectedId: 30008,
            selectedName: '天使降临',
            options: [
              { id: 30008, name: '天使降临', description: '所有角色恢复2点生命值', selected: true },
              {
                id: 30206,
                name: '取长补短',
                description: '生命值最低的角色恢复4点生命值，生命值最高的角色受到4点伤害',
                selected: false,
              },
            ],
          },
        },
      ],
      statistics: {
        commands: [{ name: '1002 · PredictActionS2C', count: 20, percent: 0.5 }],
        actions: [{ name: '5021 · 掷骰', count: 10, percent: 0.5 }],
        relicQualities: [{ name: '稀有', count: 3, percent: 1 }],
      },
    });
    useReplaysStore.getState().setActiveTab('performance');
    useAppStore.setState({ currentPage: 'tools' });

    render(<App />);
    await waitForLazyReady();

    // All 11 metric charts are tiled directly without dropdown selection
    for (const label of [
      '造成伤害',
      '有效伤害',
      '攻击成长',
      '受到伤害',
      '星币转账',
      '收到转账',
      '手牌使用数',
      '累计获得星币',
      '当前持有星币',
      '击破怪物数',
      '倒地次数',
    ]) {
      expect(screen.getByRole('heading', { level: 4, name: label })).toBeInTheDocument();
    }

    // Hovering one trend chart synchronously highlights crosshairs across all 11 charts
    const damageChart = screen.getByRole('img', { name: '造成伤害 · 累计' });
    Object.defineProperty(damageChart, 'getBoundingClientRect', {
      value: () => ({ left: 0, width: 456, top: 0, height: 214, right: 456, bottom: 214 }),
    });
    fireEvent.mouseEnter(damageChart);
    fireEvent.mouseMove(damageChart, { clientX: 44 });
    await waitFor(() => {
      expect(document.querySelectorAll(`.${perfStyles.performanceCrosshairRail}`)).toHaveLength(11);
      expect(screen.getByText('当前正在同步对照第 1 回合的所有图表纵坐标数值。')).toBeInTheDocument();
    });
    fireEvent.mouseLeave(damageChart);

    // Damage-taken source filter pills & stacked source breakdown chart
    expect(screen.getByRole('heading', { level: 4, name: '玩家承受伤害来源构成' })).toBeInTheDocument();
    const skillSourceBtn = screen.getByRole('button', { name: '技能' });
    fireEvent.click(skillSourceBtn);
    expect(skillSourceBtn).toHaveAttribute('aria-pressed', 'true');

    // Removed per-player summary card block ("平均每回合")
    expect(screen.queryByText(/平均每回合/)).not.toBeInTheDocument();

    // Tiled dice bar chart sections (All, Move, Battle)
    expect(screen.getByText('全类型掷骰点数分布（按玩家平铺）')).toBeInTheDocument();
    expect(screen.getByText('移动掷骰点数分布（按玩家平铺）')).toBeInTheDocument();
    expect(screen.getByText('战斗掷骰点数分布（按玩家平铺）')).toBeInTheDocument();

    // Switch to timeline tab and verify Fanny's two candidate events & chosen event
    fireEvent.click(screen.getByRole('tab', { name: 'Timeline' }));
    await waitForLazyReady();
    expect(screen.getByText('天使降临')).toBeInTheDocument();
    expect(screen.getByText('取长补短')).toBeInTheDocument();
    expect(screen.getByText('已选择触发')).toBeInTheDocument();
    expect(screen.getByText('未选择')).toBeInTheDocument();
    expect(screen.getByText('所有角色恢复2点生命值')).toBeInTheDocument();

    // Switch to technical tab and verify Recharts stats cards render
    fireEvent.click(screen.getByRole('tab', { name: '专业信息' }));
    await waitForLazyReady();
    expect(screen.getByText('协议命令统计')).toBeInTheDocument();
    expect(screen.getByText('去重玩家动作统计')).toBeInTheDocument();
    expect(screen.getByText('筹码选择品质分布')).toBeInTheDocument();

    act(() => {
      useReplaysStore.getState().closeReport();
    });
  });

  it('assigns player colors in red, green, blue, yellow order from 1st to 4th seat', async () => {
    useReplaysStore.getState().setReport({
      match: { mapName: '森秋幻境', roundCount: 1 },
      players: [
        { id: 1, nickname: '一号位', heroName: '芬妮' },
        { id: 2, nickname: '二号位', heroName: '姬梦朝' },
        { id: 3, nickname: '三号位', heroName: '姬梦枫' },
        { id: 4, nickname: '四号位', heroName: '南希露' },
      ],
      performance: [1, 2, 3, 4].map((playerId) => ({
        playerId,
        points: [{ round: 1, attack: 10 + playerId, baseAttack: 10 + playerId }],
        dice: [],
      })),
    });
    useReplaysStore.getState().setActiveTab('performance');
    useAppStore.setState({ currentPage: 'tools' });

    render(<App />);
    await waitForLazyReady();

    const toggles = Array.from(document.querySelectorAll<HTMLElement>(`.${perfStyles.performancePlayerToggle}`));
    expect(toggles).toHaveLength(4);
    expect(toggles.map((el) => el.style.getPropertyValue('--player-color'))).toEqual([
      '#ef4444',
      '#4ade80',
      '#38bdf8',
      '#f5b942',
    ]);

    act(() => {
      useReplaysStore.getState().closeReport();
    });
  });

  it('renders frame-level Timeline with round ticks, spans, events, snapshot diff, and raw frames', async () => {
    useReplaysStore.getState().setReport({
      file: { fileName: '1796023073217317', fileSizeText: '1.04 MB' },
      match: {
        mapName: '霓虹小镇',
        bossName: '测试首领',
        roundCount: 2,
        frameCount: 100,
      },
      players: [
        {
          id: 101,
          nickname: '玩家甲',
          heroName: '芬妮',
          avatar: 'http://asset/fanny.png',
          finalBossKill: true,
        },
        {
          id: 102,
          nickname: '玩家乙',
          heroName: '米米',
          avatar: 'http://asset/mimi.png',
        },
      ],
      frames: [
        { index: 12, offsetText: '0x00000100', cmdId: 5056, messageName: 'UseEffectCardS2C', payloadLength: 28 },
        { index: 30, offsetText: '0x00000240', cmdId: 1007, messageName: 'BattleS2C', payloadLength: 180 },
      ],
      timeline: {
        frameCount: 100,
        rounds: [
          { round: 1, startFrame: 5, endFrame: 49, turnCount: 2, eventCount: 4, battleCount: 1, killCount: 0, damageTotal: 12 },
          { round: 2, startFrame: 50, endFrame: 99, turnCount: 2, eventCount: 2, battleCount: 0, killCount: 1, damageTotal: 8 },
        ],
        spans: [
          { id: 'span-0', level: 0, lane: 'player', playerId: 101, round: 1, startFrame: 5, endFrame: 45, category: 'turn', title: '玩家甲 行动回合', timerSeconds: 15 },
          { id: 'span-1', level: 1, lane: 'player', playerId: 101, round: 1, startFrame: 20, endFrame: 40, category: 'battle', title: 'PVE 交战 · vs 幽灵', subtitle: '伤害 12（有效 8）', timerSeconds: 15 },
          { id: 'span-2', level: 1, lane: 'player', playerId: 102, round: 2, startFrame: 55, endFrame: 85, category: 'shop', title: '进入 PVE 商店', subtitle: '分红转账 +4' },
        ],
        events: [
          { id: 1, frameIndex: 12, cmdId: 5056, messageName: 'UseEffectCardS2C', round: 1, lane: 'player', playerId: 101, playerName: '玩家甲', category: 'skill', isRoutine: false, title: '发动技能《治疗波动》', detail: '恢复生命', spanId: 'span-0' },
          { id: 2, frameIndex: 30, cmdId: 1007, messageName: 'BattleS2C', round: 1, lane: 'player', playerId: 101, playerName: '玩家甲', category: 'damage', isRoutine: false, title: '对「幽灵」造成 12 伤（有效 8）', detail: '命中目标造成 12 点战斗伤害', damageDealt: 12, effectiveDamageDealt: 8, spanId: 'span-1' },
          { id: 3, frameIndex: 70, cmdId: 1040, messageName: 'UpdateHeroAttrS2C', round: 2, lane: 'player', playerId: 102, playerName: '玩家乙', category: 'transfer', isRoutine: false, title: '收到转账 +4 星币', detail: '购物分红转账 +4 星币', goldDelta: 4, transferAmount: 4, spanId: 'span-2' },
          { id: 4, frameIndex: 35, cmdId: 1115, messageName: 'ReplayDieS2C', round: 1, lane: 'player', playerId: 102, playerName: '玩家乙', category: 'death', isRoutine: false, title: '玩家倒地 · 玩家乙', detail: '玩家乙 被 幽灵 击倒进入休整', spanId: 'span-1' },
        ],
        snapshots: [
          {
            frameIndex: 5,
            round: 1,
            activePlayerId: 101,
            aliveMonsters: 2,
            players: [
              { playerId: 101, hp: 10, maxHp: 12, gold: 10, attack: 8, baseAttack: 4, relicAttackBonus: 4, defense: 2, nodeId: 1, landType: 1, landName: '起点', handCardCount: 4, relicCount: 1, kills: 0, deaths: 0, buffNames: ['激昂'] },
              { playerId: 102, hp: 9, maxHp: 10, gold: 5, attack: 3, baseAttack: 3, relicAttackBonus: 0, defense: 1, nodeId: 2, landType: 2, landName: '星币格', handCardCount: 3, relicCount: 0, kills: 0, deaths: 0, buffNames: [] },
            ],
          },
          {
            frameIndex: 49,
            round: 1,
            activePlayerId: 102,
            aliveMonsters: 1,
            players: [
              { playerId: 101, hp: 10, maxHp: 12, gold: 14, attack: 8, baseAttack: 4, relicAttackBonus: 4, defense: 2, nodeId: 4, landType: 1, landName: '商店格', handCardCount: 3, relicCount: 2, kills: 1, deaths: 0, buffNames: ['激昂'] },
              { playerId: 102, hp: 9, maxHp: 10, gold: 9, attack: 3, baseAttack: 3, relicAttackBonus: 0, defense: 1, nodeId: 2, landType: 2, landName: '星币格', handCardCount: 3, relicCount: 0, kills: 0, deaths: 0, buffNames: [] },
            ],
          },
        ],
      },
    });
    useReplaysStore.getState().setActiveTab('timeline');
    useAppStore.setState({ currentPage: 'tools' });

    render(<App />);
    await waitForLazyReady();

    // Round navigation pills and battle span render
    expect(screen.getByRole('button', { name: /R1/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /R2/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /PVE 交战 · vs 幽灵/ }));

    expect(screen.getByText('对「幽灵」造成 12 伤（有效 8）')).toBeInTheDocument();
    expect(screen.getByText('⏱ 15s')).toBeInTheDocument();

    // Summary tab
    fireEvent.click(screen.getByRole('tab', { name: /片段摘要/ }));
    expect(screen.getByText('片段战果与收支汇总')).toBeInTheDocument();
    expect(screen.getByText('倒地 ×1')).toBeInTheDocument();
    expect(screen.queryByText('击败 ×1')).not.toBeInTheDocument();

    // Snapshot diff tab
    fireEvent.click(screen.getByRole('tab', { name: /快照状态对比/ }));
    expect(screen.getByText('激昂')).toBeInTheDocument();

    // Raw frames tab triggers getFrame bridge call
    fireEvent.click(screen.getByRole('tab', { name: /底层协议帧/ }));
    fireEvent.click(screen.getByText('BattleS2C'));
    expect(posted).toContainEqual({ type: 'getFrame', index: 30 });

    // Collapse & expand bottom inspector
    fireEvent.click(screen.getByRole('button', { name: /收起详情/ }));
    expect(screen.queryByRole('tablist', { name: '详情视图切换' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /展开详情/ }));
    expect(screen.getByRole('tablist', { name: '详情视图切换' })).toBeInTheDocument();

    // Mouse wheel outside top overview must NOT zoom, wheel inside top overview zooms
    expect(screen.getByText(/#0 ~ #99/)).toBeInTheDocument();
    const tracksPlot = document.querySelector(`.${tlStyles.tlTracksPlot}`)!;
    fireEvent.wheel(tracksPlot, { deltaY: -120 });
    expect(screen.getByText(/#0 ~ #99/)).toBeInTheDocument();

    const overviewTrack = screen.getByRole('region', { name: '全局帧时间轴总览' });
    fireEvent.wheel(overviewTrack, { deltaY: -120, clientX: 50 });
    expect(screen.queryByText(/#0 ~ #99 \(100 \/ 100/)).not.toBeInTheDocument();

    // Keyboard shortcuts: 0 resets zoom, B toggles inspector, M toggles pan/select mode, ? opens shortcut sheet
    fireEvent.keyDown(window, { key: '0' });
    expect(screen.getByText(/#0 ~ #99 \(100 \/ 100/)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'b' });
    expect(screen.queryByRole('tablist', { name: '详情视图切换' })).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'b' });
    expect(screen.getByRole('tablist', { name: '详情视图切换' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'm' });
    expect(document.querySelector(`.${tlStyles.tlTracksPlot}.${tlStyles.modeSelect}`)).toBeTruthy();
    fireEvent.keyDown(window, { key: 'm' });
    expect(document.querySelector(`.${tlStyles.tlTracksPlot}.${tlStyles.modePan}`)).toBeTruthy();

    fireEvent.keyDown(window, { key: '?' });
    expect(screen.getByRole('dialog', { name: 'Timeline 操作快捷键' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Timeline 操作快捷键' })).not.toBeInTheDocument();

    // Boss must NOT appear as an independent player-like swimlane
    expect(screen.queryByRole('button', { name: /测试首领/ })).not.toBeInTheDocument();

    // Shift + Wheel moves left cleanly on negative delta, right on positive delta
    fireEvent.wheel(overviewTrack, { deltaY: -200, clientX: 50 });
    fireEvent.wheel(tracksPlot, { deltaY: 120, shiftKey: true });
    const afterRightText = document.querySelector(`.${tlStyles.tlViewportReadout}`)?.textContent ?? '';
    const rightMatch = afterRightText.match(/#(\d+)/);
    const rightStart = Number(rightMatch?.[1] ?? 0);
    fireEvent.wheel(tracksPlot, { deltaY: -120, shiftKey: true });
    const afterLeftText = document.querySelector(`.${tlStyles.tlViewportReadout}`)?.textContent ?? '';
    const leftMatch = afterLeftText.match(/#(\d+)/);
    const leftStart = Number(leftMatch?.[1] ?? 999);
    expect(leftStart).toBeLessThanOrEqual(rightStart);

    act(() => {
      useReplaysStore.getState().closeReport();
    });
  });

  it('isolates per-player relic candidate icons when multiple players share the same frameIndex', async () => {
    useReplaysStore.getState().setReport({
      file: { fileName: 'multi-relic-512', fileSizeText: '10 KB' },
      match: { roundCount: 2, frameCount: 600 },
      players: [
        { id: 1, nickname: '界徐盛', heroName: '界徐盛' },
        { id: 2, nickname: '天川真梦', heroName: '米米' },
      ],
      relics: [
        {
          frameIndex: 512,
          round: 2,
          playerId: 1,
          playerName: '界徐盛',
          options: [{ relicId: 50001, name: '电流剑', quality: '普通' }],
        },
        {
          frameIndex: 512,
          round: 2,
          playerId: 2,
          playerName: '天川真梦',
          options: [{ relicId: 50002, name: '跃迁引擎', quality: '稀有' }],
        },
      ],
      timeline: {
        frameCount: 600,
        rounds: [
          { round: 1, startFrame: 0, endFrame: 300, turnCount: 2, eventCount: 0, battleCount: 0, killCount: 0, damageTotal: 0 },
          { round: 2, startFrame: 301, endFrame: 599, turnCount: 2, eventCount: 2, battleCount: 0, killCount: 0, damageTotal: 0 },
        ],
        events: [
          { id: 10, frameIndex: 512, cmdId: 1002, messageName: 'PredictActionS2C', round: 2, lane: 'player', playerId: 1, playerName: '界徐盛', category: 'relic', title: '任务筹码三选一', detail: '界徐盛候选：电流剑' },
          { id: 11, frameIndex: 512, cmdId: 1002, messageName: 'PredictActionS2C', round: 2, lane: 'player', playerId: 2, playerName: '天川真梦', category: 'relic', title: '任务筹码三选一', detail: '天川真梦候选：跃迁引擎' },
        ],
      },
    });
    useReplaysStore.getState().setActiveTab('timeline');
    useAppStore.setState({ currentPage: 'tools' });
    render(<App />);
    await waitForLazyReady();

    fireEvent.click(screen.getByRole('button', { name: /R2/ }));
    expect(screen.getAllByText('电流剑')).toHaveLength(1);
    expect(screen.getAllByText('跃迁引擎')).toHaveLength(1);

    act(() => {
      useReplaysStore.getState().closeReport();
    });
  });
});
