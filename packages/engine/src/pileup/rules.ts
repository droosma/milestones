import { type PileCard } from './cards.js';
import { type PileState } from './state.js';

function holdsColorInPlay(state: PileState, hand: readonly PileCard[]): boolean {
  return state.color !== null && hand.some((card) => card.face.color === state.color);
}

export function addsToPenalty(state: PileState, card: PileCard): boolean {
  const { kind } = card.face;
  return kind === 'wildFour' || (kind === 'plusTwo' && state.penalty?.kind === 'plusTwo');
}

function matches(state: PileState, card: PileCard): boolean {
  const { face } = card;
  const top = state.discardPile[state.discardPile.length - 1]!.face;
  if (face.color === null || state.color === null || face.color === state.color) {
    return true;
  }
  if (face.kind === 'number') {
    return top.kind === 'number' && top.value === face.value;
  }
  return top.kind === face.kind;
}

export type PileFit = 'ok' | 'card-does-not-fit' | 'wild-four-not-allowed';

export function mayPlay(state: PileState, hand: readonly PileCard[], card: PileCard): PileFit {
  if (state.penalty !== null) {
    return addsToPenalty(state, card) ? 'ok' : 'card-does-not-fit';
  }
  if (state.step === 'drawn' && card.id !== state.drawnCardId) {
    return 'card-does-not-fit';
  }
  if (!matches(state, card)) {
    return 'card-does-not-fit';
  }
  if (card.face.kind === 'wildFour' && holdsColorInPlay(state, hand)) {
    return 'wild-four-not-allowed';
  }
  return 'ok';
}
