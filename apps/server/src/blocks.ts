// The blocked players on D1 (migrations/0017_search.sql). A blocked player is
// not told: what they can see reads like a No.

import type { BlockItem } from '@milestones/protocol';

export const MAX_BLOCKS = 200;

/** SQL that holds when one of the two players blocked the other. */
export const blockedPair = (a: string, b: string) =>
  `EXISTS (SELECT 1 FROM blocks WHERE (blocker_id = ${a} AND blocked_id = ${b})
     OR (blocker_id = ${b} AND blocked_id = ${a}))`;

export async function isBlockedPair(db: D1Database, a: string, b: string) {
  const row = await db
    .prepare(`SELECT 1 WHERE ${blockedPair('?1', '?2')}`)
    .bind(a, b)
    .first();
  return row !== null;
}

export async function hasBlocked(db: D1Database, blocker: string, blocked: string) {
  const row = await db
    .prepare('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?')
    .bind(blocker, blocked)
    .first();
  return row !== null;
}

/** Blocks `blocked` and ends what is between the two apart from games: the
 *  friendship, friend requests and rematch requests of the blocked player. A
 *  request of the blocked player stays as declined. False at the limit. */
export async function addBlock(
  db: D1Database,
  blocker: string,
  blocked: string,
  now: number,
): Promise<boolean> {
  const isBlocked = 'EXISTS (SELECT 1 FROM blocks WHERE blocker_id = ?1 AND blocked_id = ?2)';
  await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO blocks (id, blocker_id, blocked_id, created_at)
           SELECT ?5, ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM blocks WHERE blocker_id = ?1) < ?4`,
      )
      .bind(blocker, blocked, now, MAX_BLOCKS, crypto.randomUUID()),
    ...[
      `DELETE FROM friendships WHERE ${isBlocked}
           AND ((asker_id = ?1 AND asked_id = ?2)
             OR (asker_id = ?2 AND asked_id = ?1 AND state = 'friends'))`,
      `UPDATE friendships SET state = 'declined'
         WHERE ${isBlocked} AND asker_id = ?2 AND asked_id = ?1`,
      `DELETE FROM rematch_invites WHERE ${isBlocked} AND asker_id = ?2 AND asked_id = ?1`,
    ].map((sql) => db.prepare(sql).bind(blocker, blocked)),
  ]);
  return hasBlocked(db, blocker, blocked);
}

export async function removeBlock(db: D1Database, blocker: string, blocked: string) {
  await db
    .prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?')
    .bind(blocker, blocked)
    .run();
}

/** Takes back the block with that id. False when the player has no such block. */
export async function removeBlockById(db: D1Database, blocker: string, id: string) {
  const { meta } = await db
    .prepare('DELETE FROM blocks WHERE id = ? AND blocker_id = ?')
    .bind(id, blocker)
    .run();
  return meta.changes > 0;
}

/** The blocks of the player, newest first. */
export async function listBlocks(db: D1Database, blocker: string): Promise<BlockItem[]> {
  const { results } = await db
    .prepare(
      `SELECT blocks.id, players.name, blocks.created_at AS blockedAt FROM blocks
       JOIN players ON players.id = blocks.blocked_id
       WHERE blocks.blocker_id = ?
       ORDER BY blocks.created_at DESC, blocks.id`,
    )
    .bind(blocker)
    .all<BlockItem>();
  return results;
}
