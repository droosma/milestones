// The stats of one player, all derived from the saved games (DESIGN.md
// section 9). Pure: no I/O.

import { type GameState, PROFILES, type ProfileId } from '@milestones/engine';

import type { SeatSummary } from './summary.js';

type EndReason = NonNullable<GameState['endReason']>;

/** One saved game, seen from the player. */
export type StatsRow = {
  mode: ProfileId;
  won: boolean;
  endReason: EndReason;
  startedFirst: boolean;
  summary: SeatSummary;
};

type Record3 = { games: number; wins: number; losses: number };

/** Rates are fractions from 0 to 1. A number with nothing to divide by is null. */
export type PlayerStats = {
  total: Record3;
  modes: Record<ProfileId, Record3>;
  winRate: number | null;
  /** The current run of equal results. */
  streak: { won: boolean; length: number } | null;
  longestWinStreak: number;
  abandoned: number;
  timeoutLosses: number;
  drops: number;
  reconnects: number;
  /** Over all turns of the last 20 games (DESIGN.md section 8). */
  medianTurnMs: number | null;
  milestonesPerHand: number | null;
  penaltyPerHand: number | null;
  hitsPerGame: number | null;
  blocksPlayed: number;
  blocksReceived: number;
  winRateStarting: number | null;
  winRateSecond: number | null;
};

const PACE_GAMES = 20;

const ratio = (part: number, whole: number) => (whole === 0 ? null : part / whole);

function record(rows: readonly StatsRow[]): Record3 {
  const wins = rows.filter((row) => row.won).length;
  return { games: rows.length, wins, losses: rows.length - wins };
}

const winRate = (rows: readonly StatsRow[]) => ratio(record(rows).wins, rows.length);

function median(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** `rows` are the games of one player, oldest first. */
export function computeStats(rows: readonly StatsRow[]): PlayerStats {
  const modes = Object.fromEntries(
    Object.keys(PROFILES).map((mode) => [mode, record(rows.filter((row) => row.mode === mode))]),
  ) as Record<ProfileId, Record3>;

  // A cast, or TypeScript narrows the start value to `null` in the loop.
  let streak = null as PlayerStats['streak'];
  let longestWinStreak = 0;
  for (const { won } of rows) {
    streak = { won, length: streak?.won === won ? streak.length + 1 : 1 };
    if (won) {
      longestWinStreak = Math.max(longestWinStreak, streak.length);
    }
  }

  const sum = (of: (summary: SeatSummary) => number) =>
    rows.reduce((total, row) => total + of(row.summary), 0);
  const hands = sum((summary) => summary.hands);
  const lostBy = (reason: EndReason) =>
    rows.filter((row) => !row.won && row.endReason === reason).length;

  return {
    total: record(rows),
    modes,
    winRate: winRate(rows),
    streak,
    longestWinStreak,
    abandoned: lostBy('abandon'),
    timeoutLosses: lostBy('timeout-forfeit'),
    drops: sum((summary) => summary.drops),
    reconnects: sum((summary) => summary.reconnects),
    medianTurnMs: median(rows.slice(-PACE_GAMES).flatMap((row) => row.summary.turnMs)),
    milestonesPerHand: ratio(
      sum((summary) => summary.milestones),
      hands,
    ),
    penaltyPerHand: ratio(
      sum((summary) => summary.penalty),
      hands,
    ),
    hitsPerGame: ratio(
      sum((summary) => summary.hits),
      rows.length,
    ),
    blocksPlayed: sum((summary) => summary.blocksPlayed),
    blocksReceived: sum((summary) => summary.blocksReceived),
    winRateStarting: winRate(rows.filter((row) => row.startedFirst)),
    winRateSecond: winRate(rows.filter((row) => !row.startedFirst)),
  };
}
