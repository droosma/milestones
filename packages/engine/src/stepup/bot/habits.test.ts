import { describe, expect, it } from 'vitest';
import { type BotLevel } from '../../bot/level.js';
import { inHand, table } from '../test-helpers.js';
import { stepupViewFor } from '../view.js';
import { chooseStepupAction } from './index.js';

type Setup = Parameters<typeof table>[0];

function choose(level: BotLevel, setup: Setup) {
  const state = table(setup);
  const action = chooseStepupAction(stepupViewFor(state, 0), level);
  return { state, action };
}

const own = (onto: number) => ({ type: 'build', from: { kind: 'own' }, onto });
const held = (state: ReturnType<typeof table>, name: number | 'W', onto: number) => ({
  type: 'build',
  from: { kind: 'hand', cardId: inHand(state, name) },
  onto,
});
const discarded = (pile: number, onto: number) => ({
  type: 'build',
  from: { kind: 'discard', pile },
  onto,
});

describe('the easy bot of Step-up', () => {
  it('plays the own pile when it fits', () => {
    const { action } = choose('easy', { seats: [{ hand: [1], pile: [1, 9] }, {}] });
    expect(action).toEqual(own(0));
  });

  it('else plays the first card of the hand that fits, also when that leads nowhere', () => {
    const { state, action } = choose('easy', { seats: [{ hand: [7, 1, 2] }, {}] });
    expect(action).toEqual(held(state, 1, 0));
  });

  it('does not look at its discard piles while it holds cards', () => {
    const { action } = choose('easy', { seats: [{ hand: [7], discards: [[1]] }, {}] });
    expect(action?.type).toBe('endTurn');
  });

  it('discards a random-looking card on a random-looking pile', () => {
    const chosen = new Set<string>();
    const piles = new Set<number>();
    for (let count = 1; count <= 20; count++) {
      const draw = Array<number>(count % 4).fill(5);
      const seats = [{ hand: [7, 8, 10] }, { pile: Array<number>(1 + (count % 3)).fill(3) }];
      const { action } = choose('easy', { seats, draw });
      expect(action?.type).toBe('endTurn');
      if (action?.type === 'endTurn') {
        chosen.add(`${action.cardId}`);
        piles.add(action.pile);
      }
    }
    expect(chosen.size).toBeGreaterThan(1);
    expect(piles.size).toBeGreaterThan(1);
  });
});

describe('the normal bot of Step-up', () => {
  it('plays the own pile before any other card', () => {
    const { action } = choose('normal', { seats: [{ hand: [1, 2], pile: [1, 9] }, {}] });
    expect(action).toEqual(own(0));
  });

  it('plays cards that lead to the own pile', () => {
    const seats = [{ hand: [1, 7], pile: [3, 9], discards: [[], [2]] }, {}];
    const { state, action } = choose('normal', { seats });
    expect(action).toEqual(held(state, 1, 0));
  });

  it('keeps cards that lead nowhere', () => {
    const { action } = choose('normal', { seats: [{ hand: [1, 7] }, {}] });
    expect(action?.type).toBe('endTurn');
  });

  it('plays cards that empty the hand', () => {
    const { state, action } = choose('normal', { seats: [{ hand: [2, 1] }, {}] });
    expect(action).toEqual(held(state, 1, 0));
  });

  it('spends a wild card for the own pile', () => {
    const seats = [{ hand: ['W' as const, 7], pile: [2, 9] }, {}];
    const { state, action } = choose('normal', { seats });
    expect(action).toEqual(held(state, 'W', 0));
  });

  it('keeps a wild card when the own pile cannot be reached', () => {
    const { state, action } = choose('normal', { seats: [{ hand: ['W', 1] }, {}] });
    expect(action).toMatchObject({ type: 'endTurn', cardId: inHand(state, 1) });
  });

  it('discards a number on the same number', () => {
    const seats = [{ hand: [10, 7], discards: [[11], [7]] }, {}];
    const { state, action } = choose('normal', { seats });
    expect(action).toEqual({ type: 'endTurn', cardId: inHand(state, 7), pile: 1 });
  });

  it('else discards in falling order', () => {
    const seats = [{ hand: [6], discards: [[3], [12], [7], [9]] }, {}];
    expect(choose('normal', { seats }).action).toMatchObject({ pile: 2 });
  });

  it('starts an empty pile with its highest card', () => {
    const seats = [{ hand: [4, 10, 'W' as const], building: [], discards: [[2], [2], [2]] }, {}];
    const { state, action } = choose('normal', { seats });
    expect(action).toEqual({ type: 'endTurn', cardId: inHand(state, 10), pile: 3 });
  });

  it('plays from a discard pile when its hand is empty and nothing is left to draw', () => {
    const { action } = choose('normal', { seats: [{ discards: [['W'], [1]] }, {}] });
    expect(action).toEqual(discarded(1, 0));
  });

  it('ends the turn when its hand is empty and nothing fits', () => {
    const { action } = choose('normal', { seats: [{ discards: [[5]] }, {}] });
    expect(action).toEqual({ type: 'endTurnEmpty' });
  });
});

describe('the hard bot of Step-up', () => {
  const uncover: Setup = {
    seats: [{ hand: [2, 7], pile: [4, 9], discards: [[3, 2]] }, {}],
    building: [1],
  };

  it('finds a row that uses the right copy of a number', () => {
    expect(choose('hard', uncover).action).toEqual(discarded(0, 0));
    expect(choose('normal', uncover).action?.type).toBe('endTurn');
  });

  it('finds a row that starts a new pile after a full one', () => {
    const setup: Setup = {
      seats: [{ hand: [12, 1, 7], pile: [2, 9] }, {}],
      building: [11, 11, 11, 11],
    };
    const { state, action } = choose('hard', setup);
    expect(action).toEqual(held(state, 12, 0));
    expect(choose('normal', setup).action?.type).toBe('endTurn');
  });

  it('uses as few wild cards as it can', () => {
    const seats = [{ hand: ['W' as const, 1], pile: [2, 9] }, {}];
    const { state, action } = choose('hard', { seats });
    expect(action).toEqual(held(state, 1, 0));
  });

  it('raises a pile that is one below the top card of the next player', () => {
    const setup: Setup = { seats: [{ hand: [5, 9] }, { pile: [5, 9] }], building: [4] };
    const { state, action } = choose('hard', setup);
    expect(action).toEqual(held(state, 5, 0));
    expect(choose('normal', setup).action?.type).toBe('endTurn');
  });

  it('keeps its cards when it cannot raise every such pile', () => {
    const setup: Setup = { seats: [{ hand: [5, 9] }, { pile: [5, 9] }], building: [4, 4] };
    expect(choose('hard', setup).action?.type).toBe('endTurn');
  });

  it('puts the own card where the next player cannot follow', () => {
    const setup: Setup = {
      seats: [{ pile: ['W', 9] }, { pile: [5, 9] }],
      building: [3, 6],
    };
    expect(choose('hard', setup).action).toEqual(own(1));
  });
});

describe('the bot of Step-up out of turn', () => {
  it('has no move', () => {
    const view = stepupViewFor(table({ seats: [{}, {}] }), 1);
    expect(chooseStepupAction(view)).toBeNull();
  });
});

describe('the search limit of the hard bot of Step-up', () => {
  it('still takes the row of normal when the limit stops the search first', () => {
    const run = (from: number, to: number) =>
      Array.from({ length: from - to + 1 }, (_, step) => from - step);
    const seats = [
      {
        hand: ['W' as const],
        pile: [12, 9],
        discards: [run(9, 5), run(6, 2), run(7, 3), run(5, 1)],
      },
      {},
    ];
    const { state, action } = choose('hard', { seats, building: [0, 4, 10, 2] });
    expect(action).toEqual(held(state, 'W', 2));
  });
});
