import { type LaidMeld } from '@milestones/engine';

/** The number of the card at `index` of a run, read from the start and end of
 *  the meld; undefined for a meld that is no run. */
export function runNumberAt(meld: LaidMeld, index: number): number | undefined {
  const { start, end, cards } = meld;
  if (start === null || end === null) {
    return undefined;
  }
  // A run of pairs holds two cards of every number.
  const perNumber = meld.kind === 'pairRun' ? 2 : 1;
  const step = (end - start) / (cards.length / perNumber - 1 || 1);
  return start + Math.floor(index / perNumber) * step;
}
