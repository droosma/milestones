import type { JSX } from 'react';

import { usePlayer } from '../data/player';
import { type PushState, usePush } from '../data/push';
import styles from './NotificationSetting.module.css';

const HINTS: Partial<Record<PushState, string>> = {
  iphone: 'For notifications, install Milestones first: Share, then Add to Home Screen.',
  blocked:
    'Notifications are blocked. To change that, allow them for this site in the settings of your browser or phone, then open this screen again.',
};

function Setting({ push }: { push: ReturnType<typeof usePush> }): JSX.Element | null {
  const { state, busy, failed, turnOn, turnOff, turns, setTurns } = push;
  if (state === 'hidden') return null;
  const hint = HINTS[state];
  if (hint !== undefined) return <p className={styles.hint}>{hint}</p>;
  return (
    <>
      <p className={styles.hint}>
        Notifications for invites, rematch and friend requests, and your turn.
      </p>
      <button
        type="button"
        className={styles.button}
        disabled={busy}
        onClick={state === 'on' ? turnOff : turnOn}
      >
        {state === 'on' ? 'Turn off notifications' : 'Turn on notifications'}
      </button>
      {state === 'on' && (
        <label className={styles.part}>
          <input
            type="checkbox"
            checked={turns}
            disabled={busy}
            onChange={(event) => setTurns(event.target.checked)}
          />
          Your turn
        </label>
      )}
      {failed && (
        <p className={styles.hint} role="alert">
          That did not work. Try again.
        </p>
      )}
    </>
  );
}

const usePlayerId = (): string => {
  const { state } = usePlayer();
  return state.status === 'signed-in' ? state.player.id : '';
};

/** Notifications of this device, on Friends and Stats. */
export function NotificationSetting(): JSX.Element | null {
  return <Setting push={usePush(usePlayerId())} />;
}

/** The one offer after a first friend; gone once they are on. */
export function NotificationOffer({ onClose }: { onClose: () => void }): JSX.Element | null {
  const push = usePush(usePlayerId());
  if (push.state === 'hidden' || push.state === 'on') return null;
  return (
    <div className={styles.offer}>
      <p className={styles.text}>
        Hear when a friend wants to play or has played, also with Milestones closed.
      </p>
      <Setting push={push} />
      <button type="button" className={styles.button} onClick={onClose}>
        Not now
      </button>
    </div>
  );
}
