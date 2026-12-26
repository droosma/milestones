import type { JSX } from 'react';

import { useSharedView } from '../../data/tableContext';
import styles from './Table.module.css';

/** The banner under the table header while another player reconnects
 *  (DESIGN.md 6); your own connection has `ConnectionNotice`. A disconnect ends
 *  nothing, so it counts down to nothing. */
export function ConnectionBanner(): JSX.Element | null {
  const view = useSharedView();
  const { opponents } = view.connection;
  const away = view.opponents.filter((_, index) => opponents[index] === 'reconnecting');

  if (away.length === 0) return null;
  return (
    <div className={styles.connectionBanner} role="status">
      {away.map(({ name }) => name).join(', ')} disconnected
    </div>
  );
}
