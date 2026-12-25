// The open games of each player on D1 (migrations/0002_open_games.sql), which
// the limit of DESIGN.md section 2 counts and the list of games shows.

import type { BotLevel, ProfileId } from '@milestones/engine';
import type { OpenGameItem } from '@milestones/protocol';

import { BOT_NAME } from './bot.js';
import { BOT_IDLE_GAME_MS, IDLE_GAME_MS, RELAXED_IDLE_GAME_MS, SEARCH_TTL_MS } from './clock.js';

export const MAX_OPEN_GAMES = 5;

/** A room renews the rows of its game with a move when this long has passed. */
export const RENEW_AFTER_MS = 60 * 60 * 1000;

/** A room ends 24 hours after its last move, a relaxed one after 14 days, one
 *  with the bot after 30 days, and a row is at most `RENEW_AFTER_MS` older than that move, so an older row
 *  is a missed removal. */
const MAX_AGE_MS = IDLE_GAME_MS + RENEW_AFTER_MS;
const MAX_RELAXED_AGE_MS = RELAXED_IDLE_GAME_MS + RENEW_AFTER_MS;
const MAX_BOT_AGE_MS = BOT_IDLE_GAME_MS + RENEW_AFTER_MS;

/** Whether the row of `table` still counts, with the oldest times that do for a
 *  live game, a relaxed one and one against the bot in the three parameters. */
const counts = (table: string, live: string, relaxed: string, bot: string) =>
  `COALESCE(${table}.moved_at, ${table}.opened_at) >=
     CASE WHEN ${table}.bot = 1 THEN ${bot}
          WHEN ${table}.relaxed = 1 THEN ${relaxed}
          ELSE ${live} END`;

/** The parameters of `counts` at `now`. */
const oldest = (now: number) =>
  [now - MAX_AGE_MS, now - MAX_RELAXED_AGE_MS, now - MAX_BOT_AGE_MS] as const;

export type OpenGame = {
  gameId: string;
  playerId: string;
  mode: ProfileId;
  openedAt: number;
  bot?: boolean | undefined;
  level?: BotLevel | undefined;
  /** A relaxed game between two players. */
  relaxed?: boolean | undefined;
  race?: boolean | undefined;
  /** When the invite to the game ends, for a game that waits for a friend. */
  endsAt?: number | undefined;
};

/** SQL for how many of the 5 open games the player in parameter `player` uses:
 *  their open games and their waiting searches. The other parameters take
 *  `openGameCount.times(now)`. */
export const openGameCount = Object.assign(
  (player: string, live: string, relaxed: string, bot: string, search: string, replaces = 'NULL') =>
    `((SELECT COUNT(*) FROM open_games
       WHERE player_id = ${player} AND ${counts('open_games', live, relaxed, bot)}
         AND game_id IS NOT ${replaces})
      + (SELECT COUNT(*) FROM searches WHERE player_id = ${player} AND asked_at > ${search}))`,
  { times: (now: number) => [...oldest(now), now - SEARCH_TTL_MS] as const },
);

/** Adds the row unless the player is at the limit. One statement counts and
 *  inserts, so requests at the same moment cannot pass the limit together.
 *  True when the row was added or is there already; a repeat keeps the first
 *  row. `replaces` is a finished game whose row no longer counts. */
export async function claimOpenGame(
  db: D1Database,
  { gameId, playerId, mode, openedAt, bot = false, level, relaxed = false, race, endsAt }: OpenGame,
  replaces: string | null = null,
): Promise<boolean> {
  const { meta } = await db
    .prepare(
      `INSERT OR IGNORE INTO open_games
         (game_id, player_id, mode, opened_at, bot, relaxed, ends_at, level, race)
       SELECT ?1, ?2, ?3, ?4, ?7, ?8, ?9, ?13, ?14
       WHERE ${openGameCount('?2', '?10', '?11', '?12', '?15', '?5')} < ?6`,
    )
    .bind(
      gameId,
      playerId,
      mode,
      openedAt,
      replaces,
      MAX_OPEN_GAMES,
      bot ? 1 : 0,
      relaxed ? 1 : 0,
      endsAt ?? null,
      ...oldest(openedAt),
      level ?? null,
      race ? 1 : 0,
      openedAt - SEARCH_TTL_MS,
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

/** How many of the 5 open games the player uses at `now`. */
export async function openGamesOf(db: D1Database, playerId: string, now: number): Promise<number> {
  const row = await db
    .prepare(`SELECT ${openGameCount('?1', '?2', '?3', '?4', '?5')} AS count`)
    .bind(playerId, ...openGameCount.times(now))
    .first<{ count: number }>();
  return row!.count;
}

/** Adds the rows of a live game for both players, or for neither when one is at
 *  the limit: one statement, so that nothing comes in between. */
export async function claimMatch(
  db: D1Database,
  gameId: string,
  [first, second]: readonly [string, string],
  mode: ProfileId,
  race: boolean,
  now: number,
): Promise<boolean> {
  const room = (player: string) => `${openGameCount(player, '?7', '?8', '?9', '?10')} < ?11`;
  const { meta } = await db
    .prepare(
      `INSERT INTO open_games (game_id, player_id, mode, opened_at, race)
       SELECT ?1, seat.player_id, ?4, ?5, ?6
       FROM (SELECT ?2 AS player_id UNION ALL SELECT ?3) AS seat
       WHERE ${room('?2')} AND ${room('?3')}`,
    )
    .bind(
      gameId,
      first,
      second,
      mode,
      now,
      race ? 1 : 0,
      ...openGameCount.times(now),
      MAX_OPEN_GAMES,
    )
    .run();
  return meta.changes > 0;
}

/** Marks the rows of a game that was dealt to one player and bots. */
export async function markBotGame(db: D1Database, gameId: string, level: BotLevel): Promise<void> {
  await db
    .prepare(
      `UPDATE open_games SET bot = 1, level = ?2, relaxed = 0, ends_at = NULL WHERE game_id = ?1`,
    )
    .bind(gameId, level)
    .run();
}

/** Frees the place of the game for one player, who is out of it. */
export async function removeOpenGameOf(
  db: D1Database,
  gameId: string,
  playerId: string,
): Promise<void> {
  await db
    .prepare('DELETE FROM open_games WHERE game_id = ? AND player_id = ?')
    .bind(gameId, playerId)
    .run();
}

/** Brings the rows of a game up to its move at `movedAt`: whose turn it is and
 *  until when, and the bots of a group, which have no row, as the list names them. It also keeps them from getting too old. A write that comes after
 *  that of a later move changes nothing. With `changedOnly`, only the rows of
 *  who had and who has the turn are written. */
export async function followOpenGame(
  db: D1Database,
  gameId: string,
  {
    movedAt,
    turnOf,
    endsAt,
    bots = null,
  }: { movedAt: number; turnOf: string | null; endsAt: number | null; bots?: string | null },
  changedOnly = false,
): Promise<void> {
  await db
    .prepare(
      `UPDATE open_games SET moved_at = ?2, turn = (player_id = ?3), ends_at = ?4, bots = ?6
       WHERE game_id = ?1 AND (moved_at IS NULL OR moved_at <= ?2)
         AND (?5 = 0 OR turn IS NULL OR turn = 1 OR player_id = ?3)`,
    )
    .bind(gameId, movedAt, turnOf, endsAt, changedOnly ? 1 : 0, bots)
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
       FROM open_games WHERE player_id = ?1 AND ${counts('open_games', '?2', '?3', '?4')}`,
    )
    .bind(playerId, ...oldest(now))
    .all<OpenGame>();
  return results;
}

/** The games of `listOpenGames`, newest first, with the name of the opponent,
 *  or those of all the others in a group, the bots of a dealt one last. */
export async function listOpenGameItems(
  db: D1Database,
  playerId: string,
  now: number,
): Promise<OpenGameItem[]> {
  // A name holds no control character that a player can type.
  const SEPARATOR = '\u001f';
  const { results } = await db
    .prepare(
      `SELECT mine.game_id AS gameId, mine.mode, mine.opened_at AS openedAt,
         group_concat(players.name, char(31)) AS people, mine.bots,
         max(CASE WHEN theirs.turn = 1 THEN players.name END) AS turnName,
         CASE mine.bot WHEN 1 THEN ?5
           ELSE COALESCE(group_concat(players.name, ', ') || ', ' || mine.bots,
             group_concat(players.name, ', '), mine.bots)
         END AS opponent,
         mine.bot, mine.level,
         mine.relaxed, mine.race, mine.turn, mine.ends_at AS endsAt,
         CASE
           -- A dealt game has a move time, also when the others are out. Two
           -- people who sit before the deal do not wait either.
           WHEN mine.bot = 1 OR mine.moved_at IS NOT NULL OR theirs.player_id IS NOT NULL THEN NULL
           WHEN EXISTS (SELECT 1 FROM game_invites WHERE game_id = mine.game_id) THEN 'invite'
           ELSE 'link'
         END AS waits
       FROM open_games mine
       LEFT JOIN open_games theirs
         ON theirs.game_id = mine.game_id AND theirs.player_id != mine.player_id
       LEFT JOIN players ON players.id = theirs.player_id
       WHERE mine.player_id = ?1 AND ${counts('mine', '?2', '?3', '?4')}
       GROUP BY mine.game_id
       ORDER BY mine.opened_at DESC, mine.game_id`,
    )
    .bind(playerId, ...oldest(now), BOT_NAME)
    .all<
      Omit<
        OpenGameItem,
        'bot' | 'level' | 'race' | 'pace' | 'yourTurn' | 'waits' | 'others' | 'turnName'
      > & {
        people: string | null;
        bots: string | null;
        turnName: string | null;
        level: BotLevel | null;
        bot: number;
        relaxed: number;
        race: number;
        turn: number | null;
        waits: 'link' | 'invite' | null;
      }
    >();
  return results.map(
    ({ bot, level, relaxed, race, turn, waits, people, bots, turnName, ...item }) => {
      const others = [...(people?.split(SEPARATOR) ?? []), ...(bots?.split(', ') ?? [])];
      return {
        ...item,
        ...(others.length > 1 && { others }),
        ...(others.length > 1 && turnName !== null && turn !== 1 && { turnName }),
        ...(race === 1 && { race: true as const }),
        pace: bot === 1 || relaxed === 1 ? 'relaxed' : 'live',
        // The bot plays its turn at once, so its rows do not follow the turns.
        yourTurn: bot === 1 || turn === 1,
        ...(waits !== null && { waits }),
        ...(bot === 1 && { bot: true as const, level: level ?? 'normal' }),
      };
    },
  );
}
