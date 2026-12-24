// Which change of the view is a moment to celebrate: pure decisions over the
// view before and after. What shows for it is in celebrate.ts.

import type { TableView } from '../data/game';
import { onlyOpponent } from '../data/game';

export type Player = 'you' | 'opponent';

export type Moment =
  // `endsHand`: the lay down ended the hand, so it shows on the sheet.
  | { type: 'laid-down'; who: 'you'; milestone: number; endsHand?: true }
  | { type: 'laid-down'; who: 'opponent'; endsHand?: true }
  | { type: 'blocked'; who: Player }
  | { type: 'your-turn' }
  | { type: 'hand-end' };

const yourDraw = (view: TableView): boolean => view.step === 'draw' && view.handSummary === null;

/** The moments that lead from `was` to `view`. A view that the table shows
 *  first, after a load or a reload, has no `was`, so it has no moment. */
export function momentsBetween(was: TableView, view: TableView): Moment[] {
  const moments: Moment[] = [];
  const ended =
    view.handSummary !== null && was.handSummary?.handNumber !== view.handSummary.handNumber;
  if (ended) {
    moments.push({ type: 'hand-end' });
  }
  // In a race a lay down can end the hand: the next view has no trace of it but
  // the summary.
  const summary = view.handSummary;
  if (ended && view.race && summary!.handNumber === was.handNumber) {
    if (!was.you.laidDown && summary!.you.advanced && !was.you.tookBack) {
      const milestone = was.you.progress.milestone;
      moments.push({ type: 'laid-down', who: 'you', milestone, endsHand: true });
    }
    if (
      !onlyOpponent(was.opponents).laidDown &&
      onlyOpponent(summary!.opponents).advanced &&
      !onlyOpponent(was.opponents).tookBack
    ) {
      moments.push({ type: 'laid-down', who: 'opponent', endsHand: true });
    }
  }
  if (was.handNumber === view.handNumber) {
    // A lay down after a take back was celebrated already in this hand.
    if (!was.you.laidDown && view.you.laidDown && !view.you.tookBack) {
      moments.push({ type: 'laid-down', who: 'you', milestone: view.you.progress.milestone });
    }
    if (
      !onlyOpponent(was.opponents).laidDown &&
      onlyOpponent(view.opponents).laidDown &&
      !onlyOpponent(view.opponents).tookBack
    ) {
      moments.push({ type: 'laid-down', who: 'opponent' });
    }
    if (view.block !== undefined && view.block.count !== was.block?.count) {
      moments.push({ type: 'blocked', who: view.block.at });
    }
  }
  if (!yourDraw(was) && yourDraw(view)) {
    moments.push({ type: 'your-turn' });
  }
  return moments;
}
