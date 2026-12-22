// Abandon (DESIGN.md section 6): the server calls `applyAbandon` when a
// player leaves for good, so a game can end instead of stalling. An abandon
// hurts the leaving player's reliability, unlike a resign, so the result
// tells it apart from a resign (`endReason: 'abandon'`) and from a timeout
// forfeit. The function is pure: it returns a new state and never mutates
// its input.

import { type GameEvent } from './actions.js';
import { type Result, err, ok } from './result.js';
import { type GameState, type PlayerIndex, other } from './state.js';

/** Ends a running game: the abandoning player leaves for good and the other
 *  player wins. Like `resign` it is allowed at any time while the game is
 *  `'playing'` — also when it is not the player's turn and also between
 *  hands — but the end reason tells the abandon apart from a resign: an
 *  abandon hurts the server's reliability scoring, a resign does not.
 *  Returns the new state and the `gameEnded` event, or `game-over` when the
 *  game is already finished. */
export function applyAbandon(
  state: GameState,
  player: PlayerIndex,
): Result<{ state: GameState; events: GameEvent[] }, 'game-over'> {
  if (state.status === 'finished') {
    return err('game-over');
  }

  const winner = other(player);
  return ok({
    state: {
      ...state,
      status: 'finished',
      winner,
      endReason: 'abandon',
      step: 'hand-over',
    },
    events: [{ type: 'gameEnded', winner }],
  });
}
