import { newGame } from '@milestones/engine';
import { SELF, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import {
  type StoredGame,
  appendEvent,
  getGame,
  getRoom,
  listEvents,
  putGame,
  putRoom,
} from '../src/storage.js';

const createGame = (body: string) =>
  SELF.fetch('https://example.com/api/games', { method: 'POST', body });

async function createRoom(name = 'Ana') {
  const response = await createGame(JSON.stringify({ mode: 'express', name }));
  expect(response.status).toBe(201);
  const created = await response.json<{ gameId: string; token: string }>();
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(created.gameId));
  return { ...created, stub };
}

const readRoom = (stub: DurableObjectStub) =>
  runInDurableObject(stub, (_room, state) => getRoom(state.storage));

describe('POST /api/games', () => {
  it('creates a room that holds the caller in seat 0', async () => {
    const before = Date.now();
    const { gameId, token, stub } = await createRoom();

    expect(token).toMatch(/^[0-9a-f-]{36}$/);
    const room = await readRoom(stub);
    expect(room).toEqual({
      gameId,
      mode: 'express',
      createdAt: expect.any(Number),
      seats: [
        { token, name: 'Ana', connected: false, graceUsed: false },
        { token: null, name: null, connected: false, graceUsed: false },
      ],
      rematchOf: null,
      rematchVotes: [false, false],
      rematchGameId: null,
    });
    expect(room?.createdAt).toBeGreaterThanOrEqual(before);
    await runInDurableObject(stub, async (_room, state) => {
      expect(await getGame(state.storage)).toBeUndefined();
      expect(await state.storage.getAlarm()).toBe(room!.createdAt + 10 * 60 * 1000);
    });
  });

  it('trims the name', async () => {
    const { stub } = await createRoom('  Ana  ');

    expect((await readRoom(stub))?.seats[0].name).toBe('Ana');
  });

  it('gives every game its own id and token', async () => {
    const first = await createRoom();
    const second = await createRoom();

    expect(second.gameId).not.toBe(first.gameId);
    expect(second.token).not.toBe(first.token);
  });

  it.each([
    ['an unknown mode', JSON.stringify({ mode: 'turbo', name: 'Ana' })],
    ['a missing mode', JSON.stringify({ name: 'Ana' })],
    ['a missing name', JSON.stringify({ mode: 'express' })],
    ['a blank name', JSON.stringify({ mode: 'express', name: '   ' })],
    ['a name of 21 characters', JSON.stringify({ mode: 'express', name: 'a'.repeat(21) })],
    ['a body that is not an object', 'null'],
    ['a body that is not JSON', 'express'],
    ['an empty body', ''],
  ])('answers 400 for %s', async (_case, body) => {
    const response = await createGame(body);

    expect(response.status).toBe(400);
  });
});

describe('GameRoom expiry alarm', () => {
  it('deletes a room whose seat 1 is empty', async () => {
    const { stub } = await createRoom();

    expect(await runDurableObjectAlarm(stub)).toBe(true);

    await runInDurableObject(stub, async (_room, state) => {
      expect((await state.storage.list()).size).toBe(0);
    });
  });

  it('keeps a room whose seat 1 is filled', async () => {
    const { stub } = await createRoom();
    await runInDurableObject(stub, async (_room, state) => {
      const room = (await getRoom(state.storage))!;
      room.seats[1] = { token: 'guest', name: 'Bo', connected: true, graceUsed: false };
      await putRoom(state.storage, room);
    });

    expect(await runDurableObjectAlarm(stub)).toBe(true);

    expect((await readRoom(stub))?.seats[1].name).toBe('Bo');
  });
});

describe('stored game', () => {
  it('reads back a dealt engine state unchanged', async () => {
    const { stub } = await createRoom();
    const game: StoredGame = {
      state: newGame('flip', 'seed', 0),
      seed: 'seed',
      seedHash: 'a1'.repeat(32),
      deadline: 1_800_000_000_000,
      pausedRemaining: null,
      graceDeadline: null,
    };

    await runInDurableObject(stub, async (_room, state) => {
      await putGame(state.storage, game);

      expect(await getGame(state.storage)).toEqual(game);
    });
  });
});

describe('event log', () => {
  it('returns the appended events in order', async () => {
    const { stub } = await createRoom();

    await runInDurableObject(stub, (_room, state) => {
      appendEvent(state.storage, 1000, { type: 'draw' });
      appendEvent(state.storage, 2000, { type: 'discard' });

      expect(listEvents(state.storage)).toEqual([
        { seq: 1, at: 1000, json: '{"type":"draw"}' },
        { seq: 2, at: 2000, json: '{"type":"discard"}' },
      ]);
    });
  });
});
