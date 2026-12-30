import { cleanup, render, screen, within } from '@testing-library/react';
import type { MyGames } from '@milestones/protocol';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AccountProvider, createFakeAccountClient } from '../data/account';
import { createFakePlayerClient, PlayerProvider } from '../data/player';
import { createFakeStatsClient, type StatsClient, StatsProvider } from '../data/stats';
import { GamesScreen } from './GamesScreen';

function renderGames(
  games: StatsClient['games'] = createFakeStatsClient().games,
  endInvite: StatsClient['endInvite'] = createFakeStatsClient().endInvite,
): void {
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={{ ...createFakeStatsClient(), games, endInvite }}>
        <AccountProvider client={createFakeAccountClient()}>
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
  searches: [],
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

afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
});

describe('GamesScreen', () => {
  it('shows the title', () => {
    renderGames();

    expect(screen.getByRole('heading', { level: 1, name: 'My games' })).toBeDefined();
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
    expect(joined?.textContent).toContain('Milestones · Flip');
    expect(waiting?.textContent).toContain('Waiting for a friend');
    expect(waiting?.textContent).toContain('Milestones · Express');
    expect(screen.queryByRole('region', { name: 'Finished' })).toBeNull();
    expect(screen.queryByText('No games yet')).toBeNull();
  });

  it('names a game of Step-up', async () => {
    const item = { openedAt: 1, yourTurn: false, endsAt: null, opponent: 'Jonas V.' };
    renderGames(listing({ open: [{ ...item, gameId: 'a', mode: 'stepup', pace: 'live' }] }));

    const open = within(await screen.findByRole('region', { name: 'Open' }));
    expect(open.getByRole('button').textContent).toContain('Step-up');
  });

  it('names the pace of a game over several days, not of a live one', async () => {
    const item = { openedAt: 1, yourTurn: false, endsAt: null };
    renderGames(
      listing({
        open: [
          { ...item, gameId: 'a', mode: 'express', pace: 'relaxed', opponent: 'Ben' },
          { ...item, gameId: 'b', mode: 'flip', pace: 'live', opponent: 'Cas' },
        ],
      }),
    );

    const waiting = within(await screen.findByRole('region', { name: 'Waiting' }));
    expect(waiting.getByRole('button').textContent).toContain('Milestones · Express · Anytime');
    const live = within(screen.getByRole('region', { name: 'Open' }));
    expect(live.getByRole('button').textContent).not.toContain('Anytime');
  });

  it('tags a finished Anytime game, not a live one', async () => {
    const item = {
      endedAt: 1,
      won: true,
      endReason: 'completed' as const,
      friend: 'friend' as const,
    };
    renderGames(
      listing({
        finished: [
          { ...item, gameId: 'a', mode: 'express', opponent: 'Ben', pace: 'relaxed' },
          { ...item, gameId: 'b', mode: 'flip', opponent: 'Cas' },
        ],
      }),
    );

    const finished = within(await screen.findByRole('region', { name: 'Finished' }));
    const [anytime, live] = finished.getAllByRole('listitem');
    expect(anytime!.textContent).toContain('Ben · Milestones · Express · Anytime');
    expect(live!.textContent).toContain('Cas · Milestones · Flip');
    expect(live!.textContent).not.toContain('Anytime');
  });

  const byLink = {
    gameId: 'link',
    mode: 'express' as const,
    openedAt: 1,
    pace: 'relaxed' as const,
    waits: 'link' as const,
    yourTurn: false,
    endsAt: null,
    opponent: null,
  };

  it('offers Stop for a link and Cancel for an invite, in both lists', async () => {
    renderGames(
      listing({
        open: [
          byLink,
          { ...byLink, gameId: 'live', pace: 'live' },
          { ...byLink, gameId: 'invite', waits: 'invite' },
          { ...byLink, gameId: 'joined', waits: undefined },
        ],
      }),
    );

    const waiting = within(await screen.findByRole('region', { name: 'Waiting' }));
    expect(waiting.getAllByRole('button', { name: 'Stop' })).toHaveLength(1);
    expect(waiting.getAllByRole('button', { name: 'Cancel' })).toHaveLength(1);
    const live = within(screen.getByRole('region', { name: 'Open' }));
    expect(live.getAllByRole('button', { name: 'Stop' })).toHaveLength(1);
  });

  it('cancels an invite without a question', async () => {
    const user = userEvent.setup();
    const endInvite = vi.fn(async () => 'ended' as const);
    renderGames(listing({ open: [{ ...byLink, waits: 'invite' }] }), endInvite);

    await user.click(await screen.findByRole('button', { name: 'Cancel' }));

    expect(endInvite).toHaveBeenCalledWith('link');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each(['ended', 'gone'] as const)(
    'stops a game by link after asking once, and loads the games again: %s',
    async (result) => {
      const user = userEvent.setup();
      let open = [byLink];
      const endInvite = vi.fn(async () => {
        open = [];
        return result;
      });
      renderGames(async () => listing({ open })(), endInvite);

      await user.click(await screen.findByRole('button', { name: 'Stop' }));
      expect(screen.getByRole('dialog').textContent).toContain(
        'Stop this game? The link no longer works.',
      );
      expect(endInvite).not.toHaveBeenCalled();
      await user.click(screen.getByRole('button', { name: 'Stop game' }));

      expect(endInvite).toHaveBeenCalledWith('link');
      expect(await screen.findByText('No games yet')).toBeDefined();
    },
  );

  it('keeps the row and says so when stopping fails', async () => {
    const user = userEvent.setup();
    renderGames(listing({ open: [byLink] }), async () => 'failed');

    await user.click(await screen.findByRole('button', { name: 'Stop' }));
    await user.click(screen.getByRole('button', { name: 'Stop game' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Could not stop the game. Try again.',
    );
    expect(screen.getByRole('button', { name: 'Stop' })).toBeDefined();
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
    [true, 'completed', 'Won against Mira K. · Milestones · Standard'],
    [false, 'completed', 'Lost against Mira K. · Milestones · Standard'],
    [true, 'resign', 'Won against Mira K. · Milestones · Standard · resigned'],
    [false, 'resign', 'Lost against Mira K. · Milestones · Standard · resigned'],
    [
      true,
      'timeout-forfeit',
      'Won against Mira K. · Milestones · Standard · Mira did not respond. Mira gets a strike.',
    ],
    [
      false,
      'timeout-forfeit',
      'Lost against Mira K. · Milestones · Standard · You did not respond in time. You get a strike.',
    ],
    [
      true,
      'abandon',
      'Won against Mira K. · Milestones · Standard · Mira did not respond. Mira gets a strike.',
    ],
    [
      false,
      'abandon',
      'Lost against Mira K. · Milestones · Standard · You did not respond in time. You get a strike.',
    ],
  ] as const)('shows a finished game (won: %s, %s)', async (won, endReason, text) => {
    renderGames(listing({ finished: [finishedGame({ won, endReason })] }));

    const finished = within(await screen.findByRole('region', { name: 'Finished' }));
    expect(finished.getByRole('listitem').textContent).toBe(`${text}yesterdayAdd friend`);
    expect(screen.queryByRole('region', { name: 'Open' })).toBeNull();
  });

  it('shows a deleted opponent as "Deleted player"', async () => {
    renderGames(listing({ finished: [finishedGame({ opponent: null })] }));

    expect(
      await screen.findByText(/Won against Deleted player · Milestones · Standard/),
    ).toBeDefined();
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
});
