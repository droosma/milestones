// The friend links on D1 (migrations/0013_friend_links.sql): a random code of
// its own, never a player id, stored as a hash. One link per player.

import { randomValue } from './cookies.js';
import { hashSeed as sha256Hex } from './shuffle.js';

export const FRIEND_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** The most wrong codes that a player can try in `MISS_WINDOW_MS`. */
export const MAX_MISSES = 10;
export const MISS_WINDOW_MS = 60 * 60 * 1000;

export type FriendLink = { code: string; endsAt: number };

/** When the link of the player ends, or null without a working one. */
export async function friendLinkEndsAt(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<number | null> {
  const row = await db
    .prepare('SELECT ends_at AS endsAt FROM friend_links WHERE player_id = ? AND ends_at > ?')
    .bind(playerId, now)
    .first<{ endsAt: number }>();
  return row?.endsAt ?? null;
}

/** The link to share: the one of `code` while it is the working link of the
 *  player, else a new one that ends the old one. Only the browser that made a
 *  link knows its code. Removes every link that is over. */
export async function makeFriendLink(
  db: D1Database,
  playerId: string,
  code: string | undefined,
  now: number,
): Promise<FriendLink> {
  if (code !== undefined) {
    const row = await db
      .prepare(
        `SELECT ends_at AS endsAt FROM friend_links
         WHERE player_id = ? AND code_hash = ? AND ends_at > ?`,
      )
      .bind(playerId, await sha256Hex(code), now)
      .first<{ endsAt: number }>();
    if (row) return { code, endsAt: row.endsAt };
  }
  const made = { code: randomValue(), endsAt: now + FRIEND_LINK_TTL_MS };
  await db.batch([
    db.prepare('DELETE FROM friend_links WHERE ends_at <= ?').bind(now),
    db
      .prepare(
        'INSERT OR REPLACE INTO friend_links (player_id, code_hash, ends_at) VALUES (?, ?, ?)',
      )
      .bind(playerId, await sha256Hex(made.code), made.endsAt),
  ]);
  return made;
}

export async function stopFriendLink(db: D1Database, playerId: string): Promise<void> {
  await db.prepare('DELETE FROM friend_links WHERE player_id = ?').bind(playerId).run();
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
  const counted = await db
    .prepare(
      `INSERT INTO friend_link_misses (player_id, misses, since) VALUES (?1, 1, ?2)
       ON CONFLICT (player_id) DO UPDATE SET
         misses = CASE WHEN since <= ?3 THEN 1 ELSE min(misses + 1, ?4) END,
         since = CASE WHEN since <= ?3 THEN ?2 ELSE since END
       RETURNING misses`,
    )
    .bind(playerId, now, now - MISS_WINDOW_MS, MAX_MISSES + 1)
    .first<{ misses: number }>();
  if (counted!.misses > MAX_MISSES) return 'limited';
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
  await db
    .prepare('UPDATE friend_link_misses SET misses = misses - 1 WHERE player_id = ?')
    .bind(playerId)
    .run();
  return { ...link, codeHash };
}
