import type { StepupCard } from '@milestones/engine';

import type { StepupStep } from '../data/stepupGame';

export const TRAVEL_MS = 420;
export const TURN_MS = 620;
export const GAP_MS = 300;
export const MAX_MS = 2000;

export type Spot = string;

export type Flight =
  | { type: 'fly'; card: StepupCard; from: Spot; to: Spot; delay: number }
  | { type: 'lift'; card: StepupCard; from: Spot; delay: number }
  | { type: 'turn'; to: Spot; delay: number };

function sourceOf(step: Extract<StepupStep, { type: 'built' }>): Spot {
  const { seat, from, pile, card } = step;
  if (from === 'own') return seat === 0 ? 'own' : `seat-own-${seat}`;
  if (from === 'discard') return seat === 0 ? `discard-${pile}` : `theirs-${seat}-${pile}`;
  return seat === 0 ? `hand-${card.id}` : `seat-${seat}`;
}

export function stepupFlights(steps: readonly StepupStep[]): Flight[] {
  return steps.map((step): Flight => {
    const { seat } = step;
    if (step.type === 'turned') {
      return { type: 'turn', to: seat === 0 ? 'own' : `seat-own-${seat}`, delay: 0 };
    }
    if (step.type === 'setAside') {
      return { type: 'lift', card: step.card, from: `build-${step.onto}`, delay: TRAVEL_MS };
    }
    if (step.type === 'discarded') {
      return {
        type: 'fly',
        card: step.card,
        from: seat === 0 ? `hand-${step.card.id}` : `seat-${seat}`,
        to: seat === 0 ? `discard-${step.pile}` : `theirs-${seat}-${step.pile}`,
        delay: 0,
      };
    }
    return {
      type: 'fly',
      card: step.card,
      from: sourceOf(step),
      to: `build-${step.onto}`,
      delay: 0,
    };
  });
}

export const lengthOf = (flights: readonly Flight[]): number =>
  Math.max(0, ...flights.map((f) => f.delay + (f.type === 'turn' ? TURN_MS : TRAVEL_MS)));

export function waitFor(now: number, free: number, length: number): number {
  return Math.max(0, Math.min(free - now, MAX_MS - length));
}
