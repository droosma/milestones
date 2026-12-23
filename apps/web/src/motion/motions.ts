// Which card travels from where: pure decisions over the picture of the table
// before and after a change. The DOM work is in useCardMotion.ts.

import type { TableView } from '../data/game';

/** Where a card lies on the screen, in px of the window. */
export type Rect = { left: number; top: number; width: number; height: number };

export type Zone = 'draw' | 'discard' | 'hand' | 'melds' | 'theirs';

/** Where one card lies. */
export type Place = { zone: Zone; rect: Rect };

/** The table as it shows: the view and, by the key of each card on it, where
 *  the card lies. The keys are `card-<id>`, `theirs-<index>` for the cards of
 *  the opponent's hand and `draw` for the top of the draw pile. */
export type Picture = {
  view: TableView;
  places: ReadonlyMap<string, Place>;
};

export type Motion =
  /** The card moved within its place. */
  | { type: 'slide'; key: string; from: Rect; duration: number }
  /** A copy of the card flies to it. `back` is the card whose face the copy
   *  starts with, turning over on the way; null when it does not turn. */
  | {
      type: 'fly';
      key: string;
      from: Rect;
      back: string | null;
      duration: number;
      delay: number;
    }
  /** The card turns over where it lies. */
  | { type: 'turn'; key: string; delay: number };

const TRAVEL_MS = 420;
const DRAW_MS = 520;
const SLIDE_MS = 260;
const DEAL_STEP_MS = 60;

/** A text that changes exactly when a card moved, was added or turned. */
export function cardsOf(view: TableView): string {
  const ids = (cards: readonly { id: number }[]): number[] => cards.map((card) => card.id);
  return JSON.stringify([
    view.handNumber,
    view.side,
    view.handSummary !== null,
    ids(view.you.hand),
    view.opponent.handCount,
    view.you.melds.map((meld) => ids(meld.cards)),
    view.opponent.melds.map((meld) => ids(meld.cards)),
    view.discardTop?.id ?? null,
    view.discardCount,
  ]);
}

/** The motions that lead from `before` to `after`. With `dealing` the cards of
 *  `after` are a new hand, dealt from the draw pile. */
export function motionsBetween(before: Picture, after: Picture, dealing: boolean): Motion[] {
  return dealing ? deal(after) : moves(before, after);
}

/** Both players get their cards one by one from the draw pile. */
function deal(after: Picture): Motion[] {
  const pile = after.places.get('draw');
  if (pile === undefined) {
    return [];
  }
  const dealt = { hand: 0, theirs: 0 };
  const motions: Motion[] = [];
  for (const [key, { zone }] of after.places) {
    if (zone !== 'hand' && zone !== 'theirs') {
      continue;
    }
    motions.push({
      type: 'fly',
      key,
      from: pile.rect,
      back: zone === 'hand' ? 'draw' : null,
      duration: TRAVEL_MS,
      delay: DEAL_STEP_MS * dealt[zone]++,
    });
  }
  return motions;
}

function moves(before: Picture, after: Picture): Motion[] {
  const flipped = before.view.side !== after.view.side;
  // The card the opponent plays: the last one of their hand, as it lay.
  const theirs = `theirs-${before.view.opponent.handCount - 1}`;
  const motions: Motion[] = [];
  let turned = 0;

  const fly = (key: string, source: string, back: string | null, duration = TRAVEL_MS): void => {
    const from = before.places.get(source);
    if (from !== undefined) {
      motions.push({ type: 'fly', key, from: from.rect, back, duration, delay: 0 });
    }
  };

  for (const [key, now] of after.places) {
    const was = before.places.get(key);
    if (key !== 'draw' && was !== undefined && was.zone !== now.zone) {
      // Seen elsewhere: it travels from there, also from the discard pile.
      fly(key, key, null, now.zone === 'hand' ? DRAW_MS : TRAVEL_MS);
      continue;
    }
    if (was === undefined && now.zone === 'hand') {
      fly(key, 'draw', 'draw', DRAW_MS);
      continue;
    }
    if (was === undefined && now.zone === 'theirs') {
      const taken = after.view.discardCount < before.view.discardCount;
      const top = before.view.discardTop;
      fly(key, taken && top !== null ? `card-${top.id}` : 'draw', null, DRAW_MS);
      continue;
    }
    // A new card in the melds, or on a discard pile that did not shrink, came
    // from the opponent. A smaller pile only shows the card below the top.
    if (
      was === undefined &&
      (now.zone === 'melds' ||
        (now.zone === 'discard' && after.view.discardCount >= before.view.discardCount))
    ) {
      fly(key, theirs, theirs);
      continue;
    }
    if (flipped) {
      motions.push({ type: 'turn', key, delay: (turned++ % 9) * 20 });
    }
    if (
      was !== undefined &&
      (now.zone === 'hand' || now.zone === 'melds' || now.zone === 'theirs') &&
      Math.abs(was.rect.left - now.rect.left) + Math.abs(was.rect.top - now.rect.top) > 2
    ) {
      motions.push({ type: 'slide', key, from: was.rect, duration: SLIDE_MS });
    }
  }
  return motions;
}
