import { SELF, createExecutionContext, runDurableObjectAlarm } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import worker from '../src/index.js';
import { MAX_OPEN_GAMES, claimOpenGame, listOpenGames } from '../src/openGames.js';
import { ORIGIN, type SignedIn, connectAs, nextOf, signIn } from './helpers.js';

afterEach(() => {
  vi.restoreAllMocks();
});

const HOUR = 60 * 60 * 1000;

const post = ({ cookie }: SignedIn) =>
  SELF.fetch(`${ORIGIN}/api/games`, {
    method: 'POST',
    headers: { cookie, origin: ORIGIN },
    body: JSON.stringify({ mode: 'express' }),
  });

async function create(player: SignedIn) {
  const response = await post(player);
  expect(response.status).toBe(201);
  return response.json<{ gameId: string }>();
}

const createMany = async (player: SignedIn, count: number) => {
  const games = [];
  for (let i = 0; i < count; i++) games.push(await create(player));
  return games;
};

async function join(gameId: string, player: SignedIn) {
  const client = await connectAs(gameId, player);
  client.join();
  return client;
}

const openIds = async (player: SignedIn) =>
  (await listOpenGames(env.DB, player.id, Date.now())).map((game) => game.gameId).sort();

describe('the limit of open games', () => {
  it('refuses a sixth game, and frees a place after a resign', async () => {
    const ana = await signIn();
    const [first] = await createMany(ana, MAX_OPEN_GAMES);

    const sixth = await post(ana);

    expect(sixth.status).toBe(409);
    expect(await sixth.json()).toEqual({ error: 'too-many-games' });

    const creator = await join(first!.gameId, ana);
    await nextOf(creator, 'joined');
    const bo = await signIn('Bo');
    const guest = await join(first!.gameId, bo);
    await nextOf(guest, 'joined');
    await nextOf(guest, 'state');
    await vi.waitFor(async () => expect(await openIds(bo)).toEqual([first!.gameId]));

    guest.send(JSON.stringify({ type: 'resign' }));

    await vi.waitFor(async () => expect(await openIds(bo)).toEqual([]));
    expect((await post(ana)).status).toBe(201);
  });

  it('frees the place of a room that expires', async () => {
    const ana = await signIn();
    const [first] = await createMany(ana, MAX_OPEN_GAMES);

    const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(first!.gameId));
    expect(await runDurableObjectAlarm(stub)).toBe(true);

    expect(await openIds(ana)).not.toContain(first!.gameId);
    expect((await post(ana)).status).toBe(201);
  });

  it('does not count a row of 25 hours ago', async () => {
    const ana = await signIn();
    const add = (gameId: string, age: number) =>
      claimOpenGame(env.DB, {
        gameId,
        playerId: ana.id,
        mode: 'express',
        openedAt: Date.now() - age,
      });
    await createMany(ana, MAX_OPEN_GAMES - 1);
    await add(`old-${ana.id}`, 25 * HOUR);

    await create(ana);

    expect(await openIds(ana)).toHaveLength(MAX_OPEN_GAMES);
  });

  it('keeps the first row on a repeat', async () => {
    const ana = await signIn();
    const row = { gameId: ana.id, playerId: ana.id, mode: 'flip', openedAt: Date.now() } as const;

    await claimOpenGame(env.DB, row);
    await claimOpenGame(env.DB, { ...row, openedAt: row.openedAt + 1 });

    expect(await listOpenGames(env.DB, ana.id, Date.now())).toEqual([row]);
  });

  it('refuses a new seat in a sixth game, and lets a seated player back in', async () => {
    const ana = await signIn();
    const bo = await signIn('Bo');
    const own = await createMany(ana, MAX_OPEN_GAMES);
    const other = await create(bo);

    const refused = await join(other.gameId, ana);

    expect(await refused.next()).toMatchObject({ type: 'error', code: 'too-many-games' });
    expect(await refused.closed).toBe(1008);
    const again = await join(own[0]!.gameId, ana);
    expect(await nextOf(again, 'joined')).toMatchObject({ seat: 0 });
  });

  it('creates exactly one of ten games requested at once with 4 open games', async () => {
    const ana = await signIn();
    await createMany(ana, MAX_OPEN_GAMES - 1);

    const responses = await Promise.all(Array.from({ length: 10 }, () => post(ana)));

    const statuses = responses.map((response) => response.status).sort();
    expect(statuses).toEqual([201, ...Array<number>(9).fill(409)]);
    expect(await openIds(ana)).toHaveLength(MAX_OPEN_GAMES);
  });

  it('gives one seat for joins sent at once with 4 open games', async () => {
    const ana = await signIn();
    await createMany(ana, MAX_OPEN_GAMES - 1);
    const others = [];
    for (let i = 0; i < 4; i++) others.push(await create(await signIn('Bo')));
    const clients = await Promise.all(others.map(({ gameId }) => connectAs(gameId, ana)));

    clients.forEach((client) => client.join());
    const answers = await Promise.all(clients.map((client) => client.next()));

    expect(answers.filter((answer) => answer.type === 'joined')).toHaveLength(1);
    const refused = answers.filter((answer) => answer.type === 'error');
    expect(refused.map((answer) => answer.code)).toEqual(Array(3).fill('too-many-games'));
    expect(await openIds(ana)).toHaveLength(MAX_OPEN_GAMES);
  });

  it('leaves no row when the room cannot be set up', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ana = await signIn();
    const failures = [
      () => Promise.resolve(new Response(null, { status: 500 })),
      () => Promise.reject(new Error('unreachable')),
    ];

    for (const fetch of failures) {
      const rooms = { newUniqueId: () => env.GAME_ROOM.newUniqueId(), get: () => ({ fetch }) };
      const request = new Request(`${ORIGIN}/api/games`, {
        method: 'POST',
        headers: { cookie: ana.cookie, origin: ORIGIN },
        body: JSON.stringify({ mode: 'express' }),
      });
      const response = await worker.fetch(
        request,
        {
          ...env,
          GAME_ROOM: rooms as unknown as typeof env.GAME_ROOM,
        },
        createExecutionContext(),
      );

      expect(response.status).toBe(500);
      expect(await openIds(ana)).toEqual([]);
    }
    expect(logged).toHaveBeenCalledWith('could not set up the room', expect.any(Error));
  });

  it('creates no game while D1 fails on the open games', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const ana = await signIn();
    const newRoom = vi.spyOn(env.GAME_ROOM, 'newUniqueId');
    await env.DB.exec('ALTER TABLE open_games RENAME TO open_games_gone');
    try {
      const response = await post(ana);

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: 'unavailable' });
      const { value } = newRoom.mock.results[0]!;
      const stub = env.GAME_ROOM.get(value as DurableObjectId);
      expect((await stub.fetch('https://room/status')).status).toBe(404);
    } finally {
      await env.DB.exec('ALTER TABLE open_games_gone RENAME TO open_games');
    }
  });

  it('gives no seat while D1 fails, and seats the player on the next try', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { gameId } = await create(await signIn());
    const bo = await signIn('Bo');
    await env.DB.exec('ALTER TABLE open_games RENAME TO open_games_gone');
    try {
      const guest = await join(gameId, bo);

      expect(await guest.next()).toMatchObject({ type: 'error', code: 'unavailable' });
      expect(await guest.closed).toBe(1011);
    } finally {
      await env.DB.exec('ALTER TABLE open_games_gone RENAME TO open_games');
    }
    const again = await join(gameId, bo);
    expect(await nextOf(again, 'joined')).toMatchObject({ seat: 1 });
    await vi.waitFor(async () => expect(await openIds(bo)).toEqual([gameId]));
  });
});
