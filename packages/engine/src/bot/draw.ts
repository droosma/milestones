// The bot's draw decision (DESIGN.md roadmap goal 2, "the bot"). Taking a
// useful discard is the main way the bot can beat chance: the rules let a
// player draw the top of the discard pile, and the bot takes it only when the
// card beats the draw pile. Pure: no I/O, no state, and deterministic for a
// given view. The other bot modules build on this.

import { type Action } from '../actions.js';
import { canHit } from '../hits.js';
import { type PlayerView } from '../view.js';
import { toCard, toLaidMeld } from './laid.js';
import { currentMilestoneForView, planMilestone } from './plan.js';

/** Chooses where the bot draws from: the top of the discard pile or the draw
 *  pile. The discard is taken only when it beats the pile:
 *
 *  - before the milestone is down, a wild face on top is always taken: it
 *    fills a slot of the best plan;
 *  - a block is never taken (DESIGN.md 4), and neither is anything when the
 *    discard pile is empty;
 *  - before the milestone is down, the discard is taken when it lowers the
 *    number of cards the best plan still misses;
 *  - once the milestone is down, the discard is taken when it can hit a meld
 *    on the table, yours or your opponent's. This holds for a wild too: two
 *    bots that pick up each other's useless wilds would never touch the draw
 *    pile, and the hand would never end. */
export function chooseDraw(view: PlayerView): Extract<Action, { type: 'draw' }> {
  const discardTop = view.discardTop;
  if (discardTop === null) {
    return { type: 'draw', source: 'pile' };
  }

  const face = discardTop.face;
  if (face.kind === 'block') {
    return { type: 'draw', source: 'pile' };
  }

  if (!view.players[view.you]!.laidDown) {
    if (face.kind === 'wild') {
      return { type: 'draw', source: 'discard' };
    }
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
  const card = toCard(discardTop);
  for (const player of view.players) {
    for (const meld of player.melds) {
      if (canHit(toLaidMeld(meld), card, view.side)) {
        return { type: 'draw', source: 'discard' };
      }
    }
  }
  return { type: 'draw', source: 'pile' };
}
