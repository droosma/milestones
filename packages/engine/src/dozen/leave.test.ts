import { describe, expect, it } from 'vitest';
import { applyDozenAction, applyDozenForfeit } from './actions.js';
import { type DozenState, allDozenCardIds } from './state.js';
import { apply, down, handEnded, open, seats, table } from './test-helpers.js';

const LOW = [0, 1, 2, 3, 1, 2, 3, 0, 2, 3, 0, 1];
const HIGH = [4, 5, 6, 7, 5, 6, 7, 4, 6, 7, 4, 5];
const three = () => [down(LOW), down(HIGH), down(HIGH)];

const steps: [string, () => DozenState][] = [
  ['before the choice', () => table({ grids: three() })],
  ['with a card in the hand', () => table({ grids: three(), drawn: 9 })],
];

describe('leaving a game of Blind Dozen', () => {
  it.each(steps)('ends a game of two for the other one, %s', (_, start) => {
    const before = start();
    const duel = { ...before, players: before.players.slice(0, 2) };
    for (const [type, player] of [
      ['resign', 0],
      ['leave', 1],
    ] as const) {
      const result = applyDozenAction(duel, player, { type });
      expect(result.ok && result.value.state).toMatchObject({
        status: 'finished',
        winner: 1 - player,
        endReason: 'resign',
      });
    }
  });

  it.each(steps)('puts the cards of the leaver under the draw pile, %s', (_, start) => {
    const before = start();
    const own = before.players[0]!.grid.map((slot) => slot!.card);
    const held = before.drawn ? [before.drawn] : [];
    const { state, events } = apply(before, { type: 'leave' });
    const under = [...own, ...held];
    expect(state.drawPile.slice(0, under.length)).toEqual(under);
    expect(state).toMatchObject({ current: 1, step: 'choose', drawn: null, status: 'playing' });
    expect(seats(state)).toEqual([1, 2]);
    expect(events).toEqual([
      { type: 'left', player: 0 },
      { type: 'turnEnded', player: 0 },
    ]);
    expect(allDozenCardIds(state)).toHaveLength(144);
    expect(applyDozenAction(state, 0, { type: 'resign' })).toEqual({
      ok: false,
      error: 'player-out',
    });
  });

  it('leaves the turn with its player when another one leaves', () => {
    const before = table({ grids: three(), drawn: 9 });
    const { state, events } = apply(before, { type: 'resign' }, 2);
    expect(state).toMatchObject({ current: 0, step: 'drawn' });
    expect(state.drawn!.value).toBe(9);
    expect(events).toEqual([{ type: 'left', player: 2 }]);
  });

  it('gives the others their last turn and doubles nothing without the closer', () => {
    const closed = apply(table({ grids: [open(HIGH, 11), down(LOW), down(LOW)], drawn: 8 }), {
      type: 'flip',
      slot: 11,
    }).state;
    let { state } = apply(closed, { type: 'leave' }, 0);
    expect(state).toMatchObject({ lastTurns: [1, 2], current: 1 });
    ({ state } = apply(state, { type: 'draw' }));
    ({ state } = apply(state, { type: 'flip', slot: 0 }));
    ({ state } = apply(state, { type: 'draw' }));
    const last = apply(state, { type: 'flip', slot: 0 });
    expect(handEnded(last.events)).toMatchObject({ points: [0, 18, 18], doubled: false });
    expect(last.state).toMatchObject({ handNumber: 2, current: 1, handStarter: 1 });
    expect(last.state.players[0]!.grid.every((slot) => slot === null)).toBe(true);
  });

  it('ends the hand when the player with the only last turn leaves', () => {
    const closed = apply(table({ grids: [open(LOW, 11), down(HIGH), down(HIGH)], drawn: 8 }), {
      type: 'flip',
      slot: 11,
    }).state;
    const { state: first } = apply(apply(closed, { type: 'draw' }).state, {
      type: 'flip',
      slot: 0,
    });
    const { state, events } = apply(first, { type: 'leave' });
    expect(handEnded(events).wentOut).toBe(0);
    expect(state).toMatchObject({ handNumber: 2, current: 0 });
    expect(seats(state)).toEqual([0, 1]);
  });

  it('gives the win to the last one left', () => {
    let { state } = apply(table({ grids: three() }), { type: 'leave' }, 1);
    ({ state } = apply(state, { type: 'leave' }, 0));
    expect(state).toMatchObject({ status: 'finished', winner: 2, endReason: 'resign' });
  });

  it('takes out the player on turn at a forfeit', () => {
    const result = applyDozenForfeit(table({ grids: three(), drawn: 9 }));
    expect(result.ok && result.value.state).toMatchObject({ active: [1, 2], current: 1 });
    const duel = applyDozenForfeit(table({ grids: three().slice(0, 2) }));
    expect(duel.ok && duel.value.state).toMatchObject({
      winner: 1,
      endReason: 'timeout-forfeit',
    });
    if (!duel.ok) return;
    expect(applyDozenForfeit(duel.value.state)).toEqual({ ok: false, error: 'game-over' });
    expect(applyDozenAction(duel.value.state, 1, { type: 'draw' })).toEqual({
      ok: false,
      error: 'game-over',
    });
  });
});
