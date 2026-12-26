// Which card travels from where: pure decisions over the picture of the table
// before and after a change. The DOM work is in useCardMotion.ts.

import type { TableView } from '../data/game';

/** Where a card lies on the screen, in px of the window. */
export type Rect = { left: number; top: number; width: number; height: number };

export type Zone = 'draw' | 'discard' | 'hand' | 'melds' | 'theirs' | 'seat';

/** Where one card lies. */
export type Place = { zone: Zone; rect: Rect };

/** Where the cards of a move that ends a hand go. */
export type Target = 'discard' | `melds-${number}`;

/** The table as it shows: the view and, by the key of each card on it, where
 *  the card lies. The keys are `card-<id>`, `draw` for the top of the draw pile
 *  and `theirs-…` for the cards of the opponent's hand: the index for a back,
 *  the face for a card that shows its other side. */
export type Picture = {
  view: TableView;
  places: ReadonlyMap<string, Place>;
  targets?: ReadonlyMap<Target, Rect>;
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
      /** The card that stays on show below until the copy lands, or null. */
      under: string | null;
      duration: number;
      delay: number;
    }
  /** A copy of a card of the old table flies to where the new one has no card
   *  for it: the move that ended a hand. */
  | { type: 'leave'; key: string; from: Rect; to: Rect; duration: number; delay?: number }
  /** The card turns over where it lies. */
  | { type: 'turn'; key: string; delay: number };

const TRAVEL_MS = 420;
const DRAW_MS = 520;
const SLIDE_MS = 260;
const DEAL_STEP_MS = 60;
const MELD_SCALE = 0.6;

/** A text that changes exactly when a card moved, was added or turned. */
export function cardsOf(view: TableView): string {
  const ids = (cards: readonly { id: number }[]): number[] => cards.map((card) => card.id);
  return JSON.stringify([
    view.handNumber,
    view.side,
    view.handSummary !== null,
    ids(view.you.hand),
    view.opponents.map(({ handCount }) => handCount),
    view.you.melds.map((meld) => ids(meld.cards)),
    view.opponents.map(({ melds }) => melds.map((meld) => ids(meld.cards))),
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
      under: null,
      duration: TRAVEL_MS,
      delay: DEAL_STEP_MS * dealt[zone]++,
    });
  }
  return motions;
}

/** The move that ended the hand of `before`, which the new hand of `after`
 *  no longer shows: the whole hand of the player who went out leaves for the
 *  discard pile or for the melds. */
export function finalMove(before: Picture, after: TableView): Motion[] {
  const summary = after.handSummary;
  if (summary === null || summary.wentOut === null) {
    return []; // The draw pile ran out: no card moved.
  }
  const owner = summary.meldOwner ?? summary.wentOut;
  const target = before.targets?.get(summary.byDiscard ? 'discard' : `melds-${owner}`);
  if (target === undefined) {
    return [];
  }
  // Of a group, only your own cards can be followed to the end: `theirs` holds
  // the hand of the one opponent shown in Flip, who may not be who went out.
  if (before.view.opponents.length > 1 && summary.wentOut !== 0) {
    return [];
  }
  const keys =
    summary.wentOut === 0
      ? before.view.you.hand.map((card) => `card-${card.id}`)
      : [...before.places].filter(([, place]) => place.zone === 'theirs').map(([key]) => key);
  return keys.flatMap((key): Motion[] => {
    const from = before.places.get(key)?.rect;
    if (from === undefined) {
      return [];
    }
    // The pile has the size of a card; the melds take a smaller one.
    const width = summary.byDiscard ? target.width : from.width * MELD_SCALE;
    const height = summary.byDiscard ? target.height : from.height * MELD_SCALE;
    const to = {
      left: target.left + (target.width - width) / 2,
      top: target.top + (target.height - height) / 2,
      width,
      height,
    };
    return [{ type: 'leave', key, from, to, duration: TRAVEL_MS }];
  });
}

function moves(before: Picture, after: Picture): Motion[] {
  const flipped = before.view.side !== after.view.side;
  // The cards of the opponent's hand that are gone: the ones they played. A
  // flip changes every face of the other side, so then none can be told apart.
  const gone = flipped
    ? []
    : [...before.places]
        .filter(([key, place]) => place.zone === 'theirs' && !after.places.has(key))
        .map(([key]) => key);
  const last = [...before.places].filter(([, place]) => place.zone === 'theirs').at(-1)?.[0];
  const oldTop = before.view.discardTop;
  // The cards that left the table: a lay down that was taken back.
  const returned = [...before.places]
    .filter(([key, place]) => place.zone === 'melds' && !after.places.has(key))
    .map(([key]) => key);
  const motions: Motion[] = [];
  let turned = 0;

  const fly = (key: string, source: string, back: string | null, duration = TRAVEL_MS): void => {
    const from = before.places.get(source);
    if (from !== undefined) {
      const onPile = after.places.get(key)!.zone === 'discard';
      const under = onPile && oldTop !== null ? `card-${oldTop.id}` : null;
      motions.push({ type: 'fly', key, from: from.rect, back, under, duration, delay: 0 });
    }
  };
  // In a group the card comes from the tile of who was on turn.
  const group = before.view.opponents.length > 1;
  const played = (key: string): void => {
    const source = group ? `seat-${before.view.turn}` : (gone.pop() ?? last);
    if (source !== undefined) {
      fly(key, source, group ? null : source);
    }
  };

  for (const [key, now] of after.places) {
    // The tile of a player of a group has no card: it is only a source.
    if (now.zone === 'seat') {
      continue;
    }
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
    // After a flip the cards of the other side only turn: nobody drew.
    if (was === undefined && now.zone === 'theirs' && !flipped) {
      const back = returned.pop();
      if (back !== undefined) {
        fly(key, back, back);
        continue;
      }
      // A reshuffle shrinks the pile too, but leaves its top card.
      const taken =
        after.view.discardCount < before.view.discardCount &&
        after.view.discardTop?.id !== oldTop?.id;
      fly(key, taken && oldTop !== null ? `card-${oldTop.id}` : 'draw', null, DRAW_MS);
      continue;
    }
    // A new card in the melds, or on a discard pile that did not shrink, came
    // from the opponent. A smaller pile only shows the card below the top.
    if (
      was === undefined &&
      (now.zone === 'melds' ||
        (now.zone === 'discard' && after.view.discardCount >= before.view.discardCount))
    ) {
      played(key);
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
