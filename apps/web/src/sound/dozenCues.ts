import type { DozenStep, DozenTableView } from '../data/dozenGame';
import type { Cue } from './cues';
import type { SoundName } from './sounds';

const OTHER_LEVEL = 0.45;

const cue = (name: SoundName, own = true): Cue => ({ name, level: own ? 1 : OTHER_LEVEL });

const STEP_SOUNDS: Record<DozenStep['type'], SoundName> = {
  drew: 'draw',
  swapped: 'discard',
  turnedUp: 'discard',
  cleared: 'add',
};

/** A first hand that nobody has played in. */
const fresh = (view: DozenTableView): boolean =>
  view.handNumber === 1 &&
  [view.you, ...view.opponents].every(
    ({ grid }) => grid.filter((slot) => slot === 'down').length === 10,
  );

export function dozenCuesBetween(was: DozenTableView | null, view: DozenTableView): Cue[] {
  if (was === null) return fresh(view) ? [cue('deal')] : [];
  if (view.joins !== was.joins) return [];
  const summary = view.handSummary;
  if (summary !== null) {
    return summary.handNumber === was.handSummary?.handNumber ? [] : [cue('hand-end')];
  }
  if (view.winner !== null) return [];
  if (was.handSummary !== null || view.handNumber !== was.handNumber) return [cue('deal')];

  const cues =
    view.move === undefined || view.move.id === was.move?.id
      ? []
      : view.move.steps.map((step) => cue(STEP_SOUNDS[step.type], step.seat === 0));
  if (was.step === 'done' && view.step === 'play') cues.push(cue('your-turn'));
  return cues;
}
