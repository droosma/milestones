import { describe, expect, it } from 'vitest';

import { applyAction } from './actions.js';
import { faceOf } from './cards.js';
import { formMeld } from './melds.js';
import { type GameState, type PlayerIndex, allCardIds, newGame, duelOpponent } from './state.js';
import { PROFILE_IDS, deckIds, n, sorted, unwrap, withEmptyPile } from './test-helpers.js';

describe('applyAction draw', () => {
  it('takes the top card of the draw pile into the hand', () => {
    const state = newGame('standard', 'draw-pile', 0);
    const player = state.current;
    const top = state.drawPile[state.drawPile.length - 1]!;
    const handSize = state.players[player]!.hand.length;

    const result = unwrap(applyAction(state, player, { type: 'draw', source: 'pile' }));
    expect(result.state.players[player]!.hand).toHaveLength(handSize + 1);
    expect(result.state.players[player]!.hand[handSize]).toEqual(top);
    expect(result.state.drawPile).toHaveLength(state.drawPile.length - 1);
    expect(result.state.step).toBe('play');
    expect(result.state.drawnCardId).toBe(top.id);
    expect(result.events).toEqual([{ type: 'drew', player, source: 'pile', cardId: top.id }]);
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));
  });

  it('takes the top card of the discard pile', () => {
    const state = newGame('standard', 'draw-discard', 0);
    const player = state.current;
    const top = state.discardPile[state.discardPile.length - 1]!;
    const handSize = state.players[player]!.hand.length;
    expect(faceOf(top, state.side).kind).not.toBe('block');

    const result = unwrap(applyAction(state, player, { type: 'draw', source: 'discard' }));
    expect(result.state.players[player]!.hand).toHaveLength(handSize + 1);
    expect(result.state.players[player]!.hand[handSize]).toEqual(top);
    expect(result.state.discardPile).toHaveLength(0);
    expect(result.state.step).toBe('play');
    expect(result.state.drawnCardId).toBe(top.id);
    expect(result.events).toEqual([{ type: 'drew', player, source: 'discard', cardId: top.id }]);
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));
  });

  it('refuses to take a block from the discard pile', () => {
    const state = newGame('standard', 'block-top', 0);
    const blockIndex = state.drawPile.findIndex(
      (card) => faceOf(card, state.side).kind === 'block',
    );
    expect(blockIndex, 'no block in the draw pile').not.toBe(-1);
    const block = state.drawPile[blockIndex]!;
    const discardTop = state.discardPile[state.discardPile.length - 1]!;
    // Swap the block with the discard top so every card stays in the game.
    const edited: GameState = {
      ...state,
      drawPile: [
        ...state.drawPile.slice(0, blockIndex),
        discardTop,
        ...state.drawPile.slice(blockIndex + 1),
      ],
      discardPile: [...state.discardPile.slice(0, -1), block],
    };
    expect(sorted(allCardIds(edited))).toEqual(sorted(deckIds('standard')));

    expect(applyAction(edited, edited.current, { type: 'draw', source: 'discard' })).toEqual({
      ok: false,
      error: 'cannot-take-block',
    });
  });

  it('refuses a draw in the play step', () => {
    const state = newGame('standard', 'draw-in-play', 0);
    const drawn = unwrap(applyAction(state, state.current, { type: 'draw', source: 'pile' }));
    expect(applyAction(drawn.state, state.current, { type: 'draw', source: 'pile' })).toEqual({
      ok: false,
      error: 'wrong-step',
    });
  });

  it('ends the hand and deals the next when the draw pile and the discard pile cannot supply a draw', () => {
    const state = newGame('standard', 'empty-pile', 0);
    // An empty draw pile with only the starting discard: nobody can draw. The
    // old draw pile goes to player 0's hand, so every card stays in the game.
    const edited = withEmptyPile(state, state.discardPile);
    const result = unwrap(applyAction(edited, edited.current, { type: 'draw', source: 'pile' }));
    // The hand ends with nobody going out: both hands score and the next
    // hand is dealt with the other player starting.
    expect(result.state.handNumber).toBe(2);
    expect(result.state.handStarter).toBe(duelOpponent(state.handStarter, 2));
    expect(result.state.step).toBe('draw');
    expect(result.state.wentOut).toBeNull();
    expect(result.events).toEqual([
      {
        type: 'handEnded',
        handNumber: 1,
        wentOut: null,
        reason: 'no-cards',
        penalties: [expect.any(Number), expect.any(Number)],
        advanced: [false, false],
        parts: [expect.any(Array), expect.any(Array)],
      },
      { type: 'handStarted', handNumber: 2, starter: duelOpponent(state.handStarter, 2) },
    ]);
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));
  });

  it('refuses to draw from an empty discard pile', () => {
    const state = newGame('standard', 'empty-discard', 0);
    // Move the discard to the top of the draw pile: the discard pile is empty
    // and every card stays in the game.
    const edited: GameState = {
      ...state,
      drawPile: [...state.drawPile, ...state.discardPile],
      discardPile: [],
    };
    expect(sorted(allCardIds(edited))).toEqual(sorted(deckIds('standard')));
    expect(applyAction(edited, edited.current, { type: 'draw', source: 'discard' })).toEqual({
      ok: false,
      error: 'discard-pile-empty',
    });
  });
});

describe('applyAction discard', () => {
  it('refuses a discard in the draw step', () => {
    const state = newGame('standard', 'discard-in-draw', 0);
    const cardId = state.players[state.current]!.hand[0]!.id;
    expect(applyAction(state, state.current, { type: 'discard', cardId })).toEqual({
      ok: false,
      error: 'wrong-step',
    });
  });

  it('refuses a card that is not in hand', () => {
    const state = newGame('standard', 'not-in-hand', 0);
    const player = state.current;
    const drawn = unwrap(applyAction(state, player, { type: 'draw', source: 'pile' }));
    const strangerCardId = drawn.state.players[duelOpponent(player, 2)]!.hand[0]!.id;
    expect(applyAction(drawn.state, player, { type: 'discard', cardId: strangerCardId })).toEqual({
      ok: false,
      error: 'card-not-in-hand',
    });
  });

  it('passes the turn to the other player', () => {
    const state = newGame('standard', 'pass-turn', 0);
    const player = state.current;
    const drawn = unwrap(applyAction(state, player, { type: 'draw', source: 'pile' }));
    const cardId = drawn.state.players[player]!.hand[0]!.id;

    const result = unwrap(applyAction(drawn.state, player, { type: 'discard', cardId }));
    expect(result.state.current).toBe(duelOpponent(player, 2));
    expect(result.state.step).toBe('draw');
    expect(result.state.drawnCardId).toBeNull();
    expect(result.state.discardPile[result.state.discardPile.length - 1]!.id).toBe(cardId);
    expect(result.state.wentOut).toBeNull();
    expect(result.events).toEqual([{ type: 'discarded', player, cardId }]);
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));
  });

  it('scores the hand and deals the next when the last card is discarded', () => {
    const state = newGame('standard', 'went-out', 0);
    // Give player 0 a single card; the rest go to the bottom of the draw pile.
    const [lastCard, ...rest] = state.players[0]!.hand;
    const edited: GameState = {
      ...state,
      players: [{ ...state.players[0]!, hand: [lastCard!] }, state.players[1]!],
      drawPile: [...rest, ...state.drawPile],
      current: 0,
      step: 'play',
      drawnCardId: null,
    };
    expect(sorted(allCardIds(edited))).toEqual(sorted(deckIds('standard')));

    const result = unwrap(applyAction(edited, 0, { type: 'discard', cardId: lastCard!.id }));
    // Player 0 went out with an empty hand: the hand ends, player 1 scores
    // the cards in hand, and the next hand is dealt with player 1 starting.
    expect(result.state.handNumber).toBe(2);
    expect(result.state.handStarter).toBe(1);
    expect(result.state.step).toBe('draw');
    expect(result.state.wentOut).toBeNull();
    expect(result.state.players[0]!.penalty).toBe(0);
    expect(result.state.players[1]!.penalty).toBeGreaterThan(0);
    expect(result.events).toEqual([
      { type: 'discarded', player: 0, cardId: lastCard!.id },
      { type: 'wentOut', player: 0 },
      {
        type: 'handEnded',
        handNumber: 1,
        wentOut: 0,
        reason: 'went-out',
        penalties: [0, expect.any(Number)],
        advanced: [false, false],
        parts: [expect.any(Array), expect.any(Array)],
      },
      { type: 'handStarted', handNumber: 2, starter: 1 },
    ]);
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));

    // A hand in the hand-over step is over: every action is rejected.
    const handOver: GameState = { ...result.state, step: 'hand-over' };
    for (const player of [0, 1] as PlayerIndex[]) {
      expect(applyAction(handOver, player, { type: 'draw', source: 'pile' })).toEqual({
        ok: false,
        error: 'hand-over',
      });
      expect(applyAction(handOver, player, { type: 'draw', source: 'discard' })).toEqual({
        ok: false,
        error: 'hand-over',
      });
      expect(applyAction(handOver, player, { type: 'discard', cardId: 0 })).toEqual({
        ok: false,
        error: 'hand-over',
      });
      expect(applyAction(handOver, player, { type: 'layDown', groups: [] })).toEqual({
        ok: false,
        error: 'hand-over',
      });
      expect(
        applyAction(handOver, player, { type: 'hit', cardId: 0, owner: 0, meldIndex: 0 }),
      ).toEqual({ ok: false, error: 'hand-over' });
    }
  });
});

describe('applyAction common rules', () => {
  it('refuses an action from the player whose turn it is not', () => {
    const state = newGame('standard', 'not-your-turn', 0);
    const edited: GameState = { ...state, current: 0 };
    const cardId = edited.players[1]!.hand[0]!.id;
    expect(applyAction(edited, 1, { type: 'draw', source: 'pile' })).toEqual({
      ok: false,
      error: 'not-your-turn',
    });
    expect(applyAction(edited, 1, { type: 'discard', cardId })).toEqual({
      ok: false,
      error: 'not-your-turn',
    });
  });

  it('ends the hand when a third card on a run of pairs is the last card', () => {
    const state = newGame('express', 'pair-run-out', 0);
    const run = unwrap(
      formMeld(
        { kind: 'pairRun', size: 4 },
        [n('amber', 9), n('teal', 9), n('amber', 10), n('teal', 10)],
        state.side,
      ),
    );
    const last = n('violet', 10);
    const edited: GameState = {
      ...state,
      step: 'play',
      current: 0,
      players: [
        { ...state.players[0]!, hand: [last], melds: [run], laidDown: true },
        state.players[1]!,
      ],
    };

    const result = unwrap(
      applyAction(edited, 0, { type: 'hit', cardId: last.id, owner: 0, meldIndex: 0 }),
    );
    expect(result.events).toContainEqual({ type: 'wentOut', player: 0 });
  });

  it('refuses every action once the game is over', () => {
    const state = newGame('standard', 'game-over', 0);
    const finished: GameState = { ...state, status: 'finished' };
    expect(applyAction(finished, finished.current, { type: 'draw', source: 'pile' })).toEqual({
      ok: false,
      error: 'game-over',
    });
    expect(
      applyAction(finished, finished.current, {
        type: 'hit',
        cardId: finished.players[0]!.hand[0]!.id,
        owner: 0,
        meldIndex: 0,
      }),
    ).toEqual({ ok: false, error: 'game-over' });
  });

  it('never mutates the input state', () => {
    const state = newGame('standard', 'no-mutation', 0);
    const snapshot = structuredClone(state);
    const player = state.current;

    // A rejected action leaves the state untouched.
    const rejected = applyAction(state, player, {
      type: 'discard',
      cardId: state.players[player]!.hand[0]!.id,
    });
    expect(rejected).toEqual({ ok: false, error: 'wrong-step' });
    expect(state).toEqual(snapshot);

    const drawn = unwrap(applyAction(state, player, { type: 'draw', source: 'pile' }));
    expect(state).toEqual(snapshot);

    const drawnSnapshot = structuredClone(drawn.state);
    const cardId = drawn.state.players[player]!.hand[0]!.id;
    unwrap(applyAction(drawn.state, player, { type: 'discard', cardId }));
    expect(drawn.state).toEqual(drawnSnapshot);
  });

  it.each(PROFILE_IDS)('%s keeps every card after 20 alternating draws and discards', (id) => {
    let state = newGame(id, 'turn-loop', 0);
    const deck = sorted(deckIds(id));
    for (let i = 0; i < 20; i++) {
      const player = state.current;
      if (state.step === 'draw') {
        const source = state.drawPile.length > 0 ? 'pile' : 'discard';
        state = unwrap(applyAction(state, player, { type: 'draw', source })).state;
      } else {
        const cardId = state.players[player]!.hand[0]!.id;
        state = unwrap(applyAction(state, player, { type: 'discard', cardId })).state;
      }
      expect(sorted(allCardIds(state))).toEqual(deck);
    }
  });
});
