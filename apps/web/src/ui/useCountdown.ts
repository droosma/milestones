import { useEffect, useState } from 'react';

/** How often a running countdown reads the clock. */
const TICK_MS = 250;

/** Whether the time of the turn is over, from which moment the other player may
 *  end the game (DESIGN.md 6). */
export function useTimeIsUp(deadline: number | null, paused: boolean): boolean {
  return useCountdown(deadline, paused) === 0;
}

/** The whole seconds left until `deadline` (epoch ms), never below 0, or null
 *  without a deadline. While `paused` the value holds. */
export function useCountdown(deadline: number | null, paused: boolean): number | null {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (deadline === null) {
      return;
    }
    // Read the clock at once: a new deadline or a pause must not work from an
    // old reading.
    setNow(Date.now());
    if (paused) {
      return;
    }
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [deadline, paused]);

  return deadline === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
}
