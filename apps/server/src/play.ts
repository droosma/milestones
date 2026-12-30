// The one seam between a room and the engines: the game of the mode of the room
// chooses the engine.

import {
  type GameId,
  type ModeId,
  type PlayerIndex,
  type Result,
  gameOf,
  ok,
} from '@milestones/engine';
import type { Intent } from '@milestones/protocol';

import { dozenGame } from './play/dozen.js';
import type { AnyEvent, Engine, MoveError, ServerGame } from './play/engine.js';
import { milestonesGame } from './play/milestones.js';
import { pileUpGame } from './play/pileup.js';
import { stepupGame } from './play/stepup.js';
import type { StoredGame } from './storage.js';

export { type AnyEvent, type AnyState, type MoveError, bot } from './play/engine.js';
export { EXPOSED_BOT_DELAY_MS } from './play/pileup.js';
export { activeSeats } from './play/seats.js';

export const SERVER_GAMES: Record<GameId, ServerGame> = {
  milestones: milestonesGame,
  pileup: pileUpGame,
  dozen: dozenGame,
  stepup: stepupGame,
};

export const serverGameOf = (mode: ModeId): ServerGame => SERVER_GAMES[gameOf(mode).id];

export const engineOf = (mode: ModeId): Engine => serverGameOf(mode).engine(mode);

/** Applies `intent` for `seat`. Returns the game to store and the events of the
 *  move, or the first rule the move breaks. */
export function applyIntent(
  mode: ModeId,
  game: StoredGame,
  seat: PlayerIndex,
  intent: Intent,
): Result<{ game: StoredGame; events: AnyEvent[] }, MoveError> {
  const applied = engineOf(mode).apply(game.state, seat, intent);
  if (!applied.ok) {
    return applied;
  }
  const { state, events } = applied.value;
  return ok({ game: { ...game, state }, events });
}
