// A move of a dealt game: the engine decides, the room stores and sends.

import {
  type ActionError,
  type GameEvent,
  type PlayerIndex,
  type Result,
  applyAction,
  ok,
} from '@milestones/engine';
import type { Intent } from '@milestones/protocol';

import type { StoredGame } from './storage.js';

/** Applies `intent` for `seat`. Returns the game to store and the events of the
 *  move, or the first rule the move breaks. */
export function applyIntent(
  game: StoredGame,
  seat: PlayerIndex,
  intent: Intent,
): Result<{ game: StoredGame; events: GameEvent[] }, ActionError> {
  const applied = applyAction(game.state, seat, intent);
  if (!applied.ok) {
    return applied;
  }
  const { state, events } = applied.value;
  return ok({ game: { ...game, state }, events });
}

/** The events as `viewer` may see them. A stub that passes every event on; the
 *  task `rt.room.privacy` adds the filter. */
export function eventsFor(events: GameEvent[], viewer: PlayerIndex): GameEvent[] {
  void viewer;
  return events;
}
