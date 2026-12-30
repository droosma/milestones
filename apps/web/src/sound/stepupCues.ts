import type { StepupStep, StepupTableView } from '../data/stepupGame';
import type { Cue } from './cues';
import type { SoundName } from './sounds';

const OTHER_LEVEL = 0.45;

const cue = (name: SoundName, own = true): Cue => ({ name, level: own ? 1 : OTHER_LEVEL });

const STEP_SOUNDS: Record<StepupStep['type'], SoundName | null> = {
  built: 'add',
  turned: null,
  setAside: 'milestone',
  discarded: 'discard',
};

const fresh = (view: StepupTableView): boolean =>
  view.building.every(({ number }) => number === 0) &&
  [view.you, ...view.opponents].every(
    ({ discards, pileCount }) =>
      pileCount === view.you.pileCount && discards.every((cards) => cards.length === 0),
  );

export function stepupCuesBetween(was: StepupTableView | null, view: StepupTableView): Cue[] {
  if (was === null) return fresh(view) ? [cue('deal')] : [];
  if (view.joins !== was.joins || view.winner !== null) return [];
  const cues =
    view.move === undefined || view.move.id === was.move?.id
      ? []
      : view.move.steps.flatMap((step) => {
          const name = STEP_SOUNDS[step.type];
          return name === null ? [] : [cue(name, step.seat === 0)];
        });
  if (was.step === 'done' && view.step === 'play') cues.push(cue('your-turn'));
  return cues.filter((each, index) => cues.findIndex(({ name }) => name === each.name) === index);
}
