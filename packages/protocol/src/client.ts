// The client message schemas: the one validated definition of what a client
// may send over the WebSocket, shared by the server and the web app. The game
// intents carry the same shapes as the engine `Action`
// (packages/engine/src/actions.ts): the server parses a message and applies
// the intent with `applyAction` unchanged.

import { COLORS, type Result, err, ok } from '@milestones/engine';
import { z } from 'zod';

import { BotLevel } from './account.js';
import { PlayerIndex } from './seats.js';

/** The name rule of a display name: trimmed, then 1 to 20 characters. */
export const PlayerName = z.string().trim().min(1).max(20);

/** Joins a game or reconnects to one. The sign-in of the socket names the
 *  player. */
export const Join = z.object({ type: z.literal('join') });

/** Takes the top card of the draw pile or of the discard pile. Pile-up and Blind
 *  Dozen have no `source`: they draw from the draw pile. */
export const Draw = z.object({
  type: z.literal('draw'),
  source: z.enum(['pile', 'discard']).optional(),
});

/** Pile-up: plays one card. `color` is for a Wild; `call` calls the last card. */
export const Play = z.object({
  type: z.literal('play'),
  cardId: z.number(),
  color: z.enum(COLORS).optional(),
  call: z.boolean().optional(),
});

/** Pile-up: keeps the drawn card, which ends the turn. */
export const Keep = z.object({ type: z.literal('keep') });

/** Pile-up: takes the penalty. */
export const Take = z.object({ type: z.literal('take') });

/** Pile-up: calls the own last card. */
export const Call = z.object({ type: z.literal('call') });

/** Pile-up: catches the player who did not call their last card. */
export const Catch = z.object({ type: z.literal('catch') });

const slot = z.number().int().min(0);

export const TakeDiscard = z.object({ type: z.literal('takeDiscard'), slot });

export const Place = z.object({ type: z.literal('place'), slot });

export const Flip = z.object({ type: z.literal('flip'), slot });

const pile = z.number().int().min(0);

/** Step-up: plays one card on the building pile `onto`: a card of the hand, or
 *  the top card of the own pile or of an own discard pile. */
export const Build = z.object({
  type: z.literal('build'),
  from: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('hand'), cardId: z.number() }),
    z.object({ kind: z.literal('own') }),
    z.object({ kind: z.literal('discard'), pile }),
  ]),
  onto: pile,
});

/** Step-up: ends the turn with one card of the hand on an own discard pile. */
export const EndTurn = z.object({ type: z.literal('endTurn'), cardId: z.number(), pile });

/** Step-up: ends the turn with an empty hand. */
export const EndTurnEmpty = z.object({ type: z.literal('endTurnEmpty') });

/** One group of cards laid down at once: a set, or a run with an optional
 *  start. The same shape as the engine `MeldGroup`. */
export const MeldGroup = z.object({
  cardIds: z.array(z.number()),
  runStart: z.number().optional(),
});

/** Lays down the milestone groups for this hand. */
export const LayDown = z.object({
  type: z.literal('layDown'),
  groups: z.array(MeldGroup),
});

/** Takes back the lay down of this turn, with the cards added since. */
export const TakeBack = z.object({ type: z.literal('takeBack') });

/** `takeBack` and `layDown` in one step. */
export const ChangeLayDown = z.object({
  type: z.literal('changeLayDown'),
  groups: z.array(MeldGroup),
});

/** Plays a card of the hand on one of the laid melds; `end` only applies
 *  to a run hit at its low or high end. `secondCardId` adds a pair. */
export const Hit = z.object({
  type: z.literal('hit'),
  cardId: z.number(),
  /** The other card of a pair on a run of pairs. */
  secondCardId: z.number().optional(),
  owner: PlayerIndex,
  meldIndex: z.number().int().min(0),
  end: z.enum(['low', 'high']).optional(),
});

/** Ends the turn by discarding one card of the hand. */
export const Discard = z.object({
  type: z.literal('discard'),
  cardId: z.number(),
  /** Who loses a turn to a Block, while more than two play. */
  target: PlayerIndex.optional(),
});

/** Concedes the game. */
export const Resign = z.object({
  type: z.literal('resign'),
});

/** Ends the game because the player on turn did not respond in time. */
export const ClaimTimeout = z.object({
  type: z.literal('claimTimeout'),
});

/** Asks for a rematch from the result screen. */
export const Rematch = z.object({
  type: z.literal('rematch'),
});

/** The quick reactions a player can send. Only the id travels, never text. */
export const ReactionId = z.enum(['clap', 'sweat', 'wow', 'party', 'think', 'wave']);

export type ReactionId = z.infer<typeof ReactionId>;

/** Sends a quick reaction to both players. It is no move. */
export const React = z.object({
  type: z.literal('react'),
  reaction: ReactionId,
});

/** Says whether the page of the player is hidden: a hidden page does not count
 *  as having the game open, so the player hears of their turn. */
export const Visibility = z.object({
  type: z.literal('visibility'),
  hidden: z.boolean(),
});

/** In the waiting room of a group: the one who made it starts the game. */
export const Start = z.object({ type: z.literal('start') });

/** In the waiting room: the one who made it adds a bot to a free seat. */
export const AddBot = z.object({
  type: z.literal('addBot'),
  level: BotLevel.optional(),
});

/** In the waiting room: the one who made it frees a seat of the `room`
 *  message: removes a player or a bot, or takes back an invite. `revision` is
 *  that of the message, so that the index still means the same seat. */
export const RemoveSeat = z.object({
  type: z.literal('removeSeat'),
  seat: PlayerIndex,
  revision: z.number().int().nonnegative(),
});

export const ClientMessage = z.discriminatedUnion('type', [
  Join,
  Draw,
  Play,
  Keep,
  Take,
  Call,
  Catch,
  TakeDiscard,
  Place,
  Flip,
  Build,
  EndTurn,
  EndTurnEmpty,
  LayDown,
  TakeBack,
  ChangeLayDown,
  Hit,
  Discard,
  Resign,
  ClaimTimeout,
  Rematch,
  React,
  Visibility,
  Start,
  AddBot,
  RemoveSeat,
]);

export type ClientMessage = z.infer<typeof ClientMessage>;

/** The client messages that carry a game intent: everything except `join`,
 *  `claimTimeout`, `rematch`, `react`, `visibility` and those of the waiting
 *  room, which the server handles itself. Every intent has the same
 *  shape as the engine `Action`, `PileAction`, `DozenAction` or
 *  `StepupAction`; the type-level test in client.test.ts keeps
 *  the two in step. */
export type Intent = Exclude<
  ClientMessage,
  | { type: 'join' }
  | { type: 'claimTimeout' }
  | { type: 'rematch' }
  | { type: 'react' }
  | { type: 'visibility' }
  | { type: 'start' }
  | { type: 'addBot' }
  | { type: 'removeSeat' }
>;

/** Parses one raw WebSocket frame into a `ClientMessage`. `bad-json` when
 *  the frame is not valid JSON, `bad-message` when it is valid JSON but not
 *  one of the client messages. */
export function parseClientMessage(raw: string): Result<ClientMessage, 'bad-json' | 'bad-message'> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return err('bad-json');
  }
  const result = ClientMessage.safeParse(parsed);
  return result.success ? ok(result.data) : err('bad-message');
}
