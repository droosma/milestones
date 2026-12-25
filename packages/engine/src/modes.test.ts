import { describe, expect, it } from 'vitest';
import { MODE_IDS, maxPlayersOf, turnSecondsOf } from './index.js';

describe('modes', () => {
  it('lists the milestone modes and Pile-up', () => {
    expect(MODE_IDS).toEqual(['standard', 'express', 'flip', 'pileup']);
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
