// The stats of one player, all derived from the saved games (DESIGN.md
// section 9). Pure: no I/O.

import {
  BOT_LEVELS,
  type BotLevel,
  type GameState,
  PROFILES,
  type ProfileId,
} from '@milestones/engine';
import type { PlayerStats, SeatSummary } from '@milestones/protocol';

type EndReason = NonNullable<GameState['endReason']>;

/** One saved game, seen from the player. */
export type StatsRow = {
  mode: ProfileId;
  won: boolean;
  endReason: EndReason;
  startedFirst: boolean;
  summary: SeatSummary;
  bot: boolean;
  level?: BotLevel;
  relaxed?: boolean;
  race?: boolean;
  players?: number;
};

const PACE_GAMES = 20;

const ratio = (part: number, whole: number) => (whole === 0 ? null : part / whole);

function record(rows: readonly StatsRow[]): PlayerStats['total'] {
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

/** `all` are the games of one player, oldest first. The games against the bot
 *  count in `bot` only, and those of three and more players in `group` and,
 *  for a strike, in `strikes` only. */
export function computeStats(all: readonly StatsRow[]): PlayerStats {
  const people = all.filter((row) => !row.bot);
  const rows = people.filter((row) => (row.players ?? 2) <= 2);
  const groups = people.filter((row) => (row.players ?? 2) > 2);
  const modes = Object.fromEntries(
    Object.keys(PROFILES).map((mode) => [mode, record(rows.filter((row) => row.mode === mode))]),
  ) as PlayerStats['modes'];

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
  // A race counts no penalty points, so its hands stay out of their average.
  const scored = rows.filter((row) => !row.race);
  const strikes =
    rows.filter(
      (row) => !row.won && (row.endReason === 'timeout-forfeit' || row.endReason === 'abandon'),
    ).length + groups.filter((row) => row.summary.timeouts > 0).length;

  return {
    total: record(rows),
    bot: record(all.filter((row) => row.bot)),
    botLevels: Object.fromEntries(
      BOT_LEVELS.map((level) => [
        level,
        record(all.filter((row) => row.bot && (row.level ?? 'normal') === level)),
      ]),
    ) as PlayerStats['botLevels'],
    modes,
    group: record(groups),
    winRate: winRate(rows),
    streak,
    longestWinStreak,
    strikes,
    drops: sum((summary) => summary.drops),
    reconnects: sum((summary) => summary.reconnects),
    // Live games only: a turn of a relaxed game can take days.
    medianTurnMs: median(
      rows
        .filter((row) => !row.relaxed)
        .slice(-PACE_GAMES)
        .flatMap((row) => row.summary.turnMs),
    ),
    milestonesPerHand: ratio(
      sum((summary) => summary.milestones),
      hands,
    ),
    penaltyPerHand: ratio(
      scored.reduce((total, row) => total + row.summary.penalty, 0),
      scored.reduce((total, row) => total + row.summary.hands, 0),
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
