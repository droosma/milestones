import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FinishedGameItem, MyGames } from '@milestones/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import type { AskResult } from '../data/friends';
import { createFakeGameClient } from '../data/game';
import { createFakePlayerClient, PlayerProvider, usePlayer } from '../data/player';
import { createFakeStatsClient, type StatsClient, StatsProvider } from '../data/stats';
import { GamesScreen } from './GamesScreen';
import { ResultView } from './ResultScreen';

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
});

const game = (overrides: Partial<FinishedGameItem> = {}): FinishedGameItem => ({
  gameId: 'done',
  mode: 'flip',
  endedAt: 1000,
  won: true,
  endReason: 'completed',
  opponent: 'Ben',
  friend: 'none',
  ...overrides,
});

const gamesWith = (...finished: FinishedGameItem[]): MyGames => ({
  open: [],
  finished,
  rematches: [],
  friendRequests: [],
});

function SignedIn({ children }: { children: React.ReactNode }) {
  const { state } = usePlayer();
  if (state.status === 'signed-out') return <p>Signed out</p>;
  return state.status === 'signed-in' ? children : null;
}

function renderIn(screenUnderTest: React.ReactNode, stats: Partial<StatsClient>) {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={{ ...createFakeStatsClient(), ...stats }}>
        <AccountProvider client={createFakeAccountClient()}>
          <SignedIn>{screenUnderTest}</SignedIn>
        </AccountProvider>
      </StatsProvider>
    </PlayerProvider>,
  );
}

const SCREENS = [
  ['the result', () => <ResultView client={createFakeGameClient('standard-win')} gameId="done" />],
  ['Games', () => <GamesScreen />],
] as const;

const addButton = () => screen.findByRole('button', { name: 'Add friend' });

describe.each(SCREENS)('Add friend on %s', (_, Screen) => {
  const show = (stats: Partial<StatsClient> = {}, item = game()) => {
    renderIn(<Screen />, { games: async () => gamesWith(item), ...stats });
  };

  it.each([
    ['asked', 'Request sent'],
    ['friend', 'Friends'],
  ] as const)('shows %s in place of the button', async (friend, text) => {
    show({}, game({ friend }));

    expect(await screen.findByText(text, { selector: 'p' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Add friend' })).toBeNull();
  });

  it.each([
    ['asked', 'Request sent'],
    ['friend', 'Friends'],
  ] as const)('asks on a tap and shows the answer %s', async (friend, text) => {
    const askFriend = vi.fn(async () => ({ ok: true as const, friend }));
    show({ askFriend });

    await userEvent.click(await addButton());

    expect(askFriend).toHaveBeenCalledWith('done');
    expect(await screen.findByText(text, { selector: 'p' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Add friend' })).toBeNull();
  });

  it.each<[Extract<AskResult, { ok: false }>, string]>([
    [{ ok: false, reason: 'failed' }, 'Could not send your request. Try again.'],
    [
      { ok: false, reason: 'limit', error: 'too-many-friends', player: 'you' },
      'You already have 100 friends',
    ],
    [
      { ok: false, reason: 'limit', error: 'too-many-requests', player: 'opponent' },
      'already has 100 open requests',
    ],
    [{ ok: false, reason: 'player-gone' }, 'deleted the account'],
  ])('says why nothing was sent: %o', async (result, text) => {
    show({ askFriend: async () => result });

    await userEvent.click(await addButton());

    expect(await screen.findByText(text, { exact: false })).toBeDefined();
  });

  it('signs out when the session has ended', async () => {
    show({ askFriend: async () => ({ ok: false, reason: 'signed-out' }) });

    await userEvent.click(await addButton());

    expect(await screen.findByText('Signed out')).toBeDefined();
  });
});

describe('Add friend with a deleted opponent', () => {
  it.each(SCREENS)('is not offered on %s', async (_, Screen) => {
    const games = vi.fn(async () => gamesWith(game({ opponent: null })));
    renderIn(<Screen />, { games });

    await vi.waitFor(() => {
      expect(games).toHaveBeenCalled();
    });
    expect(screen.queryByRole('button', { name: 'Add friend' })).toBeNull();
  });
});
