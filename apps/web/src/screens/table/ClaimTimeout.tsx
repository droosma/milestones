import { type JSX, useContext, useId, useState } from 'react';

import { onlyOpponent, GameContext, firstName, useGameView } from '../../data/game';
import { useTimeIsUp } from '../../ui/useCountdown';
import styles from './Table.module.css';

/** What the waiting player gets once the time of the opponent is over: "End
 *  game", below the step line that says why, which asks once. It is gone as soon
 *  as the opponent moves, and the question with it. */
export function ClaimTimeout(): JSX.Element | null {
  const view = useGameView();
  const timeIsUp = useTimeIsUp(view.deadline, view.paused);
  // Without your own connection the claim cannot be sent.
  return view.step === 'done' && timeIsUp && view.connection.you === 'connected' ? (
    <Offer opponent={firstName(onlyOpponent(view.opponents).name)} />
  ) : null;
}

function Offer(props: { opponent: string }): JSX.Element {
  const client = useContext(GameContext);
  const [question, setQuestion] = useState<'closed' | 'open' | 'dismissed'>('closed');
  const questionId = useId();

  if (question !== 'open') {
    return (
      <div className={styles.claimActions}>
        <button
          key="offer"
          type="button"
          className={styles.claimButton}
          // Back from the question, the focus returns to where it was.
          autoFocus={question === 'dismissed'}
          onClick={() => {
            setQuestion('open');
          }}
        >
          End game
        </button>
      </div>
    );
  }
  return (
    <div className={styles.claim} role="group" aria-labelledby={questionId}>
      <p className={styles.claimText} id={questionId}>
        End the game? You win, and {props.opponent} gets a strike for not responding.
      </p>
      <div className={styles.claimActions}>
        <button
          key="confirm"
          type="button"
          className={styles.claimButton}
          onClick={() => {
            client?.claimTimeout();
            // The server can refuse: the offer then stays, and keeps the focus.
            setQuestion('dismissed');
          }}
        >
          End game
        </button>
        {/* The safe answer has the focus, which also reads the question out. */}
        <button
          type="button"
          className={styles.claimButton}
          autoFocus
          onClick={() => {
            setQuestion('dismissed');
          }}
        >
          Keep waiting
        </button>
      </div>
    </div>
  );
}
