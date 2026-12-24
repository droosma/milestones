// How strong one level is against another, measured in simulated games with
// fixed seeds. Pure: no I/O, and deterministic.

import { type ProfileId } from '../profiles.js';
import { simulateGame } from '../simulate.js';
import { type GameOptions } from '../state.js';
import { type BotLevel } from './level.js';

/** The share of `games` that `strong` wins against `weak`. The seeds are
 *  played in pairs, each level once in each seat. */
export function winRate(
  profileId: ProfileId,
  strong: BotLevel,
  weak: BotLevel,
  games: number,
  options: GameOptions = {},
): number {
  let wins = 0;
  for (let game = 0; game < games; game++) {
    const seat = (game % 2) as 0 | 1;
    const levels: [BotLevel, BotLevel] = seat === 0 ? [strong, weak] : [weak, strong];
    const result = simulateGame(
      profileId,
      `strength-${Math.floor(game / 2)}`,
      levels,
      undefined,
      options,
    );
    wins += result.winner === seat ? 1 : 0;
  }
  return wins / games;
}
