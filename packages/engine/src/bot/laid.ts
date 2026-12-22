// The bot's bridge from view data to the shapes the rule functions read
// (DESIGN.md roadmap goal 2, "the bot"). The bot reads only the PlayerView,
// while `canHit` and `formMeld` read the laid shapes: a `LaidMeld` and
// one-sided `Card`s. These conversions rebuild those shapes from the view, so
// every decision module reuses the rule functions instead of duplicating
// their logic. Pure: no I/O, no state, deterministic for a given view.

import { type Card } from '../cards.js';
import { type LaidMeld } from '../melds.js';
import { type ViewMeld, type VisibleCard } from '../view.js';

/** Rebuilds a view meld as a laid meld for `canHit`. The view carries every
 *  field the hit check reads: the kind, the face of each card as it lies up
 *  on the table, and the bounds of a sequence. Each card is one-sided: the
 *  other side of a laid card stays face down and is never seen. */
export function toLaidMeld(meld: ViewMeld): LaidMeld {
  return {
    kind: meld.kind,
    cards: meld.cards.map((card) => ({ id: card.id, front: card.face, back: null })),
    faces: meld.faces,
    value: meld.value,
    color: meld.color,
    start: meld.start,
    end: meld.end,
  };
}

/** Wraps a visible card as a one-sided card for `canHit` and `formMeld`: the
 *  face that lies up is the face seen from the side in play, and the other
 *  side of a card is never seen. */
export function toCard(card: VisibleCard): Card {
  return { id: card.id, front: card.face, back: null };
}
