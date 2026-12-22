import type { JSX } from 'react';

import { useGameView } from '../../data/game';
import { useCountdown } from '../../ui/useCountdown';
import styles from './Table.module.css';

/** The seconds as minutes and seconds, e.g. "0:42". */
function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** The banner under the table header while a player reconnects (DESIGN.md 6):
 *  your own connection, or the opponent's with the time left of the grace
 *  period. Renders nothing while both are connected. */
export function ConnectionBanner(): JSX.Element | null {
  const view = useGameView();
  const { you, opponent, opponentGraceEndsAt } = view.connection;
  const graceLeft = useCountdown(opponentGraceEndsAt, false);

  let text: string;
  if (you === 'reconnecting') {
    text = 'Reconnecting…';
  } else if (opponent === 'reconnecting') {
    const time = graceLeft === null ? '' : ` — ${clock(graceLeft)}`;
    text = `${view.opponent.name} disconnected${time}`;
  } else {
    return null;
  }
  return (
    <div className={styles.connectionBanner} role="status">
      {text}
    </div>
  );
}
