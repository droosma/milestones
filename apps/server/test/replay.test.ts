import { runDurableObjectAlarm } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PROFILES, type PlayerIndex, type ProfileId, other } from '@milestones/engine';

import { readLog as readSavedLog } from '../src/games.js';
import type { LogEntry } from '../src/log.js';
import { replay } from '../src/replay.js';

import { GAME_TIMEOUT_MS, playBotGame } from './botClient.js';
import {
  START,
  TURN_MS,
  dealtRoom,
  nextOf,
  readLog,
  readStorage,
  rejoin,
  runningRoom,
  setClock,
} from './helpers.js';

afterEach(() => {
  vi.restoreAllMocks();
});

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

  it('rebuilds a game with a timeout', async () => {
    setClock(START);
    const { stub, creator } = await dealtRoom();
    setClock(START + TURN_MS);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await nextOf(creator, 'events');

    const log = await expectReplay(stub);

    expect(log.map((entry) => entry.type)).toEqual(['deal', 'timeout']);
  });

  it('rebuilds an abandoned game', async () => {
    const { stub, onTurn, waiting } = await runningRoom();
    onTurn.client.close();
    await nextOf(waiting.client, 'state');
    setClock(START + 60_000);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await nextOf(waiting.client, 'events');

    const log = await expectReplay(stub);

    expect(log.map((entry) => entry.type)).toEqual(['deal', 'drop', 'abandon']);
  });

  it('rebuilds a game that a second drop abandoned', async () => {
    const { gameId, stub, onTurn, waiting } = await runningRoom();
    onTurn.client.close();
    await nextOf(waiting.client, 'state');
    const again = await rejoin(gameId, onTurn.player);
    await nextOf(waiting.client, 'state');
    again.close();
    await nextOf(waiting.client, 'events');

    const log = await expectReplay(stub);

    expect(log.map((entry) => entry.type)).toEqual(['deal', 'drop', 'rejoin', 'drop', 'abandon']);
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
    const seat = other(dealt.value.current);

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
