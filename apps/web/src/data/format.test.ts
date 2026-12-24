import { describe, expect, it } from 'vitest';

import {
  formatEndedAt,
  formatPenalty,
  formatPerHand,
  formatRate,
  formatReconnects,
  formatStreak,
  formatTurnTime,
  formatTimeLeft,
  linkTitle,
} from './format';

describe('the formats of the stats', () => {
  it.each([
    ['a win rate', formatRate(0.583), '58%'],
    ['a zero win rate', formatRate(0), '0%'],
    ['no win rate', formatRate(null), '–'],
    ['a won streak', formatStreak({ won: true, length: 3 }), 'W3'],
    ['a lost streak', formatStreak({ won: false, length: 2 }), 'L2'],
    ['no streak', formatStreak(null), '–'],
    ['a turn time', formatTurnTime(6420), '6.4 s'],
    ['a zero turn time', formatTurnTime(0), '0.0 s'],
    ['no turn time', formatTurnTime(null), '–'],
    ['milestones per hand', formatPerHand(0.618), '0.62'],
    ['zero milestones per hand', formatPerHand(0), '0.00'],
    ['no milestones per hand', formatPerHand(null), '–'],
    ['a penalty per hand', formatPenalty(18.2), '18 pts'],
    ['a zero penalty', formatPenalty(0), '0 pts'],
    ['no penalty', formatPenalty(null), '–'],
    ['reconnects', formatReconnects(4, 5), '4 of 5'],
    ['no drops', formatReconnects(0, 0), '0 of 0'],
  ])('shows %s', (_, shown, expected) => {
    expect(shown).toBe(expected);
  });
});

describe('formatEndedAt', () => {
  // Local times, so that the calendar days are the same in every time zone.
  const now = new Date(2026, 11, 23, 9, 0).getTime();
  const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).getTime();

  it.each([
    ['today', now],
    ['today', at(23, 0)],
    ['today', at(24)], // a clock that runs behind
    ['yesterday', at(22, 23)],
    ['2 days ago', at(21)],
    ['5 days ago', at(18)],
    ['6 days ago', at(17)],
    ['16 Dec 2026', at(16)],
  ])('shows %s', (expected, endedAt) => {
    expect(formatEndedAt(endedAt, now)).toBe(expected);
  });
});

describe('the texts of a friend link', () => {
  const HOUR = 60 * 60 * 1000;

  it.each([
    [7 * 24 * HOUR, '7 days left'],
    [7 * 24 * HOUR - 1000, '7 days left'],
    [6 * 24 * HOUR + 1, '6 days left'],
    [48 * HOUR, '2 days left'],
    [24 * HOUR, '1 day left'],
    [24 * HOUR - 1, '23 hours left'],
    [5.5 * HOUR, '5 hours left'],
    [HOUR, '1 hour left'],
    [HOUR - 1, 'less than an hour left'],
  ])('says the time left of %i ms', (ms, text) => {
    expect(formatTimeLeft(ms)).toBe(text);
  });

  it('calls a link without a name after its day', () => {
    expect(linkTitle(null, new Date(2026, 11, 24, 12).getTime())).toBe('Link of 24 December');
    expect(linkTitle('Team', 0)).toBe('Team');
  });
});
