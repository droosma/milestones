import { useId } from 'react';
import type { JSX } from 'react';

import { raceSwitch } from '../data/race';
import styles from './RaceSwitch.module.css';

/** The switch that makes the next game a race, with what that means. */
export function RaceSwitch({ disabled }: { disabled?: boolean }): JSX.Element {
  const on = raceSwitch.use();
  const id = useId();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={`${id}-name`}
      aria-describedby={`${id}-line`}
      className={styles.race}
      disabled={disabled}
      onClick={() => {
        raceSwitch.set(!on);
      }}
    >
      <span className={styles.text}>
        <span className={styles.name} id={`${id}-name`}>
          Race
        </span>
        <span className={styles.line} id={`${id}-line`}>
          First through all milestones wins. No points, and a hand ends when you have both laid
          down.
        </span>
      </span>
      <span className={styles.track} aria-hidden="true" />
    </button>
  );
}
