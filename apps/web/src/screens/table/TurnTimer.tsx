import type { JSX } from 'react';

import { firstName, useGameView } from '../../data/game';
import { useCountdown } from '../../ui/useCountdown';
import { TimerRing } from './TimerRing';

/** From this many seconds left, your own ring stands out. */
const URGENT_SECONDS = 15;

/** The turn ring of the table: it counts down to the server's deadline when
 *  the view carries one, and shows the view's `secondsLeft` otherwise. Its
 *  label names whose turn it is: the step is 'done' outside your turn. */
export function TurnTimer(): JSX.Element {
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
