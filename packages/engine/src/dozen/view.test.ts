import { describe, expect, it } from 'vitest';
import { apply, down, table } from './test-helpers.js';
import { dozenViewFor } from './view.js';

const VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const grids = () => [[3, null, ...down(VALUES).slice(2)], down(VALUES)];

describe('the view of Blind Dozen', () => {
  it('shows only the cards that are face up, also of the own grid', () => {
    const state = table({ grids: grids(), top: 4 });
    const view = dozenViewFor(state, 0);
    expect(view.players[0]!.grid).toEqual([
      state.players[0]!.grid[0]!.card,
      null,
      ...Array<string>(10).fill('down'),
    ]);
    expect(view.players[1]!.grid).toEqual(Array<string>(12).fill('down'));
    expect(view.discardTop.value).toBe(4);
    expect(view.drawCount).toBe(state.drawPile.length);
    expect(view.discardCount).toBe(state.discardPile.length);
    expect(view).not.toHaveProperty('rng');
  });

  it('shows the drawn card to its holder only', () => {
    const { state } = apply(table({ grids: grids(), draw: [7] }), { type: 'draw' });
    expect(dozenViewFor(state, 0).drawn!.value).toBe(7);
    expect(dozenViewFor(state, 1)).toMatchObject({ drawn: null, step: 'drawn', current: 0 });
  });

  it('marks who left, who closed and who still has a turn', () => {
    const three = [down(VALUES), down(VALUES), down(VALUES)];
    const { state } = apply(
      table({ grids: three, closer: 0, lastTurns: [1, 2], current: 1 }),
      {
        type: 'leave',
      },
      2,
    );
    const view = dozenViewFor(state, 1);
    expect(view).toMatchObject({ closer: 0, lastTurns: [1] });
    expect(view.players[2]!.out).toBe(true);
  });
});
