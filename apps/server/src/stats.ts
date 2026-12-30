// The stats of one player, all derived from the saved games (DESIGN.md
// section 9). Pure: no I/O.

import { BOT_LEVELS, type BotLevel, MODE_IDS, type ModeId } from '@milestones/engine';
import type { PlayerStats, SeatSummary } from '@milestones/protocol';

import { serverGameOf } from './play.js';

type Summed = Exclude<keyof SeatSummary, 'turnMs' | 'timeouts'>;

export type StatsTotal = Record<Summed, number> & {
  mode: ModeId;
  won: boolean;
  bot: boolean;
  level: BotLevel | null;
  race: boolean;
  grouped: boolean;
  startedFirst: boolean;
  games: number;
  forfeits: number;
  timedOut: number;
};

export type StatsCounts = {
  totals: StatsTotal[];
  streak: PlayerStats['streak'];
  longestWinStreak: number;
  turnMs: number[];
};

type Total = (row: StatsTotal) => number;

const sum = (rows: readonly StatsTotal[], of: Total) =>
  rows.reduce((total, row) => total + of(row), 0);

const ratio = (part: number, whole: number) => (whole === 0 ? null : part / whole);

function record(rows: readonly StatsTotal[]): PlayerStats['total'] {
  const games = sum(rows, (row) => row.games);
  const wins = sum(rows, (row) => (row.won ? row.games : 0));
  return { games, wins, losses: games - wins };
}

function winRate(rows: readonly StatsTotal[]) {
  const { games, wins } = record(rows);
  return ratio(wins, games);
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** The games against the bot count in `bot` only, and those of three and more
 *  players in `group` and, for a strike, in `strikes` only. */
export function statsOf({ totals, streak, longestWinStreak, turnMs }: StatsCounts): PlayerStats {
  const bots = totals.filter((row) => row.bot);
  const rows = totals.filter((row) => !row.bot && !row.grouped);
  const groups = totals.filter((row) => !row.bot && row.grouped);
  const modes = Object.fromEntries(
    MODE_IDS.map((mode) => [mode, record(rows.filter((row) => row.mode === mode))]),
  ) as PlayerStats['modes'];
  for (const mode of ['dozen', 'stepup'] as const) {
    if (modes[mode].games === 0) {
      delete (modes as Partial<PlayerStats['modes']>)[mode];
    }
  }
  const total = record(rows);
  // A game without milestones, penalty points and hits stays out of their
  // averages.
  const melded = rows.filter((row) => serverGameOf(row.mode).countsMilestones);
  const hands = sum(melded, (row) => row.hands);
  // A race counts no penalty points, so its hands stay out of their average.
  const scored = melded.filter((row) => !row.race);

  return {
    total,
    bot: record(bots),
    botLevels: Object.fromEntries(
      BOT_LEVELS.map((level) => [level, record(bots.filter((row) => row.level === level))]),
    ) as PlayerStats['botLevels'],
    modes,
    group: record(groups),
    winRate: winRate(rows),
    streak,
    longestWinStreak,
    strikes: sum(rows, (row) => (row.won ? 0 : row.forfeits)) + sum(groups, (row) => row.timedOut),
    drops: sum(rows, (row) => row.drops),
    reconnects: sum(rows, (row) => row.reconnects),
    // Live games only: a turn of a relaxed game can take days.
    medianTurnMs: median(turnMs),
    milestonesPerHand: ratio(
      sum(melded, (row) => row.milestones),
      hands,
    ),
    penaltyPerHand: ratio(
      sum(scored, (row) => row.penalty),
      sum(scored, (row) => row.hands),
    ),
    hitsPerGame: ratio(
      sum(melded, (row) => row.hits),
      record(melded).games,
    ),
    blocksPlayed: sum(rows, (row) => row.blocksPlayed),
    blocksReceived: sum(rows, (row) => row.blocksReceived),
    winRateStarting: winRate(rows.filter((row) => row.startedFirst)),
    winRateSecond: winRate(rows.filter((row) => !row.startedFirst)),
  };
}
