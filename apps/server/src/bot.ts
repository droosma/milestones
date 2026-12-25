// The bot opponent: a seat without a socket. It moves with `chooseAction` of the
// engine, which sees only the view of its own seat and what everybody saw.

import {
  type BotLevel,
  type GameEvent,
  type GameState,
  type PlayerIndex,
  chooseAction,
  recall,
  viewFor,
} from '@milestones/engine';
import type { Intent } from '@milestones/protocol';

import { applyIntent } from './play.js';
import type { StoredGame } from './storage.js';

export const BOT_NAME = 'Milo';
export const BOT_SEAT: PlayerIndex = 1;

/** How the bot chooses; a test replaces it to make it fail. */
export const bot = { choose: chooseAction };

export type BotMove = { game: StoredGame; intent: Intent; events: GameEvent[] };

/** The moves that are always allowed: draw from the pile, or discard a card,
 *  which for a Block in a group also needs who loses a turn. */
function plainMoves({ step, players }: GameState, seat: PlayerIndex): Intent[] {
  if (step === 'draw') {
    return [{ type: 'draw', source: 'pile' }];
  }
  const cardId = players[seat]!.hand[0]!.id;
  const discard = { type: 'discard' as const, cardId };
  const targets = players.flatMap((_, other) => (other === seat ? [] : [other as PlayerIndex]));
  return [discard, ...targets.map((target) => ({ ...discard, target }))];
}

/** The next move of the bot in `seat`, on its turn. When the bot fails or
 *  chooses an illegal move, logs an error and makes a plain move instead. */
export function playBot(game: StoredGame, level: BotLevel, seat = BOT_SEAT): BotMove {
  try {
    const view = viewFor(game.state, seat);
    const intent = bot.choose(view, level, recall(view, game.seed, game.picked ?? []));
    const applied = applyIntent(game, seat, intent);
    if (applied.ok) {
      return { ...applied.value, intent };
    }
    console.error('the bot chose an illegal move', applied.error);
  } catch (error) {
    console.error('the bot failed', error);
  }
  let refused = '';
  for (const intent of plainMoves(game.state, seat)) {
    const applied = applyIntent(game, seat, intent);
    if (applied.ok) {
      return { ...applied.value, intent };
    }
    refused = applied.error;
  }
  throw new Error(`the plain move of the bot failed: ${refused}`);
}
