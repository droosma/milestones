import type { JSX } from 'react';

import styles from './Table.module.css';

/** The ring geometry of docs/design/Main.dc.html: a 92px ring drawn in a
 *  100x100 viewBox, rotated so the progress starts at the top. */
const SIZE = 92;
const RADIUS = 44;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** A duration in its largest whole unit. Rounds down, so a deadline never
 *  reads longer than it is. */
function formatDuration(seconds: number): { short: string; long: string } {
  const [size, symbol, unit] =
    seconds >= 3600
      ? ([3600, 'h', 'hour'] as const)
      : seconds >= 60
        ? ([60, 'm', 'minute'] as const)
        : ([1, 's', 'second'] as const);
  const count = Math.floor(seconds / size);
  return { short: `${count}${symbol}`, long: `${count} ${unit}${count === 1 ? '' : 's'}` };
}

/** The turn timer: an SVG ring whose gold stroke shows the fraction of the
 *  turn left, with the time left and a label in the middle. Static in a scene:
 *  no countdown runs here. */
export function TimerRing(props: {
  secondsLeft: number;
  turnSeconds: number;
  label: string;
}): JSX.Element {
  const { secondsLeft, turnSeconds, label } = props;
  const fraction = turnSeconds > 0 ? Math.max(0, Math.min(1, secondsLeft / turnSeconds)) : 0;
  const elapsed = fraction * CIRCUMFERENCE;
  const left = formatDuration(secondsLeft);
  return (
    <div
      className={styles.timer}
      role="progressbar"
      aria-label={`Turn timer: ${left.long} of ${formatDuration(turnSeconds).long} left`}
      aria-valuemin={0}
      aria-valuemax={turnSeconds}
      aria-valuenow={secondsLeft}
      aria-valuetext={`${left.long} left`}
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
        <div className={styles.timerSeconds}>{left.short}</div>
        <div className={styles.timerLabel}>{label}</div>
      </div>
    </div>
  );
}
