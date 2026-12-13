import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { dispatchHostMessage } from '@/bridge/host';
import { PlayerLookupPanel } from '@/features/account/PlayerLookupPanel';
import { I18nProvider } from '@/i18n/context';
import { useWebViewTestHarness } from './testHostHarness';

describe('PlayerLookupPanel (UID lookup, relics & concurrent replay parsing)', () => {
  const posted = useWebViewTestHarness();

  afterEach(() => {
    cleanup();
  });

  it('allows immediate UID lookup without an active account session, renders relics & per-card overlays, and supports teammate jump & retry', () => {
    render(
      <I18nProvider>
        <PlayerLookupPanel />
      </I18nProvider>,
    );

    const input = screen.getByRole('searchbox', { name: '玩家 UID' });
    expect(input).not.toBeDisabled();
    fireEvent.change(input, { target: { value: '1234567' } });

    // IME composing Enter must not submit prematurely
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(posted.filter((m) => m.type === 'myAccountLookupPlayer')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: '查询玩家' }));
    const req = posted.find((m) => m.type === 'myAccountLookupPlayer');
    expect(req).toEqual({ type: 'myAccountLookupPlayer', uid: '1234567', lookupId: 1 });

    // Deliver player profile + 2 pending matches
    act(() => {
      dispatchHostMessage({
        type: 'myAccountLookupProfile',
        payload: {
          lookupId: 1,
          uid: '1234567',
          name: '测试玩家',
          level: 42,
          status: 'online',
          praiseNum: 128,
          source: 'online',
          privacy: { stats: true, matches: true },
          statistics: { fightCount: 100, winCount: 64, roleCardCount: 24, useHeroName: '帕露南', skinCount: 12, adornCount: 8 },
          guild: { id: '88', name: '星之公会', memberCount: 20 },
          achievements: [{ id: 1, name: '首胜达成' }],
          matches: [
            {
              index: 0,
              rank: 1,
              heroId: 101,
              mapType: 4,
              replayId: '1000000000000001',
              character: '帕露南',
              canDownload: true,
              analysisState: 'pending',
              analysisStage: 'queued',
            },
            {
              index: 1,
              rank: 2,
              heroId: 102,
              mapType: 1,
              replayId: '1000000000000002',
              character: '恋',
              canDownload: true,
              analysisState: 'parsing',
              analysisStage: 'downloading',
            },
          ],
        },
      });
    });

    // Basic info & guild rendered
    expect(screen.getByText('测试玩家')).toBeInTheDocument();
    expect(screen.getByText('UID 1234567')).toBeInTheDocument();
    expect(screen.getByText(/星之公会/)).toBeInTheDocument();
    expect(screen.getByText('64.0%')).toBeInTheDocument();

    // Both cards currently busy with spinner overlay
    expect(screen.getAllByRole('progressbar')).toHaveLength(2);
    expect(screen.getByText('正在下载回放…')).toBeInTheDocument();

    // First match finishes parsing with relics; second stays busy
    act(() => {
      dispatchHostMessage({
        type: 'myAccountLookupMatchUpdate',
        payload: {
          lookupId: 1,
          uid: '1234567',
          replayId: '1000000000000001',
          status: 'done',
          analysis: {
            replayId: '1000000000000001',
            mapId: 101,
            mapName: '水乡古镇',
            mapType: 4,
            isPve: true,
            difficulty: 4,
            difficultyLabel: '极限',
            outcome: 'win',
            outcomeText: '胜利',
            roundCount: 16,
            durationText: '00:18:30',
            bossName: '赤红龙王',
            targetPlayer: {
              playerId: '1234567',
              nickname: '测试玩家',
              heroId: 101,
              heroName: '帕露南',
              damage: 145,
              effectiveDamage: 120,
              earnedGold: 88,
              finalGold: 14,
              kills: 4,
              deaths: 1,
              isTarget: true,
              finalBossKill: true,
              relics: [
                { id: 50001, name: '幸运星币袋', quality: '传说', image: 'https://assets.aspatoys.hiynet.localhost/Relics/50001.png' },
                { id: 50002, name: '重击护腕', quality: '稀有', image: 'https://assets.aspatoys.hiynet.localhost/Relics/50002.png' },
              ],
            },
            otherPlayers: [
              {
                playerId: '9000001',
                nickname: '队友甲',
                heroId: 103,
                heroName: '米米',
                damage: 90,
                effectiveDamage: 90,
                earnedGold: 62,
                finalGold: 10,
                kills: 2,
                deaths: 0,
                isTarget: false,
                finalBossKill: false,
                relics: [],
              },
            ],
          },
        },
      });
    });

    // Only 1 spinner remains; metrics & relics shown
    expect(screen.getAllByRole('progressbar')).toHaveLength(1);
    expect(screen.getByText('水乡古镇')).toBeInTheDocument();
    expect(screen.getByText('极限')).toBeInTheDocument();
    expect(screen.getByText('胜利')).toBeInTheDocument();
    expect(screen.getByText('145')).toBeInTheDocument();
    expect(screen.getByText('88')).toBeInTheDocument();
    // Relics render as icon-only badges with alt/title tooltip (no inline text clutter)
    expect(screen.getByAltText('幸运星币袋')).toBeInTheDocument();
    expect(screen.getByAltText('重击护腕')).toBeInTheDocument();
    expect(screen.queryByText('幸运星币袋')).toBeNull();
    expect(screen.getByText('米米')).toBeInTheDocument();

    // Second match fails -> retry button triggers retry message
    act(() => {
      dispatchHostMessage({
        type: 'myAccountLookupMatchUpdate',
        payload: {
          lookupId: 1,
          uid: '1234567',
          replayId: '1000000000000002',
          status: 'error',
          error: 'HTTP 404',
        },
      });
    });
    expect(screen.queryAllByRole('progressbar')).toHaveLength(0);
    expect(screen.getByText('HTTP 404')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(posted).toContainEqual({
      type: 'myAccountLookupRetryMatch',
      uid: '1234567',
      replayId: '1000000000000002',
      rank: 2,
      lookupId: 1,
    });

    // Clicking teammate chip initiates lookup for teammate UID
    const teammateBtn = screen.getByRole('button', { name: /米米/ });
    expect(within(teammateBtn).getByText('队友甲')).toBeInTheDocument();
    fireEvent.click(teammateBtn);
    expect(posted).toContainEqual({
      type: 'myAccountLookupPlayer',
      uid: '9000001',
      lookupId: 2,
    });
  });
});
