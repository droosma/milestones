// The Flip mechanic (DESIGN.md 5): discarding a card that shows a flip mark
// switches the side in play and turns both piles over, while hands and melds
// stay as they are. Pure unit tests: every edge state is built by editing a
// copy of the `newGame` output with real deck cards, so every card stays in
// the game and the conservation checks compare against the full Flip deck.

import { describe, expect, it } from 'vitest';

import { type ActionError, applyAction } from './actions.js';
import { type Card, type CardId, type Side, createDeck, faceOf } from './cards.js';
import { formMeld } from './melds.js';
import { type ProfileId, PROFILES } from './profiles.js';
import { type Result } from './result.js';
import { type GameState, type PlayerIndex, allCardIds, newGame } from './state.js';
import { faceLabels } from './test-helpers.js';

const deckIds = (profileId: ProfileId): CardId[] =>
  createDeck(PROFILES[profileId].deck).map((card) => card.id);

const sorted = (ids: CardId[]): CardId[] => ids.slice().sort((a, b) => a - b);

function unwrap<T>(result: Result<T, ActionError>): T {
  if (!result.ok) {
    throw new Error(`unexpected error: ${result.error}`);
  }
  return result.value;
}

/** True when the card shows a flip mark on `side`. */
const isFlipMarked = (card: Card, side: Side): boolean => {
  const face = faceOf(card, side);
  return face.kind !== 'block' && face.flip;
};

/** Returns the players array with `player`'s hand replaced. */
function setHand(state: GameState, player: PlayerIndex, hand: Card[]): GameState['players'] {
  return player === 0
    ? [{ ...state.players[0]!, hand }, state.players[1]!]
    : [state.players[0]!, { ...state.players[1]!, hand }];
}

/** Finds a real flip-marked card on `side` (own hand first, then the draw
 *  pile) and moves it into `player`'s hand. Every other card keeps its
 *  place, so the conservation checks hold. */
function placeFlipMarkedInHand(
  state: GameState,
  player: PlayerIndex,
  side: Side,
): { state: GameState; card: Card } {
  const own = state.players[player]!.hand;
  const ownIndex = own.findIndex((card) => isFlipMarked(card, side));
  if (ownIndex !== -1) {
    const card = own[ownIndex]!;
    const rest = own.filter((_, i) => i !== ownIndex);
    return { state: { ...state, players: setHand(state, player, [...rest, card]) }, card };
  }
  const pileIndex = state.drawPile.findIndex((card) => isFlipMarked(card, side));
  if (pileIndex !== -1) {
    const card = state.drawPile[pileIndex]!;
    const rest = [...state.drawPile.slice(0, pileIndex), ...state.drawPile.slice(pileIndex + 1)];
    return {
      state: { ...state, players: setHand(state, player, [...own, card]), drawPile: rest },
      card,
    };
  }
  throw new Error('no flip-marked card in the state');
}

/** Takes the first card of the draw pile that matches `matches` and moves it
 *  into `player`'s hand. Every other card keeps its place. */
function takeFromPile(
  state: GameState,
  player: PlayerIndex,
  matches: (card: Card) => boolean,
): { state: GameState; card: Card } {
  const index = state.drawPile.findIndex(matches);
  if (index === -1) {
    throw new Error('no matching card in the draw pile');
  }
  const card = state.drawPile[index]!;
  const rest = [...state.drawPile.slice(0, index), ...state.drawPile.slice(index + 1)];
  const hand = state.players[player]!.hand;
  return {
    state: { ...state, players: setHand(state, player, [...hand, card]), drawPile: rest },
    card,
  };
}

/** A state in the play step for `player`, holding `hand`. */
function inPlayStep(state: GameState, player: PlayerIndex, hand: Card[]): GameState {
  return {
    ...state,
    players: setHand(state, player, hand),
    current: player,
    step: 'play',
    drawnCardId: null,
  };
}

const numberValue = (card: Card, side: Side): number | null => {
  const face = faceOf(card, side);
  return face.kind === 'number' ? face.value : null;
};

describe('applyAction discard of a flip-marked card', () => {
  it('switches to the wild side, turns both piles over and emits flipped', () => {
    const state = newGame('flip', 'flip-color', 0);
    const { state: withCard, card } = placeFlipMarkedInHand(state, 0, 'color');
    const edited = inPlayStep(withCard, 0, withCard.players[0]!.hand);
    expect(sorted(allCardIds(edited))).toEqual(sorted(deckIds('flip')));
    const oldPileIds = edited.discardPile.map((c) => c.id);
    const oldDrawIds = edited.drawPile.map((c) => c.id);

    const result = unwrap(applyAction(edited, 0, { type: 'discard', cardId: card.id }));

    // The side in play switched to the wild side.
    expect(result.state.side).toBe('wild');
    // The discard pile is turned over: the card just played is at the bottom.
    expect(result.state.discardPile.map((c) => c.id)).toEqual([
      card.id,
      ...[...oldPileIds].reverse(),
    ]);
    // The draw pile is turned over: its order is reversed.
    expect(result.state.drawPile.map((c) => c.id)).toEqual([...oldDrawIds].reverse());
    // Hands and melds are unchanged: the hand lost exactly the discarded card.
    expect(result.state.players[0]!.hand).toHaveLength(edited.players[0]!.hand.length - 1);
    expect(result.state.players[1]!).toEqual(edited.players[1]!);
    expect(result.state.step).toBe('draw');
    expect(result.state.current).toBe(1);
    // The flipped event comes after the discarded event.
    expect(result.events).toEqual([
      { type: 'discarded', player: 0, cardId: card.id },
      { type: 'flipped', player: 0, side: 'wild' },
    ]);
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('flip')));
  });

  it('switches back to the color side when a wild-side card is discarded', () => {
    const state = newGame('flip', 'flip-color', 0);
    const { state: withCard, card } = placeFlipMarkedInHand(state, 0, 'color');
    const flipped = unwrap(
      applyAction(inPlayStep(withCard, 0, withCard.players[0]!.hand), 0, {
        type: 'discard',
        cardId: card.id,
      }),
    ).state;
    expect(flipped.side).toBe('wild');

    // On the wild side the flip mark is on the back of the card.
    const { state: withWild, card: wildCard } = placeFlipMarkedInHand(flipped, 1, 'wild');
    const edited = inPlayStep(withWild, 1, withWild.players[1]!.hand);
    expect(sorted(allCardIds(edited))).toEqual(sorted(deckIds('flip')));

    const result = unwrap(applyAction(edited, 1, { type: 'discard', cardId: wildCard.id }));
    expect(result.state.side).toBe('color');
    expect(result.state.discardPile[0]!.id).toBe(wildCard.id);
    expect(result.events).toEqual([
      { type: 'discarded', player: 1, cardId: wildCard.id },
      { type: 'flipped', player: 1, side: 'color' },
    ]);
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('flip')));
  });

  it('never flips on the first discard of a hand: it is dealt, not discarded', () => {
    // Seed 'first-8' deals a flip-marked card as the starting discard.
    const state = newGame('flip', 'first-8', 0);
    expect(isFlipMarked(state.discardPile[0]!, 'color')).toBe(true);
    // The deal alone never switches the side: each hand starts on color.
    expect(state.side).toBe('color');
    expect(sorted(allCardIds(state))).toEqual(sorted(deckIds('flip')));
  });

  it('lays down with the wild faces after a flip', () => {
    const state = newGame('flip', 'flip-1', 0);
    const { state: withCard, card } = placeFlipMarkedInHand(state, 0, 'color');
    const flipped = unwrap(
      applyAction(inPlayStep(withCard, 0, withCard.players[0]!.hand), 0, {
        type: 'discard',
        cardId: card.id,
      }),
    ).state;
    expect(flipped.side).toBe('wild');

    // Two color runs of 2 (milestone 1) from wild-side number cards.
    let laid = flipped;
    const picks: Card[] = [];
    for (const value of [5, 6, 8, 9]) {
      const taken = takeFromPile(laid, 1, (c) => numberValue(c, 'wild') === value);
      laid = taken.state;
      picks.push(taken.card);
    }
    expect(sorted(allCardIds(laid))).toEqual(sorted(deckIds('flip')));

    const inPlay = { ...laid, step: 'play' as const, drawnCardId: null };
    const result = unwrap(
      applyAction(inPlay, 1, {
        type: 'layDown',
        groups: [
          { cardIds: [picks[0]!.id, picks[1]!.id] },
          { cardIds: [picks[2]!.id, picks[3]!.id] },
        ],
      }),
    );

    const melds = result.state.players[1]!.melds;
    expect(melds).toHaveLength(2);
    for (const meld of melds) {
      expect(meld.kind).toBe('colorRun');
      // A color run of only wild-side cards has no color yet.
      expect(meld.color).toBeNull();
    }
    // The lay-down used the wild faces, not the color-side fronts.
    expect(faceLabels(melds[0]!.faces)).toEqual(['any-5', 'any-6']);
    expect(faceLabels(melds[1]!.faces)).toEqual(['any-8', 'any-9']);
    for (const meld of melds) {
      expect(faceLabels(meld.faces)).not.toEqual(faceLabels(meld.cards.map((c) => c.front)));
    }
    expect(result.events).toEqual([{ type: 'laidDown', player: 1, milestone: 0 }]);
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('flip')));
  });

  it('keeps the faces of melds laid before a flip', () => {
    const state = newGame('flip', 'flip-1', 0);
    // Lay a set of two 7s on the color side first.
    let laid = state;
    const setCards: Card[] = [];
    for (let i = 0; i < 2; i++) {
      const taken = takeFromPile(laid, 0, (c) => numberValue(c, 'color') === 7);
      laid = taken.state;
      setCards.push(taken.card);
    }
    const meld = unwrap(formMeld({ kind: 'set', size: 2 }, setCards, 'color'));
    // As in a real game: the laid cards leave the hand and go into the melds.
    const withMeld: GameState = {
      ...laid,
      players: [
        {
          ...laid.players[0]!,
          hand: laid.players[0]!.hand.filter((c) => !setCards.includes(c)),
          melds: [meld],
        },
        laid.players[1]!,
      ],
    };

    const { state: withCard, card } = placeFlipMarkedInHand(withMeld, 0, 'color');
    const edited = inPlayStep(withCard, 0, withCard.players[0]!.hand);
    const result = unwrap(applyAction(edited, 0, { type: 'discard', cardId: card.id }));

    expect(result.state.side).toBe('wild');
    // The meld keeps the faces it was laid with, on the color side.
    expect(result.state.players[0]!.melds[0]).toEqual(meld);
    expect(faceLabels(result.state.players[0]!.melds[0]!.faces)).toEqual(faceLabels(meld.faces));
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('flip')));
  });

  it('does not flip when the flip-marked card is the last card of the hand', () => {
    const state = newGame('flip', 'flip-1', 0);
    const { state: withCard, card } = placeFlipMarkedInHand(state, 0, 'color');
    // Player 0 keeps only the flip-marked card; the rest goes to the draw pile.
    const handWithoutCard = withCard.players[0]!.hand.filter((c) => c.id !== card.id);
    const edited = inPlayStep(
      { ...withCard, drawPile: [...handWithoutCard, ...withCard.drawPile] },
      0,
      [card],
    );
    expect(sorted(allCardIds(edited))).toEqual(sorted(deckIds('flip')));

    const result = unwrap(applyAction(edited, 0, { type: 'discard', cardId: card.id }));
    // Going out ends the hand: no flip happens.
    expect(result.events.map((event) => event.type)).toEqual([
      'discarded',
      'wentOut',
      'handEnded',
      'handStarted',
    ]);
    expect(result.state.handNumber).toBe(2);
    // The next hand starts on the color side.
    expect(result.state.side).toBe('color');
    expect(sorted(allCardIds(result.state))).toEqual(sorted(deckIds('flip')));
  });

  it('is deterministic for the same state', () => {
    const state = newGame('flip', 'flip-1', 0);
    const { state: withCard, card } = placeFlipMarkedInHand(state, 0, 'color');
    const edited = inPlayStep(withCard, 0, withCard.players[0]!.hand);

    const first = unwrap(applyAction(edited, 0, { type: 'discard', cardId: card.id }));
    const second = unwrap(applyAction(edited, 0, { type: 'discard', cardId: card.id }));
    expect(second).toEqual(first);
    expect(first.state.drawPile.map((c) => c.id)).toEqual(second.state.drawPile.map((c) => c.id));
  });
});
