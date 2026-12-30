import { describe, expect, it } from 'vitest';
import { applyDozenAction } from './actions.js';
import { MIXED, apply, down, open, table, top, values } from './test-helpers.js';

const two = () => [down(MIXED), down(MIXED)];

describe('a turn of Blind Dozen', () => {
  it.each([
    ['face down', down(MIXED)],
    ['face up', open(MIXED)],
  ])('swaps the top of the discard pile with a card %s', (_, grid) => {
    const before = table({ grids: [[...grid.slice(0, 11), '?12'], down(MIXED)], top: -2 });
    const { state, events } = apply(before, { type: 'takeDiscard', slot: 2 });
    expect(values(state, 0)[2]).toBe(-2);
    expect(state.players[0]!.grid[2]!.up).toBe(true);
    expect(top(state)).toBe(3);
    expect(state.current).toBe(1);
    expect(events.map((event) => event.type)).toEqual(['swapped', 'turnEnded']);
    expect(events.at(-1)).toEqual({ type: 'turnEnded', player: 0 });
  });

  it('draws a card that is then held', () => {
    const { state, events } = apply(table({ grids: two(), draw: [7] }), { type: 'draw' });
    expect(state).toMatchObject({ step: 'drawn', current: 0 });
    expect(state.drawn!.value).toBe(7);
    expect(events).toEqual([{ type: 'drew', player: 0, source: 'pile', cardId: state.drawn!.id }]);
  });

  it('swaps the drawn card with any own card', () => {
    const { state, events } = apply(table({ grids: two(), drawn: -1 }), {
      type: 'place',
      slot: 11,
    });
    expect(values(state, 0)[11]).toBe(-1);
    expect(top(state)).toBe(12);
    expect(state).toMatchObject({ drawn: null, step: 'choose', current: 1 });
    expect(events.map((event) => event.type)).toEqual(['swapped', 'turnEnded']);
  });

  it('discards the drawn card and turns one card up', () => {
    const { state, events } = apply(table({ grids: two(), drawn: 9 }), { type: 'flip', slot: 4 });
    expect(values(state, 0)[4]).toBe(5);
    expect(state.players[0]!.grid[4]!.up).toBe(true);
    expect(top(state)).toBe(9);
    expect(events.map((event) => event.type)).toEqual(['turnedUp', 'turnEnded']);
  });

  it('refuses moves that the step does not take', () => {
    const choose = table({ grids: two() });
    const drawn = table({ grids: two(), drawn: 1 });
    const error = (state: typeof choose, action: Parameters<typeof applyDozenAction>[2]) =>
      applyDozenAction(state, 0, action);
    expect(error(choose, { type: 'place', slot: 0 })).toEqual({ ok: false, error: 'wrong-step' });
    expect(error(choose, { type: 'flip', slot: 0 })).toEqual({ ok: false, error: 'wrong-step' });
    expect(error(drawn, { type: 'draw' })).toEqual({ ok: false, error: 'wrong-step' });
    expect(error(drawn, { type: 'takeDiscard', slot: 0 })).toEqual({
      ok: false,
      error: 'wrong-step',
    });
    expect(applyDozenAction(choose, 1, { type: 'draw' })).toEqual({
      ok: false,
      error: 'not-your-turn',
    });
  });

  it('refuses a slot that is gone, outside the grid or already up', () => {
    const grids = [[null, 2, ...down(MIXED).slice(2)], down(MIXED)];
    const choose = table({ grids });
    const drawn = table({ grids, drawn: 1 });
    expect(applyDozenAction(choose, 0, { type: 'takeDiscard', slot: 0 })).toEqual({
      ok: false,
      error: 'slot-gone',
    });
    for (const type of ['place', 'flip'] as const) {
      expect(applyDozenAction(drawn, 0, { type, slot: 0 })).toEqual({
        ok: false,
        error: 'slot-gone',
      });
      for (const slot of [-1, 12, 1.5]) {
        expect(applyDozenAction(drawn, 0, { type, slot })).toEqual({
          ok: false,
          error: 'no-such-slot',
        });
      }
    }
    expect(applyDozenAction(drawn, 0, { type: 'flip', slot: 1 })).toEqual({
      ok: false,
      error: 'card-face-up',
    });
  });

  it('shuffles the discard pile under its top card into an empty draw pile', () => {
    const before = table({ grids: two(), draw: [], top: 4 });
    const under = before.discardPile.length - 1;
    const { state, events } = apply(before, { type: 'draw' });
    expect(events[0]).toEqual({ type: 'reshuffled', drawCount: under });
    expect(state.drawPile).toHaveLength(under - 1);
    expect(state.discardPile).toEqual(before.discardPile.slice(-1));
  });
});

describe('a column of three equal numbers', () => {
  const column = [5, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const grids = () => [open(column, 1, 8), down(MIXED)];
  const gone = (grid: (number | null)[]) => [grid[0], grid[4], grid[8]];

  it('leaves by a swap, under the top card of the discard pile', () => {
    const { state, events } = apply(table({ grids: grids(), top: 5 }), {
      type: 'takeDiscard',
      slot: 8,
    });
    expect(gone(values(state, 0))).toEqual([null, null, null]);
    expect(top(state)).toBe(9);
    expect(state.discardPile.slice(-4, -1).map((card) => card.value)).toEqual([5, 5, 5]);
    expect(events.map((event) => event.type)).toEqual(['swapped', 'columnCleared', 'turnEnded']);
  });

  it('leaves by a drawn card that is placed', () => {
    const { state } = apply(table({ grids: grids(), drawn: 5 }), { type: 'place', slot: 8 });
    expect(gone(values(state, 0))).toEqual([null, null, null]);
    expect(top(state)).toBe(9);
  });

  it('leaves by a flip', () => {
    const before = table({
      grids: [
        [5, ...down(MIXED).slice(1, 4), 5, ...down(MIXED).slice(5, 8), '?5', 10, 11, 12],
        down(MIXED),
      ],
      drawn: 1,
    });
    const { state, events } = apply(before, { type: 'flip', slot: 8 });
    expect(gone(values(state, 0))).toEqual([null, null, null]);
    expect(top(state)).toBe(1);
    expect(events.map((event) => event.type)).toEqual(['turnedUp', 'columnCleared', 'turnEnded']);
  });

  it('stays while one of the three is face down', () => {
    const { state } = apply(
      table({
        grids: [
          [5, ...down(MIXED).slice(1, 4), 5, ...down(MIXED).slice(5, 8), '?5', 10, 11, 12],
          down(MIXED),
        ],
        drawn: 1,
      }),
      { type: 'flip', slot: 1 },
    );
    expect(gone(values(state, 0))).toEqual([5, 5, 5]);
  });
});
