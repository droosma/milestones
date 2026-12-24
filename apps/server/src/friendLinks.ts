// The friend links on D1 (migrations/0015_friend_link_rows.sql): a random code of
// its own, never a player id, stored as a hash. A player has up to `MAX_LINKS`.

import type { FriendLink, FriendLinkItem } from '@milestones/protocol';

import { randomValue } from './cookies.js';
import { hashSeed as sha256Hex } from './shuffle.js';

export const FRIEND_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** The most links of a player that work at the same time. */
export const MAX_LINKS = 5;
/** The most wrong codes that a player can try in `MISS_WINDOW_MS`. */
export const MAX_MISSES = 10;
export const MISS_WINDOW_MS = 60 * 60 * 1000;

/** Removes the counts of wrong codes whose hour is over. */
const forgetMisses = (db: D1Database, now: number): D1PreparedStatement =>
  db.prepare('DELETE FROM friend_link_misses WHERE since <= ?').bind(now - MISS_WINDOW_MS);

/** The working links of the player, the newest first. */
export async function listFriendLinks(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<FriendLinkItem[]> {
  const { results } = await db
    .prepare(
      `SELECT id, name, made_at AS madeAt, ends_at AS endsAt, joins FROM friend_links
       WHERE player_id = ? AND ends_at > ? ORDER BY made_at DESC, rowid DESC`,
    )
    .bind(playerId, now)
    .all<FriendLinkItem>();
  return results;
}

/** A new link, or `too-many` while `MAX_LINKS` work: none ends by itself for
 *  it. One statement counts and writes. Removes every link that is over. */
export async function makeFriendLink(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<FriendLink | 'too-many'> {
  const code = randomValue();
  const id = crypto.randomUUID();
  const endsAt = now + FRIEND_LINK_TTL_MS;
  const [, made] = await db.batch([
    db.prepare('DELETE FROM friend_links WHERE ends_at <= ?').bind(now),
    db
      .prepare(
        `INSERT INTO friend_links (id, player_id, code_hash, made_at, ends_at)
         SELECT ?1, ?2, ?3, ?4, ?5
         WHERE (SELECT count(*) FROM friend_links WHERE player_id = ?2) < ?6`,
      )
      .bind(id, playerId, await sha256Hex(code), now, endsAt, MAX_LINKS),
    forgetMisses(db, now),
  ]);
  return made!.meta.changes > 0 ? { id, code, endsAt } : 'too-many';
}

/** Names the working link of the player; null takes the name away. False when
 *  the player has no such link. */
export async function renameFriendLink(
  db: D1Database,
  playerId: string,
  id: string,
  name: string | null,
  now: number,
): Promise<boolean> {
  const { meta } = await db
    .prepare('UPDATE friend_links SET name = ? WHERE id = ? AND player_id = ? AND ends_at > ?')
    .bind(name, id, playerId, now)
    .run();
  return meta.changes > 0;
}

/** Starts the time of a working link again. False when the player has no such
 *  link, so that one that is over stays over. */
export async function extendFriendLink(
  db: D1Database,
  playerId: string,
  id: string,
  now: number,
): Promise<boolean> {
  const { meta } = await db
    .prepare('UPDATE friend_links SET ends_at = ? WHERE id = ? AND player_id = ? AND ends_at > ?')
    .bind(now + FRIEND_LINK_TTL_MS, id, playerId, now)
    .run();
  return meta.changes > 0;
}

/** Stops one link of the player. False when the player has no such link. */
export async function stopFriendLink(
  db: D1Database,
  playerId: string,
  id: string,
): Promise<boolean> {
  const { meta } = await db
    .prepare('DELETE FROM friend_links WHERE id = ? AND player_id = ?')
    .bind(id, playerId)
    .run();
  return meta.changes > 0;
}

/** Stops every link of the player. */
export async function stopFriendLinks(db: D1Database, playerId: string): Promise<void> {
  await db.prepare('DELETE FROM friend_links WHERE player_id = ?').bind(playerId).run();
}

/** The id of the working link of the player with that code, or null. */
export async function ownFriendLinkId(
  db: D1Database,
  playerId: string,
  code: string,
  now: number,
): Promise<string | null> {
  const row = await db
    .prepare('SELECT id FROM friend_links WHERE player_id = ? AND code_hash = ? AND ends_at > ?')
    .bind(playerId, await sha256Hex(code), now)
    .first<{ id: string }>();
  return row?.id ?? null;
}

export type FoundLink = { ownerId: string; name: string; codeHash: string };

/** The working link with that code, as `playerId` asks for it. `not-found` for
 *  a wrong, stopped or ended code, `limited` after too many of those. Each try
 *  is counted before the look-up and given back on a hit, so that tries at the
 *  same moment cannot pass the limit together. */
export async function findFriendLink(
  db: D1Database,
  playerId: string,
  code: string,
  now: number,
): Promise<FoundLink | 'not-found' | 'limited'> {
  const [, counted] = await db.batch<{ misses: number }>([
    forgetMisses(db, now),
    db
      .prepare(
        `INSERT INTO friend_link_misses (player_id, misses, since) VALUES (?1, 1, ?2)
         ON CONFLICT (player_id) DO UPDATE SET misses = min(misses + 1, ?3)
         RETURNING misses`,
      )
      .bind(playerId, now, MAX_MISSES + 1),
  ]);
  if (counted!.results[0]!.misses > MAX_MISSES) return 'limited';
  const codeHash = await sha256Hex(code);
  const link = await db
    .prepare(
      `SELECT players.id AS ownerId, players.name FROM friend_links
       JOIN players ON players.id = friend_links.player_id
       WHERE code_hash = ? AND ends_at > ?`,
    )
    .bind(codeHash, now)
    .first<{ ownerId: string; name: string }>();
  if (!link) return 'not-found';
  // A player who tried no wrong code leaves no row.
  await db.batch([
    db
      .prepare('UPDATE friend_link_misses SET misses = misses - 1 WHERE player_id = ?')
      .bind(playerId),
    db.prepare('DELETE FROM friend_link_misses WHERE player_id = ? AND misses <= 0').bind(playerId),
  ]);
  return { ...link, codeHash };
}
