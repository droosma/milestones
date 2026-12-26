import type { JSX } from 'react';

import { passOnSwitch } from '../data/passOn';
import { OptionSwitch } from './OptionSwitch';

export function PassOnSwitch(props: { mode: 'pileup' | 'any'; disabled?: boolean }): JSX.Element {
  const on = passOnSwitch.use();
  return (
    <OptionSwitch
      name="Pass on draw cards"
      line={
        props.mode === 'pileup'
          ? 'Answer a +2 or +4 with your own: the next player takes them all'
          : 'In Pile-up, answer a +2 or +4 with your own and the next player takes them all'
      }
      on={on}
      set={passOnSwitch.set}
      disabled={props.disabled}
    />
  );
}
