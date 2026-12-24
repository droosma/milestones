import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { MyGames } from '@milestones/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { createFakePlayerClient, PlayerProvider, usePlayer } from '../data/player';
import { rememberAsked, rememberOpened } from '../data/rematch';
import { createFakeStatsClient, type StatsClient, StatsProvider } from '../data/stats';
import { GamesScreen } from './GamesScreen';
import { HomeScreen } from './HomeScreen';
import { ProfileScreen } from './ProfileScreen';

const PLAYER = createFakeAccountClient().me().id;

const NONE: MyGames = {
  open: [],
  finished: [],
  rematches: [],
  friendRequests: [],
  invites: [],
  searches: [],
};

const request = (gameId: string, opponent: string): MyGames['rematches'][number] => ({
  gameId,
  mode: 'flip',
  opponent,
  endsAt: Date.now() + 60_000,
});

const asking = (...opponents: string[]): MyGames => ({
  ...NONE,
  rematches: opponents.map((opponent, index) => request(`g${index}`, opponent)),
  friendRequests: [],
  invites: [],
  searches: [],
});

function client(overrides: Partial<StatsClient> = {}): StatsClient {
  return { ...createFakeStatsClient(), games: async () => asking('Ana'), ...overrides };
}

function SignedIn({ children }: { children: React.ReactNode }) {
  return usePlayer().state.status === 'signed-in' ? children : null;
}

/** Lets the pending answers arrive and moves the clock on. */
const pass = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

async function renderScreen(stats: StatsClient, Screen = HomeScreen): Promise<void> {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={stats}>
        <AccountProvider client={createFakeAccountClient()}>
          <SignedIn>
            <Screen />
          </SignedIn>
        </AccountProvider>
      </StatsProvider>
    </PlayerProvider>,
  );
  await pass();
}

function setVisibility(state: DocumentVisibilityState): void {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

const press = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await pass();
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  history.replaceState(null, '', '/');
});

describe('RematchRequests', () => {
  it.each([
    ['Home', HomeScreen],
    ['Games', GamesScreen],
    ['Stats', ProfileScreen],
  ])('shows each request once at the top of %s', async (_, Screen) => {
    const games = vi.fn(async () => asking('Ana', 'Cas'));
    await renderScreen(client({ games }), Screen);

    expect(screen.getAllByText('Ana wants a rematch')).toHaveLength(1);
    expect(screen.getAllByText('Cas wants a rematch')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Play' }).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole('button', { name: 'No thanks' })).toHaveLength(2);
    const region = screen.getByText('Ana wants a rematch').closest('[role="status"]');
    expect(region?.textContent).toContain('Flip');
    expect(region?.parentElement?.firstElementChild).toBe(region);
    expect(games).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['names the pace of a rematch over several days', 'relaxed' as const],
    ['names no pace for a live rematch', undefined],
  ])('%s', async (_, pace) => {
    const games = async (): Promise<MyGames> => ({
      ...NONE,
      rematches: [{ ...request('g0', 'Ana'), ...(pace && { pace }) }],
    });
    await renderScreen(client({ games }));

    expect(screen.getByText('Ana wants a rematch')).toBeDefined();
    expect(screen.queryByText('Over several days') !== null).toBe(pace === 'relaxed');
  });

  it('accepts on Play and opens the new game', async () => {
    const acceptRematch = vi.fn(async () => ({ ok: true as const, gameId: 'next' }));
    await renderScreen(client({ acceptRematch }));

    await press('Play');

    expect(acceptRematch).toHaveBeenCalledWith('g0');
    expect(window.location.hash).toBe('#/game/next');
  });

  it('declines on No thanks and removes the request', async () => {
    const declineRematch = vi.fn(async () => 'declined' as const);
    await renderScreen(client({ declineRematch }));

    await press('No thanks');

    expect(declineRematch).toHaveBeenCalledWith('g0');
    expect(screen.queryByText('Ana wants a rematch')).toBeNull();
    expect(window.location.hash).toBe('');
  });

  it('keeps the request when the decline was not sent', async () => {
    await renderScreen(client({ declineRematch: async () => 'failed' }));

    await press('No thanks');

    expect(screen.getByText('Ana wants a rematch')).toBeDefined();
    expect(screen.getByText('Could not send your answer. Try again.')).toBeDefined();
  });

  it.each([
    [{ reason: 'over' }, 'This rematch request is over'],
    [{ reason: 'player-gone', player: 'opponent' }, 'Ana deleted the account'],
    [{ reason: 'too-many-games', player: 'opponent' }, 'Ana already has 5 open games'],
  ] as const)('says why Play started no game: %o', async (result, text) => {
    await renderScreen(client({ acceptRematch: async () => ({ ok: false, ...result }) }));

    await press('Play');

    expect(screen.getByText(text)).toBeDefined();
    expect(screen.queryByText('Ana wants a rematch')).toBeNull();
    expect(window.location.hash).toBe('');
  });

  it('shows a new request without a reload, and drops an ended one', async () => {
    const games = vi.fn(async () => NONE);
    await renderScreen(client({ games }));
    games.mockResolvedValue(asking('Ana'));

    await pass(10_000);
    expect(screen.getByText('Ana wants a rematch')).toBeDefined();

    games.mockResolvedValue(NONE);
    await pass(10_000);
    expect(screen.queryByText('Ana wants a rematch')).toBeNull();
  });

  it('loads rarely while the page is hidden, and at once when it is back', async () => {
    const games = vi.fn(async () => NONE);
    await renderScreen(client({ games }));

    setVisibility('hidden');
    await pass(29_000);
    expect(games).toHaveBeenCalledTimes(1);
    await pass(31_000);
    expect(games).toHaveBeenCalledTimes(3);

    games.mockResolvedValue(asking('Ana'));
    setVisibility('visible');
    await pass();
    expect(games).toHaveBeenCalledTimes(4);
    expect(screen.getByText('Ana wants a rematch')).toBeDefined();
  });

  it('stops loading when the screen closes', async () => {
    const games = vi.fn(async () => NONE);
    await renderScreen(client({ games }));

    cleanup();
    await pass(60_000);

    expect(games).toHaveBeenCalledTimes(1);
  });

  it('keeps what is shown when a load fails', async () => {
    const games = vi.fn(async () => asking('Ana'));
    await renderScreen(client({ games }), GamesScreen);
    games.mockRejectedValue(new Error('offline'));

    await pass(10_000);

    expect(screen.getByText('Ana wants a rematch')).toBeDefined();
    expect(screen.queryByText('Your games did not load.')).toBeNull();
    expect(screen.queryByText('Loading your games…')).toBeNull();
  });
});

describe('friend requests', () => {
  const befriending: MyGames = { ...NONE, friendRequests: [{ id: 'f1', name: 'Ben' }] };
  const games = async () => befriending;

  it.each([
    ['Home', HomeScreen],
    ['Games', GamesScreen],
    ['Stats', ProfileScreen],
  ])('shows below a rematch request on %s', async (_, Screen) => {
    const both = { ...asking('Ana'), friendRequests: befriending.friendRequests };
    await renderScreen(client({ games: async () => both }), Screen);

    const region = screen.getByText('Ben wants to be friends').closest('[role="status"]');
    expect(region?.textContent).toMatch(/Ana wants a rematch.*Ben wants to be friends/);
    expect(within(region as HTMLElement).getByRole('button', { name: 'Accept' })).toBeDefined();
    expect(screen.getAllByRole('button', { name: 'No thanks' })).toHaveLength(2);
  });

  it('accepts and removes the request', async () => {
    const acceptFriend = vi.fn(async () => ({ ok: true as const }));
    await renderScreen(client({ games, acceptFriend }));

    await press('Accept');

    expect(acceptFriend).toHaveBeenCalledWith('f1');
    expect(screen.queryByText('Ben wants to be friends')).toBeNull();
  });

  it('declines on No thanks and removes the request', async () => {
    const removeFriend = vi.fn(async () => 'removed' as const);
    await renderScreen(client({ games, removeFriend }));

    await press('No thanks');

    expect(removeFriend).toHaveBeenCalledWith('f1');
    expect(screen.queryByText('Ben wants to be friends')).toBeNull();
  });

  it('keeps the request when the decline was not sent', async () => {
    await renderScreen(client({ games, removeFriend: async () => 'failed' }));

    await press('No thanks');

    expect(screen.getByText('Ben wants to be friends')).toBeDefined();
    expect(screen.getByText('Could not send your answer. Try again.')).toBeDefined();
  });

  it.each([
    [{ reason: 'failed' }, 'Could not send your answer. Try again.', true],
    [{ reason: 'over' }, 'This friend request is over', false],
    [
      { reason: 'limit', error: 'too-many-friends', player: 'you' },
      'You already have 100 friends',
      true,
    ],
  ] as const)('says why Accept did not work: %o', async (result, text, stays) => {
    await renderScreen(client({ games, acceptFriend: async () => ({ ok: false, ...result }) }));

    await press('Accept');

    expect(screen.getByText(text)).toBeDefined();
    expect(screen.queryByText('Ben wants to be friends') !== null).toBe(stays);
  });
});

describe('an accepted rematch', () => {
  const accepted: MyGames = {
    rematches: [],
    friendRequests: [],
    invites: [],
    searches: [],
    open: [
      {
        gameId: 'next',
        mode: 'flip',
        openedAt: 2000,
        pace: 'live',
        yourTurn: false,
        endsAt: null,
        opponent: 'Ben',
      },
    ],
    finished: [
      {
        gameId: 'done',
        mode: 'flip',
        endedAt: 1000,
        won: true,
        endReason: 'completed',
        opponent: 'Ben',
        friend: 'none',
      },
    ],
  };

  it('shows to the player who asked, once, and Play opens it', async () => {
    rememberAsked(PLAYER, 'done');
    await renderScreen(client({ games: async () => accepted }));

    expect(screen.getByText('Ben is ready for the rematch')).toBeDefined();
    expect(screen.queryByText('Back to your game with Ben')).toBeNull();
    await press('Play');
    expect(window.location.hash).toBe('#/game/next');
  });

  it.each(['live', 'relaxed'] as const)('names the pace of a ready %s rematch', async (pace) => {
    rememberAsked(PLAYER, 'done');
    const open = accepted.open.map((game) => ({ ...game, pace }));
    await renderScreen(client({ games: async () => ({ ...accepted, open }) }));

    const ready = screen.getByText('Ben is ready for the rematch').closest('[role="status"]');
    expect(ready?.textContent?.includes('Over several days')).toBe(pace === 'relaxed');
  });

  it.each([
    ['the player did not ask', () => {}],
    [
      'the player saw the game',
      () => {
        rememberAsked(PLAYER, 'done');
        rememberOpened(PLAYER, 'next');
      },
    ],
  ])('does not show when %s', async (_, remember) => {
    remember();
    await renderScreen(client({ games: async () => accepted }));

    expect(screen.queryByText('Ben is ready for the rematch')).toBeNull();
    expect(screen.getByText('Back to your game with Ben')).toBeDefined();
  });
});
