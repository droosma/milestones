import { describe, expect, it } from 'vitest';
import { type StepupAction, applyStepupAction } from './actions.js';
import { apply, bare, discard, fromHand, inHand, names, table } from './test-helpers.js';

describe('building', () => {
  it('starts a pile with a 1 and goes up by one', () => {
    const start = table({ seats: [{ hand: [1, 2, 3] }, {}] });
    const state = fromHand(fromHand(start, 1, 2).state, 2, 2).state;
    expect(names(state.building[2]!)).toEqual([1, 2]);
    expect(state.current).toBe(0);
    expect(applyStepupAction(state, 0, build(state, 3, 0))).toEqual({
      ok: false,
      error: 'card-does-not-fit',
    });
  });

  it('takes the top of the own pile and turns up the next card', () => {
    const start = table({ seats: [{ pile: [1, 7] }, {}] });
    const { state, events } = apply(start, { type: 'build', from: { kind: 'own' }, onto: 0 });
    expect(names(state.building[0]!)).toEqual([1]);
    expect(names(state.players[0]!.pile)).toEqual([7]);
    expect(events.slice(0, 2)).toMatchObject([
      { type: 'built', from: 'own', number: 1 },
      { type: 'pileTurned', card: { value: 7 } },
    ]);
  });

  it('takes the top of an own discard pile', () => {
    const start = table({ seats: [{ discards: [[], [8, 1]] }, {}] });
    const { state, events } = apply(start, {
      type: 'build',
      from: { kind: 'discard', pile: 1 },
      onto: 3,
    });
    expect(names(state.players[0]!.discards[1]!)).toEqual([8]);
    expect(events[0]).toMatchObject({ type: 'built', from: 'discard', pile: 1, onto: 3 });
  });

  it.each(Array.from({ length: 12 }, (_, index) => index + 1))(
    'counts a wild card as the number %i',
    (number) => {
      const start = table({ seats: [{ hand: ['W', 5] }, {}], building: [number - 1] });
      const { events } = fromHand(start, 'W');
      expect(events[0]).toMatchObject({ type: 'built', number });
    },
  );

  it('goes on after a wild card with the next number', () => {
    const start = table({ seats: [{ hand: ['W', 2, 4] }, {}] });
    const state = fromHand(fromHand(start, 'W').state, 2).state;
    expect(state.building[0]).toHaveLength(2);
  });

  it('puts a pile of 12 aside and makes room for a new one', () => {
    const start = table({ seats: [{ hand: [12, 1, 3] }, {}], building: [11] });
    const { state, events } = fromHand(start, 12);
    expect(state.building[0]).toEqual([]);
    expect(state.aside).toHaveLength(start.aside.length + 12);
    expect(events).toContainEqual({ type: 'setAside', onto: 0 });
    expect(fromHand(state, 1).state.building[0]).toHaveLength(1);
  });

  it('fills an empty hand again in the same turn', () => {
    const start = table({ seats: [{ hand: [1] }, {}], draw: [2, 3, 4, 5, 6, 7] });
    const { state, events } = fromHand(start, 1);
    expect(state.current).toBe(0);
    expect(names(state.players[0]!.hand)).toEqual([2, 3, 4, 5, 6]);
    expect(events.at(-1)).toMatchObject({ type: 'drewCards', player: 0, count: 5 });
  });

  it.each<[StepupAction, string]>([
    [{ type: 'build', from: { kind: 'own' }, onto: 4 }, 'no-such-pile'],
    [{ type: 'build', from: { kind: 'discard', pile: -1 }, onto: 0 }, 'no-such-pile'],
    [{ type: 'build', from: { kind: 'discard', pile: 0 }, onto: 0 }, 'pile-empty'],
    [{ type: 'build', from: { kind: 'hand', cardId: -1 }, onto: 0 }, 'card-not-in-hand'],
    [{ type: 'build', from: { kind: 'own' }, onto: 0 }, 'card-does-not-fit'],
    [{ type: 'endTurn', cardId: -1, pile: 0 }, 'card-not-in-hand'],
    [{ type: 'endTurn', cardId: -1, pile: 4 }, 'no-such-pile'],
    [{ type: 'endTurnEmpty' }, 'hand-not-empty'],
  ])('refuses %j', (action, error) => {
    const state = table({ seats: [{ hand: [5] }, {}] });
    expect(applyStepupAction(state, 0, action)).toEqual({ ok: false, error });
  });

  it('refuses a move out of turn', () => {
    const state = table({ seats: [{}, {}] });
    expect(applyStepupAction(state, 1, { type: 'endTurnEmpty' })).toEqual({
      ok: false,
      error: 'not-your-turn',
    });
  });
});

describe('ending the turn', () => {
  it('discards a card also when cards would fit, and fills the next hand', () => {
    const start = table({ seats: [{ hand: [1, 8] }, { hand: [4] }], draw: [2, 3, 5, 6, 7] });
    const { state, events } = discard(start, 8, 2);
    expect(names(state.players[0]!.discards[2]!)).toEqual([8]);
    expect(state.current).toBe(1);
    expect(names(state.players[1]!.hand)).toEqual([4, 2, 3, 5, 6]);
    expect(state.players[0]!.turns).toBe(1);
    expect(events.map((event) => event.type)).toEqual(['discarded', 'turnEnded', 'drewCards']);
  });

  it('allows a wild card to be discarded', () => {
    const start = table({ seats: [{ hand: ['W'] }, {}] });
    expect(names(discard(start, 'W').state.players[0]!.discards[0]!)).toEqual(['W']);
  });

  it('allows no discard with an empty hand', () => {
    const start = bare({ seats: [{ pile: [1, 9] }, { hand: [4] }] });
    const { state } = apply(start, { type: 'endTurnEmpty' });
    expect(state.current).toBe(1);
  });
});

describe('the draw pile', () => {
  it('is made again from the cards put aside', () => {
    const start = bare({ seats: [{ hand: [8] }, {}], draw: [2], aside: [3, 4, 5, 6, 7] });
    const { state, events } = discard(start, 8);
    expect(events).toContainEqual({ type: 'reshuffled', drawCount: 5 });
    expect(state.players[1]!.hand).toHaveLength(5);
    expect(state.aside).toEqual([]);
    expect(state.drawPile).toHaveLength(1);
  });

  it('fills the hand as far as possible when there is nothing left', () => {
    const start = bare({ seats: [{ hand: [8] }, {}], draw: [2, 3] });
    const { state } = discard(start, 8);
    expect(names(state.players[1]!.hand)).toEqual([2, 3]);
    expect(state.current).toBe(1);
  });

  it('ends the turn of a player with no card to hold or to play', () => {
    const start = bare({ seats: [{ hand: [1] }, { pile: [9] }, { hand: [5] }] });
    const { state, events } = fromHand(start, 1);
    expect(events.map((event) => event.type)).toEqual(['built', 'turnEnded', 'turnEnded']);
    expect(state).toMatchObject({ current: 2, status: 'playing' });
  });

  it('ends the game when the engine ends a turn for everybody in a row', () => {
    const start = bare({ seats: [{ hand: [1], pile: [9, 9] }, { pile: [9] }] });
    const { state, events } = fromHand(start, 1);
    expect(events.at(-1)).toEqual({ type: 'gameEnded', winner: 1 });
    expect(state.status).toBe('finished');
  });
});

function build(state: Parameters<typeof inHand>[0], value: number, onto: number): StepupAction {
  return { type: 'build', from: { kind: 'hand', cardId: inHand(state, value) }, onto };
}
