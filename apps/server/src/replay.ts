// A game rebuilt from its event log: the engine plays every entry again.

import { type ModeId, type Result, applyAbandon, applyTimeout, err, ok } from '@milestones/engine';
import type { GameState } from '@milestones/engine';

import type { LogEntry } from './log.js';
import { type AnyState, engineOf } from './play.js';

/** The entries after the deal that change the game. */
type PlayedEntry = Extract<LogEntry, { type: 'move' | 'forfeit' | 'timeout' | 'abandon' }>;

/** Plays one entry on `state`, or says why it does not fit. */
function applyEntry(
  mode: ModeId,
  state: AnyState,
  entry: PlayedEntry,
): Result<{ state: AnyState }, string> {
  const engine = engineOf(mode);
  switch (entry.type) {
    case 'move':
      return engine.apply(state, entry.seat, entry.intent);
    // Entries of earlier versions, which had milestone games only.
    case 'abandon':
      return applyAbandon(state as GameState, entry.seat);
    case 'forfeit':
      // Only the player on turn can fail to respond.
      return entry.seat === state.current ? engine.forfeit(state) : err('not-your-turn');
    case 'timeout': {
      // `applyTimeout` takes no seat: it always times out the current player.
      if (entry.seat !== state.current) {
        return err('not-your-turn');
      }
      const timedOut = applyTimeout(state as GameState);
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
  mode: ModeId,
  seed: string,
  log: readonly LogEntry[],
): Result<AnyState, { index: number; error: string }> {
  const [first, ...rest] = log;
  if (first?.type !== 'deal') {
    return err({ index: 0, error: 'no-deal' });
  }
  let state = engineOf(mode).deal(seed, first.starter, {
    race: first.race,
    passOn: first.passOn,
    ...(first.players && { players: first.players }),
  });
  for (const [i, entry] of rest.entries()) {
    // A lost or restored connection does not change the game.
    if (entry.type === 'drop' || entry.type === 'rejoin') {
      continue;
    }
    const applied = entry.type === 'deal' ? err('second-deal') : applyEntry(mode, state, entry);
    if (!applied.ok) {
      return err({ index: i + 1, error: applied.error });
    }
    state = applied.value.state;
  }
  return ok(state);
}
