// Card and state builders shared by the engine tests. Test-only: this module
// is not part of the public API and is not exported from index.ts. Every
// built card gets its own id from a per-file counter; ids only need to be
// unique within one test.

import { type Card, type CardId, type Color, type Face, createDeck, faceLabel } from './cards.js';
import { type MeldKind, type MeldRequirement } from './melds.js';
import { type ProfileId, PROFILES } from './profiles.js';
import { type Result } from './result.js';
import { type GameState, type PlayerIndex, other } from './state.js';

let idCounter = 0;

/** The next fresh card id, for hand-built cards the builders below do not
 *  cover, such as a double-sided Flip card. */
export const nextId = (): number => idCounter++;

/** Number card with a fixed color, e.g. n('amber', 7). */
export const n = (color: Color, value: number): Card => ({
  id: nextId(),
  front: { kind: 'number', value, color, flip: false },
  back: null,
});

/** Number card with no fixed color (Flip wild side), e.g. anyN(7). */
export const anyN = (value: number): Card => ({
  id: nextId(),
  front: { kind: 'number', value, color: null, flip: false },
  back: null,
});

/** Wild face: wild() is any color, wild('teal') is teal only. */
export const wild = (color: Color | null = null): Card => ({
  id: nextId(),
  front: { kind: 'wild', color, flip: false },
  back: null,
});

/** Block card. */
export const block = (): Card => ({ id: nextId(), front: { kind: 'block' }, back: null });

/** A meld requirement of the given kind and size. */
export const req = (kind: MeldKind, size: number): MeldRequirement => ({ kind, size });

/** The labels of faces, for assertions on how a meld was laid. */
export const faceLabels = (faces: readonly Face[]): string[] =>
  faces.map((face) => faceLabel(face));

/** The labels of the front faces of cards, for display-order assertions. */
export const frontLabels = (cards: readonly Card[]): string[] =>
  cards.map((card) => faceLabel(card.front));

// State builders. The hand-built cards above are not part of a deck, so the
// conservation checks compare against the profile's deck via `deckIds`.

/** All three profile ids, for `it.each` over the modes. */
export const PROFILE_IDS: ProfileId[] = ['standard', 'express', 'flip'];

/** The ids of the profile's unshuffled deck, for conservation checks. */
export const deckIds = (profileId: ProfileId): CardId[] =>
  createDeck(PROFILES[profileId].deck).map((card) => card.id);

/** The ids sorted ascending, so conservation checks compare sets, not order. */
export const sorted = (ids: CardId[]): CardId[] => ids.slice().sort((a, b) => a - b);

/** The value of a successful Result, or a thrown error naming the failure. */
export function unwrap<T, E>(result: Result<T, E>): T {
  if (!result.ok) {
    throw new Error(`unexpected error: ${result.error}`);
  }
  return result.value;
}

/** A copy of `state` where `player` holds exactly the cards with the ids in
 *  `handIds`, in that order. The cards come from anywhere in the game; a
 *  card that leaves the discard pile or the opponent's hand is replaced
 *  with a card from the top of the draw pile, and the cards the hand gives
 *  up go to the draw pile, so every card of the deck stays in the game.
 *  `player` becomes the current player. */
export function giveHand(state: GameState, player: PlayerIndex, handIds: CardId[]): GameState {
  const foe = other(player);
  const hand = state.players[player]!.hand;
  const pile = [...state.drawPile];
  const discard = [...state.discardPile];
  const foeHand = [...state.players[foe]!.hand];
  const wanted = new Set(handIds);

  const newHand: Card[] = [];
  const holes: Array<'discard' | 'foe'> = [];
  for (const id of handIds) {
    const ownIndex = hand.findIndex((card) => card.id === id);
    if (ownIndex !== -1) {
      newHand.push(hand[ownIndex]!);
      continue;
    }
    const pileIndex = pile.findIndex((card) => card.id === id);
    if (pileIndex !== -1) {
      newHand.push(pile[pileIndex]!);
      pile.splice(pileIndex, 1);
      continue;
    }
    const discardIndex = discard.findIndex((card) => card.id === id);
    if (discardIndex !== -1) {
      newHand.push(discard[discardIndex]!);
      discard.splice(discardIndex, 1);
      holes.push('discard');
      continue;
    }
    const foeIndex = foeHand.findIndex((card) => card.id === id);
    if (foeIndex !== -1) {
      newHand.push(foeHand[foeIndex]!);
      foeHand.splice(foeIndex, 1);
      holes.push('foe');
      continue;
    }
    throw new Error(`card ${id} is not in the game`);
  }

  // Fill the holes the hand swap left with cards from the top of the pile.
  for (const place of holes) {
    const replacement = pile.pop();
    if (replacement === undefined) {
      throw new Error('the draw pile is too small to fill the hole');
    }
    if (place === 'discard') {
      discard.push(replacement);
    } else {
      foeHand.push(replacement);
    }
  }

  const players: GameState['players'] =
    player === 0
      ? [
          { ...state.players[0]!, hand: newHand },
          { ...state.players[1]!, hand: foeHand },
        ]
      : [
          { ...state.players[0]!, hand: foeHand },
          { ...state.players[1]!, hand: newHand },
        ];
  return {
    ...state,
    players,
    drawPile: [...pile, ...hand.filter((card) => !wanted.has(card.id))],
    discardPile: discard,
    current: player,
  };
}

/** A copy of `state` with an empty draw pile and the given discard pile. The
 *  cards of the old draw pile go to player 0's hand, so every card stays in
 *  the game and the conservation checks hold. */
export function withEmptyPile(state: GameState, discardPile: Card[]): GameState {
  const moved = state.drawPile;
  const players: GameState['players'] = [
    { ...state.players[0]!, hand: [...state.players[0]!.hand, ...moved] },
    state.players[1]!,
  ];
  return { ...state, players, drawPile: [], discardPile };
}

/** A copy of `state` for `player` in the play step: `player` holds exactly
 *  `handIds`, works on the milestone at index `milestoneIndex` and may lay
 *  down. */
export function layDownSetup(
  state: GameState,
  player: PlayerIndex,
  handIds: CardId[],
  milestoneIndex = 0,
): GameState {
  const withHand = giveHand(state, player, handIds);
  const players: GameState['players'] =
    player === 0
      ? [{ ...withHand.players[0]!, milestone: milestoneIndex }, withHand.players[1]!]
      : [withHand.players[0]!, { ...withHand.players[1]!, milestone: milestoneIndex }];
  return { ...withHand, players, step: 'play', drawnCardId: null };
}
