import { nextActive, type PlayerIndex } from '../../state.js';
import { createDozenDeck } from '../cards.js';
import { DOZEN_COLUMNS, DOZEN_ROWS } from '../state.js';
import { type DozenView, type DozenViewSlot } from '../view.js';

const DECK = createDozenDeck();
const DECK_SUM = DECK.reduce((sum, card) => sum + card.value, 0);

export function unseenAverage(view: DozenView): number {
  const seen = view.players.flatMap((player) =>
    player.grid.flatMap((slot) => (slot === null || slot === 'down' ? [] : [slot])),
  );
  seen.push(view.discardTop, ...(view.drawn ? [view.drawn] : []));
  const sum = seen.reduce((total, card) => total - card.value, DECK_SUM);
  return sum / (DECK.length - seen.length);
}

export function upValue(slot: DozenViewSlot | undefined): number | null {
  return slot === null || slot === undefined || slot === 'down' ? null : slot.value;
}

export function filled(grid: readonly DozenViewSlot[]): number[] {
  return grid.flatMap((slot, index) => (slot === null ? [] : [index]));
}

export function faceDown(grid: readonly DozenViewSlot[]): number[] {
  return grid.flatMap((slot, index) => (slot === 'down' ? [index] : []));
}

export function mates(slot: number): number[] {
  return Array.from(
    { length: DOZEN_ROWS },
    (_, row) => row * DOZEN_COLUMNS + (slot % DOZEN_COLUMNS),
  ).filter((other) => other !== slot);
}

export function completes(grid: readonly DozenViewSlot[], slot: number, value: number): boolean {
  return mates(slot).every((other) => upValue(grid[other]) === value);
}

export function total(grid: readonly DozenViewSlot[], average: number): number {
  return grid.reduce<number>(
    (sum, slot) => sum + (slot === 'down' ? average : (slot?.value ?? 0)),
    0,
  );
}

export function nextSeat(view: DozenView): PlayerIndex {
  const active = view.players.flatMap((player, seat) => (player.out ? [] : [seat as PlayerIndex]));
  return nextActive(view.you, active);
}

export function randomLooking<T>(view: DozenView, items: readonly T[]): T {
  const fact =
    view.handNumber * 31 + view.drawCount * 7 + view.discardCount * 3 + view.discardTop.id;
  return items[(fact + view.you) % items.length]!;
}
