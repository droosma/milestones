import { z } from 'zod';

import { PlayerIndex } from '../seats.js';
import { Color, perSeat } from './common.js';

export const StepupCard = z.discriminatedUnion('kind', [
  z.object({ id: z.number(), kind: z.literal('number'), color: Color, value: z.number() }),
  z.object({ id: z.number(), kind: z.literal('wild') }),
]);

export const StepupSourceKind = z.enum(['hand', 'own', 'discard']);

const StepupSource = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('hand'), cardId: z.number() }),
  z.object({ kind: z.literal('own') }),
  z.object({ kind: z.literal('discard'), pile: z.number() }),
]);

export const StepupView = z.object({
  profileId: z.literal('stepup'),
  you: PlayerIndex,
  hand: z.array(StepupCard),
  fits: z.array(z.object({ from: StepupSource, onto: z.number() })),
  players: perSeat(
    z.object({
      handCount: z.number(),
      pileTop: StepupCard.nullable(),
      pileCount: z.number(),
      discards: z.array(z.array(StepupCard)),
      out: z.literal(true).optional(),
    }),
  ),
  building: z.array(z.object({ number: z.number(), top: StepupCard.nullable() })),
  drawCount: z.number(),
  asideCount: z.number(),
  current: PlayerIndex,
  step: z.literal('play'),
  handNumber: z.number(),
  handStarter: PlayerIndex,
  status: z.enum(['playing', 'finished']),
  winner: PlayerIndex.nullable(),
  endReason: z.enum(['completed', 'resign', 'timeout-forfeit']).nullable(),
  race: z.literal(true).optional(),
});
