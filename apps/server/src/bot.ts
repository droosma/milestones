// The bot opponent: a seat without a socket. It moves with the bot of the engine,
// which sees only the view of its own seat and what everybody saw.

import type { BotLevel, ModeId, PlayerIndex } from '@milestones/engine';
import type { Intent } from '@milestones/protocol';

import { type AnyEvent, applyIntent, engineOf } from './play.js';
import type { StoredGame } from './storage.js';

export { bot } from './play.js';

export const BOT_NAME = 'Milo';
export const BOT_SEAT: PlayerIndex = 1;

export type BotMove = { game: StoredGame; intent: Intent; events: AnyEvent[] };

/** The next move of the bot in `seat`, on its turn. When the bot fails or
 *  chooses an illegal move, logs an error and makes a plain move instead. */
export function playBot(mode: ModeId, game: StoredGame, level: BotLevel, seat = BOT_SEAT): BotMove {
  const engine = engineOf(mode);
  try {
    const intent = engine.botMove(game, level, seat);
    const applied = applyIntent(mode, game, seat, intent);
    if (applied.ok) {
      return { ...applied.value, intent };
    }
    console.error('the bot chose an illegal move', applied.error);
  } catch (error) {
    console.error('the bot failed', error);
  }
  let refused = '';
  for (const intent of engine.plainMoves(game.state, seat)) {
    const applied = applyIntent(mode, game, seat, intent);
    if (applied.ok) {
      return { ...applied.value, intent };
    }
    refused = applied.error;
  }
  throw new Error(`the plain move of the bot failed: ${refused}`);
}
