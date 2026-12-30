import { type CardId, type Color, COLORS } from '../cards.js';

export const STEPUP_TOP_NUMBER = 12;

export type StepupCard =
  { id: CardId; kind: 'number'; color: Color; value: number } | { id: CardId; kind: 'wild' };

export function createStepupDeck(): StepupCard[] {
  const deck: StepupCard[] = [];
  for (const color of COLORS) {
    for (let value = 1; value <= STEPUP_TOP_NUMBER; value++) {
      for (let copy = 0; copy < 3; copy++) {
        deck.push({ id: deck.length, kind: 'number', color, value });
      }
    }
  }
  for (let copy = 0; copy < 16; copy++) {
    deck.push({ id: deck.length, kind: 'wild' });
  }
  return deck;
}
