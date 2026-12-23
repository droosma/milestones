// Which hand cards can be used now. Every answer comes from the engine
// (planMilestone, formMeld, canHit): the web app holds no rule of its own.

import {
  type Card,
  type CardId,
  type MeldRequirement,
  type Side,
  canHit,
  formMeld,
} from '@milestones/engine';

import { type TableView } from '../../data/game';

/** The hand cards the table marks: before the lay down the cards of the
 *  planner's complete arrangement, after it, in your play step, the cards that
 *  fit a meld of either player. None in the turn of the opponent. */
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
  const melds = [...view.you.melds, ...view.opponent.melds];
  return new Set(
    view.you.hand
      .filter((card) => melds.some((meld) => canHit(meld, card, view.side)))
      .map((card) => card.id),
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
