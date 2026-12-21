// The bot's discard decision (DESIGN.md roadmap goal 2, "the bot"). In step
// 'play' the bot discards when the hand cannot lay down or hit: it lets go of
// the card it values least, so a Block goes first, because a discarded Block
// makes the opponent lose their next turn (DESIGN.md 4), and the cards the
// milestone plan drops go before the ones the plan uses, with wild faces kept
// while any number card can go instead. Pure: no I/O, no state, and
// deterministic for a given view.

import { type Action } from '../actions.js';
import { type ScoringTable, penaltyPoints } from '../cards.js';
import { getProfile } from '../profiles.js';
import { type PlayerView, type VisibleCard } from '../view.js';
import { currentMilestoneForView, planMilestone } from './plan.js';

/** Chooses the card the bot discards in step 'play'. The order of
 *  preference:
 *
 *  - a Block, if the bot holds one: a discarded Block makes the opponent lose
 *    their next turn, which is worth more than any card in hand;
 *  - else the card with the highest penalty that the milestone plan does not
 *    use and that is not a wild face: a wild face can still fill a slot of
 *    the plan, so the bot keeps it while a card the plan drops can go;
 *  - else the card with the highest penalty that is not a wild face, even
 *    when the plan uses it: the bot lets a plan card go before a wild face;
 *  - else any card: the hand holds wild faces only.
 *
 *  Equal penalties keep the hand order. The caller keeps at least one card in
 *  hand: step 'play' always has one, because playing the last card ends the
 *  hand. */
export function chooseDiscard(view: PlayerView): Extract<Action, { type: 'discard' }> {
  const hand = view.hand;
  if (hand.length === 0) {
    throw new Error('chooseDiscard: the hand is empty');
  }

  // A Block goes first: it blocks the opponent.
  const block = hand.find((card) => card.face.kind === 'block');
  if (block !== undefined) {
    return { type: 'discard', cardId: block.id };
  }

  const scoring = getProfile(view.profileId).scoring;
  const useful = new Set(planMilestone(hand, currentMilestoneForView(view)).useful);

  const dropped =
    // The highest-penalty card the plan drops, wild faces aside.
    highestPenalty(
      hand.filter((card) => card.face.kind !== 'wild' && !useful.has(card.id)),
      scoring,
    ) ??
    // Every number card left is one the plan uses: it still goes ahead of a
    // wild face.
    highestPenalty(
      hand.filter((card) => card.face.kind !== 'wild'),
      scoring,
    ) ??
    // Wild faces only: any of them goes.
    hand[0]!;
  return { type: 'discard', cardId: dropped.id };
}

/** The card with the highest penalty under `scoring`; equal penalties keep
 *  the hand order. Null for an empty list. */
function highestPenalty(cards: readonly VisibleCard[], scoring: ScoringTable): VisibleCard | null {
  let best: VisibleCard | null = null;
  let bestPenalty = -1;
  for (const card of cards) {
    const penalty = penaltyPoints(card.face, scoring);
    if (penalty > bestPenalty) {
      best = card;
      bestPenalty = penalty;
    }
  }
  return best;
}
