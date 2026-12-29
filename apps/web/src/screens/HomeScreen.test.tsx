import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import type { MyGames, PlayerStats } from '@milestones/protocol';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { createFakePlayerClient, PlayerProvider, usePlayer } from '../data/player';
import { createFakeStatsClient, StatsProvider } from '../data/stats';
import type { StatsClient } from '../data/stats';
import { HomeScreen } from './HomeScreen';

const FAKE = createFakeStatsClient();

/** A server where the player has no open game, unless `client` says otherwise. */
function statsClient(client: Partial<StatsClient> = {}): StatsClient {
  return {
    ...FAKE,
    games: async () => ({
      open: [],
      finished: [],
      rematches: [],
      friendRequests: [],
      invites: [],
      searches: [],
    }),
    friends: async () => ({ friends: [], requests: [] }),
    ...client,
  };
}

/** Home is only shown to a signed-in player. */
function SignedIn() {
  return usePlayer().state.status === 'signed-in' ? <HomeScreen /> : null;
}

async function renderHome(client: StatsClient = statsClient()): Promise<void> {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={client}>
        <AccountProvider client={createFakeAccountClient()}>
          <SignedIn />
        </AccountProvider>
      </StatsProvider>
    </PlayerProvider>,
  );
  await screen.findByText('Alex R.');
}

/** The player card's values, in order: games, win rate, streak. */
const values = () => screen.getAllByRole('definition').map((value) => value.textContent);

function openGames(...opponents: (string | null)[]): () => Promise<MyGames> {
  return async () => ({
    open: opponents.map((opponent, index) => ({
      gameId: `game-${index + 1}`,
      mode: 'express',
      openedAt: 1,
      pace: 'live',
      yourTurn: false,
      endsAt: null,
      opponent,
    })),
    finished: [],
    rematches: [],
    friendRequests: [],
    invites: [],
    searches: [],
  });
}

/** Sets the size of the window of jsdom, and tells the app. */
function resize(width: number, height: number): void {
  act(() => {
    window.innerWidth = width;
    window.innerHeight = height;
    window.dispatchEvent(new Event('resize'));
  });
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  resize(1024, 768);
  history.replaceState(null, '', '/');
});

describe('HomeScreen', () => {
  // The layout itself is checked in a browser by the two-tab test.
  it.each([
    [360, 640, true],
    [390, 844, false],
  ])('packs closer in a window of %s x %s: %s', async (width, height, short) => {
    resize(width, height);
    await renderHome();
    const home = document.querySelector('[data-short]');
    expect(home !== null).toBe(short);
    expect(screen.getByRole('switch', { name: 'Race' })).toBeDefined();
  });

  it('shows the name, games played, win rate and streak of the player', async () => {
    await renderHome();
    await waitFor(() => {
      expect(values()).toEqual(['212', '58%', 'W3']);
    });
    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual([
      'Games',
      'Win rate',
      'Streak',
    ]);
    expect(screen.queryByText(/Reliable|Rating/)).toBeNull();
  });

  it('shows 0 and no rate or streak for a new player', async () => {
    const sample = (await FAKE.stats()) as PlayerStats;
    await renderHome(
      statsClient({
        stats: async () => ({
          ...sample,
          total: { games: 0, wins: 0, losses: 0 },
          winRate: null,
          streak: null,
        }),
      }),
    );
    await waitFor(() => {
      expect(values()).toEqual(['0', '–', '–']);
    });
  });

  it.each([
    ['load', () => new Promise<never>(() => {})],
    ['fail', () => Promise.reject(new Error('offline'))],
  ])('shows dashes and can start a game while the numbers %s', async (_, reply) => {
    await renderHome(statsClient({ stats: reply, games: reply }));
    expect(values()).toEqual(['–', '–', '–']);
    const start = screen.getByRole('button', { name: 'Play with friends' }) as HTMLButtonElement;
    expect(start.disabled).toBe(false);
  });

  it('shows no open-game banner without an open game', async () => {
    await renderHome();
    await waitFor(() => {
      expect(values()[0]).toBe('212');
    });
    expect(screen.queryByRole('button', { name: /your game|open games/ })).toBeNull();
  });

  it.each([
    ['Ben', 'Back to your game with Ben'],
    [null, 'Back to your game'],
  ])('opens the one open game, with opponent %s', async (opponent, text) => {
    const user = userEvent.setup();
    await renderHome(statsClient({ games: openGames(opponent) }));
    await user.click(await screen.findByRole('button', { name: text }));
    expect(window.location.hash).toBe('#/game/game-1');
    expect(screen.queryByText(/async games/)).toBeNull();
  });

  it.each([
    ['a relaxed game with a person', false, 'Back to your gameMilestones · Express · Anytime'],
    ['a game against the bot', true, 'Back to your game'],
  ])('tags the banner of %s only when it is Anytime', async (_, bot, content) => {
    const games = async (): Promise<MyGames> => {
      const mine = await openGames(null)();
      const change = { pace: 'relaxed' as const, ...(bot && { bot: true as const }) };
      return { ...mine, open: mine.open.map((game) => ({ ...game, ...change })) };
    };
    await renderHome(statsClient({ games }));
    const banner = await screen.findByRole('button', { name: /^Back to your game/ });
    expect(banner.textContent).toBe(content);
  });

  it('opens Games when there are three open games', async () => {
    const user = userEvent.setup();
    await renderHome(statsClient({ games: openGames('Ben', 'Mira', null) }));
    await user.click(await screen.findByRole('button', { name: 'You have 3 open games' }));
    expect(window.location.hash).toBe('#/games');
    expect(screen.queryByText(/async games/)).toBeNull();
  });

  it('opens with Milestones and Express, and then with what was chosen last', async () => {
    const user = userEvent.setup();
    const express = () => screen.getByRole<HTMLInputElement>('radio', { name: /^Express/ });
    await renderHome();
    expect(express().checked).toBe(true);
    await user.click(screen.getByRole('radio', { name: /^Flip/ }));
    await user.click(screen.getByRole('button', { name: /^Pile-up/ }));
    cleanup();

    await renderHome();
    expect(screen.queryByRole('radio')).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Milestones/ }));
    expect(screen.getByRole<HTMLInputElement>('radio', { name: /^Flip/ }).checked).toBe(true);
  });

  it('asks about the chosen version on Find an opponent', async () => {
    const user = userEvent.setup();
    await renderHome();
    await user.click(screen.getByRole('radio', { name: /^Standard/ }));
    await user.click(screen.getByRole('button', { name: 'Find an opponent' }));
    expect(screen.getByRole('dialog').textContent).toContain(
      'wants to play Milestones · Standard now too',
    );
  });

  it('opens the buddies screen from the challenge button', async () => {
    const user = userEvent.setup();
    await renderHome();
    await user.click(screen.getByRole('button', { name: 'Challenge a buddy' }));
    expect(window.location.hash).toBe('#/buddies');
  });
});

describe.each([
  { layout: 'phone', width: 390, height: 844, modesFirst: true },
  { layout: 'wide', width: 1440, height: 900, modesFirst: false },
])('Home in the $layout layout', ({ width, height, modesFirst }) => {
  it('puts the games in the page where they show', async () => {
    resize(width, height);
    await renderHome();

    const buttons = screen.getAllByRole('button');
    const friend = buttons.indexOf(screen.getByRole('button', { name: 'Play with friends' }));
    for (const name of [/^Milestones/, /^Pile-up/]) {
      const game = buttons.indexOf(screen.getByRole('button', { name }));
      expect(game < friend).toBe(modesFirst);
    }
  });
});
