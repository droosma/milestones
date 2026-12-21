// The bot's draw decision (DESIGN.md roadmap goal 2, "the bot"). Taking a
// useful discard is the main way the bot can beat chance: the rules let a
// player draw the top of the discard pile, and the bot takes it only when the
// card beats the draw pile. Pure: no I/O, no state, and deterministic for a
// given view. The other bot modules build on this.

import { type Action } from '../actions.js';
import { type Card } from '../cards.js';
import { canHit } from '../hits.js';
import { type LaidMeld } from '../melds.js';
import { type PlayerView, type ViewMeld } from '../view.js';
import { currentMilestoneForView, planMilestone } from './plan.js';

/** Chooses where the bot draws from: the top of the discard pile or the draw
 *  pile. The discard is taken only when it beats the pile:
 *
 *  - a wild face on top is always taken: it fills a slot of the best plan, or
 *    hits a meld once the milestone is down;
 *  - a block is never taken (DESIGN.md 4), and neither is anything when the
 *    discard pile is empty;
 *  - before the milestone is down, the discard is taken when it lowers the
 *    number of cards the best plan still misses;
 *  - once the milestone is down, the discard is taken when it can hit a meld
 *    on the table, yours or your opponent's. */
export function chooseDraw(view: PlayerView): Extract<Action, { type: 'draw' }> {
  const discardTop = view.discardTop;
  if (discardTop === null) {
    return { type: 'draw', source: 'pile' };
  }

  const face = discardTop.face;
  if (face.kind === 'wild') {
    return { type: 'draw', source: 'discard' };
  }
  if (face.kind === 'block') {
    return { type: 'draw', source: 'pile' };
  }

  if (!view.players[view.you]!.laidDown) {
    const milestone = currentMilestoneForView(view);
    const missing = planMilestone(view.hand, milestone).missing;
    const missingWithDiscard = planMilestone([...view.hand, discardTop], milestone).missing;
    return missingWithDiscard < missing
      ? { type: 'draw', source: 'discard' }
      : { type: 'draw', source: 'pile' };
  }

  // Laid down: the discard is worth taking only when it can hit a meld on the
  // table. A card seen from the side in play is a one-sided card: the other
  // side of a discard never shows before it is drawn.
  const card: Card = { id: discardTop.id, front: discardTop.face, back: null };
  for (const player of view.players) {
    for (const meld of player.melds) {
      if (canHit(toLaidMeld(meld), card, view.side)) {
        return { type: 'draw', source: 'discard' };
      }
    }
  }
  return { type: 'draw', source: 'pile' };
}

/** Rebuilds a view meld as a laid meld for `canHit`. The view carries every
 *  field the hit check reads: the kind, the face of each card as it lies up
 *  on the table, and the bounds of a sequence. Each card is one-sided: the
 *  other side of a laid card stays face down and is never seen. */
function toLaidMeld(meld: ViewMeld): LaidMeld {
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
