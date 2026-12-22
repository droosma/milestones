import { SELF, runDurableObjectAlarm } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MAX_OPEN_GAMES, addOpenGame, listOpenGames } from '../src/openGames.js';
import { findOrCreatePlayer } from '../src/players.js';
import { createSession } from '../src/sessions.js';
import { ORIGIN, connect, nextOf } from './helpers.js';

afterEach(() => {
  vi.restoreAllMocks();
});

const HOUR = 60 * 60 * 1000;

async function signIn(name = 'Ana') {
  const identity = { provider: 'dev', subject: crypto.randomUUID() } as const;
  const player = await findOrCreatePlayer(env.DB, identity, name);
  const { setCookie } = await createSession(env.DB, player.id, Date.now());
  return { id: player.id, cookie: setCookie.split(';')[0]! };
}

type SignedIn = Awaited<ReturnType<typeof signIn>>;

const post = ({ cookie }: SignedIn) =>
  SELF.fetch(`${ORIGIN}/api/games`, {
    method: 'POST',
    headers: { cookie, origin: ORIGIN },
    body: JSON.stringify({ mode: 'express' }),
  });

async function create(player: SignedIn) {
  const response = await post(player);
  expect(response.status).toBe(201);
  return response.json<{ gameId: string; token: string }>();
}

const createMany = async (player: SignedIn, count: number) => {
  const games = [];
  for (let i = 0; i < count; i++) games.push(await create(player));
  return games;
};

async function join(gameId: string, { cookie }: SignedIn) {
  const client = await connect(gameId, { cookie });
  client.join(null);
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
      addOpenGame(env.DB, {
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

    await addOpenGame(env.DB, row);
    await addOpenGame(env.DB, { ...row, openedAt: row.openedAt + 1 });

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

  it('starts the game while D1 fails on the open games', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ana = await signIn();
    const bo = await signIn('Bo');
    await env.DB.exec('ALTER TABLE open_games RENAME TO open_games_gone');
    try {
      const { gameId } = await create(ana);
      const creator = await join(gameId, ana);
      await nextOf(creator, 'joined');
      const guest = await join(gameId, bo);
      await nextOf(guest, 'joined');
      await nextOf(guest, 'state');
      guest.send(JSON.stringify({ type: 'resign' }));
      await nextOf(guest, 'events');
      await nextOf(guest, 'state');
      await nextOf(guest, 'gameOver');

      await vi.waitFor(() =>
        expect(logged).toHaveBeenCalledWith('could not remove the open game', expect.anything()),
      );
    } finally {
      await env.DB.exec('ALTER TABLE open_games_gone RENAME TO open_games');
    }
  });
});
