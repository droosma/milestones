import { readFileSync } from 'node:fs';
import { dirname, join as joinPath } from 'node:path';
import { fileURLToPath } from 'node:url';

import { newGame, viewFor } from '@milestones/engine';
import type { ServerMessage } from '@milestones/protocol';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../App';
import { createFakePlayerClient, PlayerProvider } from '../data/player';
import { GameScreen } from './GameScreen';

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
const seat = { name: 'Ana', connected: true, graceUsed: false, graceEndsAt: null };
const state: ServerMessage = {
  type: 'state',
  view: dealt,
  seats: [seat, { ...seat, name: 'Ben' }],
  deadline: null,
  paused: false,
  pausedRemaining: null,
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
});

/** Delivers messages of the server, inside `act`. */
function server(...messages: ServerMessage[]): void {
  act(() => {
    for (const message of messages) {
      socket().receive(message);
    }
  });
}

function join(): void {
  act(() => {
    socket().open();
  });
  server({ type: 'joined', seat: 0, token: 'tok-1', gameId: 'g1' });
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

describe('Play a friend', () => {
  it('stretches the waiting screen to the frame, so its content is centered', () => {
    // jsdom computes no layout, so the test reads the stylesheet: a
    // percentage height does not resolve inside AppFrame's flex column.
    const css = readFileSync(
      joinPath(dirname(fileURLToPath(import.meta.url)), 'GameScreen.module.css'),
      'utf8',
    );

    expect(/\.screen \{[^}]*\}/.exec(css)?.[0]).toContain('flex: 1;');
  });

  it('asks for the name once, posts the mode and name and opens the game route', async () => {
    const user = userEvent.setup();
    const fetch = vi.fn(async () =>
      Response.json({ gameId: 'g1', token: 'tok-1' }, { status: 201 }),
    );
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('WebSocket', FakeSocket);
    render(
      <PlayerProvider client={createFakePlayerClient()}>
        <App />
      </PlayerProvider>,
    );

    await user.click(await screen.findByRole('button', { name: 'Play a friend' }));
    await user.type(screen.getByRole('textbox', { name: 'Display name' }), '  Ana ');
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(fetch).toHaveBeenCalledWith(`${location.origin}/api/games`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'express', name: 'Ana' }),
    });
    await screen.findByRole('heading', { name: 'Waiting for your friend' });
    expect(window.location.hash).toBe('#/game/g1');
    expect(localStorage.getItem('milestones.name')).toBe('Ana');
    expect(sessionStorage.getItem('milestones.token.g1')).toBe('tok-1');
  });

  it('does not ask for a stored name, and reports a game that was not created', async () => {
    const user = userEvent.setup();
    localStorage.setItem('milestones.name', 'Ana');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('no', { status: 500 })),
    );
    render(
      <PlayerProvider client={createFakePlayerClient()}>
        <App />
      </PlayerProvider>,
    );

    await user.click(await screen.findByRole('button', { name: 'Play a friend' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect((await screen.findByRole('alert')).textContent).toContain('Could not create the game');
    expect(window.location.hash).toBe('');
  });
});

describe('GameScreen', () => {
  it('asks a friend without a name for it, then joins', async () => {
    const user = userEvent.setup();
    render(<GameScreen gameId="g1" socketFactory={factory} />);
    expect(sockets).toHaveLength(0);

    await user.type(screen.getByRole('textbox', { name: 'Display name' }), 'Ben');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    act(() => {
      socket().open();
    });

    expect(socket().sent).toEqual([{ type: 'join', token: null, name: 'Ben' }]);
  });

  it('shows the link while waiting and Copy writes it to the clipboard', async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    localStorage.setItem('milestones.name', 'Ana');
    render(<GameScreen gameId="g1" socketFactory={factory} />);
    join();

    const link = `${location.origin}${location.pathname}#/game/g1`;
    expect(screen.getByText(link)).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Copy' }));

    expect(writeText).toHaveBeenCalledWith(link);
    expect(screen.getByRole('status').textContent).toBe('Link copied');
  });

  it('shows why a game cannot be joined', () => {
    localStorage.setItem('milestones.name', 'Cai');
    render(<GameScreen gameId="g1" socketFactory={factory} />);
    act(() => {
      socket().open();
    });
    server({ type: 'error', code: 'room-full', message: 'This game already has two players' });

    expect(screen.getByRole('alert').textContent).toBe('This game already has two players');
    expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
  });

  it('renders the table after the deal, with the lay-down sheet on the same route', async () => {
    const user = userEvent.setup();
    localStorage.setItem('milestones.name', 'Ana');
    render(<GameScreen gameId="g1" socketFactory={factory} />);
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
    localStorage.setItem('milestones.name', 'Ana');
    render(<GameScreen gameId="g1" socketFactory={factory} />);
    join();
    server(state, gameOver(null));

    expect(screen.getByRole('heading', { level: 1, name: 'You win!' })).toBeDefined();
    expect(screen.queryByRole('region', { name: 'Rating' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Rematch Ben' }));
    expect(socket().sent).toContainEqual({ type: 'rematch' });
    server(gameOver(null, [true, false]));
    expect(screen.getByRole('button', { name: 'Waiting for Ben…' })).toBeDefined();

    const entries = history.length;
    server(gameOver('g2', [true, true]));
    // Back must not reopen the old game, which would redirect forward again.
    expect(history.length).toBe(entries);
    expect(window.location.hash).toBe('#/game/g2');
    // The same seat in the new game.
    expect(sessionStorage.getItem('milestones.token.g2')).toBe('tok-1');
  });

  it('says that the opponent asked for a rematch, also after a rejoin', () => {
    localStorage.setItem('milestones.name', 'Ana');
    render(<GameScreen gameId="g1" socketFactory={factory} />);
    join();
    server(state, gameOver(null, [false, true]));

    expect(screen.getByRole('status').textContent).toBe('Ben asks for a rematch');
    const rematch = screen.getByRole<HTMLButtonElement>('button', { name: 'Rematch Ben' });
    expect(rematch.disabled).toBe(false);
  });

  it('shows after a rejoin that the opponent has not answered', () => {
    localStorage.setItem('milestones.name', 'Ana');
    render(<GameScreen gameId="g1" socketFactory={factory} />);
    join();
    server(state, gameOver(null, [true, false]));

    const waiting = screen.getByRole<HTMLButtonElement>('button', { name: 'Waiting for Ben…' });
    expect(waiting.disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('lets a player retry when both asked and no rematch opened', () => {
    localStorage.setItem('milestones.name', 'Ana');
    render(<GameScreen gameId="g1" socketFactory={factory} />);
    join();
    server(state, gameOver(null, [true, true]));

    const rematch = screen.getByRole<HTMLButtonElement>('button', { name: 'Rematch Ben' });
    expect(rematch.disabled).toBe(false);
  });

  it('shows both rows of two friends with the same name, after one hand', () => {
    const error = vi.spyOn(console, 'error');
    localStorage.setItem('milestones.name', 'Ana');
    render(<GameScreen gameId="g1" socketFactory={factory} />);
    join();
    server({ ...state, seats: [seat, seat], view: { ...dealt, handNumber: 2 } }, gameOver(null));

    expect(screen.getAllByText('Ana')).toHaveLength(2);
    expect(screen.getByText(/· 1 hand ·/)).toBeDefined();
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('disables Rematch on the result screen while the connection is down', () => {
    vi.useFakeTimers();
    localStorage.setItem('milestones.name', 'Ana');
    render(<GameScreen gameId="g1" socketFactory={factory} />);
    join();
    server(state, gameOver(null));
    const rematch = screen.getByRole<HTMLButtonElement>('button', { name: 'Rematch Ben' });

    act(() => {
      socket().dispatchEvent(new CloseEvent('close'));
    });
    expect(rematch.disabled).toBe(true);

    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(sockets).toHaveLength(2);
    join();
    expect(rematch.disabled).toBe(false);
  });
});
