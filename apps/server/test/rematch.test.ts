import { SELF, runDurableObjectAlarm } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MyGames } from '@milestones/protocol';

import { REMATCH_TTL_MS } from '../src/clock.js';
import { claimOpenGame, listOpenGames } from '../src/openGames.js';
import {
  ORIGIN,
  START,
  type SignedIn,
  connectAs,
  dealtRoom,
  nextOf,
  readStorage,
  setClock,
  signIn,
} from './helpers.js';

const rematch = JSON.stringify({ type: 'rematch' });

afterEach(() => vi.restoreAllMocks());

/** A game that the creator resigned and that is saved. */
async function finishedRoom() {
  setClock(START);
  const room = await dealtRoom();
  room.creator.send(JSON.stringify({ type: 'resign' }));
  for (const client of [room.creator, room.guest]) {
    await nextOf(client, 'events');
    await nextOf(client, 'state');
    await nextOf(client, 'gameOver');
  }
  await vi.waitFor(async () =>
    expect((await readStorage(room.stub)).room.ending!.saved).toBe(true),
  );
  return room;
}

/** The guest leaves and the creator asks for a rematch. */
async function askedRoom() {
  const room = await finishedRoom();
  room.guest.close();
  expect((await nextOf(room.creator, 'state')).seats[1]!.connected).toBe(false);
  room.creator.send(rematch);
  expect((await nextOf(room.creator, 'gameOver')).rematchVotes).toEqual([true, false]);
  await shown(room.players[1]!);
  return room;
}

/** The request is stored after the result is sent. */
const shown = (player: SignedIn) =>
  vi.waitFor(async () => expect(await rematchesOf(player)).toHaveLength(1));

async function rematchesOf({ cookie }: SignedIn) {
  const response = await SELF.fetch(`${ORIGIN}/api/me/games`, { headers: { cookie } });
  return MyGames.parse(await response.json()).rematches;
}

const answer = (method: 'POST' | 'DELETE', gameId: string, { cookie }: SignedIn, origin = ORIGIN) =>
  SELF.fetch(`${ORIGIN}/api/games/${gameId}/rematch`, { method, headers: { cookie, origin } });

const openIds = async ({ id }: SignedIn) =>
  (await listOpenGames(env.DB, id, Date.now())).map((game) => game.gameId);

describe('a rematch request for a player who left', () => {
  it('shows only to the player who is asked', async () => {
    const room = await askedRoom();
    const [host, guest] = room.players;

    expect(await rematchesOf(guest)).toEqual([
      { gameId: room.gameId, mode: 'express', opponent: 'Ana', endsAt: START + REMATCH_TTL_MS },
    ]);
    expect(await rematchesOf(host)).toEqual([]);
    expect(await rematchesOf(await signIn('Cy'))).toEqual([]);
  });

  it.each([
    ['a waiting asker', false],
    ['both players away', true],
  ])('opens one room for both on accept, with %s', async (_case, hostLeaves) => {
    const room = await askedRoom();
    const [host, guest] = room.players;
    if (hostLeaves) {
      room.creator.close();
    }

    const response = await answer('POST', room.gameId, guest);

    expect(response.status).toBe(200);
    const { gameId } = await response.json<{ gameId: string }>();
    expect(await openIds(host)).toEqual([gameId]);
    expect(await openIds(guest)).toEqual([gameId]);
    expect(await rematchesOf(guest)).toEqual([]);
    if (!hostLeaves) {
      expect((await nextOf(room.creator, 'gameOver')).rematchGameId).toBe(gameId);
    }
    // A repeat gets the same room.
    expect(await (await answer('POST', room.gameId, guest)).json()).toEqual({ gameId });
  });

  it('also accepts a vote on a socket of the finished game', async () => {
    const room = await askedRoom();
    const again = await connectAs(room.gameId, room.players[1]!);
    again.join();
    for (const type of ['joined', 'state', 'gameOver'] as const) {
      await nextOf(again, type);
    }

    again.send(rematch);

    expect((await nextOf(again, 'gameOver')).rematchGameId).not.toBeNull();
    expect(await rematchesOf(room.players[1]!)).toEqual([]);
  });

  it('tells the waiting player of a decline, and both can ask again', async () => {
    const room = await askedRoom();
    const guest = room.players[1]!;

    expect((await answer('DELETE', room.gameId, guest)).status).toBe(204);

    expect(await nextOf(room.creator, 'gameOver')).toMatchObject({
      rematchVotes: [false, false],
      rematchRefused: { reason: 'declined', seat: 1 },
    });
    expect(await rematchesOf(guest)).toEqual([]);
    expect((await answer('POST', room.gameId, guest)).status).toBe(404);
    room.creator.send(rematch);
    await nextOf(room.creator, 'gameOver');
    await shown(guest);
  });

  it('ends after 10 minutes, and a new one can be sent', async () => {
    const room = await askedRoom();
    const guest = room.players[1]!;
    expect((await readStorage(room.stub)).alarm).toBe(START + REMATCH_TTL_MS);

    setClock(START + REMATCH_TTL_MS);
    expect(await rematchesOf(guest)).toEqual([]);
    expect(await runDurableObjectAlarm(room.stub)).toBe(true);

    expect((await nextOf(room.creator, 'gameOver')).rematchVotes).toEqual([false, false]);
    expect((await answer('POST', room.gameId, guest)).status).toBe(404);
    expect((await readStorage(room.stub)).room.rematchGameId).toBeNull();
    room.creator.send(rematch);
    await nextOf(room.creator, 'gameOver');
    await shown(guest);
    expect(await rematchesOf(guest)).toMatchObject([{ endsAt: START + 2 * REMATCH_TTL_MS }]);
  });

  it('opens no game for a late answer before the alarm fired', async () => {
    const room = await askedRoom();
    setClock(START + REMATCH_TTL_MS);

    const response = await answer('POST', room.gameId, room.players[1]!);

    expect(response.status).toBe(404);
    expect((await nextOf(room.creator, 'gameOver')).rematchVotes).toEqual([false, false]);
    expect((await readStorage(room.stub)).room.rematchVotes).toEqual([false, false]);
    expect(await openIds(room.players[0]!)).toEqual([]);
  });

  it('tells the waiting player when a late join ends the request', async () => {
    const room = await askedRoom();
    setClock(START + REMATCH_TTL_MS);

    const again = await connectAs(room.gameId, room.players[1]!);
    again.join();
    await nextOf(again, 'joined');
    await nextOf(again, 'state');
    expect((await nextOf(room.creator, 'state')).seats[1]!.connected).toBe(true);

    for (const client of [room.creator, again]) {
      expect((await nextOf(client, 'gameOver')).rematchVotes).toEqual([false, false]);
    }
  });

  /** An accept that gets 503 because D1 cannot count the new game. */
  async function failedAccept() {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const room = await askedRoom();
    await env.DB.exec('ALTER TABLE open_games RENAME TO open_games_gone');
    try {
      expect((await answer('POST', room.gameId, room.players[1]!)).status).toBe(503);
    } finally {
      await env.DB.exec('ALTER TABLE open_games_gone RENAME TO open_games');
    }
    expect((await nextOf(room.creator, 'gameOver')).rematchVotes).toEqual([true, true]);
    expect(await rematchesOf(room.players[1]!)).toHaveLength(1);
    return room;
  }

  it('can be declined after an accept that failed', async () => {
    const room = await failedAccept();

    expect((await answer('DELETE', room.gameId, room.players[1]!)).status).toBe(204);

    expect((await nextOf(room.creator, 'gameOver')).rematchVotes).toEqual([false, false]);
    expect(await rematchesOf(room.players[1]!)).toEqual([]);
  });

  it('ends after 10 minutes also after an accept that failed', async () => {
    const room = await failedAccept();
    setClock(START + REMATCH_TTL_MS);

    expect((await answer('POST', room.gameId, room.players[1]!)).status).toBe(404);

    expect((await nextOf(room.creator, 'gameOver')).rematchVotes).toEqual([false, false]);
    expect(await openIds(room.players[0]!)).toEqual([]);
  });

  it('refuses an accept at the limit and tells the waiting player', async () => {
    const room = await askedRoom();
    const guest = room.players[1]!;
    for (let i = 0; i < 5; i++) {
      const row = { gameId: `${guest.id}-${i}`, playerId: guest.id, openedAt: START };
      await claimOpenGame(env.DB, { ...row, mode: 'express' });
    }

    const response = await answer('POST', room.gameId, guest);

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'too-many-games', player: 'you' });
    expect((await nextOf(room.creator, 'gameOver')).rematchRefused).toEqual({
      reason: 'too-many-games',
      seat: 1,
    });
    expect(await rematchesOf(guest)).toEqual([]);
  });

  it('takes no answer from the asker, a third player or another origin', async () => {
    const room = await askedRoom();
    const [host, guest] = room.players;
    const third = await signIn('Cy');

    for (const method of ['POST', 'DELETE'] as const) {
      expect((await answer(method, room.gameId, host)).status).toBe(404);
      expect((await answer(method, room.gameId, third)).status).toBe(404);
      expect((await answer(method, room.gameId, guest, 'https://evil.test')).status).toBe(403);
      expect((await answer(method, 'nonsense', guest)).status).toBe(404);
    }
    expect((await readStorage(room.stub)).room.rematchVotes).toEqual([true, false]);
  });

  it('lets both players agree while D1 cannot store the request', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const room = await finishedRoom();
    await env.DB.exec('ALTER TABLE rematch_invites RENAME TO rematch_invites_gone');
    try {
      room.creator.send(rematch);
      for (const client of [room.creator, room.guest]) {
        expect((await nextOf(client, 'gameOver')).rematchVotes).toEqual([true, false]);
      }
      room.guest.send(rematch);
      for (const client of [room.creator, room.guest]) {
        expect((await nextOf(client, 'gameOver')).rematchGameId).not.toBeNull();
      }
    } finally {
      await env.DB.exec('ALTER TABLE rematch_invites_gone RENAME TO rematch_invites');
    }
  });
});
