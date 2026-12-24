// Block rules and the empty-draw-pile rule. Pure unit tests: every edge
// state is built by editing a copy of the `newGame` output, so every card
// stays in the game and the conservation checks compare against the full deck.

import { describe, expect, it } from 'vitest';

import { applyAction } from './actions.js';
import { type Card, faceOf } from './cards.js';
import { type GameState, type PlayerIndex, allCardIds, newGame, duelOpponent } from './state.js';
import { deckIds, sorted, unwrap, withEmptyPile } from './test-helpers.js';

const isBlock = (card: Card, state: GameState): boolean =>
  faceOf(card, state.side).kind === 'block';

/** Returns the players array with `player`'s hand replaced. */
function setHand(state: GameState, player: PlayerIndex, hand: Card[]): GameState['players'] {
  return player === 0
    ? [{ ...state.players[0]!, hand }, state.players[1]!]
    : [state.players[0]!, { ...state.players[1]!, hand }];
}

/** Finds a real Block card (own hand, opponent hand, then draw pile) and
 *  moves it into `player`'s hand. Every other card keeps its place. */
function placeBlockInHand(
  state: GameState,
  player: PlayerIndex,
): { state: GameState; block: Card } {
  const own = state.players[player]!.hand;
  const ownIndex = own.findIndex((card) => isBlock(card, state));
  if (ownIndex !== -1) {
    const block = own[ownIndex]!;
    const rest = own.filter((_, i) => i !== ownIndex);
    return { state: { ...state, players: setHand(state, player, [...rest, block]) }, block };
  }
  const foe = duelOpponent(player, 2);
  const foeIndex = state.players[foe]!.hand.findIndex((card) => isBlock(card, state));
  if (foeIndex !== -1) {
    const block = state.players[foe]!.hand[foeIndex]!;
    const foeRest = state.players[foe]!.hand.filter((_, i) => i !== foeIndex);
    return {
      state: {
        ...state,
        players: setHand({ ...state, players: setHand(state, foe, foeRest) }, player, [
          ...own,
          block,
        ]),
      },
      block,
    };
  }
  const pileIndex = state.drawPile.findIndex((card) => isBlock(card, state));
  if (pileIndex !== -1) {
    const block = state.drawPile[pileIndex]!;
    const rest = [...state.drawPile.slice(0, pileIndex), ...state.drawPile.slice(pileIndex + 1)];
    return {
      state: { ...state, players: setHand(state, player, [...own, block]), drawPile: rest },
      block,
    };
  }
  throw new Error('no block in the state');
}

/** A state in the play step for `player`, holding `block` plus the given hand. */
function inPlayStep(state: GameState, player: PlayerIndex, hand: Card[]): GameState {
  return {
    ...state,
    players: setHand(state, player, hand),
    current: player,
    step: 'play',
    drawnCardId: null,
  };
}

describe('applyAction discard of a block', () => {
  it('gives the same player another turn', () => {
    const state = newGame('standard', 'block-turn', 0);
    const { state: withBlock, block } = placeBlockInHand(state, 0);
    const edited = inPlayStep(withBlock, 0, withBlock.players[0]!.hand);
    expect(sorted(allCardIds(edited))).toEqual(sorted(deckIds('standard')));

    const result = unwrap(applyAction(edited, 0, { type: 'discard', cardId: block.id }));
    expect(result.state.current).toBe(0);
    expect(result.state.step).toBe('draw');
    expect(result.state.drawnCardId).toBeNull();
    expect(result.state.wentOut).toBeNull();
    expect(result.state.discardPile[result.state.discardPile.length - 1]!.id).toBe(block.id);
    expect(result.events).toEqual([
      { type: 'discarded', player: 0, cardId: block.id },
      { type: 'blocked', player: 1 },
      { type: 'turnSkipped', player: 1 },
    ]);
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));
  });

  it('gives the same player another turn for player 1 as well', () => {
    const state = newGame('standard', 'block-turn-p1', 0);
    const { state: withBlock, block } = placeBlockInHand(state, 1);
    const edited = inPlayStep(withBlock, 1, withBlock.players[1]!.hand);

    const result = unwrap(applyAction(edited, 1, { type: 'discard', cardId: block.id }));
    expect(result.state.current).toBe(1);
    expect(result.state.step).toBe('draw');
    expect(result.events).toEqual([
      { type: 'discarded', player: 1, cardId: block.id },
      { type: 'blocked', player: 0 },
      { type: 'turnSkipped', player: 0 },
    ]);
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));
  });

  it('ends the hand without a block when the block is the last card', () => {
    const state = newGame('standard', 'block-last', 0);
    const { state: withBlock, block } = placeBlockInHand(state, 0);
    // Player 0 keeps only the block; the rest of the hand goes to the draw pile.
    const handWithoutBlock = withBlock.players[0]!.hand.filter((card) => card.id !== block.id);
    const edited = inPlayStep(
      { ...withBlock, drawPile: [...handWithoutBlock, ...withBlock.drawPile] },
      0,
      [block],
    );
    expect(sorted(allCardIds(edited))).toEqual(sorted(deckIds('standard')));

    const result = unwrap(applyAction(edited, 0, { type: 'discard', cardId: block.id }));
    // The block was the last card: the hand ends without a block effect,
    // scores the hands and deals the next hand.
    expect(result.state.handNumber).toBe(2);
    expect(result.state.step).toBe('draw');
    expect(result.state.wentOut).toBeNull();
    const types = result.events.map((event) => event.type);
    expect(types).not.toContain('blocked');
    expect(types).not.toContain('turnSkipped');
    expect(result.events).toEqual([
      { type: 'discarded', player: 0, cardId: block.id },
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
  });
});

describe('applyAction draw with an empty draw pile', () => {
  it('reshuffles the discard pile and draws from it', () => {
    const state = newGame('standard', 'reshuffle', 0);
    // Move 9 cards from the top of the draw pile onto the discard pile: 10 discards, 0 draws.
    const moved = state.drawPile.slice(-9);
    const restOfPile = state.drawPile.slice(0, -9);
    const edited = withEmptyPile({ ...state, drawPile: restOfPile }, [
      ...state.discardPile,
      ...moved,
    ]);
    const oldTop = edited.discardPile[edited.discardPile.length - 1]!;
    expect(sorted(allCardIds(edited))).toEqual(sorted(deckIds('standard')));

    const result = unwrap(applyAction(edited, edited.current, { type: 'draw', source: 'pile' }));
    // 10 discards - 1 kept top - 1 drawn = 8 in the draw pile, 1 in the discard.
    expect(result.state.drawPile).toHaveLength(8);
    expect(result.state.discardPile).toHaveLength(1);
    expect(result.state.discardPile[0]!.id).toBe(oldTop.id);
    expect(result.state.reshufflesThisHand).toBe(1);
    expect(result.state.step).toBe('play');
    expect(result.events[0]).toEqual({ type: 'reshuffled', drawCount: 9 });
    expect(result.events).toHaveLength(2);
    expect(result.events[1]).toMatchObject({ type: 'drew', source: 'pile' });
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));
  });

  it('reshuffles deterministically for the same state', () => {
    const state = newGame('standard', 'reshuffle-deterministic', 0);
    const moved = state.drawPile.slice(-9);
    const edited = withEmptyPile({ ...state, drawPile: state.drawPile.slice(0, -9) }, [
      ...state.discardPile,
      ...moved,
    ]);

    const first = unwrap(applyAction(edited, edited.current, { type: 'draw', source: 'pile' }));
    const second = unwrap(applyAction(edited, edited.current, { type: 'draw', source: 'pile' }));
    expect(second).toEqual(first);
    expect(first.state.drawPile.map((card) => card.id)).toEqual(
      second.state.drawPile.map((card) => card.id),
    );
  });

  it('ends the hand and deals the next when only the starting discard is left', () => {
    const state = newGame('standard', 'reshuffle-one', 0);
    const edited = withEmptyPile(state, state.discardPile); // 1 discard, 0 draws
    const result = unwrap(applyAction(edited, edited.current, { type: 'draw', source: 'pile' }));
    // The hand ends with nobody going out: both hands score (player 0 holds
    // the whole old draw pile on top of the hand) and the next hand is dealt.
    expect(result.state.handNumber).toBe(2);
    expect(result.state.step).toBe('draw');
    expect(result.state.wentOut).toBeNull();
    expect(result.events.map((event) => event.type)).toEqual(['handEnded', 'handStarted']);
    expect(result.events[0]).toMatchObject({ type: 'handEnded', handNumber: 1, wentOut: null });
    expect(result.events[1]).toMatchObject({ type: 'handStarted', handNumber: 2 });
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));
  });

  it('ends the hand and deals the next when both piles are empty', () => {
    const state = newGame('standard', 'reshuffle-none', 0);
    const edited = withEmptyPile(state, []);
    const result = unwrap(applyAction(edited, edited.current, { type: 'draw', source: 'pile' }));
    expect(result.state.handNumber).toBe(2);
    expect(result.state.step).toBe('draw');
    expect(result.state.wentOut).toBeNull();
    expect(result.events.map((event) => event.type)).toEqual(['handEnded', 'handStarted']);
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));
  });

  it('ends the hand when the draw pile runs out a second time in the same hand', () => {
    const state = newGame('standard', 'reshuffle-cap', 0);
    // First exhaustion: move 9 cards from the draw pile onto the discard
    // pile, so the reshuffled draw pile holds 9 cards.
    const moved = state.drawPile.slice(-9);
    const edited = withEmptyPile({ ...state, drawPile: state.drawPile.slice(0, -9) }, [
      ...state.discardPile,
      ...moved,
    ]);
    const afterFirst = unwrap(
      applyAction(edited, edited.current, { type: 'draw', source: 'pile' }),
    );
    expect(afterFirst.state.reshufflesThisHand).toBe(1);
    expect(afterFirst.state.drawPile).toHaveLength(8);

    // Discard the drawn card to end the turn, as a real turn would.
    const afterDiscard = unwrap(
      applyAction(afterFirst.state, afterFirst.state.current, {
        type: 'discard',
        cardId: afterFirst.state.drawnCardId!,
      }),
    );

    // Second exhaustion: the reshuffled draw pile runs out again. Move its
    // last cards onto the discard pile; the next pile draw finds an empty
    // draw pile with cards to reshuffle, but this hand reshuffled once.
    const secondEdited: GameState = {
      ...afterDiscard.state,
      drawPile: [],
      discardPile: [...afterDiscard.state.discardPile, ...afterDiscard.state.drawPile],
    };
    const result = unwrap(
      applyAction(secondEdited, secondEdited.current, { type: 'draw', source: 'pile' }),
    );

    // The hand ends with nobody going out: no second reshuffle happens, both
    // hands score and the next hand is dealt.
    expect(result.state.handNumber).toBe(2);
    expect(result.state.step).toBe('draw');
    expect(result.state.wentOut).toBeNull();
    expect(result.state.reshufflesThisHand).toBe(0); // the new hand starts fresh
    expect(result.events.map((event) => event.type)).toEqual(['handEnded', 'handStarted']);
    expect(result.events[0]).toMatchObject({ type: 'handEnded', handNumber: 1, wentOut: null });
    expect(result.events[1]).toMatchObject({ type: 'handStarted', handNumber: 2 });
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('standard')));
  });

  it('does not reshuffle when the draw pile still has cards', () => {
    const state = newGame('standard', 'no-reshuffle', 0);
    const result = unwrap(applyAction(state, state.current, { type: 'draw', source: 'pile' }));
    expect(result.events).toEqual([
      { type: 'drew', player: state.current, source: 'pile', cardId: result.state.drawnCardId },
    ]);
    expect(result.state.reshufflesThisHand).toBe(0);
  });
});
