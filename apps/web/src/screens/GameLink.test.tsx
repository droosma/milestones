// A game link: the page that says first what the game is, and the words of the
// link that the waiting page shows.

import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MyGames, OpenGameItem } from '@milestones/protocol';

import { App } from '../App';
import { createFakePlayerClient, PlayerProvider } from '../data/player';
import { createFakeStatsClient, type StatsClient, StatsProvider } from '../data/stats';

const NO_GAMES: MyGames = {
  open: [],
  finished: [],
  rematches: [],
  friendRequests: [],
  invites: [],
  searches: [],
};

const open: OpenGameItem = {
  gameId: 'g1',
  mode: 'express',
  openedAt: 1,
  opponent: null,
  pace: 'relaxed',
  yourTurn: false,
  endsAt: null,
};

/** The addresses of the sockets the app opened: a socket joins the game. */
let sockets: string[];
let opened: Socket[];
class Socket extends EventTarget {
  readyState = 0;
  constructor(url: string) {
    super();
    sockets.push(url);
    opened.push(this);
  }
  send(): void {}
  close(): void {}
}

function visit(hash: string, games: () => Promise<MyGames> = async () => NO_GAMES): void {
  history.replaceState(null, '', `/${hash}`);
  const stats: StatsClient = {
    ...createFakeStatsClient(),
    games,
    friends: async () => ({ friends: [], requests: [] }),
  };
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={stats}>
        <App />
      </StatsProvider>
    </PlayerProvider>,
  );
}

const invited = () => screen.findByRole('heading', { name: 'You are invited to a game' });

beforeEach(() => {
  sockets = [];
  opened = [];
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal('WebSocket', Socket);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

describe('who opens a game link', () => {
  it('reads first what the game is, and joins with Play', async () => {
    visit('#/game/g1?mode=express&pace=relaxed&race=1');
    await invited();
    expect(screen.getByText('Anytime').parentElement?.textContent).toBe(
      'Milestones · Express · Race · Anytime',
    );
    expect(screen.getByText(/First through all milestones wins/)).toBeDefined();
    expect(sockets).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(sockets).toHaveLength(1));
    expect(sockets[0]).toContain('/api/games/g1');
    expect(window.location.hash).toBe('#/game/g1');
  });

  it('can say no, and does not join', async () => {
    visit('#/game/g1?mode=flip&pace=live');
    await invited();
    expect(screen.getByText('Milestones · Flip')).toBeDefined();
    expect(screen.getByText('Live')).toBeDefined();
    expect(screen.queryByText(/First through/)).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'No thanks' }));
    await screen.findByRole('button', { name: 'Play with friends' });
    expect(sockets).toEqual([]);
  });

  it('joins at once with a link from before the words', async () => {
    visit('#/game/g1');
    await waitFor(() => expect(sockets).toHaveLength(1));
    expect(screen.queryByText('You are invited to a game')).toBeNull();
  });

  it.each<[string, Partial<MyGames>]>([
    ['made the game', { open: [open] }],
    [
      'finished it',
      {
        finished: [
          {
            gameId: 'g1',
            mode: 'express',
            endedAt: 1,
            won: true,
            endReason: 'completed',
            opponent: 'Ben',
            friend: 'friend',
          },
        ],
      },
    ],
  ])('never sees the page as who %s', async (_, lists) => {
    visit('#/game/g1?mode=express', async () => ({ ...NO_GAMES, ...lists }));
    await waitFor(() => expect(sockets).toHaveLength(1));
    expect(screen.queryByText('You are invited to a game')).toBeNull();
    expect(window.location.hash).toBe('#/game/g1');
  });

  it('sees the page also without the list of games', async () => {
    visit('#/game/g1?mode=express', () => Promise.reject(new Error('offline')));
    await invited();
  });
});

describe('the link of the waiting page', () => {
  it('says the mode, the pace and the race of the game', async () => {
    visit('#/game/g1', async () => ({ ...NO_GAMES, open: [{ ...open, race: true }] }));
    await act(async () => {});
    const joined = { type: 'joined', seat: 0, gameId: 'g1', opponentName: null };
    act(() => {
      opened.at(-1)!.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(joined) }));
    });
    expect(
      await screen.findByText(`${location.origin}/#/game/g1?mode=express&pace=relaxed&race=1`),
    ).toBeDefined();
  });

  it('says them for a game just made, before the list has it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ gameId: 'g9' })),
    );
    visit('#/');
    await userEvent.click(await screen.findByRole('button', { name: 'Play with friends' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Share a link' }));
    expect(
      await screen.findByText(`${location.origin}/#/game/g9?mode=express&pace=live`),
    ).toBeDefined();
  });
});
