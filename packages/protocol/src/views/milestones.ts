import { z } from 'zod';

import { PlayerIndex } from '../seats.js';
import { Color, Side, perSeat } from './common.js';

export const Face = z.discriminatedUnion('kind', [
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
