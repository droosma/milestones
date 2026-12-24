import { cleanup, render, screen, within } from '@testing-library/react';
import type { MyGames } from '@milestones/protocol';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type AccountClient, AccountProvider, createFakeAccountClient } from '../data/account';
import { createFakePlayerClient, PlayerProvider } from '../data/player';
import { createFakeStatsClient, type StatsClient, StatsProvider } from '../data/stats';
import { previewsEnabled } from '../previews';
import { GamesScreen, sceneForMode } from './GamesScreen';

vi.mock('../previews', () => ({ previewsEnabled: vi.fn(() => true) }));

const client = createFakeAccountClient();

function renderGames(
  games: StatsClient['games'] = createFakeStatsClient().games,
  account: AccountClient = createFakeAccountClient(),
): void {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={{ ...createFakeStatsClient(), games }}>
        <AccountProvider client={account}>
          <GamesScreen />
        </AccountProvider>
      </StatsProvider>
    </PlayerProvider>,
  );
}

const DAY_MS = 24 * 60 * 60 * 1000;

const listing = (games: Partial<MyGames>) => async (): Promise<MyGames> => ({
  open: [],
  finished: [],
  rematches: [],
  friendRequests: [],
  invites: [],
  ...games,
});

const finishedGame = (
  overrides: Partial<MyGames['finished'][number]> = {},
): MyGames['finished'][number] => ({
  gameId: 'done',
  mode: 'standard',
  endedAt: Date.now() - DAY_MS,
  won: true,
  endReason: 'completed',
  opponent: 'Mira K.',
  friend: 'none',
  ...overrides,
});

/** The section of the screen by its accessible label. Throws when it is gone. */
function section(name: string): HTMLElement {
  const region = screen.getByRole('region', { name });
  return region;
}

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
  vi.mocked(previewsEnabled).mockReturnValue(true);
});

describe('GamesScreen', () => {
  it('shows the title and the async count of the account games', () => {
    renderGames();

    expect(screen.getByRole('heading', { level: 1, name: 'My games' })).toBeDefined();
    expect(screen.getByText(`${client.asyncGames().length} of 10 async`)).toBeDefined();
  });

  it('splits the async games by whose turn it is', () => {
    renderGames();

    const yourTurn = within(section('Your turn'));
    const waiting = within(section('Waiting for them'));
    for (const game of client.asyncGames()) {
      const target = game.yourTurn ? yourTurn : waiting;
      expect(target.getByText(game.summary)).toBeDefined();
    }
    expect(yourTurn.getAllByRole('button')).toHaveLength(
      client.asyncGames().filter((game) => game.yourTurn).length,
    );
    expect(waiting.getAllByRole('button')).toHaveLength(
      client.asyncGames().filter((game) => !game.yourTurn).length,
    );
  });

  it('moves an accepted invite into "Waiting for them" and removes the invite', async () => {
    const user = userEvent.setup();
    renderGames();
    const invite = client.invites()[0];
    if (invite === undefined) {
      throw new Error('The sample account has one invite');
    }
    expect(section('Invites')).toBeDefined();
    expect(within(section('Waiting for them')).queryByText(invite.from.name)).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Accept' }));

    expect(
      within(section('Waiting for them')).getByText(invite.from.name, { exact: false }),
    ).toBeDefined();
    expect(screen.queryByRole('region', { name: 'Invites' })).toBeNull();
    expect(screen.queryByText(/challenges you/)).toBeNull();
  });

  it('removes a declined invite from the screen', async () => {
    const user = userEvent.setup();
    renderGames();

    await user.click(screen.getByRole('button', { name: 'Decline' }));

    expect(screen.queryByText(/challenges you/)).toBeNull();
    expect(screen.queryByRole('region', { name: 'Invites' })).toBeNull();
    expect(
      within(section('Waiting for them')).queryByText(client.invites()[0]?.from.name ?? ''),
    ).toBeNull();
  });

  it('accepts a live invite without adding an async waiting game', async () => {
    const user = userEvent.setup();
    const sample = client.invites()[0];
    if (sample === undefined) {
      throw new Error('The sample account has one invite');
    }
    const liveClient: AccountClient = {
      ...createFakeAccountClient(),
      invites: () => [{ ...sample, id: 'invite-live', pace: 'live', detail: 'Right now' }],
    };
    renderGames(undefined, liveClient);

    await user.click(screen.getByRole('button', { name: 'Accept' }));

    expect(screen.queryByRole('region', { name: 'Invites' })).toBeNull();
    expect(
      within(section('Waiting for them')).queryByText(sample.from.name, { exact: false }),
    ).toBeNull();
  });

  it('opens a Flip game on the wild-side table scene', async () => {
    const user = userEvent.setup();
    history.replaceState(null, '', '/#/games');
    renderGames();
    const flip = client.asyncGames().find((game) => game.mode === 'flip');
    if (flip === undefined) {
      throw new Error('The sample account has a Flip game');
    }

    await user.click(
      within(section('Your turn')).getByRole('button', {
        name: new RegExp(`${flip.opponent.name} · Flip`),
      }),
    );

    expect(window.location.hash).toBe('#/table?scene=flip-wild');
  });

  it('opens any other game on the standard hand three scene', async () => {
    const user = userEvent.setup();
    history.replaceState(null, '', '/#/games');
    renderGames();
    const standard = client.asyncGames().find((game) => game.mode !== 'flip');
    if (standard === undefined) {
      throw new Error('The sample account has a non-Flip game');
    }

    await user.click(
      within(section('Waiting for them')).getByRole('button', {
        name: new RegExp(
          `${standard.opponent.name} · ${standard.mode === 'express' ? 'Express' : 'Standard'}`,
        ),
      }),
    );

    expect(window.location.hash).toBe('#/table?scene=standard-hand3');
  });

  it('lists each open game with its opponent and mode', async () => {
    renderGames(
      listing({
        open: [
          {
            gameId: 'a',
            mode: 'flip',
            openedAt: 1,
            pace: 'live',
            yourTurn: false,
            endsAt: null,
            opponent: 'Jonas V.',
          },
          {
            gameId: 'b',
            mode: 'express',
            openedAt: 2,
            pace: 'live',
            yourTurn: false,
            endsAt: null,
            opponent: null,
          },
        ],
      }),
    );

    const open = within(await screen.findByRole('region', { name: 'Open' }));
    const [joined, waiting] = open.getAllByRole('button');
    expect(joined?.textContent).toContain('Jonas V.');
    expect(joined?.textContent).toContain('Flip');
    expect(waiting?.textContent).toContain('Waiting for a friend');
    expect(waiting?.textContent).toContain('Express');
    expect(screen.queryByRole('region', { name: 'Finished' })).toBeNull();
    expect(screen.queryByText('No games yet')).toBeNull();
  });

  it('goes to the game on a tap on an open game', async () => {
    const user = userEvent.setup();
    renderGames(
      listing({
        open: [
          {
            gameId: 'abc',
            mode: 'standard',
            openedAt: 1,
            pace: 'live',
            yourTurn: false,
            endsAt: null,
            opponent: null,
          },
        ],
      }),
    );

    await user.click(await screen.findByRole('button', { name: /Waiting for a friend/ }));

    expect(window.location.hash).toBe('#/game/abc');
  });

  it.each([
    [true, 'completed', 'Won against Mira K. · Standard'],
    [false, 'completed', 'Lost against Mira K. · Standard'],
    [true, 'resign', 'Won against Mira K. · Standard · resigned'],
    [false, 'resign', 'Lost against Mira K. · Standard · resigned'],
    [
      true,
      'timeout-forfeit',
      'Won against Mira K. · Standard · Mira did not respond. Mira gets a strike.',
    ],
    [
      false,
      'timeout-forfeit',
      'Lost against Mira K. · Standard · You did not respond in time. You get a strike.',
    ],
    [true, 'abandon', 'Won against Mira K. · Standard · Mira did not respond. Mira gets a strike.'],
    [
      false,
      'abandon',
      'Lost against Mira K. · Standard · You did not respond in time. You get a strike.',
    ],
  ] as const)('shows a finished game (won: %s, %s)', async (won, endReason, text) => {
    renderGames(listing({ finished: [finishedGame({ won, endReason })] }));

    const finished = within(await screen.findByRole('region', { name: 'Finished' }));
    expect(finished.getByRole('listitem').textContent).toBe(`${text}yesterdayAdd friend`);
    expect(screen.queryByRole('region', { name: 'Open' })).toBeNull();
  });

  it('shows a deleted opponent as "Deleted player"', async () => {
    renderGames(listing({ finished: [finishedGame({ opponent: null })] }));

    expect(await screen.findByText(/Won against Deleted player · Standard/)).toBeDefined();
  });

  it('offers to play when there are no games yet', async () => {
    const user = userEvent.setup();
    history.replaceState(null, '', '/#/games');
    renderGames(listing({}));

    expect(await screen.findByText('No games yet')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Play' }));

    expect(window.location.hash).toBe('#/');
  });

  it('says that the games are loading', () => {
    renderGames(() => new Promise(() => {}));

    expect(screen.getByText('Loading your games…')).toBeDefined();
    expect(screen.queryByText('No games yet')).toBeNull();
  });

  it('says so when the games did not load', async () => {
    renderGames(() => Promise.reject(new Error('offline')));

    expect((await screen.findByRole('alert')).textContent).toBe('Your games did not load.');
    expect(screen.queryByText('No games yet')).toBeNull();
  });

  it('loads the games again with "Try again"', async () => {
    const games = vi.fn(listing({})).mockRejectedValueOnce(new Error('offline'));
    renderGames(games);

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('No games yet')).toBeDefined();
  });

  it('has no invites and no async games without previews', async () => {
    vi.mocked(previewsEnabled).mockReturnValue(false);
    renderGames();

    expect(await screen.findByRole('region', { name: 'Open' })).toBeDefined();
    for (const name of ['Your turn', 'Waiting for them', 'Invites']) {
      expect(screen.queryByRole('region', { name })).toBeNull();
    }
    expect(screen.queryByText(/ async$/)).toBeNull();
  });
});

describe('sceneForMode', () => {
  it('maps Flip to the wild side and every other mode to the standard hand', () => {
    expect(sceneForMode('flip')).toBe('flip-wild');
    expect(sceneForMode('standard')).toBe('standard-hand3');
    expect(sceneForMode('express')).toBe('standard-hand3');
  });
});
