// Which hand cards can be used now. Every answer comes from the engine
// (planMilestone, formMeld, canHit, pairHits): the web app holds no rule of its own.

import {
  type Card,
  type CardId,
  type MeldRequirement,
  type Side,
  canHit,
  formMeld,
  pairHits,
} from '@milestones/engine';

import { type TableView } from '../../data/game';

/** The hand cards the table marks: before the lay down the cards of the
 *  planner's complete arrangement, after it, in your play step, the cards that
 *  fit a meld of either player, alone or as a pair. None in the turn of the opponent. */
export function usableCards(view: TableView): ReadonlySet<CardId> {
  if (view.step === 'done') {
    return new Set();
  }
  if (!view.you.laidDown) {
    return new Set(view.you.progress.ready);
  }
  if (view.step !== 'play') {
    return new Set();
  }
  const melds = [...view.you.melds, ...view.opponents.flatMap((opponent) => opponent.melds)];
  return new Set(
    view.you.hand
      .filter(
        (card) =>
          melds.some((meld) => canHit(meld, card, view.side)) ||
          melds.some((meld) => pairHits(meld, card, view.you.hand, view.side).length > 0),
      )
      .map((card) => card.id),
  );
}

/** True in your play step, once laid down, when your last two cards join a
 *  run of pairs at once, which ends the hand. */
export function lastPair(view: TableView): boolean {
  const { hand, laidDown } = view.you;
  if (view.step !== 'play' || !laidDown || hand.length !== 2) {
    return false;
  }
  return [...view.you.melds, ...view.opponents.flatMap((opponent) => opponent.melds)].some((meld) =>
    hand.some((card) => pairHits(meld, card, hand, view.side).length > 0),
  );
}

/** The group of the lay-down sheet that takes `card` on top of the cards it
 *  holds: the preferred one when it can, else the first that can. */
export function groupFor(
  card: Card,
  requirements: readonly MeldRequirement[],
  groups: readonly (readonly Card[])[],
  preferred: number,
  side: Side,
): number | undefined {
  return [preferred, ...requirements.keys()].find(
    (index) => formMeld(requirements[index]!, [...groups[index]!, card], side).ok,
  );
}
