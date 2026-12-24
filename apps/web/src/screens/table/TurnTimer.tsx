import type { JSX } from 'react';

import { firstName, useGameView } from '../../data/game';
import { useCountdown } from '../../ui/useCountdown';
import { useSizes } from '../../ui/useSizes';
import styles from './Table.module.css';
import { TimerRing } from './TimerRing';

/** From this many seconds left, your own ring stands out. */
const URGENT_SECONDS = 15;

/** The middle of the piles: the turn ring, or in a game without a turn timer,
 *  as against the bot, the calm mark that only says whose turn it is. */
export function TurnTimer(): JSX.Element {
  return useGameView().opponent.bot ? <TurnMark /> : <CountdownRing />;
}

/** Takes the place and the size of the ring. The step line announces the turn,
 *  so this is no live region. */
function TurnMark(): JSX.Element {
  const view = useGameView();
  const { timer } = useSizes();
  const yourTurn = view.step !== 'done';
  return (
    <div
      className={yourTurn ? `${styles.turnMark} ${styles.turnMarkYours}` : styles.turnMark}
      style={{ width: timer, height: timer }}
      data-anchor="turn"
    >
      {yourTurn ? 'Your turn' : `${firstName(view.opponent.name)} is playing`}
    </div>
  );
}

/** The turn ring of the table: it counts down to the server's deadline when
 *  the view carries one, and shows the view's `secondsLeft` otherwise. Its
 *  label names whose turn it is: the step is 'done' outside your turn. */
function CountdownRing(): JSX.Element {
  const view = useGameView();
  const countdown = useCountdown(view.deadline, view.paused);
  // A clock that runs behind must not show more than a whole turn.
  const secondsLeft = Math.min(countdown ?? view.secondsLeft, view.secondsTotal);
  const yourTurn = view.step !== 'done';
  return (
    <TimerRing
      secondsLeft={secondsLeft}
      turnSeconds={view.secondsTotal}
      label={yourTurn ? 'Your turn' : `${firstName(view.opponent.name)}'s turn`}
      urgent={yourTurn && secondsLeft <= URGENT_SECONDS}
    />
  );
}
