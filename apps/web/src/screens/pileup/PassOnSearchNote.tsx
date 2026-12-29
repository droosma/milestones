import type { JSX } from 'react';

import { passOnSwitch } from '../../data/passOn';

export function PassOnSearchNote({ className }: { className: string }): JSX.Element | null {
  return passOnSwitch.use() ? null : (
    <p className={className}>Against strangers draw cards can be passed on</p>
  );
}
