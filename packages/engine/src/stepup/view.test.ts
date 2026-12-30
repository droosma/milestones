import { describe, expect, it } from 'vitest';
import { table } from './test-helpers.js';
import { stepupViewFor } from './view.js';

describe('the view of Step-up', () => {
  const state = table({
    seats: [
      { hand: [1, 5], pile: [7, 8], discards: [[2, 3]] },
      { hand: [6], pile: [9, 10, 11] },
    ],
    building: [2],
  });

  it('shows the own hand, the open cards and the counts', () => {
    const view = stepupViewFor(state, 0);
    expect(view.hand).toEqual(state.players[0]!.hand);
    expect(view.players[1]).toMatchObject({ handCount: 1, pileCount: 3, pileTop: { value: 9 } });
    expect(view.players[0]!.discards[0]).toEqual(state.players[0]!.discards[0]);
    expect(view.building.map((pile) => pile.number)).toEqual([2, 0, 0, 0]);
    expect(view.drawCount).toBe(state.drawPile.length);
    expect(view.asideCount).toBe(state.aside.length);
  });

  it('says which cards fit where, for the player on turn only', () => {
    const [one] = state.players[0]!.hand;
    const top = state.players[0]!.discards[0]!.at(-1)!;
    expect(top).toMatchObject({ value: 3 });
    expect(stepupViewFor(state, 0).fits).toEqual([
      { from: { kind: 'hand', cardId: one!.id }, onto: 1 },
      { from: { kind: 'hand', cardId: one!.id }, onto: 2 },
      { from: { kind: 'hand', cardId: one!.id }, onto: 3 },
      { from: { kind: 'discard', pile: 0 }, onto: 0 },
    ]);
    expect(stepupViewFor(state, 1).fits).toEqual([]);
  });

  it('holds no other hand and no card of a pile face down', () => {
    const text = JSON.stringify(stepupViewFor(state, 0));
    const hidden = [
      ...state.players[1]!.hand,
      ...state.players[0]!.pile.slice(0, -1),
      ...state.players[1]!.pile.slice(0, -1),
      ...state.drawPile,
      ...state.aside,
    ];
    for (const card of hidden) {
      expect(text).not.toContain(`"id":${card.id},`);
    }
  });
});
