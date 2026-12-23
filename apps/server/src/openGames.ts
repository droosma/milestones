// The open games of each player on D1 (migrations/0002_open_games.sql), which
// the limit of DESIGN.md section 2 counts.

import type { ProfileId } from '@milestones/engine';
import type { OpenGameItem } from '@milestones/protocol';

import { BOT_NAME } from './bot.js';
import { IDLE_GAME_MS, RELAXED_IDLE_GAME_MS } from './clock.js';

export const MAX_OPEN_GAMES = 5;

/** A room renews the rows of its game with a move when this long has passed. */
export const RENEW_AFTER_MS = 60 * 60 * 1000;

/** A room ends 24 hours after its last move, one with the bot after 30 days,
 *  and a row is at most `RENEW_AFTER_MS` older than that move, so an older row
 *  is a missed removal. */
const MAX_AGE_MS = IDLE_GAME_MS + RENEW_AFTER_MS;
const MAX_BOT_AGE_MS = RELAXED_IDLE_GAME_MS + RENEW_AFTER_MS;

/** Whether the row of `table` still counts, with the oldest times that do for a
 *  live game and for one against the bot in the two parameters. */
const counts = (table: string, live: string, bot: string) =>
  `COALESCE(${table}.moved_at, ${table}.opened_at) >=
     CASE ${table}.bot WHEN 1 THEN ${bot} ELSE ${live} END`;

export type OpenGame = {
  gameId: string;
  playerId: string;
  mode: ProfileId;
  openedAt: number;
  bot?: boolean | undefined;
};

/** Adds the row unless the player is at the limit. One statement counts and
 *  inserts, so requests at the same moment cannot pass the limit together.
 *  True when the row was added or is there already; a repeat keeps the first
 *  row. `replaces` is a finished game whose row no longer counts. */
export async function claimOpenGame(
  db: D1Database,
  { gameId, playerId, mode, openedAt, bot = false }: OpenGame,
  replaces: string | null = null,
): Promise<boolean> {
  const { meta } = await db
    .prepare(
      `INSERT OR IGNORE INTO open_games (game_id, player_id, mode, opened_at, bot)
       SELECT ?1, ?2, ?3, ?4, ?8
       WHERE (SELECT COUNT(*) FROM open_games
              WHERE player_id = ?2 AND ${counts('open_games', '?5', '?9')}
                AND game_id IS NOT ?6) < ?7`,
    )
    .bind(
      gameId,
      playerId,
      mode,
      openedAt,
      openedAt - MAX_AGE_MS,
      replaces,
      MAX_OPEN_GAMES,
      bot ? 1 : 0,
      openedAt - MAX_BOT_AGE_MS,
    )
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

/** Keeps the rows of a game with a move at `movedAt` from getting too old. */
export async function renewOpenGame(
  db: D1Database,
  gameId: string,
  movedAt: number,
): Promise<void> {
  await db
    .prepare('UPDATE open_games SET moved_at = ? WHERE game_id = ?')
    .bind(movedAt, gameId)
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
       FROM open_games WHERE player_id = ?1 AND ${counts('open_games', '?2', '?3')}`,
    )
    .bind(playerId, now - MAX_AGE_MS, now - MAX_BOT_AGE_MS)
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
         CASE mine.bot WHEN 1 THEN ?4 ELSE players.name END AS opponent, mine.bot
       FROM open_games mine
       LEFT JOIN open_games theirs
         ON theirs.game_id = mine.game_id AND theirs.player_id != mine.player_id
       LEFT JOIN players ON players.id = theirs.player_id
       WHERE mine.player_id = ?1 AND ${counts('mine', '?2', '?3')}
       ORDER BY mine.opened_at DESC, mine.game_id`,
    )
    .bind(playerId, now - MAX_AGE_MS, now - MAX_BOT_AGE_MS, BOT_NAME)
    .all<Omit<OpenGameItem, 'bot'> & { bot: number }>();
  return results.map(({ bot, ...item }) => ({ ...item, ...(bot === 1 && { bot: true as const }) }));
}
