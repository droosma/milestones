import type { JSX } from 'react';

import type { ModeId } from '@milestones/engine';

import { raceSwitch } from '../data/race';
import { raceLine } from './modes';
import { OptionSwitch } from './OptionSwitch';

/** The switch that makes the next game a race, with what that means. */
export function RaceSwitch(props: { mode: ModeId | 'any'; disabled?: boolean }): JSX.Element {
  const on = raceSwitch.use();
  return (
    <OptionSwitch
      name="Race"
      line={raceLine(props.mode)}
      on={on}
      set={raceSwitch.set}
      disabled={props.disabled}
    />
  );
}
