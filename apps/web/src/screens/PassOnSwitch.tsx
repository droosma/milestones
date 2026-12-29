import type { JSX } from 'react';

import { passOnSwitch } from '../data/passOn';
import { OptionSwitch } from './OptionSwitch';

export function PassOnSwitch(props: { disabled?: boolean }): JSX.Element {
  const on = passOnSwitch.use();
  return (
    <OptionSwitch
      name="Pass on draw cards"
      line="Answer a +2 or +4 with your own: the next player takes them all"
      on={on}
      set={passOnSwitch.set}
      disabled={props.disabled}
    />
  );
}
