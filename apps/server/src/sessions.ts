// The sign-in session (DESIGN.md section 10): a random value in an HttpOnly
// cookie, of which D1 keeps only the SHA-256, so a leaked database hands out no
// sessions. It lives for 30 days after the last visit.

import { hostCookie, randomValue, readCookie } from './cookies.js';
import { hashSeed as sha256Hex } from './shuffle.js';

const COOKIE = '__Host-milestones';
const DAY_MS = 24 * 60 * 60 * 1000;
const LIFETIME_DAYS = 30;
/** 32 bytes in base64url. */
const VALUE = /^[A-Za-z0-9_-]{43}$/;

const sessionCookie = (value: string) => hostCookie(COOKIE, value, LIFETIME_DAYS * 24 * 60 * 60);

/** The session value in the `Cookie` header, or null when there is no well-formed one. */
function cookieValue(request: Request): string | null {
  const value = readCookie(request, COOKIE);
  return value !== null && VALUE.test(value) ? value : null;
}

/**
 * Deletes every expired session, also those whose cookie never comes back. A
 * failure is only logged: it must not fail the sign-in that runs it.
 */
async function deleteExpiredSessions(db: D1Database, now: number): Promise<void> {
  try {
    await db
      .prepare('DELETE FROM sessions WHERE seen_at < ?')
      .bind(now - LIFETIME_DAYS * DAY_MS)
      .run();
  } catch (error) {
    console.error('could not delete the expired sessions', error);
  }
}

/** Starts a session for the player. `now` is in epoch milliseconds. */
export async function createSession(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<{ setCookie: string }> {
  const value = randomValue();
  await db
    .prepare(
      'INSERT INTO sessions (token_hash, player_id, created_at, seen_at) VALUES (?, ?, ?, ?)',
    )
    .bind(await sha256Hex(value), playerId, now, now)
    .run();
  await deleteExpiredSessions(db, now);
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

/** What D1 keeps of the session of the request, or null when it has none. */
export async function sessionHash(request: Request): Promise<string | null> {
  const value = cookieValue(request);
  return value === null ? null : sha256Hex(value);
}

/** Ends the session of the request, if any, with the notifications that it
 *  turned on, and clears the cookie. */
export async function endSession(db: D1Database, request: Request): Promise<{ setCookie: string }> {
  const hash = await sessionHash(request);
  if (hash !== null) {
    await db.batch(
      [
        'DELETE FROM push_subscriptions WHERE session = ?',
        'DELETE FROM sessions WHERE token_hash = ?',
      ].map((sql) => db.prepare(sql).bind(hash)),
    );
  }
  return { setCookie: hostCookie(COOKIE, '', 0) };
}
