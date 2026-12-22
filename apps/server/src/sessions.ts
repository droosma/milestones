// The sign-in session (DESIGN.md section 10): a random value in an HttpOnly
// cookie, of which D1 keeps only the SHA-256, so a leaked database hands out no
// sessions. It lives for 30 days after the last visit.

import { hashSeed as sha256Hex } from './shuffle.js';

const COOKIE = '__Host-milestones';
const DAY_MS = 24 * 60 * 60 * 1000;
const LIFETIME_DAYS = 30;
/** 32 bytes in base64url. */
const VALUE = /^[A-Za-z0-9_-]{43}$/;

const setCookieHeader = (value: string, maxAge: number) =>
  `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;

const sessionCookie = (value: string) => setCookieHeader(value, LIFETIME_DAYS * 24 * 60 * 60);

export const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

/** The session value in the `Cookie` header, or null when there is no well-formed one. */
function cookieValue(request: Request): string | null {
  for (const pair of (request.headers.get('Cookie') ?? '').split(';')) {
    const [name, value] = pair.trim().split('=', 2);
    if (name === COOKIE) {
      return value !== undefined && VALUE.test(value) ? value : null;
    }
  }
  return null;
}

/** Starts a session for the player. `now` is in epoch milliseconds. */
export async function createSession(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<{ setCookie: string }> {
  const value = base64url(crypto.getRandomValues(new Uint8Array(32)));
  await db
    .prepare(
      'INSERT INTO sessions (token_hash, player_id, created_at, seen_at) VALUES (?, ?, ?, ?)',
    )
    .bind(await sha256Hex(value), playerId, now, now)
    .run();
  return { setCookie: sessionCookie(value) };
}

/**
 * The session of the request, or null when it has none. A `setCookie` that is
 * not null renews the cookie and belongs on the response. That happens, with
 * the one write, when the last visit is more than a day old.
 */
export async function readSession(
  db: D1Database,
  request: Request,
  now: number,
): Promise<{ playerId: string; setCookie: string | null } | null> {
  const value = cookieValue(request);
  if (value === null) {
    return null;
  }
  const hash = await sha256Hex(value);
  const session = await db
    .prepare('SELECT player_id, seen_at FROM sessions WHERE token_hash = ?')
    .bind(hash)
    .first<{ player_id: string; seen_at: number }>();
  if (session === null) {
    return null;
  }
  const age = now - session.seen_at;
  if (age > LIFETIME_DAYS * DAY_MS) {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash).run();
    return null;
  }
  if (age <= DAY_MS) {
    return { playerId: session.player_id, setCookie: null };
  }
  await db.prepare('UPDATE sessions SET seen_at = ? WHERE token_hash = ?').bind(now, hash).run();
  return { playerId: session.player_id, setCookie: sessionCookie(value) };
}

/** Ends the session of the request, if any, and clears the cookie. */
export async function endSession(db: D1Database, request: Request): Promise<{ setCookie: string }> {
  const value = cookieValue(request);
  if (value !== null) {
    await db
      .prepare('DELETE FROM sessions WHERE token_hash = ?')
      .bind(await sha256Hex(value))
      .run();
  }
  return { setCookie: setCookieHeader('', 0) };
}
