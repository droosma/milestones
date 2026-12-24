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

/** The move that is always allowed: draw from the pile, or discard a card. */
function plainMove({ step, players }: GameState): Intent {
  return step === 'draw'
    ? { type: 'draw', source: 'pile' }
    : { type: 'discard', cardId: players[BOT_SEAT]!.hand[0]!.id };
}

/** The next move of the bot, on its turn. When the bot fails or chooses an
 *  illegal move, logs an error and makes the plain move instead. */
export function playBot(game: StoredGame, level: BotLevel): BotMove {
  try {
    const view = viewFor(game.state, BOT_SEAT);
    const intent = bot.choose(view, level, recall(view, game.seed, game.picked ?? []));
    const applied = applyIntent(game, BOT_SEAT, intent);
    if (applied.ok) {
      return { ...applied.value, intent };
    }
    console.error('the bot chose an illegal move', applied.error);
  } catch (error) {
    console.error('the bot failed', error);
  }
  const intent = plainMove(game.state);
  const applied = applyIntent(game, BOT_SEAT, intent);
  if (!applied.ok) {
    throw new Error(`the plain move of the bot failed: ${applied.error}`);
  }
  return { ...applied.value, intent };
}
