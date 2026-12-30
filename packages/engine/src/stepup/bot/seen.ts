import { nextInt, seedRng } from '../../rng.js';
import { nextActive, type PlayerIndex } from '../../state.js';
import { STEPUP_TOP_NUMBER, type StepupCard } from '../cards.js';
import { type StepupView } from '../view.js';

export function numberOf(card: StepupCard | undefined): number {
  return card?.kind === 'number' ? card.value : 0;
}

export function fitsNumber(card: StepupCard, number: number): boolean {
  return card.kind === 'wild' || card.value === number + 1;
}

export function raised(number: number): number {
  return (number + 1) % STEPUP_TOP_NUMBER;
}

export function nextTop(view: StepupView): number {
  const active = view.players.flatMap((player, seat) => (player.out ? [] : [seat as PlayerIndex]));
  return numberOf(view.players[nextActive(view.you, active)]!.pileTop ?? undefined);
}

export function randomLooking<T>(view: StepupView, tag: string, items: readonly T[]): T {
  const moment = [
    tag,
    view.you,
    view.handNumber,
    view.drawCount,
    view.asideCount,
    ...view.players.flatMap((player) => [
      player.pileCount,
      ...player.discards.map((cards) => cards.length),
    ]),
  ];
  return items[nextInt(seedRng(moment.join('|')), items.length)[0]]!;
}
