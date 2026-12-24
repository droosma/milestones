// The strength of the levels, measured in simulated games with fixed seeds.
// The tests play a small version. The full measurement of 400 games per mode:
//   BOT_GAMES=400 npx vitest run packages/engine/src/bot/strength.test.ts

import { describe, expect, it, vi } from 'vitest';

import { PROFILE_IDS } from '../test-helpers.js';
import { winRate } from './strength.js';

const FULL = Number(process.env.BOT_GAMES ?? 0);

vi.setConfig({ testTimeout: FULL > 0 ? 3_600_000 : 300_000 });

describe.each(PROFILE_IDS)('the levels in %s', (mode) => {
  it.each([
    ['normal', 'easy', 0.65, 60],
    ['hard', 'normal', 0.55, 40],
  ] as const)('%s beats %s', (strong, weak, share, games) => {
    const rate = winRate(mode, strong, weak, FULL || games);
    // The table of the measurement.
    process.stdout.write(
      `${mode} ${strong} vs ${weak}: ${(rate * 100).toFixed(1)}% of ${FULL || games}\n`,
    );
    expect(rate).toBeGreaterThanOrEqual(share);
  });
});
