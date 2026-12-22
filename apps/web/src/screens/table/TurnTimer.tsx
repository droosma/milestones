import type { JSX } from 'react';

import { useGameView } from '../../data/game';
import { useCountdown } from '../../ui/useCountdown';
import { TimerRing } from './TimerRing';

/** The turn ring of the table: it counts down to the server's deadline when
 *  the view carries one, and shows the view's `secondsLeft` otherwise. */
export function TurnTimer(): JSX.Element {
  const view = useGameView();
  const countdown = useCountdown(view.deadline, view.paused);
  return (
    <TimerRing
      secondsLeft={countdown ?? view.secondsLeft}
      turnSeconds={view.secondsTotal}
      label={view.step === 'done' ? 'Their turn' : 'Your turn'}
    />
  );
}
