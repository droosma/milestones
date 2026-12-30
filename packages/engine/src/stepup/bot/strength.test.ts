import { describe, expect, it } from 'vitest';
import { winShare } from './test-helpers.js';

const MATCHES = 100;

describe('the levels of Step-up', () => {
  it.each([
    ['normal', 'easy', 2, 0.8],
    ['normal', 'easy', 4, 0.8],
    ['hard', 'normal', 2, 0.7],
    ['hard', 'normal', 4, 0.65],
  ] as const)(
    'let %s win more games than %s with %i players',
    (strong, weak, players, floor) => {
      const share = winShare(strong, weak, players, MATCHES);
      console.log(`${strong} against ${weak}, ${players} players: ${(share * 100).toFixed(1)}%`);
      expect(share).toBeGreaterThan(floor);
    },
    60_000,
  );
});
