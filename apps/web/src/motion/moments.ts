// Which change of the view is a moment to celebrate: pure decisions over the
// view before and after. What shows for it is in celebrate.ts.

import type { TableView } from '../data/game';

export type Player = 'you' | 'opponent';

export type Moment =
  | { type: 'laid-down'; who: 'you'; milestone: number }
  | { type: 'laid-down'; who: 'opponent' }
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
  if (was.handNumber === view.handNumber) {
    // A lay down after a take back was celebrated already in this hand.
    if (!was.you.laidDown && view.you.laidDown && !view.you.tookBack) {
      moments.push({ type: 'laid-down', who: 'you', milestone: view.you.progress.milestone });
    }
    if (!was.opponent.laidDown && view.opponent.laidDown && !view.opponent.tookBack) {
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
