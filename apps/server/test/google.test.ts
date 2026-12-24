import { createExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Env } from '../src/env.js';
import { finishGoogle, startGoogle } from '../src/google.js';
import worker from '../src/index.js';
import { readSession } from '../src/sessions.js';

const ORIGIN = 'https://milestones.test';
const CALLBACK = `${ORIGIN}/api/auth/google/callback`;
const SUBJECT = 'subject-1234567890';
const CODE = 'code-abcdef';
const CLEARED = '__Host-oauth=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0';

const configured: Env = { ...env, GOOGLE_CLIENT_ID: 'client-1', GOOGLE_CLIENT_SECRET: 'secret-1' };
const unconfigured: Env = { ...env, GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined };

const warn = vi.spyOn(console, 'warn');

beforeEach(async () => {
  warn.mockReset().mockImplementation(() => {});
  await env.DB.batch(
    ['sessions', 'identities', 'players'].map((table) => env.DB.prepare(`DELETE FROM ${table}`)),
  );
});
afterEach(() => warn.mockReset());

/** Starts a sign-in: where it sends the browser and what the browser keeps. */
async function start(returnTo?: string) {
  const url = new URL('/api/auth/google/start', ORIGIN);
  if (returnTo !== undefined) {
    url.searchParams.set('returnTo', returnTo);
  }
  const response = await startGoogle(new Request(url), configured);
  const setCookie = response.headers.get('Set-Cookie') as string;
  const cookie = setCookie.split(';')[0] as string;
  const location = new URL(response.headers.get('Location') as string);
  const attempt = JSON.parse(decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1))) as {
    state: string;
    nonce: string;
    verifier: string;
    returnTo: string;
  };
  return { response, setCookie, cookie, location, attempt };
}

const base64url = (text: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

const idToken = (claims: object) => `header.${base64url(JSON.stringify(claims))}.signature`;

const claimsFor = (nonce: string) => ({
  iss: 'https://accounts.google.com',
  aud: 'client-1',
  exp: Math.floor(Date.now() / 1000) + 3600,
  nonce,
  sub: SUBJECT,
  given_name: 'Zoë',
});

/** A stand-in for the token endpoint of Google. */
const answering = (response: () => Response) => vi.fn<typeof fetch>(async () => response());
const granting = (claims: object) => answering(() => Response.json({ id_token: idToken(claims) }));

function callback(query: Record<string, string>, cookie?: string) {
  const url = new URL(CALLBACK);
  url.search = new URLSearchParams(query).toString();
  return new Request(url, cookie === undefined ? {} : { headers: { cookie } });
}

/** A whole sign-in that Google agrees to. */
async function signIn(returnTo?: string) {
  const { cookie, attempt } = await start(returnTo);
  const fetchToken = granting(claimsFor(attempt.nonce));
  const response = await finishGoogle(
    callback({ code: CODE, state: attempt.state }, cookie),
    configured,
    fetchToken,
  );
  return { response, attempt, fetchToken };
}

async function count(table: 'players' | 'sessions') {
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>();
  return row?.n;
}

async function playerOfSession(response: Response) {
  const [sessionCookie] = response.headers.getSetCookie();
  const cookie = (sessionCookie as string).split(';')[0] as string;
  const session = await readSession(
    env.DB,
    new Request(ORIGIN, { headers: { cookie } }),
    Date.now(),
  );
  return session?.playerId;
}

describe('start', () => {
  it('redirects to Google with PKCE and without the email scope', async () => {
    const { response, setCookie, location, attempt } = await start('#/game/abc');

    expect(response.status).toBe(302);
    expect(location.origin + location.pathname).toBe(
      'https://accounts.google.com/o/oauth2/v2/auth',
    );
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(attempt.verifier),
    );
    expect(Object.fromEntries(location.searchParams)).toEqual({
      client_id: 'client-1',
      redirect_uri: CALLBACK,
      response_type: 'code',
      scope: 'openid profile',
      prompt: 'select_account',
      state: attempt.state,
      nonce: attempt.nonce,
      code_challenge: btoa(String.fromCharCode(...new Uint8Array(digest)))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replaceAll('=', ''),
      code_challenge_method: 'S256',
    });
    expect(attempt.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new Set([attempt.state, attempt.nonce, attempt.verifier]).size).toBe(3);
    expect(attempt.returnTo).toBe('#/game/abc');
    expect(setCookie).toMatch(/^__Host-oauth=/);
    expect(setCookie).toContain('; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600');
  });

  it.each(['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'] as const)(
    'answers 503 without %s',
    async (name) => {
      const response = await startGoogle(new Request(`${ORIGIN}/api/auth/google/start`), {
        ...configured,
        [name]: undefined,
      });

      expect(response.status).toBe(503);
      expect(response.headers.get('Set-Cookie')).toBeNull();
    },
  );
});

describe('callback', () => {
  it('creates the player and the session and returns to the route', async () => {
    const { response, attempt, fetchToken } = await signIn('#/game/abc');

    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe(`${ORIGIN}/#/game/abc`);
    expect(response.headers.getSetCookie()).toEqual([
      expect.stringMatching(/^__Host-milestones=[A-Za-z0-9_-]{43};/),
      CLEARED,
    ]);
    const player = await env.DB.prepare(
      `SELECT id, name, name_chosen, provider, subject FROM players
       JOIN identities ON player_id = id`,
    ).first();
    expect(player).toMatchObject({
      name: 'Zoë',
      name_chosen: 0,
      provider: 'google',
      subject: SUBJECT,
    });
    await expect(playerOfSession(response)).resolves.toBe(player?.id);

    const [url, init] = fetchToken.mock.calls[0] ?? [];
    expect(url).toBe('https://oauth2.googleapis.com/token');
    expect(init?.method).toBe('POST');
    expect(Object.fromEntries(init?.body as URLSearchParams)).toEqual({
      grant_type: 'authorization_code',
      code: CODE,
      code_verifier: attempt.verifier,
      client_id: 'client-1',
      client_secret: 'secret-1',
      redirect_uri: CALLBACK,
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('finds the same player at the second sign-in', async () => {
    const first = await signIn();
    const second = await signIn();

    await expect(playerOfSession(second.response)).resolves.toBe(
      await playerOfSession(first.response),
    );
    expect(await count('players')).toBe(1);
    expect(await count('sessions')).toBe(2);
  });

  it.each([
    ['https://evil.example', '/#/'],
    ['//evil.example', '/#/'],
    ['/api/x', '/#/'],
    ['', '/#/'],
    [undefined, '/#/'],
    ['#/a b\r\nSet-Cookie: x=é', '/#/a%20bSet-Cookie:%20x=%C3%A9'],
  ])('returns from %j to %s', async (returnTo, location) => {
    const { response } = await signIn(returnTo);

    expect(response.headers.get('Location')).toBe(`${ORIGIN}${location}`);
  });

  it.each(['https://evil.example', '//evil.example', '/api/x'])(
    'drops the returnTo %j of a cookie after a cancel',
    async (returnTo) => {
      const { attempt } = await start();
      const value = encodeURIComponent(JSON.stringify({ ...attempt, returnTo }));

      const response = await finishGoogle(
        callback({ error: 'access_denied', state: attempt.state }, `__Host-oauth=${value}`),
        configured,
      );

      expect(response.headers.get('Location')).toBe(`${ORIGIN}/#/signin?error=1`);
    },
  );

  type Attempt = Awaited<ReturnType<typeof start>>;
  type Refused = {
    query?: (state: string) => Record<string, string>;
    cookie?: (attempt: Attempt) => string | undefined;
    token?: (nonce: string) => ReturnType<typeof answering>;
  };
  const claimsWith = (change: object) => (nonce: string) =>
    granting({ ...claimsFor(nonce), ...change });

  it.each<[string, Refused, string]>([
    ['a wrong state', { query: () => ({ code: CODE, state: 'other' }) }, 'wrong state'],
    ['a missing state', { query: () => ({ code: CODE }) }, 'wrong state'],
    ['no cookie', { cookie: () => undefined }, 'no sign-in cookie'],
    ['a broken cookie', { cookie: () => '__Host-oauth=%7B' }, 'unexpected SyntaxError'],
    [
      'a cancel at Google',
      { query: (state) => ({ error: 'access_denied', state }) },
      'Google returned no code',
    ],
    ['a wrong nonce', { token: claimsWith({ nonce: 'other' }) }, 'wrong nonce'],
    ['a wrong aud', { token: claimsWith({ aud: 'other' }) }, 'wrong aud'],
    [
      'a wrong iss',
      { token: claimsWith({ iss: 'https://evil.example' }) },
      'bad ID token claims: iss',
    ],
    ['an expired token', { token: claimsWith({ exp: 1 }) }, 'expired ID token'],
    ['an empty subject', { token: claimsWith({ sub: '' }) }, 'bad ID token claims: sub'],
    [
      'an error of the token endpoint',
      { token: () => answering(() => new Response('invalid_grant', { status: 400 })) },
      'the token endpoint answered 400',
    ],
    [
      'an ID token that is no JSON',
      { token: () => answering(() => Response.json({ id_token: `a.${base64url(SUBJECT)}.c` })) },
      'unexpected SyntaxError',
    ],
  ])('refuses %s', async (_case, refused, reason) => {
    const attempt = await start('#/game/abc');
    const { state, nonce } = attempt.attempt;
    const request = callback(
      refused.query?.(state) ?? { code: CODE, state },
      refused.cookie ? refused.cookie(attempt) : attempt.cookie,
    );
    const fetchToken = (refused.token ?? claimsWith({}))(nonce);

    const response = await finishGoogle(request, configured, fetchToken);

    expect(response.status).toBe(302);
    // Without a readable cookie there is nowhere to return to.
    const unreadable = reason === 'no sign-in cookie' || _case === 'a broken cookie';
    expect(response.headers.get('Location')).toBe(
      `${ORIGIN}/#/signin?error=1${unreadable ? '' : '&returnTo=%23%2Fgame%2Fabc'}`,
    );
    expect(response.headers.getSetCookie()).toEqual([CLEARED]);
    expect(await count('sessions')).toBe(0);
    expect(await count('players')).toBe(0);
    // The whole line, so it holds no code, token or subject.
    expect(warn.mock.calls).toEqual([[`Google sign-in failed: ${reason}`]]);
  });
});

describe('with APP_ORIGIN', () => {
  // As in development: Vite serves the app and proxies the API to the Worker.
  const app = 'http://localhost:5173';
  const dev: Env = { ...configured, APP_ORIGIN: app };

  it('sends Google and the player to the app, not to the API', async () => {
    const started = await startGoogle(new Request(`${ORIGIN}/api/auth/google/start`), dev);
    const authorize = new URL(started.headers.get('Location') as string);
    expect(authorize.searchParams.get('redirect_uri')).toBe(`${app}/api/auth/google/callback`);

    const cookie = (started.headers.get('Set-Cookie') as string).split(';')[0] as string;
    const state = authorize.searchParams.get('state') as string;
    const fetchToken = granting(claimsFor(authorize.searchParams.get('nonce') as string));
    const response = await finishGoogle(callback({ code: CODE, state }, cookie), dev, fetchToken);

    const body = fetchToken.mock.calls[0]?.[1]?.body as URLSearchParams;
    expect(body.get('redirect_uri')).toBe(`${app}/api/auth/google/callback`);
    expect(response.headers.get('Location')).toBe(`${app}/#/`);
  });

  it('sends a failed sign-in to the app', async () => {
    const response = await finishGoogle(callback({}), dev);

    expect(response.headers.get('Location')).toBe(`${app}/#/signin?error=1`);
  });
});

describe('routes', () => {
  const get = (path: string) =>
    worker.fetch(new Request(`${ORIGIN}${path}`), unconfigured, createExecutionContext());

  it('serves the start route', async () => {
    expect((await get('/api/auth/google/start')).status).toBe(503);
  });

  it('serves the callback route', async () => {
    const response = await get('/api/auth/google/callback');

    expect(response.headers.get('Location')).toBe(`${ORIGIN}/#/signin?error=1`);
  });
});
