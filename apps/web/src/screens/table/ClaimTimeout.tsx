import { type JSX, useContext, useId, useState } from 'react';

import { seatName } from '../../data/game';
import { useOffline } from '../../data/offline';
import { TableContext, useSharedView } from '../../data/tableContext';
import { useTimeIsUp } from '../../ui/useCountdown';
import styles from './Table.module.css';

/** What the waiting player gets once the time of the opponent is over: "End
 *  game", below the step line that says why, which asks once. It is gone as soon
 *  as the opponent moves, and the question with it. */
export function ClaimTimeout(): JSX.Element | null {
  const view = useSharedView();
  const timeIsUp = useTimeIsUp(view.deadline, view.paused);
  const group = view.opponents.length > 1;
  const seat = Math.max(view.turn, 1);
  // In a group, a bot always responds, and who is out has no say.
  const can =
    view.step === 'done' && timeIsUp && !(group && (view.you.out || view.opponents[seat - 1]!.bot));
  if (!can) return null;
  return (
    <Offer
      key={seat}
      opponent={seatName(view, seat)}
      group={group}
      lost={view.connection.you !== 'connected'}
    />
  );
}

function Offer(props: { opponent: string; group: boolean; lost: boolean }): JSX.Element {
  const offer = props.group ? `Go on without ${props.opponent}` : 'End game';
  const client = useContext(TableContext);
  const offline = useOffline() || props.lost;
  const [question, setQuestion] = useState<'closed' | 'open' | 'dismissed'>('closed');
  const questionId = useId();

  if (question !== 'open') {
    return (
      <div className={styles.claimActions}>
        <button
          key="offer"
          type="button"
          className={styles.claimButton}
          disabled={offline}
          // Back from the question, the focus returns to where it was.
          autoFocus={question === 'dismissed'}
          onClick={() => {
            setQuestion('open');
          }}
        >
          {offer}
        </button>
      </div>
    );
  }
  return (
    <div className={styles.claim} role="group" aria-labelledby={questionId}>
      <p className={styles.claimText} id={questionId}>
        {props.group
          ? `${offer}? ${props.opponent} is out, with a loss and a strike.`
          : `End the game? You win, and ${props.opponent} gets a strike for not responding.`}
      </p>
      <div className={styles.claimActions}>
        <button
          key="confirm"
          type="button"
          className={styles.claimButton}
          disabled={offline}
          onClick={() => {
            client?.claimTimeout();
            // The server can refuse: the offer then stays, and keeps the focus.
            setQuestion('dismissed');
          }}
        >
          {offer}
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
