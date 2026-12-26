// What moves on the table of Pile-up: pure decisions over the picture before
// and after a change. usePileMotion.ts does the DOM work.

import type { PileTableView } from '../data/pileGame';
import type { Motion, Place, Rect } from './motions';

const TRAVEL_MS = 420;
const SLIDE_MS = 260;
const STEP_MS = 90;
/** All cards of one change have landed after this long, also twelve. */
export const DRAW_TOTAL_MS = 1000;

export type PilePicture = { view: PileTableView; places: ReadonlyMap<string, Place> };

/** A text that changes exactly when a card moved. */
export function pileCardsOf(view: PileTableView): string {
  return JSON.stringify([
    view.handNumber,
    view.handSummary !== null,
    view.hand.map(({ id }) => id),
    view.opponents.map(({ handCount }) => handCount),
    view.discardTop.id,
  ]);
}

const stepFor = (count: number): number =>
  count > 1 ? Math.min(STEP_MS, (DRAW_TOTAL_MS - TRAVEL_MS) / (count - 1)) : 0;

/** A card of the size of the pile, small, in the middle of `seat`. */
function into(seat: Rect, card: Rect): Rect {
  const width = card.width * 0.4;
  const height = card.height * 0.4;
  return {
    left: seat.left + (seat.width - width) / 2,
    top: seat.top + (seat.height - height) / 2,
    width,
    height,
  };
}

/** With `dealing` the cards of `after` are a new hand. */
export function pileMotions(before: PilePicture, after: PilePicture, dealing: boolean): Motion[] {
  const pile = after.places.get('draw')?.rect;
  const motions: Motion[] = [];
  const held = new Set(dealing ? [] : before.view.hand.map(({ id }) => id));

  const top = `card-${after.view.discardTop.id}`;
  if (!dealing && after.view.discardTop.id !== before.view.discardTop.id && after.places.has(top)) {
    const mine = before.places.get(top);
    const source = mine ?? before.places.get(`seat-${before.view.turn}`);
    if (source !== undefined) {
      const under = `card-${before.view.discardTop.id}`;
      motions.push({
        type: 'fly',
        key: top,
        from: source.rect,
        back: null,
        under: before.places.has(under) ? under : null,
        duration: TRAVEL_MS,
        delay: 0,
      });
    }
  }

  const drawn = after.view.hand.filter(({ id }) => !held.has(id));
  let landed = 0;
  for (const { id } of after.view.hand) {
    const key = `card-${id}`;
    const now = after.places.get(key);
    if (now === undefined) continue;
    const was = dealing ? undefined : before.places.get(key);
    if (held.has(id)) {
      if (
        was !== undefined &&
        Math.abs(was.rect.left - now.rect.left) + Math.abs(was.rect.top - now.rect.top) > 2
      ) {
        motions.push({ type: 'slide', key, from: was.rect, duration: SLIDE_MS });
      }
    } else if (pile !== undefined) {
      motions.push({
        type: 'fly',
        key,
        from: pile,
        back: before.places.has('draw') ? 'draw' : null,
        under: null,
        duration: TRAVEL_MS,
        delay: landed++ * stepFor(drawn.length),
      });
    }
  }

  const source = before.places.get('draw')?.rect;
  after.view.opponents.forEach((opponent, index) => {
    const seat = after.places.get(`seat-${index + 1}`)?.rect;
    const had = dealing ? 0 : (before.view.opponents[index]?.handCount ?? 0);
    const count = opponent.handCount - had;
    if (source === undefined || seat === undefined) return;
    for (let card = 0; card < count; card++) {
      motions.push({
        type: 'leave',
        key: 'draw',
        from: source,
        to: into(seat, source),
        duration: TRAVEL_MS,
        delay: card * stepFor(count),
      });
    }
  });
  return motions;
}

export type PileMoments = {
  /** The penalty that is faced grew, or is new. */
  penalty: boolean;
  turned: boolean;
  /** A hand ended: its sheet shows now. */
  handEnded: boolean;
  won: boolean;
  yourTurn: boolean;
};

export function pileMoments(was: PileTableView, view: PileTableView): PileMoments {
  const summary = view.handSummary;
  const handEnded = summary !== null && was.handSummary?.handNumber !== summary.handNumber;
  return {
    penalty: (view.penalty?.count ?? 0) > (was.penalty?.count ?? 0),
    turned: view.handNumber === was.handNumber && view.direction !== was.direction,
    handEnded,
    won: handEnded && summary.wentOut === 0,
    yourTurn: was.step === 'done' && view.step === 'play' && summary === null,
  };
}
