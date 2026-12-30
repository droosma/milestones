import {
  newGame,
  newPileGame,
  newStepupGame,
  pileViewFor,
  stepupViewFor,
  viewFor,
} from '@milestones/engine';
import type { Intent, ServerMessage } from '@milestones/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createGameConnection } from './gameConnection';
import { FakeSocket } from './test-socket';

const NOW = new Date('2026-12-22T12:00:00Z').getTime();

let sockets: FakeSocket[];
const games: { close(): void }[] = [];
const socket = (): FakeSocket => sockets[sockets.length - 1]!;

function start(checkSession: () => Promise<boolean> = async () => true) {
  const created = createGameConnection(
    'g1',
    'p1',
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
  games.push(created.connection);
  return created;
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
  localStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  // Also removes the listeners of the page.
  for (const game of games.splice(0)) game.close();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('messages', () => {
  it('hands the states and events of Pile-up to the table', () => {
    const { table } = start();
    socket().open();
    socket().receive(joined);

    socket().receive({ ...state, view: pileViewFor(newPileGame('seed', 0), 0) });
    socket().receive({
      type: 'events',
      events: [{ type: 'handEnded', handNumber: 1, wentOut: 0, scored: 0 }],
    });

    expect(table.state).toHaveBeenCalledOnce();
    expect(table.events).toHaveBeenCalledOnce();
  });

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

const withPings: ServerMessage = { ...joined, pings: true };

/** A joined connection to a server that answers pings. */
function pinged() {
  const game = start();
  socket().open();
  socket().receive(withPings);
  socket().receive(state);
  return game;
}

const pings = (of: FakeSocket): number => of.sent.filter((data) => data === 'ping').length;

/** The answer of the server to a ping: no JSON. */
const pong = (): void => {
  socket().dispatchEvent(new MessageEvent('message', { data: 'pong' }));
};

/** Takes the next socket of a lost connection to its first state. */
function comeBack(next: ServerMessage = state): void {
  socket().open();
  socket().receive(withPings);
  socket().receive(next);
}

function show(visibility: DocumentVisibilityState): void {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(visibility);
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('a dead socket', () => {
  it('is asked after 10 quiet seconds and stays when it answers', () => {
    const { connection } = pinged();
    vi.advanceTimersByTime(9999);
    expect(pings(socket())).toBe(0);
    vi.advanceTimersByTime(1);
    expect(pings(socket())).toBe(1);
    pong();
    vi.advanceTimersByTime(10_000);
    expect(pings(socket())).toBe(2);
    expect(sockets).toHaveLength(1);
    expect(connection.connection().you).toBe('connected');
  });

  it('is let go 5 seconds after a ping without an answer', () => {
    const { connection } = pinged();
    const dead = socket();
    vi.advanceTimersByTime(14_999);
    expect(connection.connection().you).toBe('connected');
    vi.advanceTimersByTime(1);
    expect(connection.connection()).toMatchObject({ you: 'reconnecting', lostSince: NOW + 15_000 });
    expect(dead.readyState).toBe(3);
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
    comeBack();
    expect(connection.connection()).toEqual({ you: 'connected', opponents: ['connected'] });
  });

  it('is asked 3 seconds after a move without an answer', () => {
    const { connection } = pinged();
    connection.send({ type: 'draw', source: 'pile' });
    vi.advanceTimersByTime(3000);
    expect(pings(socket())).toBe(1);
    vi.advanceTimersByTime(5000);
    expect(connection.connection().you).toBe('reconnecting');
  });

  it('is asked 3 seconds after the first of several moves without an answer', () => {
    const { connection } = pinged();
    const draw = () => connection.send({ type: 'draw', source: 'pile' });
    draw();
    vi.advanceTimersByTime(2500);
    draw();
    vi.advanceTimersByTime(500);
    expect(pings(socket())).toBe(1);
    vi.advanceTimersByTime(2000);
    draw();
    vi.advanceTimersByTime(3000);
    expect(connection.connection().you).toBe('reconnecting');
  });

  it('is asked after a move when a state tells only of the other seat', () => {
    const { connection } = pinged();
    connection.send({ type: 'draw', source: 'pile' });
    vi.advanceTimersByTime(1000);
    socket().receive(state);
    vi.advanceTimersByTime(2000);
    expect(pings(socket())).toBe(1);
  });

  it('is not asked 3 seconds after a move that was answered', () => {
    const { connection } = pinged();
    connection.send({ type: 'draw', source: 'pile' });
    socket().receive({ type: 'events', events: [] });
    vi.advanceTimersByTime(3000);
    expect(pings(socket())).toBe(0);
  });

  it('is let go when it is not joined 8 seconds after it was made', () => {
    start();
    vi.advanceTimersByTime(7999);
    expect(socket().readyState).toBe(0);
    vi.advanceTimersByTime(1);
    expect(sockets[0]!.readyState).toBe(3);
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
  });

  it('is let go at once when the browser goes offline', () => {
    const { connection } = pinged();
    window.dispatchEvent(new Event('offline'));
    expect(socket().readyState).toBe(3);
    expect(connection.connection().you).toBe('reconnecting');
  });

  it('is ignored when it sends a late message or closes late', () => {
    const { connection, table } = pinged();
    const dead = socket();
    window.dispatchEvent(new Event('offline'));
    vi.advanceTimersByTime(500);
    comeBack();
    vi.mocked(table.state).mockClear();
    dead.receive(state);
    dead.drop(4000);
    expect(table.state).not.toHaveBeenCalled();
    expect(connection.connection().you).toBe('connected');
    expect(connection.error()).toBeNull();
  });

  it('is never asked when the server does not answer pings', () => {
    const { connection } = seated();
    connection.send({ type: 'draw', source: 'pile' });
    window.dispatchEvent(new Event('online'));
    vi.advanceTimersByTime(120_000);
    expect(pings(socket())).toBe(0);
    expect(sockets).toHaveLength(1);
  });
});

describe('a lost connection', () => {
  it('comes back after 10 minutes, with an attempt every 15 seconds', () => {
    const { connection } = pinged();
    socket().drop();
    vi.advanceTimersByTime(600_000);
    expect(connection.error()).toBeNull();
    const made = sockets.length;
    vi.advanceTimersByTime(15_000);
    expect(sockets).toHaveLength(made + 1);
    comeBack();
    expect(connection.connection()).toEqual({ you: 'connected', opponents: ['connected'] });
  });

  it.each(['online', 'pageshow', 'visible', 'retryNow'])('is tried at once on %s', (cause) => {
    const { connection } = pinged();
    socket().drop();
    vi.advanceTimersByTime(300_000);
    socket().drop();
    const made = sockets.length;
    if (cause === 'visible') show('visible');
    else if (cause === 'retryNow') connection.retryNow();
    else window.dispatchEvent(new Event(cause));
    expect(sockets).toHaveLength(made + 1);
    // The waits start again.
    socket().drop();
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(made + 2);
  });

  it('replaces a socket that hangs while connecting when the network is back', () => {
    pinged();
    socket().drop();
    vi.advanceTimersByTime(500);
    const hung = socket();
    window.dispatchEvent(new Event('online'));
    expect(hung.readyState).toBe(3);
    expect(sockets).toHaveLength(3);
  });

  it('keeps the first socket when the page is shown while it connects', () => {
    start();
    window.dispatchEvent(new Event('pageshow'));
    expect(sockets).toHaveLength(1);
  });

  it('is tried once a minute by a hidden page, which does not ping', () => {
    pinged();
    show('hidden');
    vi.advanceTimersByTime(60_000);
    expect(pings(socket())).toBe(0);
    socket().drop();
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
    socket().drop();
    vi.advanceTimersByTime(59_999);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(3);
  });

  it('asks the socket of a page that is visible again, and leaves a dead one', () => {
    const { connection } = pinged();
    show('hidden');
    vi.advanceTimersByTime(300_000);
    show('visible');
    expect(pings(socket())).toBe(1);
    vi.advanceTimersByTime(5500);
    expect(sockets).toHaveLength(2);
    comeBack();
    expect(connection.connection().you).toBe('connected');
  });
});

describe('a move without an answer', () => {
  const LOST = 'You are back. Your last move did not arrive, play it again.';

  /** Draws into a socket that then dies, and connects again. */
  function drawAndLose() {
    const game = pinged();
    game.connection.send({ type: 'draw', source: 'pile' });
    vi.advanceTimersByTime(8500);
    return game;
  }

  it('is told of when the state shows that it did not arrive, and is not sent again', () => {
    const { connection } = drawAndLose();
    comeBack();
    expect(connection.error()).toBe(LOST);
    expect(socket().sent).toEqual([{ type: 'join' }]);
  });

  it('is not told of when the state shows that it arrived', () => {
    const { connection } = drawAndLose();
    const moved = state.type === 'state' && {
      ...state,
      view: { ...state.view, drawCount: state.view.drawCount - 1 },
    };
    comeBack(moved as ServerMessage);
    expect(connection.error()).toBeNull();
  });

  it('is still told of after a state that only tells of the other seat', () => {
    const { connection } = pinged();
    connection.send({ type: 'draw', source: 'pile' });
    socket().receive(state);
    vi.advanceTimersByTime(15_500);
    comeBack();
    expect(connection.error()).toBe(LOST);
  });

  /** A state in which the view changed. */
  const changed = (): ServerMessage => {
    if (state.type !== 'state') throw new Error('not a state');
    return { ...state, view: { ...state.view, drawCount: state.view.drawCount - 1 } };
  };

  it('stays told of while the view is the same', () => {
    const { connection } = drawAndLose();
    comeBack();
    socket().receive(state);
    expect(connection.error()).toBe(LOST);
    socket().drop();
    vi.advanceTimersByTime(500);
    comeBack();
    expect(connection.error()).toBe(LOST);
  });

  it.each([
    ['a changed view', () => socket().receive(changed())],
    ['events', () => socket().receive({ type: 'events', events: [] })],
  ])('is no longer told of after %s', (_, next) => {
    const { connection } = drawAndLose();
    comeBack();
    next();
    expect(connection.error()).toBeNull();
  });

  it('is no longer told of when the player sends again', () => {
    const { connection } = drawAndLose();
    comeBack();
    connection.send({ type: 'draw', source: 'pile' });
    expect(connection.error()).toBeNull();
    socket().receive(state);
    expect(connection.error()).toBeNull();
  });

  it('is not told of for a resignation, which is sent again', () => {
    const { connection } = pinged();
    connection.resign();
    socket().receive({ type: 'events', events: [] });
    socket().receive(changed());
    socket().drop();
    vi.advanceTimersByTime(500);
    comeBack(changed());
    expect(connection.error()).toBeNull();
    expect(socket().sent).toEqual([{ type: 'join' }, { type: 'resign' }]);
  });

  it('is not told of for a resignation that ended the game', () => {
    const { connection } = pinged();
    connection.resign();
    socket().drop();
    vi.advanceTimersByTime(500);
    const over = changed();
    if (over.type !== 'state') throw new Error('not a state');
    comeBack({ ...over, view: { ...over.view, status: 'finished' } });
    expect(connection.error()).toBeNull();
  });

  it('is not told of after the server answered it', () => {
    const { connection } = pinged();
    connection.send({ type: 'draw', source: 'pile' });
    socket().receive({ type: 'events', events: [] });
    socket().drop();
    vi.advanceTimersByTime(500);
    comeBack();
    expect(connection.error()).toBeNull();
  });

  describe.each<Intent>([
    { type: 'build', from: { kind: 'own' }, onto: 0 },
    { type: 'endTurn', cardId: 1, pile: 0 },
    { type: 'endTurnEmpty' },
  ])('of Step-up: $type', (move) => {
    const before = stepupViewFor(newStepupGame('seed'), 0);
    const dealt = { ...state, view: before } as ServerMessage;
    const after = {
      ...state,
      view: { ...before, drawCount: before.drawCount - 1 },
    } as ServerMessage;

    function moveAndLose() {
      const game = pinged();
      socket().receive(dealt);
      game.connection.send(move);
      vi.advanceTimersByTime(8500);
      return game;
    }

    it('is told of when it did not arrive, until the next move', () => {
      const { connection } = moveAndLose();
      comeBack(dealt);
      expect(connection.error()).toBe(LOST);
      connection.send(move);
      expect(connection.error()).toBeNull();
    });

    it('is not told of when it arrived', () => {
      const { connection } = moveAndLose();
      comeBack(after);
      expect(connection.error()).toBeNull();
    });
  });
});
