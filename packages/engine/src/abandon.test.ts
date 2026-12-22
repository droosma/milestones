import { describe, expect, it } from 'vitest';

import { applyAbandon } from './abandon.js';
import { type GameState, newGame } from './state.js';
import { unwrap } from './test-helpers.js';

describe('applyAbandon', () => {
  it('ends a running game with the other player as winner and one gameEnded event', () => {
    const state = newGame('standard', 'abandon-tests', 0);

    const result = unwrap(applyAbandon(state, 0));

    expect(result.state.status).toBe('finished');
    expect(result.state.winner).toBe(1);
    expect(result.state.endReason).toBe('abandon');
    expect(result.state.step).toBe('hand-over');
    expect(result.events).toEqual([{ type: 'gameEnded', winner: 1 }]);
  });

  it("works when it is not the abandoning player's turn", () => {
    const state = { ...newGame('standard', 'abandon-tests', 0), current: 1 as const };

    // Player 0 abandons while player 1 is to move.
    const result = unwrap(applyAbandon(state, 0));
    expect(result.state.status).toBe('finished');
    expect(result.state.winner).toBe(1);
    expect(result.state.endReason).toBe('abandon');
  });

  it('works between steps, while the game is still playing', () => {
    const state: GameState = {
      ...newGame('standard', 'abandon-tests', 0),
      step: 'hand-over',
    };

    const result = unwrap(applyAbandon(state, 1));
    expect(result.state.status).toBe('finished');
    expect(result.state.winner).toBe(0);
    expect(result.state.endReason).toBe('abandon');
    expect(result.events).toEqual([{ type: 'gameEnded', winner: 0 }]);
  });

  it('refuses a finished game with game-over', () => {
    const finished: GameState = {
      ...newGame('standard', 'abandon-tests', 0),
      status: 'finished',
      winner: 0,
      endReason: 'completed',
      step: 'hand-over',
    };

    const result = applyAbandon(finished, 1);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('game-over');
    }
  });

  it('does not mutate the input state', () => {
    const state = newGame('standard', 'abandon-tests', 0);
    const before = structuredClone(state);

    unwrap(applyAbandon(state, 0));

    expect(state).toEqual(before);
  });
});
