import { SELF } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { sameOrigin } from '../src/auth.js';
import { findOrCreatePlayer, getPlayer } from '../src/players.js';
import { createSession } from '../src/sessions.js';

const ORIGIN = 'https://milestones.test';
const DAY = 24 * 60 * 60 * 1000;

/** A new player with a session: the player and the `Cookie` header. */
async function signIn(seenAt = Date.now()) {
  const subject = crypto.randomUUID();
  const player = await findOrCreatePlayer(env.DB, { provider: 'dev', subject }, 'Mira');
  const { setCookie } = await createSession(env.DB, player.id, seenAt);
  return { player, cookie: setCookie.split(';')[0] as string };
}

const getMe = (cookie?: string) =>
  SELF.fetch(`${ORIGIN}/api/me`, cookie === undefined ? {} : { headers: { cookie } });

/** A change, from the app's own origin unless `origin` says otherwise. */
const change = (
  method: 'PATCH' | 'POST',
  path: string,
  { cookie, origin = ORIGIN, body }: { cookie?: string; origin?: string | null; body?: string },
) =>
  SELF.fetch(`${ORIGIN}${path}`, {
    method,
    headers: {
      ...(cookie === undefined ? {} : { cookie }),
      ...(origin === null ? {} : { origin }),
    },
    ...(body === undefined ? {} : { body }),
  });

const rename = (name: string, cookie?: string, origin?: string | null) =>
  change('PATCH', '/api/me', { cookie, origin, body: JSON.stringify({ name }) });

describe('GET /api/me', () => {
  it('answers 401 without a session', async () => {
    expect((await getMe()).status).toBe(401);
    expect((await getMe(`__Host-milestones=${'A'.repeat(43)}`)).status).toBe(401);
  });

  it('gives the signed-in player and forbids caching', async () => {
    const { player, cookie } = await signIn();

    const response = await getMe(cookie);

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await response.json()).toEqual(player);
  });

  it('renews the cookie of a session last seen two days ago', async () => {
    const { cookie } = await signIn(Date.now() - 2 * DAY);

    const response = await getMe(cookie);

    expect(response.status).toBe(200);
    expect(response.headers.get('Set-Cookie')).toContain(`${cookie}; HttpOnly`);
  });
});

describe('PATCH /api/me', () => {
  it('stores a good name and marks it as chosen', async () => {
    const { player, cookie } = await signIn();

    const response = await rename('  Mimi  ', cookie);

    expect(response.status).toBe(200);
    const renamed = { ...player, name: 'Mimi', nameChosen: true };
    expect(await response.json()).toEqual(renamed);
    expect(await getPlayer(env.DB, player.id)).toEqual(renamed);
  });

  it.each([
    ['an empty name', JSON.stringify({ name: '' })],
    ['a name of 21 characters', JSON.stringify({ name: 'a'.repeat(21) })],
    ['a body without a name', '{}'],
    ['a name and the switch', JSON.stringify({ name: 'Mimi', showOnline: false })],
    ['a switch that is no boolean', JSON.stringify({ showOnline: 'no' })],
    ['a body that is not JSON', 'name=Mimi'],
  ])('answers 400 for %s', async (_case, body) => {
    const { player, cookie } = await signIn();

    const response = await change('PATCH', '/api/me', { cookie, body });

    expect(response.status).toBe(400);
    expect(await getPlayer(env.DB, player.id)).toEqual(player);
  });

  it('answers 401 without a session', async () => {
    expect((await rename('Mimi')).status).toBe(401);
  });

  it.each([
    ['a foreign', 'https://evil.test'],
    ['a missing', null],
  ])('answers 403 for %s Origin', async (_case, origin) => {
    const { player, cookie } = await signIn();

    const response = await rename('Mimi', cookie, origin);

    expect(response.status).toBe(403);
    expect(await getPlayer(env.DB, player.id)).toEqual(player);
  });
});

describe('POST /api/auth/signout', () => {
  it('ends the session and clears the cookie', async () => {
    const { cookie } = await signIn();

    const response = await change('POST', '/api/auth/signout', { cookie });

    expect(response.status).toBe(204);
    expect(response.headers.get('Set-Cookie')).toMatch(/^__Host-milestones=;.*Max-Age=0$/);
    expect((await getMe(cookie)).status).toBe(401);
  });

  it.each([
    ['a foreign', 'https://evil.test'],
    ['a missing', null],
  ])('answers 403 for %s Origin and keeps the session', async (_case, origin) => {
    const { cookie } = await signIn();

    const response = await change('POST', '/api/auth/signout', { cookie, origin });

    expect(response.status).toBe(403);
    expect((await getMe(cookie)).status).toBe(200);
  });
});

describe('sameOrigin', () => {
  it('compares with APP_ORIGIN instead of the request address when it is set', () => {
    const app = 'http://localhost:5173';
    const from = (origin: string) =>
      new Request('http://localhost:8787/api/me', { headers: { origin } });
    const dev = { ...env, APP_ORIGIN: app };

    expect(sameOrigin(from(app), dev)).toBe(true);
    expect(sameOrigin(from('http://localhost:8787'), dev)).toBe(false);
  });
});
