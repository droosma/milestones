// Who plays whom in a live search (DESIGN.md section 8): a pure function of the
// searches that wait and the time.

import type { ProfileId } from '@milestones/engine';

import { LIVE_BOT_AFTER_MS, LIVE_STRUCK_WAIT_MS } from './clock.js';

export type LiveSearch = {
  playerId: string;
  mode: ProfileId;
  race: boolean;
  askedAt: number;
  /** 3 strikes or more in the last 20 games. */
  struck: boolean;
  /** The last stranger the player played, if any. */
  lastStranger: string | null;
  /** The players this one blocked. */
  blocked: string[];
};

export type Choice<T> = {
  /** Who gets a game together, the longer waiting player first. */
  pairs: [T, T][];
  /** Who gets a game against the bot. */
  bots: T[];
};

/** Whether the two may play each other at `now`. */
function fits(a: LiveSearch, b: LiveSearch, now: number): boolean {
  const open = (search: LiveSearch) => now - search.askedAt >= LIVE_STRUCK_WAIT_MS;
  return (
    a.playerId !== b.playerId &&
    a.mode === b.mode &&
    a.race === b.race &&
    !a.blocked.includes(b.playerId) &&
    !b.blocked.includes(a.playerId) &&
    (a.struck === b.struck || open(a.struck ? a : b))
  );
}

const areLast = (a: LiveSearch, b: LiveSearch) =>
  a.lastStranger === b.playerId || b.lastStranger === a.playerId;

/** The longest waiting player chooses first. The last stranger comes last, then
 *  a player of the other kind (with or without strikes), then the longest
 *  waiting one goes first. Whoever finds nobody and waited long enough gets the
 *  bot. */
export function choose<T extends LiveSearch>(searches: readonly T[], now: number): Choice<T> {
  const waiting = [...searches].sort((a, b) => a.askedAt - b.askedAt);
  const taken = new Set<string>();
  const choice: Choice<T> = { pairs: [], bots: [] };
  for (const mine of waiting) {
    if (taken.has(mine.playerId)) continue;
    const rank = (other: T) =>
      (areLast(mine, other) ? 2 : 0) + (mine.struck !== other.struck ? 1 : 0);
    // The sort keeps the order of waiting among equals.
    const best = waiting
      .filter((other) => !taken.has(other.playerId) && fits(mine, other, now))
      .sort((a, b) => rank(a) - rank(b))[0];
    if (best) {
      taken.add(mine.playerId).add(best.playerId);
      choice.pairs.push([mine, best]);
    }
  }
  choice.bots = waiting.filter(
    ({ playerId, askedAt }) => !taken.has(playerId) && now - askedAt >= LIVE_BOT_AFTER_MS,
  );
  return choice;
}

/** When time alone next changes the choice for this search, after `now`. */
export function nextChange(
  { askedAt, struck }: LiveSearch | { askedAt: number; struck: boolean },
  now: number,
) {
  const open = askedAt + LIVE_STRUCK_WAIT_MS;
  return struck && open > now ? open : askedAt + LIVE_BOT_AFTER_MS;
}
