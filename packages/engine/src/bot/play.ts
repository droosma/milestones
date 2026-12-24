// The bot's play decision (DESIGN.md roadmap goal 2, "the bot"). In step
// 'play' the bot lays its milestone down as soon as the hand completes it and
// hits fitting cards onto the melds on the table: that is how it gets through
// the milestones and goes out. Pure: no I/O, no state, and deterministic for a
// given view. The other bot modules build on this.

import { type Action } from '../actions.js';
import { canHit, pairHits } from '../hits.js';
import { type PlayerIndex, otherSeats } from '../state.js';
import { type PlayerView, type VisibleCard } from '../view.js';
import { toCard, toLaidMeld } from './laid.js';
import { currentMilestoneForView, planMilestone } from './plan.js';

/** The next lay-down or hit in step 'play', or null when the bot should
 *  discard now. A card that `notices` refuses is not hit:
 *
 *  - not laid down, and the best plan completes the milestone (`groups` is
 *    not null): the bot lays it down at once. A complete plan always passes
 *    `formMeld`, and laying down every card of the hand also goes out;
 *  - laid down: the first card in hand that fits a meld on the table is hit,
 *    number faces before wild faces and the bot's own melds before the
 *    others'. One hit keeps one card for the discard, unless the hit
 *    empties the hand, which goes out;
 *  - else the first pair in hand that a run of pairs on the table takes;
 *  - otherwise null. A hit needs the milestone down (DESIGN.md 4), so before
 *    the lay-down the bot discards, and once laid down a hand that fits no
 *    meld on the table discards too. */
export function choosePlay(
  view: PlayerView,
  notices: (card: VisibleCard) => boolean = () => true,
): Extract<Action, { type: 'layDown' | 'hit' }> | null {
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
  const owners: PlayerIndex[] = [view.you, ...otherSeats(view.you, view.players.length)];
  for (const kind of ['number', 'wild'] as const) {
    for (const card of view.hand) {
      if (card.face.kind !== kind || !notices(card)) {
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

  // No single card fits: a pair may.
  const hand = view.hand.map(toCard);
  for (const card of view.hand.filter(notices)) {
    for (const owner of owners) {
      const melds = view.players[owner]!.melds;
      for (let meldIndex = 0; meldIndex < melds.length; meldIndex++) {
        const [pair] = pairHits(toLaidMeld(melds[meldIndex]!), toCard(card), hand, view.side);
        if (pair !== undefined) {
          const { partnerId } = pair;
          return { type: 'hit', cardId: card.id, secondCardId: partnerId, owner, meldIndex };
        }
      }
    }
  }

  // Nothing fits: the bot discards. A single hit never needs the keep-one-card
  // rule of its own: it either empties the hand, which goes out, or leaves one
  // card for the discard.
  return null;
}
