import { describe, expect, it } from 'vitest';

import { applyAction } from './actions.js';
import { type Card, type CardId } from './cards.js';
import { TIMEOUTS_TO_FORFEIT, applyTimeout } from './timeout.js';
import { type GameState, type PlayerIndex, allCardIds, newGame } from './state.js';
import { deckIds, n, sorted, unwrap } from './test-helpers.js';

/** A game state built from the dealt cards of `newGame`, with hands, piles,
 *  turn and timeout counters replaced by the test's own cards. */
function controlledState(opts: {
  hand0: Card[];
  hand1: Card[];
  drawPile: Card[]; // top = last element
  discardPile: Card[];
  current?: PlayerIndex;
  step?: 'draw' | 'play';
  drawnCardId?: CardId | null;
  timeouts?: [number, number];
}): GameState {
  const base = newGame('standard', 'timeout-tests', 0);
  return {
    ...base,
    players: [
      { ...base.players[0]!, hand: opts.hand0, timeoutsInARow: opts.timeouts?.[0] ?? 0 },
      { ...base.players[1]!, hand: opts.hand1, timeoutsInARow: opts.timeouts?.[1] ?? 0 },
    ],
    drawPile: opts.drawPile,
    discardPile: opts.discardPile,
    current: opts.current ?? 0,
    step: opts.step ?? 'draw',
    drawnCardId: opts.drawnCardId ?? null,
  };
}

describe('applyTimeout in step draw', () => {
  it('draws and discards for the player, passes the turn and counts one timeout', () => {
    const drawn = n('coral', 4);
    const amber1 = n('amber', 1);
    const teal2 = n('teal', 2);
    const state = controlledState({
      hand0: [amber1, teal2],
      hand1: [n('violet', 3)],
      drawPile: [drawn],
      discardPile: [n('amber', 5)],
    });

    const result = unwrap(applyTimeout(state));

    // The card was drawn and discarded again: the hand is unchanged.
    expect(result.state.players[0]!.hand).toEqual([amber1, teal2]);
    expect(result.state.discardPile[result.state.discardPile.length - 1]).toEqual(drawn);
    expect(result.state.step).toBe('draw');
    expect(result.state.current).toBe(1);
    expect(result.state.drawnCardId).toBeNull();
    expect(result.state.players[0]!.timeoutsInARow).toBe(1);
    expect(result.state.players[1]!.timeoutsInARow).toBe(0);
    expect(result.state.status).toBe('playing');
    expect(result.events).toEqual([
      { type: 'drew', player: 0, source: 'pile', cardId: drawn.id },
      { type: 'discarded', player: 0, cardId: drawn.id },
      { type: 'timedOut', player: 0, count: 1 },
    ]);
  });
});

describe('applyTimeout in step play', () => {
  it('discards the drawn card', () => {
    const drawn = n('coral', 4);
    const amber1 = n('amber', 1);
    const state = controlledState({
      hand0: [amber1, drawn],
      hand1: [],
      drawPile: [],
      discardPile: [n('amber', 5)],
      step: 'play',
      drawnCardId: drawn.id,
    });

    const result = unwrap(applyTimeout(state));

    expect(result.state.players[0]!.hand).toEqual([amber1]);
    expect(result.state.discardPile[result.state.discardPile.length - 1]).toEqual(drawn);
    expect(result.state.current).toBe(1);
    expect(result.state.players[0]!.timeoutsInARow).toBe(1);
    expect(result.events[result.events.length - 1]).toEqual({
      type: 'timedOut',
      player: 0,
      count: 1,
    });
  });

  it('discards the last card in hand when the drawn card is gone', () => {
    const amber1 = n('amber', 1);
    const teal2 = n('teal', 2);
    const state = controlledState({
      hand0: [amber1, teal2],
      hand1: [],
      drawPile: [],
      discardPile: [n('amber', 5)],
      step: 'play',
      // The drawn card was laid down, so it is no longer in hand.
      drawnCardId: 9999,
    });

    const result = unwrap(applyTimeout(state));

    expect(result.state.players[0]!.hand).toEqual([amber1]);
    expect(result.state.discardPile[result.state.discardPile.length - 1]).toEqual(teal2);
  });
});

describe('timeout forfeit', () => {
  it('forfeits the game after three timeouts in a row by one player', () => {
    expect(TIMEOUTS_TO_FORFEIT).toBe(3);
    let state = controlledState({
      hand0: [n('amber', 1), n('teal', 2)],
      hand1: [n('violet', 3)],
      drawPile: [n('coral', 4), n('coral', 5), n('coral', 6)],
      discardPile: [n('amber', 5)],
    });

    for (let i = 0; i < TIMEOUTS_TO_FORFEIT; i++) {
      const result = unwrap(applyTimeout(state));
      expect(result.state.players[0]!.timeoutsInARow).toBe(i + 1);
      if (i < TIMEOUTS_TO_FORFEIT - 1) {
        expect(result.state.status).toBe('playing');
        // Put the turn back on player 0 for the next timeout.
        state = { ...result.state, current: 0 };
      } else {
        expect(result.state.status).toBe('finished');
        expect(result.state.winner).toBe(1);
        expect(result.state.endReason).toBe('timeout-forfeit');
        expect(result.state.step).toBe('hand-over');
        expect(result.events[result.events.length - 1]).toEqual({
          type: 'gameEnded',
          winner: 1,
        });
      }
    }
  });

  it('counts a timeout after a manual draw: three draw-then-timeout turns forfeit', () => {
    let state = controlledState({
      hand0: [n('amber', 1), n('teal', 2)],
      hand1: [n('violet', 3)],
      drawPile: [n('coral', 4), n('coral', 5), n('coral', 6)],
      discardPile: [n('amber', 5)],
    });

    for (let i = 0; i < TIMEOUTS_TO_FORFEIT; i++) {
      // The player draws by hand first: the draw does not end the turn, so
      // it must not clear the streak.
      const drawn = unwrap(applyAction(state, 0, { type: 'draw', source: 'pile' }));
      expect(drawn.state.players[0]!.timeoutsInARow).toBe(i);
      // The turn then times out in the play step.
      const result = unwrap(applyTimeout(drawn.state));
      expect(result.state.players[0]!.timeoutsInARow).toBe(i + 1);
      if (i < TIMEOUTS_TO_FORFEIT - 1) {
        expect(result.state.status).toBe('playing');
        // Put the turn back on player 0 for the next timeout.
        state = { ...result.state, current: 0 };
      } else {
        expect(result.state.status).toBe('finished');
        expect(result.state.winner).toBe(1);
        expect(result.state.endReason).toBe('timeout-forfeit');
        expect(result.state.step).toBe('hand-over');
        expect(result.events[result.events.length - 1]).toEqual({
          type: 'gameEnded',
          winner: 1,
        });
      }
    }
  });

  it('keeps the streak at one after a normal action in between', () => {
    let state = controlledState({
      hand0: [n('amber', 1), n('teal', 2)],
      hand1: [n('violet', 3)],
      drawPile: [n('coral', 4), n('coral', 5), n('coral', 6), n('coral', 7)],
      discardPile: [n('amber', 5)],
    });

    // Two timeouts in a row by player 0.
    state = { ...unwrap(applyTimeout(state)).state, current: 0 };
    state = { ...unwrap(applyTimeout(state)).state, current: 0 };
    expect(state.players[0]!.timeoutsInARow).toBe(2);

    // A normal draw does not end the turn and keeps the streak; the discard
    // ends the turn without a timeout and clears it.
    const drawn = unwrap(applyAction(state, 0, { type: 'draw', source: 'pile' }));
    expect(drawn.state.players[0]!.timeoutsInARow).toBe(2);
    const discarded = unwrap(
      applyAction(drawn.state, 0, { type: 'discard', cardId: drawn.state.drawnCardId! }),
    );
    expect(discarded.state.players[0]!.timeoutsInARow).toBe(0);

    // One more timeout by player 0: the count is one again, no forfeit.
    const result = unwrap(applyTimeout({ ...discarded.state, current: 0 }));
    expect(result.state.players[0]!.timeoutsInARow).toBe(1);
    expect(result.state.status).toBe('playing');
    expect(result.events[result.events.length - 1]).toEqual({
      type: 'timedOut',
      player: 0,
      count: 1,
    });
  });
});

describe('resign', () => {
  it('lets player 1 resign during player 0 turn', () => {
    const state = newGame('standard', 'resign-other', 0);
    expect(state.current).toBe(0);

    const result = unwrap(applyAction(state, 1, { type: 'resign' }));

    expect(result.state.status).toBe('finished');
    expect(result.state.winner).toBe(0);
    expect(result.state.endReason).toBe('resign');
    expect(result.state.step).toBe('hand-over');
    expect(result.events).toEqual([{ type: 'gameEnded', winner: 0 }]);
  });

  it('lets the current player resign', () => {
    const state = newGame('standard', 'resign-own', 0);

    const result = unwrap(applyAction(state, state.current, { type: 'resign' }));

    expect(result.state.status).toBe('finished');
    expect(result.state.winner).toBe(1);
    expect(result.state.endReason).toBe('resign');
    expect(result.events).toEqual([{ type: 'gameEnded', winner: 1 }]);
  });

  it('lets a player resign between hands, while the step is hand-over', () => {
    const state = newGame('standard', 'resign-hand-over', 0);
    // Between two hands the game is still 'playing', but the step is
    // 'hand-over': resign is still allowed at any time.
    const betweenHands: GameState = { ...state, step: 'hand-over' };

    const result = unwrap(applyAction(betweenHands, 1, { type: 'resign' }));

    expect(result.state.status).toBe('finished');
    expect(result.state.winner).toBe(0);
    expect(result.state.endReason).toBe('resign');
    expect(result.state.step).toBe('hand-over');
    expect(result.events).toEqual([{ type: 'gameEnded', winner: 0 }]);
  });
});

describe('applyTimeout on a finished game', () => {
  it('returns game-over', () => {
    const state = newGame('standard', 'timeout-over', 0);
    const finished = unwrap(applyAction(state, 1, { type: 'resign' })).state;

    expect(applyTimeout(finished)).toEqual({ ok: false, error: 'game-over' });
  });
});

describe('card conservation', () => {
  it('keeps every card in the game through a timeout', () => {
    const state = newGame('standard', 'timeout-conservation', 0);

    const result = unwrap(applyTimeout(state));

    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));
  });

  it('keeps every card in the game through a timeout forfeit', () => {
    let state = newGame('standard', 'timeout-forfeit-conservation', 0);
    for (let i = 0; i < TIMEOUTS_TO_FORFEIT; i++) {
      const result = unwrap(applyTimeout(state));
      expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));
      if (i < TIMEOUTS_TO_FORFEIT - 1) {
        state = { ...result.state, current: 0 };
      }
    }
  });
});
