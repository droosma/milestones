import { newGame, viewFor } from '@milestones/engine';
import type { ServerMessage } from '@milestones/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createGameConnection } from './gameConnection';
import { FakeSocket } from './test-socket';

const NOW = new Date('2026-12-22T12:00:00Z').getTime();

let sockets: FakeSocket[];
const socket = (): FakeSocket => sockets[sockets.length - 1]!;

function start(checkSession: () => Promise<boolean> = async () => true) {
  return createGameConnection(
    'g1',
    checkSession,
    () => ({
      state: vi.fn(),
      events: vi.fn(),
      gameOver: vi.fn(),
      expired: vi.fn(),
      changed: vi.fn(),
    }),
    (url) => {
      sockets.push(new FakeSocket(url));
      return socket() as unknown as WebSocket;
    },
  );
}

const joined: ServerMessage = { type: 'joined', seat: 0, gameId: 'g1', opponentName: 'Ben' };

const state: ServerMessage = {
  type: 'state',
  view: viewFor(newGame('standard', 'seed', 0), 0),
  seats: [
    { name: 'Ana', connected: true },
    { name: 'Ben', connected: true },
  ],
  deadline: NOW + 25_000,
  seedHash: 'a'.repeat(64),
};

/** A connection that joined and has its first state. */
function seated(checkSession?: () => Promise<boolean>) {
  const game = start(checkSession);
  socket().open();
  socket().receive(joined);
  socket().receive(state);
  return game;
}

beforeEach(() => {
  sockets = [];
  sessionStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('messages', () => {
  it('hands state, events and the end of the game to the table', () => {
    const { connection, table } = seated();
    expect(table.state).toHaveBeenCalledWith(state, null, true);

    socket().receive(state);
    expect(table.state).toHaveBeenLastCalledWith(state, state, false);

    const events: ServerMessage = { type: 'events', events: [] };
    socket().receive(events);
    expect(table.events).toHaveBeenCalledWith(events);

    expect(connection.deadline()).toBe(NOW + 25_000);
    expect(connection.seats()[1]!.name).toBe('Ben');
    expect(connection.seedHash()).toBe('a'.repeat(64));
    expect(connection.waitingFor()).toBe('Ben');
  });
});

describe('retry', () => {
  it('opens a new socket after a growing wait and joins again', () => {
    const { connection } = seated();
    socket().drop();
    expect(connection.connection().you).toBe('reconnecting');
    expect(connection.send({ type: 'resign' })).toBe(false);

    vi.advanceTimersByTime(499);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2);

    socket().drop();
    vi.advanceTimersByTime(999);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(3);

    socket().open();
    socket().receive(joined);
    socket().receive(state);
    expect(socket().sent).toEqual([{ type: 'join' }]);
    expect(connection.connection().you).toBe('connected');
    expect(connection.joins()).toBe(2);
  });
});

describe('giving up', () => {
  it('stops a minute after the drop and says so', () => {
    const { connection } = seated();
    socket().drop();
    vi.advanceTimersByTime(60_000);
    expect(connection.error()).toBe('Connection lost');

    const opened = sockets.length;
    socket().drop();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(opened);
  });

  it('keeps trying before the deal', () => {
    const { connection } = start();
    socket().open();
    socket().receive(joined);
    socket().drop();
    vi.advanceTimersByTime(120_000);
    expect(connection.error()).toBeNull();
    expect(sockets.length).toBeGreaterThan(1);
  });
});

describe('a replaced socket', () => {
  it('stays closed and says why', () => {
    const { connection } = seated();
    socket().drop(4000);
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(connection.error()).toBe('This game is open somewhere else');
  });
});

describe('session check', () => {
  /** Drops the socket `times` in a row, each after its retry wait. */
  async function drop(times: number) {
    for (let i = 0; i < times; i++) {
      socket().drop();
      await vi.advanceTimersByTimeAsync(5000);
    }
  }

  it('asks after three closes and only once when answered', async () => {
    const checkSession = vi.fn(async () => true);
    seated(checkSession);
    await drop(2);
    expect(checkSession).not.toHaveBeenCalled();
    await drop(3);
    expect(checkSession).toHaveBeenCalledTimes(1);
  });

  it('asks again after a later close while there is no answer', async () => {
    const checkSession = vi.fn(async () => false);
    seated(checkSession);
    await drop(4);
    expect(checkSession).toHaveBeenCalledTimes(2);
  });
});
