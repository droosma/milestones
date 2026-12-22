// The finished games on D1 (migrations/0003_games.sql): one row for the game,
// with its compressed event log, and one for each player.

import type { GameState, PlayerIndex, ProfileId } from '@milestones/engine';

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
  playerIds: [string | null, string | null]; // by seat
  log: LoggedEntry[];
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
         seed, rematch_of, log)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
    );
  const insertPlayer = db.prepare(
    `INSERT INTO game_players (game_id, seat, player_id, ended_at, won, summary)
     VALUES (?, ?, (SELECT id FROM players WHERE id = ?), ?, ?, ?)
     ON CONFLICT DO NOTHING`,
  );
  const summaries = summarize(game.log);
  await db.batch([
    insertGame,
    ...([0, 1] as const).map((seat) =>
      insertPlayer.bind(
        game.gameId,
        seat,
        game.playerIds[seat],
        game.endedAt,
        seat === game.winner ? 1 : 0,
        JSON.stringify(summaries[seat]),
      ),
    ),
  ]);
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
