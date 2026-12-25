import { env } from 'cloudflare:workers';

import { BOT_LEVELS, type ProfileId } from '@milestones/engine';
import type { SeatSummary } from '@milestones/protocol';

import type { StatsRow } from './referenceStats.js';

const MODES: ProfileId[] = ['standard', 'express', 'flip'];
const END_REASONS: StatsRow['endReason'][] = ['completed', 'resign', 'timeout-forfeit', 'abandon'];

export type StatsGame = {
  id: string;
  mode: ProfileId;
  endedAt: number;
  starter: number;
  endReason: StatsRow['endReason'];
  newer?: { bot: number; relaxed: number; level: string | null; race: number; players: number };
  seats: { playerId: string | null; won: boolean; summary: SeatSummary }[];
};

export function statsGame(playerId: string, row: StatsRow, endedAt: number): StatsGame {
  return {
    id: crypto.randomUUID(),
    mode: row.mode,
    endedAt,
    starter: row.startedFirst ? 0 : 1,
    endReason: row.endReason,
    newer: {
      bot: row.bot ? 1 : 0,
      relaxed: row.relaxed ? 1 : 0,
      level: row.level ?? null,
      race: row.race ? 1 : 0,
      players: row.players ?? 2,
    },
    seats: [{ playerId, won: row.won, summary: row.summary }],
  };
}

export async function saveRows(games: readonly StatsGame[]): Promise<void> {
  const statements = games.flatMap((game) => {
    const columns = {
      id: game.id,
      mode: game.mode,
      started_at: 0,
      ended_at: game.endedAt,
      starter: game.starter,
      winner: game.seats.findIndex((seat) => seat.won),
      end_reason: game.endReason,
      hands: 1,
      seed: 'seed',
      log: '',
      ...game.newer,
    };
    const names = Object.keys(columns);
    return [
      env.DB.prepare(
        `INSERT INTO games (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
      ).bind(...Object.values(columns)),
      ...game.seats.map((seat, number) =>
        env.DB.prepare(
          `INSERT INTO game_players (game_id, seat, player_id, ended_at, won, summary)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).bind(
          game.id,
          number,
          seat.playerId,
          game.endedAt,
          seat.won ? 1 : 0,
          JSON.stringify(seat.summary),
        ),
      ),
    ];
  });
  for (let start = 0; start < statements.length; start += 500) {
    await env.DB.batch(statements.slice(start, start + 500));
  }
}

function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function randomHistory(seed: number, playerId: string, otherId: string): StatsGame[] {
  const random = seeded(seed);
  const below = (limit: number) => Math.floor(random() * limit);
  const chance = (share: number) => random() < share;
  const pick = <T>(values: readonly T[]) => values[below(values.length)]!;
  const summary = (): SeatSummary => ({
    hands: below(8),
    milestones: below(8),
    penalty: below(400),
    hits: below(20),
    blocksPlayed: below(4),
    blocksReceived: below(4),
    timeouts: chance(0.2) ? 1 + below(3) : 0,
    drops: below(3),
    reconnects: below(3),
    turnMs: Array.from({ length: below(6) }, () => 500 + below(90_000)),
  });

  const count = seed % 20 === 0 ? 0 : 1 + below(seed % 10 === 1 ? 80 : 30);
  const winShare = pick([0.1, 0.5, 0.9]);
  const times = pick([3, 1000]);
  return Array.from({ length: count }, (_, number) => {
    const bot = chance(0.2);
    const players = !bot && chance(0.2) ? 3 + below(4) : 2;
    const won = chance(winShare);
    return {
      id: `${below(1_000_000)}-${seed}-${number}`,
      mode: pick(MODES),
      endedAt: below(times),
      starter: below(players),
      endReason: pick(END_REASONS),
      ...(chance(0.9) && {
        newer: {
          bot: bot ? 1 : 0,
          relaxed: chance(0.3) ? 1 : 0,
          level: bot ? pick([null, ...BOT_LEVELS]) : null,
          race: chance(0.2) ? 1 : 0,
          players,
        },
      }),
      seats: [
        { playerId, won, summary: summary() },
        { playerId: bot ? null : otherId, won: !won, summary: summary() },
      ],
    };
  });
}

export async function saveMany(playerId: string, count: number): Promise<void> {
  const series = `WITH RECURSIVE series(n) AS (
    SELECT 1 UNION ALL SELECT n + 1 FROM series WHERE n < ?2),
  games_of(n, kind) AS (SELECT n, n % 60 FROM series)`;
  await env.DB.batch([
    env.DB.prepare(
      `${series}
       INSERT INTO games (id, mode, started_at, ended_at, starter, winner, end_reason, hands, seed,
         log, bot, relaxed, level, race, players)
       SELECT ?1 || '-' || n, CASE kind % 3 WHEN 0 THEN 'standard' WHEN 1 THEN 'express' ELSE 'flip' END,
         0, n, (kind / 2) % 2, 0,
         CASE kind % 5 WHEN 0 THEN 'abandon' ELSE 'completed' END, 1, 'seed', '',
         kind % 7 = 0, kind % 11 = 0, CASE WHEN kind % 7 = 0 THEN 'hard' END, kind % 13 = 0,
         CASE WHEN kind % 17 = 0 AND kind % 7 != 0 THEN 4 ELSE 2 END
       FROM games_of`,
    ).bind(playerId, count),
    env.DB.prepare(
      `${series}
       INSERT INTO game_players (game_id, seat, player_id, ended_at, won, summary)
       SELECT ?1 || '-' || n, 0, ?1, n, kind % 4 < 2,
         json_object('hands', 5, 'milestones', 3, 'penalty', 120, 'hits', 7, 'blocksPlayed', 1,
           'blocksReceived', 1, 'timeouts', kind % 19 = 0, 'drops', 1, 'reconnects', 1,
           'turnMs', json_array(4000, 7000, 12000, 9000, 3000, 15000, 8000, 6000, 11000, 5000))
       FROM games_of`,
    ).bind(playerId, count),
  ]);
}
