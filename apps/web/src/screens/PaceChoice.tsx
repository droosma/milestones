import type { JSX } from 'react';

import { Pace } from '@milestones/protocol';

import { PACE_TEXT } from '../data/relaxed';
import styles from './PaceChoice.module.css';

/** The choice of the pace of an invite: now, or with days per turn. */
export function PaceChoice(props: {
  pace: Pace;
  disabled: boolean;
  onChange: (pace: Pace) => void;
}): JSX.Element {
  return (
    <div className={styles.choice} role="group" aria-label="Pace">
      {Pace.options.map((pace) => (
        <button
          key={pace}
          type="button"
          className={pace === props.pace ? styles.selected : styles.option}
          aria-pressed={pace === props.pace}
          disabled={props.disabled}
          onClick={() => {
            props.onChange(pace);
          }}
        >
          {PACE_TEXT[pace]}
        </button>
      ))}
    </div>
  );
}
