import { z } from 'zod';

import { PlayerIndex } from '../seats.js';
import { perSeat } from './common.js';

export const DozenCard = z.object({ id: z.number(), value: z.number() });

/** The engine `DozenView`: everything one player may see of a Blind Dozen game.
 *  A card that lies face down is only `down`, without its id. */
export const DozenView = z.object({
  profileId: z.literal('dozen'),
  you: PlayerIndex,
  players: perSeat(
    z.object({
      grid: z.array(z.union([DozenCard, z.literal('down'), z.null()])),
      points: z.number(),
      out: z.literal(true).optional(),
    }),
  ),
  discardTop: DozenCard,
  drawCount: z.number(),
  discardCount: z.number(),
  drawn: DozenCard.nullable(),
  current: PlayerIndex,
  step: z.enum(['choose', 'drawn']),
  closer: PlayerIndex.nullable(),
  lastTurns: z.array(PlayerIndex),
  handNumber: z.number(),
  handStarter: PlayerIndex,
  status: z.enum(['playing', 'finished']),
  winner: PlayerIndex.nullable(),
  endReason: z.enum(['completed', 'resign', 'timeout-forfeit']).nullable(),
  race: z.literal(true).optional(),
});
