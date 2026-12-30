import { describe, expect, it } from 'vitest';
import { type BotLevel } from '../../bot/level.js';
import { MIXED, type Spec, down, open, table } from '../test-helpers.js';
import { dozenViewFor } from '../view.js';
import { chooseDozenAction } from './index.js';

type Setup = Parameters<typeof table>[0];

const choose = (level: BotLevel, setup: Setup) =>
  chooseDozenAction(dozenViewFor(table(setup), 0), level);

const grid = (up: Record<number, number>): Spec[] =>
  MIXED.map((value, slot) => up[slot] ?? (`?${value}` as const));

const other = down(MIXED);

describe('the easy bot of Blind Dozen', () => {
  it('takes the discard only when it is 2 or less', () => {
    const grids = [grid({ 0: 12, 1: 11 }), other];
    expect(choose('easy', { grids, top: 2 })?.type).toBe('takeDiscard');
    expect(choose('easy', { grids, top: 3 })).toEqual({ type: 'draw' });
  });

  it('swaps with a card face down and forgets about columns', () => {
    const grids = [grid({ 0: 2, 4: 2 }), other];
    for (let handNumber = 1; handNumber <= 20; handNumber++) {
      const action = choose('easy', { grids, drawn: 2, handNumber });
      expect(action?.type).toBe('place');
      expect(action).not.toHaveProperty('slot', 0);
      expect(action).not.toHaveProperty('slot', 4);
    }
  });
});

describe('the normal bot of Blind Dozen', () => {
  it('swaps out its highest card face up when the new one is clearly lower', () => {
    const grids = [grid({ 0: 9, 1: 11 }), other];
    expect(choose('normal', { grids, drawn: 8 })).toEqual({ type: 'place', slot: 1 });
    expect(choose('normal', { grids, top: 3 })).toEqual({ type: 'takeDiscard', slot: 1 });
  });

  it('puts a card of 4 or less on a card face down when no card face up is much higher', () => {
    const grids = [grid({ 0: 5, 1: 6 }), other];
    const low = choose('normal', { grids, drawn: 4 });
    expect(low?.type).toBe('place');
    expect(low).not.toHaveProperty('slot', 0);
    expect(low).not.toHaveProperty('slot', 1);
    expect(choose('normal', { grids, drawn: 5 })?.type).toBe('flip');
    expect(choose('normal', { grids, top: 5 })).toEqual({ type: 'draw' });
  });

  it('counts a card face down as its average', () => {
    const grids = [grid({ 0: 2, 1: 3 }), other];
    const action = choose('normal', { grids, drawn: 4, closer: 1, lastTurns: [0] });
    expect(action).toEqual({ type: 'place', slot: 2 });
    expect(choose('normal', { grids, drawn: 7, closer: 1, lastTurns: [0] })?.type).toBe('flip');
  });

  it('completes a column when it can', () => {
    const grids = [grid({ 2: 6, 6: 6, 1: 12 }), other];
    expect(choose('normal', { grids, drawn: 6 })).toEqual({ type: 'place', slot: 10 });
    expect(choose('normal', { grids, top: 6 })).toEqual({ type: 'takeDiscard', slot: 10 });
  });
});

describe('the hard bot of Blind Dozen', () => {
  it('plans a column with two equal cards', () => {
    const grids = [grid({ 1: 12, 2: 8, 6: 11 }), other];
    expect(choose('hard', { grids, drawn: 8 })).toEqual({ type: 'place', slot: 6 });
    expect(choose('normal', { grids, drawn: 8 })).toEqual({ type: 'place', slot: 1 });
  });

  it('does not discard what the next player needs for a column', () => {
    const own = grid({ 0: 5, 1: 5 });
    expect(choose('hard', { grids: [own, grid({ 0: 1 })], drawn: 9 })?.type).toBe('flip');
    const action = choose('hard', { grids: [own, grid({ 0: 9, 4: 9 })], drawn: 9 });
    expect(action?.type).toBe('place');
  });

  it('does not block a player who has no turn left', () => {
    const grids = [grid({ 0: 5, 1: 5 }), grid({ 0: 9, 4: 9, 8: 3 })];
    const action = choose('hard', { grids, drawn: 9, closer: 1, lastTurns: [0] });
    expect(action?.type).toBe('flip');
  });

  it('keeps a card face up that the next player needs for a column', () => {
    const own = grid({ 0: 9, 1: 8 });
    expect(choose('hard', { grids: [own, other], drawn: 1 })).toEqual({ type: 'place', slot: 0 });
    const action = choose('hard', { grids: [own, grid({ 0: 9, 4: 9 })], drawn: 1 });
    expect(action).toEqual({ type: 'place', slot: 1 });
  });

  it('turns up a card in a column with a pair', () => {
    const grids = [grid({ 2: 6, 6: 6 }), other];
    for (let handNumber = 1; handNumber <= 20; handNumber++) {
      const action = choose('hard', { grids, drawn: 12, handNumber });
      expect(action).toEqual({ type: 'flip', slot: 10 });
    }
  });

  it('closes behind another player when each other swap costs too much', () => {
    const own = [-1, -1, null, null, null, null, null, null, null, null, null, '?5'] as const;
    const grids = [[...own], Array<null>(12).fill(null)];
    expect(choose('hard', { grids, drawn: 11 })?.type).toBe('place');
    expect(choose('hard', { grids, drawn: 12 })).toEqual({ type: 'flip', slot: 11 });
  });

  it('takes the card that completes a column on a card face down', () => {
    const grids = [grid({ 0: 1, 4: 1 }), other];
    expect(choose('hard', { grids, top: 1 })).toEqual({ type: 'takeDiscard', slot: 8 });
  });

  it('closes when its expected total is below what the others show', () => {
    const own = open(Array(12).fill(1) as number[], 11).map((spec, slot) => (slot < 4 ? 2 : spec));
    const grids = [own, other];
    expect(choose('hard', { grids, drawn: 0 })).toEqual({ type: 'place', slot: 11 });
  });

  it('does not close while another player shows less', () => {
    const own = open([9, 9, 9, 9, 10, 10, 10, 10, 8, 8, 8, 1], 11);
    const grids = [own, open([0, 0, 0, 0, 0, 0, 0, 0, -1, -1, -1, -1])];
    const action = choose('hard', { grids, drawn: 3 });
    expect(action?.type).toBe('place');
    expect(action).not.toHaveProperty('slot', 11);
  });
});

describe('the bot of Blind Dozen', () => {
  it('waits when it is not on turn or the game is over', () => {
    const grids = [grid({ 0: 1 }), other];
    expect(chooseDozenAction(dozenViewFor(table({ grids }), 1))).toBeNull();
    expect(choose('normal', { grids, status: 'finished' })).toBeNull();
  });
});
