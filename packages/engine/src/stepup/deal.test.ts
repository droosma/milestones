import { describe, expect, it } from 'vitest';
import { COLORS } from '../cards.js';
import { createStepupDeck } from './cards.js';
import { allStepupCardIds } from './state.js';
import { newStepupGame } from './table.js';

describe('the deck of Step-up', () => {
  it('has three of each number in each color and 16 wild cards', () => {
    const deck = createStepupDeck();
    expect(deck).toHaveLength(160);
    expect(deck.filter((card) => card.kind === 'wild')).toHaveLength(16);
    for (const color of COLORS) {
      for (let value = 1; value <= 12; value++) {
        const same = deck.filter(
          (card) => card.kind === 'number' && card.color === color && card.value === value,
        );
        expect(same).toHaveLength(3);
      }
    }
    expect(new Set(deck.map((card) => card.id)).size).toBe(160);
  });
});

describe('the deal of Step-up', () => {
  it.each([
    [2, 20],
    [3, 20],
    [4, 20],
    [5, 15],
    [6, 15],
  ])('gives each of %i players an own pile of %i cards', (players, size) => {
    const state = newStepupGame('deal', { players });
    expect(state.players.map((player) => player.pile.length)).toEqual(Array(players).fill(size));
    expect(state.players[state.current]!.hand).toHaveLength(5);
    expect(state.players.filter((player) => player.hand.length === 0)).toHaveLength(players - 1);
    expect(state.drawPile).toHaveLength(160 - players * size - 5);
    expect(state.building).toEqual([[], [], [], []]);
    expect(state.players[0]!.discards).toEqual([[], [], [], []]);
    expect(allStepupCardIds(state)).toHaveLength(160);
  });

  it.each([2, 6])('gives own piles of 10 cards in a race of %i players', (players) => {
    const state = newStepupGame('race', { players, race: true });
    expect(state.race).toBe(true);
    expect(state.players.map((player) => player.pile.length)).toEqual(Array(players).fill(10));
  });

  it('draws the first player by lot', () => {
    const starters = new Set(
      Array.from({ length: 40 }, (_, game) => newStepupGame(`lot-${game}`, { players: 3 }).current),
    );
    expect([...starters].sort()).toEqual([0, 1, 2]);
  });

  it.each([1, 7, 2.5])('refuses %d players', (players) => {
    expect(() => newStepupGame('bad', { players })).toThrow('a stepup game has 2 to 6 players');
  });
});
