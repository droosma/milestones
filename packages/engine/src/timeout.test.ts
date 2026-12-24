import { describe, expect, it } from 'vitest';

import { applyAction } from './actions.js';
import { type Card, type CardId } from './cards.js';
import { type LaidMeld } from './melds.js';
import { TIMEOUTS_TO_FORFEIT, applyTimeout, applyTimeoutForfeit } from './timeout.js';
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

describe('going out and the timeout streak', () => {
  it('clears the streak for the next hand when the last card is discarded', () => {
    const state = controlledState({
      hand0: [n('amber', 1)],
      hand1: [n('violet', 3)],
      drawPile: [],
      discardPile: [n('amber', 5)],
      step: 'play',
      timeouts: [2, 0],
    });

    const result = unwrap(
      applyAction(state, 0, { type: 'discard', cardId: state.players[0]!.hand[0]!.id }),
    );

    // The hand ended and the next one was dealt. The discard that goes out
    // ends the turn without a timeout, so it clears the streak.
    expect(result.events[2]).toEqual({
      type: 'handEnded',
      handNumber: 1,
      wentOut: 0,
      reason: 'went-out',
      penalties: [0, 5],
      advanced: [false, false],
      parts: [expect.any(Array), expect.any(Array)],
    });
    expect(result.state.handNumber).toBe(2);
    expect(result.state.players[0]!.timeoutsInARow).toBe(0);
  });

  it('does not forfeit after a clean go-out: three timeouts across it count one in the new hand', () => {
    // Two timeouts in a row, the player goes out by discarding their last
    // card, then times out once more in the next hand: the go-out ended the
    // turn without a timeout, so the last timeout counts 1 and no forfeit.
    let state = controlledState({
      hand0: [n('amber', 1)],
      hand1: [n('violet', 3)],
      drawPile: [n('coral', 4), n('coral', 5), n('coral', 6)],
      discardPile: [n('amber', 5)],
    });

    // Two timeouts in a row by player 0.
    state = { ...unwrap(applyTimeout(state)).state, current: 0 };
    state = { ...unwrap(applyTimeout(state)).state, current: 0 };
    expect(state.players[0]!.timeoutsInARow).toBe(2);

    // Player 0 discards their last card and goes out; the next hand is dealt.
    const out = unwrap(
      applyAction({ ...state, step: 'play' }, 0, {
        type: 'discard',
        cardId: state.players[0]!.hand[0]!.id,
      }),
    );
    expect(out.state.handNumber).toBe(2);
    expect(out.state.players[0]!.timeoutsInARow).toBe(0);

    // One more timeout by player 0 in the new hand: the count is one again,
    // no forfeit.
    const result = unwrap(applyTimeout({ ...out.state, current: 0 }));
    expect(result.state.players[0]!.timeoutsInARow).toBe(1);
    expect(result.state.status).toBe('playing');
    expect(result.events[result.events.length - 1]).toEqual({
      type: 'timedOut',
      player: 0,
      count: 1,
    });
  });

  it('still counts a timeout whose discard goes out', () => {
    const state = controlledState({
      hand0: [n('amber', 1)],
      hand1: [n('violet', 3)],
      drawPile: [],
      discardPile: [n('amber', 5)],
      step: 'play',
    });

    const result = unwrap(applyTimeout(state));

    // The timeout discard went out and ended the hand, but the turn ended
    // with a timeout: the streak grows, it is not cleared.
    expect(result.state.handNumber).toBe(2);
    expect(result.state.players[0]!.timeoutsInARow).toBe(1);
    expect(result.state.status).toBe('playing');
    expect(result.events[result.events.length - 1]).toEqual({
      type: 'timedOut',
      player: 0,
      count: 1,
    });
  });

  it('clears the streak for the next hand when the last cards are laid down', () => {
    // A lay down that empties the hand goes out and ends the hand: it is a
    // valid move, so it clears the streak like any other (DESIGN.md 6).
    const firstSet = [n('amber', 3), n('teal', 3), n('violet', 3)];
    const secondSet = [n('coral', 5), n('amber', 5), n('teal', 5)];
    const state = controlledState({
      hand0: [...firstSet, ...secondSet],
      hand1: [n('violet', 3)],
      drawPile: [],
      discardPile: [n('amber', 5)],
      step: 'play',
      timeouts: [2, 0],
    });

    const result = unwrap(
      applyAction(state, 0, {
        type: 'layDown',
        groups: [
          { cardIds: firstSet.map((card) => card.id) },
          { cardIds: secondSet.map((card) => card.id) },
        ],
      }),
    );

    expect(result.events[0]).toEqual({ type: 'laidDown', player: 0, milestone: 0 });
    expect(result.events[1]).toEqual({ type: 'wentOut', player: 0 });
    // The hand ended and the next one was dealt; the go-out cleared the
    // streak that carried over.
    expect(result.state.handNumber).toBe(2);
    expect(result.state.players[0]!.timeoutsInARow).toBe(0);
  });

  it('clears the streak for the next hand when the last card hits', () => {
    // A hit that empties the hand goes out and ends the hand: it is a valid
    // move, so it clears the streak like any other (DESIGN.md 6).
    const hitCard = n('amber', 3);
    const setCards = [n('amber', 3), n('teal', 3), n('violet', 3)];
    const meld: LaidMeld = {
      kind: 'set',
      cards: setCards,
      faces: setCards.map((card) => card.front),
      value: 3,
      color: null,
      start: null,
      end: null,
    };
    const base = controlledState({
      hand0: [hitCard],
      hand1: [n('violet', 7)],
      drawPile: [],
      discardPile: [n('amber', 5)],
      step: 'play',
      timeouts: [2, 0],
    });
    const state: GameState = {
      ...base,
      players: [{ ...base.players[0]!, laidDown: true, melds: [meld] }, base.players[1]!],
    };

    const result = unwrap(
      applyAction(state, 0, { type: 'hit', cardId: hitCard.id, owner: 0, meldIndex: 0 }),
    );

    expect(result.events[0]).toEqual({
      type: 'hit',
      player: 0,
      owner: 0,
      meldIndex: 0,
      cardId: hitCard.id,
    });
    expect(result.events[1]).toEqual({ type: 'wentOut', player: 0 });
    // The hand ended and the next one was dealt; the go-out cleared the
    // streak that carried over.
    expect(result.state.handNumber).toBe(2);
    expect(result.state.players[0]!.timeoutsInARow).toBe(0);
  });

  it('clears the streak when a lay down does not end the hand', () => {
    // Any valid move clears the streak, also one that does not end the
    // hand: the player goes on to discard with a cleared streak.
    const firstSet = [n('amber', 3), n('teal', 3), n('violet', 3)];
    const secondSet = [n('coral', 5), n('amber', 5), n('teal', 5)];
    const extra = n('coral', 7);
    const state = controlledState({
      hand0: [...firstSet, ...secondSet, extra],
      hand1: [n('violet', 3)],
      drawPile: [n('coral', 4)],
      discardPile: [n('amber', 5)],
      step: 'play',
      timeouts: [2, 0],
    });

    const result = unwrap(
      applyAction(state, 0, {
        type: 'layDown',
        groups: [
          { cardIds: firstSet.map((card) => card.id) },
          { cardIds: secondSet.map((card) => card.id) },
        ],
      }),
    );

    expect(result.state.step).toBe('play');
    expect(result.state.current).toBe(0);
    expect(result.state.players[0]!.hand).toEqual([extra]);
    expect(result.state.players[0]!.timeoutsInARow).toBe(0);
  });

  it('clears the streak when a hit does not end the hand', () => {
    // Any valid move clears the streak, also a hit that leaves the player
    // with cards to discard.
    const hitCard = n('amber', 3);
    const extra = n('coral', 7);
    const setCards = [n('amber', 3), n('teal', 3), n('violet', 3)];
    const meld: LaidMeld = {
      kind: 'set',
      cards: setCards,
      faces: setCards.map((card) => card.front),
      value: 3,
      color: null,
      start: null,
      end: null,
    };
    const base = controlledState({
      hand0: [hitCard, extra],
      hand1: [n('violet', 3)],
      drawPile: [],
      discardPile: [n('amber', 5)],
      step: 'play',
      timeouts: [2, 0],
    });
    const state: GameState = {
      ...base,
      players: [{ ...base.players[0]!, laidDown: true, melds: [meld] }, base.players[1]!],
    };

    const result = unwrap(
      applyAction(state, 0, { type: 'hit', cardId: hitCard.id, owner: 0, meldIndex: 0 }),
    );

    expect(result.state.step).toBe('play');
    expect(result.state.current).toBe(0);
    expect(result.state.players[0]!.hand).toEqual([extra]);
    expect(result.state.players[0]!.timeoutsInARow).toBe(0);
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

describe('applyTimeoutForfeit', () => {
  it.each([0, 1] as const)('lets the other player of seat %i win without moving a card', (seat) => {
    const state = newGame('express', 'forfeit', seat);
    const current = state.current;
    const winner = current === 0 ? 1 : 0;

    expect(unwrap(applyTimeoutForfeit(state))).toEqual({
      state: {
        ...state,
        status: 'finished',
        winner,
        endReason: 'timeout-forfeit',
        step: 'hand-over',
      },
      events: [{ type: 'gameEnded', winner }],
    });
  });

  it('refuses a finished game', () => {
    const { state } = unwrap(applyTimeoutForfeit(newGame('express', 'forfeit', 0)));

    expect(applyTimeoutForfeit(state)).toEqual({ ok: false, error: 'game-over' });
  });
});
