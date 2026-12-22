import type { JSX } from 'react';

import styles from './UnreachableScreen.module.css';

/** Shown when the server does not say who the player is. */
export function UnreachableScreen(props: { onRetry: () => void }): JSX.Element {
  return (
    <div className={styles.screen}>
      <p className={styles.message} role="alert">
        Cannot reach Milestones. Check your connection.
      </p>
      <button type="button" className={styles.retry} onClick={props.onRetry}>
        Try again
      </button>
    </div>
  );
}
