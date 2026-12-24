import { SELF } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MyFriends, MyGames } from '@milestones/protocol';

import { askFriend, removeFriend } from '../src/friends.js';
import { patchMe } from '../src/me.js';
import { ONLINE_MS, SIGN_EVERY_MS } from '../src/presence.js';
import { ORIGIN, START, type SignedIn, connectAs, nextOf, setClock, signIn } from './helpers.js';

afterEach(() => vi.restoreAllMocks());

const call = (
  method: string,
  path: string,
  { cookie }: SignedIn,
  body?: unknown,
  headers: Record<string, string> = {},
) =>
  SELF.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { cookie, origin: ORIGIN, ...headers },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

/** The request that an open page makes, from a visible or a hidden one. */
async function poll(player: SignedIn, visible = true) {
  const headers: Record<string, string> = visible ? { 'X-Milestones-Visible': '1' } : {};
  const response = await call('GET', '/api/me/games', player, undefined, headers);
  expect(response.status).toBe(200);
}

const showOnline = async (player: SignedIn, on: boolean) => {
  const response = await call('PATCH', '/api/me', player, { showOnline: on });
  expect(await response.json()).toMatchObject({ showOnline: on });
};

const seenAt = async ({ id }: SignedIn) =>
  (await env.DB.prepare('SELECT seen_at FROM players WHERE id = ?')
    .bind(id)
    .first<{ seen_at: number | null }>())!.seen_at;

/** The friends as `player` sees them: each name with its state. */
async function seen(player: SignedIn) {
  const response = await call('GET', '/api/me/friends', player);
  return MyFriends.parse(await response.json()).friends.map(
    ({ name, presence }) => [name, presence ?? 'away'] as const,
  );
}

async function befriend(a: SignedIn, b: SignedIn) {
  await askFriend(env.DB, a.id, b.id, START);
  await askFriend(env.DB, b.id, a.id, START);
}

/** Ana with her friend Ben, at `START`. */
async function two() {
  setClock(START);
  const [ana, ben] = [await signIn('Ana'), await signIn('Ben')];
  await befriend(ana, ben);
  return { ana, ben };
}

describe('who is online', () => {
  it('shows a friend whose page is visible, until 90 seconds after the last sign', async () => {
    const { ana, ben } = await two();
    expect(await seen(ana)).toEqual([['Ben', 'away']]);

    await poll(ben);
    expect(await seen(ana)).toEqual([['Ben', 'online']]);

    setClock(START + ONLINE_MS - 1);
    expect(await seen(ana)).toEqual([['Ben', 'online']]);
    setClock(START + ONLINE_MS);
    expect(await seen(ana)).toEqual([['Ben', 'away']]);
  });

  it('takes no sign of life from a hidden page', async () => {
    const { ana, ben } = await two();

    await poll(ben, false);

    expect(await seenAt(ben)).toBeNull();
    expect(await seen(ana)).toEqual([['Ben', 'away']]);
  });

  it('still loads the games when the sign of life cannot be written', async () => {
    const { ben } = await two();
    // As on the free plan of D1 at the daily limit: reads work, writes do not.
    const prepare = env.DB.prepare.bind(env.DB);
    vi.spyOn(env.DB, 'prepare').mockImplementation((sql) => {
      if (sql.includes('UPDATE players SET seen_at')) throw new Error('D1 daily limit');
      return prepare(sql);
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await call('GET', '/api/me/games', ben, undefined, {
      'X-Milestones-Visible': '1',
    });

    expect(response.status).toBe(200);
    expect(MyGames.parse(await response.json()).open).toEqual([]);
    expect(log).toHaveBeenCalledWith('could not store the sign of life', expect.any(Error));
    expect(await seenAt(ben)).toBeNull();
  });

  it('answers 401 to the switch of a player who is gone', async () => {
    const { ben } = await two();
    const request = new Request(`${ORIGIN}/api/me`, {
      method: 'PATCH',
      body: JSON.stringify({ showOnline: false }),
    });

    // The account was deleted after the session was checked.
    const response = await patchMe(request, env, { ...ben, id: crypto.randomUUID() });

    expect(response.status).toBe(401);
  });

  it('stays online while one of two devices is visible', async () => {
    const { ana, ben } = await two();
    await poll(ben);

    setClock(START + SIGN_EVERY_MS);
    await poll(ben, false);
    await poll(ben);
    setClock(START + ONLINE_MS + 1);

    expect(await seen(ana)).toEqual([['Ben', 'online']]);
  });

  it('writes the sign of life at most once a minute, from all devices together', async () => {
    const { ben } = await two();
    await poll(ben);

    setClock(START + SIGN_EVERY_MS - 1);
    await poll(ben);
    await poll(ben);
    expect(await seenAt(ben)).toBe(START);

    setClock(START + SIGN_EVERY_MS);
    await poll(ben);
    expect(await seenAt(ben)).toBe(START + SIGN_EVERY_MS);
  });

  it('holds no time in any reply', async () => {
    const { ana, ben } = await two();
    await poll(ben);

    const friends = await (await call('GET', '/api/me/friends', ana)).json();
    const me = await (await call('GET', '/api/me', ben)).text();

    const { id } = (friends as MyFriends).friends[0]!;
    expect(friends).toStrictEqual({
      friends: [{ id, name: 'Ben', presence: 'online' }],
      requests: [],
    });
    expect(me).not.toContain('seen');
  });

  it('shows nobody who is not a friend, or no longer one', async () => {
    const { ana, ben } = await two();
    const cas = await signIn('Cas');
    await askFriend(env.DB, cas.id, ana.id, START);
    await poll(ben);
    await poll(cas);

    // A request holds no state.
    const friends = await (await call('GET', '/api/me/friends', ana)).json<MyFriends>();
    expect(friends.requests).toStrictEqual([{ id: expect.any(String), name: 'Cas' }]);
    expect(await seen(cas)).toEqual([]);

    await removeFriend(env.DB, friends.friends[0]!.id, ana.id);
    expect(await seen(ana)).toEqual([]);
    expect(await seen(ben)).toEqual([]);
  });

  it('shows nothing of a player who turned it off, who still sees others', async () => {
    const { ana, ben } = await two();
    await poll(ana);
    await poll(ben);

    await showOnline(ben, false);
    await poll(ben);

    expect(await seenAt(ben)).toBeNull();
    expect(await seen(ana)).toEqual([['Ben', 'away']]);
    expect(await seen(ben)).toEqual([['Ana', 'online']]);

    await showOnline(ben, true);
    await poll(ben);
    expect(await seen(ana)).toEqual([['Ben', 'online']]);
  });

  it('lists who is online first, then by name', async () => {
    const { ana, ben } = await two();
    const [cas, dee, eve] = [await signIn('cas'), await signIn('Dee'), await signIn('Eve')];
    for (const friend of [eve, cas, dee]) await befriend(ana, friend);
    await poll(eve);
    await poll(cas);

    expect(await seen(ana)).toEqual([
      ['cas', 'online'],
      ['Eve', 'online'],
      ['Ben', 'away'],
      ['Dee', 'away'],
    ]);
    expect(await seenAt(ben)).toBeNull();
  });
});

describe('a friend in a game', () => {
  const join = async (gameId: string, player: SignedIn) => {
    const client = await connectAs(gameId, player);
    client.join();
    await nextOf(client, 'joined');
    return client;
  };

  async function create(player: SignedIn, body: object) {
    const response = await call('POST', '/api/games', player, { mode: 'express', ...body });
    expect(response.status).toBe(201);
    return (await response.json<{ gameId: string }>()).gameId;
  }

  it('is in a game while connected to a running live game', async () => {
    const { ana, ben } = await two();
    const cas = await signIn('Cas');
    const gameId = await create(ben, {});
    const host = await join(gameId, ben);
    await poll(ben);
    // Waiting for the other player is no running game.
    expect(await seen(ana)).toEqual([['Ben', 'online']]);

    const guest = await join(gameId, cas);
    await nextOf(host, 'state');
    await nextOf(guest, 'state');
    expect(await seen(ana)).toEqual([['Ben', 'in-game']]);

    // Away from the app: the socket alone shows nothing.
    setClock(START + ONLINE_MS);
    expect(await seen(ana)).toEqual([['Ben', 'away']]);

    await poll(ben);
    host.close();
    await nextOf(guest, 'state');
    expect(await seen(ana)).toEqual([['Ben', 'online']]);
  });

  it('is only online after the game ended', async () => {
    const { ana, ben } = await two();
    const gameId = await create(ben, {});
    const host = await join(gameId, ben);
    const guest = await join(gameId, await signIn('Cas'));
    await nextOf(host, 'state');
    await nextOf(guest, 'state');
    await poll(ben);

    host.send(JSON.stringify({ type: 'resign' }));
    await nextOf(guest, 'events');
    await nextOf(guest, 'state');
    await nextOf(guest, 'gameOver');

    expect(await seen(ana)).toEqual([['Ben', 'online']]);
  });

  it('is only online in a game against the bot', async () => {
    const { ana, ben } = await two();
    await join(await create(ben, { opponent: 'bot' }), ben);
    await poll(ben);

    expect(await seen(ana)).toEqual([['Ben', 'online']]);
  });

  it('is only online in a relaxed game', async () => {
    const { ana, ben } = await two();
    const { friends } = await (await call('GET', '/api/me/friends', ana)).json<MyFriends>();
    const gameId = await create(ana, { friendshipId: friends[0]!.id, pace: 'relaxed' });
    expect((await call('POST', `/api/games/${gameId}/invite`, ben)).status).toBe(200);
    await join(gameId, ben);
    await poll(ben);

    expect(await seen(ana)).toEqual([['Ben', 'online']]);
  });
});
