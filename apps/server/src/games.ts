// The finished games on D1 (migrations/0003_games.sql): one row for the game,
// with its compressed event log, and one for each player.

import type { GameState, PlayerIndex, ProfileId } from '@milestones/engine';
import type { BotLevel, FinishedGameItem, SeatSummary } from '@milestones/protocol';

import { BOT_NAME } from './bot.js';
import type { StatsRow } from './stats.js';
import type { LoggedEntry } from './storage.js';
import { summarize } from './summary.js';

export type FinishedGame = {
  gameId: string;
  mode: ProfileId;
  startedAt: number;
  endedAt: number;
  starter: PlayerIndex;
  winner: PlayerIndex;
  endReason: NonNullable<GameState['endReason']>;
  hands: number;
  seed: string;
  rematchOf: string | null;
  playerIds: (string | null)[]; // by seat
  log: LoggedEntry[];
  bot: boolean; // seat 1 was the bot
  level?: BotLevel; // the level of the bot
  relaxed?: boolean; // a game without a live turn timer
  race?: boolean;
};

const gzip = (text: string): Promise<ArrayBuffer> =>
  new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();

const gunzip = (bytes: Uint8Array): Promise<string> =>
  new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();

/** Stores the game and both its players in one transaction. A row that is there
 *  stays as it is, so a repeat changes nothing. A player without an account is
 *  stored as NULL. */
export async function saveGame(db: D1Database, game: FinishedGame): Promise<void> {
  const log = await gzip(JSON.stringify(game.log));
  // Not `INSERT OR IGNORE`, which would also drop a row that lacks a value.
  const insertGame = db
    .prepare(
      `INSERT INTO games (id, mode, started_at, ended_at, starter, winner, end_reason, hands,
         seed, rematch_of, log, bot, relaxed, level, race, players)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT DO NOTHING`,
    )
    .bind(
      game.gameId,
      game.mode,
      game.startedAt,
      game.endedAt,
      game.starter,
      game.winner,
      game.endReason,
      game.hands,
      game.seed,
      game.rematchOf,
      log,
      game.bot ? 1 : 0,
      game.relaxed ? 1 : 0,
      game.level ?? null,
      game.race ? 1 : 0,
      game.playerIds.length,
    );
  const insertPlayer = db.prepare(
    `INSERT INTO game_players (game_id, seat, player_id, ended_at, won, summary)
     VALUES (?, ?, (SELECT id FROM players WHERE id = ?), ?, ?, ?)
     ON CONFLICT DO NOTHING`,
  );
  const summaries = summarize(game.log, game.playerIds.length);
  await db.batch([
    insertGame,
    ...game.playerIds.map((playerId, seat) =>
      insertPlayer.bind(
        game.gameId,
        seat,
        playerId,
        game.endedAt,
        seat === game.winner ? 1 : 0,
        JSON.stringify(summaries[seat]),
      ),
    ),
  ]);
}

/** The games of the player for their stats, oldest first. The logs stay behind. */
export async function listStatsRows(db: D1Database, playerId: string): Promise<StatsRow[]> {
  const { results } = await db
    .prepare(
      `SELECT games.mode, mine.won, games.end_reason AS endReason,
         mine.seat = games.starter AS startedFirst, mine.summary, games.bot, games.relaxed,
         games.level, games.race, games.players
       FROM game_players mine JOIN games ON games.id = mine.game_id
       WHERE mine.player_id = ? ORDER BY mine.ended_at, mine.game_id`,
    )
    .bind(playerId)
    .all<{
      mode: ProfileId;
      won: number;
      endReason: StatsRow['endReason'];
      startedFirst: number;
      summary: string;
      bot: number;
      relaxed: number;
      level: BotLevel | null;
      race: number;
      players: number;
    }>();
  return results.map(({ level, ...row }) => ({
    ...row,
    ...(row.bot === 1 && { level: level ?? 'normal' }),
    relaxed: row.relaxed === 1,
    race: row.race === 1,
    won: row.won === 1,
    startedFirst: row.startedFirst === 1,
    bot: row.bot === 1,
    summary: JSON.parse(row.summary) as SeatSummary,
  }));
}

const LISTED_GAMES = 50;

/** The last finished games of the player, newest first. A game of three or
 *  more names all the other players who have an account, and offers no friend
 *  request. */
export async function listFinishedGames(
  db: D1Database,
  playerId: string,
): Promise<FinishedGameItem[]> {
  const { results } = await db
    .prepare(
      `SELECT games.id AS gameId, games.mode, games.started_at AS startedAt,
         mine.ended_at AS endedAt, mine.won,
         games.end_reason AS endReason, games.bot, games.level, games.relaxed, games.race,
         games.players AS seats, json_group_array(players.name) AS names,
         CASE games.bot WHEN 1 THEN ?3 ELSE group_concat(players.name, ', ') END AS opponent,
         CASE
           WHEN games.players > 2 THEN 'none'
           WHEN friendships.state = 'friends' THEN 'friend'
           WHEN friendships.asker_id = mine.player_id THEN 'asked'
           ELSE 'none'
         END AS friend
       FROM game_players mine
       JOIN games ON games.id = mine.game_id
       JOIN game_players theirs ON theirs.game_id = mine.game_id AND theirs.seat != mine.seat
       LEFT JOIN players ON players.id = theirs.player_id
       LEFT JOIN friendships
         ON min(friendships.asker_id, friendships.asked_id) = min(mine.player_id, theirs.player_id)
         AND max(friendships.asker_id, friendships.asked_id) = max(mine.player_id, theirs.player_id)
       WHERE mine.player_id = ?1
       GROUP BY mine.game_id
       ORDER BY mine.ended_at DESC, mine.game_id DESC LIMIT ?2`,
    )
    .bind(playerId, LISTED_GAMES, BOT_NAME)
    .all<
      Omit<FinishedGameItem, 'won' | 'bot' | 'level' | 'pace' | 'race'> & {
        won: number;
        bot: number;
        relaxed: number;
        level: BotLevel | null;
        race: number;
        seats: number;
        names: string;
      }
    >();
  return results.map(({ bot, level, relaxed, race, seats, names, ...row }) => ({
    ...row,
    ...(seats > 2 && {
      players: seats,
      // Who has no account has no name. A bot game names the bot alone.
      ...(bot !== 1 && {
        others: (JSON.parse(names) as (string | null)[]).filter((name) => name !== null),
      }),
    }),
    won: row.won === 1,
    ...(race === 1 && { race: true as const }),
    // A game against the bot has no turn time either, but is not Anytime.
    ...(relaxed === 1 && bot !== 1 && { pace: 'relaxed' as const }),
    ...(bot === 1 && { bot: true as const, level: level ?? 'normal' }),
  }));
}

/** The other player of a saved game in which the player had a seat: null when
 *  their account is gone, undefined when there is no such game against a
 *  person. */
export async function savedOpponent(
  db: D1Database,
  gameId: string,
  playerId: string,
  seat?: number,
): Promise<string | null | undefined> {
  const row = await db
    .prepare(
      `SELECT theirs.player_id AS id FROM game_players mine
       JOIN game_players theirs ON theirs.game_id = mine.game_id AND theirs.seat != mine.seat
       JOIN games ON games.id = mine.game_id
       WHERE mine.game_id = ?1 AND mine.player_id = ?2
         AND CASE WHEN ?3 IS NULL THEN games.bot = 0 AND games.players = 2
                  ELSE games.players > 2 AND theirs.seat = ?3 END`,
    )
    .bind(gameId, playerId, seat ?? null)
    .first<{ id: string | null }>();
  return row ? row.id : undefined;
}

/** The event log of a saved game, or null when there is no such game. */
export async function readLog(db: D1Database, gameId: string): Promise<LoggedEntry[] | null> {
  const row = await db
    .prepare('SELECT log FROM games WHERE id = ?')
    .bind(gameId)
    // D1 gives a BLOB back as an array of bytes.
    .first<{ log: number[] }>();
  return row && (JSON.parse(await gunzip(new Uint8Array(row.log))) as LoggedEntry[]);
}
