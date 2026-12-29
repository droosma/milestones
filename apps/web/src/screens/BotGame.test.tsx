import { newGame, type PlayerIndex, viewFor } from '@milestones/engine';
import type { MyGames, PlayerStats, ServerMessage } from '@milestones/protocol';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';
import { createFakePlayerClient, PlayerProvider } from '../data/player';
import { createFakeStatsClient, type StatsClient, StatsProvider } from '../data/stats';

class FakeSocket extends EventTarget {
  readyState = 0;
  sent: unknown[] = [];
  constructor(readonly url: string) {
    super();
    sockets.push(this);
  }
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(): void {
    this.readyState = 3;
  }
}

let sockets: FakeSocket[];
const socket = (): FakeSocket => sockets[sockets.length - 1]!;

/** Delivers messages of the server, inside `act`. */
function server(...messages: ServerMessage[]): void {
  act(() => {
    for (const message of messages) {
      socket().dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
    }
  });
}

function join(gameId = 'g1'): void {
  act(() => {
    socket().readyState = 1;
    socket().dispatchEvent(new Event('open'));
  });
  server({ type: 'joined', seat: 0, gameId, opponentName: 'Milo', opponentBot: true });
}

/** The state of a game against the bot, seen by the player. */
const state = (starter: PlayerIndex = 0): ServerMessage => ({
  type: 'state',
  view: viewFor(newGame('express', 'seed', starter), 0),
  seats: [
    { name: 'Alex R.', connected: true },
    { name: 'Milo', connected: true, bot: true },
  ],
  deadline: null,
  seedHash: null,
});

const gameOver = (
  winner: PlayerIndex,
  rematchGameId: string | null = null,
  rematchVotes: [boolean, boolean] = [false, false],
): ServerMessage => ({
  type: 'gameOver',
  winner,
  endReason: 'resign',
  seed: 'seed',
  rematchVotes,
  rematchGameId,
  summary: {
    hands: 1,
    milestones: 0,
    penalty: 0,
    hits: 0,
    blocksPlayed: 0,
    blocksReceived: 0,
    timeouts: 0,
    drops: 0,
    reconnects: 0,
    turnMs: [],
  },
  startedAt: 0,
  endedAt: 0,
  handPenalties: [[0, 20]],
});

const NO_GAMES: MyGames = {
  open: [],
  finished: [],
  rematches: [],
  friendRequests: [],
  invites: [],
  searches: [],
};

const botOpen: MyGames = {
  ...NO_GAMES,
  open: [
    {
      gameId: 'g1',
      mode: 'express',
      openedAt: 1,
      opponent: 'Milo',
      bot: true,
      pace: 'relaxed',
      yourTurn: true,
      level: 'easy',
      endsAt: null,
    },
  ],
};

function renderApp(hash: string, stats: Partial<StatsClient> = {}): void {
  history.replaceState(null, '', hash);
  render(
    <PlayerProvider client={createFakePlayerClient()}>
      <StatsProvider client={{ ...createFakeStatsClient(), games: async () => NO_GAMES, ...stats }}>
        <App />
      </StatsProvider>
    </PlayerProvider>,
  );
}

/** Opens the table of a running game against the bot. */
async function openTable(starter: PlayerIndex = 0, stats: Partial<StatsClient> = {}) {
  renderApp('/#/game/g1', stats);
  await vi.waitFor(() => expect(sockets.length).toBe(1));
  join();
  server(state(starter));
  await screen.findByRole('button', { name: 'Game menu' });
}

beforeEach(() => {
  sockets = [];
  vi.stubGlobal('WebSocket', FakeSocket);
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

describe('Play the bot', () => {
  it('remembers the level, which can be changed there', async () => {
    const user = userEvent.setup();
    const bodies: unknown[] = [];
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
      bodies.push(JSON.parse(init.body as string));
      return new Response('No', { status: 500 });
    });
    renderApp('/');
    const play = () => user.click(screen.getByRole('button', { name: 'Play the bot' }));
    await screen.findByRole('button', { name: 'Play the bot' });
    expect(screen.queryByRole('button', { name: /Bot level/ })).toBeNull();
    await play();
    await user.click(screen.getByRole('button', { name: /^Easy/ }));
    await play();
    expect(screen.queryByRole('dialog')).toBeNull();

    cleanup();
    renderApp('/');
    await user.click(await screen.findByRole('button', { name: 'Bot level: Easy · Change' }));
    await user.click(screen.getByRole('button', { name: /^Hard/ }));
    // A change starts no game.
    expect(bodies).toHaveLength(2);
    await play();

    expect(bodies).toMatchObject([{ level: 'easy' }, { level: 'easy' }, { level: 'hard' }]);
  });

  it('shows the level under the name of the bot', async () => {
    renderApp('/#/game/g1');
    await vi.waitFor(() => expect(sockets.length).toBe(1));
    join();
    const message = state() as Extract<ServerMessage, { type: 'state' }>;
    server({ ...message, seats: [message.seats[0]!, { ...message.seats[1]!, level: 'hard' }] });

    const opponent = await screen.findByRole('region', { name: 'Opponent Milo' });
    expect(opponent.textContent).toContain('Hard · Milestone 1');
  });

  it('starts a game of the selected mode with one tap, without a waiting screen', async () => {
    const user = userEvent.setup();
    const fetch = vi.fn(async () => Response.json({ gameId: 'g1' }, { status: 201 }));
    vi.stubGlobal('fetch', fetch);
    renderApp('/');

    await user.click(await screen.findByRole('button', { name: 'Play the bot' }));
    expect(fetch).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /^Hard/ }));

    expect(fetch).toHaveBeenCalledWith(`${location.origin}/api/games`, {
      signal: expect.any(AbortSignal),
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'express', opponent: 'bot', level: 'hard' }),
    });
    expect(await screen.findByText('Opening your game…')).toBeDefined();
    expect(screen.queryByText('Waiting for your friend')).toBeNull();
    join();
    server(state());
    expect(window.location.hash).toBe('#/game/g1');
    expect(screen.getByRole('region', { name: 'Opponent Milo' })).toBeDefined();
  });

  it.each([
    [
      409,
      'You are at the limit of 5 open games and searches. Finish a game or stop a search first.',
    ],
    [500, 'Could not create the game. Try again.'],
  ])('stays on Home when the start is refused with %s', async (status, text) => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', async () => new Response('No', { status }));
    renderApp('/');

    await user.click(await screen.findByRole('button', { name: 'Play the bot' }));
    await user.click(screen.getByRole('button', { name: /^Normal/ }));

    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect(window.location.hash).toBe('');
    expect(sockets).toEqual([]);
  });

  it.each([
    [0, 'Your turn'],
    [1, 'Their turn'],
  ] as const)('shows no clock when seat %s starts, but "%s"', async (starter, mark) => {
    await openTable(starter);

    const piles = screen.getByRole('region', { name: 'Draw and discard piles' });
    // The mark pulses when your turn comes, as the ring does.
    expect(within(piles).getByText(mark).getAttribute('data-anchor')).toBe('turn');
    const name = starter === 0 ? 'Your turn' : 'Milo is playing';
    expect(within(piles).getByRole('group', { name }).textContent).toBe(mark);
    expect(screen.queryByRole('progressbar', { name: /Turn timer/ })).toBeNull();
    expect(screen.queryByText(/second|take your time|not played|end the game/i)).toBeNull();
    expect(screen.queryByRole('button', { name: 'End game' })).toBeNull();
    const opponent = screen.getByRole('region', { name: 'Opponent Milo' });
    expect(within(opponent).getByRole('img', { name: 'Bot' })).toBeDefined();
  });

  it('can be left from the menu and taken up again from Home', async () => {
    const user = userEvent.setup();
    await openTable(0, { games: async () => botOpen });

    await user.click(screen.getByRole('button', { name: 'Game menu' }));
    expect(screen.getByText('You can leave, your game waits here.')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Home' }));
    await user.click(await screen.findByRole('button', { name: 'Back to your game with Milo' }));

    // The socket is there before the screen of the new game shows.
    expect(await screen.findByText('Opening your game…')).toBeDefined();
    expect(sockets.length).toBe(2);
    join();
    server(state());
    expect(await screen.findByRole('region', { name: 'Opponent Milo' })).toBeDefined();
  });

  it('resigns, and shows the result without Add friend or a strike', async () => {
    const user = userEvent.setup();
    await openTable();

    await user.click(screen.getByRole('button', { name: 'Game menu' }));
    await user.click(screen.getByRole('button', { name: 'Resign' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Resign' }));
    expect(socket().sent).toContainEqual({ type: 'resign' });
    server(gameOver(1));

    expect(screen.getByRole('heading', { name: 'Milo wins' })).toBeDefined();
    expect(screen.getByRole('img', { name: 'Bot' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Add friend' })).toBeNull();
    expect(screen.queryByText(/strike/)).toBeNull();
  });

  it('starts a rematch at once', async () => {
    const user = userEvent.setup();
    await openTable();
    server(gameOver(0));

    await user.click(screen.getByRole('button', { name: 'Rematch Milo' }));
    expect(socket().sent).toContainEqual({ type: 'rematch' });
    server(gameOver(0, 'g2', [true, true]));

    expect(window.location.hash).toBe('#/game/g2');
    // The socket is there before the screen of the new game shows.
    expect(await screen.findByText('Opening your game…')).toBeDefined();
    expect(sockets.length).toBe(2);
  });

  it('is listed in Games with whose turn it is, and without Add friend', async () => {
    renderApp('/#/games', {
      games: async () => ({
        ...botOpen,
        finished: [
          {
            gameId: 'done',
            mode: 'flip',
            endedAt: Date.now(),
            won: true,
            endReason: 'completed',
            opponent: 'Milo',
            friend: 'none',
            bot: true,
            level: 'hard',
          },
        ],
      }),
    });

    const row = await screen.findByRole('button', {
      name: /Milestones · Express · Easy · Your turn/,
    });
    expect(within(row).getByRole('img', { name: 'Bot' })).toBeDefined();
    const finished = screen.getByRole('region', { name: 'Finished' });
    expect(finished.textContent).toContain('Won against Milo · Milestones · Flip · Hard');
    expect(within(finished).queryByRole('button', { name: 'Add friend' })).toBeNull();
  });

  it.each([
    [{ games: 3, wins: 1, losses: 2 }, 'Against the bot: 3 games · 1 win'],
    [{ games: 1, wins: 0, losses: 1 }, 'Against the bot: 1 game · 0 wins'],
    [{ games: 0, wins: 0, losses: 0 }, null],
  ])('counts %o in Stats', async (bot, line) => {
    const sample = (await createFakeStatsClient().stats()) as PlayerStats;
    renderApp('/#/profile', { stats: async () => ({ ...sample, bot }) });
    await screen.findByText('212 games · since March');

    const byLevel = 'Wins by level: Easy 4 · Normal 4 · Hard 1';
    expect(screen.queryByText(/Against the bot/)?.textContent ?? null).toBe(line && line + byLevel);
  });
});
