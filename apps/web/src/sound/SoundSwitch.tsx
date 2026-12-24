import type { JSX } from 'react';

import { setSoundSwitch, useSoundSwitch } from './preference';

/** The switch that turns all sound off on this device. */
export function SoundSwitch({
  className,
  track,
}: {
  className: string;
  track: string;
}): JSX.Element {
  const on = useSoundSwitch();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={className}
      onClick={() => {
        setSoundSwitch(!on);
      }}
    >
      Sound
      <span className={track} aria-hidden="true" />
    </button>
  );
}
