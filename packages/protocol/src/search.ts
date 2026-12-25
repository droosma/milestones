// The search for a live game against a stranger: the query of its WebSocket,
// `GET /api/search/live`, and what the server sends over it. The client sends
// nothing: closing the socket ends the search.

import { type Result, err, ok } from '@milestones/engine';
import { z } from 'zod';

import { BotLevel } from './account.js';

/** What is searched for. `race` is `1` for a race; `level` is that of the bot,
 *  should nobody be found. */
export const LiveSearchQuery = z.object({
  mode: z.enum(['standard', 'express', 'flip']),
  race: z.literal('1').optional(),
  level: BotLevel.optional(),
});
export type LiveSearchQuery = z.infer<typeof LiveSearchQuery>;

export const LiveSearchMessage = z.discriminatedUnion('type', [
  /** The search waits, for `waitedMs` already. Sent on connect, and again when
   *  a match did not start because the other player did not join. */
  z.object({
    type: z.literal('searching'),
    waitedMs: z.number().int().nonnegative(),
    /** The server answers `PING` with `PONG`. */
    pings: z.literal(true).optional(),
  }),
  /** A game to join within 15 seconds. `bot` says whether the opponent is the
   *  bot, at `level`, and not a person. */
  z.object({
    type: z.literal('matched'),
    gameId: z.string(),
    bot: z.boolean(),
    level: BotLevel.optional(),
    pings: z.literal(true).optional(),
  }),
  /** The search ended without a game; the socket closes. */
  z.object({
    type: z.literal('refused'),
    code: z.enum(['too-many-games', 'replaced', 'not-joined', 'unavailable']),
  }),
]);
export type LiveSearchMessage = z.infer<typeof LiveSearchMessage>;

/** Parses one raw WebSocket frame of a search. */
export function parseLiveSearchMessage(
  raw: string,
): Result<LiveSearchMessage, 'bad-json' | 'bad-message'> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return err('bad-json');
  }
  const result = LiveSearchMessage.safeParse(parsed);
  return result.success ? ok(result.data) : err('bad-message');
}
