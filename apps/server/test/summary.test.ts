import { describe, expect, it } from 'vitest';

import {
  type GameEvent,
  type PileEvent,
  type PlayerIndex,
  applyAction,
  chooseAction,
  newGame,
  viewFor,
} from '@milestones/engine';
import type { Intent } from '@milestones/protocol';

import type { LogEntry } from '../src/log.js';
import { recordOf, summarize as summarizeSeats } from '../src/summary.js';
import type { SeatSummary } from '@milestones/protocol';

const summarize = (log: Parameters<typeof summarizeSeats>[0]) =>
  summarizeSeats(log, 2) as [SeatSummary, SeatSummary];

type Logged = { at: number; entry: LogEntry };

const deal = (at: number): Logged => ({ at, entry: { type: 'deal', starter: 0 } });

const move = (at: number, seat: PlayerIndex, intent: Intent, events: GameEvent[]): Logged => ({
  at,
  entry: { type: 'move', seat, intent, events },
});

const draw = (at: number, seat: PlayerIndex) =>
  move(at, seat, { type: 'draw', source: 'pile' }, [
    { type: 'drew', player: seat, source: 'pile', cardId: 1 },
  ]);

const discard = (at: number, seat: PlayerIndex, ...after: GameEvent[]) =>
  move(at, seat, { type: 'discard', cardId: 1 }, [
    { type: 'discarded', player: seat, cardId: 1 },
    ...after,
  ]);

const hit = (at: number, seat: PlayerIndex, owner: PlayerIndex, ...after: GameEvent[]) =>
  move(at, seat, { type: 'hit', cardId: 2, owner, meldIndex: 0 }, [
    { type: 'hit', player: seat, owner, meldIndex: 0, cardId: 2 },
    ...after,
  ]);

const pairHit = (at: number, seat: PlayerIndex) =>
  move(at, seat, { type: 'hit', cardId: 2, secondCardId: 3, owner: seat, meldIndex: 0 }, [
    { type: 'hit', player: seat, owner: seat, meldIndex: 0, cardId: 2, secondCardId: 3 },
  ]);

const layDown = (at: number, seat: PlayerIndex) =>
  move(at, seat, { type: 'layDown', groups: [] }, [
    { type: 'laidDown', player: seat, milestone: 0 },
  ]);

const block = (player: PlayerIndex): GameEvent[] => [
  { type: 'blocked', player },
  { type: 'turnSkipped', player },
];

const handEnd = (
  handNumber: number,
  penalties: [number, number],
  advanced: [boolean, boolean],
): GameEvent[] => [
  { type: 'handEnded', handNumber, wentOut: null, reason: 'no-cards', penalties, advanced },
  { type: 'handStarted', handNumber: handNumber + 1, starter: 0 },
];

const timeout = (at: number, seat: PlayerIndex): Logged => ({
  at,
  entry: {
    type: 'timeout',
    seat,
    events: [
      { type: 'drew', player: seat, source: 'pile', cardId: 3 },
      { type: 'discarded', player: seat, cardId: 3 },
      { type: 'timedOut', player: seat, count: 1 },
    ],
  },
});

const drop = (at: number, seat: PlayerIndex): Logged => ({ at, entry: { type: 'drop', seat } });

const rejoin = (at: number, seat: PlayerIndex): Logged => ({
  at,
  entry: { type: 'rejoin', seat },
});

describe('recordOf', () => {
  it('gives the times of a game and the penalties of its scored hands', () => {
    const log = [
      deal(1000),
      discard(5000, 0, ...handEnd(1, [0, 35], [true, false])),
      discard(9000, 1, ...handEnd(2, [20, 15], [false, false])),
      drop(10000, 0),
      // The third hand is cut short, so it is not scored.
      move(12000, 1, { type: 'resign' }, [{ type: 'gameEnded', winner: 0 }]),
    ];

    expect(recordOf(log, 2)).toEqual({
      startedAt: 1000,
      endedAt: 12000,
      handPenalties: [
        [0, 35],
        [20, 15],
      ],
    });
  });
});

describe('recordOf of Blind Dozen', () => {
  const column = (player: PlayerIndex) => ({
    type: 'columnCleared' as const,
    player,
    column: 0,
    cards: [],
  });
  const ended = (wentOut: PlayerIndex) => ({
    type: 'handEnded' as const,
    handNumber: 1,
    wentOut,
    grids: [[], []],
    points: [4, 9],
    doubled: false,
  });
  const placed = (at: number, events: object[]) =>
    move(at, 0, { type: 'draw', source: 'pile' }, events as Parameters<typeof move>[3]);

  it('counts the cleared columns and the closed hands of each seat', () => {
    const log = [
      deal(0),
      placed(1000, [column(0), ended(1)]),
      placed(2000, [column(1), column(0), ended(1)]),
    ];

    expect(recordOf(log, 2)).toMatchObject({ columns: [2, 1], handsClosed: [0, 2] });
  });

  it('counts the columns of a game that ended within its first hand', () => {
    const log = [deal(0), placed(1000, [column(1)])];

    expect(recordOf(log, 2)).toMatchObject({ columns: [0, 1], handsClosed: [0, 0] });
  });
});

describe('recordOf of Step-up', () => {
  const built = (player: PlayerIndex) => ({
    type: 'built' as const,
    player,
    from: 'own' as const,
    onto: 0,
    card: { id: 1, kind: 'wild' as const },
    number: 1,
  });

  it('counts the cards that each seat played', () => {
    const events = [built(1), built(0), built(1)] as unknown as Parameters<typeof move>[3];
    const log = [deal(0), move(1000, 0, { type: 'draw', source: 'pile' }, events)];

    expect(recordOf(log, 3)).toMatchObject({ cardsPlayed: [1, 2, 0] });
  });
});

describe('summarize', () => {
  it('counts a Block and a hand for each of three seats', () => {
    const seats = summarizeSeats(
      [
        deal(1000),
        discard(2000, 2, ...block(0)),
        discard(3000, 1, ...block(2), {
          type: 'handEnded',
          handNumber: 1,
          wentOut: null,
          reason: 'no-cards',
          penalties: [5, 10, 15],
          advanced: [true, false, true],
        }),
      ],
      3,
    );

    expect(seats).toMatchObject([
      { blocksPlayed: 0, blocksReceived: 1, hands: 1, milestones: 1, penalty: 5 },
      { blocksPlayed: 1, blocksReceived: 0, hands: 1, milestones: 0, penalty: 10 },
      { blocksPlayed: 1, blocksReceived: 1, hands: 1, milestones: 1, penalty: 15 },
    ]);
  });

  it.each(['both-laid-down', 'last-milestone'] as const)(
    'times a turn that a lay down ended: %s',
    (reason) => {
      const ended: GameEvent = {
        type: 'handEnded',
        handNumber: 1,
        wentOut: null,
        reason,
        penalties: [0, 0],
        advanced: [true, true],
      };

      const [first] = summarize([
        deal(1000),
        draw(2000, 0),
        move(3000, 0, { type: 'layDown', groups: [] }, [
          { type: 'laidDown', player: 0, milestone: 0 },
          ended,
        ]),
      ]);

      expect(first.turnMs).toEqual([2000]);
    },
  );

  it('counts no card that was added after a lay down that was taken back', () => {
    const takeBack = (at: number, seat: PlayerIndex) =>
      move(at, seat, { type: 'takeBack' }, [{ type: 'tookBack', player: seat }]);

    const [first] = summarize([
      deal(1000),
      draw(2000, 0),
      layDown(3000, 0),
      hit(4000, 0, 0),
      discard(5000, 0),
      draw(6000, 0),
      hit(7000, 0, 0),
      discard(8000, 0),
      draw(9000, 0),
      layDown(10000, 0),
      hit(11000, 0, 0),
      hit(12000, 0, 1),
      takeBack(13000, 0),
      layDown(14000, 0),
      hit(15000, 0, 0),
      discard(16000, 0),
    ]);

    expect(first.hits).toBe(3);
  });

  it('computes every number of both seats', () => {
    const log = [
      deal(1000),
      draw(2000, 0),
      discard(5000, 0), // seat 0: 4000
      draw(6000, 1),
      drop(7000, 0), // in the turn of seat 1
      rejoin(8000, 0),
      discard(12000, 1, ...block(0)), // seat 1: 7000
      draw(13000, 1),
      layDown(14000, 1),
      hit(15000, 1, 1),
      discard(21000, 1), // seat 1: 9000
      drop(22000, 0),
      rejoin(25000, 0),
      draw(26000, 0),
      discard(30000, 0), // left out: seat 0 dropped
      timeout(60000, 1), // left out
      draw(61000, 0),
      layDown(62000, 0),
      hit(63000, 0, 1),
      // Seat 0 goes out: 5000.
      hit(65000, 0, 0, { type: 'wentOut', player: 0 }, ...handEnd(1, [0, 35], [true, true])),
      draw(68000, 1),
      discard(73000, 1), // seat 1: 8000
      // Nothing is left to draw: the hand ends, and no turn is counted.
      move(75000, 0, { type: 'draw', source: 'pile' }, handEnd(2, [20, 15], [false, false])),
      drop(75500, 1), // in the turn of seat 0
      rejoin(75800, 1),
      draw(76000, 0),
      discard(76500, 0), // seat 0: 1500
      draw(77000, 1),
      // Seat 1 goes out: 3500.
      discard(80000, 1, { type: 'wentOut', player: 1 }, ...handEnd(3, [10, 0], [false, true])),
    ];

    expect(summarize(log)).toEqual([
      {
        hands: 3,
        milestones: 1,
        penalty: 30,
        hits: 2,
        blocksPlayed: 0,
        blocksReceived: 1,
        timeouts: 0,
        drops: 2,
        reconnects: 2,
        turnMs: [4000, 5000, 1500],
      },
      {
        hands: 3,
        milestones: 2,
        penalty: 50,
        hits: 1,
        blocksPlayed: 1,
        blocksReceived: 0,
        timeouts: 1,
        drops: 1,
        reconnects: 1,
        turnMs: [7000, 9000, 8000, 3500],
      },
    ]);
  });

  it("starts the blocker's next turn at the moment of the Block", () => {
    const [blocker, blocked] = summarize([
      deal(0),
      discard(4000, 0, ...block(1)),
      discard(9000, 0),
    ]);

    expect(blocker).toMatchObject({ blocksPlayed: 1, blocksReceived: 0, turnMs: [4000, 5000] });
    expect(blocked).toMatchObject({ blocksPlayed: 0, blocksReceived: 1, turnMs: [] });
  });

  it('leaves out a turn that began while its player was away', () => {
    const [, away] = summarize([
      deal(0),
      drop(1000, 1),
      discard(2000, 0),
      rejoin(30000, 1),
      discard(32000, 1), // left out: away until 30000
      discard(33000, 0),
      discard(37000, 1), // 4000
    ]);

    expect(away.turnMs).toEqual([4000]);
  });

  it('does not count the return after a deploy as a reconnect', () => {
    const [starter] = summarize([
      deal(0),
      { at: 1000, entry: { type: 'rejoin', seat: 0, afterDeploy: true } },
      discard(32000, 0),
    ]);
    expect(starter).toMatchObject({ drops: 0, reconnects: 0, turnMs: [] });
  });

  it('leaves out the first turn of a player who was away at the deal', () => {
    // A drop before the deal is not in the log, but the rejoin is.
    const [starter] = summarize([deal(0), rejoin(30000, 0), discard(32000, 0)]);

    expect(starter.turnMs).toEqual([]);
  });

  it('counts the drop before the deal that a rejoin returns from, only once', () => {
    const [starter] = summarize([deal(0), rejoin(1000, 0), drop(2000, 0), rejoin(3000, 0)]);

    expect(starter).toMatchObject({ drops: 2, reconnects: 2 });
  });

  it('counts no hand in a game resigned in the first hand', () => {
    const seats = summarize([
      deal(0),
      discard(3000, 0),
      move(4000, 1, { type: 'resign' }, [{ type: 'gameEnded', winner: 0 }]),
    ]);

    expect(seats.map((seat) => seat.hands)).toEqual([0, 0]);
    expect(seats.map((seat) => seat.turnMs)).toEqual([[3000], []]);
  });

  it('gives the penalties of the final state for a complete bot game', () => {
    let state = newGame('express', 'summary', 0);
    const log: Logged[] = [deal(0)];
    while (state.status === 'playing' && log.length < 20000) {
      const seat = state.current;
      const intent = chooseAction(viewFor(state, seat));
      const applied = applyAction(state, seat, intent);
      if (!applied.ok) {
        throw new Error(applied.error);
      }
      state = applied.value.state;
      log.push(move(log.length * 1000, seat, intent, applied.value.events));
    }

    expect(state.status).toBe('finished');
    const seats = summarize(log);
    expect(seats.map((seat) => seat.penalty)).toEqual(state.players.map((p) => p.penalty));
    expect(seats.map((seat) => seat.hands)).toEqual([state.handNumber, state.handNumber]);
  });
});

describe('summarize a game of Pile-up', () => {
  const played = (player: PlayerIndex): PileEvent => ({
    type: 'played',
    player,
    cardId: 1,
    face: { kind: 'number', color: 'amber', value: 5 },
    color: 'amber',
  });
  const turnEnded = (player: PlayerIndex): PileEvent => ({ type: 'turnEnded', player });
  const drew = (player: PlayerIndex, reason: 'penalty' | 'caught'): PileEvent => ({
    type: 'drewCards',
    player,
    count: 2,
    reason,
    cardIds: [2, 3],
  });
  const pile = (at: number, seat: PlayerIndex, intent: Intent, events: PileEvent[]): Logged => ({
    at,
    entry: { type: 'move', seat, intent, events },
  });
  const play: Intent = { type: 'play', cardId: 1 };

  it('counts the turns and the hands, without milestones or penalty', () => {
    const seats = summarizeSeats(
      [
        deal(0),
        pile(1000, 0, play, [played(0), turnEnded(0)]),
        pile(1500, 2, { type: 'catch' }, [{ type: 'caught', player: 0, by: 2 }, drew(0, 'caught')]),
        pile(4000, 1, play, [played(1), turnEnded(1), drew(2, 'penalty'), turnEnded(2)]),
        pile(6000, 0, play, [
          played(0),
          { type: 'wentOut', player: 0 },
          turnEnded(0),
          { type: 'handEnded', handNumber: 1, wentOut: 0, scored: 40 },
          { type: 'handStarted', handNumber: 2, starter: 1 },
        ]),
        pile(6700, 1, play, [played(1), turnEnded(1)]),
      ],
      3,
    );

    const hand = { hands: 1, milestones: 0, penalty: 0 };
    expect(seats).toMatchObject([
      { ...hand, turnMs: [1000, 2000] },
      { ...hand, turnMs: [3000, 700] },
      { ...hand, turnMs: [] },
    ]);
  });
});

describe.each([2, 4])('a game of Pile-up of %i', (players) => {
  const last = (players - 1) as PlayerIndex;
  const hand = (at: number, wentOut: PlayerIndex, scored: number): Logged => ({
    at,
    entry: {
      type: 'move',
      seat: wentOut,
      intent: { type: 'play', cardId: 1 },
      events: [
        { type: 'wentOut', player: wentOut },
        { type: 'turnEnded', player: wentOut },
        { type: 'handEnded', handNumber: 1, wentOut, scored },
      ],
    },
  });
  const log = [deal(0), hand(1000, 0, 40), hand(3000, last, 75)];
  const seats = Array.from({ length: players }, (_, seat) => seat);

  it('gives the points that each seat won in each hand', () => {
    expect(recordOf(log, players).handPenalties).toEqual([
      seats.map((seat) => (seat === 0 ? 40 : 0)),
      seats.map((seat) => (seat === last ? 75 : 0)),
    ]);
  });

  it('says who went out in each hand, also for a hand with no points', () => {
    const scoreless = [deal(0), hand(1000, 0, 0), hand(3000, last, 0)];

    expect(recordOf(scoreless, players).handWinners).toEqual([0, last]);
  });

  it('gives a race no points', () => {
    const race = [deal(0), hand(1000, last, 0)];

    expect(recordOf(race, players).handPenalties).toEqual([seats.map(() => 0)]);
  });

  it('sums up hands and turn times, and nothing of the milestone modes', () => {
    const summaries = summarizeSeats(log, players);

    expect(summaries).toHaveLength(players);
    for (const summary of summaries) {
      expect(summary).toMatchObject({
        hands: 2,
        milestones: 0,
        penalty: 0,
        hits: 0,
        blocksPlayed: 0,
        blocksReceived: 0,
      });
    }
    expect(summaries[0]!.turnMs).toEqual([1000]);
    expect(summaries[last]!.turnMs).toEqual([2000]);
  });
});

describe('summarize a pair', () => {
  it('counts a pair as one hit', () => {
    const summary = summarize([deal(0), pairHit(1000, 0)]);
    expect(summary[0].hits).toBe(1);
  });
});

describe('summarize a group whose player on turn leaves', () => {
  const left = (player: PlayerIndex): GameEvent[] => [{ type: 'left', player }];
  const leaving: [string, LogEntry][] = [
    ['forfeit', { type: 'forfeit', seat: 0, events: left(0) }],
    [
      'resign',
      { type: 'move', seat: 0, intent: { type: 'resign' }, events: left(0), passedTurn: true },
    ],
  ];

  it.each(leaving)('starts a new turn after a %s', (_name, entry) => {
    const [, second] = summarizeSeats(
      [
        deal(0),
        hit(1000, 0, 0),
        { at: 60000, entry },
        hit(61000, 1, 1),
        move(62000, 1, { type: 'takeBack' }, [{ type: 'tookBack', player: 1 }]),
        discard(65000, 1),
      ],
      3,
    );

    expect(second!.turnMs).toEqual([5000]);
    expect(second!.hits).toBe(0);
  });

  it('keeps the running turn when somebody resigns out of turn', () => {
    const resign = move(2000, 1, { type: 'resign' }, left(1));

    const [first] = summarizeSeats([deal(0), resign, discard(5000, 0)], 3);

    expect(first!.turnMs).toEqual([5000]);
  });
});
