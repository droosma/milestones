// How the screens show the numbers of the stats and the games. All pure.

import type { PlayerStats } from '@milestones/protocol';

/** What a number shows when there is nothing to show. */
const NONE = '–';

const orNone = (value: number | null, show: (value: number) => string) =>
  value === null ? NONE : show(value);

export const formatRate = (rate: number | null) =>
  orNone(rate, (value) => `${Math.round(value * 100)}%`);

export const formatStreak = (streak: PlayerStats['streak']) =>
  streak === null ? NONE : `${streak.won ? 'W' : 'L'}${streak.length}`;

export const formatTurnTime = (ms: number | null) =>
  orNone(ms, (value) => `${(value / 1000).toFixed(1)} s`);

export const formatPerHand = (count: number | null) => orNone(count, (value) => value.toFixed(2));

export const formatPenalty = (points: number | null) =>
  orNone(points, (value) => `${Math.round(value)} pts`);

export const formatReconnects = (reconnects: number, drops: number) => `${reconnects} of ${drops}`;

/** From this many days ago, a game shows its date. */
const DATE_FROM_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The calendar day of `at` in the local time zone, as a count of days. */
function localDay(at: number): number {
  const date = new Date(at);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
}

const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function formatEndedAt(endedAt: number, now: number): string {
  const days = localDay(now) - localDay(endedAt);
  // A clock that runs behind the server's can put the end in the future.
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return days < DATE_FROM_DAYS ? `${days} days ago` : date.format(endedAt);
}

/** How a game that ended because a player did not respond reads to you, with the
 *  strike it gave (DESIGN.md 6). `opponent` names the other player. */
export const strikeText = (won: boolean, opponent: string): string =>
  won
    ? `${opponent} did not respond. ${opponent} gets a strike.`
    : 'You did not respond in time. You get a strike.';

const HOUR_MS = 60 * 60 * 1000;
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** The time a friend link still works. The days count from the hours rounded up,
 *  so that a link of just now has 7 days. */
export function formatTimeLeft(ms: number): string {
  if (ms < HOUR_MS) return 'less than an hour left';
  if (ms < DAY_MS) return `${count(Math.floor(ms / HOUR_MS), 'hour')} left`;
  return `${count(Math.floor(Math.ceil(ms / HOUR_MS) / 24), 'day')} left`;
}

export const formatJoins = (joins: number) => `${count(joins, 'friend')} joined`;

const dayAndMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' });

/** What a friend link without a name is called. */
export const linkTitle = (name: string | null, madeAt: number): string =>
  name ?? `Link of ${dayAndMonth.format(madeAt)}`;
