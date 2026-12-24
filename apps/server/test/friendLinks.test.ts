import { SELF, applyD1Migrations, reset } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  FriendLink,
  FriendLinkId,
  FriendLinkView,
  MyFriendLinks,
  MyFriends,
} from '@milestones/protocol';

import { FRIEND_LINK_TTL_MS, MAX_LINKS, MAX_MISSES, MISS_WINDOW_MS } from '../src/friendLinks.js';
import { MAX_FRIENDS, askFriend, removeFriend } from '../src/friends.js';
import { deletePlayer } from '../src/players.js';
import { hashSeed } from '../src/shuffle.js';
import { ORIGIN, START, type SignedIn, setClock, signIn } from './helpers.js';

afterEach(() => vi.restoreAllMocks());

const call = (
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  { cookie }: { cookie: string },
  body?: unknown,
  origin = ORIGIN,
) =>
  SELF.fetch(`${ORIGIN}${path}`, {
    method,
    headers: { cookie, origin },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

const OWN = '/api/me/friend-links';
const make = async (player: SignedIn) =>
  FriendLink.parse(await (await call('POST', OWN, player)).json());
const list = async (player: SignedIn) =>
  MyFriendLinks.parse(await (await call('GET', OWN, player)).json()).links;
const rename = (player: SignedIn, id: string, name: string) =>
  call('PATCH', `${OWN}/${id}`, player, { name });
const extend = (player: SignedIn, id: string) => call('POST', `${OWN}/${id}/extend`, player);
const stop = (player: SignedIn, id: string) => call('DELETE', `${OWN}/${id}`, player);
const open = (player: SignedIn, code: string) =>
  call('POST', '/api/friend-link/open', player, { code });
const accept = (player: SignedIn, code: string) =>
  call('POST', '/api/friend-link/accept', player, { code });
const view = async (player: SignedIn, code: string) =>
  FriendLinkView.parse(await (await open(player, code)).json());
const friendNames = async (player: SignedIn) =>
  MyFriends.parse(await (await call('GET', '/api/me/friends', player)).json()).friends.map(
    ({ name }) => name,
  );

/** Gives the player friends up to the limit. */
async function fill(player: SignedIn) {
  const statements = Array.from({ length: MAX_FRIENDS }, () => {
    const id = crypto.randomUUID();
    return [
      env.DB.prepare('INSERT INTO players (id, name, created_at) VALUES (?, ?, 0)').bind(id, 'F'),
      env.DB.prepare(
        `INSERT INTO friendships (id, asker_id, asked_id, asked_at, state)
         VALUES (?, ?, ?, 0, 'friends')`,
      ).bind(crypto.randomUUID(), id, player.id),
    ];
  });
  await env.DB.batch(statements.flat());
}

const two = async () => [await signIn('Ana'), await signIn('Ben')] as const;

describe('a friend link', () => {
  it('makes friends of two players who accept it, without any id in a reply', async () => {
    const [ana, ben] = await two();
    const cas = await signIn('Cas');
    const { code } = await make(ana);
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);

    for (const player of [ben, cas]) {
      const opened = await open(player, code);
      expect(await opened.json()).toStrictEqual({ state: 'ask', name: 'Ana' });
      const accepted = await accept(player, code);
      expect(accepted.status).toBe(204);
      expect(await accepted.text()).toBe('');
    }

    expect(await friendNames(ana)).toEqual(['Ben', 'Cas']);
    expect(await friendNames(ben)).toEqual(['Ana']);
    expect(await friendNames(cas)).toEqual(['Ana']);
    expect(await view(ben, code)).toEqual({ state: 'friends', name: 'Ana' });
    expect(await (await accept(ben, code)).json()).toEqual({ error: 'already-friends' });
  });

  it('keeps only a hash of the code', async () => {
    const [ana] = await two();
    const { code } = await make(ana);

    const { results } = await env.DB.prepare('SELECT * FROM friend_links').all();

    expect(JSON.stringify(results)).not.toContain(code);
  });

  it('works for 7 days', async () => {
    setClock(START);
    const [ana, ben] = await two();
    const { code, endsAt } = await make(ana);
    expect(endsAt).toBe(START + FRIEND_LINK_TTL_MS);

    setClock(START + FRIEND_LINK_TTL_MS - 1);
    expect(await view(ben, code)).toEqual({ state: 'ask', name: 'Ana' });
    expect(await list(ana)).toHaveLength(1);

    setClock(START + FRIEND_LINK_TTL_MS);
    expect((await open(ben, code)).status).toBe(404);
    expect((await accept(ben, code)).status).toBe(404);
    expect(await list(ana)).toEqual([]);
  });

  it('lists the working links, the newest first, without a code or a hash', async () => {
    setClock(START);
    const [ana] = await two();
    const first = await make(ana);
    setClock(START + 1);
    const second = await make(ana);

    const text = await (await call('GET', OWN, ana)).text();

    expect(JSON.parse(text)).toStrictEqual({
      links: [
        { id: second.id, name: null, madeAt: START + 1, endsAt: second.endsAt, joins: 0 },
        { id: first.id, name: null, madeAt: START, endsAt: first.endsAt, joins: 0 },
      ],
    });
    const hashes = await env.DB.prepare('SELECT code_hash AS hash FROM friend_links').all<{
      hash: string;
    }>();
    for (const secret of [first.code, second.code, ...hashes.results.map(({ hash }) => hash)]) {
      expect(text).not.toContain(secret);
    }
    // The id cannot open the link.
    expect(first.id).not.toBe(first.code);
    expect((await open(await signIn('Cas'), first.id)).status).toBe(404);
  });

  it('refuses a sixth link and keeps the five', async () => {
    setClock(START);
    const [ana, ben] = await two();
    const links = [];
    for (let i = 0; i < MAX_LINKS; i += 1) links.push(await make(ana));

    const sixth = await call('POST', OWN, ana);

    expect(sixth.status).toBe(409);
    expect(await sixth.json()).toEqual({ error: 'too-many-links' });
    for (const { code } of links) expect((await open(ben, code)).status).toBe(200);
    // One that is over makes room.
    setClock(START + FRIEND_LINK_TTL_MS);
    expect((await call('POST', OWN, ana)).status).toBe(200);
  });

  it('takes a name of 30 characters at most, and none with an empty one', async () => {
    const [ana] = await two();
    const { id } = await make(ana);
    const name = async () => (await list(ana))[0]!.name;

    expect((await rename(ana, id, ` ${'a'.repeat(30)} `)).status).toBe(204);
    expect(await name()).toBe('a'.repeat(30));
    expect((await rename(ana, id, 'a'.repeat(31))).status).toBe(400);
    expect(await name()).toBe('a'.repeat(30));
    expect((await rename(ana, id, '')).status).toBe(204);
    expect(await name()).toBeNull();
  });

  it('starts the 7 days again, but not for a link that is over', async () => {
    setClock(START);
    const [ana, ben] = await two();
    const { id, code } = await make(ana);
    const late = START + FRIEND_LINK_TTL_MS - 1;

    setClock(late);
    expect((await extend(ana, id)).status).toBe(204);
    expect((await list(ana))[0]).toMatchObject({
      madeAt: START,
      endsAt: late + FRIEND_LINK_TTL_MS,
    });
    expect((await open(ben, code)).status).toBe(200);

    setClock(late + FRIEND_LINK_TTL_MS);
    expect((await extend(ana, id)).status).toBe(404);
    expect((await rename(ana, id, 'Old')).status).toBe(404);
    expect((await open(ben, code)).status).toBe(404);
  });

  it('stops one link while the others work, and then all', async () => {
    const [ana, ben] = await two();
    const [first, second, third] = [await make(ana), await make(ana), await make(ana)];

    expect((await stop(ana, second.id)).status).toBe(204);

    expect((await open(ben, second.code)).status).toBe(404);
    expect((await accept(ben, first.code)).status).toBe(204);
    expect((await open(ben, third.code)).status).toBe(200);

    expect((await call('DELETE', OWN, ana)).status).toBe(204);
    for (const { code } of [first, third]) expect((await open(ben, code)).status).toBe(404);
    expect(await list(ana)).toEqual([]);
    // Who is already a friend stays one.
    expect(await friendNames(ana)).toEqual(['Ben']);
  });

  it('counts who became a friend through the link, once each', async () => {
    const [ana, ben] = await two();
    const cas = await signIn('Cas');
    const { code } = await make(ana);
    const other = await make(ana);
    const joins = async () =>
      Object.fromEntries((await list(ana)).map((link) => [link.id, link.joins]));

    await accept(ben, code);
    expect((await joins())[other.id]).toBe(0);
    expect(Object.values(await joins()).sort()).toEqual([0, 1]);
    await accept(cas, code);
    await accept(cas, code);
    await accept(ben, other.code);

    expect(Object.values(await joins()).sort()).toEqual([0, 2]);
  });

  it('lets nobody else see or change a link', async () => {
    const [ana, ben] = await two();
    const { id, code } = await make(ana);

    expect(await list(ben)).toEqual([]);
    expect((await rename(ben, id, 'Mine')).status).toBe(404);
    expect((await extend(ben, id)).status).toBe(404);
    expect((await stop(ben, id)).status).toBe(404);
    expect((await call('POST', `${OWN}/own`, ben, { code })).status).toBe(404);
    await call('DELETE', OWN, ben);

    expect(await list(ana)).toMatchObject([{ id, name: null }]);
  });

  it('says which own link has a code', async () => {
    const [ana] = await two();
    const { id, code } = await make(ana);

    const response = await call('POST', `${OWN}/own`, ana, { code });

    expect(FriendLinkId.parse(await response.json())).toEqual({ id });
    expect((await call('POST', `${OWN}/own`, ana, { code: 'wrong' })).status).toBe(404);
  });

  it('keeps and lists a link from before the migration', async () => {
    await reset();
    const earlier = env.TEST_MIGRATIONS.findIndex(({ name }) => name.startsWith('0015'));
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, earlier));
    setClock(START);
    const [ana, ben] = await two();
    const code = 'a-code-from-before';
    const endsAt = START + 1000;
    await env.DB.prepare(
      'INSERT INTO friend_links (player_id, code_hash, ends_at) VALUES (?, ?, ?)',
    )
      .bind(ana.id, await hashSeed(code), endsAt)
      .run();

    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

    expect(await list(ana)).toMatchObject([
      { name: null, madeAt: endsAt - FRIEND_LINK_TTL_MS, endsAt, joins: 0 },
    ]);
    expect((await list(ana))[0]!.id).toMatch(/^[0-9a-f]{32}$/);
    expect((await accept(ben, code)).status).toBe(204);
  });

  it('keeps a count of wrong codes only while there is one in the hour', async () => {
    setClock(START);
    const [ana, ben] = await two();
    const cas = await signIn('Cas');
    const { code } = await make(ana);
    const counted = async () =>
      (
        await env.DB.prepare('SELECT player_id FROM friend_link_misses WHERE player_id IN (?, ?)')
          .bind(ben.id, cas.id)
          .all()
      ).results;

    await open(ben, code);
    expect(await counted()).toEqual([]);
    await open(ben, 'wrong');
    expect(await counted()).toEqual([{ player_id: ben.id }]);

    setClock(START + MISS_WINDOW_MS);
    await open(cas, code);
    expect(await counted()).toEqual([]);

    await open(ben, 'wrong');
    setClock(START + 2 * MISS_WINDOW_MS);
    await make(ana);
    expect(await counted()).toEqual([]);
  });

  it('says so for the own link', async () => {
    const [ana] = await two();
    const { code } = await make(ana);

    expect(await view(ana, code)).toEqual({ state: 'own' });
    expect(await (await accept(ana, code)).json()).toEqual({ error: 'own-link' });
  });

  it.each(['asked', 'was asked', 'declined'])('accepts when the player %s before', async (how) => {
    const [ana, ben] = await two();
    const [from, to] = how === 'was asked' ? [ben, ana] : [ana, ben];
    await askFriend(env.DB, from.id, to.id, Date.now());
    if (how === 'declined') {
      const row = await env.DB.prepare('SELECT id FROM friendships WHERE asked_id = ?')
        .bind(to.id)
        .first<{ id: string }>();
      await removeFriend(env.DB, row!.id, to.id);
    }
    const { code } = await make(ana);

    expect((await accept(ben, code)).status).toBe(204);

    expect(await friendNames(ana)).toEqual(['Ben']);
    expect(await friendNames(ben)).toEqual(['Ana']);
  });

  it.each(['you', 'opponent'] as const)('refuses at a full list of %s', async (full) => {
    const [ana, ben] = await two();
    await fill(full === 'you' ? ben : ana);
    const { code } = await make(ana);

    expect(await view(ben, code)).toEqual({ state: 'full', name: 'Ana', player: full });
    const response = await accept(ben, code);

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'too-many-friends', player: full });
  });

  it('goes with a deleted account', async () => {
    const [ana, ben] = await two();
    const { code } = await make(ana);

    await deletePlayer(env.DB, ana.id);

    expect((await open(ben, code)).status).toBe(404);
  });

  it('gives a wrong code one answer, and limits the guesses of an hour', async () => {
    setClock(START);
    const [ana, ben] = await two();
    const { code } = await make(ana);
    for (let i = 0; i < MAX_MISSES; i += 1) {
      // A hit does not count.
      expect((await open(ben, code)).status).toBe(200);
      const wrong = await open(ben, `wrong-${i}`);
      expect([wrong.status, await wrong.text()]).toEqual([404, 'Not found']);
    }

    expect((await open(ben, code)).status).toBe(429);
    expect((await accept(ben, code)).status).toBe(429);

    setClock(START + MISS_WINDOW_MS);
    expect((await open(ben, code)).status).toBe(200);
  });

  it('needs a sign-in and the own origin', async () => {
    const [ana, ben] = await two();
    const { code } = await make(ana);
    const nobody = { cookie: '' };
    expect((await call('POST', '/api/friend-link/open', nobody, { code })).status).toBe(401);
    const { id } = (await list(ana))[0]!;
    for (const [method, path] of [
      ['POST', '/api/friend-link/accept'],
      ['POST', OWN],
      ['DELETE', OWN],
      ['POST', `${OWN}/own`],
      ['PATCH', `${OWN}/${id}`],
      ['DELETE', `${OWN}/${id}`],
      ['POST', `${OWN}/${id}/extend`],
    ] as const) {
      const response = await call(method, path, ana, { code, name: '' }, 'https://evil.example');
      expect(response.status).toBe(403);
    }
    expect((await call('GET', OWN, nobody)).status).toBe(401);
    expect(await list(ana)).toHaveLength(1);
    expect(await friendNames(ben)).toEqual([]);
  });
});
