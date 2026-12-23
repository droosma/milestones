import { useState } from 'react';
import type { JSX } from 'react';

import type { FriendItem } from '@milestones/protocol';

import { initials } from '../data/game';
import { usePlayer } from '../data/player';
import { useFriends, useStatsClient } from '../data/stats';
import { Avatar } from '../ui/Avatar';
import { ListRow } from '../ui/ListRow';
import styles from './FriendsScreen.module.css';

/** The friends screen of `#/friends`: the friends by name, each with Remove
 *  friend, which asks once. */
export function FriendsScreen(): JSX.Element {
  // `useFriends()` loads on mount, so a new key is how "Try again" loads again.
  const [attempt, setAttempt] = useState(0);
  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <h1 className={styles.title}>Friends</h1>
      </header>
      <Friends
        key={attempt}
        onRetry={() => {
          setAttempt((count) => count + 1);
        }}
      />
    </div>
  );
}

function Friends({ onRetry }: { onRetry: () => void }): JSX.Element {
  const loaded = useFriends();
  // Removed here, so the list does not load again.
  const [removed, setRemoved] = useState<string[]>([]);

  if (loaded.status === 'loading') {
    return <p className={styles.note}>Loading your friends…</p>;
  }
  if (loaded.status === 'failed') {
    return (
      <>
        <p className={styles.note} role="alert">
          Your friends did not load.
        </p>
        <button type="button" className={styles.retry} onClick={onRetry}>
          Try again
        </button>
      </>
    );
  }
  const friends = loaded.data.friends.filter(({ id }) => !removed.includes(id));
  if (friends.length === 0) {
    return <p className={styles.note}>Add a friend after a game: tap Add friend on the result.</p>;
  }
  return (
    <ul className={styles.list}>
      {friends.map((friend) => (
        <Friend
          key={friend.id}
          friend={friend}
          onRemoved={() => {
            setRemoved((ids) => [...ids, friend.id]);
          }}
        />
      ))}
    </ul>
  );
}

function Friend({ friend, onRemoved }: { friend: FriendItem; onRemoved: () => void }): JSX.Element {
  const client = useStatsClient();
  const { expire } = usePlayer();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function remove(): Promise<void> {
    setBusy(true);
    setFailed(false);
    const result = await client.removeFriend(friend.id);
    setBusy(false);
    if (result === 'removed') onRemoved();
    else if (result === 'signed-out') expire();
    else setFailed(true);
  }

  return (
    <li className={styles.friend}>
      <ListRow
        avatar={
          <Avatar initials={initials(friend.name)} color="var(--color-border-strong)" size={40} />
        }
        title={friend.name}
        subtitle="Friend"
        trailing={
          !asking && (
            <button
              type="button"
              className={styles.button}
              aria-label={`Remove friend ${friend.name}`}
              onClick={() => {
                setAsking(true);
              }}
            >
              Remove friend
            </button>
          )
        }
      />
      {asking && (
        <div className={styles.confirm} role="group" aria-label={`Remove ${friend.name}`}>
          <p className={styles.question}>Remove {friend.name} from your friends?</p>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.button}
              disabled={busy}
              onClick={() => {
                void remove();
              }}
            >
              Remove
            </button>
            <button
              type="button"
              className={styles.button}
              // The safe answer has the focus.
              autoFocus
              disabled={busy}
              onClick={() => {
                setAsking(false);
                setFailed(false);
              }}
            >
              Keep
            </button>
          </div>
        </div>
      )}
      {failed && (
        <p className={styles.question} role="alert">
          Could not remove {friend.name}. Try again.
        </p>
      )}
    </li>
  );
}
