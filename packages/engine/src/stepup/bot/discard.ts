import { type StepupAction } from '../actions.js';
import { STEPUP_TOP_NUMBER, type StepupCard } from '../cards.js';
import { type StepupView } from '../view.js';
import { numberOf } from './seen.js';

const EQUAL = 0;
const NEXT_LOWER = 1;
const EMPTY_PILE = 2;
const LOWER = 3;
const BURIES = 4;
const WILD = 5;

function rank(card: StepupCard, pile: readonly StepupCard[]): number {
  if (card.kind === 'wild') {
    return WILD;
  }
  const top = pile.at(-1);
  if (top === undefined) {
    return EMPTY_PILE;
  }
  const below = numberOf(top) - card.value;
  if (top.kind === 'wild' || below < 0) {
    return BURIES;
  }
  return below === 0 ? EQUAL : below === 1 ? NEXT_LOWER : LOWER;
}

export function orderedDiscard(view: StepupView): StepupAction {
  const { discards } = view.players[view.you]!;
  const choices = view.hand.flatMap((card) =>
    discards.map((cards, pile) => ({
      cardId: card.id,
      pile,
      cost: rank(card, cards) * STEPUP_TOP_NUMBER * 2 - numberOf(card) + numberOf(cards.at(-1)),
    })),
  );
  const { cardId, pile } = choices.reduce((best, choice) =>
    choice.cost < best.cost ? choice : best,
  );
  return { type: 'endTurn', cardId, pile };
}
