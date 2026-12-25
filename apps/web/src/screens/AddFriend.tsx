import { useState } from 'react';
import type { JSX } from 'react';

import type { FriendStatus } from '@milestones/protocol';

import { limitText } from '../data/friends';
import { usePlayer } from '../data/player';
import { type StatsClient, useStatsClient } from '../data/stats';
import styles from './AddFriend.module.css';

/** The answers of this page load, so a button that was tapped does not come
 *  back when the game menu opens again. */
const answers = new WeakMap<StatsClient, Map<string, FriendStatus | 'gone'>>();

/** Add friend for the opponent of one game. `status` is what the server last
 *  said; the answer to a tap shows at once. */
export function AddFriend(props: {
  gameId: string;
  status: FriendStatus;
  opponent: string;
  /** Which player of a group. */
  seat?: number | undefined;
}): JSX.Element {
  const client = useStatsClient();
  const { expire } = usePlayer();
  const [busy, setBusy] = useState(false);
  const key = `${props.gameId}:${props.seat ?? ''}`;
  const [answer, showAnswer] = useState<FriendStatus | 'gone' | null>(
    () => answers.get(client)?.get(key) ?? null,
  );
  const setAnswer = (given: FriendStatus | 'gone'): void => {
    answers.set(client, (answers.get(client) ?? new Map()).set(key, given));
    showAnswer(given);
  };
  const [message, setMessage] = useState<string | null>(null);

  const status = props.status === 'friend' ? 'friend' : (answer ?? props.status);

  async function ask(): Promise<void> {
    setBusy(true);
    setMessage(null);
    const result = await (props.seat === undefined
      ? client.askFriend(props.gameId)
      : client.askFriend(props.gameId, props.seat));
    setBusy(false);
    if (result.ok) {
      setAnswer(result.friend);
    } else if (result.reason === 'signed-out') {
      expire();
    } else if (result.reason === 'player-gone') {
      setAnswer('gone');
      setMessage(`${props.opponent} deleted the account`);
    } else if (result.reason === 'limit') {
      setMessage(limitText(result, props.opponent));
    } else {
      setMessage('Could not send your request. Try again.');
    }
  }

  return (
    <div className={styles.friend} aria-live="polite">
      {status === 'none' && (
        <button
          type="button"
          className={styles.add}
          disabled={busy}
          onClick={() => {
            void ask();
          }}
        >
          {props.seat === undefined ? 'Add friend' : `Add ${props.opponent}`}
        </button>
      )}
      {status === 'asked' && <p className={styles.state}>Request sent</p>}
      {status === 'friend' && <p className={styles.state}>Friends</p>}
      {/* A later refresh may show that the ask arrived after all. */}
      {(status === 'none' || status === 'gone') && message !== null && (
        <p className={styles.message}>{message}</p>
      )}
    </div>
  );
}
