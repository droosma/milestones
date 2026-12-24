// The order in which the hand shows: a choice of the look, kept on this device.
// It changes no rule, and the view keeps the hand as the server dealt it.

import { useSyncExternalStore } from 'react';

import { COLORS, type Card, type Side, faceOf } from '@milestones/engine';

export type HandOrder = 'number' | 'color';

const KEY = 'milestones.handOrder';

/** The hand by number then color, or by color then number, on the side in play.
 *  Wild cards, then blocks, stand at the right in both orders. */
export function sortHand(cards: readonly Card[], side: Side, order: HandOrder): Card[] {
  const rank = (card: Card): number[] => {
    const face = faceOf(card, side);
    // A number of the Flip wild side has no color: it sorts by number alone.
    const color =
      face.kind === 'block' || face.color === null ? COLORS.length : COLORS.indexOf(face.color);
    if (face.kind !== 'number') {
      return [face.kind === 'wild' ? 1 : 2, color, 0, card.id];
    }
    return order === 'number' ? [0, face.value, color, card.id] : [0, color, face.value, card.id];
  };
  return [...cards].sort((a, b) => {
    const other = rank(b);
    const differences = rank(a).map((value, index) => value - other[index]!);
    return differences.find((difference) => difference !== 0) ?? 0;
  });
}

const listeners = new Set<() => void>();
/** The choice of this page, when the device does not keep it. */
let unsaved: HandOrder | null = null;

function read(): HandOrder {
  if (unsaved !== null) {
    return unsaved;
  }
  try {
    return localStorage.getItem(KEY) === 'color' ? 'color' : 'number';
  } catch {
    return 'number';
  }
}

function choose(order: HandOrder): void {
  try {
    localStorage.setItem(KEY, order);
    unsaved = null;
  } catch {
    unsaved = order;
  }
  listeners.forEach((listener) => {
    listener();
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The order of the hand and the way to change it. */
export function useHandOrder(): [HandOrder, (order: HandOrder) => void] {
  return [useSyncExternalStore(subscribe, read), choose];
}
