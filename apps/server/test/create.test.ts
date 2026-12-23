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
import { ORIGIN, createRoom, signIn as signInAs } from './helpers.js';

const createGame = (body: string, headers: Record<string, string> = {}) =>
  SELF.fetch(`${ORIGIN}/api/games`, { method: 'POST', headers, body });

const readRoom = (stub: DurableObjectStub) =>
  runInDurableObject(stub, (_room, state) => getRoom(state.storage));

describe('POST /api/games', () => {
  it('creates a room that holds the caller in seat 0', async () => {
    const before = Date.now();
    const { gameId, host, stub } = await createRoom();

    const room = await readRoom(stub);
    expect(room).toEqual({
      gameId,
      mode: 'express',
      createdAt: expect.any(Number),
      seats: [
        { playerId: host.id, name: 'Ana', connected: false, graceUsed: false },
        { playerId: null, name: null, connected: false, graceUsed: false },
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

  it('gives every game its own id', async () => {
    const first = await createRoom();
    const second = await createRoom();

    expect(second.gameId).not.toBe(first.gameId);
  });

  it('answers 401 without a session', async () => {
    const response = await createGame(JSON.stringify({ mode: 'express', name: 'Ana' }), {
      origin: ORIGIN,
    });

    expect(response.status).toBe(401);
  });

  it.each([
    ['an unknown mode', JSON.stringify({ mode: 'turbo' })],
    ['a missing mode', JSON.stringify({})],
    ['a body that is not an object', 'null'],
    ['a body that is not JSON', 'express'],
    ['an empty body', ''],
  ])('answers 400 for %s', async (_case, body) => {
    const { cookie } = await signInAs();

    const response = await createGame(body, { cookie, origin: ORIGIN });

    expect(response.status).toBe(400);
  });
});

describe('POST /api/games as a signed-in player', () => {
  const DAY = 24 * 60 * 60 * 1000;

  async function signIn(seenAt = Date.now()) {
    const player = await signInAs('Mira', seenAt);
    return { player, cookie: player.cookie };
  }

  const create = (cookie: string, body: object, origin = ORIGIN) =>
    SELF.fetch(`${ORIGIN}/api/games`, {
      method: 'POST',
      headers: { cookie, origin },
      body: JSON.stringify(body),
    });

  const seatZero = async (response: Response) => {
    const { gameId } = await response.json<{ gameId: string }>();
    const id = env.GAME_ROOM.idFromString(gameId);
    return (await readRoom(env.GAME_ROOM.get(id)))?.seats[0];
  };

  it.each([
    ['only the mode', { mode: 'express' }],
    ['another name, which is ignored', { mode: 'express', name: 'Mallory' }],
  ])('seats the player under the account name for %s', async (_case, body) => {
    const { player, cookie } = await signIn();

    const response = await create(cookie, body);

    expect(response.status).toBe(201);
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await seatZero(response)).toEqual({
      playerId: player.id,
      name: 'Mira',
      connected: false,
      graceUsed: false,
    });
  });

  it('renews the cookie of a session last seen two days ago', async () => {
    const { cookie } = await signIn(Date.now() - 2 * DAY);

    const response = await create(cookie, { mode: 'express' });

    expect(response.status).toBe(201);
    expect(response.headers.get('Set-Cookie')).toContain(`${cookie}; HttpOnly`);
  });

  it('answers 403 from a foreign origin', async () => {
    const { cookie } = await signIn();

    const response = await create(cookie, { mode: 'express' }, 'https://evil.test');

    expect(response.status).toBe(403);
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

  it('deletes a room with two players that was never dealt', async () => {
    const { stub } = await createRoom();
    await runInDurableObject(stub, async (_room, state) => {
      const room = (await getRoom(state.storage))!;
      room.seats[1] = {
        playerId: 'guest',
        name: 'Bo',
        connected: true,
        graceUsed: false,
      };
      await putRoom(state.storage, room);
    });

    expect(await runDurableObjectAlarm(stub)).toBe(true);

    expect(await readRoom(stub)).toBeUndefined();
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
      appendEvent(state.storage, 1000, { type: 'drop', seat: 1 });
      appendEvent(state.storage, 2000, { type: 'rejoin', seat: 1 });

      expect(listEvents(state.storage)).toEqual([
        { at: 1000, entry: { type: 'drop', seat: 1 } },
        { at: 2000, entry: { type: 'rejoin', seat: 1 } },
      ]);
    });
  });
});
