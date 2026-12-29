import { type CardId, type Color } from '../cards.js';

export type DozenCard = { id: CardId; value: number };

export function createDozenDeck(): DozenCard[] {
  const values = [...Array<number>(4).fill(-2), ...Array<number>(10).fill(-1)];
  for (let value = 0; value <= 12; value++) {
    values.push(...Array<number>(10).fill(value));
  }
  return values.map((value, id) => ({ id, value }));
}

export function dozenColor(value: number): Color {
  if (value <= 0) return 'teal';
  if (value <= 4) return 'amber';
  return value <= 8 ? 'violet' : 'coral';
}
