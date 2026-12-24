// The games of the simulation, recorded before the engine took any number of
// seats: the same seed must still give the same game.
import { describe, expect, it } from 'vitest';

import { simulateGame } from './simulate.js';

/** FNV-1a: short, and enough to notice any difference. */
function digest(value: unknown): string {
  let hash = 0x811c9dc5;
  for (const char of JSON.stringify(value)) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

const play = (mode: 'express' | 'standard' | 'flip', seed: string, race = false) => {
  const { final, ...game } = simulateGame(mode, seed, undefined, undefined, { race });
  return `${mode}${race ? ' race' : ''} ${seed}: seat ${game.winner} won, ${game.hands} hands, ${game.actions} actions, ${game.turns} turns, ${game.flips} flips, ${digest(final)}`;
};

describe('the recorded simulations', () => {
  it('gives the same games for the same seeds', () => {
    expect([
      play('express', 'recorded-1'),
      play('express', 'recorded-2'),
      play('express', 'recorded-3', true),
      play('standard', 'recorded-1'),
      play('standard', 'recorded-2'),
      play('flip', 'recorded-1'),
      play('flip', 'recorded-2', true),
    ]).toMatchInlineSnapshot(`
      [
        "express recorded-1: seat 1 won, 13 hands, 260 actions, 113 turns, 0 flips, debb6039",
        "express recorded-2: seat 1 won, 12 hands, 260 actions, 114 turns, 0 flips, 55fdc0ca",
        "express race recorded-3: seat 1 won, 10 hands, 185 actions, 87 turns, 0 flips, 88c3f049",
        "standard recorded-1: seat 0 won, 13 hands, 439 actions, 190 turns, 0 flips, ef193b61",
        "standard recorded-2: seat 0 won, 11 hands, 421 actions, 182 turns, 0 flips, 829a3c1d",
        "flip recorded-1: seat 0 won, 12 hands, 421 actions, 168 turns, 20 flips, 58c40f70",
        "flip race recorded-2: seat 0 won, 10 hands, 144 actions, 61 turns, 6 flips, d37b022e",
      ]
    `);
  });
});
