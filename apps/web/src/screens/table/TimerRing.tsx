import type { JSX } from 'react';

import styles from './Table.module.css';

/** The ring geometry of docs/design/Main.dc.html: a 92px ring drawn in a
 *  100x100 viewBox, rotated so the progress starts at the top. */
const SIZE = 92;
const RADIUS = 44;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** The turn timer: an SVG ring whose gold stroke shows the fraction of the
 *  turn left, with the seconds and a label in the middle. Static in a scene:
 *  no countdown runs here. */
export function TimerRing(props: {
  secondsLeft: number;
  turnSeconds: number;
  label: string;
}): JSX.Element {
  const { secondsLeft, turnSeconds, label } = props;
  const fraction = turnSeconds > 0 ? Math.max(0, Math.min(1, secondsLeft / turnSeconds)) : 0;
  const elapsed = fraction * CIRCUMFERENCE;
  return (
    <div
      className={styles.timer}
      role="progressbar"
      aria-label={`Turn timer: ${secondsLeft} of ${turnSeconds} seconds left`}
      aria-valuemin={0}
      aria-valuemax={turnSeconds}
      aria-valuenow={secondsLeft}
    >
      <svg
        className={styles.timerSvg}
        width={SIZE}
        height={SIZE}
        viewBox="0 0 100 100"
        aria-hidden="true"
      >
        <circle
          cx={50}
          cy={50}
          r={RADIUS}
          fill="none"
          stroke="var(--color-surface)"
          strokeWidth={7}
        />
        <circle
          cx={50}
          cy={50}
          r={RADIUS}
          fill="none"
          stroke="var(--color-gold)"
          strokeWidth={7}
          strokeLinecap="round"
          strokeDasharray={`${elapsed} ${CIRCUMFERENCE}`}
        />
      </svg>
      <div className={styles.timerCenter}>
        <div className={styles.timerSeconds}>{secondsLeft}s</div>
        <div className={styles.timerLabel}>{label}</div>
      </div>
    </div>
  );
}
