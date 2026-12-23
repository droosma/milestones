// The open games of each player on D1 (migrations/0002_open_games.sql), which
// the limit of DESIGN.md section 2 counts.

import type { ProfileId } from '@milestones/engine';
import type { OpenGameItem } from '@milestones/protocol';

export const MAX_OPEN_GAMES = 5;

/** No live game lasts this long, so an older row is a missed removal. */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type OpenGame = { gameId: string; playerId: string; mode: ProfileId; openedAt: number };

/** Adds the row unless the player is at the limit. One statement counts and
 *  inserts, so requests at the same moment cannot pass the limit together.
 *  True when the row was added or is there already; a repeat keeps the first
 *  row. `replaces` is a finished game whose row no longer counts. */
export async function claimOpenGame(
  db: D1Database,
  { gameId, playerId, mode, openedAt }: OpenGame,
  replaces: string | null = null,
): Promise<boolean> {
  const { meta } = await db
    .prepare(
      `INSERT OR IGNORE INTO open_games (game_id, player_id, mode, opened_at)
       SELECT ?1, ?2, ?3, ?4
       WHERE (SELECT COUNT(*) FROM open_games
              WHERE player_id = ?2 AND opened_at >= ?5 AND game_id IS NOT ?6) < ?7`,
    )
    .bind(gameId, playerId, mode, openedAt, openedAt - MAX_AGE_MS, replaces, MAX_OPEN_GAMES)
    .run();
  if (meta.changes > 0) {
    return true;
  }
  const there = await db
    .prepare('SELECT 1 FROM open_games WHERE game_id = ? AND player_id = ?')
    .bind(gameId, playerId)
    .first();
  return there !== null;
}

/** Removes the game for all its players. */
export async function removeOpenGame(db: D1Database, gameId: string): Promise<void> {
  await db.prepare('DELETE FROM open_games WHERE game_id = ?').bind(gameId).run();
}

/** The games that count toward the limit of the player at `now`. */
export async function listOpenGames(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<OpenGame[]> {
  const { results } = await db
    .prepare(
      `SELECT game_id AS gameId, player_id AS playerId, mode, opened_at AS openedAt
       FROM open_games WHERE player_id = ? AND opened_at >= ?`,
    )
    .bind(playerId, now - MAX_AGE_MS)
    .all<OpenGame>();
  return results;
}

/** The games of `listOpenGames`, newest first, with the name of the opponent. */
export async function listOpenGameItems(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<OpenGameItem[]> {
  const { results } = await db
    .prepare(
      `SELECT mine.game_id AS gameId, mine.mode, mine.opened_at AS openedAt,
         players.name AS opponent
       FROM open_games mine
       LEFT JOIN open_games theirs
         ON theirs.game_id = mine.game_id AND theirs.player_id != mine.player_id
       LEFT JOIN players ON players.id = theirs.player_id
       WHERE mine.player_id = ? AND mine.opened_at >= ?
       ORDER BY mine.opened_at DESC, mine.game_id`,
    )
    .bind(playerId, now - MAX_AGE_MS)
    .all<OpenGameItem>();
  return results;
}
