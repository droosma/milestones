import { describe, expect, it } from 'vitest';

import { PROFILES } from '@milestones/engine';

import { JOIN_TIMEOUT_MS, nextAlarm, turnSeconds } from '../src/clock.js';
import type { Room, StoredGame } from '../src/storage.js';

const room = { createdAt: 1_000 } as Room;
const game = (deadline: number | null, graceDeadline: number | null) =>
  ({ deadline, graceDeadline }) as StoredGame;

describe('turnSeconds', () => {
  it.each(['standard', 'express', 'flip'] as const)('is the live timer of %s', (mode) => {
    expect(turnSeconds(mode)).toBe(PROFILES[mode].turnSeconds);
  });
});

describe('nextAlarm', () => {
  it('is the unjoined expiry before the deal', () => {
    expect(nextAlarm(room, null, 2_000)).toBe(1_000 + JOIN_TIMEOUT_MS);
  });

  it.each([
    ['only the turn deadline', 5_000, null, 5_000],
    ['only the grace deadline', null, 6_000, 6_000],
    ['the turn deadline first', 5_000, 6_000, 5_000],
    ['the grace deadline first', 7_000, 6_000, 6_000],
    ['a time that has passed', 1_500, null, 2_000],
    ['neither deadline', null, null, null],
  ])('handles %s', (_case, deadline, grace, expected) => {
    expect(nextAlarm(room, game(deadline, grace), 2_000)).toBe(expected);
  });
});
