import { describe, expect, it } from 'vitest';
import { GAMES, MODE_IDS, gameOf, maxPlayersOf, turnSecondsOf } from './index.js';

describe('modes', () => {
  it('lists the milestone modes, Pile-up, Blind Dozen and Step-up', () => {
    expect(MODE_IDS).toEqual(['standard', 'express', 'flip', 'pileup', 'dozen', 'stepup']);
  });

  it('lists the games in order, each with its versions', () => {
    expect(GAMES).toEqual([
      { id: 'milestones', modes: ['express', 'flip', 'standard'] },
      { id: 'pileup', modes: ['pileup'] },
      { id: 'dozen', modes: ['dozen'], unreleased: true },
      { id: 'stepup', modes: ['stepup'], unreleased: true },
    ]);
  });

  it.each(MODE_IDS)('%s belongs to exactly one game', (mode) => {
    const games = GAMES.filter((game) => game.modes.includes(mode));
    expect(games).toHaveLength(1);
    expect(gameOf(mode)).toBe(games[0]);
  });

  it.each([
    ['standard', 6],
    ['express', 3],
    ['flip', 6],
    ['pileup', 6],
  ] as const)('%s takes %i players and 60 seconds a turn', (mode, players) => {
    expect(maxPlayersOf(mode)).toBe(players);
    expect(turnSecondsOf(mode)).toBe(60);
  });
});
