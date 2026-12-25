import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createLiveSearch } from './liveSearch';
import { FakeSocket } from './test-socket';

let sockets: FakeSocket[];
const socket = (): FakeSocket => sockets[sockets.length - 1]!;
const searches: { stop(): void }[] = [];

function start() {
  const search = createLiveSearch({
    mode: 'express',
    race: false,
    level: null,
    playerId: 'p1',
    name: 'Ana',
    checkSession: async () => true,
    socketFactory: (url) => {
      sockets.push(new FakeSocket(url));
      return socket() as unknown as WebSocket;
    },
  });
  searches.push(search);
  return search;
}

beforeEach(() => {
  sockets = [];
  vi.useFakeTimers();
});

afterEach(() => {
  for (const search of searches.splice(0)) search.stop();
  vi.useRealTimers();
});

describe('a silent loss of the connection of a search', () => {
  it('is noticed by a ping, and the search connects again', () => {
    const search = start();
    socket().open();
    socket().receive({ type: 'searching', waitedMs: 0, pings: true });
    const dead = socket();
    vi.advanceTimersByTime(10_000);
    expect(dead.sent).toEqual(['ping']);
    vi.advanceTimersByTime(5000);
    // Not a normal close, which would end the search on the server.
    expect(dead.readyState).toBe(3);
    expect(search.state().offline).toBe(true);
    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
    socket().receive({ type: 'searching', waitedMs: 15_500, pings: true });
    expect(search.state().offline).toBe(false);
  });

  it('is noticed when a new socket hears nothing for 8 seconds', () => {
    start();
    vi.advanceTimersByTime(8500);
    expect(sockets).toHaveLength(2);
  });

  it('sends no ping to a server that does not answer them', () => {
    start();
    socket().open();
    socket().receive({ type: 'searching', waitedMs: 0 });
    vi.advanceTimersByTime(120_000);
    expect(socket().sent).toEqual([]);
    expect(sockets).toHaveLength(1);
  });

  it('is tried at once on retryNow', () => {
    const search = start();
    socket().open();
    socket().receive({ type: 'searching', waitedMs: 0 });
    socket().drop();
    search.retryNow();
    expect(sockets).toHaveLength(2);
  });
});
