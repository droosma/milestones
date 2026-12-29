import { z } from 'zod';

import { PlayerIndex } from '../seats.js';
import { Color, perSeat } from './common.js';

export const PileFace = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('number'), color: Color, value: z.number() }),
  z.object({ kind: z.enum(['block', 'turn', 'plusTwo']), color: Color }),
  z.object({ kind: z.enum(['wild', 'wildFour']), color: z.null() }),
]);

const PileCard = z.object({ id: z.number(), face: PileFace });

export const Direction = z.union([z.literal(1), z.literal(-1)]);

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
