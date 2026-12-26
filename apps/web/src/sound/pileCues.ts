// Which sound belongs to which change of a Pile-up table, in the order they
// play. A move of somebody else is softer than your own.

import type { PileTableView } from '../data/pileGame';
import type { Cue } from './cues';
import type { SoundName } from './sounds';

const OTHER_LEVEL = 0.45;

const cue = (name: SoundName, own = true): Cue => ({ name, level: own ? 1 : OTHER_LEVEL });

/** A first hand that nobody has played in. */
const fresh = (view: PileTableView): boolean =>
  view.handNumber === 1 &&
  view.hand.length === 7 &&
  view.opponents.every(({ handCount }) => handCount === 7);

export function pileCuesBetween(was: PileTableView | null, view: PileTableView): Cue[] {
  if (was === null) return fresh(view) ? [cue('deal')] : [];
  if (view.joins !== was.joins) return [];
  const summary = view.handSummary;
  if (summary !== null) {
    return summary.handNumber === was.handSummary?.handNumber ? [] : [cue('hand-end')];
  }
  if (was.handSummary !== null || view.handNumber !== was.handNumber) return [cue('deal')];

  const cues: Cue[] = [];
  const own = was.turn === 0;
  if (view.hand.length > was.hand.length) {
    cues.push(cue('draw'));
  } else if (
    view.opponents.some(({ handCount }, index) => handCount > was.opponents[index]!.handCount)
  ) {
    cues.push(cue('draw', false));
  }
  if (view.discardTop.id !== was.discardTop.id) {
    const { kind } = view.discardTop.face;
    // A penalty that was faced and got a draw card on top was passed on.
    if (was.penalty !== null && (kind === 'plusTwo' || kind === 'wildFour')) {
      cues.push(cue('pass', own));
    } else {
      cues.push(cue(kind === 'block' ? 'block' : 'discard', own));
    }
  }
  if (was.step === 'done' && view.step === 'play') cues.push(cue('your-turn'));
  return cues;
}
