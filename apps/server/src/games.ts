// The finished games on D1 (migrations/0003_games.sql): one row for the game,
// with its compressed event log, and one for each player.

import type { GameState, PlayerIndex, ProfileId } from '@milestones/engine';
import type { BotLevel, FinishedGameItem, SeatSummary } from '@milestones/protocol';

import { BOT_NAME } from './bot.js';
import type { StatsCounts, StatsTotal } from './stats.js';
import type { LoggedEntry } from './storage.js';
import { summarize } from './summary.js';

const PACE_GAMES = 20;

type Flag = 'won' | 'bot' | 'race' | 'grouped' | 'startedFirst';
type TotalRow = Omit<StatsTotal, Flag> & Record<Flag, number>;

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

const MY_GAMES = `FROM game_players mine JOIN games ON games.id = mine.game_id
  WHERE mine.player_id = ?`;
const MY_DUELS = `${MY_GAMES} AND games.bot = 0 AND games.players <= 2`;

const sumOf = (field: keyof SeatSummary) =>
  `SUM(json_extract(mine.summary, '$.${field}')) AS ${field}`;

const SUMMED = [
  'hands',
  'milestones',
  'penalty',
  'hits',
  'drops',
  'reconnects',
  'blocksPlayed',
  'blocksReceived',
] as const;

export async function readStatsCounts(db: D1Database, playerId: string): Promise<StatsCounts> {
  const statements = [
    `SELECT games.mode, mine.won, games.bot,
       CASE games.bot WHEN 1 THEN coalesce(games.level, 'normal') END AS level,
       games.race, games.players > 2 AS grouped, mine.seat = games.starter AS startedFirst,
       COUNT(*) AS games, ${SUMMED.map(sumOf).join(', ')},
       SUM(games.end_reason IN ('timeout-forfeit', 'abandon')) AS forfeits,
       TOTAL(json_extract(mine.summary, '$.timeouts') > 0) AS timedOut
     ${MY_GAMES}
     GROUP BY 1, 2, 3, 4, 5, 6, 7`,
    `WITH duels AS (
       SELECT mine.won, row_number() OVER ordered AS place,
         CASE mine.won WHEN 1 THEN SUM(1 - mine.won) OVER ordered
           ELSE SUM(mine.won) OVER ordered END AS run
       ${MY_DUELS}
       WINDOW ordered AS (ORDER BY mine.ended_at, mine.game_id ROWS UNBOUNDED PRECEDING)
     ), runs AS (
       SELECT won, COUNT(*) AS length, MAX(place) AS last FROM duels GROUP BY won, run
     )
     SELECT won, length, MAX(CASE won WHEN 1 THEN length END) OVER () AS longestWin
     FROM runs ORDER BY last DESC LIMIT 1`,
    `SELECT json_extract(mine.summary, '$.turnMs') AS turnMs
     ${MY_DUELS} AND games.relaxed = 0
     ORDER BY mine.ended_at DESC, mine.game_id DESC LIMIT ${PACE_GAMES}`,
  ];
  const [totals, runs, paced] = await db.batch(
    statements.map((sql) => db.prepare(sql).bind(playerId)),
  );
  const run = runs!.results[0] as
    { won: number; length: number; longestWin: number | null } | undefined;
  return {
    totals: (totals!.results as TotalRow[]).map((row) => ({
      ...row,
      won: row.won === 1,
      bot: row.bot === 1,
      race: row.race === 1,
      grouped: row.grouped === 1,
      startedFirst: row.startedFirst === 1,
    })),
    streak: run ? { won: run.won === 1, length: run.length } : null,
    longestWinStreak: run?.longestWin ?? 0,
    turnMs: (paced!.results as { turnMs: string }[]).flatMap(
      (row) => JSON.parse(row.turnMs) as number[],
    ),
  };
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
