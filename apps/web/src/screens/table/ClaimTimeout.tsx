import { type JSX, useContext, useState } from 'react';

import { GameContext, firstName, useGameView } from '../../data/game';
import { useCountdown } from '../../ui/useCountdown';
import styles from './Table.module.css';

/** What the waiting player gets once the time of the opponent is over: "End
 *  game", which asks once. It is gone as soon as the opponent moves, and the
 *  question with it. */
export function ClaimTimeout(): JSX.Element | null {
  const view = useGameView();
  const countdown = useCountdown(view.deadline, view.paused);
  return view.step === 'done' && countdown === 0 ? (
    <Offer opponent={firstName(view.opponent.name)} />
  ) : null;
}

function Offer(props: { opponent: string }): JSX.Element {
  const client = useContext(GameContext);
  const [asking, setAsking] = useState(false);

  return (
    <div className={styles.claim}>
      <p className={styles.claimText} role="status">
        {asking
          ? `End the game? You win, and ${props.opponent} gets a strike for not responding.`
          : `${props.opponent} has not played for a while`}
      </p>
      <div className={styles.claimActions}>
        <button
          type="button"
          className={styles.claimButton}
          onClick={() => {
            if (asking) {
              client?.claimTimeout();
              setAsking(false);
            } else {
              setAsking(true);
            }
          }}
        >
          End game
        </button>
        {asking && (
          <button
            type="button"
            className={styles.claimButton}
            onClick={() => {
              setAsking(false);
            }}
          >
            Keep waiting
          </button>
        )}
      </div>
    </div>
  );
}
