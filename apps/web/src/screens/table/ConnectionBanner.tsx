import type { JSX } from 'react';

import { useSharedView } from '../../data/tableContext';
import styles from './Table.module.css';

/** The banner under the table header while a player reconnects (DESIGN.md 6):
 *  your own connection, or the opponent's. A disconnect ends nothing, so it
 *  counts down to nothing. Renders nothing while both are connected. */
export function ConnectionBanner(): JSX.Element | null {
  const view = useSharedView();
  const { you, opponents } = view.connection;
  const away = view.opponents.filter((_, index) => opponents[index] === 'reconnecting');

  let text: string;
  if (you === 'reconnecting') {
    text = 'Reconnecting…';
  } else if (away.length > 0) {
    text = `${away.map(({ name }) => name).join(', ')} disconnected`;
  } else {
    return null;
  }
  return (
    <div className={styles.connectionBanner} role="status">
      {text}
    </div>
  );
}
