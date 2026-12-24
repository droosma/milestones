import { describe, expect, it } from 'vitest';

import { PROFILES } from '@milestones/engine';

import {
  CLAIM_QUIET_MS,
  IDLE_GAME_MS,
  JOIN_TIMEOUT_MS,
  KEEP_FINISHED_MS,
  RELAXED_INVITE_TTL_MS,
  REMATCH_TTL_MS,
  deadlineAfterMove,
  nextAlarm,
  saveDelay,
  turnSeconds,
  voteEndsAt,
} from '../src/clock.js';
import type { Room, StoredGame } from '../src/storage.js';

const room = { createdAt: 1_000, seats: [{}, {}] } as unknown as Room;
const game = (movedAt: number) => ({ movedAt }) as StoredGame;

describe('turnSeconds', () => {
  it.each(['standard', 'express', 'flip'] as const)('is the live timer of %s', (mode) => {
    expect(turnSeconds(mode)).toBe(PROFILES[mode].turnSeconds);
  });
});

describe('nextAlarm', () => {
  it('is the unjoined expiry before the deal', () => {
    expect(nextAlarm(room, null, 2_000)).toBe(1_000 + JOIN_TIMEOUT_MS);
  });

  it('counts the expiry from the second player once there is one', () => {
    const joined = { ...room, waitingSince: 1_500 };
    expect(nextAlarm(joined, null, 2_000)).toBe(1_500 + JOIN_TIMEOUT_MS);
  });

  it('waits a day without a move in a running game, whatever the turn time', () => {
    expect(nextAlarm(room, game(1_500), 2_000)).toBe(1_500 + IDLE_GAME_MS);
  });

  it('is never before now', () => {
    expect(nextAlarm(room, game(1_500), 2_000 + IDLE_GAME_MS)).toBe(2_000 + IDLE_GAME_MS);
  });
});

describe('the times of a relaxed room', () => {
  const relaxed = { ...room, pace: 'relaxed', invitedId: 'bo' } as Room;
  const bot = { ...relaxed, seats: [{}, { bot: true }] } as unknown as Room;
  const dealt = { ...relaxed, seats: [{}, { playerId: 'bo' }] } as unknown as Room;

  it('waits 7 days for the friend', () => {
    expect(nextAlarm(relaxed, null, 2_000)).toBe(1_000 + RELAXED_INVITE_TTL_MS);
  });

  it('waits 10 minutes for the deal of a bot room, not 7 days', () => {
    const undealt = { ...bot, invitedId: undefined };
    expect(nextAlarm(undealt, null, 2_000)).toBe(1_000 + JOIN_TIMEOUT_MS);
  });

  it('keeps a game between two players 14 days, one against the bot 30', () => {
    expect(nextAlarm(dealt, game(1_500), 2_000)).toBe(1_500 + 14 * IDLE_GAME_MS);
    expect(nextAlarm(bot, game(1_500), 2_000)).toBe(1_500 + 30 * IDLE_GAME_MS);
  });

  it('fires for the next write of the open games', () => {
    const due = { ...game(1_500), rowDue: { at: 7_000, attempts: 1 } };
    expect(nextAlarm(dealt, due, 2_000)).toBe(7_000);
  });
});

describe('deadlineAfterMove', () => {
  it.each([
    ['keeps the time of the turn', 10_000, 60_000],
    ['leaves a claim some seconds after a move at the end', 55_000, 55_000 + CLAIM_QUIET_MS],
    ['gives the full time again after it is over', 60_000, 120_000],
  ])('%s', (_case, now, expected) => {
    expect(deadlineAfterMove(60_000, 60_000, now)).toBe(expected);
  });
});

describe('nextAlarm after the end', () => {
  const ended = (nextSaveAt: number | null, rematchRetryAt: number | null) =>
    ({ createdAt: 1_000, ending: { nextSaveAt, rematchRetryAt } }) as Room;

  it.each([
    ['only the save', 5_000, null, 5_000],
    ['only the rematch retry', null, 6_000, 6_000],
    ['the save first', 5_000, 6_000, 5_000],
    ['the rematch retry first', 7_000, 6_000, 6_000],
    ['nothing left', null, null, null],
  ])('handles %s', (_case, save, retry, expected) => {
    expect(nextAlarm(ended(save, retry), game(1_500), 2_000)).toBe(expected);
  });
});

describe('nextAlarm of a saved room', () => {
  const saved = (rematchRetryAt: number | null) =>
    ({
      ending: { endedAt: 1_000, saved: true, nextSaveAt: null, rematchRetryAt },
    }) as Room;

  it.each([
    ['only the deletion', null, 2_000, 1_000 + KEEP_FINISHED_MS],
    ['the rematch retry first', 6_000, 2_000, 6_000],
    ['a deletion that is overdue', null, 2_000 + KEEP_FINISHED_MS, 2_000 + KEEP_FINISHED_MS],
  ])('handles %s', (_case, retry, now, expected) => {
    expect(nextAlarm(saved(retry), game(1_500), now)).toBe(expected);
  });
});

describe('voteEndsAt', () => {
  const voted = (rematchVotes: [boolean, boolean], rematchGameId: string | null = null) =>
    ({ rematchVotes, rematchGameId, rematchAskedAt: 1_000 }) as Room;

  it.each([
    ['one vote', voted([false, true]), 1_000 + REMATCH_TTL_MS],
    ['no vote', voted([false, false]), null],
    ['both votes and no room', voted([true, true]), 1_000 + REMATCH_TTL_MS],
    ['an open rematch', voted([true, false], 'next'), null],
  ])('handles %s', (_case, room, expected) => {
    expect(voteEndsAt(room)).toBe(expected);
  });
});

describe('saveDelay', () => {
  it.each([
    [1, 5_000],
    [2, 10_000],
    [3, 20_000],
    [10, 2_560_000],
    [11, 3_600_000],
    [100, 3_600_000],
  ])('waits after failure %i', (attempts, delay) => {
    expect(saveDelay(attempts)).toBe(delay);
  });
});
