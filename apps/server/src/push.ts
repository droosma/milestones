// Notifications for a player who does not have Milestones open (Web Push,
// DESIGN.md section 7): the devices of each player on D1
// (migrations/0010_push_subscriptions.sql), and the one way to send to them.
// Nothing here logs an address or a key.

import type { ModeId } from '@milestones/engine';
import { PACE_TEXT, type PushMessage, type PushSubscriptionBody } from '@milestones/protocol';

import { RELAXED_TURN_MS, REMATCH_TTL_MS, inviteTtlMs } from './clock.js';
import type { Env } from './env.js';
import { type VapidKeys, encryptMessage, fromBase64url, vapidAuthorization } from './webPush.js';

export const MAX_SUBSCRIPTIONS = 10;
/** How long a push service gets to take a message. */
export const PUSH_TIMEOUT_MS = 10_000;
/** How long the push service keeps a friend request for a device that is off. */
const FRIEND_TTL_S = 28 * 24 * 60 * 60;
/** And the news of a found opponent: as long as a turn lasts. */
const MATCH_TTL_S = RELAXED_TURN_MS / 1000;

/** The keys of this server, or null: then it offers and sends nothing. */
export function vapidKeys(env: Env): VapidKeys | null {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_CONTACT } = env;
  return VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_CONTACT
    ? { publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY, contact: VAPID_CONTACT }
    : null;
}

/** Whether the server may call this address: https of a public host, so that
 *  nobody can make the Worker call something else. No IP address and no name
 *  of a local network. */
export function allowedEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  const host = url.hostname.replace(/\.$/, '');
  return (
    url.protocol === 'https:' &&
    url.port === '' &&
    url.username === '' &&
    url.password === '' &&
    host.includes('.') &&
    // An IPv6 address is in brackets; the parser writes every IPv4 form as this.
    !host.startsWith('[') &&
    !/^\d+\.\d+\.\d+\.\d+$/.test(host) &&
    !/(^|\.)(localhost|local|internal|lan|home\.arpa)$/.test(host)
  );
}

/** Whether the two keys of a browser have the form of the standard. */
export function validKeys({ p256dh, auth }: PushSubscriptionBody['keys']): boolean {
  try {
    const point = fromBase64url(p256dh);
    return point.length === 65 && point[0] === 4 && fromBase64url(auth).length === 16;
  } catch {
    return false;
  }
}

/** Stores the device for the player, taking it from whoever had it before, and
 *  drops the oldest ones above the limit. */
export async function addSubscription(
  db: D1Database,
  playerId: string,
  { endpoint, keys, turns = true }: PushSubscriptionBody,
  session: string | null,
  now: number,
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `INSERT OR REPLACE INTO push_subscriptions
         (endpoint, player_id, p256dh, auth, session, created_at, turns)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(endpoint, playerId, keys.p256dh, keys.auth, session, now, turns ? 1 : 0),
    db
      .prepare(
        `DELETE FROM push_subscriptions WHERE player_id = ?1 AND endpoint NOT IN
         (SELECT endpoint FROM push_subscriptions WHERE player_id = ?1
          ORDER BY created_at DESC, endpoint = ?2 DESC LIMIT ?3)`,
      )
      .bind(playerId, endpoint, MAX_SUBSCRIPTIONS),
  ]);
}

export async function removeSubscription(
  db: D1Database,
  playerId: string,
  endpoint: string,
): Promise<void> {
  await db
    .prepare('DELETE FROM push_subscriptions WHERE player_id = ? AND endpoint = ?')
    .bind(playerId, endpoint)
    .run();
}

/** What a player is told of: a request of another player, or their turn in a
 *  relaxed game. */
export type Request =
  | {
      kind: 'turn';
      from: string;
      mode: ModeId;
      race?: boolean | undefined;
      gameId: string;
      endsAt: number;
      reminder?: boolean;
    }
  | {
      kind: 'invite';
      from: string;
      mode: ModeId;
      race?: boolean | undefined;
      gameId: string;
      pace?: 'relaxed';
    }
  | {
      kind: 'rematch';
      from: string;
      mode: ModeId;
      race?: boolean | undefined;
      gameId: string;
      pace?: 'relaxed';
    }
  | { kind: 'match'; from: string; mode: ModeId; race?: boolean | undefined; gameId: string }
  // An Anytime game of a group was dealt.
  | { kind: 'start'; from: string; mode: ModeId; race?: boolean | undefined; gameId: string }
  | { kind: 'friend'; from: string; friendshipId: string }
  | { kind: 'friend-accepted'; from: string; friendshipId: string };

/** The names of the modes on screen: the ids with a capital letter, and
 *  "Pile-up". */
const modeName = (mode: ModeId) =>
  mode === 'pileup' ? 'Pile-up' : mode[0]!.toUpperCase() + mode.slice(1);

/** How a notification names a game, e.g. "Express · Race · Anytime". */
const gameName = (mode: ModeId, race: boolean | undefined, anytime: boolean) =>
  [modeName(mode), race && 'Race', anytime && PACE_TEXT.relaxed].filter(Boolean).join(' · ');

/** The message of a notification and how long it is worth delivering. */
function messageOf(request: Request, now: number): { message: PushMessage; ttl: number } {
  if (request.kind === 'friend') {
    const body = `${request.from} wants to be friends`;
    return { message: { body, tag: `friend:${request.friendshipId}` }, ttl: FRIEND_TTL_S };
  }
  if (request.kind === 'friend-accepted') {
    const body = `${request.from} is now your friend`;
    return { message: { body, tag: `friends:${request.friendshipId}` }, ttl: FRIEND_TTL_S };
  }
  if (request.kind === 'turn') {
    const { from, mode, race, gameId, endsAt, reminder } = request;
    // Only an Anytime game tells of a turn.
    const turn = `Your turn against ${from} · ${gameName(mode, race, true)}`;
    const body = `${turn}${reminder ? ': less than 12 hours left' : ''}`;
    const ttl = Math.max(0, Math.floor((endsAt - now) / 1000));
    return { message: { body, tag: `turn:${gameId}`, endsAt }, ttl };
  }
  const { kind, from, gameId } = request;
  if (kind === 'match') {
    // A search only ever finds an Anytime game.
    const body = `Opponent found: a game of ${gameName(request.mode, request.race, true)} against ${from}`;
    return { message: { body, tag: `match:${gameId}` }, ttl: MATCH_TTL_S };
  }
  if (kind === 'start') {
    const body = `Your game has started: ${gameName(request.mode, request.race, true)} with ${from}`;
    return { message: { body, tag: `start:${gameId}` }, ttl: MATCH_TTL_S };
  }
  const game = gameName(request.mode, request.race, request.pace === 'relaxed');
  const length = request.kind === 'invite' ? inviteTtlMs(request.pace) : REMATCH_TTL_MS;
  const body =
    kind === 'invite'
      ? `${from} invites you to a game of ${game}`
      : `${from} wants a rematch in ${game}`;
  return { message: { body, tag: `${kind}:${gameId}`, endsAt: now + length }, ttl: length / 1000 };
}

type Row = { endpoint: string; p256dh: string; auth: string };

async function send(
  db: D1Database,
  keys: VapidKeys,
  { endpoint, p256dh, auth }: Row,
  plaintext: Uint8Array,
  ttl: number,
): Promise<void> {
  if (!allowedEndpoint(endpoint)) return;
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: await vapidAuthorization(endpoint, keys, Date.now()),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(ttl),
        Urgency: 'high',
      },
      body: await encryptMessage(plaintext, { p256dh, auth }),
      // A redirect could lead anywhere.
      redirect: 'manual',
      signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
    });
    await response.body?.cancel();
    // The push service says that the device is gone.
    if (response.status === 404 || response.status === 410) {
      await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).run();
    } else if (!response.ok) {
      console.warn(`a push service answered ${response.status}`);
    }
  } catch (error) {
    // Only the name: the message of a failed fetch can hold the address.
    console.warn(`could not send a notification: ${(error as Error).name}`);
  }
}

/** Sends the notification to every device of the player, that of a turn only to
 *  those that want it. Never rejects. Run it
 *  after the reply, with `waitUntil`: a push service can be slow. */
export async function notify(env: Env, playerId: string, request: Request): Promise<void> {
  const keys = vapidKeys(env);
  if (keys === null) return;
  try {
    const { results } = await env.DB.prepare(
      `SELECT endpoint, p256dh, auth FROM push_subscriptions
       WHERE player_id = ? AND (turns = 1 OR ? = 0)`,
    )
      .bind(playerId, request.kind === 'turn' ? 1 : 0)
      .all<Row>();
    const { message, ttl } = messageOf(request, Date.now());
    const plaintext = new TextEncoder().encode(JSON.stringify(message));
    await Promise.all(results.map((row) => send(env.DB, keys, row, plaintext, ttl)));
  } catch (error) {
    console.error('could not send the notifications', error);
  }
}
