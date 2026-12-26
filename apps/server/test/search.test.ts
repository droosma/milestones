// Anytime games against strangers and blocked players (DESIGN.md sections 7
// and 8).
import { SELF, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MyBlocks, MyFriends, MyGames, SearchReply } from '@milestones/protocol';

import { MAX_BLOCKS, addBlock } from '../src/blocks.js';
import { SEARCH_TTL_MS } from '../src/clock.js';
import { askFriend } from '../src/friends.js';
import { saveGame } from '../src/games.js';
import { openMatch } from '../src/matchmaker.js';
import type { Player } from '../src/players.js';
import * as push from '../src/push.js';
import { postSearch } from '../src/searchRoutes.js';
import { MAX_OPEN_GAMES, claimOpenGame, listOpenGames } from '../src/openGames.js';
import { STRUCK_WAIT_MS, matchWaiting, startSearch } from '../src/searches.js';
import {
  ORIGIN,
  START,
  type SignedIn,
  connectAs,
  nextOf,
  readStorage,
  setClock,
  signIn,
} from './helpers.js';

let now = START;
const advance = (ms: number) => setClock((now += ms));

beforeEach(async () => {
  setClock((now = START));
  for (const table of ['searches', 'blocks', 'game_invites', 'open_games']) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
  await env.DB.prepare('DROP TRIGGER IF EXISTS broken').run();
  await runInDurableObject(matchmaker(), (_, state) => state.storage.deleteAlarm());
});

afterEach(() => {
  vi.restoreAllMocks();
});

const call = (method: string, path: string, { cookie }: SignedIn, body?: object) =>
  SELF.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { cookie, origin: ORIGIN },
    ...(body && { body: JSON.stringify(body) }),
  });

const search = (player: SignedIn, body: object = { mode: 'express' }) =>
  call('POST', '/api/search', player, body);

async function waits(player: SignedIn, body?: object) {
  const response = await search(player, body);
  expect(response.status).toBe(202);
  return SearchReply.parse(await response.json());
}

async function matches(player: SignedIn, body?: object) {
  const response = await search(player, body);
  expect(response.status).toBe(201);
  const reply = SearchReply.parse(await response.json());
  return reply.state === 'matched' ? reply.gameId : '';
}

const stop = (player: SignedIn) => call('DELETE', '/api/search', player, { mode: 'express' });

const gamesOf = async (player: SignedIn) =>
  MyGames.parse(await (await call('GET', '/api/me/games', player)).json());

const openIds = async ({ id }: SignedIn) =>
  (await listOpenGames(env.DB, id, now)).map((game) => game.gameId);

const stubOf = (gameId: string) => env.GAME_ROOM.get(env.GAME_ROOM.idFromString(gameId));

const seated = async (gameId: string) =>
  (await readStorage(stubOf(gameId))).room.seats.map((seat) => seat.playerId);

const players = (...names: string[]) => Promise.all(names.map((name) => signIn(name)));

const block = (player: SignedIn, gameId: string, method = 'POST') =>
  call(method, '/api/me/blocks', player, { gameId });

const blocksOf = async (player: SignedIn) =>
  MyBlocks.parse(await (await call('GET', '/api/me/blocks', player)).json()).blocks;

/** Two players who got a game through a search. */
async function strangers() {
  const [ana, bo] = await players('Ana', 'Bo');
  await waits(ana!);
  const gameId = await matches(bo!);
  return { ana: ana!, bo: bo!, gameId };
}

/** Gives the player `count` games lost by not responding. */
async function strike(player: SignedIn, count = 3) {
  for (let i = 0; i < count; i++) {
    await saveGame(env.DB, {
      gameId: crypto.randomUUID(),
      mode: 'express',
      startedAt: START - 1000,
      endedAt: START - 500,
      starter: 0,
      winner: 1,
      endReason: 'timeout-forfeit',
      hands: 1,
      seed: 'seed',
      rematchOf: null,
      playerIds: [player.id, null],
      bot: false,
      log: [{ at: START - 1000, entry: { type: 'deal', starter: 0 } }],
    });
  }
}

const matchmaker = () => env.MATCHMAKER.get(env.MATCHMAKER.idFromName('anytime'));

describe('a search', () => {
  it('gives two strangers an Anytime game of Pile-up, with passing on', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const body = { mode: 'pileup' };

    await waits(ana!, body);
    const gameId = await matches(bo!, body);

    expect(await seated(gameId)).toEqual([ana!.id, bo!.id]);
    const { room, game } = await readStorage(stubOf(gameId));
    expect(room).toMatchObject({ mode: 'pileup', pace: 'relaxed' });
    expect(room.passOn).toBeUndefined();
    expect(game!.state).toMatchObject({ passOn: true });
  });

  it('waits, and the next player gets one dealt game with them', async () => {
    const [ana, bo] = await players('Ana', 'Bo');

    expect(await waits(ana!)).toEqual({ state: 'waiting', endsAt: now + SEARCH_TTL_MS });
    expect((await gamesOf(ana!)).searches).toEqual([
      { mode: 'express', endsAt: now + SEARCH_TTL_MS },
    ]);
    advance(1000);
    const gameId = await matches(bo!);

    expect(await seated(gameId)).toEqual([ana!.id, bo!.id]);
    expect((await readStorage(stubOf(gameId))).room.pace).toBe('relaxed');
    for (const [player, opponent] of [
      [ana!, 'Bo'],
      [bo!, 'Ana'],
    ] as const) {
      const games = await gamesOf(player);
      expect(games.searches).toEqual([]);
      expect(games.open).toMatchObject([{ gameId, opponent, pace: 'relaxed' }]);
    }
    // Neither was online: each finds the game later.
    const client = await connectAs(gameId, ana!);
    client.join();
    expect((await nextOf(client, 'joined')).opponentName).toBe('Bo');
    await nextOf(client, 'state');
    await vi.waitFor(async () => {
      const turns = [await gamesOf(ana!), await gamesOf(bo!)].map((g) => g.open[0]!.yourTurn);
      expect(turns.filter(Boolean)).toHaveLength(1);
    });
  });

  it('is only for the same mode and race', async () => {
    const [ana, bo, cas, dee] = await players('Ana', 'Bo', 'Cas', 'Dee');
    await waits(ana!);

    await waits(bo!, { mode: 'standard' });
    await waits(cas!, { mode: 'express', race: true });
    const gameId = await matches(dee!, { mode: 'express', race: true });

    expect(await seated(gameId)).toEqual([cas!.id, dee!.id]);
    expect((await gamesOf(dee!)).open).toMatchObject([{ race: true }]);
  });

  it('is never against the own account, also from two devices', async () => {
    const [ana] = await players('Ana');

    const replies = await Promise.all([search(ana!), search(ana!)]);

    expect(replies.map((reply) => reply.status)).toEqual([202, 202]);
    expect((await gamesOf(ana!)).searches).toHaveLength(1);
    expect(await openIds(ana!)).toEqual([]);
  });

  it('gives two searches at the same moment one game', async () => {
    const [ana, bo] = await players('Ana', 'Bo');

    const replies = await Promise.all([search(ana!), search(bo!)]);

    expect(replies.map((reply) => reply.status).sort()).toEqual([201, 202]);
    expect(await openIds(ana!)).toHaveLength(1);
    expect(await openIds(ana!)).toEqual(await openIds(bo!));
  });

  it('loses and doubles no game with many at once', async () => {
    const many = await players(...Array.from({ length: 11 }, (_, i) => `P${i}`));

    await Promise.all(many.map((player) => search(player)));

    const games = await Promise.all(many.map(openIds));
    expect(games.map((ids) => ids.length).sort()).toEqual([0, ...Array<number>(10).fill(1)]);
    expect(new Set(games.flat()).size).toBe(5);
    const searching = await Promise.all(many.map(async (p) => (await gamesOf(p)).searches.length));
    expect(searching).toEqual(games.map((ids) => 1 - ids.length));
  });

  it('takes the player who waits longest, but not the last stranger', async () => {
    const { ana, bo } = await strangers();
    const [cas] = await players('Cas');
    await waits(bo);
    advance(1000);
    // Bo is the last stranger of Ana, so Ana waits no longer for Bo than for Cas.
    await env.DB.prepare('UPDATE searches SET asked_at = asked_at - 500').run();
    await waits(cas!, { mode: 'flip' });
    await env.DB.prepare(
      `INSERT INTO searches (player_id, mode, race, asked_at, struck) VALUES (?, 'express', 0, ?, 0)`,
    )
      .bind(cas!.id, now)
      .run();

    const gameId = await matches(ana);

    expect(await seated(gameId)).toEqual([cas!.id, ana.id]);
  });

  it('seats the longer waiting player first, also when they ask again', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await strike(ana!);
    await waits(ana!);
    advance(1000);
    await waits(bo!);

    advance(STRUCK_WAIT_MS);

    expect(await seated(await matches(ana!))).toEqual([ana!.id, bo!.id]);
  });

  it('takes the last stranger when nobody else waits', async () => {
    const { ana, bo } = await strangers();
    await waits(bo);

    expect(await seated(await matches(ana))).toEqual([bo.id, ana.id]);
  });

  it('ends after 7 days', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);

    advance(SEARCH_TTL_MS);

    expect((await gamesOf(ana!)).searches).toEqual([]);
    expect((await stop(ana!)).status).toBe(404);
    await waits(bo!);
  });

  it('can be stopped just before a match', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);

    expect((await stop(ana!)).status).toBe(204);

    await waits(bo!);
    expect(await openIds(ana!)).toEqual([]);
    expect((await stop(ana!)).status).toBe(404);
  });

  it('counts as an open game, and needs a free place', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const fill = async (count: number) => {
      for (let i = 0; i < count; i++) {
        const row = { gameId: crypto.randomUUID(), playerId: ana!.id, openedAt: now };
        expect(await claimOpenGame(env.DB, { ...row, mode: 'express' })).toBe(true);
      }
    };
    await fill(MAX_OPEN_GAMES - 1);
    await waits(ana!);

    const row = { gameId: 'sixth', playerId: ana!.id, mode: 'express' as const, openedAt: now };
    expect(await claimOpenGame(env.DB, row)).toBe(false);
    expect((await search(ana!, { mode: 'flip' })).status).toBe(409);
    // A repeat of the waiting search is fine, and its match takes its place.
    await waits(ana!);
    await matches(bo!);
    expect(await openIds(ana!)).toHaveLength(MAX_OPEN_GAMES);
    expect((await search(ana!)).status).toBe(409);
  });

  it('refuses a player at the limit who would match at once', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);
    for (let i = 0; i < MAX_OPEN_GAMES; i++) {
      const row = { gameId: crypto.randomUUID(), playerId: bo!.id, openedAt: now };
      await claimOpenGame(env.DB, { ...row, mode: 'express' });
    }

    expect((await search(bo!)).status).toBe(409);

    expect((await gamesOf(ana!)).searches).toHaveLength(1);
  });

  it('refuses a bad body, another site and a caller without a session', async () => {
    const [ana] = await players('Ana');

    expect((await search(ana!, { mode: 'nothing' })).status).toBe(400);
    const body = JSON.stringify({ mode: 'express' });
    const headers = { cookie: ana!.cookie, origin: 'https://elsewhere.example' };
    const foreign = await SELF.fetch(`${ORIGIN}/api/search`, { method: 'POST', headers, body });
    const anonymous = await SELF.fetch(`${ORIGIN}/api/search`, { method: 'POST', body });
    expect([foreign.status, anonymous.status]).toEqual([403, 401]);
  });

  it('changes nothing when D1 fails half way', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);
    await env.DB.prepare(
      `CREATE TRIGGER broken BEFORE INSERT ON open_games BEGIN SELECT RAISE(ABORT, 'x'); END`,
    ).run();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect((await search(bo!)).status).toBe(503);

    expect((await gamesOf(ana!)).searches).toHaveLength(1);
    expect((await gamesOf(bo!)).searches).toEqual([]);
    expect(await openIds(ana!)).toEqual([]);
  });

  it('waits again when the room of its game cannot be set up', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);
    advance(1000);
    const key = { playerId: bo!.id, mode: 'express' as const, race: false };
    const id = env.GAME_ROOM.newUniqueId();
    const result = await startSearch(env.DB, key, false, id.toString(), now);
    if (typeof result === 'string' || !('match' in result)) throw new Error('no match');
    const { match } = result;
    const stub = { fetch: async () => new Response(null, { status: 500 }) };
    const broken = { ...env, GAME_ROOM: { get: () => stub } as unknown as typeof env.GAME_ROOM };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const asker = { playerId: bo!.id, now };

    expect(await openMatch(broken, { waitUntil: () => {} }, id, key, match, asker)).toBe(false);

    expect((await gamesOf(ana!)).searches).toHaveLength(1);
    expect((await gamesOf(bo!)).searches).toEqual([]);
    expect([...(await openIds(ana!)), ...(await openIds(bo!))]).toEqual([]);
  });

  it('sets up the room also when the player who asked is gone', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await waits(ana!);
    const kept: Promise<unknown>[] = [];
    const ctx = { waitUntil: (work: Promise<unknown>) => kept.push(work) };
    const request = new Request(`${ORIGIN}/api/search`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'express' }),
    });

    // Nobody awaits the reply: only what `waitUntil` got goes on.
    void postSearch(
      request,
      env,
      { ...bo!, name: 'Bo' } as Player,
      ctx as unknown as ExecutionContext,
    );
    await vi.waitFor(() => expect(kept).not.toHaveLength(0));
    expect(await kept[0]).toMatchObject({ status: 201 });

    const [gameId] = await openIds(ana!);
    expect(await seated(gameId!)).toEqual([ana!.id, bo!.id]);
  });

  it('goes with a deleted account', async () => {
    const { ana, bo, gameId } = await strangers();
    const [cas] = await players('Cas');
    await waits(cas!, { mode: 'flip' });
    expect((await block(cas!, gameId)).status).toBe(404);
    await addBlock(env.DB, cas!.id, ana.id, now);

    expect((await call('DELETE', '/api/me', cas!)).status).toBe(204);

    for (const table of ['searches', 'blocks']) {
      expect((await env.DB.prepare(`SELECT * FROM ${table}`).all()).results).toEqual([]);
    }
    await waits(bo, { mode: 'flip' });
  });

  it('gives no player id in any reply', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    const replies = [await search(ana!), await search(bo!)];
    replies.push(await call('GET', '/api/me/games', ana!));
    replies.push(await call('GET', '/api/me/games', bo!));

    const text = (await Promise.all(replies.map((reply) => reply.text()))).join();

    expect(text).not.toContain(ana!.id);
    expect(text).not.toContain(bo!.id);
    expect(text).not.toContain('presence');
  });

  it('gives no player id and no online mark to the stranger in the room', async () => {
    const { ana, bo, gameId } = await strangers();
    const first = await connectAs(gameId, ana);
    first.join();
    await nextOf(first, 'joined');
    const second = await connectAs(gameId, bo);
    second.join();
    await nextOf(second, 'joined');
    await nextOf(second, 'state');
    await nextOf(first, 'state');
    first.send(JSON.stringify({ type: 'resign' }));
    for (const client of [first, second]) {
      await vi.waitFor(() => expect(client.frames.join()).toContain('"gameOver"'));
      const text = client.frames.join();
      expect(text).not.toContain(ana.id);
      expect(text).not.toContain(bo.id);
      expect(text).not.toMatch(/presence|online|in-game/i);
    }
    first.close();
    second.close();
  });
});

describe('strikes', () => {
  it('match players with 3 strikes with each other first', async () => {
    const [ana, bo, cas] = await players('Ana', 'Bo', 'Cas');
    await strike(bo!);
    await strike(cas!);
    await waits(ana!);
    advance(1000);
    await waits(bo!);

    expect(await seated(await matches(cas!))).toEqual([bo!.id, cas!.id]);
  });

  it('do not count below 3', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await strike(ana!, 2);
    await waits(ana!);

    await matches(bo!);
  });

  it('match with everybody after 24 hours, also when nobody is online', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await strike(ana!);
    await waits(ana!);
    await waits(bo!);
    expect(await runInDurableObject(matchmaker(), (_, state) => state.storage.getAlarm())).toBe(
      START + STRUCK_WAIT_MS,
    );

    advance(STRUCK_WAIT_MS);
    expect(await runDurableObjectAlarm(matchmaker())).toBe(true);

    expect(await openIds(ana!)).toHaveLength(1);
    expect(await openIds(ana!)).toEqual(await openIds(bo!));
  });

  it('let a player who comes after 24 hours match at once', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await strike(ana!);
    await waits(ana!);

    advance(STRUCK_WAIT_MS);

    await matches(bo!);
  });
});

describe('a block', () => {
  it('keeps both from being matched, in both directions, and tells nothing', async () => {
    const { ana, bo, gameId } = await strangers();

    expect((await block(ana, gameId)).status).toBe(204);

    await waits(bo);
    await waits(ana);
    expect(
      await matchWaiting(env.DB, { playerId: bo.id, mode: 'express', race: false }, 'x', now),
    ).toBeNull();
    // The running game goes on.
    expect(await openIds(bo)).toEqual([gameId]);
  });

  it('can be taken back', async () => {
    const { ana, bo, gameId } = await strangers();
    await block(ana, gameId);
    await waits(bo);
    await waits(ana);

    expect((await block(ana, gameId, 'DELETE')).status).toBe(204);
    await runDurableObjectAlarm(matchmaker());

    expect(await openIds(ana)).toHaveLength(2);
  });

  it('ends the friendship and takes requests of the blocked player as a No', async () => {
    const { ana, bo, gameId } = await strangers();
    await askFriend(env.DB, ana.id, bo.id, 0);
    await askFriend(env.DB, bo.id, ana.id, 0);

    await block(ana, gameId);

    const listOf = async (player: SignedIn) =>
      MyFriends.parse(await (await call('GET', '/api/me/friends', player)).json());
    expect((await listOf(bo)).friends).toEqual([]);
    const asked = await call('POST', `/api/games/${gameId}/friend`, bo);
    expect(await asked.json()).toEqual({ friend: 'asked' });
    expect(await listOf(ana)).toEqual({ friends: [], requests: [] });
  });

  it('closes friend links of the blocked player to the blocker', async () => {
    const { ana, bo, gameId } = await strangers();
    const link = await (await call('POST', '/api/me/friend-links', bo)).json<{ code: string }>();
    await block(ana, gameId);

    for (const action of ['open', 'accept']) {
      const reply = await call('POST', `/api/friend-link/${action}`, ana, { code: link.code });
      expect(reply.status).toBe(404);
    }
  });

  it('is listed newest first with the current name and no player id', async () => {
    const { ana, bo, gameId } = await strangers();
    const [cas] = await players('Cas');
    await addBlock(env.DB, ana.id, cas!.id, now);
    advance(1000);
    await block(ana, gameId);
    await call('PATCH', '/api/me', bo, { name: 'Bodil' });

    const response = await call('GET', '/api/me/blocks', ana);

    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const text = await response.text();
    expect(text).not.toContain(bo.id);
    expect(text).not.toContain(cas!.id);
    expect(MyBlocks.parse(JSON.parse(text)).blocks).toMatchObject([
      { name: 'Bodil', blockedAt: now },
      { name: 'Cas', blockedAt: now - 1000 },
    ]);
    expect(await blocksOf(bo)).toEqual([]);
  });

  it('can be taken back by its id, only by the blocker', async () => {
    const { ana, bo, gameId } = await strangers();
    await block(ana, gameId);
    const id = (await blocksOf(ana))[0]!.id;
    await waits(bo);
    await waits(ana);
    const path = `/api/me/blocks/${id}`;

    expect((await call('DELETE', path, bo)).status).toBe(404);
    expect(await blocksOf(ana)).toHaveLength(1);
    expect((await call('DELETE', path, ana)).status).toBe(204);
    expect((await call('DELETE', path, ana)).status).toBe(404);
    await runDurableObjectAlarm(matchmaker());

    expect(await blocksOf(ana)).toEqual([]);
    expect(await openIds(ana)).toHaveLength(2);
  });

  it('leaves the list when the blocked account is deleted', async () => {
    const [ana, bo] = await players('Ana', 'Bo');
    await addBlock(env.DB, ana!.id, bo!.id, now);
    expect(await blocksOf(ana!)).toHaveLength(1);

    expect((await call('DELETE', '/api/me', bo!)).status).toBe(204);

    expect(await blocksOf(ana!)).toEqual([]);
  });

  it('refuses a friend request of the blocker', async () => {
    const { ana, gameId } = await strangers();
    await block(ana, gameId);

    const asked = await call('POST', `/api/games/${gameId}/friend`, ana);

    expect(asked.status).toBe(409);
    expect(await asked.json()).toEqual({ error: 'blocked' });
    const rows = env.DB.prepare('SELECT * FROM friendships WHERE asker_id = ?').bind(ana.id);
    expect((await rows.all()).results).toEqual([]);
  });

  /** Ends the game of the two, and lets `player` ask for a rematch. */
  async function askForRematch(gameId: string, player: SignedIn) {
    const client = await connectAs(gameId, player);
    client.join();
    await nextOf(client, 'joined');
    await nextOf(client, 'state');
    client.send(JSON.stringify({ type: 'resign' }));
    await nextOf(client, 'events');
    await nextOf(client, 'state');
    await nextOf(client, 'gameOver');
    client.send(JSON.stringify({ type: 'rematch' }));
    await nextOf(client, 'gameOver');
    client.close();
  }

  const rematchRows = async () =>
    (await env.DB.prepare('SELECT * FROM rematch_invites').all()).results;

  it('shows the blocker no rematch request of the blocked player', async () => {
    const { ana, bo, gameId } = await strangers();
    await block(ana, gameId);
    const notified = vi.spyOn(push, 'notify');

    await askForRematch(gameId, bo);

    expect(await rematchRows()).toEqual([]);
    expect((await gamesOf(ana)).rematches).toEqual([]);
    expect(notified.mock.calls.filter(([, , message]) => message.kind === 'rematch')).toEqual([]);
  });

  it('removes an open rematch request of the blocked player', async () => {
    const { ana, bo, gameId } = await strangers();
    await askForRematch(gameId, bo);
    await vi.waitFor(async () => expect((await gamesOf(ana)).rematches).toHaveLength(1));

    await block(ana, gameId);

    expect(await rematchRows()).toEqual([]);
    expect((await gamesOf(ana)).rematches).toEqual([]);
  });

  it('closes friend links to the blocked player', async () => {
    const { ana, bo, gameId } = await strangers();
    const link = await (await call('POST', '/api/me/friend-links', ana)).json<{ code: string }>();
    await block(ana, gameId);

    for (const action of ['open', 'accept']) {
      const reply = await call('POST', `/api/friend-link/${action}`, bo, { code: link.code });
      expect(reply.status).toBe(404);
    }
  });

  it('ends an open invite of the blocked player', async () => {
    const { ana, bo, gameId } = await strangers();
    await askFriend(env.DB, ana.id, bo.id, 0);
    await askFriend(env.DB, bo.id, ana.id, 0);
    const { id: friendshipId } = (await env.DB.prepare(
      'SELECT id FROM friendships WHERE asker_id = ?',
    )
      .bind(ana.id)
      .first<{ id: string }>())!;
    const invite = { mode: 'express', friendshipId, pace: 'relaxed' };
    expect((await call('POST', '/api/games', bo, invite)).status).toBe(201);

    await block(ana, gameId);

    expect((await gamesOf(ana)).invites).toEqual([]);
    expect((await call('POST', '/api/games', bo, invite)).status).toBe(404);
  });

  it('stops at 200', async () => {
    const { ana, gameId } = await strangers();
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?2)
       INSERT INTO players (id, name, created_at) SELECT 'blocked-' || i, 'X', 0 FROM n`,
    )
      .bind(ana.id, MAX_BLOCKS)
      .run();
    await env.DB.prepare(
      `INSERT INTO blocks (blocker_id, blocked_id, created_at)
         SELECT ?1, id, 0 FROM players WHERE id LIKE 'blocked-%'`,
    )
      .bind(ana.id)
      .run();

    const reply = await block(ana, gameId);

    expect(reply.status).toBe(409);
    expect(await reply.json()).toEqual({ error: 'too-many-blocks' });

    // The list holds them all, so one can be taken back to make room.
    const blocks = await blocksOf(ana);
    expect(blocks).toHaveLength(MAX_BLOCKS);
    expect((await call('DELETE', `/api/me/blocks/${blocks[0]!.id}`, ana)).status).toBe(204);
    expect((await block(ana, gameId)).status).toBe(204);
  });
});
