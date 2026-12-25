import { SELF } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { addBlock } from '../src/blocks.js';
import { makeFriendLink, findFriendLink } from '../src/friendLinks.js';
import { askFriend } from '../src/friends.js';
import { addGameInvite } from '../src/gameInvites.js';
import { readLog, saveGame } from '../src/games.js';
import { claimOpenGame } from '../src/openGames.js';
import { findOrCreatePlayer, getPlayer } from '../src/players.js';
import { addSubscription } from '../src/push.js';
import { putRematchInvite } from '../src/rematchInvites.js';
import { rememberStrangers, startSearch } from '../src/searches.js';
import { createSession } from '../src/sessions.js';
import { ORIGIN, START, type SignedIn, signIn } from './helpers.js';
import { listStatsRows } from './referenceStats.js';

const DAY = 24 * 60 * 60 * 1000;

const request = (path: string, { cookie }: { cookie: string }) =>
  SELF.fetch(`${ORIGIN}${path}`, { headers: { cookie } });

const deleteAccount = ({ cookie }: { cookie: string }, origin: string = ORIGIN) =>
  SELF.fetch(`${ORIGIN}/api/me`, { method: 'DELETE', headers: { cookie, origin } });

/** A saved game in which `player` sits in seat 0 and `opponent` won. */
const save = (gameId: string, player: SignedIn, opponent: SignedIn) =>
  saveGame(env.DB, {
    gameId,
    mode: 'express',
    startedAt: START - 1000,
    endedAt: START,
    starter: 0,
    winner: 1,
    endReason: 'resign',
    hands: 1,
    seed: 'seed',
    rematchOf: null,
    playerIds: [player.id, opponent.id],
    bot: false,
    log: [{ at: START - 1000, entry: { type: 'deal', starter: 0 } }],
  });

const openGame = (gameId: string, { id }: SignedIn, openedAt: number) =>
  claimOpenGame(env.DB, { gameId, playerId: id, mode: 'express', openedAt });

/** Every row of every table of the app, as one text per table. */
async function dump(): Promise<Record<string, string>> {
  const { results: tables } = await env.DB.prepare(
    `SELECT name FROM sqlite_master WHERE type = 'table'
       AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name != 'd1_migrations'`,
  ).all<{ name: string }>();
  const dumped: Record<string, string> = {};
  for (const { name } of tables) {
    const { results } = await env.DB.prepare(`SELECT * FROM ${name}`).all();
    // The log is compressed, so its bytes hide what it says.
    const rows =
      name === 'games'
        ? await Promise.all(
            results.map(async (row) => ({ ...row, log: await readLog(env.DB, row.id as string) })),
          )
        : results;
    dumped[name] = JSON.stringify(rows);
  }
  return dumped;
}

/** A player with a subject to search for, two sessions, a saved game and a
 *  leftover open game. */
async function accountWithData() {
  const subject = `subject-${crypto.randomUUID()}`;
  const name = `N-${crypto.randomUUID().slice(0, 8)}`;
  const identity = { provider: 'google', subject } as const;
  const player = await findOrCreatePlayer(env.DB, identity, name);
  const session = async () => {
    const { setCookie } = await createSession(env.DB, player.id, Date.now());
    return { ...player, cookie: setCookie.split(';')[0]! };
  };
  const [phone, laptop] = [await session(), await session()];
  const opponent = await signIn('Bo');
  await save(crypto.randomUUID(), phone, opponent);
  await openGame(`old-${player.id}`, phone, Date.now() - 2 * DAY);
  await makeFriendLink(env.DB, player.id, Date.now());
  await findFriendLink(env.DB, player.id, 'wrong', Date.now());
  const device = { endpoint: `https://push.example.net/${name}`, keys: { p256dh: 'k', auth: 'a' } };
  await addSubscription(env.DB, player.id, device, null, Date.now());
  // A search, a block in each direction and the mark of the last stranger.
  const key = { playerId: player.id, mode: 'express', race: false } as const;
  await startSearch(env.DB, key, false, 'unused', Date.now());
  await addBlock(env.DB, player.id, opponent.id, Date.now() - DAY);
  await addBlock(env.DB, opponent.id, player.id, Date.now() - DAY);
  await rememberStrangers(env.DB, player.id, opponent.id);
  const friend = await signIn('Cas');
  await askFriend(env.DB, player.id, friend.id, Date.now());
  for (const [askerId, askedId] of [
    [player.id, opponent.id],
    [opponent.id, player.id],
  ] as const) {
    const row = { gameId: crypto.randomUUID(), askerId, askedId };
    await putRematchInvite(env.DB, { ...row, mode: 'express', askedAt: Date.now() });
  }
  // An invite to a game whose room is gone already.
  const invite = { gameId: env.GAME_ROOM.newUniqueId().toString(), mode: 'express' } as const;
  await addGameInvite(env.DB, {
    ...invite,
    askerId: opponent.id,
    askedId: player.id,
    askedAt: Date.now(),
  });
  return { identity, player, phone, laptop, opponent, secrets: [player.id, subject, name] };
}

describe('DELETE /api/me', () => {
  it('leaves the id, the subject and the name in no table', async () => {
    const { phone, secrets } = await accountWithData();
    const before = Object.values(await dump()).join();
    for (const secret of secrets) expect(before).toContain(secret);

    const response = await deleteAccount(phone);

    expect(response.status).toBe(204);
    expect(response.headers.get('Set-Cookie')).toMatch(/^__Host-milestones=;.*Max-Age=0$/);
    const after = await dump();
    expect(Object.keys(after).sort()).toEqual(
      [
        'blocks',
        'friend_link_misses',
        'friend_links',
        'friendships',
        'game_invites',
        'game_players',
        'games',
        'identities',
        'open_games',
        'players',
        'push_subscriptions',
        'rematch_invites',
        'searches',
        'sessions',
      ].sort(),
    );
    for (const [table, rows] of Object.entries(after)) {
      for (const secret of secrets) expect(rows, table).not.toContain(secret);
    }
  });

  it('keeps the game and the stats of the opponent', async () => {
    const { phone, opponent } = await accountWithData();
    const stats = await (await request('/api/me/stats', opponent)).json();
    const rows = await listStatsRows(env.DB, opponent.id);

    await deleteAccount(phone);

    expect(await (await request('/api/me/stats', opponent)).json()).toEqual(stats);
    expect(await listStatsRows(env.DB, opponent.id)).toEqual(rows);
    const games = await (await request('/api/me/games', opponent)).json();
    expect(games).toMatchObject({ finished: [{ won: true, opponent: null }] });
  });

  it('signs out another device', async () => {
    const { phone, laptop } = await accountWithData();

    await deleteAccount(phone);

    expect((await request('/api/me', laptop)).status).toBe(401);
  });

  it('gives the same identity a new player with no games', async () => {
    const { identity, player, phone } = await accountWithData();

    await deleteAccount(phone);
    const again = await findOrCreatePlayer(env.DB, identity, 'Ana');

    expect(again.id).not.toBe(player.id);
    expect(await listStatsRows(env.DB, again.id)).toEqual([]);
  });

  it('only clears the cookie, also when the session was due for renewal', async () => {
    const ana = await signIn('Ana', Date.now() - 2 * DAY);

    const response = await deleteAccount(ana);

    expect(response.status).toBe(204);
    expect(response.headers.get('Set-Cookie')).toMatch(/^__Host-milestones=;[^,]*Max-Age=0$/);
  });

  it('answers 409 with an open game and deletes nothing', async () => {
    const { phone } = await accountWithData();
    await openGame(`live-${phone.id}`, phone, Date.now());
    const before = await dump();

    const response = await deleteAccount(phone);

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'open-games' });
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await dump()).toEqual(before);
  });

  it('answers 403 for a foreign origin and deletes nothing', async () => {
    const ana = await signIn();

    const response = await deleteAccount(ana, 'https://evil.test');

    expect(response.status).toBe(403);
    expect(await getPlayer(env.DB, ana.id)).not.toBeNull();
  });

  it('answers 401 without a session', async () => {
    const response = await deleteAccount({ cookie: '' });

    expect(response.status).toBe(401);
  });
});
