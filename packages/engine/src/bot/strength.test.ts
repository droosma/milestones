// A small check of the levels: games with fixed seeds and a known result, so
// that a change of the bot is noticed. It does not measure the strength:
// `npm run bot:strength` does (docs/engine.md).

import { describe, expect, it } from 'vitest';

import { type ProfileId } from '../profiles.js';
import { simulateGame } from '../simulate.js';
import { type BotLevel } from './level.js';
import { winRate } from './strength.js';

/** `[mode, race, levels, seed, winner, actions]`. A change of the bot changes
 *  these: run the measurement, then write the new results here. */
const GAMES: [ProfileId, boolean, [BotLevel, BotLevel], string, number, number][] = [
  ['standard', false, ['normal', 'easy'], 'strength-0', 0, 405],
  ['standard', false, ['normal', 'easy'], 'strength-1', 0, 379],
  ['standard', false, ['hard', 'normal'], 'strength-0', 0, 354],
  ['standard', true, ['normal', 'easy'], 'strength-0', 0, 316],
  ['standard', true, ['normal', 'easy'], 'strength-1', 0, 281],
  ['standard', true, ['hard', 'normal'], 'strength-0', 0, 247],
  ['express', false, ['normal', 'easy'], 'strength-0', 0, 296],
  ['express', false, ['normal', 'easy'], 'strength-1', 0, 349],
  ['express', false, ['hard', 'normal'], 'strength-0', 0, 249],
  ['express', true, ['normal', 'easy'], 'strength-0', 0, 218],
  ['express', true, ['normal', 'easy'], 'strength-1', 0, 259],
  ['express', true, ['hard', 'normal'], 'strength-0', 0, 150],
  ['flip', false, ['normal', 'easy'], 'strength-0', 0, 348],
  ['flip', false, ['normal', 'easy'], 'strength-1', 0, 406],
  ['flip', false, ['hard', 'normal'], 'strength-0', 0, 259],
  ['flip', true, ['normal', 'easy'], 'strength-0', 0, 164],
  ['flip', true, ['normal', 'easy'], 'strength-1', 1, 209],
  ['flip', true, ['hard', 'normal'], 'strength-0', 0, 117],
];

describe('the levels', () => {
  it.each(GAMES)(
    'in %s, race %s, play %j with seed %s as before',
    (mode, race, levels, seed, winner, actions) => {
      const result = simulateGame(mode, seed, levels, undefined, { race });
      expect({ winner: result.winner, actions: result.actions }).toEqual({ winner, actions });
    },
    // A few games take seconds on a busy machine.
    30_000,
  );

  it('are compared by the share of games, each level once in each seat', () => {
    // Easy wins one game of the four, so both seats and both results count.
    expect(winRate('express', 'normal', 'easy', 4)).toBe(0.75);
  });
});
