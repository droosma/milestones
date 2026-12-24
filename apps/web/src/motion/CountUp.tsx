import type { JSX } from 'react';

import styles from './celebrate.module.css';
import { motionAllowed } from './preference';

/** A number that the table counts up when a hand ends (celebrate.ts). Screen
 *  readers get the exact value only. */
export function CountUp({ to, from = 0 }: { to: number; from?: number }): JSX.Element {
  if (!motionAllowed()) {
    return <>{to}</>;
  }
  return (
    <>
      <span aria-hidden="true" data-count={to} data-from={from}>
        {to}
      </span>
      <span className={styles.spoken}>{to}</span>
    </>
  );
}
