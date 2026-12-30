import {
  type ActionError,
  type DozenActionError,
  type DozenEvent,
  type DozenView,
  type StepupActionError,
  type StepupEvent,
  type StepupView,
  type GameEvent,
  type GameState,
  type PileActionError,
  type PileEvent,
  type PileView,
  type PlayerView,
  newGame,
  viewFor,
} from '@milestones/engine';
import { describe, expect, expectTypeOf, it } from 'vitest';

import {
  type ErrorCode,
  type MilestoneViewerEvent,
  type ServerMessage,
  type ViewerEvent,
  parseServerMessage,
} from './index.js';

/** Parses a message object the way the client receives it: as one JSON frame. */
const parseJson = (message: unknown) => parseServerMessage(JSON.stringify(message));

const bad = { ok: false, error: 'bad-message' };

const seats = [
  { name: 'Ada', connected: true },
  { name: null, connected: false },
];

const stateMessage = (view: PlayerView) => ({
  type: 'state',
  view,
  seats,
  deadline: 1_800_000_000_000,
  seedHash: 'a1'.repeat(32),
});

const view = viewFor(newGame('flip', 'seed', 0), 0);

const joined = { type: 'joined', seat: 1, gameId: 'game-1', opponentName: 'Ada' };

const gameOver = {
  type: 'gameOver',
  winner: 0,
  endReason: 'abandon',
  seed: 'seed',
  rematchVotes: [false, true],
  rematchGameId: null,
  summary: {
    hands: 2,
    milestones: 1,
    penalty: 25,
    hits: 3,
    blocksPlayed: 1,
    blocksReceived: 0,
    timeouts: 0,
    drops: 1,
    reconnects: 1,
    turnMs: [1200, 800],
  },
  startedAt: 1_800_000_000_000,
  endedAt: 1_800_000_120_000,
  handPenalties: [
    [0, 25],
    [10, 0],
  ],
};

const events: GameEvent[] = [
  { type: 'drew', player: 0, source: 'pile', cardId: 1 },
  { type: 'reshuffled', drawCount: 40 },
  { type: 'laidDown', player: 0, milestone: 2 },
  { type: 'hit', player: 0, owner: 1, meldIndex: 0, cardId: 2 },
  { type: 'discarded', player: 0, cardId: 3 },
  { type: 'flipped', player: 0, side: 'wild' },
  { type: 'blocked', player: 1 },
  { type: 'turnSkipped', player: 1 },
  { type: 'wentOut', player: 0 },
  {
    type: 'handEnded',
    handNumber: 1,
    wentOut: null,
    reason: 'no-cards',
    penalties: [0, 25],
    advanced: [true, false],
  },
  { type: 'handStarted', handNumber: 2, starter: 1 },
  { type: 'timedOut', player: 1, count: 2 },
  { type: 'gameEnded', winner: 0 },
];

describe('parseServerMessage', () => {
  it('round-trips a state with a real engine view', () => {
    const message = stateMessage(view);
    expect(parseJson(message)).toEqual({ ok: true, value: message });
  });

  it('round-trips a state with a meld on the table', () => {
    const state: GameState = newGame('flip', 'seed', 0);
    const [card, ...hand] = state.players[0]!.hand;
    const meld = {
      kind: 'set' as const,
      cards: [card!],
      faces: [card!.front],
      value: 3,
      color: null,
      start: null,
      end: null,
    };
    const withMeld: GameState = {
      ...state,
      players: [{ ...state.players[0]!, hand, melds: [meld] }, state.players[1]!],
    };
    const message = stateMessage(viewFor(withMeld, 1));
    expect(parseJson(message)).toEqual({ ok: true, value: message });
  });

  it('parses a state before the deal ends and after the end', () => {
    const message = { ...stateMessage(view), deadline: null, seedHash: null };
    expect(parseJson(message)).toEqual({ ok: true, value: message });
  });

  it('parses a joined', () => {
    expect(parseJson(joined)).toEqual({ ok: true, value: joined });
  });

  it('parses every game event', () => {
    const message = { type: 'events', events };
    expect(parseJson(message)).toEqual({ ok: true, value: message });
  });

  it('parses a pile draw without its card id', () => {
    const message = { type: 'events', events: [{ type: 'drew', player: 1, source: 'pile' }] };
    expect(parseJson(message)).toEqual({ ok: true, value: message });
  });

  it('parses an error with an engine code and with a server code', () => {
    for (const code of ['not-your-turn', 'run-is-full', 'room-full', 'expired']) {
      const message = { type: 'error', code, message: 'Refused.' };
      expect(parseJson(message)).toEqual({ ok: true, value: message });
    }
  });

  it('parses a game over', () => {
    expect(parseJson(gameOver)).toEqual({ ok: true, value: gameOver });
  });

  it('refuses malformed messages', () => {
    const state = stateMessage(view);
    const malformed: unknown[] = [
      null,
      [],
      { type: 'fly' },
      { ...joined, seat: 6 },
      { ...joined, gameId: undefined },
      { ...state, view: { ...view, hand: undefined } },
      { ...state, seats: [seats[0]] },
      { ...state, deadline: 'soon' },
      { ...state, deadline: undefined },
      { ...state, deadline: 1.5 },
      { ...state, seedHash: 'abc' },
      { type: 'events', events: [{ type: 'drew', player: 0 }] },
      { type: 'error', code: 'oops', message: 'Refused.' },
      { ...gameOver, winner: null },
      { ...gameOver, endReason: 'draw' },
      { ...gameOver, summary: undefined },
      { ...gameOver, startedAt: undefined },
      { ...gameOver, endedAt: 'soon' },
      { ...gameOver, handPenalties: [[0]] },
    ];
    for (const message of malformed) {
      expect(parseJson(message)).toEqual(bad);
    }
  });

  /** The messages with a list that has one entry per seat, with `count` entries. */
  const perSeatMessages = (count: number): [string, unknown][] => {
    const list = <T>(entry: T): T[] => Array.from({ length: count }, () => entry);
    const state = stateMessage(view);
    const handEnded = {
      type: 'handEnded',
      handNumber: 1,
      wentOut: null,
      reason: 'no-cards',
      penalties: list(5),
      advanced: list(true),
    };
    const parts = list([{ kind: 'low', count: 1, value: 5 }]);
    return [
      ['view.players', { ...state, view: { ...view, players: list(view.players[0]!) } }],
      ['seats', { ...state, seats: list(seats[0]!) }],
      ['penalties and advanced', { type: 'events', events: [handEnded] }],
      ['parts', { type: 'events', events: [{ ...handEnded, parts }] }],
      ['rematchVotes', { ...gameOver, rematchVotes: list(false) }],
      ['handPenalties', { ...gameOver, handPenalties: [list(5)] }],
    ];
  };

  it.each([3, 6])('parses %i entries in every list with one entry per seat', (count) => {
    for (const [name, message] of perSeatMessages(count)) {
      expect(parseJson(message), name).toEqual({ ok: true, value: message });
    }
  });

  it('refuses 7 entries in every list with one entry per seat', () => {
    for (const [name, message] of perSeatMessages(7)) {
      expect(parseJson(message), name).toEqual(bad);
    }
  });

  it('refuses non-JSON with bad-json', () => {
    expect(parseServerMessage('{oops}')).toEqual({ ok: false, error: 'bad-json' });
  });
});

describe('ServerMessage types', () => {
  // Type-level: these fail "npm run typecheck" when a schema drifts from the
  // engine. Equality, not only assignability, so that a field or a variant the
  // engine gains is not silently stripped or refused.
  type Message<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

  it('types the view, the events and the error codes as the engine does', () => {
    type Drew = Extract<GameEvent, { type: 'drew' }>;
    type ViewerDrew = Extract<ViewerEvent, { type: 'drew' }>;
    type DrewCards = Extract<PileEvent, { type: 'drewCards' }>;
    type ViewerDrewCards = Extract<ViewerEvent, { type: 'drewCards' }>;
    type Ended = { type: 'handEnded' };
    expectTypeOf<Message<'state'>['view']>().toEqualTypeOf<
      PlayerView | PileView | DozenView | StepupView
    >();
    expectTypeOf<Message<'events'>['events'][number]>().toEqualTypeOf<ViewerEvent>();
    // A viewer event is an engine event, but for the optional `cardId` of `drew`.
    expectTypeOf<Exclude<MilestoneViewerEvent, ViewerDrew>>().toEqualTypeOf<
      Exclude<GameEvent, Drew>
    >();
    // Of Pile-up: `handEnded` has one shape with the milestone one.
    expectTypeOf<Required<ViewerDrewCards>>().toEqualTypeOf<DrewCards>();
    expectTypeOf<Exclude<PileEvent, DrewCards | Ended>>().toExtend<ViewerEvent>();
    expectTypeOf<PileEvent>().toExtend<ViewerEvent>();
    expectTypeOf<DozenEvent>().toExtend<ViewerEvent>();
    expectTypeOf<StepupEvent>().toExtend<ViewerEvent>();
    expectTypeOf<Required<ViewerDrew>>().toEqualTypeOf<Drew>();
    expectTypeOf<Omit<ViewerDrew, 'cardId'>>().toEqualTypeOf<Omit<Drew, 'cardId'>>();
    expectTypeOf<GameEvent>().toExtend<ViewerEvent>();
    // Every code is an engine error or one of the server's own, so a code the
    // engine drops does not stay behind.
    type EngineError = ActionError | PileActionError | DozenActionError | StepupActionError;
    expectTypeOf<Extract<ErrorCode, EngineError>>().toEqualTypeOf<EngineError>();
    expectTypeOf<Exclude<ErrorCode, EngineError>>().toEqualTypeOf<
      | 'bad-message'
      | 'not-joined'
      | 'room-full'
      | 'too-many-games'
      | 'invite-declined'
      | 'invite-expired'
      | 'not-started'
      | 'claim-too-early'
      | 'claim-own-turn'
      | 'expired'
      | 'unavailable'
      | 'removed'
      | 'left'
      | 'seats-changed'
      | 'not-host'
      | 'too-few-players'
      | 'no-free-seat'
    >();
    expectTypeOf<Message<'gameOver'>['endReason']>().toEqualTypeOf<
      NonNullable<GameState['endReason']>
    >();
  });
});
