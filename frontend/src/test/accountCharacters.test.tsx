import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { dispatchHostMessage } from '@/bridge/host';
import { AccountPage } from '@/features/account/AccountPage';
import { I18nProvider } from '@/i18n/context';
import { useWebViewTestHarness } from './testHostHarness';

describe('AccountPage character win rate display', () => {
  useWebViewTestHarness();

  afterEach(() => {
    cleanup();
  });

  it('renders compact match count and win rate side-by-side and handles edge cases', () => {
    render(
      <I18nProvider>
        <AccountPage />
      </I18nProvider>,
    );

    act(() => {
      dispatchHostMessage({
        type: 'myAccountAvailability',
        payload: {
          consent: true,
          installed: true,
          enabled: true,
          gameFound: true,
          gameRunning: false,
          accounts: ['1744079'],
        },
      });
    });

    act(() => {
      dispatchHostMessage({
        type: 'myAccountPlayer',
        payload: {
          uid: '1744079',
          name: '测试玩家',
          level: 23,
          characters: [
            { id: 102, name: '芬妮', fightCount: 353, winCount: 339, doneCount: 353 },
            { id: 104, name: '星野', fightCount: 5, winCount: 0, doneCount: 5 },
            { id: 115, name: '美咲', fightCount: 0, winCount: 1, doneCount: 1 },
            { id: 105, name: '未参战角色', fightCount: 0, winCount: null, doneCount: null },
          ],
        },
      });
    });

    const charPanel = screen.getByRole('tabpanel', { name: '角色使用' });

    const fenniCard = within(charPanel).getByText('芬妮').closest('article')!;
    expect(within(fenniCard).getByText('353')).toBeInTheDocument();
    expect(within(fenniCard).getByText('96.0%')).toBeInTheDocument();
    expect(within(fenniCard).getByTitle('胜率 96.0% (339/353)')).toBeInTheDocument();

    const zeroWinCard = within(charPanel).getByText('星野').closest('article')!;
    expect(within(zeroWinCard).getByText('5')).toBeInTheDocument();
    expect(within(zeroWinCard).getByText('0.0%')).toBeInTheDocument();

    const misakiCard = within(charPanel).getByText('美咲').closest('article')!;
    expect(within(misakiCard).getByText('1')).toBeInTheDocument();
    expect(within(misakiCard).getByText('100.0%')).toBeInTheDocument();

    const unplayedCard = within(charPanel).getByText('未参战角色').closest('article')!;
    expect(within(unplayedCard).getByText('0')).toBeInTheDocument();
    expect(within(unplayedCard).queryByText(/%/)).not.toBeInTheDocument();

    // Filtering by playedOnly keeps trial-played character (doneCount=1) and hides unplayed
    fireEvent.click(within(charPanel).getByRole('checkbox', { name: '仅有参战记录' }));
    expect(within(charPanel).getByText('美咲')).toBeInTheDocument();
    expect(within(charPanel).queryByText('未参战角色')).not.toBeInTheDocument();
  });
});
