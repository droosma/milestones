import { type PlayerIndex } from '../state.js';
import { type StepupCard } from './cards.js';
import { type StepupSource, type StepupState } from './state.js';

export type StepupBuild = { from: StepupSource; onto: number };

export function fitsOn(card: StepupCard, building: readonly StepupCard[]): boolean {
  return card.kind === 'wild' || card.value === building.length + 1;
}

export function stepupBuilds(state: StepupState, player: PlayerIndex): StepupBuild[] {
  const { hand, pile, discards } = state.players[player]!;
  const sources: { from: StepupSource; card: StepupCard | undefined }[] = [
    ...hand.map((card) => ({ from: { kind: 'hand' as const, cardId: card.id }, card })),
    { from: { kind: 'own' }, card: pile.at(-1) },
    ...discards.map((cards, index) => ({
      from: { kind: 'discard' as const, pile: index },
      card: cards.at(-1),
    })),
  ];
  return sources.flatMap(({ from, card }) =>
    card
      ? state.building.flatMap((building, onto) => (fitsOn(card, building) ? [{ from, onto }] : []))
      : [],
  );
}
