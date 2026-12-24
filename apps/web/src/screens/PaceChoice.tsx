import { useId } from 'react';
import type { JSX } from 'react';

import { PACE_TEXT, Pace } from '@milestones/protocol';

import { PACE_LINE } from '../data/relaxed';
import { AnytimeTag } from './GameName';
import styles from './PaceChoice.module.css';

/** The two ways to play with a friend: now, or with days per turn. */
export function PaceChoice(props: {
  pace: Pace;
  disabled: boolean;
  onChange: (pace: Pace) => void;
}): JSX.Element {
  const id = useId();
  return (
    <div className={styles.choice} role="group" aria-label="Pace">
      {Pace.options.map((pace) => (
        <button
          key={pace}
          type="button"
          className={pace === props.pace ? styles.selected : styles.option}
          aria-pressed={pace === props.pace}
          aria-labelledby={`${id}-${pace}-title`}
          aria-describedby={`${id}-${pace}-line`}
          disabled={props.disabled}
          onClick={() => {
            props.onChange(pace);
          }}
        >
          <span id={`${id}-${pace}-title`} className={styles.title}>
            {pace === 'relaxed' ? <AnytimeTag /> : PACE_TEXT[pace]}
          </span>
          <span id={`${id}-${pace}-line`} className={styles.line}>
            {PACE_LINE[pace]}
          </span>
        </button>
      ))}
    </div>
  );
}
