import { describe, expect, it } from 'vitest';
import { applyStepupForfeit } from './actions.js';
import { apply, bare, fromHand, table } from './test-helpers.js';

describe('leaving Step-up', () => {
  it.each(['leave', 'resign'] as const)('gives a game of two to the other one on %s', (type) => {
    const start = table({ seats: [{}, {}] });
    const { state } = apply(start, { type }, 0);
    expect(state).toMatchObject({ status: 'finished', winner: 1, endReason: 'resign' });
  });

  it('puts the cards of a leaver at the bottom of the draw pile, in the middle of a turn', () => {
    const start = table({
      seats: [{ hand: [1, 2], pile: [3, 4], discards: [[5], [6]] }, {}, {}],
    });
    const played = fromHand(start, 1).state;
    const { state, events } = apply(played, { type: 'leave' });
    expect(state.active).toEqual([1, 2]);
    expect(state.players[0]).toMatchObject({ hand: [], pile: [], discards: [[], [], [], []] });
    expect(state.drawPile).toHaveLength(played.drawPile.length);
    const returned = [...played.players[0]!.hand, ...played.players[0]!.pile].map(
      (card) => card.id,
    );
    expect(state.drawPile.slice(0, 5).map((card) => card.id)).toEqual(
      expect.arrayContaining(returned),
    );
    expect(state.building[0]).toHaveLength(1);
    expect(state.current).toBe(1);
    expect(state.players[1]!.hand).toHaveLength(5);
    expect(events.map((event) => event.type)).toEqual(['left', 'turnEnded', 'drewCards']);
  });

  it('keeps the turn when another player leaves and fills an empty hand', () => {
    const start = bare({ seats: [{ pile: [1, 9] }, { hand: [4, 5] }, {}] });
    const { state } = apply(start, { type: 'leave' }, 1);
    expect(state.current).toBe(0);
    expect(state.players[0]!.hand).toHaveLength(4);
  });

  it('lets the last one left win', () => {
    const start = table({ seats: [{}, {}, {}] });
    const two = apply(start, { type: 'leave' }, 1).state;
    const { state } = apply(two, { type: 'resign' }, 0);
    expect(state).toMatchObject({ status: 'finished', winner: 2 });
  });

  it('takes out the player on turn on a forfeit', () => {
    const result = applyStepupForfeit(table({ seats: [{}, {}] }));
    expect(result.ok && result.value.state).toMatchObject({
      winner: 1,
      endReason: 'timeout-forfeit',
    });
  });

  it('refuses a move of a player who left', () => {
    const start = table({ seats: [{}, {}, {}] });
    const state = apply(start, { type: 'leave' }, 1).state;
    expect(() => apply(state, { type: 'leave' }, 1)).toThrow('player-out');
  });
});
