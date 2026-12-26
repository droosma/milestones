import { readFileSync } from 'node:fs';
import { dirname, join as joinPath } from 'node:path';
import { fileURLToPath } from 'node:url';

import { newGame, viewFor } from '@milestones/engine';
import type { ServerMessage } from '@milestones/protocol';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';
import { closeTurnNotification } from '../data/push';
import { rememberFound } from '../data/found';
import { createFakePlayerClient, PlayerProvider } from '../data/player';
import { createFakeStatsClient, type StatsClient, StatsProvider } from '../data/stats';
import { GameScreen } from './GameScreen';

vi.mock('../data/push', async (actual) => ({
  ...(await actual<typeof import('../data/push')>()),
  closeTurnNotification: vi.fn(async () => {}),
}));

class FakeSocket extends EventTarget {
  readyState = 0;
  sent: unknown[] = [];
  constructor(readonly url: string) {
    super();
  }
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(): void {
    this.readyState = 3;
  }
  open(): void {
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
  }
  receive(message: ServerMessage): void {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
  }
}

let sockets: FakeSocket[];
const socket = (): FakeSocket => sockets[sockets.length - 1]!;
const factory = (url: string): WebSocket => {
  sockets.push(new FakeSocket(url));
  return socket() as unknown as WebSocket;
};

const dealt = viewFor(newGame('standard', 'seed', 0), 0);
const seat = { name: 'Ana', connected: true };
const state: ServerMessage = {
  type: 'state',
  view: dealt,
  seats: [seat, { ...seat, name: 'Ben' }],
  deadline: null,
  seedHash: null,
};
const gameOver = (
  rematchGameId: string | null,
  rematchVotes: [boolean, boolean] = [false, false],
): ServerMessage => ({
  type: 'gameOver',
  winner: 0,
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

/** The text of the live regions of the screen; the empty ones add nothing. */
const statusText = () =>
  screen
    .getAllByRole('status')
    .map((region) => region.textContent)
    .join('');

function renderInPlayer(element: ReactElement, stats: Partial<StatsClient> = {}) {
  return render(element, {
    wrapper: ({ children }) => (
      <PlayerProvider client={createFakePlayerClient()}>
        <StatsProvider client={{ ...createFakeStatsClient(), ...stats }}>{children}</StatsProvider>
      </PlayerProvider>
    ),
  });
}

/** Delivers messages of the server, inside `act`. */
function server(...messages: ServerMessage[]): void {
  act(() => {
    for (const message of messages) {
      socket().receive(message);
    }
  });
}

function join(opponentName: string | null = null): void {
  act(() => {
    socket().open();
  });
  server({ type: 'joined', seat: 0, gameId: 'g1', opponentName });
}

beforeEach(() => {
  sockets = [];
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  history.replaceState(null, '', '/');
});

describe('Play with friends', () => {
  it('stretches the waiting screen to the frame, so its content is centered', () => {
    // jsdom computes no layout, so the test reads the stylesheet: a
    // percentage height does not resolve inside AppFrame's flex column.
    const css = readFileSync(
      joinPath(dirname(fileURLToPath(import.meta.url)), 'GameScreen.module.css'),
      'utf8',
    );

    expect(/\.screen \{[^}]*\}/.exec(css)?.[0]).toContain('flex: 1;');
  });

  it.each([
    [201, null],
    [
      409,
      'You are at the limit of 5 open games and searches. Finish a game or stop a search first.',
    ],
    [500, 'Could not create the game. Try again.'],
    ['a network error', 'No connection. Could not create the game. Try again.'],
  ])('posts only the mode and handles %s', async (status, text) => {
    const user = userEvent.setup();
    const fetch = vi.fn(async () => {
      if (typeof status !== 'number') {
        throw new TypeError('Failed to fetch');
      }
      return Response.json({ gameId: 'g1' }, { status });
    });
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('WebSocket', FakeSocket);
    render(
      <PlayerProvider client={createFakePlayerClient()}>
        <StatsProvider
          client={{
            ...createFakeStatsClient(),
            friends: async () => ({ friends: [], requests: [] }),
          }}
        >
          <App />
        </StatsProvider>
      </PlayerProvider>,
    );

    await user.click(await screen.findByRole('button', { name: 'Play with friends' }));
    await user.click(await screen.findByRole('button', { name: 'Share a link' }));
    expect(fetch).toHaveBeenCalledWith(`${location.origin}/api/games`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'express' }),
      signal: expect.any(AbortSignal),
    });
    if (text === null) {
      await screen.findByRole('heading', { name: 'Waiting for your friend' });
      expect(window.location.hash).toBe('#/game/g1');
    } else {
      expect((await screen.findByRole('alert')).textContent).toBe(text);
      expect(window.location.hash).toBe('');
    }
    expect(localStorage.length).toBe(0);
    // Only what the link of a new game says about it.
    expect(Object.keys(sessionStorage)).toEqual(text === null ? ['milestones.link.g1'] : []);
  });
});

describe('before the table', () => {
  const page = () => document.body.textContent;
  const show = () =>
    renderInPlayer(<GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />);

  it.each([
    ['a found game', 'Ben', 'You play Ben'],
    ['a game found at once, without a name', '', 'Opening your game…'],
    ['any other game', null, 'Opening your game…'],
  ])('never shows a link for %s before the server answers', (_, found, text) => {
    if (found !== null) rememberFound('g1', found);
    show();
    expect(page()).toContain(text);
    expect(page()).not.toMatch(/friend|#\/game|Copy/);
  });

  it('names whom an Anytime search found once the server says it', () => {
    rememberFound('g1', '');
    vi.useFakeTimers();
    show();
    join('Ben');
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByRole('heading').textContent).toBe('You play Ben');
    expect(page()).toContain('Waiting for Ben…');
    expect(page()).not.toMatch(/friend|#\/game|Copy/);
  });

  it('asks the one who shares a link to send it, once the server answers', () => {
    show();
    join();
    expect(screen.getByRole('heading').textContent).toBe('Waiting for your friend');
    expect(page()).toContain('#/game/g1');
  });
});

describe('GameScreen', () => {
  it('joins with the name of the account and asks for none', () => {
    renderInPlayer(<GameScreen gameId="g1" playerId="p1" name="Ben" socketFactory={factory} />);
    act(() => {
      socket().open();
    });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(socket().sent).toEqual([{ type: 'join' }]);
  });

  it('closes the turn notification of the game only while the page is visible', () => {
    const close = vi.mocked(closeTurnNotification);
    close.mockClear();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    renderInPlayer(<GameScreen gameId="g1" playerId="p1" name="Ben" socketFactory={factory} />);
    const change = () => {
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
    };
    change();
    expect(close).not.toHaveBeenCalled();

    visibility.mockReturnValue('visible');
    change();
    expect(close).toHaveBeenCalledExactlyOnceWith('g1');

    cleanup();
    renderInPlayer(<GameScreen gameId="g2" playerId="p1" name="Ben" socketFactory={factory} />);
    expect(close).toHaveBeenLastCalledWith('g2');
    visibility.mockRestore();
  });

  it('shows the link while waiting and Copy writes it to the clipboard', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    renderInPlayer(<GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />);
    join();

    const link = `${location.origin}${location.pathname}#/game/g1`;
    expect(screen.getByText(link)).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Copy' }));

    expect(writeText).toHaveBeenCalledWith(link);
    expect(statusText()).toBe('Link copied');
  });

  it('tells the friend whom the game waits for, until the deal', () => {
    renderInPlayer(<GameScreen gameId="g1" playerId="p1" name="Ben" socketFactory={factory} />);
    join('Ana');

    expect(screen.getByRole('heading', { name: 'Waiting for Ana' })).toBeDefined();
    expect(screen.getByText('The game starts when Ana is back.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
    expect(screen.queryByText(/Send them this link/)).toBeNull();

    server(state);
    expect(screen.queryByRole('heading', { name: 'Waiting for Ana' })).toBeNull();
  });

  it('shows why a game cannot be joined', () => {
    renderInPlayer(<GameScreen gameId="g1" playerId="p1" name="Cai" socketFactory={factory} />);
    act(() => {
      socket().open();
    });
    server({ type: 'error', code: 'room-full', message: 'This game already has two players' });

    expect(screen.getByRole('alert').textContent).toBe('This game already has two players');
    expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
  });

  it('renders the table after the deal, with the lay-down sheet on the same route', async () => {
    const user = userEvent.setup();
    renderInPlayer(<GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />);
    join();
    server(state);

    expect(screen.getByRole('heading', { level: 1, name: 'Standard · Hand 1' })).toBeDefined();
    await user.click(screen.getByRole('button', { name: /^Draw pile/ }));
    expect(socket().sent).toContainEqual({ type: 'draw', source: 'pile' });

    server({ ...state, view: { ...dealt, step: 'play' } });
    await user.click(screen.getByRole('button', { name: 'Lay down' }));
    expect(screen.getByRole('dialog', { name: 'Lay down milestone 1' })).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.location.hash).toBe('');
  });

  it('shows the result, sends rematch and follows the rematch game', async () => {
    const user = userEvent.setup();
    renderInPlayer(<GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />);
    join();
    server(state, gameOver(null));

    expect(screen.getByRole('heading', { level: 1, name: 'You win!' })).toBeDefined();
    expect(screen.queryByRole('region', { name: 'Rating' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Key stats' }).textContent).toBe(
      'Avg turn–Milestones0Hits0Blocks played0',
    );
    await user.click(screen.getByRole('button', { name: 'Rematch Ben' }));
    expect(socket().sent).toContainEqual({ type: 'rematch' });
    server(gameOver(null, [true, false]));
    expect(screen.getByRole('button', { name: 'Waiting for Ben…' })).toBeDefined();

    const entries = history.length;
    server(gameOver('g2', [true, true]));
    // Back must not reopen the old game, which would redirect forward again.
    expect(history.length).toBe(entries);
    expect(window.location.hash).toBe('#/game/g2');
    // The sign-in cookie takes the seat: no seat key is kept.
    expect(Object.keys(sessionStorage)).toEqual(['milestones.progress.g1']);
  });

  it.each<[string, Partial<StatsClient>]>([
    ['the finished games do not list it', {}],
    ['the games did not load', { games: () => Promise.reject(new Error('offline')) }],
  ])('offers Add friend after the game when %s', async (_, stats) => {
    const user = userEvent.setup();
    const askFriend = vi.fn(async () => ({ ok: true as const, friend: 'asked' as const }));
    renderInPlayer(<GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />, {
      ...stats,
      askFriend,
    });
    join();
    server(state, gameOver(null));

    await user.click(await screen.findByRole('button', { name: 'Add friend' }));

    expect(askFriend).toHaveBeenCalledWith('g1');
  });

  it('says that the opponent asked for a rematch, also after a rejoin', () => {
    renderInPlayer(<GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />);
    join();
    server(state, gameOver(null, [false, true]));

    expect(statusText()).toBe('Ben asks for a rematch');
    const rematch = screen.getByRole<HTMLButtonElement>('button', { name: 'Rematch Ben' });
    expect(rematch.disabled).toBe(false);
  });

  it('shows after a rejoin that the opponent has not answered', () => {
    renderInPlayer(<GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />);
    join();
    server(state, gameOver(null, [true, false]));

    const waiting = screen.getByRole<HTMLButtonElement>('button', { name: 'Waiting for Ben…' });
    expect(waiting.disabled).toBe(true);
    expect(statusText()).toBe('Ben sees your request when they open Milestones');
  });

  it('frees Rematch when the server ends a request without an answer', () => {
    renderInPlayer(<GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />);
    join();
    server(state, gameOver(null, [true, false]));
    server(gameOver(null, [false, false]));

    const rematch = screen.getByRole<HTMLButtonElement>('button', { name: 'Rematch Ben' });
    expect(rematch.disabled).toBe(false);
    expect(statusText()).toBe('');
  });

  it('remembers the game it asked a rematch of and the games it saw dealt', async () => {
    renderInPlayer(<GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />);
    await act(async () => {}); // the player loads
    join();
    server(state, gameOver(null, [true, false]));

    const stored = Object.keys(localStorage).filter((key) => key.startsWith('milestones.rematch.'));
    expect(stored).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(stored[0]!)!)).toMatchObject({
      asked: [{ gameId: 'g1' }],
      opened: ['g1'],
    });
  });

  it('lets a player retry when both asked and no rematch opened', () => {
    renderInPlayer(<GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />);
    join();
    server(state, gameOver(null, [true, true]));

    const rematch = screen.getByRole<HTMLButtonElement>('button', { name: 'Rematch Ben' });
    expect(rematch.disabled).toBe(false);
  });

  it('shows both rows of two friends with the same name, after one hand', () => {
    const error = vi.spyOn(console, 'error');
    renderInPlayer(<GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />);
    join();
    server({ ...state, seats: [seat, seat], view: { ...dealt, handNumber: 2 } }, gameOver(null));

    expect(screen.getAllByText('Ana')).toHaveLength(2);
    expect(screen.getByText(/· 1 hand ·/)).toBeDefined();
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('disables Rematch on the result screen while the connection is down', () => {
    vi.useFakeTimers();
    renderInPlayer(<GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />);
    join();
    server(state, gameOver(null));
    const rematch = screen.getByRole<HTMLButtonElement>('button', { name: 'Rematch Ben' });

    act(() => {
      socket().dispatchEvent(new CloseEvent('close'));
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(rematch.disabled).toBe(true);
    expect(sockets).toHaveLength(2);
    join();
    expect(rematch.disabled).toBe(false);
  });
});

describe('the rematch of a group', () => {
  const three: ServerMessage = {
    ...state,
    view: viewFor(newGame('express', 'seed', 0, { players: 3 }), 0),
    seats: [seat, { ...seat, name: 'Ben' }, { ...seat, name: 'Cy' }],
  };
  const over = (rematchGameId: string | null, youAsked: boolean): ServerMessage => ({
    ...(gameOver(null) as Extract<ServerMessage, { type: 'gameOver' }>),
    rematchVotes: [youAsked, false, true],
    rematchGameId,
    handPenalties: [[0, 20, 20]],
    places: [1, 2, 2],
  });
  const show = () => {
    renderInPlayer(<GameScreen gameId="g1" playerId="p1" name="Ana" socketFactory={factory} />);
    join();
  };

  it('keeps a player who did not ask on the result', () => {
    show();
    server(three, over(null, false));
    server(over('g2', false));

    expect(screen.getByRole('heading', { level: 1, name: 'You win!' })).toBeDefined();
    expect(window.location.hash).toBe('');
  });

  it('takes a player who asked to the new room', () => {
    show();
    server(three, over(null, true));
    server(over('g2', true));

    expect(window.location.hash).toBe('#/game/g2');
  });
});

describe('adding and blocking the players of a group', () => {
  // You sit on seat 1 of the server, so no seat of the screen is a server seat.
  const three: ServerMessage = {
    ...state,
    view: viewFor(newGame('express', 'seed', 0, { players: 3 }), 1),
    seats: [{ ...seat, name: 'Cy' }, seat, { ...seat, name: 'Ben' }],
  };
  const over: ServerMessage = {
    ...(gameOver(null) as Extract<ServerMessage, { type: 'gameOver' }>),
    rematchVotes: [false, false, false],
    handPenalties: [[20, 0, 20]],
    places: [2, 1, 2],
  };

  it.each([
    ['the game menu', 'menu-group', [three]],
    ['the result', 'result-group', [three, over]],
  ] as const)('names each of them by their server seat on %s', async (where, gameId, messages) => {
    const askFriend = vi.fn(async () => ({ ok: true as const, friend: 'asked' as const }));
    const block = vi.fn(async () => 'blocked' as const);
    const user = userEvent.setup();
    renderInPlayer(
      <GameScreen gameId={gameId} playerId="p1" name="Ana" socketFactory={factory} />,
      { friendStatus: async () => 'none', askFriend, block },
    );
    act(() => {
      socket().open();
    });
    server({ type: 'joined', seat: 1, gameId, opponentName: null }, ...messages);
    if (where === 'the game menu') {
      await user.click(screen.getByRole('button', { name: 'Game menu' }));
    }

    for (const [name, serverSeat] of [
      ['Ben', 2],
      ['Cy', 0],
    ] as const) {
      await user.click(await screen.findByRole('button', { name: `Add ${name}` }));
      expect(askFriend).toHaveBeenLastCalledWith(gameId, serverSeat);

      await user.click(screen.getByRole('button', { name: `Block ${name}` }));
      const sheet = screen.getByRole('dialog');
      await user.click(within(sheet).getByRole('button', { name: `Block ${name}` }));
      expect(block).toHaveBeenLastCalledWith(gameId, serverSeat);
      expect(await screen.findByText(`${name} is blocked`)).toBeDefined();
    }
    expect(askFriend).toHaveBeenCalledTimes(2);
    expect(block).toHaveBeenCalledTimes(2);
  });
});
