import { describe, expect, it } from 'vitest';

import type { PlayerStats } from '@milestones/protocol';
import { type StatsRow, computeStats } from '../src/stats.js';

type Game = Partial<Omit<StatsRow, 'summary'>> & Partial<StatsRow['summary']>;

/** A lost standard game in which nothing happened, changed by `changes`. */
function game(changes: Game = {}): StatsRow {
  const {
    mode = 'standard',
    won = false,
    endReason = 'completed',
    startedFirst = false,
    ...summary
  } = changes;
  return {
    mode,
    won,
    endReason,
    startedFirst,
    bot: false,
    summary: {
      hands: 0,
      milestones: 0,
      penalty: 0,
      hits: 0,
      blocksPlayed: 0,
      blocksReceived: 0,
      timeouts: 0,
      drops: 0,
      reconnects: 0,
      turnMs: [],
      ...summary,
    },
  };
}

const win = game({ won: true });
const loss = game();

type Case<Field extends keyof PlayerStats> = [string, StatsRow[], PlayerStats[Field]];

/** One table of games and hand-written values for one field. */
function field<Field extends keyof PlayerStats>(name: Field, cases: Case<Field>[]) {
  describe(name, () => {
    it.each(cases)('%s', (_, rows, expected) => {
      expect(computeStats(rows)[name]).toEqual(expected);
    });
  });
}

describe('computeStats', () => {
  it('has only zeros and nulls without games', () => {
    const none = { games: 0, wins: 0, losses: 0 };
    expect(computeStats([])).toEqual({
      total: none,
      bot: none,
      botLevels: { easy: none, normal: none, hard: none },
      group: none,
      modes: { standard: none, express: none, flip: none },
      winRate: null,
      streak: null,
      longestWinStreak: 0,
      strikes: 0,
      drops: 0,
      reconnects: 0,
      medianTurnMs: null,
      milestonesPerHand: null,
      penaltyPerHand: null,
      hitsPerGame: null,
      blocksPlayed: 0,
      blocksReceived: 0,
      winRateStarting: null,
      winRateSecond: null,
    });
  });

  field('total', [
    [
      'counts a game not won as a loss, whatever the end reason',
      [win, loss, game({ endReason: 'resign' }), game({ endReason: 'abandon' })],
      { games: 4, wins: 1, losses: 3 },
    ],
  ]);

  field('modes', [
    [
      'keeps the modes apart',
      [
        win,
        game({ mode: 'express' }),
        game({ mode: 'express', won: true }),
        game({ mode: 'express' }),
      ],
      {
        standard: { games: 1, wins: 1, losses: 0 },
        express: { games: 3, wins: 1, losses: 2 },
        flip: { games: 0, wins: 0, losses: 0 },
      },
    ],
  ]);

  field('winRate', [
    ['is the fraction of games won', [win, loss, loss, loss], 0.25],
    ['is 0 without a win', [loss], 0],
  ]);

  field('streak', [
    ['counts the latest wins', [loss, win, win], { won: true, length: 2 }],
    ['changes sides', [win, win, win, loss], { won: false, length: 1 }],
    ['counts the latest losses', [win, loss, loss], { won: false, length: 2 }],
  ]);

  field('longestWinStreak', [
    ['keeps an earlier streak', [win, win, win, loss, win], 3],
    ['takes the current streak', [win, loss, win, win], 2],
    ['is 0 without a win', [loss, loss], 0],
  ]);

  field('strikes', [
    [
      'counts the lost games that were abandoned or forfeited by the time',
      [
        game({ endReason: 'abandon' }),
        game({ endReason: 'abandon', won: true }),
        game({ endReason: 'timeout-forfeit' }),
        game({ endReason: 'timeout-forfeit', won: true }),
        game({ endReason: 'resign' }),
      ],
      2,
    ],
  ]);

  field('drops', [['adds up the games', [game({ drops: 2 }), game({ drops: 3 })], 5]]);

  field('reconnects', [
    ['adds up the games', [game({ reconnects: 1 }), game({ reconnects: 3 })], 4],
  ]);

  it('leaves relaxed games out of the median turn time only', () => {
    const live = game({ turnMs: [1000] });
    const relaxed = { ...game({ turnMs: [90_000_000] }), relaxed: true };

    expect(computeStats([live, relaxed])).toMatchObject({
      medianTurnMs: 1000,
      total: { games: 2 },
    });
  });

  field('medianTurnMs', [
    [
      'takes the middle of an odd number of turns',
      [game({ turnMs: [9000, 1000] }), game({ turnMs: [2000] })],
      2000,
    ],
    [
      'takes the mean of the two middle turns of an even number',
      [game({ turnMs: [9000, 1000] }), game({ turnMs: [2000, 5000] })],
      3500,
    ],
    ['is null without a turn', [loss], null],
    [
      'drops the oldest of 21 games',
      [
        game({ turnMs: [90_000, 90_000, 90_000] }),
        ...Array.from({ length: 10 }, () => game({ turnMs: [1000] })),
        ...Array.from({ length: 10 }, () => game({ turnMs: [3000] })),
      ],
      2000,
    ],
  ]);

  field('milestonesPerHand', [
    [
      'divides the totals',
      [game({ hands: 1, milestones: 1 }), game({ hands: 3, milestones: 1 })],
      0.5,
    ],
    ['is null without a finished hand', [loss, win], null],
  ]);

  field('penaltyPerHand', [
    ['divides the totals', [game({ hands: 1, penalty: 50 }), game({ hands: 4, penalty: 25 })], 15],
    ['is null without a finished hand', [loss, win], null],
    [
      'leaves races out',
      [game({ hands: 1, penalty: 50 }), { ...game({ hands: 9 }), race: true }],
      50,
    ],
  ]);

  field('hitsPerGame', [
    ['divides by the games', [game({ hits: 5 }), loss], 2.5],
    ['counts games without a finished hand', [game({ hits: 1 }), game({ hits: 2 })], 1.5],
  ]);

  field('blocksPlayed', [
    ['adds up the games', [game({ blocksPlayed: 2 }), game({ blocksPlayed: 1 })], 3],
  ]);

  field('blocksReceived', [
    ['adds up the games', [game({ blocksReceived: 4 }), game({ blocksReceived: 2 })], 6],
  ]);

  const starts = [
    game({ startedFirst: true, won: true }),
    game({ startedFirst: true, won: true }),
    game({ startedFirst: true, won: true }),
    game({ startedFirst: true }),
    win,
    loss,
  ];

  field('winRateStarting', [
    ['covers the games that the player started', starts, 0.75],
    ['is null when the player never started', [win, loss], null],
  ]);

  field('winRateSecond', [
    ['covers the games that the opponent started', starts, 0.5],
    ['is null when the player always started', [game({ startedFirst: true })], null],
  ]);
});
