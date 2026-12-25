import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FinishedGameItem, MyGames } from '@milestones/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import type { AskResult } from '../data/friends';
import { createFakeGameClient } from '../data/game';
import { createFakePlayerClient, PlayerProvider, usePlayer } from '../data/player';
import { createFakeStatsClient, type StatsClient, StatsProvider } from '../data/stats';
import { AddFriend } from './AddFriend';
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
  invites: [],
  searches: [],
});

function SignedIn({ children }: { children: React.ReactNode }) {
  const { state } = usePlayer();
  if (state.status === 'signed-out') return <p>Signed out</p>;
  return state.status === 'signed-in' ? children : null;
}

async function renderIn(screenUnderTest: React.ReactNode, stats: Partial<StatsClient>) {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={{ ...createFakeStatsClient(), ...stats }}>
        <AccountProvider client={createFakeAccountClient()}>
          <SignedIn>{screenUnderTest}</SignedIn>
        </AccountProvider>
      </StatsProvider>
    </PlayerProvider>,
  );
  // The player and then the games arrive, however busy the machine is.
  await act(async () => {});
  await act(async () => {});
}

const SCREENS = [
  ['the result', () => <ResultView client={createFakeGameClient('standard-win')} gameId="done" />],
  ['Games', () => <GamesScreen />],
] as const;

const addButton = () => screen.findByRole('button', { name: 'Add friend' });

describe.each(SCREENS)('Add friend on %s', (_, Screen) => {
  const show = (stats: Partial<StatsClient> = {}, item = game()) =>
    renderIn(<Screen />, { games: async () => gamesWith(item), ...stats });

  it.each([
    ['asked', 'Request sent'],
    ['friend', 'Friends'],
  ] as const)('shows %s in place of the button', async (friend, text) => {
    await show({}, game({ friend }));

    expect(await screen.findByText(text, { selector: 'p' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Add friend' })).toBeNull();
  });

  it.each([
    ['asked', 'Request sent'],
    ['friend', 'Friends'],
  ] as const)('asks on a tap and shows the answer %s', async (friend, text) => {
    const askFriend = vi.fn(async () => ({ ok: true as const, friend }));
    await show({ askFriend });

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
    await show({ askFriend: async () => result });

    await userEvent.click(await addButton());

    expect(await screen.findByText(text, { exact: false })).toBeDefined();
  });

  it('signs out when the session has ended', async () => {
    await show({ askFriend: async () => ({ ok: false, reason: 'signed-out' }) });

    await userEvent.click(await addButton());

    expect(await screen.findByText('Signed out')).toBeDefined();
  });
});

describe('Add friend that comes back', () => {
  const shown = (client: StatsClient, seat?: number) => (
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={client}>
        <AddFriend gameId="done" seat={seat} status="none" opponent="Ben" />
      </StatsProvider>
    </PlayerProvider>
  );

  it.each([
    ['none', 'Add Ben', 'button'],
    ['asked', 'Request sent', 'paragraph'],
    ['friend', 'Friends', 'paragraph'],
  ] as const)('shows of a group what the server says: %s', async (friend, text, role) => {
    const friendStatus = vi.fn(async () => friend);
    render(shown({ ...createFakeStatsClient(), friendStatus }, 2));

    const found = await screen.findByText(text);

    expect(found.tagName).toBe(role === 'button' ? 'BUTTON' : 'P');
    expect(friendStatus).toHaveBeenCalledWith('done', 2);
  });

  it('shows of a game of two the newer status, not the answer to an earlier tap', async () => {
    const client = createFakeStatsClient();
    const first = render(shown(client));
    await userEvent.click(await addButton());
    await screen.findByText('Request sent');
    first.unmount();

    render(shown(client));

    expect(await addButton()).toBeDefined();
    expect(screen.queryByText('Request sent')).toBeNull();
  });
});

describe('Add friend after a failed ask', () => {
  it.each(['asked', 'friend'] as const)(
    'drops the message once a refresh says %s',
    async (status) => {
      const client = {
        ...createFakeStatsClient(),
        askFriend: async () => ({ ok: false as const, reason: 'failed' as const }),
      };
      const view = (friend: 'none' | typeof status) => (
        <PlayerProvider client={createFakePlayerClient()}>
          <StatsProvider client={client}>
            <AddFriend gameId="done" status={friend} opponent="Ben" />
          </StatsProvider>
        </PlayerProvider>
      );
      const { rerender } = render(view('none'));
      await userEvent.click(await addButton());
      expect(await screen.findByText(/Could not send/)).toBeDefined();

      rerender(view(status));

      expect(screen.queryByText(/Could not send/)).toBeNull();
    },
  );
});

describe('Add friend with a deleted opponent', () => {
  it.each(SCREENS)('is not offered on %s', async (_, Screen) => {
    const games = vi.fn(async () => gamesWith(game({ opponent: null })));
    await renderIn(<Screen />, { games });

    expect(games).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Add friend' })).toBeNull();
  });
});
