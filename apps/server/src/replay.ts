// A game rebuilt from its event log: the engine plays every entry again.

import {
  type GameState,
  type ProfileId,
  type Result,
  applyAbandon,
  applyAction,
  applyTimeout,
  applyTimeoutForfeit,
  err,
  newGame,
  ok,
} from '@milestones/engine';

import type { LogEntry } from './log.js';

/** The entries after the deal that change the game. */
type PlayedEntry = Extract<LogEntry, { type: 'move' | 'forfeit' | 'timeout' | 'abandon' }>;

/** Plays one entry on `state`, or says why it does not fit. */
function applyEntry(state: GameState, entry: PlayedEntry): Result<{ state: GameState }, string> {
  switch (entry.type) {
    case 'move':
      return applyAction(state, entry.seat, entry.intent);
    case 'abandon':
      return applyAbandon(state, entry.seat);
    case 'forfeit':
      // Only the player on turn can fail to respond.
      return entry.seat === state.current ? applyTimeoutForfeit(state) : err('not-your-turn');
    case 'timeout': {
      // `applyTimeout` takes no seat: it always times out the current player.
      if (entry.seat !== state.current) {
        return err('not-your-turn');
      }
      const timedOut = applyTimeout(state);
      if (timedOut.ok) {
        return timedOut;
      }
      const { error } = timedOut;
      return err(typeof error === 'string' ? error : error.cause);
    }
  }
}

/** Rebuilds the game of a room from its mode, seed and log. Returns the final
 *  state, or the index of the first entry that does not fit and why. */
export function replay(
  mode: ProfileId,
  seed: string,
  log: readonly LogEntry[],
): Result<GameState, { index: number; error: string }> {
  const [first, ...rest] = log;
  if (first?.type !== 'deal') {
    return err({ index: 0, error: 'no-deal' });
  }
  let state = newGame(mode, seed, first.starter, {
    race: first.race,
    ...(first.players && { players: first.players }),
  });
  for (const [i, entry] of rest.entries()) {
    // A lost or restored connection does not change the game.
    if (entry.type === 'drop' || entry.type === 'rejoin') {
      continue;
    }
    const applied = entry.type === 'deal' ? err('second-deal') : applyEntry(state, entry);
    if (!applied.ok) {
      return err({ index: i + 1, error: applied.error });
    }
    state = applied.value.state;
  }
  return ok(state);
}
