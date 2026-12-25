// The searches for an opponent of an Anytime game on D1
// (migrations/0017_search.sql). D1 is the one place that decides: a match is one
// transaction, which takes both searches and adds the open games of both.

import type { ProfileId } from '@milestones/engine';
import type { SearchItem } from '@milestones/protocol';

import { blockedPair } from './blocks.js';
import { SEARCH_TTL_MS } from './clock.js';
import { MAX_OPEN_GAMES, openGameCount } from './openGames.js';

/** How long a player with strikes, or one for such a player, waits until
 *  everybody can be matched with them. */
export const STRUCK_WAIT_MS = 24 * 60 * 60 * 1000;

const STRIKES = 3;
const STRIKE_GAMES = 20;

export type SearchKey = { playerId: string; mode: ProfileId; race: boolean };

export type Waiting = { playerId: string; askedAt: number; struck: number };

/** Whether the player has 3 strikes or more in their last 20 games against
 *  people. */
export async function isStruck(db: D1Database, playerId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS strikes FROM (
         -- In a group, the strike is that of the seat, not of the result.
         SELECT CASE
           WHEN games.players > 2 THEN json_extract(mine.summary, '$.timeouts') > 0
           ELSE mine.won = 0 AND games.end_reason IN ('timeout-forfeit', 'abandon')
         END AS struck
         FROM game_players mine JOIN games ON games.id = mine.game_id AND games.bot = 0
         WHERE mine.player_id = ?
         ORDER BY mine.ended_at DESC, mine.game_id LIMIT ?
       ) WHERE struck`,
    )
    .bind(playerId, STRIKE_GAMES)
    .first<{ strikes: number }>();
  return row!.strikes >= STRIKES;
}

/** The statements that match the waiting search of `key`, if there is one, with
 *  the best other one. The last returns both searches when it did. */
function matching(
  db: D1Database,
  { playerId, mode, race }: SearchKey,
  gameId: string,
  now: number,
): D1PreparedStatement[] {
  return [
    // Takes the other search: first come, first served, but the last stranger
    // and, among players with and without strikes, the other kind come last.
    db
      .prepare(
        `UPDATE searches SET game_id = ?1 WHERE rowid = (
           SELECT other.rowid FROM searches mine
           JOIN searches other ON other.mode = mine.mode AND other.race = mine.race
             AND other.player_id != mine.player_id
           JOIN players me ON me.id = mine.player_id
           JOIN players them ON them.id = other.player_id
           WHERE mine.player_id = ?2 AND mine.mode = ?3 AND mine.race = ?4
             AND mine.asked_at > ?5 AND other.asked_at > ?5
             AND NOT ${blockedPair('mine.player_id', 'other.player_id')}
             AND (mine.struck = other.struck
               OR iif(mine.struck, mine.asked_at, other.asked_at) <= ?6)
           ORDER BY
             (other.player_id IS me.last_stranger_id OR mine.player_id IS them.last_stranger_id),
             other.struck != mine.struck, other.asked_at, other.rowid
           LIMIT 1)`,
      )
      .bind(gameId, playerId, mode, race ? 1 : 0, now - SEARCH_TTL_MS, now - STRUCK_WAIT_MS),
    db
      .prepare(
        `UPDATE searches SET game_id = ?1
         WHERE player_id = ?2 AND mode = ?3 AND race = ?4
           AND EXISTS (SELECT 1 FROM searches WHERE game_id = ?1)`,
      )
      .bind(gameId, playerId, mode, race ? 1 : 0),
    db
      .prepare(
        `INSERT INTO open_games (game_id, player_id, mode, opened_at, relaxed, race)
         SELECT game_id, player_id, mode, ?2, 1, race FROM searches WHERE game_id = ?1`,
      )
      .bind(gameId, now),
    db
      .prepare(
        `DELETE FROM searches WHERE game_id = ?
         RETURNING player_id AS playerId, asked_at AS askedAt, struck`,
      )
      .bind(gameId),
  ];
}

/** Matches a waiting search: the two searches, the longer waiting one first, or
 *  null when nobody fits. */
export async function matchWaiting(
  db: D1Database,
  key: SearchKey,
  gameId: string,
  now: number,
): Promise<[Waiting, Waiting] | null> {
  const results = await db.batch<Waiting>(matching(db, key, gameId, now));
  return pairOf(results.at(-1)!.results, key.playerId);
}

function pairOf(taken: Waiting[], playerId: string): [Waiting, Waiting] | null {
  const mine = taken.find((search) => search.playerId === playerId);
  const theirs = taken.find((search) => search.playerId !== playerId);
  if (!mine || !theirs) return null;
  return mine.askedAt < theirs.askedAt ? [mine, theirs] : [theirs, mine];
}

/** Starts the search, unless it waits already or the player is at the limit of
 *  open games, and matches it at once when somebody fits. All in one
 *  transaction, so that two searches at the same moment find each other.
 *  `too-many` when there is no search and no match. */
export async function startSearch(
  db: D1Database,
  key: SearchKey,
  struck: boolean,
  gameId: string,
  now: number,
): Promise<{ match: [Waiting, Waiting] } | { waiting: Waiting } | 'too-many'> {
  const { playerId, mode, race } = key;
  const results = await db.batch<Waiting>([
    db.prepare('DELETE FROM searches WHERE asked_at <= ?').bind(now - SEARCH_TTL_MS),
    db
      .prepare(
        `INSERT OR IGNORE INTO searches (player_id, mode, race, asked_at, struck)
         SELECT ?1, ?2, ?3, ?4, ?5 WHERE ${openGameCount('?1', '?6', '?7', '?8', '?9')} < ?10`,
      )
      .bind(
        playerId,
        mode,
        race ? 1 : 0,
        now,
        struck ? 1 : 0,
        ...openGameCount.times(now),
        MAX_OPEN_GAMES,
      ),
    ...matching(db, key, gameId, now),
    db
      .prepare(
        `SELECT player_id AS playerId, asked_at AS askedAt, struck FROM searches
         WHERE player_id = ? AND mode = ? AND race = ?`,
      )
      .bind(playerId, mode, race ? 1 : 0),
  ]);
  const match = pairOf(results.at(-2)!.results, playerId);
  if (match) return { match };
  const waiting = results.at(-1)!.results[0];
  return waiting ? { waiting } : 'too-many';
}

/** Takes back a match whose game could not be set up: frees both places and lets
 *  the `searches` wait again as before. */
export async function undoMatch(
  db: D1Database,
  gameId: string,
  { mode, race }: SearchKey,
  searches: Waiting[],
): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM open_games WHERE game_id = ?').bind(gameId),
    ...searches.map(({ playerId, askedAt, struck }) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO searches (player_id, mode, race, asked_at, struck)
           SELECT id, ?2, ?3, ?4, ?5 FROM players WHERE id = ?1`,
        )
        .bind(playerId, mode, race ? 1 : 0, askedAt, struck),
    ),
  ]);
}

export async function rememberStrangers(db: D1Database, a: string, b: string): Promise<void> {
  await db
    .prepare('UPDATE players SET last_stranger_id = iif(id = ?1, ?2, ?1) WHERE id IN (?1, ?2)')
    .bind(a, b)
    .run();
}

/** False when the player has no such search. */
export async function stopSearch(
  db: D1Database,
  { playerId, mode, race }: SearchKey,
  now: number,
): Promise<boolean> {
  const { meta } = await db
    .prepare('DELETE FROM searches WHERE player_id = ? AND mode = ? AND race = ? AND asked_at > ?')
    .bind(playerId, mode, race ? 1 : 0, now - SEARCH_TTL_MS)
    .run();
  return meta.changes > 0;
}

/** The searches of the player that wait at `now`, newest first. */
export async function listSearches(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<SearchItem[]> {
  const { results } = await db
    .prepare(
      `SELECT mode, race, asked_at + ?1 AS endsAt FROM searches
       WHERE player_id = ?2 AND asked_at > ?3 - ?1 ORDER BY asked_at DESC, mode, race`,
    )
    .bind(SEARCH_TTL_MS, playerId, now)
    .all<{ mode: ProfileId; race: number; endsAt: number }>();
  return results.map(({ race, ...item }) => ({ ...item, ...(race === 1 && { race: true }) }));
}

/** Every waiting search, the longest waiting first. */
export async function allSearches(db: D1Database, now: number): Promise<SearchKey[]> {
  const { results } = await db
    .prepare(
      `SELECT player_id AS playerId, mode, race FROM searches WHERE asked_at > ?
       ORDER BY asked_at, rowid`,
    )
    .bind(now - SEARCH_TTL_MS)
    .all<{ playerId: string; mode: ProfileId; race: number }>();
  return results.map((row) => ({ ...row, race: row.race === 1 }));
}

/** When the next search of a player with strikes is open to everybody. */
export async function nextOpening(db: D1Database, now: number): Promise<number | null> {
  const row = await db
    .prepare('SELECT MIN(asked_at) AS at FROM searches WHERE struck = 1 AND asked_at > ?')
    .bind(now - STRUCK_WAIT_MS)
    .first<{ at: number | null }>();
  return row!.at === null ? null : row!.at + STRUCK_WAIT_MS;
}
