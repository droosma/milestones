import { DOZEN_COLUMNS, DOZEN_ROWS } from '@milestones/engine';

import type { DozenStep } from '../data/dozenGame';

export const TRAVEL_MS = 420;

export type Spot = string;

export type Face = Spot | { column: Spot[]; value: number };

export type Flight =
  | { type: 'fly'; from: Spot; to: Spot; back: boolean; delay: number }
  | { type: 'leave'; face: Face; from: Spot; to: Spot; delay: number }
  | { type: 'turn'; to: Spot; delay: number };

type Cleared = Extract<DozenStep, { type: 'cleared' }>;

const columnSpots = (seat: number, column: number): Spot[] =>
  Array.from({ length: DOZEN_ROWS }, (_, row) => `${seat}-${row * DOZEN_COLUMNS + column}`);

export function dozenFlights(steps: readonly DozenStep[]): Flight[] {
  const clearedAt = (seat: number, slot: number): Cleared | undefined =>
    steps.find(
      (step): step is Cleared =>
        step.type === 'cleared' && step.seat === seat && step.column === slot % DOZEN_COLUMNS,
    );
  const faceOfColumn = ({ seat, column, value }: Cleared): Face => ({
    column: columnSpots(seat, column),
    value,
  });

  return steps.flatMap((step): Flight[] => {
    const { seat } = step;
    if (step.type === 'drew') {
      return [
        seat === 0
          ? { type: 'fly', from: 'draw', to: 'held', back: true, delay: 0 }
          : { type: 'leave', face: 'draw', from: 'draw', to: `seat-${seat}`, delay: 0 },
      ];
    }
    if (step.type === 'cleared') {
      const face = faceOfColumn(step);
      return columnSpots(seat, step.column).map((spot) => ({
        type: 'leave',
        face,
        from: spot,
        to: 'discard',
        delay: TRAVEL_MS,
      }));
    }
    const slot = `${seat}-${step.slot}`;
    const cleared = clearedAt(seat, step.slot);
    if (step.type === 'turnedUp') {
      const source = seat === 0 ? 'held' : 'draw';
      return [
        ...(cleared ? [] : [{ type: 'turn' as const, to: slot, delay: 0 }]),
        { type: 'leave', face: 'discard', from: source, to: 'discard', delay: 0 },
      ];
    }
    const source = seat === 0 ? 'held' : step.from;
    return [
      cleared
        ? { type: 'leave', face: faceOfColumn(cleared), from: source, to: slot, delay: 0 }
        : {
            type: 'fly',
            from: source,
            to: slot,
            back: seat !== 0 && step.from === 'draw',
            delay: 0,
          },
      { type: 'leave', face: 'discard', from: slot, to: 'discard', delay: 0 },
    ];
  });
}
