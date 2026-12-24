import { env } from 'cloudflare:workers';
import { describe, expect, it, vi } from 'vitest';

import {
  PROFILES,
  type PlayerIndex,
  type ProfileId,
  applyAbandon,
  applyTimeout,
  newGame,
  duelOpponent,
} from '@milestones/engine';

import { readLog as readSavedLog } from '../src/games.js';
import type { LogEntry } from '../src/log.js';
import { replay } from '../src/replay.js';
import { summarize as summarizeSeats } from '../src/summary.js';

import { GAME_TIMEOUT_MS, playBotGame } from './botClient.js';
import { START, readLog, readStorage } from './helpers.js';
import type { SeatSummary } from '@milestones/protocol';

const summarize = (log: Parameters<typeof summarizeSeats>[0]) =>
  summarizeSeats(log, 2) as [SeatSummary, SeatSummary];

type Stub = Parameters<typeof readStorage>[0];

/** The log of a room, and what a replay must rebuild from it. */
async function record(stub: Stub) {
  const { room, game } = await readStorage(stub);
  return { mode: room.mode, seed: game!.seed, state: game!.state, log: await readLog(stub) };
}

async function expectReplay(stub: Stub) {
  const { mode, seed, state, log } = await record(stub);
  expect(replay(mode, seed, log)).toEqual({ ok: true, value: state });
  return log;
}

/** The database alone, without the room, rebuilds the final state. */
async function expectSavedReplay(stub: Stub) {
  const { room, game } = await readStorage(stub);
  const row = await vi.waitFor(async () => {
    const saved = await env.DB.prepare('SELECT mode, seed, starter FROM games WHERE id = ?')
      .bind(room.gameId)
      .first<{ mode: ProfileId; seed: string; starter: PlayerIndex }>();
    expect(saved).not.toBeNull();
    return saved!;
  });
  const log = (await readSavedLog(env.DB, room.gameId))!.map(({ entry }) => entry);
  expect(log[0]).toEqual({ type: 'deal', starter: row.starter });
  expect(replay(row.mode, row.seed, log)).toEqual({ ok: true, value: game!.state });
}

describe('replay of a stored log', () => {
  it.each(Object.keys(PROFILES) as ProfileId[])(
    'rebuilds a finished %s game',
    async (mode) => {
      const { stub } = await playBotGame(`replay-${mode}`, mode);

      await expectReplay(stub);
      await expectSavedReplay(stub);
    },
    GAME_TIMEOUT_MS,
  );

  it('rebuilds an old game that three timeouts in a row ended, with its numbers', () => {
    let state = newGame('express', 'seed', 0);
    const log: LogEntry[] = [{ type: 'deal', starter: 0 }];
    while (state.status === 'playing') {
      const seat = state.current;
      const timedOut = applyTimeout(state);
      if (!timedOut.ok) {
        throw new Error('timeout failed');
      }
      state = timedOut.value.state;
      log.push({ type: 'timeout', seat, events: timedOut.value.events });
    }

    expect(state.endReason).toBe('timeout-forfeit');
    expect(replay('express', 'seed', log)).toEqual({ ok: true, value: state });
    const summaries = summarize(log.map((entry) => ({ at: START, entry })));
    expect(summaries[duelOpponent(state.winner!, 2) as 0 | 1].timeouts).toBe(3);
  });

  it('rebuilds an old abandoned game, with its numbers', () => {
    const dealt = newGame('express', 'seed', 0);
    const abandoned = applyAbandon(dealt, 0);
    if (!abandoned.ok) {
      throw new Error(abandoned.error);
    }
    const log: LogEntry[] = [
      { type: 'deal', starter: 0 },
      { type: 'drop', seat: 0 },
      { type: 'abandon', seat: 0, events: abandoned.value.events },
    ];

    expect(replay('express', 'seed', log)).toEqual({ ok: true, value: abandoned.value.state });
    expect(abandoned.value.state).toMatchObject({ winner: 1, endReason: 'abandon' });
    expect(summarize(log.map((entry) => ({ at: START, entry })))[0]).toMatchObject({ drops: 1 });
  });

  it(
    'gives the index of the first entry after a removed move',
    async () => {
      const { stub } = await playBotGame('replay-gap', 'express');
      const { mode, seed, log } = await record(stub);

      // Without its draw, the first turn cannot go on.
      expect(replay(mode, seed, log.toSpliced(1, 1))).toEqual({
        ok: false,
        error: { index: 1, error: 'wrong-step' },
      });
    },
    GAME_TIMEOUT_MS,
  );

  it('refuses a log that does not start with its one deal', () => {
    const deal = { type: 'deal', starter: 0 } as const;

    expect(replay('express', 'seed', [])).toMatchObject({ error: { index: 0 } });
    expect(replay('express', 'seed', [{ type: 'drop', seat: 0 }])).toMatchObject({
      error: { index: 0 },
    });
    expect(replay('express', 'seed', [deal, deal])).toMatchObject({ error: { index: 1 } });
  });

  it('refuses a timeout of the player who is not on turn', () => {
    const dealt = replay('express', 'seed', [{ type: 'deal', starter: 0 }]);
    if (!dealt.ok) {
      throw new Error(dealt.error.error);
    }
    const seat = duelOpponent(dealt.value.current, 2);

    const log: LogEntry[] = [
      { type: 'deal', starter: 0 },
      { type: 'timeout', seat, events: [] },
    ];

    expect(replay('express', 'seed', log)).toEqual({
      ok: false,
      error: { index: 1, error: 'not-your-turn' },
    });
  });
});
