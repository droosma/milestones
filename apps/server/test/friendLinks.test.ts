import { SELF } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FriendLink, FriendLinkStatus, FriendLinkView, MyFriends } from '@milestones/protocol';

import { FRIEND_LINK_TTL_MS, MAX_LINKS, MAX_MISSES, MISS_WINDOW_MS } from '../src/friendLinks.js';
import { MAX_FRIENDS, askFriend, removeFriend } from '../src/friends.js';
import { deletePlayer } from '../src/players.js';
import { ORIGIN, START, type SignedIn, setClock, signIn } from './helpers.js';

afterEach(() => vi.restoreAllMocks());

const call = (
  method: 'GET' | 'POST' | 'DELETE',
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

const make = async (player: SignedIn, code?: string) =>
  FriendLink.parse(await (await call('POST', '/api/me/friend-link', player, { code })).json());
const status = async (player: SignedIn) =>
  FriendLinkStatus.parse(await (await call('GET', '/api/me/friend-link', player)).json());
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

  it('works for 7 days; the same one is given again, and a new one after that', async () => {
    setClock(START);
    const [ana, ben] = await two();
    const first = await make(ana);
    expect(first.endsAt).toBe(START + FRIEND_LINK_TTL_MS);

    setClock(START + FRIEND_LINK_TTL_MS - 1);
    expect(await make(ana, first.code)).toEqual(first);
    expect(await view(ben, first.code)).toEqual({ state: 'ask', name: 'Ana' });
    expect(await status(ana)).toEqual({ endsAt: first.endsAt });

    setClock(START + FRIEND_LINK_TTL_MS);
    expect((await open(ben, first.code)).status).toBe(404);
    expect((await accept(ben, first.code)).status).toBe(404);
    expect(await status(ana)).toEqual({ endsAt: null });
    expect((await make(ana, first.code)).code).not.toBe(first.code);
  });

  it('keeps the earlier link when a second device makes one', async () => {
    const [ana, ben] = await two();
    const phone = await make(ana);
    const laptop = await make(ana);

    for (const { code } of [phone, laptop]) {
      expect(await view(ben, code)).toEqual({ state: 'ask', name: 'Ana' });
    }
  });

  it('ends the oldest link when a sixth is made', async () => {
    setClock(START);
    const [ana, ben] = await two();
    const links = [];
    for (let i = 0; i <= MAX_LINKS; i += 1) {
      setClock(START + i);
      links.push(await make(ana));
    }

    const codes = await Promise.all(links.map(async ({ code }) => (await open(ben, code)).status));

    expect(codes).toEqual([404, 200, 200, 200, 200, 200]);
    expect(await status(ana)).toEqual({ endsAt: links[MAX_LINKS]!.endsAt });
  });

  it('ends every link at once on stop', async () => {
    const [ana, ben] = await two();
    const links = [await make(ana), await make(ana)];

    expect((await call('DELETE', '/api/me/friend-link', ana)).status).toBe(204);

    for (const { code } of links) expect((await accept(ben, code)).status).toBe(404);
    expect(await status(ana)).toEqual({ endsAt: null });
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

  it('gives the link of one player only to that player', async () => {
    const [ana, ben] = await two();
    const { code } = await make(ana);

    expect((await make(ben, code)).code).not.toBe(code);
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
    for (const path of ['/api/friend-link/accept', '/api/me/friend-link']) {
      const response = await call('POST', path, ben, { code }, 'https://evil.example');
      expect(response.status).toBe(403);
    }
    expect(await friendNames(ben)).toEqual([]);
  });
});
