// Abandon (DESIGN.md section 6): the older rule that ended a game when a
// player stayed disconnected. No live game ends this way any more;
// `applyAbandon` replays the logs of games saved before. The function is pure:
// it returns a new state and never mutates its input.

import { type GameEvent } from './actions.js';
import { type Result, err, ok } from './result.js';
import { type GameState, type PlayerIndex, duelOpponent } from './state.js';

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

  const winner = duelOpponent(player, state.players.length);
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
