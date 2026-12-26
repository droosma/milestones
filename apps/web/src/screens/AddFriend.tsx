import { useEffect, useState } from 'react';
import type { JSX } from 'react';

import type { FriendStatus } from '@milestones/protocol';

import { limitText } from '../data/friends';
import { useOffline } from '../data/offline';
import { usePlayer } from '../data/player';
import { useStatsClient } from '../data/stats';
import styles from './AddFriend.module.css';

/** Add friend for the opponent of one game. `status` is what the server last
 *  said of the opponent of a game of two; the answer to a tap shows at once. */
export function AddFriend(props: {
  gameId: string;
  status: FriendStatus;
  opponent: string;
  /** Which player of a group. */
  seat?: number | undefined;
}): JSX.Element {
  const client = useStatsClient();
  const { expire } = usePlayer();
  const offline = useOffline();
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<FriendStatus | 'gone' | null>(null);
  // No list of games says what the players of a group are, so the server is asked.
  const [asked, setAsked] = useState<FriendStatus | null>(null);
  const { gameId, seat } = props;
  useEffect(() => {
    if (seat === undefined) return;
    let shown = true;
    void client.friendStatus(gameId, seat).then((friend) => {
      if (shown) setAsked(friend);
    });
    return () => {
      shown = false;
    };
  }, [client, gameId, seat]);
  const [message, setMessage] = useState<string | null>(null);

  // Null until the server has said what a player of a group is.
  const known = seat === undefined ? props.status : asked;
  const status = known === 'friend' ? 'friend' : (answer ?? known);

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
          disabled={busy || offline}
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
