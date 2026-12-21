// The bot's play decision (DESIGN.md roadmap goal 2, "the bot"). In step
// 'play' the bot lays its milestone down as soon as the hand completes it and
// hits fitting cards onto the melds on the table: that is how it gets through
// the milestones and goes out. Pure: no I/O, no state, and deterministic for a
// given view. The other bot modules build on this.

import { type Action } from '../actions.js';
import { type Card } from '../cards.js';
import { canHit } from '../hits.js';
import { type LaidMeld } from '../melds.js';
import { type PlayerIndex, other } from '../state.js';
import { type PlayerView, type VisibleCard, type ViewMeld } from '../view.js';
import { currentMilestoneForView, planMilestone } from './plan.js';

/** The next lay-down or hit in step 'play', or null when the bot should
 *  discard now:
 *
 *  - not laid down, and the best plan completes the milestone (`groups` is
 *    not null): the bot lays it down at once. A complete plan always passes
 *    `formMeld`, and laying down every card of the hand also goes out;
 *  - laid down: the first card in hand that fits a meld on the table is hit,
 *    number faces before wild faces and the bot's own melds before the
 *    opponent's. One hit keeps one card for the discard, unless the hit
 *    empties the hand, which goes out;
 *  - otherwise null. A hit needs the milestone down (DESIGN.md 4), so before
 *    the lay-down the bot discards, and once laid down a hand that fits no
 *    meld on the table discards too. */
export function choosePlay(view: PlayerView): Extract<Action, { type: 'layDown' | 'hit' }> | null {
  const me = view.players[view.you]!;

  if (!me.laidDown) {
    // Not laid down: lay the milestone down as soon as the hand completes
    // it. `planMilestone` checks every group with `formMeld` before it
    // reports a complete plan, so `applyLayDown` accepts the groups.
    const plan = planMilestone(view.hand, currentMilestoneForView(view));
    return plan.groups === null ? null : { type: 'layDown', groups: plan.groups };
  }

  // Laid down: hit the first card in hand that fits a meld on the table. A
  // Block never joins a meld (DESIGN.md 4), so only number faces and wild
  // faces are tried, number faces first; within each kind the hand order
  // decides, and for one card the bot's own melds come before the opponent's.
  const owners: PlayerIndex[] = [view.you, other(view.you)];
  for (const kind of ['number', 'wild'] as const) {
    for (const card of view.hand) {
      if (card.face.kind !== kind) {
        continue;
      }
      for (const owner of owners) {
        const melds = view.players[owner]!.melds;
        for (let meldIndex = 0; meldIndex < melds.length; meldIndex++) {
          if (canHit(toLaidMeld(melds[meldIndex]!), toCard(card), view.side)) {
            return { type: 'hit', cardId: card.id, owner, meldIndex };
          }
        }
      }
    }
  }

  // Nothing fits: the bot discards. A single hit never needs the keep-one-card
  // rule of its own: it either empties the hand, which goes out, or leaves one
  // card for the discard.
  return null;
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

/** Wraps a visible hand card as a one-sided card for `canHit`: the face that
 *  lies up is the face seen from the side in play, and the other side of a
 *  hand card is never seen. */
function toCard(card: VisibleCard): Card {
  return { id: card.id, front: card.face, back: null };
}
