import { SELF } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MyFriends, MyGames } from '@milestones/protocol';

import { MAX_FRIENDS, MAX_REQUESTS } from '../src/friends.js';
import { saveGame } from '../src/games.js';
import { deletePlayer } from '../src/players.js';
import {
  ORIGIN,
  START,
  type SignedIn,
  createRoom,
  dealtRoom,
  nextOf,
  readStorage,
  signIn,
} from './helpers.js';

afterEach(() => vi.restoreAllMocks());

type Method = 'GET' | 'POST' | 'DELETE';

const call = (method: Method, path: string, { cookie }: { cookie: string }, origin = ORIGIN) =>
  SELF.fetch(`${ORIGIN}${path}`, { method, headers: { cookie, origin } });

const ask = (gameId: string, player: { cookie: string }) =>
  call('POST', `/api/games/${gameId}/friend`, player);
const accept = (id: string, player: { cookie: string }) =>
  call('POST', `/api/me/friends/${id}`, player);
const remove = (id: string, player: { cookie: string }) =>
  call('DELETE', `/api/me/friends/${id}`, player);

const friendsOf = async (player: SignedIn) =>
  MyFriends.parse(await (await call('GET', '/api/me/friends', player)).json());
const gamesOf = async (player: SignedIn) =>
  MyGames.parse(await (await call('GET', '/api/me/games', player)).json());

/** The id of the one request that waits for the player. */
async function requestId(player: SignedIn) {
  const { requests } = await friendsOf(player);
  expect(requests).toHaveLength(1);
  return requests[0]!.id;
}

/** A saved game of the two, without a room. */
async function savedGame(first: SignedIn, second: SignedIn) {
  const gameId = crypto.randomUUID();
  await saveGame(env.DB, {
    gameId,
    mode: 'express',
    startedAt: START - 1000,
    endedAt: START,
    starter: 0,
    winner: 0,
    endReason: 'resign',
    hands: 1,
    seed: 'seed',
    rematchOf: null,
    playerIds: [first.id, second.id],
    bot: false,
    log: [],
  });
  return gameId;
}

/** Two players with a finished game. */
async function pair() {
  const [ana, bo] = [await signIn('Ana'), await signIn('Bo')];
  return { ana, bo, gameId: await savedGame(ana, bo) };
}

/** What the finished game of the player says about the opponent. */
const statusOf = async (player: SignedIn) => (await gamesOf(player)).finished[0]!.friend;

const reply = async (response: Response) => ({
  status: response.status,
  body: await response.json(),
});
const asked = { status: 200, body: { friend: 'asked' } };
const friends = { status: 200, body: { friend: 'friend' } };

describe('asking the player of a game', () => {
  it('works from the deal on, and both become friends on accept', async () => {
    const room = await dealtRoom();
    const [ana, bo] = room.players;

    expect(await reply(await ask(room.gameId, ana))).toEqual(asked);

    const id = await requestId(bo);
    expect((await friendsOf(bo)).requests).toEqual([{ id, name: 'Ana' }]);
    expect((await gamesOf(bo)).friendRequests).toEqual([{ id, name: 'Ana' }]);
    expect(await friendsOf(ana)).toEqual({ friends: [], requests: [] });

    expect((await accept(id, bo)).status).toBe(204);

    expect(await friendsOf(ana)).toEqual({ friends: [{ id, name: 'Bo' }], requests: [] });
    expect(await friendsOf(bo)).toEqual({ friends: [{ id, name: 'Ana' }], requests: [] });
    expect((await accept(id, bo)).status).toBe(204);
    expect(await reply(await ask(room.gameId, ana))).toEqual(friends);
  });

  it('works when the game is finished, also after its room is gone', async () => {
    const room = await dealtRoom();
    const [ana, bo] = room.players;
    room.creator.send(JSON.stringify({ type: 'resign' }));
    await nextOf(room.creator, 'events');
    await vi.waitFor(async () =>
      expect((await readStorage(room.stub)).room.ending).toMatchObject({ saved: true }),
    );
    expect(await reply(await ask(room.gameId, bo))).toEqual(asked);

    const gone = await pair();
    expect(await reply(await ask(gone.gameId, gone.ana))).toEqual(asked);
    expect(await statusOf(gone.ana)).toBe('asked');
    expect(await statusOf(gone.bo)).toBe('none');
    expect(await requestId(ana)).toEqual(expect.any(String));
  });

  it('makes both friends at once when the other one asked already', async () => {
    const { ana, bo, gameId } = await pair();
    await ask(gameId, ana);

    expect(await reply(await ask(gameId, bo))).toEqual(friends);

    expect(await statusOf(ana)).toBe('friend');
    expect(await statusOf(bo)).toBe('friend');
  });

  it('makes one friendship when both ask at the same moment', async () => {
    const { ana, bo, gameId } = await pair();

    await Promise.all([ask(gameId, ana), ask(gameId, bo)]);

    expect((await friendsOf(ana)).friends).toHaveLength(1);
  });

  it('changes nothing on a repeat', async () => {
    const { ana, bo, gameId } = await pair();
    await ask(gameId, ana);
    const id = await requestId(bo);

    expect(await reply(await ask(gameId, ana))).toEqual(asked);

    expect(await requestId(bo)).toBe(id);
  });

  it('refuses a player without a seat, a game that was never dealt and no game', async () => {
    const room = await dealtRoom();
    const stranger = await signIn('Cy');
    expect((await ask(room.gameId, stranger)).status).toBe(404);
    const { ana, bo, gameId } = await pair();
    expect((await ask(gameId, stranger)).status).toBe(404);

    const waiting = await createRoom();
    expect((await ask(waiting.gameId, waiting.host)).status).toBe(404);
    expect((await ask('nonsense', ana)).status).toBe(404);
    expect((await ask(env.GAME_ROOM.newUniqueId().toString(), bo)).status).toBe(404);
    expect((await friendsOf(room.players[0]!)).requests).toEqual([]);
  });
});

describe('a declined request', () => {
  async function declined() {
    const two = await pair();
    await ask(two.gameId, two.ana);
    const id = await requestId(two.bo);
    expect((await remove(id, two.bo)).status).toBe(204);
    return { ...two, id };
  }

  it('still reads as asked and cannot be sent again', async () => {
    const { ana, bo, gameId, id } = await declined();

    expect(await statusOf(ana)).toBe('asked');
    expect(await statusOf(bo)).toBe('none');
    expect(await reply(await ask(gameId, ana))).toEqual(asked);
    expect(await friendsOf(bo)).toEqual({ friends: [], requests: [] });
    expect((await gamesOf(bo)).friendRequests).toEqual([]);
    expect((await accept(id, bo)).status).toBe(404);
    expect((await remove(id, bo)).status).toBe(404);
  });

  it('lets the one who declined ask, which makes both friends', async () => {
    const { ana, bo, gameId, id } = await declined();

    expect(await reply(await ask(gameId, bo))).toEqual(friends);

    expect((await friendsOf(ana)).friends).toEqual([{ id, name: 'Bo' }]);
  });
});

describe('ending a friendship', () => {
  it.each(['ana', 'bo'] as const)('ends it for both, and %s can ask again', async (who) => {
    const two = await pair();
    await ask(two.gameId, two.ana);
    const id = await requestId(two.bo);
    await accept(id, two.bo);

    expect((await remove(id, two.ana)).status).toBe(204);

    expect(await friendsOf(two.ana)).toEqual({ friends: [], requests: [] });
    expect(await friendsOf(two.bo)).toEqual({ friends: [], requests: [] });
    expect(await statusOf(two.ana)).toBe('none');
    expect(await reply(await ask(two.gameId, two[who]))).toEqual(asked);
  });
});

describe('who may answer', () => {
  it('lets no other player see or answer a request or a friendship', async () => {
    const { ana, bo, gameId } = await pair();
    const cy = await signIn('Cy');
    await ask(gameId, ana);
    const id = await requestId(bo);

    // The asker cannot accept or decline their own request.
    for (const player of [ana, cy]) {
      expect((await accept(id, player)).status).toBe(404);
      expect((await remove(id, player)).status).toBe(404);
    }
    expect((await accept(id, bo)).status).toBe(204);
    expect((await accept(id, cy)).status).toBe(404);
    expect((await remove(id, cy)).status).toBe(404);
    expect(await friendsOf(cy)).toEqual({ friends: [], requests: [] });
    expect((await friendsOf(ana)).friends).toHaveLength(1);
  });

  it('answers 401 without a session and 403 from another origin', async () => {
    const { ana, gameId } = await pair();
    const nobody = { cookie: '' };
    for (const response of [
      await ask(gameId, nobody),
      await accept('x', nobody),
      await remove('x', nobody),
      await call('GET', '/api/me/friends', nobody),
    ]) {
      expect(response.status).toBe(401);
    }
    for (const [method, path] of [
      ['POST', `/api/games/${gameId}/friend`],
      ['POST', '/api/me/friends/x'],
      ['DELETE', '/api/me/friends/x'],
    ] as const) {
      expect((await call(method, path, ana, 'https://evil.test')).status).toBe(403);
    }
  });

  it('gives the id of the other player in no reply', async () => {
    const { ana, bo, gameId } = await pair();
    const replies: [SignedIn, string][] = [];
    const keep = async (player: SignedIn, response: Response) =>
      replies.push([player, await response.text()]);
    const lists = async () => {
      for (const player of [ana, bo]) {
        await keep(player, await call('GET', '/api/me/friends', player));
        await keep(player, await call('GET', '/api/me/games', player));
      }
    };

    await keep(ana, await ask(gameId, ana));
    await lists();
    await keep(bo, await accept(await requestId(bo), bo));
    await lists();
    await keep(bo, await ask(gameId, bo));

    for (const [player, text] of replies) {
      expect(text).not.toContain(player === ana ? bo.id : ana.id);
    }
  });
});

/** Rows of `count` other players with the player, in that state. */
async function fill(
  { id }: SignedIn,
  state: 'asked' | 'friends',
  count: number,
  side: 'asker' | 'asked' = 'asker',
) {
  const others = Array.from({ length: count }, () => crypto.randomUUID());
  await env.DB.batch(
    others.flatMap((other) => {
      const [asker, askedOne] = side === 'asker' ? [id, other] : [other, id];
      return [
        env.DB.prepare("INSERT INTO players (id, name, created_at) VALUES (?, 'P', 0)").bind(other),
        env.DB.prepare(
          `INSERT INTO friendships (id, asker_id, asked_id, asked_at, state)
           VALUES (?, ?, ?, 0, ?)`,
        ).bind(crypto.randomUUID(), asker, askedOne, state),
      ];
    }),
  );
}

describe('the limits', () => {
  const refused = (error: string, player: 'you' | 'opponent') => ({
    status: 409,
    body: { error, player },
  });

  it.each(['you', 'opponent'] as const)('stop a request at 100 friends: %s', async (who) => {
    const { ana, bo, gameId } = await pair();
    await fill(who === 'you' ? ana : bo, 'friends', MAX_FRIENDS);

    expect(await reply(await ask(gameId, ana))).toEqual(refused('too-many-friends', who));
  });

  it.each(['you', 'opponent'] as const)('stop an accept at 100 friends: %s', async (who) => {
    const { ana, bo, gameId } = await pair();
    await ask(gameId, ana);
    const id = await requestId(bo);
    await fill(who === 'you' ? bo : ana, 'friends', MAX_FRIENDS);

    expect(await reply(await accept(id, bo))).toEqual(refused('too-many-friends', who));
    // Asking back is the same as accepting.
    expect(await reply(await ask(gameId, bo))).toEqual(refused('too-many-friends', who));
    expect((await friendsOf(bo)).requests.map((request) => request.id)).toContain(id);
  });

  it.each([
    ['you', 'asker'],
    ['opponent', 'asked'],
  ] as const)('stop a request at 100 open ones: %s', async (who, side) => {
    const { ana, bo, gameId } = await pair();
    await fill(who === 'you' ? ana : bo, 'asked', MAX_REQUESTS, side);

    expect(await reply(await ask(gameId, ana))).toEqual(refused('too-many-requests', who));
  });
});

describe('a deleted account', () => {
  it('leaves no friendship or request, and cannot be asked', async () => {
    const { ana, bo, gameId } = await pair();
    const cy = await signIn('Cy');
    await ask(gameId, ana);
    await accept(await requestId(bo), bo);
    await ask(await savedGame(cy, bo), cy);

    await deletePlayer(env.DB, bo.id);

    expect(await friendsOf(ana)).toEqual({ friends: [], requests: [] });
    expect(await friendsOf(cy)).toEqual({ friends: [], requests: [] });
    expect(await statusOf(ana)).toBe('none');
    expect(await reply(await ask(gameId, ana))).toEqual({
      status: 409,
      body: { error: 'player-gone' },
    });
  });
});
