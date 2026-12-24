import { type JSX } from 'react';

import styles from './Table.module.css';

/** One segment per milestone of the profile. The segments before the current
 *  milestone are gold, the current one lighter, the rest dark, as the trails
 *  of docs/design/Main.dc.html draw them. The current one is gold too once it
 *  is laid down. */
export function MilestoneTrail(props: {
  label: string;
  current: number;
  total: number;
  laidDown?: boolean;
}): JSX.Element {
  const done = Math.max(0, props.current - 1);
  const filled = props.laidDown === true;
  return (
    <div className={styles.trail} data-anchor="trail" role="img" aria-label={props.label}>
      {Array.from({ length: props.total }, (_, index) => (
        <div
          key={index}
          className={
            index < done || (filled && index === done)
              ? styles.trailDone
              : index === done
                ? styles.trailCurrent
                : styles.trailTodo
          }
        />
      ))}
    </div>
  );
}
