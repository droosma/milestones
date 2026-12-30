import { describe, expect, it } from 'vitest';
import { seedRng } from '../rng.js';
import { applyStepupAction, applyStepupForfeit } from './actions.js';
import { apply, bare, discard, table } from './test-helpers.js';

describe('the end of Step-up', () => {
  it('is won at once with the last card of the own pile, in the middle of a turn', () => {
    const start = table({ seats: [{ hand: [5, 6], pile: [1] }, {}] });
    const { state, events } = apply(start, { type: 'build', from: { kind: 'own' }, onto: 0 });
    expect(state).toMatchObject({ status: 'finished', winner: 0, endReason: 'completed' });
    expect(events.map((event) => event.type)).toEqual([
      'built',
      'turnEnded',
      'handEnded',
      'gameEnded',
    ]);
    expect(applyStepupAction(state, 0, { type: 'endTurnEmpty' })).toEqual({
      ok: false,
      error: 'game-over',
    });
    expect(applyStepupForfeit(state)).toEqual({ ok: false, error: 'game-over' });
  });

  it('gives the game to the fewest cards when nobody can draw or play', () => {
    const start = bare({
      seats: [{ hand: [5, 5], pile: [9, 9] }, { hand: [6], pile: [9] }, { hand: [7] }],
      stuck: true,
    });
    const first = discard(start, 5).state;
    const second = discard(first, 6).state;
    expect(second.status).toBe('playing');
    const { state } = discard(second, 7);
    expect(state).toMatchObject({ status: 'finished', winner: 1, endReason: 'completed' });
  });

  it('counts a hand when the game is completed, with who went out', () => {
    const out = table({ seats: [{ hand: [5], pile: [1] }, {}] });
    expect(apply(out, { type: 'build', from: { kind: 'own' }, onto: 0 }).events).toContainEqual({
      type: 'handEnded',
      handNumber: 1,
      wentOut: 0,
    });
    const stuck = bare({ seats: [{ hand: [5] }, { hand: [6] }], stuck: true, stalled: 1 });
    expect(discard(stuck, 5).events).toContainEqual({
      type: 'handEnded',
      handNumber: 1,
      wentOut: null,
    });
  });

  it('counts no hand for a game that a resign ends', () => {
    const { events } = apply(table({ seats: [{}, {}] }), { type: 'resign' });
    expect(events.map((event) => event.type)).toEqual(['gameEnded']);
  });

  it('does not count a turn in which the player could play', () => {
    const start = bare({ seats: [{ hand: [1, 5] }, { hand: [6] }], stalled: 1 });
    expect(discard(start, 5).state.stalled).toBe(0);
  });

  it('breaks a tie by fewer turns', () => {
    const start = bare({
      seats: [
        { hand: [5], turns: 4 },
        { hand: [6], turns: 1 },
      ],
      stuck: true,
      stalled: 1,
    });
    expect(discard(start, 5).state).toMatchObject({ status: 'finished', winner: 1 });
  });

  it('breaks a tie of cards and turns by lot', () => {
    const winners = new Set(
      Array.from({ length: 20 }, (_, seed) => {
        const start = bare({
          seats: [
            { hand: [5], turns: 0 },
            { hand: [6], turns: 1 },
          ],
          stuck: true,
          stalled: 1,
          rng: seedRng(`lot-${seed}`),
        });
        return discard(start, 5).state.winner;
      }),
    );
    expect([...winners].sort()).toEqual([0, 1]);
  });
});
