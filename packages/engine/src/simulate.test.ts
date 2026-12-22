// Bot-versus-bot full-game simulation: every rule together over many turns.
// Catches stuck games, illegal actions and lost cards that unit tests miss.

import { describe, expect, it, vi } from 'vitest';
import * as fc from 'fast-check';

import { type SimulationResult, simulateGame } from './simulate.js';
import { PROFILE_IDS } from './test-helpers.js';

// A full game takes seconds: the 30-seed tests need more than the default.
vi.setConfig({ testTimeout: 120_000 });

/** The 30 fixed seeds every profile plays. */
const SEEDS = Array.from({ length: 30 }, (_, i) => `sim-${i}`);

describe('simulateGame', () => {
  for (const profileId of PROFILE_IDS) {
    describe(profileId, () => {
      it('finishes 30 games with a winner, no illegal action and no lost card', () => {
        const results: SimulationResult[] = [];
        let flips = 0;
        for (const seed of SEEDS) {
          const result = simulateGame(profileId, seed);
          expect(result.final.status).toBe('finished');
          expect(result.winner).toBeDefined();
          results.push(result);
          flips += result.flips;
        }

        // Flip: the side in play switches at least once across the seeds.
        if (profileId === 'flip') {
          expect(flips).toBeGreaterThan(0);
        }

        // Information, not an assertion: the average per profile.
        const avg = (pick: (result: SimulationResult) => number): string =>
          (results.reduce((sum, result) => sum + pick(result), 0) / results.length).toFixed(1);
        console.log(
          `[simulate] ${profileId}: avg hands ${avg((r) => r.hands)}, ` +
            `avg actions ${avg((r) => r.actions)}, avg flips ${avg((r) => r.flips)}`,
        );
      });
    });
  }

  for (const profileId of PROFILE_IDS) {
    it(`finishes for any seed string (${profileId})`, () => {
      fc.assert(
        fc.property(fc.string(), (seed) => {
          const result = simulateGame(profileId, seed);
          expect(result.final.status).toBe('finished');
          expect(result.winner).toBeDefined();
        }),
        { numRuns: 50 },
      );
    });
  }

  it('finishes the seeds that stalled forever (issues #179 and #180)', () => {
    // Seeds that stalled before the reshuffle cap: a hand ran on forever
    // because neither player could lay down and the piles reshuffled without
    // limit. With at most one reshuffle per hand, every hand ends.
    const stalled = ["cX'u7*I", '0*', '&5', '{"zF4z'];
    for (const seed of stalled) {
      const result = simulateGame('express', seed);
      expect(result.final.status).toBe('finished');
      expect(result.winner).toBeDefined();
    }
  });

  it('finishes the Flip seeds where both bots kept swapping wilds', () => {
    // Both had laid down and took the wild the other discarded, which no meld
    // could take: the draw pile never ran out, so the hand never ended.
    for (const seed of ['pQGJ', '#y+r*@C']) {
      expect(simulateGame('flip', seed).final.status).toBe('finished');
    }
  });

  for (const profileId of PROFILE_IDS) {
    it(`gives the same result twice for the same seed (${profileId})`, () => {
      const seed = 'sim-7';
      expect(simulateGame(profileId, seed)).toEqual(simulateGame(profileId, seed));
    });
  }
});
