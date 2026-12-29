import { describe, expect, it } from 'vitest';
import { createDozenDeck, dozenColor } from './cards.js';
import { type DozenState, allDozenCardIds } from './state.js';
import { newDozenGame } from './table.js';

const upSlots = (state: DozenState, seat: number) =>
  state.players[seat]!.grid.flatMap((slot, index) => (slot?.up ? [index] : []));

const upSum = (state: DozenState, seat: number) =>
  state.players[seat]!.grid.reduce((sum, slot) => sum + (slot?.up ? slot.card.value : 0), 0);

describe('the deck of Blind Dozen', () => {
  it('has 144 cards: four of -2, ten of -1 and ten of each of 0 to 12', () => {
    const deck = createDozenDeck();
    const count = (value: number) => deck.filter((card) => card.value === value).length;
    expect(deck).toHaveLength(144);
    expect(new Set(deck.map((card) => card.id)).size).toBe(144);
    expect(count(-2)).toBe(4);
    for (let value = -1; value <= 12; value++) {
      expect(count(value)).toBe(10);
    }
  });

  it('marks the bands with the four colors', () => {
    expect([-2, 0, 1, 4, 5, 8, 9, 12].map(dozenColor)).toEqual([
      'teal',
      'teal',
      'amber',
      'amber',
      'violet',
      'violet',
      'coral',
      'coral',
    ]);
  });
});

describe('the deal of Blind Dozen', () => {
  it.each([2, 3, 4, 5, 6])('gives 12 cards each and opens the pile, %i players', (players) => {
    const state = newDozenGame('deal', { players });
    expect(state.players).toHaveLength(players);
    expect(state.players.every((player) => player.grid.filter(Boolean).length === 12)).toBe(true);
    expect(state.discardPile).toHaveLength(1);
    expect(state.drawPile).toHaveLength(144 - 12 * players - 1);
    expect(new Set(allDozenCardIds(state)).size).toBe(144);
    expect(state).toMatchObject({ step: 'choose', handNumber: 1, closer: null, drawn: null });
  });

  it('turns up two cards of each player in two different columns', () => {
    const slots = new Set<number>();
    for (let game = 0; game < 200; game++) {
      const state = newDozenGame(`up-${game}`, { players: 6 });
      for (let seat = 0; seat < 6; seat++) {
        const [first, second, ...more] = upSlots(state, seat);
        expect(more).toEqual([]);
        expect(first! % 4).not.toBe(second! % 4);
        slots.add(first!).add(second!);
      }
    }
    expect(slots.size).toBe(12);
  });

  it('lets the highest sum of the two start, a tie by lot', () => {
    const tied = new Set<boolean>();
    for (let game = 0; game < 400; game++) {
      const state = newDozenGame(`start-${game}`);
      const sums = [upSum(state, 0), upSum(state, 1)];
      expect(sums[state.current]).toBe(Math.max(...sums));
      expect(state.handStarter).toBe(state.current);
      if (sums[0] === sums[1]) {
        tied.add(state.current === 0);
      }
    }
    expect(tied.size).toBe(2);
  });

  it('refuses fewer than 2 and more than 6 players', () => {
    expect(() => newDozenGame('few', { players: 1 })).toThrow('2 to 6');
    expect(() => newDozenGame('many', { players: 7 })).toThrow('2 to 6');
  });
});
