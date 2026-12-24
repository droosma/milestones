import type { JSX } from 'react';

import { onlyOpponent, useGameView } from '../../data/game';
import styles from './Table.module.css';

/** The banner under the table header while a player reconnects (DESIGN.md 6):
 *  your own connection, or the opponent's. A disconnect ends nothing, so it
 *  counts down to nothing. Renders nothing while both are connected. */
export function ConnectionBanner(): JSX.Element | null {
  const view = useGameView();
  const { you, opponents } = view.connection;
  const connected = onlyOpponent(opponents);

  let text: string;
  if (you === 'reconnecting') {
    text = 'Reconnecting…';
  } else if (connected === 'reconnecting') {
    text = `${onlyOpponent(view.opponents).name} disconnected`;
  } else {
    return null;
  }
  return (
    <div className={styles.connectionBanner} role="status">
      {text}
    </div>
  );
}
