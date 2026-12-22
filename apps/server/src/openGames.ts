// The open games of each player on D1 (migrations/0002_open_games.sql), which
// the limit of DESIGN.md section 2 counts.

import type { ProfileId } from '@milestones/engine';

export const MAX_OPEN_GAMES = 5;

/** No live game lasts this long, so an older row is a missed removal. */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type OpenGame = { gameId: string; playerId: string; mode: ProfileId; openedAt: number };

/** A repeat keeps the row that is there. */
export async function addOpenGame(db: D1Database, row: OpenGame): Promise<void> {
  await db
    .prepare(
      `INSERT OR IGNORE INTO open_games (game_id, player_id, mode, opened_at)
       VALUES (?, ?, ?, ?)`,
    )
    .bind(row.gameId, row.playerId, row.mode, row.openedAt)
    .run();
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

/** An open game as `GET /api/me/games` lists it. */
export type OpenGameItem = {
  gameId: string;
  mode: ProfileId;
  openedAt: number;
  /** Null while nobody else has a seat, or when their account is gone. */
  opponent: string | null;
};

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
