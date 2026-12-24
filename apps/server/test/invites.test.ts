import { SELF, runDurableObjectAlarm } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AlreadyInvited, MyGames } from '@milestones/protocol';

import { INVITE_RETRY_MS, INVITE_TTL_MS } from '../src/clock.js';
import { askFriend, removeFriend } from '../src/friends.js';
import { MAX_OPEN_GAMES, claimOpenGame, listOpenGames } from '../src/openGames.js';
import { deletePlayer } from '../src/players.js';
import {
  ORIGIN,
  START,
  type SignedIn,
  connectAs,
  createRoom,
  nextOf,
  readStorage,
  setClock,
  signIn,
} from './helpers.js';

afterEach(() => vi.restoreAllMocks());

const call = (method: string, path: string, { cookie }: { cookie: string }, origin = ORIGIN) =>
  SELF.fetch(`${ORIGIN}${path}`, { method, headers: { cookie, origin } });

const create = ({ cookie }: SignedIn, friendshipId?: string) =>
  SELF.fetch(`${ORIGIN}/api/games`, {
    method: 'POST',
    headers: { cookie, origin: ORIGIN },
    body: JSON.stringify({ mode: 'express', friendshipId }),
  });

const end = (gameId: string, player: { cookie: string }, origin?: string) =>
  call('DELETE', `/api/games/${gameId}/invite`, player, origin);

const gamesOf = async (player: SignedIn) =>
  MyGames.parse(await (await call('GET', '/api/me/games', player)).json());
const invitesOf = async (player: SignedIn) => (await gamesOf(player)).invites;

const openIds = async ({ id }: SignedIn) =>
  (await listOpenGames(env.DB, id, Date.now())).map((game) => game.gameId);

const roomOf = (gameId: string) => env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId));
const roomExists = async (gameId: string) =>
  (await roomOf(gameId).fetch('https://room/status')).status === 204;

const inviteRows = async () =>
  (await env.DB.prepare('SELECT COUNT(*) AS n FROM game_invites').first<{ n: number }>())!.n;

/** Two friends, and the id of their friendship. */
async function friends() {
  const [ana, bo] = [await signIn('Ana'), await signIn('Bo')];
  await askFriend(env.DB, ana.id, bo.id, 0);
  await askFriend(env.DB, bo.id, ana.id, 0);
  const { id } = (await env.DB.prepare('SELECT id FROM friendships WHERE asker_id = ?')
    .bind(ana.id)
    .first<{ id: string }>())!;
  return { ana, bo, friendshipId: id };
}

async function join(gameId: string, player: SignedIn) {
  const client = await connectAs(gameId, player);
  client.join();
  return client;
}

/** Ana invited Bo at `START` and waits with a socket in the game. */
async function invited() {
  setClock(START);
  const two = await friends();
  const response = await create(two.ana, two.friendshipId);
  expect(response.status).toBe(201);
  const { gameId } = await response.json<{ gameId: string }>();
  const host = await join(gameId, two.ana);
  await nextOf(host, 'joined');
  return { ...two, gameId, host };
}

/** No game and no invite stays behind, and the waiting socket is closed. */
async function expectOver(room: Awaited<ReturnType<typeof invited>>, code: string) {
  expect(await nextOf(room.host, 'error')).toMatchObject({ code });
  expect(await room.host.closed).toBe(1008);
  expect(await openIds(room.ana)).toEqual([]);
  expect(await inviteRows()).toBe(0);
  expect(await roomExists(room.gameId)).toBe(false);
}

/** Runs `run` while D1 cannot use the table. */
async function without(table: string, run: () => Promise<void>) {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await env.DB.exec(`ALTER TABLE ${table} RENAME TO ${table}_gone`);
  try {
    await run();
  } finally {
    await env.DB.exec(`ALTER TABLE ${table}_gone RENAME TO ${table}`);
  }
}

/** Takes every place of the player that is left. */
async function fill({ id }: SignedIn) {
  for (let place = 0; place < MAX_OPEN_GAMES; place += 1) {
    const row = { gameId: crypto.randomUUID(), playerId: id, mode: 'flip' } as const;
    await claimOpenGame(env.DB, { ...row, openedAt: Date.now() });
  }
}

// The tests share one database, and some count every invite.
beforeEach(async () => {
  await env.DB.prepare('DELETE FROM game_invites').run();
});

describe('an invite to a game', () => {
  it('shows to the friend only, who can join', async () => {
    const room = await invited();
    const { ana, bo, gameId } = room;

    expect(await invitesOf(bo)).toEqual([
      { gameId, mode: 'express', opponent: 'Ana', endsAt: START + INVITE_TTL_MS, pace: 'live' },
    ]);
    expect(await invitesOf(ana)).toEqual([]);
    expect(await openIds(bo)).toEqual([]);

    const guest = await join(gameId, bo);

    expect(await nextOf(guest, 'joined')).toMatchObject({ seat: 1, opponentName: 'Ana' });
    await nextOf(guest, 'state');
    await nextOf(room.host, 'state');
    expect(await openIds(bo)).toEqual([gameId]);
    expect(await invitesOf(bo)).toEqual([]);
    expect(await inviteRows()).toBe(0);
    // A dealt game has no invite to end.
    expect((await end(gameId, ana)).status).toBe(404);
    expect((await end(gameId, bo)).status).toBe(404);
  });

  it('keeps the seat from a stranger with the link', async () => {
    const room = await invited();

    const stranger = await join(room.gameId, await signIn('Cy'));

    expect(await nextOf(stranger, 'error')).toMatchObject({ code: 'room-full' });
    expect(await stranger.closed).toBe(1008);
    expect((await readStorage(roomOf(room.gameId))).room.seats[1].playerId).toBeNull();
    expect(await invitesOf(room.bo)).toHaveLength(1);
  });

  it('is only for a friend of the player', async () => {
    const { ana, bo, friendshipId } = await friends();
    const cy = await signIn('Cy');

    for (const response of [await create(cy, friendshipId), await create(ana, 'nonsense')]) {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'not-a-friend' });
    }
    await removeFriend(env.DB, friendshipId, bo.id);
    expect((await create(ana, friendshipId)).status).toBe(404);

    expect(await openIds(ana)).toEqual([]);
    expect(await openIds(cy)).toEqual([]);
    expect(await inviteRows()).toBe(0);
  });

  it.each(['ana', 'bo'] as const)('is one per pair, also when %s sends a second', async (who) => {
    const room = await invited();

    const response = await create(room[who], room.friendshipId);

    expect(response.status).toBe(409);
    expect(AlreadyInvited.parse(await response.json()).gameId).toBe(room.gameId);
    expect(await openIds(room.ana)).toEqual([room.gameId]);
    expect(await openIds(room.bo)).toEqual([]);
    expect(await invitesOf(room.bo)).toHaveLength(1);
  });

  it('is one when both invite each other at the same moment', async () => {
    const { ana, bo, friendshipId } = await friends();

    const replies = await Promise.all([create(ana, friendshipId), create(bo, friendshipId)]);

    expect(replies.map((reply) => reply.status).sort()).toEqual([201, 409]);
    expect(await inviteRows()).toBe(1);
    expect([...(await openIds(ana)), ...(await openIds(bo))]).toHaveLength(1);
  });

  it('can be followed by a new one after it ended', async () => {
    const room = await invited();
    await end(room.gameId, room.bo);

    expect((await create(room.bo, room.friendshipId)).status).toBe(201);
  });
});

describe('the end of an invite', () => {
  it('tells the waiting player that the friend declined', async () => {
    const room = await invited();

    expect((await end(room.gameId, room.bo)).status).toBe(204);

    await expectOver(room, 'invite-declined');
    expect((await end(room.gameId, room.bo)).status).toBe(404);
    expect((await gamesOf(room.ana)).finished).toEqual([]);
  });

  it('lets the player who asked take it back', async () => {
    const room = await invited();

    expect((await end(room.gameId, room.ana)).status).toBe(204);

    await expectOver(room, 'expired');
    expect(await invitesOf(room.bo)).toEqual([]);
  });

  it('lets nobody else end it', async () => {
    const room = await invited();
    const cy = await signIn('Cy');

    expect((await end(room.gameId, cy)).status).toBe(404);
    expect((await end(room.gameId, { cookie: '' })).status).toBe(401);
    expect((await end(room.gameId, room.bo, 'https://evil.test')).status).toBe(403);
    expect((await end('nonsense', room.bo)).status).toBe(404);
    const link = await createRoom();
    expect((await end(link.gameId, link.host)).status).toBe(404);

    expect(await invitesOf(room.bo)).toHaveLength(1);
  });

  it('comes after 10 minutes, and the waiting player hears it', async () => {
    const room = await invited();
    expect((await readStorage(roomOf(room.gameId))).alarm).toBe(START + INVITE_TTL_MS);

    setClock(START + INVITE_TTL_MS);
    expect(await invitesOf(room.bo)).toEqual([]);
    expect(await runDurableObjectAlarm(roomOf(room.gameId))).toBe(true);

    await expectOver(room, 'invite-expired');
  });

  it('gives a late friend no seat before the alarm fired', async () => {
    const room = await invited();
    setClock(START + INVITE_TTL_MS);

    const guest = await join(room.gameId, room.bo);

    expect(await nextOf(guest, 'error')).toMatchObject({ code: 'invite-expired' });
    await expectOver(room, 'invite-expired');
    expect(await openIds(room.bo)).toEqual([]);
  });
});

describe('the limit of open games', () => {
  it('stops the invite of a player with 5 open games', async () => {
    const { ana, friendshipId } = await friends();
    await fill(ana);

    const response = await create(ana, friendshipId);

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'too-many-games' });
    expect(await inviteRows()).toBe(0);
  });

  it('stops the join of a friend with 5 open games, and keeps the invite', async () => {
    const room = await invited();
    await fill(room.bo);

    const guest = await join(room.gameId, room.bo);

    expect(await nextOf(guest, 'error')).toMatchObject({ code: 'too-many-games' });
    expect(await invitesOf(room.bo)).toHaveLength(1);
  });
});

describe('a failure half way', () => {
  it.each(['game_invites', 'open_games'])('creates no game without %s', async (table) => {
    const { ana, friendshipId } = await friends();

    await without(table, async () => {
      expect((await create(ana, friendshipId)).status).toBe(503);
    });

    expect(await openIds(ana)).toEqual([]);
    expect(await inviteRows()).toBe(0);
  });

  it('leaves nothing when the room cannot be set up', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { ana, friendshipId } = await friends();
    vi.spyOn(env.GAME_ROOM, 'get').mockReturnValue({
      fetch: async () => new Response(null, { status: 500 }),
    } as unknown as ReturnType<typeof env.GAME_ROOM.get>);

    expect((await create(ana, friendshipId)).status).toBe(500);

    expect(await openIds(ana)).toEqual([]);
    expect(await inviteRows()).toBe(0);
  });

  it('keeps the invite when D1 cannot end it, so that a decline can be repeated', async () => {
    const room = await invited();

    await without('open_games', async () => {
      expect((await end(room.gameId, room.bo)).status).toBe(503);
    });
    expect(await roomExists(room.gameId)).toBe(true);
    expect((await end(room.gameId, room.bo)).status).toBe(204);

    await expectOver(room, 'invite-declined');
  });

  it('tries the end of an overdue invite again, and seats no friend meanwhile', async () => {
    const room = await invited();
    setClock(START + INVITE_TTL_MS);

    await without('open_games', async () => {
      await runDurableObjectAlarm(roomOf(room.gameId));
      expect((await readStorage(roomOf(room.gameId))).alarm).toBe(
        START + INVITE_TTL_MS + INVITE_RETRY_MS,
      );
      const guest = await join(room.gameId, room.bo);
      expect(await nextOf(guest, 'error')).toMatchObject({ code: 'unavailable' });
    });
    setClock(START + INVITE_TTL_MS + INVITE_RETRY_MS);
    await runDurableObjectAlarm(roomOf(room.gameId));

    await expectOver(room, 'invite-expired');
  });
});

describe('a deleted account', () => {
  it('ends the game that waits for it', async () => {
    const room = await invited();

    expect((await call('DELETE', '/api/me', room.bo)).status).toBe(204);

    await expectOver(room, 'invite-declined');
  });

  it('stays while D1 cannot end the game that waits for it', async () => {
    const room = await invited();

    vi.spyOn(console, 'error').mockImplementation(() => {});
    await env.DB.prepare(
      `CREATE TRIGGER keep_invite BEFORE DELETE ON game_invites
       BEGIN SELECT RAISE(ABORT, 'no'); END`,
    ).run();
    try {
      const response = await call('DELETE', '/api/me', room.bo);
      expect(response.status).toBe(503);
    } finally {
      await env.DB.exec('DROP TRIGGER keep_invite');
    }

    expect((await call('GET', '/api/me', room.bo)).status).toBe(200);
  });

  it('leaves no invite behind', async () => {
    const { ana, bo, friendshipId } = await friends();
    await create(ana, friendshipId);

    await deletePlayer(env.DB, bo.id);

    expect(await inviteRows()).toBe(0);
  });
});
