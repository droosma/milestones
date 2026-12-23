import { env } from 'cloudflare:workers';
import { beforeEach, expect, it, vi } from 'vitest';

import { createSession, endSession, readSession } from '../src/sessions.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const START = Date.UTC(2026, 0, 1);
const ATTRIBUTES = 'HttpOnly; Secure; SameSite=Lax; Path=/';

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions'),
    env.DB.prepare("INSERT OR IGNORE INTO players (id, name, created_at) VALUES ('p1', 'Mira', 0)"),
  ]);
});

const request = (cookie?: string) =>
  new Request('https://milestones.test/', cookie === undefined ? {} : { headers: { cookie } });

/** A new session: the `Cookie` header a browser would send, and its value. */
async function signIn() {
  const { setCookie } = await createSession(env.DB, 'p1', START);
  const cookie = setCookie.split(';')[0] as string;
  return { setCookie, cookie, value: cookie.slice(cookie.indexOf('=') + 1) };
}

const rows = async () =>
  (await env.DB.prepare('SELECT * FROM sessions').all<{ seen_at: number }>()).results;

it('sets a host cookie with 32 random bytes', async () => {
  const first = await signIn();
  const second = await signIn();

  expect(first.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(first.value).not.toBe(second.value);
  expect(first.setCookie).toBe(`__Host-milestones=${first.value}; ${ATTRIBUTES}; Max-Age=2592000`);
});

it('reads the player of a new session, also next to other cookies', async () => {
  const { cookie } = await signIn();

  await expect(readSession(env.DB, request(`theme=dark; ${cookie}`), START)).resolves.toEqual({
    playerId: 'p1',
    setCookie: null,
  });
});

it('stores the cookie value in no table', async () => {
  const { value } = await signIn();

  const { results: tables } = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf%' ESCAPE '\\'",
  ).all<{ name: string }>();
  expect(tables.map((table) => table.name)).toContain('sessions');
  for (const { name } of tables) {
    const { results } = await env.DB.prepare(`SELECT * FROM "${name}"`).all();
    expect(JSON.stringify(results)).not.toContain(value);
  }
});

it('writes nothing for a session seen an hour ago', async () => {
  const { cookie } = await signIn();

  await expect(readSession(env.DB, request(cookie), START + HOUR)).resolves.toEqual({
    playerId: 'p1',
    setCookie: null,
  });
  expect(await rows()).toMatchObject([{ seen_at: START }]);
});

it('renews a session seen two days ago, once', async () => {
  const { cookie, setCookie } = await signIn();
  const now = START + 2 * DAY;

  await expect(readSession(env.DB, request(cookie), now)).resolves.toEqual({
    playerId: 'p1',
    setCookie,
  });
  expect(await rows()).toMatchObject([{ seen_at: now }]);

  await expect(readSession(env.DB, request(cookie), now + HOUR)).resolves.toEqual({
    playerId: 'p1',
    setCookie: null,
  });
  expect(await rows()).toMatchObject([{ seen_at: now }]);
});

it('refuses and deletes a session seen 31 days ago', async () => {
  const { cookie } = await signIn();

  await expect(readSession(env.DB, request(cookie), START + 31 * DAY)).resolves.toBeNull();
  expect(await rows()).toEqual([]);
});

it.each([
  ['no cookie', undefined],
  ['an unknown value', `__Host-milestones=${'A'.repeat(43)}`],
  ['a header without a value', '__Host-milestones'],
  ['a value of the wrong shape', '__Host-milestones=abc=def'],
  ['a header of separators', ';;=;'],
])('gives null for %s', async (_case, cookie) => {
  await signIn();

  await expect(readSession(env.DB, request(cookie), START)).resolves.toBeNull();
});

it('ends a session, after which the old cookie is refused', async () => {
  const { cookie } = await signIn();

  await expect(endSession(env.DB, request(cookie))).resolves.toEqual({
    setCookie: `__Host-milestones=; ${ATTRIBUTES}; Max-Age=0`,
  });
  expect(await rows()).toEqual([]);
  await expect(readSession(env.DB, request(cookie), START)).resolves.toBeNull();
});

it('clears the cookie of a request without a session', async () => {
  await signIn();

  await expect(endSession(env.DB, request())).resolves.toEqual({
    setCookie: `__Host-milestones=; ${ATTRIBUTES}; Max-Age=0`,
  });
  expect(await rows()).toHaveLength(1);
});

/** Signs in another player, `after` milliseconds past the start. */
async function signInOther(after: number) {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO players (id, name, created_at) VALUES ('p2', 'Noor', 0)",
  ).run();
  return createSession(env.DB, 'p2', START + after);
}

const players = async () =>
  (
    await env.DB.prepare('SELECT player_id FROM sessions ORDER BY player_id').all<{
      player_id: string;
    }>()
  ).results.map((row) => row.player_id);

it('deletes a session seen 31 days ago when another player signs in', async () => {
  await signIn();

  await signInOther(31 * DAY);

  expect(await players()).toEqual(['p2']);
});

it.each([
  ['29 days', 29 * DAY],
  ['exactly 30 days', 30 * DAY],
])('keeps a session seen %s ago when another player signs in', async (_age, after) => {
  const { cookie } = await signIn();

  await signInOther(after);

  expect(await players()).toEqual(['p1', 'p2']);
  await expect(readSession(env.DB, request(cookie), START + after)).resolves.toMatchObject({
    playerId: 'p1',
  });
});

it('signs in when deleting the expired sessions fails', async () => {
  await signIn();
  await env.DB.prepare(
    "CREATE TRIGGER no_delete BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'no'); END",
  ).run();
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});

  try {
    const { setCookie } = await signInOther(31 * DAY);

    const cookie = setCookie.split(';')[0] as string;
    await expect(readSession(env.DB, request(cookie), START + 31 * DAY)).resolves.toMatchObject({
      playerId: 'p2',
    });
    expect(log).toHaveBeenCalledWith('could not delete the expired sessions', expect.anything());
  } finally {
    log.mockRestore();
    await env.DB.prepare('DROP TRIGGER no_delete').run();
  }
});
