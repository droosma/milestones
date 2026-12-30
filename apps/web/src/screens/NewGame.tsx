import type { JSX } from 'react';

import { navigate } from '../router';
import styles from './GameScreen.module.css';

/** What this build shows of a game that it cannot draw. */
export function NewGame(): JSX.Element {
  return (
    <div className={styles.screen}>
      <h1 className={styles.title} role="alert">
        Reload to open this game
      </h1>
      <p className={styles.hint}>This game is newer than the app on this page.</p>
      <button
        type="button"
        className={styles.copyButton}
        onClick={() => {
          location.reload();
        }}
      >
        Reload
      </button>
      <button
        type="button"
        className={styles.homeButton}
        onClick={() => {
          navigate({ screen: 'home' });
        }}
      >
        Home
      </button>
    </div>
  );
}
