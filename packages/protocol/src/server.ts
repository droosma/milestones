// The server message schemas: the one validated definition of what the server
// sends over the WebSocket, shared by the server and the web app. The view,
// the events and the error codes mirror the engine types `PlayerView`,
// `GameEvent` and `ActionError` field by field, except that `cardId` of `drew`
// is optional here; the type-level tests in server.test.ts keep them in step.

import { COLORS, MAX_PLAYERS, MIN_PLAYERS, type Result, err, ok } from '@milestones/engine';
import { z } from 'zod';

import { BotLevel, Mode, SeatSummary } from './account.js';
import { ReactionId } from './client.js';
import { PlayerIndex } from './seats.js';

/** One entry per seat, in seat order. */
const perSeat = <T extends z.ZodType>(entry: T) => z.array(entry).min(MIN_PLAYERS).max(MAX_PLAYERS);
const Side = z.enum(['color', 'wild']);
const Color = z.enum(COLORS);
const PointParts = z.array(
  z.object({
    kind: z.enum(['low', 'high', 'wild', 'block']),
    count: z.number(),
    value: z.number(),
  }),
);
const DrawSource = z.enum(['pile', 'discard']);

const Face = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('number'),
    value: z.number(),
    color: Color.nullable(),
    flip: z.boolean(),
  }),
  z.object({ kind: z.literal('wild'), color: Color.nullable(), flip: z.boolean() }),
  z.object({ kind: z.literal('block') }),
]);

const VisibleCard = z.object({ id: z.number(), face: Face });

const ViewMeld = z.object({
  kind: z.enum(['set', 'run', 'colorRun', 'color', 'odd', 'even', 'oddRun', 'evenRun', 'pairRun']),
  cards: z.array(VisibleCard),
  faces: z.array(Face),
  value: z.number().nullable(),
  color: Color.nullable(),
  start: z.number().nullable(),
  end: z.number().nullable(),
});

const PublicPlayer = z.object({
  handCount: z.number(),
  milestone: z.number(),
  laidDown: z.boolean(),
  melds: z.array(ViewMeld),
  penalty: z.number(),
  blocked: z.literal(true).optional(),
  out: z.literal(true).optional(),
  otherSide: z.array(Face).optional(),
});

const TakeBack = z.object({
  groups: z.array(z.array(z.number())),
  added: z.array(z.number()),
});

/** The engine `PlayerView`: everything one player may see of the game. */
export const PlayerView = z.object({
  profileId: z.enum(['standard', 'express', 'flip']),
  you: PlayerIndex,
  side: Side,
  hand: z.array(VisibleCard),
  // At a table of two; a bigger one has `otherSide` per player.
  opponentOtherSide: z.array(Face).nullable(),
  drawTopOtherSide: Face.nullable(),
  players: perSeat(PublicPlayer),
  discardTop: VisibleCard.nullable(),
  discardCount: z.number(),
  drawCount: z.number(),
  current: PlayerIndex,
  step: z.enum(['draw', 'play', 'hand-over']),
  handNumber: z.number(),
  handStarter: PlayerIndex,
  suddenDeath: z.boolean(),
  status: z.enum(['playing', 'finished']),
  winner: PlayerIndex.nullable(),
  endReason: z.enum(['completed', 'resign', 'timeout-forfeit', 'abandon']).nullable(),
  race: z.literal(true).optional(),
  takeBack: TakeBack.optional(),
});

const PileFace = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('number'), color: Color, value: z.number() }),
  z.object({ kind: z.enum(['block', 'turn', 'plusTwo']), color: Color }),
  z.object({ kind: z.enum(['wild', 'wildFour']), color: z.null() }),
]);

const PileCard = z.object({ id: z.number(), face: PileFace });

const Direction = z.union([z.literal(1), z.literal(-1)]);

/** The engine `PileView`: everything one player may see of a Pile-up game. */
export const PileView = z.object({
  profileId: z.literal('pileup'),
  you: PlayerIndex,
  hand: z.array(PileCard),
  playable: z.array(z.number()),
  players: perSeat(
    z.object({
      handCount: z.number(),
      points: z.number(),
      lacks: z.array(Color).optional(),
      out: z.literal(true).optional(),
    }),
  ),
  discardTop: PileCard,
  color: Color.nullable(),
  direction: Direction,
  penalty: z.object({ count: z.number(), kind: z.enum(['plusTwo', 'wildFour']) }).nullable(),
  exposed: PlayerIndex.nullable(),
  drawCount: z.number(),
  discardCount: z.number(),
  current: PlayerIndex,
  step: z.enum(['play', 'drawn']),
  passOn: z.boolean(),
  handNumber: z.number(),
  handStarter: PlayerIndex,
  status: z.enum(['playing', 'finished']),
  winner: PlayerIndex.nullable(),
  endReason: z.enum(['completed', 'resign', 'timeout-forfeit']).nullable(),
  race: z.literal(true).optional(),
});

/** The engine `GameEvent` or `PileEvent` as one viewer receives it: `cardId` is absent on the
 *  opponent's draw from the pile, the one event that would name a hidden card. */
export const ViewerEvent = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('drew'),
    player: PlayerIndex,
    source: DrawSource,
    cardId: z.number().optional(),
  }),
  z.object({ type: z.literal('reshuffled'), drawCount: z.number() }),
  z.object({ type: z.literal('laidDown'), player: PlayerIndex, milestone: z.number() }),
  z.object({ type: z.literal('tookBack'), player: PlayerIndex }),
  z.object({
    type: z.literal('hit'),
    player: PlayerIndex,
    owner: PlayerIndex,
    meldIndex: z.number(),
    cardId: z.number(),
    secondCardId: z.number().optional(),
  }),
  z.object({ type: z.literal('discarded'), player: PlayerIndex, cardId: z.number() }),
  z.object({ type: z.literal('flipped'), player: PlayerIndex, side: Side }),
  z.object({ type: z.literal('blocked'), player: PlayerIndex }),
  z.object({ type: z.literal('turnSkipped'), player: PlayerIndex }),
  z.object({ type: z.literal('wentOut'), player: PlayerIndex }),
  z.object({
    type: z.literal('handEnded'),
    handNumber: z.number(),
    wentOut: PlayerIndex.nullable(),
    // A milestone hand says why it ended and what each seat gets.
    reason: z.enum(['went-out', 'both-laid-down', 'last-milestone', 'no-cards']).optional(),
    penalties: perSeat(z.number()).optional(),
    advanced: perSeat(z.boolean()).optional(),
    parts: perSeat(PointParts).optional(),
    // A Pile-up hand says what its winner scored.
    scored: z.number().optional(),
    // And what the cards left in each hand are worth, by seat.
    held: perSeat(
      z.object({ numbers: z.number(), twenties: z.number(), fifties: z.number() }),
    ).optional(),
  }),
  z.object({ type: z.literal('handStarted'), handNumber: z.number(), starter: PlayerIndex }),
  z.object({ type: z.literal('left'), player: PlayerIndex }),
  z.object({ type: z.literal('timedOut'), player: PlayerIndex, count: z.number() }),
  z.object({ type: z.literal('gameEnded'), winner: PlayerIndex }),
  z.object({
    type: z.literal('played'),
    player: PlayerIndex,
    cardId: z.number(),
    face: PileFace,
    color: Color,
  }),
  z.object({
    type: z.literal('drewCards'),
    player: PlayerIndex,
    count: z.number(),
    reason: z.enum(['turn', 'penalty', 'last-card', 'caught']),
    cardIds: z.array(z.number()).optional(),
  }),
  z.object({ type: z.literal('kept'), player: PlayerIndex }),
  z.object({ type: z.literal('turnEnded'), player: PlayerIndex }),
  z.object({ type: z.literal('directionTurned'), direction: Direction }),
  z.object({ type: z.literal('called'), player: PlayerIndex }),
  z.object({ type: z.literal('caught'), player: PlayerIndex, by: PlayerIndex }),
]);

export type ViewerEvent = z.infer<typeof ViewerEvent>;

type Flat<T> = { [K in keyof T]: T[K] };

type HandEnded = Extract<ViewerEvent, { type: 'handEnded' }>;

type PileOnlyEvent = Extract<
  ViewerEvent,
  {
    type: 'played' | 'drewCards' | 'kept' | 'turnEnded' | 'directionTurned' | 'called' | 'caught';
  }
>;

/** The events that a game of a milestone mode sends. */
export type MilestoneViewerEvent =
  | Exclude<ViewerEvent, HandEnded | PileOnlyEvent>
  | Flat<
      Omit<HandEnded, 'scored' | 'held' | 'reason' | 'penalties' | 'advanced'> &
        Required<Pick<HandEnded, 'reason' | 'penalties' | 'advanced'>>
    >;

/** Why the server refused a message: an engine `ActionError` or
 *  `PileActionError`, or one of the server's own codes. */
export const ErrorCode = z.enum([
  // ActionError
  'game-over',
  'hand-over',
  'not-your-turn',
  'wrong-step',
  'card-not-in-hand',
  'discard-pile-empty',
  'cannot-take-block',
  'already-laid-down',
  'wrong-group-count',
  'duplicate-card',
  'must-lay-down-first',
  'no-such-meld',
  'nothing-to-take-back',
  'block-target-missing',
  'block-target-not-allowed',
  'player-out',
  // PileActionError
  'penalty-pending',
  'no-penalty',
  'wild-four-not-allowed',
  'color-missing',
  'color-not-allowed',
  'nothing-to-call',
  'nobody-to-catch',
  // MeldError
  'too-few-cards',
  'contains-block',
  'no-number-card',
  'mixed-values',
  'mixed-colors',
  'wrong-parity',
  'duplicate-value',
  'not-consecutive',
  'out-of-range',
  'not-pairs',
  // HitError
  'card-does-not-fit',
  'run-is-full',
  'invalid-meld',
  // server
  'bad-message',
  'not-joined',
  'room-full',
  'too-many-games',
  'invite-declined',
  'invite-expired',
  'not-started',
  'claim-too-early',
  'claim-own-turn',
  'expired',
  'unavailable',
  // the waiting room of a group
  'removed',
  'left',
  'seats-changed',
  'not-host',
  'too-few-players',
  'no-free-seat',
]);

export type ErrorCode = z.infer<typeof ErrorCode>;

/** What a player may know about a seat of the room. */
export const SeatInfo = z.object({
  name: z.string().nullable(),
  connected: z.boolean(),
  /** The seat of the bot, not a person. */
  bot: z.literal(true).optional(),
  /** The level of the bot, on its seat. */
  level: BotLevel.optional(),
});

export type SeatInfo = z.infer<typeof SeatInfo>;

/** Sent once after a join. `opponentName` is the name of the other seat, null
 *  while it is empty; before the deal it is whom the game waits for.
 *  `opponentBot` says that the other seat is the bot. */
export const Joined = z.object({
  type: z.literal('joined'),
  seat: PlayerIndex,
  gameId: z.string(),
  opponentName: z.string().nullable(),
  opponentBot: z.literal(true).optional(),
  /** A relaxed game between two players: turns of days, and nobody has to be
   *  there. */
  relaxed: z.literal(true).optional(),
  /** A race: the first through all milestones wins, without penalty points. */
  race: z.literal(true).optional(),
  /** The server answers `PING` with `PONG`. */
  pings: z.literal(true).optional(),
  /** A Pile-up game in which penalties cannot be passed on. */
  passOn: z.literal(false).optional(),
});

/** The game as the viewer sees it now. `deadline` is when the time of the
 *  current turn is over, in epoch milliseconds, and lies in the past after
 *  that; null before the deal, after the end and in a game against the bot,
 *  which has no turn timer. `seedHash` is the hex SHA-256 of
 *  the shuffle seed, null before the deal. `lastHandEnd` comes only with the
 *  first state of a socket that joins a running game after its first hand: the
 *  events of the change that ended the last hand that say how it ended, as the
 *  live `events` message held them. */
export const State = z.object({
  type: z.literal('state'),
  view: z.discriminatedUnion('profileId', [PlayerView, PileView]),
  seats: perSeat(SeatInfo),
  deadline: z.number().int().nullable(),
  seedHash: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .nullable(),
  lastHandEnd: z.array(ViewerEvent).optional(),
  /** In a relaxed game between two players, on a join: what the other player
   *  did since the last turn of the receiving player ended. */
  lastMoves: z.array(ViewerEvent).optional(),
});

/** The events of the last change, filtered for the viewer. */
export const Events = z.object({
  type: z.literal('events'),
  events: z.array(ViewerEvent),
});

export const ErrorMessage = z.object({
  type: z.literal('error'),
  code: ErrorCode,
  message: z.string(),
});

/** The end of the game. `seed` is the revealed shuffle seed. `rematchVotes`
 *  says per seat who asked for a rematch. `rematchRefused` is set only when the
 *  server just refused one, with the seat that cannot start or declined it. `summary` holds
 *  the numbers of the seat that receives the message, never those of the
 *  opponent. `startedAt` (the deal) and `endedAt` are in epoch milliseconds.
 *  `handPenalties` lists the scored hands in play order, each with the penalty
 *  points by seat; in Pile-up with the points that each seat won in the hand.
 *  Only in Pile-up, `handWinners` says for the same hands who went out, or null:
 *  a hand can be won with no points. */
export const GameOver = z.object({
  type: z.literal('gameOver'),
  winner: PlayerIndex,
  endReason: z.enum(['completed', 'resign', 'timeout-forfeit', 'abandon']),
  seed: z.string(),
  rematchVotes: perSeat(z.boolean()),
  rematchGameId: z.string().nullable(),
  rematchRefused: z
    .object({ reason: z.enum(['too-many-games', 'player-gone', 'declined']), seat: PlayerIndex })
    .optional(),
  summary: SeatSummary,
  startedAt: z.number().int(),
  endedAt: z.number().int(),
  handPenalties: z.array(perSeat(z.number())),
  handWinners: z.array(PlayerIndex.nullable()).optional(),
  race: z.literal(true).optional(),
  /** With three and more players: the place of each seat, 1 for the winner,
   *  then by milestones and points; in Pile-up by points, and in a Pile-up race
   *  by the points left in the hand. Equal seats share a place. */
  places: perSeat(z.number().int().positive()).optional(),
  /** In such a game: the seats that resigned or that the others went on
   *  without. Absent until one did. */
  left: z.array(PlayerIndex).optional(),
});

/** The waiting room of a group, before the deal. `seats` holds the players and
 *  bots that sit, then the invited players, whose seats are kept; the other
 *  `size - seats.length` are free. `you` and `host`, the one who made the game,
 *  are indexes into it; `host` is null while they have no seat. `startsAt` is
 *  set while a live game that was started waits for its players. */
export const WaitingRoom = z.object({
  type: z.literal('room'),
  gameId: z.string(),
  mode: Mode,
  pace: z.enum(['live', 'relaxed']),
  race: z.literal(true).optional(),
  passOn: z.literal(false).optional(),
  size: z.number().int().min(MIN_PLAYERS).max(MAX_PLAYERS),
  you: PlayerIndex,
  host: PlayerIndex.nullable(),
  startsAt: z.number().int().nullable(),
  /** Changes when the seats do; `removeSeat` sends it back. */
  revision: z.number().int().nonnegative(),
  seats: z.array(SeatInfo.extend({ state: z.enum(['joined', 'invited', 'bot']) })).max(MAX_PLAYERS),
});

/** A quick reaction of the player of seat `from`, sent to both seats. */
export const Reaction = z.object({
  type: z.literal('reaction'),
  from: PlayerIndex,
  reaction: ReactionId,
});

export const ServerMessage = z.discriminatedUnion('type', [
  Joined,
  State,
  Events,
  ErrorMessage,
  GameOver,
  Reaction,
  WaitingRoom,
]);

export type ServerMessage = z.infer<typeof ServerMessage>;

/** Parses one raw WebSocket frame into a `ServerMessage`. `bad-json` when the
 *  frame is not valid JSON, `bad-message` when it is valid JSON but not one of
 *  the server messages. */
export function parseServerMessage(raw: string): Result<ServerMessage, 'bad-json' | 'bad-message'> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return err('bad-json');
  }
  const result = ServerMessage.safeParse(parsed);
  return result.success ? ok(result.data) : err('bad-message');
}
