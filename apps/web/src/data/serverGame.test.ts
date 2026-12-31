import { type PlayerView, type ProfileId, newGame, viewFor } from '@milestones/engine';
import type { ServerMessage, ViewerEvent } from '@milestones/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createServerGameClient } from './serverGame';
import { FakeSocket } from './test-socket';

const NOW = new Date('2026-12-22T12:00:00Z').getTime();

let sockets: FakeSocket[];
const socket = (): FakeSocket => sockets[sockets.length - 1]!;

function start(checkSession: () => Promise<boolean> = async () => true) {
  return createServerGameClient('g1', 'p1', 'Ana', checkSession, (url) => {
    sockets.push(new FakeSocket(url));
    return socket() as unknown as WebSocket;
  });
}

const joined: ServerMessage = { type: 'joined', seat: 0, gameId: 'g1', opponentName: null };

/** The view of seat `seat` of a fresh deal in which seat 0 starts. */
const dealt = (seat: 0 | 1 = 0, mode: ProfileId = 'standard'): PlayerView =>
  viewFor(newGame(mode, 'seed', 0), seat);

function state(
  view: PlayerView = dealt(),
  over: Partial<Extract<ServerMessage, { type: 'state' }>> = {},
): ServerMessage {
  const seat = { name: 'Ana', connected: true };
  return {
    type: 'state',
    view,
    seats: view.you === 0 ? [seat, { ...seat, name: 'Ben' }] : [{ ...seat, name: 'Ben' }, seat],
    deadline: NOW + 25_000,
    seedHash: null,
    ...over,
  };
}

/** A started client at the table: joined, with the first state. */
function seated(message: ServerMessage = state()) {
  const client = start();
  socket().open();
  socket().receive(joined);
  socket().receive(message);
  return client;
}

beforeEach(() => {
  sockets = [];
  sessionStorage.clear();
  localStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('join', () => {
  it('joins and reconnects with the same message, and stores nothing', () => {
    start();
    expect(socket().url).toMatch(/^ws:\/\/.*\/api\/games\/g1$/);
    socket().open();
    expect(socket().sent).toEqual([{ type: 'join' }]);

    socket().receive(joined);
    socket().drop();
    vi.advanceTimersByTime(500);
    socket().open();
    expect(socket().sent).toEqual([{ type: 'join' }]);
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
  });
});

describe('state', () => {
  it('maps the view of the server to the table view', () => {
    const view = dealt();
    const client = start();
    const listener = vi.fn();
    client.subscribe(listener);
    socket().open();
    socket().receive(joined);
    socket().receive(state(view));

    expect(listener).toHaveBeenCalled();
    const table = client.view();
    expect(table).toMatchObject({
      mode: 'standard',
      handNumber: 1,
      step: 'draw',
      secondsLeft: 25,
      secondsTotal: 60,
      deadline: NOW + 25_000,
      paused: false,
      side: 'color',
      drawCount: view.drawCount,
      discardCount: 1,
      connection: { you: 'connected', opponents: ['connected'] },
      you: { name: 'Ana', points: 0, milestone: 1, laidDown: false, melds: [] },
      opponents: [
        {
          name: 'Ben',
          rating: null,
          milestone: 1,
          handCount: 10,
          melds: [],
          otherSide: [],
        },
      ],
    });
    expect(table.you.hand.map((card) => ({ id: card.id, face: card.front }))).toEqual(view.hand);
    expect(table.you.progress.total).toBe(10);
    expect(table.discardTop?.front).toEqual(view.discardTop?.face);
    expect(client.view()).toBe(table);
  });

  it('gives the seat that is not on turn the step done', () => {
    expect(seated(state(dealt(1))).view().step).toBe('done');
  });

  it('shows the other side of the opponent hand in Flip', () => {
    const view = dealt(0, 'flip');
    const table = seated(state(view)).view();
    expect(table.opponents[0]!.otherSide.map((card) => card.front)).toEqual(view.opponentOtherSide);
  });

  it('reports a dropped opponent, whose turn time runs on', () => {
    const client = seated();
    const seat = { name: 'Ana', connected: true };
    vi.advanceTimersByTime(20_000);
    socket().receive(state(dealt(), { seats: [seat, { name: 'Ben', connected: false }] }));
    expect(client.view().secondsLeft).toBe(5);
    vi.advanceTimersByTime(1000);
    expect(client.view().connection).toEqual({
      you: 'connected',
      opponents: ['reconnecting'],
    });
  });

  it.each([
    [200, 'connected'],
    [2000, 'reconnecting'],
  ])('after %i ms without the other player says %s', (ms, shown) => {
    const client = seated();
    const seat = { name: 'Ana', connected: true };
    socket().receive(state(dealt(), { seats: [seat, { name: 'Ben', connected: false }] }));
    vi.advanceTimersByTime(ms);
    expect(client.view().connection.opponents[0]!).toBe(shown);
    socket().receive(state(dealt(), { seats: [seat, { name: 'Ben', connected: true }] }));
    vi.advanceTimersByTime(2000);
    expect(client.view().connection.opponents[0]!).toBe('connected');
  });

  it('shows no time left once the turn time is over', () => {
    const client = seated(state(dealt(1), { deadline: NOW - 4_000 }));
    expect(client.view()).toMatchObject({ deadline: NOW - 4_000, secondsLeft: 0 });
  });

  it('names the last event and marks the drawn card', () => {
    const client = seated();
    const view = dealt();
    const card = view.hand[0]!;
    socket().receive({
      type: 'events',
      events: [{ type: 'drew', player: 0, source: 'pile', cardId: card.id }],
    });
    socket().receive(state({ ...view, step: 'play' }));
    expect(client.view().lastEvent).toBe('You drew from the pile');
    expect(client.view().drawnCardId).toBe(card.id);
  });
});

describe('the last draw', () => {
  const drew = (player: 0 | 1, source: 'pile' | 'discard') =>
    socket().receive({ type: 'events', events: [{ type: 'drew', player, source }] });

  it.each([
    [0, 'pile'],
    [1, 'discard'],
  ] as const)('keeps who drew, seat %i from the %s, until the next draw', (player, source) => {
    const client = seated();
    expect(client.view().lastDraw).toBeNull();
    drew(player, source);
    socket().receive(state());
    socket().receive({ type: 'events', events: [{ type: 'discarded', player, cardId: 1 }] });
    socket().receive(state());
    expect(client.view().lastDraw).toEqual({ seat: player, source });
  });

  it.each([
    ['a new hand', () => socket().receive(state({ ...dealt(), handNumber: 2 }))],
    [
      'a new connection',
      () => {
        socket().drop();
        vi.advanceTimersByTime(20_000);
        socket().open();
        socket().receive(joined);
        socket().receive(state());
      },
    ],
  ])('is gone after %s', (_, change) => {
    const client = seated();
    drew(1, 'pile');
    socket().receive(state());
    change();
    expect(client.view().lastDraw).toBeNull();
  });

  it.each([
    [
      'the last draw of the moves',
      [
        { type: 'drew', player: 0, source: 'pile' },
        { type: 'drew', player: 1, source: 'discard' },
      ],
      { seat: 1, source: 'discard' },
    ],
    [
      'no draw of an earlier hand',
      [
        { type: 'drew', player: 1, source: 'pile' },
        { type: 'handStarted', handNumber: 2, starter: 1 },
      ],
      null,
    ],
  ])('takes %s on a join', (_, lastMoves, lastDraw) => {
    const client = start();
    socket().open();
    socket().receive(joined);
    socket().receive(state(dealt(), { lastMoves: [...lastMoves] as ViewerEvent[] }));
    expect(client.view().lastDraw).toEqual(lastDraw);
  });

  it('says that your turn was skipped', () => {
    const client = seated();
    socket().receive({ type: 'events', events: [{ type: 'turnSkipped', player: 0 }] });
    socket().receive(state());
    expect(client.view().you.turnSkipped).toBe(true);
  });
});

describe('visibility', () => {
  const sentVisibility = () =>
    socket().sent.filter((message) => (message as { type: string }).type === 'visibility');

  it('tells the server of a relaxed game when the page is hidden and shown', () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const client = start();
    socket().open();
    socket().receive({ ...joined, relaxed: true } as ServerMessage);
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));

    expect(sentVisibility()).toEqual([
      { type: 'visibility', hidden: true },
      { type: 'visibility', hidden: false },
    ]);

    client.close();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(sentVisibility()).toHaveLength(2);
    visibility.mockRestore();
  });

  it('says nothing in a live game', () => {
    const client = start();
    socket().open();
    socket().receive(joined);
    document.dispatchEvent(new Event('visibilitychange'));

    expect(sentVisibility()).toEqual([]);
    client.close();
  });
});

describe('intents', () => {
  it('sends draw and resign, and ignores a call in the wrong step', () => {
    const client = seated();
    client.discard(dealt().hand[0]!.id);
    client.draw('pile');
    client.resign();
    expect(socket().sent.slice(1)).toEqual([{ type: 'draw', source: 'pile' }, { type: 'resign' }]);
  });

  it('sends claimTimeout only while the opponent is on turn', () => {
    seated().claimTimeout();
    expect(socket().sent.slice(1)).toEqual([]);
    seated(state(dealt(1), { deadline: NOW - 1 })).claimTimeout();
    expect(socket().sent.slice(1)).toEqual([{ type: 'claimTimeout' }]);
  });

  it('keeps the game open when a claim is refused', () => {
    const client = seated(state(dealt(1), { deadline: NOW - 1 }));
    client.claimTimeout();
    socket().receive({
      type: 'error',
      code: 'claim-too-early',
      message: 'Your opponent still has time',
    });
    expect(client.result()).toBeNull();
    expect(client.view().moveError).toBe('Your opponent still has time');
  });

  it('sends discard', () => {
    const view = dealt();
    const client = seated(state({ ...view, step: 'play' }));
    client.discard(view.hand[0]!.id);
    expect(socket().sent.slice(1)).toEqual([{ type: 'discard', cardId: view.hand[0]!.id }]);
  });

  /** A view in the play step holding three 7s and two 8s, milestone 1. */
  function sets(): PlayerView {
    const hand = [7, 7, 7, 8, 8, 8].map((value, id) => ({
      id,
      face: { kind: 'number' as const, value, color: 'amber' as const, flip: false },
    }));
    return { ...dealt(), hand, step: 'play' };
  }

  it('checks a lay down and sends it', () => {
    const client = seated(state(sets()));
    expect(client.arrangement()).toHaveLength(2);
    expect(client.layDown([{ cardIds: [0, 1, 3] }, { cardIds: [2, 4, 5] }]).ok).toBe(false);
    expect(socket().sent).toHaveLength(1);

    const groups = [{ cardIds: [0, 1, 2] }, { cardIds: [3, 4, 5] }];
    expect(client.layDown(groups).ok).toBe(true);
    expect(socket().sent.slice(1)).toEqual([{ type: 'layDown', groups }]);
  });

  it('sends a hit on the seat that owns the meld', () => {
    const view = dealt(1);
    const face = { kind: 'number' as const, value: 7, color: 'amber' as const, flip: false };
    const meld = {
      kind: 'set' as const,
      cards: [100, 101, 102].map((id) => ({ id, face })),
      faces: [face, face, face],
      value: 7,
      color: null,
      start: null,
      end: null,
    };
    const [opponent, you] = view.players as [
      PlayerView['players'][number],
      PlayerView['players'][number],
    ];
    const client = seated(
      state({
        ...view,
        current: 1,
        step: 'play',
        hand: [{ id: 5, face }],
        players: [
          { ...opponent, melds: [meld], laidDown: true },
          { ...you, laidDown: true },
        ],
      }),
    );
    // Owner 1 is the opponent, who sits in seat 0.
    expect(client.hit(5, 1, 0).ok).toBe(true);
    expect(socket().sent.slice(1)).toEqual([{ type: 'hit', cardId: 5, owner: 0, meldIndex: 0 }]);
  });

  it('sends the second card of a pair', () => {
    const view = dealt();
    const card = (id: number, value: number) => ({
      id,
      face: { kind: 'number' as const, value, color: 'amber' as const, flip: false },
    });
    const cards = [card(100, 9), card(101, 9), card(102, 10), card(103, 10)];
    const meld = {
      kind: 'pairRun' as const,
      cards,
      faces: cards.map((laid) => laid.face),
      value: null,
      color: null,
      start: 9,
      end: 10,
    };
    const [you, opponent] = view.players as [
      PlayerView['players'][number],
      PlayerView['players'][number],
    ];
    const client = seated(
      state({
        ...view,
        current: 0,
        step: 'play',
        hand: [card(5, 11), card(6, 11)],
        players: [
          { ...you, laidDown: true },
          { ...opponent, melds: [meld], laidDown: true },
        ],
      }),
    );
    expect(client.hit(5, 1, 0, undefined, 6).ok).toBe(true);
    expect(socket().sent.slice(1)).toEqual([
      { type: 'hit', cardId: 5, secondCardId: 6, owner: 1, meldIndex: 0 },
    ]);
  });

  it('refuses a lay down while the connection is down', () => {
    const client = seated(state(sets()));
    socket().drop();
    expect(client.layDown([{ cardIds: [0, 1, 2] }, { cardIds: [3, 4, 5] }]).ok).toBe(false);
  });
});

describe('errors', () => {
  it('shows a server error until the next state', () => {
    const client = seated();
    socket().receive({ type: 'error', code: 'not-your-turn', message: 'Not your turn' });
    expect(client.view().moveError).toBe('Not your turn');
    socket().receive(state());
    expect(client.view().moveError).toBeNull();
  });

  it('shows the same refused move again, without a state in between', () => {
    const client = seated(state(dealt(1), { deadline: NOW - 1 }));
    const shown: (string | null)[] = [];
    client.subscribe(() => shown.push(client.view().moveError));
    const refuse = () => {
      client.claimTimeout();
      socket().receive({
        type: 'error',
        code: 'claim-too-early',
        message: 'Your opponent still has time',
      });
    };
    refuse();
    refuse();
    expect(shown).toEqual(['Your opponent still has time', null, 'Your opponent still has time']);
  });

  it('does not retry after an error no retry can fix', () => {
    const client = start();
    socket().open();
    socket().receive({ type: 'error', code: 'room-full', message: 'The game is full' });
    socket().drop();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(client.view().lastEvent).toBe('The game is full');
  });
});

describe('too many games', () => {
  it('says what to do, and does not retry', () => {
    const client = start();
    socket().open();
    socket().receive({
      type: 'error',
      code: 'too-many-games',
      message: 'You already have the most open games allowed',
    });
    socket().drop();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(client.view().lastEvent).toBe(
      'You are at the limit of 5 open games and searches. Finish a game or stop a search first.',
    );
  });
});

/** A view in hand `handNumber` with the penalty totals by seat. */
function after(handNumber: number, [first, second]: [number, number]): PlayerView {
  const view = dealt();
  const [a, b] = view.players as [PlayerView['players'][number], PlayerView['players'][number]];
  return {
    ...view,
    handNumber,
    players: [
      { ...a, penalty: first },
      { ...b, penalty: second },
    ],
  };
}

const gameOver: Extract<ServerMessage, { type: 'gameOver' }> = {
  type: 'gameOver',
  winner: 0,
  endReason: 'completed',
  seed: 'abc123',
  rematchVotes: [false, false],
  rematchGameId: null,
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
  startedAt: NOW,
  endedAt: NOW + 120_000,
  handPenalties: [
    [5, 40],
    [0, 30],
  ],
};

describe('game over', () => {
  it('shows the times and hands of the server to a client that joins after the end', () => {
    // Nothing of this game is kept in this browser, as on another device.
    const client = seated(
      state({ ...after(2, [5, 70]), status: 'finished', endReason: 'completed', winner: 0 }),
    );
    socket().receive(gameOver);
    expect(client.result()).toMatchObject({
      minutes: 2,
      hands: [
        { you: 5, opponents: [40] },
        { you: 0, opponents: [30] },
      ],
    });
  });

  it('gives the second seat its own penalties first', () => {
    const client = seated(state(dealt(1)));
    socket().receive(gameOver);
    expect(client.result()?.hands).toEqual([
      { you: 40, opponents: [5] },
      { you: 30, opponents: [0] },
    ]);
  });

  it('fills the result and takes a rematch', () => {
    const client = seated();
    expect(client.result()).toBeNull();
    socket().receive(state(after(2, [5, 40])));
    const over = {
      type: 'gameOver' as const,
      winner: 0 as const,
      endReason: 'resign' as const,
      seed: 'abc123',
      rematchVotes: [false, false] as [boolean, boolean],
      rematchGameId: null,
      summary: gameOver.summary,
      startedAt: NOW,
      endedAt: NOW + 3 * 60_000,
      handPenalties: [[5, 40] as [number, number]],
    };
    socket().receive(over);
    expect(client.result()).toMatchObject({
      winner: 0,
      endReason: 'resign',
      rematchGameId: null,
      minutes: 3,
      hands: [{ you: 5, opponents: [40] }],
      players: [{ name: 'Ana' }, { name: 'Ben' }],
      fairShuffle: { seed: 'abc123', seedHash: null },
    });

    client.rematch();
    expect(socket().sent.at(-1)).toEqual({ type: 'rematch' });
    socket().receive({ ...over, rematchVotes: [true, false] });
    expect(client.result()?.rematchAsked).toEqual({ you: true, opponents: [false] });
    socket().receive({ ...over, rematchVotes: [false, true] });
    expect(client.result()?.rematchAsked).toEqual({ you: false, opponents: [true] });
    socket().receive({ ...over, rematchRefused: { reason: 'player-gone', seat: 1 } });
    expect(client.result()?.rematchRefused).toEqual({
      reason: 'player-gone',
      player: 1,
    });
    socket().receive({ ...over, rematchVotes: [true, true], rematchGameId: 'g2' });
    expect(client.result()?.rematchGameId).toBe('g2');
    expect(client.result()?.rematchRefused).toBeUndefined();
  });
});

describe('result numbers', () => {
  function over(summary: Partial<(typeof gameOver)['summary']>) {
    const client = seated();
    socket().receive({ ...gameOver, summary: { ...gameOver.summary, ...summary } });
    return client.result();
  }

  it('gives the four tiles of your seat and no rating', () => {
    const result = over({
      milestones: 3,
      hits: 7,
      blocksPlayed: 2,
      turnMs: [4000, 5000, 9600],
    });

    expect(result?.rating).toBeNull();
    expect(result?.kpis).toEqual([
      { label: 'Avg turn', value: '6.2 s' },
      { label: 'Milestones', value: '3' },
      { label: 'Hits', value: '7' },
      { label: 'Blocks played', value: '2' },
    ]);
  });

  it('shows no average turn without a finished turn', () => {
    expect(over({ turnMs: [] })?.kpis[0]).toEqual({ label: 'Avg turn', value: '–' });
  });
});

describe('seed hash', () => {
  const atDeal = 'a1'.repeat(32);

  it('keeps the hash of the deal across a reload, whatever comes later', () => {
    seated(state(dealt(), { seedHash: atDeal })).close();

    const client = seated(state(dealt(), { seedHash: 'b2'.repeat(32) }));
    socket().receive(gameOver);
    expect(client.result()?.fairShuffle).toEqual({ seed: 'abc123', seedHash: atDeal });
  });

  it('takes the hash a rejoin sends when none is kept', () => {
    const client = seated(state(dealt(), { seedHash: atDeal }));
    socket().receive(gameOver);
    expect(client.result()?.fairShuffle.seedHash).toBe(atDeal);
  });
});

describe('reconnect', () => {
  it('sets reconnecting and retries with backoff', () => {
    const client = seated();
    socket().drop();
    expect(client.view().connection.you).toBe('reconnecting');

    for (const delay of [500, 1000, 2000, 4000, 5000, 5000]) {
      const before = sockets.length;
      vi.advanceTimersByTime(delay - 1);
      expect(sockets).toHaveLength(before);
      vi.advanceTimersByTime(1);
      expect(sockets).toHaveLength(before + 1);
      socket().drop();
    }

    vi.advanceTimersByTime(5000);
    socket().open();
    socket().receive(joined);
    expect(client.view().connection.you).toBe('connected');
    const count = sockets.length;
    vi.advanceTimersByTime(120_000);
    expect(sockets).toHaveLength(count);
  });

  it('keeps trying after more than a minute, also when it never joined', () => {
    const client = start();
    socket().drop();
    vi.advanceTimersByTime(600_000);
    const count = sockets.length;
    vi.advanceTimersByTime(15_000);
    expect(sockets.length).toBeGreaterThan(count);
    expect(client.view().lastEvent).toBeNull();
  });

  it('checks the session once per outage, after the third close without a join', async () => {
    const check = vi.fn(async () => true);
    start(check);
    for (const delay of [500, 1000]) {
      socket().drop();
      await vi.advanceTimersByTimeAsync(delay);
    }
    expect(check).not.toHaveBeenCalled();
    for (const delay of [2000, 4000, 5000]) {
      socket().drop();
      await vi.advanceTimersByTimeAsync(delay);
    }
    expect(check).toHaveBeenCalledOnce();

    socket().open();
    socket().receive(joined);
    for (const delay of [500, 1000, 2000]) {
      socket().drop();
      await vi.advanceTimersByTimeAsync(delay);
    }
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('checks the session again on a later close until the server answers', async () => {
    let answer: (answered: boolean) => void = () => {};
    const check = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)));
    start(check);
    const drop = async (delay: number) => {
      socket().drop();
      await vi.advanceTimersByTimeAsync(delay);
    };
    for (const delay of [500, 1000, 2000, 4000]) {
      await drop(delay);
    }
    // No second call while the first one is under way.
    expect(check).toHaveBeenCalledOnce();

    answer(false);
    await vi.advanceTimersByTimeAsync(0);
    await drop(5000);
    expect(check).toHaveBeenCalledTimes(2);

    answer(true);
    await vi.advanceTimersByTimeAsync(0);
    await drop(5000);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('does not take the seat back from a socket that replaced it', () => {
    const client = seated();
    socket().drop(4000);
    expect(client.view().connection.you).toBe('reconnecting');
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
  });

  it('does not reconnect after close', () => {
    const client = seated();
    client.close();
    socket().drop();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
  });
});

describe('the move that ended a hand', () => {
  it('says whose melds the last hit joined', () => {
    const client = seated();
    socket().receive({
      type: 'events',
      events: [
        { type: 'hit', player: 0, owner: 1, meldIndex: 0, cardId: 1 },
        { type: 'wentOut', player: 0 },
        {
          type: 'handEnded',
          handNumber: 1,
          wentOut: 0,
          reason: 'went-out',
          penalties: [0, 5],
          advanced: [true, false],
        },
        { type: 'handStarted', handNumber: 2, starter: 1 },
      ],
    });
    socket().receive(state({ ...dealt(), handNumber: 2 }));
    expect(client.view().handSummary).toMatchObject({ wentOut: 0, meldOwner: 1 });
  });
});

describe('celebrations', () => {
  it('counts each block the client saw happen, and none of a join', () => {
    const client = seated();
    expect(client.view().block).toBeUndefined();
    socket().receive({ type: 'events', events: [{ type: 'blocked', player: 0 }] });
    expect(client.view().block).toEqual({ at: 0, count: 1 });
    socket().receive({ type: 'events', events: [{ type: 'blocked', player: 1 }] });
    expect(client.view().block).toEqual({ at: 1, count: 2 });
  });

  it('marks the result of a game that was over before it was seen in play', () => {
    const over = { ...dealt(), status: 'finished', endReason: 'completed', winner: 0 } as const;
    const late = seated(state(over));
    socket().receive(gameOver);
    expect(late.result()?.replay).toBe(true);

    const live = seated();
    socket().receive(state(over));
    socket().receive(gameOver);
    expect(live.result()?.replay).toBe(false);
  });

  it('marks the state of a reconnect, and a result that came while away', () => {
    const client = seated();
    socket().receive(state());
    expect(client.view().joins).toBe(1);
    socket().drop();
    vi.advanceTimersByTime(500);
    socket().open();
    socket().receive(joined);
    expect(client.view().joins).toBe(1);
    socket().receive(state({ ...dealt(), status: 'finished', endReason: 'completed', winner: 0 }));
    socket().receive(gameOver);
    expect(client.view().joins).toBe(2);
    expect(client.result()?.resumed).toBe(true);
  });
});

describe('reactions', () => {
  it('sends the id and tells whose reaction arrives, without a new view', () => {
    const client = seated();
    const heard = vi.fn();
    client.onReaction(heard);
    const before = client.view();

    client.react('clap');
    expect(socket().sent).toContainEqual({ type: 'react', reaction: 'clap' });
    socket().receive({ type: 'reaction', from: 0, reaction: 'clap' });
    socket().receive({ type: 'reaction', from: 1, reaction: 'wave' });

    expect(heard.mock.calls).toEqual([
      [{ from: 0, reaction: 'clap' }],
      [{ from: 1, reaction: 'wave' }],
    ]);
    expect(client.view()).toBe(before);
  });
});

describe('a lay down of this turn', () => {
  const view = (): PlayerView => ({ ...dealt(), step: 'play' });

  it('is taken back over the socket only while it can be', () => {
    const client = seated(state(view()));
    client.takeBack();
    expect(socket().sent).toEqual([{ type: 'join' }]);

    socket().receive(state({ ...view(), takeBack: { groups: [], added: [] } }));
    client.takeBack();
    expect(socket().sent.at(-1)).toEqual({ type: 'takeBack' });
  });

  /** Two sets on the table, a fourth 7 added to a set of the opponent since,
   *  and one card left in the hand. */
  function laid(): PlayerView {
    const card = (id: number, value: number) => ({
      id,
      face: { kind: 'number' as const, value, color: 'amber' as const, flip: false },
    });
    const set = (value: number, ids: number[]) => {
      const cards = ids.map((id) => card(id, value));
      return {
        kind: 'set' as const,
        cards,
        faces: cards.map((each) => each.face),
        value,
        color: null,
        start: null,
        end: null,
      };
    };
    const [you, opponent] = dealt().players as [
      PlayerView['players'][number],
      PlayerView['players'][number],
    ];
    return {
      ...view(),
      hand: [card(7, 9)],
      players: [
        { ...you, laidDown: true, melds: [set(7, [0, 1, 2]), set(8, [3, 4, 5])] },
        { ...opponent, laidDown: true, melds: [set(7, [100, 101, 102, 6])] },
      ],
      takeBack: {
        groups: [
          [0, 1, 2],
          [3, 4, 5],
        ],
        added: [6],
      },
    };
  }

  it('is changed with one message, from the cards on the table', () => {
    const client = seated(state(laid()));
    // 6 lies on the melds of the opponent, the others on your own.
    const groups = [{ cardIds: [0, 1, 6] }, { cardIds: [3, 4, 5] }];
    expect(client.changeLayDown(groups).ok).toBe(true);
    expect(socket().sent.slice(1)).toEqual([{ type: 'changeLayDown', groups }]);
  });

  it('sends no change with invalid groups', () => {
    const client = seated(state(laid()));
    const changed = client.changeLayDown([{ cardIds: [0, 1, 3] }, { cardIds: [2, 4, 5] }]);
    expect(changed).toMatchObject({ ok: false, error: { group: 0 } });
    expect(socket().sent).toEqual([{ type: 'join' }]);
  });

  it('refuses a change when there is nothing to take back', () => {
    const gone = laid();
    delete gone.takeBack;
    const client = seated(state(gone));
    const changed = client.changeLayDown([{ cardIds: [0, 1, 2] }, { cardIds: [3, 4, 5] }]);
    expect(changed).toEqual({ ok: false, error: { group: -1, error: 'wrong-step' } });
    expect(socket().sent).toEqual([{ type: 'join' }]);
  });

  // A page loaded before a deploy meets an event it does not know the same way:
  // `tookBack` was one.
  it('plays on after events with a type it does not know', () => {
    const client = seated();
    const later = { type: 'events', events: [{ type: 'addedLater', player: 1 }] };
    socket().receive(later as unknown as ServerMessage);
    socket().receive(state(view()));
    expect(client.view().step).toBe('play');
    client.discard(view().hand[0]!.id);
    expect(socket().sent.at(-1)).toEqual({ type: 'discard', cardId: view().hand[0]!.id });
  });

  it('reads as one change, and is remembered for the rest of the hand', () => {
    const client = seated();

    socket().receive({
      type: 'events',
      events: [
        { type: 'tookBack', player: 1 },
        { type: 'laidDown', player: 1, milestone: 0 },
      ],
    });
    socket().receive(state());

    expect(client.view().lastEvent).toBe('Ben changed the cards on the table');
    expect(client.view().opponents[0]!.tookBack).toBe(true);
    expect(client.view().you).not.toHaveProperty('tookBack');

    socket().receive(state({ ...dealt(), handNumber: 2 }));
    expect(client.view().opponents[0]!).not.toHaveProperty('tookBack');
  });
});

describe('a group', () => {
  /** The deal of three players as seat 1 sees it: seat 0 starts. */
  const view = (): PlayerView => viewFor(newGame('standard', 'seed', 0, { players: 3 }), 1);
  const seats = ['Cy', 'Ana', 'Ben'].map((name) => ({ name, connected: true }));
  const group = () => seated(state(view(), { seats }));

  it('counts the seats from yours, in the order of play', () => {
    const table = group().view();

    expect(table.opponents.map(({ name, serverSeat }) => [name, serverSeat])).toEqual([
      ['Ben', 2],
      ['Cy', 0],
    ]);
    expect(table.turn).toBe(2);
  });

  it('says who blocked you', () => {
    const client = group();
    socket().receive({
      type: 'events',
      events: [
        { type: 'discarded', player: 0, cardId: 1 },
        { type: 'blocked', player: 1 },
        { type: 'turnSkipped', player: 1 },
      ],
    });
    socket().receive(state({ ...view(), current: 2 }, { seats }));

    expect(client.view().you.blockedBy).toBe('Cy');
    expect(client.view().lastEvent).toBe('Cy blocked you');
    expect(client.view().block).toEqual({ at: 0, count: 1 });
  });

  it('forgets who blocked you when the next hand starts', () => {
    const client = group();
    socket().receive({ type: 'events', events: [{ type: 'blocked', player: 1 }] });
    socket().receive(state({ ...view(), current: 2 }, { seats }));

    socket().receive(state({ ...view(), current: 2, handNumber: 2 }, { seats }));

    expect(client.view().you.blockedBy).toBeUndefined();
  });

  it('says who blocked whom among the others', () => {
    const client = group();
    socket().receive({
      type: 'events',
      events: [
        { type: 'discarded', player: 0, cardId: 1 },
        { type: 'blocked', player: 2 },
        { type: 'turnSkipped', player: 2 },
      ],
    });

    expect(client.view().lastEvent).toBe('Cy blocked Ben');
  });

  it('forgets who blocked you once it is your turn to draw', () => {
    const client = group();
    socket().receive({ type: 'events', events: [{ type: 'blocked', player: 1 }] });
    socket().receive(state({ ...view(), current: 2 }, { seats }));

    socket().receive(state({ ...view(), current: 1, step: 'draw' }, { seats }));

    expect(client.view().you.blockedBy).toBeUndefined();
  });

  it('waits for the reconnection of who plays, not of who is out', () => {
    const players = view().players.map((player, seat) =>
      seat === 2 ? { ...player, out: true as const } : player,
    );
    const gone = seats.map((seat, index) => ({ ...seat, connected: index === 1 }));
    const client = seated(state({ ...view(), players }, { seats: gone }));
    socket().receive(state({ ...view(), players }, { seats: gone, deadline: NOW - 1 }));

    expect(client.view().connection.opponents[0]).toBe('connected');
  });

  it('counts the seat of a reaction from yours', () => {
    const client = group();
    const heard = vi.fn();
    client.onReaction(heard);

    socket().receive({ type: 'reaction', from: 0, reaction: 'clap' });

    expect(heard).toHaveBeenCalledWith({ from: 2, reaction: 'clap' });
  });

  it('tells on coming back what each of the others did', () => {
    const client = seated(
      state(view(), {
        seats,
        lastMoves: [
          { type: 'discarded', player: 0, cardId: 1 },
          { type: 'blocked', player: 1 },
          { type: 'left', player: 2 },
        ],
      }),
    );

    expect(client.view().recap).toBe('Cy discarded a card, blocked you.\nBen left the game.');
  });

  it('names the seat of the server to whom a Block goes', () => {
    const client = seated(state({ ...view(), current: 1, step: 'play' }, { seats }));

    client.discard(client.view().you.hand[0]!.id, 2);

    expect(socket().sent.at(-1)).toMatchObject({ type: 'discard', target: 0 });
  });

  it('gives every player a place on the result', () => {
    const client = group();
    socket().receive({
      type: 'gameOver',
      winner: 2,
      endReason: 'completed',
      seed: 'seed',
      rematchVotes: [false, false, false],
      rematchGameId: null,
      summary: {
        hands: 1,
        milestones: 1,
        penalty: 0,
        hits: 0,
        blocksPlayed: 0,
        blocksReceived: 0,
        timeouts: 0,
        drops: 0,
        reconnects: 0,
        turnMs: [],
      },
      startedAt: NOW,
      endedAt: NOW,
      handPenalties: [[5, 10, 0]],
      places: [2, 3, 1],
    });

    expect(client.result()?.winner).toBe(1);
    expect(client.result()?.players.map(({ name, place }) => [name, place])).toEqual([
      ['Ana', 3],
      ['Ben', 1],
      ['Cy', 2],
    ]);
  });

  it('recaps the moves of everybody since your turn, one line each', () => {
    const client = seated(
      state(view(), {
        seats,
        lastMoves: [
          { type: 'drew', player: 2, source: 'pile' },
          { type: 'discarded', player: 2, cardId: 1 },
          { type: 'blocked', player: 1 },
          { type: 'drew', player: 0, source: 'pile' },
        ],
      }),
    );

    expect(client.view().recap).toBe(
      'Ben drew from the pile and discarded a card, blocked you.\nCy drew from the pile.',
    );
  });
});
