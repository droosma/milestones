import type { JSX } from 'react';

import { formatTimeLeft } from '../../data/relaxed';
import { type SharedView, useSharedView } from '../../data/tableContext';
import { useCountdown } from '../../ui/useCountdown';
import { useSizes } from '../../ui/useSizes';
import styles from './Table.module.css';
import { TimerRing } from './TimerRing';

/** From this many seconds left, your own ring stands out. */
const URGENT_SECONDS = 15;

/** The middle of the piles: the turn ring, or the calm mark in a game that
 *  counts no seconds: a relaxed one and one against the bot. */
export function TurnTimer(): JSX.Element {
  const view = useSharedView();
  const bots = view.opponents.every(({ bot }) => bot);
  return bots || view.relaxed ? <TurnMark /> : <CountdownRing />;
}

/** The opponent on turn; the first one while it is your turn. */
const onTurn = (view: SharedView): SharedView['opponents'][number] =>
  view.opponents[Math.max(view.turn, 1) - 1]!;

/** Takes the place and the size of the ring. The step line announces the turn,
 *  so this is no live region. */
function TurnMark(): JSX.Element {
  const view = useSharedView();
  const { timer } = useSizes();
  const yourTurn = view.step !== 'done';
  // Ticks, so that the time left of a relaxed game stays right.
  useCountdown(view.deadline, view.paused);
  // The mark is too small for a name: only its accessible name carries it.
  const whose = view.relaxed ? `${onTurn(view).name}'s turn` : `${onTurn(view).name} is playing`;
  return (
    <div
      className={yourTurn ? `${styles.turnMark} ${styles.turnMarkYours}` : styles.turnMark}
      style={{ width: timer, height: timer }}
      data-anchor="turn"
      role="group"
      aria-label={yourTurn ? 'Your turn' : whose}
    >
      {yourTurn ? 'Your turn' : 'Their turn'}
      {view.relaxed && view.deadline !== null && (
        <span className={styles.turnLeft}>{formatTimeLeft(view.deadline, Date.now())}</span>
      )}
    </div>
  );
}

/** The turn ring of the table: it counts down to the server's deadline when
 *  the view carries one, and shows the view's `secondsLeft` otherwise. Its
 *  label says whose turn it is: the step is 'done' outside your turn. It holds
 *  no name, so it fits the ring; the accessible name of the timer does. */
function CountdownRing(): JSX.Element {
  const view = useSharedView();
  const countdown = useCountdown(view.deadline, view.paused);
  // A clock that runs behind must not show more than a whole turn.
  const secondsLeft = Math.min(countdown ?? view.secondsLeft, view.secondsTotal);
  const yourTurn = view.step !== 'done';
  return (
    <TimerRing
      secondsLeft={secondsLeft}
      turnSeconds={view.secondsTotal}
      label={yourTurn ? 'Your turn' : 'Their turn'}
      owner={yourTurn ? undefined : onTurn(view).name}
      urgent={yourTurn && secondsLeft <= URGENT_SECONDS}
    />
  );
}
