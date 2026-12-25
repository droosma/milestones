// The friendships and friend requests on D1 (migrations/0006_friends.sql), one
// row for each pair of players. A declined row stays, so that the player who
// asked cannot ask again and is not told about the No.

import type { FriendItem, FriendLimit, FriendStatus, MyFriends } from '@milestones/protocol';

import { blockedPair, hasBlocked } from './blocks.js';

export const MAX_FRIENDS = 100;
/** The most open requests that a player can have sent, and also the most that
 *  can wait for them. */
export const MAX_REQUESTS = 100;

type Row = {
  id: string;
  askerId: string;
  askedId: string;
  state: 'asked' | 'friends' | 'declined';
};

const COLUMNS = 'id, asker_id AS askerId, asked_id AS askedId, state';

/** How many friends the player in parameter `of` has. */
const friendsOf = (of: string) =>
  `(SELECT COUNT(*) FROM friendships
    WHERE (asker_id = ${of} OR asked_id = ${of}) AND state = 'friends')`;

const pairRow = (db: D1Database, a: string, b: string) =>
  db
    .prepare(
      `SELECT ${COLUMNS} FROM friendships
       WHERE min(asker_id, asked_id) = min(?1, ?2) AND max(asker_id, asked_id) = max(?1, ?2)`,
    )
    .bind(a, b)
    .first<Row>();

const rowById = (db: D1Database, id: string) =>
  db.prepare(`SELECT ${COLUMNS} FROM friendships WHERE id = ?`).bind(id).first<Row>();

/** The friend of the player in the friendship with that id, or null when there
 *  is no such friendship of theirs. */
export async function friendById(
  db: D1Database,
  id: string,
  playerId: string,
): Promise<string | null> {
  const row = await rowById(db, id);
  if (row?.state !== 'friends') return null;
  if (row.askerId === playerId) return row.askedId;
  return row.askedId === playerId ? row.askerId : null;
}

/** Why `playerId` and `otherId` cannot get one more friend, or null. */
export async function friendLimit(
  db: D1Database,
  playerId: string,
  otherId: string,
): Promise<FriendLimit | null> {
  const counts = await db
    .prepare(`SELECT ${friendsOf('?1')} AS mine, ${friendsOf('?2')} AS theirs`)
    .bind(playerId, otherId)
    .first<{ mine: number; theirs: number }>();
  if (counts!.mine >= MAX_FRIENDS) return { error: 'too-many-friends', player: 'you' };
  if (counts!.theirs >= MAX_FRIENDS) return { error: 'too-many-friends', player: 'opponent' };
  return null;
}

/** Why `askerId` cannot send `askedId` a new request. */
async function requestLimit(
  db: D1Database,
  askerId: string,
  askedId: string,
): Promise<FriendLimit> {
  const friends = await friendLimit(db, askerId, askedId);
  if (friends) return friends;
  const sent = await db
    .prepare(`SELECT COUNT(*) AS n FROM friendships WHERE asker_id = ? AND state = 'asked'`)
    .bind(askerId)
    .first<{ n: number }>();
  return { error: 'too-many-requests', player: sent!.n >= MAX_REQUESTS ? 'you' : 'opponent' };
}

/** Turns the row, which is in the state `from`, into a friendship. One statement
 *  counts and changes, so requests at the same moment cannot pass the limit
 *  together. Null when the two are friends now. `playerId` is who acts. */
async function befriend(
  db: D1Database,
  { id, askerId, askedId, state: from }: Row,
  playerId: string,
): Promise<FriendLimit | 'gone' | null> {
  const { meta } = await db
    .prepare(
      `UPDATE friendships SET state = 'friends'
       WHERE id = ?1 AND state = ?2
         AND ${friendsOf('?3')} < ?5 AND ${friendsOf('?4')} < ?5`,
    )
    .bind(id, from, askerId, askedId, MAX_FRIENDS)
    .run();
  if (meta.changes > 0) return null;
  const now = await rowById(db, id);
  if (now?.state === 'friends') return null;
  if (now?.state !== from) return 'gone';
  const otherId = playerId === askerId ? askedId : askerId;
  return (await friendLimit(db, playerId, otherId)) ?? 'gone';
}

/** `askerId` asks `askedId`. When the other one asked first, also when that was
 *  declined, both are friends at once: a new request would tell them about the
 *  No. A repeat changes nothing. Both players must have an account. `blocked` when
 *  the asker blocked the other one: nothing is stored. */
export async function askFriend(
  db: D1Database,
  askerId: string,
  askedId: string,
  askedAt: number,
  /** Called with the id of a new request, not for a repeat of one. */
  onAsked?: (friendshipId: string) => void,
): Promise<'asked' | 'friend' | 'blocked' | FriendLimit> {
  // Only what the asker did themselves.
  if (await hasBlocked(db, askerId, askedId)) return 'blocked';
  // Who was blocked is not told: the request reads like one that got a No.
  if (await hasBlocked(db, askedId, askerId)) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO friendships (id, asker_id, asked_id, asked_at, state)
         VALUES (?, ?, ?, ?, 'declined')`,
      )
      .bind(crypto.randomUUID(), askerId, askedId, askedAt)
      .run();
    return 'asked';
  }
  let row = await pairRow(db, askerId, askedId);
  if (!row) {
    const id = crypto.randomUUID();
    const { meta } = await db
      .prepare(
        `INSERT OR IGNORE INTO friendships (id, asker_id, asked_id, asked_at, state)
         SELECT ?1, ?2, ?3, ?4, 'asked'
         WHERE ${friendsOf('?2')} < ?5 AND ${friendsOf('?3')} < ?5
           AND (SELECT COUNT(*) FROM friendships WHERE asker_id = ?2 AND state = 'asked') < ?6
           AND (SELECT COUNT(*) FROM friendships WHERE asked_id = ?3 AND state = 'asked') < ?6`,
      )
      .bind(id, askerId, askedId, askedAt, MAX_FRIENDS, MAX_REQUESTS)
      .run();
    if (meta.changes > 0) {
      onAsked?.(id);
      return 'asked';
    }
    // The other one asked at the same moment, or a limit is reached.
    row = await pairRow(db, askerId, askedId);
    if (!row) return requestLimit(db, askerId, askedId);
  }
  if (row.state === 'friends') return 'friend';
  if (row.askerId === askerId) return 'asked';
  const refused = await befriend(db, row, askerId);
  // Gone: the row changed meanwhile, so it is read again.
  if (refused === 'gone') return askFriend(db, askerId, askedId, askedAt, onAsked);
  return refused ?? 'friend';
}

/** What `playerId` and `otherId` are, as the player may see it: a request that
 *  got a No still reads as asked. */
export async function friendStatus(
  db: D1Database,
  playerId: string,
  otherId: string,
): Promise<FriendStatus> {
  const row = await pairRow(db, playerId, otherId);
  if (row?.state === 'friends') return 'friend';
  return row?.askerId === playerId ? 'asked' : 'none';
}

export async function areFriends(db: D1Database, a: string, b: string): Promise<boolean> {
  return (await pairRow(db, a, b))?.state === 'friends';
}

/** `playerId` accepts the friend link of `ownerId`: both agree now, so a
 *  request or a No from before becomes a friendship too. One statement checks
 *  the link and both limits and writes. `gone` when the link stopped meanwhile. */
export async function befriendByLink(
  db: D1Database,
  ownerId: string,
  playerId: string,
  codeHash: string,
  now: number,
): Promise<{ friendshipId: string } | FriendLimit | 'already-friends' | 'gone'> {
  const [written] = await db.batch([
    db
      .prepare(
        `INSERT INTO friendships (id, asker_id, asked_id, asked_at, state)
         SELECT ?1, ?2, ?3, ?4, 'friends'
         WHERE ${friendsOf('?2')} < ?5 AND ${friendsOf('?3')} < ?5
           AND EXISTS (SELECT 1 FROM friend_links WHERE code_hash = ?6 AND ends_at > ?4)
           AND NOT ${blockedPair('?2', '?3')}
         ON CONFLICT DO UPDATE SET state = 'friends' WHERE state != 'friends'`,
      )
      .bind(crypto.randomUUID(), ownerId, playerId, now, MAX_FRIENDS, codeHash),
    // Counts only when the statement before made the two friends.
    db
      .prepare('UPDATE friend_links SET joins = joins + 1 WHERE code_hash = ? AND changes() > 0')
      .bind(codeHash),
  ]);
  const row = await pairRow(db, ownerId, playerId);
  if (row?.state === 'friends') {
    return written!.meta.changes > 0 ? { friendshipId: row.id } : 'already-friends';
  }
  return (await friendLimit(db, playerId, ownerId)) ?? 'gone';
}

/** The player accepts the request with that id. A friendship of theirs stays as
 *  it is. `not-found` when there is no such request for them. */
export async function acceptFriend(
  db: D1Database,
  id: string,
  playerId: string,
): Promise<FriendLimit | 'not-found' | null> {
  const row = await rowById(db, id);
  if (!row || (row.askerId !== playerId && row.askedId !== playerId)) return 'not-found';
  if (row.state === 'friends') return null;
  if (row.state !== 'asked' || row.askedId !== playerId) return 'not-found';
  const refused = await befriend(db, row, playerId);
  return refused === 'gone' ? 'not-found' : refused;
}

/** Ends the friendship for both, or declines the request that waits for the
 *  player. False when there is neither. */
export async function removeFriend(db: D1Database, id: string, playerId: string): Promise<boolean> {
  const [ended, declined] = await db.batch([
    db
      .prepare(
        `DELETE FROM friendships
         WHERE id = ?1 AND (asker_id = ?2 OR asked_id = ?2) AND state = 'friends'`,
      )
      .bind(id, playerId),
    db
      .prepare(
        `UPDATE friendships SET state = 'declined'
         WHERE id = ?1 AND asked_id = ?2 AND state = 'asked'`,
      )
      .bind(id, playerId),
  ]);
  return ended!.meta.changes + declined!.meta.changes > 0;
}

/** The requests that wait for the player, newest first. */
export async function listFriendRequests(db: D1Database, playerId: string): Promise<FriendItem[]> {
  const { results } = await db
    .prepare(
      `SELECT friendships.id, players.name FROM friendships
       JOIN players ON players.id = friendships.asker_id
       WHERE friendships.asked_id = ? AND friendships.state = 'asked'
       ORDER BY friendships.asked_at DESC, friendships.id`,
    )
    .bind(playerId)
    .all<FriendItem>();
  return results;
}

/** The friends of the player by name, and the requests that wait for them. */
export async function listFriends(db: D1Database, playerId: string): Promise<MyFriends> {
  const [{ results: friends }, requests] = await Promise.all([
    db
      .prepare(
        `SELECT friendships.id, players.name FROM friendships
         JOIN players ON players.id =
           iif(friendships.asker_id = ?1, friendships.asked_id, friendships.asker_id)
         WHERE (friendships.asker_id = ?1 OR friendships.asked_id = ?1)
           AND friendships.state = 'friends'
         ORDER BY players.name COLLATE NOCASE, friendships.id`,
      )
      .bind(playerId)
      .all<FriendItem>(),
    listFriendRequests(db, playerId),
  ]);
  return { friends, requests };
}
